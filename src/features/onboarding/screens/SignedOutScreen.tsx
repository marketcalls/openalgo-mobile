// "This device was signed out" (device sign-in design 10.1): shown first when core left the
// notice, after the server ended this device's sign-in (signed out on the web, a password change,
// 30 days unused, the 90-day Trading limit, a reused token). Either way on clears the notice:
// "Sign in again" runs the saved address's server step, then the device screen; "Use an API key
// instead" goes to the key for the same address. Watchlists and drawings were kept.
import { Redirect, useRouter } from 'expo-router'
import { ScrollView, StyleSheet, View } from 'react-native'
import { useDeviceKit } from '~/core/auth/contract'
import { classifyHost, normalizeServerUrl } from '~/core/config/urlRules'
import { log } from '~/core/log/logger'
import { Button } from '~/ui/Button'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { useOnboarding } from '../context'
import { SIGNED_OUT_COPY, signedOutReason } from '../copy'
import { useServerSubmit } from '../useServerSubmit'

export function SignedOutScreen() {
  const { deps, draft } = useOnboarding()
  const kit = useDeviceKit()
  const router = useRouter()
  const { c } = useTheme()
  const { busy, errors, submit } = useServerSubmit()

  const notice = draft.signedOut
  if (!notice) return <Redirect href="/server" />
  const origin = draft.existing?.restOrigin ?? null

  const leave = async (device: boolean) => {
    await kit.clearSignedOutNotice().catch(() => {
      log.warn('onboarding', 'could not clear the signed-out notice')
    })
    const check = origin ? normalizeServerUrl(origin, { allowDevHosts: deps.allowDevHosts }) : null
    if (!origin || !check?.ok) {
      router.replace('/server')
      return
    }
    await submit(origin, { host: check.host, home: classifyHost(check.host) === 'home', device })
  }

  return (
    <ScrollView testID="signedout-screen" contentContainerStyle={styles.body}>
      <Text variant="heading" accessibilityRole="header">
        {SIGNED_OUT_COPY.title}
      </Text>
      <Text testID="signedout-reason">{signedOutReason(notice.deviceName)}</Text>
      <Text tone="muted">{SIGNED_OUT_COPY.kept}</Text>
      {errors.map((line) => (
        <Text key={line} style={{ color: c.destructive }}>
          {line}
        </Text>
      ))}
      <View style={styles.actions}>
        <Button
          testID="signedout-signin"
          title={SIGNED_OUT_COPY.signIn}
          loading={busy}
          onPress={() => void leave(true)}
        />
        <Button
          testID="signedout-use-key"
          title={SIGNED_OUT_COPY.useKey}
          variant="secondary"
          disabled={busy}
          onPress={() => void leave(false)}
        />
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 16 },
  actions: { gap: 12, marginTop: 8 },
})
