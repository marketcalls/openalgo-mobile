// OpenAlgo Desktop without device sign-in (owner 2026-11-30): it answers as OpenAlgo does, but the
// app signs in only with device sign-in, which Desktop does not offer yet. The screen says so, that
// it is coming in an OpenAlgo Desktop update, and that the full OpenAlgo screens are in the phone's
// browser meanwhile, at the address as typed (Desktop's port is its own): "Open in browser" opens
// it there. "Check again" runs the server step at that address (routed as the server screen's: on
// to the code once Desktop offers device sign-in, or to /device-off while it is switched off),
// "Change address" goes back to it. Nothing here names web's floor or its update steps.
import { Redirect, useRouter } from 'expo-router'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { classifyHost } from '~/core/config/urlRules'
import { openServerPage } from '~/market/session'
import { Button } from '~/ui/Button'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { useOnboarding } from '../context'
import { DESKTOP_COPY, desktopBrowserLine, desktopNotYetFix } from '../copy'
import { useServerSubmit } from '../useServerSubmit'

export function DesktopNotYetScreen() {
  const { draft } = useOnboarding()
  const router = useRouter()
  const { c } = useTheme()
  const { busy, errors, submit } = useServerSubmit()

  const desktop = draft.desktop
  if (!desktop) return <Redirect href="/server" />

  const checkAgain = () =>
    void submit(
      desktop.url,
      { host: desktop.host, home: classifyHost(desktop.host) === 'home' },
      { nav: 'replace', here: '/desktop-not-yet' },
    )

  return (
    <ScrollView
      testID="desktop-not-yet"
      style={{ backgroundColor: c.background }}
      contentContainerStyle={styles.body}
    >
      {/* Paper "OpenAlgo Desktop / Live light" (a751) and "/ Live dark" (a74T): the OnboardingBody
          heading 18/28 semibold, the two paragraphs 16/24 regular, all in the look's text colour,
          then the three buttons stacked 12 apart and the Setup help link 14/20 medium. */}
      <Text
        testID="desktop-not-yet-reason"
        variant="heading"
        accessibilityRole="header"
        style={styles.heading}
      >
        {DESKTOP_COPY.reason}
      </Text>
      <Text testID="desktop-not-yet-fix" style={styles.paragraph}>
        {desktopNotYetFix(desktop.version)}
      </Text>
      <Text testID="desktop-not-yet-browser" style={styles.paragraph}>
        {desktopBrowserLine(desktop.url)}
      </Text>
      {errors.map((line) => (
        <Text key={line} style={{ color: c.destructive }}>
          {line}
        </Text>
      ))}
      <View style={styles.actions}>
        <Button
          testID="desktop-not-yet-open"
          title={DESKTOP_COPY.open}
          variant="secondary"
          onPress={() => openServerPage(desktop.url, '/')}
        />
        <Button
          testID="desktop-not-yet-check"
          title={DESKTOP_COPY.check}
          loading={busy}
          onPress={checkAgain}
        />
        <Button
          testID="desktop-not-yet-back"
          title={DESKTOP_COPY.back}
          variant="secondary"
          disabled={busy}
          onPress={() => router.dismissTo('/server')}
        />
        <Pressable
          testID="desktop-not-yet-help"
          accessibilityRole="link"
          onPress={() => router.push('/help')}
          style={styles.link}
        >
          <Text style={styles.linkLabel}>{DESKTOP_COPY.help}</Text>
        </Pressable>
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 16 },
  heading: { fontSize: 18, lineHeight: 28, fontWeight: '600' },
  paragraph: { fontSize: 16, lineHeight: 24 },
  actions: { gap: 12 },
  // Paper's link row: 44 high, the label 14/20 medium underlined.
  link: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  linkLabel: { fontSize: 14, lineHeight: 20, fontWeight: '500', textDecorationLine: 'underline' },
})
