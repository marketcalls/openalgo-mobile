// What the chart has to say, in flow between the chart and the bar (0.3.0 global constraints,
// Layout): the broker banner, the polling note, a LIVE surprise, the Semi-Auto banners, a write's
// outcome. Nothing here covers the plot.
// The v3 look: no board draws the notices (the boards "Chart / Live dark" and "Chart / Live light",
// Paper file "OpenAlgo Mobile v3", page "PaL Chart", show the chart meeting the bar), so the band
// follows the closest spec, the "ShellBanner" component (CaF0) as the board "Watchlist / Live dark
// / Banners" stacks it, on the chart boards' own ground: the band sits on the screen body's surface
// ground (MobileScreen, CaE2, "Body") and is ruled off from what it meets by the banner's 1 dp line
// in the line colour. An empty band draws nothing and takes no height, so the chart meets the bar
// as the boards draw it. Departures, each to keep what the notices already promised:
// - The ShellBanner's line runs under each banner, between it and the content below; here the
//   content (the plot) is above, so the band draws one line along its top edge instead.
// - The line lies under the notices: a notice that paints its own ground (a banner, the LIVE
//   surprise, an outcome) covers it and keeps its colours whole; it shows where the band's bare
//   ground meets the plot (the polling note, the gap above a boxed notice).
// The banners' own v3 look (the raised ground, the 3 dp tone rule, the icon, the 14 text and 600
// action words) is not drawn here: the notices are the shared SessionBanner, LiveSurpriseNotice
// and OutcomeLine (src/market/components) and the chart screen's polling note.
import type { JSX, ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { type Scheme, useTheme } from '~/ui/theme'

/** The notices band's colours for one look: literal copies of the board's values. */
export type ChartNoticesLook = {
  /** The band's ground: the screen body's. */
  surface: string
  /** The 1 dp line along the band's top edge, where it meets the chart. */
  line: string
}

// Read from the Paper file "OpenAlgo Mobile v3": the body of board "Chart / Live light" (a6TR; body
// a6TS.f) and "Chart / Live dark" (a6TJ; body a6TK.f), and the ShellBanner's line (CaF0; on board
// "Watchlist / Live dark / Banners", a723), each look's line role.
const CHART_NOTICES_LIGHT: ChartNoticesLook = {
  surface: '#ffffff',
  line: '#e3e3e3',
}

const CHART_NOTICES_DARK: ChartNoticesLook = {
  surface: '#0a0a0a',
  line: '#1e1e1e',
}

/** The notices band's colours for one look (Live light or Live dark). */
export function chartNoticesLook(scheme: Scheme): ChartNoticesLook {
  return scheme === 'dark' ? CHART_NOTICES_DARK : CHART_NOTICES_LIGHT
}

export function ChartNotices(p: { children: ReactNode }): JSX.Element {
  const { scheme } = useTheme()
  const look = chartNoticesLook(scheme)
  return (
    <View testID="chart-notices" style={[styles.wrap, { backgroundColor: look.surface }]}>
      {/* first, so a notice with its own ground paints over it; out of flow, and clipped by an
          empty band, so it never adds height or shows with nothing to say */}
      <View
        testID="chart-notices-edge"
        pointerEvents="none"
        style={[styles.edge, { backgroundColor: look.line }]}
      />
      {p.children}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { flexShrink: 0, overflow: 'hidden' },
  edge: { position: 'absolute', top: 0, left: 0, right: 0, height: 1 },
})
