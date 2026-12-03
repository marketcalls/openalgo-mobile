// The chart's native side against the stock-server mock on 2.0.3.7, signed in with a device:
// its calendar and interval reads, the two-route gateway, and the socket emulation over the
// app's own feed, joined to the DOM runtime (T4 client, bridged fetch and socket, the page's
// history feed, its one socket and its live candles) by an in-memory loop in place of the WebView.
import { type Bar, type DataFeed, DataLoadingController } from 'openalgo-charts'
import { createTickStore } from '~/core/realtime/tickStore'
import {
  DOM_ORIGIN,
  DOM_WS_URL,
  type DomReply,
  type DomToNative,
  type JSONValue,
  NATIVE_KEY,
} from '~/dom/bridge/protocol'
import { createChartFeeds } from '~/dom/chart/feeds'
import { attachLiveCandles } from '~/dom/chart/liveCandles'
import { createLiveSocket } from '~/dom/chart/liveSocket'
import { LOADING } from '~/dom/chart/widgetOptions'
import { createChartRoutes } from '~/dom/gateway/chartRoutes'
import { createRequestRouter } from '~/dom/gateway/requests'
import { createWsEmulation, type EmulationDeps } from '~/dom/gateway/wsEmulation'
import { createDomClient } from '~/dom/web/client'
import { createBridgedFetch } from '~/dom/web/fetch'
import { createBridgedSocketFactory } from '~/dom/web/socket'
import { inSession } from '~/market/chart/calendar'
import { chartIntervals } from '~/market/chart/intervals'
import { chartIntervalsQuery, sessionCalendarsQuery } from '~/market/chart/queries'
import { TimingsSchema } from '~/market/chart/schemas'
import {
  type App,
  type AppOptions,
  apiCalls,
  makeApp,
  PROFILE,
  sleep,
  until,
} from '../helpers/compatApp'
import { type MockServerProcess, startMockServerProcess } from '../helpers/mockServer'

const ACCEPTED: DomReply = { status: 202, body: null }
// Thursday 2026-11-26: a weekday the mock's holiday fixture leaves alone.
const DAY = '2026-11-26'
const IST = 19_800_000
const at = (hhmm: string) => Date.parse(`${DAY}T${hhmm}:00Z`) - IST
const BARS = { symbol: 'RELIANCE', exchange: 'NSE', interval: '5m' }

let mock: MockServerProcess | null = null
let app: App | null = null
const cleanups: (() => void)[] = []
afterEach(async () => {
  for (const c of cleanups.splice(0)) c()
  app?.dispose()
  app = null
  await mock?.stop()
  mock = null
})

// A Thursday 10:00 IST, so the app's own polling gate is open however late the suite runs.
const T0 = Date.UTC(2026, 10, 26, 4, 30)
const marketClock = () => {
  const start = Date.now()
  return () => T0 + (Date.now() - start)
}

async function start(env: Record<string, string> = {}, o: AppOptions = {}) {
  mock = await startMockServerProcess({ PROFILE, ...env })
  app = await makeApp(mock, o)
  return { mock, app }
}

/**
 * The page's runtime on the in-memory loop: its calls go to native's handlers, native's posts come
 * back. The emulation is the chart host's (useChartGateway): every tick, and FEED_OPEN.
 */
function page(a: App, o: Partial<EmulationDeps> = {}) {
  const emulation = createWsEmulation({
    realtime: a.realtime,
    store: a.store,
    polling: a.polling,
    orderEvents: a.orderEvents,
    feedMode: () => (a.realtime.status().state === 'polling' ? 'polling' : 'live'),
    whenPolling: 'relay',
    active: () => true,
    post: (m) => queueMicrotask(() => client.deliver([m])),
    everyTick: true,
    feedOpen: true,
    ...o,
  })
  const router = createRequestRouter(createChartRoutes(a.api))
  const bridge = async (m: JSONValue): Promise<JSONValue> => {
    const msg = m as DomToNative
    if (msg.kind === 'request') return (await router(msg, new AbortController().signal)) as never
    if (msg.kind === 'socket') {
      emulation.handle(msg)
      return ACCEPTED as never
    }
    return ACCEPTED as never
  }
  const client = createDomClient(bridge)
  const feeds = createChartFeeds(client)
  const socket = createLiveSocket(createBridgedSocketFactory(client))
  cleanups.push(() => {
    socket.close()
    emulation.closeAll()
  })
  return { client, emulation, feeds, socket }
}

