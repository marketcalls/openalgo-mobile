// Help's "Using the app" (UX review 2026-12-07): the five questions a new user asks, answered in
// a sentence or two, ahead of the setup matrix. Plain copy, no hooks beyond the look: the help route
// passes it to the setup help screen, which gives it its heading and its place in the contents.
// The v3 look: the boards "Help & about / Live dark" (a6ZX) and "Help & about / Live light" (a71R)
// in the Paper file "OpenAlgo Mobile v3" (page "PaO Account", drawn by the AccountPage component,
// CaEY, page "help") could not be read when this was written: Paper did not answer for the file. So
// the section follows the closest component spec, "SetupHelpBody" (CaF2), the setup help body the
// Help & about board extends, with the values SetupHelpScreen.tsx read from its boards ("Setup
// help", a74H dark and a74N light):
// - The section sits in the help body, on the surface, under its 18 (600) heading on a 28 dp line
//   (SetupHelpScreen draws both).
// - Each answer is the kit's paragraph: 16 on a 24 dp line in the text colour.
// - Each question is that paragraph at the kit's semibold, 600, in the text colour: the inventory
//   draws the question semibold over body text (recon 3.8).
// - The pairs stay 16 dp apart and a question 4 dp over its answer, as they were (recon 3.8).
// Departures:
// - Paper sets Mona Sans, which the app does not bundle: the system face stands in.
// - The words grow with the OS font, uncapped, as they did: the section is reading matter in a
//   scrolling body, so a larger font wraps the lines and never clips them.
// If the boards differ, change this and UsingTheApp.look.test.tsx.
import { StyleSheet, View } from 'react-native'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'

export const USING_THE_APP: readonly { q: string; a: string }[] = [
  {
    q: 'How does this phone sign in?',
    a: "With a short code you approve on your OpenAlgo web, at its /device page. The phone never holds your API key, and the web's Connected devices page lists it and can sign it out.",
  },
  {
    q: 'What does View only mean?',
    a: 'The phone was signed in without Trading ticked: it shows prices, charts, orders and positions, but it cannot place, change or cancel an order. To trade here, sign out of this device and sign in again with Trading ticked.',
  },
  {
    q: 'LIVE or ANALYZE?',
    a: "LIVE sends orders to your broker. ANALYZE is OpenAlgo's sandbox: orders are simulated on your server and nothing reaches the broker. The badge at the top shows which one is on; switch it on the OpenAlgo web.",
  },
  {
    q: 'How do I open a chart?',
    a: 'Tap a symbol in the watchlist or in search, then Chart. Its history and live prices come from your OpenAlgo server. BUY and SELL on the chart open the order ticket, unless One-tap trading is on (Account, One-tap trading).',
  },
  {
    q: 'Where do my orders go?',
    a: "To your OpenAlgo server, which places them with your broker in LIVE, or in its sandbox in ANALYZE. Each one is reviewed on the ticket before it is sent, unless One-tap trading is on. The Orders tab lists them, with the day's trades and GTT orders.",
  },
]

/** The "Using the app" section's colours for one look: literal copies of the spec's values. */
export type UsingTheAppLook = {
  /** The help body's ground, behind every question and answer (SetupHelpScreen lays it). */
  surface: string
  /** The questions and the answers. */
  text: string
}

// From the SetupHelpBody component (CaF2) of the Paper file "OpenAlgo Mobile v3", as read on the
// "Setup help" boards (a74H, a74N): each look's roles of these names (the Foundations page's colour
// tokens, src/ui/v3-tokens.ts).
const USING_DARK: UsingTheAppLook = {
  surface: '#0a0a0a',
  text: '#f3f3f3',
}

const USING_LIGHT: UsingTheAppLook = {
  surface: '#ffffff',
  text: '#0f0f0f',
}

/** The "Using the app" section's colours for one look (Live light or Live dark). */
export function usingTheAppLook(scheme: Scheme): UsingTheAppLook {
  return scheme === 'dark' ? USING_DARK : USING_LIGHT
}

export function UsingTheApp() {
  const { scheme } = useTheme()
  const look = usingTheAppLook(scheme)
  return (
    <View testID="using-the-app" style={styles.list}>
      {USING_THE_APP.map(({ q, a }) => (
        <View key={q} testID="using-the-app-item" style={styles.item}>
          <Text style={[styles.q, { color: look.text }]}>{q}</Text>
          <Text style={[styles.a, { color: look.text }]}>{a}</Text>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  // the pairs 16 dp apart, a question 4 dp over its answer
  list: { gap: 16 },
  item: { gap: 4 },
  // the kit's paragraph at semibold: 16 on a 24 dp line, 600
  q: { fontSize: 16, lineHeight: 24, fontWeight: '600' },
  // the kit's paragraph: 16 on a 24 dp line
  a: { fontSize: 16, lineHeight: 24 },
})
