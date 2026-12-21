// The depth ladder: bids on the left and asks on the right, best first. Each level shows its
// price, orders and quantity (Kite's order) over a strip of its share of the side; a tap opens
// a LIMIT ticket. The instrument sheet and the market depth page share it (DepthPanel).
// The v3 look is the board "Market depth" (Paper file "OpenAlgo Mobile v3", page "Instrument and
// depth"): caption heads over a rule, 12 dp between the two sides, each level ruled off below,
// buy is blue and sell is orange. One departure: the board draws each bar as a soft fill behind
// the numbers; here it stays a strip along the level's foot, so every price keeps 4.5:1.
import { Pressable, StyleSheet, View } from 'react-native'
import { fmtPrice, fmtQty } from '~/ui/format'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import type { LadderRow, LadderSide } from '../model'

/** A level's least height: a 44 dp target (ux-bar G4). */
const LEVEL_MIN = 44

/**
 * The height of the ladder's column heads and its first `levels` levels at the OS font scale (the
 * heads' 13 sp line over its 4 dp gap and hairline, each level 44 dp unless its 13 sp line grows
 * past it): what the instrument sheet keeps in view at half height. The heads are no target, so
 * they take a line, not a level's 44 dp (0.5.1: drawn at 48 dp, they cut the third level off).
 */
export function ladderPeek(levels: number, fontScale: number): number {
  const head = Math.ceil(18 * fontScale) + 5
  const level = Math.max(LEVEL_MIN, Math.ceil(18 * fontScale) + 4)
  return head + levels * level
}

/** The ladder's colours for one look: literal copies of the board's values. */
export type LadderLook = {
  /** The rule under the column heads. */
  line: string
  /** The rule under each level. */
  grid: string
  /** Quantities and the heads' and orders' muted text. */
  text: string
  text3: string
  buy: string
  sell: string
  /** The board's soft fills, kept for reference: the bars draw in buy and sell (see `bar`). */
  buySoft: string
  sellSoft: string
}

// Read from the Paper file "OpenAlgo Mobile v3": board "Market depth / Live light" (a6XE, levels
// frame a6XM.r) and "Market depth / Live dark" (a6X1, levels frame a6X4.r).
const LADDER_LIGHT: LadderLook = {
  line: '#e3e3e3',
  grid: '#f0f0f0',
  text: '#0f0f0f',
  text3: '#6e6e6e',
  buy: '#1957d2',
  sell: '#c14900',
  buySoft: '#e4efff',
  sellSoft: '#ffe9d5',
}

const LADDER_DARK: LadderLook = {
  line: '#1e1e1e',
  grid: '#141414',
  text: '#f3f3f3',
  text3: '#828282',
  buy: '#5ea1ff',
  sell: '#fe973b',
  buySoft: '#0e2648',
  sellSoft: '#412308',
}

/** The depth ladder's colours for one look (Live light or Live dark). */
export function ladderLook(scheme: Scheme): LadderLook {
  return scheme === 'dark' ? LADDER_DARK : LADDER_LIGHT
}

type Props = {
  bids: LadderRow[]
  asks: LadderRow[]
  /** The broker is blocked: levels open nothing. */
  disabled: boolean
  onLevel: (side: LadderSide, price: number) => void
}

export function Ladder(p: Props) {
  const { scheme } = useTheme()
  const look = ladderLook(scheme)
  const positions = Array.from({ length: Math.max(p.bids.length, p.asks.length) }, (_, i) => i)
  return (
    <View testID="depth-ladder">
      <View testID="depth-head" style={[styles.row, styles.head, { borderBottomColor: look.line }]}>
        <Columns first="Bid" look={look} />
        <Columns first="Offer" look={look} />
      </View>
      {positions.map((i) => (
        <View key={i} style={styles.row}>
          <Level
            side="bid"
            index={i}
            row={p.bids[i]}
            disabled={p.disabled}
            onLevel={p.onLevel}
            look={look}
          />
          <Level
            side="ask"
            index={i}
            row={p.asks[i]}
            disabled={p.disabled}
            onLevel={p.onLevel}
            look={look}
          />
        </View>
      ))}
    </View>
  )
}

