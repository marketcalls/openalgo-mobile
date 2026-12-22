// Lost phone (design 7.2, device sign-in design 12.6): a phone signed in with a code is cut off on
// its own, from the web; changing the OpenAlgo password does it for every device when the web's
// Connected devices page is not to hand (device-only design 4.2). The screen opens that page at
// this server (`/devices`, OpenAlgo's route for it) and copies this phone's name, to find it in
// the list from another device (UX review 2026-12-07).
// The v3 look: the boards "Lost phone / Live dark" (a703) and "Lost phone / Live light" (a713) in
// the Paper file "OpenAlgo Mobile v3" (page "PaO Account", drawn by the AccountPage component,
// CaEY, page "lost-phone"), read 2026-12-22 (get_jsx and get_computed_styles of a706 and a716):
// - The header is the account sub-screens' (ScreenHeader.tsx). The body is on the surface, 16 dp
//   in, its blocks 16 apart.
// - The lead-in and the password note are 14 on a 20 dp line in text 2.
// - The step's heading is 18 (600) on a 28 dp line in the text colour, in a frame 8 dp down; the
//   paragraph, 16 on a 24 dp line in the text colour, is the body's next child, so the body's 16
//   parts them.
// - "Open Connected devices" is a full-bleed row between 1 dp rules above and below in the line
//   colour: at least 60 dp, 16 dp in on both sides, 12 between its parts, its words centred; the
//   title 16 (500) on a 24 dp line in the text colour over the address, the mono face 12 on a
//   16 dp line in text 3, 2 dp apart; the external-link mark (18) in text 2.
// - Copy device name is the kit's secondary Button (src/ui/Button): the raised plate inside a 1 dp
//   line, radius 6, its word 14 (500) on a 20 dp line in the text colour.
// Departures, each to keep what the screen already promised:
// - The step's heading and paragraph share one View, lost-step-1 (the step's testID, which
//   e2e/README.md names and account.test.tsx reads both words from), 16 apart as the body's gap
//   parts the boards' two children: the same layout, the testID kept as a native view.
// - A pressed row takes the raised ground (as it did), which the boards do not draw: every word and
//   the mark on the row keep 4.5:1 on it in both looks.
// - The row is at least 60 dp rather than exactly, so words grown by the OS font wrap instead of
//   clipping; its 8 dp above and below are the boards' own at 1.0 (42 dp of words centred in 58
//   inside the rules) and keep grown words off the rules. Copy device name is the app's 48 dp
//   Button, where the boards' plate is 44.
// - The external-link mark keeps the platform's glyph (the boards draw an 18 dp outline).
// - Paper sets Mona Sans and Geist Mono, which the app does not bundle: the system face and the
//   platform's mono stand in.
// If the boards differ, change this and LostPhoneScreen.look.test.tsx.
import * as Clipboard from 'expo-clipboard'
import { useState } from 'react'
import { Linking, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useAuthState } from '~/core/auth/contract'
import { log } from '~/core/log/logger'
import { useServices } from '~/core/services/services'
import { Button } from '~/ui/Button'
import { Icon, type IconName } from '~/ui/Icon'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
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

const EXTERNAL: IconName = { ios: 'arrow.up.right.square', android: 'open_in_new' }

// The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in.
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** The Connected devices row's least height: the boards' 60, at least 44. */
export const ROW_MIN_HEIGHT = 60

/** Lost phone's colours for one look: literal copies of the specs' values. */
export type LostPhoneLook = {
  /** The body's ground, and the Connected devices row at rest. */
  surface: string
  /** A pressed row's ground (see the departure above), and Copy device name's plate. */
  raised: string
  /** The rules above and below the row, and Copy device name's edge. */
  line: string
  /** The step's heading and paragraph, the row's title, and Copy device name's word. */
  text: string
  /** The lead-in, the password note, and the row's external-link mark. */
  text2: string
  /** The row's address. */
  text3: string
}

// From the boards a703 (Live dark) and a713 (Live light) of the Paper file "OpenAlgo Mobile v3":
// each look's roles of these names (the Foundations page's colour tokens, src/ui/v3-tokens.ts).
const LOST_DARK: LostPhoneLook = {
  surface: '#0a0a0a',
  raised: '#131313',
  line: '#1e1e1e',
  text: '#f3f3f3',
  text2: '#ababab',
  text3: '#828282',
}

