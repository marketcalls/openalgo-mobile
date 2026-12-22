// "This device was signed out" (device sign-in design 10.1): shown first when core left the
// notice, after the server ended this device's sign-in (signed out on the web, a password change,
// 30 days unused, the 90-day Trading limit, a reused token). Its one action, "Sign in again",
// clears the notice and runs the saved address's server step, routed as the server screen's
// (device-only design 3). Watchlists and drawings were kept.
import { Redirect, useRouter } from 'expo-router'
import { ScrollView, StyleSheet, View } from 'react-native'
import { useDeviceKit } from '~/core/auth/contract'
import { classifyHost, normalizeServerUrl } from '~/core/config/urlRules'
import { log } from '~/core/log/logger'
import { Button } from '~/ui/Button'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import { useOnboarding } from '../context'
import { SIGNED_OUT_COPY, signedOutReason } from '../copy'
import { useServerSubmit } from '../useServerSubmit'

export function SignedOutScreen() {
  const { deps, draft } = useOnboarding()
  const kit = useDeviceKit()
  const router = useRouter()
  const { c, scheme } = useTheme()
  const roles = tokens.roles[scheme]
  const { busy, errors, submit } = useServerSubmit()

  const notice = draft.signedOut
  if (!notice) return <Redirect href="/server" />
  const origin = draft.existing?.restOrigin ?? null

  const signInAgain = async () => {
    await kit.clearSignedOutNotice().catch(() => {
      log.warn('onboarding', 'could not clear the signed-out notice')
    })
    const check = origin ? normalizeServerUrl(origin, { allowDevHosts: deps.allowDevHosts }) : null
    if (!origin || !check?.ok) {
      router.replace('/server')
      return
    }
    await submit(origin, { host: check.host, home: classifyHost(check.host) === 'home' })
  }

  return (
    <ScrollView
      testID="signedout-screen"
      style={{ backgroundColor: roles.surface }}
      contentContainerStyle={styles.body}
    >
      {/* Paper "Signed out" (v3 board, Live dark a6N4, Live light a6NO): the OnboardingBody heading
          18/28 semibold, the paragraph 16/24 in the look's text, the muted line 14/20 in text 2. */}
      <Text variant="heading" accessibilityRole="header" style={styles.heading}>
        {SIGNED_OUT_COPY.title}
      </Text>
      <Text testID="signedout-reason" style={styles.reason}>
        {signedOutReason(notice.deviceName)}
      </Text>
      <Text style={[styles.kept, { color: roles.text2 }]}>{SIGNED_OUT_COPY.kept}</Text>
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
          onPress={() => void signInAgain()}
        />
      </View>
    </ScrollView>
  )
}

// Paper "Signed out" body: 16 on every side and 16 between its blocks; the button column is 12 apart.
const styles = StyleSheet.create({
  body: { padding: 16, gap: 16 },
  heading: { fontSize: 18, lineHeight: 28, fontWeight: '600' },
  reason: { fontSize: 16, lineHeight: 24 },
  kept: { fontSize: 14, lineHeight: 20 },
  actions: { gap: 12 },
})
