// The chart's history (design 7.9.1, 7.9.2): openalgo-charts' own OpenAlgo REST feed, unchanged,
// over the bridge. History and search go through the bridged fetch to native's two allowlisted
// routes. The page sends the placeholder key and a URL that resolves nowhere, so it never holds a
// sign-in or the server address.
//
// History only, as OpenAlgo web's /trading (terminal.ts:8004-8015 at 8ea3b6256): OpenAlgoDataFeed
// behind the 10-minute warm-load cache, with no stream (openalgo-rest.ts:191-194), so the data
// owner subscribes to nothing (data-controller.ts:624). The candles are built from the page's one
// socket and pushed into the data owner by liveCandles.ts, as the web's terminal pushes them. The
// widget's feed is that cache with the first load of each series reaching back OpenAlgo web's
// window (ruling V-R11, withFirstLoadWindow below).
import {
  type BarCache,
  type BarsRequest,
  type DataFeed,
  OpenAlgoDataFeed,
  type SessionCalendar,
  type TimeframeFeed,
  withBarCache,
} from 'openalgo-charts'
import { DOM_ORIGIN, NATIVE_KEY } from '~/dom/bridge/protocol'
import type { DomClient } from '~/dom/web/client'
import { createBridgedFetch } from '~/dom/web/fetch'
import { DAY_SECONDS, lookbackDays } from './lookback'
import { createTradingTimeframes } from './timeframes'

/** The web terminal's warm-load cache (terminal.ts withBarCache, 10 minutes). */
const BAR_CACHE_TTL_MS = 600_000

// frontend/src/lib/trading/openInterest.ts (c8b2896): open interest by segment. Another exchange
// (CRYPTO) is unknown, and the library keeps whatever finite column the server sends.
const DERIVATIVE_SEGMENTS: ReadonlySet<string> = new Set([
  'NFO',
  'BFO',
  'CDS',
  'BCD',
  'MCX',
  'NCO',
  'NCDEX',
])
const CASH_SEGMENTS: ReadonlySet<string> = new Set([
  'NSE',
  'BSE',
  'NSE_INDEX',
  'BSE_INDEX',
  'MCX_INDEX',
  'GLOBAL_INDEX',
])

function hasOpenInterest(r: { exchange: string }): boolean | undefined {
  if (DERIVATIVE_SEGMENTS.has(r.exchange)) return true
  return CASH_SEGMENTS.has(r.exchange) ? false : undefined
}

/** The series a request is for: its instrument, interval and variant. */
const seriesOf = (r: BarsRequest): string =>
  JSON.stringify([r.exchange, r.symbol, r.interval, r.variant ?? null])

/** The request reaching at least `lookbackDays(interval)` back from its `to`; never narrower. */
function webWindow<R extends BarsRequest>(r: R): R {
  if (r.from === undefined || r.to === undefined) return r
  const from = Math.min(r.from, r.to - lookbackDays(r.interval) * DAY_SECONDS)
  return from === r.from ? r : { ...r, from }
}

/**
 * The widget's feed with OpenAlgo web's first-load window (ruling V-R11; the web's terminal.ts
 * loads `from: to - lookbackDays(interval) * 86400`). The widget asks for `lookbackBars` bars of
 * clock time, which ignores market hours: about 78 market bars of 15m at 09:50 on a Tuesday, short
 * of HalfTrend's 100-bar ATR. Only the first load of a series is widened: in openalgo-charts 2.7.5
 * the data controller's load, and nothing else, reads the cache (`getCachedBars`) and then asks
 * `getBars` for the series, so that read marks the series and its next `getBars` is the load's.
 * A refresh or tail (no cache read first) and an older page (`before`) go as the widget sent them,
 * and the controller's own request stays the widget's window, so an older page's span is too.
 * A window the widget already asks wider (a date range) is kept.
 */
export function withFirstLoadWindow(
  feed: BarCache | (TimeframeFeed & Pick<BarCache, 'getCachedBars'>),
): DataFeed & Partial<Pick<TimeframeFeed, 'resolve' | 'destroy'>> {
  /** The series whose load has read the cache, and whose next history request is the load's. */
  const loading = new Set<string>()
  return {
    getBars: (r) => {
      const first = !('before' in r) && loading.delete(seriesOf(r))
      return feed.getBars(first ? webWindow(r) : r)
    },
    getCachedBars: (r) => {
      loading.add(seriesOf(r))
      return feed.getCachedBars(webWindow(r))
    },
    // the rest of the history as the cache has it: the widget asks whether each is there. No
    // stream, as the web's (openalgo-rest.ts:191-194): the candles come from liveCandles.ts.
    ...(feed.getBarsPage ? { getBarsPage: feed.getBarsPage.bind(feed) } : {}),
    ...(feed.dataVariants ? { dataVariants: feed.dataVariants.bind(feed) } : {}),
    ...(feed.searchSymbols ? { searchSymbols: feed.searchSymbols.bind(feed) } : {}),
    // the timeframe feed's: the widget asks `resolve` which intervals it can build (its
    // canSelectInterval), and the page lets the feed go with `destroy`
    ...('resolve' in feed
      ? { resolve: feed.resolve.bind(feed), destroy: feed.destroy.bind(feed) }
      : {}),
  }
}

/** What the timeframe feed needs of the page: the server's own intervals and the calendars. */
export type TimeframeSources = {
  /** The intervals the server serves (chart.init's, as the widget offers them). */
  nativeIntervals: readonly string[]
  /** The calendar in force for a request's exchange (calendars.ts calendarOf). */
  calendar(request: BarsRequest): SessionCalendar | null
  /** Changes with each calendars push (calendars.ts revision). */
  revision(): string
}

export function createChartFeeds(
  client: DomClient,
  sources?: TimeframeSources,
): {
  rest: OpenAlgoDataFeed
  cached: BarCache
  /** OpenAlgo web's resampler over the cache (timeframes.ts), when the page gave its sources. */
  timeframes: ReturnType<typeof createTradingTimeframes> | null
  /** The widget's feed: the resampler (else the cache), with the web's first-load window. */
  feed: DataFeed & Partial<Pick<TimeframeFeed, 'resolve' | 'destroy'>>
} {
  const rest = new OpenAlgoDataFeed({
    // Exactly DOM_ORIGIN: the library appends /api/v1/history and /api/v1/search, which native's
    // router matches exactly.
    baseUrl: DOM_ORIGIN,
    apiKey: NATIVE_KEY,
    fetchImpl: createBridgedFetch(client),
    hasOpenInterest,
  })
  const cached = withBarCache(rest, { ttlMs: BAR_CACHE_TTL_MS })
  if (sources === undefined)
    return { rest, cached, timeframes: null, feed: withFirstLoadWindow(cached) }
  // OpenAlgo web's order (terminal.ts:8039-8047): the cached REST feed, the resampler over it, and
  // the data owner over that; the phone's first-load window sits between the last two
  const timeframes = createTradingTimeframes(cached, {
    providerId: 'openalgo',
    nativeIntervals: sources.nativeIntervals,
    calendar: (request) => sources.calendar(request),
    calendarRevision: () => sources.revision(),
  })
  return {
    rest,
    cached,
    timeframes,
    feed: withFirstLoadWindow(timeframes.feed as TimeframeFeed & Pick<BarCache, 'getCachedBars'>),
  }
}
