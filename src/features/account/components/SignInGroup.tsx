// Account's "Sign-in" group (device sign-in design 12.1): this phone signs in as a device, with
// its name, permissions and sign-in date, and signs out of it from here. Quiet rows; the device
// id, tokens and codes are never shown.
// The v3 look: the Sign-in section of the boards "Account / Live dark" (a6SV) and "Account / Live
// light" (a6T1) in the Paper file "OpenAlgo Mobile v3" (page "PaO Account"), drawn by the
// AccountBody component (CaEL) from MobileSection (CaE8) and MobileListRow (CaE7), read
// 2026-12-22:
// - The section's micro label is 12 (500) on a 16 dp line, tracked 0.06em, in capitals, in text 3,
//   8 dp over its rows; the rows run full bleed between 1 dp rules above and below in the line
//   colour.
// - The device's lines head the rows in a full-bleed block ("Sign-in info"): 16 dp at the sides, 14
//   above and below, the lines 4 apart, on the surface, a 1 dp rule in the grid colour beneath.
//   "This device" is the block's body line, 16 on a 24 dp line at 400 in the text colour; the
//   device's name is its strong line, 16 on 24 at 600; the permissions and the date are captions,
//   12 on a 16 dp line in text 2; the view-only sentence is a body line, as "This device".
// - "Sign out of this device" is a MobileListRow with tone danger and no trailing mark, the
//   section's last row (no rule of its own): at least 52 dp, 16 dp in at the left and 12 at the
//   right, 8 above and below, 12 between its parts; its "log-out" icon 20 dp in a 24 dp lane and
//   its title 16 (500) on a 24 dp line, both in the loss colour, on the surface.
// Departures, each to keep what the group already promised:
// - A pressed sign-out row takes the raised ground (as it did), which the board does not draw: the
//   loss title keeps 4.5:1 on it in both looks.
// - The sign-out row is at least 52 dp rather than exactly, so a title grown by the OS font is not
//   clipped; the device lines keep their 1.3 cap on the font scale (ux-bar G9).
// - The board's Lucide "log-out" icon is drawn with the platform's glyph (an SF Symbol on iOS, a
//   Material Symbol on Android), as every icon in the app is. Its lane is 24 dp at the least: an
//   Android glyph's box grows with the OS font (src/ui/Icon), and the lane with it.
// - The micro label's 90% width cannot be drawn in React Native, and Paper's Mona Sans is not
//   bundled: the system face stands in.
// If the boards differ, change this and SignInGroup.look.test.tsx.
import { useRouter } from 'expo-router'
import { Pressable, StyleSheet, View } from 'react-native'
import { useAuthState } from '~/core/auth/contract'
import { Icon, type IconName } from '~/ui/Icon'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import { MAX_SCALE, quoted, SIGN_IN_COPY } from '../signIn'

/** The sign-out row's least height (MobileListRow's 52). */
export const SIGN_OUT_MIN_HEIGHT = 52

/** The board's "log-out" icon, as the platform's glyph. */
const SIGN_OUT: IconName = { ios: 'rectangle.portrait.and.arrow.right', android: 'logout' }

/** The sign-in group's colours for one look: literal copies of the board's values. */
export type SignInGroupLook = {
  /** The Account body's ground, behind the lines and the sign-out row. */
  surface: string
  /** A pressed sign-out row's ground (see the departure above). */
  raised: string
  /** The section's rules, above and below its rows. */
  line: string
  /** The rule beneath the device's lines. */
  grid: string
  /** "This device", the device's name and the view-only sentence. */
  text: string
  /** The permissions and the sign-in date. */
  text2: string
  /** The micro label, "Sign-in". */
  text3: string
  /** "Sign out of this device" and its icon. */
  loss: string
}

// From the Sign-in section of the boards (AccountBody CaEL, MobileSection CaE8, MobileListRow
// CaE7) of the Paper file "OpenAlgo Mobile v3", each look's roles of these names (the Foundations
// page's colour tokens, src/ui/v3-tokens.ts).
const SIGN_IN_DARK: SignInGroupLook = {
  surface: '#0a0a0a',
  raised: '#131313',
  line: '#1e1e1e',
  grid: '#141414',
  text: '#f3f3f3',
  text2: '#ababab',
  text3: '#828282',
  loss: '#ff5e5e',
}

const SIGN_IN_LIGHT: SignInGroupLook = {
  surface: '#ffffff',
  raised: '#f6f6f6',
  line: '#e3e3e3',
  grid: '#f0f0f0',
  text: '#0f0f0f',
  text2: '#525252',
  text3: '#6e6e6e',
  loss: '#cd1622',
}