const LOST_LIGHT: LostPhoneLook = {
  surface: '#ffffff',
  raised: '#f6f6f6',
  line: '#e3e3e3',
  text: '#0f0f0f',
  text2: '#525252',
  text3: '#6e6e6e',
}

/** Lost phone's colours for one look (Live light or Live dark). */
export function lostPhoneLook(scheme: Scheme): LostPhoneLook {
  return scheme === 'dark' ? LOST_DARK : LOST_LIGHT
}

/** The Connected devices row's ground: the surface, or the raised ground while pressed. */
export const rowGround = (look: LostPhoneLook, pressed: boolean): string =>
  pressed ? look.raised : look.surface

export function LostPhoneScreen() {
  const signIn = useAuthState()
  const s = useServices()
  const { scheme } = useTheme()
  const look = lostPhoneLook(scheme)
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
  const note = [styles.note, { color: look.text2 }]

  return (
    <ScrollView
      testID="lost-phone"
      style={{ backgroundColor: look.surface }}
      contentContainerStyle={styles.body}
    >
      <ScreenHeader title="Lost phone" />
      <Text testID="lost-intro" style={note}>
        {LOST_DEVICE_COPY.intro}
      </Text>
      <View style={styles.step} testID="lost-step-1">
        <Text testID="lost-step-title" style={[styles.heading, { color: look.text }]}>
          {LOST_DEVICE_COPY.title}
        </Text>
        <Text testID="lost-step-body" style={[styles.paragraph, { color: look.text }]}>
          {LOST_DEVICE_COPY.body(name)}
        </Text>
      </View>
      {/* a link: the browser opens the page, and a screen reader is told so */}
      <Pressable
        testID="lost-open-devices"
        accessibilityRole="link"
        accessibilityHint="Opens in the browser"
        onPress={openDevices}
        style={({ pressed }) => [
          styles.row,
          {
            backgroundColor: rowGround(look, pressed),
            borderTopColor: look.line,
            borderBottomColor: look.line,
          },
        ]}
      >
        <View style={styles.rowText}>
          <Text testID="lost-open-devices-title" style={[styles.rowTitle, { color: look.text }]}>
            {LOST_DEVICE_COPY.open}
          </Text>
          <Text testID="lost-open-devices-address" style={[styles.address, { color: look.text3 }]}>
            {devicesUrl(s.profile.get().restOrigin)}
          </Text>
        </View>
        <Icon testID="lost-open-devices-external" name={EXTERNAL} size={18} color={look.text2} />
      </Pressable>
      {signIn.device ? (
        <Button
          testID="lost-copy-name"
          title={copied ? LOST_DEVICE_COPY.copied : LOST_DEVICE_COPY.copy}
          variant="secondary"
          onPress={() => void copyName()}
        />
      ) : null}
      <Text testID="lost-password" style={note}>
        {LOST_DEVICE_COPY.password}
      </Text>
    </ScrollView>
  )
}

const BODY_GAP = 16

const styles = StyleSheet.create({
  // the body on the surface, 16 dp in, its blocks 16 apart
  body: { padding: 16, gap: BODY_GAP },
  // the boards' note: 14 on a 20 dp line
  note: { fontSize: 14, lineHeight: 20 },
  // the heading and the paragraph, parted as the body parts its blocks (see the departures)
  step: { gap: BODY_GAP },
  // the heading: 18 on a 28 dp line, 600, its frame 8 dp down
  heading: { fontSize: 18, lineHeight: 28, fontWeight: '600', paddingTop: 8 },
  // the kit's paragraph: 16 on a 24 dp line
  paragraph: { fontSize: 16, lineHeight: 24 },
  // the boards' row, full bleed (the screen pads 16; the row's own 16 sits at the edge, its text in
  // line with the heading over it): at least 60 dp, 16 in on both sides, 8 above and below (the
  // boards' centring at 1.0), 12 between its parts, between 1 dp rules
  row: {
    minHeight: ROW_MIN_HEIGHT,
    marginHorizontal: -16,
    paddingLeft: 16,
    paddingRight: 16,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderTopWidth: 1,
    borderBottomWidth: 1,
  },
  // the title over its detail, 2 dp apart
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  // MobileListRow's title: 16 on a 24 dp line, 500
  rowTitle: { fontSize: 16, lineHeight: 24, fontWeight: '500' },
  // the address under the title: the mono face, 12 on a 16 dp line
  address: { fontFamily: MONO_FONT, fontSize: 12, lineHeight: 16 },
})
