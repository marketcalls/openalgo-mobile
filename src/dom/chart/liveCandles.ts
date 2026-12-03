// The chart's live candles: ticks built into candles and the candles repaired from history, as
// OpenAlgo web's /trading does both (frontend/src/lib/trading/terminal.ts at 8ea3b6256, on
// openalgo-charts 2.7.5, which both apps pin). The data owner is the widget's own
// DataLoadingController, with the web's options (widgetOptions.ts LOADING): it holds the bars the
// widget paints, polls the tail every 30 s after the last refresh settled, repairs a bar 2.5 s
// after it closes (twice more, 5 s apart, while history lags), repairs at once when the stream
// skips a bucket, and merges each answer (data-controller.ts:292-436). Its feed is history only
// (feeds.ts), so the bars it streams are the ones pushed here, as the web's terminal pushes them.
// This module is the terminal's side of that, line for line:
//
// - connect (connectLive, terminal.ts:6688-6774): once a load settles with bars (an empty one
//   connects nothing, terminal.ts:7277-7285), a CandleBuilder for a
//   seconds, minutes or hours interval only ('ltq-sum' volume, the last bar's time as anchor,
//   buckets from the session calendar when the exchange has one), seeded with the last bar, and
//   one subscription for the symbol: LTP for an index (QUOTE_ONLY), Depth 5 for anything else.
//   Daily and longer bars have no builder (intervals.ts:86-91): history refreshes alone move them.
// - each tick (onTick, terminal.ts:6644-6664): bucketed by the frame's own market time, else the
//   page's clock; a tick outside the session is dropped; the bar goes to the data owner, marked
//   provisional when the builder opened its bucket without the bar before it.
// - each refresh (applyDataSnapshot, terminal.ts:1911-1918): the forming bar is reconciled with
//   history's (CandleBuilder.reconcile: the builder's open unless provisional, both sides'
//   extremes, the ticks' close, the larger volume), and the builder keeps it.
// - the socket open again (terminal.ts:8113-8117): the builder is reseeded from its own bar, so
//   the bucket it opens next is provisional, and the tail is refreshed at once (runReconcile,
//   terminal.ts:6871-6892), its result dropped if another load started meanwhile.
// - the page shown or hidden (onVisibilityChange, terminal.ts:1581-1585): the data owner's
//   setVisible, whose hidden stops its poll and repairs and whose shown refreshes once. The
//   widget's own document listener makes that call (widget.ts:984), as the web's terminal does.
//
// Where the phone differs, and why:
// - The widget paints the data owner's bars, where the web's terminal paints its own copy. So the
//   reconciled forming bar goes back into the data owner (pushBar), on a microtask after the
//   refresh's own publish, once the load, the request and the builder are checked unchanged.
// - A new load drops the builder at once (the web keeps the last one until its load settles, and
//   its ticks meanwhile can leave a bar of the old interval in the new one's store).
// - The socket's 'open' is the page socket's own authentication and native's FEED_OPEN: native
//   keeps the page's socket open while its own feed drops and comes back (RF 4), and says when it
//   is live again (wsEmulation.ts feedOpen).
// - The page is hidden while native says so (chart.visible, the screen in front with the app in
//   the foreground) or its document is hidden. A WebView's document can show again behind another
//   screen, and before native does, so the widget's own setVisible(true) on the document's
//   visibilitychange is gated on native's word: the data owner shows only when both do. Nothing
//   stops the event itself, so the widget's other listeners (its saves on hiding, its clock) run
//   as they would. Hidden, a socket open only reseeds: native holds a hidden screen's history
//   requests until it shows again, and its setVisible(true) refreshes.
// - Back from more than 30 s in the background, native has dropped its feed (RF 4) and
//   reconnects: the shown refresh, then FEED_OPEN's, two requests where a web tab whose socket
//   survived sends one. The second is the web's own reconnect repair (terminal.ts:8113-8117), as
//   a web tab sends after a sleep that dropped its socket: it covers the ticks missed until the
//   feed was live again, which the first cannot.
// - An empty load connects nothing, as on the web; where the web then waits for another load,
//   the first refresh that brings bars connects (the poll keeps asking: a contract's first day).
//   Connected on an empty store, a tick's bar would meet an empty refresh, which the data owner
//   reports as a failure (data-controller.ts:317) every 30 s and at every bar close.
import {
  CandleBuilder,
  type CandleUpdate,
  type DataLoadingController,
  type DataLoadingSnapshot,
  type SessionCalendar,
  type TimeframePlan,
  timeframeBucketAt,
  type UnsubscribeFn,
} from 'openalgo-charts'
import type { LiveSocket } from './liveSocket'

/** The exchanges without a book: their only stream is LTP (terminal.ts:964). */
export const QUOTE_ONLY: ReadonlySet<string> = new Set([
  'NSE_INDEX',
  'BSE_INDEX',
  'MCX_INDEX',
  'GLOBAL_INDEX',
])

/** The book depth the web subscribes a tradeable to (terminal.ts:6772). */
const DEPTH = 5

