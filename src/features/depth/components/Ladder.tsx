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
//   Here each column is as wide as the widest figure the ladder has shown for the instrument at
//   its level count (or its head), spread across the level as the board's are, and the figures
//   (13 sp) and the heads (12 sp) are drawn as large as fit the phone at the OS font scale: the
//   heads give way first, down to 9 dp, then the figures, down to 11 dp; past that the spacing
//   narrows (8 dp between the sides where the board has 12, a level inset 2 dp where it has 6)
//   and the figures may go under 11 dp, never under 9; a level that fits no line even so (a rare,
//   very wide level on a narrow phone, such as a crore-deep one at 320 dp) gives its widest figures
//   a second line, never cut (ladderFit). Every level keeps 0.5.1's Orders column and label. A
//   tick never resizes the ladder back and forth.
import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native'
import { fmtPrice, fmtQty } from '~/ui/format'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import type { LadderRow, LadderSide } from '../model'
import {
  FIGURE_SIZE,
  HEAD_SIZE,
  HEAD_TRACKING,
  type LadderFigures,
  type LadderFit,
  ladderFit,
  NO_FIGURES,
  widen,
} from './ladderFit'

/** A level's least height: a 44 dp target (ux-bar G4). */
const LEVEL_MIN = 44
/** The figures' line height at the board's 13 sp. */
const FIGURE_LINE = 20

/** Before the ladder is laid out: both hosts, the depth page and the instrument sheet, keep 16 dp gutters. */
const GUTTERS = 32

/** The texts each column shows, from both sides of the book. */
function figuresOf(rows: LadderRow[]): LadderFigures {
  return {
    price: rows.map((r) => fmtPrice(r.price)),
    orders: rows.flatMap((r) => (r.orders === undefined ? [] : [fmtQty(r.orders)])),
    qty: rows.map((r) => fmtQty(r.quantity)),
  }
}

/**
 * The widest figures the ladder has shown for this instrument at this many levels, the book's
 * included: a tick may widen a column but never narrows one, so the ladder holds still as prices
 * and quantities move; another instrument or level count starts afresh (review 2026-12-22: the
 * ladder resized whenever its widest figure gained or lost a digit or a comma).
 */
function useWidestFigures(key: string, rows: LadderRow[]): LadderFigures {
  const [seen, setSeen] = useState(() => ({ key, figures: widen(NO_FIGURES, figuresOf(rows)) }))
  const figures = widen(seen.key === key ? seen.figures : NO_FIGURES, figuresOf(rows))
  if (seen.key !== key || figures !== seen.figures) setSeen({ key, figures })
  return figures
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
  /** The instrument (exchange:symbol) and the levels asked for: either changing fits afresh. */
  instrument: string
  levels: number
  bids: LadderRow[]
  asks: LadderRow[]
  /** The broker is blocked: levels open nothing. */
  disabled: boolean
  onLevel: (side: LadderSide, price: number) => void
  /**
   * The space between the ladder's two sides (dp), each time the fit changes it, so the totals
   * under the ladder sit as far apart (the board's 12, or 8 where a level needs the room).
   */
  onSideGap?: (gap: number) => void
}

