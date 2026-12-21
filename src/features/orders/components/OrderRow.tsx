// One order-book row (design 7.11: dense, tabular numbers): the contract, the side in its colour,
// the quantity (in lots when the instrument is known), type, price or trigger, product, the status
// as a pill with a dot in its own colour and the time. A field the row could not read shows `--`
// (Review Focus 4). A tap opens its details and actions.
// The v3 look is the component "OrderRow" (CaEE) and its "StatusPill" (CaV, plate form) on the
// boards "Orders / Live dark" and "Orders / Live light" (Paper file "OpenAlgo Mobile v3", page
// "PaM Orders"): every figure in the mono face, the symbol 14 over a 12 line, the row ruled off in
// the grid colour, an expanded row on the raised ground, buy blue and sell orange, and the status
// a raised pill whose dot carries its colour (working grey, complete green, rejected red).
import type { ReactNode } from 'react'
import { Platform, Pressable, StyleSheet, View } from 'react-native'
import { isWorking, type OrderRow as Row } from '~/market/books/schemas'
import type { InstrumentCache } from '~/market/instruments/cache'
import type { InstrumentMeta } from '~/market/instruments/meta'
import { fmtTick } from '~/market/instruments/tick'
import { fmtQty } from '~/ui/format'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** The order row's colours for one look: literal copies of the board's values. */
export type OrderRowLook = {
  /** A row's ground. */
  surface: string
  /** An expanded row's ground, and the status pill's plate. */
  raised: string
  /** The rule under each row. */
  grid: string
  /** The status pill's edge. */
  line: string
  /** The ring of an unknown status's hollow dot. */
  edge: string
  /** The symbol, quantity, price and the status word. */
  text: string
  /** A working order's dot. */
  text2: string
  /** The exchange, type, product and time; a cancelled or expired order's dot. */
  text3: string
  buy: string
  sell: string
  /** A complete order's dot. */
  profit: string
  /** A rejected order's dot. */
  loss: string
}

// Read from the Paper file "OpenAlgo Mobile v3": board "Orders / Live light" (a6OW; rows a6P0,
// expanded, and a6OZ) and "Orders / Live dark" (a6ON; rows a6OT, expanded, and a6OU), with the
// StatusPill component's tones (CaV).
const ORDER_ROW_LIGHT: OrderRowLook = {
  surface: '#ffffff',
  raised: '#f6f6f6',
  grid: '#f0f0f0',
  line: '#e3e3e3',
  edge: '#808080',
  text: '#0f0f0f',
  text2: '#525252',
  text3: '#6e6e6e',
  buy: '#1957d2',
  sell: '#c14900',
  profit: '#007a34',
  loss: '#cd1622',
}

const ORDER_ROW_DARK: OrderRowLook = {
  surface: '#0a0a0a',
  raised: '#131313',
  grid: '#141414',
  line: '#1e1e1e',
  edge: '#636363',
  text: '#f3f3f3',
  text2: '#ababab',
  text3: '#828282',
  buy: '#5ea1ff',
  sell: '#fe973b',
  profit: '#3ddf7d',
  loss: '#ff5e5e',
}

/** The order row's colours for one look (Live light or Live dark). */
export function orderRowLook(scheme: Scheme): OrderRowLook {
  return scheme === 'dark' ? ORDER_ROW_DARK : ORDER_ROW_LIGHT
}

/** What today's metadata cache knows of the contract; it never asks the server for a row. */
export function knownMeta(
  instruments: Pick<InstrumentCache, 'peek'>,
  exchange: string,
  symbol: string,
): InstrumentMeta | undefined {
  const m = instruments.peek(exchange, symbol)
  return m === undefined || m === 'unknown' ? undefined : m
}

/** "2L (130)" for whole lots of a contract known to trade in lots, else the units. */
export function qtyText(qty: number, meta: InstrumentMeta | undefined): string {
  const lots = meta?.lots ? qty / meta.lotsize : Number.NaN
  return Number.isInteger(lots) ? `${fmtQty(lots)}L (${fmtQty(qty)})` : fmtQty(qty)
}

/** A price at the instrument's tick (two decimals when unknown); `--` when the row had none. */
export const pxText = (n: number | undefined, meta: InstrumentMeta | undefined) =>
  n === undefined ? '--' : fmtTick(n, meta?.tick, n)

/** C9: SL-M carries only the trigger, SL the price and the trigger, the rest the price. */
export function orderPriceText(r: Row, meta: InstrumentMeta | undefined): string {
  if (r.pricetype === 'SL-M') return `trg ${pxText(r.trigger_price, meta)}`
  if (r.pricetype === 'SL') return `${pxText(r.price, meta)} / trg ${pxText(r.trigger_price, meta)}`
  return pxText(r.price, meta)
}

/** The ticket's one-line form (C9 Summary): `BUY LIMIT 1 YESBANK @ 16.50 · MIS`. */
export function orderSummary(r: Row, meta: InstrumentMeta | undefined): string {
  const px = (n: number | undefined) => pxText(n, meta)
  const at =
    r.pricetype === 'LIMIT'
      ? ` @ ${px(r.price)}`
      : r.pricetype === 'SL'
        ? ` @ ${px(r.price)} trigger ${px(r.trigger_price)}`
        : r.pricetype === 'SL-M'
          ? ` @ ${px(r.trigger_price)}`
          : ''
  return `${r.action} ${r.pricetype || '--'} ${qtyText(r.quantity, meta)} ${r.symbol}${at} · ${r.product || '--'}`
}

