// API key to this device (device sign-in design 12.2): what changes, then the same code panel as
// onboarding (5.2 to 5.5, the same ids). An approval is checked first with its own token, as
// onboarding's is (5.5 item 3), and a sign-in without Trading, or with the broker logged out,
// says so and waits for Continue: the API key leaves the phone only once the server has taken
// the new token and the trader has seen what they get. Then the running group's sign-in adopts
// it: the tokens are stored and the API key is deleted from the phone, then the app group
// restarts on the next tick, so the outcome is a toast (it survives the restart and waits out
// the app lock). An approval dropped before the adopt (Cancel, or leaving) is revoked.
import { useEffect, useRef, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import {
  type DeviceKit,
  type DeviceSignIn,
  useAuthControl,
  useAuthState,
  useDeviceKit,
} from '~/core/auth/contract'
import { ApiError, userMessage } from '~/core/http/errors'
import { log } from '~/core/log/logger'
import { useServices } from '~/core/services/services'
import {
  COPY,
  DEVICE_COPY,
  DeviceCodePanel,
  deviceNote,
  SWITCH_COPY,
  switchedToast,
} from '~/features/onboarding'
import { Banner } from '~/ui/Banner'
import { Button } from '~/ui/Button'
import { Text } from '~/ui/Text'
import { toast } from '~/ui/Toast'
import { useTheme } from '~/ui/theme'
import { ScreenHeader } from '../components/ScreenHeader'

type Step =
  | { kind: 'intro' }
  | { kind: 'panel' }
  | { kind: 'checking' }
  | { kind: 'check_error'; signIn: DeviceSignIn; text: string; retry: boolean }
  /** The token works; what the trader gets is said before the key goes. */
  | { kind: 'confirm'; signIn: DeviceSignIn; viewOnly: boolean; brokerLoggedOut: boolean }
  | { kind: 'adopting' }
  | { kind: 'gone' }

export function DeviceSignInScreen() {
  const auth = useAuthControl()
  const state = useAuthState()
  const kit = useDeviceKit()
  const services = useServices()
  const { c } = useTheme()
  const [step, setStep] = useState<Step>({ kind: 'intro' })
  const [error, setError] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)

  // An approval not yet handed to the adopt: leaving the screen ends it on the server, best effort.
  const unadopted = useRef<DeviceSignIn | null>(null)
  // False once the screen is gone: a check that answers after that adopts nothing.
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
      const s = unadopted.current
      unadopted.current = null
      if (s) revokeUnused(kit, s)
    }
  }, [kit])

  const availability = state.availability
  const endpoints = availability?.kind === 'on' ? availability.endpoints : null
  const watchOnly = endpoints ? !endpoints.scopes.includes('write:orders') : false

  /** Cancel after the approval: the grant is ended on the server and the key stays. */
  const drop = () => {
    const s = unadopted.current
    unadopted.current = null
    if (s) revokeUnused(kit, s)
    setStep({ kind: 'intro' })
  }

  const adopt = async (s: DeviceSignIn) => {
    // handed on: the restart that follows unmounts this screen and must not revoke it
    unadopted.current = null
    setStep({ kind: 'adopting' })
    try {
      await auth.adoptDeviceSignIn(s)
      // the app group restarts on the next tick: the toast carries the outcome across it
      toast(switchedToast(s.deviceName))
    } catch {
      log.warn('account', 'could not switch to device sign-in')
      setError(SWITCH_COPY.saveFailed)
      setStep({ kind: 'intro' })
    }
  }

  const check = async (s: DeviceSignIn) => {
    setStep({ kind: 'checking' })
    try {
      const r = await kit.check(services.profile.get().restOrigin, s.tokens)
      // left while it ran: the sign-in was revoked on the way out
      if (!live.current) return
      if (r.kind === 'error') {
        const banned = r.error instanceof ApiError && r.error.kind === 'IpBanned'
        const text = r.error instanceof ApiError ? userMessage(r.error) : COPY.failed
        setStep({ kind: 'check_error', signIn: s, text, retry: !banned })
        return
      }
      // Trading unticked on a server that offers it; a watch-only server's warning is on screen
      const viewOnly = !watchOnly && !s.tokens.scopes.includes('write:orders')
      const brokerLoggedOut = r.brokerSession === 'logged_out'
      if (viewOnly || brokerLoggedOut) {
        setStep({ kind: 'confirm', signIn: s, viewOnly, brokerLoggedOut })
        return
      }
      await adopt(s)
    } catch {
      if (!live.current) return
      log.warn('account', 'the sign-in check failed')
      setStep({ kind: 'check_error', signIn: s, text: COPY.failed, retry: true })
    }
  }

  const checkAgain = async () => {
    setChecking(true)
    try {
      await auth.refreshAvailability()
    } catch {
      log.warn('account', 'could not read device sign-in')
    } finally {
      setChecking(false)
    }
  }

  const unavailable = () => {
    const note =
      step.kind === 'gone'
        ? DEVICE_COPY.gone
        : availability
          ? deviceNote(availability, { host: hostOf(services.profile.get().restOrigin) })
          : null
    return (
      <View testID="device-switch-unavailable" style={styles.group}>
        <Text>{SWITCH_COPY.unavailable}</Text>
        {note ? <Text tone="muted">{note}</Text> : null}
        <Button
          testID="device-switch-check"
          title={SWITCH_COPY.checkAgain}
          variant="secondary"
          loading={checking}
          onPress={() => {
            setStep({ kind: 'intro' })
            void checkAgain()
          }}
        />
      </View>
    )
  }

  const cancelButton = (
    <Button testID="device-cancel" title={DEVICE_COPY.cancel} variant="secondary" onPress={drop} />
  )

  const body = () => {
    if (state.method === 'device') return <Text>{SWITCH_COPY.already}</Text>
    if (!endpoints || step.kind === 'gone') return unavailable()
    switch (step.kind) {
      case 'checking':
      case 'adopting':
        return (
          <Text testID="device-status" style={styles.center}>
            {DEVICE_COPY.checking}
          </Text>
        )
      case 'check_error': {
        const s = step.signIn
        return (
          <View style={styles.group}>
            <Text testID="device-error" style={{ color: c.destructive }}>
              {step.text}
            </Text>
            {step.retry ? (
              <Button
                testID="device-retry"
                title={DEVICE_COPY.tryAgain}
                onPress={() => void check(s)}
              />
            ) : null}
            {cancelButton}
          </View>
        )
      }
      case 'confirm': {
        const s = step.signIn
        return (
          <View style={styles.group}>
            {step.brokerLoggedOut ? (
              <Banner testID="device-broker" tone="warning" text={DEVICE_COPY.brokerLoggedOut} />
            ) : null}
            {step.viewOnly ? (
              <Banner testID="device-viewonly-note" tone="warning" text={DEVICE_COPY.viewOnly} />
            ) : null}
            <Button
              testID="device-continue"
              title={DEVICE_COPY.continue}
              onPress={() => void adopt(s)}
            />
            {cancelButton}
          </View>
        )
      }
      case 'panel':
        return (
          <DeviceCodePanel
            kit={kit}
            endpoints={endpoints}
            onApproved={(s) => {
              unadopted.current = s
              void check(s)
            }}
            onCancel={() => setStep({ kind: 'intro' })}
            onGone={() => setStep({ kind: 'gone' })}
          />
        )
      default:
        return (
          <Button
            testID="device-switch-start"
            title={SWITCH_COPY.start}
            onPress={() => {
              setError(null)
              setStep({ kind: 'panel' })
            }}
          />
        )
    }
  }

  return (
    <ScrollView testID="device-switch-screen" contentContainerStyle={styles.body}>
      <ScreenHeader title={SWITCH_COPY.title} />
      <Text>{SWITCH_COPY.explain}</Text>
      {watchOnly && state.method === 'apikey' ? (
        <Banner tone="warning" text={SWITCH_COPY.watchOnly} />
      ) : null}
      {error ? (
        <Text testID="device-error" style={{ color: c.destructive }}>
          {error}
        </Text>
      ) : null}
      {body()}
    </ScrollView>
  )
}

/** Ends an approval this screen will not adopt, best effort (the refresh token is never logged). */
function revokeUnused(kit: DeviceKit, s: DeviceSignIn) {
  kit.revoke(s.endpoints, s.tokens.refreshToken).catch(() => {
    log.warn('account', 'could not revoke an unused sign-in')
  })
}

/** The host the profile's address names, as the notes say it. */
const hostOf = (origin: string) => origin.replace(/^[a-z]+:\/\//i, '').replace(/[:/].*$/, '')

const styles = StyleSheet.create({
  body: { padding: 16, gap: 16 },
  group: { gap: 12 },
  center: { textAlign: 'center' },
})
