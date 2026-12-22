import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react-native'
import type { ReactElement } from 'react'
import {
  AccessibilityInfo,
  Dimensions,
  Keyboard,
  Platform,
  ScrollView,
  StyleSheet,
} from 'react-native'
import { withTiming } from 'react-native-reanimated'
import { type EdgeInsets, SafeAreaInsetsContext } from 'react-native-safe-area-context'
import type { DeviceScope } from '~/core/auth/contract'
import type { Capabilities } from '~/core/capabilities/gates'
import { usePrefs } from '~/core/config/prefs'
import { createProfileRepo, type ServerProfile } from '~/core/config/profile'
import { clearLogs, getLogLines } from '~/core/log/logger'
import { istDate } from '~/core/realtime/marketHours'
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
import { ARB_MAX_LIVE } from '~/market/arbitrage/spread'
import type { MasterRow } from '~/market/master/db'
import { createMemoryMasterDb } from '~/market/master/memoryDb'
import { LEGGING_RISK } from '~/market/orders/basket'
import { VIEW_ONLY_REASON } from '~/market/tradeAccess'
import { TradingProvider } from '~/market/trading'
import { buttonOffLook } from '~/ui/Button'
import { contrastRatio } from '~/ui/contrast'
import { ToastHost } from '~/ui/Toast'
import { withAlpha } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import funds from '../../../test/fixtures/openalgo-docs/funds.json'
import margin from '../../../test/fixtures/openalgo-docs/margin.json'
import { keepExpectedLogs } from '../../../test/helpers/consoleLogs'
import {
  type Route,
  type ScriptedReply,
  type ScriptedRequest,
  scriptedFetch,
} from '../../../test/helpers/fakeFetch'
import { AUTH_OK, fakeSockets, PONG } from '../../../test/helpers/fakeSocket'
import { memoryKV } from '../../../test/helpers/memoryKV'
import { bearerOf, signedIn } from '../../../test/helpers/signedIn'
import { ArbitrageScreen } from '.'
import { rowColumns } from './components/SpreadRow'
import { FLASH_MS, flashTint, NO_QUOTE } from './components/TradeSheet'
import { DOWNLOADING, NO_MASTER, NO_MATCH } from './screens/ArbitrageScreen'

/** Whether the screen is in front (focused, the app active), as the test sets it. */
const mockActive = { on: true, subs: new Set<() => void>() }
jest.mock('~/core/realtime/useScreenActive', () => ({
  useScreenActive: () =>
    require('react').useSyncExternalStore(
      (fn: () => void) => {
        mockActive.subs.add(fn)
        return () => mockActive.subs.delete(fn)
      },
      () => mockActive.on,
    ),
}))
const mockRouter = { back: jest.fn(), push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() }
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  usePreventRemove: () => {},
}))
// The sheet's slide is checked by whether it starts (the mock's shared values reset each render).
jest.mock('react-native-reanimated', () => {
  const mock = require('react-native-reanimated/mock')
  return { ...mock, withTiming: jest.fn(mock.withTiming) }
})
jest.mock('expo-local-authentication', () => ({
  SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
  authenticateAsync: jest.fn(),
  getEnrolledLevelAsync: jest.fn(),
}))
// FlashList measures native layout, which jest has none of: this stand-in renders the window of
// rows the test scrolls to, tells the screen they are in view as FlashList does, and records
// what the screen asked of it.
const mockList = {
  start: 0,
  count: 12,
  subs: new Set<() => void>(),
  props: null as Record<string, unknown> | null,
  scrollToOffset: jest.fn(),
}
jest.mock('@shopify/flash-list', () => {
  const React = require('react')
  const { View } = require('react-native')
  type MockListProps = {
    ref?: unknown
    testID?: string
    data: string[]
    keyExtractor: (item: string, i: number) => string
    renderItem: (info: { item: string; index: number }) => unknown
    onViewableItemsChanged?: (info: unknown) => void
  }
  function FlashList(p: MockListProps) {
    const at = React.useSyncExternalStore(
      (fn: () => void) => {
        mockList.subs.add(fn)
        return () => mockList.subs.delete(fn)
      },
      () => `${mockList.start}/${mockList.count}`,
    )
    React.useImperativeHandle(p.ref, () => ({ scrollToOffset: mockList.scrollToOffset }))
    mockList.props = p as unknown as Record<string, unknown>
    const items = p.data.slice(mockList.start, mockList.start + mockList.count)
    const shown = items.join('\n')
    React.useEffect(() => {
      p.onViewableItemsChanged?.({
        viewableItems: shown
          .split('\n')
          .filter((x: string) => x !== '')
          .map((item: string, i: number) => ({
            item,
            index: mockList.start + i,
            isViewable: true,
          })),
        changed: [],
      })
    }, [shown, at])
    return React.createElement(
      View,
      { testID: p.testID },
      items.map((item, i) =>
        React.createElement(
          React.Fragment,
          { key: p.keyExtractor(item, i) },
          p.renderItem({ item, index: mockList.start + i }),
        ),
      ),
    )
  }
  return { FlashList }
})

const ORIGIN = 'https://algo.example.com'
const HOME = 'http://192.168.1.20:5000'
const PID = 'p0123456789ab'
// Tue 24 Nov 2026, 10:00 IST: NFO and MCX are open.
const T0 = Date.UTC(2026, 10, 24, 4, 30)
const INSETS: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 }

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

// --- The universe: 300 NFO underlyings and 2 on MCX, three futures each (906 symbols) ---------
const NFO_EXPIRIES = ['29-DEC-26', '26-JAN-27', '23-FEB-27']
/** NIFTY's near month expires on Thursday: its sheet says so. */
const NIFTY_EXPIRIES = ['26-NOV-26', '29-DEC-26', '26-JAN-27']
const MCX_EXPIRIES = ['03-DEC-26', '05-JAN-27', '05-FEB-27']
const NAMED = ['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'NIFTYNXT50']
const STOCKS = Array.from({ length: 296 }, (_, i) => `STK${String(i + 1).padStart(3, '0')}`)
/** A stock nobody quotes: its rows have no data. */
const SILENT = 'STK296'
const symbolOf = (name: string, expiry: string) => `${name}${expiry.replace(/-/g, '')}FUT`
const fut = (exchange: string, name: string, expiry: string, lotsize: number, tick: number) => ({
  symbol: symbolOf(name, expiry),
  name,
  exchange,
  expiry,
  strike: 0,
  lotsize,
  tick,
  itype: 'FUT',
  underlying: name,
})
const NFO_ROWS: MasterRow[] = [...NAMED, ...STOCKS].flatMap((name) =>
  (name === 'NIFTY' ? NIFTY_EXPIRIES : NFO_EXPIRIES).map((e) =>
    fut('NFO', name, e, name === 'NIFTY' ? 65 : 30, name === 'NIFTY' ? 0.1 : 0.05),
  ),
)
const MCX_ROWS: MasterRow[] = ['GOLD', 'CRUDEOIL'].flatMap((name) =>
  MCX_EXPIRIES.map((e) => fut('MCX', name, e, name === 'GOLD' ? 1 : 100, 1)),
)
const SYMBOLS = NFO_ROWS.length + MCX_ROWS.length

/** Each leg's bid and ask. NIFTY's near-next spread: 26,180.10 − 26,012.80 = +167.30. */
const BOOK: Record<string, { bid: number; ask: number }> = {
  NIFTY26NOV26FUT: { bid: 26012, ask: 26012.8 },
  NIFTY29DEC26FUT: { bid: 26180.1, ask: 26180.9 },
  NIFTY26JAN27FUT: { bid: 26350, ask: 26351 },
  GOLD03DEC26FUT: { bid: 132455, ask: 132457 },
  GOLD05JAN27FUT: { bid: 133100, ask: 133104 },
  GOLD05FEB27FUT: { bid: 133800, ask: 133806 },
}
/** Every other leg: the near at 1,000 + 10n, the later months a little richer by name. */
function quoteOf(symbol: string): { bid: number; ask: number; ltp: number } | null {
  if (symbol.startsWith(SILENT)) return null
  const fixed = BOOK[symbol]
  if (fixed) return { ...fixed, ltp: (fixed.bid + fixed.ask) / 2 }
  const name = symbol.replace(/\d{2}[A-Z]{3}\d{2}FUT$/, '')
  const n = STOCKS.indexOf(name) + 1 || NAMED.indexOf(name) * 7 + 3
  const base = 1000 + n * 10
  const month =
    NFO_EXPIRIES.concat(MCX_EXPIRIES).findIndex((e) => symbol.includes(e.replace(/-/g, ''))) % 3
  const mid = base * (1 + month * 0.0004 * ((n % 17) + 1))
  return { bid: mid - 0.05, ask: mid + 0.05, ltp: mid }
}

const ok = (body: unknown): ScriptedReply => ({ status: 200, body })
const analyzer = (mode: 'live' | 'analyze') =>
  ok({ status: 'success', data: { mode, analyze_mode: mode === 'analyze', total_logs: 0 } })
const book = (rows: unknown[]) => ok({ status: 'success', data: { orders: rows, statistics: {} } })
type Leg = { symbol: string; exchange: string }
const multiquotes = (req: ScriptedRequest): ScriptedReply => {
  const { symbols } = req.body as { symbols: Leg[] }
  return ok({
    status: 'success',
    results: symbols.map(({ symbol, exchange }) => {
      const q = quoteOf(symbol)
      return q
        ? { symbol, exchange, data: { ...q, prev_close: q.ltp, volume: 1000 } }
        : { symbol, exchange, error: 'No data' }
    }),
  })
}
const depth = (req: ScriptedRequest): ScriptedReply => {
  const { symbol } = req.body as Leg
  const q = quoteOf(symbol)
  return ok({
    status: 'success',
    data: {
      ltp: q?.ltp ?? 0,
      bids: q ? [{ price: q.bid, quantity: 450 }] : [],
      asks: q ? [{ price: q.ask, quantity: 75 }] : [],
    },
  })
}

const BASE_ROUTES: Record<string, Route> = {
  'POST /api/v1/funds': ok(funds),
  'POST /api/v1/analyzer': analyzer('live'),
  'POST /api/v1/orderbook': book([]),
  'POST /api/v1/positionbook': ok({ status: 'success', data: [] }),
  'POST /api/v1/tradebook': ok({ status: 'success', data: [] }),
  'POST /api/v1/margin': ok(margin),
  'POST /api/v1/multiquotes': multiquotes,
  'POST /api/v1/depth': depth,
  'POST /api/v1/symbol': (req) => {
    const { symbol, exchange } = req.body as Leg
    return ok({
      status: 'success',
      data: { symbol, exchange, name: 'NIFTY', lotsize: 65, tick_size: 0.1, freeze_qty: 1800 },
    })
  },
  'POST /api/v1/basketorder': ok({
    status: 'success',
    results: [
      {
        symbol: 'NIFTY26NOV26FUT',
        exchange: 'NFO',
        product: 'NRML',
        status: 'success',
        orderid: '1001',
      },
      {
        symbol: 'NIFTY29DEC26FUT',
        exchange: 'NFO',
        product: 'NRML',
        status: 'success',
        orderid: '1002',
      },
    ],
  }),
}

const HARNESS_LOGS = {
  info: / INFO \[(http\] \w+ (\d{3}|failed|timeout) \d+ms|ws\] state \w+|arbitrage\] open arbitrage .+)$/,
  warn: / WARN \[(ws\] no auth_ok in time|master\] \w+: the instruments CSV was not stored .+)$/,
  debug: / DEBUG \[ws\] (→ \w+|← \w+)$/,
}

