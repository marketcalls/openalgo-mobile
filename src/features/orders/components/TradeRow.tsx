// One tradebook row: the contract, the side in its colour, the quantity (in lots when the
// instrument is known), the average price, product, value and time. A field the row could not
// read shows `--`.
// The v3 look is the component "OrderRow" (CaEE) in its trade form on the boards "Orders / Live
// dark / Trades" and "Orders / Live light / Trades" (Paper file "OpenAlgo Mobile v3", page "PaM
// Orders"): every figure in the mono face, the symbol 14 over a 12 line, the row on the surface
// ruled off in the grid colour, buy blue and sell orange, the quantity and price in the text
// colour and the exchange, product, value and time muted.
import { Platform, StyleSheet, View } from 'react-native'
import type { TradeRow as Row } from '~/market/books/schemas'
import type { InstrumentMeta } from '~/market/instruments/meta'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import { pxText, qtyText, timeText } from './OrderRow'

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** The trade row's colours for one look: literal copies of the board's values. */
export type TradeRowLook = {
  /** The row's ground. */
  surface: string
  /** The rule under each row. */
  grid: string
  /** The symbol, quantity and price. */
  text: string
  /** The exchange, product, value and time. */
  text3: string
  buy: string
  sell: string
}

// Read from the Paper file "OpenAlgo Mobile v3": board "Orders / Live light / Trades" (a6PO; rows
// a6PT, sell, and a6PS, buy) and "Orders / Live dark / Trades" (a6P5; rows a6PA, sell, and a6PB,
// buy).
const TRADE_ROW_LIGHT: TradeRowLook = {
  surface: '#ffffff',
  grid: '#f0f0f0',
  text: '#0f0f0f',
  text3: '#6e6e6e',
  buy: '#1957d2',
  sell: '#c14900',
}

const TRADE_ROW_DARK: TradeRowLook = {
  surface: '#0a0a0a',
  grid: '#141414',
  text: '#f3f3f3',
  text3: '#828282',
  buy: '#5ea1ff',
  sell: '#fe973b',
}

/** The trade row's colours for one look (Live light or Live dark). */
export function tradeRowLook(scheme: Scheme): TradeRowLook {
  return scheme === 'dark' ? TRADE_ROW_DARK : TRADE_ROW_LIGHT
}

export function TradeRow({ row: r, meta }: { row: Row; meta: InstrumentMeta | undefined }) {
  const { scheme } = useTheme()
  const look = tradeRowLook(scheme)
  const muted = [styles.figure, { color: look.text3 }]
  const strong = [styles.figure, { color: look.text }]
  return (
    <View
      testID={`trade-row-${r.orderid}`}
      style={[styles.row, { backgroundColor: look.surface, borderBottomColor: look.grid }]}
    >
      <View style={[styles.line, styles.head]}>
        <Text style={[styles.symbol, { color: look.text }]} numberOfLines={1}>
          {r.symbol}
        </Text>
        <Text variant="caption" style={muted}>
          {r.exchange}
        </Text>
        <View style={styles.spacer} />
        <Text variant="caption" style={muted}>
          {timeText(r.timestamp)}
        </Text>
      </View>
      <View style={[styles.line, styles.figures]}>
        <Text
          variant="caption"
          style={[styles.figure, styles.side, { color: r.action === 'BUY' ? look.buy : look.sell }]}
        >
          {r.action}
        </Text>
        <Text variant="caption" style={strong}>
          {qtyText(r.quantity, meta)}
        </Text>
        <Text variant="caption" style={strong}>
          {`@ ${pxText(r.average_price, meta)}`}
        </Text>
        <Text variant="caption" style={muted}>
          {r.product || '--'}
        </Text>
        <View style={styles.spacer} />
        <Text variant="caption" style={muted}>
          {r.trade_value === undefined ? '--' : `₹${pxText(r.trade_value, undefined)}`}
        </Text>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  // 12 dp above and below, 16 at the sides, 6 between the two lines, the board's 1 dp rule in the
  // grid colour under each row; at least 56 dp, as before
  row: {
    minHeight: 56,
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 6,
    borderBottomWidth: 1,
  },
  line: { flexDirection: 'row', gap: 8 },
  head: { alignItems: 'center' },
  // the second line's figures share one baseline
  figures: { alignItems: 'baseline' },
  symbol: {
    fontFamily: MONO_FONT,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
    flexShrink: 1,
    minWidth: 0,
  },
  figure: {
    fontFamily: MONO_FONT,
    fontSize: 12,
    lineHeight: 16,
    fontVariant: ['tabular-nums'],
  },
  side: { fontWeight: '600' },
  spacer: { flex: 1 },
})
