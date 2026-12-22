// The chart page (design 7.9, 17.4). The "dom" project runs this in jsdom, built for web, so the
// 'use dom' body is the page's own code (preflight conflict 2); testCanvas.ts stands in for the
// canvas the WebView has.
import {
  BarCache,
  type BarsRequest,
  Chart,
  type DataFeed,
  DataLoadingController,
  darkTheme,
  getIndicator,
  indicatorDefaults,
  lightTheme,
  OpenAlgoDataFeed,
  registeredChartTypes,
  registeredIndicators,
  registeredSeriesTransforms,
  SessionCalendar,
  withBarCache,
} from 'openalgo-charts'
import { hasDrawingTool } from 'openalgo-charts/draw'
import {
  type AsyncStorageLike,
  chartTypeChoices,
  chartTypeLabel,
  createWidget,
  DEFAULT_RANGES,
  type Widget,
  intervalLabel as widgetIntervalLabel,
} from 'openalgo-charts/widget'
import { act, createElement, type ReactElement } from 'react'
import {
  type CalendarSpecJson,
  CHART_NATIVE_PATHS,
  CHART_PANELS,
  CHART_RANGE_IDS,
  CHART_TOPICS,
  type ChartInit,
  type ChartMeta,
  type ChartReady,
  type ChartSetupInit,
  type ChartState,
  DOM_WS_URL,
  type DomReply,
  type DomToNative,
  FEED_OPEN,
  type JSONValue,
  NATIVE_KEY,
} from '~/dom/bridge/protocol'
import { createDomClient } from '~/dom/web/client'
import { tokens } from '~/ui/v3-tokens'
import { WIDGET_KEYS } from '../../../test/fixtures/chartKeys'
import { HISTORY_INTERVAL_LABELS } from '../../../test/fixtures/intervalLabels'
import ChartDom from './ChartDom'
import { sessionCalendarOf } from './calendars'
import { chartTypeList, railFolded, savedFavourites, setRailFolded } from './commands'
import { createChartFeeds, withFirstLoadWindow } from './feeds'
import { ensureInterval, pickInterval, widgetIntervals } from './intervals'
import { DAY_SECONDS as DAY } from './lookback'
import { DOM_BUNDLE } from './marker'
import { SETTINGS_EPOCH_KEY } from './setup'
import { stubCanvas } from './testCanvas'
import {
  fakeWorkers,
  filesAnswer,
  fixtureInfyDrawings,
  fixtureSetup,
  fixtureState,
  fixtureStore,
  SYNC,
  serveRuntime,
  storageAnswer,
  workerDeps,
} from './testSync'
import { chartTheme, keepAppPalette } from './theme'
import * as glue from './trading/glue'
import { LOADING, savedInterval, widgetOptions } from './widgetOptions'

// The v3 BUY, SELL, profit and loss pins, per look (the Paper file's values, as in v3-tokens.ts).
// The v3 chart boards draw candles, wicks, volume and the last-price tag in profit and loss, and
// only the trade layer (order lines) in buy and sell.
const TRADE_PIN = {
  dark: { buy: '#5ea1ff', sell: '#fe973b', profit: '#3ddf7d', loss: '#ff5e5e' },
  light: { buy: '#1957d2', sell: '#c14900', profit: '#007a34', loss: '#cd1622' },
} as const

const NSE: CalendarSpecJson = {
  timezone: 'Asia/Kolkata',
  sessions: ['0915-1530:23456'],
  exceptions: {},
  preMarketMinutes: 15,
}
// As T9's calendarSpec writes them: round the clock in UTC, no day mask, no pre-open.
const CRYPTO: CalendarSpecJson = { timezone: 'UTC', sessions: ['0000-0000'], exceptions: {} }

const utc = (iso: string) => Date.parse(iso) / 1000
/** Friday 27 November 2026, 10:30 IST. */
const FRIDAY_1030 = utc('2026-11-27T05:00:00Z')

const INIT: ChartInit = {
  inst: { exchange: 'NSE', symbol: 'INFY' },
  intervals: ['1m', '5m', '15m', '1h', 'D', 'bogus'],
  calendars: { NSE, CRYPTO },
  meta: null,
  ltp: null,
  polling: false,
}

const ACCEPTED: DomReply = { status: 202, body: null }
const ok = (data: JSONValue): DomReply => ({ status: 200, body: { status: 'success', data } })

/** Three closed 5-minute candles ending one bar before now. */
function recentBars(): JSONValue {
  const last = Math.floor(Date.now() / 300_000) * 300 - 300
  return [2, 1, 0].map((k) => {
    const t = last - 300 * k
    return { timestamp: t, open: 100 + k, high: 102 + k, low: 99 + k, close: 101 + k, volume: 10 }
  })
}

const storage = (over: Partial<AsyncStorageLike> = {}): AsyncStorageLike => ({
  entries: async () => [],
  getItem: async () => null,
  setItem: async () => {},
  removeItem: async () => {},
  ...over,
})

// The app has no @types/react-dom: the two calls this file makes, typed here.
const { createRoot } = require('react-dom/client') as {
  createRoot(container: Element): { render(node: ReactElement): void; unmount(): void }
}
const { renderToStaticMarkup } = require('react-dom/server') as {
  renderToStaticMarkup(node: ReactElement): string
}

let restoreCanvas: () => void
beforeAll(() => {
  restoreCanvas = stubCanvas()
})
afterAll(() => restoreCanvas())

describe('registries and tiers', () => {
  // 2.7.4 added pivot-points (113 from 112), which 2.7.5 keeps.
  test('all 113 built-in indicators register, each with defaults', () => {
    const all = registeredIndicators()
    expect(all).toHaveLength(113)
    expect(new Set(all.map((d) => d.id)).size).toBe(113)
    expect(all.map((d) => d.id)).toContain('pivot-points')
    for (const defaults of all.map(indicatorDefaults)) expect(defaults).toEqual(expect.any(Object))
  })

  test('every chart type and transform is offered', () => {
    expect(registeredChartTypes()).toEqual(
      expect.arrayContaining(
        'candlestick hollow-candle volume-candle bar high-low line line-markers step area hlc-area baseline column histogram point-figure kagi'.split(
          ' ',
        ),
      ),
    )
    expect(registeredSeriesTransforms()).toEqual(
      expect.arrayContaining(
        'heikin-ashi renko range-bars line-break point-figure kagi'.split(' '),
      ),
    )
  })
})

describe('intervals', () => {
  test('server codes become widget codes and M registers as a month', () => {
    // A fresh registry, so the month is not already registered by another test.
    jest.isolateModules(() => {
      const charts = require('openalgo-charts') as typeof import('openalgo-charts')
      const own = require('./intervals') as typeof import('./intervals')
      expect(charts.isKnownInterval('M')).toBe(false)
      expect(own.widgetIntervals(['1m', 'D', 'W', 'M', 'bogus'])).toEqual(['1m', 'D', 'W', 'M'])
      expect(charts.isKnownInterval('M')).toBe(true)
      expect(charts.resolveInterval('M').bucketing).toEqual({
        mode: 'calendar',
        unit: 'month',
        count: 1,
      })
    })
    expect(widgetIntervals(['5m', ' 5m', 'D', 'D'])).toEqual(['5m', 'D'])
    expect(ensureInterval('3M')).toBe(true)
    expect(ensureInterval('2Q')).toBe(true)
    for (const bad of ['', ' ', '0M', 'X', '5x', 'M3']) expect(ensureInterval(bad)).toBe(false)
  })

  test('the default interval is the saved one, else 5m, else the first minute, else D', () => {
    const codes = ['1m', '5m', '15m', '1h', 'D']
    expect(pickInterval(codes, '15m')).toBe('15m')
    expect(pickInterval(codes, '2h')).toBe('5m')
    expect(pickInterval(codes, null)).toBe('5m')
    expect(pickInterval(['30s', '3m', '1m', '1h'], null)).toBe('3m')
    // frontend intervals.ts:131: no minute interval, then whatever exists, then D.
    expect(pickInterval(['1h', 'D'], null)).toBe('1h')
    expect(pickInterval([], null)).toBe('D')
    expect(pickInterval([], '5m')).toBe('D')
  })

  // The native bundle carries none of openalgo-charts (chart-libraries-in-dom-pages), so the bar
  // spells the interval itself (market/chart/intervalSheet.ts intervalLabel), and this page may
  // not import it (dom-content-allowlist): the fixture's literals are the tie, and native's
  // intervalSheet.test.ts holds the bar's label to the same ones.
  test("the bar's interval label is the widget's own pill label for every history code", () => {
    const codes = Object.keys(HISTORY_INTERVAL_LABELS)
    // market/chart/intervals.ts HISTORY_INTERVALS: every code `history` accepts, 1s to M
    expect(codes).toHaveLength(21)
    expect([codes[0], codes.at(-1)]).toEqual(['1s', 'M'])
    for (const code of codes) {
      expect([code, widgetIntervalLabel(code)]).toEqual([code, HISTORY_INTERVAL_LABELS[code]])
    }
  })
})

describe('widget options and theme', () => {
  test('widget options', () => {
    const feed = { getBars: async () => [] }
    const store = storage()
    const o = widgetOptions(INIT, { scheme: 'dark', feed, storage: store })
    expect(o).toMatchObject({
      mobile: 'never',
      persist: 'chart',
      drawingScope: 'instrument',
      lookbackBars: 500,
      loading: LOADING,
      typingNavigation: false,
      shortcutsEditor: false,
    })
    expect(o).toMatchObject({
      symbol: 'INFY',
      exchange: 'NSE',
      // the widget's chrome is off: native's overlay and floating bar stand in (design 4)
      topbar: false,
      statusline: false,
      rail: true,
      indicators: true,
      bottombar: false,
      axisChrome: { barCountdown: true },
      locale: 'en-IN',
      sessionShading: true,
      intervals: ['1m', '5m', '15m', '1h', 'D'],
      interval: '5m',
      theme: chartTheme('dark'),
    })
    expect(o.axisChrome).toEqual({ barCountdown: true })
    // without chart.init's legendTop the legend stays where the widget puts it
    expect(o).not.toHaveProperty('legendOffset')
    expect(o.feed).toBe(feed)
    expect(o.storage).toBe(store)
    expect(
      o.sessionCalendar({ symbol: 'INFY', exchange: 'NSE' })?.sessionFrom(FRIDAY_1030),
    ).toEqual(new SessionCalendar(NSE).sessionFrom(FRIDAY_1030))
    expect(LOADING).toEqual({
      pollIntervalMs: 30_000,
      refreshOnBarClose: true,
      refreshOnGap: true,
      refreshWindowBars: 5,
      pageSize: 500,
      maxEmptyPages: 4,
      maxBars: 20_000,
      // Design 7.5's history timeout; the library's own default is 15 s.
      timeoutMs: 30_000,
    })
    expect(Object.isFrozen(LOADING)).toBe(true)
  })

  test("the user's saved interval opens the chart, when the server still offers it", async () => {
    const base = { scheme: 'dark' as const, feed: { getBars: async () => [] }, storage: storage() }
    expect(widgetOptions(INIT, { ...base, saved: '15m' }).interval).toBe('15m')
    expect(widgetOptions(INIT, { ...base, saved: '2h' }).interval).toBe('5m')

    const state = (raw: string | null) => storage({ getItem: async () => raw })
    const asked: string[] = []
    const spy = storage({
      getItem: async (key) => {
        asked.push(key)
        return JSON.stringify({ version: 1, symbol: 'TCS', interval: '15m' })
      },
    })
    await expect(savedInterval(spy)).resolves.toBe('15m')
    expect(asked).toEqual(['oac-widget:chart:state'])
    await expect(savedInterval(state(null))).resolves.toBeNull()
    await expect(savedInterval(state('{not json'))).resolves.toBeNull()
    await expect(savedInterval(state('{"interval":5}'))).resolves.toBeNull()
    const refused = storage({
      getItem: async () => {
        throw new Error('storage get refused (400)')
      },
    })
    await expect(savedInterval(refused)).resolves.toBeNull()
    await expect(savedInterval({ ...storage(), getItem: undefined })).resolves.toBeNull()
  })

  test('legendTop from chart.init becomes the legend offset; anything but a whole number from 0 to 240 is left out', () => {
    const base = { scheme: 'dark' as const, feed: { getBars: async () => [] }, storage: storage() }
    expect(widgetOptions({ ...INIT, legendTop: 70 }, base).legendOffset).toEqual({ top: 70 })
    expect(widgetOptions({ ...INIT, legendTop: 0 }, base).legendOffset).toEqual({ top: 0 })
    expect(widgetOptions({ ...INIT, legendTop: 240 }, base).legendOffset).toEqual({ top: 240 })
    for (const legendTop of [undefined, -1, 70.5, 241, '70', Number.NaN]) {
      expect(widgetOptions({ ...INIT, legendTop } as ChartInit, base)).not.toHaveProperty(
        'legendOffset',
      )
    }
  })

  test("the range ids are the widget's DEFAULT_RANGES ids, in its order", () => {
    expect(DEFAULT_RANGES.map((r) => r.id)).toEqual([...CHART_RANGE_IDS])
  })

  test("the chart types offered are the widget's choices with its labels", () => {
    const list = chartTypeList()
    expect(list).toEqual(chartTypeChoices().map((id) => ({ id, label: chartTypeLabel(id) })))
    expect(list).toContainEqual({ id: 'candlestick', label: 'Candles' })
    expect(list.map((t) => t.id)).toContain('heikin-ashi')
    expect(list.length).toBeLessThanOrEqual(32)
  })

  test('savedFavourites reads the timeframes record; none, or one it cannot read, is null', async () => {
    const asked: string[] = []
    const held = (raw: string | null) =>
      storage({
        getItem: async (key) => {
          asked.push(key)
          return raw
        },
      })
    const record = '{"version":1,"favorites":["1m","D"],"custom":[]}'
    await expect(savedFavourites(held(record))).resolves.toEqual(['1m', 'D'])
    expect(asked).toEqual([WIDGET_KEYS.timeframes])
    for (const raw of [null, '{"version":2}', '{"version":1,"favorites":"x"}', '{not json']) {
      await expect(savedFavourites(held(raw))).resolves.toBeNull()
    }
    const refused = storage({
      getItem: async () => {
        throw new Error('storage get refused (400)')
      },
    })
    await expect(savedFavourites(refused)).resolves.toBeNull()
    await expect(savedFavourites({ ...storage(), getItem: undefined })).resolves.toBeNull()
  })

  test('candles rise in profit green and fall in loss red; BUY is blue and SELL orange (v3)', () => {
    for (const scheme of ['dark', 'light'] as const) {
      const theme = chartTheme(scheme)
      const base = scheme === 'dark' ? darkTheme : lightTheme
      const trade = tokens.trade[scheme]
      // Candles, wicks and the last-price tag in profit and loss; the trade layer in buy and sell.
      expect(theme).toMatchObject({
        buy: trade.buy,
        upColor: trade.profit,
        wickUpColor: trade.profit,
        lastPriceUp: trade.profit,
        sell: trade.sell,
        downColor: trade.loss,
        wickDownColor: trade.loss,
        lastPriceDown: trade.loss,
        profit: trade.profit,
        loss: trade.loss,
        background: tokens[scheme].background,
        axisText: tokens[scheme].mutedForeground,
        grid: tokens[scheme].muted,
      })
      // Everything else is the library's palette for that scheme.
      expect(theme.crosshair).toBe(base.crosshair)
      expect(theme.lineColor).toBe(base.lineColor)
    }
    expect(chartTheme('dark').buy).toBe('#5ea1ff')
    expect(chartTheme('light').sell).toBe('#c14900')
    for (const scheme of ['dark', 'light'] as const) {
      expect(chartTheme(scheme)).toMatchObject({
        upColor: TRADE_PIN[scheme].profit,
        wickUpColor: TRADE_PIN[scheme].profit,
        lastPriceUp: TRADE_PIN[scheme].profit,
        downColor: TRADE_PIN[scheme].loss,
        wickDownColor: TRADE_PIN[scheme].loss,
        lastPriceDown: TRADE_PIN[scheme].loss,
        buy: TRADE_PIN[scheme].buy,
        sell: TRADE_PIN[scheme].sell,
      })
    }
  })

  /** A widget with the page's options and an empty history, outside ChartDom. */
  function openWidget() {
    const container = document.createElement('div')
    document.body.append(container)
    const feed = { getBars: async () => [] }
    const w = createWidget(
      container,
      widgetOptions(INIT, { scheme: 'dark', feed, storage: storage() }),
    )
    return { w, container }
  }

  test("the widget's own Theme control keeps the app's candle colours and BUY blue and SELL orange", async () => {
    const { w, container } = openWidget()
    const seen: string[] = []
    const tick = () => new Promise((r) => setTimeout(r, 0))
    try {
      const stop = keepAppPalette(w)
      w.on('theme', (e) => seen.push(e.chartTheme.upColor))
      for (const name of ['light', 'dark'] as const) {
        seen.length = 0
        // What the topbar's Theme button and the mobile More sheet's theme row call.
        w.setTheme(name)
        await tick()
        expect(w.theme()).toBe(name)
        expect(w.chart.theme()).toMatchObject({
          upColor: TRADE_PIN[name].profit,
          downColor: TRADE_PIN[name].loss,
          wickUpColor: TRADE_PIN[name].profit,
          wickDownColor: TRADE_PIN[name].loss,
          lastPriceUp: TRADE_PIN[name].profit,
          lastPriceDown: TRADE_PIN[name].loss,
          buy: TRADE_PIN[name].buy,
          sell: TRADE_PIN[name].sell,
          background: tokens[name].background,
        })
        // The library's palette once, then the app's, which is not applied again.
        const lib = name === 'dark' ? darkTheme : lightTheme
        expect(lib.upColor).not.toBe(TRADE_PIN[name].profit)
        expect(seen).toEqual([lib.upColor, TRADE_PIN[name].profit])
      }
      // A palette chartTheme built stays as it is: one event, no second setTheme.
      seen.length = 0
      w.setTheme(chartTheme('light'))
      await tick()
      expect(seen).toEqual(['#007a34'])
      // The app's own palette set in the same task, after the tap, is the one that stays.
      w.setTheme('light')
      w.setTheme(chartTheme('dark'))
      await tick()
      expect(w.chart.theme()).toMatchObject({
        background: tokens.dark.background,
        upColor: '#3ddf7d',
        buy: '#5ea1ff',
      })
      // Stopped, even with the app's palette already on its way back, the library's stays.
      w.setTheme('light')
      stop()
      await tick()
      expect(w.chart.theme().upColor).toBe(lightTheme.upColor)
      w.setTheme('dark')
      await tick()
      expect(w.chart.theme().upColor).toBe(darkTheme.upColor)
    } finally {
      w.destroy()
      container.remove()
    }
  })

  test('a chart destroyed right after its Theme control gets no palette', async () => {
    const { w, container } = openWidget()
    keepAppPalette(w)
    const setTheme = jest.spyOn(w, 'setTheme')
    w.setTheme('light')
    w.destroy()
    container.remove()
    await new Promise((r) => setTimeout(r, 0))
    expect(setTheme.mock.calls).toEqual([['light']])
  })
})