let services: Services | null = null
let fetchFake = scriptedFetch({})
/** The access token the last setup signed in with. */
let bearer = ''
let sockets = fakeSockets()
let masterDb = createMemoryMasterDb()
/** The symbols held on the socket now (by quote key, with how many holds), and the most at once. */
let held = new Map<string, number>()
let maxHeld = 0
let acquired: SubRequest[] = []

async function fillMaster(db = masterDb, day = istDate(T0)) {
  for (const [ex, rows] of [
    ['NFO', NFO_ROWS],
    ['MCX', MCX_ROWS],
  ] as const) {
    await db.write(PID, ex, day, async (add) => {
      await add(rows)
      return rows.length
    })
  }
}

async function setup(
  o: {
    routes?: Record<string, Route>
    profile?: Partial<ServerProfile>
    master?: boolean
    /** What the sign-in granted; without write:orders the phone is view only. */
    scopes?: readonly DeviceScope[]
  } = {},
) {
  fetchFake = scriptedFetch({ ...BASE_ROUTES, ...o.routes })
  sockets = fakeSockets()
  masterDb = createMemoryMasterDb()
  if (o.master !== false) await fillMaster()
  const profile = { ...PROFILE, ...o.profile }
  // The device's sign-in, as onboarding leaves it (device-only design 8.1).
  const seed = signedIn(profile, { scopes: o.scopes })
  bearer = seed.accessToken
  const kv = memoryKV({
    [`oa.${PID}.hasDevice`]: '1',
    [`oa.${PID}.caps`]: JSON.stringify({ ...CAPS, host: profile.restOrigin }),
  })
  await createProfileRepo(kv).save(seed.profile)
  const deps: AppDeps = {
    fetch: fetchFake,
    WebSocketImpl: sockets.WebSocketImpl,
    secureKV: memoryKV(seed.secure),
    kv,
    now: () => Date.now(),
    uuid: () => 'u',
    allowDevHosts: true,
    lock: {
      settings: () => ({ enabled: false, lockAfterMs: 60_000 }),
      authenticate: async () => true,
      available: async () => true,
      confirm: async () => 'ok',
    },
  }
  const s = createServices(seed.profile, deps)
  services = s
  held = new Map()
  maxHeld = 0
  acquired = []
  const real = s.realtime.acquire
  jest.spyOn(s.realtime, 'acquire').mockImplementation((r: SubRequest) => {
    acquired.push(r)
    const key = `${r.exchange}:${r.symbol}`
    held.set(key, (held.get(key) ?? 0) + 1)
    maxHeld = Math.max(maxHeld, held.size)
    const release = real(r)
    let done = false
    return () => {
      if (done) return
      done = true
      const n = (held.get(key) ?? 1) - 1
      if (n === 0) held.delete(key)
      else held.set(key, n)
      release()
    }
  })
  await s.caps.load()
  await s.lock.unlock()
  // the unlock's own book refresh (a 500 ms debounce) goes before the screen opens
  await pass(600)
  if (profile.feedMode === 'live') {
    sockets.last().serverOpen()
    sockets.last().serverSend(AUTH_OK)
    await pass(0)
  }
  // the header's badge, which the tabs layout's useAnalyzer writes once it has read the mode
  useConnection.getState().set({ analyzer: 'live' })
  return s
}

const tree = (s: Services, node: ReactElement) => (
  <SafeAreaInsetsContext.Provider value={INSETS}>
    <ServicesProvider value={s}>
      <TradingProvider now={Date.now} masterDb={Promise.resolve(masterDb)}>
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
  </SafeAreaInsetsContext.Provider>
)

/** Opens the scanner: its universe is read and its first snapshot lands. */
async function open() {
  if (!services) throw new Error('setup first')
  await render(tree(services, <ArbitrageScreen />))
  await pass(300)
}

const pass = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms)
  })
/** The app's pings the fake server has answered. */
let answered = 0
/** `ms`, the live feed answering each of the app's pings (every 25 s, each due within 10 s). */
async function passLive(ms: number) {
  const s = sockets.last()
  for (let t = 0; t < ms; t += 5000) {
    await pass(Math.min(5000, ms - t))
    const pings = s.actions().filter((a) => a === 'ping').length
    for (; answered < pings; answered++) s.serverSend(PONG)
  }
}
const press = async (id: string) => {
  await fireEvent.press(screen.getByTestId(id))
  await pass(20)
}
const textOf = (n: unknown): string =>
  typeof n === 'string' ? n : ((n as { children?: unknown[] }).children ?? []).map(textOf).join('')
const text = (id: string) => textOf(screen.getByTestId(id))
const disabled = (id: string) => screen.getByTestId(id).props.accessibilityState?.disabled
const requests = (id: string) => fetchFake.calls.filter((c) => c.url.endsWith(`/api/v1/${id}`))
const quoted = () => requests('multiquotes').map((c) => (c.body as { symbols: Leg[] }).symbols)
/** The rows the list shows, by pair id, in order. */
const listed = () => (mockList.props?.data as string[] | undefined) ?? []
/** The list scrolls to row `start` (56 dp a row) and its finger lifts. */
async function scrollTo(start: number, count = mockList.count) {
  mockList.start = start
  mockList.count = count
  const p = mockList.props as {
    onScroll?: (e: unknown) => void
    onScrollBeginDrag?: () => void
    onScrollEndDrag?: () => void
  }
  await act(async () => {
    p.onScrollBeginDrag?.()
    p.onScroll?.({ nativeEvent: { contentOffset: { y: start * 56 } } })
    p.onScrollEndDrag?.()
    for (const fn of mockList.subs) fn()
  })
  await pass(20)
}
/** The quote keys of both legs of the listed rows `from`..`to` (exclusive), each once. */
function legKeys(from: number, to: number): string[] {
  const out = new Set<string>()
  for (const id of listed().slice(from, to)) {
    const [ex, name, type] = id.split(':')
    const expiries = ex === 'MCX' ? MCX_EXPIRIES : name === 'NIFTY' ? NIFTY_EXPIRIES : NFO_EXPIRIES
    out.add(`${ex}:${symbolOf(name ?? '', expiries[0] ?? '')}`)
    out.add(`${ex}:${symbolOf(name ?? '', expiries[type === 'near-next' ? 1 : 2] ?? '')}`)
  }
  return [...out].sort()
}
async function setActive(on: boolean) {
  mockActive.on = on
  await act(async () => {
    for (const fn of mockActive.subs) fn()
  })
  await pass(20)
}

beforeEach(() => {
  jest.useFakeTimers({ now: T0 })
  useConnection.getState().reset()
  // acked on an earlier order (the notice's own tests: market/orders/liveRisk.test.ts, ticket)
  usePrefs.setState({ liveRiskAck: true })
  mockActive.on = true
  mockList.start = 0
  mockList.count = 12
  mockList.props = null
  answered = 0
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
  jest.clearAllMocks()
  jest.restoreAllMocks()
  jest.useRealTimers()
})

