// "Device sign-in is turned off on this server" and its kin (device-only design 4.1): a server that
// passed the probe but cannot sign this phone in, with why and what to change there. The app signs
// in only with device sign-in, so there is no other way in: "Check again" runs the server step at
// the same address (routed as the server screen's), "Change address" goes back to it.
import { Redirect, useRouter } from 'expo-router'
import { useRef } from 'react'
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { classifyHost } from '~/core/config/urlRules'
import { Button } from '~/ui/Button'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { useOnboarding } from '../context'
import { DEVICE_OFF_COPY, type DeviceOffVariant, deviceOffText, deviceOffVariant } from '../copy'
import { useServerSubmit } from '../useServerSubmit'

/** The .env line as it is typed: a monospace face, as the device code's. */
const ENV_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

export function DeviceOffScreen() {
  const { draft } = useOnboarding()
  const router = useRouter()
  const { c } = useTheme()
  const { busy, errors, submit } = useServerSubmit()
  // While "Check again" moves on to the device screen the draft already says `on`: the screen
  // keeps what it showed until it is replaced.
  const shown = useRef<DeviceOffVariant | null>(null)

  const server = draft.server
  const variant = server
    ? deviceOffVariant(server.device, { url: server.url, version: server.caps.version })
    : null
  if (variant) shown.current = variant
  const v = variant ?? shown.current
  if (!server || !v) return <Redirect href="/server" />
  const text = deviceOffText(v)

  const checkAgain = () =>
    void submit(
      server.url,
      { host: server.host, home: classifyHost(server.host) === 'home' },
      { nav: 'replace', here: '/device-off' },
    )

  return (
    <ScrollView testID="device-off-screen" contentContainerStyle={styles.body}>
      <Text testID="device-off-reason" variant="heading" accessibilityRole="header">
        {text.reason}
      </Text>
      <Text testID="device-off-fix">{text.fix}</Text>
      {text.env ? (
        <Text
          testID="device-off-env"
          variant="mono"
          selectable
          style={[styles.env, { backgroundColor: c.muted, color: c.foreground }]}
        >
          {text.env}
        </Text>
      ) : null}
      {errors.map((line) => (
        <Text key={line} style={{ color: c.destructive }}>
          {line}
        </Text>
      ))}
      <View style={styles.actions}>
        <Button
          testID="device-off-check"
          title={DEVICE_OFF_COPY.check}
          loading={busy}
          onPress={checkAgain}
        />
        <Button
          testID="device-off-back"
          title={DEVICE_OFF_COPY.back}
          variant="secondary"
          disabled={busy}
          onPress={() => router.dismissTo('/server')}
        />
        <Pressable
          testID="device-off-help"
          accessibilityRole="link"
          onPress={() => router.push('/help')}
          style={styles.link}
        >
          <Text style={styles.linkLabel}>{DEVICE_OFF_COPY.help}</Text>
        </Pressable>
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 16 },
  env: { fontFamily: ENV_FONT, borderRadius: 6, padding: 8 },
  actions: { gap: 12 },
  link: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  linkLabel: { fontWeight: '600', textDecorationLine: 'underline' },
})