/**
 * Seconds per bar for the live builder, null for D, W, M and the rest: the web builds seconds,
 * minutes and hours live, nothing longer (frontend/src/lib/trading/intervals.ts:86-91).
 */
export function intervalSeconds(interval: string): number | null {
  const m = /^(\d+)([smh])$/.exec(interval)
  if (!m) return null
  const n = Number(m[1])
  return m[2] === 's' ? n : m[2] === 'm' ? n * 60 : n * 3600
}

/**
 * The bar a tick at `time` (UTC seconds) belongs to: the session's open plus whole intervals, the
 * regular session only (SessionCalendar.sessionAt). It throws outside the session, as the web's
 * timeframes.bucketStart does (timeframeFeed.ts:61, 178-182; timeframe-plan.ts:119-122): NSE 1h
 * opens 09:15, 10:15 and so on to 15:15, and a tick at 15:30 belongs to no bar.
 */
export function sessionBucket(calendar: SessionCalendar, interval: string, time: number): number {
  // The web's own cast: a plan that is not native reads only its interval and calendar.
  const plan = { interval, native: false, market: { calendar } } as TimeframePlan
  const bucket = timeframeBucketAt(plan, time)
  if (!bucket) throw new Error('This tick is outside the exchange session')
  return bucket.time
}

type InstrumentKey = { symbol: string; exchange: string }

/** What the candles need of the page's socket (liveSocket.ts). */
export type CandleSocket = Pick<LiveSocket, 'acquire' | 'onLtp' | 'onDepth' | 'onOpen'>

export type LiveCandles = {
  /** Native's word on whether the chart is in front (chart.visible). */
  setVisible(visible: boolean): void
  /** The TV's pane on or off: off lets the subscription go; on takes it again, reseeded. */
  setLive(live: boolean): void
  dispose(): void
}

export type LiveCandleOptions = {
  socket: CandleSocket
  /** The calendar in force for an instrument, read at each tick (calendars.ts calendarOf). */
  calendar: (inst: InstrumentKey) => SessionCalendar | null
  /** Epoch ms: the clock a tick without a market time is bucketed by. Date.now by default. */
  now?: () => number
  /** The page's document, whose hidden counts as hidden too. The global one by default. */
  document?: { readonly hidden: boolean }
}

type Hold = { key: string; symbol: string; exchange: string; release: UnsubscribeFn }