test('about 900 symbols: only visible legs are held, never over 200; scrolling releases after 2 s (RF 5)', async () => {
  await setup()
  await open()
  expect(SYMBOLS).toBe(906)
  expect(listed()).toHaveLength(604)
  // the rows in view and the five below: both legs at Depth, nothing else
  expect([...held.keys()].sort()).toEqual(legKeys(0, 12 + 5))
  expect(acquired.every((r) => r.mode === 3 && r.depth === 5)).toBe(true)

  // a scroll far down: the new rows are held at once, the old ones go 2 s after they left
  const before = legKeys(0, 17)
  await scrollTo(300)
  const now = legKeys(300, 317)
  expect(now.every((k) => held.has(k))).toBe(true)
  expect(before.some((k) => held.has(k) && !now.includes(k))).toBe(true)
  await pass(2100)
  expect([...held.keys()].sort()).toEqual(now)

  // a fling past hundreds of rows never holds more than the cap
  await scrollTo(0, 150)
  expect(held.size).toBe(ARB_MAX_LIVE)
  await scrollTo(400, 150)
  await pass(2100)
  expect(held.size).toBe(ARB_MAX_LIVE)
  expect(maxHeld).toBe(ARB_MAX_LIVE)

  // hidden, it lets go of everything at once
  await setActive(false)
  expect(held.size).toBe(0)
})

test('snapshot: two multiquotes calls at open, one round per 60 s while shown, none while hidden', async () => {
  clearLogs()
  await setup()
  await open()
  // ⌈906 / 500⌉ calls, every symbol once
  expect(quoted().map((s) => s.length)).toEqual([500, 406])
  expect(
    new Set(
      quoted()
        .flat()
        .map((l) => l.symbol),
    ).size,
  ).toBe(906)
  await passLive(59_000)
  expect(quoted()).toHaveLength(2)
  await passLive(2000)
  expect(quoted()).toHaveLength(4)

  // hidden: nothing, however long
  await setActive(false)
  await passLive(180_000)
  expect(quoted()).toHaveLength(4)
  // shown again with the last snapshot old: one round at once
  await setActive(true)
  await pass(300)
  expect(quoted().map((s) => s.length)).toEqual([500, 406, 500, 406, 500, 406])
  // the first ranked render was logged (ux-bar ARB-L12): both lists were stored today
  expect(
    getLogLines().filter((l) =>
      /\[arbitrage\] open arbitrage \d+ ms, pairs 604, master cached$/.test(l),
    ),
  ).toHaveLength(1)
})

test('polling mode, home network: one multiquotes per 5 s for the visible rows; with the trade sheet open, depth ≤ 2 per 5 s (RF 5)', async () => {
  // the live feed was last tried just now: it is not tried again during the test
  await setup({
    profile: {
      restOrigin: HOME,
      wsUrl: 'ws://192.168.1.20:8765',
      feedMode: 'polling',
      lastFeedRetryAt: T0,
    },
  })
  await open()
  expect(text('arb-conn')).toBe('Feed: polling')
  // it stands in for the Polling badge: never both
  expect(screen.queryByTestId('badge-polling')).toBeNull()
  expect(text('arb-status-text')).toContain('visible rows every 5 s')
  expect(acquired).toEqual([])
  const snapshots = quoted().length
  const visible = () => quoted().slice(snapshots)
  await pass(26_000)
  // the rows in view and the five below, about every 5 s (the first once the consumer starts)
  expect(visible().length).toBeGreaterThanOrEqual(4)
  expect(visible().length).toBeLessThanOrEqual(5)
  for (const legs of visible()) {
    expect(legs.map((l) => `${l.exchange}:${l.symbol}`).sort()).toEqual(legKeys(0, 17))
  }

  await press(`arb-row-${listed()[0]?.split(':').join('-').toUpperCase()}`)
  expect(screen.getByTestId('arb-trade-sheet')).toBeTruthy()
  const depthBefore = requests('depth').length
  const pollsBefore = visible().length
  await pass(20_000)
  const depths = requests('depth').length - depthBefore
  const polls = visible().length - pollsBefore
  // one depth per leg with each poll (the last may be on its way): ≤ 2 per 5 s
  expect(depths).toBeLessThanOrEqual(polls * 2)
  expect(depths).toBeGreaterThanOrEqual((polls - 1) * 2)
  expect(depths).toBeLessThanOrEqual(8)
  expect(polls).toBeGreaterThanOrEqual(3)
  // the sheet shows the polled book: the near leg's best bid with its size
  expect(text('arb-near-bid')).toMatch(/^Bid [\d,.]+ × 450$/)
  // no socket hold in polling, the sheet's included
  expect(acquired).toEqual([])
})

test('trade → review → confirm sends one basketorder with strategy calendar_arbitrage; the legging warning shows', async () => {
  let release: (r: ScriptedReply) => void = () => {}
  const sent = new Promise<ScriptedReply>((r) => {
    release = r
  })
  await setup({ routes: { 'POST /api/v1/basketorder': () => sent } })
  await open()
  // search: NIFTY itself first, then the names that start with it, then those that hold it
  await fireEvent.changeText(screen.getByTestId('arb-search'), 'nifty')
  await pass(20)
  // (each group in rank order: NIFTY's near-third pays more than its near-next)
  expect(listed().slice(0, 4)).toEqual([
    'NFO:NIFTY:near-third',
    'NFO:NIFTY:near-next',
    'NFO:NIFTYNXT50:near-third',
    'NFO:NIFTYNXT50:near-next',
  ])
  expect(
    listed()
      .slice(4)
      .every((id) => /^NFO:(BANKNIFTY|FINNIFTY):/.test(id)),
  ).toBe(true)

  await press('arb-row-NFO-NIFTY-NEAR-NEXT')
  expect(text('arb-trade-title')).toBe('NIFTY calendar spread')
  expect(text('arb-trade-sub')).toBe('NFO · 26 Nov → 29 Dec')
  expect(text('arb-expiry-note')).toBe('Near month expires in 2 days')
  await press('arb-lots-inc')
  await press('arb-lots-inc')
  expect(screen.getByTestId('arb-lots').props.value).toBe('3')
  expect(text('arb-near-qty')).toBe('195 (3 × 65)')
  await fireEvent.changeText(screen.getByTestId('arb-near-price'), '26012,4')
  await fireEvent(screen.getByTestId('arb-near-price'), 'blur')
  await pass(20)
  expect(screen.getByTestId('arb-near-price').props.value).toBe('26012.4')

  await press('arb-review')
  expect(text('basket-title')).toBe('NIFTY calendar spread')
  expect(text('basket-legging')).toContain(LEGGING_RISK)
  expect(text('basket-leg-1')).toContain('NIFTY 26 NOV FUT')
  expect(text('basket-leg-side-1')).toBe('BUY')
  expect(text('basket-leg-side-2')).toBe('SELL')
  // Back is the form as it was (ARB-T2)
  await press('basket-back')
  expect(screen.getByTestId('arb-lots').props.value).toBe('3')
  expect(screen.getByTestId('arb-near-price').props.value).toBe('26012.4')
  expect(screen.getByTestId('arb-dir-short').props.accessibilityState).toEqual({ checked: true })

  await press('arb-review')
  await pass(300)
  expect(disabled('basket-confirm')).toBe(false)
  await press('basket-confirm')
  await pass(50)
  // on its way: a backdrop tap keeps the sheet (it never starts to slide out), and nothing goes
  // twice
  jest.mocked(withTiming).mockClear()
  await press('arb-trade-sheet-backdrop')
  await pass(300)
  expect(screen.getByTestId('arb-trade-sheet')).toBeTruthy()
  expect(withTiming).not.toHaveBeenCalled()
  expect(requests('basketorder')).toHaveLength(1)
  await act(async () => release(BASE_ROUTES['POST /api/v1/basketorder'] as ScriptedReply))
  await pass(300)
  expect(requests('basketorder')).toHaveLength(1)
  expect(requests('basketorder')[0]?.body).toEqual({
    strategy: 'calendar_arbitrage',
    orders: [
      {
        symbol: 'NIFTY26NOV26FUT',
        exchange: 'NFO',
        action: 'BUY',
        quantity: 195,
        pricetype: 'LIMIT',
        product: 'NRML',
        price: 26012.4,
        trigger_price: 0,
        disclosed_quantity: 0,
      },
      {
        symbol: 'NIFTY29DEC26FUT',
        exchange: 'NFO',
        action: 'SELL',
        quantity: 195,
        pricetype: 'LIMIT',
        product: 'NRML',
        price: 26180.1,
        trigger_price: 0,
        disclosed_quantity: 0,
      },
    ],
  })
  expect(text('basket-result-leg-1')).toBe('Placed · #1001')
  // the outcome stays until Done, which closes the sheet
  await press('basket-done')
  await pass(300)
  expect(screen.queryByTestId('arb-trade-sheet')).toBeNull()
})