describe(`chart on ${PROFILE}`, () => {
  test('opening costs at most 4 native calls, and none the second time that day', async () => {
    const { mock, app } = await start()
    const pid = app.profile.get().id
    const opening = async () => {
      await app.queryClient.fetchQuery(chartIntervalsQuery(app.api, pid))
      return app.queryClient.fetchQuery(sessionCalendarsQuery(app.api, pid, DAY))
    }
    const first = apiCalls((await mock.stats()).requests)
    const cal = await opening()
    expect(cal.source).toBe('server')
    const calls = Object.fromEntries(
      Object.entries(apiCalls((await mock.stats()).requests))
        .map(([k, v]) => [k, v - (first[k] ?? 0)] as const)
        .filter(([, v]) => v > 0),
    )
    // the instrument's own `symbol` call stays in the chart screen's budget test
    expect(calls.intervals).toBe(1)
    expect(calls['market/timings']).toBeLessThanOrEqual(1)
    expect(calls['market/holidays']).toBeLessThanOrEqual(2)
    // the app's own cold-start traffic may land in the window: count the chart's endpoints only
    const chart =
      (calls.intervals ?? 0) + (calls['market/timings'] ?? 0) + (calls['market/holidays'] ?? 0)
    expect(chart).toBeLessThanOrEqual(4)

    // the chart's own endpoints only: the app's other traffic is not under test here
    const chartCalls = async () => {
      const r = apiCalls((await mock.stats()).requests)
      return [r.intervals, r['market/timings'], r['market/holidays']]
    }
    const before = await chartCalls()
    await opening()
    expect(await chartCalls()).toEqual(before)
  })

  // Before 2.0.2.2 `intervals` listed the broker map's 60m alias, which the picker drops: from
  // 2.0.2.2 it is not listed, and history still refuses it.
  test('60m: not advertised, not offered, refused by history', async () => {
    const { mock, app } = await start()
    const { feeds } = page(app)
    const raw = await app.queryClient.fetchQuery(chartIntervalsQuery(app.api, app.profile.get().id))
    expect(raw.minutes?.includes('60m')).toBe(false)
    const offered = chartIntervals(raw, false)
    expect(offered).not.toContain('60m')
    expect(offered).toEqual(expect.arrayContaining(['5m', 'D']))
    const to = Math.floor(Date.now() / 1000)
    await expect(
      feeds.rest.getBars({ ...BARS, interval: '60m', from: to - 5 * 86_400, to }),
    ).rejects.toBeDefined()
    // the server refused it (400) rather than the app dropping it first
    expect((await mock.stats()).requests.history).toBe(1)
  })

  test('history through the gateway returns the mock bars; a placeorder path never reaches the server', async () => {
    const { mock, app } = await start()
    const { client, feeds } = page(app)
    const to = Math.floor(Date.now() / 1000)
    const bars = await feeds.rest.getBars({ ...BARS, from: to - 5 * 86_400, to })
    expect(bars.length).toBeGreaterThan(10)
    const times = bars.map((b) => b.time)
    expect(times).toEqual([...times].sort((x, y) => x - y))

    const res = await createBridgedFetch(client)(`${DOM_ORIGIN}/api/v1/placeorder`, {
      method: 'POST',
      body: JSON.stringify({ apikey: NATIVE_KEY, symbol: 'RELIANCE', exchange: 'NSE' }),
    })
    expect(res.status).toBe(403)
    const requests = (await mock.stats()).requests
    expect(requests.history).toBe(1)
    expect(requests.placeorder).toBeUndefined()
    expect(requests.placesmartorder).toBeUndefined()
  })

  test('the emulated socket gets Depth ticks over the real feed', async () => {
    const { app } = await start()
    const { socket } = page(app)
    const depths: unknown[] = []
    const stop = socket.subscribeDepth(BARS, (d) => depths.push(d), { depthLevel: 5 })
    cleanups.push(stop)
    await until(() => depths.length > 0, 5000, 'a Depth tick')
    expect(JSON.stringify(depths[0])).toContain('bids')
    expect(app.realtime.confirmedDepth('NSE', 'RELIANCE')).toBe(5)
  })

  test('ticks carry their market time: each frame holds its own, the trade time', async () => {
    const { app } = await start()
    const { client } = page(app)
    const socket = createBridgedSocketFactory(client)(DOM_WS_URL)
    const ltts: number[] = []
    socket.onmessage = (e) => {
      const m = JSON.parse(e.data as string) as { type?: string; data?: { timestamp?: number } }
      if (m.type === 'market_data' && m.data?.timestamp !== undefined) ltts.push(m.data.timestamp)
    }
    socket.onopen = () => {
      socket.send(JSON.stringify({ action: 'authenticate', api_key: NATIVE_KEY }))
      socket.send(
        JSON.stringify({
          action: 'subscribe',
          mode: 'Quote',
          symbols: [{ symbol: 'RELIANCE', exchange: 'NSE' }],
        }),
      )
    }
    cleanups.push(() => socket.close())
    await until(() => ltts.length > 0, 8000, 'a frame with its time')
    // epoch ms from the store, within the minute of the mock's own clock
    const ltt = ltts[0] ?? 0
    expect(ltt).toBeGreaterThan(1e12)
    expect(Math.abs(ltt - Date.now())).toBeLessThan(60_000)
  })

  test('polling relay: with WS off, frames come from multiquotes', async () => {
    const { mock, app } = await start(
      { WS_PORT: 'off' },
      {
        wsUrl: null,
        now: marketClock(),
      },
    )
    await until(() => app.realtime.status().state === 'polling', 5000, 'polling')
    // the session check is the screen's calendar; the test runs at any hour
    const { feeds, socket } = page(app, { feedMode: () => 'polling', isOpen: () => true })
    // the page's candles: no calendar, so they follow history's grid at any hour
    const controller = new DataLoadingController(feeds.feed, LOADING)
    const pushed = jest.spyOn(controller, 'pushBar')
    const candles = attachLiveCandles(controller, { socket, calendar: () => null })
    cleanups.push(() => {
      candles.dispose()
      controller.destroy()
    })
    const to = Math.floor(Date.now() / 1000)
    void controller.load({ ...BARS, from: to - 5 * 86_400, to })
    await until(() => pushed.mock.calls.length > 0, 8000, 'a bar from a polled quote')
    expect((await mock.stats()).requests.multiquotes).toBeGreaterThan(0)
    expect((await mock.stats()).wsConnections).toBe(0)
  })

  test("a UTC server's timings are corrected to 09:15–15:30 IST", async () => {
    const { mock, app } = await start()
    await mock.control({ timingsSkewMs: IST })
    // the skew is on the wire: the raw row opens 5.5 h late, so the correction has work to do
    const raw = await app.api.call('market/timings', { date: DAY }, TimingsSchema)
    expect(raw.find((r) => r.exchange === 'NSE')?.start_time).toBe(at('09:15') + IST)
    const cal = await app.queryClient.fetchQuery(
      sessionCalendarsQuery(app.api, app.profile.get().id, DAY),
    )
    // 'defaults' is also 09:15-15:30: only the server source proves the correction was applied
    expect(cal.source).toBe('server')
    const nse = cal.calendars.NSE
    expect(nse?.sessions[0]).toMatch(/^0915-1530/)
    if (!nse) return
    expect(inSession(nse, at('09:14'))).toBe(false)
    expect(inSession(nse, at('09:15'))).toBe(true)
    expect(inSession(nse, at('15:29'))).toBe(true)
    expect(inSession(nse, at('15:30'))).toBe(false)
  })
})

