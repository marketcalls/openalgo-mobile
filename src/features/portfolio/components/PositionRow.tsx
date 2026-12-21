// One position (design 7.11: dense, tabular numbers): the contract, product and net quantity,
// the average and live last price, and the P&L in profit or loss colour. A tap opens its sheet
// (PositionSheet): Close, Add and Chart are there, never a button on every row.
// The v3 look is the component "PositionRow" (CaEH) on the boards "Portfolio / Live dark" and
// "Portfolio / Live light" (Paper file "OpenAlgo Mobile v3", page "Pa9 Portfolio"): the symbol 14
// in the mono face over a 12 line, the exchange and product muted beside it, the P&L 14 at the
// right in profit green or loss red (a flat one in the text colour), then the Qty, Avg and LTP
// pairs (a muted label before a mono figure) and the P&L % at the right; the row on the surface,
// 12 dp above and below, 16 at the sides, ruled off in the grid colour.
// One departure: the board draws a closed position (quantity 0) at 60% opacity, which takes every
// muted text under 4.5:1 (Live light's labels come to 2.4:1). Here a closed row recedes through
// the quieter text colours instead (closedInks), each at full strength, so every text keeps 4.5:1.
import { Platform, Pressable, StyleSheet, View } from 'react-native'
import type { LivePnl } from '~/market/books/livePnl'
import type { PositionRow as Row } from '~/market/books/schemas'
import { fmtPct, fmtPrice, fmtQty, fmtSignedRupee, signOf } from '~/ui/format'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'

export const pnlTone = (n: number | undefined) =>
  signOf(n) > 0 ? 'profit' : signOf(n) < 0 ? 'loss' : 'default'

export const positionId = (r: Pick<Row, 'exchange' | 'symbol' | 'product'>) =>
  `${r.exchange}-${r.symbol}-${r.product}`

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** The position row's colours for one look: literal copies of the board's values. */
export type PositionRowLook = {
  /** The row's ground. */
  surface: string
  /** The rule under each row. */
  grid: string
  /** The symbol, and a flat P&L. */
  text: string
  /** The quantity, average and last price. */
  text2: string
  /** The exchange and product, and the Qty, Avg and LTP labels. */
  text3: string
  /** A P&L above zero. */
  profit: string
  /** A P&L below zero. */
  loss: string
}

// Read from the Paper file "OpenAlgo Mobile v3": board "Portfolio / Live light" (a6RJ; rows a6RP,
// profit, a6RN, loss, and a6RM, closed) and "Portfolio / Live dark" (a6Q7; rows a6QD, profit,
// a6QF, loss, and a6QG, closed), with the PositionRow component's tones (CaEH).
const POSITION_ROW_LIGHT: PositionRowLook = {
  surface: '#ffffff',
  grid: '#f0f0f0',
  text: '#0f0f0f',
  text2: '#525252',
  text3: '#6e6e6e',
  profit: '#007a34',
  loss: '#cd1622',
}

const POSITION_ROW_DARK: PositionRowLook = {
  surface: '#0a0a0a',
  grid: '#141414',
  text: '#f3f3f3',
  text2: '#ababab',
  text3: '#828282',
  profit: '#3ddf7d',
  loss: '#ff5e5e',
}

/** The position row's colours for one look (Live light or Live dark). */
export function positionRowLook(scheme: Scheme): PositionRowLook {
  return scheme === 'dark' ? POSITION_ROW_DARK : POSITION_ROW_LIGHT
}

/** Which colour each of the row's texts takes. */
export type PositionInks = {
  symbol: string
  /** The exchange and product, and the Qty, Avg and LTP labels. */
  label: string
  /** The quantity, average and last price. */
  figure: string
  /** A P&L or P&L % that is neither above nor below zero (or unknown). */
  flat: string
}

/** An open position's inks: the board's. */
export const openInks = (look: PositionRowLook): PositionInks => ({
  symbol: look.text,
  label: look.text3,
  figure: look.text2,
  flat: look.text,
})

