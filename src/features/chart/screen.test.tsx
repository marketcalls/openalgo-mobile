import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react-native'
import type { ReactElement } from 'react'
import { Alert, type AlertButton, BackHandler, Linking, StyleSheet } from 'react-native'
import { SafeAreaInsetsContext } from 'react-native-safe-area-context'
import type { Capabilities } from '~/core/capabilities/gates'
import { ChartSyncContext } from '~/core/chartsync/contract'
import { PREFS_DEFAULTS, usePrefs } from '~/core/config/prefs'
import { createProfileRepo, type ServerProfile } from '~/core/config/profile'
import { qk } from '~/core/query/keys'
import { quoteKey } from '~/core/realtime/protocol'
import type { SubRequest } from '~/core/realtime/subscriptions'
import { LiveContext } from '~/core/realtime/useLive'
import { TickStoreContext } from '~/core/realtime/useQuote'
import { useConnection } from '~/core/services/connection'
import {
  type AppDeps,
  createServices,
  disposeServices,
  type Services,
  ServicesProvider,
} from '~/core/services/services'
import type { DomHostProps } from '~/dom/bridge/DomHost'
import {
  CHART_TOPICS,
  type ChartDomProps,
  type ChartInit,
  type ChartIntent,
  type ChartReady,
  type ChartReplayState,
  DOM_WS_URL,
  type DomEvent,
  type DomReply,
  type DomSocketMsg,
  type Inst,
  type JSONValue,
  type NativeToDom,
} from '~/dom/bridge/protocol'
import { DEFAULT_CALENDARS, DEFAULT_TIMINGS, IST_OFFSET_MS } from '~/market/chart/calendar'
import { FALLBACK_INTERVALS } from '~/market/chart/intervals'
import { deliverSymbolPick, PICK_TOKEN } from '~/market/chart/symbolPick'
import type { InstrumentMeta } from '~/market/instruments/meta'
import { searchHref, ticketHref } from '~/market/links'
import { liveSurpriseText } from '~/market/orders/submit'
import { TradingProvider } from '~/market/trading'
import { ToastHost } from '~/ui/Toast'
import { tokens } from '~/ui/v3-tokens'
import funds from '../../../test/fixtures/openalgo-docs/funds.json'
import { expectLog, keepExpectedLogs } from '../../../test/helpers/consoleLogs'
import { type FakeChartSync, fakeChartSync, fakeSetup } from '../../../test/helpers/fakeChartSync'
import { type Route, type ScriptedReply, scriptedFetch } from '../../../test/helpers/fakeFetch'
import { AUTH_OK, fakeSockets, PONG } from '../../../test/helpers/fakeSocket'
import { memoryKV } from '../../../test/helpers/memoryKV'
import { bearerOf, signedIn } from '../../../test/helpers/signedIn'
import ChartRoute from '../../app/(app)/chart/[key]'
import { SYMBOL_HINT } from './components/ChartBar'
import { WRONG_SYMBOL } from './hooks/useChartIntents'
import { HINT_MS, SETUP_COPY } from './hooks/useChartSetupNote'
import { ONE_TAP_BUSY } from './hooks/useOneTap'
import {
  CHART_READY_TIMEOUT_MS,
  ChartScreen,
  chartScreenLook,
  GONE_COPY,
  LINKS_OFF_COPY,
  POLLING_NOTE,
  TIMEOUT_COPY,
} from './screens/ChartScreen'

const mockRouter = {
  back: jest.fn(),
  push: jest.fn(),
  replace: jest.fn(),
  dismissTo: jest.fn(),
  setParams: jest.fn(),
}
let mockParams: Record<string, string> = {}
/** Whether the chart is the screen in front; a ticket or a sheet over it takes the focus. */
const mockFocus = { on: true, subs: new Set<() => void>() }
/** The stack the chart is on: by default it is the only screen. */
const mockStack: { routes: { name: string; params?: object }[] } = { routes: [] }
jest.mock('expo-router', () => {
  const { useEffect, useSyncExternalStore } = require('react')
  const useIsFocused = (): boolean =>
    useSyncExternalStore(
      (fn: () => void) => {
        mockFocus.subs.add(fn)
        return () => mockFocus.subs.delete(fn)
      },
      () => mockFocus.on,
    )
  return {
    useRouter: () => mockRouter,
    useLocalSearchParams: () => mockParams,
    useNavigation: () => ({
      getState: () => ({ index: mockStack.routes.length - 1, routes: mockStack.routes }),
    }),
    useIsFocused,
    // as React Navigation runs it: at each focus, cleaned up at the blur
    useFocusEffect: (effect: () => undefined | (() => void)) => {
      const on = useIsFocused()
      useEffect(() => (on ? effect() : undefined), [on, effect])
    },
  }
})
// Focused and in the foreground: the test's focus (jest's AppState is never 'active').
jest.mock('~/core/realtime/useScreenActive', () => ({
  useScreenActive: () => require('expo-router').useIsFocused(),
}))
jest.mock('expo-local-authentication', () => ({
  SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
  authenticateAsync: jest.fn(),
  getEnrolledLevelAsync: jest.fn(),
}))

/**
 * A DOM host that records what the screen gives it, as the real one would see it: each mount
 * (a new `key`) is a new page with its own number. The page itself is played by the test.
 */
type Host = DomHostProps<ChartDomProps> & { n: number }
const mockDom: { mounts: number; host: Host | null } = { mounts: 0, host: null }
jest.mock('~/dom/bridge/DomHost', () => {
  const { createElement, useEffect, useState } = require('react')
  const { View } = require('react-native')
  return {
    ...jest.requireActual('~/dom/bridge/DomHost'),
    DomHost: (p: DomHostProps<ChartDomProps>) => {
      const [n] = useState(() => ++mockDom.mounts)
      mockDom.host = { ...p, n }
      useEffect(
        () => () => {
          // the real host stops delivering when it goes
          p.outbox.detach()
          if (mockDom.host?.n === n) mockDom.host = null
        },
        [n],
      )
      return createElement(View, { testID: p.testID })
    },
  }
})
// The page's own code runs in the dom project; here it is never loaded.
jest.mock('~/dom/chart/ChartDom', () => ({ __esModule: true, default: () => null }))

const ORIGIN = 'https://algo.example.com'
const PID = 'p0123456789ab'
// A Tuesday, 09:30 IST: NSE is open.
const T0 = Date.UTC(2026, 10, 24, 4, 0)
const DAY = '2026-11-24'

const PROFILE: ServerProfile = {
  id: PID,
  restOrigin: ORIGIN,
  wsUrl: 'wss://algo.example.com/ws',
  feedMode: 'live',
  httpWarningAcked: false,
  serverVersion: '2.0.3.5',
  broker: 'zerodha',
  createdAt: T0,
  lastFeedRetryAt: null,
}

const CAPS: Capabilities = {
  host: ORIGIN,
  version: '2.0.3.5',
  versionSource: 'app-info',
  endpoints: null,
  probed: {},
  fields: {},
  features: {},
  ws: { orderStream: true, ping: true, close1012: true, authDeadline: true },
  probedAt: T0,
}

const meta = (symbol: string, o: Partial<InstrumentMeta> = {}): InstrumentMeta => ({
  exchange: 'NSE',
  symbol,
  name: `${symbol} LTD`,
  lotsize: 1,
  tick: 0.05,
  freezeQty: 0,
  instrumenttype: 'EQ',
  expiry: null,
  strike: null,
  quoteOnly: false,
  lots: false,
  ...o,
})
const RELIANCE: Inst = { exchange: 'NSE', symbol: 'RELIANCE' }
const INFY: Inst = { exchange: 'NSE', symbol: 'INFY' }
/** Not in today's instrument cache: its metadata needs a `/symbol` read. */
const TCS: Inst = { exchange: 'NSE', symbol: 'TCS' }
/** An expired contract, marked unknown in today's cache. */
const GONE: Inst = { exchange: 'NFO', symbol: 'NIFTY28OCT26FUT' }
/** A live future in today's cache: an F&O chart. */
const NIFTY_FUT: Inst = { exchange: 'NFO', symbol: 'NIFTY29DEC26FUT' }
/** An index in today's cache: quotes only, no orders. */
const NIFTY_INDEX: Inst = { exchange: 'NSE_INDEX', symbol: 'NIFTY' }
const RELIANCE_META = { exchange: 'NSE', symbol: 'RELIANCE', tick: 0.05, lotsize: 1 }

const ok = (body: unknown): ScriptedReply => ({ status: 200, body })
const success = (data: unknown) => ok({ status: 'success', data })
const analyzer = (mode: 'live' | 'analyze') =>
  success({ mode, analyze_mode: mode === 'analyze', total_logs: 0 })

/** An orderbook row as the stock server sends it. */
const order = (o: Record<string, unknown> = {}) => ({
  action: 'BUY',
  symbol: 'RELIANCE',
  exchange: 'NSE',
  orderid: 'A1',
  product: 'CNC',
  quantity: '1',
  price: 1390,
  pricetype: 'LIMIT',
  order_status: 'open',
  trigger_price: 0,
  timestamp: '24-Nov-2026 09:30:00',
  ...o,
})
const book = (rows: unknown[]) => success({ orders: rows, statistics: {} })
const position = (o: Record<string, unknown> = {}) => ({
  symbol: 'RELIANCE',
  exchange: 'NSE',
  product: 'CNC',
  quantity: '10',
  average_price: '1398.5',
  ...o,
})

const midnight = (d: string) => Date.parse(`${d}T00:00:00Z`) - IST_OFFSET_MS
/** The server's own hours for a day (an IST server), every exchange at its defaults. */
const timings = (d: string) =>
  DEFAULT_TIMINGS.map((r) => ({
    exchange: r.exchange,
    start_time: midnight(d) + r.start_offset,
    end_time: midnight(d) + r.end_offset,
  }))
/** This year's one holiday: what tells the server's calendar from the defaults. */
const CHRISTMAS = {
  date: '2026-12-25',
  holiday_type: 'TRADING_HOLIDAY',
  closed_exchanges: ['NSE', 'BSE', 'NFO'],
  open_exchanges: [],
}
const INTERVALS = { seconds: ['5s'], minutes: ['1m', '3m', '60m'], hours: ['1h'], days: ['D'] }
const SHEET_INTERVALS = { minutes: ['1m', '5m', '15m'], hours: ['1h'], days: ['D'] }
const CANDLE = { timestamp: 1764000000, open: 1400, high: 1402, low: 1399, close: 1401, volume: 9 }

const BASE_ROUTES: Record<string, Route> = {
  'POST /api/v1/funds': ok(funds),
  'POST /api/v1/analyzer': analyzer('live'),
  'POST /api/v1/multiquotes': ok({ status: 'success', results: [] }),
  'POST /api/v1/orderbook': book([]),
  'POST /api/v1/positionbook': success([]),
  'POST /api/v1/tradebook': success([]),
  'POST /api/v1/intervals': success(INTERVALS),
  'POST /api/v1/market/holidays': (req) =>
    success((req.body as { year: number }).year === 2026 ? [CHRISTMAS] : []),
  'POST /api/v1/market/timings': (req) =>
    success(timings(String((req.body as { date: string }).date))),
  'POST /api/v1/history': success([CANDLE]),
}

let services: Services | null = null
let fetchFake = scriptedFetch({})
/** The access token the last setup signed in with. */
let bearer = ''
let sockets = fakeSockets()
let view: { rerender: (el: ReactElement) => Promise<unknown>; unmount: () => unknown } | null = null
/** What every page was sent, in order, since it loaded. */
let delivered: NativeToDom[] = []
/** The app-feed holds the page made, by mode: LTP (1) and depth (3); the header's quote is mode 2. */
const holds = { 1: 0, 2: 0, 3: 0 }

