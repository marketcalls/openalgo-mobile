// Onboarding's "Sign in with this device" (device sign-in design 5.2 to 5.5): the code panel, then
// the broker check with the new token (as keyStep does with a key), then the live-feed step. The
// approved sign-in goes into the draft only once it is checked; one dropped before the save is
// revoked. Cancel, the header's back and Android's back end the poll at once.
import { Redirect, useRouter } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { type DeviceSignIn, useDeviceKit } from '~/core/auth/contract'
import { ApiError, userMessage } from '~/core/http/errors'
import { log } from '~/core/log/logger'
import { Banner } from '~/ui/Banner'
import { Button } from '~/ui/Button'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { DeviceCodePanel } from '../components/DeviceCodePanel'
import { useOnboarding } from '../context'
import { COPY, DEVICE_COPY } from '../copy'

type After =
  | { kind: 'checking' }
  | { kind: 'logged_out' }
  | { kind: 'error'; text: string; retry: boolean }

export function DeviceScreen() {
  const { draft, update } = useOnboarding()
  const kit = useDeviceKit()
  const router = useRouter()
  const { c } = useTheme()
  const [approved, setApproved] = useState<DeviceSignIn | null>(null)
  const [after, setAfter] = useState<After>({ kind: 'checking' })
  // An approval not yet in the draft: leaving the screen ends it on the server, best effort.
  const unsaved = useRef<DeviceSignIn | null>(null)
  // False once the screen is gone: a check that answers after that changes nothing and goes
  // nowhere (the router is global, so a late replace would still navigate).
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
      const s = unsaved.current
      unsaved.current = null
      if (!s) return
      kit.revoke(s.endpoints, s.tokens.refreshToken).catch(() => {
        log.warn('onboarding', 'could not revoke an unused sign-in')
      })
    }
  }, [kit])

  const server = draft.server
  const device = server?.device
  if (!server || device?.kind !== 'on') return <Redirect href="/server" />

  const toServer = () => router.dismissTo('/server')
  const toKey = () => router.replace('/key')

  const check = async (s: DeviceSignIn) => {
    setAfter({ kind: 'checking' })
    try {
      const r = await kit.check(server.url, s.tokens)
      // left while it ran: the sign-in was revoked on the way out
      if (!live.current) return
      if (r.kind === 'error') {
        const banned = r.error instanceof ApiError && r.error.kind === 'IpBanned'
        const text = r.error instanceof ApiError ? userMessage(r.error) : COPY.failed
        setAfter({ kind: 'error', text, retry: !banned })
        return
      }
      update({
        signIn: { signIn: s, broker: r.broker, brokerSession: r.brokerSession },
        key: undefined,
      })
      unsaved.current = null
      if (r.brokerSession === 'logged_out') setAfter({ kind: 'logged_out' })
      else router.replace('/feed')
    } catch {
      if (!live.current) return
      log.warn('onboarding', 'the sign-in check failed')
      setAfter({ kind: 'error', text: COPY.failed, retry: true })
    }
  }

  return (
    <ScrollView testID="device-screen" contentContainerStyle={styles.body}>
      {approved ? (
        <View style={styles.after}>
          {after.kind === 'checking' ? (
            <Text testID="device-status" style={styles.center}>
              {DEVICE_COPY.checking}
            </Text>
          ) : null}
          {after.kind === 'logged_out' ? (
            <>
              <Banner testID="device-broker" tone="warning" text={DEVICE_COPY.brokerLoggedOut} />
              <Button
                testID="device-continue"
                title={DEVICE_COPY.continue}
                onPress={() => router.replace('/feed')}
              />
            </>
          ) : null}
          {after.kind === 'error' ? (
            <>
              <Text testID="device-error" style={{ color: c.destructive }}>
                {after.text}
              </Text>
              {after.retry ? (
                <Button
                  testID="device-retry"
                  title={DEVICE_COPY.tryAgain}
                  onPress={() => void check(approved)}
                />
              ) : null}
              <Button
                testID="device-cancel"
                title={DEVICE_COPY.cancel}
                variant="secondary"
                onPress={toServer}
              />
            </>
          ) : null}
        </View>
      ) : (
        <DeviceCodePanel
          kit={kit}
          endpoints={device.endpoints}
          onApproved={(s) => {
            unsaved.current = s
            setApproved(s)
            void check(s)
          }}
          onCancel={toServer}
          onUseKey={toKey}
          onGone={() => {
            update({ deviceGone: true })
            toKey()
          }}
        />
      )}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  body: { padding: 16 },
  after: { gap: 16 },
  center: { textAlign: 'center' },
})