/** `HH:MM:SS` from any of the books' timestamp forms; `--` when it holds no time. */
export function timeText(ts: string): string {
  const m = /(\d{1,2}):(\d{2}):(\d{2})/.exec(ts)
  return m ? `${(m[1] ?? '').padStart(2, '0')}:${m[2]}:${m[3]}` : '--'
}

const statusLabel = (s: string) => (s ? `${s[0]?.toUpperCase()}${s.slice(1)}` : '--')

/**
 * The board's status tones (StatusPill): working (open, pending, trigger pending), done
 * (complete), failed (rejected), off (cancelled, expired) and unknown (any other word).
 */
export type StatusTone = 'working' | 'done' | 'failed' | 'off' | 'unknown'

export function statusTone(r: Pick<Row, 'status'>): StatusTone {
  if (isWorking(r)) return 'working'
  if (r.status === 'complete') return 'done'
  if (r.status === 'rejected') return 'failed'
  if (r.status === 'cancelled' || r.status === 'expired') return 'off'
  return 'unknown'
}

/**
 * A tone's dot: working grey, complete green, rejected red, cancelled the dimmer grey; an unknown
 * word's dot is hollow, a ring in the edge colour.
 */
function dotStyle(tone: StatusTone, look: OrderRowLook) {
  if (tone === 'unknown')
    return { backgroundColor: 'transparent', borderWidth: 1, borderColor: look.edge }
  const fill = { working: look.text2, done: look.profit, failed: look.loss, off: look.text3 }[tone]
  return { backgroundColor: fill }
}

/**
 * The status as a pill (the board's plate form): the word in the text colour on the raised ground
 * inside a 1 dp line, after a dot in the status's own colour. Its id is on the pill, `-dot` on the
 * dot and `-label` on its text.
 */
export function StatusPill({ row, testID }: { row: Row; testID: string }) {
  const { scheme } = useTheme()
  const look = orderRowLook(scheme)
  return (
    <View
      testID={testID}
      style={[styles.pill, { backgroundColor: look.raised, borderColor: look.line }]}
    >
      <View
        testID={`${testID}-dot`}
        importantForAccessibility="no"
        style={[styles.dot, dotStyle(statusTone(row), look)]}
      />
      <Text
        testID={`${testID}-label`}
        variant="caption"
        style={[styles.pillLabel, { color: look.text }]}
      >
        {statusLabel(row.status)}
      </Text>
    </View>
  )
}

export function OrderRow(p: {
  row: Row
  meta: InstrumentMeta | undefined
  expanded: boolean
  onPress: () => void
  /** The actions, under the row while it is expanded. */
  children?: ReactNode
}) {
  const { row: r, meta } = p
  const { scheme } = useTheme()
  const look = orderRowLook(scheme)
  const id = r.orderid
  const muted = [styles.figure, { color: look.text3 }]
  const strong = [styles.figure, { color: look.text }]
  return (
    <View
      style={[
        styles.wrap,
        // an expanded row and its actions sit on the raised ground (the board's expanded row)
        { backgroundColor: p.expanded ? look.raised : look.surface, borderBottomColor: look.grid },
      ]}
    >
      <Pressable
        testID={`order-row-${id}`}
        accessibilityRole="button"
        accessibilityState={{ expanded: p.expanded }}
        onPress={p.onPress}
        style={styles.row}
      >
        <View style={[styles.line, styles.head]}>
          <Text style={[styles.symbol, { color: look.text }]} numberOfLines={1}>
            {r.symbol}
          </Text>
          <Text variant="caption" style={muted}>
            {r.exchange}
          </Text>
          <View style={styles.spacer} />
          <StatusPill row={r} testID={`order-status-${id}`} />
        </View>
        <View style={[styles.line, styles.figures]}>
          <Text
            testID={`order-side-${id}`}
            variant="caption"
            style={[
              styles.figure,
              styles.side,
              { color: r.action === 'BUY' ? look.buy : look.sell },
            ]}
          >
            {r.action}
          </Text>
          <Text variant="caption" testID={`order-qty-${id}`} style={strong}>
            {qtyText(r.quantity, meta)}
          </Text>
          <Text variant="caption" style={muted}>
            {r.pricetype || '--'}
          </Text>
          <Text variant="caption" testID={`order-price-${id}`} style={strong}>
            {orderPriceText(r, meta)}
          </Text>
          <Text variant="caption" style={muted}>
            {r.product || '--'}
          </Text>
          <View style={styles.spacer} />
          <Text variant="caption" testID={`order-time-${id}`} style={muted}>
            {timeText(r.timestamp)}
          </Text>
        </View>
      </Pressable>
      {p.children}
    </View>
  )
}

const styles = StyleSheet.create({
  // the board's 1 dp rule in the grid colour under each row
  wrap: { borderBottomWidth: 1 },
  // 12 dp above and below, 16 at the sides, 6 between the two lines; at least a 56 dp target
  row: { minHeight: 56, paddingHorizontal: 16, paddingVertical: 12, gap: 6 },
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
  // the board's plate: 20 high (grows with the OS font), 8 at the sides, a 1 dp line, fully round
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
    minHeight: 20,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderRadius: 999,
  },
  dot: { width: 6, height: 6, borderRadius: 3, flexShrink: 0 },
  pillLabel: { fontSize: 12, lineHeight: 16, fontWeight: '400' },
})