/** The real container over a scripted server; today's instrument cache knows RELIANCE, INFY, a NIFTY future and the NIFTY index. */
async function setup(
  routes: Record<string, Route> = {},
  o: { live?: boolean; feedMode?: 'live' | 'polling' } = {},
) {
  fetchFake = scriptedFetch({ ...BASE_ROUTES, ...routes })
  sockets = fakeSockets()
  // a polling profile that just tried the live feed: no retry during the test (B8)
  const profile: ServerProfile =
    o.feedMode === 'polling' ? { ...PROFILE, feedMode: 'polling', lastFeedRetryAt: T0 } : PROFILE
  // The device's sign-in, as onboarding leaves it (device-only design 8.1).
  const seed = signedIn(profile)
  bearer = seed.accessToken
  const kv = memoryKV({
    [`oa.${PID}.hasDevice`]: '1',
    [`oa.${PID}.caps`]: JSON.stringify(CAPS),
    [`oa.${PID}.instruments`]: JSON.stringify({
      day: DAY,
      items: [
        meta('RELIANCE'),
        meta('INFY'),
        meta(NIFTY_FUT.symbol, {
          exchange: 'NFO',
          lotsize: 65,
          instrumenttype: 'FUT',
          expiry: '29-DEC-26',
          lots: true,
        }),
        meta(NIFTY_INDEX.symbol, {
          exchange: NIFTY_INDEX.exchange,
          instrumenttype: 'INDEX',
          quoteOnly: true,
        }),
      ],
      unknown: [{ k: `${GONE.exchange}:${GONE.symbol}`, at: T0 }],
    }),
  })
  await createProfileRepo(kv).save(seed.profile)
  const deps: AppDeps = {
    fetch: fetchFake,
    WebSocketImpl: sockets.WebSocketImpl,
    secureKV: memoryKV(seed.secure),
    kv,
    now: () => Date.now(),
    uuid: () => 'u',
    allowDevHosts: false,
    lock: {
      settings: () => ({ enabled: false, lockAfterMs: 60_000 }),
      authenticate: async () => true,
      available: async () => true,
      confirm: async () => 'ok',
    },
  }
  const s = createServices(seed.profile, deps)
  services = s
  const acquire = s.realtime.acquire.bind(s.realtime)
  jest.spyOn(s.realtime, 'acquire').mockImplementation((r: SubRequest) => {
    const release = acquire(r)
    holds[r.mode]++
    let done = false
    return () => {
      if (done) return
      done = true
      holds[r.mode]--
      release()
    }
  })
  await s.caps.load()
  await s.lock.unlock()
  // the unlock's own book refresh (a 500 ms debounce) goes before the chart opens
  await pass(600)
  if (o.live) {
    sockets.last().serverOpen()
    sockets.last().serverSend(AUTH_OK)
    await pass(0)
  }
  // the overlay's mode chip, which the tabs layout's useAnalyzer writes once it has read the mode
  useConnection.getState().set({ analyzer: 'live' })
  return s
}

/** The device's safe area: none unless a test sets it. */
let insets = { top: 0, bottom: 0, left: 0, right: 0 }
/** The app group's chart sync (track A provides the real one): none unless a test sets it. */
let chartSync: FakeChartSync | null = null
const tree = (s: Services, node: ReactElement | null) => (
  <SafeAreaInsetsContext.Provider value={insets}>
    <ChartSyncContext.Provider value={chartSync}>
      <ServicesProvider value={s}>
        <TradingProvider now={Date.now}>
          <QueryClientProvider client={s.queryClient}>
            <TickStoreContext.Provider value={s.store}>
              <LiveContext.Provider
                value={{ realtime: s.realtime, polling: s.polling, store: s.store }}
              >
                {node}
                <ToastHost />
              </LiveContext.Provider>
            </TickStoreContext.Provider>
          </QueryClientProvider>
        </TradingProvider>
      </ServicesProvider>
    </ChartSyncContext.Provider>
  </SafeAreaInsetsContext.Provider>
)

/** The app's shell first (its instrument cache loads), then the chart pushed over it. */
async function open(node: ReactElement = <ChartScreen initial={RELIANCE} />) {
  if (!services) throw new Error('setup first')
  view = await render(tree(services, null))
  await pass(10)
  await view.rerender(tree(services, node))
  await pass(10)
}

const pass = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms)
  })

/**
 * A reply or a timer lands, and what it makes the screen push reaches the page: React runs its
 * effects as the act ends, and the outbox delivers on the next frame.
 */
async function settle() {
  await pass(20)
  await pass(20)
}

/** The app's pings the fake server has answered. */
let answered = 0
/** `ms` with the live feed answering each of the app's pings. */
async function passLive(ms: number) {
  const s = sockets.last()
  for (let t = 0; t < ms; t += 1_000) {
    await pass(1_000)
    const pings = s.actions().filter((a) => a === 'ping').length
    for (; answered < pings; answered++) s.serverSend(PONG)
  }
}

const host = (): Host => {
  const h = mockDom.host
  if (!h) throw new Error('no DOM host is mounted')
  return h
}

/** The page loads: its host takes the outbox (DomHost does on 'loaded'), then says so. */
async function load() {
  const h = host()
  delivered = []
  h.outbox.attach((batch) => {
    delivered.push(...batch)
    return true
  })
  await event({ name: 'loaded' })
}

type EventBody = DomEvent extends infer E
  ? E extends unknown
    ? Omit<E, 'v' | 'kind'>
    : never
  : never
async function event(e: EventBody) {
  await act(async () => host().handlers.event?.({ v: 1, kind: 'event', ...e } as DomEvent))
  await pass(20)
}
/** The widget has painted its first load; the screen logs the open time. */
async function ready(bars = 120, more: Partial<ChartReady> = {}) {
  const opened = expectLog('info', /\[chart\] open \d+ ms, bars \d+, csp (on|off)$/)
  await event({ name: 'ready', info: { bars, indicators: 112, mobile: true, csp: true, ...more } })
  return opened
}
/** The OS killed the page's render process: the host detaches, then says so. */
async function gone() {
  const h = host()
  h.outbox.detach()
  await act(async () => h.onGone())
  await pass(20)
}

/** The page sends an intent. A book it reads may wait for the client's next token (5/s). */
async function intent(i: ChartIntent) {
  await act(async () => host().handlers.intent?.({ v: 1, kind: 'intent', intent: i }))
  await pass(250)
}

type SocketBody = DomSocketMsg extends infer M
  ? M extends unknown
    ? Omit<M, 'v' | 'kind' | 'sid'>
    : never
  : never
async function sock(sid: number, m: SocketBody) {
  await act(async () =>
    host().handlers.socket?.({ v: 1, kind: 'socket', sid, ...m } as DomSocketMsg),
  )
  await pass(20)
}
const send = (sid: number, frame: object) => sock(sid, { op: 'send', data: JSON.stringify(frame) })
/** A page socket that is open, authenticated and subscribed to RELIANCE's LTP (and depth). */
async function subscribed(sid: number, modes: (1 | 3)[] = [1]) {
  await sock(sid, { op: 'open', url: DOM_WS_URL })
  await send(sid, { action: 'authenticate', api_key: '__native__' })
  for (const mode of modes) {
    await send(sid, { action: 'subscribe', symbols: [RELIANCE], mode })
  }
}

/** A page request, answered or not yet. */
function request(rid: number, path: string, body: JSONValue) {
  const out: { reply: DomReply | null } = { reply: null }
  const ctl = new AbortController()
  void host()
    .handlers.request?.({ v: 1, kind: 'request', rid, method: 'POST', path, body }, ctl.signal)
    .then((r) => {
      out.reply = r
    })
  return out
}

const pushes = (topic: string) =>
  delivered.flatMap((m) => (m.kind === 'push' && m.topic === topic ? [m.payload] : []))
const socketEvents = (sid: number) =>
  delivered.flatMap((m) => (m.kind === 'socket' && m.sid === sid ? [m] : []))

/** The market_data frames a page socket was sent. */
const marketData = (sid: number) =>
  socketEvents(sid).flatMap((m) => {
    if (m.event !== 'message') return []
    const f = JSON.parse(m.data) as { type?: string; data?: unknown }
    return f.type === 'market_data' ? [f.data] : []
  })
/** The server's multiquotes with RELIANCE at `ltp`. */
const quoted = (ltp: number) =>
  ok({ status: 'success', results: [{ symbol: 'RELIANCE', exchange: 'NSE', data: { ltp } }] })

const requests = (id: string) => fetchFake.calls.filter((c) => c.url.endsWith(`/api/v1/${id}`))
const press = async (id: string) => {
  await fireEvent.press(screen.getByTestId(id))
  await pass(20)
}
const textOf = (n: unknown): string =>
  typeof n === 'string' ? n : ((n as { children?: unknown[] }).children ?? []).map(textOf).join('')
const text = (id: string) => textOf(screen.getByTestId(id))
async function setFocus(on: boolean) {
  await act(async () => {
    mockFocus.on = on
    for (const fn of Array.from(mockFocus.subs)) fn()
  })
  await pass(20)
}
/** A promise the test settles: a route that is still out until then. */
function gate() {
  let open: (r: ScriptedReply) => void = () => {}
  const promise = new Promise<ScriptedReply>((resolve) => {
    open = resolve
  })
  return { route: () => promise, open }
}

/**
 * The log lines every test here makes over the real services container: the http client's line
 * for each request, and the feed's over the fake socket.
 */
const HARNESS_LOGS = {
  info: / INFO \[(http\] [\w/]+ (\d{3}|failed|timeout) \d+ms|ws\] state \w+)$/,
  warn: / WARN \[ws\] no auth_ok in time$/,
  debug: / DEBUG \[ws\] (→ \w+|← \w+)$/,
}

let asked: string[] = []

beforeEach(() => {
  jest.useFakeTimers({ now: T0 })
  useConnection.getState().reset()
  // acked on an earlier order (the notice's own tests: market/orders/liveRisk.test.ts, ticket)
  usePrefs.setState({
    chartOneTap: false,
    liveRiskAck: true,
    oneTapDefaults: PREFS_DEFAULTS.oneTapDefaults,
  })
  mockFocus.on = true
  mockParams = {}
  chartSync = null
  mockDom.mounts = 0
  mockDom.host = null
  delivered = []
  holds[1] = 0
  holds[2] = 0
  holds[3] = 0
  answered = 0
  asked = []
  jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined)
  // every native confirm is accepted
  jest.spyOn(Alert, 'alert').mockImplementation((title, _body, buttons?: AlertButton[]) => {
    asked.push(String(title))
    buttons?.find((b) => b.style !== 'cancel')?.onPress?.()
  })
  keepExpectedLogs(HARNESS_LOGS)
})
afterEach(async () => {
  // Device-only design 8.1: every request the server got carried the sign-in, never a key; a
  // keyless one (app-info, swagger, a probe's POST {}, the keyless GETs) carried nothing.
  for (const c of fetchFake.calls) {
    expect(c.url).not.toMatch(/api_?key/i)
    expect(JSON.stringify(c.body ?? null)).not.toMatch(/"api_?key"/i)
    const keyless =
      !c.url.includes('/api/v1/') ||
      c.url.endsWith('/swagger.json') ||
      /\/api\/v1\/(sip\/frequencies|sectorrotation\/options)(\?|$)/.test(c.url)
    if (keyless) expect(c.headers.authorization).toBeUndefined()
    else if (c.headers.authorization === undefined) expect(c.body).toEqual({})
    else expect(bearerOf(c)).toBe(bearer)
  }
  await cleanup()
  if (services) disposeServices(services)
  services = null
  view = null
  jest.clearAllMocks()
  jest.restoreAllMocks()
  jest.useRealTimers()
})

describe('the chart route', () => {
  test('a bad key shows the incomplete-link message', async () => {
    await setup()
    mockParams = { key: 'NSE' }
    await open(<ChartRoute />)
    expect(screen.getByText('This chart link is incomplete.')).toBeTruthy()
    expect(mockDom.mounts).toBe(0)
    // the route has no header: its own button goes back
    await press('chart-back')
    expect(mockRouter.back).toHaveBeenCalledTimes(1)

    mockParams = { key: 'NSE%3ARELIANCE' }
    await view?.rerender(tree(services as Services, <ChartRoute />))
    await pass(10)
    expect(screen.getByTestId('chart-screen')).toBeTruthy()
    expect(screen.getByTestId('chart-dom')).toBeTruthy()
  })
})

