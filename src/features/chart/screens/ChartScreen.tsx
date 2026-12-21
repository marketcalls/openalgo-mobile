// The chart (design 7.9): openalgo-charts in a DOM page that native feeds through pushes. In 0.3.0
// the chart uses the screen (its design 2): the page shows no chrome of its own, a thin overlay
// line sits over the plot's top-left (Back, the instrument, its price, the mode and One-tap), the
// notices of the writes that start here sit under the chart, as on Orders, and the floating bar
// sits in its own strip under them (ruling V-R2), inside the bottom safe area.
// - BUY and SELL are the bar's (they were the page's in 0.2.0) and send the page's own trade
//   intent through the same handler (useChartIntents): the ticket, or one-tap with its checks, and
//   the ticket whenever the page holds the trader's own code. The lots are One-tap trading's
//   quantity for the segment (owner 2026-12-01). They show only on a ready page for an instrument
//   that takes orders (RF 3). The bar is the only way to them: a trade intent from the page is
//   dropped and logged (ruling V-R8), so nothing the page sends can place an order or choose
//   its lots.
// - The bar's interval is what the page last said (chartState), a dash until a page says it; its
//   commands go to the page as chart.command pushes. Draw is selected while the page says its
//   drawing rail is out, and asks for the opposite (design 8.1). The page's legend starts under
//   the overlay line (chart.init's legendTop).
// - More (the bar's last control) holds the chart type, the widget's Settings, Objects and Go to
//   date, market depth (for an instrument that has one) and the chart setup line. A pick closes
//   the sheet first, then acts: the widget's dialogs open inside the WebView. The page's chart
//   types are read when the sheet opens, as the interval sheet reads the favourites.
// - The page gets chart.init once it has loaded, from the route's instrument, the interval list,
//   the session calendar and the instrument's metadata. A source still out 3 s after the load
//   goes as its fallback, and the calendar and metadata are pushed when they come. The books'
//   lines follow whenever they change, and are drawn again each time the chart is back in
//   front, so a line dragged to a modify that never happened is back at its price (RF 6).
// - A symbol change on the page changes the instrument here at once, without a new page; the
//   intents then act only on the new one (RF 1).
// - The bar's symbol opens search for this chart (design 8.5): the chart waits for its pick
//   under a token in search's route, and asks the page to show what was picked. The screen
//   follows only the page's own symbol intent, as for a change in the widget's symbol box. The
//   wait goes when the chart does, and a new press replaces it.
// - A page that does not get ready in 20 s, fails its first load, or whose WebView the OS killed
//   (RF 3) gives a message and Reload, which lets go of what it held and starts a new page, sent
//   nothing before its own 'loaded' (the last load's wait and setup are not its). A first load
//   that failed while the chart was hidden (its requests wait for the chart) loads again once
//   the chart is back in front. Any other page error is only logged.
// - Chart sync (its design 5.4, 12), with a provider only: the web's setup for the page
//   (prepareChart) is one more source of chart.init, and one the init always waits for, as the
//   page would otherwise build the web's stored studies without the checks the setup asks for;
//   prepareChart bounds its own wait, and the ready timeout stands behind it. The screen holds
//   chartMounted while its page is mounted, and the page is keyed by the chart-storage epoch it
//   was posted under, so the one apply that may land while a chart is on screen starts a new page.
//   A page is marked "custom code" before its init when the setup lists an indicator module, and
//   by the module route; while marked, BUY and SELL open the ticket and links are refused. A line
//   in More's sheet says where the setup comes from. Without a provider, all of this is
//   today's code path.
// The v3 look is the boards "Chart / Live dark" and "Chart / Live light" (Paper file "OpenAlgo
// Mobile v3", page "PaL Chart"), a MobileScreen (CaE2) with no header: the status bar's strip on
// the canvas (MobileStatusBar, CaDZ), the chart's area on the body's surface (the chart page's own
// ground, ChartCanvas), and the bar's strip on the canvas with the bar 8 dp in from the sides and
// 4 dp from its top and bottom, the gesture inset under it on the same canvas (MobileChartBar,
// CaE9). The overlay line, the notices, the bar and the sheets are their own components'. What the
// screen paints is only grounds and its own words: the chart page draws everything inside it.
// The boards draw no failed, unknown or polling state, so those follow the closest specs:
// - A page that failed or was closed, and an expired or unknown contract, take the component
//   "ToolFrame"'s (CaEW) blank for a hosted page that did not load: centred in the chart's area,
//   16 dp apart, 32 in from the sides and 80 from the bottom, the alert icon 32 in text 3, the
//   message 16/24 (500) in the text colour, centred, and Reload the primary Button.
// - The polling note takes the ToolFrame's note: 12/16 in text 3, 16 dp in from the sides and 8
//   from the top and bottom, on the notices band's surface.
// Departures, each to keep what the screen already promised:
// - The status bar's and the gesture inset's heights are the device's safe area (the boards draw
//   32 and 20): the chart keeps clear of whatever the OS puts there. The screen paints their
//   ground; their time, icons and handle are the OS's own.
// - The loading cover keeps the shared Skeleton on the chart's surface: no board draws a chart
//   loading, and the ToolFrame's loading layout is a tool page's.
import { type Href, useFocusEffect, useRouter } from 'expo-router'
import { type JSX, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BackHandler, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useChartSync, useChartSyncState } from '~/core/chartsync/contract'
import { type OneTapDefaults, usePrefs } from '~/core/config/prefs'
import { log } from '~/core/log/logger'
import { quoteKey } from '~/core/realtime/protocol'
import { useScreenActive } from '~/core/realtime/useScreenActive'
import { useConnection } from '~/core/services/connection'
import { useServices } from '~/core/services/services'
import { DomHost } from '~/dom/bridge/DomHost'
import { createOutbox, type Outbox } from '~/dom/bridge/outbox'
import {
  CHART_TOPICS,
  type ChartCommand,
  type ChartDomProps,
  type ChartInit,
  type ChartMeta,
  type ChartReplayState,
  type ChartSetupInit,
  type ChartState,
  type ChartTypeChoice,
  type DomEvent,
  type DomIntentMsg,
  type Inst,
  type JSONValue,
} from '~/dom/bridge/protocol'
import { DEFAULT_CALENDARS } from '~/market/chart/calendar'
import { favouritesOf, intervalName } from '~/market/chart/intervalSheet'
import { FALLBACK_INTERVALS } from '~/market/chart/intervals'
import { useChartIntervals, useSessionCalendars } from '~/market/chart/queries'
import { awaitSymbolPick } from '~/market/chart/symbolPick'
import { LiveSurpriseNotice } from '~/market/components/LiveSurpriseNotice'
import { OutcomeLine } from '~/market/components/OutcomeLine'
import {
  BrokerBanner,
  SemiAutoBanner,
  SemiAutoBlockedBanner,
} from '~/market/components/SessionBanners'
import { ALL_EXCHANGES } from '~/market/instruments/exchanges'
import type { InstrumentMeta } from '~/market/instruments/meta'
import { useInstrument } from '~/market/instruments/useInstrument'
import { depthHref, ordersHref, searchHref } from '~/market/links'
import { oneTapDefaultsFor } from '~/market/orders/oneTap'
import { useOpenOrBack } from '~/market/useOpenOrBack'
import { Button } from '~/ui/Button'
import { Icon, type IconName } from '~/ui/Icon'
import { Skeleton } from '~/ui/Skeleton'
import { StatusBadges } from '~/ui/StatusBadges'
import { Text } from '~/ui/Text'
import { toast } from '~/ui/Toast'
import { type Scheme, useTheme } from '~/ui/theme'
import { AddIntervalSheet } from '../components/AddIntervalSheet'
import { ChartBar } from '../components/ChartBar'
import { ChartMoreSheet } from '../components/ChartMoreSheet'
import { ChartNotices } from '../components/ChartNotices'
import { ChartOverlay, OVERLAY_MAX_SCALE } from '../components/ChartOverlay'
import { ChartSetupSheet } from '../components/ChartSetupSheet'
import { IntervalSheet } from '../components/IntervalSheet'
import { ReplayBar } from '../components/ReplayBar'
import { ReplayJumpSheet, ReplaySpeedSheet } from '../components/ReplaySheets'
import { ChartDom } from '../entry'
import { useChartBooks } from '../hooks/useChartBooks'
import { type ChartPageSync, useChartGateway } from '../hooks/useChartGateway'
import { useChartIntents } from '../hooks/useChartIntents'
import { NO_PAGE_REPORT, type PageReport, useChartSetupNote } from '../hooks/useChartSetupNote'
import { useIntervalStars } from '../hooks/useIntervalStars'
import { barLots, legendTopOf, showsDepth, showsTrade } from '../model/bar'