function Columns({ first, look }: { first: string; look: LadderLook }) {
  const head = { color: look.text3 }
  return (
    <View style={styles.headCell}>
      <Text variant="caption" style={[styles.headText, styles.price, head]}>
        {first}
      </Text>
      <Text variant="caption" style={[styles.headText, styles.orders, head]}>
        Orders
      </Text>
      <Text variant="caption" style={[styles.headText, styles.qty, head]}>
        Qty
      </Text>
    </View>
  )
}

/**
 * A level's share of its side as a soft fill behind the level's numbers, from the level's top to
 * its foot; a bid's grows from the middle of the ladder leftwards, an ask's rightwards.
 */
export function DepthBar({
  side,
  share,
  testID,
  look,
}: {
  side: LadderSide
  share: number
  testID?: string
  look: LadderLook
}) {
  return (
    <View
      testID={testID}
      pointerEvents="none"
      style={[
        styles.bar,
        side === 'bid' ? styles.fromCentreLeft : styles.fromCentreRight,
        {
          width: `${share * 100}%`,
          backgroundColor: side === 'bid' ? look.buy : look.sell,
        },
      ]}
    />
  )
}

function Level(p: {
  side: LadderSide
  index: number
  row: LadderRow | undefined
  disabled: boolean
  onLevel: (side: LadderSide, price: number) => void
  look: LadderLook
}) {
  const { row, side, look } = p
  if (!row) return <View style={styles.cell} />
  // a bid's price is buy blue and an offer's is sell orange (the v3 depth board)
  const colour = side === 'bid' ? look.buy : look.sell
  return (
    <Pressable
      testID={`depth-${side}-${p.index}`}
      accessibilityRole="button"
      accessibilityLabel={`${side === 'bid' ? 'Sell' : 'Buy'} at ${fmtPrice(row.price)}`}
      accessibilityState={{ disabled: p.disabled }}
      disabled={p.disabled}
      onPress={() => p.onLevel(side, row.price)}
      style={[styles.cell, { borderBottomColor: look.grid }]}
    >
      <DepthBar side={side} share={row.share} testID={`depth-bar-${side}-${p.index}`} look={look} />
      <Text
        testID={`depth-${side}-price-${p.index}`}
        variant="mono"
        style={[styles.price, styles.figure, { color: colour }]}
      >
        {fmtPrice(row.price)}
      </Text>
      <Text variant="mono" style={[styles.orders, styles.figure, { color: look.text3 }]}>
        {row.orders === undefined ? '' : fmtQty(row.orders)}
      </Text>
      <Text variant="mono" style={[styles.qty, styles.figure, { color: look.text }]}>
        {fmtQty(row.quantity)}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12 },
  head: { borderBottomWidth: StyleSheet.hairlineWidth, paddingBottom: 4 },
  // a 44 px target (ux-bar G4); the numbers sit centred over the level's rule
  cell: {
    flex: 1,
    minHeight: LEVEL_MIN,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 6,
    paddingBottom: 4,
    overflow: 'hidden',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  // the column heads: a line, aligned with the levels' columns, no target
  headCell: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 6,
  },
  // a strip along the level's foot, never behind the numbers: a sell price on the board's soft
  // fill is 4.2:1 in Live light, under the 4.5:1 that 14 sp text needs
  bar: { position: 'absolute', bottom: 0, height: 3, opacity: 0.6, borderRadius: 1.5 },
  // a bid's bar grows from the middle of the ladder leftwards, an ask's rightwards
  fromCentreLeft: { right: 0 },
  fromCentreRight: { left: 0 },
  // the board's fixed columns: price 72, orders 48, quantity 56, the last two right-aligned
  price: { width: 72, flexShrink: 0 },
  orders: { width: 48, flexShrink: 0, textAlign: 'right' },
  qty: { width: 56, flexShrink: 0, textAlign: 'right' },
  figure: { fontSize: 13, lineHeight: 20 },
  // the heads: the board's 12 dp caption, uppercase, tracked
  headText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: 0.72,
    textTransform: 'uppercase',
  },
})
