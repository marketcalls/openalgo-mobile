// The chart page (design 7.9, 17.4). The "dom" project runs this in jsdom, built for web, so the
// 'use dom' body is the page's own code (preflight conflict 2); testCanvas.ts stands in for the
// canvas the WebView has.
import {
  BarCache,
  Chart,
  DataLoadingController,
  darkTheme,
  indicatorDefaults,
  lightTheme,
  registeredChartTypes,
  registeredIndicators,
  registeredSeriesTransforms,
  SessionCalendar,
} from 'openalgo-charts'
import { hasDrawingTool } from 'openalgo-charts/draw'
import {
  type AsyncStorageLike,
  chartTypeChoices,
  chartTypeLabel,
  createWidget,
  DEFAULT_RANGES,
  type Widget,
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
  type JSONValue,
  NATIVE_KEY,
} from '~/dom/bridge/protocol'
import { createDomClient } from '~/dom/web/client'
import { tokens } from '~/ui/tokens'
import { WIDGET_KEYS } from '../../../test/fixtures/chartKeys'
import ChartDom from './ChartDom'
import { sessionCalendarOf } from './calendars'
import { chartTypeList, savedFavourites } from './commands'
import { createChartFeeds } from './feeds'
import { ensureInterval, pickInterval, widgetIntervals } from './intervals'
import { DOM_BUNDLE } from './marker'
import { SETTINGS_EPOCH_KEY } from './setup'
import { stubCanvas } from './testCanvas'
import {
  fakeWorkers,
  filesAnswer,
  fixtureInfyDrawings,
  fixtureSetup,
  fixtureStore,
  SYNC,
  serveRuntime,
  storageAnswer,
  workerDeps,
} from './testSync'
import { chartTheme, keepAppPalette } from './theme'
import * as glue from './trading/glue'
import { LOADING, savedInterval, widgetOptions } from './widgetOptions'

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

  test('BUY is green and SELL red in both schemes', () => {
    for (const scheme of ['dark', 'light'] as const) {
      const theme = chartTheme(scheme)
      const base = scheme === 'dark' ? darkTheme : lightTheme
      const trade = tokens.trade[scheme]
      expect(theme).toMatchObject({
        buy: '#00a63e',
        upColor: '#00a63e',
        wickUpColor: '#00a63e',
        lastPriceUp: '#00a63e',
        sell: '#e7000b',
        downColor: '#e7000b',
        wickDownColor: '#e7000b',
        lastPriceDown: '#e7000b',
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
    expect(tokens.trade.dark.buy).toBe('#00a63e')
    expect(tokens.trade.light.sell).toBe('#e7000b')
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

  test("the widget's own Theme control keeps BUY green and SELL red", async () => {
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
          upColor: '#00a63e',
          downColor: '#e7000b',
          wickUpColor: '#00a63e',
          wickDownColor: '#e7000b',
          buy: '#00a63e',
          sell: '#e7000b',
          background: tokens[name].background,
        })
        // The library's palette once, then the app's, which is not applied again.
        const lib = name === 'dark' ? darkTheme : lightTheme
        expect(seen).toEqual([lib.upColor, '#00a63e'])
      }
      // A palette chartTheme built stays as it is: one event, no second setTheme.
      seen.length = 0
      w.setTheme(chartTheme('light'))
      await tick()
      expect(seen).toEqual(['#00a63e'])
      // The app's own palette set in the same task, after the tap, is the one that stays.
      w.setTheme('light')
      w.setTheme(chartTheme('dark'))
      await tick()
      expect(w.chart.theme()).toMatchObject({
        background: tokens.dark.background,
        upColor: '#00a63e',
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
    const { sent, live, cached } = bridged()
    const bars = await cached.getBars({ symbol: 'NIFTY26DECFUT', exchange: 'NFO', ...window5m })
    // The feed's socket is native's emulation, never a network socket.
    expect(sent.filter((m) => m.kind === 'socket')).toEqual([
      { v: 1, kind: 'socket', sid: expect.any(Number), op: 'open', url: DOM_WS_URL },
    ])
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

    // The widget's feed is the warm-load cache over the live feed, which keeps its socket.
    expect(cached).toBeInstanceOf(BarCache)
    expect(cached.source).toBe(live)
    expect(typeof cached.subscribeBars).toBe('function')

    await cached.searchSymbols?.({ query: 'INF' })
    expect(requests().at(-1)).toMatchObject({
      kind: 'request',
      path: '/api/v1/search',
      body: { apikey: NATIVE_KEY, query: 'INF' },
    })
    live.close()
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
    })
    const history = page.sent.find(isHistory)
    expect(history).toMatchObject({
      body: { apikey: NATIVE_KEY, symbol: 'INFY', exchange: 'NSE', interval: '15m' },
    })
    expect(page.errors()).toEqual([])
  })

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

  test('the trade pushes that come while the widget is being built reach its lines and panel', async () => {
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
    const buy = page.container.querySelector<HTMLElement>('.oac-chart #chart-buy')
    expect(buy?.textContent).toBe('BUY1,500.00')
    // BUY on the left (ledger 44/46): the row is BUY, lots, SELL, and no rule on the page (the
    // widget's or the chart's own <style>) reorders it, so it is drawn as it is read
    const row = buy?.parentElement as HTMLElement
    expect([...row.children].map((e) => e.id)).toEqual(['chart-buy', 'chart-lots', 'chart-sell'])
    const flat = (list: CSSRuleList): CSSRule[] =>
      [...list].flatMap((r) => ('cssRules' in r ? flat((r as CSSGroupingRule).cssRules) : [r]))
    const rules = [...document.styleSheets].flatMap((s) => flat(s.cssRules))
    expect(rules.some((r) => r.cssText.includes('.oac-topbar__alerts'))).toBe(true)
    const matches = (el: Element, selector: string) => {
      try {
        return el.matches(selector)
      } catch {
        return false
      }
    }
    const reorders = rules.filter((r): r is CSSStyleRule => {
      if (!(r instanceof CSSStyleRule)) return false
      const v = (p: string) => r.style.getPropertyValue(p)
      const moves =
        v('order') !== '' ||
        /reverse/.test(`${v('flex-direction')} ${v('flex-flow')}`) ||
        v('direction') === 'rtl'
      return moves && [row, ...row.children].some((el) => matches(el, r.selectorText))
    })
    expect(reorders.map((r) => r.selectorText)).toEqual([])
    buy?.click()
    expect(page.sent).toContainEqual({
      v: 1,
      kind: 'intent',
      intent: { type: 'trade', inst: INIT.inst, side: 'BUY', lots: 1 },
    })
    expect(page.errors()).toEqual([])
    await page.unmount()
    expect(page.container.querySelector('#chart-buy')).toBeNull()
  })

  test('a new scheme restyles the open chart', async () => {
    const applied = jest.spyOn(Chart.prototype, 'setSessionCalendar')
    const page = await mountChart({ scheme: 'dark' })
    page.push(CHART_TOPICS.init, INIT)
    await waitFor(page.ready)
    const chart = applied.mock.contexts[0] as Chart
    expect(chart.theme()).toMatchObject({ background: tokens.dark.background, buy: '#00a63e' })
    await page.rerender('light')
    expect(chart.theme()).toMatchObject({ background: tokens.light.background, sell: '#e7000b' })
  })

  // The topbar's Theme button is off (design 4); a restored layout's theme still switches the
  // widget by name (widget-persist.ts), as that button did.
  test("the widget's own theme switch keeps the app's BUY and SELL colours", async () => {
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
        upColor: '#00a63e',
        downColor: '#e7000b',
        buy: '#00a63e',
        sell: '#e7000b',
      })
    }
    // The app's scheme still wins when it changes.
    await page.rerender('light')
    expect(chart.theme()).toMatchObject({ background: tokens.light.background, upColor: '#00a63e' })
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
    // and no key the fixture does not name
    expect(new Set(sets().map((m) => m.key))).toEqual(
      new Set([WIDGET_KEYS.drawings, WIDGET_KEYS.state]),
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
