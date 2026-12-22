// The Orders tab (design 7.6, 7.10, 17.3): Open (the default, working orders), All orders (newest
// first), Trades, and GTT while the server serves GTT for the broker in this mode. Open and All
// orders show the order book's statistics as compact chips (not Trades or GTT, whose books they
// are not); Open alone has Cancel all, which cancels every open order in the account, and only
// while one is open. A tap on an order opens its details and actions. An empty Open says what
// shows there and offers the next step. A view-only phone has Cancel all, Modify and Cancel
// disabled, with the reason. The books refresh on order events, after the app's own writes and
// from a poll while the tab is in front (the GTT book only on demand, design 12); while the broker
// is blocked they show what was last read, dimmed. The broker banner is the tabs layout's
// (ruling 9).
// The v3 look is the board "Orders" (Paper file "OpenAlgo Mobile v3", page "PaM Orders", Live dark
// and Live light): the body on the surface; the segments as the Tabs strip (44 high, a hairline
// below, each tab its label's width with 12 at the sides, the current one in the text colour over
// the accent underline, the rest in text 2); the statistics as BookStats (16 inset, raised 28 dp
// chips 4 round, the word in text 2 and the count in the mono face, Buy blue and Sell orange,
// ruled off below) with the view-only note and then Cancel all at the right under them.
// Departures: Cancel all keeps the app Button's 48 dp target (the board's is 36); the chip's 5 dp
// between word and count is the word's trailing space, so the chip still reads "Open 2"; and an
// empty Open keeps its statistics (the board's empty Open has none), as they are the book's figures.
import { type Href, useLocalSearchParams, useRouter } from 'expo-router'
import { type ReactElement, useEffect, useMemo, useState } from 'react'
import { FlatList, Platform, Pressable, StyleSheet, View } from 'react-native'
import { GttList, useGttWrites } from '~/features/gtt'
import { type BookName, useBookPolling, useOrderbook, useTradebook } from '~/market/books/queries'
import {
  isWorking,
  type OrderRow as Order,
  type OrderStats,
  type TradeRow as Trade,
} from '~/market/books/schemas'
import { BookEmpty } from '~/market/components/BookEmpty'
import { DroppedNote } from '~/market/components/DroppedNote'
import { LiveSurpriseNotice } from '~/market/components/LiveSurpriseNotice'
import { OutcomeLine } from '~/market/components/OutcomeLine'
import { SemiAutoBanner, SemiAutoBlockedBanner } from '~/market/components/SessionBanners'
import { StaleNote } from '~/market/components/StaleNote'
import { ViewOnlyNote } from '~/market/components/ViewOnlyNote'
import { useGttSupport } from '~/market/gtt/queries'
import { chartHref, depthHref, modifyHref } from '~/market/links'
import { onOrder, useScopesOut } from '~/market/orders/pending'
import { useBrokerBlocked } from '~/market/session'
import { useViewOnly } from '~/market/tradeAccess'
import { useTrading } from '~/market/trading'
import { Button } from '~/ui/Button'
import { EmptyState } from '~/ui/EmptyState'
import { ErrorState } from '~/ui/ErrorState'
import { fmtQty } from '~/ui/format'
import type { IconName } from '~/ui/Icon'
import { Skeleton } from '~/ui/Skeleton'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import { OrderActions } from '../components/OrderActions'
import { knownMeta, OrderRow, orderSummary, timeText } from '../components/OrderRow'
import { TradeRow } from '../components/TradeRow'
import { NOT_READ, useOrderWrites } from '../hooks/useOrderWrites'

type Segment = 'open' | 'all' | 'trades' | 'gtt'

const SEGMENTS: readonly { id: Segment; label: string }[] = [
  { id: 'open', label: 'Open' },
  { id: 'all', label: 'All orders' },
  { id: 'trades', label: 'Trades' },
  { id: 'gtt', label: 'GTT' },
]

/** The tab's own books, which its poll refreshes (ruling 11). */
const BOOKS: readonly BookName[] = ['orderbook', 'tradebook']

const count = (n: number | undefined) => (n === undefined ? '--' : fmtQty(n))

