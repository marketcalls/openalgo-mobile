// API key to this device (device sign-in design 12.2): what changes, then the same code panel as
// onboarding (5.2 to 5.5, the same ids). On approval the running group's sign-in adopts it: the
// tokens are stored and the API key is deleted from the phone, then the app group restarts on
// the next tick, so the outcome is a toast (it survives the restart and waits out the app lock).
import { useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { type DeviceSignIn, useAuthControl, useAuthState, useDeviceKit } from '~/core/auth/contract'
import { log } from '~/core/log/logger'
import { useServices } from '~/core/services/services'
import {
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

type Step = 'intro' | 'panel' | 'adopting' | 'gone'

export function DeviceSignInScreen() {
  const auth = useAuthControl()
  const state = useAuthState()
  const kit = useDeviceKit()
  const services = useServices()
  const { c } = useTheme()
  const [step, setStep] = useState<Step>('intro')
  const [error, setError] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)

  const availability = state.availability
  const endpoints = availability?.kind === 'on' ? availability.endpoints : null
  const watchOnly = endpoints ? !endpoints.scopes.includes('write:orders') : false

  const adopt = async (s: DeviceSignIn) => {
    setStep('adopting')
    try {
      await auth.adoptDeviceSignIn(s)
      // the app group restarts on the next tick: the toast carries the outcome across it
      toast(switchedToast(s.deviceName))
    } catch {
      log.warn('account', 'could not switch to device sign-in')
      setError(SWITCH_COPY.saveFailed)
      setStep('intro')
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
      step === 'gone'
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
            setStep('intro')
            void checkAgain()
          }}
        />
      </View>
    )
  }

  const body = () => {
    if (state.method === 'device') return <Text>{SWITCH_COPY.already}</Text>
    if (!endpoints || step === 'gone') return unavailable()
    if (step === 'adopting') {
      return (
        <Text testID="device-status" style={styles.center}>
          {DEVICE_COPY.checking}
        </Text>
      )
    }
    if (step === 'panel') {
      return (
        <DeviceCodePanel
          kit={kit}
          endpoints={endpoints}
          onApproved={(s) => void adopt(s)}
          onCancel={() => setStep('intro')}
          onGone={() => setStep('gone')}
        />
      )
    }
    return (
      <Button
        testID="device-switch-start"
        title={SWITCH_COPY.start}
        onPress={() => {
          setError(null)
          setStep('panel')
        }}
      />
    )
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

/** The host the profile's address names, as the notes say it. */
const hostOf = (origin: string) => origin.replace(/^[a-z]+:\/\//i, '').replace(/[:/].*$/, '')

const styles = StyleSheet.create({
  body: { padding: 16, gap: 16 },
  group: { gap: 12 },
  center: { textAlign: 'center' },
})
