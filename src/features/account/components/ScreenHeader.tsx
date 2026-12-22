// The back header the account sub-screens share: Server settings, Sign out of this device, Lost
// phone, One-tap trading and Diagnostics (the app group's stack hides it by default).
// The v3 look is the "MobileHeader" component (CaE1) at size "screen" with back, which heads the
// boards "Server settings", "Sign out", "Lost phone", "One-tap trading" and "Diagnostics" (Live dark
// and Live light, Paper file "OpenAlgo Mobile v3", page "PaO Account"): the header on the canvas
// ground, Back's chevron and the 18 (600) title in the text colour. The body under it stays on the
// surface, which the app group's stack already lays (contentStyle).
// Departures, each because the header is the platform's native stack header:
// - The board's 1 dp rule under the header, in the line colour, is not drawn: a native header takes
//   no border, and the stack's own shadow (Android's elevation, iOS's grey hairline) is not the
//   board's rule. The canvas header over the surface body marks the edge instead.
// - The header's height (the board's 56) is the platform's, and so is Back (a 44 dp target or more,
//   with its iOS label, whose words are the platform's): only their colour is the board's.
// - iOS always centres a native title; Android sets it at the start, as the board does.
// - Paper sets Mona Sans, which the app does not bundle: the system face stands in.
// - The header's badges slot (its default a LIVE plate) is not drawn: these screens show no status
//   badges today, and the skin adds no words.
import { Stack } from 'expo-router'
import { type Scheme, useTheme } from '~/ui/theme'

/** The sub-screen header's colours for one look: literal copies of the board's values. */
export type ScreenHeaderLook = {
  /** The header's ground. */
  canvas: string
  /** Back's chevron (and its iOS label) and the title. */
  text: string
}

// From the MobileHeader component (CaE1: 56 high, canvas ground, bottom hairline; size "screen"
// sets the title 18) as the registry of the Paper file "OpenAlgo Mobile v3" describes it
// (openalgo-mobile-design/registry/mobile-kit.json), with the Foundations page's colour tokens
// (src/ui/v3-tokens.ts). The boards themselves (Server settings a6ZL / a70R, Sign out a6ZR / a70X,
// Lost phone a703 / a713, One-tap trading a709 / a719, Diagnostics a70F / a71F) could not be read
// when this was written: Paper did not answer for the file. If they differ, change this and its
// .look.test.
const HEADER_DARK: ScreenHeaderLook = {
  canvas: '#040404',
  text: '#f3f3f3',
}

const HEADER_LIGHT: ScreenHeaderLook = {
  canvas: '#f5f5f5',
  text: '#0f0f0f',
}

/** The sub-screen header's colours for one look (Live light or Live dark). */
export function screenHeaderLook(scheme: Scheme): ScreenHeaderLook {
  return scheme === 'dark' ? HEADER_DARK : HEADER_LIGHT
}

/** The pushed-screen title (MobileHeader, size "screen"): 18, semibold, as the order book's. */
export const SCREEN_TITLE = { fontSize: 18, fontWeight: '600' } as const

/** The back header the account sub-screens share (the app group's stack hides it by default). */
export function ScreenHeader({ title }: { title: string }) {
  const { scheme } = useTheme()
  const look = screenHeaderLook(scheme)
  return (
    <Stack.Screen
      options={{
        headerShown: true,
        title,
        headerStyle: { backgroundColor: look.canvas },
        headerTintColor: look.text,
        headerTitleStyle: { ...SCREEN_TITLE, color: look.text },
        headerShadowVisible: false,
      }}
    />
  )
}
