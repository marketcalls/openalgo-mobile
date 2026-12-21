// One holding: the contract, quantity, the average (when the book gave it), live last price and
// P&L. A tap opens its sheet (HoldingSheet): Sell, Add and Chart are there, never a button on
// every row.
// The v3 look is the component "PositionRow" (CaEH) drawn as a holding, on the boards
// "Portfolio / Live dark / Holdings" and "Portfolio / Live light / Holdings" (Paper file
// "OpenAlgo Mobile v3", page "Pa9 Portfolio"): the symbol 14 in the mono face over a 12 line, the
// exchange muted beside it, the P&L 14 at the right in profit green or loss red (a flat one in the
// text colour), then the Qty, Avg (only when the book gave it) and LTP pairs (a muted label before
// a mono figure) and the P&L % at the right; the row on the surface, 12 dp above and below, 16 at
// the sides, ruled off in the grid colour.
import { Platform, Pressable, StyleSheet, View } from 'react-native'
import type { LivePnl } from '~/market/books/livePnl'
import type { HoldingRow as Row } from '~/market/books/schemas'
import { fmtPct, fmtPrice, fmtQty, fmtSignedRupee } from '~/ui/format'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import { pnlTone } from './PositionRow'

export const holdingId = (r: Pick<Row, 'exchange' | 'symbol'>) => `${r.exchange}-${r.symbol}`

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** The holding row's colours for one look: literal copies of the board's values. */
export type HoldingRowLook = {
  /** The row's ground. */
  surface: string
  /** The rule under each row. */
  grid: string
  /** The symbol, and a flat P&L or P&L %. */
  text: string
  /** The quantity, average and last price. */
  text2: string
  /** The exchange, and the Qty, Avg and LTP labels. */
  text3: string
  /** A P&L above zero. */
  profit: string
  /** A P&L below zero. */
  loss: string
}

// Read from the Paper file "OpenAlgo Mobile v3": board "Portfolio / Live light / Holdings" (a6RU;
// rows a6S0, profit, and a6RX, loss) and "Portfolio / Live dark / Holdings" (a6QI; rows a6QO,
// profit, and a6QR, loss), with the PositionRow component's tones (CaEH).
const HOLDING_ROW_LIGHT: HoldingRowLook = {
  surface: '#ffffff',
  grid: '#f0f0f0',
  text: '#0f0f0f',
  text2: '#525252',
  text3: '#6e6e6e',
  profit: '#007a34',
  loss: '#cd1622',
}

const HOLDING_ROW_DARK: HoldingRowLook = {
  surface: '#0a0a0a',
  grid: '#141414',
  text: '#f3f3f3',
  text2: '#ababab',
  text3: '#828282',
  profit: '#3ddf7d',
  loss: '#ff5e5e',
}

/** The holding row's colours for one look (Live light or Live dark). */
export function holdingRowLook(scheme: Scheme): HoldingRowLook {
  return scheme === 'dark' ? HOLDING_ROW_DARK : HOLDING_ROW_LIGHT
}

/** A P&L's colour: profit green above zero, loss red below, else the text colour. */
export const holdingToneInk = (n: number | undefined, look: HoldingRowLook) => {
  const tone = pnlTone(n)
  return tone === 'profit' ? look.profit : tone === 'loss' ? look.loss : look.text
}

export function HoldingRow(p: { row: Row; live: LivePnl; onPress: () => void }) {
  const { scheme } = useTheme()
  const look = holdingRowLook(scheme)
  const { row: r, live } = p
  const id = holdingId(r)
  const label = [styles.label, { color: look.text3 }]
  const figure = [styles.figure, { color: look.text2 }]
  return (
    <Pressable
      testID={`hold-row-${id}`}
      accessibilityRole="button"
      accessibilityHint="Opens Sell, Add and Chart"
      onPress={p.onPress}
      style={[styles.wrap, { backgroundColor: look.surface, borderBottomColor: look.grid }]}
    >
      <View style={[styles.line, styles.head]}>
        <Text style={[styles.symbol, { color: look.text }]} numberOfLines={1}>
          {r.symbol}
        </Text>
        <Text variant="caption" style={[styles.figure, { color: look.text3 }]}>
          {r.exchange}
        </Text>
        <View style={styles.spacer} />
        <Text
          variant="mono"
          testID={`hold-pnl-${id}`}
          style={[styles.pnl, { color: holdingToneInk(live.pnl, look) }]}
        >
          {fmtSignedRupee(live.pnl)}
        </Text>
      </View>
      <View style={[styles.line, styles.figures]}>
        <View style={styles.pair}>
          <Text variant="caption" style={label}>
            Qty
          </Text>
          <Text variant="mono" testID={`hold-qty-${id}`} style={figure}>
            {fmtQty(r.quantity)}
          </Text>
        </View>
        {r.average_price !== undefined ? (
          <View style={styles.pair}>
            <Text variant="caption" style={label}>
              Avg
            </Text>
            <Text variant="mono" testID={`hold-avg-${id}`} style={figure}>
              {fmtPrice(r.average_price)}
            </Text>
          </View>
        ) : null}
        <View style={styles.pair}>
          <Text variant="caption" style={label}>
            LTP
          </Text>
          <Text variant="mono" testID={`hold-ltp-${id}`} style={figure}>
            {fmtPrice(live.ltp)}
          </Text>
        </View>
        <View style={styles.spacer} />
        <Text
          variant="mono"
          testID={`hold-pct-${id}`}
          style={[styles.figure, { color: holdingToneInk(live.pnlPct, look) }]}
        >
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
  // the first line: symbol, exchange, P&L, 8 apart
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
