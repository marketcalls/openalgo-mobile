// Lost phone (design 7.2, device sign-in design 12.6): a phone signed in with a code is cut off on
// its own, from the web; changing the OpenAlgo password does it for every device when the web's
// Connected devices page is not to hand (device-only design 4.2). The screen opens that page at
// this server (`/devices`, OpenAlgo's route for it) and copies this phone's name, to find it in
// the list from another device (UX review 2026-12-07).
import * as Clipboard from 'expo-clipboard'
import { useState } from 'react'
import { Linking, ScrollView, StyleSheet, View } from 'react-native'
import { useAuthState } from '~/core/auth/contract'
import { log } from '~/core/log/logger'
import { useServices } from '~/core/services/services'
import { Button } from '~/ui/Button'
import { ListRow } from '~/ui/ListRow'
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
  open: 'Open Connected devices',
  copy: 'Copy device name',
  copied: 'Copied',
} as const

/** The web's Connected devices page at `origin`. */
export const devicesUrl = (origin: string) => `${origin.replace(/\/+$/, '')}/devices`

export function LostPhoneScreen() {
  const signIn = useAuthState()
  const s = useServices()
  const [copied, setCopied] = useState(false)
  const name = deviceNameOf(signIn)

  const openDevices = () => {
    Linking.openURL(devicesUrl(s.profile.get().restOrigin)).catch((e) =>
      log.warn('account', 'could not open Connected devices', e),
    )
  }
  const copyName = async () => {
    await Clipboard.setStringAsync(name)
    setCopied(true)
  }

  return (
    <ScrollView contentContainerStyle={styles.body}>
      <ScreenHeader title="Lost phone" />
      <Text tone="muted">{LOST_DEVICE_COPY.intro}</Text>
      <View style={styles.step} testID="lost-step-1">
        <Text variant="heading">{LOST_DEVICE_COPY.title}</Text>
        <Text>{LOST_DEVICE_COPY.body(name)}</Text>
      </View>
      <View style={styles.rows}>
        <ListRow
          testID="lost-open-devices"
          title={LOST_DEVICE_COPY.open}
          subtitle={devicesUrl(s.profile.get().restOrigin)}
          accessory="external"
          separated
          onPress={openDevices}
        />
      </View>
      {signIn.device ? (
        <Button
          testID="lost-copy-name"
          title={copied ? LOST_DEVICE_COPY.copied : LOST_DEVICE_COPY.copy}
          variant="secondary"
          onPress={() => void copyName()}
        />
      ) : null}
      <Text testID="lost-password" tone="muted">
        {LOST_DEVICE_COPY.password}
      </Text>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 16 },
  step: { gap: 4 },
  // the screen pads 16; the row's own 16 sits at the edge, its text in line with the headings
  rows: { marginHorizontal: -16 },
})
