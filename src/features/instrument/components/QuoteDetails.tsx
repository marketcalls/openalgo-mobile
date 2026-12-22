// The day's quote at the foot of the instrument sheet (design 17.2): a contract's once the sheet
// is at full height, an index's at any height (it has no depth to show above it). Brokers send
// different fields, so each figure shows only when the quote carries it; an index trades nothing
// of its own, so it shows no volume, average or last trade. It reads the quote the sheet's one
// subscription brings (ruling 31).
import { StyleSheet, useWindowDimensions, View } from 'react-native'
import { istClock } from '~/core/realtime/marketHours'
import { type Quote, quoteKey } from '~/core/realtime/protocol'
import { useFeedStale, useQuote } from '~/core/realtime/useQuote'
import { useScreenActive } from '~/core/realtime/useScreenActive'
import { isQuoteOnly, usesLots } from '~/market/instruments/exchanges'
import { fmtPrice, fmtQty } from '~/ui/format'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'

// The quote details' colours, literal copies of the board's Live dark and Live light tokens. The
// board is "Instrument sheet / Live dark / Full height" (a6WM, the quote details layer a6WO.bd);
// the light look has no full-height board, so its values are the same roles in the light tokens.
const QUOTE_DARK = { line: '#1e1e1e', label: '#828282', value: '#f3f3f3' } as const
const QUOTE_LIGHT = { line: '#e3e3e3', label: '#6e6e6e', value: '#0f0f0f' } as const

/** The quote details' colours for one look: the hairline above, the labels and the figures. */
export function quoteLook(scheme: Scheme) {
  return scheme === 'dark' ? QUOTE_DARK : QUOTE_LIGHT
}

/**
 * A figure's cell: the board's 126 dp, wider at a larger OS font so the widest label (LOWER CIRCUIT,
 * 104 dp at 1.0) and figure (a 14-character volume or OI, 1,23,45,67,890: 104 dp at 1.0) keep one
 * line, as the depth page's do (the same 120 dp a scale). At 360 dp and font 1.3 a cell is 156 dp,
 * two to a row; the board's 126 held neither the label (136 dp) nor the volume (135). The cell
 * style holds a cell to the grid (maxWidth 100%): at the largest OS font sizes (3.0 asks for 360
 * dp, the sheet's body at 360 dp is 328) it takes the grid's width and its text wraps inside it.
 */
const cellWidth = (fontScale: number) => Math.max(126, Math.ceil(120 * fontScale))

type Figure = { id: string; label: string; value: string }

const pad = (n: number) => String(n).padStart(2, '0')

/** `HH:MM:SS` in IST, whatever the device time zone. */
const istTime = (ms: number) => {
  const { hh, mm, ss } = istClock(ms)
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}`
}

/**
 * The figures the quote carries, in the order they show; OI only where contracts trade in lots,
 * and what is traded (volume, average, last trade) only on a contract that trades.
 */
function figures(q: Quote | undefined, lots: boolean, traded: boolean): Figure[] {
  const out: Figure[] = []
  const add = (id: string, label: string, v: number | undefined, fmt: (n: number) => string) => {
    if (v !== undefined) out.push({ id, label, value: fmt(v) })
  }
  add('open', 'Open', q?.open, fmtPrice)
  add('high', 'High', q?.high, fmtPrice)
  add('low', 'Low', q?.low, fmtPrice)
  add('close', 'Prev close', q?.close, fmtPrice)
  if (traded) {
    add('volume', 'Volume', q?.volume, fmtQty)
    add('avg', 'Avg price', q?.avgPrice, fmtPrice)
    add('ltq', 'Last qty', q?.lastQty, fmtQty)
    add('ltt', 'Last trade', q?.ltt, istTime)
  }
  if (lots) add('oi', 'OI', q?.oi, fmtQty)
  add('lc', 'Lower circuit', q?.lowerCircuit, fmtPrice)
  add('uc', 'Upper circuit', q?.upperCircuit, fmtPrice)
  return out
}

export function QuoteDetails({ exchange, symbol }: { exchange: string; symbol: string }) {
  const { scheme } = useTheme()
  const v = quoteLook(scheme)
  const active = useScreenActive()
  const q = useQuote(quoteKey(exchange, symbol), active)
  const stale = useFeedStale()
  const cell = { width: cellWidth(useWindowDimensions().fontScale) }
  return (
    <View
      testID="inst-quote-details"
      style={[styles.grid, { borderTopColor: v.line, opacity: stale ? 0.5 : 1 }]}
    >
      {figures(q, usesLots(exchange), !isQuoteOnly(exchange)).map((f) => (
        <View key={f.id} style={[styles.cell, cell]}>
          <Text style={[styles.label, { color: v.label }]}>{f.label}</Text>
          <Text testID={`inst-q-${f.id}`} style={[styles.value, { color: v.value }]}>
            {f.value}
          </Text>
        </View>
      ))}
    </View>
  )
}

// The board's layout: a hairline above, three figures to a row at 126px (cellWidth, never wider
// than the grid), 12px between rows; a label in the 12px caption (uppercase, 0.06em, medium) over
// its figure in 14px mono.
const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: 12,
    borderTopWidth: 1,
    paddingTop: 12,
  },
  cell: { flexShrink: 0, maxWidth: '100%', gap: 2 },
  label: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: 0.72,
    textTransform: 'uppercase',
  },
  value: { fontSize: 14, lineHeight: 20, fontVariant: ['tabular-nums'] },
})