export const CHART_READY_TIMEOUT_MS = 20_000
export const POLLING_NOTE = 'Polling: the last candle updates every few seconds.'
export const GONE_COPY = 'The chart was closed to free memory.'
export const TIMEOUT_COPY = "The chart didn't load."
/** A link from a page that holds the trader's own code (chart sync design 12.3). */
export const LINKS_OFF_COPY = 'Links are off while your own indicators are on this chart.'

/** How long a loaded page waits for a source before it opens with that source's fallback. */
const SOURCE_WAIT_MS = 3_000
/** A symbol longer than the bridge's own bound is not one the app trades. */
const MAX_SYMBOL = 64
/** At most one line per 10 s for the errors a ready page reports, and for its dropped trades. */
const ERROR_LOG_EVERY_MS = 10_000
const EXCHANGES: ReadonlySet<string> = new Set(ALL_EXCHANGES)

// The wrapper gives the WebView no size without a style, and a new object each render would
// render the page again (DomHost, spike CHANGES.chart.md §9): one constant.
const WEBVIEW = { style: { flex: 1 }, containerStyle: { flex: 1 } }

/** The chart screen's colours for one look: literal copies of the board's values. */
export type ChartScreenLook = {
  /** The status bar's strip, the bar's strip and the gesture inset under it. */
  canvas: string
  /** The chart's area (the chart page's own ground), the loading cover, the screen behind all. */
  surface: string
  /** A failed page's or an unknown contract's message. */
  text: string
  /** The polling note; the blank's alert icon. */
  text3: string
}