describe('chart.init', () => {
  test('after loaded the DOM gets init with intervals, calendars and meta', async () => {
    await setup({
      'POST /api/v1/orderbook': book([order(), order({ orderid: 'B1', symbol: 'INFY' })]),
      'POST /api/v1/positionbook': success([position()]),
    })
    await open()
    services?.store.put(quoteKey('NSE', 'RELIANCE'), { ltp: 1401.5 }, 'poll')
    expect(screen.getByTestId('chart-dom')).toBeTruthy()
    expect(host().props).toEqual({ scheme: 'dark' })
    expect(pushes(CHART_TOPICS.init)).toHaveLength(0)

    await load()
    const [init] = pushes(CHART_TOPICS.init) as ChartInit[]
    expect(init).toEqual({
      inst: RELIANCE,
      // the server's codes that history takes (60m is refused there, ruling 6)
      intervals: ['5s', '1m', '3m', '1h', 'D'],
      calendars: expect.objectContaining({
        NSE: {
          timezone: 'Asia/Kolkata',
          sessions: ['0915-1530:23456'],
          exceptions: { '2026-12-25': [] },
          preMarketMinutes: 15,
        },
      }),
      meta: { ...RELIANCE_META, lots: false, quoteOnly: false, freezeQty: 0, startLots: 1 },
      ltp: 1401.5,
      polling: false,
      // the overlay line is not laid out in the test: the legend's fallback top
      legendTop: 76,
    })
    // then the books: this instrument's working order and position only
    expect(pushes(CHART_TOPICS.orders)).toEqual([
      [{ id: 'A1', side: 'BUY', type: 'LIMIT', qty: 1, price: 1390, trigger: null }],
    ])
    expect(pushes(CHART_TOPICS.positions)).toEqual([[{ product: 'CNC', net: 10, avg: 1398.5 }]])
    // what init carried is not sent again
    expect(pushes(CHART_TOPICS.meta)).toEqual([])
    expect(pushes(CHART_TOPICS.calendars)).toEqual([])
    // the page's first load: symbol, intervals, holidays, timings, orderbook and positionbook
    expect(requests('intervals')).toHaveLength(1)
    expect(requests('market/timings')).toHaveLength(1)
    expect(requests('positionbook')).toHaveLength(1)
  })

  test("the meta carries One-tap trading's quantity for the segment; a new default pushes it again", async () => {
    usePrefs.setState({
      oneTapDefaults: {
        ...PREFS_DEFAULTS.oneTapDefaults,
        equity: { product: 'MIS', qty: 25 },
        fno: { product: 'NRML', qty: 2 },
      },
    })
    await setup()
    await open()
    await load()
    const [init] = pushes(CHART_TOPICS.init) as ChartInit[]
    expect(init?.meta?.startLots).toBe(25)
    await act(async () =>
      usePrefs.setState({
        oneTapDefaults: {
          ...usePrefs.getState().oneTapDefaults,
          equity: { product: 'MIS', qty: 40 },
        },
      }),
    )
    await settle()
    expect(pushes(CHART_TOPICS.meta)).toEqual([
      expect.objectContaining({ symbol: 'RELIANCE', startLots: 40 }),
    ])
    // another segment's default is not this chart's: nothing is pushed
    await act(async () =>
      usePrefs.setState({
        oneTapDefaults: {
          ...usePrefs.getState().oneTapDefaults,
          fno: { product: 'MIS', qty: 9 },
        },
      }),
    )
    await settle()
    expect(pushes(CHART_TOPICS.meta)).toHaveLength(1)
  })

  test('a source still pending after 3 s is sent as its fallback', async () => {
    const intervals = gate()
    const holidays = gate()
    const symbol = gate()
    await setup({
      'POST /api/v1/intervals': intervals.route,
      'POST /api/v1/market/holidays': holidays.route,
      'POST /api/v1/symbol': symbol.route,
    })
    await open(<ChartScreen initial={TCS} />)
    await load()
    await pass(2_900)
    expect(pushes(CHART_TOPICS.init)).toHaveLength(0)
    await pass(100)
    await settle()
    expect(pushes(CHART_TOPICS.init)).toEqual([
      {
        inst: TCS,
        intervals: [...FALLBACK_INTERVALS],
        calendars: DEFAULT_CALENDARS,
        meta: null,
        ltp: null,
        polling: false,
        legendTop: 76,
      },
    ])

    // each one is pushed once it comes, except the intervals: there is no topic for them
    holidays.open(success([CHRISTMAS]))
    await settle()
    const [calendars] = pushes(CHART_TOPICS.calendars) as ChartInit['calendars'][]
    expect(calendars?.NSE?.exceptions).toEqual({ '2026-12-25': [] })
    symbol.open(
      success({ symbol: 'TCS', exchange: 'NSE', name: 'TCS LTD', lotsize: 1, tick_size: 0.1 }),
    )
    await settle()
    expect(pushes(CHART_TOPICS.meta)).toEqual([
      {
        exchange: 'NSE',
        symbol: 'TCS',
        tick: 0.1,
        lotsize: 1,
        lots: false,
        quoteOnly: false,
        freezeQty: 0,
        startLots: 1,
      },
    ])
    intervals.open(success(INTERVALS))
    await settle()
    expect(pushes(CHART_TOPICS.init)).toHaveLength(1)
    expect(delivered.filter((m) => m.kind === 'push' && m.topic.includes('interval'))).toEqual([])
  })

  // The legend that names the studies starts under the overlay line, not behind it.
  test('chart.init carries legendTop: 76 before the overlay is laid out, its height plus 6 after', async () => {
    await setup()
    await open()
    await load()
    expect(pushes(CHART_TOPICS.init)).toEqual([expect.objectContaining({ legendTop: 76 })])
    await fireEvent(screen.getByTestId('chart-overlay'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 220, height: 63.6 } },
    })
    // the page loads again on its host: a new widget, and a new init
    await load()
    await settle()
    expect(pushes(CHART_TOPICS.init)).toEqual([expect.objectContaining({ legendTop: 70 })])
    // a taller line (a wrapped chip row, a large font) never pushes the legend past 240
    await fireEvent(screen.getByTestId('chart-overlay'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 220, height: 400 } },
    })
    await load()
    await settle()
    expect(pushes(CHART_TOPICS.init)).toEqual([expect.objectContaining({ legendTop: 240 })])
  })
})

describe('books', () => {
  test('orders and positions of the instrument are pushed when the books change', async () => {
    let rows = [
      order(),
      order({ orderid: 'B1', symbol: 'INFY' }),
      order({ orderid: 'C1', order_status: 'complete' }),
    ]
    let held = [position(), position({ symbol: 'INFY' })]
    await setup({
      'POST /api/v1/orderbook': () => book(rows),
      'POST /api/v1/positionbook': () => success(held),
    })
    await open()
    await load()
    expect(pushes(CHART_TOPICS.orders).at(-1)).toEqual([
      { id: 'A1', side: 'BUY', type: 'LIMIT', qty: 1, price: 1390, trigger: null },
    ])
    const reads = requests('positionbook').length

    // a new working order shows at the book's next read (5 s while orders are working)
    rows = [
      ...rows,
      order({ orderid: 'A2', action: 'SELL', price: 1410, pricetype: 'SL', trigger_price: 1405 }),
    ]
    await pass(5_000)
    expect(pushes(CHART_TOPICS.orders).at(-1)).toEqual([
      { id: 'A1', side: 'BUY', type: 'LIMIT', qty: 1, price: 1390, trigger: null },
      { id: 'A2', side: 'SELL', type: 'SL', qty: 1, price: 1410, trigger: 1405 },
    ])
    // no order of the instrument changed status: the positions are not read again
    expect(requests('positionbook')).toHaveLength(reads)

    // A1 fills between two reads: its line goes, and the positions are read again
    rows = rows.map((r) => (r.orderid === 'A1' ? { ...r, order_status: 'complete' } : r))
    held = [position({ quantity: '11' }), position({ symbol: 'INFY' })]
    await pass(5_000)
    await settle()
    expect(pushes(CHART_TOPICS.orders).at(-1)).toEqual([
      { id: 'A2', side: 'SELL', type: 'SL', qty: 1, price: 1410, trigger: 1405 },
    ])
    expect(requests('positionbook')).toHaveLength(reads + 1)
    expect(pushes(CHART_TOPICS.positions).at(-1)).toEqual([
      { product: 'CNC', net: 11, avg: 1398.5 },
    ])
    // another instrument's order changing status reads nothing
    rows = rows.map((r) => (r.orderid === 'B1' ? { ...r, order_status: 'cancelled' } : r))
    await pass(5_000)
    expect(requests('positionbook')).toHaveLength(reads + 1)
  })

  test('steady state, 120 s with order events: at most 4 orderbook reads and positions only after an order change', async () => {
    let rows = [order({ orderid: 'B1', symbol: 'INFY' })]
    await setup(
      {
        'POST /api/v1/orderbook': () => book(rows),
        'POST /api/v1/positionbook': () => success([position()]),
      },
      // Zerodha's orders come as events on a live feed: the book is read every 30 s
      { live: true },
    )
    await open()
    await load()
    await ready()
    await passLive(1_000)
    const orderbook = requests('orderbook').length
    const positionbook = requests('positionbook').length

    await passLive(120_000)
    expect(requests('orderbook').length - orderbook).toBe(4)
    expect(requests('positionbook').length - positionbook).toBe(0)

    // two order events, 500 ms apart, are one burst: one read of each book
    const update = (orderid: string, order_status: string) => ({
      type: 'order_update',
      orderid,
      symbol: 'INFY',
      exchange: 'NSE',
      order_status,
      quantity: '1',
      mode: 'live',
    })
    rows = [order({ orderid: 'B1', symbol: 'INFY', order_status: 'complete' })]
    sockets.last().serverSend(update('B1', 'open'))
    await pass(300)
    sockets.last().serverSend(update('B1', 'complete'))
    await passLive(119_700)
    expect(requests('orderbook').length - orderbook).toBe(4 + 4 + 1)
    expect(requests('positionbook').length - positionbook).toBe(1)
  })

  // One-tap's review book (useReviewBook) reads the orderbook afresh at each chart focus, so a
  // one-tap order is told apart from the orders before it (preflight conflict 8, ruling 26).
  test('with one-tap on: the same steady state, and one fresh orderbook read per chart focus', async () => {
    // the same chart, one-tap off and then on: what one-tap adds is the review book's reads
    const run = async (oneTap: boolean) => {
      usePrefs.setState({ chartOneTap: oneTap })
      await setup(
        {
          'POST /api/v1/orderbook': () => book([order({ orderid: 'B1', symbol: 'INFY' })]),
          'POST /api/v1/positionbook': () => success([position()]),
        },
        { live: true },
      )
      const reads = () => requests('orderbook').length
      const before = reads()
      await open()
      await load()
      await ready()
      await passLive(1_000)
      const opened = reads() - before
      const start = reads()
      await passLive(120_000)
      const steady = reads() - start
      // a ticket over the chart, closed again
      await setFocus(false)
      await setFocus(true)
      await passLive(1_000)
      const refocused = reads() - start - steady
      await cleanup()
      if (services) disposeServices(services)
      services = null
      view = null
      answered = 0
      useConnection.getState().reset()
      return { opened, steady, refocused }
    }
    const off = await run(false)
    expect(off).toEqual({ opened: 1, steady: 4, refocused: 0 })
    expect(await run(true)).toEqual({ opened: 2, steady: 4, refocused: 1 })
  })
})

describe('loading', () => {
  test('a skeleton until ready; after 20 s, or on an error event, its message with Reload', async () => {
    await setup()
    await open()
    expect(screen.getByTestId('skeleton')).toBeTruthy()
    expect(screen.queryByTestId('chart-ready')).toBeNull()
    await load()
    await pass(CHART_READY_TIMEOUT_MS)
    expect(screen.getByText(TIMEOUT_COPY)).toBeTruthy()
    expect(screen.queryByTestId('chart-dom')).toBeNull()

    await press('chart-reload')
    expect(screen.getByTestId('chart-dom')).toBeTruthy()
    expect(screen.getByTestId('skeleton')).toBeTruthy()
    await load()
    // the library's own words, whatever the server said (preflight conflict 24)
    const message = 'openalgo-charts: history request failed (400)'
    const warned = expectLog('warn', /\[chart\] the chart did not load: /)
    await event({ name: 'error', message, load: true })
    expect(screen.getByText(TIMEOUT_COPY)).toBeTruthy()
    expect(warned).toEqual([expect.stringContaining(message)])

    await press('chart-reload')
    await load()
    const opened = await ready(250)
    expect(screen.queryByTestId('skeleton')).toBeNull()
    expect(screen.getByTestId('chart-ready').props.accessibilityLabel).toBe('bars 250')
    expect(opened).toHaveLength(1)
    // ready stays: the timeout no longer applies, and a later page error is only logged
    const later = expectLog('warn', /\[chart\] page error: ResizeObserver loop$/)
    await event({ name: 'error', message: 'ResizeObserver loop' })
    await pass(CHART_READY_TIMEOUT_MS)
    expect(screen.getByTestId('chart-ready')).toBeTruthy()
    expect(screen.queryByText(TIMEOUT_COPY)).toBeNull()
    expect(later).toHaveLength(1)
  })

  test("a page's own error before ready is only logged: the chart still opens", async () => {
    await setup()
    await open()
    await load()
    // Chromium's harmless warning, and a stray rejection: neither is the first load failing
    const logged = expectLog('warn', /\[chart\] page error: (ResizeObserver loop|lost)/)
    await event({
      name: 'error',
      message: 'ResizeObserver loop completed with undelivered notifications.',
    })
    await pass(10_000)
    await event({ name: 'error', message: 'lost' })
    expect(screen.queryByText(TIMEOUT_COPY)).toBeNull()
    expect(screen.getByTestId('skeleton')).toBeTruthy()
    expect(logged).toHaveLength(2)
    await ready()
    expect(screen.getByTestId('chart-ready')).toBeTruthy()
    expect(mockDom.mounts).toBe(1)
  })

  test('a first load that failed while the chart was hidden loads again once it is in front', async () => {
    await setup()
    await open()
    await load()
    await setFocus(false)
    // the history request waited for the chart, and the library's 30 s deadline came first
    const warned = expectLog('warn', /\[chart\] the chart did not load: /)
    await event({
      name: 'error',
      message: 'openalgo-charts: history request timed out',
      load: true,
    })
    expect(warned).toHaveLength(1)
    expect(screen.queryByText(TIMEOUT_COPY)).toBeNull()
    expect(mockDom.mounts).toBe(1)

    await setFocus(true)
    // a new page, not the message
    expect(mockDom.mounts).toBe(2)
    expect(screen.queryByText(TIMEOUT_COPY)).toBeNull()
    await load()
    expect(pushes(CHART_TOPICS.init)).toHaveLength(1)
    await ready()
    expect(screen.getByTestId('chart-ready')).toBeTruthy()
  })

  test('a killed WebView shows Reload, and Reload mounts a new DOM (RF 3)', async () => {
    await setup()
    await open()
    await load()
    await ready()
    await subscribed(1)
    expect(holds[1]).toBe(1)
    const first = host()

    await gone()
    expect(screen.getByText(GONE_COPY)).toBeTruthy()
    expect(screen.queryByTestId('chart-dom')).toBeNull()
    // the dead page's holds are let go of, and nothing is left for it to be sent
    expect(holds[1]).toBe(0)
    expect(first.outbox.stats().queued).toBe(0)

    await press('chart-reload')
    expect(mockDom.mounts).toBe(2)
    expect(host().n).toBe(2)
    expect(host().outbox).not.toBe(first.outbox)
    // a source of the init changes before the new page has loaded: it waits for the page's own
    await act(async () =>
      usePrefs.setState({
        oneTapDefaults: {
          ...usePrefs.getState().oneTapDefaults,
          equity: { product: 'MIS', qty: 40 },
        },
      }),
    )
    await settle()
    expect(host().outbox.stats().queued).toBe(0)
    await load()
    expect(pushes(CHART_TOPICS.init)).toEqual([
      expect.objectContaining({ meta: expect.objectContaining({ startLots: 40 }) }),
    ])
  })

  test("Reload after the timeout releases every hold, and the new page's sid 0 opens cleanly", async () => {
    await setup()
    await open()
    await load()
    await subscribed(0, [1, 3])
    expect(holds[1]).toBe(1)
    expect(holds[3]).toBe(1)
    await pass(CHART_READY_TIMEOUT_MS)
    expect(screen.getByText(TIMEOUT_COPY)).toBeTruthy()

    await press('chart-reload')
    expect(holds[1]).toBe(0)
    expect(holds[3]).toBe(0)
    await load()
    await sock(0, { op: 'open', url: DOM_WS_URL })
    expect(socketEvents(0)).toEqual([{ kind: 'socket', sid: 0, event: 'open' }])
    await send(0, { action: 'authenticate', api_key: '__native__' })
    expect(JSON.parse((socketEvents(0)[1] as { data: string }).data)).toMatchObject({
      type: 'auth',
      status: 'success',
    })
  })

  test('the chart keeps clear of the status bar and of the navigation bar or home indicator', async () => {
    insets = { top: 24, bottom: 48, left: 0, right: 0 }
    try {
      await setup()
      await open()
      expect(screen.getByTestId('chart-screen')).toHaveStyle({ paddingTop: 24, paddingBottom: 48 })
    } finally {
      insets = { top: 0, bottom: 0, left: 0, right: 0 }
    }
  })

  test('an unknown instrument shows Expired or unknown and mounts no DOM', async () => {
    await setup()
    await open(<ChartScreen initial={GONE} />)
    expect(screen.getByText('Expired or unknown')).toBeTruthy()
    expect(mockDom.mounts).toBe(0)
    expect(holds[2]).toBe(0)
    await press('chart-back')
    expect(mockRouter.back).toHaveBeenCalledTimes(1)
  })
})

