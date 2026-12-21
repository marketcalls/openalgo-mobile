// The depth ladder: bids on the left and asks on the right, best first. Each level shows its
// price, orders and quantity (Kite's order) over a strip of its share of the side; a tap opens
// a LIMIT ticket. The instrument sheet and the market depth page share it (DepthPanel).
// The v3 look is the board "Market depth" (Paper file "OpenAlgo Mobile v3", page "Instrument and
// depth"): caption heads over a rule, 12 dp between the two sides, each level ruled off below,
// buy is blue and sell is orange. Departures:
// - The board draws each bar as a soft fill behind the numbers; here it stays a strip along the
//   level's foot, so every price keeps 4.5:1.
// - The board's columns are fixed (price 72, orders 48, quantity 56): 188 dp a side with the
//   level's insets, where a 360 dp phone gives a side 158, so a right-aligned "12,500" read "12,".
//   Here each column is as wide as its widest figure in the book (or its head), spread across the
//   level as the board's are, and the figures (13 sp) and the heads (12 sp) are drawn as large as
//   fits the phone at the OS font scale, the heads giving way first down to 9 dp (ladderFit).
import { useState } from 'react'
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native'
import { fmtPrice, fmtQty } from '~/ui/format'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import type { LadderRow, LadderSide } from '../model'

/** A level's least height: a 44 dp target (ux-bar G4). */
const LEVEL_MIN = 44

/** The space between the two sides (the board's 12) and a level's inset at each end. */
const SIDE_GAP = 12
const CELL_PAD = 6
/** Before the ladder is laid out: both hosts, the depth page and the instrument sheet, keep 16 dp gutters. */
const GUTTERS = 32
/** The least space between two columns. */
const COLUMN_GAP = 6
/** The board's sizes (sp): the figures 13 on a 20 line, the heads 12 on a 16 line, tracked 0.06 em. */
const FIGURE_SIZE = 13
const HEAD_SIZE = 12
const HEAD_TRACKING = 0.06
/** The least a head is drawn at (dp), whatever the font scale: past it the figures give way. */
const HEAD_FLOOR = 9
const STEP = 0.25
// A text's width in ems of its size, a little over the wider of SF and Roboto (measured
// 2026-12-21; Ladder.fit.test.tsx holds the measures): a tabular digit is 0.624 em in SF Text and
// 0.561 in Roboto, a comma or a point 0.291 in SF. A head's whole word, 12 sp caps at 500 with its
// tracking, is SF's (Roboto's is narrower).
const DIGIT_EM = 0.63
const MARK_EM = 0.3
const HEAD_EMS = { Bid: 1.9, Offer: 3.55, Orders: 4.5, Qty: 2.3 } as const

const figureEms = (s: string) => {
  let n = 0
  for (const ch of s) n += ch === ',' || ch === '.' ? MARK_EM : DIGIT_EM
  return n
}
const widest = (texts: string[]) => Math.max(0, ...texts.map(figureEms))

/** The ladder's type sizes (sp, before the OS font scale) and its columns' widths (dp). */
export type LadderFit = {
  figure: number
  head: number
  /** A level's columns, spread across it with what is left between them. */
  price: number
  orders: number
  qty: number
  /** The heads' columns: the orders head ends where the orders end, reaching left if wider. */
  priceHead: number
  ordersHead: number
}

/**
 * The sizes and columns that keep every figure and head of the book in full in a ladder `width` dp
 * wide at the OS font scale: the board's 13 and 12 sp where they fit; else the figures shrink until
 * the widest level fits, then the heads until they fit over its columns, and past the heads' 9 dp
 * the figures again. Both sides share them, so the columns line up across the ladder.
 */
export function ladderFit(
  width: number,
  fontScale: number,
  figures: { price: string[]; orders: string[]; qty: string[] },
): LadderFit {
  const inner = (width - SIDE_GAP) / 2 - 2 * CELL_PAD
  const P = widest(figures.price)
  const O = widest(figures.orders)
  const Q = widest(figures.qty)
  const dp = (ems: number, size: number) => Math.ceil(ems * size * fontScale)
  let figure = FIGURE_SIZE
  let head = HEAD_SIZE
  const orders = () => dp(O, figure)
  const qty = () => Math.max(dp(Q, figure), dp(HEAD_EMS.Qty, head))
  const ordersHead = () => Math.max(orders(), dp(HEAD_EMS.Orders, head))
  const priceHead = () => dp(Math.max(HEAD_EMS.Bid, HEAD_EMS.Offer), head)
  const levelFits = () => dp(P, figure) + orders() + qty() + 2 * COLUMN_GAP <= inner
  const headsFit = () => priceHead() + ordersHead() + qty() + 2 * COLUMN_GAP <= inner
  while (!levelFits() && figure > STEP) figure -= STEP
  while (!headsFit() && figure > STEP) {
    if ((head - STEP) * fontScale >= HEAD_FLOOR) head -= STEP
    else figure -= STEP
  }
  const o = orders()
  const oh = ordersHead()
  // the price as wide as its widest figure, or as the heads over it and the orders need, so the
  // heads' columns add up to the levels' and the orders head ends where the orders end; the
  // levels and heads spread their columns, so what is left lies evenly either side of the orders
  const price = Math.max(dp(P, figure), priceHead() + oh - o)
  return { figure, head, price, orders: o, qty: qty(), priceHead: price + o - oh, ordersHead: oh }
}