describe('feeds', () => {
  const history = [
    { timestamp: utc('2026-11-26T03:45:00Z'), open: 1, high: 2, low: 1, close: 2, oi: 7 },
  ]

  function bridged() {
    const sent: DomToNative[] = []
    const client = createDomClient(async (m) => {
      const msg = m as DomToNative
      sent.push(msg)
      if (msg.kind !== 'request') return ACCEPTED
      return ok(msg.path === '/api/v1/history' ? history : [])
    })
    return { sent, ...createChartFeeds(client) }
  }
  const window5m = {
    interval: '5m',
    from: utc('2026-11-26T03:45:00Z'),
    to: utc('2026-11-26T10:00:00Z'),
  }

  test('history the chart asks for goes over the bridge with the placeholder key', async () => {
    const { sent, rest, cached, feed } = bridged()
    const bars = await cached.getBars({ symbol: 'NIFTY26DECFUT', exchange: 'NFO', ...window5m })
    // History only: the page's one socket is liveSocket's (terminal.ts:8004-8015, 8101-8103).
    expect(sent.filter((m) => m.kind === 'socket')).toEqual([])
    const requests = () => sent.filter((m) => m.kind === 'request')
    expect(requests()).toEqual([
      {
        v: 1,
        kind: 'request',
        rid: expect.any(Number),
        method: 'POST',
        path: '/api/v1/history',
        body: {
          apikey: NATIVE_KEY,
          symbol: 'NIFTY26DECFUT',
          exchange: 'NFO',
          interval: '5m',
          start_date: '2026-11-26',
          end_date: '2026-11-26',
        },
      },
    ])
    // A derivative keeps its open interest; a cash instrument's placeholder column is dropped.
    expect(bars[0]?.oi).toBe(7)
    const cash = await cached.getBars({ symbol: 'INFY', exchange: 'NSE', ...window5m })
    expect(cash[0]?.oi).toBeUndefined()

    // The widget's feed is the warm-load cache over OpenAlgo's history, as the web's: no stream
    // (openalgo-rest.ts:191-194), so the data owner subscribes to nothing (data-controller.ts:624)
    // and the live candles reach it through pushBar alone.
    expect(cached).toBeInstanceOf(BarCache)
    expect(cached.source).toBe(rest)
    expect(rest).toBeInstanceOf(OpenAlgoDataFeed)
    expect(cached.subscribeBars).toBeUndefined()
    expect(feed.subscribeBars).toBeUndefined()
    expect(feed.subscribeDepth).toBeUndefined()

    await cached.searchSymbols?.({ query: 'INF' })
    expect(requests().at(-1)).toMatchObject({
      kind: 'request',
      path: '/api/v1/search',
      body: { apikey: NATIVE_KEY, query: 'INF' },
    })
  })

  // Ruling V-R11: the widget's feed widens a series' first load to the web's lookbackDays, and
  // nothing else it asks.
  describe('the first-load window', () => {
    const to = utc('2026-12-01T04:20:00Z')
    const NIFTY = { symbol: 'NIFTY29DEC26FUT', exchange: 'NFO' }
    /** The cache over a source that records what it is asked, and the widget's feed over that. */
    function over(extra: Partial<DataFeed> = {}) {
      const asked: BarsRequest[] = []
      const source: DataFeed = {
        getBars: async (r) => {
          asked.push(r)
          return []
        },
        ...extra,
      }
      return { asked, feed: withFirstLoadWindow(withBarCache(source)) }
    }

    test("a load's cache read marks the series: its next history request reaches back the web's days", async () => {
      const { asked, feed } = over()
      const load = { ...NIFTY, interval: '15m', from: to - 500 * 900, to }
      await feed.getCachedBars?.(load)
      await feed.getBars({ ...load, noCache: true })
      expect(asked).toEqual([expect.objectContaining({ from: to - 60 * DAY, to })])
      // the next one, a refresh of the tail, goes as the widget sent it
      const tail = { ...NIFTY, interval: '15m', from: to - 5 * 900, to, noCache: true }
      await feed.getBars(tail)
      expect(asked[1]).toEqual(expect.objectContaining({ from: tail.from, to }))
      // a load again (another interval, then back) is a first load again
      for (const interval of ['1h', '15m']) {
        const again = { ...NIFTY, interval, from: to - 500 * 900, to }
        await feed.getCachedBars?.(again)
        await feed.getBars({ ...again, noCache: true })
      }
      expect(asked.slice(2).map((r) => [r.interval, (to - (r.from ?? 0)) / DAY])).toEqual([
        ['1h', 180],
        ['15m', 60],
      ])
    })

    test('a refresh, an older page, another series and a wider window go as sent', async () => {
      const { asked, feed } = over()
      // no cache read first: a refresh or a poll
      await feed.getBars({ ...NIFTY, interval: '5m', from: to - 2_000, to, noCache: true })
      // an older page while a load of the series is marked
      const load = { ...NIFTY, interval: '5m', from: to - 500 * 300, to }
      await feed.getCachedBars?.(load)
      const page = { ...load, from: to - 900_000, to: to - 450_000, before: to - 450_000 }
      await feed.getBars(page as BarsRequest)
      // another series' history while this one is marked
      await feed.getBars({ symbol: 'INFY', exchange: 'NSE', interval: '5m', from: to - 2_000, to })
      // the load itself, already wider than 30 days (a date range): kept
      await feed.getBars({ ...load, from: to - 400 * DAY, noCache: true })
      expect(asked.map((r) => [r.symbol, to - (r.from ?? 0)])).toEqual([
        ['NIFTY29DEC26FUT', 2_000],
        ['NIFTY29DEC26FUT', 900_000],
        ['INFY', 2_000],
        ['NIFTY29DEC26FUT', 400 * DAY],
      ])
    })

    test("the feed has the cache's history methods, and no stream even when the source has one", () => {
      const { feed } = over({
        searchSymbols: async () => [],
        subscribeBars: () => () => {},
        subscribeDepth: () => () => {},
      })
      expect(typeof feed.searchSymbols).toBe('function')
      expect(feed.subscribeBars).toBeUndefined()
      expect(feed.subscribeDepth).toBeUndefined()
      expect(feed.getBarsPage).toBeUndefined()
      expect(feed.dataVariants).toBeUndefined()
      expect(typeof over().feed.searchSymbols).toBe('undefined')
    })
  })
})

describe('calendars', () => {
  test('an index uses its exchange calendar', () => {
    const calendars = sessionCalendarOf({ NSE, CRYPTO })
    const nse = calendars({ symbol: 'NIFTY', exchange: 'NSE_INDEX' })
    expect(nse).not.toBeNull()
    expect(calendars({ symbol: 'INFY', exchange: 'NSE' })).toBe(nse)
    expect(nse?.sessionFrom(FRIDAY_1030)).toEqual({
      date: '2026-11-27',
      open: utc('2026-11-27T03:45:00Z'),
      close: utc('2026-11-27T10:00:00Z'),
    })
    // NSE's 15-minute pre-open is part of its calendar.
    const before = nse?.phaseSpans?.(utc('2026-11-27T03:30:00Z'), utc('2026-11-27T03:45:00Z'))
    expect(before?.map((s) => s.phase)).toEqual(['pre'])
    // CRYPTO trades round the clock in UTC, every day.
    const crypto = calendars({ symbol: 'BTCUSD', exchange: 'CRYPTO' })
    const sunday = utc('2026-11-29T12:00:00Z')
    expect(crypto?.sessionFrom(sunday)?.open).toBeLessThanOrEqual(sunday)
    expect(calendars({ symbol: 'SPX', exchange: 'GLOBAL_INDEX' })).toBeNull()
    expect(calendars({ symbol: 'GOLD', exchange: 'MCX' })).toBeNull()
  })

  test('a replaced calendar reaches the source the widget already holds', () => {
    const calendars = sessionCalendarOf({ NSE })
    const nse = calendars({ symbol: 'INFY', exchange: 'NSE' })
    calendars.replace({ NSE: { ...NSE, exceptions: { '2026-11-27': [] } } })
    expect(calendars({ symbol: 'INFY', exchange: 'NSE' })).toBe(nse)
    // Closed that Friday: the next session is Monday's.
    expect(nse?.sessionFrom(FRIDAY_1030)?.date).toBe('2026-11-30')
    // A spec the library refuses leaves that exchange without hours, not the page broken.
    calendars.replace({ NSE: { ...NSE, timezone: 'Not/AZone' }, CRYPTO })
    expect(calendars({ symbol: 'INFY', exchange: 'NSE' })).toBeNull()
    expect(nse?.sessionFrom(FRIDAY_1030)).toBeNull()
    expect(calendars({ symbol: 'BTCUSD', exchange: 'CRYPTO' })).not.toBeNull()
  })
})