test('a 1012 close is handled natively and the DOM socket keeps getting ticks', async () => {
  const { mock, app } = await start()
  const { client } = page(app)
  const socket = createBridgedSocketFactory(client)(DOM_WS_URL)
  let frames = 0
  let closed = false
  socket.onclose = () => {
    closed = true
  }
  socket.onmessage = (e) => {
    if ((JSON.parse(e.data as string) as { type?: string }).type === 'market_data') frames++
  }
  socket.onopen = () => {
    socket.send(JSON.stringify({ action: 'authenticate', api_key: NATIVE_KEY }))
    socket.send(
      JSON.stringify({
        action: 'subscribe',
        mode: 'Quote',
        symbols: [{ symbol: 'RELIANCE', exchange: 'NSE' }],
      }),
    )
  }
  await until(() => frames > 0, 5000, 'a first tick')

  await mock.control({ closeSockets: 1012 })
  await until(() => app.realtime.status().lastCloseCode === 1012, 5000, 'the 1012 close')
  await until(() => app.realtime.status().state === 'live', 8000, 'the feed live again')
  const seen = frames
  await until(() => frames > seen, 5000, 'a tick after the reconnect')
  expect(closed).toBe(false)
  expect(socket.readyState).toBe(1)
  expect((await mock.stats()).wsConnections).toBeGreaterThanOrEqual(2)
  socket.close()
  await sleep(0)
})

/**
 * The page's socket and candles against the chart host's emulation, over the app's tick store
 * alone; history is one bar at `seedAt` (UTC seconds), the last minute by default.
 */