/** The texts each column shows, from both sides of the book. */
function figuresOf(rows: LadderRow[]) {
  return {
    price: rows.map((r) => fmtPrice(r.price)),
    orders: rows.flatMap((r) => (r.orders === undefined ? [] : [fmtQty(r.orders)])),
    qty: rows.map((r) => fmtQty(r.quantity)),
  }
}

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
  const { width: windowWidth, fontScale } = useWindowDimensions()
  // the ladder's own width once laid out; until then the window's inside the hosts' gutters
  const [width, setWidth] = useState<number>()
  const fit = ladderFit(
    width ?? windowWidth - GUTTERS,
    fontScale,
    figuresOf([...p.bids, ...p.asks]),
  )
  const positions = Array.from({ length: Math.max(p.bids.length, p.asks.length) }, (_, i) => i)
  return (
    <View
      testID="depth-ladder"
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width
        if (w > 0) setWidth(w)
      }}
    >
      <View testID="depth-head" style={[styles.row, styles.head, { borderBottomColor: look.line }]}>
        <Columns first="Bid" look={look} fit={fit} />
        <Columns first="Offer" look={look} fit={fit} />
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
            fit={fit}
          />
          <Level
            side="ask"
            index={i}
            row={p.asks[i]}
            disabled={p.disabled}
            onLevel={p.onLevel}
            look={look}
            fit={fit}
          />
        </View>
      ))}
    </View>
  )
}

function Columns({ first, look, fit }: { first: string; look: LadderLook; fit: LadderFit }) {
  const head = {
    color: look.text3,
    fontSize: fit.head,
    letterSpacing: HEAD_TRACKING * fit.head,
  }
  return (
    <View style={styles.headCell}>
      <Text
        variant="caption"
        style={[styles.headText, styles.column, head, { width: fit.priceHead }]}
      >
        {first}
      </Text>
      <Text
        variant="caption"
        style={[styles.headText, styles.column, styles.right, head, { width: fit.ordersHead }]}
      >
        Orders
      </Text>
      <Text
        variant="caption"
        style={[styles.headText, styles.column, styles.right, head, { width: fit.qty }]}
      >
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
  fit: LadderFit
}) {
  const { row, side, look, fit } = p
  if (!row) return <View style={styles.cell} />
  // a bid's price is buy blue and an offer's is sell orange (the v3 depth board)
  const colour = side === 'bid' ? look.buy : look.sell
  const size = { fontSize: fit.figure }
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
        style={[styles.column, styles.figure, size, { color: colour, width: fit.price }]}
      >
        {fmtPrice(row.price)}
      </Text>
      <Text
        variant="mono"
        style={[
          styles.column,
          styles.right,
          styles.figure,
          size,
          { color: look.text3, width: fit.orders },
        ]}
      >
        {row.orders === undefined ? '' : fmtQty(row.orders)}
      </Text>
      <Text
        variant="mono"
        style={[
          styles.column,
          styles.right,
          styles.figure,
          size,
          { color: look.text, width: fit.qty },
        ]}
      >
        {fmtQty(row.quantity)}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: SIDE_GAP },
  head: { borderBottomWidth: StyleSheet.hairlineWidth, paddingBottom: 4 },
  // a 44 px target (ux-bar G4); the numbers sit centred over the level's rule
  cell: {
    flex: 1,
    minHeight: LEVEL_MIN,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: CELL_PAD,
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
    paddingHorizontal: CELL_PAD,
  },
  // a strip along the level's foot, never behind the numbers: a sell price on the board's soft
  // fill is 4.2:1 in Live light, under the 4.5:1 that 14 sp text needs
  bar: {
    position: 'absolute',
    bottom: 0,
    height: 3,
    opacity: 0.6,
    borderRadius: 1.5,
  },
  // a bid's bar grows from the middle of the ladder leftwards, an ask's rightwards
  fromCentreLeft: { right: 0 },
  fromCentreRight: { left: 0 },
  // the columns' widths come from ladderFit, so every figure fits; the orders and quantity are
  // right-aligned, as on the board
  column: { flexShrink: 0 },
  right: { textAlign: 'right' },
  figure: { fontSize: FIGURE_SIZE, lineHeight: 20 },
  // the heads: the board's 12 dp caption, uppercase, tracked (ladderFit may draw them smaller)
  headText: {
    fontSize: HEAD_SIZE,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: HEAD_TRACKING * HEAD_SIZE,
    textTransform: 'uppercase',
  },
})