test('no master: the empty state with Retry', async () => {
  let fail: (r: 'throw') => void = () => {}
  const download = new Promise<'throw'>((r) => {
    fail = r
  })
  await setup({ master: false, routes: { 'GET /api/v1/instruments': () => download } })
  await render(tree(services as Services, <ArbitrageScreen />))
  // the first frame is the skeleton; after a second it says what it is waiting for (ARB-L6)
  expect(screen.getByTestId('arb-skeleton')).toBeTruthy()
  expect(screen.queryByText(DOWNLOADING)).toBeNull()
  await pass(1100)
  expect(screen.getByText(DOWNLOADING)).toBeTruthy()
  await act(async () => fail('throw'))
  await pass(50)
  expect(screen.getByTestId('arb-no-master')).toBeTruthy()
  expect(screen.getByText(NO_MASTER)).toBeTruthy()
  expect(requests('multiquotes')).toHaveLength(0)

  // another screen downloads the lists meanwhile: Retry reads them
  await fillMaster()
  await press('arb-retry')
  await pass(300)
  expect(screen.queryByTestId('arb-no-master')).toBeNull()
  expect(listed()).toHaveLength(604)
})

describe('the list (ux-bar ARB-L1..L8)', () => {
  test('rows read as Kite rows: the mids with their sides, the spread % in its sign colour, the net; no data is --', async () => {
    await setup()
    await open()
    await fireEvent.changeText(screen.getByTestId('arb-search'), 'NIFTY')
    await pass(800)
    const id = 'NFO-NIFTY-NEAR-NEXT'
    // SHORT: the near is bought (B), the far sold (S)
    const row = within(screen.getByTestId(`arb-row-${id}`))
    expect(row.getByText('B')).toHaveStyle({ color: tokens.trade.dark.buy })
    expect(row.getByText('S')).toHaveStyle({ color: tokens.trade.dark.sell })
    expect(text(`arb-row-near-${id}`)).toBe('26,012.40')
    expect(text(`arb-row-far-${id}`)).toBe('26,180.50')
    expect(text(`arb-row-pct-${id}`)).toBe('+0.64%')
    expect(text(`arb-row-net-${id}`)).toBe('+167.30')
    expect(text(`arb-row-${id}`)).toContain('NFO · NOV→DEC')
    // the main number: the sign colour, weight 600, never muted (G20)
    expect(screen.getByTestId(`arb-row-pct-${id}`)).toHaveStyle({
      color: tokens.trade.dark.profit,
      fontWeight: '600',
    })
    expect(
      screen.getByLabelText(
        /^NIFTY, NFO, NOV to DEC: buy near 26,012.40, sell far 26,180.50, spread \+0.64%, net \+167.30 per unit, live$/,
      ),
    ).toBeTruthy()

    await fireEvent.changeText(screen.getByTestId('arb-search'), 'GOLD')
    await pass(20)
    expect(text('arb-row-near-MCX-GOLD-NEAR-NEXT')).toBe('1,32,456.00')

    await fireEvent.changeText(screen.getByTestId('arb-search'), SILENT)
    await pass(20)
    const silent = `NFO-${SILENT}-NEAR-NEXT`
    expect(text(`arb-row-pct-${silent}`)).toBe('--')
    expect(screen.getByTestId(`arb-row-pct-${silent}`)).toHaveStyle({
      color: tokens.dark.mutedForeground,
    })
    expect(within(screen.getByTestId(`arb-row-${silent}`)).queryByText('B')).toBeNull()
    expect(within(screen.getByTestId(`arb-row-${silent}`)).queryByText('S')).toBeNull()
  })

  test('rowColumns: the mids give way first at 360 dp and font 1.3 (ARB-L2)', () => {
    expect(rowColumns(360, 1).mids).toBe(true)
    expect(rowColumns(360, 1.3).mids).toBe(false)
    expect(rowColumns(412, 1.3).mids).toBe(true)
    // the scale stops at 1.3
    expect(rowColumns(412, 2)).toEqual(rowColumns(412, 1.3))
    // The zones hold what they show (the widths Chrome draws in SF, the wider of SF and Roboto,
    // measured 2026-11-28): the spread % up to '+999.99%' at 16 sp 600, and the mid line
    // 'B 1,32,456.00'. At 412 dp a '+225.31%' once read '+225.3…' in a 72 dp zone.
    const widest = {
      1: { pct: 81.9, mid: 88.6 },
      1.3: { pct: 103.9, mid: 110.1 },
    }
    for (const [scale, w] of Object.entries(widest)) {
      for (const width of [360, 412]) {
        const cols = rowColumns(width, Number(scale))
        expect(cols.right).toBeGreaterThanOrEqual(w.pct)
        if (cols.mids) expect(cols.mid).toBeGreaterThanOrEqual(w.mid)
      }
    }
  })

  test('a snapshot re-ranks only at the top, idle, with no sheet open; otherwise the Re-rank pill (ARB-L3)', async () => {
    await setup()
    await open()
    const first = listed()
    // the spreads move: a stock far down now pays the most
    const rich = 'STK250'
    BOOK[symbolOf(rich, NFO_EXPIRIES[0] ?? '')] = { bid: 2000, ask: 2000.1 }
    BOOK[symbolOf(rich, NFO_EXPIRIES[1] ?? '')] = { bid: 2400, ask: 2400.1 }
    BOOK[symbolOf(rich, NFO_EXPIRIES[2] ?? '')] = { bid: 2300, ask: 2300.1 }
    try {
      // scrolled down: the order is kept, the pill offers the new one
      await scrollTo(10)
      await passLive(61_000)
      expect(listed()).toEqual(first)
      expect(screen.getByTestId('arb-rerank')).toBeTruthy()
      // docked in the filter bar's first row, beside the search: never over a row's numbers
      expect(within(screen.getByTestId('arb-filter-bar')).getByTestId('arb-rerank')).toBeTruthy()
      expect(StyleSheet.flatten(screen.getByTestId('arb-rerank').props.style).position).not.toBe(
        'absolute',
      )
      expect(hitArea('arb-rerank').height).toBeGreaterThanOrEqual(44)
      // the search gives way to it, so its clear never runs under it
      expect(StyleSheet.flatten(screen.getByTestId('arb-search').props.style)).toMatchObject({
        flex: 1,
        minWidth: 0,
      })
      // the pill re-ranks and goes to the top
      await press('arb-rerank')
      expect(listed()[0]).toBe(`NFO:${rich}:near-next`)
      expect(mockList.scrollToOffset).toHaveBeenLastCalledWith({ offset: 0, animated: true })
      expect(screen.queryByTestId('arb-rerank')).toBeNull()

      // at the top and idle: the next snapshot re-ranks by itself, with no pill
      BOOK[symbolOf(rich, NFO_EXPIRIES[1] ?? '')] = { bid: 2001, ask: 2001.1 }
      await scrollTo(0)
      await passLive(61_000)
      expect(listed()[0]).not.toBe(`NFO:${rich}:near-next`)
      expect(screen.queryByTestId('arb-rerank')).toBeNull()

      // a sheet open: never re-ranked under it
      BOOK[symbolOf(rich, NFO_EXPIRIES[1] ?? '')] = { bid: 2400, ask: 2400.1 }
      const ranked = listed()
      await press(`arb-row-${ranked[3]?.split(':').join('-').toUpperCase()}`)
      await passLive(61_000)
      expect(listed()).toEqual(ranked)
    } finally {
      for (const k of Object.keys(BOOK)) if (k.startsWith('STK')) delete BOOK[k]
    }
  })

  test('filters take two rows; the sheet holds the minimum and two-sided only, its button counts them (ARB-L4)', async () => {
    await setup()
    await open()
    expect(screen.getByTestId('arb-search')).toBeTruthy()
    for (const id of ['ALL', 'NFO', 'MCX']) expect(screen.getByTestId(`arb-ex-${id}`)).toBeTruthy()
    for (const id of ['ALL', 'NEAR-NEXT', 'NEAR-THIRD'])
      expect(screen.getByTestId(`arb-type-${id}`)).toBeTruthy()
    expect(screen.queryByTestId('arb-min')).toBeNull()
    expect(screen.queryByTestId('arb-filters-count')).toBeNull()

    await press('arb-ex-MCX')
    expect([...listed()].sort()).toEqual([
      'MCX:CRUDEOIL:near-next',
      'MCX:CRUDEOIL:near-third',
      'MCX:GOLD:near-next',
      'MCX:GOLD:near-third',
    ])
    expect(screen.getByTestId('arb-ex-MCX').props.accessibilityState).toEqual({ selected: true })
    await press('arb-type-NEAR-THIRD')
    expect(listed().every((id) => id.endsWith(':near-third'))).toBe(true)
    await press('arb-ex-ALL')
    await press('arb-type-ALL')

    await press('arb-filters')
    await fireEvent.changeText(screen.getByTestId('arb-min'), '0,5')
    await press('arb-liquid')
    expect(text('arb-filters-count')).toBe('2')
    // a decimal comma reads; every row kept pays at least 0.5 % and quotes both sides
    expect(listed().length).toBeGreaterThan(0)
    expect(listed()).not.toContain(`NFO:${SILENT}:near-next`)
    await press('arb-filters-clear')
    expect(screen.queryByTestId('arb-filters-count')).toBeNull()
    expect(listed()).toHaveLength(604)
  })

  test('each state looks different: the first snapshot out, a failed one keeping its values, no matches (ARB-L6)', async () => {
    let failing = false
    let hold: Promise<void> | null = new Promise<void>(() => {})
    let open1: () => void = () => {}
    hold = new Promise<void>((r) => {
      open1 = r
    })
    await setup({
      routes: {
        'POST /api/v1/multiquotes': async (req) => {
          if (hold) await hold
          return failing
            ? { status: 500, body: { status: 'error', message: 'Broker busy' } }
            : multiquotes(req)
        },
      },
    })
    await render(tree(services as Services, <ArbitrageScreen />))
    await pass(300)
    // the first snapshot out: the rows are there, their numbers still bars
    expect(listed()).toHaveLength(604)
    const first = `arb-row-pct-${listed()[0]?.split(':').join('-').toUpperCase()}`
    expect(screen.queryByTestId(first)).toBeNull()
    expect(screen.getAllByLabelText('Loading').length).toBeGreaterThan(0)
    await act(async () => open1())
    hold = null
    await pass(300)
    const id = `arb-row-pct-${listed()[0]?.split(':').join('-').toUpperCase()}`
    expect(text(id)).toMatch(/^\+\d/)

    failing = true
    await passLive(61_000)
    expect(screen.getByTestId('arb-snapshot-error')).toBeTruthy()
    // the values stay
    expect(text(id)).toMatch(/^\+\d/)
    failing = false
    await fireEvent.press(within(screen.getByTestId('arb-snapshot-error')).getByText('Retry'))
    await pass(300)
    expect(screen.queryByTestId('arb-snapshot-error')).toBeNull()

    await fireEvent.changeText(screen.getByTestId('arb-search'), 'NOSUCH')
    await pass(20)
    expect(screen.getByText(NO_MATCH)).toBeTruthy()
    await press('arb-clear-filters')
    expect(listed()).toHaveLength(604)
  })

  test('after hours: with NFO closed and MCX trading it opens on MCX; with nothing quoting, the closed line says when NFO opens (ARB-L6, ARB-L10)', async () => {
    // 16:00 IST
    jest.setSystemTime(Date.UTC(2026, 10, 24, 10, 30))
    await setup()
    await open()
    expect(screen.getByTestId('arb-ex-MCX').props.accessibilityState).toEqual({ selected: true })
    expect(text('arb-status-text')).toMatch(/^NFO closed · showing MCX · 4 of 604 pairs/)
    await press('arb-ex-ALL')
    expect(text('arb-status-text')).toMatch(/^604 of 604 pairs/)
    expect(screen.queryByTestId('arb-closed')).toBeNull()
    await fireEvent.changeText(screen.getByTestId('arb-search'), SILENT)
    await pass(20)
    expect(text('arb-closed')).toBe(
      'NFO is closed (opens 09:15 IST). Spreads need live bid and ask.',
    )
  })

  test('the header: one LIVE badge, the feed in neutral, http and logged out in the status line; a second refresh within 10 s sends nothing (ARB-L7, ARB-L8, G16)', async () => {
    await setup()
    await open()
    expect(screen.getAllByText('LIVE')).toHaveLength(1)
    // the feed, named so (UX re-score 2026-12-07): beside ANALYZE or LIVE a bare "Live" read as a
    // second trading mode
    expect(text('arb-conn')).toBe('Feed: live')
    expect(screen.getByTestId('arb-conn')).toHaveStyle({ backgroundColor: tokens.dark.muted })
    expect(text('arb-status-text')).toMatch(/^604 of 604 pairs · ranked 10:00:0\d$/)
    expect(screen.queryByTestId('badge-http')).toBeNull()

    // two refreshes 3 s apart, both within 10 s of the open snapshot: nothing more goes
    await passLive(3000)
    await press('arb-refresh')
    expect(text('arb-status-text')).toContain('Updated 3 s ago')
    await passLive(3000)
    await press('arb-refresh')
    // a pull does what the button does
    await act(async () => (mockList.props as { onRefresh: () => void }).onRefresh())
    expect(quoted()).toHaveLength(2)
    // past 10 s it goes
    await passLive(5000)
    await press('arb-refresh')
    await pass(300)
    expect(quoted()).toHaveLength(4)

    // Not encrypted and Broker logged out sit at the end of the status line; Polling never twice
    await act(async () =>
      useConnection.getState().set({ transport: 'http', brokerSession: 'logged_out' }),
    )
    const status = within(screen.getByTestId('arb-status'))
    expect(status.getByTestId('badge-http')).toBeTruthy()
    expect(status.getByTestId('badge-broker')).toBeTruthy()
    expect(screen.queryByTestId('badge-polling')).toBeNull()
  })

  test('the status line carries the one legend of the marks: a filled dot is live, a ring stale (ARB-L9)', async () => {
    await setup()
    await open()
    const status = within(screen.getByTestId('arb-status'))
    const legend = within(status.getByTestId('arb-legend'))
    expect(legend.getByText('Live')).toBeTruthy()
    expect(legend.getByText('Stale')).toBeTruthy()
    expect(screen.getAllByTestId('arb-legend')).toHaveLength(1)
    expect(screen.getByTestId('arb-legend').props.accessibilityLabel).toBe(
      'A filled dot is a live price, a ring a stale one',
    )
    // the legend's marks are the rows' own
    const mark = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style)
    // the v3 board's live dot is profit green (it was the text colour)
    expect(mark('arb-legend-live')).toMatchObject({ backgroundColor: tokens.trade.dark.profit })
    expect(mark('arb-legend-stale')).toMatchObject({
      borderWidth: 1.5,
      borderColor: tokens.dark.mutedForeground,
    })
    const live = listed()[0]?.split(':').join('-').toUpperCase()
    expect(mark(`arb-row-fresh-${live}`)).toEqual(mark('arb-legend-live'))
    await fireEvent.changeText(screen.getByTestId('arb-search'), SILENT)
    await pass(800)
    expect(mark(`arb-row-fresh-NFO-${SILENT}-NEAR-NEXT`)).toEqual(mark('arb-legend-stale'))
    // a warning takes its room at the end of the line (G16 before a should)
    await act(async () => useConnection.getState().set({ transport: 'http' }))
    expect(screen.queryByTestId('arb-legend')).toBeNull()
    expect(status.getByTestId('badge-http')).toBeTruthy()
  })

  test('while the contract list downloads the header, on the canvas, draws its own rule (the filter bar, which draws it later, is away)', async () => {
    const dark = tokens.roles.dark
    const style = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style) ?? {}
    let fail: (r: 'throw') => void = () => {}
    const download = new Promise<'throw'>((r) => {
      fail = r
    })
    await setup({ master: false, routes: { 'GET /api/v1/instruments': () => download } })
    await render(tree(services as Services, <ArbitrageScreen />))
    expect(screen.getByTestId('arb-skeleton')).toBeTruthy()
    expect(screen.queryByTestId('arb-filter-bar')).toBeNull()
    expect(style('arb-header')).toMatchObject({
      backgroundColor: dark.canvas,
      borderBottomWidth: 1,
      borderBottomColor: dark.line,
    })
    expect(disabled('arb-refresh')).toBe(true)
    await act(async () => fail('throw'))
    await pass(50)
    expect(screen.getByTestId('arb-no-master')).toBeTruthy()
    expect(style('arb-header')).toMatchObject({ borderBottomWidth: 1 })
  })

  test('the screen draws its v3 look: the header on the canvas over one rule, which the filter bar draws; the 52 dp row; the status line in text 2; nothing faded; Back and Refresh 44 dp targets', async () => {
    const dark = tokens.roles.dark
    const style = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style) ?? {}
    await setup()
    await open()
    expect(style('arb-screen')).toMatchObject({ backgroundColor: dark.surface })
    // the filter bar is the header's last band: one rule under the two
    expect(style('arb-header')).toMatchObject({ backgroundColor: dark.canvas })
    expect(style('arb-header').borderBottomWidth).toBeUndefined()
    expect(style('arb-filter-bar')).toMatchObject({
      backgroundColor: dark.canvas,
      borderBottomWidth: 1,
      borderBottomColor: dark.line,
    })
    expect(style('arb-header-row')).toMatchObject({ minHeight: 52, gap: 6, paddingRight: 4 })
    expect(screen.getByText('Arbitrage')).toHaveStyle({
      fontSize: 18,
      lineHeight: 28,
      fontWeight: '600',
      color: dark.text,
    })
    // LIVE red, as 0.5.1's ModeBadge and this screen's trade sheet and basket review draw it: the
    // loss fill and edge, its word on-fill (review 2026-12-22: it was on the ink fill)
    expect(style('arb-mode-plate')).toMatchObject({
      backgroundColor: dark.loss,
      borderColor: dark.loss,
    })
    expect(screen.getByTestId('arb-mode')).toHaveStyle({ color: dark.onFill })
    expect(within(screen.getByTestId('arb-conn')).getByText('Feed: live')).toHaveStyle({
      color: dark.text2,
    })
    expect(screen.getByTestId('arb-status-text')).toHaveStyle({ fontSize: 12, color: dark.text2 })
    for (const word of ['Live', 'Stale']) {
      expect(within(screen.getByTestId('arb-legend')).getByText(word)).toHaveStyle({
        color: dark.text2,
      })
    }
    expect(hitArea('arb-back')).toEqual({ width: 44, height: 44 })
    expect(hitArea('arb-refresh')).toEqual({ width: 44, height: 44 })
    expect(disabled('arb-refresh')).toBeFalsy()

    // the G16 warnings, as tags: Not encrypted in the warning tone, Broker logged out in the loss
    await act(async () =>
      useConnection.getState().set({ transport: 'http', brokerSession: 'logged_out' }),
    )
    expect(style('badge-http')).toMatchObject({ backgroundColor: dark.warningSoft })
    expect(within(screen.getByTestId('badge-http')).getByText('Not encrypted')).toHaveStyle({
      color: dark.warning,
    })
    expect(style('badge-broker')).toMatchObject({ backgroundColor: dark.lossSoft })
    expect(within(screen.getByTestId('badge-broker')).getByText('Broker logged out')).toHaveStyle({
      color: dark.loss,
    })

    // every layer of the header is drawn at full strength
    const styles: Record<string, unknown>[] = []
    const walk = (n: unknown) => {
      if (typeof n !== 'object' || n === null) return
      const node = n as { props: { style?: unknown }; children?: unknown[] }
      styles.push((StyleSheet.flatten(node.props.style as never) ?? {}) as Record<string, unknown>)
      for (const c of node.children ?? []) walk(c)
    }
    walk(screen.getByTestId('arb-header'))
    expect(styles.length).toBeGreaterThan(15)
    for (const s of styles) expect(s.opacity ?? 1).toBe(1)
  })
})