// Read from the Paper file "OpenAlgo Mobile v3": board "Chart / Live light" (a6TR; status bar
// a6TS.e, body a6TS.f, chart a6TX, bar strip a6TT) and "Chart / Live dark" (a6TJ; status bar
// a6TK.e, body a6TK.f, chart a6TN, bar strip a6TQ); the blank's and the note's tones are the
// ToolFrame component's (CaEW).
const CHART_SCREEN_LIGHT: ChartScreenLook = {
  canvas: '#f5f5f5',
  surface: '#ffffff',
  text: '#0f0f0f',
  text3: '#6e6e6e',
}

const CHART_SCREEN_DARK: ChartScreenLook = {
  canvas: '#040404',
  surface: '#0a0a0a',
  text: '#f3f3f3',
  text3: '#828282',
}

/** The chart screen's colours for one look (Live light or Live dark). */
export function chartScreenLook(scheme: Scheme): ChartScreenLook {
  return scheme === 'dark' ? CHART_SCREEN_DARK : CHART_SCREEN_LIGHT
}

/** The ToolFrame blank's icon (Lucide circle-alert on the board). */
const ALERT: IconName = { ios: 'exclamationmark.circle', android: 'error' }

const sameInst = (a: Inst, b: Inst) => a.exchange === b.exchange && a.symbol === b.symbol
/** An instrument the screen can follow the page to: an exchange the app knows, a sane symbol. */
const followable = (i: Inst) =>
  EXCHANGES.has(i.exchange) && i.symbol !== '' && i.symbol.length <= MAX_SYMBOL

/**
 * What the page is told of an instrument: the trading facts, not its names, and the lots BUY and
 * SELL send from One-tap trading (its segment's quantity, barLots).
 */
function chartMetaOf(m: InstrumentMeta | undefined, oneTap: OneTapDefaults): ChartMeta | null {
  if (!m) return null
  return {
    exchange: m.exchange,
    symbol: m.symbol,
    tick: m.tick,
    lotsize: m.lotsize,
    lots: m.lots,
    quoteOnly: m.quoteOnly,
    freezeQty: m.freezeQty,
    startLots: oneTapDefaultsFor(m.exchange, oneTap).qty,
  }
}

/**
 * One page: a host's key, its outbox, and when it started (the open time is logged); and chart
 * sync's part (ChartPageSync): the epoch it was posted under, its setup, its custom code mark.
 */
type Page = { n: number; outbox: Outbox; at: number } & ChartPageSync
const newPage = (n: number, epoch: number): Page => ({
  n,
  outbox: createOutbox(),
  at: Date.now(),
  epoch,
  setup: null,
  customCode: false,
})

/** prepareChart's answer for one load of the page. */
type Prepared = { load: number; setup: ChartSetupInit | null }

type Phase =
  | { kind: 'loading' }
  | { kind: 'ready'; bars: number }
  | { kind: 'failed'; copy: string }
const LOADING: Phase = { kind: 'loading' }

/**
 * What the current page was last sent of each topic, as JSON, and whether it was told it is shown;
 * unset: not yet.
 */
type Sent = { init?: true; visible?: boolean } & Partial<
  Record<'calendars' | 'meta' | 'orders' | 'positions', string>
>

/** What the page said at ready for the bar's sheets: its chart types and the web's favourites. */
type ReadyFacts = { chartTypes: ChartTypeChoice[]; favourites: string[] | null }
const NO_READY_FACTS: ReadyFacts = { chartTypes: [], favourites: null }

export function ChartScreen({ initial }: { initial: Inst }): JSX.Element {
  // A later route param is the chart's own symbol change (setParams): the screen already has it.
  const [opening] = useState(initial)
  const instrument = useInstrument(opening.exchange, opening.symbol)
  if (instrument.unknown) return <Unknown inst={opening} />
  return <Chart opening={opening} />
}

/** An expired or mistyped contract: said so, with no page, no feed slot and no bar. */
function Unknown({ inst }: { inst: Inst }) {
  const router = useRouter()
  const { scheme } = useTheme()
  const look = chartScreenLook(scheme)
  return (
    <Frame>
      <View style={[styles.chart, { backgroundColor: look.surface }]}>
        <Blank title="Expired or unknown" look={look} />
        <ChartOverlay
          inst={inst}
          priced={false}
          mode="unknown"
          oneTap={null}
          onBack={() => router.back()}
        />
      </View>
    </Frame>
  )
}

/**
 * The screen inside the safe area: the chart from the top inset down to the notices, then the
 * bar's strip above the navigation bar or the home indicator. The WebView reports no inset to the
 * page (its viewport has no viewport-fit=cover), so nothing of the page may sit under either.
 */
function Frame({ children }: { children: ReactNode }) {
  const { scheme } = useTheme()
  const insets = useSafeAreaInsets()
  return (
    <View
      testID="chart-screen"
      style={[
        styles.fill,
        // the canvas shows in the insets: the status bar's strip and the gesture inset
        {
          backgroundColor: chartScreenLook(scheme).canvas,
          paddingTop: insets.top,
          paddingBottom: insets.bottom,
        },
      ]}
    >
      {children}
    </View>
  )
}