export function attachLiveCandles(
  controller: DataLoadingController,
  o: LiveCandleOptions,
): LiveCandles {
  const nowSec = () => Math.floor((o.now ?? Date.now)() / 1000)
  const doc = o.document ?? (typeof document === 'undefined' ? undefined : document)
  let disposed = false
  /** Each load the data owner starts is a new ticket (terminal.ts loadTicket). */
  let ticket = 0
  /** The request of the load followed: the data owner's, by identity. */
  let request: DataLoadingSnapshot['request'] = null
  /** connectLive ran for this load. */
  let connected = false
  let builder: CandleBuilder | null = null
  /** The bucket the builder last delivered (terminal.ts liveBucket). */
  let liveBucket: number | null = null
  let hold: Hold | null = null
  /** Native's chart.visible; the page starts as shown. */
  let shown = true
  /** setLive's (the TV's); always on for the phone. */
  let live = true

  const hidden = () => !shown || doc?.hidden === true

  function release() {
    const h = hold
    hold = null
    h?.release()
  }

  /** Takes the one subscription this load wants, keeping one already held for it. */
  function subscribe() {
    const req = request
    const mode = req && builder && live ? (QUOTE_ONLY.has(req.exchange) ? 'LTP' : 'Depth') : null
    const key = mode && req ? `${mode}:${req.symbol}:${req.exchange}` : null
    if (hold?.key === key) return
    release()
    if (mode === null || req === null || key === null) return
    const { symbol, exchange } = req
    hold = {
      key,
      symbol,
      exchange,
      release:
        mode === 'LTP'
          ? o.socket.acquire('LTP', symbol, exchange)
          : o.socket.acquire('Depth', symbol, exchange, DEPTH),
    }
  }

  /**
   * A new load: data-controller.ts:187-209 makes a new request object for each. The web takes a
   * new ticket and drops its live bucket (terminal.ts:7253) and lets the subscription go only
   * for another symbol or exchange (terminal.ts:7154-7177); the builder goes too, so no tick
   * meanwhile is pushed into the new load's bars.
   */
  function follow(next: DataLoadingSnapshot['request']) {
    ticket++
    request = next
    connected = false
    builder = null
    liveBucket = null
    if (hold && (!next || hold.symbol !== next.symbol || hold.exchange !== next.exchange)) release()
  }

  /** connectLive (terminal.ts:6688-6774), once the load settled with bars. */
  function connect() {
    const req = request
    if (req === null) return
    connected = true
    const bars = controller.bars()
    const tail = bars[bars.length - 1]
    const sec = intervalSeconds(req.interval)
    const inst = { symbol: req.symbol, exchange: req.exchange }
    builder =
      sec === null
        ? null
        : new CandleBuilder({
            intervalSec: sec,
            volumeMode: 'ltq-sum',
            // history's grid: an NSE hour at 09:15, a crypto hour on the UTC hour
            sessionAnchorSec: tail?.time ?? 0,
            ...(o.calendar(inst)
              ? {
                  bucketStart: (time: number) => {
                    const calendar = o.calendar(inst)
                    if (!calendar) throw new Error('No exchange session for this tick')
                    return sessionBucket(calendar, req.interval, time)
                  },
                }
              : {}),
          })
    // History normally ends inside the forming bar: the first tick continues it.
    if (builder && tail) builder.seed(tail)
    subscribe()
  }

  /**
   * The load (or, after an empty one, a refresh) has bars to build on: ready, or stale with a
   * cached history kept. Empty is not: the web returns before connectLive (terminal.ts:7277-7285).
   */
  const settled = (s: DataLoadingSnapshot) =>
    (s.status === 'ready' || s.status === 'stale') && s.bars.length > 0

  /** onTick (terminal.ts:6644-6664). */
  function onTick(e: { ltp: number; ltq?: number | undefined; timeSec?: number | undefined }) {
    const b = builder
    if (disposed || b === null || hold === null) return
    let u: CandleUpdate | null
    try {
      u = b.onTick({
        time: e.timeSec || nowSec(),
        price: e.ltp,
        ...(e.ltq === undefined ? {} : { ltq: e.ltq }),
      })
    } catch {
      // A late after-hours quote must not open a new session candle (terminal.ts:6650-6652).
      return
    }
    if (u === null) return
    liveBucket = u.bar.time
    controller.pushBar(u.bar, u.provisional ? { provisional: true } : undefined)
  }

  /**
   * History's view of the bar still forming (terminal.ts:1911-1918): reconciled into the
   * builder, so its next tick does not write the old values back, and into the bars the widget
   * paints.
   */
  function reconcile(s: DataLoadingSnapshot) {
    const b = builder
    if (b === null || liveBucket === null) return
    const current = b.current()
    if (current === null || current.time !== liveBucket) return
    const bar = s.bars.find((x) => x.time === current.time)
    if (bar === undefined || b.reconcile(bar) === null) return
    const t = ticket
    const req = request
    queueMicrotask(() => {
      if (disposed || t !== ticket || builder !== b || controller.getState().request !== req) return
      // the builder's bar now: the reconciled one, and anything folded into it since
      const formed = b.current()
      if (formed !== null && formed.time === current.time) controller.pushBar(formed)
    })
  }

  function onSnapshot(s: DataLoadingSnapshot) {
    if (disposed) return
    if (s.request !== request) follow(s.request)
    if (!connected) {
      if (settled(s)) connect()
      return
    }
    if (s.reason === 'refresh') reconcile(s)
  }

  /** runReconcile (terminal.ts:6871-6892): a refresh now, applied only to the load that asked. */
  async function runReconcile() {
    const t = ticket
    const req = request
    if (req === null) return
    await controller.refresh()
    if (disposed || t !== ticket || req !== request) return
    const state = controller.getState()
    if (state.reason === 'refresh') reconcile(state)
  }

  const matches = (symbol: string, exchange: string) =>
    request !== null &&
    symbol === request.symbol &&
    (exchange === '' || exchange === request.exchange)

  // The widget's document listener (widget.ts:984) shows the data owner whenever the document
  // shows; native's hidden stands over it (the header). Restored on dispose.
  const ownSetVisible = controller.setVisible
  const gated = (visible: boolean) => ownSetVisible.call(controller, visible && shown)
  controller.setVisible = gated

  const offs: UnsubscribeFn[] = [
    controller.subscribe(onSnapshot),
    o.socket.onLtp((e) => {
      if (matches(e.symbol, e.exchange)) onTick({ ltp: e.ltp, ltq: e.ltq, timeSec: e.timeSec })
    }),
    o.socket.onDepth((symbol, exchange, depth) => {
      // Depth carries no traded quantity: volume is history's (terminal.ts:6754-6761).
      if (!matches(symbol, exchange) || typeof depth.ltp !== 'number' || depth.ltp <= 0) return
      onTick({ ltp: depth.ltp, timeSec: depth.timeSec })
    }),
    o.socket.onOpen(() => {
      if (disposed) return
      const current = builder?.current()
      if (builder && current) builder.seed(current)
      if (hidden()) return
      void runReconcile().catch(() => {})
    }),
  ]
  // The widget started its first load before this was attached.
  onSnapshot(controller.getState())

  return {
    setVisible(visible) {
      shown = visible
      if (!disposed) ownSetVisible.call(controller, visible && doc?.hidden !== true)
    },
    setLive(on) {
      if (disposed || on === live) return
      live = on
      if (!on) return release()
      const current = builder?.current()
      if (builder && current) builder.seed(current)
      if (connected) subscribe()
    },
    dispose() {
      if (disposed) return
      disposed = true
      for (const off of offs.splice(0)) off()
      if (controller.setVisible === gated) controller.setVisible = ownSetVisible
      release()
      builder = null
    },
  }
}