describe('the trade sheet (ux-bar ARB-T1..T8)', () => {
  test('Review is pinned in the footer; each leg shows its side, best bid and ask with sizes and its quantity; prices prefill at the side traded, and follow the direction', async () => {
    await setup()
    await open()
    await fireEvent.changeText(screen.getByTestId('arb-search'), 'NIFTY')
    await pass(20)
    await press('arb-row-NFO-NIFTY-NEAR-NEXT')
    // ARB-T1: the action is outside the scrolling form
    expect(
      within(screen.getByTestId('arb-trade-sheet-body')).queryByTestId('arb-review'),
    ).toBeNull()
    expect(
      within(screen.getByTestId('arb-trade-sheet-footer')).getByTestId('arb-review'),
    ).toBeTruthy()
    expect(disabled('arb-review')).toBe(false)

    // the near leg's book, from its own Depth hold; the far's prices from the snapshot
    expect(held.has('NFO:NIFTY26NOV26FUT')).toBe(true)
    await act(async () =>
      services?.store.put(
        'NFO:NIFTY26NOV26FUT',
        {
          ltp: 26012,
          depth: {
            buy: [{ price: 26010, quantity: 450 }],
            sell: [{ price: 26012.8, quantity: 75 }],
            levels: 1,
          },
        },
        'ws',
      ),
    )
    await pass(800)
    expect(text('arb-near-action')).toBe('BUY')
    expect(screen.getByTestId('arb-near-action')).toHaveStyle({ color: tokens.trade.dark.onBuy })
    expect(text('arb-far-action')).toBe('SELL')
    expect(text('arb-near-bid')).toBe('Bid 26,010.00 × 450')
    expect(text('arb-near-ask')).toBe('Ask 26,012.80 × 75')
    expect(text('arb-far-bid')).toBe('Bid 26,180.10')
    expect(text('arb-near-qty')).toBe('65 (1 × 65)')
    // prefilled at the side each leg trades at: the near bought at its ask, the far sold at its bid
    expect(screen.getByTestId('arb-near-price').props.value).toBe('26012.8')
    expect(screen.getByTestId('arb-far-price').props.value).toBe('26180.1')
    expect(text('arb-net')).toBe('Net +167.30 per unit · 0.64% of near mid')
    expect(text('arb-net-mine')).toBe('At your prices +167.30')

    // LONG: the sides swap and the prices follow them
    await press('arb-dir-long')
    expect(text('arb-near-action')).toBe('SELL')
    expect(screen.getByTestId('arb-near-price').props.value).toBe('26010')
    expect(screen.getByTestId('arb-far-price').props.value).toBe('26180.9')
    expect(text('arb-net')).toBe('Net -170.90 per unit · -0.66% of near mid')
    // the chosen way is bordered, never filled green or red: 0.5.1's 2 dp border, in the shared
    // selected look's accent edge, around the sheet's surface, its name in the accent at 600 (review
    // 2026-12-22: it was the lift alone, the surface inside the line, 1.07:1 on the track); the
    // other bare on the raised track
    const r = tokens.roles.dark
    expect(screen.getByTestId('arb-dir-long')).toHaveStyle({
      backgroundColor: r.surface,
      borderColor: r.accent,
      borderWidth: 2,
    })
    expect(within(screen.getByTestId('arb-dir-long')).getByText('Long spread')).toHaveStyle({
      color: r.accent,
      fontWeight: '600',
    })
    expect(screen.getByTestId('arb-dir-short')).toHaveStyle({
      backgroundColor: 'transparent',
      borderColor: 'transparent',
    })
    // the chosen way's marker, its edge, reaches 3:1 against the unchosen way (bare: the track
    // shows through it) and against its own plate
    const wayStyle = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style) ?? {}
    const track = StyleSheet.flatten(screen.getByTestId('arb-dir-long').parent?.props.style) ?? {}
    expect(track.backgroundColor).toBe(r.raised)
    const unchosen =
      wayStyle('arb-dir-short').backgroundColor === 'transparent'
        ? (track.backgroundColor as string)
        : (wayStyle('arb-dir-short').backgroundColor as string)
    const marker = wayStyle('arb-dir-long').borderColor as string
    expect(contrastRatio(marker, unchosen)).toBeGreaterThanOrEqual(3)
    expect(
      contrastRatio(marker, wayStyle('arb-dir-long').backgroundColor as string),
    ).toBeGreaterThanOrEqual(3)
    const { profit, loss, buy, sell } = tokens.trade.dark
    for (const fill of [profit, loss, buy, sell]) {
      expect(screen.getByTestId('arb-dir-long')).not.toHaveStyle({ backgroundColor: fill })
    }

    // a tapped ask becomes that leg's limit, at LIMIT
    await press('arb-market')
    expect(screen.queryByTestId('arb-near-price')).toBeNull()
    await fireEvent.press(screen.getByText('Ask 26,180.90'))
    await pass(20)
    expect(screen.getByTestId('arb-limit').props.accessibilityState).toEqual({ selected: true })
    expect(screen.getByTestId('arb-far-price').props.value).toBe('26180.9')
  })

  // UX re-score 2026-12-07: Review spread was live on a view-only phone, with no reason
  test('a view-only phone: Review spread is disabled with the reason over it, and the sheet carries the mode chips', async () => {
    await setup({ scopes: ['read:market', 'read:account'] })
    await act(async () => useConnection.getState().set({ analyzer: 'analyze' }))
    await open()
    await fireEvent.changeText(screen.getByTestId('arb-search'), 'NIFTY')
    await pass(20)
    await press('arb-row-NFO-NIFTY-NEAR-NEXT')
    const sheet = within(screen.getByTestId('arb-trade-sheet'))
    expect(sheet.getByTestId('mode-chips')).toBeTruthy()
    expect(sheet.getByTestId('mode-badge')).toHaveTextContent('ANALYZE')
    expect(sheet.getByTestId('badge-view-only')).toBeTruthy()
    const footer = within(screen.getByTestId('arb-trade-sheet-footer'))
    expect(footer.getByTestId('view-only-note')).toHaveTextContent(VIEW_ONLY_REASON)
    // the prices are two-sided: only the sign-in holds Review
    expect(screen.queryByTestId('arb-issue')).toBeNull()
    expect(disabled('arb-review')).toBe(true)
    await press('arb-review')
    expect(screen.queryByTestId('basket-review')).toBeNull()
  })

  test('a phone that may trade: no reason, and Review spread is live', async () => {
    await setup()
    await open()
    await fireEvent.changeText(screen.getByTestId('arb-search'), 'NIFTY')
    await pass(20)
    await press('arb-row-NFO-NIFTY-NEAR-NEXT')
    expect(screen.queryByTestId('view-only-note')).toBeNull()
    expect(screen.queryByTestId('badge-view-only')).toBeNull()
    expect(disabled('arb-review')).toBe(false)
  })

  test('prices read as the ticket reads them; a refusal is the web sentence and holds Review (ARB-T4, ARB-T5)', async () => {
    await setup()
    await open()
    await fireEvent.changeText(screen.getByTestId('arb-search'), 'NIFTY')
    await pass(20)
    await press('arb-row-NFO-NIFTY-NEAR-NEXT')
    expect(disabled('arb-lots-dec')).toBe(true)
    await fireEvent.changeText(screen.getByTestId('arb-near-price'), 'abc')
    await pass(20)
    expect(text('arb-issue')).toBe('Enter valid limit prices for both legs')
    expect(disabled('arb-review')).toBe(true)
    await fireEvent.changeText(screen.getByTestId('arb-near-price'), '26012,43')
    await fireEvent(screen.getByTestId('arb-near-price'), 'blur')
    await pass(20)
    // a decimal comma reads, and the price goes onto the 0.10 tick
    expect(screen.getByTestId('arb-near-price').props.value).toBe('26012.4')
    expect(screen.queryByTestId('arb-issue')).toBeNull()
    await fireEvent.changeText(screen.getByTestId('arb-lots'), '0')
    await pass(20)
    expect(text('arb-issue')).toBe('Lots must be a positive whole number')
    await fireEvent.changeText(screen.getByTestId('arb-lots'), '998')
    await press('arb-lots-inc')
    expect(disabled('arb-lots-inc')).toBe(true)
    expect(screen.getByTestId('arb-lots').props.value).toBe('999')

    // a pair nobody quotes cannot be reviewed
    await press('arb-trade-sheet-backdrop')
    await pass(300)
    await fireEvent.changeText(screen.getByTestId('arb-search'), SILENT)
    await pass(20)
    await press(`arb-row-NFO-${SILENT}-NEAR-NEXT`)
    await press('arb-market')
    expect(text('arb-issue')).toBe(NO_QUOTE)
    expect(disabled('arb-review')).toBe(true)
    expect(text('arb-near-bid')).toBe('No bids')
    expect(text('arb-near-ask')).toBe('No offers')
  })

  test('the sheet draws its v3 look: nothing on it is faded; a held Review and a dead step recede through quieter colours at full strength; an empty side of the book reads in the warning colour', async () => {
    await setup()
    await open()
    await fireEvent.changeText(screen.getByTestId('arb-search'), SILENT)
    await pass(20)
    await press(`arb-row-NFO-${SILENT}-NEAR-NEXT`)
    await press('arb-market')
    expect(disabled('arb-review')).toBe(true)
    expect(disabled('arb-lots-dec')).toBe(true)
    const dark = tokens.roles.dark
    const style = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style) ?? {}
    // Review held: the shared Button's disabled look, the ink at 12% under its word in text 3, at
    // full strength (it faded to half; review 2026-12-22: then it was drawn here, the raised plate
    // inside the line)
    const off = buttonOffLook('dark')
    expect(style('arb-review')).toMatchObject({
      backgroundColor: withAlpha(tokens.dark.primary, off.fillAlpha),
      borderColor: 'transparent',
    })
    expect(off.label).toBe(dark.text3)
    expect(screen.getByText('Review spread')).toHaveStyle({ color: dark.text3 })
    // the step that cannot move: text 3 (it faded to 40%); the one that can, the text colour
    expect(within(buttonOf('arb-lots-dec')).getByText('−')).toHaveStyle({ color: dark.text3 })
    expect(within(buttonOf('arb-lots-inc')).getByText('+')).toHaveStyle({ color: dark.text })
    // No bids and No offers in the warning colour, on the cells' raised plate
    expect(text('arb-near-bid')).toBe('No bids')
    for (const id of ['arb-near-bid', 'arb-near-ask']) {
      expect(screen.getByTestId(id)).toHaveStyle({ color: dark.warning })
      expect(StyleSheet.flatten(buttonOf(id).props.style)).toMatchObject({
        backgroundColor: dark.raised,
      })
    }
    // the refusal in loss red
    expect(screen.getByTestId('arb-issue')).toHaveStyle({ color: tokens.trade.dark.loss })
    // every layer on the sheet, its header, body and footer, is drawn at full strength
    const styles: Record<string, unknown>[] = []
    const walk = (n: unknown) => {
      if (typeof n !== 'object' || n === null) return
      const node = n as { props: { style?: unknown }; children?: unknown[] }
      styles.push((StyleSheet.flatten(node.props.style as never) ?? {}) as Record<string, unknown>)
      for (const c of node.children ?? []) walk(c)
    }
    walk(screen.getByTestId('arb-trade-sheet-panel'))
    expect(styles.length).toBeGreaterThan(60)
    for (const s of styles) expect(s.opacity ?? 1).toBe(1)
  })

  test('one press of Review with a price still focused reviews it, and sends it, on the tick (ARB-T1, ARB-T5)', async () => {
    await setup()
    await open()
    await fireEvent.changeText(screen.getByTestId('arb-search'), 'NIFTY')
    await pass(20)
    await press('arb-row-NFO-NIFTY-NEAR-NEXT')
    // typed off NIFTY's 0.10 tick, and the field never left: no blur comes before the press
    await fireEvent(screen.getByTestId('arb-near-price'), 'focus')
    await fireEvent.changeText(screen.getByTestId('arb-near-price'), '26012,43')
    await pass(20)
    // what it would make reads the price that goes
    expect(text('arb-net-mine')).toBe('At your prices +167.70')
    await press('arb-review')
    expect(text('basket-title')).toBe('NIFTY calendar spread')
    expect(text('basket-leg-1')).toContain('LMT 26,012.40')
    expect(text('basket-leg-1')).not.toContain('26,012.43')
    await pass(300)
    await press('basket-confirm')
    await pass(300)
    expect(requests('basketorder')).toHaveLength(1)
    const sent = requests('basketorder')[0]?.body as { orders?: { price: number }[] } | undefined
    expect(sent?.orders?.map((o) => o.price)).toEqual([26012.4, 26180.1])
    await press('basket-done')
    await pass(300)

    // GOLD, whose tick is 1: 1,32,455.6 is reviewed at 1,32,456
    await fireEvent.changeText(screen.getByTestId('arb-search'), 'GOLD')
    await pass(20)
    await press('arb-row-MCX-GOLD-NEAR-NEXT')
    await fireEvent(screen.getByTestId('arb-near-price'), 'focus')
    await fireEvent.changeText(screen.getByTestId('arb-near-price'), '132455.6')
    await pass(20)
    await press('arb-review')
    expect(text('basket-leg-1')).toContain('LMT 1,32,456.00')
    // Back: the form again, the price shown as it went
    await press('basket-back')
    await fireEvent(screen.getByTestId('arb-near-price'), 'blur')
    await pass(20)
    expect(screen.getByTestId('arb-near-price').props.value).toBe('132456')
  })

  test('a focused price scrolls into view above the keyboard: the near leg as the far, and on a switch with the keyboard up (ARB-T1)', async () => {
    const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(() => {})
    const scrollToEnd = jest.spyOn(ScrollView.prototype, 'scrollToEnd').mockImplementation(() => {})
    const shown: (() => void)[] = []
    const addListener = Keyboard.addListener.bind(Keyboard)
    jest.spyOn(Keyboard, 'addListener').mockImplementation((name, fn) => {
      if (name === 'keyboardDidShow') shown.push(fn as () => void)
      return addListener(name, fn)
    })
    await setup()
    await open()
    await fireEvent.changeText(screen.getByTestId('arb-search'), 'NIFTY')
    await pass(20)
    await press('arb-row-NFO-NIFTY-NEAR-NEXT')
    const layout = (id: string, y: number, height: number) =>
      fireEvent(screen.getByTestId(id), 'layout', {
        nativeEvent: { layout: { x: 0, y, width: 328, height } },
      })
    const keyboardShows = () =>
      act(async () => {
        for (const fn of shown) fn()
      })
    const scrolled = () => scrollTo.mock.calls.map(([to]) => (to as { y: number }).y)
    // A 360 x 740 phone: the near leg 168 dp down the form, the far under it, each price at the
    // foot of its leg (the near price at 294-338, the far at 476-520).
    await layout('arb-near-leg', 168, 170)
    await layout('arb-near-price', 126, 44)
    await layout('arb-far-leg', 350, 170)
    await layout('arb-far-price', 126, 44)
    await layout('arb-trade-sheet-body', 0, 520)

    // focused with the keyboard down, the near price shows: nothing moves
    await fireEvent(screen.getByTestId('arb-near-price'), 'focus')
    expect(scrolled()).toEqual([])
    // the keyboard leaves the body 230 dp: the near leg comes up, its price 8 dp above the edge
    await layout('arb-trade-sheet-body', 0, 230)
    await keyboardShows()
    expect(scrolled()).toEqual([116])
    // the far price with the keyboard up (the new field's focus lands before the old one's blur)
    await fireEvent(screen.getByTestId('arb-far-price'), 'focus')
    await fireEvent(screen.getByTestId('arb-near-price'), 'blur')
    expect(scrolled()).toEqual([116, 298])
    // back to the near one: its leg's top comes down into view
    await fireEvent(screen.getByTestId('arb-near-price'), 'focus')
    await fireEvent(screen.getByTestId('arb-far-price'), 'blur')
    expect(scrolled()).toEqual([116, 298, 160])
    // scrolled to the top by hand, a keyboard shown again brings it back
    await fireEvent.scroll(screen.getByTestId('arb-trade-sheet-body'), {
      nativeEvent: { contentOffset: { x: 0, y: 0 } },
    })
    await keyboardShows()
    expect(scrolled()).toEqual([116, 298, 160, 116])
    // a body too short for the whole leg (font 1.3 on a small phone) shows the price itself
    await layout('arb-trade-sheet-body', 0, 120)
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 226, animated: true })
    expect(scrollToEnd).not.toHaveBeenCalled()
  })

  test('an edge-to-edge Android window that does not shrink for the keyboard pads the sheet by it, so the body and Review end above it (ARB-T1)', async () => {
    jest.replaceProperty(Platform, 'OS', 'android')
    type Listener = (e: { endCoordinates: { height: number } }) => void
    const listeners: { name: string; fn: Listener }[] = []
    const addListener = Keyboard.addListener.bind(Keyboard)
    jest.spyOn(Keyboard, 'addListener').mockImplementation((name, fn) => {
      listeners.push({ name, fn: fn as Listener })
      return addListener(name, fn)
    })
    const window = { width: 360, height: 740, scale: 3, fontScale: 1 }
    jest.spyOn(Dimensions, 'get').mockImplementation(() => window)
    await setup()
    await open()
    await fireEvent.changeText(screen.getByTestId('arb-search'), 'NIFTY')
    await pass(20)
    await press('arb-row-NFO-NIFTY-NEAR-NEXT')
    // the sheet's KeyboardAvoidingView: the nearest view over it with a bottom padding
    const sheet = () => {
      let n = screen.getByTestId('arb-trade-sheet').parent
      while (n && StyleSheet.flatten(n.props.style)?.paddingBottom === undefined) n = n.parent
      return StyleSheet.flatten(n?.props.style) ?? {}
    }
    const keyboard = (name: string) =>
      act(async () => {
        for (const l of listeners) if (l.name === name) l.fn({ endCoordinates: { height: 300 } })
      })
    expect(sheet().paddingBottom).toBe(0)

    // the window stays 740 high: the sheet ends at the keyboard's top
    await keyboard('keyboardDidShow')
    expect(sheet().paddingBottom).toBe(300)
    await keyboard('keyboardDidHide')
    expect(sheet().paddingBottom).toBe(0)
    // the window resized for it: no pad
    window.height = 440
    await keyboard('keyboardDidShow')
    expect(sheet().paddingBottom).toBe(0)
  })

  test('every control on the list and the sheet is a 44 dp target; the bid and the ask are two 44 dp rows (G4, ARB-T7)', async () => {
    await setup()
    await open()
    await fireEvent.changeText(screen.getByTestId('arb-search'), 'NIFTY')
    await pass(20)
    // the search's clear: 44 x 44 (it was a 16 dp icon, 4 dp padding and an 8 dp slop: 40)
    expect(hitArea('arb-search-clear')).toEqual({ width: 44, height: 44 })
    expect(hitArea('arb-filters')).toEqual({ width: 44, height: 44 })
    // a chip is 32 dp with a 6 dp slop, and the slop lies inside its scroller, which would clip it
    expect(hitArea('arb-ex-NFO').height).toBe(44)
    let scroller = buttonOf('arb-ex-NFO').parent
    while (scroller && scroller.type !== 'RCTScrollView') scroller = scroller.parent
    expect(
      StyleSheet.flatten(scroller?.props.contentContainerStyle)?.paddingVertical,
    ).toBeGreaterThanOrEqual(6)

    await press('arb-row-NFO-NIFTY-NEAR-NEXT')
    for (const id of [
      'arb-dir-short',
      'arb-limit',
      'arb-mis',
      'arb-lots-dec',
      'arb-lots-inc',
      'arb-prices-live',
    ]) {
      expect(hitArea(id).height).toBeGreaterThanOrEqual(44)
    }
    // each bid and ask is its own 44 dp row with no slop reaching into the other
    for (const leg of ['near', 'far']) {
      const bid = buttonOf(`arb-${leg}-bid`)
      const ask = buttonOf(`arb-${leg}-ask`)
      expect(bid).not.toBe(ask)
      expect(hitArea(`arb-${leg}-bid`)).toMatchObject({ height: 44 })
      expect(hitArea(`arb-${leg}-ask`)).toMatchObject({ height: 44 })
    }
    // a tap on each fills its own side: SHORT buys the near leg, at its ask by default
    await fireEvent.press(buttonOf('arb-near-bid'))
    await pass(20)
    expect(screen.getByTestId('arb-near-price').props.value).toBe('26012')
    await fireEvent.press(buttonOf('arb-near-ask'))
    await pass(20)
    expect(screen.getByTestId('arb-near-price').props.value).toBe('26012.8')
  })

  test('the sheet’s bid and ask flash once per 400 ms as they move; the list rows never do (ARB-L11, G14)', async () => {
    await setup()
    await open()
    await fireEvent.changeText(screen.getByTestId('arb-search'), 'NIFTY')
    await pass(20)
    await press('arb-row-NFO-NIFTY-NEAR-NEXT')
    /** The near leg's book moves; the store tells the sheet at the next frame. */
    const book = async (bid: number, ask: number) => {
      await act(async () =>
        services?.store.put(
          'NFO:NIFTY26NOV26FUT',
          {
            ltp: bid,
            depth: {
              buy: [{ price: bid, quantity: 450 }],
              sell: [{ price: ask, quantity: 75 }],
              levels: 1,
            },
          },
          'ws',
        ),
      )
      await pass(20)
    }
    await book(26010, 26012.8)
    await pass(800)
    const up = flashTint(tokens.trade.dark.profit)
    const down = flashTint(tokens.trade.dark.loss)
    expect(cellTint('arb-near-bid')).toBeNull()
    // the bid rises: its tint, the ask (unchanged) none
    await book(26011, 26012.8)
    expect(cellTint('arb-near-bid')).toBe(up)
    expect(cellTint('arb-near-ask')).toBeNull()
    // the text on the tint keeps its colour (G20)
    expect(screen.getByTestId('arb-near-bid')).not.toHaveStyle({
      color: tokens.dark.mutedForeground,
    })
    // a fall 100 ms later, while the rise shows: still the one flash, which ends on time
    await pass(80)
    await book(26009, 26012.8)
    expect(cellTint('arb-near-bid')).toBe(up)
    expect(text('arb-near-bid')).toBe('Bid 26,009.00 × 450')
    await pass(FLASH_MS - 110)
    expect(cellTint('arb-near-bid')).toBeNull()
    // past the 400 ms the next move flashes; the ask's fall its own
    await book(26008, 26012.6)
    expect(cellTint('arb-near-bid')).toBe(down)
    expect(cellTint('arb-near-ask')).toBe(down)
    await pass(FLASH_MS)
    expect(cellTint('arb-near-bid')).toBeNull()
    expect(cellTint('arb-near-ask')).toBeNull()

    // the list's rows, which recompute every 750 ms, carry no tint
    await press('arb-trade-sheet-backdrop')
    await pass(300)
    await book(26020, 26022)
    await pass(800)
    expect(cellTint('arb-row-pct-NFO-NIFTY-NEAR-NEXT')).toBeNull()
    expect(cellTint('arb-row-near-NFO-NIFTY-NEAR-NEXT')).toBeNull()
  })

  test('under reduced motion the sheet’s bid and ask never flash (G14)', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true)
    await setup()
    await open()
    await fireEvent.changeText(screen.getByTestId('arb-search'), 'NIFTY')
    await pass(20)
    await press('arb-row-NFO-NIFTY-NEAR-NEXT')
    for (const [i, bid] of [26010, 26011, 26009, 26012].entries()) {
      await act(async () =>
        services?.store.put(
          'NFO:NIFTY26NOV26FUT',
          {
            ltp: bid,
            depth: {
              buy: [{ price: bid, quantity: 450 }],
              sell: [{ price: 26012.8 + i, quantity: 75 }],
              levels: 1,
            },
          },
          'ws',
        ),
      )
      await pass(20)
      expect(text('arb-near-bid')).toBe(`Bid ${bid.toLocaleString('en-IN')}.00 × 450`)
      expect(cellTint('arb-near-bid')).toBeNull()
      expect(cellTint('arb-near-ask')).toBeNull()
      await pass(500)
    }
    expect(text('arb-near-bid')).toBe('Bid 26,012.00 × 450')
  })
})