/**
 * The ToolFrame's blank (CaEW): the alert icon, the message and its action, centred in the chart's
 * area. The overlay line stays over it, so Back is always there.
 */
function Blank(p: { title: string; look: ChartScreenLook; action?: ReactNode }) {
  return (
    <View testID="chart-blank" style={styles.blank}>
      <Icon name={ALERT} size={32} color={p.look.text3} testID="chart-blank-icon" />
      <Text testID="chart-blank-title" style={[styles.blankTitle, { color: p.look.text }]}>
        {p.title}
      </Text>
      {p.action}
    </View>
  )
}

function Chart({ opening }: { opening: Inst }) {
  const s = useServices()
  const sync = useChartSync()
  const syncState = useChartSyncState()
  /** The chart-storage epoch now: 0 without chart sync, so the key is today's. */
  const epoch = syncState?.epoch ?? 0
  const epochRef = useRef(epoch)
  epochRef.current = epoch
  const router = useRouter()
  const openOrBack = useOpenOrBack()
  const { scheme } = useTheme()
  const look = chartScreenLook(scheme)
  const active = useScreenActive()
  const conn = useConnection()
  const polling = conn.feed === 'polling'
  const oneTap = usePrefs((p) => p.chartOneTap)
  const oneTapDefaults = usePrefs((p) => p.oneTapDefaults)

  // The instrument on screen: the ref for the intents (a symbol change applies at once), the
  // state for what renders and reads.
  const [inst, setInst] = useState(opening)
  const current = useRef(opening)
  const instrument = useInstrument(inst.exchange, inst.symbol)
  const meta = useMemo(
    () => chartMetaOf(instrument.meta, oneTapDefaults),
    [instrument.meta, oneTapDefaults],
  )
  const metaPending = instrument.loading
  const intervals = useChartIntervals(polling)
  const calendars = useSessionCalendars()
  const books = useChartBooks(inst)

  const [page, setPage] = useState(() => newPage(0, epoch))
  const pageRef = useRef(page)
  pageRef.current = page
  /** The setup prepareChart answered for the page's latest load (chart sync only). */
  const [prepared, setPrepared] = useState<Prepared | null>(null)
  /** What the page said at ready of the web's setup: the sheet's list. */
  const [report, setReport] = useState<PageReport>(NO_PAGE_REPORT)
  const [setupSheet, setSetupSheet] = useState(false)
  /** The interval sheet is open, with the page's facts as they were when it opened. */
  const [intervalSheet, setIntervalSheet] = useState<{ favourites: string[] | null } | null>(null)
  // custom intervals (0.5.0): the page's list (ready, then each intervals event) and the add dialog
  const [custom, setCustom] = useState<string[]>([])
  const [addSheet, setAddSheet] = useState(false)
  // bar replay (0.5.0): the page's state while it runs, and its two sheets
  const [replay, setReplay] = useState<ChartReplayState | null>(null)
  const [replaySheet, setReplaySheet] = useState<'speed' | 'jump' | null>(null)
  /** The More sheet is open, with the page's chart types as they were when it opened. */
  const [moreSheet, setMoreSheet] = useState<{ chartTypes: ChartTypeChoice[] } | null>(null)
  const { stars, star } = useIntervalStars(s.profile.get().id, epoch)
  const note = useChartSetupNote(report)
  const [phase, setPhase] = useState<Phase>(LOADING)
  const phaseRef = useRef(phase)
  phaseRef.current = phase
  /** Each 'loaded' of a page counts one: the page wants its init again. */
  const [loads, setLoads] = useState(0)
  /** The load whose 3 s wait for its sources is over. */
  const [waited, setWaited] = useState(0)
  /**
   * The page on screen has sent 'loaded'. A new page has not: until it does, `loads`, `waited`
   * and `prepared` are the last page's, and nothing of them may reach the new page's outbox.
   */
  const pageLoaded = useRef(false)
  const sent = useRef<Sent>({})
  const lastErrorLog = useRef(Number.NEGATIVE_INFINITY)
  const lastTradeLog = useRef(Number.NEGATIVE_INFINITY)
  const activeRef = useRef(active)
  activeRef.current = active
  /** The first load failed while the chart was hidden: a new page once it is back in front. */
  const reloadInFront = useRef(false)
  /** What the bar shows of the page, as the page last said it; null until a page says it. */
  const [barState, setBarState] = useState<ChartState | null>(null)
  /** What the page on screen said at ready for the bar's sheets. */
  const readyFacts = useRef<ReadyFacts>(NO_READY_FACTS)
  /** The overlay line's height once laid out: the legend goes under it (chart.init's legendTop). */
  const overlayHeight = useRef<number | null>(null)

  const post = useCallback((topic: string, payload: JSONValue) => {
    pageRef.current.outbox.post({ kind: 'push', topic, payload })
  }, [])
  /** One of the bar's asks of the page: what it shows changes only once the page says so. */
  const command = useCallback((c: ChartCommand) => post(CHART_TOPICS.command, c), [post])
  /** Posts `payload` unless it is what the page was last sent on `topic`. */
  const offer = useCallback(
    (topic: 'calendars' | 'meta' | 'orders' | 'positions', payload: JSONValue) => {
      const json = JSON.stringify(payload)
      if (sent.current[topic] === json) return
      sent.current[topic] = json
      post(CHART_TOPICS[topic], payload)
    },
    [post],
  )

  /**
   * The page hears whether the chart is in front with the app in the foreground (chart.visible):
   * OpenAlgo web's visibilitychange (terminal.ts:1581-1585), which stops the chart's poll and
   * repairs while hidden and refreshes it once shown. From its init on, and on each change; the
   * page starts as shown.
   */
  const tellVisible = useCallback(() => {
    const k = sent.current
    if (!k.init || k.visible === activeRef.current) return
    k.visible = activeRef.current
    post(CHART_TOPICS.visible, activeRef.current)
  }, [post])
  // biome-ignore lint/correctness/useExhaustiveDependencies: each change of `active` is told
  useEffect(() => tellVisible(), [active, tellVisible])

  const latestBooks = useRef(books)
  latestBooks.current = books
  /** The lines again, as the books are now: an order or position the page drew is gone. */
  const redraw = useCallback(() => {
    if (!sent.current.init) return
    sent.current.orders = undefined
    sent.current.positions = undefined
    offer('orders', latestBooks.current.orders)
    offer('positions', latestBooks.current.positions)
  }, [offer])

  const intents = useChartIntents({
    current: () => current.current,
    meta,
    ltp: () => {
      const { exchange, symbol } = current.current
      return s.store.get(quoteKey(exchange, symbol))?.ltp ?? null
    },
    redraw,
    customCode: () => pageRef.current.customCode,
  })

  /** Refused while the page holds the trader's own code; otherwise a link opens as before. */
  const linkPolicy = useCallback(() => (pageRef.current.customCode ? LINKS_OFF_COPY : null), [])

  /** The widget's symbol box chose another instrument: the screen follows it, on the same page. */
  const switchTo = (next: Inst) => {
    if (!followable(next)) return
    if (sameInst(next, current.current)) return
    current.current = next
    setInst(next)
    // the segment as chartHref writes it, which the route's parseKey decodes
    router.setParams({ key: encodeURIComponent(`${next.exchange}:${next.symbol}`) })
    // the new instrument's meta and lines go even when they equal the last ones
    sent.current.meta = undefined
    sent.current.orders = undefined
    sent.current.positions = undefined
  }

  /** What the page asks. A trade is the bar's alone (ruling V-R8): one from the page goes nowhere. */
  const onIntent = (m: DomIntentMsg) => {
    switch (m.intent.type) {
      case 'symbol':
        switchTo(m.intent.inst)
        return
      case 'trade': {
        // not its side, size or instrument: only that one came
        const now = Date.now()
        if (now - lastTradeLog.current < ERROR_LOG_EVERY_MS) return
        lastTradeLog.current = now
        log.warn('chart', 'a trade intent from the page was dropped')
        return
      }
      default:
        intents.onIntent(m)
    }
  }

  /** The symbol button's wait for search's pick, while one is out. */
  const pickWait = useRef<{ cancel(): void } | null>(null)
  useEffect(() => () => pickWait.current?.cancel(), [])
  /**
   * The bar's symbol: search for this chart. A pick asks the page to show it; the screen changes
   * once the page says so (switchTo). One the screen could not follow is not asked for. It is a
   * button only on a ready page: a page that is not ready cannot show a pick, which would be lost.
   */
  const onSymbol = () => {
    pickWait.current?.cancel()
    const wait = awaitSymbolPick((picked) => {
      if (followable(picked) && !sameInst(picked, current.current))
        command({ cmd: 'symbol', inst: picked })
    })
    pickWait.current = wait
    router.push(searchHref({ pick: wait.token }) as Href)
  }

  const ready = phase.kind === 'ready'
  // Android's back leaves replay first, then the chart
  const replaying = replay !== null
  useEffect(() => {
    if (!replaying) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      command({ cmd: 'replay', op: 'exit' })
      return true
    })
    return () => sub.remove()
  }, [replaying, command])
  /**
   * BUY or SELL from the bar: the trade intent the page's own BUY and SELL sent in 0.2.0, for the
   * instrument on screen, through the same handler, with One-tap trading's lots.
   */
  const onTrade = (side: 'BUY' | 'SELL') => {
    if (!showsTrade(phaseRef.current.kind === 'ready', meta)) return
    intents.onIntent({
      v: 1,
      kind: 'intent',
      intent: { type: 'trade', inst: { ...current.current }, side, lots: barLots(meta) },
    })
  }

  /** The page cannot be shown: its message instead, and what it held is let go of. */
  const fail = useRef<(copy: string) => void>(() => {})
  const onEvent = (e: DomEvent) => {
    switch (e.name) {
      case 'loaded':
        // a page that loads again on its host is a new widget: init again, and ready again, and
        // the bar knows nothing of it until it says
        sent.current = {}
        pageLoaded.current = true
        setLoads((n) => n + 1)
        setPhase(LOADING)
        setBarState(null)
        setReplay(null)
        readyFacts.current = NO_READY_FACTS
        return
      case 'ready': {
        if (phaseRef.current.kind !== 'loading') return
        const ms = Date.now() - pageRef.current.at
        const { bars, csp, customJs, dropped } = e.info
        const probe = customJs === undefined ? '' : `, customjs ${customJs}`
        log.info('chart', `open ${ms} ms, bars ${bars}, csp ${csp ? 'on' : 'off'}${probe}`)
        setPhase({ kind: 'ready', bars })
        // the sheet's list, for the trader only: nothing native decides rests on it
        const customIds = pageRef.current.setup?.customIds ?? {}
        setReport(dropped?.length ? { dropped, customIds } : NO_PAGE_REPORT)
        readyFacts.current = {
          chartTypes: e.info.chartTypes ?? [],
          favourites: e.info.favourites ?? null,
        }
        setCustom(e.info.custom ?? [])
        return
      }
      case 'chartState':
        setBarState(e.state)
        return
      case 'replay':
        setReplay(e.state.phase === 'off' ? null : e.state)
        if (e.state.phase === 'off') setReplaySheet(null)
        return
      case 'intervals':
        setCustom(e.custom)
        // the web's words for an interval the data cannot build (TimeframeMenu.tsx)
        if (e.refused !== undefined) {
          toast(`The current data source cannot build ${intervalName(e.refused)}.`)
        }
        return
      case 'error': {
        // The library's own words for a failed first load, whatever the server said (preflight
        // conflict 24). A page's own error (a window error, Chromium's harmless ResizeObserver
        // warning among them) ends nothing, before ready or after: it is only logged.
        if (phaseRef.current.kind === 'loading' && e.load) {
          log.warn('chart', `the chart did not load: ${e.message}`)
          // its requests waited for the chart to be in front, and timed out meanwhile
          if (!activeRef.current) reloadInFront.current = true
          else fail.current(TIMEOUT_COPY)
          return
        }
        const now = Date.now()
        if (now - lastErrorLog.current < ERROR_LOG_EVERY_MS) return
        lastErrorLog.current = now
        log.warn('chart', `page error: ${e.message}`)
        return
      }
      case 'link':
        return
    }
  }

  const gateway = useChartGateway({
    outbox: page.outbox,
    page,
    polling,
    active,
    onIntent,
    onEvent,
    // A change made here once the page was ready: the line's "temporary" hint. The page's own
    // writes, its opening fold's among them, all come before its ready (ruling V-R10).
    pageReady: () => phaseRef.current.kind === 'ready',
    onSetupWrite: note.changed,
  })
  const { reset } = gateway
  fail.current = (copy: string) => {
    reset()
    setPhase({ kind: 'failed', copy })
  }
  const onGone = useCallback(() => fail.current(GONE_COPY), [])
  /** A new page, posted under the epoch now. */
  const reload = () => {
    reset()
    sent.current = {}
    // this is the new page a failed hidden load waited for: back in front makes no other
    reloadInFront.current = false
    // the new page gets its init from its own load: the last load's wait and setup are not its
    pageLoaded.current = false
    setPrepared(null)
    setPage((p) => newPage(p.n + 1, epochRef.current))
    setReport(NO_PAGE_REPORT)
    setPhase(LOADING)
  }

  // Chart sync: the chart is on screen while its page is mounted (prepareChart then applies a
  // stored revision only when no other chart is).
  const failed = phase.kind === 'failed'
  useEffect(() => (sync && !failed ? sync.chartMounted() : undefined), [sync, failed])

  // The one remount (design 5.4): an apply bumped the epoch while this page was mounted, so its
  // storage is refused from now on and a new page takes the reset storage. A failed page waits
  // for Reload, which posts under the epoch then.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only an epoch change starts a page
  useEffect(() => {
    if (pageRef.current.epoch === epoch || phaseRef.current.kind === 'failed') return
    reload()
  }, [epoch])

  // Chart sync: each load of the page asks for its setup, for the instrument on screen then. An
  // answer for an earlier load, or for a page since replaced, is dropped.
  useEffect(() => {
    if (loads === 0 || !sync) return
    const p = pageRef.current
    let live = true
    void sync.prepareChart({ ...current.current }).then((setup) => {
      if (live && pageRef.current === p) setPrepared({ load: loads, setup })
    })
    return () => {
      live = false
    }
  }, [loads, sync])

  useEffect(() => {
    if (!active || !reloadInFront.current) return
    reload()
  })

  // The timeout counts while the chart is in front: a hidden page's requests wait for it. Each
  // page gets its own 20 s: a remount while the last page was still loading starts them again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new page restarts the timeout
  useEffect(() => {
    if (phase.kind !== 'loading' || !active) return
    const t = setTimeout(() => fail.current(TIMEOUT_COPY), CHART_READY_TIMEOUT_MS)
    return () => clearTimeout(t)
  }, [phase.kind, active, page.n])

  useEffect(() => {
    if (loads === 0) return
    const t = setTimeout(() => setWaited(loads), SOURCE_WAIT_MS)
    return () => clearTimeout(t)
  }, [loads])

  // chart.init once every source is in, or the wait is over; then what changes after it. Only to a
  // page that has loaded: a reload's new page waits for its own 'loaded'.
  useEffect(() => {
    if (!pageLoaded.current) return
    const k = sent.current
    if (!k.init) {
      const pending = intervals === undefined || calendars === undefined || metaPending
      if (pending && waited !== loads) return
      // the setup has no fallback: a page that holds the web's records builds them only with it
      if (sync && prepared?.load !== loads) return
      const { exchange, symbol } = current.current
      const init: ChartInit = {
        inst: { exchange, symbol },
        intervals: [...(intervals ?? FALLBACK_INTERVALS)],
        calendars: { ...(calendars?.calendars ?? DEFAULT_CALENDARS) },
        meta,
        ltp: s.store.get(quoteKey(exchange, symbol))?.ltp ?? null,
        polling,
        legendTop: legendTopOf(overlayHeight.current),
      }
      if (sync) {
        const setup = prepared?.setup ?? null
        const p = pageRef.current
        p.setup = setup
        // native decides from what it serves: a listed module is custom code before it loads
        if (setup && setup.modules.indicators.length > 0) p.customCode = true
        init.setup = setup
      }
      post(CHART_TOPICS.init, init)
      sent.current = {
        init: true,
        calendars: JSON.stringify(init.calendars),
        meta: JSON.stringify(meta),
        visible: true,
      }
      // a chart hidden already: the page hears it right after its init
      tellVisible()
    }
    if (calendars) offer('calendars', calendars.calendars)
    offer('meta', meta)
    offer('orders', books.orders)
    offer('positions', books.positions)
  }, [
    loads,
    waited,
    intervals,
    calendars,
    meta,
    metaPending,
    books.orders,
    books.positions,
    polling,
    s,
    sync,
    prepared,
    post,
    offer,
    tellVisible,
  ])

  // Back in front (a dismissed modify sheet among others): the page draws its lines again.
  useFocusEffect(
    useCallback(() => {
      if (sent.current.init) post(CHART_TOPICS.redraw, null)
    }, [post]),
  )

  const props = useMemo<ChartDomProps>(() => ({ scheme }), [scheme])
  const onOverlayHeight = useCallback((h: number) => {
    overlayHeight.current = h
  }, [])

  return (
    <View style={[styles.fill, { backgroundColor: look.surface }]}>
      <Frame>
        <View testID="chart-area" style={[styles.chart, { backgroundColor: look.surface }]}>
          {phase.kind === 'failed' ? (
            <Blank
              title={phase.copy}
              look={look}
              action={<Button testID="chart-reload" title="Reload" onPress={reload} />}
            />
          ) : (
            <>
              <DomHost
                key={`${page.n}:${page.epoch}`}
                Dom={ChartDom}
                props={props}
                handlers={gateway.handlers}
                outbox={page.outbox}
                webview={WEBVIEW}
                testID="chart-dom"
                onGone={onGone}
                linkPolicy={linkPolicy}
              />
              {phase.kind === 'ready' ? (
                // Maestro waits on it: a hidden, zero-size or off-screen view would never be seen.
                <Text
                  testID="chart-ready"
                  accessibilityLabel={`bars ${phase.bars}`}
                  style={styles.ready}
                >
                  {`bars ${phase.bars}`}
                </Text>
              ) : (
                <View
                  testID="chart-cover"
                  style={[styles.cover, { backgroundColor: look.surface }]}
                >
                  <Skeleton />
                </View>
              )}
            </>
          )}
          {/* over the plot, the skeleton and a failed page's message: Back is always there */}
          <ChartOverlay
            inst={inst}
            priced
            mode={conn.analyzer}
            // what useOneTap sends: the segment's product from One-tap trading, read the same way
            oneTap={oneTap ? oneTapDefaultsFor(inst.exchange, oneTapDefaults).product : null}
            badges={
              // the line shows the mode: one LIVE or ANALYZE chip on the screen; the line's
              // words grow with the OS font only to 1.3 (ux-bar G9)
              <StatusBadges
                transport={conn.transport}
                feed={conn.feed}
                brokerSession={conn.brokerSession}
                analyzer={conn.analyzer}
                mode={false}
                maxFontSizeMultiplier={OVERLAY_MAX_SCALE}
              />
            }
            onBack={() => router.back()}
            onHeight={onOverlayHeight}
          />
        </View>
        <ChartNotices>
          <BrokerBanner />
          {polling ? (
            <Text
              testID="chart-polling-note"
              variant="caption"
              tone="muted"
              style={[styles.note, { color: look.text3 }]}
            >
              {POLLING_NOTE}
            </Text>
          ) : null}
          {intents.liveSurprise !== null ? (
            <View style={styles.notice}>
              <LiveSurpriseNotice
                text={intents.liveSurprise}
                onDismiss={intents.dismissLiveSurprise}
              />
            </View>
          ) : null}
          {intents.semiBlocked !== null ? (
            <SemiAutoBlockedBanner message={intents.semiBlocked} />
          ) : (
            <SemiAutoBanner />
          )}
          {intents.outcome !== null ? (
            <OutcomeLine
              outcome={intents.outcome}
              onDismiss={intents.dismissOutcome}
              onViewOrderbook={() => router.dismissTo(ordersHref({ segment: 'all' }) as Href)}
            />
          ) : null}
        </ChartNotices>
        <View
          testID="chart-bar-strip"
          pointerEvents="box-none"
          style={[styles.strip, { backgroundColor: look.canvas }]}
        >
          {replay !== null ? (
            <ReplayBar
              state={replay}
              onOp={(op) => command({ cmd: 'replay', op })}
              onSeek={(index) => command({ cmd: 'replaySeek', index })}
              onSpeed={() => setReplaySheet('speed')}
              onJump={() => setReplaySheet('jump')}
            />
          ) : (
            <ChartBar
              symbol={inst.symbol}
              interval={barState?.interval ?? null}
              ready={ready}
              trade={showsTrade(ready, meta)}
              drawing={barState?.drawing === true}
              onSymbol={ready ? onSymbol : undefined}
              onInterval={() => setIntervalSheet({ favourites: readyFacts.current.favourites })}
              onDraw={() => command({ cmd: 'drawing', on: barState?.drawing !== true })}
              onIndicators={() => command({ cmd: 'open', panel: 'indicators' })}
              onTrade={onTrade}
              onMore={() => setMoreSheet({ chartTypes: readyFacts.current.chartTypes })}
            />
          )}
        </View>
      </Frame>
      {intents.sheet}
      {intervalSheet !== null ? (
        <IntervalSheet
          intervals={intervals ?? FALLBACK_INTERVALS}
          current={barState?.interval ?? null}
          favourites={favouritesOf({
            web: intervalSheet.favourites,
            stars,
            offered: [...(intervals ?? FALLBACK_INTERVALS), ...custom],
          })}
          onRange={(id) => command({ cmd: 'range', id })}
          onInterval={(code) => command({ cmd: 'interval', code })}
          onStar={star}
          onClose={() => setIntervalSheet(null)}
          custom={custom}
          onAddCustom={() => {
            setIntervalSheet(null)
            setAddSheet(true)
          }}
          onRemoveCustom={(code) => command({ cmd: 'removeInterval', code })}
        />
      ) : null}
      {addSheet ? (
        <AddIntervalSheet
          seconds={(intervals ?? FALLBACK_INTERVALS).some((c) => /^\d*s$/.test(c))}
          onAdd={(code) => command({ cmd: 'addInterval', code })}
          onClose={() => setAddSheet(false)}
        />
      ) : null}
      {moreSheet !== null ? (
        <ChartMoreSheet
          chartTypes={moreSheet.chartTypes}
          chartType={barState?.chartType ?? null}
          depth={showsDepth(inst.exchange)}
          setupLine={note.line}
          onChartType={(id) => command({ cmd: 'chartType', id })}
          onPanel={(panel) => command({ cmd: 'open', panel })}
          onDepth={() =>
            openOrBack(
              'depth/[key]',
              current.current,
              depthHref(current.current.exchange, current.current.symbol),
            )
          }
          onSetupLine={() => setSetupSheet(true)}
          onClose={() => setMoreSheet(null)}
          onReplay={ready ? () => command({ cmd: 'replay', op: 'arm' }) : undefined}
        />
      ) : null}
      {replay !== null && replaySheet === 'speed' ? (
        <ReplaySpeedSheet
          speed={replay.speed}
          onSpeed={(speed) => command({ cmd: 'replaySpeed', speed })}
          onClose={() => setReplaySheet(null)}
        />
      ) : null}
      {replay !== null && replaySheet === 'jump' && replay.from !== null && replay.to !== null ? (
        <ReplayJumpSheet
          from={replay.from}
          to={replay.to}
          current={replay.phase === 'active' ? replay.time : null}
          onJump={(time) => command({ cmd: 'replayTime', time })}
          onClose={() => setReplaySheet(null)}
        />
      ) : null}
      {setupSheet && note.line ? (
        <ChartSetupSheet rows={note.rows} left={note.left} onClose={() => setSetupSheet(false)} />
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  // the ToolFrame's note: 12/16, 16 in, 8 above and below
  note: { fontSize: 12, lineHeight: 16, paddingHorizontal: 16, paddingVertical: 8 },
  notice: { paddingHorizontal: 16, paddingTop: 8 },
  chart: { flex: 1 },
  // the MobileChartBar's padding: 8 from the sides, 4 above and below the bar
  strip: { paddingHorizontal: 8, paddingVertical: 4 },
  cover: StyleSheet.absoluteFill,
  // the ToolFrame's blank: centred, 16 apart, 32 in from the sides, 80 up from the bottom
  blank: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    paddingHorizontal: 32,
    paddingBottom: 80,
  },
  blankTitle: { fontSize: 16, lineHeight: 24, fontWeight: '500', textAlign: 'center' },
  // the bottom-left corner: the overlay line holds the top-left, and nothing native covers this
  ready: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    width: 1,
    height: 1,
    opacity: 0.01,
    overflow: 'hidden',
  },
})