const EMPTY: IconName = { ios: 'tray', android: 'inbox' }

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** The Orders tab's colours for one look: literal copies of the board's values. */
export type OrdersLook = {
  /** The body's ground under the tabs, the statistics and the book. */
  surface: string
  /** A statistic chip's ground. */
  raised: string
  /** The hairline under the tabs and under the statistics. */
  line: string
  /** The current tab's underline. */
  accent: string
  /** The current tab's label, and the Open, Completed and Rejected counts. */
  text: string
  /** The other tabs' labels, and a chip's word. */
  text2: string
  /** The Buy count. */
  buy: string
  /** The Sell count. */
  sell: string
}

// Read from the Paper file "OpenAlgo Mobile v3": boards "Orders / Live dark" (a6ON; body a6OO.f,
// tabs a6OR, statistics a6OS) and "Orders / Live light" (a6OW; body a6OX.f, tabs a6P2, statistics
// a6P1), with the Tabs (Ca1J) and BookStats (CaEF) components.
const ORDERS_DARK: OrdersLook = {
  surface: '#0a0a0a',
  raised: '#131313',
  line: '#1e1e1e',
  accent: '#f94ad3',
  text: '#f3f3f3',
  text2: '#ababab',
  buy: '#5ea1ff',
  sell: '#fe973b',
}

const ORDERS_LIGHT: OrdersLook = {
  surface: '#ffffff',
  raised: '#f6f6f6',
  line: '#e3e3e3',
  accent: '#c003a0',
  text: '#0f0f0f',
  text2: '#525252',
  buy: '#1957d2',
  sell: '#c14900',
}

/** The Orders tab's colours for one look (Live light or Live dark). */
export function ordersLook(scheme: Scheme): OrdersLook {
  return scheme === 'dark' ? ORDERS_DARK : ORDERS_LIGHT
}

/**
 * The order book's statistics as chips (the board's BookStats): each word in text 2, its count in
 * the mono face, Buy and Sell in their sides' colours.
 */
function StatChips({ stats: s, look }: { stats: OrderStats | undefined; look: OrdersLook }) {
  const chip = (id: string, label: string, n: number | undefined, color = look.text) => (
    <View
      key={id}
      testID={`orders-stat-${id}-chip`}
      style={[styles.chip, { backgroundColor: look.raised }]}
    >
      <Text
        testID={`orders-stat-${id}`}
        variant="caption"
        style={[styles.chipLabel, { color: look.text2 }]}
      >
        {`${label} `}
        <Text
          testID={`orders-stat-${id}-count`}
          variant="caption"
          style={[styles.chipCount, { color }]}
        >
          {count(n)}
        </Text>
      </Text>
    </View>
  )
  return (
    <View testID="orders-stats" style={styles.chips}>
      {chip('open', 'Open', s?.total_open_orders)}
      {chip('completed', 'Completed', s?.total_completed_orders)}
      {chip('rejected', 'Rejected', s?.total_rejected_orders)}
      {chip('buy', 'Buy', s?.total_buy_orders, look.buy)}
      {chip('sell', 'Sell', s?.total_sell_orders, look.sell)}
    </View>
  )
}

/** Newest first by `key`; rows that tie, or have none (last), keep the book's order. */
function newestFirst<T, K extends number | string>(
  rows: readonly T[],
  key: (r: T) => K | null,
): T[] {
  return rows
    .map((r, i) => ({ r, i, k: key(r) }))
    .sort((a, b) => {
      if (a.k === b.k) return a.i - b.i
      if (a.k === null) return 1
      if (b.k === null) return -1
      return a.k < b.k ? 1 : -1
    })
    .map((x) => x.r)
}

/** A trade's `HH:MM:SS`, which orders the day's trades; null when it has none. */
const tradeTime = (t: Trade) => {
  const s = timeText(t.timestamp)
  return s === '--' ? null : s
}

