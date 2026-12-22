// One order-book row (design 7.11: dense, tabular numbers): the contract, the side in its colour,
// the quantity (in lots when the instrument is known), type, price or trigger, product, the status
// as a pill with a dot in its own colour and the time. A field the row could not read shows `--`
// (Review Focus 4). A tap opens its details and actions.
// The v3 look is the component "OrderRow" (CaEE) and its "StatusPill" (CaV, plate form) on the
// boards "Orders / Live dark" and "Orders / Live light" (Paper file "OpenAlgo Mobile v3", page
// "PaM Orders"): every figure in the mono face, the symbol 14 over a 12 line, the row ruled off in
// the grid colour, an expanded row on the raised ground, buy blue and sell orange, and the status
// a raised pill whose dot carries its colour (working grey, complete green, rejected red).
// A long symbol shows whole (RowName): on one line beside the exchange and the pill it was cut at
// its tail on a 360 dp phone, so an option lost its strike and its CE or PE (review 2026-12-22).
import { type ReactNode, useState } from 'react'
import { Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native'
import { isWorking, type OrderRow as Row } from '~/market/books/schemas'
import type { InstrumentCache } from '~/market/instruments/cache'
import type { InstrumentMeta } from '~/market/instruments/meta'
import { fmtTick } from '~/market/instruments/tick'
import { drawnScale, fitMonoWhole, monoWidth } from '~/ui/fitText'
import { fmtQty } from '~/ui/format'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** The row's symbol (mono 14 on a 20 line) and figures (mono 12), 8 apart, 16 in from each side. */
const SYMBOL_SIZE = 14
const SYMBOL_LINE = 20
const FIGURE_SIZE = 12
const GAP = 8
const ROW_INSET = 16
/**
 * The least a long symbol is drawn at, in dp: the size of the figures under it. Shrunk to fit down
 * to here, and past it on a second line, never cut.
 */
const SYMBOL_LEAST_DP = 12
/** The status pill beside its word: 8 at each side, its 1 dp line, the dot and the 6 after it. */
const PILL_CHROME = 2 * 8 + 2 * 1 + 6 + 6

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
 * A row's symbol in a name `nameWidth` dp wide (the symbol, the exchange after it, and the gap that
 * keeps the exchange 16 dp off what follows, as the spacer did), at the OS font scale `fontScale`:
 * 14 when it fits, else as large as fits, never under 12 dp drawn; one that does not fit at 12 dp
 * takes a second line (see fitMonoWhole). In sp, as the style takes them.
 */
export function rowSymbolFit(
  symbol: string,
  exchange: string,
  nameWidth: number,
  fontScale: number,
) {
  const scale = drawnScale(fontScale)
  return fitMonoWhole({
    text: symbol,
    room: nameWidth - 2 * GAP - monoWidth(exchange, FIGURE_SIZE * scale),
    base: SYMBOL_SIZE,
    line: SYMBOL_LINE,
    floor: SYMBOL_LEAST_DP / scale,
    scale,
  })
}

/**
 * The row's name: the symbol, whole (rowSymbolFit), and the exchange after it, in the room the line
 * leaves beside what follows it (the pill, or a trade's time). Before the row is laid out, that
 * room is the window's less the row's 16s, the gap and `aside`, what follows, in dp at the drawn
 * font scale.
 */
export function RowName(p: {
  symbol: string
  exchange: string
  ink: { text: string; text3: string }
  aside: (scale: number) => number
}) {
  const win = useWindowDimensions()
  const [width, setWidth] = useState<number | null>(null)
  const fit = rowSymbolFit(
    p.symbol,
    p.exchange,
    width ?? win.width - 2 * ROW_INSET - GAP - p.aside(drawnScale(win.fontScale)),
    win.fontScale,
  )
  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={[styles.line, styles.head, styles.name]}
    >
      <Text
        style={[
          styles.symbol,
          { color: p.ink.text, fontSize: fit.size, lineHeight: fit.lineHeight },
        ]}
      >
        {p.symbol}
      </Text>
      <Text variant="caption" style={[styles.figure, { color: p.ink.text3 }]}>
        {p.exchange}
      </Text>
      <View style={styles.spacer} />
    </View>
  )
}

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
          <RowName
            symbol={r.symbol}
            exchange={r.exchange}
            ink={look}
            aside={(scale) => PILL_CHROME + monoWidth(statusLabel(r.status), FIGURE_SIZE * scale)}
          />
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
  row: { minHeight: 56, paddingHorizontal: ROW_INSET, paddingVertical: 12, gap: 6 },
  line: { flexDirection: 'row', gap: GAP },
  head: { alignItems: 'center' },
  // the symbol and the exchange, in all the line leaves beside the pill or the time
  name: { flex: 1, minWidth: 0 },
  // the second line's figures share one baseline
  figures: { alignItems: 'baseline' },
  // its size and line are rowSymbolFit's (14 on 20 when it fits)
  symbol: {
    fontFamily: MONO_FONT,
    fontSize: SYMBOL_SIZE,
    lineHeight: SYMBOL_LINE,
    fontWeight: '600',
    flexShrink: 1,
    minWidth: 0,
  },
  figure: {
    fontFamily: MONO_FONT,
    fontSize: FIGURE_SIZE,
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
