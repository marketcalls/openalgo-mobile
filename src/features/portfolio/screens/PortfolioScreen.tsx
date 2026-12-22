// The Portfolio tab (design 7.6, 7.10): Positions (live P&L from the tick store; a row opens its
// sheet with Close, Add and Chart, and Close all sits in the header's overflow), Holdings
// (statistics with the day's P&L, live P&L; a row opens its sheet with Sell, Add and Chart) and
// Funds. Amounts of money carry the rupee sign. The books refresh on order events, after the
// app's own writes and from a poll while the tab is in front; in polling mode (no live feed)
// positions are read every `POLL_RATES.positions`. While the broker is blocked they show what was
// last read, dimmed. A view-only phone opens the sheets with their order buttons disabled and the
// reason. The broker banner is the tabs layout's (ruling 9).
// The v3 look is the boards "Portfolio" and "Portfolio / Holdings" (Paper file "OpenAlgo Mobile
// v3", page "Pa9 Portfolio", Live dark and Live light): the body on the surface; the segments as
// the Tabs strip (44 high, a hairline below, each tab its label's width with 12 at the sides, the
// current one in the text colour over the accent underline, the rest in text 2); then the
// PortfolioSummary on the canvas, ruled off below: for positions the Total P&L caption (12,
// uppercase, tracked, text 3), the total 30 in the mono face (profit green, loss red, a flat one
// in the text colour) and the open count 12 in text 2 under it, More (a 44 dp target, a 20 dp
// ellipsis in text 2) at the right, 16 above and below, 16 at the left and 8 at the right; for
// holdings the five figures two to a line, each its caption over a 16 mono figure (value and
// investment in the text colour, the rest green, red or flat).
// Departures: the captions' 90% width cannot be drawn in React Native; Geist Mono is not bundled,
// so the platform mono stands in; the total shrinks to stay one line when a large figure would not
// fit beside More (to a floor, the size reckoned in JS: see totalPnlSize); and the open count
// shows "0 open" when nothing is open (the board drops the count with More), as it is the book's
// own figure.
import { type Href, useRouter } from 'expo-router'
import { type ReactElement, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { FlatList, Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native'
import { qk } from '~/core/query/keys'
import { POLL_RATES } from '~/core/realtime/polling'
import { quoteKey } from '~/core/realtime/protocol'
import { useScreenActive } from '~/core/realtime/useScreenActive'
import { useServices } from '~/core/services/services'
import { liveHoldingPnl, livePositionPnl, totals } from '~/market/books/livePnl'
import { type BookName, useBookPolling, useHoldings, usePositionbook } from '~/market/books/queries'
import type {
  HoldingRow as Holding,
  HoldingStats,
  PositionRow as Position,
} from '~/market/books/schemas'
import { useLivePrices } from '~/market/books/useLiveLtps'
import { DroppedNote } from '~/market/components/DroppedNote'
import { LiveSurpriseNotice } from '~/market/components/LiveSurpriseNotice'
import { OutcomeLine } from '~/market/components/OutcomeLine'
import { SemiAutoBanner, SemiAutoBlockedBanner } from '~/market/components/SessionBanners'
import { StaleNote } from '~/market/components/StaleNote'
import { chartHref, ordersHref, ticketHref } from '~/market/links'
import { ALL_POSITIONS, isPositionScope, onPosition, useScopesOut } from '~/market/orders/pending'
import { useBrokerBlocked } from '~/market/session'
import { useViewOnly } from '~/market/tradeAccess'
import { useTrading } from '~/market/trading'
import { PRODUCTS, type Product, type Side } from '~/market/types'
import { EmptyState } from '~/ui/EmptyState'
import { ErrorState } from '~/ui/ErrorState'
import { drawnScale, fitMonoSize } from '~/ui/fitText'
import { fmtPct, fmtQty, fmtRupee, fmtSignedRupee } from '~/ui/format'
import { Icon, type IconName } from '~/ui/Icon'
import { Skeleton } from '~/ui/Skeleton'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import { FundsView } from '../components/FundsView'
import { HoldingRow, holdingId } from '../components/HoldingRow'
import { PositionRow, pnlTone, positionId } from '../components/PositionRow'
import { HoldingSheet, PositionSheet, PositionsMoreSheet } from '../components/RowSheets'
import { NOT_READ, usePositionWrites } from '../hooks/usePositionWrites'

type Segment = 'positions' | 'holdings' | 'funds'

const SEGMENTS: readonly { id: Segment; label: string }[] = [
  { id: 'positions', label: 'Positions' },
  { id: 'holdings', label: 'Holdings' },
  { id: 'funds', label: 'Funds' },
]

/** The tab's own books, which its poll refreshes (ruling 11); funds poll on their own. */
const BOOKS: readonly BookName[] = ['positionbook', 'holdings']

/** In polling mode (no live feed) positions are read at `POLL_RATES.positions` (design 7.6). */
function usePositionsPoll(on: boolean) {
  const s = useServices()
  const pid = s.profile.get().id
  const feedLive = useSyncExternalStore(
    s.realtime.onStatus,
    () => s.realtime.status().state === 'live',
  )
  const poll = on && !feedLive
  useEffect(() => {
    if (!poll) return
    return s.polling.register(
      {
        kind: 'custom',
        intervalMs: () => POLL_RATES.positions,
        run: async () => {
          await s.queryClient.invalidateQueries({ queryKey: qk.positionbook(pid) })
        },
      },
      true,
    )
  }, [poll, s, pid])
}

const rowKey = (r: { exchange: string; symbol: string }) => quoteKey(r.exchange, r.symbol)

const isProduct = (p: string): p is Product => (PRODUCTS as readonly string[]).includes(p)

/** The board's More: a horizontal ellipsis. */
const MORE: IconName = { ios: 'ellipsis', android: 'more_horiz' }

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** The total's size (sp): the board's 30. */
const TOTAL_SIZE = 30
/**
 * The least the total shrinks to, so a crore-sized figure stays one line beside More at 360 dp and
 * the OS font scale 1.3 (a hundred-crore one needs 0.605) and still reads (18 dp at 1.0). Past it
 * the figure stays one line, cut at its end.
 */
const TOTAL_MIN_SCALE = 0.6
/** The summary's insets, More's box and the gap before it: the room the total has is the rest. */
const SUMMARY_LEFT = 16
const SUMMARY_RIGHT = 8
const SUMMARY_GAP = 12
const MORE_SIZE = 44

/**
 * The total's size, in sp as the style takes it, for a figure `text` in `room` dp at the OS font
 * scale `fontScale`: 30 when it fits, else as large as fits, never under 0.6 of 30. The tab reckons
 * it itself: React Native 0.88's layout never reads minimumFontScale, so adjustsFontSizeToFit had
 * no floor (review 2026-12-22).
 */
export function totalPnlSize(text: string, room: number, fontScale: number): number {
  return fitMonoSize({
    text,
    room,
    base: TOTAL_SIZE,
    floor: TOTAL_SIZE * TOTAL_MIN_SCALE,
    scale: drawnScale(fontScale),
  })
}

/** The Portfolio tab's colours for one look: literal copies of the board's values. */
export type PortfolioLook = {
  /** The body's ground under the tabs and the books. */
  surface: string
  /** The summary's ground: Total P&L, or the holdings' figures. */
  canvas: string
  /** The hairline under the tabs and under the summary. */
  line: string
  /** The current tab's underline. */
  accent: string
  /** The current tab's label, a flat total or figure, and the holdings' value and investment. */
  text: string
  /** The other tabs' labels, the open count and the More icon. */
  text2: string
  /** The summary's captions. */
  text3: string
  /** A total or figure above zero. */
  profit: string
  /** A total or figure below zero. */
  loss: string
}

// Read from the Paper file "OpenAlgo Mobile v3": boards "Portfolio / Live dark" (a6Q7; body
// a6Q8.f, tabs a6QB, summary a6QC) and "Portfolio / Live light" (a6RJ; body a6RK.f, tabs a6RR,
// summary a6RQ), "Portfolio / Live dark / Holdings" (a6QI; summary a6QN) and "Portfolio / Live
// light / Holdings" (a6RU; summary a6S1), with the Tabs (Ca1J) and PortfolioSummary (CaEI)
// components.
const PORTFOLIO_DARK: PortfolioLook = {
  surface: '#0a0a0a',
  canvas: '#040404',
  line: '#1e1e1e',
  accent: '#f94ad3',
  text: '#f3f3f3',
  text2: '#ababab',
  text3: '#828282',
  profit: '#3ddf7d',
  loss: '#ff5e5e',
}

const PORTFOLIO_LIGHT: PortfolioLook = {
  surface: '#ffffff',
  canvas: '#f5f5f5',
  line: '#e3e3e3',
  accent: '#c003a0',
  text: '#0f0f0f',
  text2: '#525252',
  text3: '#6e6e6e',
  profit: '#007a34',
  loss: '#cd1622',
}

/** The Portfolio tab's colours for one look (Live light or Live dark). */
export function portfolioLook(scheme: Scheme): PortfolioLook {
  return scheme === 'dark' ? PORTFOLIO_DARK : PORTFOLIO_LIGHT
}

/** A signed figure's colour: profit green above zero, loss red below, else the text colour. */
const signedInk = (n: number | undefined, look: PortfolioLook) => {
  const tone = pnlTone(n)
  return tone === 'profit' ? look.profit : tone === 'loss' ? look.loss : look.text
}

/** The sheet open over the tab: a row's, by its id, or the positions' overflow. */
type Open = { kind: 'position'; id: string } | { kind: 'holding'; id: string } | { kind: 'more' }

export function PortfolioScreen() {
  const { scheme } = useTheme()
  const look = portfolioLook(scheme)
  const blocked = useBrokerBlocked()
  const screenActive = useScreenActive()
  const trading = useTrading()
  const router = useRouter()
  const viewOnly = useViewOnly()
  const [segment, setSegment] = useState<Segment>('positions')
  /** The sheet shown, and a count that makes each open a fresh one. */
  const [sheet, setSheet] = useState<(Open & { n: number }) | null>(null)
  const openSheet = (o: Open) => setSheet((s) => ({ ...o, n: (s?.n ?? 0) + 1 }))
  const closeSheet = () => setSheet(null)
  const positions = usePositionbook()
  const holdings = useHoldings()
  const writes = usePositionWrites()
  // A close still out (its check included) holds its position's Close, and close all every one,
  // whichever screen sent it: a second close would be sized from the unclosed position.
  const out = useScopesOut(trading)
  const anyCloseOut = [...out].some(isPositionScope)
  const go = (href: string) => router.push(href as Href)
  useBookPolling(segment !== 'funds', BOOKS)
  usePositionsPoll(segment === 'positions' && screenActive && !blocked)

  // Open positions (or the holdings) whose contract the server knows: the keys the feed carries.
  const keys = useMemo(() => {
    const rows: readonly (Position | Holding)[] =
      (segment === 'positions'
        ? positions.data?.rows.filter((r) => r.quantity !== 0)
        : segment === 'holdings'
          ? holdings.data?.rows
          : undefined) ?? []
    return [
      ...new Set(
        rows
          .filter((r) => trading.instruments.peek(r.exchange, r.symbol) !== 'unknown')
          .map(rowKey),
      ),
    ]
  }, [segment, positions.data, holdings.data, trading.instruments])
  // Holdings take the quote (mode 2): its previous close gives the day's change.
  const prices = useLivePrices(
    keys,
    segment !== 'funds' && !blocked,
    segment === 'holdings' ? 2 : 1,
  )
  const ltps = useMemo(
    () => Object.fromEntries(Object.entries(prices).map(([k, q]) => [k, q?.ltp])),
    [prices],
  )

  const posLive = useMemo(
    () =>
      (positions.data?.rows ?? []).map((row) => ({
        row,
        live: livePositionPnl(row, row.quantity === 0 ? undefined : ltps[rowKey(row)]),
      })),
    [positions.data, ltps],
  )
  const holdLive = useMemo(
    () =>
      (holdings.data?.rows ?? []).map((row) => {
        const change = prices[rowKey(row)]?.change
        return {
          row,
          live: liveHoldingPnl(row, ltps[rowKey(row)]),
          day: change === undefined ? undefined : change * row.quantity,
        }
      }),
    [holdings.data, ltps, prices],
  )
  const open = posLive.filter((p) => p.row.quantity !== 0).length
  const totalPnl = totals(posLive.map((p) => p.live))
  const totalText = positions.data === undefined ? '--' : fmtSignedRupee(totalPnl)
  // the total's room: the stats' width once laid out; before, the window's less the summary's
  // insets, and More's box and the gap when it shows
  const win = useWindowDimensions()
  const [statsWidth, setStatsWidth] = useState<number | null>(null)
  const totalSize = totalPnlSize(
    totalText,
    statsWidth ??
      win.width - SUMMARY_LEFT - SUMMARY_RIGHT - (open > 0 ? MORE_SIZE + SUMMARY_GAP : 0),
    win.fontScale,
  )
  const shownPosition =
    sheet?.kind === 'position' ? posLive.find((p) => positionId(p.row) === sheet.id) : undefined
  const shownHolding =
    sheet?.kind === 'holding' ? holdLive.find((h) => holdingId(h.row) === sheet.id) : undefined
  /** The ticket on `row` for `action`, in the row's product when the ticket knows it. */
  const ticket = (
    row: { exchange: string; symbol: string },
    action: Side,
    product: string,
    quantity?: number,
  ) =>
    go(
      ticketHref({
        exchange: row.exchange,
        symbol: row.symbol,
        action,
        ...(isProduct(product) ? { product } : {}),
        ...(quantity !== undefined ? { quantity } : {}),
      }),
    )

  return (
    <View style={[styles.fill, { backgroundColor: look.surface }]} testID="portfolio-screen">
      {writes.liveSurprise !== null ? (
        <View style={styles.notice}>
          <LiveSurpriseNotice text={writes.liveSurprise} onDismiss={writes.dismissLiveSurprise} />
        </View>
      ) : null}
      {writes.semiBlocked !== null ? (
        <SemiAutoBlockedBanner message={writes.semiBlocked} />
      ) : (
        <SemiAutoBanner />
      )}
      {writes.outcome !== null ? (
        <OutcomeLine
          outcome={writes.outcome}
          onDismiss={writes.dismissOutcome}
          onViewOrderbook={() => go(ordersHref({ segment: 'all' }))}
        />
      ) : null}
      <View
        testID="pf-segments"
        accessibilityRole="tablist"
        style={[styles.segments, { borderBottomColor: look.line }]}
      >
        {SEGMENTS.map((s) => (
          <SegmentTab
            key={s.id}
            id={s.id}
            label={s.label}
            on={segment === s.id}
            look={look}
            onPress={() => setSegment(s.id)}
          />
        ))}
      </View>
      {segment === 'positions' ? (
        <>
          <View
            testID="pf-summary"
            style={[styles.summary, { backgroundColor: look.canvas, borderBottomColor: look.line }]}
          >
            <View
              testID="pf-total-stats"
              onLayout={(e) => setStatsWidth(e.nativeEvent.layout.width)}
              style={styles.stats}
            >
              <Text testID="pf-total-caption" style={[styles.caption, { color: look.text3 }]}>
                Total P&L
              </Text>
              <Text
                testID="pf-total-pnl"
                numberOfLines={1}
                style={[styles.total, { color: signedInk(totalPnl, look), fontSize: totalSize }]}
              >
                {totalText}
              </Text>
              {positions.data === undefined ? null : (
                <Text testID="pf-open-count" style={[styles.openCount, { color: look.text2 }]}>
                  {`${fmtQty(open)} open`}
                </Text>
              )}
            </View>
            {open > 0 ? (
              <MoreButton
                testID="pf-more"
                color={look.text2}
                onPress={() => openSheet({ kind: 'more' })}
              />
            ) : null}
          </View>
          <BookView
            q={positions}
            dropped={positions.data?.dropped ?? 0}
            rows={posLive}
            empty="No positions today"
            keyOf={(p) => `${p.row.exchange}-${p.row.symbol}-${p.row.product}`}
            render={({ row, live }) => (
              <PositionRow
                row={row}
                live={live}
                onPress={() => openSheet({ kind: 'position', id: positionId(row) })}
              />
            )}
          />
        </>
      ) : segment === 'holdings' ? (
        <>
          <HoldStats stats={holdings.data?.stats} live={holdLive} look={look} />
          <BookView
            q={holdings}
            dropped={holdings.data?.dropped ?? 0}
            rows={holdLive}
            empty="No holdings"
            keyOf={(h) => `${h.row.exchange}-${h.row.symbol}`}
            render={({ row, live }) => (
              <HoldingRow
                row={row}
                live={live}
                onPress={() => openSheet({ kind: 'holding', id: holdingId(row) })}
              />
            )}
          />
        </>
      ) : (
        <FundsView />
      )}
      {shownPosition ? (
        <PositionSheet
          key={sheet?.n}
          row={shownPosition.row}
          live={shownPosition.live}
          ordersDisabled={blocked || viewOnly || writes.busy}
          closeOut={out.has(onPosition(shownPosition.row)) || out.has(ALL_POSITIONS)}
          onCloseOne={() => writes.closeOne(shownPosition.row)}
          onAdd={(side) => ticket(shownPosition.row, side, shownPosition.row.product)}
          onChart={() => go(chartHref(shownPosition.row.exchange, shownPosition.row.symbol))}
          onClose={closeSheet}
        />
      ) : null}
      {shownHolding ? (
        <HoldingSheet
          key={sheet?.n}
          row={shownHolding.row}
          live={shownHolding.live}
          dayPnl={shownHolding.day}
          ordersDisabled={blocked || viewOnly}
          onSell={() => ticket(shownHolding.row, 'SELL', 'CNC', shownHolding.row.quantity)}
          onAdd={() => ticket(shownHolding.row, 'BUY', 'CNC')}
          onChart={() => go(chartHref(shownHolding.row.exchange, shownHolding.row.symbol))}
          onClose={closeSheet}
        />
      ) : null}
      {sheet?.kind === 'more' && open > 0 ? (
        <PositionsMoreSheet
          key={sheet.n}
          open={open}
          disabled={blocked || viewOnly || writes.busy}
          closeOut={anyCloseOut}
          onCloseAll={() => writes.closeAll(open)}
          onClose={closeSheet}
        />
      ) : null}
    </View>
  )
}

/**
 * One tab of the strip (the board's Tabs, size 44): the current one's label in the text colour over
 * the 2 dp accent underline, which lies over the strip's hairline as on the board; the rest in text 2.
 */
function SegmentTab(p: {
  id: Segment
  label: string
  on: boolean
  look: PortfolioLook
  onPress: () => void
}) {
  return (
    <Pressable
      testID={`pf-seg-${p.id}`}
      accessibilityRole="tab"
      accessibilityState={{ selected: p.on }}
      onPress={p.onPress}
      style={[styles.segment, { borderBottomColor: p.on ? p.look.accent : 'transparent' }]}
    >
      <Text
        testID={`pf-seg-${p.id}-label`}
        style={[styles.segmentLabel, { color: p.on ? p.look.text : p.look.text2 }]}
      >
        {p.label}
      </Text>
    </Pressable>
  )
}

/** The header's overflow: a 44 px target, the board's 20 dp ellipsis. */
function MoreButton({
  testID,
  color,
  onPress,
}: {
  testID: string
  color: string
  onPress: () => void
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel="More: Close all"
      onPress={onPress}
      style={styles.more}
    >
      <Icon name={MORE} size={20} color={color} testID={`${testID}-icon`} />
    </Pressable>
  )
}

/**
 * Current value, investment, P&L and P&L %, and the day's P&L. The book's statistics stand until a
 * live price changes a row; then the P&L is the rows' sum, and the value is the investment plus
 * it. The day's P&L is each holding's quantity times its change on the day (its quote's previous
 * close), shown once every holding's change is known: a part of the book would mislead.
 */
function HoldStats(p: {
  stats: HoldingStats | undefined
  live: readonly {
    row: { quantity: number }
    live: { pnl: number | undefined; live: boolean; ltp: number | undefined }
    day: number | undefined
  }[]
  look: PortfolioLook
}) {
  const { look } = p
  const s = p.stats
  const anyLive = p.live.some((h) => h.live.live)
  const invested = s?.totalinvvalue
  const pnl = anyLive ? totals(p.live.map((h) => h.live)) : s?.totalprofitandloss
  const value = anyLive && invested !== undefined ? invested + (pnl ?? 0) : s?.totalholdingvalue
  const pct =
    anyLive && invested !== undefined && invested !== 0
      ? ((pnl ?? 0) / invested) * 100
      : s?.totalpnlpercentage
  const known = p.live.length > 0 && p.live.every((h) => h.day !== undefined)
  const day = known ? p.live.reduce((n, h) => n + (h.day ?? 0), 0) : undefined
  // against yesterday's value: each holding at its previous close (its LTP less the change)
  const before = known
    ? p.live.reduce((n, h) => n + (h.live.ltp ?? 0) * h.row.quantity - (h.day ?? 0), 0)
    : 0
  const dayPct = day !== undefined && before > 0 ? (day / before) * 100 : undefined
  // the board's figure: its caption over the 16 mono figure, half the line wide
  const cell = (label: string, id: string, text: string, color: string) => (
    <View style={styles.statCell}>
      <Text testID={`${id}-label`} style={[styles.caption, { color: look.text3 }]}>
        {label}
      </Text>
      <Text testID={id} style={[styles.statFigure, { color }]}>
        {text}
      </Text>
    </View>
  )
  return (
    <View
      testID="hold-stats"
      style={[styles.holdStats, { backgroundColor: look.canvas, borderBottomColor: look.line }]}
    >
      {cell('Current value', 'hold-stat-value', fmtRupee(value), look.text)}
      {cell('Investment', 'hold-stat-invested', fmtRupee(invested), look.text)}
      {cell('P&L', 'hold-stat-pnl', fmtSignedRupee(pnl), signedInk(pnl, look))}
      {cell('P&L %', 'hold-stat-pct', fmtPct(pct), signedInk(pct, look))}
      {cell(
        "Day's P&L",
        'hold-stat-day',
        day === undefined
          ? '--'
          : `${fmtSignedRupee(day)}${dayPct === undefined ? '' : ` (${fmtPct(dayPct)})`}`,
        signedInk(day, look),
      )}
    </View>
  )
}

type BookQuery = {
  data: unknown
  error: unknown
  isError: boolean
  isRefetchError: boolean
  isRefetching: boolean
  dataUpdatedAt: number
  refetch: () => Promise<unknown>
}

/**
 * A book's rows, or why there are none. Once read, a book still shows while it cannot refresh
 * (blocked, or the last refetch failed), dimmed under "Last updated". Pulling refreshes it.
 */
function BookView<T>(p: {
  q: BookQuery
  dropped: number
  rows: readonly T[]
  empty: string
  keyOf: (row: T) => string
  render: (row: T) => ReactElement
  extra?: string
}) {
  const blocked = useBrokerBlocked()
  const { q } = p
  if (q.data === undefined) {
    if (blocked) return <EmptyState title={NOT_READ} />
    if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />
    return <Skeleton />
  }
  const stale = blocked || q.isRefetchError
  return (
    <View style={styles.fill}>
      <DroppedNote dropped={p.dropped} />
      {stale ? <StaleNote at={q.dataUpdatedAt} /> : null}
      <View testID="portfolio-list" style={[styles.fill, { opacity: stale ? 0.5 : 1 }]}>
        {p.rows.length === 0 ? (
          <EmptyState title={p.empty} />
        ) : (
          <FlatList
            data={p.rows}
            extraData={p.extra}
            keyExtractor={p.keyOf}
            renderItem={({ item }) => p.render(item)}
            refreshing={q.isRefetching}
            onRefresh={() => void q.refetch()}
          />
        )}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  notice: { paddingHorizontal: 16, paddingTop: 8 },
  // the board's strip: edge to edge, a 1 dp hairline below
  segments: { flexDirection: 'row', borderBottomWidth: 1 },
  // a tab: its label's width with 12 at the sides, at least 44 by 44 (the board's size 44); the
  // 2 dp underline sits 1 dp into the strip's hairline (the board's bottom -1), so the strip stays
  // 44 high overall; a tab may shrink (its label wraps) only at very large text sizes
  segment: {
    minWidth: 44,
    minHeight: 44,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 1,
    borderBottomWidth: 2,
    marginBottom: -1,
  },
  segmentLabel: { fontSize: 14, lineHeight: 20, fontWeight: '500', textAlign: 'center' },
  // the board's PortfolioSummary, positions: 16 above and below, 16 at the left and 8 at the right
  // (More's own 44 dp box takes the rest), 12 between, ruled off below
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SUMMARY_GAP,
    paddingVertical: 16,
    paddingLeft: SUMMARY_LEFT,
    paddingRight: SUMMARY_RIGHT,
    borderBottomWidth: 1,
  },
  // the caption, the total and the open count, 4 between
  stats: { flex: 1, gap: 4 },
  // the summary's captions: 12, medium, uppercase, tracked 0.06 em
  caption: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: 0.72,
    textTransform: 'uppercase',
  },
  // the total: 30 in the mono face, medium, tracked -0.02 em; one line, shrunk to fit when it must
  // (its size is totalPnlSize's); the line stays 36 high as it shrinks
  total: {
    fontFamily: MONO_FONT,
    fontSize: TOTAL_SIZE,
    lineHeight: 36,
    fontWeight: '500',
    letterSpacing: -0.6,
    fontVariant: ['tabular-nums'],
  },
  openCount: { fontSize: 12, lineHeight: 16 },
  more: { width: MORE_SIZE, height: MORE_SIZE, alignItems: 'center', justifyContent: 'center' },
  // the board's PortfolioSummary, holdings: two figures to a line, 16 at the sides, 8 above and
  // below (and 8 more round each figure), ruled off below
  holdStats: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  statCell: { width: '50%', paddingVertical: 8, gap: 4 },
  statFigure: {
    fontFamily: MONO_FONT,
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
})
