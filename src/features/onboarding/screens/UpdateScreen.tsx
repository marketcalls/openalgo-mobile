// A server with no device sign-in discovery that names no version at MIN_SERVER_VERSION or later
// (design 7.1 step 2, device-only design 3 and 4.2): the release to update to, what the server
// runs, then how to update it. A server whose discovery answers never comes here, whatever its
// version (owner, 2026-11-29).
// Restyled to the Paper board "Update OpenAlgo" (both looks): a 16 px body on the surface, an 18 px
// heading on 28 px, 16 px paragraphs on 24 px, and the secondary button in its own 12 px lane. Colours
// come from the theme (src/ui/v3-tokens.ts) only.
import { useRouter } from 'expo-router'
import { ScrollView, StyleSheet, View } from 'react-native'
import { Button } from '~/ui/Button'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { useOnboarding } from '../context'
import { COPY, updateVersionText } from '../copy'

export function UpdateScreen() {
  const { draft } = useOnboarding()
  const router = useRouter()
  const { c } = useTheme()
  return (
    <ScrollView
      testID="update-screen"
      style={{ backgroundColor: c.background }}
      contentContainerStyle={styles.body}
    >
      <Text
        testID="update-floor"
        variant="heading"
        style={styles.heading}
        accessibilityRole="header"
      >
        {COPY.updateFloor}
      </Text>
      <Text testID="update-version" style={styles.paragraph}>
        {updateVersionText(draft.tooOldVersion ?? null)}
      </Text>
      <Text style={styles.paragraph}>{COPY.tooOldNative}</Text>
      <Text style={styles.paragraph}>{COPY.tooOldDocker}</Text>
      <View style={styles.actions}>
        <Button
          testID="update-back"
          title="Back"
          variant="secondary"
          onPress={() => router.back()}
        />
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 16 },
  heading: { lineHeight: 28 },
  paragraph: { fontSize: 16, lineHeight: 24 },
  actions: { gap: 12 },
})
