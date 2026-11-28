// The native Arbitrage scanner (design 7.8, 17.4; ux-bar ARB-L1..L12): every NFO and MCX
// underlying's near-next and near-third calendar spreads from the symbol master, ranked by the
// credit they would pay at the best bid and ask, as a share of the near mid. A quiet header with
// the mode and the feed; the search and filters in two rows; the ranked list, whose values move in
// place every REFRESH_MS while its order moves only at a snapshot the reader is not in the way
// of, or when the reader asks ("Re-rank"). A row opens its trade sheet, which reviews and sends
// the two-leg basket. Each state looks different: the master downloading, missing, the first
// snapshot out, a failed one, no matches, the market closed.
import { FlashList, type FlashListRef, type ViewToken } from '@shopify/flash-list'
import { useRouter } from 'expo-router'
import {
  type JSX,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  BackHandler,
  Keyboard,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native'
import { SafeAreaInsetsContext } from 'react-native-safe-area-context'
import { ApiError, userMessage } from '~/core/http/errors'
import { log } from '~/core/log/logger'
import { tapLight } from '~/core/platform/haptics'
import { isExchangeOpen, istClock } from '~/core/realtime/marketHours'
import type { FeedState } from '~/core/realtime/types'
import { useScreenActive } from '~/core/realtime/useScreenActive'
import { useConnection } from '~/core/services/connection'
import { filterRows, rankRows, type SpreadRow } from '~/market/arbitrage/spread'
import type { ArbPair } from '~/market/arbitrage/universe'
import { ModeBadge } from '~/market/components/ModeBadge'
import { Badge, type Tone } from '~/ui/Badge'
import { Banner } from '~/ui/Banner'
import { Button } from '~/ui/Button'
import { EmptyState } from '~/ui/EmptyState'
import { Icon, type IconName } from '~/ui/Icon'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { useReduceMotion } from '~/ui/useReduceMotion'
import {
  ArbFilterBar,
  ArbFiltersSheet,
  type Filters,
  NO_FILTERS,
  toFilter,
} from '../components/ArbFilters'
import { FreshMark, MAX_SCALE, rowColumns, SpreadRowView } from '../components/SpreadRow'
import { TradeSheet } from '../components/TradeSheet'
import { useSpreadFeed } from '../hooks/useSpreadFeed'
import { useUniverse } from '../hooks/useUniverse'

export const NO_MASTER = "The contract list hasn't downloaded yet."
export const DOWNLOADING = 'Downloading the NFO and MCX contract lists…'
export const NO_MATCH = 'No pairs match these filters'
/** A snapshot re-ranks only after this long with no touch or scroll (ARB-L3). */
export const IDLE_MS = 3000
/** The top this many rows decide whether a snapshot that could not re-rank offers to. */
const TOP = 20
/** The rows below the screen whose legs are held too, so a short scroll lands on live prices. */
const BELOW = 5
/** How long "Updated 4 s ago" stays in the status line. */
const NOTE_MS = 3000
const NO_INSETS = { top: 0, right: 0, bottom: 0, left: 0 }
const NO_PAIRS: readonly ArbPair[] = []
const NO_ROWS: ReadonlyMap<string, SpreadRow> = new Map()
const BACK: IconName = { ios: 'chevron.left', android: 'arrow_back' }
const REFRESH: IconName = { ios: 'arrow.clockwise', android: 'refresh' }
const VIEWABILITY = { itemVisiblePercentThreshold: 10 }
/** Opening times (marketHours' windows), for the closed state. */
const OPENS: Record<string, string> = { NFO: '09:15', MCX: '09:00' }

type Sheet = { kind: 'filters' } | { kind: 'trade'; id: string }
/** The list's order: the pair ids as last ranked, and the rows that membership was read from. */
type Ranking = {
  pairs: readonly ArbPair[] | null
  order: readonly string[]
  basis: ReadonlyMap<string, SpreadRow>
  at: number | null
}

const two = (n: number) => String(n).padStart(2, '0')
/** `14:32:05` in IST. */
function istTime(ms: number): string {
  const { hh, mm, ss } = istClock(ms)
  return `${two(hh)}:${two(mm)}:${two(ss)}`
}

const blank = (pair: ArbPair): SpreadRow => ({ pair, fresh: false, liquid: false, hasData: false })

/** The feed's label and tone: Live and Connecting neutral, Polling a warning (ARB-L7). */
function connOf(feed: FeedState): { label: string; tone: Tone } {
  if (feed === 'live') return { label: 'Live', tone: 'neutral' }
  if (feed === 'polling') return { label: 'Polling', tone: 'warning' }
  return { label: 'Connecting', tone: 'neutral' }
}

/** ARB-L10: after NFO closes while MCX trades, the scanner opens on MCX. */
function openingFilters(now: number): { filters: Filters; nfoClosed: boolean } {
  const nfoClosed = !isExchangeOpen('NFO', now) && isExchangeOpen('MCX', now)
  return { filters: nfoClosed ? { ...NO_FILTERS, exchange: 'MCX' } : NO_FILTERS, nfoClosed }
}

/** The closed state's sentence for the exchanges in view that are closed, or null. */
function closedLine(exchanges: readonly string[], now: number): string | null {
  const closed = exchanges.filter((ex) => !isExchangeOpen(ex, now))
  if (closed.length === 0 || closed.length < exchanges.length) return null
  const [a, b] = closed
  if (closed.length === 1 && a) {
    return `${a} is closed (opens ${OPENS[a] ?? '09:15'} IST). Spreads need live bid and ask.`
  }
  return `${a} and ${b} are closed (they open ${OPENS[a ?? ''] ?? ''} and ${OPENS[b ?? ''] ?? ''} IST). Spreads need live bid and ask.`
}

export function ArbitrageScreen(): JSX.Element {
  const router = useRouter()
  const { c } = useTheme()
  const insets = useContext(SafeAreaInsetsContext) ?? NO_INSETS
  const { width, fontScale } = useWindowDimensions()
  const active = useScreenActive()
  const feedState = useConnection((st) => st.feed)
  const analyzer = useConnection((st) => st.analyzer)
  const transport = useConnection((st) => st.transport)
  const brokerSession = useConnection((st) => st.brokerSession)
  const polling = feedState === 'polling'
  const reduceMotion = useReduceMotion()
  const [openedAt] = useState(() => Date.now())
  const [opening] = useState(() => openingFilters(Date.now()))

  const universe = useUniverse(active)
  const uni = universe.state
  const pairs = uni.kind === 'ready' ? uni.universe.pairs : NO_PAIRS
  const pairById = useMemo(() => new Map(pairs.map((p) => [p.id, p])), [pairs])

  const [filters, setFilters] = useState<Filters>(opening.filters)
  const [nfoNote, setNfoNote] = useState(opening.nfoClosed)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const tradePair = sheet?.kind === 'trade' ? (pairById.get(sheet.id) ?? null) : null

  const [ranking, setRanking] = useState<Ranking>({
    pairs: null,
    order: [],
    basis: NO_ROWS,
    at: null,
  })
  const [pill, setPill] = useState(false)
  const [range, setRange] = useState({ first: 0, last: -1 })
  const [note, setNote] = useState<string | null>(null)
  const [pulled, setPulled] = useState(false)
  const offsetY = useRef(0)
  const touchedAt = useRef(0)
  const logged = useRef(false)
  const listRef = useRef<FlashListRef<string>>(null)

  // the universe's order until the first rank of it
  const order = ranking.pairs === pairs ? ranking.order : pairs.map((p) => p.id)
  const listed = useMemo(() => {
    const rows: SpreadRow[] = []
    for (const id of order) {
      const pair = pairById.get(id)
      if (pair) rows.push(ranking.basis.get(id) ?? blank(pair))
    }
    return filterRows(rows, toFilter(filters)).map((r) => r.pair.id)
  }, [order, pairById, ranking.basis, filters])
  // the rows in view and the few below, once the list has said which are in view
  const visible = useMemo(() => {
    if (range.last < 0) return NO_PAIRS
    const out: ArbPair[] = []
    for (const id of listed.slice(range.first, range.last + 1 + BELOW)) {
      const pair = pairById.get(id)
      if (pair) out.push(pair)
    }
    return out
  }, [listed, range, pairById])

  /** A snapshot landed: re-rank where the reader is not in the way, else offer to (ARB-L3). */
  const onSnapshot = (rows: ReadonlyMap<string, SpreadRow>, manual: boolean) => {
    const ranked = rankRows([...rows.values()])
    const idle = manual || Date.now() - touchedAt.current >= IDLE_MS
    if (sheet === null && offsetY.current <= 0 && idle) {
      setRanking({ pairs, order: ranked.map((r) => r.pair.id), basis: rows, at: Date.now() })
      setPill(false)
      if (!logged.current && uni.kind === 'ready') {
        logged.current = true
        log.info(
          'arbitrage',
          `open arbitrage ${Date.now() - openedAt} ms, pairs ${pairs.length}, master ${uni.fetched}`,
        )
      }
      return
    }
    const top = filterRows(ranked, toFilter(filters))
      .slice(0, TOP)
      .map((r) => r.pair.id)
    if (top.join('\n') !== listed.slice(0, TOP).join('\n')) setPill(true)
  }
  const feed = useSpreadFeed({ pairs, active, polling, visible, sheet: tradePair, onSnapshot })
  const { rows, snapshot } = feed

  const rerank = () => {
    tapLight()
    setRanking({
      pairs,
      order: rankRows([...rows.values()]).map((r) => r.pair.id),
      basis: rows,
      at: Date.now(),
    })
    setPill(false)
    offsetY.current = 0
    listRef.current?.scrollToOffset({ offset: 0, animated: !reduceMotion })
  }
  /** A filter changed: the list keeps its order, and its members are read at today's prices. */
  const changeFilters = (patch: Partial<Filters>) => {
    setFilters((f) => ({ ...f, ...patch }))
    if (patch.exchange !== undefined) setNfoNote(false)
    setRanking((r) => ({ ...r, basis: rows }))
  }
  const refresh = () => {
    const since = feed.refresh()
    if (since === null) return true
    setNote(`Updated ${Math.floor(since / 1000)} s ago`)
    return false
  }
  useEffect(() => {
    if (note === null) return
    const t = setTimeout(() => setNote(null), NOTE_MS)
    return () => clearTimeout(t)
  }, [note])
  useEffect(() => {
    if (!snapshot.pending) setPulled(false)
  }, [snapshot.pending])

  // Android's back closes the filters sheet before it leaves (the trade sheet handles its own).
  const filtersOpen = sheet?.kind === 'filters'
  useEffect(() => {
    if (!filtersOpen) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setSheet(null)
      return true
    })
    return () => sub.remove()
  }, [filtersOpen])

  // --- The list -----------------------------------------------------------------------------
  const columns = rowColumns(width, fontScale)
  const pending = snapshot.at === null
  const onRow = useCallback((pair: ArbPair) => {
    Keyboard.dismiss()
    setSheet({ kind: 'trade', id: pair.id })
  }, [])
  const onViewable = useRef((info: { viewableItems: ViewToken<string>[] }) => {
    let first = Number.POSITIVE_INFINITY
    let last = -1
    for (const v of info.viewableItems) {
      if (v.index === null || v.index === undefined) continue
      first = Math.min(first, v.index)
      last = Math.max(last, v.index)
    }
    setRange(last < 0 ? { first: 0, last: -1 } : { first, last })
  }).current
  const touched = () => {
    touchedAt.current = Date.now()
  }

  let body: ReactNode
  if (uni.kind === 'loading') {
    body = (
      <View testID="arb-skeleton" accessibilityLabel="Loading" style={styles.skeleton}>
        {uni.slow ? (
          <Text testID="arb-downloading" tone="muted" style={styles.downloading}>
            {DOWNLOADING}
          </Text>
        ) : null}
        {['a', 'b', 'c', 'd', 'e', 'f'].map((k) => (
          <View key={k} style={[styles.skeletonRow, { borderColor: c.border }]}>
            <View style={[styles.skeletonName, { backgroundColor: c.muted }]} />
            <View style={[styles.skeletonNum, { backgroundColor: c.muted }]} />
          </View>
        ))}
      </View>
    )
  } else if (uni.kind === 'none') {
    body = (
      <View testID="arb-no-master">
        <EmptyState
          title={NO_MASTER}
          body="Spreads come from the NFO and MCX contract lists, which download from your server once a day."
          action={
            <Button testID="arb-retry" title="Retry" variant="secondary" onPress={universe.retry} />
          }
        />
      </View>
    )
  } else if (listed.length === 0) {
    body = (
      <View testID="arb-no-match">
        <EmptyState
          title={pairs.length === 0 ? 'No calendar pairs in the contract lists' : NO_MATCH}
          action={
            pairs.length === 0 ? undefined : (
              <Button
                testID="arb-clear-filters"
                title="Clear filters"
                variant="secondary"
                onPress={() => changeFilters(NO_FILTERS)}
              />
            )
          }
        />
      </View>
    )
  } else {
    body = (
      <FlashList
        ref={listRef}
        testID="arb-list"
        data={listed}
        keyExtractor={(id) => id}
        renderItem={({ item }) => {
          const pair = pairById.get(item)
          if (!pair) return null
          return (
            <SpreadRowView
              row={rows.get(item) ?? ranking.basis.get(item) ?? blank(pair)}
              pending={pending}
              columns={columns}
              onPress={onRow}
            />
          )
        }}
        extraData={rows}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={VIEWABILITY}
        onScroll={(e) => {
          offsetY.current = e.nativeEvent.contentOffset.y
        }}
        scrollEventThrottle={16}
        onScrollBeginDrag={touched}
        onScrollEndDrag={touched}
        onMomentumScrollEnd={touched}
        onTouchStart={touched}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        refreshing={pulled && snapshot.pending}
        onRefresh={() => setPulled(refresh())}
        contentContainerStyle={{ paddingBottom: insets.bottom }}
      />
    )
  }

  // --- The header and the status line -------------------------------------------------------
  const conn = connOf(feedState)
  /** The exchanges of the rows listed: the closed line names those. */
  const shownExchanges = [...new Set(listed.map((id) => pairById.get(id)?.exchange ?? ''))]
  const anyData = listed.some((id) => rows.get(id)?.hasData)
  const closed =
    uni.kind === 'ready' && !pending && !anyData && listed.length > 0
      ? closedLine(shownExchanges, feed.pricedAt)
      : null
  const status = [
    nfoNote ? 'NFO closed · showing MCX' : null,
    `${listed.length} of ${pairs.length} pairs`,
    note ??
      (ranking.at !== null && ranking.pairs === pairs ? `ranked ${istTime(ranking.at)}` : null),
    polling ? `visible rows every ${Math.round(feed.pollMs / 1000)} s` : null,
  ]
    .filter((x) => x !== null)
    .join(' · ')

  return (
    <View testID="arb-screen" style={[styles.fill, { backgroundColor: c.background }]}>
      <View testID="arb-header" style={{ paddingTop: insets.top }}>
        <View style={styles.headRow}>
          <Pressable
            testID="arb-back"
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={() => router.back()}
            style={styles.iconButton}
          >
            <Icon name={BACK} size={22} color={c.foreground} />
          </Pressable>
          <Text
            accessibilityRole="header"
            numberOfLines={1}
            maxFontSizeMultiplier={MAX_SCALE}
            style={styles.title}
          >
            Arbitrage
          </Text>
          {analyzer === 'unknown' ? null : <ModeBadge mode={analyzer} testID="arb-mode" />}
          <Badge testID="arb-conn" label={conn.label} tone={conn.tone} />
          <Pressable
            testID="arb-refresh"
            accessibilityRole="button"
            accessibilityLabel="Refresh prices"
            disabled={uni.kind !== 'ready'}
            onPress={() => {
              tapLight()
              refresh()
            }}
            style={styles.iconButton}
          >
            <Icon name={REFRESH} size={20} color={c.foreground} />
          </Pressable>
        </View>
        <View testID="arb-status" style={styles.statusRow}>
          <Text
            testID="arb-status-text"
            numberOfLines={1}
            maxFontSizeMultiplier={MAX_SCALE}
            style={[styles.status, { color: c.mutedForeground }]}
          >
            {uni.kind === 'ready' ? status : ''}
          </Text>
          {uni.kind === 'ready' && transport !== 'http' && brokerSession !== 'logged_out' ? (
            <Legend />
          ) : null}
          {transport === 'http' ? (
            <Badge testID="badge-http" label="Not encrypted" tone="warning" />
          ) : null}
          {brokerSession === 'logged_out' ? (
            <Badge testID="badge-broker" label="Broker logged out" tone="danger" />
          ) : null}
        </View>
      </View>
      {uni.kind === 'ready' ? (
        <ArbFilterBar
          value={filters}
          onChange={changeFilters}
          onMore={() => setSheet({ kind: 'filters' })}
        />
      ) : null}
      {snapshot.error !== null && snapshot.error !== undefined ? (
        <Banner
          testID="arb-snapshot-error"
          tone="warning"
          text={
            snapshot.error instanceof ApiError
              ? userMessage(snapshot.error)
              : "Couldn't read the prices."
          }
          action={{ label: 'Retry', onPress: () => refresh() }}
        />
      ) : null}
      {closed ? (
        <Text testID="arb-closed" tone="muted" style={styles.closed}>
          {closed}
        </Text>
      ) : null}
      <View style={styles.fill}>
        {body}
        {pill && uni.kind === 'ready' && listed.length > 0 ? (
          <Pressable
            testID="arb-rerank"
            accessibilityRole="button"
            accessibilityLabel="Re-rank by the latest prices"
            hitSlop={6}
            onPress={rerank}
            style={[styles.pill, { backgroundColor: c.primary }]}
          >
            <Text style={[styles.pillText, { color: c.primaryForeground }]}>Re-rank</Text>
          </Pressable>
        ) : null}
      </View>

      {filtersOpen ? (
        <ArbFiltersSheet value={filters} onChange={changeFilters} onClose={() => setSheet(null)} />
      ) : null}
      {tradePair ? (
        <TradeSheet
          key={tradePair.id}
          pair={tradePair}
          row={rows.get(tradePair.id)}
          feeding={active && !polling}
          reduceMotion={reduceMotion}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </View>
  )
}

/**
 * The marks' one legend, at the end of the status line (ux-bar ARB-L9). It gives way to the G16
 * warnings, which need the room at 360 dp; the line's text truncates before it does.
 */
function Legend() {
  const { c } = useTheme()
  const word = [styles.legendWord, { color: c.mutedForeground }]
  return (
    <View
      testID="arb-legend"
      accessible
      accessibilityLabel="A filled dot is a live price, a ring a stale one"
      style={styles.legend}
    >
      <FreshMark testID="arb-legend-live" fresh />
      <Text maxFontSizeMultiplier={MAX_SCALE} style={word}>
        Live
      </Text>
      <FreshMark testID="arb-legend-stale" fresh={false} />
      <Text maxFontSizeMultiplier={MAX_SCALE} style={word}>
        Stale
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  headRow: { flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: 8, paddingRight: 4 },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, minWidth: 0, fontSize: 17, fontWeight: '600' },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 24,
    paddingHorizontal: 16,
    paddingBottom: 4,
  },
  status: { flex: 1, fontSize: 12, fontVariant: ['tabular-nums'] },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 0 },
  legendWord: { fontSize: 12, marginRight: 4 },
  closed: { fontSize: 12, paddingHorizontal: 16, paddingVertical: 6 },
  skeleton: { paddingTop: 8 },
  downloading: { paddingHorizontal: 16, paddingVertical: 8 },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 56,
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  skeletonName: { width: 96, height: 14, borderRadius: 4 },
  skeletonNum: { width: 56, height: 14, borderRadius: 4 },
  pill: {
    position: 'absolute',
    top: 8,
    alignSelf: 'center',
    minHeight: 36,
    paddingHorizontal: 16,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillText: { fontWeight: '700', fontSize: 13 },
})