/** The sign-in group's colours for one look (Live light or Live dark). */
export function signInGroupLook(scheme: Scheme): SignInGroupLook {
  return scheme === 'dark' ? SIGN_IN_DARK : SIGN_IN_LIGHT
}

export function SignInGroup() {
  const router = useRouter()
  const a = useAuthState()
  const { scheme } = useTheme()
  const look = signInGroupLook(scheme)
  // null only before the sign-in record has been read
  const device = a.device

  return (
    <View testID="account-signin" style={styles.signin}>
      <Text testID="account-signin-label" style={[styles.label, { color: look.text3 }]}>
        {SIGN_IN_COPY.heading}
      </Text>
      <View
        testID="account-signin-rows"
        style={[styles.rows, { borderTopColor: look.line, borderBottomColor: look.line }]}
      >
        <View
          testID="account-signin-info"
          style={[styles.info, { backgroundColor: look.surface, borderBottomColor: look.grid }]}
        >
          <Text
            testID="account-signin-method"
            maxFontSizeMultiplier={MAX_SCALE}
            style={[styles.body, { color: look.text }]}
          >
            {SIGN_IN_COPY.device}
          </Text>
          {device ? (
            <>
              <Text
                testID="account-device-name"
                maxFontSizeMultiplier={MAX_SCALE}
                style={[styles.strong, { color: look.text }]}
              >
                {quoted(device.name)}
              </Text>
              <Text
                testID="account-device-scopes"
                maxFontSizeMultiplier={MAX_SCALE}
                style={[styles.caption, { color: look.text2 }]}
              >
                {SIGN_IN_COPY.permissions(device.scopes)}
              </Text>
              <Text
                testID="account-device-since"
                maxFontSizeMultiplier={MAX_SCALE}
                style={[styles.caption, { color: look.text2 }]}
              >
                {SIGN_IN_COPY.since(device.signedInAt)}
              </Text>
              {a.viewOnly ? (
                <Text
                  testID="account-device-viewonly"
                  maxFontSizeMultiplier={MAX_SCALE}
                  style={[styles.body, { color: look.text }]}
                >
                  {SIGN_IN_COPY.viewOnly}
                </Text>
              ) : null}
            </>
          ) : null}
        </View>
        {/* Red, and ruled off from the lines over it: it ends this phone's sign-in. The screen it
            opens explains what stays and asks; nothing happens until its own Sign out (UX review
            2026-12-07). */}
        <Pressable
          testID="device-sign-out"
          accessibilityRole="button"
          accessibilityHint="Asks before signing out"
          onPress={() => router.push('/account/sign-out')}
          style={({ pressed }) => [
            styles.row,
            { backgroundColor: pressed ? look.raised : look.surface },
          ]}
        >
          <View style={styles.lane}>
            <Icon testID="icon-device-sign-out" name={SIGN_OUT} size={20} color={look.loss} />
          </View>
          <Text style={[styles.title, styles.rowTitle, { color: look.loss }]}>
            {SIGN_IN_COPY.signOutDevice}
          </Text>
        </Pressable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  // MobileSection: the micro label 8 dp over the rows
  signin: { gap: 8 },
  // MobileSection's micro label: 12 on a 16 dp line, 500, tracked 0.06em, in capitals
  label: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: 0.72,
    textTransform: 'uppercase',
  },
  // MobileSection's rows, full bleed (the screen pads 16): 1 dp rules above and below
  rows: { marginHorizontal: -16, borderTopWidth: 1, borderBottomWidth: 1 },
  // AccountBody's lines block: 16 at the sides, 14 above and below, 4 apart, a rule beneath
  info: { paddingHorizontal: 16, paddingVertical: 14, gap: 4, borderBottomWidth: 1 },
  // the block's body line: 16 on a 24 dp line, 400
  body: { fontSize: 16, lineHeight: 24, fontWeight: '400' },
  // the block's strong line: 16 on a 24 dp line, 600
  strong: { fontSize: 16, lineHeight: 24, fontWeight: '600' },
  // the block's caption: 12 on a 16 dp line
  caption: { fontSize: 12, lineHeight: 16 },
  // MobileListRow's title: 16 on a 24 dp line, 500
  title: { fontSize: 16, lineHeight: 24, fontWeight: '500' },
  // MobileListRow: at least 52 dp, 16 in at the left and 12 at the right, 8 above and below, 12
  // between its parts; the section's last row, so no rule of its own
  row: {
    minHeight: SIGN_OUT_MIN_HEIGHT,
    paddingLeft: 16,
    paddingRight: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  // MobileListRow's icon lane: 24 dp, the 20 dp icon centred in it; on Android the glyph's box
  // grows with the OS font (src/ui/Icon iconBox), and the lane with it
  lane: { minWidth: 24, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { flex: 1, minWidth: 0 },
})