/** The nearest element at or above `id` that is a control: what a tap on it lands on. */
function buttonOf(id: string) {
  let n: ReturnType<typeof screen.getByTestId> | null = screen.getByTestId(id)
  while (n && !['button', 'radio'].includes(n.props.accessibilityRole)) n = n.parent
  if (!n) throw new Error(`${id} is in no control`)
  return n
}

/** A button's hit area in dp: its box (width or minWidth, height or minHeight) and its hitSlop. */
function hitArea(id: string): { width: number; height: number } {
  const n = buttonOf(id)
  const st = StyleSheet.flatten(n.props.style) ?? {}
  const raw = n.props.hitSlop as
    | number
    | Partial<Record<'top' | 'bottom' | 'left' | 'right', number>>
  const slop =
    typeof raw === 'number'
      ? { top: raw, bottom: raw, left: raw, right: raw }
      : { top: 0, bottom: 0, left: 0, right: 0, ...raw }
  const size = (a: unknown, b: unknown) =>
    typeof a === 'number' ? a : typeof b === 'number' ? b : 0
  return {
    width: size(st.width, st.minWidth) + slop.left + slop.right,
    height: size(st.height, st.minHeight) + slop.top + slop.bottom,
  }
}

/** The tint of the box that holds `id`'s text (the nearest View above it), or null. */
function cellTint(id: string): string | null {
  let n = screen.getByTestId(id).parent
  while (n && n.type !== 'View') n = n.parent
  return (StyleSheet.flatten(n?.props.style)?.backgroundColor as string | undefined) ?? null
}