describe('focus', () => {
  test('returning from a dismissed modify sheet redraws the lines (RF 6)', async () => {
    await setup({ 'POST /api/v1/orderbook': book([order()]) })
    await open()
    await load()
    await ready()
    expect(pushes(CHART_TOPICS.redraw)).toEqual([])
    const lines = pushes(CHART_TOPICS.orders).length

    // a dragged line opens the modify sheet, which is dismissed: nothing is modified
    await intent({ inst: RELIANCE, type: 'modify', orderid: 'A1', price: 1395 })
    expect(mockRouter.push).toHaveBeenLastCalledWith('/order/A1/modify?price=1395&source=chart')
    await setFocus(false)
    await setFocus(true)
    expect(pushes(CHART_TOPICS.redraw)).toEqual([null])
    // the book did not change: the line moves only on a new push
    expect(pushes(CHART_TOPICS.orders)).toHaveLength(lines)
  })

  // OpenAlgo web's chart follows the tab's visibility (terminal.ts:1581-1585): hidden, no poll or
  // repair; shown again, one refresh. The phone's is the chart in front with the app in the
  // foreground (useScreenActive), which the page hears as chart.visible.
  test('the page hears whether the chart is in front: hidden behind another screen, then back', async () => {
    await setup()
    await open()
    await load()
    expect(pushes(CHART_TOPICS.init)).toHaveLength(1)
    // in front from the start, as the page assumes: nothing to say
    expect(pushes(CHART_TOPICS.visible)).toEqual([])
    await setFocus(false)
    expect(pushes(CHART_TOPICS.visible)).toEqual([false])
    await setFocus(true)
    expect(pushes(CHART_TOPICS.visible)).toEqual([false, true])
  })

  test('a page that gets its init while the chart is hidden hears so right after it', async () => {
    await setup()
    await open()
    await setFocus(false)
    await load()
    expect(pushes(CHART_TOPICS.init)).toHaveLength(1)
    expect(pushes(CHART_TOPICS.visible)).toEqual([false])
    await setFocus(true)
    expect(pushes(CHART_TOPICS.visible)).toEqual([false, true])
  })

  test('hidden behind the ticket: no quotes poll and no history call until focus', async () => {
    await setup({ 'POST /api/v1/multiquotes': quoted(1402.5) }, { feedMode: 'polling' })
    await open()
    await load()
    await subscribed(1)
    await pass(6_000)
    const polled = requests('multiquotes').length
    expect(polled).toBeGreaterThan(0)
    // in session, the polled price forms the bar, at the time native took it
    expect(marketData(1)).toContainEqual({ ltp: 1402.5, timestamp: expect.any(Number) })

    await setFocus(false)
    const history = request(7, '/api/v1/history', {
      symbol: 'RELIANCE',
      exchange: 'NSE',
      interval: '5m',
      start_date: '2026-11-19',
      end_date: DAY,
      apikey: '__native__',
    })
    await pass(30_000)
    expect(requests('multiquotes')).toHaveLength(polled)
    expect(requests('history')).toHaveLength(0)
    expect(history.reply).toBeNull()

    await setFocus(true)
    expect(requests('history')).toHaveLength(1)
    expect(history.reply).toEqual({ status: 200, body: { status: 'success', data: [CANDLE] } })
    await pass(6_000)
    expect(requests('multiquotes').length).toBeGreaterThan(polled)
  })
})

describe('polling', () => {
  test("a polled quote is framed only in session, by the server's calendar (RF 5)", async () => {
    // today is a holiday for NSE on the server, where the app's fixed hours say open
    const holiday = { ...CHRISTMAS, date: DAY, closed_exchanges: ['NSE'] }
    await setup(
      {
        'POST /api/v1/multiquotes': quoted(1402.5),
        'POST /api/v1/market/holidays': success([holiday]),
      },
      { feedMode: 'polling' },
    )
    await open()
    await load()
    await subscribed(1)
    await pass(12_000)
    expect(requests('multiquotes').length).toBeGreaterThan(0)
    expect(marketData(1)).toEqual([])
  })
})

describe('notices and modes', () => {
  test("a chart cancel's Semi-Auto 403 and a LIVE surprise show on the chart", async () => {
    const REFUSED = 'Cancel order operation is not allowed in Semi-Auto mode.'
    let semiAuto = true
    let mode: 'live' | 'analyze' = 'live'
    await setup({
      'POST /api/v1/analyzer': () => analyzer(mode),
      'POST /api/v1/orderbook': book([order()]),
      'POST /api/v1/cancelorder': () =>
        semiAuto
          ? { status: 403, body: { status: 'error', message: REFUSED } }
          : ok({ status: 'success', orderid: 'A1' }),
    })
    await open()
    await load()
    await ready()
    await intent({ inst: RELIANCE, type: 'cancel', orderid: 'A1' })
    // the book, the mode and the cancel each take one of the client's tokens
    await pass(1_000)
    expect(asked).toEqual(['LIVE · Cancel this order?'])
    expect(text('banner-semi-auto-blocked')).toContain(REFUSED)

    // the badge says ANALYZE, and the server takes the cancel LIVE: its reply has no sandbox tag
    semiAuto = false
    mode = 'analyze'
    const warned = expectLog(
      'warn',
      /\[orders\] cancel: the review showed ANALYZE, but the server answered LIVE$/,
    )
    // the header badge's read (the tabs layout's useAnalyzer) finds the server in ANALYZE
    await act(async () => {
      services?.queryClient.setQueryData(qk.analyzer(PID), { mode: 'analyze', analyze_mode: true })
      useConnection.getState().set({ analyzer: 'analyze' })
    })
    await pass(20)
    expect(text('chart-mode')).toBe('ANALYZE')
    await intent({ inst: RELIANCE, type: 'cancel', orderid: 'A1' })
    await pass(1_000)
    expect(asked.at(-1)).toBe('ANALYZE · Cancel this order?')
    expect(screen.getByTestId('live-surprise')).toHaveTextContent(liveSurpriseText('cancel'), {
      exact: false,
    })
    expect(warned).toHaveLength(1)
  })

  test('polling mode shows the note', async () => {
    await setup({}, { feedMode: 'polling' })
    await open()
    expect(text('chart-polling-note')).toBe(POLLING_NOTE)
    await load()
    const [init] = pushes(CHART_TOPICS.init) as ChartInit[]
    // a polled forming bar is too slow for seconds
    expect(init?.polling).toBe(true)
    expect(init?.intervals).toEqual(['1m', '3m', '1h', 'D'])
  })

  // The overlay line stands for the header's facts (design 2.2, 7.10): the mode and the One-tap
  // chip name what a one-tap order would be reviewed by, and the product it goes in (One-tap
  // trading's for the segment, as useOneTap places it). The chip only shows (design 8.7).
  test('the overlay: Back, the symbol, its price and change, the exchange; the mode once known; One-tap while on, with its product', async () => {
    const set = (seg: 'equity' | 'fno', product: 'CNC' | 'MIS' | 'NRML') =>
      act(async () =>
        usePrefs.setState({
          oneTapDefaults: {
            ...usePrefs.getState().oneTapDefaults,
            [seg]: { ...usePrefs.getState().oneTapDefaults[seg], product },
          },
        }),
      )
    usePrefs.setState({
      chartOneTap: true,
      oneTapDefaults: {
        ...PREFS_DEFAULTS.oneTapDefaults,
        equity: { product: 'MIS', qty: 1 },
        fno: { product: 'NRML', qty: 2 },
      },
    })
    await setup()
    useConnection.getState().set({ analyzer: 'unknown' })
    await open()
    const overlay = () => screen.getByTestId('chart-overlay')
    expect(text('chart-overlay-symbol')).toBe('RELIANCE')
    expect(within(overlay()).getByText('NSE')).toBeTruthy()
    expect(screen.queryByTestId('chart-mode')).toBeNull()

    // the last price and the day's change, in the colour of the change's sign
    await act(async () =>
      services?.store.put(quoteKey('NSE', 'RELIANCE'), { ltp: 1401.5, close: 1400 }, 'poll'),
    )
    await pass(20)
    expect(text('chart-overlay-price')).toBe('1,401.50')
    expect(within(overlay()).getByText('+1.50 (+0.11%)')).toBeTruthy()
    const profit = tokens.trade.dark.profit
    expect(screen.getByTestId('chart-overlay-price')).toHaveStyle({ color: profit })
    await act(async () =>
      services?.store.put(quoteKey('NSE', 'RELIANCE'), { ltp: 1398, close: 1400 }, 'poll'),
    )
    await pass(20)
    expect(screen.getByTestId('chart-overlay-price')).toHaveStyle({
      color: tokens.trade.dark.loss,
    })
    expect(within(overlay()).getByText('-2.00 (-0.14%)')).toHaveStyle({
      color: tokens.trade.dark.loss,
    })

    await act(async () => useConnection.getState().set({ analyzer: 'analyze' }))
    expect(text('chart-mode')).toBe('ANALYZE')
    // one mode chip on the screen: the overlay's, not the status row's too
    expect(screen.getAllByText('ANALYZE')).toHaveLength(1)
    expect(screen.queryByTestId('mode-badge')).toBeNull()
    expect(text('chart-onetap')).toBe('One-tap · MIS')
    await set('equity', 'CNC')
    expect(text('chart-onetap')).toBe('One-tap · CNC')
    // another segment's product is not this chart's
    await set('fno', 'MIS')
    expect(text('chart-onetap')).toBe('One-tap · CNC')
    await act(async () => usePrefs.setState({ chartOneTap: false }))
    expect(screen.queryByTestId('chart-onetap')).toBeNull()
    // Market depth is More's now (Task 6): the overlay has no Depth
    expect(screen.queryByTestId('chart-depth')).toBeNull()
    await press('chart-back')
    expect(mockRouter.back).toHaveBeenCalledTimes(1)
    // the chart's own reads land before the next mount
    await pass(1_000)

    // on NFO the chip names the F&O product
    await act(async () => {
      usePrefs.setState({ chartOneTap: true })
    })
    await set('fno', 'NRML')
    await view?.unmount()
    await open(<ChartScreen initial={NIFTY_FUT} />)
    expect(text('chart-overlay-symbol')).toBe(NIFTY_FUT.symbol)
    expect(text('chart-onetap')).toBe('One-tap · NRML')
    await pass(1_000)
  })
})