describe('ChartDom', () => {
  type Answer = (m: DomToNative) => DomReply | Promise<DomReply> | undefined
  type Win = typeof window & {
    ReactNativeWebView?: { postMessage: jest.Mock }
    _domRefProxy?: { deliver?: unknown }
    IS_REACT_ACT_ENVIRONMENT?: boolean
  }
  const win = window as Win

  const isHistory = (m: DomToNative) => m.kind === 'request' && m.path === '/api/v1/history'
  function standard(m: DomToNative): DomReply {
    if (m.kind === 'storage') {
      if (m.op === 'entries') return { status: 200, body: [] }
      if (m.op === 'get') return { status: 200, body: null }
      return { status: 204, body: null }
    }
    if (m.kind === 'request') return ok(isHistory(m) ? recentBars() : [])
    return ACCEPTED
  }

  /** Runs `code` as expo's wrapper does with injectJavaScript: a script in the page. */
  function inject(code: string) {
    const script = document.createElement('script')
    script.textContent = code
    document.body.append(script)
    script.remove()
  }

  const mounted: Array<() => Promise<void>> = []

  async function mountChart(o: { answer?: Answer; scheme?: 'dark' | 'light' } = {}) {
    const sent: DomToNative[] = []
    const atLoaded: { handle: boolean; registered: boolean }[] = []
    const bridge = async (m: JSONValue): Promise<JSONValue> => {
      const msg = m as DomToNative
      sent.push(msg)
      if (msg.kind === 'event' && msg.name === 'loaded') {
        atLoaded.push({
          handle: typeof win._domRefProxy?.deliver === 'function',
          registered: (win.ReactNativeWebView?.postMessage.mock.calls.length ?? 0) > 0,
        })
      }
      return (await o.answer?.(msg)) ?? standard(msg)
    }
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    const render = (scheme: 'dark' | 'light') =>
      act(async () => {
        root.render(createElement(ChartDom, { scheme, bridge }))
      })
    await render(o.scheme ?? 'dark')
    let gone = false
    const unmount = async () => {
      if (gone) return
      gone = true
      await act(async () => root.unmount())
      container.remove()
    }
    mounted.push(unmount)
    const events = () => sent.flatMap((m) => (m.kind === 'event' ? [m] : []))
    return {
      container,
      sent,
      atLoaded,
      events,
      ready: () => events().find((e) => e.name === 'ready') as { info: ChartReady } | undefined,
      errors: () => events().flatMap((e) => (e.name === 'error' ? [e.message] : [])),
      /** The errors that say the first load failed, the one kind native ends the page on. */
      loadErrors: () =>
        events().flatMap((e) => (e.name === 'error' && e.load === true ? [e.message] : [])),
      push: (topic: string, payload: JSONValue) =>
        inject(
          `window._domRefProxy.deliver(${JSON.stringify([{ kind: 'push', topic, payload }])})`,
        ),
      rerender: render,
      unmount,
    }
  }

  async function waitFor(check: () => unknown, ms = 4000): Promise<void> {
    const until = Date.now() + ms
    while (!check()) {
      if (Date.now() > until) throw new Error('waitFor timed out')
      await act(() => new Promise((r) => setTimeout(r, 10)))
    }
  }

  beforeAll(() => {
    win.IS_REACT_ACT_ENVIRONMENT = true
    // What a WebView has and jsdom does not, before the first page takes its private copies (the
    // custom indicator workers, testSync.ts's fake): object URLs and a Worker
    const deps = workerDeps()
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: deps.createObjectURL,
    })
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: deps.revokeObjectURL,
    })
    ;(window as { Worker?: unknown }).Worker = deps.Worker
  })
  beforeEach(() => {
    // The page runs inside the WebView: expo's hook takes its native path, which registers the
    // handle with this bridge from an effect.
    win.ReactNativeWebView = { postMessage: jest.fn() }
    // An enforcing browser refuses the CSP probe's image with a violation.
    jest.spyOn(HTMLImageElement.prototype, 'src', 'set').mockImplementation(() => {
      queueMicrotask(() =>
        document.dispatchEvent(new Event('securitypolicyviolation', { bubbles: true })),
      )
    })
  })
  afterEach(async () => {
    for (const unmount of mounted.splice(0)) await unmount()
    jest.restoreAllMocks()
    delete win.ReactNativeWebView
    delete win._domRefProxy
  })

  test('the root fills the viewport and owns every touch', () => {
    const html = renderToStaticMarkup(
      createElement(ChartDom, { scheme: 'dark', bridge: jest.fn() }),
    )
    expect(html).toBe(
      '<style>.oac-topbar__alerts,[data-mobile-action=alerts]{display:none!important}</style>' +
        '<div style="position:fixed;inset:0;overflow:hidden;touch-action:none;user-select:none"></div>',
    )
  })

  test("the widget's own Alerts button and the phone's Alerts row are hidden (design 7.9)", async () => {
    const page = await mountChart()
    page.push(CHART_TOPICS.init, INIT)
    await waitFor(page.ready)
    // jsdom's cascade ignores !important, which a browser's honours: the page's rule itself, then
    const rules = Array.from(document.styleSheets).flatMap((sheet) =>
      Array.from(sheet.cssRules).flatMap((r) =>
        r instanceof CSSStyleRule &&
        r.style.display === 'none' &&
        r.style.getPropertyPriority('display') === 'important'
          ? [r.selectorText]
          : [],
      ),
    )
    const hidden = (el: Element | null) => el !== null && rules.some((sel) => el.matches(sel))
    // the topbar is off (design 4), so the rule stands guard for it: its buttons as it makes them
    const topbarButton = (name: string) => {
      const b = document.createElement('button')
      b.className = `oac-topbar__${name}`
      page.container.append(b)
      return b
    }
    expect(hidden(topbarButton('alerts'))).toBe(true)
    expect(hidden(topbarButton('theme'))).toBe(false)
    // so is the phone layout, whose More sheet builds its rows when it opens: a row as it makes them
    const row = document.createElement('button')
    row.className = 'oac-mobile__action'
    row.dataset.mobileAction = 'alerts'
    const capture = row.cloneNode() as HTMLElement
    capture.dataset.mobileAction = 'capture'
    page.container.append(row, capture)
    expect(hidden(row)).toBe(true)
    expect(hidden(capture)).toBe(false)
  })

  /** The chartState events the page sent, in order. */
  const statesOf = (page: Awaited<ReturnType<typeof mountChart>>) =>
    page.events().flatMap((e) => (e.name === 'chartState' ? [e.state] : []))
  /** Lets a command's work (a load, a placed range) and its microtasks run. */
  const settleFor = (ms = 30) => act(() => new Promise((r) => setTimeout(r, ms)))

  test('ready names the chart types and the favourites; the phone controls are off', async () => {
    const timeframes = JSON.stringify({ version: 1, favorites: ['1m', 'D'], custom: [] })
    const page = await mountChart({
      answer: (m) =>
        m.kind === 'storage' && m.op === 'get' && m.key === WIDGET_KEYS.timeframes
          ? { status: 200, body: timeframes }
          : undefined,
    })
    page.push(CHART_TOPICS.init, INIT)
    await waitFor(page.ready)
    const info = page.ready()?.info
    expect(info?.mobile).toBe(false)
    expect(info?.chartTypes).toEqual(
      chartTypeChoices().map((id) => ({ id, label: chartTypeLabel(id) })),
    )
    expect(info?.chartTypes).toContainEqual({ id: 'candlestick', label: 'Candles' })
    expect(info?.favourites).toEqual(['1m', 'D'])
    expect(page.container.querySelector('.oac-widget')).not.toBeNull()
    // no top bar: the widget keeps only an empty, hidden host for one (its widget.ts:789-790)
    const topbars = page.container.querySelectorAll<HTMLElement>('.oac-topbar')
    expect([...topbars].map((t) => [t.hidden, t.childElementCount])).toEqual([[true, 0]])
    expect(page.container.querySelector('[class*="oac-topbar__"]')).toBeNull()
    // and no phone layout: the widget builds its header and footer, which stay hidden (mobile.ts)
    const phone = page.container.querySelectorAll<HTMLElement>('.oac-mobile')
    expect([...phone].map((p) => p.hidden)).toEqual([true])
    expect(page.container.querySelector('.oac-widget.is-mobile')).toBeNull()
    expect(page.errors()).toEqual([])
  })

  test('after ready the page reports its state once, then only a change', async () => {
    const built = jest.spyOn(glue, 'attachTrading')
    const page = await mountChart()
    page.push(CHART_TOPICS.init, INIT)
    await waitFor(page.ready)
    const w = built.mock.calls[0]?.[0] as Widget
    const drawing = w.getState().rail?.collapsed !== true
    const first: ChartState = { interval: '5m', chartType: 'candlestick', drawing }
    expect(statesOf(page)).toEqual([first])
    // after ready, never before it
    const names = page.events().map((e) => e.name)
    expect(names.indexOf('chartState')).toBeGreaterThan(names.indexOf('ready'))

    page.push(CHART_TOPICS.command, { cmd: 'interval', code: '15m' })
    await settleFor()
    expect(statesOf(page)).toEqual([first, { ...first, interval: '15m' }])
    page.push(CHART_TOPICS.command, { cmd: 'interval', code: '15m' })
    await settleFor()
    expect(statesOf(page)).toHaveLength(2)
    expect(page.errors()).toEqual([])
  })

  test('commands drive the widget: interval, range, chart type and the four panels', async () => {
    const built = jest.spyOn(glue, 'attachTrading')
    const page = await mountChart()
    page.push(CHART_TOPICS.init, INIT)
    await waitFor(page.ready)
    const w = built.mock.calls[0]?.[0] as Widget
    const command = async (c: JSONValue) => {
      page.push(CHART_TOPICS.command, c)
      await settleFor()
    }

    await command({ cmd: 'interval', code: '15m' })
    expect(w.interval()).toBe('15m')

    const setRange = jest.spyOn(w, 'setRange')
    let seen = statesOf(page).length
    await command({ cmd: 'range', id: '5D' })
    expect(setRange.mock.calls).toEqual([['5D']])
    // the range's own interval, which the server offers
    expect(w.interval()).toBe('5m')
    expect(statesOf(page).slice(seen)).toEqual([expect.objectContaining({ interval: '5m' })])

    seen = statesOf(page).length
    await command({ cmd: 'chartType', id: 'heikin-ashi' })
    expect(w.chartType()).toBe('heikin-ashi')
    expect(statesOf(page).slice(seen)).toEqual([
      expect.objectContaining({ interval: '5m', chartType: 'heikin-ashi' }),
    ])

    const openers = [
      jest.spyOn(w, 'openIndicatorPicker'),
      jest.spyOn(w, 'openSettings'),
      jest.spyOn(w, 'openObjects'),
      jest.spyOn(w, 'openDateNavigation'),
    ]
    expect(CHART_PANELS).toEqual(['indicators', 'settings', 'objects', 'dateNavigation'])
    for (const panel of CHART_PANELS) await command({ cmd: 'open', panel })
    expect(openers.map((spy) => spy.mock.calls.length)).toEqual([1, 1, 1, 1])
    expect(page.errors()).toEqual([])
  })

  test('a command the widget does not offer, a malformed one, or one before ready changes nothing and reports no error', async () => {
    const built = jest.spyOn(glue, 'attachTrading')
    const page = await mountChart()
    // before chart.init, and while the page builds
    page.push(CHART_TOPICS.command, { cmd: 'interval', code: '15m' })
    page.push(CHART_TOPICS.init, INIT)
    page.push(CHART_TOPICS.command, { cmd: 'interval', code: '15m' })
    await waitFor(page.ready)
    const w = built.mock.calls[0]?.[0] as Widget
    expect(w.interval()).toBe('5m')
    for (const c of [
      // a code the server does not offer, and a type the widget does not list
      { cmd: 'interval', code: '2h' },
      { cmd: 'chartType', id: 'nope' },
      // not a command at all
      { cmd: 'placeorder' },
      { cmd: 'interval', code: '15m', side: 'BUY' },
      null,
    ] as JSONValue[]) {
      page.push(CHART_TOPICS.command, c)
    }
    await settleFor()
    expect([w.interval(), w.chartType()]).toEqual(['5m', 'candlestick'])
    expect(statesOf(page)).toHaveLength(1)
    expect(page.errors()).toEqual([])
    // nothing went to native but the history the chart loaded: no order, no other request
    expect(page.sent.filter((m) => m.kind === 'request' && !isHistory(m))).toEqual([])
    expect(page.sent.filter((m) => m.kind === 'intent')).toEqual([])
  })

  test('a symbol command shows the instrument, and the glue sends its symbol intent', async () => {
    const built = jest.spyOn(glue, 'attachTrading')
    const page = await mountChart()
    page.push(CHART_TOPICS.init, INIT)
    await waitFor(page.ready)
    const w = built.mock.calls[0]?.[0] as Widget
    const tcs = (m: DomToNative) =>
      isHistory(m) && (m as { body?: { symbol?: unknown } }).body?.symbol === 'TCS'
    page.push(CHART_TOPICS.command, { cmd: 'symbol', inst: { exchange: 'NSE', symbol: 'TCS' } })
    await waitFor(() => page.sent.some(tcs))
    expect(w.symbol()).toBe('TCS')
    expect(page.sent.find(tcs)).toMatchObject({ body: { symbol: 'TCS', exchange: 'NSE' } })
    expect(page.sent.flatMap((m) => (m.kind === 'intent' ? [m.intent] : []))).toEqual([
      { type: 'symbol', inst: { exchange: 'NSE', symbol: 'TCS' } },
    ])
    expect(page.errors()).toEqual([])
  })

  test('the page posts loaded after its handle registers, and marks its bundle', async () => {
    const page = await mountChart()
    expect(page.events().map((e) => e.name)).toEqual(['loaded'])
    expect(page.atLoaded).toEqual([{ handle: true, registered: true }])
    expect(document.title).toBe(DOM_BUNDLE)
    expect(DOM_BUNDLE).toBe('oa-dom:chart')
  })

  test('the chart opens on the route instrument at the saved interval and is ready', async () => {
    const page = await mountChart({
      answer: (m) =>
        m.kind === 'storage' && m.op === 'get'
          ? { status: 200, body: JSON.stringify({ version: 1, interval: '15m' }) }
          : undefined,
    })
    page.push(CHART_TOPICS.init, INIT)
    await waitFor(page.ready)
    // the storage holds no interval favourites (its every get answers with this state)
    expect(page.ready()?.info).toEqual({
      bars: 3,
      indicators: 113,
      mobile: false,
      csp: true,
      chartTypes: chartTypeList(),
      favourites: null,
      // no custom intervals in a page without the web's record (0.5.0)
      custom: [],
    })
    const history = page.sent.find(isHistory)
    expect(history).toMatchObject({
      body: { apikey: NATIVE_KEY, symbol: 'INFY', exchange: 'NSE', interval: '15m' },
    })
    expect(page.errors()).toEqual([])
  })

  /** The IST date strings and interval a page's history request asked for. */
  const historyBody = (m: DomToNative) =>
    (m.kind === 'request' ? m.body : null) as {
      interval: string
      start_date: string
      end_date: string
    }

  /**
   * NIFTY's December future on 15m at 09:50 IST on Tuesday 1 December 2026, the clock running from
   * there, over a history that answers session bars (09:15 to 15:30 IST, weekdays) for exactly the
   * dates asked, up to now.
   */
  async function openNifty15m(
    o: {
      width?: number
      sync?: { store: Map<string, string>; setup: ChartSetupInit }
      /** The widget's own saved state, without chart sync (default: the interval only). */
      saved?: Record<string, JSONValue>
    } = {},
  ) {
    // with a width, the plot is that wide before the first bars come, as in a WebView
    let size = () => {}
    const sized = new Promise<void>((resolve) => {
      size = resolve
    })
    if (o.width === undefined) size()
    const T = utc('2026-12-01T04:20:00Z')
    const realNow = Date.now.bind(Date)
    const started = realNow()
    jest.spyOn(Date, 'now').mockImplementation(() => T * 1000 + (realNow() - started))
    const IST = 19_800
    function sessionBars(start: string, end: string, minutes: number): JSONValue {
      const out: JSONValue[] = []
      const now = Math.floor(Date.now() / 1000)
      for (let day = utc(`${start}T00:00:00Z`); day <= utc(`${end}T00:00:00Z`); day += 86_400) {
        const weekday = new Date(day * 1000).getUTCDay()
        if (weekday === 0 || weekday === 6) continue
        const open = day + 9 * 3600 + 15 * 60 - IST
        for (let t = open; t < day + 15.5 * 3600 - IST && t <= now; t += minutes * 60) {
          const i = (t - utc('2026-01-01T00:00:00Z')) / (minutes * 60)
          const close = 26_000 + 300 * Math.sin(i / 15) + 40 * Math.sin(i / 3)
          out.push({
            timestamp: t,
            open: close - 5,
            high: close + 12,
            low: close - 12,
            close,
            volume: 100,
            oi: 1,
          })
        }
      }
      return out
    }
    const page = await mountChart({
      answer: (m) => {
        // with chart sync, native's storage holds the setup's state (design 8.2)
        if (o.sync !== undefined && !isHistory(m)) return storageAnswer(o.sync.store, m)
        // the widget loads its namespace once (entries), as from native's store
        if (m.kind === 'storage' && m.op === 'entries' && o.saved !== undefined) {
          return { status: 200, body: [[WIDGET_KEYS.state, JSON.stringify(o.saved)]] }
        }
        if (m.kind === 'storage' && m.op === 'get') {
          const saved = m.key === WIDGET_KEYS.state ? o.saved : undefined
          return { status: 200, body: JSON.stringify(saved ?? { version: 1, interval: '15m' }) }
        }
        if (!isHistory(m)) return undefined
        return sized.then(() => {
          const b = historyBody(m)
          const minutes = { '1m': 1, '5m': 5, '15m': 15, '1h': 60 }[b.interval] ?? 15
          return ok(sessionBars(b.start_date, b.end_date, minutes))
        })
      },
    })
    const built = jest.spyOn(glue, 'attachTrading')
    const NFO: CalendarSpecJson = { ...NSE, sessions: ['0915-1530:23456'] }
    page.push(CHART_TOPICS.init, {
      ...INIT,
      inst: { exchange: 'NFO', symbol: 'NIFTY29DEC26FUT' },
      calendars: { NFO },
      ...(o.sync === undefined ? {} : { setup: o.sync.setup }),
    } as never)
    await waitFor(() => built.mock.calls.length > 0)
    const w = built.mock.calls[0]?.[0] as Widget
    if (o.width !== undefined) {
      const width = o.width
      await act(async () => w.chart.applySize(width, 600))
      size()
    }
    await waitFor(page.ready)
    expect(w.interval()).toBe('15m')
    return { page, w, histories: () => page.sent.filter(isHistory).map(historyBody) }
  }

  // Ruling V-R11: the widget's lookbackBars is 500 bars of clock time, about 78 market bars of 15m
  // at 09:50 on a Tuesday, under HalfTrend's 100-bar ATR. The first load is the web's window.
  test("the first load of a series reaches back the web's window, enough for HalfTrend's channels, fills and labels; refresh and scroll-back stay as they were", async () => {
    const { page, w, histories } = await openNifty15m()
    // 60 days back, as the web's lookbackDays('15m')
    expect(histories()[0]).toMatchObject({
      interval: '15m',
      start_date: '2026-10-02',
      end_date: '2026-12-01',
    })
    expect(page.ready()?.info.bars).toBeGreaterThan(1_000)

    const study = w.chart.addIndicator('halftrend', {
      amplitude: 2,
      channelDeviation: 2,
      atrPeriod: 100,
    })
    await waitFor(() => (study.values().atrHigh ?? []).some((v) => Number.isFinite(v)))
    const values = study.values()
    const finite = (k: string, i: number) => Number.isFinite(values[k]?.[i] ?? Number.NaN)
    const n = values.up?.length ?? 0
    const channel = [...Array(n).keys()].filter((i) => finite('atrHigh', i) || finite('atrLow', i))
    expect(channel.length).toBeGreaterThan(0)
    // a fill is drawn where both its edges are: the line and its channel
    const fills = [...Array(n).keys()].filter(
      (i) =>
        (finite('up', i) && finite('atrLow', i)) || (finite('down', i) && finite('atrHigh', i)),
    )
    expect(fills.length).toBeGreaterThan(0)
    const labels =
      getIndicator('halftrend')?.markers?.({
        bars: w.dataController?.bars() ?? [],
        values,
        settings: study.settings(),
      } as never) ?? []
    expect(labels.length).toBeGreaterThan(0)

    // a refresh asks for the tail only, and an older page for the window before the oldest bar
    const first = histories().length
    await act(async () => void (await w.dataController?.refresh()))
    expect(histories()[first]?.start_date).toBe('2026-12-01')
    await act(async () => void (await w.dataController?.loadMore()))
    // 500 bars of clock time before the oldest bar, 2 October 09:15 IST, as before
    expect(histories()[first + 1]).toMatchObject({
      interval: '15m',
      start_date: '2026-09-27',
      end_date: '2026-10-02',
    })

    // another interval is a first load of its series: the web's window for it
    page.push(CHART_TOPICS.command, { cmd: 'interval', code: '1h' })
    await waitFor(() => histories().some((h) => h.interval === '1h'))
    expect(histories().find((h) => h.interval === '1h')?.start_date).toBe('2026-06-04')
    expect(page.errors()).toEqual([])
  })

  // V-R11's first view. On OpenAlgo TV the 60-day first load opened fitted to all ~1,075 bars of
  // 15m. The phone's widget has no navigation default, so it opens at its own 8 px bar spacing
  // (widget.ts: defaultBarSpacing = timeScale.barSpacing ?? 8) on the latest bars and the 4-bar
  // pad: about 38 bars on a 360 dp phone, never the whole history. Pinned here, 60 days loaded.
  test('the chart opens on its latest bars at 8 px with a 4-bar pad, never fitted to the whole 60 days; zoom, a refresh and scroll-back keep the view, and a new interval opens on it again', async () => {
    // jsdom lays nothing out: the plot has a phone's width before the first bars come
    const { w, histories } = await openNifty15m({ width: 360 })
    const bars = () => w.dataController?.bars().length ?? 0
    const view = () => w.chart.getVisibleLogicalRange()
    const scale = w.chart.timeScale
    const n = bars()
    expect(n).toBeGreaterThan(1_000)
    /** The default view: the newest bar and the pad at the right edge, at 8 px a bar. */
    const expectDefault = (count: number) => {
      expect(scale.barSpacing).toBe(8)
      expect(scale.rightOffset).toBe(4)
      expect(view().to).toBeCloseTo(count - 1 + 4, 0)
      expect(view().to - view().from).toBeCloseTo(scale.width / 8, 0)
      // a phone's handful of bars, not the history
      expect(view().to - view().from).toBeLessThan(60)
    }
    expectDefault(n)

    // a pinch: the refresh after it keeps it
    await act(async () => w.chart.setVisibleLogicalRange({ from: n - 90, to: n + 3 }))
    await act(async () => void (await w.dataController?.refresh()))
    expect(view().from).toBeCloseTo(n - 90, 0)
    expect(view().to).toBeCloseTo(n + 3, 0)

    // a scroll to the oldest bars, and the older page it loads: the same bars stay in view
    await act(async () => w.chart.setVisibleLogicalRange({ from: -2, to: 58 }))
    await act(async () => void (await w.dataController?.loadMore()))
    const added = bars() - n
    expect(added).toBeGreaterThan(0)
    expect(view().from).toBeCloseTo(added - 2, 0)
    expect(view().to - view().from).toBeCloseTo(60, 0)

    // another interval is a new load: the default view again, on its own latest bars
    const asked = histories().length
    await act(async () => void (await w.setInterval('1h')))
    await waitFor(() => histories().length > asked && bars() > 0 && w.interval() === '1h')
    await act(() => new Promise((r) => setTimeout(r, 50)))
    expect(bars()).toBeGreaterThan(120)
    expectDefault(bars())
  })

  // The web's /trading saves its view with its layout: the visible bars as logical positions
  // (viewport), the bar spacing, and its navigation defaults, which OpenAlgo web 2.0.4.0 stores
  // as { defaultVisibleBars: 0 } with no defaultBarSpacing (demo.openalgo.in, 7 December 2026).
  // Restored on the phone over a forced instrument, they kept the desktop's bar positions and,
  // with no default spacing left (openalgo-charts chart-input.ts _patchNavigation), every reset
  // fitted the whole history at the minimum spacing: about 330 hairline candles on any interval.
  // A phone chart opens on its own latest bars at its own 8 px, whatever the saved view says.
  test("with chart sync, the web's saved view (bar positions, spacing, navigation defaults) never sets the phone's: it opens on its latest bars at 8 px, and so does a new interval", async () => {
    const state = fixtureState()
    const chart = state.chart as Record<string, JSONValue>
    state.interval = '15m'
    // no study: this test is about the view, and the fixture's OpenScript study needs its runtime
    chart.indicators = []
    chart.navigation = {
      defaultVisibleBars: 0,
      mousePan: 'both',
      panEnabled: true,
      zoomEnabled: true,
    }
    chart.viewport = { from: 3, to: 300 }
    chart.barSpacing = 1.2
    const store = new Map([[WIDGET_KEYS.state, JSON.stringify(state)]])
    const setup: ChartSetupInit = {
      ...fixtureSetup(),
      // a setup pane's flat settings can carry the same navigation default
      settings: { 'navigation.defaultVisibleBars': 0 },
      modules: { indicators: [], openscript: [] },
    }
    const { w, histories } = await openNifty15m({ width: 360, sync: { store, setup } })
    const bars = () => w.dataController?.bars().length ?? 0
    const view = () => w.chart.getVisibleLogicalRange()
    const scale = w.chart.timeScale
    const expectDefault = (count: number) => {
      expect(scale.barSpacing).toBe(8)
      expect(scale.rightOffset).toBe(4)
      expect(view().to).toBeCloseTo(count - 1 + 4, 0)
      expect(view().to - view().from).toBeLessThan(60)
    }
    expect(bars()).toBeGreaterThan(1_000)
    expectDefault(bars())
    // a reset (the widget's Reset view) is the same view
    await act(async () => w.chart.resetScale())
    expectDefault(bars())
    // another interval is a new load: the default view again
    const asked = histories().length
    await act(async () => void (await w.setInterval('1h')))
    await waitFor(() => histories().length > asked && bars() > 0 && w.interval() === '1h')
    await act(() => new Promise((r) => setTimeout(r, 50)))
    expectDefault(bars())
    // and the state the phone saves carries no view for the next chart to open on
    await waitFor(() => store.get(WIDGET_KEYS.state) !== JSON.stringify(state))
    const saved = JSON.parse(store.get(WIDGET_KEYS.state) as string)
    expect(saved.chart.navigation?.defaultBarSpacing).toBe(8)
  })

  // Without chart sync the widget reads its own saved state, and keeps its view when the saved
  // instrument and interval are the ones opening (openalgo-charts widget-persist.ts): bar positions
  // from an earlier day's series. The phone reads it without the view (phoneView.ts).
  test("without chart sync, the phone's own saved view of this instrument does not move the next open: it is on its latest bars at 8 px", async () => {
    // a whole state the widget restores (the fixture's), saved on this instrument and interval
    const saved = fixtureState()
    const chart = saved.chart as Record<string, JSONValue>
    Object.assign(saved, { symbol: 'NIFTY29DEC26FUT', exchange: 'NFO', interval: '15m' })
    chart.indicators = []
    chart.viewport = { from: 3, to: 300 }
    chart.barSpacing = 1.2
    chart.navigation = { defaultVisibleBars: 0, panEnabled: true, zoomEnabled: true }
    // (without phoneViewStorage the widget restores it whole: 1.02 px on bars 3 to 300)
    const { w } = await openNifty15m({ width: 360, saved })
    const n = w.dataController?.bars().length ?? 0
    const view = w.chart.getVisibleLogicalRange()
    expect(n).toBeGreaterThan(1_000)
    expect(w.chart.timeScale.barSpacing).toBe(8)
    expect(view.to).toBeCloseTo(n - 1 + 4, 0)
    expect(view.to - view.from).toBeLessThan(60)
  })

  /** A touch on `target` at client (x, y), as the trading tests send one (jsdom has no PointerEvent). */
  function touch(target: EventTarget, type: string, x: number, y: number, id = 1) {
    const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y })
    Object.defineProperty(e, 'pointerId', { value: id })
    Object.defineProperty(e, 'isPrimary', { value: true })
    Object.defineProperty(e, 'pointerType', { value: 'touch' })
    target.dispatchEvent(e)
  }
  const plotOf = (w: Widget) => w.root.querySelector<HTMLElement>('.oac-chart') as HTMLElement
  const cardOf = (w: Widget) => w.root.querySelector<HTMLElement>('[role="status"]') as HTMLElement
  const latestOf = (w: Widget) =>
    w.root.querySelector<HTMLButtonElement>(
      'button[aria-label="Go to the latest bars"]',
    ) as HTMLButtonElement

  // touchAids.ts: a tap on the price pane shows that bar's values, as a mouse's crosshair does on
  // OpenAlgo web; the same bar again lets it go; a drag is a pan and picks nothing.
  test('a tap picks the bar under it: a line marks it and a card gives its time, O, H, L, C and volume; a tap on it again lets it go; a drag picks nothing', async () => {
    const { w } = await openNifty15m({ width: 360 })
    const plot = plotOf(w)
    const card = cardOf(w)
    expect(card.style.display).toBe('none')
    const x = 150
    const index = Math.round(w.chart.timeScale.xToIndex(x))
    const time = w.chart.dataLayer.indexToTime(index) as number
    const bar = w.chart.primaryBars().find((b) => b.time === time)
    expect(bar).toBeDefined()

    await act(async () => {
      touch(plot, 'pointerdown', x, 200)
      touch(plot, 'pointerup', x, 202)
    })
    expect(card.style.display).toBe('block')
    const text = card.textContent ?? ''
    // 15m: the date and the time, then the bar's prices
    expect(text).toMatch(/^\d{2} [A-Z][a-z]{2},? \d{2}:\d{2}\n/)
    const fmt = new Intl.NumberFormat('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    })
    expect(text).toContain(`O ${fmt.format(bar?.open as number)}`)
    expect(text).toContain(`H ${fmt.format(bar?.high as number)}`)
    expect(text).toContain(`L ${fmt.format(bar?.low as number)}`)
    expect(text).toContain(`C ${fmt.format(bar?.close as number)}`)
    expect(text).toContain('Vol 100')

    // the same bar again: let go
    await act(async () => {
      touch(plot, 'pointerdown', x, 200)
      touch(plot, 'pointerup', x, 200)
    })
    expect(card.style.display).toBe('none')

    // a drag is the chart's pan: nothing is picked
    await act(async () => {
      touch(plot, 'pointerdown', x, 200)
      touch(plot, 'pointerup', x + 40, 200)
    })
    expect(card.style.display).toBe('none')

    // a pick goes with a new interval
    await act(async () => {
      touch(plot, 'pointerdown', x, 200)
      touch(plot, 'pointerup', x, 200)
    })
    expect(card.style.display).toBe('block')
    await act(async () => void (await w.setInterval('1h')))
    expect(card.style.display).toBe('none')
  })

  // touchAids.ts: back in time, a button brings the newest bar back at the zoom the trader chose.
  test('the latest button shows once the newest bar is off the right edge, and brings it back at the same zoom with the 4-bar pad', async () => {
    const { w } = await openNifty15m({ width: 360 })
    const button = latestOf(w)
    const n = w.chart.primaryBars().length
    // the default view is on the latest bars: no button
    expect(button.style.display).toBe('none')
    // a pan back in time, at a zoom of 50 bars
    await act(async () => w.chart.setVisibleLogicalRange({ from: n - 400, to: n - 350 }))
    expect(button.style.display).toBe('flex')
    await act(async () => button.click())
    const view = w.chart.getVisibleLogicalRange()
    expect(view.to).toBeCloseTo(n - 1 + 4, 0)
    expect(view.to - view.from).toBeCloseTo(50, 0)
    expect(button.style.display).toBe('none')
  })

  // Custom intervals (customIntervals.ts, timeframes.ts): as on OpenAlgo web's /trading, an interval
  // the server does not serve is built from one it does, in the exchange's session.
  test("a custom interval is added, shown at once and built from the server's 1m in 7-minute candles from 09:15; one the data cannot build is refused; a custom one goes", async () => {
    const { page, w, histories } = await openNifty15m({ width: 360 })
    const intervalsEvents = () =>
      page.sent.flatMap((m) =>
        m.kind === 'event' && m.name === 'intervals'
          ? [{ custom: m.custom, refused: m.refused }]
          : [],
      )
    expect(page.ready()?.info.custom).toEqual([])
    const asked = histories().length
    page.push(CHART_TOPICS.command, { cmd: 'addInterval', code: '7m' })
    await waitFor(() => intervalsEvents().length === 1 && w.interval() === '7m')
    expect(intervalsEvents()[0]).toEqual({ custom: ['7m'], refused: undefined })
    await waitFor(() => (w.dataController?.bars().length ?? 0) > 0 && histories().length > asked)
    // the server is asked for its 1m, never for a 7m it does not serve
    expect(
      histories()
        .slice(asked)
        .map((h) => h.interval),
    ).toContain('1m')
    expect(histories().map((h) => h.interval)).not.toContain('7m')
    const IST = 19_800
    const bars = w.dataController?.bars() ?? []
    // every candle starts 7 minutes apart from the session's 09:15 IST
    const minuteOfDay = (t: number) => ((((t + IST) % 86_400) + 86_400) % 86_400) / 60
    expect(bars.every((b) => (minuteOfDay(b.time) - (9 * 60 + 15)) % 7 === 0)).toBe(true)
    // the bar reports the new interval
    await waitFor(() =>
      page.sent.some(
        (m) => m.kind === 'event' && m.name === 'chartState' && m.state.interval === '7m',
      ),
    )

    // seconds need a seconds source: refused, nothing added
    page.push(CHART_TOPICS.command, { cmd: 'addInterval', code: '45s' })
    await waitFor(() => intervalsEvents().length === 2)
    expect(intervalsEvents()[1]).toEqual({ custom: ['7m'], refused: '45s' })

    // the one on screen stays; once another is shown, it goes
    page.push(CHART_TOPICS.command, { cmd: 'removeInterval', code: '7m' })
    await waitFor(() => intervalsEvents().length === 3)
    expect(intervalsEvents()[2]).toEqual({ custom: ['7m'], refused: '7m' })
    page.push(CHART_TOPICS.command, { cmd: 'interval', code: '15m' })
    await waitFor(() => w.interval() === '15m')
    page.push(CHART_TOPICS.command, { cmd: 'removeInterval', code: '7m' })
    await waitFor(() => intervalsEvents().length === 4)
    expect(intervalsEvents()[3]).toEqual({ custom: [], refused: undefined })
    expect(page.errors()).toEqual([])
  })

  // Bar replay (replay.ts): as OpenAlgo web's /trading, on the same engine. The chart's own data
  // stops while replay owns it and comes back on exit; a candle forms over the finer interval.
  test('bar replay: armed, a tap on a candle starts there with the data owner paused and 5m under 15m; step and seek move it; exit gives the chart its bars and its data back', async () => {
    const { page, w, histories } = await openNifty15m({ width: 360 })
    const states = () =>
      page.sent.flatMap((m) => (m.kind === 'event' && m.name === 'replay' ? [m.state] : []))
    const last = () => states().at(-1)
    const full = w.chart.primarySeries()?.getData().length ?? 0
    expect(full).toBeGreaterThan(1_000)
    // a tradeable instrument, so the long press would open the price menu
    page.push(CHART_TOPICS.meta, {
      exchange: 'NFO',
      symbol: 'NIFTY29DEC26FUT',
      tick: 0.05,
      lots: true,
      quoteOnly: false,
    })
    // a candle picked before replay goes when it starts
    await act(async () => {
      touch(plotOf(w), 'pointerdown', 120, 200)
      touch(plotOf(w), 'pointerup', 120, 200)
    })
    expect(cardOf(w).style.display).toBe('block')
    page.push(CHART_TOPICS.command, { cmd: 'replay', op: 'arm' })
    await waitFor(() => last()?.phase === 'picking')
    expect(cardOf(w).style.display).toBe('none')
    expect(last()).toMatchObject({ index: -1, total: full, playing: false, speed: 1 })

    // a tap on a candle: that candle is the last one shown, and no candle card opens
    const x = 150
    const picked = Math.round(w.chart.timeScale.xToIndex(x))
    const asked = histories().length
    await act(async () => {
      touch(plotOf(w), 'pointerdown', x, 200)
      touch(plotOf(w), 'pointerup', x, 200)
    })
    await waitFor(() => last()?.phase === 'active')
    expect(cardOf(w).style.display).toBe('none')
    // the starting tap is no long press: the price menu never opens, then or while replay runs
    const priceMenus = () =>
      page.sent.filter((m) => m.kind === 'intent' && m.intent.type === 'priceMenu').length
    await act(() => new Promise((r) => setTimeout(r, 700)))
    expect(priceMenus()).toBe(0)
    await act(async () => touch(plotOf(w), 'pointerdown', 200, 300))
    await act(() => new Promise((r) => setTimeout(r, 700)))
    await act(async () => touch(plotOf(w), 'pointerup', 200, 300))
    expect(priceMenus()).toBe(0)
    expect(last()).toMatchObject({ index: picked, total: full, playing: false })
    expect(w.chart.primarySeries()?.getData().length).toBe(picked + 1)
    // the finer candles, one rung down (REPLAY_SUB: 15m over 5m)
    expect(
      histories()
        .slice(asked)
        .map((h) => h.interval),
    ).toEqual(['5m'])
    // the mode marker is on
    const mark = [...plotOf(w).querySelectorAll('div')].find((d) => d.textContent === 'REPLAY')
    expect(mark?.style.display).toBe('flex')
    // the data owner is paused: a refresh lands nothing on the replay's chart
    expect(w.dataController?.getState().paused).toBe(true)

    // a step forms the next candle over its first 5m; a seek lands on a whole candle
    page.push(CHART_TOPICS.command, { cmd: 'replay', op: 'step' })
    await waitFor(() => (last()?.index ?? 0) === picked + 1)
    page.push(CHART_TOPICS.command, { cmd: 'replaySeek', index: picked + 10 })
    await waitFor(() => last()?.index === picked + 10)
    expect(w.chart.primarySeries()?.getData().length).toBe(picked + 11)
    page.push(CHART_TOPICS.command, { cmd: 'replaySpeed', speed: 30 })
    await waitFor(() => last()?.speed === 30)
    // played to its end, it says it has stopped (the engine's state, not the last frame's)
    page.push(CHART_TOPICS.command, { cmd: 'replaySeek', index: full - 2 })
    page.push(CHART_TOPICS.command, { cmd: 'replay', op: 'play' })
    await waitFor(() => last()?.index === full - 1 && last()?.playing === false, 8000)

    // exit: the whole series, the data owner on and asked once at once, no marker
    const before = histories().length
    page.push(CHART_TOPICS.command, { cmd: 'replay', op: 'exit' })
    await waitFor(() => last()?.phase === 'off')
    await waitFor(() => (w.chart.primarySeries()?.getData().length ?? 0) >= full)
    expect(w.dataController?.getState().paused).toBe(false)
    await waitFor(() => histories().length > before)
    expect(mark?.style.display).toBe('none')
    expect(page.errors()).toEqual([])
  }, 20_000)

  test('an empty history is ready with bars 0; a history 400 sends error with its message', async () => {
    const empty = await mountChart({ answer: (m) => (isHistory(m) ? ok([]) : undefined) })
    empty.push(CHART_TOPICS.init, INIT)
    await waitFor(empty.ready)
    expect(empty.ready()?.info.bars).toBe(0)
    await empty.unmount()

    const refused = await mountChart({
      answer: (m) =>
        isHistory(m)
          ? { status: 400, body: { status: 'error', message: 'Bad interval' } }
          : undefined,
    })
    refused.push(CHART_TOPICS.init, INIT)
    await waitFor(() => refused.errors().length > 0)
    // The library keeps only the status (openalgo-rest.ts:170, preflight conflict 24).
    expect(refused.errors()).toEqual(['openalgo-charts: history request failed (400)'])
    expect(refused.loadErrors()).toEqual(refused.errors())
    expect(refused.ready()).toBeUndefined()
  })

  test('after a failed load, the refocus redraw loads again', async () => {
    let fail = true
    const page = await mountChart({
      answer: (m) =>
        isHistory(m) && fail ? { status: 504, body: { status: 'error' } } : undefined,
    })
    page.push(CHART_TOPICS.init, INIT)
    await waitFor(() => page.errors().length > 0)
    const loads = () => page.sent.filter(isHistory).length
    const failed = loads()

    fail = false
    page.push(CHART_TOPICS.redraw, null)
    await waitFor(() => loads() > failed)
    await act(() => new Promise((r) => setTimeout(r, 50)))
    const recovered = loads()
    // A chart that is not in error is left alone.
    page.push(CHART_TOPICS.redraw, null)
    await act(() => new Promise((r) => setTimeout(r, 50)))
    expect(loads()).toBe(recovered)
  })

  test('a chart whose refresh failed refreshes again on the refocus redraw', async () => {
    const page = await mountChart()
    page.push(CHART_TOPICS.init, INIT)
    await waitFor(page.ready)
    // A tail refresh that timed out while hidden leaves the bars shown and the status 'stale'.
    const real = DataLoadingController.prototype.getState
    let stale = false
    jest.spyOn(DataLoadingController.prototype, 'getState').mockImplementation(function (
      this: DataLoadingController,
    ) {
      const state = real.call(this)
      return stale ? { ...state, status: 'stale' } : state
    })
    const refresh = jest.spyOn(DataLoadingController.prototype, 'refresh')
    stale = true
    page.push(CHART_TOPICS.redraw, null)
    stale = false
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  /**
   * Native's socket emulation, as much as the page's one socket needs: the open, the
   * authentication, the frames the page sends (kept here), and `frame` to send the page one.
   */
  function nativeSocket() {
    const frames: Record<string, unknown>[] = []
    let sid = -1
    const deliver = (m: object) =>
      setTimeout(() => inject(`window._domRefProxy.deliver(${JSON.stringify([m])})`), 0)
    const message = (f: object) =>
      deliver({ kind: 'socket', sid, event: 'message', data: JSON.stringify(f) })
    const answer: Answer = (m) => {
      if (m.kind !== 'socket') return undefined
      if (m.op === 'open') {
        sid = m.sid
        deliver({ kind: 'socket', sid, event: 'open' })
      } else if (m.op === 'send') {
        const f = JSON.parse(m.data) as Record<string, unknown>
        frames.push(f)
        if (f.action === 'authenticate') message({ type: 'auth', status: 'success' })
      }
      return ACCEPTED
    }
    return {
      answer,
      subscribes: () => frames.filter((f) => f.action === 'subscribe'),
      frame: message,
    }
  }

  /** The page up on `init`, its socket authenticated and subscribed, and nothing left to settle. */
  async function liveChart(init: ChartInit, answer?: Answer) {
    const socket = nativeSocket()
    const built = jest.spyOn(glue, 'attachTrading')
    const page = await mountChart({ answer: (m) => socket.answer(m) ?? answer?.(m) })
    page.push(CHART_TOPICS.init, init)
    await waitFor(page.ready)
    await waitFor(() => socket.subscribes().length > 0)
    await act(() => new Promise((r) => setTimeout(r, 50)))
    const w = built.mock.calls.at(-1)?.[0] as Widget
    return { page, socket, w, histories: () => page.sent.filter(isHistory).length }
  }
  const pause = () => act(() => new Promise((r) => setTimeout(r, 50)))

  // OpenAlgo web subscribes one stream per symbol: Depth 5 for a tradeable, LTP for an index
  // (terminal.ts:964, 6766-6774). The candles are built from it, on the page's one socket.
  test('the candles subscribe Depth 5 for a tradeable and LTP for an index, on one socket', async () => {
    const infy = await liveChart(INIT)
    const opens = infy.page.sent.filter((m) => m.kind === 'socket' && m.op === 'open')
    expect(opens).toEqual([
      { v: 1, kind: 'socket', sid: expect.any(Number), op: 'open', url: DOM_WS_URL },
    ])
    expect(infy.socket.subscribes()).toEqual([
      { action: 'subscribe', symbol: 'INFY', exchange: 'NSE', mode: 3, depth: 5, depth_level: 5 },
    ])
    await infy.page.unmount()

    const nifty = await liveChart({ ...INIT, inst: { exchange: 'NSE_INDEX', symbol: 'NIFTY' } })
    expect(nifty.socket.subscribes()).toEqual([
      { action: 'subscribe', symbol: 'NIFTY', exchange: 'NSE_INDEX', mode: 1 },
    ])
  })

  // The web's visibilitychange (terminal.ts:1581-1585) is native's chart.visible here, with the
  // document's: hidden, no poll or repair; shown again, one refresh. And native's feed live again
  // (FEED_OPEN) is the web's socket 'open' (terminal.ts:8113-8117): one refresh at once.
  test('chart.visible false then true refreshes once; the document cannot show it while native hides it; FEED_OPEN refreshes once', async () => {
    const { page, socket, histories } = await liveChart(INIT)
    const before = histories()
    page.push(CHART_TOPICS.visible, false)
    await pause()
    // the WebView says visible meanwhile: native's hidden stands
    document.dispatchEvent(new Event('visibilitychange'))
    await pause()
    expect(histories()).toBe(before)
    page.push(CHART_TOPICS.visible, true)
    await waitFor(() => histories() > before)
    await pause()
    expect(histories()).toBe(before + 1)

    socket.frame(FEED_OPEN)
    await waitFor(() => histories() > before + 1)
    await pause()
    expect(histories()).toBe(before + 2)
    expect(page.errors()).toEqual([])
  })

  // Only the data owner waits for native: the event itself reaches every listener, so the
  // widget's saves on hiding (its persistence and layouts flushes) run while native hides the
  // chart too, and its clock restarts when the document shows.
  test('with native hiding the chart, the document’s visibilitychange still reaches the page’s listeners', async () => {
    const { page, histories } = await liveChart(INIT)
    const before = histories()
    page.push(CHART_TOPICS.visible, false)
    await pause()
    let state: DocumentVisibilityState = 'hidden'
    const shown = jest.spyOn(document, 'visibilityState', 'get').mockImplementation(() => state)
    const hidden = jest
      .spyOn(document, 'hidden', 'get')
      .mockImplementation(() => state === 'hidden')
    const heard: string[] = []
    const listener = () => heard.push(document.visibilityState)
    document.addEventListener('visibilitychange', listener)
    try {
      document.dispatchEvent(new Event('visibilitychange'))
      state = 'visible'
      document.dispatchEvent(new Event('visibilitychange'))
      await pause()
      expect(heard).toEqual(['hidden', 'visible'])
      expect(histories()).toBe(before)
      page.push(CHART_TOPICS.visible, true)
      await waitFor(() => histories() > before)
      await pause()
      expect(histories()).toBe(before + 1)
    } finally {
      document.removeEventListener('visibilitychange', listener)
      shown.mockRestore()
      hidden.mockRestore()
    }
  })

  test('a repair that snaps a closed bar recomputes the studies on it', async () => {
    const last = Math.floor(Date.now() / 300_000) * 300 - 300
    let bump = 0
    const bars = (): JSONValue =>
      [2, 1, 0].map((k) => {
        const close = 101 + k + (k === 1 ? bump : 0)
        const t = last - 300 * k
        return { timestamp: t, open: 100 + k, high: close + 1, low: 99 + k, close, volume: 10 }
      })
    const { socket, w } = await liveChart(INIT, (m) => (isHistory(m) ? ok(bars()) : undefined))
    const sma = w.chart.addIndicator('sma', { length: 2 })
    const middle = () => sma.values().ma?.[1] ?? Number.NaN
    await waitFor(() => Number.isFinite(middle()))
    const before = middle()
    bump = 4
    socket.frame(FEED_OPEN)
    await waitFor(() => middle() !== before)
    expect(middle()).toBeCloseTo(before + 2)
  })

  test('a calendars push reaches the chart for its instrument', async () => {
    const applied = jest.spyOn(Chart.prototype, 'setSessionCalendar')
    const page = await mountChart()
    page.push(CHART_TOPICS.init, { ...INIT, inst: { exchange: 'NSE_INDEX', symbol: 'NIFTY' } })
    await waitFor(page.ready)
    const first = applied.mock.calls.at(-1)?.[0]
    expect(first?.sessionFrom(FRIDAY_1030)?.date).toBe('2026-11-27')

    page.push(CHART_TOPICS.calendars, { NSE: { ...NSE, exceptions: { '2026-11-27': [] } } })
    const last = applied.mock.calls.at(-1)?.[0]
    expect(applied.mock.calls.length).toBeGreaterThan(1)
    expect(last).toBe(first)
    expect(last?.sessionFrom(FRIDAY_1030)?.date).toBe('2026-11-30')
  })

  test('a calendars push that comes while the widget is being built is the one it opens with', async () => {
    const applied = jest.spyOn(Chart.prototype, 'setSessionCalendar')
    const page = await mountChart()
    page.push(CHART_TOPICS.init, INIT)
    // The page is still reading the saved state: there is no widget yet.
    page.push(CHART_TOPICS.calendars, { NSE: { ...NSE, exceptions: { '2026-11-27': [] } } })
    await waitFor(page.ready)
    expect(applied.mock.calls.at(-1)?.[0]?.sessionFrom(FRIDAY_1030)?.date).toBe('2026-11-30')
  })

  test('the trade pushes that come while the widget is being built reach its lines', async () => {
    const added = jest.spyOn(Chart.prototype, 'addPriceLine')
    const page = await mountChart()
    const meta: ChartMeta = {
      exchange: 'NSE',
      symbol: 'INFY',
      tick: 0.05,
      lotsize: 1,
      lots: false,
      quoteOnly: false,
      freezeQty: 0,
    }
    page.push(CHART_TOPICS.init, { ...INIT, meta, ltp: 1500 })
    // The page is still reading the saved state: there is no widget yet.
    page.push(CHART_TOPICS.orders, [
      { id: '7', side: 'BUY', type: 'LIMIT', qty: 1, price: 1490, trigger: null },
    ])
    await waitFor(page.ready)
    expect(added).toHaveBeenCalledWith(expect.objectContaining({ id: 'order:7', price: 1490 }))
    expect(page.errors()).toEqual([])
    await page.unmount()
  })

  test('a new scheme restyles the open chart', async () => {
    const applied = jest.spyOn(Chart.prototype, 'setSessionCalendar')
    const page = await mountChart({ scheme: 'dark' })
    page.push(CHART_TOPICS.init, INIT)
    await waitFor(page.ready)
    const chart = applied.mock.contexts[0] as Chart
    expect(chart.theme()).toMatchObject({
      background: tokens.dark.background,
      buy: '#5ea1ff',
    })
    await page.rerender('light')
    expect(chart.theme()).toMatchObject({
      background: tokens.light.background,
      sell: '#c14900',
    })
  })

  // The topbar's Theme button is off (design 4); a restored layout's theme still switches the
  // widget by name (widget-persist.ts), as that button did.
  test("the widget's own theme switch keeps the app's candle and BUY and SELL colours", async () => {
    const applied = jest.spyOn(Chart.prototype, 'setSessionCalendar')
    const built = jest.spyOn(glue, 'attachTrading')
    const page = await mountChart({ scheme: 'dark' })
    page.push(CHART_TOPICS.init, INIT)
    await waitFor(page.ready)
    const chart = applied.mock.contexts[0] as Chart
    const w = built.mock.calls[0]?.[0] as Widget
    expect(page.container.querySelector('.oac-topbar__theme')).toBeNull()
    for (const scheme of ['light', 'dark'] as const) {
      await act(async () => w.setTheme(scheme))
      expect(chart.theme()).toMatchObject({
        background: tokens[scheme].background,
        upColor: TRADE_PIN[scheme].profit,
        downColor: TRADE_PIN[scheme].loss,
        buy: TRADE_PIN[scheme].buy,
        sell: TRADE_PIN[scheme].sell,
      })
    }
    // The app's scheme still wins when it changes.
    await page.rerender('light')
    expect(chart.theme()).toMatchObject({
      background: tokens.light.background,
      upColor: '#007a34',
      buy: '#1957d2',
    })
    expect(page.errors()).toEqual([])
  })

  test('captures and exports say the page cannot save files', async () => {
    const urls = URL as { createObjectURL?: unknown }
    urls.createObjectURL = jest.fn()
    const applied = jest.spyOn(Chart.prototype, 'setSessionCalendar')
    const page = await mountChart()
    page.push(CHART_TOPICS.init, INIT)
    await waitFor(page.ready)
    // Blob downloads (SVG, CSV) see no object URLs; the PNG capture gets no image.
    expect(urls.createObjectURL).toBeUndefined()
    expect((applied.mock.contexts[0] as Chart).takeScreenshot()).toBeNull()
  })

  test('links go to native; errors and rejections in the page are reported', async () => {
    const page = await mountChart()
    const a = document.createElement('a')
    a.href = 'https://openalgo.in/discord'
    document.body.append(a)
    a.click()
    a.remove()
    expect(page.events().find((e) => e.name === 'link')).toMatchObject({
      url: 'https://openalgo.in/discord',
    })

    const rejection = Object.assign(new Event('unhandledrejection'), { reason: new Error('lost') })
    window.dispatchEvent(rejection)
    expect(page.errors()).toEqual(['lost'])
    // a page's own error is not a failed load
    expect(page.loadErrors()).toEqual([])
  })

  test("Chromium's ResizeObserver warning is dropped, and at most one page error a second goes", async () => {
    let now = 1_000_000
    jest.spyOn(Date, 'now').mockImplementation(() => now)
    const page = await mountChart()
    const raise = (message: string, error: unknown = null) =>
      window.dispatchEvent(new ErrorEvent('error', { message, error }))
    raise('ResizeObserver loop completed with undelivered notifications.')
    raise('ResizeObserver loop limit exceeded')
    expect(page.errors()).toEqual([])

    // a throw on every frame: one report a second
    for (let i = 0; i < 60; i++) {
      raise('Script error.', new Error(`frame ${i}`))
      now += 16
    }
    expect(page.errors()).toEqual(['frame 0'])
    now += 1_000
    raise('Script error.', new Error('later'))
    expect(page.errors()).toEqual(['frame 0', 'later'])
    expect(page.loadErrors()).toEqual([])
  })

  // Design 7.9.5: drawings and preferences live in native storage, so a new page (Reload, a
  // killed WebView, the next open) puts them back. The keys are the ones the 2.7.5 widget writes;
  // gateway/chartStorage.test.ts maps the same WIDGET_KEYS to native's drawings and prefs areas.
  test("a drawing and the interval are saved under the widget's keys and a new page puts them back, the drawing for that instrument only", async () => {
    const built = jest.spyOn(glue, 'attachTrading')
    const widgetOf = (n: number) => built.mock.calls[n]?.[0] as Widget
    /** Native's store: what the page set, by key. */
    const store = new Map<string, string>()
    const native: Answer = (m) => {
      if (m.kind !== 'storage') return undefined
      if (m.op === 'set') store.set(m.key, m.value)
      if (m.op === 'remove') store.delete(m.key)
      if (m.op === 'get') return { status: 200, body: store.get(m.key) ?? null }
      if (m.op === 'entries') {
        const rows = [...store].filter(([k]) => k.startsWith(m.prefix))
        return { status: 200, body: rows }
      }
      return { status: 204, body: null }
    }
    // the page's own journal is wiped with the WebView's data: only native's copy counts
    localStorage.clear()
    const first = await mountChart({ answer: native })
    first.push(CHART_TOPICS.init, INIT)
    await waitFor(first.ready)
    const at = Math.floor(Date.now() / 300_000) * 300 - 600
    const line = widgetOf(0).draw.add({
      tool: 'horizontal-line',
      points: [{ time: at, price: 101.5 }],
      style: { color: '#2962ff' },
      paneIndex: 0,
    })
    await act(async () => widgetOf(0).setInterval('15m'))
    const sets = () =>
      first.sent.flatMap((m) => (m.kind === 'storage' && m.op === 'set' ? [m] : []))
    const wrote = (key: string, part: string) =>
      sets().some((m) => m.key === key && m.value.includes(part))
    await waitFor(
      () => wrote(WIDGET_KEYS.drawings, line.id) && wrote(WIDGET_KEYS.state, '"interval":"15m"'),
    )
    // and no key the fixture does not name, but the rail's own, which the page folds at ready
    expect(new Set(sets().map((m) => m.key))).toEqual(
      new Set([WIDGET_KEYS.drawings, WIDGET_KEYS.state, 'oac-widget:chart:rail']),
    )
    await first.unmount()

    localStorage.clear()
    const again = await mountChart({ answer: native })
    again.push(CHART_TOPICS.init, INIT)
    await waitFor(again.ready)
    await waitFor(() => widgetOf(1).draw.drawings().length > 0)
    expect(widgetOf(1).draw.drawings()).toEqual([
      expect.objectContaining({ id: line.id, tool: 'horizontal-line' }),
    ])
    expect(widgetOf(1).interval()).toBe('15m')
    await again.unmount()

    // another instrument's chart opens without it
    localStorage.clear()
    const other = await mountChart({ answer: native })
    other.push(CHART_TOPICS.init, { ...INIT, inst: { exchange: 'NSE', symbol: 'TCS' } })
    await waitFor(other.ready)
    await act(() => new Promise((r) => setTimeout(r, 100)))
    expect(widgetOf(2).symbol()).toBe('TCS')
    expect(widgetOf(2).draw.drawings()).toEqual([])
  })

  // Draw (0.3.0 design 8.1): the floating bar shows and hides the widget's drawing rail through
  // its published restore, a state carrying only `rail`. The first test is the gate: had that
  // restore moved anything else on the chart, Draw would have stayed out of the bar.
  describe('Draw', () => {
    /** The rail's own key in native's store (STORAGE_PREFIX, the persist name, RAIL_PREFS_KEY). */
    const RAIL_KEY = 'oac-widget:chart:rail'
    /** The trader's pins and magnet, as the rail stores them. */
    const PINNED = { favorites: ['trend-line', 'horizontal-line'], magnet: 'weak', stay: false }

    /** A page over native's `store`, ready; `atReady` sees its widget as the page sends ready. */
    async function openStored(store: Map<string, string>, atReady?: (w: Widget) => void) {
      const built = jest.spyOn(glue, 'attachTrading')
      const widget = () => built.mock.calls.at(-1)?.[0] as Widget
      // the page's own journal is wiped with the WebView's data: only native's copy counts
      localStorage.clear()
      const page = await mountChart({
        answer: (m) => {
          if (m.kind === 'event' && m.name === 'ready') atReady?.(widget())
          return storageAnswer(store, m)
        },
      })
      page.push(CHART_TOPICS.init, INIT)
      await waitFor(page.ready)
      const command = async (c: JSONValue) => {
        page.push(CHART_TOPICS.command, c)
        await settleFor()
      }
      return { page, w: widget(), command }
    }
    const FIRST: ChartState = { interval: '5m', chartType: 'candlestick', drawing: false }
    const OUT: ChartState = { ...FIRST, drawing: true }
    /** A closed 5-minute bar's time, `back` bars before the last one. */
    const barTime = (back = 0) => Math.floor(Date.now() / 300_000) * 300 - 300 * (back + 1)

    test('a restore carrying only rail folds and unfolds the rail and leaves the symbol, interval, chart type, studies, drawings, view and the other rail prefs as they were (RF 1)', async () => {
      const store = new Map([[RAIL_KEY, JSON.stringify({ ...PINNED, last: {} })]])
      const { page, w } = await openStored(store)
      // the page opens with the rail folded: the gate starts from a rail that is out
      setRailFolded(w, false)
      expect(indicatorDefaults(getIndicator('rsi'))).toMatchObject({ length: 14 })
      w.chart.addIndicator('rsi', { length: 21 })
      w.draw.add({
        tool: 'trend-line',
        points: [
          { time: barTime(2), price: 100.5 },
          { time: barTime(0), price: 102.5 },
        ],
        style: { color: '#2962ff' },
        paneIndex: 0,
      })
      // jsdom lays nothing out: the plot gets a phone's width, so the view has somewhere to move
      w.chart.applySize(360, 600)
      const opened = w.getState().chart.viewport
      w.chart.setVisibleLogicalRange({ from: -6, to: 4 })
      await settleFor(300)

      const railOf = () => {
        const { collapsed: _c, ...rest } = w.getState().rail ?? {}
        return rest
      }
      const snapshot = () => ({
        symbol: w.symbol(),
        exchange: w.exchange(),
        interval: w.interval(),
        chartType: w.chartType(),
        studies: w.getState().chart.indicators,
        drawings: JSON.stringify(w.draw.drawings()),
        view: w.getState().chart.viewport,
        rail: railOf(),
        histories: page.sent.filter(isHistory).length,
      })
      const before = snapshot()
      // what the gate holds still is there to be moved: the study's setting, the line, the view,
      // the pins and the magnet
      expect(before).toMatchObject({
        symbol: 'INFY',
        exchange: 'NSE',
        interval: '5m',
        chartType: 'candlestick',
        studies: [
          expect.objectContaining({
            indicatorId: 'rsi',
            settings: expect.objectContaining({ length: 21 }),
          }),
        ],
        rail: expect.objectContaining(PINNED),
      })
      expect(before.view).not.toEqual(opened)
      expect(JSON.parse(before.drawings)).toEqual([
        expect.objectContaining({ tool: 'trend-line', paneIndex: 0 }),
      ])
      expect(before.histories).toBeGreaterThan(0)
      expect(w.history.canUndo()).toBe(true)
      expect(railFolded(w)).toBe(false)

      const layouts: unknown[] = []
      w.on('layout', (e) => layouts.push(e))

      const folded = setRailFolded(w, true)
      await settleFor(300)
      expect(folded).toMatchObject({ applied: true })
      expect(snapshot()).toEqual(before)
      expect([railFolded(w), w.getState().rail?.collapsed]).toEqual([true, true])
      // its pinned side effects: a loaded layout is a new document, and the widget says it restored
      expect(w.history.canUndo()).toBe(false)
      expect(layouts).toEqual([expect.objectContaining({ reason: 'restore' })])
      // already folded: nothing to do
      expect(setRailFolded(w, true)).toBeNull()

      const shown = setRailFolded(w, false)
      await settleFor(300)
      expect(shown).toMatchObject({ applied: true })
      expect(snapshot()).toEqual(before)
      expect(railFolded(w)).toBe(false)
      expect(w.getState().rail).not.toHaveProperty('collapsed')
      expect(w.history.canUndo()).toBe(false)
      expect(layouts).toEqual([
        expect.objectContaining({ reason: 'restore' }),
        expect.objectContaining({ reason: 'restore' }),
      ])
      expect(page.errors()).toEqual([])
    })

    test('every page opens with the rail folded, after its stored layout landed: its studies and drawings are there', async () => {
      const store = new Map<string, string>()
      // a first page leaves the rail out, an RSI and a line in native's store
      const first = await openStored(store)
      setRailFolded(first.w, false)
      first.w.chart.addIndicator('rsi', { length: 21 })
      const line = first.w.draw.add({
        tool: 'horizontal-line',
        points: [{ time: barTime(1), price: 101.5 }],
        style: { color: '#2962ff' },
        paneIndex: 0,
      })
      const stored = (key: string) => store.get(key) ?? ''
      await waitFor(
        () =>
          stored(WIDGET_KEYS.state).includes('"indicatorId":"rsi"') &&
          !stored(WIDGET_KEYS.state).includes('"collapsed"') &&
          stored(WIDGET_KEYS.drawings).includes(line.id),
      )
      await first.page.unmount()
      expect(JSON.parse(stored(RAIL_KEY))).not.toHaveProperty('collapsed')

      let atReady: { folded: boolean; studies: unknown; drawn: boolean } | null = null
      const again = await openStored(store, (w) => {
        const { indicators, drawings } = w.getState().chart
        atReady = {
          folded: railFolded(w),
          studies: indicators?.map((i) => i.indicatorId),
          drawn: JSON.stringify(drawings ?? null).includes(line.id),
        }
      })
      expect(atReady).toEqual({ folded: true, studies: ['rsi'], drawn: true })
      expect(again.w.getState().rail?.collapsed).toBe(true)
      expect(statesOf(again.page)).toEqual([FIRST])
      expect(again.page.errors()).toEqual([])
    })

    test('Draw unfolds and folds the rail; Draw off disarms the tool; each change is reported once', async () => {
      const { page, w, command } = await openStored(new Map())
      expect(statesOf(page)).toEqual([FIRST])
      await command({ cmd: 'drawing', on: true })
      expect(railFolded(w)).toBe(false)
      expect(statesOf(page)).toEqual([FIRST, OUT])
      // asked again: nothing to do and nothing to tell
      await command({ cmd: 'drawing', on: true })
      expect(statesOf(page)).toEqual([FIRST, OUT])

      w.draw.setTool('trend-line')
      await command({ cmd: 'drawing', on: false })
      expect(w.draw.activeTool()).toBeNull()
      expect(railFolded(w)).toBe(true)
      expect(statesOf(page)).toEqual([FIRST, OUT, FIRST])
      await command({ cmd: 'drawing', on: false })
      expect(statesOf(page)).toEqual([FIRST, OUT, FIRST])
      // nothing but storage went to native: no order, no request beyond the first history
      expect(page.sent.filter((m) => m.kind === 'request' && !isHistory(m))).toEqual([])
      expect(page.sent.filter(isHistory)).toHaveLength(1)
      expect(page.errors()).toEqual([])
    })

    // Ruling V-R10: undo matters more than putting the tools away by itself. Only Draw folds them.
    test('a drawing placed, with no tool armed or after the tool is put away, leaves the rail out and the state unchanged; undo works while the rail is out', async () => {
      const { page, w, command } = await openStored(new Map())
      await command({ cmd: 'drawing', on: true })
      const line = w.draw.add({
        tool: 'horizontal-line',
        points: [{ time: barTime(1), price: 101 }],
        style: {},
        paneIndex: 0,
      })
      await settleFor()
      expect(railFolded(w)).toBe(false)
      // a placement as the rail's tools make one: the tool armed, the drawing, the tool put away
      w.draw.setTool('trend-line')
      w.draw.add({
        tool: 'trend-line',
        points: [
          { time: barTime(2), price: 100 },
          { time: barTime(0), price: 102 },
        ],
        style: {},
        paneIndex: 0,
      })
      w.draw.setTool(null)
      await settleFor()
      expect(railFolded(w)).toBe(false)
      expect(statesOf(page)).toEqual([FIRST, OUT])

      // each drawing is a step to take back, one at a time, and the rail stays
      expect(w.history.canUndo()).toBe(true)
      expect(w.history.undo()).toBe(true)
      expect(w.draw.drawings().map((d) => d.id)).toEqual([line.id])
      expect(w.history.undo()).toBe(true)
      expect(w.draw.drawings()).toEqual([])
      expect(w.history.redo()).toBe(true)
      expect(w.draw.drawings().map((d) => d.id)).toEqual([line.id])
      await settleFor()
      expect(railFolded(w)).toBe(false)
      // Draw puts the tools away
      await command({ cmd: 'drawing', on: false })
      expect(railFolded(w)).toBe(true)
      expect(statesOf(page)).toEqual([FIRST, OUT, FIRST])
      expect(page.errors()).toEqual([])
    })

    test('undo, redo, paste and duplicate leave the rail as it was, out or folded', async () => {
      const { page, w, command } = await openStored(new Map())
      const adds: string[] = []
      w.chart.on('draw:add', (e) => adds.push(e.history === true ? 'history' : 'new'))
      for (const out of [true, false]) {
        await command({ cmd: 'drawing', on: out })
        adds.length = 0
        const line = w.draw.add({
          tool: 'horizontal-line',
          points: [{ time: barTime(1), price: out ? 100 : 101 }],
          style: {},
          paneIndex: 0,
        })
        w.draw.remove(line.id)
        // the removal undone, then the line itself, then put back: two adds from the history
        expect([w.history.undo(), w.history.undo(), w.history.redo()]).toEqual([true, true, true])
        expect(await w.draw.copy(line.id)).toBe(true)
        expect(await w.draw.paste()).toHaveLength(1)
        expect(w.draw.duplicate([line.id])).toHaveLength(1)
        await settleFor()
        expect([out, adds]).toEqual([out, ['new', 'history', 'history', 'new', 'new']])
        expect([out, railFolded(w)]).toEqual([out, !out])
      }
      expect(statesOf(page)).toEqual([FIRST, OUT, FIRST])
      expect(page.errors()).toEqual([])
    })

    test("the rail's own tab and collapse button are seen: the bar is told", async () => {
      const { page, w } = await openStored(new Map())
      const tab = page.container.querySelector<HTMLElement>('.oac-rail-tab')
      expect(tab?.hidden).toBe(false)
      tab?.click()
      await settleFor()
      expect(railFolded(w)).toBe(false)
      expect(statesOf(page)).toEqual([FIRST, OUT])
      page.container.querySelector<HTMLElement>('.oac-rail__collapse')?.click()
      await settleFor()
      expect(railFolded(w)).toBe(true)
      expect(statesOf(page)).toEqual([FIRST, OUT, FIRST])
      expect(page.errors()).toEqual([])
    })

    test('railFolded reads what getState says', async () => {
      const { page, w, command } = await openStored(new Map())
      const read = () => [railFolded(w), w.getState().rail?.collapsed === true]
      const click = async (cls: string) => {
        page.container.querySelector<HTMLElement>(cls)?.click()
        await settleFor()
      }
      const seen = [read()]
      for (const step of [
        () => command({ cmd: 'drawing', on: true }),
        () => command({ cmd: 'drawing', on: false }),
        () => command({ cmd: 'drawing', on: true }),
        // a drawing leaves the rail out (ruling V-R10)
        async () => {
          w.draw.add({
            tool: 'horizontal-line',
            points: [{ time: barTime(1), price: 101 }],
            style: {},
            paneIndex: 0,
          })
          await settleFor()
        },
        () => click('.oac-rail__collapse'),
        () => click('.oac-rail-tab'),
      ]) {
        await step()
        seen.push(read())
      }
      expect(seen).toEqual([
        [true, true],
        [false, false],
        [true, true],
        [false, false],
        [false, false],
        [true, true],
        [false, false],
      ])
    })
  })

  // Chart sync (design 11, 14.2): the round trip above, with the web's setup. Native's storage
  // holds what its reset wrote for the shared example; chart.init carries the setup prepareChart
  // builds. The page checks the state before the widget sees it, restores what this phone runs,
  // applies the web's settings once per epoch, reports what it left out, and writes nothing but
  // the widget's own keys and the settings marker.
  describe('with a chart sync setup', () => {
    const withSetup = (setup: ChartSetupInit): ChartInit => ({ ...INIT, setup })
    const toasts = () => document.querySelectorAll('.oac-toast').length
    const studiesOf = (w: Widget) => w.chart.getState().indicators?.map((i) => i.indicatorId)
    beforeEach(() => {
      serveRuntime()
      localStorage.clear()
    })

    function nativeWith(store: Map<string, string>, asked: DomToNative[] = []): Answer {
      return (m) => {
        if (m.kind === 'request' && m.path.startsWith('/native/')) asked.push(m)
        if (m.kind === 'request' && m.path === CHART_NATIVE_PATHS.instrument) {
          return ok({
            status: 'success',
            instrument: {
              hasVolume: true,
              exchange: 'NSE',
              timezone: 'Asia/Kolkata',
              tickSize: 0.05,
              lotSize: 1,
            },
          } as never)
        }
        return storageAnswer(store, m) ?? filesAnswer(m)
      }
    }
    const setsOf = (page: { sent: DomToNative[] }) =>
      page.sent.flatMap((m) => (m.kind === 'storage' && m.op === 'set' ? [m] : []))

    test("the fixture's setup opens with rsi, the OpenScript study, NSE:INFY's drawings and the web's settings, no toast", async () => {
      const built = jest.spyOn(glue, 'attachTrading')
      const store = fixtureStore()
      // the web's own favourites, unlike the widget's defaults (its intervals), with a custom one
      const timeframes = JSON.stringify({ version: 1, favorites: ['15m', 'D'], custom: ['2h'] })
      store.set(WIDGET_KEYS.timeframes, timeframes)
      const asked: DomToNative[] = []
      const page = await mountChart({ answer: nativeWith(store, asked) })
      page.push(CHART_TOPICS.init, withSetup(fixtureSetup()) as never)
      await waitFor(page.ready, 8000)
      const w = built.mock.calls[0]?.[0] as Widget
      // the tapped instrument, at the web pane's interval
      expect([w.symbol(), w.exchange(), w.interval()]).toEqual(['INFY', 'NSE', '5m'])
      expect(studiesOf(w)).toEqual(['rsi', 'openscript:rsi_div'])
      await waitFor(() => w.draw.drawings().length > 0)
      expect(w.draw.drawings().map((d) => d.id)).toEqual(['dshared', 'dshared-p1', 'd7'])
      // each with a tool the widget knows: one it does not is kept as data and never drawn
      expect(w.draw.drawings().map((d) => [d.id, d.tool, hasDrawingTool(d.tool)])).toEqual([
        ['dshared', 'horizontal-line', true],
        ['dshared-p1', 'horizontal-line', true],
        ['d7', 'trend-line', true],
      ])
      // the setup pane's flat settings (the web's grid), applied once this epoch
      expect(w.chart.gridOptions().vertLines).toBe(false)
      expect(toasts()).toBe(0)
      expect(page.ready()?.info).toEqual({
        bars: 3,
        indicators: 114,
        mobile: false,
        csp: true,
        chartTypes: chartTypeList(),
        // the web's interval favourites, from the reset's timeframes record
        favourites: ['15m', 'D'],
        // the web's custom 2h, which the resampler builds from the server's 1h (0.5.0)
        custom: ['2h'],
        // custom JavaScript is off on this platform: every study a custom module registered goes
        dropped: [
          { id: 'ema', reason: 'custom_js_off', file: 'my_ema.js' },
          { id: 'vwap_bands', reason: 'custom_js_off', file: 'vwap_bands.js' },
          { id: 'oi_feed', reason: 'custom_js_off', file: 'oi_feed.js' },
        ],
        customJs: 'off',
      })
      // the page asked native for the script by hash, and the facts of the instrument on screen
      expect(asked.map((m) => (m.kind === 'request' ? [m.path, m.query ?? null] : null))).toEqual([
        [`${CHART_NATIVE_PATHS.script}${fixtureSetup().modules.openscript[0]?.sha256}`, null],
        [CHART_NATIVE_PATHS.instrument, { symbol: 'INFY', exchange: 'NSE' }],
      ])
      // never a module: custom JavaScript is off
      expect(
        asked.some((m) => m.kind === 'request' && m.path.startsWith(CHART_NATIVE_PATHS.module)),
      ).toBe(false)
      // what it wrote: the widget's state and its rail (the phone's pins with the web pane's magnet
      // and stay, design 8.2), then the settings marker; no other key
      await waitFor(() => store.get(SETTINGS_EPOCH_KEY) === '1')
      expect(new Set(setsOf(page).map((m) => m.key))).toEqual(
        new Set([WIDGET_KEYS.state, 'oac-widget:chart:rail', SETTINGS_EPOCH_KEY]),
      )
      expect(JSON.parse(store.get('oac-widget:chart:rail') as string)).toMatchObject({
        magnet: 'weak',
        stay: false,
      })
      const saved = JSON.parse(store.get(WIDGET_KEYS.state) as string)
      expect(saved.chart.indicators.map((i: { indicatorId: string }) => i.indicatorId)).toEqual([
        'rsi',
        'openscript:rsi_div',
      ])
      // the reset's interval favourites are the widget's own key (WIDGET_KEYS.timeframes), which it
      // reads as the web wrote them (the widget keeps its TimeframePreferences to itself)
      expect(store.get(WIDGET_KEYS.timeframes)).toBe(timeframes)
      const prefs = (
        w as unknown as {
          _timeframePreferences: { favorites(): readonly string[]; custom(): readonly string[] }
        }
      )._timeframePreferences
      expect([prefs.favorites(), prefs.custom()]).toEqual([['15m', 'D'], ['2h']])
      expect(page.errors()).toEqual([])
    })

    // Ruling V-R10: the fold the page opens with is not the trader's change. Native counts no
    // write that comes before ready for its "Changes made here" hint (screen.test.tsx), so the
    // fold's save, and the setup restore's with it, go before ready, over a rail the setup leaves
    // out or one it keeps folded.
    test("the opening fold's save, the setup's with it, goes to native before ready: no write of the setup's keys comes after it", async () => {
      /** The keys native counts for the hint (useChartGateway's SETUP_KEY). */
      const SETUP_KEY = /^oac-widget:chart:(?:state$|drawings:)/
      const built = jest.spyOn(glue, 'attachTrading')
      for (const collapsed of [false, true]) {
        const store = fixtureStore()
        if (collapsed) {
          const state = JSON.parse(store.get(WIDGET_KEYS.state) as string)
          store.set(
            WIDGET_KEYS.state,
            JSON.stringify({ ...state, rail: { ...state.rail, collapsed } }),
          )
        }
        localStorage.clear()
        const page = await mountChart({ answer: nativeWith(store) })
        page.push(CHART_TOPICS.init, withSetup(fixtureSetup()) as never)
        await waitFor(page.ready, 8000)
        const w = built.mock.calls.at(-1)?.[0] as Widget
        await waitFor(() => store.get(SETTINGS_EPOCH_KEY) === '1')
        // past the widget's save debounce (250 ms), twice over
        await settleFor(600)
        const at = page.sent.findIndex((m) => m.kind === 'event' && m.name === 'ready')
        const setupWrites = page.sent.flatMap((m, i) =>
          m.kind === 'storage' && m.op === 'set' && SETUP_KEY.test(m.key) ? [{ i, m }] : [],
        )
        expect([collapsed, setupWrites.filter(({ i }) => i > at)]).toEqual([collapsed, []])
        // the last state written, before ready, is the setup's layout with the rail folded
        const last = setupWrites.filter(({ m }) => m.key === WIDGET_KEYS.state).at(-1)
        expect(JSON.parse(last?.m.value ?? 'null')).toMatchObject({
          rail: { collapsed: true },
          chart: {
            indicators: [
              expect.objectContaining({ indicatorId: 'rsi' }),
              expect.objectContaining({ indicatorId: 'openscript:rsi_div' }),
            ],
          },
        })
        expect(railFolded(w)).toBe(true)
        expect(statesOf(page)).toEqual([expect.objectContaining({ drawing: false })])
        expect(page.errors()).toEqual([])
        await page.unmount()
      }
    })

    test('a phone change lasts within the epoch; a newer epoch drops the journal, and a journaled drawing does not come back', async () => {
      const built = jest.spyOn(glue, 'attachTrading')
      const widgetOf = (n: number) => built.mock.calls[n]?.[0] as Widget
      const store = fixtureStore()
      const first = await mountChart({ answer: nativeWith(store) })
      first.push(CHART_TOPICS.init, withSetup(fixtureSetup({ epoch: 1 })) as never)
      await waitFor(first.ready, 8000)
      await waitFor(() => store.get(SETTINGS_EPOCH_KEY) === '1')
      // the trader's own changes: a line, and the grid's vertical lines back on
      const at = Math.floor(Date.now() / 300_000) * 300 - 600
      const line = widgetOf(0).draw.add({
        tool: 'horizontal-line',
        points: [{ time: at, price: 101.5 }],
        style: { color: '#2962ff' },
        paneIndex: 0,
      })
      await act(async () => widgetOf(0).chart.setGridOptions({ vertLines: true }))
      await act(async () => widgetOf(0).setInterval('15m'))
      await waitFor(() => (store.get(WIDGET_KEYS.drawings) ?? '').includes(line.id))
      await waitFor(() => (store.get(WIDGET_KEYS.state) ?? '').includes('"interval":"15m"'))
      // the rail key too, which drawing writes (its last tools), the phone's own (design 10)
      expect(new Set(setsOf(first).map((m) => m.key))).toEqual(
        new Set([
          WIDGET_KEYS.state,
          WIDGET_KEYS.drawings,
          'oac-widget:chart:rail',
          SETTINGS_EPOCH_KEY,
        ]),
      )
      await first.unmount()

      // the same epoch: the phone's changes stay, the settings are not applied over them
      const again = await mountChart({ answer: nativeWith(store) })
      again.push(CHART_TOPICS.init, withSetup(fixtureSetup({ epoch: 1 })) as never)
      await waitFor(again.ready, 8000)
      await waitFor(() =>
        widgetOf(1)
          .draw.drawings()
          .some((d) => d.id === line.id),
      )
      expect(widgetOf(1).interval()).toBe('15m')
      expect(widgetOf(1).chart.gridOptions().vertLines).toBe(true)
      expect(toasts()).toBe(0)
      await again.unmount()

      // a journaled phone drawing (a write that never landed), then native's reset to the web's
      // setup and a newer epoch: the journal goes before the storage is built
      const phone = {
        ...fixtureInfyDrawings(),
        drawings: [
          ...fixtureInfyDrawings().drawings,
          {
            id: 'phone-1',
            tool: 'horizontal-line',
            points: [{ time: at, price: 99 }],
            style: { color: '#000000' },
            paneIndex: 0,
          },
        ],
      }
      const journaled = JSON.stringify({
        version: 1,
        entries: { [WIDGET_KEYS.drawings]: JSON.stringify(phone) },
        was: { [WIDGET_KEYS.drawings]: [JSON.stringify(fixtureInfyDrawings())] },
      })
      const reset = fixtureStore()
      localStorage.setItem(WIDGET_KEYS.journal, journaled)
      const fresh = await mountChart({ answer: nativeWith(reset) })
      fresh.push(CHART_TOPICS.init, withSetup(fixtureSetup({ epoch: 2 })) as never)
      await waitFor(fresh.ready, 8000)
      expect(localStorage.getItem(WIDGET_KEYS.journal)).toBeNull()
      expect(localStorage.getItem('oa-chart:epoch')).toBe('2')
      await waitFor(() => widgetOf(2).draw.drawings().length > 0)
      expect(
        widgetOf(2)
          .draw.drawings()
          .map((d) => d.id),
      ).toEqual(['dshared', 'dshared-p1', 'd7'])
      expect(widgetOf(2).interval()).toBe('5m')
      // epoch 2's settings apply again
      expect(widgetOf(2).chart.gridOptions().vertLines).toBe(false)
      await fresh.unmount()

      // the same journal under the same epoch is the widget's to replay, as without a setup
      localStorage.setItem(WIDGET_KEYS.journal, journaled)
      const kept = await mountChart({ answer: nativeWith(fixtureStore()) })
      kept.push(CHART_TOPICS.init, withSetup(fixtureSetup({ epoch: 2 })) as never)
      await waitFor(kept.ready, 8000)
      await waitFor(() =>
        widgetOf(3)
          .draw.drawings()
          .some((d) => d.id === 'phone-1'),
      )
    })

    // The epoch lives in the profile's chartSync record, which sign-out, Clear data and a server
    // move delete (design 7.2, 7.4), so epochs restart at 1, and `oa-chart:epoch` is one key of the
    // WebView's storage for every profile: a lower epoch is a reset too.
    test('epochs that restart drop the journal too: a refused write never lands over the web', async () => {
      const built = jest.spyOn(glue, 'attachTrading')
      const at = Math.floor(Date.now() / 300_000) * 300 - 600
      // the page last saw epoch 7; a stale page's drawing that the epoch gate refused stayed in
      // the journal, for an instrument the web has none for (it was not there before)
      localStorage.setItem('oa-chart:epoch', '7')
      const phone = {
        version: 2,
        drawings: [
          {
            id: 'phone-1',
            tool: 'horizontal-line',
            points: [{ time: at, price: 99 }],
            style: { color: '#000000' },
            paneIndex: 0,
          },
        ],
      }
      localStorage.setItem(
        WIDGET_KEYS.journal,
        JSON.stringify({
          version: 1,
          entries: { [WIDGET_KEYS.drawings]: JSON.stringify(phone) },
          was: { [WIDGET_KEYS.drawings]: [null] },
        }),
      )
      const reset = fixtureStore()
      reset.delete(WIDGET_KEYS.drawings)
      const page = await mountChart({ answer: nativeWith(reset) })
      page.push(CHART_TOPICS.init, withSetup(fixtureSetup({ epoch: 1 })) as never)
      await waitFor(page.ready, 8000)
      await waitFor(() => reset.get(SETTINGS_EPOCH_KEY) === '1')
      const w = built.mock.calls[0]?.[0] as Widget
      expect(w.draw.drawings()).toEqual([])
      expect(reset.has(WIDGET_KEYS.drawings)).toBe(false)
      expect(localStorage.getItem(WIDGET_KEYS.journal)).toBeNull()
      expect(localStorage.getItem('oa-chart:epoch')).toBe('1')
      expect(toasts()).toBe(0)
      await page.unmount()
    })

    // The settings marker is a chartPrefs key (USER_CONTENT), so sign-out or Clear data that keeps
    // content, and a server move, keep it while the record's epochs restart at 1.
    test("epochs that restart apply the web's settings again: a marker above the epoch is an older record's", async () => {
      const built = jest.spyOn(glue, 'attachTrading')
      const store = fixtureStore()
      store.set(SETTINGS_EPOCH_KEY, '7')
      const page = await mountChart({ answer: nativeWith(store) })
      page.push(CHART_TOPICS.init, withSetup(fixtureSetup({ epoch: 1 })) as never)
      await waitFor(page.ready, 8000)
      await waitFor(() => store.get(SETTINGS_EPOCH_KEY) === '1')
      const w = built.mock.calls[0]?.[0] as Widget
      // the setup pane's flat settings (the web's grid)
      expect(w.chart.gridOptions().vertLines).toBe(false)
      expect(toasts()).toBe(0)
      await page.unmount()
    })

    test("with custom JavaScript on, the fixture's vwap_bands runs in its worker; ema and oi_feed are not run", async () => {
      const built = jest.spyOn(glue, 'attachTrading')
      fakeWorkers.reset()
      const store = fixtureStore()
      const asked: DomToNative[] = []
      const page = await mountChart({ answer: nativeWith(store, asked) })
      page.push(CHART_TOPICS.init, withSetup(fixtureSetup({ customJs: true })) as never)
      await waitFor(page.ready, 10_000)
      const w = built.mock.calls[0]?.[0] as Widget
      expect(studiesOf(w)).toEqual(['rsi', 'openscript:rsi_div', 'vwap_bands'])
      expect(page.ready()?.info).toMatchObject({
        customJs: 'ok',
        dropped: [
          // the server lists no my_ema.js: the web's custom ema is never computed as the built-in
          { id: 'ema', reason: 'module_not_loaded', file: 'my_ema.js' },
          // the server skipped oi_feed.js for a credential: no module for it here
          { id: 'oi_feed', reason: 'module_not_loaded', file: 'oi_feed.js' },
        ],
      })
      // its values are the worker's: the band over each bar's typical price
      const study = w.chart.indicators().find((i) => i.indicatorId === 'vwap_bands')
      await waitFor(() => study?.dataStatus()?.state === 'ready')
      expect(study?.values().upper).toHaveLength(3)
      // the module came from native by hash; two workers' worth of code ran in no page realm
      expect(
        asked.some(
          (m) =>
            m.kind === 'request' &&
            m.path === `${CHART_NATIVE_PATHS.module}${SYNC.modules.indicators[0]?.sha256}`,
        ),
      ).toBe(true)
      expect(fakeWorkers.all).toHaveLength(1)
      await page.unmount()
      // the page's workers go with it
      expect(fakeWorkers.all.every((x) => x.terminated)).toBe(true)
    })

    test('a setup the page cannot read is no setup: the page builds as without chart sync', async () => {
      const page = await mountChart({ answer: nativeWith(fixtureStore()) })
      page.push(CHART_TOPICS.init, { ...INIT, setup: { epoch: 'one' } } as never)
      await waitFor(page.ready, 8000)
      // no dropped and no customJs without a setup (the registry is this file's, so its count varies)
      expect(Object.keys(page.ready()?.info ?? {}).sort()).toEqual([
        'bars',
        'chartTypes',
        'csp',
        'custom',
        'favourites',
        'indicators',
        'mobile',
      ])
    })
  })

  test("a push that throws out of deliver, inside expo's injected script, is reported", async () => {
    const page = await mountChart()
    // jsdom would print the uncaught error; the page's own listener runs first.
    const quiet = (e: Event) => e.preventDefault()
    window.addEventListener('error', quiet)
    try {
      page.push(CHART_TOPICS.init, { inst: null })
    } finally {
      window.removeEventListener('error', quiet)
    }
    expect(page.errors()).toEqual(['openalgo-mobile: chart.init is not a ChartInit'])
  })
})