export function OrdersScreen() {
  const { scheme } = useTheme()
  const look = ordersLook(scheme)
  const blocked = useBrokerBlocked()
  const viewOnly = useViewOnly()
  const [segment, setSegment] = useState<Segment>('open')
  const [expanded, setExpanded] = useState<string | null>(null)
  // A link may name the segment (`ordersHref`): the ticket's result opens All orders, where a
  // filled or rejected order shows, which Open would leave out.
  const param = useLocalSearchParams<{ segment?: string }>().segment
  useEffect(() => {
    const linked = SEGMENTS.find((x) => x.id === param)
    if (!linked) return
    setSegment(linked.id)
    setExpanded(null)
  }, [param])
  const book = useOrderbook()
  const writes = useOrderWrites()
  const gtt = useGttWrites()
  // GTT shows only while it is served for the broker in this mode; a link to it, or the segment
  // left on when that changes, shows Open meanwhile.
  const gttShown = useGttSupport().state === 'yes'
  const shown: Segment = segment === 'gtt' && !gttShown ? 'open' : segment
  // The notices of the shown segment's writes: one outcome line and one Semi-Auto banner (ruling 29).
  const notices = shown === 'gtt' ? gtt : writes
  useBookPolling(true, BOOKS)
  const open = book.data?.orders.filter(isWorking).length ?? 0
  // A write still out on an order (a modify or a cancel): cancel all waits for its outcome too.
  const anyOrderOut = [...useScopesOut(useTrading())].some((x) => x.startsWith('order:'))

  return (
    <View style={[styles.fill, { backgroundColor: look.surface }]} testID="orders-screen">
      {notices.liveSurprise !== null ? (
        <View style={styles.notice}>
          <LiveSurpriseNotice text={notices.liveSurprise} onDismiss={notices.dismissLiveSurprise} />
        </View>
      ) : null}
      {notices.semiBlocked !== null ? (
        <SemiAutoBlockedBanner message={notices.semiBlocked} />
      ) : (
        <SemiAutoBanner />
      )}
      {notices.outcome !== null ? (
        <OutcomeLine outcome={notices.outcome} onDismiss={notices.dismissOutcome} />
      ) : null}
      <View
        testID="orders-segments"
        accessibilityRole="tablist"
        style={[styles.segments, { borderBottomColor: look.line }]}
      >
        {SEGMENTS.filter((s) => s.id !== 'gtt' || gttShown).map((s) => (
          <SegmentTab
            key={s.id}
            id={s.id}
            label={s.label}
            on={shown === s.id}
            look={look}
            onPress={() => {
              setSegment(s.id)
              setExpanded(null)
            }}
          />
        ))}
      </View>
      {shown === 'open' || shown === 'all' ? (
        <View testID="orders-header" style={[styles.header, { borderBottomColor: look.line }]}>
          <StatChips stats={book.data?.stats} look={look} />
          {shown === 'open' && open > 0 ? (
            <>
              <ViewOnlyNote />
              <View style={styles.cancelAll}>
                <Button
                  testID="orders-cancel-all"
                  title={`Cancel all (${open})`}
                  variant="secondary"
                  disabled={blocked || writes.busy || anyOrderOut || viewOnly}
                  onPress={() => writes.cancelAll(open)}
                />
              </View>
            </>
          ) : null}
        </View>
      ) : null}
      {shown === 'gtt' ? (
        <GttList writes={gtt} />
      ) : shown === 'trades' ? (
        <Trades />
      ) : (
        <Orders
          q={book}
          segment={shown}
          expanded={expanded}
          onToggle={(id) => setExpanded((e) => (e === id ? null : id))}
          writes={writes}
          onAll={() => {
            setSegment('all')
            setExpanded(null)
          }}
        />
      )}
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
  look: OrdersLook
  onPress: () => void
}) {
  return (
    <Pressable
      testID={`orders-seg-${p.id}`}
      accessibilityRole="tab"
      accessibilityState={{ selected: p.on }}
      onPress={p.onPress}
      style={[styles.segment, { borderBottomColor: p.on ? p.look.accent : 'transparent' }]}
    >
      <Text
        testID={`orders-seg-${p.id}-label`}
        style={[styles.segmentLabel, { color: p.on ? p.look.text : p.look.text2 }]}
      >
        {p.label}
      </Text>
    </Pressable>
  )
}