function memoryFeed(seedAt = Math.floor(Date.now() / 60_000) * 60 - 60) {
  const store = createTickStore((flush) => void setTimeout(flush, 16))
  const acquired: string[] = []
  const post = (m: Parameters<EmulationDeps['post']>[0]) =>
    queueMicrotask(() => client.deliver([m]))
  const emulation = createWsEmulation({
    realtime: {
      acquire: (r) => {
        acquired.push(`${r.exchange}:${r.symbol}:${r.mode}`)
        return () => {}
      },
      status: () => ({
        state: 'live',
        lastCloseCode: null,
        failures: 0,
        everLive: true,
        broker: 'zerodha',
      }),
      onStatus: () => () => {},
    },
    store,
    polling: { register: () => () => {} },
    orderEvents: { subscribe: () => () => {} },
    feedMode: () => 'live',
    whenPolling: 'relay',
    active: () => true,
    post,
    everyTick: true,
    feedOpen: true,
  })
  const client = createDomClient(async (m) => {
    const msg = m as DomToNative
    if (msg.kind === 'socket') emulation.handle(msg)
    return ACCEPTED as never
  })
  const seed: Bar = { time: seedAt, open: 1490, high: 1495, low: 1488, close: 1492, volume: 10 }
  const history: DataFeed = { getBars: async () => [seed] }
  const socket = createLiveSocket(createBridgedSocketFactory(client))
  const controller = new DataLoadingController(history, LOADING)
  const bars: Bar[] = []
  controller.subscribe((s) => {
    const tail = s.bars.at(-1)
    if (s.reason === 'live' && tail) bars.push(tail)
  })
  const candles = attachLiveCandles(controller, { socket, calendar: () => null })
  void controller.load({ ...INFY, from: seedAt - 86_400, to: seedAt + 60 })
  // reset clears the store's eviction timers, which would hold the process for a minute
  cleanups.push(() => {
    candles.dispose()
    controller.destroy()
    socket.close()
    emulation.closeAll()
    store.reset()
  })
  return { store, acquired, socket, bars }
}
const INFY = { symbol: 'INFY', exchange: 'NSE', interval: '1m' }

test("the page's candles get live bars through the bridged socket, on Depth for a tradeable", async () => {
  const { store, acquired, bars } = memoryFeed()
  await until(() => acquired.includes('NSE:INFY:3'), 3000, 'the subscription')
  // a tick after the subscribe, as the app's feed would put it
  store.put('NSE:INFY', { ltp: 1500 }, 'ws')
  await until(() => bars.some((b) => b.close === 1500), 3000, 'a bar closing at 1500')
})

test("the candles and the glue's book share one Depth subscription; every tick reaches the builder once", async () => {
  const { store, acquired, socket, bars } = memoryFeed()
  const depths: unknown[] = []
  cleanups.push(socket.subscribeDepth(INFY, (d) => depths.push(d), { depthLevel: 5 }))
  await until(() => acquired.includes('NSE:INFY:3'), 3000, 'the Depth hold')
  await sleep(60)
  expect(acquired).toEqual(['NSE:INFY:3'])
  const book = {
    buy: [{ price: 1499.95, quantity: 10, orders: 1 }],
    sell: [{ price: 1500.05, quantity: 12, orders: 2 }],
    levels: 1,
  }
  // Prices 1501..1503 in one flush: three frames, each a bar update, in order.
  store.put('NSE:INFY', { ltp: 1501 }, 'ws')
  store.put('NSE:INFY', { ltp: 1502, depth: book }, 'ws')
  store.put('NSE:INFY', { ltp: 1503, depth: book }, 'ws')
  await until(() => bars.some((b) => b.close === 1503) && depths.length >= 3, 3000, 'tick 1503')
  await sleep(60)
  expect(bars.map((b) => b.close)).toEqual([1501, 1502, 1503])
  expect(depths).toHaveLength(3)
})

test("a tick's market time is the bar's: the frame's timestamp is the one the candles build on", async () => {
  // history ends 10:25 IST; the tick traded at 10:31:30 IST, a minute that is not this one
  const { store, acquired, bars } = memoryFeed(Date.parse('2026-11-26T04:55:00Z') / 1000)
  await until(() => acquired.includes('NSE:INFY:3'), 3000, 'the subscription')
  const tickTime = Date.parse('2026-11-26T05:01:30Z')
  store.put('NSE:INFY', { ltp: 1520, tickTime }, 'ws')
  await until(() => bars.some((b) => b.close === 1520), 3000, 'a bar at 1520')
  const bar = bars.find((b) => b.close === 1520)
  expect(bar?.time).toBe(Math.floor(tickTime / 60_000) * 60)
})