/**
 * A closed position's inks (quantity 0): each text one step quieter than an open row's, at full
 * strength, where the board fades the whole row to 60% (see the departure above).
 */
export const closedInks = (look: PositionRowLook): PositionInks => ({
  symbol: look.text2,
  label: look.text3,
  figure: look.text3,
  flat: look.text2,
})

/** A P&L's colour: profit green above zero, loss red below, else the row's flat ink. */
const toneInk = (n: number | undefined, look: PositionRowLook, ink: PositionInks) => {
  const tone = pnlTone(n)
  return tone === 'profit' ? look.profit : tone === 'loss' ? look.loss : ink.flat
}

export function PositionRow(p: { row: Row; live: LivePnl; onPress: () => void }) {
  const { scheme } = useTheme()
  const look = positionRowLook(scheme)
  const { row: r, live } = p
  const id = positionId(r)
  const ink = r.quantity === 0 ? closedInks(look) : openInks(look)
  const label = [styles.label, { color: ink.label }]
  const figure = [styles.figure, { color: ink.figure }]
  return (
    <Pressable
      testID={`pos-row-${id}`}
      accessibilityRole="button"
      accessibilityHint="Opens Close, Add and Chart"
      onPress={p.onPress}
      style={[styles.wrap, { backgroundColor: look.surface, borderBottomColor: look.grid }]}
    >
      <View style={[styles.line, styles.head]}>
        <Text style={[styles.symbol, { color: ink.symbol }]} numberOfLines={1}>
          {r.symbol}
        </Text>
        <Text variant="caption" style={[styles.figure, { color: ink.label }]}>
          {`${r.exchange} · ${r.product}`}
        </Text>
        <View style={styles.spacer} />
        <Text
          variant="mono"
          testID={`pos-pnl-${id}`}
          style={[styles.pnl, { color: toneInk(live.pnl, look, ink) }]}
        >
          {fmtSignedRupee(live.pnl)}
        </Text>
      </View>
      <View style={[styles.line, styles.figures]}>
        <View style={styles.pair}>
          <Text variant="caption" style={label}>
            Qty
          </Text>
          <Text variant="mono" testID={`pos-qty-${id}`} style={figure}>
            {fmtQty(r.quantity)}
          </Text>
        </View>
        <View style={styles.pair}>
          <Text variant="caption" style={label}>
            Avg
          </Text>
          <Text variant="mono" style={figure}>
            {fmtPrice(r.average_price)}
          </Text>
        </View>
        <View style={styles.pair}>
          <Text variant="caption" style={label}>
            LTP
          </Text>
          <Text variant="mono" testID={`pos-ltp-${id}`} style={figure}>
            {fmtPrice(live.ltp)}
          </Text>
        </View>
        <View style={styles.spacer} />
        <Text variant="mono" style={[styles.figure, { color: toneInk(live.pnlPct, look, ink) }]}>
          {fmtPct(live.pnlPct)}
        </Text>
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  // the board's row: at least 60 dp, 12 above and below, 16 at the sides, 6 between the lines,
  // a 1 dp rule in the grid colour
  wrap: {
    minHeight: 60,
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 6,
    borderBottomWidth: 1,
  },
  line: { flexDirection: 'row', alignItems: 'baseline' },
  // the first line: symbol, exchange and product, P&L, 8 apart
  head: { gap: 8 },
  // the second line: the Qty, Avg and LTP pairs and the P&L %, 12 apart
  figures: { gap: 12 },
  // a label and its figure, 4 apart on one baseline
  pair: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  symbol: {
    fontFamily: MONO_FONT,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
    flexShrink: 1,
    minWidth: 0,
  },
  pnl: {
    fontFamily: MONO_FONT,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  // the labels are in the sans face (the app's own)
  label: { fontSize: 12, lineHeight: 16 },
  figure: {
    fontFamily: MONO_FONT,
    fontSize: 12,
    lineHeight: 16,
    fontVariant: ['tabular-nums'],
  },
  spacer: { flex: 1 },
})