function Orders(p: {
  q: ReturnType<typeof useOrderbook>
  segment: 'open' | 'all'
  expanded: string | null
  onToggle: (orderid: string) => void
  writes: ReturnType<typeof useOrderWrites>
  /** An empty Open's next step when the day has other orders. */
  onAll: () => void
}) {
  const router = useRouter()
  const trading = useTrading()
  const blocked = useBrokerBlocked()
  // A write still out on an order (a modify sheet's that went, or this tab's cancel) holds its
  // Modify and Cancel until its outcome is known, whichever screen sent it.
  const out = useScopesOut(trading)
  const { q, writes } = p
  const data = q.data
  const rows = useMemo(() => {
    const all = data?.orders ?? []
    return newestFirst(p.segment === 'open' ? all.filter(isWorking) : all, (r) => r.placedAt)
  }, [data, p.segment])
  const go = (href: string) => router.push(href as Href)

  const render = (r: Order) => {
    const meta = knownMeta(trading.instruments, r.exchange, r.symbol)
    const open = p.expanded === r.orderid
    const pending = out.has(onOrder(r.orderid))
    return (
      <OrderRow row={r} meta={meta} expanded={open} onPress={() => p.onToggle(r.orderid)}>
        {open ? (
          <OrderActions
            row={r}
            meta={meta}
            working={isWorking(r)}
            pending={pending}
            writesDisabled={blocked || writes.busy || pending}
            onModify={() => go(modifyHref(r.orderid))}
            onCancel={() => writes.cancel(r, orderSummary(r, meta))}
            onDepth={() => go(depthHref(r.exchange, r.symbol))}
            onChart={() => go(chartHref(r.exchange, r.symbol))}
          />
        ) : null}
      </OrderRow>
    )
  }

  const any = (data?.orders.length ?? 0) > 0
  return (
    <BookView
      q={q}
      dropped={data?.dropped ?? 0}
      rows={rows}
      empty={
        p.segment === 'open' ? (
          <BookEmpty
            testID="orders-empty"
            icon={EMPTY}
            title="No open orders"
            body="Orders you place show here until they fill or are cancelled."
          >
            <Button
              testID="orders-empty-action"
              title={any ? "See today's orders" : 'Go to Watchlist'}
              variant="secondary"
              onPress={any ? p.onAll : () => go('/')}
            />
          </BookEmpty>
        ) : (
          'No orders today'
        )
      }
      keyOf={(r) => r.orderid}
      render={render}
      extra={`${p.expanded}|${blocked}|${writes.busy}|${[...out].join(',')}`}
    />
  )
}

function Trades() {
  const { instruments } = useTrading()
  const q = useTradebook()
  const data = q.data
  const rows = useMemo(() => newestFirst(data?.rows ?? [], tradeTime), [data])
  return (
    <BookView
      q={q}
      dropped={data?.dropped ?? 0}
      rows={rows}
      empty="No trades today"
      keyOf={(r, i) => `${r.orderid}-${i}`}
      render={(r) => <TradeRow row={r} meta={knownMeta(instruments, r.exchange, r.symbol)} />}
    />
  )
}

type BookQuery = {
  data: unknown
  error: unknown
  isError: boolean
  isRefetchError: boolean
  dataUpdatedAt: number
  refetch: () => Promise<unknown>
}

/**
 * A book's rows, or why there are none. Once read, a book still shows while it cannot refresh
 * (blocked, or the last refetch failed), dimmed under "Last updated".
 */
function BookView<T>(p: {
  q: BookQuery
  dropped: number
  rows: readonly T[]
  /** A line, or a whole empty state of its own. */
  empty: string | ReactElement
  keyOf: (row: T, index: number) => string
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
      <View testID="orders-list" style={[styles.fill, { opacity: stale ? 0.5 : 1 }]}>
        {p.rows.length === 0 ? (
          typeof p.empty === 'string' ? (
            <EmptyState title={p.empty} />
          ) : (
            p.empty
          )
        ) : (
          <FlatList
            data={p.rows}
            extraData={p.extra}
            keyExtractor={p.keyOf}
            renderItem={({ item }) => p.render(item)}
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
  // the board's BookStats: 16 inset, 12 between the chips, the note and Cancel all; ruled off below
  header: { gap: 12, padding: 16, borderBottomWidth: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  // a chip: 28 high (grows with the OS font), 8 at the sides, 4 round
  chip: { minHeight: 28, paddingHorizontal: 8, borderRadius: 4, justifyContent: 'center' },
  chipLabel: { fontSize: 12, lineHeight: 16 },
  chipCount: {
    fontFamily: MONO_FONT,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  // Cancel all at the right, under the chips and any view-only note
  cancelAll: { flexDirection: 'row', justifyContent: 'flex-end' },
})
