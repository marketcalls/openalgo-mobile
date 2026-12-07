// The Portfolio tab (design 7.6, 7.10): Positions (live P&L from the tick store; a row opens its
// sheet with Close, Add and Chart, and Close all sits in the header's overflow), Holdings
// (statistics with the day's P&L, live P&L; a row opens its sheet with Sell, Add and Chart) and
// Funds. Amounts of money carry the rupee sign. The books refresh on order events, after the
// app's own writes and from a poll while the tab is in front; in polling mode (no live feed)
// positions are read every `POLL_RATES.positions`. While the broker is blocked they show what was
// last read, dimmed. A view-only phone opens the sheets with their order buttons disabled and the
// reason. The broker banner is the tabs layout's (ruling 9).
import { type Href, useRouter } from 'expo-router'
import {
  type ReactElement,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react'
import { FlatList, Pressable, StyleSheet, View } from 'react-native'
import { qk } from '~/core/query/keys'
import { POLL_RATES } from '~/core/realtime/polling'
import { quoteKey } from '~/core/realtime/protocol'
import { LiveContext } from '~/core/realtime/useLive'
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
import { fmtPct, fmtQty, fmtRupee, fmtSignedRupee } from '~/ui/format'
import { Icon, type IconName } from '~/ui/Icon'
import { Skeleton } from '~/ui/Skeleton'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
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

const MORE: IconName = { ios: 'ellipsis.circle', android: 'more_vert' }

/** The sheet open over the tab: a row's, by its id, or the positions' overflow. */
type Open = { kind: 'position'; id: string } | { kind: 'holding'; id: string } | { kind: 'more' }

export function PortfolioScreen() {
  const { c } = useTheme()
  const blocked = useBrokerBlocked()
  const screenActive = useScreenActive()
  const trading = useTrading()
  const router = useRouter()
  const viewOnly = useViewOnly()
  const live = useContext(LiveContext)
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
        const change = prices[rowKey(row)]?.change ?? live?.store.get(rowKey(row))?.change
        return {
          row,
          live: liveHoldingPnl(row, ltps[rowKey(row)]),
          day: change === undefined ? undefined : change * row.quantity,
        }
      }),
    [holdings.data, ltps, prices, live],
  )
  const open = posLive.filter((p) => p.row.quantity !== 0).length
  const totalPnl = totals(posLive.map((p) => p.live))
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
    <View style={[styles.fill, { backgroundColor: c.background }]} testID="portfolio-screen">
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
      <View style={styles.segments}>
        {SEGMENTS.map((s) => (
          <Pressable
            key={s.id}
            testID={`pf-seg-${s.id}`}
            accessibilityRole="tab"
            accessibilityState={{ selected: segment === s.id }}
            onPress={() => setSegment(s.id)}
            style={[
              styles.segment,
              { borderBottomColor: segment === s.id ? c.primary : 'transparent' },
            ]}
          >
            <Text
              tone={segment === s.id ? 'default' : 'muted'}
              style={{ fontWeight: segment === s.id ? '700' : '400' }}
            >
              {s.label}
            </Text>
          </Pressable>
        ))}
      </View>
      {segment === 'positions' ? (
        <>
          <View style={styles.header}>
            <View style={styles.stats}>
              <Text variant="caption" tone="muted">
                Total P&L
              </Text>
              <Text variant="title" tone={pnlTone(totalPnl)} testID="pf-total-pnl">
                {positions.data === undefined ? '--' : fmtSignedRupee(totalPnl)}
              </Text>
            </View>
            {positions.data === undefined ? null : (
              <Text variant="caption" tone="muted" testID="pf-open-count">
                {`${fmtQty(open)} open`}
              </Text>
            )}
            {open > 0 ? (
              <MoreButton testID="pf-more" onPress={() => openSheet({ kind: 'more' })} />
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
          <HoldStats stats={holdings.data?.stats} live={holdLive} />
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

/** The header's overflow: a 44 px target. */
function MoreButton({ testID, onPress }: { testID: string; onPress: () => void }) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel="More: Close all"
      onPress={onPress}
      style={styles.more}
    >
      <Icon name={MORE} size={22} />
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
}) {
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
  const cell = (label: string, id: string, text: string, tone?: 'profit' | 'loss' | 'default') => (
    <View style={styles.statCell}>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <Text variant="mono" tone={tone} testID={id}>
        {text}
      </Text>
    </View>
  )
  return (
    <View testID="hold-stats" style={styles.holdStats}>
      {cell('Current value', 'hold-stat-value', fmtRupee(value))}
      {cell('Investment', 'hold-stat-invested', fmtRupee(invested))}
      {cell('P&L', 'hold-stat-pnl', fmtSignedRupee(pnl), pnlTone(pnl))}
      {cell('P&L %', 'hold-stat-pct', fmtPct(pct), pnlTone(pct))}
      {cell(
        "Day's P&L",
        'hold-stat-day',
        day === undefined
          ? '--'
          : `${fmtSignedRupee(day)}${dayPct === undefined ? '' : ` (${fmtPct(dayPct)})`}`,
        pnlTone(day),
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
  segments: { flexDirection: 'row', paddingHorizontal: 8 },
  segment: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: 2,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  stats: { flex: 1 },
  more: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  holdStats: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 12,
  },
  statCell: { minWidth: '40%' },
})
