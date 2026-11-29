// Lost phone (design 7.2): the steps that cut a lost phone off, in the order that works. A device
// signed in with a code is cut off on its own, from the web (device sign-in design 12.6).
import { ScrollView, StyleSheet, View } from 'react-native'
import { useAuthState } from '~/core/auth/contract'
import { Text } from '~/ui/Text'
import { ScreenHeader } from '../components/ScreenHeader'
import { deviceNameOf, quoted } from '../signIn'

export const LOST_PHONE_STEPS = [
  {
    title: 'Regenerate the API key on the OpenAlgo web',
    body: 'This breaks other API clients, such as scripts and strategies, until each is updated with the new key.',
  },
  {
    title: 'Log out of the broker, or restart OpenAlgo',
    body: 'Live-feed sessions that are already open stay connected until the broker session ends or the server restarts.',
  },
] as const

export const LOST_DEVICE_COPY = {
  intro:
    'Signing out on this app needs the phone. Without it, end its sign-in on the OpenAlgo web.',
  title: 'Sign it out on the OpenAlgo web',
  // only this device: never the web's "sign out all devices", which also ends Remote MCP's tokens
  body: (name: string) =>
    `On the OpenAlgo web, open Connected devices and sign out ${quoted(name)}. It stops at once, live feed included. Your API key and other apps are not affected.`,
  keyNote:
    'Device sign-in avoids this: a phone signed in with a code can be signed out on its own.',
} as const

export function LostPhoneScreen() {
  const signIn = useAuthState()
  if (signIn.method === 'device') {
    return (
      <ScrollView contentContainerStyle={styles.body}>
        <ScreenHeader title="Lost phone" />
        <Text tone="muted">{LOST_DEVICE_COPY.intro}</Text>
        <View style={styles.step} testID="lost-step-1">
          <Text variant="heading">{LOST_DEVICE_COPY.title}</Text>
          <Text>{LOST_DEVICE_COPY.body(deviceNameOf(signIn))}</Text>
        </View>
      </ScrollView>
    )
  }
  return (
    <ScrollView contentContainerStyle={styles.body}>
      <ScreenHeader title="Lost phone" />
      <Text tone="muted">
        Signing out on this app only removes the key from this phone. To cut a lost phone off, do
        these two steps in order.
      </Text>
      {LOST_PHONE_STEPS.map((step, i) => (
        <View key={step.title} style={styles.step} testID={`lost-step-${i + 1}`}>
          <Text variant="heading">{`${i + 1}. ${step.title}`}</Text>
          <Text>{step.body}</Text>
        </View>
      ))}
      <Text tone="muted">{LOST_DEVICE_COPY.keyNote}</Text>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 16 },
  step: { gap: 4 },
})
