// Account's "Sign-in" group (device sign-in design 12.1): this phone signs in as a device, with
// its name, permissions and sign-in date, and signs out of it from here. Quiet rows; the device
// id, tokens and codes are never shown.
// The v3 look: the boards "Account / Live dark" (a6SV) and "Account / Live light" (a6T1) in the
// Paper file "OpenAlgo Mobile v3" (page "PaO Account", drawn by the AccountBody component, CaEL)
// could not be read when this was written: Paper did not answer for the file. So the group follows
// the closest component specs in the file's registry (openalgo-mobile-design/registry/
// mobile-kit.json), with the values earlier areas read from those components in Paper:
// - The group is a "MobileSection" (CaE8): its micro label is 12 (500) on a 16 dp line, tracked
//   0.06em, in capitals, in text 3 (as the Tools tab reads it), 8 dp over the lines; its row sits
//   between 1 dp rules above and below in the line colour, full bleed.
// - The device's lines under the label read as a row's parts: "This device" as a
//   "MobileListRow" (CaE7) title, 16 (500) on a 24 dp line in the text colour (as the arbitrage
//   filters read it); the name and the view-only sentence as the kit's paragraph, 16 on a 24 dp
//   line in the text colour ("SetupHelpBody", CaF2, as the chart setup sheet reads it); the
//   permissions and the date as a row's line under its title, 12 on a 16 dp line in text 2 (the
//   tool row's, "ToolsBody" CaEM).
// - "Sign out of this device" is a "MobileListRow" with tone danger and no trailing mark: at least
//   52 dp, 16 dp in at the left and 12 at the right, its title 16 (500) on a 24 dp line in the loss
//   colour, on the surface.
// Departures, each to keep what the group already promised:
// - A pressed sign-out row takes the raised ground (as it did), which the spec does not draw: the
//   loss title keeps 4.5:1 on it in both looks.
// - The sign-out row is at least 52 dp rather than exactly, so a title grown by the OS font is not
//   clipped; the device lines keep their 1.3 cap on the font scale (ux-bar G9).
// - The micro label's 90% width cannot be drawn in React Native, and Paper's Mona Sans is not
//   bundled: the system face stands in.
// If the boards differ, change this and SignInGroup.look.test.tsx.
import { useRouter } from 'expo-router'
import { Pressable, StyleSheet, View } from 'react-native'
import { useAuthState } from '~/core/auth/contract'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import { MAX_SCALE, quoted, SIGN_IN_COPY } from '../signIn'

/** The sign-out row's least height (MobileListRow's 52). */
export const SIGN_OUT_MIN_HEIGHT = 52

/** The sign-in group's colours for one look: literal copies of the spec's values. */
export type SignInGroupLook = {
  /** The Account body's ground, behind the lines and the sign-out row. */
  surface: string
  /** A pressed sign-out row's ground (see the departure above). */
  raised: string
  /** The rules above and below the sign-out row. */
  line: string
  /** "This device", the device's name and the view-only sentence. */
  text: string
  /** The permissions and the sign-in date. */
  text2: string
  /** The micro label, "Sign-in". */
  text3: string
  /** "Sign out of this device". */
  loss: string
}

// From the components MobileSection (CaE8), MobileListRow (CaE7), SetupHelpBody (CaF2) and
// ToolsBody (CaEM) of the Paper file "OpenAlgo Mobile v3", each look's roles of these names (the
// Foundations page's colour tokens, src/ui/v3-tokens.ts).
const SIGN_IN_DARK: SignInGroupLook = {
  surface: '#0a0a0a',
  raised: '#131313',
  line: '#1e1e1e',
  text: '#f3f3f3',
  text2: '#ababab',
  text3: '#828282',
  loss: '#ff5e5e',
}

const SIGN_IN_LIGHT: SignInGroupLook = {
  surface: '#ffffff',
  raised: '#f6f6f6',
  line: '#e3e3e3',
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
      <View style={styles.group}>
        <Text testID="account-signin-label" style={[styles.label, { color: look.text3 }]}>
          {SIGN_IN_COPY.heading}
        </Text>
        <Text
          testID="account-signin-method"
          maxFontSizeMultiplier={MAX_SCALE}
          style={[styles.title, { color: look.text }]}
        >
          {SIGN_IN_COPY.device}
        </Text>
        {device ? (
          <>
            <Text
              testID="account-device-name"
              maxFontSizeMultiplier={MAX_SCALE}
              style={[styles.paragraph, { color: look.text }]}
            >
              {quoted(device.name)}
            </Text>
            <Text
              testID="account-device-scopes"
              maxFontSizeMultiplier={MAX_SCALE}
              style={[styles.line, { color: look.text2 }]}
            >
              {SIGN_IN_COPY.permissions(device.scopes)}
            </Text>
            <Text
              testID="account-device-since"
              maxFontSizeMultiplier={MAX_SCALE}
              style={[styles.line, { color: look.text2 }]}
            >
              {SIGN_IN_COPY.since(device.signedInAt)}
            </Text>
            {a.viewOnly ? (
              <Text
                testID="account-device-viewonly"
                maxFontSizeMultiplier={MAX_SCALE}
                style={[styles.paragraph, { color: look.text }]}
              >
                {SIGN_IN_COPY.viewOnly}
              </Text>
            ) : null}
          </>
        ) : null}
      </View>
      {/* Red and ruled off: it ends this phone's sign-in. The screen it opens explains what
          stays and asks; nothing happens until its own Sign out (UX review 2026-12-07). */}
      <Pressable
        testID="device-sign-out"
        accessibilityRole="button"
        accessibilityHint="Asks before signing out"
        onPress={() => router.push('/account/sign-out')}
        style={({ pressed }) => [
          styles.row,
          {
            backgroundColor: pressed ? look.raised : look.surface,
            borderTopColor: look.line,
            borderBottomColor: look.line,
          },
        ]}
      >
        <Text style={[styles.title, styles.rowTitle, { color: look.loss }]}>
          {SIGN_IN_COPY.signOutDevice}
        </Text>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  // the Account screen's gap between a group's lines and its rows (AccountScreen `body`)
  signin: { gap: 20 },
  // the micro label 8 dp over the lines, and the lines 8 apart
  group: { gap: 8 },
  // MobileSection's micro label: 12 on a 16 dp line, 500, tracked 0.06em, in capitals
  label: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: 0.72,
    textTransform: 'uppercase',
  },
  // MobileListRow's title: 16 on a 24 dp line, 500
  title: { fontSize: 16, lineHeight: 24, fontWeight: '500' },
  // the kit's paragraph: 16 on a 24 dp line
  paragraph: { fontSize: 16, lineHeight: 24 },
  // a row's line under its title: 12 on a 16 dp line
  line: { fontSize: 12, lineHeight: 16 },
  // MobileListRow, full bleed (the screen pads 16, the row's own 16 sits at the edge, its title in
  // line with the lines over it): at least 52 dp, 16 in at the left and 12 at the right, between
  // the section's 1 dp rules
  row: {
    minHeight: SIGN_OUT_MIN_HEIGHT,
    marginHorizontal: -16,
    paddingLeft: 16,
    paddingRight: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: 1,
    borderBottomWidth: 1,
  },
  rowTitle: { flex: 1 },
})
