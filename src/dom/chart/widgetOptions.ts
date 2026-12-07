// How the chart page builds its openalgo-charts widget: its chrome (off but for the drawing rail,
// design 4), the bridged feed and storage, the session calendar and the theme. The loading options
// are the web terminal's (terminal.ts:8055-8064 at 8ea3b6256) with a lower bar ceiling and
// native's history timeout, the two device differences.
import type { DataFeed, DataLoadingOptions } from 'openalgo-charts'
import {
  type AsyncStorageLike,
  STATE_KEY,
  STORAGE_PREFIX,
  type TimeframePreferences,
  type WidgetOptions,
} from 'openalgo-charts/widget'
import type { ChartInit } from '~/dom/bridge/protocol'
import { type SessionCalendars, sessionCalendarOf } from './calendars'
import { pickInterval, widgetIntervals } from './intervals'
import { chartTheme } from './theme'

/** The widget's storage namespace: its keys are `oac-widget:chart:…`. */
export const PERSIST = 'chart'
/** The largest legend offset taken, in px: native's overlay line above the legend is never as tall. */
const MAX_LEGEND_TOP = 240

export const LOADING: Readonly<DataLoadingOptions> = Object.freeze({
  // OpenAlgo web's re-backfill (terminal.ts:8055-8064): a tail request 30 s after the last refresh
  // settled, one 2.5 s after each bar closes (again twice, 5 s apart, while history lags), and one
  // at once when the stream skips a bucket, each asking from 5 bars before the tail. History is
  // the only source of the forming bar's volume on a depth-only stream. liveCandles.ts pushes
  // the stream's bars in and adds the web's other repairs: the socket open again, shown again.
  pollIntervalMs: 30_000,
  refreshOnBarClose: true,
  refreshOnGap: true,
  refreshWindowBars: 5,
  pageSize: 500,
  maxEmptyPages: 4,
  // The terminal keeps 100,000 bars; a phone's WebView keeps fewer.
  maxBars: 20_000,
  // Native's history timeout (design 7.5). The library's own default is 15 s.
  timeoutMs: 30_000,
})

export type ChartWidgetOptions = WidgetOptions & { sessionCalendar: SessionCalendars }

/** chart.init's legendTop as the chart's legend offset: a whole number of px from 0 to 240. */
function legendOffset(top: unknown): Pick<WidgetOptions, 'legendOffset'> {
  return Number.isInteger(top) && (top as number) >= 0 && (top as number) <= MAX_LEGEND_TOP
    ? { legendOffset: { top: top as number } }
    : {}
}

/**
 * `saved` is the interval the widget's persisted state holds (`savedInterval`). The widget opens
 * on `interval` whenever it is set, so the user's own interval has to be the one passed here
 * (preflight conflict 4); one the server no longer offers gives way to the default.
 */
export function widgetOptions(
  init: ChartInit,
  o: {
    scheme: 'dark' | 'light'
    feed: DataFeed
    storage: AsyncStorageLike
    saved?: string | null
    /** The page's own calendars (built before the feed that reads them), else built here. */
    calendars?: SessionCalendars
    /** The interval favourites and custom intervals (customIntervals.ts), else the widget's own. */
    timeframePreferences?: TimeframePreferences
    /** Custom intervals the feed can build: a saved one may be opened on, as a served one. */
    custom?: readonly string[]
  },
): ChartWidgetOptions {
  const intervals = widgetIntervals(init.intervals)
  return {
    symbol: init.inst.symbol,
    exchange: init.inst.exchange,
    intervals,
    interval: pickInterval([...intervals, ...(o.custom ?? [])], o.saved ?? null),
    ...(o.timeframePreferences ? { timeframePreferences: o.timeframePreferences } : {}),
    feed: o.feed,
    loading: LOADING,
    // bars of clock time; the feed widens each series' first load to the web's days (ruling V-R11)
    lookbackBars: 500,
    storage: o.storage,
    persist: PERSIST,
    drawingScope: 'instrument',
    // Native's overlay line and floating bar stand in for the widget's chrome (design 4): no top
    // bar, status line, bottom bar or phone layout. Its dialogs, pickers and rail still work, and
    // the bar opens them by command (commands.ts).
    mobile: 'never',
    topbar: false,
    statusline: false,
    rail: true,
    indicators: true,
    bottombar: false,
    // the time left in the bar, under the last price
    axisChrome: { barCountdown: true },
    // the legend starts below native's overlay line
    ...legendOffset(init.legendTop),
    // A phone has no keyboard to type a symbol or rebind a chord with.
    typingNavigation: false,
    shortcutsEditor: false,
    locale: 'en-IN',
    sessionShading: true,
    sessionCalendar: o.calendars ?? sessionCalendarOf(init.calendars),
    theme: chartTheme(o.scheme),
  }
}

/** The interval the widget's saved state holds, or null when there is none or it cannot be read
 *  (the widget reports its own storage trouble once it loads). */
export async function savedInterval(storage: AsyncStorageLike): Promise<string | null> {
  try {
    const raw = await storage.getItem?.(`${STORAGE_PREFIX}${PERSIST}:${STATE_KEY}`)
    if (typeof raw !== 'string') return null
    const state: unknown = JSON.parse(raw)
    const interval = (state as { interval?: unknown } | null)?.interval
    return typeof interval === 'string' ? interval : null
  } catch {
    return null
  }
}