describe('the bar', () => {
  test('only Back takes a touch on the overlay; the bar strip leaves all but its controls to the chart (RF 2)', async () => {
    usePrefs.setState({ chartOneTap: true })
    await setup()
    await open()
    await load()
    await ready()
    expect(screen.getByTestId('chart-overlay').props.pointerEvents).toBe('box-none')
    // the symbol, its price, the chips and the badges: a pan, a long press or a pinch on any of
    // them is the chart's
    expect(screen.getByTestId('chart-overlay-info').props.pointerEvents).toBe('none')
    const info = screen.getByTestId('chart-overlay-info')
    for (const id of [
      'chart-overlay-symbol',
      'chart-overlay-price',
      'chart-mode',
      'chart-onetap',
    ]) {
      expect(within(info).getByTestId(id)).toBeTruthy()
    }
    const buttons = (id: string) =>
      within(screen.getByTestId(id))
        .getAllByRole('button')
        .map((n) => n.props.testID)
    expect(buttons('chart-overlay')).toEqual(['chart-back'])
    expect(screen.getByTestId('chart-bar-strip').props.pointerEvents).toBe('box-none')
    expect(buttons('chart-bar')).toEqual([
      'chart-bar-symbol',
      'chart-bar-interval',
      'chart-bar-draw',
      'chart-bar-indicators',
      'chart-bar-buy',
      'chart-bar-sell',
      'chart-bar-more',
    ])
    await pass(1_000)
  })

  test("the bar's interval is the page's: a dash until its state, then each change; a new page starts again", async () => {
    await setup()
    await open()
    expect(text('chart-bar-symbol')).toBe('RELIANCE')
    expect(text('chart-bar-interval')).toBe('—')
    await load()
    await ready()
    expect(text('chart-bar-interval')).toBe('—')
    const state = (interval: string) =>
      event({ name: 'chartState', state: { interval, chartType: 'candlestick', drawing: false } })
    await state('15m')
    expect(text('chart-bar-interval')).toBe('15m')
    await state('D')
    expect(text('chart-bar-interval')).toBe('D')
    // the page loads again on its host: a new widget, whose state is not known yet
    await load()
    expect(text('chart-bar-interval')).toBe('—')
    await ready()
    await state('1h')
    expect(text('chart-bar-interval')).toBe('1h')
  })

  test("the interval button opens the sheet; a pick posts the command and the bar follows the page's state", async () => {
    await setup({ 'POST /api/v1/intervals': success(SHEET_INTERVALS) })
    await open()
    await load()
    await ready()
    const state = (interval: string) =>
      event({ name: 'chartState', state: { interval, chartType: 'candlestick', drawing: false } })
    await state('5m')
    expect(screen.queryByTestId('interval-sheet')).toBeNull()
    await press('chart-bar-interval')
    expect(screen.getByTestId('interval-sheet')).toBeTruthy()
    expect(screen.getByTestId('interval-row-5MIN').props.accessibilityState.selected).toBe(true)
    await press('interval-row-15MIN')
    await settle()
    expect(pushes(CHART_TOPICS.command)).toEqual([{ cmd: 'interval', code: '15m' }])
    expect(screen.queryByTestId('interval-sheet')).toBeNull()
    expect(text('chart-bar-interval')).toBe('5m')
    await state('15m')
    expect(text('chart-bar-interval')).toBe('15m')
  })

  test("custom intervals (0.5.0): the page's list joins the sheet, the add dialog posts the code, a removal posts it, and a refusal is said in the web's words", async () => {
    await setup({ 'POST /api/v1/intervals': success(SHEET_INTERVALS) })
    await open()
    await load()
    await ready(120, { custom: ['7m'] })
    await event({
      name: 'chartState',
      state: { interval: '5m', chartType: 'candlestick', drawing: false },
    })
    await press('chart-bar-interval')
    expect(screen.getByTestId('interval-row-7MIN')).toBeTruthy()
    await press('interval-remove-7MIN')
    await settle()
    expect(pushes(CHART_TOPICS.command)).toEqual([{ cmd: 'removeInterval', code: '7m' }])
    await event({ name: 'intervals', custom: [] })
    expect(screen.queryByTestId('interval-row-7MIN')).toBeNull()

    // the last row opens the dialog in place of the sheet
    await press('interval-add-custom')
    expect(screen.queryByTestId('interval-sheet')).toBeNull()
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('interval-add-count'), '45')
    })
    await press('interval-add-confirm')
    await settle()
    expect(pushes(CHART_TOPICS.command).at(-1)).toEqual({ cmd: 'addInterval', code: '45m' })
    expect(screen.queryByTestId('interval-add-sheet')).toBeNull()
    await event({ name: 'intervals', custom: [], refused: '45m' })
    expect(text('toast')).toBe('The current data source cannot build 45 minutes.')
    await pass(5_000)
  })

  test("bar replay (0.5.0): More arms it; its transport stands in the bar's place without BUY or SELL; its buttons post their commands; Android's back leaves it", async () => {
    await setup({ 'POST /api/v1/intervals': success(SHEET_INTERVALS) })
    await open()
    await load()
    await ready()
    await press('chart-bar-more')
    await press('chart-more-replay')
    await settle()
    expect(pushes(CHART_TOPICS.command)).toEqual([{ cmd: 'replay', op: 'arm' }])
    const replay = (o: Partial<ChartReplayState>) =>
      event({
        name: 'replay',
        state: {
          phase: 'active',
          index: 12,
          total: 202,
          playing: false,
          speed: 1,
          time: 1_796_620_500,
          from: 1_790_000_000,
          to: 1_796_620_500,
          ...o,
        },
      })
    const backs = jest.spyOn(BackHandler, 'addEventListener')
    await replay({ phase: 'picking', index: -1, time: null })
    expect(screen.getByTestId('replay-bar')).toBeTruthy()
    expect(screen.queryByTestId('chart-bar-buy')).toBeNull()
    await press('replay-first')
    await replay({})
    await press('replay-play')
    await press('replay-speed')
    await press('replay-speed-30')
    await settle()
    expect(pushes(CHART_TOPICS.command).slice(1)).toEqual([
      { cmd: 'replay', op: 'first' },
      { cmd: 'replay', op: 'play' },
      { cmd: 'replaySpeed', speed: 30 },
    ])
    // Android's back: replay first, the chart stays
    const onBack = backs.mock.calls.filter(([name]) => name === 'hardwareBackPress').at(-1)?.[1] as
      | (() => boolean | null | undefined)
      | undefined
    await act(async () => {
      expect(onBack?.()).toBe(true)
    })
    await settle()
    expect(pushes(CHART_TOPICS.command).at(-1)).toEqual({ cmd: 'replay', op: 'exit' })
    await replay({ phase: 'off', index: -1, playing: false, time: null })
    expect(screen.queryByTestId('replay-bar')).toBeNull()
    expect(screen.getByTestId('chart-bar-more')).toBeTruthy()
  })

  test("a range posts its id; favourites come from the page's ready and the stars", async () => {
    await setup({ 'POST /api/v1/intervals': success(SHEET_INTERVALS) })
    await open()
    await load()
    await event({
      name: 'ready',
      info: { bars: 120, indicators: 112, mobile: true, csp: true, favourites: ['1d'] },
    })
    await press('chart-bar-interval')
    expect(screen.getByTestId('interval-fav-D')).toBeTruthy()
    expect(screen.queryByTestId('interval-fav-5MIN')).toBeNull()
    // the phone's star adds one at once
    await press('interval-star-5MIN')
    expect(screen.getByTestId('interval-fav-5MIN')).toBeTruthy()
    await press('interval-range-YTD')
    await settle()
    expect(pushes(CHART_TOPICS.command)).toEqual([{ cmd: 'range', id: 'YTD' }])
    expect(screen.queryByTestId('interval-sheet')).toBeNull()
  })

  test('Draw asks for the opposite of what the page said, and is selected only once the page says so', async () => {
    await setup()
    await open()
    await load()
    // disabled until the page is ready: nothing is asked of a page still building
    await press('chart-bar-draw')
    await settle()
    expect(pushes(CHART_TOPICS.command)).toEqual([])
    await ready()
    const state = (drawing: boolean) =>
      event({ name: 'chartState', state: { interval: '5m', chartType: 'candlestick', drawing } })
    const selected = () => screen.getByTestId('chart-bar-draw').props.accessibilityState.selected
    await state(false)
    expect(selected()).toBe(false)
    await press('chart-bar-draw')
    await settle()
    expect(pushes(CHART_TOPICS.command)).toEqual([{ cmd: 'drawing', on: true }])
    // asked, not yet said
    expect(selected()).toBe(false)
    await state(true)
    expect(selected()).toBe(true)
    await press('chart-bar-draw')
    await settle()
    expect(pushes(CHART_TOPICS.command)).toEqual([
      { cmd: 'drawing', on: true },
      { cmd: 'drawing', on: false },
    ])
    expect(selected()).toBe(true)
    // the rail's own tab or collapse button changed it on the page: the bar follows
    await state(false)
    expect(selected()).toBe(false)
    expect(mockRouter.push).not.toHaveBeenCalled()
  })

  test('Indicators asks the page to open its picker', async () => {
    await setup()
    await open()
    await load()
    // disabled until the page is ready: nothing is asked of a page still building
    await press('chart-bar-indicators')
    await settle()
    expect(pushes(CHART_TOPICS.command)).toEqual([])
    await ready()
    await press('chart-bar-indicators')
    await settle()
    expect(delivered).toContainEqual({
      kind: 'push',
      topic: CHART_TOPICS.command,
      payload: { cmd: 'open', panel: 'indicators' },
    })
    expect(pushes(CHART_TOPICS.command)).toHaveLength(1)
    expect(mockRouter.push).not.toHaveBeenCalled()
  })

  const TYPES = [
    { id: 'candlestick', label: 'Candles' },
    { id: 'heikin-ashi', label: 'Heikin Ashi' },
    { id: 'line', label: 'Line' },
  ]
  const stateWith = (chartType: string) => ({ interval: '5m', chartType, drawing: false })

  test("a chart type from More posts it and closes More; the mark follows the page's state", async () => {
    await setup()
    await open()
    await load()
    await ready(120, { chartTypes: TYPES })
    await event({ name: 'chartState', state: stateWith('candlestick') })
    await press('chart-bar-more')
    const selected = (id: string) => screen.getByTestId(id).props.accessibilityState.selected
    expect(selected('chart-more-type-CANDLESTICK')).toBe(true)
    await press('chart-more-type-HEIKIN-ASHI')
    await settle()
    expect(screen.queryByTestId('chart-more-sheet')).toBeNull()
    expect(pushes(CHART_TOPICS.command)).toEqual([{ cmd: 'chartType', id: 'heikin-ashi' }])
    // asked, not yet said: the mark moves when the page says so
    await press('chart-bar-more')
    expect(selected('chart-more-type-CANDLESTICK')).toBe(true)
    expect(selected('chart-more-type-HEIKIN-ASHI')).toBe(false)
    await event({ name: 'chartState', state: stateWith('heikin-ashi') })
    expect(selected('chart-more-type-HEIKIN-ASHI')).toBe(true)
    expect(selected('chart-more-type-CANDLESTICK')).toBe(false)
    expect(mockRouter.push).not.toHaveBeenCalled()
  })

  test('Settings, Objects and Go to date close More, then ask the page to open their panels', async () => {
    await setup()
    await open()
    await load()
    await ready()
    for (const [id, panel] of [
      ['chart-more-settings', 'settings'],
      ['chart-more-objects', 'objects'],
      ['chart-more-goto', 'dateNavigation'],
    ] as const) {
      await press('chart-bar-more')
      await press(id)
      await settle()
      expect(screen.queryByTestId('chart-more-sheet')).toBeNull()
      expect(pushes(CHART_TOPICS.command).at(-1)).toEqual({ cmd: 'open', panel })
    }
    expect(pushes(CHART_TOPICS.command)).toEqual([
      { cmd: 'open', panel: 'settings' },
      { cmd: 'open', panel: 'objects' },
      { cmd: 'open', panel: 'dateNavigation' },
    ])
  })

  test('Market depth from More opens depth, or goes back to the depth the chart was opened from', async () => {
    await setup()
    await open()
    await load()
    await ready()
    await press('chart-bar-more')
    await press('chart-more-depth')
    expect(screen.queryByTestId('chart-more-sheet')).toBeNull()
    expect(mockRouter.push).toHaveBeenLastCalledWith('/depth/NSE%3ARELIANCE')
    mockRouter.push.mockClear()
    await view?.unmount()

    mockStack.routes = [
      { name: '(tabs)' },
      { name: 'depth/[key]', params: { key: 'NSE:RELIANCE' } },
      { name: 'chart/[key]', params: { key: 'NSE:RELIANCE' } },
    ]
    try {
      await open()
      await load()
      await ready()
      await press('chart-bar-more')
      await press('chart-more-depth')
      expect(mockRouter.back).toHaveBeenCalledTimes(1)
      expect(mockRouter.push).not.toHaveBeenCalled()
      // another instrument's depth beneath: this one's is pushed
      mockStack.routes[1] = { name: 'depth/[key]', params: { key: 'NSE:INFY' } }
      await press('chart-bar-more')
      await press('chart-more-depth')
      expect(mockRouter.push).toHaveBeenLastCalledWith('/depth/NSE%3ARELIANCE')
    } finally {
      mockStack.routes = []
    }
    await pass(1_000)
    await view?.unmount()

    // an index has no depth
    await open(<ChartScreen initial={NIFTY_INDEX} />)
    await load()
    await ready()
    await press('chart-bar-more')
    expect(screen.getByTestId('chart-more-settings')).toBeTruthy()
    expect(screen.queryByTestId('chart-more-depth')).toBeNull()
    await pass(1_000)
  })

  test("Market depth follows 0.2.0's rule, by exchange: offered while the instrument's metadata is still out", async () => {
    // not in today's cache: its metadata waits for a `/symbol` read that has not come
    const symbol = gate()
    await setup({ 'POST /api/v1/symbol': symbol.route })
    try {
      await open(<ChartScreen initial={TCS} />)
      await load()
      await pass(3_000)
      await settle()
      expect(pushes(CHART_TOPICS.init)).toEqual([expect.objectContaining({ meta: null })])
      await ready()
      // no BUY or SELL without the metadata; depth is the exchange's to decide
      expect(screen.queryByTestId('chart-bar-buy')).toBeNull()
      await press('chart-bar-more')
      await press('chart-more-depth')
      expect(mockRouter.push).toHaveBeenLastCalledWith('/depth/NSE%3ATCS')
    } finally {
      symbol.open(
        success({ symbol: 'TCS', exchange: 'NSE', name: 'TCS LTD', lotsize: 1, tick_size: 0.1 }),
      )
      await pass(1_000)
    }
  })

  test("BUY from the bar opens the ticket the page's BUY opened: no type, lots in units, source chart (RF 3)", async () => {
    usePrefs.setState({
      oneTapDefaults: { ...PREFS_DEFAULTS.oneTapDefaults, fno: { product: 'NRML', qty: 2 } },
    })
    await setup({ 'POST /api/v1/placeorder': ok({ status: 'success', orderid: 'X1' }) })
    await open()
    await load()
    await ready()
    await press('chart-bar-buy')
    expect(mockRouter.push).toHaveBeenCalledTimes(1)
    expect(mockRouter.push).toHaveBeenLastCalledWith(
      ticketHref({
        exchange: 'NSE',
        symbol: 'RELIANCE',
        action: 'BUY',
        quantity: 1,
        source: 'chart',
      }),
    )
    await pass(1_000)

    // an F&O chart: One-tap trading's F&O quantity, 2 lots, is 130 units of a 65 lot
    await view?.unmount()
    await open(<ChartScreen initial={NIFTY_FUT} />)
    await load()
    await ready()
    await press('chart-bar-buy')
    expect(mockRouter.push).toHaveBeenLastCalledWith(
      ticketHref({
        exchange: 'NFO',
        symbol: NIFTY_FUT.symbol,
        action: 'BUY',
        quantity: 130,
        source: 'chart',
      }),
    )
    expect(mockRouter.push).toHaveBeenCalledTimes(2)
    expect(requests('placeorder')).toHaveLength(0)
    await pass(1_000)
  })

  test('with one-tap on, SELL from the bar places one MARKET order; a page marked custom code opens the ticket instead (RF 3)', async () => {
    usePrefs.setState({ chartOneTap: true })
    await setup({ 'POST /api/v1/placeorder': ok({ status: 'success', orderid: 'X1' }) })
    await open()
    await load()
    await ready()
    // one-tap's own reads at the mount take the read bucket's first tokens
    await pass(1_000)
    await press('chart-bar-sell')
    // a second tap inside the 120 ms guard is the same tap: the bar drops it, so one-tap never
    // sees it (its own busy guard would have said ONE_TAP_BUSY)
    await fireEvent.press(screen.getByTestId('chart-bar-sell'))
    expect(screen.queryByText(ONE_TAP_BUSY)).toBeNull()
    await pass(2_000)
    expect(screen.queryByText(ONE_TAP_BUSY)).toBeNull()
    expect(requests('placeorder')).toHaveLength(1)
    expect(requests('placeorder')[0]?.body).toMatchObject({
      exchange: 'NSE',
      symbol: 'RELIANCE',
      action: 'SELL',
      quantity: 1,
      pricetype: 'MARKET',
      strategy: 'mobile-chart',
    })
    expect(mockRouter.push).not.toHaveBeenCalled()

    // the web's setup lists an indicator module: the page holds the trader's own code
    await view?.unmount()
    chartSync = fakeChartSync()
    chartSync.answer = fakeSetup({
      modules: { indicators: [{ sha256: 'a'.repeat(64), file: 'vwap_bands.js' }], openscript: [] },
      customIds: { vwap_bands: 'vwap_bands.js' },
      customJs: true,
    })
    await open()
    await load()
    await pass(1_000)
    await ready()
    await press('chart-bar-sell')
    await pass(1_000)
    expect(mockRouter.push).toHaveBeenLastCalledWith(
      ticketHref({
        exchange: 'NSE',
        symbol: 'RELIANCE',
        action: 'SELL',
        quantity: 1,
        source: 'chart',
      }),
    )
    expect(requests('placeorder')).toHaveLength(1)
  })

  // Ruling V-R8: the bar is the only way to an order from the chart. The page sends no trade
  // since 0.3.0; one that comes anyway chooses no side, size or instrument of an order.
  test('a trade intent from the page (one-tap on) places nothing and opens no ticket; the bar still does', async () => {
    usePrefs.setState({ chartOneTap: true })
    await setup({ 'POST /api/v1/placeorder': ok({ status: 'success', orderid: 'X1' }) })
    await open()
    await load()
    await ready()
    await pass(1_000)
    const dropped = expectLog('warn', /\[chart\] a trade intent from the page was dropped$/)
    await intent({ inst: RELIANCE, type: 'trade', side: 'BUY', lots: 2 })
    await intent({ inst: RELIANCE, type: 'trade', side: 'SELL', lots: 9_999 })
    await pass(2_000)
    expect(requests('placeorder')).toHaveLength(0)
    expect(mockRouter.push).not.toHaveBeenCalled()
    expect(screen.queryByTestId('write-outcome-text')).toBeNull()
    // one line in 10 s, which names nothing of what was asked
    expect(dropped).toHaveLength(1)
    expect(dropped[0]).not.toMatch(/RELIANCE|BUY|SELL|9999|9,999/)
    await pass(10_000)
    await intent({ inst: RELIANCE, type: 'trade', side: 'BUY', lots: 1 })
    expect(dropped).toHaveLength(2)
    expect(requests('placeorder')).toHaveLength(0)

    // the bar's BUY: one MARKET order of One-tap trading's quantity
    await press('chart-bar-buy')
    await pass(2_000)
    expect(requests('placeorder')).toHaveLength(1)
    expect(requests('placeorder')[0]?.body).toMatchObject({
      action: 'BUY',
      quantity: 1,
      pricetype: 'MARKET',
    })
    expect(mockRouter.push).not.toHaveBeenCalled()
  })

  test('an index or an expired contract has no BUY or SELL (RF 3)', async () => {
    usePrefs.setState({ chartOneTap: true })
    await setup()
    await open(<ChartScreen initial={NIFTY_INDEX} />)
    await load()
    await ready()
    expect(screen.getByTestId('chart-bar-indicators')).toBeTruthy()
    for (const id of ['chart-bar-buy', 'chart-bar-sell', 'chart-bar-divider']) {
      expect(screen.queryByTestId(id)).toBeNull()
    }
    // no order goes here: the chip names no product
    expect(text('chart-onetap')).toBe('One-tap')
    await pass(1_000)

    await view?.unmount()
    await open(<ChartScreen initial={GONE} />)
    expect(screen.getByText('Expired or unknown')).toBeTruthy()
    expect(screen.queryByTestId('chart-bar')).toBeNull()
    expect(screen.queryByTestId('chart-bar-buy')).toBeNull()
    expect(screen.queryByTestId('chart-onetap')).toBeNull()
    expect(text('chart-overlay-symbol')).toBe(GONE.symbol)
  })

  test('the notices sit between the chart and the bar', async () => {
    chartSync = fakeChartSync({ status: { kind: 'synced', asOf: null } })
    chartSync.answer = null
    await setup({}, { feedMode: 'polling' })
    await open()
    const order = screen.container
      .queryAll((n) => ['chart-dom', 'chart-notices', 'chart-bar-strip'].includes(n.props.testID))
      .map((n) => n.props.testID)
    expect(order).toEqual(['chart-dom', 'chart-notices', 'chart-bar-strip'])
    const notices = screen.getByTestId('chart-notices')
    expect(within(notices).getByTestId('chart-polling-note')).toBeTruthy()
    // the chart setup line is More's now, not a notice
    expect(within(notices).queryByTestId('chart-setup-note')).toBeNull()
    expect(screen.queryByTestId('chart-setup-note')).toBeNull()
    // the connection badges ride in the overlay line, their words bound as its own (ux-bar G9)
    const polling = within(screen.getByTestId('chart-overlay-info')).getByTestId('badge-polling')
    expect(within(polling).getByText('Polling').props.maxFontSizeMultiplier).toBe(1.3)
    // the bar is inside the strip, and the strip is the last thing in the safe area
    expect(within(screen.getByTestId('chart-bar-strip')).getByTestId('chart-bar')).toBeTruthy()
  })

  // v3 boards "Chart / Live dark" and "Chart / Live light": the status bar's strip and the bar's
  // strip (with the gesture inset under it) on the canvas, the chart's area on the surface; the
  // polling note is the ToolFrame's note (CaEW).
  test('the screen wears the board: the canvas in the insets and under the bar, the chart on the surface', async () => {
    const look = chartScreenLook('dark')
    insets = { top: 24, bottom: 48, left: 0, right: 0 }
    try {
      await setup({}, { feedMode: 'polling' })
      await open()
      const flat = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style)
      expect(flat('chart-screen')).toMatchObject({
        backgroundColor: look.canvas,
        paddingTop: 24,
        paddingBottom: 48,
      })
      expect(flat('chart-area').backgroundColor).toBe(look.surface)
      // the loading cover is the chart's own ground until the page is ready
      expect(flat('chart-cover').backgroundColor).toBe(look.surface)
      expect(flat('chart-bar-strip')).toMatchObject({
        backgroundColor: look.canvas,
        paddingHorizontal: 8,
        paddingVertical: 4,
      })
      expect(flat('chart-polling-note')).toMatchObject({
        color: look.text3,
        fontSize: 12,
        lineHeight: 16,
        paddingHorizontal: 16,
        paddingVertical: 8,
      })
      await load()
      await ready()
      expect(screen.queryByTestId('chart-cover')).toBeNull()
      expect(flat('chart-area').backgroundColor).toBe(look.surface)
    } finally {
      insets = { top: 0, bottom: 0, left: 0, right: 0 }
    }
  })

  test("a closed page's message is the ToolFrame's blank: the alert icon, the message, Reload", async () => {
    const look = chartScreenLook('dark')
    await setup()
    await open()
    await load()
    await ready()
    await gone()
    const blank = screen.getByTestId('chart-blank')
    expect(StyleSheet.flatten(blank.props.style)).toMatchObject({
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 16,
    })
    // the icon comes first (the test's symbol mock keeps only its testID; its tint, text 3, is
    // pinned in ChartScreen.look.test)
    const icon = screen.getByTestId('chart-blank-icon', { includeHiddenElements: true })
    expect(blank.children[0]).toBe(icon)
    const title = screen.getByTestId('chart-blank-title')
    expect(textOf(title)).toBe(GONE_COPY)
    expect(StyleSheet.flatten(title.props.style)).toMatchObject({
      color: look.text,
      fontSize: 16,
      lineHeight: 24,
      fontWeight: '500',
      textAlign: 'center',
    })
    expect(within(blank).getByTestId('chart-reload')).toBeTruthy()
    // Back stays over the blank
    expect(screen.getByTestId('chart-back')).toBeTruthy()
  })
})