export function Ladder(p: Props) {
  const { scheme } = useTheme()
  const look = ladderLook(scheme)
  const { width: windowWidth, fontScale } = useWindowDimensions()
  // the ladder's own width once laid out; until then the window's inside the hosts' gutters
  const [width, setWidth] = useState<number>()
  const figures = useWidestFigures(`${p.instrument}|${p.levels}`, [...p.bids, ...p.asks])
  const fit = ladderFit(width ?? windowWidth - GUTTERS, fontScale, figures)
  const { onSideGap } = p
  useEffect(() => {
    onSideGap?.(fit.sideGap)
  }, [onSideGap, fit.sideGap])
  const positions = Array.from({ length: Math.max(p.bids.length, p.asks.length) }, (_, i) => i)
  return (
    <View
      testID="depth-ladder"
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width
        if (w > 0) setWidth(w)
      }}
    >
      <View
        testID="depth-head"
        style={[styles.row, styles.head, { gap: fit.sideGap, borderBottomColor: look.line }]}
      >
        <Columns first="Bid" look={look} fit={fit} />
        <Columns first="Offer" look={look} fit={fit} />
      </View>
      {positions.map((i) => (
        <View key={i} style={[styles.row, { gap: fit.sideGap }]}>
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
    <View style={[styles.headCell, { paddingHorizontal: fit.pad }]}>
      <Text
        variant="caption"
        numberOfLines={1}
        style={[styles.headText, styles.column, head, { width: fit.priceHead }]}
      >
        {first}
      </Text>
      <Text
        variant="caption"
        numberOfLines={1}
        style={[styles.headText, styles.column, styles.right, head, { width: fit.ordersHead }]}
      >
        Orders
      </Text>
      <Text
        variant="caption"
        numberOfLines={1}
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
  // a level, or the empty cell across from one (a side with fewer levels), ruled off alike: with
  // no colour of its own the rule would draw React Native's default black
  const cell = [styles.cell, { paddingHorizontal: fit.pad, borderBottomColor: look.grid }]
  if (!row) return <View testID={`depth-empty-${side}-${p.index}`} style={cell} />
  // a bid's price is buy blue and an offer's is sell orange (the v3 depth board)
  const colour = side === 'bid' ? look.buy : look.sell
  const size = { fontSize: fit.figure }
  // a column the fit narrows past its widest figure takes more lines, never cut, each as tall for
  // its size as the board's 20 for 13 (as fitMonoWhole gives a ticket's symbol); the others one
  const wrap = { lineHeight: Math.round((fit.figure * FIGURE_LINE) / FIGURE_SIZE) }
  const lines = (column: keyof LadderFit['wraps']) => (fit.wraps[column] ? undefined : 1)
  const wrapped = (column: keyof LadderFit['wraps']) => (fit.wraps[column] ? wrap : null)
  return (
    <Pressable
      testID={`depth-${side}-${p.index}`}
      accessibilityRole="button"
      accessibilityLabel={`${side === 'bid' ? 'Sell' : 'Buy'} at ${fmtPrice(row.price)}`}
      accessibilityState={{ disabled: p.disabled }}
      disabled={p.disabled}
      onPress={() => p.onLevel(side, row.price)}
      style={cell}
    >
      <DepthBar side={side} share={row.share} testID={`depth-bar-${side}-${p.index}`} look={look} />
      <Text
        testID={`depth-${side}-price-${p.index}`}
        variant="mono"
        numberOfLines={lines('price')}
        style={[
          styles.column,
          styles.figure,
          size,
          wrapped('price'),
          { color: colour, width: fit.price },
        ]}
      >
        {fmtPrice(row.price)}
      </Text>
      <Text
        variant="mono"
        numberOfLines={lines('orders')}
        style={[
          styles.column,
          styles.right,
          styles.figure,
          size,
          wrapped('orders'),
          { color: look.text3, width: fit.orders },
        ]}
      >
        {row.orders === undefined ? '' : fmtQty(row.orders)}
      </Text>
      <Text
        variant="mono"
        numberOfLines={lines('qty')}
        style={[
          styles.column,
          styles.right,
          styles.figure,
          size,
          wrapped('qty'),
          { color: look.text, width: fit.qty },
        ]}
      >
        {fmtQty(row.quantity)}
      </Text>
    </Pressable>
  )
}

// the space between the sides and a level's insets come from ladderFit: the board's 12 and 6, or
// narrower where a level needs the room
const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  head: { borderBottomWidth: StyleSheet.hairlineWidth, paddingBottom: 4 },
  // a 44 px target (ux-bar G4); the numbers sit centred over the level's rule
  cell: {
    flex: 1,
    minHeight: LEVEL_MIN,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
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
  figure: { fontSize: FIGURE_SIZE, lineHeight: FIGURE_LINE },
  // the heads: the board's 12 dp caption, uppercase, tracked (ladderFit may draw them smaller)
  headText: {
    fontSize: HEAD_SIZE,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: HEAD_TRACKING * HEAD_SIZE,
    textTransform: 'uppercase',
  },
})
