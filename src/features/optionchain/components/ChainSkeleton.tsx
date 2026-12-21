// What the ladder shows until its chain arrives (ux OC-7, G10): eleven rows in the ladder's own
// shape (two cells, the strike, two cells), so a first load or an expiry switch never flashes a
// spinner. The header above it stays usable.
// The v3 look: no board draws the chain while it loads, so this follows the closest specs in the
// Paper file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3): the ladder rows of the component
// "OptionChainBody" (CaEU) on the boards "Option chain / Live light" (a6Y8; ladder a6YB.H) and
// "Option chain / Live dark" (a6Y3; ladder a6Y6.H), drawn with the "Skeleton" component (Ca10).
// The ladder sits on the surface ground; each row is the screen's row height (the board's 52 at
// the default font size) over a 1 dp rule in the grid colour; the calls and the puts take half of
// what the 76 dp strike column leaves, each half in two cells 8 dp in from their sides. Where a
// figure will be, a Skeleton block: 12 high, 4 round, in the raised colour (the Skeleton's tone on
// a surface ground), as wide as the board's figure (the OI 36, the LTP 51) and placed as the
// figure is: the OI at the outer edge, the LTP by the strike, the strike centred.
// Departures and what the boards do not say:
// - The blocks carry no words, so the 4.5:1 rule for text has nothing to hold; the raised block on
//   the surface ground is the Skeleton component's own pairing (barely there in Live light, by
//   design).
// - The board's in-the-money fills (the raised ground under a call below the spot and a put above
//   it), its OI bars, its change line under each LTP and its spot marker are not drawn: until the
//   chain arrives no strike is known, so none is in or out of the money.
// - The board's strike figure fills its 76 dp column, so its own width is not drawn: the strike's
//   block takes the LTP's (the same six mono characters, "346.86" and "23,750").
// - A block is never wider than its cell (maxWidth 100%), so a narrow phone clips none.
import { StyleSheet, View } from 'react-native'
import { type Scheme, useTheme } from '~/ui/theme'
import { STRIKE_WIDTH } from './StrikeRow'

const ROWS = 11
/** The board's cells sit 8 dp in from each side of their half. */
const CELL_INSET = 8
/** The Skeleton component's block: 12 high, 4 round. */
const BLOCK_HEIGHT = 12
const BLOCK_RADIUS = 4
/** Each block is as wide as the board's figure in that place ("1.80L", "346.86"). */
const OI_WIDTH = 36
const LTP_WIDTH = 51
/** The strike's six characters, as wide as the LTP's. */
const STRIKE_BLOCK_WIDTH = LTP_WIDTH

/** The chain skeleton's colours for one look: literal copies of the board's values. */
export type ChainSkeletonLook = {
  /** The ladder's ground, under every row. */
  surface: string
  /** A block where a figure will be (the Skeleton component's tone on a surface ground). */
  raised: string
  /** The rule under each row. */
  grid: string
}

// Read from the Paper file "OpenAlgo Mobile v3": board "Option chain / Live light" (a6Y8; body
// a6YB, ladder rows a6YB.J) and "Option chain / Live dark" (a6Y3; body a6Y6, ladder rows a6Y6.J),
// with the Skeleton component's tone on a surface ground (Ca10; its instances on "Components /
// Labels and feedback, states", Live light aAE and Live dark aAC).
const CHAIN_SKELETON_LIGHT: ChainSkeletonLook = {
  surface: '#ffffff',
  raised: '#f6f6f6',
  grid: '#f0f0f0',
}

const CHAIN_SKELETON_DARK: ChainSkeletonLook = {
  surface: '#0a0a0a',
  raised: '#131313',
  grid: '#141414',
}

/** The chain skeleton's colours for one look (Live light or Live dark). */
export function chainSkeletonLook(scheme: Scheme): ChainSkeletonLook {
  return scheme === 'dark' ? CHAIN_SKELETON_DARK : CHAIN_SKELETON_LIGHT
}

export function ChainSkeleton({ height }: { height: number }) {
  const { scheme } = useTheme()
  const look = chainSkeletonLook(scheme)
  const block = (width: number) => [styles.block, { width, backgroundColor: look.raised }]
  return (
    <View
      testID="oc-skeleton"
      accessibilityLabel="Loading"
      style={[styles.wrap, { backgroundColor: look.surface }]}
    >
      {Array.from({ length: ROWS }, (_, i) => String(i)).map((n) => (
        <View
          key={n}
          testID={`oc-skeleton-row-${n}`}
          style={[styles.row, { height, borderBottomColor: look.grid }]}
        >
          {/* the call: OI at the outer edge, the LTP by the strike */}
          <View style={styles.half}>
            <View style={[styles.cell, styles.start]}>
              <View style={block(OI_WIDTH)} />
            </View>
            <View style={[styles.cell, styles.end]}>
              <View style={block(LTP_WIDTH)} />
            </View>
          </View>
          <View style={styles.strike}>
            <View style={block(STRIKE_BLOCK_WIDTH)} />
          </View>
          {/* the put mirrors it */}
          <View style={styles.half}>
            <View style={[styles.cell, styles.start]}>
              <View style={block(LTP_WIDTH)} />
            </View>
            <View style={[styles.cell, styles.end]}>
              <View style={block(OI_WIDTH)} />
            </View>
          </View>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { flex: 1, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1 },
  half: { flex: 1, flexDirection: 'row', alignSelf: 'stretch', minWidth: 0 },
  cell: { flex: 1, minWidth: 0, justifyContent: 'center', paddingHorizontal: CELL_INSET },
  start: { alignItems: 'flex-start' },
  end: { alignItems: 'flex-end' },
  strike: { width: STRIKE_WIDTH, alignItems: 'center', justifyContent: 'center' },
  block: { height: BLOCK_HEIGHT, maxWidth: '100%', borderRadius: BLOCK_RADIUS },
})
