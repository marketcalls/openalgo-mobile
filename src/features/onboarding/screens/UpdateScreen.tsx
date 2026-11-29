// A server with no device sign-in discovery that names no version at MIN_SERVER_VERSION or later
// (design 7.1 step 2, device-only design 3 and 4.2): the release to update to, what the server
// runs, then how to update it. A server whose discovery answers never comes here, whatever its
// version (owner, 2026-11-29).
import { useRouter } from 'expo-router'
import { ScrollView, StyleSheet } from 'react-native'
import { Button } from '~/ui/Button'
import { Text } from '~/ui/Text'
import { useOnboarding } from '../context'
import { COPY, updateVersionText } from '../copy'

export function UpdateScreen() {
  const { draft } = useOnboarding()
  const router = useRouter()
  return (
    <ScrollView contentContainerStyle={styles.body}>
      <Text testID="update-floor" variant="heading" accessibilityRole="header">
        {COPY.updateFloor}
      </Text>
      <Text testID="update-version">{updateVersionText(draft.tooOldVersion ?? null)}</Text>
      <Text>{COPY.tooOldNative}</Text>
      <Text>{COPY.tooOldDocker}</Text>
      <Button testID="update-back" title="Back" variant="secondary" onPress={() => router.back()} />
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 16 },
})
