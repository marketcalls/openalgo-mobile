// What covers a tool page until it is ready (design 7.8): the shape of the tool's screen on the
// theme's background, so opening one never flashes white or a spinner (ux-bar F12-03).
// - option (the default): two control rows, a 2×2 grid of figures, then the chart's block;
// - series (Option Greeks, the straddles): a toolbar, then the chart's block;
// - builder (Strategy Builder): the metrics block, a chip row, the template row, a card;
// - portfolio (Strategy Portfolio): four rows.
// The shape is the view's nativeID (`skeleton-<shape>`), which tests read.
// The v3 look is the "Loading" body of the component "ToolFrame" (CaEW) on the board "Hosted tool /
// Live dark / Loading" (a6ZF; ToolFrame a6ZI, its body a6ZI.t; Paper file "OpenAlgo Mobile v3",
// page "PaA Tools"), drawn with the "Skeleton" component (Ca10); Live light is the same frame in
// the light theme (the frame's own tones, as on "Hosted tool / Live light", a6Z3). The body is on
// the surface ground; its groups are 16 dp apart, the blocks within a row 8 dp apart; every block
// is a Skeleton on a surface ground: the raised colour, 4 round.
// Departures and what the board does not say:
// - The board's arrangement (two pickers 120 and 96 wide and 32 high, three 64 dp figure tiles, a
//   260 dp chart and three 16 dp lines of text) is its v3 sample Max Pain page's (registry: the
//   hosted pages are web pages, their board shows a v3 sample). A cover must take the shape of the
//   page it hides, which does not change here, so each shape keeps the hosted page's own
//   arrangement: its 44 dp control rows (phone.css: every control a 44 px hit), its figure grid,
//   and the chart at the page's own plot height (58 per cent of the height, at most 500).
// - The board's body is 16 dp in on every side; the cover keeps the page's own gutter (phone.css:
//   8 above, 16 at the sides), so nothing moves when the cover fades.
// - The board draws only an option tool loading; series, builder and portfolio take the same
//   skin, as does the builder's chip row (radius 4, where it was a 16 dp pill).
// - The blocks carry no words (the "Loading" is for a screen reader only), so the 4.5:1 rule for
//   text has nothing to hold; the raised block on the surface ground is the Skeleton component's
//   own pairing, barely there in Live light by design.
// - src/ui's Skeleton draws only equal 44 dp rows; the page's blocks are drawn here.
import { type StyleProp, StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native'
import { type Scheme, useTheme } from '~/ui/theme'
import type { SkeletonShape } from '../model'

/** The board's body: 16 dp between its groups, 8 between the blocks of one row. */
const GROUP_GAP = 16
const ROW_GAP = 8
/** The Skeleton component's block: 4 round. */
const BLOCK_RADIUS = 4
/** The chart's block: the page's own plot height, 58 per cent of the height, at most 500. */
export const chartHeight = (height: number) => Math.min(500, 0.58 * height)

/** The tool skeleton's colours for one look: literal copies of the board's values. */
export type ToolSkeletonLook = {
  /** The cover's ground: the body's, and the WebView's under it. */
  surface: string
  /** Every block (the Skeleton component's tone on a surface ground). */
  raised: string
}

// Read from the Paper file "OpenAlgo Mobile v3": board "Hosted tool / Live dark / Loading" (a6ZF;
// ToolFrame a6ZI, body a6ZI.t, blocks a6ZI.v to a6ZI.H), and the ToolFrame (CaEW) and Skeleton
// (Ca10) components' light tones (the frame's surface, the Skeleton's raised).
const TOOL_SKELETON_LIGHT: ToolSkeletonLook = {
  surface: '#ffffff',
  raised: '#f6f6f6',
}

const TOOL_SKELETON_DARK: ToolSkeletonLook = {
  surface: '#0a0a0a',
  raised: '#131313',
}

/** The tool skeleton's colours for one look (Live light or Live dark). */
export function toolSkeletonLook(scheme: Scheme): ToolSkeletonLook {
  return scheme === 'dark' ? TOOL_SKELETON_DARK : TOOL_SKELETON_LIGHT
}

export function ToolSkeleton({ shape = 'option' }: { shape?: SkeletonShape }) {
  const { scheme } = useTheme()
  const look = toolSkeletonLook(scheme)
  const { height } = useWindowDimensions()
  const fill = { backgroundColor: look.raised }
  const chart = [styles.block, fill, { height: chartHeight(height) }]
  const chips = (keys: string[], style: StyleProp<ViewStyle> = styles.chip) => (
    <View style={styles.row}>
      {keys.map((k) => (
        <View key={k} style={[style, fill]} />
      ))}
    </View>
  )
  return (
    <View
      testID="tool-skeleton"
      nativeID={`skeleton-${shape}`}
      accessibilityLabel="Loading"
      style={[styles.wrap, { backgroundColor: look.surface }]}
    >
      {shape === 'option' ? (
        <>
          <View style={[styles.bar, fill]} />
          <View style={[styles.bar, fill]} />
          {chips(['a', 'b', 'c', 'd'])}
          <View style={chart} />
        </>
      ) : null}
      {shape === 'series' ? (
        <>
          <View style={[styles.bar, fill]} />
          <View style={chart} />
        </>
      ) : null}
      {shape === 'builder' ? (
        <>
          <View style={[styles.metrics, fill]} />
          {chips(['a', 'b', 'c', 'd'], styles.pill)}
          <View style={[styles.bar, fill]} />
          <View style={[styles.card, fill]} />
        </>
      ) : null}
      {shape === 'portfolio'
        ? ['a', 'b', 'c', 'd'].map((k) => <View key={k} style={[styles.listRow, fill]} />)
        : null}
    </View>
  )
}

const styles = StyleSheet.create({
  // the page's gutter: 8 above, 16 at the sides (phone.css)
  wrap: { flex: 1, gap: GROUP_GAP, paddingHorizontal: 16, paddingTop: 8 },
  bar: { height: 44, borderRadius: BLOCK_RADIUS },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: ROW_GAP },
  chip: { flexBasis: '47%', flexGrow: 1, height: 36, borderRadius: BLOCK_RADIUS },
  pill: { width: 72, height: 32, borderRadius: BLOCK_RADIUS },
  block: { borderRadius: BLOCK_RADIUS },
  metrics: { height: 96, borderRadius: BLOCK_RADIUS },
  card: { height: 220, borderRadius: BLOCK_RADIUS },
  listRow: { height: 64, borderRadius: BLOCK_RADIUS },
})