describe('symbol', () => {
  test('a symbol intent switches the instrument without a remount', async () => {
    await setup({
      'POST /api/v1/orderbook': book([
        order(),
        order({ orderid: 'I1', symbol: 'INFY', price: 1500 }),
      ]),
      'POST /api/v1/positionbook': success([
        position(),
        position({ symbol: 'INFY', quantity: '-5', average_price: '1490' }),
      ]),
    })
    await open()
    await load()
    await ready()
    const before = delivered.length

    await intent({ inst: INFY, type: 'symbol' })
    expect(mockRouter.setParams).toHaveBeenCalledWith({ key: 'NSE%3AINFY' })
    expect(mockDom.mounts).toBe(1)
    expect(text('chart-overlay-symbol')).toBe('INFY')
    expect(text('chart-bar-symbol')).toBe('INFY')
    const after = delivered.slice(before)
    const topics = after.flatMap((m) => (m.kind === 'push' ? [m.topic] : []))
    expect(topics).toEqual([CHART_TOPICS.meta, CHART_TOPICS.orders, CHART_TOPICS.positions])
    expect(pushes(CHART_TOPICS.meta).at(-1)).toMatchObject({ exchange: 'NSE', symbol: 'INFY' })
    expect(pushes(CHART_TOPICS.orders).at(-1)).toEqual([
      { id: 'I1', side: 'BUY', type: 'LIMIT', qty: 1, price: 1500, trigger: null },
    ])
    expect(pushes(CHART_TOPICS.positions).at(-1)).toEqual([{ product: 'CNC', net: -5, avg: 1490 }])

    // the chart acts on INFY now: an intent still naming RELIANCE opens nothing
    await intent({ inst: RELIANCE, type: 'depth' })
    expect(text('toast')).toBe(WRONG_SYMBOL)
    expect(mockRouter.push).not.toHaveBeenCalled()
    await intent({ inst: INFY, type: 'depth' })
    expect(mockRouter.push).toHaveBeenLastCalledWith('/depth/NSE%3AINFY')

    // an exchange the app does not know is not switched to
    await intent({ inst: { exchange: 'NASDAQ', symbol: 'AAPL' }, type: 'symbol' })
    expect(mockRouter.setParams).toHaveBeenCalledTimes(1)
    expect(text('chart-overlay-symbol')).toBe('INFY')
  })

  test('the symbol button opens search for this chart; a pick asks the page to show it, and the screen follows its symbol intent', async () => {
    await setup({
      'POST /api/v1/symbol': success({
        symbol: 'TCS',
        exchange: 'NSE',
        name: 'TCS LTD',
        lotsize: 1,
        tick_size: 0.1,
      }),
    })
    await open()
    await load()
    await ready()
    // the symbol reads as it shows, and says what it does
    expect(screen.getByTestId('chart-bar-symbol')).toHaveProp('accessibilityHint', SYMBOL_HINT)
    await press('chart-bar-symbol')
    const href = String(mockRouter.push.mock.calls.at(-1)?.[0])
    const token = /^\/search\?pick=(.*)$/.exec(href)?.[1] ?? ''
    expect(token).toMatch(PICK_TOKEN)
    expect(href).toBe(searchHref({ pick: token }))
    expect(pushes(CHART_TOPICS.command)).toEqual([])

    // search hands the pick back: the page is asked to show it, and nothing else changes yet
    await act(async () => void expect(deliverSymbolPick(token, TCS)).toBe(true))
    await settle()
    expect(pushes(CHART_TOPICS.command)).toEqual([{ cmd: 'symbol', inst: TCS }])
    expect(text('chart-overlay-symbol')).toBe('RELIANCE')
    expect(mockRouter.setParams).not.toHaveBeenCalled()
    // a token is good for one pick
    expect(deliverSymbolPick(token, INFY)).toBe(false)

    // the page shows it and says so: the screen follows, on the same page
    await intent({ inst: TCS, type: 'symbol' })
    await settle()
    expect(text('chart-overlay-symbol')).toBe('TCS')
    expect(text('chart-bar-symbol')).toBe('TCS')
    expect(mockRouter.setParams).toHaveBeenCalledWith({ key: 'NSE%3ATCS' })
    expect(mockDom.mounts).toBe(1)

    // the button again: a new token, and only the newest is waited on
    await press('chart-bar-symbol')
    const second = /pick=(.*)$/.exec(String(mockRouter.push.mock.calls.at(-1)?.[0]))?.[1] ?? ''
    await press('chart-bar-symbol')
    const third = /pick=(.*)$/.exec(String(mockRouter.push.mock.calls.at(-1)?.[0]))?.[1] ?? ''
    expect(new Set([token, second, third]).size).toBe(3)
    expect(deliverSymbolPick(second, INFY)).toBe(false)
    // the instrument already on screen asks the page nothing
    await act(async () => void expect(deliverSymbolPick(third, TCS)).toBe(true))
    await settle()
    expect(pushes(CHART_TOPICS.command)).toHaveLength(1)
  })

  test('the symbol is a button only on a ready page: before then a pick would ask a page that cannot show it', async () => {
    await setup()
    await open()
    await load()
    // loading: the symbol reads as it shows, and a press opens no search
    const symbol = () => screen.getByTestId('chart-bar-symbol')
    expect(symbol()).toHaveTextContent('RELIANCE')
    expect(symbol()).not.toHaveProp('accessibilityRole', 'button')
    expect(symbol()).not.toHaveProp('accessibilityHint', SYMBOL_HINT)
    await fireEvent.press(symbol())
    await pass(20)
    expect(mockRouter.push).not.toHaveBeenCalled()

    await ready()
    expect(symbol()).toHaveProp('accessibilityRole', 'button')
    await press('chart-bar-symbol')
    expect(String(mockRouter.push.mock.calls.at(-1)?.[0])).toMatch(/^\/search\?pick=/)
  })

  test('a pick after the chart has closed goes nowhere', async () => {
    const s = await setup()
    await open()
    await load()
    await ready()
    await press('chart-bar-symbol')
    const token = /pick=(.*)$/.exec(String(mockRouter.push.mock.calls.at(-1)?.[0]))?.[1] ?? ''
    expect(token).toMatch(PICK_TOKEN)
    // the chart is closed; the app's shell stays
    await view?.rerender(tree(s, null))
    await pass(20)
    expect(screen.queryByTestId('chart-screen')).toBeNull()
    // search finds nobody waiting, and opens the instrument sheet instead
    expect(deliverSymbolPick(token, INFY)).toBe(false)
    expect(pushes(CHART_TOPICS.command)).toEqual([])
  })
})

