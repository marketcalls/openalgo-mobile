// Lost phone (design 7.2, device sign-in design 12.6): a phone signed in with a code is cut off on
// its own, from the web; changing the OpenAlgo password does it for every device when the web's
// Connected devices page is not to hand (device-only design 4.2).
import { ScrollView, StyleSheet, View } from 'react-native'
import { useAuthState } from '~/core/auth/contract'
import { Text } from '~/ui/Text'
import { ScreenHeader } from '../components/ScreenHeader'
import { deviceNameOf, quoted } from '../signIn'

export const LOST_DEVICE_COPY = {
  intro:
    'Signing out on this app needs the phone. Without it, end its sign-in on the OpenAlgo web.',
  title: 'Sign it out on the OpenAlgo web',
  // only this device: never the web's "sign out all devices", which also ends Remote MCP's tokens
  body: (name: string) =>
    `On the OpenAlgo web, open Connected devices and sign out ${quoted(name)}. It stops at once, live feed included. Your API key and other apps are not affected.`,
  password: 'No web access to hand? Changing your OpenAlgo password also signs out every device.',
} as const

export function LostPhoneScreen() {
  const signIn = useAuthState()
  return (
    <ScrollView contentContainerStyle={styles.body}>
      <ScreenHeader title="Lost phone" />
      <Text tone="muted">{LOST_DEVICE_COPY.intro}</Text>
      <View style={styles.step} testID="lost-step-1">
        <Text variant="heading">{LOST_DEVICE_COPY.title}</Text>
        <Text>{LOST_DEVICE_COPY.body(deviceNameOf(signIn))}</Text>
      </View>
      <Text testID="lost-password" tone="muted">
        {LOST_DEVICE_COPY.password}
      </Text>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 16 },
  step: { gap: 4 },
})
