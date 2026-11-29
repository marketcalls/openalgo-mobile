// A server older than MIN_SERVER_VERSION, or one that shows neither a version nor device sign-in
// (design 7.1 step 2, device-only design 3 and 4.2): the floor, what the server runs, then how to
// update it.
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