describe('chart sync', () => {
  const MOD = 'a'.repeat(64)
  const WITH_MODULE = fakeSetup({
    modules: { indicators: [{ sha256: MOD, file: 'vwap_bands.js' }], openscript: [] },
    customIds: { vwap_bands: 'vwap_bands.js' },
    customJs: true,
  })

  /** A storage message from the page, answered by the host's handler. */
  async function store(op: 'set' | 'remove', key: string) {
    const m =
      op === 'set'
        ? ({ v: 1, kind: 'storage', op, key, value: '{}' } as const)
        : ({ v: 1, kind: 'storage', op, key } as const)
    let reply: DomReply | undefined
    await act(async () => {
      reply = await host().handlers.storage?.(m)
    })
    await pass(20)
    return reply
  }
  /** A GET of the page's own, as it asks native for a module. */
  async function getNative(rid: number, path: string) {
    let reply: DomReply | undefined
    await act(async () => {
      reply = await host().handlers.request?.(
        { v: 1, kind: 'request', rid, method: 'GET', path },
        new AbortController().signal,
      )
    })
    return reply
  }

  test('prepareChart is one more source: awaited in the window, its setup in chart.init; chartMounted held and released', async () => {
    chartSync = fakeChartSync({ epoch: 3 })
    chartSync.answer = 'gate'
    await setup()
    await open()
    expect(chartSync.mounted()).toBe(1)
    // the page's storage is the sync's handler for the epoch it is posted under
    expect(chartSync.handlerEpochs.at(-1)).toBe(3)
    await load()
    expect(chartSync.prepared).toEqual([RELIANCE])
    // every other source is in at once (today's instrument cache): the setup holds the init
    await pass(1_000)
    expect(pushes(CHART_TOPICS.init)).toEqual([])
    const posted = fakeSetup({ epoch: 3, customIds: { ema: 'my_ema.js' } })
    await act(async () => chartSync?.open(posted))
    await settle()
    const [init] = pushes(CHART_TOPICS.init) as ChartInit[]
    expect(init?.setup).toEqual(posted)
    expect(init?.inst).toEqual(RELIANCE)
    expect(pushes(CHART_TOPICS.init)).toHaveLength(1)

    await store('set', 'oac-widget:chart:state')
    expect(chartSync.storage.map((x) => x.epoch)).toEqual([3])
    await view?.unmount()
    expect(chartSync.mounted()).toBe(0)
  })

  test('a setup still out when the 3 s window ends holds the init until it comes: it has no fallback', async () => {
    chartSync = fakeChartSync()
    chartSync.answer = 'gate'
    await setup()
    await open()
    await load()
    await pass(3_500)
    await settle()
    expect(pushes(CHART_TOPICS.init)).toEqual([])
    await act(async () => chartSync?.open(null))
    await settle()
    // prepareChart answered null (this profile has no setup): the init says so
    expect(pushes(CHART_TOPICS.init)).toEqual([expect.objectContaining({ setup: null })])
  })

  test('an epoch change while the page is mounted starts a new page once, posted under the new epoch', async () => {
    chartSync = fakeChartSync({ epoch: 1 })
    await setup()
    await open()
    await load()
    await ready()
    expect(mockDom.mounts).toBe(1)
    // the cold start's apply lands while the chart is on screen
    await act(async () => chartSync?.set({ epoch: 2 }))
    await settle()
    expect(mockDom.mounts).toBe(2)
    expect(chartSync.handlerEpochs.at(-1)).toBe(2)
    expect(screen.queryByTestId('chart-ready')).toBeNull()
    await load()
    expect(chartSync.prepared).toHaveLength(2)
    expect(pushes(CHART_TOPICS.init)).toHaveLength(1)
    // a change that is not the epoch's mounts nothing
    await act(async () => chartSync?.set({ status: { kind: 'synced', asOf: T0 } }))
    await settle()
    expect(mockDom.mounts).toBe(2)
    await store('set', 'oac-widget:chart:state')
    expect(chartSync.storage.map((x) => x.epoch)).toEqual([2])
  })

  test('a first load that failed while hidden, then an epoch change, builds the new epoch once: back in front makes no third page', async () => {
    chartSync = fakeChartSync({ epoch: 1 })
    chartSync.answer = fakeSetup({ epoch: 1 })
    await setup()
    await open()
    await load()
    await setFocus(false)
    // its requests waited for the chart, and timed out: it loads again once back in front
    const failed = expectLog('warn', /\[chart\] the chart did not load: timed out$/)
    await event({ name: 'error', message: 'timed out', load: true })
    expect(failed).toHaveLength(1)
    expect(screen.queryByText(TIMEOUT_COPY)).toBeNull()
    expect(mockDom.mounts).toBe(1)

    // an apply moved the epoch meanwhile: that is the new page the failed load needed
    chartSync.answer = fakeSetup({ epoch: 2 })
    await act(async () => chartSync?.set({ epoch: 2 }))
    await settle()
    expect(mockDom.mounts).toBe(2)
    await setFocus(true)
    await settle()
    expect(mockDom.mounts).toBe(2)
    await load()
    await settle()
    expect(pushes(CHART_TOPICS.init)).toEqual([
      expect.objectContaining({ setup: expect.objectContaining({ epoch: 2 }) }),
    ])
  })

  test("an old page's late event or socket message is dropped once a new page has the outbox", async () => {
    chartSync = fakeChartSync({ epoch: 1 })
    chartSync.answer = fakeSetup({ epoch: 1 })
    await setup()
    await open()
    await load()
    await ready()
    await subscribed(1)
    const old = host()
    chartSync.answer = fakeSetup({ epoch: 2 })
    await act(async () => chartSync?.set({ epoch: 2 }))
    await settle()
    expect(mockDom.mounts).toBe(2)
    await load()
    await settle()
    await ready()
    await subscribed(1)
    expect(holds[1]).toBe(1)
    expect(pushes(CHART_TOPICS.init)).toHaveLength(1)

    // the old page's 'loaded' would let go of what the new page holds and queue it a second init;
    // its socket would reach the new page's outbox, and its close would end the new page's
    // socket of the same id
    await act(async () => old.handlers.event?.({ v: 1, kind: 'event', name: 'loaded' }))
    await act(async () =>
      old.handlers.socket?.({ v: 1, kind: 'socket', sid: 2, op: 'open', url: DOM_WS_URL }),
    )
    await act(async () => old.handlers.socket?.({ v: 1, kind: 'socket', sid: 1, op: 'close' }))
    await pass(3_500)
    await settle()
    expect(pushes(CHART_TOPICS.init)).toHaveLength(1)
    expect(socketEvents(2)).toEqual([])
    expect(holds[1]).toBe(1)
    expect(screen.getByTestId('chart-ready')).toBeTruthy()

    // the new page's own still go through
    await sock(1, { op: 'close' })
    expect(holds[1]).toBe(0)
  })

  test("a remount while the first page still loads gives the new page its own 20 s, not what is left of the first's", async () => {
    chartSync = fakeChartSync({ epoch: 1 })
    // a deep-linked chart whose setup waits in prepareChart for the cold start's apply
    chartSync.answer = 'gate'
    await setup()
    await open()
    await load()
    await pass(15_000)
    expect(screen.queryByText(TIMEOUT_COPY)).toBeNull()
    await act(async () => {
      chartSync?.set({ epoch: 2 })
      // the first page's answer comes after it was replaced: dropped
      chartSync?.open(null)
    })
    await settle()
    expect(mockDom.mounts).toBe(2)
    expect(pushes(CHART_TOPICS.init)).toEqual([])
    // the first page's 20 s are over, and the new one is still booting
    await pass(CHART_READY_TIMEOUT_MS - 1_000)
    expect(screen.queryByText(TIMEOUT_COPY)).toBeNull()
    expect(screen.getByTestId('chart-dom')).toBeTruthy()
    await load()
    await act(async () => chartSync?.open(fakeSetup({ epoch: 2 })))
    await settle()
    expect(pushes(CHART_TOPICS.init)).toHaveLength(1)
    // its own 20 s still bound it
    await pass(1_000)
    expect(screen.getByText(TIMEOUT_COPY)).toBeTruthy()
  })

  test.each([
    ["the old load's 3 s wait ends", () => pass(3_000)],
    [
      'a source of the init changes',
      async () => {
        await act(async () =>
          usePrefs.setState({
            oneTapDefaults: {
              ...usePrefs.getState().oneTapDefaults,
              equity: { product: 'MIS', qty: 40 },
            },
          }),
        )
        await settle()
      },
    ],
  ])(
    'after the remount the new page is sent only its own init, though %s before it loads',
    async (_, meanwhile) => {
      chartSync = fakeChartSync({ epoch: 1 })
      chartSync.answer = fakeSetup({ epoch: 1, revision: 7 })
      await setup()
      await open()
      await load()
      expect(pushes(CHART_TOPICS.init)).toEqual([
        expect.objectContaining({ setup: expect.objectContaining({ epoch: 1, revision: 7 }) }),
      ])
      // the apply lands before the first page's 3 s wait is over
      chartSync.answer = fakeSetup({ epoch: 2, revision: 8 })
      await act(async () => chartSync?.set({ epoch: 2 }))
      await settle()
      expect(mockDom.mounts).toBe(2)
      await meanwhile()
      // nothing waits for the new page before it has loaded
      expect(host().outbox.stats().queued).toBe(0)
      await load()
      await settle()
      expect(pushes(CHART_TOPICS.init)).toEqual([
        expect.objectContaining({ setup: expect.objectContaining({ epoch: 2, revision: 8 }) }),
      ])
    },
  )

  test("without a provider chart.init has no setup, the storage is today's and no line shows", async () => {
    await setup()
    await open()
    await load()
    const [init] = pushes(CHART_TOPICS.init) as ChartInit[]
    expect(init).toBeDefined()
    expect(init && 'setup' in init).toBe(false)
    await press('chart-bar-more')
    expect(screen.getByTestId('chart-more-settings')).toBeTruthy()
    expect(screen.queryByTestId('chart-setup-note')).toBeNull()
    await press('chart-more-settings')
    // the chart's own store: a preference by its widget key, in this profile's storage
    expect(await store('set', 'oac-widget:chart:state')).toEqual({ status: 204, body: null })
    expect(await services?.storage.names('chartPrefs:')).toEqual([
      'chartPrefs:oac-widget:chart:state',
    ])
    // the native routes are absent
    expect(await getNative(1, `/native/chart-module/${MOD}`)).toMatchObject({ status: 403 })
  })

  test('a listed indicator module marks the page before its init: BUY and SELL from the bar open the ticket with one-tap on, a link is refused, ready clears nothing', async () => {
    usePrefs.setState({
      chartOneTap: true,
      oneTapDefaults: { ...PREFS_DEFAULTS.oneTapDefaults, equity: { product: 'CNC', qty: 2 } },
    })
    chartSync = fakeChartSync()
    chartSync.answer = WITH_MODULE
    await setup({ 'POST /api/v1/placeorder': ok({ status: 'success', orderid: 'X1' }) })
    await open()
    await load()
    // one-tap's own reads at the mount take the read bucket's first tokens: the intervals wait
    await pass(1_000)
    expect(pushes(CHART_TOPICS.init)).toEqual([expect.objectContaining({ setup: WITH_MODULE })])
    // marked before its ready: the host refuses the page's links (DomHost toasts the sentence:
    // domHost.test.tsx), and the bar has no BUY or SELL until the page is ready
    expect(host().linkPolicy?.()).toBe(LINKS_OFF_COPY)
    expect(screen.queryByTestId('chart-bar-buy')).toBeNull()

    // the page's ready claims no custom code: the mark stays
    await ready()
    await press('chart-bar-buy')
    await pass(1_000)
    expect(mockRouter.push).toHaveBeenLastCalledWith(
      '/order/new?exchange=NSE&symbol=RELIANCE&action=BUY&quantity=2&source=chart',
    )
    await pass(2_000)
    await press('chart-bar-sell')
    await pass(1_000)
    expect(mockRouter.push).toHaveBeenLastCalledWith(
      '/order/new?exchange=NSE&symbol=RELIANCE&action=SELL&quantity=2&source=chart',
    )
    expect(requests('placeorder')).toHaveLength(0)
    expect(host().linkPolicy?.()).toBe(LINKS_OFF_COPY)
  })

  test('a module request marks a page whose setup listed none; with nothing listed or asked, links and one-tap are as before', async () => {
    usePrefs.setState({ chartOneTap: true })
    chartSync = fakeChartSync()
    chartSync.modules = { indicator: { [MOD]: 'export default () => {}' } }
    await setup({ 'POST /api/v1/placeorder': ok({ status: 'success', orderid: 'X1' }) })
    await open()
    await load()
    await ready()
    expect(host().linkPolicy?.()).toBeNull()
    await press('chart-bar-buy')
    await pass(2_000)
    // one-tap placed it: no ticket
    expect(mockRouter.push).not.toHaveBeenCalled()
    expect(requests('placeorder')).toHaveLength(1)

    expect(await getNative(9, `/native/chart-module/${MOD}`)).toEqual({
      status: 200,
      body: 'export default () => {}',
    })
    expect(host().linkPolicy?.()).toBe(LINKS_OFF_COPY)
    await pass(2_000)
    await press('chart-bar-buy')
    await pass(1_000)
    expect(mockRouter.push).toHaveBeenLastCalledWith(
      '/order/new?exchange=NSE&symbol=RELIANCE&action=BUY&quantity=1&source=chart',
    )
    expect(requests('placeorder')).toHaveLength(1)
  })

  test("order frames reach the page only for the instrument of the chart's history request", async () => {
    chartSync = fakeChartSync()
    await setup()
    await open()
    await load()
    await subscribed(0)
    await send(0, { action: 'subscribe_orders' })
    const history = (symbol: string) =>
      request(1, '/api/v1/history', {
        symbol,
        exchange: 'NSE',
        interval: 'D',
        start_date: '2026-11-01',
        end_date: DAY,
      })
    const emit = (symbol: string) =>
      services?.orderEvents.emit({
        t: 'order_update',
        orderid: symbol,
        symbol,
        exchange: 'NSE',
        order_status: 'open',
      } as never)
    const orderIds = () =>
      socketEvents(0).flatMap((m) => {
        if (m.event !== 'message') return []
        const f = JSON.parse(m.data) as { type?: string; orderid?: string }
        return f.type === 'order_update' ? [f.orderid] : []
      })
    const first = history('INFY')
    await pass(1_000)
    expect(first.reply?.status).toBe(200)
    await act(async () => {
      emit('INFY')
      emit('SBIN')
    })
    await settle()
    expect(orderIds()).toEqual(['INFY'])
    const second = history('SBIN')
    await pass(1_000)
    expect(second.reply?.status).toBe(200)
    await act(async () => {
      emit('INFY')
      emit('SBIN')
    })
    await settle()
    expect(orderIds()).toEqual(['INFY', 'SBIN'])
  })

  test('the line, the hint after a change made here and its return; the sheet; the ready log line', async () => {
    chartSync = fakeChartSync({
      status: { kind: 'synced', asOf: null },
      report: {
        drawingsLeftOnWeb: 2,
        skippedModules: [
          { file: 'oi_feed.js', reason: 'contains_credential', credential: 'api_key' },
        ],
      },
    })
    chartSync.answer = fakeSetup({ customIds: { oi_feed: 'oi_feed.js', ema: 'my_ema.js' } })
    await setup()
    await open()
    expect(screen.queryByTestId('chart-setup-note')).toBeNull()
    await press('chart-bar-more')
    expect(text('chart-setup-note')).toBe(SETUP_COPY.synced)
    await load()
    // a write before ready is the page building itself: no hint
    await store('set', 'oac-widget:chart:state')
    expect(text('chart-setup-note')).toBe(SETUP_COPY.synced)
    const opened = expectLog('info', /\[chart\] open \d+ ms, bars 120, csp on, customjs off$/)
    await event({
      name: 'ready',
      info: {
        bars: 120,
        indicators: 112,
        mobile: true,
        csp: true,
        customJs: 'off',
        dropped: [
          { id: 'oi_feed', reason: 'custom_js_off' },
          { id: 'ema', reason: 'module_not_loaded', file: 'my_ema.js' },
        ],
      },
    })
    expect(opened).toHaveLength(1)

    // a drawing made here: the hint for 4 s, then the line again
    await store('set', 'oac-widget:chart:drawings:NSE:RELIANCE')
    expect(text('chart-setup-note')).toBe(SETUP_COPY.hint)
    await pass(HINT_MS - 100)
    expect(text('chart-setup-note')).toBe(SETUP_COPY.hint)
    await pass(200)
    expect(text('chart-setup-note')).toBe(SETUP_COPY.synced)
    // a key that is not the web's setup (the phone's own shortcuts) gives no hint
    await store('set', 'oac-widget:chart:keymap')
    expect(text('chart-setup-note')).toBe(SETUP_COPY.synced)
    await store('remove', 'oac-widget:chart:drawings:NSE:RELIANCE')
    expect(text('chart-setup-note')).toBe(SETUP_COPY.hint)

    // the tap closes More, then opens the sheet
    await press('chart-setup-note')
    expect(screen.queryByTestId('chart-more-sheet')).toBeNull()
    expect(screen.getByTestId('chart-setup-sheet')).toBeTruthy()
    expect(screen.getAllByTestId('chart-setup-dropped').map((n) => textOf(n))).toEqual([
      'oi_feed (holds one of your saved keys or tokens, so OpenAlgo did not send it)',
      'ema (comes from your indicator my_ema.js, which this phone does not run)',
    ])
    expect(text('chart-setup-left')).toBe('Drawings on 2 instruments stayed on OpenAlgo web.')
    await press('chart-setup-sheet-close')
    expect(screen.queryByTestId('chart-setup-sheet')).toBeNull()
  })

  // Ruling V-R10: the page opens with its rail folded and sends that fold's save before its ready.
  // Native's store may finish it after ready: whether a write is the trader's is decided as it
  // comes, so the page's own opening writes never show the hint.
  test('a write the page sent before its ready is not a change made here, however late native stores it', async () => {
    chartSync = fakeChartSync({ status: { kind: 'synced', asOf: null } })
    chartSync.answer = fakeSetup()
    // native's store takes its time: each set lands when the test says
    const handlerOf = chartSync.storageHandler
    const landing: Array<() => void> = []
    chartSync.storageHandler = (epoch) => {
      const h = handlerOf(epoch)
      return async (m) => {
        if (m.op === 'set') await new Promise<void>((r) => landing.push(r))
        return h(m)
      }
    }
    await setup()
    await open()
    await load()
    await press('chart-bar-more')
    /** A set of the page's state, as it comes; the function it returns lands it. */
    const write = () => {
      const reply = host().handlers.storage?.({
        v: 1,
        kind: 'storage',
        op: 'set',
        key: 'oac-widget:chart:state',
        value: '{}',
      })
      return async () => {
        await act(async () => {
          landing.shift()?.()
          await reply
        })
        await pass(20)
      }
    }
    // the opening fold's save: sent before ready, stored after it
    const land = write()
    await ready()
    await land()
    expect(text('chart-setup-note')).toBe(SETUP_COPY.synced)
    // the same write sent once the page is ready is the trader's
    await write()()
    expect(text('chart-setup-note')).toBe(SETUP_COPY.hint)
  })

  test('no line opens a sign-in: a line without a sheet does nothing on a tap and pushes no route', async () => {
    chartSync = fakeChartSync({ status: { kind: 'no_scope', message: null } })
    chartSync.answer = null
    await setup()
    await open()
    await press('chart-bar-more')
    expect(text('chart-setup-note')).toBe(SETUP_COPY.noScope)
    mockRouter.push.mockClear()
    await press('chart-setup-note')
    // a line without a sheet leaves More as it was
    expect(screen.getByTestId('chart-more-sheet')).toBeTruthy()
    expect(screen.queryByTestId('chart-setup-sheet')).toBeNull()
    expect(mockRouter.push).not.toHaveBeenCalled()
    // the API key offer and its "Not now" are gone
    expect(screen.queryByTestId('chart-setup-offer-dismiss')).toBeNull()
  })
})
