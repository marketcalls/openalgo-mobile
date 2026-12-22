import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react-native'
import type { ReactElement } from 'react'
import {
  AccessibilityInfo,
  Alert,
  type AlertButton,
  BackHandler,
  Dimensions,
  Keyboard,
  Linking,
  Platform,
  StyleSheet,
} from 'react-native'
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils'
import { SafeAreaInsetsContext } from 'react-native-safe-area-context'
import { z } from 'zod'
import ToolsTab from '~/app/(app)/(tabs)/tools'
import ToolRoute from '~/app/(app)/tools/[toolId]'
import type { Capabilities } from '~/core/capabilities/gates'
import { usePrefs } from '~/core/config/prefs'
import { createProfileRepo, type ServerProfile } from '~/core/config/profile'
import * as haptics from '~/core/platform/haptics'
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
import { type DomHostProps, LINK_OPEN_EVERY_MS } from '~/dom/bridge/DomHost'
import {
  type DomEvent,
  type DomReply,
  type JSONValue,
  type NativeToDom,
  TOOL_PAGE_IDS,
  type ToolDomProps,
  type ToolIntent,
} from '~/dom/bridge/protocol'
import { CANCELLED_COPY, TOOL_ORDERS_LATER } from '~/dom/gateway/heldWrites'
import { MAX_TOOL_INFLIGHT } from '~/dom/gateway/requests'
import { TOOL_ALLOWLIST } from '~/dom/gateway/toolAllowlist'
import * as toolRoutes from '~/dom/gateway/toolRoutes'
import { MAX_TOOL_SYMBOLS } from '~/dom/gateway/wsEmulation'
import { BASKET_STILL_SENDING, OTHER_OUT } from '~/features/order'
import { brokerCaps } from '~/market/brokers/seed'
import { LiveRiskNoticeHost } from '~/market/components/LiveRiskNotice'
import { QUEUED_COPY } from '~/market/components/SessionBanners'
import { CHECKING, NOT_CHECKED } from '~/market/orders/outcome'
import { holdOrder, otherOrderOut } from '~/market/orders/pending'
import { LIVE_SURPRISE } from '~/market/orders/submit'
import { HOLD_COPY } from '~/market/orders/useHoldSheet'
import { TOOLS } from '~/market/tools/registry'
import { type Trading, TradingProvider, useTrading } from '~/market/trading'
import { SHEET_CLOSE_MS } from '~/ui/sheetMath'
import { ToastHost } from '~/ui/Toast'
import { tokens } from '~/ui/v3-tokens'
import funds from '../../../test/fixtures/openalgo-docs/funds.json'
import margin from '../../../test/fixtures/openalgo-docs/margin.json'
import { expectLog, keepExpectedLogs } from '../../../test/helpers/consoleLogs'
import { type Route, type ScriptedReply, scriptedFetch } from '../../../test/helpers/fakeFetch'
import { fakeSockets } from '../../../test/helpers/fakeSocket'
import { memoryKV } from '../../../test/helpers/memoryKV'
import { bearerOf, signedIn } from '../../../test/helpers/signedIn'
import { STILL_SENDING, WITHDRAWN } from './components/HeldOrderSheet'
import { istTime, toolSubtitle } from './components/ToolHeader'
import { TOOL_ENTRY } from './entries'
import { TOOL_ENTRY as WEB_TOOL_ENTRY } from './entries.web'
import type { ToolStatus } from './hooks/useToolGateway'
import {
  heldQueueLine,
  isToolPage,
  LONG_PASS,
  PORTFOLIO_NOTE,
  pageForPath,
  readHeldOrder,
  SHARE_FAILED,
  SIM_NOTICE,
  STOP_BACKTEST,
  TOOL_BUILD,
  TOOL_GONE_COPY,
  TOOL_GROUPS,
  TOOL_LINK_INCOMPLETE,
  TOOL_READY_TIMEOUT_MS,
  TOOL_TIMEOUT_COPY,
  tileState,
  UNREADABLE_ORDER,
} from './model'
import { BACK_WAIT_MS, COVER_HOLD_MS, TOOL_WEBVIEW } from './screens/ToolScreen'
import { TILE_COPY } from './tiles'

const mockRouter = { back: jest.fn(), push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() }
let mockParams: Record<string, string> = {}
/** Whether the tool is the screen in front; a ticket or a sheet over it takes the focus. */
const mockFocus = { on: true, subs: new Set<() => void>() }
/** The stack the tool screen sits in, as `navigation.getState()` gives it. */
let mockNavState: { index: number; routes: { name: string; params?: object }[] } = {
  index: 0,
  routes: [],
}
const mockNavigation = { setOptions: jest.fn(), getState: () => mockNavState }
/** Each render's `usePreventRemove(prevent, cb)`, as the native stack would see it. */
const mockPreventRemove = jest.fn()
const mockDisablePrevention = jest.fn()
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
    useNavigation: () => mockNavigation,
    useIsFocused,
    // as React Navigation runs it: at each focus, cleaned up at the blur
    useFocusEffect: (effect: () => undefined | (() => void)) => {
      const on = useIsFocused()
      useEffect(() => (on ? effect() : undefined), [on, effect])
    },
    usePreventRemove: (prevent: boolean, cb: unknown) => {
      mockPreventRemove(prevent, cb)
      return mockDisablePrevention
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
const auth: { authenticateAsync: jest.Mock; getEnrolledLevelAsync: jest.Mock } = jest.requireMock(
  'expo-local-authentication',
)
jest.mock('expo-file-system', () => {
  const written: { uri: string; content: string; options?: unknown }[] = []
  class File {
    uri: string
    constructor(...parts: unknown[]) {
      this.uri = parts.map((p) => (typeof p === 'string' ? p : 'cache')).join('/')
    }
    create() {}
    async write(content: string, options?: unknown) {
      written.push({ uri: this.uri, content, options })
    }
  }
  return { File, Paths: { cache: 'cache' }, __written: written }
})
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn(async () => {}) }))
const files: { __written: { uri: string; content: string; options?: unknown }[] } =
  jest.requireMock('expo-file-system')
const sharing: { shareAsync: jest.Mock } = jest.requireMock('expo-sharing')

/**
 * A DOM host that records what the screen gives it, as the real one would see it: each mount
 * (a new `key`) is a new page with its own number. The page itself is played by the test.
 */
type Host = DomHostProps<ToolDomProps> & { n: number }
const mockDom: { mounts: number; host: Host | null } = { mounts: 0, host: null }
jest.mock('~/dom/bridge/DomHost', () => {
  const { createElement, useEffect, useState } = require('react')
  const { View } = require('react-native')
  return {
    ...jest.requireActual('~/dom/bridge/DomHost'),
    DomHost: (p: DomHostProps<ToolDomProps>) => {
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
// The pages' own code runs in the dom project; here they are never loaded.
jest.mock('~/dom/tools/OptionToolsDom', () => ({ __esModule: true, default: () => null }))
jest.mock('~/dom/tools/PortfolioToolsDom', () => ({ __esModule: true, default: () => null }))
jest.mock('~/dom/tools/SectorRotationDom', () => ({ __esModule: true, default: () => null }))
jest.mock('~/dom/tools/SeriesToolsDom', () => ({ __esModule: true, default: () => null }))
jest.mock('~/dom/tools/VolSurfaceDom', () => ({ __esModule: true, default: () => null }))
jest.mock('~/dom/tools/StrategyBuilderDom', () => ({ __esModule: true, default: () => null }))
jest.mock('~/dom/tools/StrategyPortfolioDom', () => ({ __esModule: true, default: () => null }))

const ORIGIN = 'https://algo.example.com'
const PID = 'p0123456789ab'
// A Tuesday, 09:30 IST: NSE and NFO are open.
const T0 = Date.UTC(2026, 10, 24, 4, 0)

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
/** The first OpenAlgo with an app-info version and none of the tool endpoints. */
const OLD_CAPS: Capabilities = { ...CAPS, version: '2.0.0.0' }

const CE = 'NIFTY30DEC2624000CE'
const ok = (body: unknown): ScriptedReply => ({ status: 200, body })
const analyzer = (mode: 'live' | 'analyze') =>
  ok({ status: 'success', data: { mode, analyze_mode: mode === 'analyze', total_logs: 0 } })
const PLACED = ok({ status: 'success', orderid: '250408000989443' })
const book = (rows: unknown[]) => ok({ status: 'success', data: { orders: rows, statistics: {} } })
/** An orderbook row as the stock server sends it, placed `sec` seconds after 09:30 IST. */
const row = (orderid: string, sec = 0) => ({
  action: 'SELL',
  symbol: CE,
  exchange: 'NFO',
  orderid,
  product: 'NRML',
  quantity: '150',
  price: 120.5,
  pricetype: 'LIMIT',
  order_status: 'open',
  trigger_price: 0,
  timestamp: `24-Nov-2026 09:30:${String(sec).padStart(2, '0')}`,
})

/** The order a tool page sends, as the web's PlaceOrderDialog shapes it. */
const ORDER = {
  apikey: '__native__',
  strategy: 'Max Pain',
  exchange: 'NFO',
  symbol: CE,
  action: 'SELL',
  quantity: 150,
  pricetype: 'LIMIT',
  product: 'NRML',
  price: 120.5,
}

const BASE_ROUTES: Record<string, Route> = {
  'POST /api/v1/funds': ok(funds),
  'POST /api/v1/analyzer': analyzer('live'),
  'POST /api/v1/multiquotes': ok({ status: 'success', results: [] }),
  'POST /api/v1/orderbook': book([]),
  'POST /api/v1/positionbook': ok({ status: 'success', data: [] }),
  'POST /api/v1/tradebook': ok({ status: 'success', data: [] }),
  'POST /api/v1/symbol': (req) => {
    const { symbol, exchange } = req.body as { symbol: string; exchange: string }
    return ok({
      status: 'success',
      data: { symbol, exchange, name: 'NIFTY', lotsize: 75, tick_size: 0.05, freeze_qty: 1800 },
    })
  },
  'POST /api/v1/expiry': ok({ status: 'success', data: ['02-DEC-26', '30-DEC-26'] }),
  'POST /api/v1/placeorder': PLACED,
  'POST /api/v1/margin': ok(margin),
}

let services: Services | null = null
let fetchFake = scriptedFetch({})
/** The access token the last setup signed in with. */
let bearer = ''
/** Each fetch's abort signal, by its path. */
let signals: { path: string; signal: AbortSignal | undefined }[] = []
let trading: Trading | undefined
let view: { rerender: (el: ReactElement) => Promise<unknown>; unmount: () => unknown } | null = null
/** What the page was sent, in order, since it loaded. */
let delivered: NativeToDom[] = []
let insets = { top: 0, bottom: 0, left: 0, right: 0 }

/** The real container over a scripted server; `caps` replaces the stored capabilities. */
async function setup(
  routes: Record<string, Route> = {},
  o: { caps?: Capabilities; appLock?: boolean } = {},
) {
  // The device's sign-in, as onboarding leaves it (device-only design 8.1).
  const seed = signedIn(PROFILE)
  bearer = seed.accessToken
  fetchFake = scriptedFetch({ ...BASE_ROUTES, ...routes })
  signals = []
  const fetchSpy = ((input: RequestInfo | URL, init?: RequestInit) => {
    signals.push({ path: String(input).replace(ORIGIN, ''), signal: init?.signal ?? undefined })
    return fetchFake(input, init)
  }) as typeof fetch
  const sockets = fakeSockets()
  const kv = memoryKV({
    [`oa.${PID}.hasDevice`]: '1',
    [`oa.${PID}.caps`]: JSON.stringify(o.caps ?? CAPS),
  })
  await createProfileRepo(kv).save(seed.profile)
  const deps: AppDeps = {
    fetch: fetchSpy,
    WebSocketImpl: sockets.WebSocketImpl,
    secureKV: memoryKV(seed.secure),
    kv,
    now: () => Date.now(),
    uuid: () => 'u',
    allowDevHosts: false,
    lock: {
      // with appLock, every return from the background locks
      settings: () => ({ enabled: o.appLock ?? false, lockAfterMs: o.appLock ? 0 : 60_000 }),
      authenticate: async () => true,
      available: async () => true,
      confirm: async () => 'ok',
    },
  }
  const s = createServices(seed.profile, deps)
  services = s
  await s.caps.load()
  await s.lock.unlock()
  // the unlock's own book refresh (a 500 ms debounce) goes before the tool opens
  await pass(600)
  // the header's badge, which the tabs layout's useAnalyzer writes once it has read the mode
  useConnection.getState().set({ analyzer: 'live' })
  return s
}

const Grab = () => {
  trading = useTrading()
  return null
}

const tree = (s: Services, node: ReactElement | null) => (
  <SafeAreaInsetsContext.Provider value={insets}>
    <ServicesProvider value={s}>
      <TradingProvider now={Date.now}>
        <QueryClientProvider client={s.queryClient}>
          <TickStoreContext.Provider value={s.store}>
            <LiveContext.Provider
              value={{ realtime: s.realtime, polling: s.polling, store: s.store }}
            >
              <Grab />
              {node}
              <ToastHost />
              {/* the app shell's (app/(app)/_layout.tsx) */}
              <LiveRiskNoticeHost locked={false} />
            </LiveContext.Provider>
          </TickStoreContext.Provider>
        </QueryClientProvider>
      </TradingProvider>
    </ServicesProvider>
  </SafeAreaInsetsContext.Provider>
)

/** The app's shell first, then `node` pushed over it. */
async function show(node: ReactElement) {
  if (!services) throw new Error('setup first')
  view = await render(tree(services, null))
  await pass(10)
  await view.rerender(tree(services, node))
  await pass(10)
}
/** Opens `/tools/<toolId>`, with the page's query string `q` when given. */
const openTool = (toolId: string, q?: string) => {
  mockParams = q === undefined ? { toolId } : { toolId, q }
  mockNavState = { index: 0, routes: [{ name: 'tools/[toolId]', params: mockParams }] }
  return show(<ToolRoute />)
}
/** The tool screen goes (back, or another tab); the shell and its toast stay. */
async function leave() {
  if (!services || !view) throw new Error('open first')
  await view.rerender(tree(services, null))
  await pass(10)
}

const pass = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms)
  })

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
/** The page has drawn after its init: the screen logs the open time. */
async function ready(page = 'maxpain', info: { csp?: boolean; webgl?: boolean } = {}) {
  const opened = expectLog(
    'info',
    new RegExp(`\\[tool\\] open ${page} \\d+ ms, csp (on|off), webgl (yes|no)$`),
  )
  await event({
    name: 'toolReady',
    info: { page, csp: info.csp ?? true, webgl: info.webgl ?? true },
  } as EventBody)
  return opened
}
/** Opens the tool, and its page loads and is ready. */
async function openReady(toolId = 'maxpain') {
  await openTool(toolId)
  await load()
  await ready(toolId)
}

let rids = 0
/** A page request, answered or not yet; `abort` is the page giving up on it. */
function request(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  o: { body?: JSONValue; query?: Record<string, string> } = {},
) {
  const out: { reply: DomReply | null; error: unknown; abort: () => void } = {
    reply: null,
    error: null,
    abort: () => {},
  }
  const ctl = new AbortController()
  out.abort = () => ctl.abort()
  void host()
    .handlers.request?.(
      { v: 1, kind: 'request', rid: ++rids, method, path, query: o.query, body: o.body },
      ctl.signal,
    )
    .then(
      (r) => {
        out.reply = r
      },
      (e: unknown) => {
        out.error = e
      },
    )
  return out
}
/** The page's held placeorder, with `body` (the web's ORDER by default). */
async function placeorder(body: JSONValue = ORDER) {
  const r = request('POST', '/api/v1/placeorder', { body })
  await pass(20)
  return r
}

const pushes = (topic: string) =>
  delivered.flatMap((m) => (m.kind === 'push' && m.topic === topic ? [m.payload] : []))
const requests = (id: string) => fetchFake.calls.filter((c) => c.url.endsWith(`/api/v1/${id}`))
const press = async (id: string) => {
  await fireEvent.press(screen.getByTestId(id))
  await pass(20)
}
const textOf = (n: unknown): string =>
  typeof n === 'string' ? n : ((n as { children?: unknown[] }).children ?? []).map(textOf).join('')
const text = (id: string) => textOf(screen.getByTestId(id))
const disabled = (id: string) => screen.getByTestId(id).props.accessibilityState?.disabled
const label = (id: string) => screen.getByTestId(id).props.accessibilityLabel
async function setFocus(on: boolean) {
  await act(async () => {
    mockFocus.on = on
    for (const fn of Array.from(mockFocus.subs)) fn()
  })
  await pass(20)
}
/** A route the test settles: still out until then. */
function gate() {
  let open: (r: ScriptedReply) => void = () => {}
  const promise = new Promise<ScriptedReply>((resolve) => {
    open = resolve
  })
  return { route: () => promise, open }
}
/** The last ToolScreen `usePreventRemove` call: whether it prevents, and its callback. */
const prevention = () => {
  const call = mockPreventRemove.mock.calls.at(-1) as
    | [boolean, (o: { data: { action: object }; repeat: () => void }) => void]
    | undefined
  if (!call) throw new Error('usePreventRemove was not called')
  return { prevent: call[0], blocked: call[1] }
}
/** Android's back, as BackHandler calls its listeners: the last added first, until one takes it. */
async function hardwareBack() {
  const listeners = (BackHandler.addEventListener as jest.Mock).mock.results
    .map((r, i) => ({
      sub: r.value as { remove: () => void },
      fn: (BackHandler.addEventListener as jest.Mock).mock.calls[i][1] as () => boolean,
    }))
    .filter((l) => !removed.has(l.sub))
  let taken = false
  await act(async () => {
    for (const l of listeners.reverse()) {
      if (l.fn()) {
        taken = true
        break
      }
    }
  })
  await pass(20)
  return taken
}
const removed = new Set<unknown>()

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
/** What the next native confirm answers: its ok button, or its dismiss. */
let confirmAnswer: 'ok' | 'cancel' = 'ok'

beforeEach(() => {
  jest.useFakeTimers({ now: T0 })
  useConnection.getState().reset()
  // acked on an earlier order (the notice's own tests: market/orders/liveRisk.test.ts, ticket)
  usePrefs.setState({ volSurfaceMode: null, liveRiskAck: true })
  mockFocus.on = true
  mockParams = {}
  mockNavState = { index: 0, routes: [] }
  mockDom.mounts = 0
  mockDom.host = null
  delivered = []
  insets = { top: 0, bottom: 0, left: 0, right: 0 }
  files.__written.length = 0
  removed.clear()
  asked = []
  confirmAnswer = 'ok'
  // The preset's own jest.fn: a test that turns reduced motion on would otherwise leave it on for
  // every later one (restoreAllMocks never resets it), and the sheets would close at once.
  jest.mocked(AccessibilityInfo.isReduceMotionEnabled).mockResolvedValue(false)
  const add = BackHandler.addEventListener.bind(BackHandler)
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((name, fn) => {
    const sub = add(name, fn)
    const wrapped = {
      remove: () => {
        removed.add(wrapped)
        sub.remove()
      },
    }
    return wrapped
  })
  jest.spyOn(Alert, 'alert').mockImplementation((title, _body, buttons?: AlertButton[]) => {
    asked.push(String(title))
    const pick = buttons?.find((b) =>
      confirmAnswer === 'ok' ? b.style !== 'cancel' : b.style === 'cancel',
    )
    pick?.onPress?.()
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
  trading = undefined
  jest.clearAllMocks()
  jest.restoreAllMocks()
  jest.useRealTimers()
})

describe('the Tools tab', () => {
  test('every tool is in exactly one group, Option Chain first; a 2.0.0.0 server shows Portfolio Backtester as needs 2.0.1.8', async () => {
    const ids = TOOL_GROUPS.flatMap((g) => g.ids)
    expect(new Set(ids).size).toBe(ids.length)
    expect([...ids].sort()).toEqual(TOOLS.map((t) => t.id).sort())
    expect(Object.keys(TOOL_BUILD).sort()).toEqual([...ids].sort())

    await setup({}, { caps: OLD_CAPS })
    await show(<ToolsTab />)
    const tiles = screen.getAllByTestId(/^tool-tile-(?!note-)/).map((n) => n.props.testID)
    expect(tiles).toEqual(ids.map((id) => `tool-tile-${id.toUpperCase()}`))
    expect(tiles[0]).toBe('tool-tile-OPTIONCHAIN')
    expect(text('tool-tile-note-PORTFOLIO-BACKTESTER')).toBe('Needs OpenAlgo 2.0.1.8')
    expect(text('tool-tile-note-SIP-BACKTESTER')).toBe('Needs OpenAlgo 2.0.1.8')
    expect(text('tool-tile-note-SECTOR-ROTATION')).toBe('Needs OpenAlgo 2.0.3.0')
    // the open ones show their line, the title and initials (on the raised mark: ToolTile.look.test)
    expect(screen.queryByTestId('tool-tile-note-MAXPAIN')).toBeNull()
    const maxpain = within(screen.getByTestId('tool-tile-MAXPAIN'))
    expect(maxpain.getByText('Max Pain')).toBeTruthy()
    expect(maxpain.getByText(TILE_COPY.maxpain?.line ?? '')).toBeTruthy()
    expect(maxpain.getByText('MP')).toBeTruthy()
  })

  // UX review 2026-12-07: no title, GD, SP and SB twice each, lines cut mid-word, and Option
  // Chain promising "quick order placement"
  test('a "Tools" title heads the list', async () => {
    await setup()
    await show(<ToolsTab />)
    const title = screen.getByTestId('tools-title')
    expect(title).toHaveTextContent('Tools')
    expect(title).toHaveProp('accessibilityRole', 'header')
  })

  test('every tool has its own two-letter mark, and a line that may take two lines, never cut to one', async () => {
    expect(Object.keys(TILE_COPY).sort()).toEqual(TOOLS.map((t) => t.id).sort())
    const marks = Object.values(TILE_COPY).map((t) => t.initials)
    expect(new Set(marks).size).toBe(marks.length)
    for (const m of marks) expect(m).toMatch(/^[A-Z]{2}$/)
    // short enough for two lines of a 412 dp phone at font scale 1.3
    for (const [id, t] of Object.entries(TILE_COPY))
      expect([id, t.line.length < 80]).toEqual([id, true])
    for (const [id, t] of Object.entries(TILE_COPY))
      expect([id, t.line]).not.toEqual([id, expect.stringMatching(/algorithmic/i)])

    await setup()
    await show(<ToolsTab />)
    for (const [id, t] of Object.entries(TILE_COPY)) {
      const tile = within(screen.getByTestId(`tool-tile-${id.toUpperCase()}`))
      expect(tile.getByText(t.initials)).toBeTruthy()
      expect(tile.getByText(t.line).props.numberOfLines).toBe(2)
    }
  })

  test("Option Chain's line says what the phone does: a strike opens its order ticket", () => {
    expect(TILE_COPY.optionchain?.line).toBe(
      'Live chain with Greeks and OI; tap a strike for its order ticket',
    )
    expect(TILE_COPY.optionchain?.line).not.toMatch(/quick order/i)
  })

  test('tileState: open, needs with the version and why, later; no caps yet is needs', () => {
    expect(tileState('maxpain', CAPS)).toEqual({ kind: 'open' })
    expect(tileState('optionchain', null)).toEqual({ kind: 'open' })
    expect(tileState('portfolio-backtester', CAPS)).toEqual({ kind: 'open' })
    expect(tileState('portfolio-backtester', OLD_CAPS)).toEqual({
      kind: 'needs',
      version: '2.0.1.8',
      product: 'web',
      reason: 'needs 2.0.1.8; the server is 2.0.0.0',
    })
    expect(tileState('sector-rotation', null)).toEqual({
      kind: 'needs',
      version: '2.0.3.0',
      product: 'web',
      reason: 'server version unknown',
    })
    expect(tileState('volsurface', CAPS)).toEqual({ kind: 'open' })
    expect(tileState('arbitrage', null)).toEqual({ kind: 'open' })
    expect(tileState('not-a-tool', CAPS)).toEqual({ kind: 'later' })
  })

  test('all 18 tiles open; none is later; Arbitrage opens the native screen', async () => {
    expect(Object.values(TOOL_BUILD).filter((b) => b.build === 'later')).toEqual([])
    expect(
      Object.entries(TOOL_BUILD)
        .filter(([, b]) => b.build === 'native')
        .map(([id]) => id),
    ).toEqual(['optionchain', 'arbitrage'])
    // plan E's feature gates stay
    expect(TOOL_BUILD['portfolio-backtester']?.feature).toBe('portfolioTools')
    expect(TOOL_BUILD['sector-rotation']?.feature).toBe('sectorRotation')
    await setup()
    await show(<ToolsTab />)
    const ids = TOOL_GROUPS.flatMap((g) => g.ids)
    expect(ids).toHaveLength(18)
    expect(screen.queryAllByTestId(/^tool-tile-note-/)).toEqual([])
    for (const id of ids) {
      await press(`tool-tile-${id.toUpperCase()}`)
      expect(mockRouter.push).toHaveBeenLastCalledWith(`/tools/${id}`)
    }
    expect(mockRouter.push).toHaveBeenCalledTimes(18)
    expect(screen.queryByTestId('toast')).toBeNull()

    // Arbitrage's screen is native: its scanner, no DOM page (features/arbitrage's suite); with
    // no instruments route here its contract lists do not download
    const notStored = expectLog(
      'warn',
      / WARN \[master\] (NFO|MCX): the instruments CSV was not stored/,
    )
    await openTool('arbitrage')
    await pass(50)
    expect(notStored).toHaveLength(2)
    expect(mockDom.mounts).toBe(0)
    expect(screen.getByTestId('arb-screen')).toBeTruthy()
    expect(screen.queryByTestId('tool-unavailable')).toBeNull()
  })

  test('a gated row never opens: both versions; Max Pain opens /tools/maxpain', async () => {
    await setup({}, { caps: OLD_CAPS })
    await show(<ToolsTab />)
    // a gated row is never a dead tap: both versions, and nothing opens
    await press('tool-tile-PORTFOLIO-BACKTESTER')
    expect(mockRouter.push).not.toHaveBeenCalled()
    expect(text('toast')).toBe('Needs OpenAlgo 2.0.1.8. This server is 2.0.0.0.')
    expect(label('tool-tile-PORTFOLIO-BACKTESTER')).toBe(
      'Portfolio Backtester, Needs OpenAlgo 2.0.1.8',
    )

    await press('tool-tile-MAXPAIN')
    expect(mockRouter.push).toHaveBeenCalledWith('/tools/maxpain')
    await press('tool-tile-OPTIONCHAIN')
    expect(mockRouter.push).toHaveBeenLastCalledWith('/tools/optionchain')
  })

  test('a server new enough but missing the endpoint says why', async () => {
    await setup({}, { caps: { ...CAPS, endpoints: ['portfolio/backtest', 'sip/backtest'] } })
    await show(<ToolsTab />)
    await press('tool-tile-SECTOR-ROTATION')
    expect(text('toast')).toBe(
      'Needs OpenAlgo 2.0.3.0. This server is 2.0.3.5, but swagger.json does not list sectorrotation.',
    )
  })
})

// Owner 2026-11-30: OpenAlgo Desktop's tools follow its own version table (all on from 1.0.0), and
// a tile that does not open names Desktop's version, never a web one.
describe('the Tools tab on OpenAlgo Desktop', () => {
  const DESKTOP: Capabilities = { ...CAPS, version: '1.0.11', product: 'desktop' }

  test('Desktop 1.0.11 opens every gated tool', () => {
    for (const id of [
      'portfolio-backtester',
      'sip-backtester',
      'portfolio-analyzer',
      'sector-rotation',
    ]) {
      expect([id, tileState(id, DESKTOP)]).toEqual([id, { kind: 'open' }])
    }
    // a web 2.0.0.0 still does not
    expect(tileState('portfolio-backtester', OLD_CAPS).kind).toBe('needs')
  })

  test("a Desktop missing the endpoint: Desktop's version on the tile and in the toast", async () => {
    const caps = { ...DESKTOP, endpoints: ['portfolio/backtest', 'sip/backtest'] }
    expect(tileState('sector-rotation', caps)).toEqual({
      kind: 'needs',
      version: '1.0.0',
      product: 'desktop',
      reason: 'swagger.json does not list sectorrotation',
    })
    await setup({}, { caps })
    await show(<ToolsTab />)
    expect(text('tool-tile-note-SECTOR-ROTATION')).toBe('Needs OpenAlgo Desktop 1.0.0')
    await press('tool-tile-SECTOR-ROTATION')
    expect(mockRouter.push).not.toHaveBeenCalled()
    expect(text('toast')).toBe(
      'Needs OpenAlgo Desktop 1.0.0. This server is OpenAlgo Desktop 1.0.11, but swagger.json does not list sectorrotation.',
    )
  })
})

describe('the tool route', () => {
  // Option Chain's native screen opens from this route too: features/optionchain's suite.
  test('an unknown id or a query a page cannot take is an incomplete link, with a way back', async () => {
    await setup()
    await openTool('nope')
    expect(screen.getByText(TOOL_LINK_INCOMPLETE)).toBeTruthy()
    expect(mockDom.mounts).toBe(0)
    await press('tool-back')
    expect(mockRouter.back).toHaveBeenCalledTimes(1)

    // the two tools the app no longer ships (owner, 2026-11-28) are unknown ids now: an old link
    // opens the same screen, mounts no page and reads nothing
    for (const id of ['oiprofile', 'straddlepnl']) {
      mockParams = { toolId: id }
      await view?.rerender(tree(services as Services, <ToolRoute />))
      expect([id, screen.getByTestId('tool-unavailable') !== null]).toEqual([id, true])
      expect(screen.getByText(TOOL_LINK_INCOMPLETE)).toBeTruthy()
      expect(mockDom.mounts).toBe(0)
      expect(isToolPage(id)).toBe(false)
      expect(TOOL_BUILD[id]).toBeUndefined()
      expect(pageForPath(`/${id}`)).toBeNull()
    }

    // ToolInit's search, checked before the page is made (^[A-Za-z0-9=&_-]{0,256}$)
    for (const q of ['load=3?x', 'a b', 'x'.repeat(257), 'load=%33']) {
      mockParams = { toolId: 'strategybuilder', q }
      await view?.rerender(tree(services as Services, <ToolRoute />))
      expect([q.slice(0, 12), screen.queryByText(TOOL_LINK_INCOMPLETE) !== null]).toEqual([
        q.slice(0, 12),
        true,
      ])
      expect(mockDom.mounts).toBe(0)
    }
  })

  test('each page id opens its family entry; the web preview maps the same pages', () => {
    expect(Object.keys(WEB_TOOL_ENTRY).sort()).toEqual(Object.keys(TOOL_ENTRY).sort())
    // every tool page has its entry, and every tile the tab opens as a page is one of them
    expect(Object.keys(TOOL_ENTRY).sort()).toEqual([...TOOL_PAGE_IDS].sort())
    for (const [id, b] of Object.entries(TOOL_BUILD))
      if (b.build === 'dom') expect({ id, page: isToolPage(id) }).toEqual({ id, page: true })
    expect(TOOL_ENTRY.maxpain).toBe(TOOL_ENTRY.gex)
    expect(TOOL_ENTRY['portfolio-analyzer']).toBe(TOOL_ENTRY['sip-backtester'])
    expect(TOOL_ENTRY['sector-rotation']).not.toBe(TOOL_ENTRY.maxpain)
    // plan F: one more option page; two series pages on one entry; Vol Surface, the builder and
    // its portfolio each on their own (rulings 7 and 12)
    expect(TOOL_ENTRY.strikeprofile).toBe(TOOL_ENTRY.gex)
    expect(TOOL_ENTRY.straddle).toBe(TOOL_ENTRY.ivchart)
    const own = [
      TOOL_ENTRY.gex,
      TOOL_ENTRY.ivchart,
      TOOL_ENTRY.volsurface,
      TOOL_ENTRY.strategybuilder,
      TOOL_ENTRY['strategybuilder-portfolio'],
      TOOL_ENTRY['sector-rotation'],
      TOOL_ENTRY['sip-backtester'],
    ]
    expect(new Set(own).size).toBe(7)
  })

  test("pageForPath reads a page's link by the registry's hrefs: a tool page, a native screen or null", () => {
    expect(pageForPath('/strategybuilder')).toBe('strategybuilder')
    expect(pageForPath('/strategybuilder/portfolio')).toBe('strategybuilder-portfolio')
    expect(pageForPath('/portfolio-backtester')).toBe('portfolio-backtester')
    expect(pageForPath('/volsurface')).toBe('volsurface')
    expect(pageForPath('/optionchain')).toBe('optionchain')
    expect(pageForPath('/arbitrage')).toBe('arbitrage')
    // every registry tool has a path to its screen
    for (const t of TOOLS) {
      const path = t.id === 'strategybuilder-portfolio' ? '/strategybuilder/portfolio' : `/${t.id}`
      expect(pageForPath(path)).toBe(t.id)
    }
    for (const path of [
      '/',
      '/login',
      '/nowhere',
      '/portfolio-backtester/results',
      '/strategybuilder-portfolio',
      '/strategybuilder/',
      'strategybuilder',
      '/STRATEGYBUILDER',
    ])
      expect({ path, page: pageForPath(path) }).toEqual({ path, page: null })
  })
})

describe('the tool screen', () => {
  test('the tool screen pushes init with the seeded broker caps after loaded', async () => {
    await setup()
    await openTool('maxpain')
    expect(host().Dom).toBe(TOOL_ENTRY.maxpain)
    expect(host().props).toEqual({ scheme: 'dark', page: 'maxpain', reduceMotion: false })
    expect(pushes('tool.init')).toEqual([])
    await load()
    const caps = brokerCaps('zerodha', '2.0.3.5', 'web')
    expect(caps.supported_exchanges).toContain('NFO')
    expect(pushes('tool.init')).toEqual([
      { page: 'maxpain', seed: { broker: 'zerodha', capabilities: caps, viewOnly: false } },
    ])
    // a page that loads again on its host gets its init again
    await load()
    expect(pushes('tool.init')).toHaveLength(1)
  })

  test('a skeleton until toolReady, then tool-ready; after 20 s Reload; a gone WebView shows Reload', async () => {
    await setup()
    await openTool('maxpain')
    expect(screen.getByTestId('tool-skeleton')).toBeTruthy()
    expect(screen.queryByTestId('tool-ready')).toBeNull()
    await load()
    const opened = await ready()
    expect(opened).toHaveLength(1)
    expect(label('tool-ready')).toBe('page maxpain')
    expect(label('tool-csp')).toBe('violations 0')
    // an option tool keeps its cover for its first figures, or 3 s
    expect(screen.getByTestId('tool-skeleton')).toBeTruthy()
    await pass(COVER_HOLD_MS)
    // then it fades over 150 ms
    expect(screen.getByTestId('tool-skeleton')).toBeTruthy()
    await pass(200)
    expect(screen.queryByTestId('tool-skeleton')).toBeNull()

    // a page that never gets ready
    await event({ name: 'loaded' })
    expect(screen.queryByTestId('tool-ready')).toBeNull()
    await pass(TOOL_READY_TIMEOUT_MS)
    expect(screen.getByText(TOOL_TIMEOUT_COPY)).toBeTruthy()
    expect(screen.queryByTestId('tool-dom')).toBeNull()
    await press('tool-reload')
    expect(host().n).toBe(2)
    expect(screen.getByTestId('tool-skeleton')).toBeTruthy()

    // the OS killed the WebView
    await load()
    await act(async () => host().onGone())
    await pass(20)
    expect(screen.getByText(TOOL_GONE_COPY)).toBeTruthy()
    await press('tool-reload')
    expect(host().n).toBe(3)
  })

  test('a release page that reports no CSP in force is not shown; a dev build shows it', async () => {
    const g = globalThis as unknown as { __DEV__: boolean }
    const dev = g.__DEV__
    await setup()
    await openTool('maxpain')
    await load()
    // (a release build's log prints nothing to the console: logger.ts)
    g.__DEV__ = false
    try {
      await ready('maxpain', { csp: false })
    } finally {
      g.__DEV__ = dev
    }
    expect(screen.queryByTestId('tool-ready')).toBeNull()
    expect(screen.getByText(TOOL_TIMEOUT_COPY)).toBeTruthy()
    // a dev build runs the dev policy; its probe is only logged
    g.__DEV__ = true
    try {
      await press('tool-reload')
      await load()
      await ready('maxpain', { csp: false })
    } finally {
      g.__DEV__ = dev
    }
    expect(label('tool-ready')).toBe('page maxpain')
  })

  test('a refused init fails the first load; an error after ready is only logged', async () => {
    await setup()
    await openTool('maxpain')
    await load()
    const lines = expectLog('warn', /\[tool\] maxpain did not load: bad init$/)
    await event({ name: 'error', message: 'bad init', load: true })
    expect(lines).toHaveLength(1)
    expect(screen.getByText(TOOL_TIMEOUT_COPY)).toBeTruthy()
    await press('tool-reload')
    await load()
    await ready()
    const own = expectLog('warn', /\[tool\] maxpain page error: ResizeObserver loop$/)
    await event({ name: 'error', message: 'ResizeObserver loop' })
    await event({ name: 'pageError', message: 'ResizeObserver loop' })
    expect(own).toHaveLength(1)
    expect(screen.getByTestId('tool-ready')).toBeTruthy()
  })

  test('the page cover holds for the first figures, then fades; under reduced motion at once', async () => {
    const figures = gate()
    await setup({ 'POST /api/v1/optionchain': figures.route })
    await openReady()
    // the page asks for its figures: the cover waits for them
    const r = request('POST', '/oitracker/api/maxpain', {
      body: { underlying: 'NIFTY', exchange: 'NFO', expiry_date: '02DEC26' },
    })
    await pass(1_000)
    expect(screen.getByTestId('tool-skeleton')).toBeTruthy()
    await act(async () => figures.open({ status: 500, body: { status: 'error', message: 'x' } }))
    await pass(50)
    expect(r.reply).not.toBeNull()
    // two frames after the reply, the fade
    await pass(50)
    await pass(200)
    expect(screen.queryByTestId('tool-skeleton')).toBeNull()

    // reduced motion: the cover goes at once, with no fade
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true)
    await press('tool-back')
    await leave()
    await openReady()
    await pass(COVER_HOLD_MS)
    expect(screen.queryByTestId('tool-skeleton')).toBeNull()
    expect(host().props.reduceMotion).toBe(true)
  })

  test('the WebView and the cover sit on the theme background; the page scrolls itself', async () => {
    await setup()
    await openTool('maxpain')
    expect(host().webview).toBe(TOOL_WEBVIEW.dark)
    expect(TOOL_WEBVIEW.dark).toEqual({
      style: { flex: 1, backgroundColor: tokens.dark.background },
      containerStyle: { flex: 1, backgroundColor: tokens.dark.background },
      scrollEnabled: true,
    })
    expect(TOOL_WEBVIEW.light.style.backgroundColor).toBe(tokens.light.background)
  })

  test('one LIVE badge on the screen, in the header; the true badges sit in the subtitle line', async () => {
    await setup()
    useConnection.getState().set({ feed: 'polling', transport: 'http' })
    await openReady()
    expect(screen.getAllByText('LIVE')).toHaveLength(1)
    expect(text('tool-mode')).toBe('LIVE')
    expect(screen.queryByTestId('mode-badge')).toBeNull()
    const line = within(screen.getByTestId('tool-subtitle'))
    expect(line.getByTestId('badge-polling')).toBeTruthy()
    expect(line.getByTestId('badge-http')).toBeTruthy()
    expect(text('tool-title')).toBe('Max Pain')
    // a title tap scrolls the page to its top
    await press('tool-title')
    expect(pushes('tool.top')).toEqual([null])
  })

  test('the subtitle: updating, then updated at the server time; a failure says why and how to retry', async () => {
    const chain = gate()
    await setup({ 'POST /api/v1/optionchain': chain.route })
    await openReady()
    expect(text('tool-subtitle-text')).toBe('')
    const body = { underlying: 'NIFTY', exchange: 'NFO', expiry_date: '02DEC26' }
    request('POST', '/oitracker/api/maxpain', { body })
    await pass(20)
    expect(text('tool-subtitle-text')).toBe('Updating…')
    await act(async () =>
      chain.open({ status: 400, body: { status: 'error', message: 'Invalid expiry date' } }),
    )
    await pass(200)
    expect(text('tool-subtitle-text')).toMatch(
      /^Couldn't update · 09:30:\d\d · .+\. Tap Refresh to retry\.$/,
    )
    // and a DomHost that never changed for any of it
    expect(mockDom.mounts).toBe(1)
  })

  test('toolSubtitle states, first that applies', () => {
    const at = T0 + 5_000
    const st = (o: Partial<ToolStatus>): ToolStatus => ({
      updating: 0,
      last: null,
      longSince: null,
      progress: null,
      capped: 0,
      ...o,
    })
    expect(istTime(at)).toBe('09:30:05')
    expect(toolSubtitle(st({}), T0).text).toBe('')
    expect(toolSubtitle(st({ last: { ok: true, at } }), T0).text).toBe('Updated 09:30:05')
    expect(toolSubtitle(st({ updating: 1, last: { ok: true, at } }), T0).text).toBe('Updating…')
    expect(toolSubtitle(st({ updating: 1, longSince: T0 - 500 }), T0).text).toBe('Updating…')
    expect(toolSubtitle(st({ updating: 1, longSince: T0 - 65_000 }), T0).text).toBe('Working… 1:05')
    const failed = toolSubtitle(
      st({ updating: 1, longSince: T0 - 65_000, last: { ok: false, at, message: 'No data' } }),
      T0,
    )
    expect(failed).toEqual({
      text: "Couldn't update · 09:30:05 · No data. Tap Refresh to retry.",
      tone: 'warning',
    })
    // a sentence that ends itself is not closed twice; no message, the time then the way on
    const told = (message: string) =>
      toolSubtitle(st({ last: { ok: false, at, message } }), T0).text
    expect(told('Too many requests at once. Try again.')).toBe(
      "Couldn't update · 09:30:05 · Too many requests at once. Try again. Tap Refresh to retry.",
    )
    expect(told('')).toBe("Couldn't update · 09:30:05. Tap Refresh to retry.")
    expect(
      toolSubtitle(
        st({ last: failed as never, progress: { label: 'History', done: 3, total: 12 } }),
        T0,
      ),
    ).toEqual({ text: 'History: 3 of 12', tone: 'muted', progress: 0.25 })
    // plan F: the page's own way to retry; the socket's caps, under a failure and over the rest
    const noMessage = { ok: false as const, at, message: '' }
    expect(toolSubtitle(st({ last: noMessage }), T0, 'Load Surface').text).toBe(
      "Couldn't update · 09:30:05. Tap Load Surface to retry.",
    )
    expect(toolSubtitle(st({ capped: 1, updating: 1, last: { ok: true, at } }), T0)).toEqual({
      text: 'Live prices paused for 1 contract: a tool streams at most 120.',
      tone: 'warning',
    })
    expect(
      toolSubtitle(st({ capped: 4, last: { ok: false, at, message: 'No data' } }), T0).tone,
    ).toBe('warning')
    expect(
      toolSubtitle(st({ capped: 4, last: { ok: false, at, message: 'No data' } }), T0).text,
    ).toMatch(/^Couldn't update/)
  })

  test('a CSP violation and the layout probe show in their probes, and the overflow is logged', async () => {
    await setup()
    await openReady()
    await event({ name: 'violation', directive: 'connect-src' })
    expect(label('tool-csp')).toBe('violations 1')
    expect(screen.queryByTestId('tool-layout')).toBeNull()
    const logged = expectLog('info', /\[tool\] maxpain overflow \d+px$/)
    await event({ name: 'layout', overflow: 0 })
    expect(label('tool-layout')).toBe('overflow 0')
    await event({ name: 'layout', overflow: 12 })
    await event({ name: 'layout', overflow: 3 })
    expect(label('tool-layout')).toBe('overflow 12')
    expect(logged).toHaveLength(3)
  })

  test('the keyboard pads the page only when the window did not shrink for it', async () => {
    jest.replaceProperty(Platform, 'OS', 'android')
    insets = { top: 24, bottom: 20, left: 0, right: 0 }
    const listeners = new Map<string, (e: { endCoordinates: { height: number } }) => void>()
    const addListener = Keyboard.addListener.bind(Keyboard)
    jest.spyOn(Keyboard, 'addListener').mockImplementation((name, fn) => {
      listeners.set(name, fn as never)
      return addListener(name, fn)
    })
    const window = { width: 360, height: 780, scale: 3, fontScale: 1 }
    jest.spyOn(Dimensions, 'get').mockImplementation(() => window)
    await setup()
    await openReady()
    const pad = () => screen.getByTestId('tool-body').props.style
    const keyboard = (name: string) =>
      act(async () => listeners.get(name)?.({ endCoordinates: { height: 300 } }))

    // edge to edge: the window stays 780 high, so the page is padded above the keyboard
    await keyboard('keyboardDidShow')
    expect(pad()).toEqual(expect.arrayContaining([{ paddingBottom: 280 }]))
    await keyboard('keyboardDidHide')
    expect(pad()).toEqual(expect.arrayContaining([{ paddingBottom: 0 }]))
    // the window resized for it: no padding
    window.height = 480
    await keyboard('keyboardDidShow')
    expect(pad()).toEqual(expect.arrayContaining([{ paddingBottom: 0 }]))
  })
})

describe('back', () => {
  test('back asks the page first: handled stays, unanswered leaves after 150 ms, not handled leaves', async () => {
    await setup()
    await openReady()
    await press('tool-back')
    expect(pushes('tool.back')).toHaveLength(1)
    await event({ name: 'back', handled: true })
    await pass(BACK_WAIT_MS)
    expect(mockRouter.back).not.toHaveBeenCalled()

    // Android's back, unanswered
    expect(await hardwareBack()).toBe(true)
    expect(pushes('tool.back')).toHaveLength(2)
    await pass(BACK_WAIT_MS)
    expect(mockDisablePrevention).toHaveBeenCalled()
    expect(mockRouter.back).toHaveBeenCalledTimes(1)
  })

  test('on a report route back goes to its builder and the swipe is off; the main view swipes', async () => {
    await setup()
    await openReady('portfolio-backtester')
    expect(mockNavigation.setOptions).toHaveBeenLastCalledWith({ gestureEnabled: true })
    await event({ name: 'route', path: '/portfolio-backtester/results' })
    expect(mockNavigation.setOptions).toHaveBeenLastCalledWith({ gestureEnabled: false })
    await press('tool-back')
    await event({ name: 'back', handled: true })
    await event({ name: 'route', path: '/portfolio-backtester' })
    await pass(BACK_WAIT_MS)
    expect(mockRouter.back).not.toHaveBeenCalled()
    expect(mockNavigation.setOptions).toHaveBeenLastCalledWith({ gestureEnabled: true })

    // the swipe on the main view: the stack's pop waits for the page, then goes on
    const { prevent, blocked } = prevention()
    expect(prevent).toBe(true)
    const repeat = jest.fn()
    await act(async () =>
      blocked({ data: { action: { type: 'POP', payload: { count: 1 } } }, repeat }),
    )
    await pass(20)
    expect(pushes('tool.back')).toHaveLength(2)
    await event({ name: 'back', handled: false })
    expect(repeat).toHaveBeenCalledTimes(1)
    expect(mockRouter.back).not.toHaveBeenCalled()
    // somewhere else (another screen in its place) goes at once, asking nothing
    const away = jest.fn()
    await act(async () =>
      prevention().blocked({ data: { action: { type: 'POP_TO' } }, repeat: away }),
    )
    expect(away).toHaveBeenCalledTimes(1)
    expect(pushes('tool.back')).toHaveLength(2)
  })

  test('before the page is ready, back leaves at once', async () => {
    await setup()
    await openTool('maxpain')
    expect(prevention().prevent).toBe(false)
    await press('tool-back')
    expect(mockRouter.back).toHaveBeenCalledTimes(1)
    expect(pushes('tool.back')).toEqual([])
  })

  test('leaving with a pass still running asks first: Stay keeps it, Leave stops it', async () => {
    const backtest = gate()
    await setup({ 'POST /api/v1/portfolio/backtest': backtest.route })
    await openReady('portfolio-backtester')
    const r = request('POST', '/api/v1/portfolio/backtest', {
      body: {
        apikey: '__native__',
        holdings: [],
        start_date: '2024-01-01',
        end_date: '2024-12-31',
      },
    })
    await pass(2_000)
    expect(text('tool-subtitle-text')).toBe('Working… 0:02')
    confirmAnswer = 'cancel'
    await press('tool-back')
    await pass(BACK_WAIT_MS)
    expect(asked).toEqual([STOP_BACKTEST])
    expect(mockRouter.back).not.toHaveBeenCalled()
    const sent = signals.find((x) => x.path === '/api/v1/portfolio/backtest')
    expect(sent?.signal?.aborted).toBe(false)

    confirmAnswer = 'ok'
    await press('tool-back')
    await pass(BACK_WAIT_MS)
    expect(asked).toEqual([STOP_BACKTEST, STOP_BACKTEST])
    expect(sent?.signal?.aborted).toBe(true)
    expect(mockRouter.back).toHaveBeenCalledTimes(1)
    expect(r.reply).not.toBeNull()
  })
})

describe('the gateway', () => {
  test("a long pass is plan E's: each LONG_PASS path is a pass or download row, and the strategy pages' reads are none", () => {
    const rows = Object.entries(TOOL_ALLOWLIST).flatMap(([page, list]) =>
      list.map((r) => ({ page, ...r })),
    )
    const passes = rows.filter(
      (r) => r.method === 'POST' && (r.kind === 'pass' || r.kind === 'download'),
    )
    for (const path of LONG_PASS) {
      expect([path, passes.some((r) => r.path === path)]).toEqual([path, true])
    }
    expect(new Set(passes.filter((r) => LONG_PASS.has(r.path)).map((r) => r.page))).toEqual(
      new Set(['portfolio-backtester', 'sip-backtester', 'portfolio-analyzer', 'sector-rotation']),
    )
    // Strategy Builder's and its portfolio's /api/v1 reads answer in a moment
    expect(
      passes
        .filter((r) => r.page.startsWith('strategybuilder'))
        .map((r) => [r.path, LONG_PASS.has(r.path)]),
    ).toEqual(
      // the builder's four, then the portfolio's one (its own list)
      ['expiry', 'quotes', 'multiquotes', 'margin', 'multiquotes'].map((id) => [
        `/api/v1/${id}`,
        false,
      ]),
    )
  })

  test('the startup calls are answered on the phone; an error report is counted, never read or sent', async () => {
    await setup()
    await openReady()
    const before = fetchFake.calls.length
    const caps = request('GET', '/api/broker/capabilities')
    const mode = request('GET', '/auth/analyzer-mode')
    const key = request('GET', '/api/websocket/apikey')
    const csrf = request('GET', '/auth/csrf-token')
    const counted = expectLog('info', /\[tool\] maxpain error reports \d+$/)
    const reports = [1, 2].map(() =>
      request('POST', '/admin/api/errors/client', { body: { message: 'boom', url: 'x' } }),
    )
    const logout = request('POST', '/auth/logout')
    await pass(100)
    expect(caps.reply).toEqual({
      status: 200,
      body: { status: 'success', data: brokerCaps('zerodha', '2.0.3.5', 'web') },
    })
    expect(mode.reply?.body).toEqual({
      status: 'success',
      data: { mode: 'live', analyze_mode: false },
    })
    expect(key.reply?.body).toEqual({ status: 'success', api_key: '__native__' })
    expect(csrf.reply?.body).toEqual({ csrf_token: 'native' })
    expect(reports.map((r) => r.reply?.status)).toEqual([204, 204])
    // once per 10 s, the count only
    expect(counted).toEqual([expect.stringMatching(/error reports 1$/)])
    expect(logout.reply?.status).toBe(403)
    // only the mode read may reach the server
    for (const c of fetchFake.calls.slice(before)) expect(c.url).toBe(`${ORIGIN}/api/v1/analyzer`)
  })

  test("under polling the page's socket closes as it opens (no tool here reads it)", async () => {
    await setup()
    useConnection.getState().set({ feed: 'polling' })
    await openReady()
    await act(async () =>
      host().handlers.socket?.({
        v: 1,
        kind: 'socket',
        sid: 1,
        op: 'open',
        url: 'wss://native.invalid/ws',
      }),
    )
    await pass(20)
    expect(delivered).toContainEqual({ kind: 'socket', sid: 1, event: 'close' })
  })

  test('hidden behind another screen: no request reaches Api; on focus, three identical ones become one call (RF 5)', async () => {
    await setup()
    await openReady()
    const expiries = jest.spyOn((trading as Trading).options, 'expiries')
    await setFocus(false)
    const query = { exchange: 'NFO', underlying: 'NIFTY', instrumenttype: 'options' }
    const three = [1, 2, 3].map(() => request('GET', '/search/api/expiries', { query }))
    await pass(1_000)
    expect(requests('expiry')).toHaveLength(0)
    expect(expiries).not.toHaveBeenCalled()
    expect(three.every((r) => r.reply === null)).toBe(true)

    await setFocus(true)
    await pass(100)
    expect(expiries).toHaveBeenCalledTimes(1)
    expect(requests('expiry')).toHaveLength(1)
    for (const r of three) {
      expect(r.reply).toEqual({
        status: 200,
        body: { status: 'success', expiries: ['02-DEC-26', '30-DEC-26'] },
      })
    }
  })

  test('hidden for many Auto ticks: identical waiting requests share one slot, so none is refused and the newest gets the reply', async () => {
    // IV Smile on Auto every 30 s, behind another screen for over 8 minutes: more identical
    // requests than a tool page's cap wait, and the page keeps only its newest one's answer
    await setup()
    await openReady()
    await setFocus(false)
    const query = { exchange: 'NFO', underlying: 'NIFTY', instrumenttype: 'options' }
    const ticks = Array.from({ length: MAX_TOOL_INFLIGHT + 4 }, () =>
      request('GET', '/search/api/expiries', { query }),
    )
    await pass(1_000)
    expect(ticks.every((r) => r.reply === null)).toBe(true)
    // distinct requests still count one slot each: the cap holds
    const others = Array.from({ length: MAX_TOOL_INFLIGHT - 1 }, (_, i) =>
      request('GET', '/search/api/expiries', { query: { ...query, underlying: `U${i}` } }),
    )
    const over = request('GET', '/search/api/expiries', { query: { ...query, underlying: 'OVER' } })
    await pass(20)
    expect(others.every((r) => r.reply === null)).toBe(true)
    expect(over.reply?.status).toBe(429)

    await setFocus(true)
    // (sixteen reads through the read lane's pacing)
    await pass(5_000)
    // the ticks as one call, and each other underlying's own
    expect(requests('expiry').length).toBe(MAX_TOOL_INFLIGHT)
    for (const r of ticks) {
      expect(r.reply).toEqual({
        status: 200,
        body: { status: 'success', expiries: ['02-DEC-26', '30-DEC-26'] },
      })
    }
  })

  test('two identical held orders that wait through one hidden period are two reviews, never one', async () => {
    await setup()
    await openReady()
    await setFocus(false)
    const a = await placeorder()
    const b = await placeorder()
    await pass(1_000)
    await setFocus(true)
    await pass(100)
    // the first is on show, the second waits its turn: each is its own order
    expect(screen.getByTestId('tool-held-sheet')).toBeTruthy()
    expect(text('tool-held-queue')).toBe(heldQueueLine(1))
    await press('tool-held-cancel')
    expect(a.reply).toEqual({ status: 400, body: { status: 'error', message: CANCELLED_COPY } })
    expect(b.reply).toBeNull()
    expect(screen.getByTestId('tool-held-sheet')).toBeTruthy()
    await press('tool-held-cancel')
    expect(b.reply).toEqual({ status: 400, body: { status: 'error', message: CANCELLED_COPY } })
    expect(requests('placeorder')).toHaveLength(0)
  })

  test('a waiting request the page gives up on leaves its group; the others still get the reply', async () => {
    await setup()
    await openReady()
    await setFocus(false)
    const query = { exchange: 'NFO', underlying: 'NIFTY' }
    const a = request('GET', '/search/api/expiries', { query })
    const b = request('GET', '/search/api/expiries', { query })
    a.abort()
    await pass(20)
    await setFocus(true)
    await pass(100)
    expect(b.reply?.status).toBe(200)
    expect(requests('expiry')).toHaveLength(1)
  })

  test('background, the lock or the share sheet never abort a request in flight', async () => {
    const backtest = gate()
    await setup({ 'POST /api/v1/portfolio/backtest': backtest.route })
    await openReady('portfolio-backtester')
    const r = request('POST', '/api/v1/portfolio/backtest', {
      body: {
        apikey: '__native__',
        holdings: [],
        start_date: '2024-01-01',
        end_date: '2024-12-31',
      },
    })
    await pass(20)
    await setFocus(false)
    await pass(1_000)
    await setFocus(true)
    const sent = signals.find((x) => x.path === '/api/v1/portfolio/backtest')
    expect(sent?.signal?.aborted).toBe(false)
    await act(async () => backtest.open(ok({ status: 'success', metrics: {} })))
    await pass(20)
    expect(r.reply).toEqual({ status: 200, body: { status: 'success', metrics: {} } })
    // the page's key placeholder never travels; the client adds the sign-in
    const [sentBacktest] = requests('portfolio/backtest')
    expect(sentBacktest?.body).not.toHaveProperty('apikey')
    expect(sentBacktest && bearerOf(sentBacktest)).toBe(bearer)
  })

  test('leaving with a backtest in flight aborts it; an unconfirmed held order is answered cancelled, never sent (RF 5)', async () => {
    const backtest = gate()
    await setup({ 'POST /api/v1/portfolio/backtest': backtest.route })
    await openReady('portfolio-backtester')
    const run = request('POST', '/api/v1/portfolio/backtest', {
      body: {
        apikey: '__native__',
        holdings: [],
        start_date: '2024-01-01',
        end_date: '2024-12-31',
      },
    })
    const order = await placeorder()
    expect(screen.getByTestId('tool-held-sheet')).toBeTruthy()
    // and one more waiting behind it
    const next = await placeorder({ ...ORDER, quantity: 75 })
    await leave()
    const sent = signals.find((x) => x.path === '/api/v1/portfolio/backtest')
    expect(sent?.signal?.aborted).toBe(true)
    expect(order.reply).toEqual({
      status: 400,
      body: { status: 'error', message: CANCELLED_COPY },
    })
    expect(next.reply).toEqual(order.reply)
    expect(run.reply).not.toBeNull()
    await pass(60_000)
    expect(requests('placeorder')).toHaveLength(0)
  })

  test("the device routes get the Greeks gate, the screen's focus, its progress line, one intervals read and a lifetime each load ends", async () => {
    const made = jest.spyOn(toolRoutes, 'createToolRoutes')
    await setup({
      'POST /api/v1/intervals': ok({ status: 'success', data: { minutes: ['1m', '5m'] } }),
    })
    await openReady()
    const deps = made.mock.calls.at(-1)?.[1].deps
    if (!deps) throw new Error('no tool routes were made')
    expect(deps.greeksOnServer()).toBe(true)

    expect(await deps.intervals()).toEqual({ minutes: ['1m', '5m'] })
    expect(await deps.intervals()).toEqual({ minutes: ['1m', '5m'] })
    expect(requests('intervals')).toHaveLength(1)

    await act(async () => deps.progress({ label: 'Previous-day OI', done: 23, total: 82 }))
    expect(text('tool-subtitle-text')).toBe('Previous-day OI: 23 of 82')
    expect(screen.getByTestId('tool-progress')).toBeTruthy()

    // hidden: a wait ends on focus, or at once when its own signal aborts
    expect(deps.active()).toBe(true)
    await setFocus(false)
    expect(deps.active()).toBe(false)
    let shown = false
    void deps.untilActive(new AbortController().signal).then(() => {
      shown = true
    })
    const given = new AbortController()
    const dropped = deps.untilActive(given.signal)
    given.abort()
    await expect(dropped).rejects.toMatchObject({ name: 'AbortError' })
    await pass(1_000)
    expect(shown).toBe(false)
    await setFocus(true)
    expect(shown).toBe(true)
    expect(deps.active()).toBe(true)

    // the page loads again: the first load's lifetime ends, the next has its own; leaving ends it
    const first = deps.lifetime
    await load()
    expect(first.aborted).toBe(true)
    const second = deps.lifetime
    expect(second.aborted).toBe(false)
    await leave()
    expect(second.aborted).toBe(true)
  })

  test('a save intent writes the file and opens the share sheet; a chart intent is refused', async () => {
    await setup()
    await openReady('sector-rotation')
    const intent: ToolIntent = {
      type: 'save',
      name: 'sector-rotation.png',
      mime: 'image/png',
      base64: 'iVBORw0KGgo=',
    }
    await act(async () => host().handlers.intent?.({ v: 1, kind: 'intent', intent }))
    await pass(20)
    expect(files.__written).toEqual([
      {
        uri: 'cache/sector-rotation.png',
        content: 'iVBORw0KGgo=',
        options: { encoding: 'base64' },
      },
    ])
    expect(sharing.shareAsync).toHaveBeenCalledWith('cache/sector-rotation.png', {
      mimeType: 'image/png',
      dialogTitle: 'Save file',
    })

    // a share sheet that cannot open says so
    sharing.shareAsync.mockRejectedValueOnce(new Error('no activity'))
    const failed = expectLog('warn', /\[tool\] could not share a file/)
    await act(async () => host().handlers.intent?.({ v: 1, kind: 'intent', intent }))
    await pass(20)
    expect(failed).toHaveLength(1)
    expect(text('toast')).toBe(SHARE_FAILED)

    const refused = expectLog('warn', /\[tool\] refused a trade intent from sector-rotation$/)
    await act(async () =>
      host().handlers.intent?.({
        v: 1,
        kind: 'intent',
        intent: { type: 'trade', inst: { exchange: 'NSE', symbol: 'INFY' }, side: 'BUY', lots: 1 },
      }),
    )
    expect(refused).toHaveLength(1)
    expect(mockRouter.push).not.toHaveBeenCalled()
  })

  test('the tearsheet is saved and shared once, as HTML named by its period; the page gets its in-app answer', async () => {
    await setup({
      'POST /api/v1/portfolio/tearsheet': {
        status: 200,
        contentType: 'text/html',
        body: '<html>tearsheet</html>',
      },
    })
    await openReady('portfolio-backtester')
    const r = request('POST', '/api/v1/portfolio/tearsheet', {
      body: {
        apikey: '__native__',
        holdings: [],
        start_date: '2024-01-01',
        end_date: '2024-12-31',
      },
    })
    await pass(50)
    expect(r.reply?.status).toBe(200)
    expect(files.__written).toEqual([
      {
        uri: 'cache/OpenAlgo-tearsheet-2024-01-01-to-2024-12-31.html',
        content: '<html>tearsheet</html>',
        options: undefined,
      },
    ])
    expect(sharing.shareAsync).toHaveBeenCalledTimes(1)
  })
})

describe('the simulation caption (controller follow-up 3)', () => {
  /** The backtests, the simulations and the projected payoffs (the registry decides). */
  const SIMULATED = [
    'portfolio-backtester',
    'sip-backtester',
    'portfolio-analyzer',
    'strategybuilder',
    'strategybuilder-portfolio',
  ]

  test('the registry entry is the switch: simulation on exactly the backtests, simulations and payoffs', () => {
    expect(
      Object.entries(TOOL_BUILD)
        .filter(([, b]) => b.simulation === true)
        .map(([id]) => id)
        .sort(),
    ).toEqual([...SIMULATED].sort())
    // word for word (owner decision 2026-11-28)
    expect(SIM_NOTICE).toBe(
      'Historical simulation or projection. Past results do not guarantee future returns. Not investment advice.',
    )
  })

  test('each of them shows it under the header: muted, 12 sp, wrapping, in the column above the page', async () => {
    await setup()
    for (const id of SIMULATED) {
      await openTool(id)
      const caption = screen.getByTestId('tool-sim-notice')
      expect(text('tool-sim-notice')).toBe(SIM_NOTICE)
      const style = StyleSheet.flatten(caption.props.style)
      expect(style.fontSize).toBeGreaterThanOrEqual(12)
      expect(style.color).toBe(tokens.dark.mutedForeground)
      // it wraps (no ellipsis) and takes its own room: never drawn over the page
      expect(caption.props.numberOfLines).toBeUndefined()
      expect(style.position).toBeUndefined()
      // the screen's column: the header, this caption, then the page's body
      const column = screen.getByTestId('tool-screen').children as { props?: { testID?: string } }[]
      const at = (testID: string) => column.findIndex((n) => n.props?.testID === testID)
      expect(at('tool-sim-notice')).toBeGreaterThan(0)
      expect(at('tool-sim-notice')).toBeLessThan(at('tool-body'))
      await leave()
    }
  })

  test('no other tool shows it', async () => {
    await setup()
    const others = Object.keys(TOOL_BUILD).filter(
      (id) => TOOL_BUILD[id]?.build === 'dom' && !SIMULATED.includes(id),
    )
    expect(others).toHaveLength(11)
    for (const id of others) {
      await openTool(id)
      expect(screen.getByTestId('tool-screen')).toBeTruthy()
      expect(screen.queryByTestId('tool-sim-notice')).toBeNull()
      await leave()
    }
  })
})

describe('plan F tools', () => {
  /** The page's intent to open a web path its entry does not host. */
  const openIntent = async (path: string, search = '') => {
    await act(async () =>
      host().handlers.intent?.({ v: 1, kind: 'intent', intent: { type: 'open', path, search } }),
    )
    await pass(20)
  }
  /** The tool's routes as the screen made them, with `routes` in place of the real ones. */
  function fakeRoutes(routes: DeviceRoute[] = []) {
    const made: { deps: toolRoutes.RouteDeps | null } = { deps: null }
    jest.spyOn(toolRoutes, 'createToolRoutes').mockImplementation((_page, d) => {
      made.deps = d.deps
      return routes
    })
    return made
  }
  type DeviceRoute = ReturnType<typeof toolRoutes.createToolRoutes>[number]
  const answering = (path: string, replies: DomReply[]): DeviceRoute => ({
    method: 'POST',
    path,
    handle: async () => replies.shift() ?? { status: 200, body: { status: 'success' } },
  })

  test('a long load shows its progress until it ends; a bar left short goes once it stops moving (F12-01)', async () => {
    const made = fakeRoutes([answering('/straddle/api/straddle-data', [])])
    await setup()
    await openReady('straddle')
    const props = host().props
    const deps = made.deps
    if (!deps) throw new Error('no tool routes were made')
    const progress = (done: number, total = 9) =>
      act(async () => deps.progress({ label: 'Price history', done, total }))

    await progress(0)
    const body = { underlying: 'NIFTY', exchange: 'NFO', expiry_date: '30DEC26' }
    const r = request('POST', '/straddle/api/straddle-data', { body })
    await progress(5)
    expect(text('tool-subtitle-text')).toBe('Price history: 5 of 9')
    expect(screen.getByTestId('tool-progress')).toBeTruthy()
    await progress(9)
    await pass(20)
    expect(r.reply?.status).toBe(200)
    expect(screen.queryByTestId('tool-progress')).toBeNull()
    expect(text('tool-subtitle-text')).toMatch(/^Updated 09:30:\d\d$/)
    // a bar left short (8 of 9) goes once it stops moving
    await progress(8)
    expect(text('tool-subtitle-text')).toBe('Price history: 8 of 9')
    await pass(29_900)
    expect(text('tool-subtitle-text')).toBe('Price history: 8 of 9')
    await pass(200)
    expect(text('tool-subtitle-text')).toMatch(/^Updated 09:30:\d\d$/)
    // and the page was never sent anything new for any of it
    expect(host().props).toBe(props)
    expect(mockDom.mounts).toBe(1)
  })

  test("a route error names the page's own way to retry; the next success clears it", async () => {
    const failed = { status: 400, body: { status: 'error', message: 'No expiries selected' } }
    const ok200 = { status: 200, body: { status: 'success' } }
    fakeRoutes([
      answering('/volsurface/api/surface-data', [failed, ok200]),
      answering('/strikeprofile/api/profile-data', [failed]),
    ])
    await setup()
    await openReady('volsurface')
    request('POST', '/volsurface/api/surface-data', { body: {} })
    await pass(20)
    expect(text('tool-subtitle-text')).toMatch(
      /^Couldn't update · 09:30:\d\d · No expiries selected\. Tap Load Surface to retry\.$/,
    )
    request('POST', '/volsurface/api/surface-data', { body: {} })
    await pass(20)
    expect(text('tool-subtitle-text')).toMatch(/^Updated 09:30:\d\d$/)

    await leave()
    await openReady('strikeprofile')
    request('POST', '/strikeprofile/api/profile-data', { body: {} })
    await pass(20)
    expect(text('tool-subtitle-text')).toMatch(/Tap Refresh to retry\.$/)
  })

  test("Strategy Builder's two chart tabs are its figures: a failure says so with Refresh, the other tab's next success clears it; the cover waits for neither (F12-02)", async () => {
    const failed = { status: 502, body: { status: 'error', message: 'The broker did not answer' } }
    const chart = gate()
    const routes: DeviceRoute[] = [
      {
        method: 'POST',
        path: '/strategybuilder/api/strategy-chart',
        handle: async () => (await chart.route()) as DomReply,
      },
      answering('/strategybuilder/api/multi-strike-oi', []),
    ]
    fakeRoutes(routes)
    await setup()
    await openReady('strategybuilder')
    // its chart tabs load only on a tap: the cover lifts with the page
    await pass(250)
    expect(screen.queryByTestId('tool-skeleton')).toBeNull()
    expect(text('tool-subtitle-text')).toBe('')

    request('POST', '/strategybuilder/api/strategy-chart', { body: {} })
    await pass(20)
    expect(text('tool-subtitle-text')).toBe('Updating…')
    await act(async () => chart.open(failed))
    await pass(20)
    expect(text('tool-subtitle-text')).toMatch(
      /^Couldn't update · 09:30:\d\d · The broker did not answer\. Tap Refresh to retry\.$/,
    )
    request('POST', '/strategybuilder/api/multi-strike-oi', { body: {} })
    await pass(20)
    expect(text('tool-subtitle-text')).toMatch(/^Updated 09:30:\d\d$/)

    // its portfolio's list is the phone's own: no figures route, so its line stays quiet
    await leave()
    await openReady('strategybuilder-portfolio')
    request('POST', '/strategybuilder/api/strategy-chart', { body: {} })
    await pass(20)
    expect(text('tool-subtitle-text')).toBe('')
  })

  test("Back on the builder or its portfolio with a multiquotes or margin read out leaves without the backtest's question; the line never says Working", async () => {
    const quotes = gate()
    const margin = gate()
    await setup({ 'POST /api/v1/multiquotes': quotes.route, 'POST /api/v1/margin': margin.route })
    await openReady('strategybuilder')
    // the REST fallback's poll, and a leg edit's margin (the page's 400 ms debounce)
    request('POST', '/api/v1/multiquotes', {
      body: { apikey: '__native__', symbols: [{ symbol: CE, exchange: 'NFO' }] },
    })
    request('POST', '/api/v1/margin', {
      body: { apikey: '__native__', positions: [{ symbol: CE, exchange: 'NFO', action: 'SELL' }] },
    })
    await pass(2_000)
    expect(requests('multiquotes')).toHaveLength(1)
    expect(requests('margin')).toHaveLength(1)
    await press('tool-back')
    await pass(BACK_WAIT_MS)
    expect(asked).toEqual([])
    expect(mockRouter.back).toHaveBeenCalledTimes(1)
    expect(text('tool-subtitle-text')).toBe('')
    // nothing was reset on the way: the reads were let go of by the screen going, not stopped
    expect(signals.find((x) => x.path === '/api/v1/multiquotes')?.signal?.aborted).toBe(false)

    // the portfolio's Back to builder, with its snapshot read out, goes back to the builder below
    await leave()
    mockParams = { toolId: 'strategybuilder-portfolio' }
    mockNavState = {
      index: 1,
      routes: [
        { name: 'tools/[toolId]', params: { toolId: 'strategybuilder' } },
        { name: 'tools/[toolId]', params: { toolId: 'strategybuilder-portfolio' } },
      ],
    }
    await show(<ToolRoute />)
    await load()
    await ready('strategybuilder-portfolio')
    request('POST', '/api/v1/multiquotes', {
      body: { apikey: '__native__', symbols: [{ symbol: CE, exchange: 'NFO' }] },
    })
    await pass(1_000)
    expect(text('tool-subtitle-text')).toBe('')
    await act(async () =>
      host().handlers.intent?.({
        v: 1,
        kind: 'intent',
        intent: { type: 'open', path: '/strategybuilder', search: '' },
      }),
    )
    await pass(20)
    expect(asked).toEqual([])
    expect(mockRouter.back).toHaveBeenCalledTimes(2)
  })

  test('tool-net counts frames and multiquotes pass-throughs', async () => {
    await setup()
    await openReady('strategybuilder')
    expect(label('tool-net')).toBe('ticks 0 polls 0')
    const socket = (m: { op: 'open'; url: string } | { op: 'send'; data: string }) =>
      act(async () => host().handlers.socket?.({ v: 1, kind: 'socket', sid: 1, ...m }))
    await socket({ op: 'open', url: 'wss://native.invalid/ws' })
    await socket({ op: 'send', data: JSON.stringify({ action: 'authenticate', api_key: 'x' }) })
    await socket({
      op: 'send',
      data: JSON.stringify({ action: 'subscribe', symbol: CE, exchange: 'NFO', mode: 1 }),
    })
    await act(async () => (services as Services).store.put(`NFO:${CE}`, { ltp: 120.5 }, 'ws'))
    await pass(50)
    expect(label('tool-net')).toBe('ticks 1 polls 0')
    await act(async () => (services as Services).store.put(`NFO:${CE}`, { ltp: 121 }, 'ws'))
    await pass(50)
    expect(label('tool-net')).toBe('ticks 2 polls 0')

    const mq = request('POST', '/api/v1/multiquotes', {
      body: { apikey: '__native__', symbols: [{ symbol: CE, exchange: 'NFO' }] },
    })
    await pass(50)
    expect(mq.reply?.status).toBe(200)
    expect(label('tool-net')).toBe('ticks 2 polls 1')
    // a page's call the gateway refuses is no pass-through
    request('POST', '/api/v1/funds', { body: { apikey: '__native__' } })
    await pass(50)
    expect(label('tool-net')).toBe('ticks 2 polls 1')

    // more contracts than a tool streams: the line says so, in the warning tone (ux-bar F12-06)
    // the socket holds CE already: 120 of these and CE fill it
    const symbols = Array.from({ length: MAX_TOOL_SYMBOLS + 2 }, (_, i) => ({
      symbol: `NIFTY30DEC26${24050 + i * 50}CE`,
      exchange: 'NFO',
    }))
    await socket({ op: 'send', data: JSON.stringify({ action: 'subscribe', symbols, mode: 1 }) })
    expect(text('tool-subtitle-text')).toBe(
      'Live prices paused for 3 contracts: a tool streams at most 120.',
    )
    await socket({
      op: 'send',
      data: JSON.stringify({ action: 'unsubscribe', symbols: symbols.slice(-3), mode: 1 }),
    })
    expect(text('tool-subtitle-text')).toBe('')
  })

  test('Strategy Portfolio shows the note; the title follows toolRoute', async () => {
    await setup()
    await openReady('strategybuilder-portfolio')
    expect(text('tool-title')).toBe('Strategy Portfolio')
    expect(text('tool-note')).toBe(PORTFOLIO_NOTE)
    expect(PORTFOLIO_NOTE).toBe(
      "Strategies saved on the OpenAlgo web don't appear here. This list is kept on this phone and goes into Backup.",
    )
    // a page of another entry is never this header's: the builder is its own screen
    const refused = expectLog(
      'warn',
      /\[tool\] strategybuilder-portfolio sent toolRoute strategybuilder: not its entry$/,
    )
    await event({ name: 'toolRoute', page: 'strategybuilder' })
    expect(refused).toHaveLength(1)
    expect(text('tool-title')).toBe('Strategy Portfolio')
    expect(text('tool-note')).toBe(PORTFOLIO_NOTE)

    await leave()
    await openReady('strategybuilder')
    expect(text('tool-title')).toBe('Strategy Builder')
    expect(screen.queryByTestId('tool-note')).toBeNull()

    // within one entry the header follows the page it shows, and a new load starts at its own
    await leave()
    await openReady('oitracker')
    await event({ name: 'toolRoute', page: 'oirange' })
    expect(text('tool-title')).toBe('OI Range')
    await load()
    expect(text('tool-title')).toBe('OI Tracker')
  })

  test("the note's × puts it away on this profile: the next open has none, and a restore shows it again (F12-05)", async () => {
    await setup()
    await openReady('strategybuilder-portfolio')
    expect(text('tool-note-text')).toBe(PORTFOLIO_NOTE)
    const dismiss = screen.getByTestId('tool-note-dismiss')
    expect(dismiss.props.accessibilityLabel).toBe('Dismiss note')
    expect(StyleSheet.flatten(dismiss.props.style)).toMatchObject({ width: 44, height: 44 })
    await press('tool-note-dismiss')
    expect(screen.queryByTestId('tool-note')).toBeNull()
    expect(await (trading as Trading).strategies.noteDismissed()).toBe(true)

    // kept on the profile: the portfolio opens without it
    await leave()
    await openReady('strategybuilder-portfolio')
    expect(screen.queryByTestId('tool-note')).toBeNull()

    // a restore (BackupScreen) shows it again
    await leave()
    await act(async () => (trading as Trading).strategies.showNote())
    await openReady('strategybuilder-portfolio')
    expect(text('tool-note-text')).toBe(PORTFOLIO_NOTE)
  })

  test('open /optionchain replaces the tool with the chain; open /strategybuilder?load=3 opens the builder with q; open /nowhere is logged and ignored', async () => {
    await setup()
    await openReady('strategybuilder-portfolio')
    // Open in builder: a builder over the portfolio, with the page's query
    await openIntent('/strategybuilder', 'load=3')
    expect(mockRouter.push).toHaveBeenLastCalledWith('/tools/strategybuilder?q=load%3D3')
    expect(mockRouter.replace).not.toHaveBeenCalled()
    expect(mockRouter.back).not.toHaveBeenCalled()

    // that screen: its title and its skeleton at once, then the init carries the query
    await leave()
    await openTool('strategybuilder', 'load=3')
    expect(text('tool-title')).toBe('Strategy Builder')
    expect(screen.getByTestId('tool-skeleton').props.nativeID).toBe('skeleton-builder')
    expect(screen.queryByTestId('tool-ready')).toBeNull()
    await load()
    expect(pushes('tool.init')).toEqual([
      expect.objectContaining({ page: 'strategybuilder', search: 'load=3' }),
    ])
    await ready('strategybuilder')

    // the builder's Portfolio: pushed over the live builder (ux-bar F12-04)
    await openIntent('/strategybuilder/portfolio')
    expect(mockRouter.push).toHaveBeenLastCalledWith('/tools/strategybuilder-portfolio')
    // and the portfolio's Back to builder goes back to it, legs and all, never a second builder
    await leave()
    mockParams = { toolId: 'strategybuilder-portfolio' }
    mockNavState = {
      index: 1,
      routes: [
        { name: 'tools/[toolId]', params: { toolId: 'strategybuilder', q: 'load=3' } },
        { name: 'tools/[toolId]', params: { toolId: 'strategybuilder-portfolio' } },
      ],
    }
    await show(<ToolRoute />)
    await load()
    await ready('strategybuilder-portfolio')
    const pushed = mockRouter.push.mock.calls.length
    await openIntent('/strategybuilder')
    expect(mockRouter.back).toHaveBeenCalledTimes(1)
    expect(mockDisablePrevention).toHaveBeenCalled()
    expect(mockRouter.push).toHaveBeenCalledTimes(pushed)

    // a page opens at most one screen per 2 s: the next is dropped
    const tooSoon = expectLog('info', /\[tool\] open-intent \/optionchain too soon$/)
    await openIntent('/optionchain')
    expect(tooSoon).toHaveLength(1)
    expect(mockRouter.replace).not.toHaveBeenCalled()
    // Option Chain and Arbitrage are native screens, in the tool's place; so is any other tool
    await pass(LINK_OPEN_EVERY_MS)
    await openIntent('/optionchain')
    expect(mockRouter.replace).toHaveBeenLastCalledWith('/tools/optionchain')
    await pass(LINK_OPEN_EVERY_MS)
    await openIntent('/arbitrage')
    expect(mockRouter.replace).toHaveBeenLastCalledWith('/tools/arbitrage')
    await pass(LINK_OPEN_EVERY_MS)
    await openIntent('/gex', 'a=1')
    expect(mockRouter.replace).toHaveBeenLastCalledWith('/tools/gex?q=a%3D1')
    // a path no tool opens at: logged, and nothing opens
    const logged = expectLog('info', /\[tool\] open-intent \/nowhere$/)
    const before = [mockRouter.push, mockRouter.replace, mockRouter.back].map(
      (f) => f.mock.calls.length,
    )
    await openIntent('/nowhere')
    expect(logged).toHaveLength(1)
    expect(
      [mockRouter.push, mockRouter.replace, mockRouter.back].map((f) => f.mock.calls.length),
    ).toEqual(before)
  })

  test("Strategy Portfolio reads its list again when shown after the builder over it goes; the builder's legs are left alone (F12-04)", async () => {
    await setup()
    await openReady('strategybuilder-portfolio')
    expect(pushes('tool.refresh')).toEqual([])
    // Open in builder: a builder over the portfolio, which goes behind it
    await openIntent('/strategybuilder', 'load=3')
    expect(mockRouter.push).toHaveBeenLastCalledWith('/tools/strategybuilder?q=load%3D3')
    await setFocus(false)
    expect(pushes('tool.refresh')).toEqual([])
    // the trader changes the lots, saves, and comes back: the page loads the phone's list anew
    await setFocus(true)
    expect(pushes('tool.refresh')).toEqual([null])

    // a builder shown again keeps its page as it was
    await leave()
    await openReady('strategybuilder')
    await setFocus(false)
    await setFocus(true)
    expect(pushes('tool.refresh')).toEqual([])

    // a portfolio that is not ready yet loads its list as it opens: no refresh
    await leave()
    await openTool('strategybuilder-portfolio')
    await load()
    await setFocus(false)
    await setFocus(true)
    expect(pushes('tool.refresh')).toEqual([])
  })

  test('an open intent from a tool that is not in front is dropped and logged: it never acts on the screen above', async () => {
    await setup()
    await openReady('strategybuilder')
    // the order book (or the portfolio) pushed over the builder
    await setFocus(false)
    const dropped = expectLog(
      'info',
      /\[tool\] open-intent \/(strategybuilder\/portfolio|optionchain) dropped: strategybuilder is not in front$/,
    )
    await openIntent('/strategybuilder/portfolio')
    await openIntent('/optionchain')
    expect(dropped).toHaveLength(2)
    expect(mockRouter.push).not.toHaveBeenCalled()
    expect(mockRouter.replace).not.toHaveBeenCalled()
    expect(mockRouter.back).not.toHaveBeenCalled()
    // in front again, the page's link opens its screen
    await setFocus(true)
    await openIntent('/strategybuilder/portfolio')
    expect(mockRouter.push).toHaveBeenLastCalledWith('/tools/strategybuilder-portfolio')
  })

  test('each F tool opens on a skeleton shaped like its page', async () => {
    await setup()
    const shapes: [string, string][] = [
      ['strikeprofile', 'skeleton-option'],
      ['volsurface', 'skeleton-option'],
      ['ivchart', 'skeleton-series'],
      ['straddle', 'skeleton-series'],
      ['strategybuilder', 'skeleton-builder'],
      ['strategybuilder-portfolio', 'skeleton-portfolio'],
    ]
    for (const [id, shape] of shapes) {
      await openTool(id)
      expect([id, screen.getByTestId('tool-skeleton').props.nativeID]).toEqual([id, shape])
      await leave()
    }
  })

  test('Vol Surface: Map | 3D in the header, Map by default on a phone, remembered on the device', async () => {
    const window = { width: 360, height: 780, scale: 3, fontScale: 1 }
    jest.spyOn(Dimensions, 'get').mockImplementation(() => window)
    usePrefs.setState({ volSurfaceMode: null })
    await setup()
    await openTool('volsurface')
    await load()
    expect(pushes('tool.surfaceMode')).toEqual(['map'])
    expect(screen.getByTestId('tool-vs-map').props.accessibilityState).toMatchObject({
      selected: true,
    })
    expect(screen.getByTestId('tool-vs-3d').props.accessibilityState).toMatchObject({
      selected: false,
    })
    await press('tool-vs-3d')
    expect(pushes('tool.surfaceMode')).toEqual(['map', '3d'])
    expect(usePrefs.getState().volSurfaceMode).toBe('3d')
    expect(screen.getByTestId('tool-vs-3d').props.accessibilityState).toMatchObject({
      selected: true,
    })
    // a page that loads again gets the choice with its init
    await load()
    expect(pushes('tool.surfaceMode')).toEqual(['3d'])
    await leave()
    await openTool('volsurface')
    await load()
    expect(pushes('tool.surfaceMode')).toEqual(['3d'])
    await press('tool-vs-map')
    expect(usePrefs.getState().volSurfaceMode).toBe('map')
    // no other tool has the switch
    await leave()
    await openTool('maxpain')
    expect(screen.queryByTestId('tool-vs-map')).toBeNull()

    // a tablet with no choice made opens in 3D
    await leave()
    window.width = 1024
    usePrefs.setState({ volSurfaceMode: null })
    await openTool('volsurface')
    await load()
    expect(pushes('tool.surfaceMode')).toEqual(['3d'])
  })

  test('leaving a tool aborts the lifetime signal', async () => {
    const made = jest.spyOn(toolRoutes, 'createToolRoutes')
    await setup()
    await openReady('straddle')
    const deps = made.mock.calls.at(-1)?.[1].deps
    if (!deps) throw new Error('no tool routes were made')
    const life = deps.lifetime
    expect(life.aborted).toBe(false)
    await leave()
    expect(life.aborted).toBe(true)
  })

  test('a hidden tool reads nothing: a route admitted in front waits at its next read until shown again', async () => {
    const made = jest.spyOn(toolRoutes, 'createToolRoutes')
    await setup({ 'POST /api/v1/quotes': ok({ status: 'success', data: { ltp: 24010.5 } }) })
    await openReady('strategybuilder')
    const deps = made.mock.calls.at(-1)?.[1].deps
    if (!deps) throw new Error('no tool routes were made')
    await setFocus(false)
    let got: string[] | null = null
    void deps.options.expiries('NFO', 'NIFTY', 'futures').then((e) => {
      got = e
    })
    let quoted = false
    void deps.api
      .call('quotes', { symbol: 'NIFTY', exchange: 'NSE_INDEX' }, z.unknown())
      .then(() => {
        quoted = true
      })
    await pass(1_000)
    expect(requests('expiry')).toHaveLength(0)
    expect(requests('quotes')).toHaveLength(0)
    expect(got).toBeNull()
    await setFocus(true)
    await pass(100)
    expect(got).toEqual(['02-DEC-26', '30-DEC-26'])
    expect(quoted).toBe(true)
  })
})

describe('held order review', () => {
  test('a body with apikey __native__ parses; an unreadable one is answered without a send', async () => {
    expect(readHeldOrder(ORDER)).toEqual({
      strategy: 'Max Pain',
      exchange: 'NFO',
      symbol: CE,
      action: 'SELL',
      quantity: 150,
      pricetype: 'LIMIT',
      product: 'NRML',
      price: 120.5,
      trigger_price: 0,
      disclosed_quantity: 0,
    })
    const bad: Record<string, unknown>[] = [
      { ...ORDER, extra: 1 },
      { ...ORDER, quantity: 1.5 },
      { ...ORDER, quantity: 0 },
      { ...ORDER, quantity: '150' },
      { ...ORDER, exchange: 'NASDAQ' },
      { ...ORDER, exchange: 'NSE_INDEX', symbol: 'NIFTY' },
      { ...ORDER, action: 'buy' },
      { ...ORDER, price: -1 },
      { ...ORDER, pricetype: undefined },
      { ...ORDER, product: 'BO' },
      { ...ORDER, symbol: 'X'.repeat(65) },
      { ...ORDER, strategy: 'S'.repeat(65) },
    ]
    for (const b of bad) expect(readHeldOrder(JSON.parse(JSON.stringify(b)))).toBeNull()

    await setup()
    await openReady()
    const r = await placeorder({ ...ORDER, quantity: 1.5 })
    expect(r.reply).toEqual({ status: 400, body: { status: 'error', message: UNREADABLE_ORDER } })
    expect(screen.queryByTestId('tool-held-sheet')).toBeNull()
    expect(requests('placeorder')).toHaveLength(0)
  })

  test('an unreadable order never blocks the next: a readable one after it is reviewed, and so is one after two unreadable', async () => {
    await setup()
    await openReady()
    const unreadable = { status: 400, body: { status: 'error', message: UNREADABLE_ORDER } }
    const a = await placeorder({ ...ORDER, quantity: 1.5 })
    expect(a.reply).toEqual(unreadable)
    expect(screen.queryByTestId('tool-held-sheet')).toBeNull()
    // the readable one right after it gets its review, and its confirm sends it
    const b = await placeorder()
    await pass(200)
    expect(text('tool-held-summary')).toBe('LIMIT 2L (150) @ 120.50')
    await press('tool-held-confirm')
    await pass(50)
    expect(b.reply).toEqual({
      status: 200,
      body: { status: 'success', orderid: '250408000989443' },
    })
    expect(requests('placeorder')).toHaveLength(1)
    // two unreadable in a row are each answered; the next readable one is reviewed
    const c = await placeorder({ ...ORDER, quantity: 0 })
    expect(c.reply).toEqual(unreadable)
    const d = await placeorder({ ...ORDER, action: 'buy' })
    expect(d.reply).toEqual(unreadable)
    expect(screen.queryByTestId('tool-held-sheet')).toBeNull()
    const e = await placeorder()
    await pass(200)
    expect(screen.getByTestId('tool-held-sheet')).toBeTruthy()
    await press('tool-held-cancel')
    expect(e.reply).toEqual({ status: 400, body: { status: 'error', message: CANCELLED_COPY } })
    expect(screen.queryByTestId('tool-held-sheet')).toBeNull()
    expect(requests('placeorder')).toHaveLength(1)
  })

  test('the review shows the order as it goes: side, symbol, where from, and its terms in lots', async () => {
    await setup()
    await openReady()
    await placeorder()
    await pass(200)
    const head = within(screen.getByTestId('tool-held-head'))
    expect(head.getByText('SELL')).toBeTruthy()
    expect(textOf(screen.getByTestId('tool-held-head'))).toContain(`SELL ${CE}`)
    expect(head.getByText('NFO · NRML · from Max Pain')).toBeTruthy()
    expect(text('tool-held-summary')).toBe('LIMIT 2L (150) @ 120.50')
    expect(text('tool-held-mode')).toBe('LIVE')
    expect(text('tool-held-confirm')).toBe('Place SELL order')
    // the buttons sit in the fixed footer, outside the scroll; none of the ticket's ids
    const scroll = within(screen.getByTestId('tool-held-scroll'))
    expect(scroll.queryByTestId('tool-held-confirm')).toBeNull()
    expect(
      within(screen.getByTestId('tool-held-footer')).getByTestId('tool-held-confirm'),
    ).toBeTruthy()
    expect(screen.queryByTestId('ticket-confirm')).toBeNull()
    expect(screen.queryByTestId('review-mode-badge')).toBeNull()
  })

  // The head is the one place the review shows the contract (review 2026-12-22: 'SELL <symbol>'
  // was one line cut at its end, beside the mode badge, so on a 360 dp phone a long option lost
  // its strike and CE or PE; then it was held at 0.75 of the board's 18 and cut in the middle
  // past that, so on a 320 dp phone at 1.3 the expiry day lost a digit). On a 360 dp phone at
  // font scale 1.0 and 1.3 and a 320 dp one at 1.3 and 2.0, LIVE or ANALYZE, the head has the
  // sheet's whole width, nothing beside it, and the side and the contract read whole, never cut:
  // never under 13 dp drawn, and past that on a second line (HeldOrderSheet.fit.test.tsx). RNTL
  // lays nothing out, so the line's width is reckoned from the mono face's advance: 0.602 em
  // (Menlo regular and bold, CoreText; Android's monospace, Droid Sans Mono, is 0.600 em by its
  // metrics).
  describe.each([
    [360, 1],
    [360, 1.3],
    [320, 1.3],
    [320, 2],
  ])('at %s dp and font scale %s', (windowWidth, fontScale) => {
    const MONO_EM = 0.602
    type Node = { type: string; props: Record<string, unknown>; parent: Node | null }
    /** A host node's own horizontal insets: its padding, margin and border, left and right. */
    const insetsOf = (n: Node) => {
      const st = (StyleSheet.flatten(n.props.style as never) ?? {}) as Record<string, number>
      const side = (k: 'padding' | 'margin', end: 'Left' | 'Right', logical: 'Start' | 'End') =>
        st[`${k}${end}`] ?? st[`${k}${logical}`] ?? st[`${k}Horizontal`] ?? st[k] ?? 0
      const edge = (end: 'Left' | 'Right') => st[`border${end}Width`] ?? st.borderWidth ?? 0
      return (
        side('padding', 'Left', 'Start') +
        side('padding', 'Right', 'End') +
        side('margin', 'Left', 'Start') +
        side('margin', 'Right', 'End') +
        edge('Left') +
        edge('Right')
      )
    }
    /** The host children of a node that take room: texts and views, not strings. */
    const hostKids = (n: Node) =>
      ((n as unknown as { children: (Node | string)[] }).children ?? []).filter(
        (c): c is Node => typeof c !== 'string',
      )

    test.each([
      ['BANKNIFTY30DEC2658000PE', 'live', 'LIVE'],
      ['BANKNIFTY30DEC2658000PE', 'analyze', 'ANALYZE'],
      ['NIFTY30DEC2626000CE', 'analyze', 'ANALYZE'],
      ['MIDCPNIFTY30DEC2613000CE', 'analyze', 'ANALYZE'],
      ['ULTRACEMCO30DEC2612000CE', 'live', 'LIVE'],
    ] as const)(
      '%s in %s: the head reads whole, never cut at its end',
      async (symbol, mode, word) => {
        jest
          .spyOn(Dimensions, 'get')
          .mockImplementation(() => ({ width: windowWidth, height: 780, scale: 3, fontScale }))
        await setup({ 'POST /api/v1/analyzer': analyzer(mode) })
        await openReady()
        await placeorder({ ...ORDER, symbol })
        await pass(200)
        // the words stay: the side, the contract, the caption and the mode
        expect(textOf(screen.getByTestId('tool-held-headline'))).toBe(`SELL ${symbol}`)
        expect(text('tool-held-meta')).toBe('NFO · NRML · from Max Pain')
        expect(text('tool-held-mode')).toBe(word)

        // from the line up to the sheet's card: nothing sits beside the head, and the room is the
        // window's less every inset on the way
        const line = screen.getByTestId('tool-held-headline') as unknown as Node
        let room = windowWidth
        let n: Node | null = line.parent
        let from: Node = line
        while (n !== null) {
          const st = (StyleSheet.flatten(n.props.style as never) ?? {}) as {
            flexDirection?: string
          }
          if (st.flexDirection === 'row' || st.flexDirection === 'row-reverse') {
            const beside = hostKids(n).filter((k) => k !== from)
            expect([n.props.testID ?? n.type, beside.length]).toEqual([n.props.testID ?? n.type, 0])
          }
          room -= insetsOf(n)
          if (n.props.testID === 'sheet-card') break
          from = n
          n = n.parent
        }
        expect(n?.props.testID).toBe('sheet-card')
        expect(room).toBe(windowWidth - 32)

        // never cut, and here on one line, at a size that shows it whole and no less than 13 dp
        const props = screen.getByTestId('tool-held-headline').props
        expect([props.numberOfLines, props.ellipsizeMode]).toEqual([undefined, undefined])
        const size = (StyleSheet.flatten(props.style) as { fontSize: number }).fontSize
        const sideSize = (
          StyleSheet.flatten(screen.getByTestId('tool-held-side').props.style) as {
            fontSize: number
          }
        ).fontSize
        expect(sideSize).toBe(size)
        expect(size).toBeLessThanOrEqual(18)
        expect(size * fontScale).toBeGreaterThanOrEqual(13)
        const width = `SELL ${symbol}`.length * MONO_EM * size * fontScale
        expect([symbol, width <= room]).toEqual([symbol, true])
      },
    )
  })

  test('held placeorder: confirm sends once with the mode re-read; a tap or back press during the send is ignored', async () => {
    const place = gate()
    await setup({ 'POST /api/v1/placeorder': place.route })
    const success = jest.spyOn(haptics, 'notifySuccess')
    await openReady()
    const r = await placeorder()
    await pass(200)
    // the review's reading is 5 s old by the confirm: the mode is read again before the send
    await pass(6_000)
    const reads = requests('analyzer').length
    await press('tool-held-confirm')
    expect(requests('analyzer')).toHaveLength(reads + 1)
    expect(requests('placeorder')).toHaveLength(1)
    expect(requests('placeorder')[0]?.body).toEqual({
      strategy: 'Max Pain',
      exchange: 'NFO',
      symbol: CE,
      action: 'SELL',
      quantity: 150,
      pricetype: 'LIMIT',
      product: 'NRML',
      price: 120.5,
      trigger_price: 0,
      disclosed_quantity: 0,
    })
    // while it is on its way: a second tap sends nothing, Cancel and back do nothing
    await press('tool-held-confirm')
    expect(requests('placeorder')).toHaveLength(1)
    expect(disabled('tool-held-cancel')).toBe(true)
    expect(await hardwareBack()).toBe(true)
    expect(text('toast')).toBe(HOLD_COPY)
    expect(pushes('tool.back')).toEqual([])
    expect(r.reply).toBeNull()

    await act(async () => place.open(PLACED))
    await pass(50)
    expect(r.reply).toEqual({
      status: 200,
      body: { status: 'success', orderid: '250408000989443' },
    })
    expect(success).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('tool-held-sheet')).toBeNull()
    await pass(10_000)
    expect(requests('placeorder')).toHaveLength(1)
  })

  test('Cancel, the backdrop and Android back cancel a review; the page hears cancelled', async () => {
    jest.replaceProperty(Platform, 'OS', 'android')
    await setup()
    await openReady()
    const a = await placeorder()
    await press('tool-held-cancel')
    expect(a.reply).toEqual({ status: 400, body: { status: 'error', message: CANCELLED_COPY } })
    const b = await placeorder()
    await press('sheet-backdrop')
    expect(b.reply?.status).toBe(400)
    const c = await placeorder()
    // the sheet takes Android's back first: the page is not asked, the stack does not pop
    expect(await hardwareBack()).toBe(true)
    expect(c.reply?.status).toBe(400)
    expect(pushes('tool.back')).toEqual([])
    expect(mockRouter.back).not.toHaveBeenCalled()
    expect(requests('placeorder')).toHaveLength(0)
  })

  test('while sending the backdrop does nothing either (Android)', async () => {
    jest.replaceProperty(Platform, 'OS', 'android')
    const place = gate()
    await setup({ 'POST /api/v1/placeorder': place.route })
    await openReady()
    const r = await placeorder()
    await pass(200)
    await press('tool-held-confirm')
    await press('sheet-backdrop')
    expect(screen.getByTestId('tool-held-sheet')).toBeTruthy()
    expect(r.reply).toBeNull()
    await act(async () => place.open(PLACED))
    await pass(50)
    expect(r.reply?.status).toBe(200)
  })

  test('on Android the review hides while the app is locked and comes back as it was; a back on the cover cancels nothing', async () => {
    // an Android Modal is a window above the lock cover: its Place button would sit over "locked"
    jest.replaceProperty(Platform, 'OS', 'android')
    const s = await setup({}, { appLock: true })
    await openReady()
    const r = await placeorder()
    await pass(200)
    expect(screen.getByTestId('tool-held-sheet')).toBeTruthy()
    await act(async () => {
      s.lock.handleAppState('background')
      s.lock.handleAppState('active')
    })
    await pass(20)
    expect(s.lock.isLocked()).toBe(true)
    expect(screen.queryByTestId('tool-held-sheet')).toBeNull()
    expect(screen.queryByTestId('tool-held-confirm')).toBeNull()
    expect(await hardwareBack()).toBe(true)
    expect(r.reply).toBeNull()
    await act(async () => {
      await s.lock.unlock()
    })
    await pass(200)
    expect(screen.getByTestId('tool-held-sheet')).toBeTruthy()
    expect(r.reply).toBeNull()
    await press('tool-held-confirm')
    await pass(50)
    expect(requests('placeorder')).toHaveLength(1)
  })

  // The page giving up mid-confirm is the live notice's test below ("the page gives up while it
  // is open"): with no biometric prompt (owner, 2026-11-28) that is the only wait before the send.
  test('owner 2026-11-28: held placeorder in LIVE asks no biometrics, with biometrics enrolled, and goes once', async () => {
    auth.getEnrolledLevelAsync.mockResolvedValue(3)
    auth.authenticateAsync.mockResolvedValue({ success: false, error: 'user_cancel' })
    await setup()
    await openReady()
    const r = await placeorder()
    await pass(200)
    await press('tool-held-confirm')
    await pass(50)
    expect(auth.authenticateAsync).not.toHaveBeenCalled()
    expect(requests('placeorder')).toHaveLength(1)
    expect(r.reply?.status).toBe(200)
  })

  test('held placeorder waits while a ticket order is out, and holds NEW_ORDER while it sends', async () => {
    const place = gate()
    await setup({ 'POST /api/v1/placeorder': place.route })
    await openReady()
    const t = trading as Trading
    const ticket = {}
    const release = holdOrder(t, ticket)
    await placeorder()
    await pass(200)
    expect(text('tool-held-wait')).toMatch(/outcome isn't known yet/)
    expect(disabled('tool-held-confirm')).toBe(true)
    await act(async () => release())
    await pass(200)
    expect(screen.queryByTestId('tool-held-wait')).toBeNull()
    expect(disabled('tool-held-confirm')).toBe(false)

    await press('tool-held-confirm')
    expect(otherOrderOut(t, ticket)).toBe(true)
    await act(async () => place.open(PLACED))
    await pass(50)
    expect(otherOrderOut(t, ticket)).toBe(false)
  })

  test('held placeorder timeout: 502 CHECKING, a reconcile with the review snapshot knownIds, never a resend', async () => {
    await setup({
      'POST /api/v1/placeorder': () => new Promise<ScriptedReply>(() => {}),
      // an identical order placed at 09:30:00, before the review, is in the book and stays the
      // only one
      'POST /api/v1/orderbook': () => book([row('OLD1')]),
    })
    const warning = jest.spyOn(haptics, 'notifyWarning')
    await openReady()
    const r = await placeorder()
    await pass(200)
    await press('tool-held-confirm')
    // the client gives up on the order after its 15 s
    await pass(15_100)
    expect(r.reply).toEqual({ status: 502, body: { status: 'error', message: CHECKING } })
    expect(warning).toHaveBeenCalledTimes(1)
    expect(text('tool-held-result')).toBe(CHECKING)
    expect(screen.getByTestId('tool-held-orderbook')).toBeTruthy()
    // the check reads past the server's 120 s broker timeout; the old order is not this one
    await pass(128_000)
    expect(text('tool-held-result')).toBe(
      'Not in the order book yet. The server may still be sending it, so check the order book before placing it again.',
    )
    expect(requests('placeorder')).toHaveLength(1)
    expect(screen.queryByTestId('tool-held-confirm')).toBeNull()
    await press('tool-held-orderbook')
    // the book's own stack screen over the tool, not the Orders tab (a second tab shell), so
    // Back returns to the live page (ux-bar F12-04; test/app/orderBookPush.test.tsx)
    expect(mockRouter.push).toHaveBeenCalledWith('/orderbook?segment=all')
    expect(mockRouter.push).not.toHaveBeenCalledWith('/orders?segment=all')
    expect(mockRouter.dismissTo).not.toHaveBeenCalled()
    expect(screen.queryByTestId('tool-held-sheet')).toBeNull()
  })

  test('a throw while a sent order is handled still answers the page and frees the sheet; nothing is sent again', async () => {
    await setup({
      'POST /api/v1/placeorder': () => new Promise<ScriptedReply>(() => {}),
      'POST /api/v1/orderbook': () => book([]),
    })
    // a bug on the unknown-outcome path, after the send began and before the page was answered
    jest.spyOn(haptics, 'notifyWarning').mockImplementationOnce(() => {
      throw new Error('boom')
    })
    const warned = expectLog('warn', /\[tool\] held order: boom$/)
    await openReady()
    const r = await placeorder()
    await pass(200)
    await press('tool-held-confirm')
    await pass(15_100)
    expect(warned).toHaveLength(1)
    // it may have gone: the page hears so, and the sheet says to check the order book
    expect(r.reply).toEqual({ status: 502, body: { status: 'error', message: CHECKING } })
    expect(text('tool-held-result')).toBe(NOT_CHECKED)
    expect(screen.getByTestId('tool-held-orderbook')).toBeTruthy()
    await press('tool-held-done')
    expect(screen.queryByTestId('tool-held-sheet')).toBeNull()
    await pass(130_000)
    expect(requests('placeorder')).toHaveLength(1)
  })

  test('a throw after the page was answered frees the sheet and never answers twice', async () => {
    const place = gate()
    await setup({ 'POST /api/v1/placeorder': place.route })
    jest.spyOn(haptics, 'notifySuccess').mockImplementationOnce(() => {
      throw new Error('boom')
    })
    const warned = expectLog('warn', /\[tool\] held order: boom$/)
    await openReady()
    const r = await placeorder()
    await pass(200)
    await press('tool-held-confirm')
    await act(async () => place.open(PLACED))
    await pass(50)
    expect(warned).toHaveLength(1)
    expect(r.reply).toEqual({
      status: 200,
      body: { status: 'success', orderid: '250408000989443' },
    })
    expect(disabled('tool-held-done')).toBe(false)
    await press('tool-held-done')
    expect(screen.queryByTestId('tool-held-sheet')).toBeNull()
    expect(requests('placeorder')).toHaveLength(1)
  })

  test('liveSurprise shows LIVE_SURPRISE; semi_auto_blocked answers 403 with its message', async () => {
    const SEMI =
      'Place order operation is not allowed in Semi-Auto mode. Please use the Action Center.'
    let reply: ScriptedReply = ok({ status: 'success', orderid: 'L1' })
    await setup({
      'POST /api/v1/analyzer': analyzer('analyze'),
      'POST /api/v1/placeorder': () => reply,
    })
    useConnection.getState().set({ analyzer: 'analyze' })
    const error = jest.spyOn(haptics, 'notifyError')
    await openReady()
    const r = await placeorder()
    await pass(200)
    expect(text('tool-held-mode')).toBe('ANALYZE')
    await press('tool-held-confirm')
    await pass(50)
    expect(r.reply).toEqual({ status: 200, body: { status: 'success', orderid: 'L1' } })
    expect(text('live-surprise')).toBe(LIVE_SURPRISE)
    expect(error).toHaveBeenCalledTimes(1)
    await press('tool-held-done')
    expect(screen.queryByTestId('tool-held-sheet')).toBeNull()

    reply = { status: 403, body: { status: 'error', message: SEMI } }
    const blocked = await placeorder()
    await pass(200)
    await press('tool-held-confirm')
    await pass(50)
    expect(blocked.reply).toEqual({ status: 403, body: { status: 'error', message: SEMI } })
    expect(error).toHaveBeenCalledTimes(2)
  })

  test('a queued order answers semi_auto with its pending id; a refusal answers its status', async () => {
    let reply: ScriptedReply = ok({
      status: 'success',
      message: 'Order queued for approval in Action Center',
      mode: 'semi_auto',
      pending_order_id: 42,
    })
    await setup({ 'POST /api/v1/placeorder': () => reply })
    await openReady()
    const q = await placeorder()
    await pass(200)
    await press('tool-held-confirm')
    await pass(50)
    expect(q.reply).toEqual({
      status: 200,
      body: {
        status: 'success',
        mode: 'semi_auto',
        pending_order_id: '42',
        message: 'Queued for approval in the web Action Center',
      },
    })

    reply = { status: 400, body: { status: 'error', message: 'Invalid symbol' } }
    const refused = await placeorder()
    await pass(200)
    await press('tool-held-confirm')
    await pass(50)
    expect(refused.reply).toEqual({
      status: 400,
      body: { status: 'error', message: 'Invalid symbol' },
    })
  })

  test('the mode changed at confirm: nothing is sent, and the review shows again in the new mode', async () => {
    const changed = expectLog(
      'info',
      /\[orders\] place: the server is now in analyze mode, not sent$/,
    )
    let mode: 'live' | 'analyze' = 'live'
    await setup({ 'POST /api/v1/analyzer': () => analyzer(mode) })
    await openReady()
    const r = await placeorder()
    await pass(200)
    mode = 'analyze'
    await pass(6_000)
    await press('tool-held-confirm')
    await pass(50)
    expect(changed).toHaveLength(1)
    expect(requests('placeorder')).toHaveLength(0)
    expect(text('tool-held-notice')).toBe('The server is now in ANALYZE mode. Nothing was sent.')
    expect(text('tool-held-mode')).toBe('ANALYZE')
    expect(r.reply).toBeNull()
  })

  test('leaving during a confirmed send: never answered cancelled; the outcome is a toast', async () => {
    const place = gate()
    await setup({ 'POST /api/v1/placeorder': place.route })
    await openReady()
    const r = await placeorder()
    await pass(200)
    await press('tool-held-confirm')
    expect(requests('placeorder')).toHaveLength(1)
    await leave()
    expect(text('toast')).toBe(STILL_SENDING)
    expect(r.reply).toBeNull()
    const t = trading as Trading
    // the pending scope holds until the outcome is known
    expect(otherOrderOut(t, {})).toBe(true)
    await act(async () => place.open(PLACED))
    await pass(50)
    expect(r.reply).toEqual({
      status: 200,
      body: { status: 'success', orderid: '250408000989443' },
    })
    expect(text('toast')).toBe('Order placed: 250408000989443')
    expect(otherOrderOut(t, {})).toBe(false)
  })

  test('held orders queue first in, first out; tool-held-queue counts the ones behind the shown one', async () => {
    const place = gate()
    await setup({ 'POST /api/v1/placeorder': place.route })
    await openReady()
    const a = await placeorder()
    await pass(200)
    expect(screen.queryByTestId('tool-held-queue')).toBeNull()
    const b = await placeorder({ ...ORDER, quantity: 75 })
    const c = await placeorder({ ...ORDER, quantity: 225, action: 'BUY' })
    // the first stays on the sheet; the others wait, unanswered and unsent
    expect(text('tool-held-summary')).toBe('LIMIT 2L (150) @ 120.50')
    expect(text('tool-held-queue')).toBe(heldQueueLine(2))
    expect(heldQueueLine(2)).toBe('2 more orders from this tool are waiting')
    expect(b.reply).toBeNull()
    expect(c.reply).toBeNull()

    // the first is cancelled: the second is shown, and one is still behind it
    await press('tool-held-cancel')
    await pass(200)
    expect(a.reply).toEqual({ status: 400, body: { status: 'error', message: CANCELLED_COPY } })
    expect(text('tool-held-summary')).toBe('LIMIT 1L (75) @ 120.50')
    expect(text('tool-held-queue')).toBe('1 more order from this tool is waiting')
    expect(heldQueueLine(1)).toBe('1 more order from this tool is waiting')

    // the second goes; while its outcome is out the third still waits behind it
    await press('tool-held-confirm')
    expect(requests('placeorder')).toHaveLength(1)
    expect(requests('placeorder')[0]?.body).toMatchObject({ quantity: 75, action: 'SELL' })
    expect(text('tool-held-queue')).toBe('1 more order from this tool is waiting')
    expect(c.reply).toBeNull()
    await act(async () => place.open(PLACED))
    await pass(200)
    expect(b.reply?.status).toBe(200)

    // the third has its own review, its own confirm: nothing sent for it yet
    expect(text('tool-held-summary')).toBe('LIMIT 3L (225) @ 120.50')
    expect(text('tool-held-confirm')).toBe('Place BUY order')
    expect(screen.queryByTestId('tool-held-queue')).toBeNull()
    expect(requests('placeorder')).toHaveLength(1)
    await press('tool-held-cancel')
    expect(c.reply?.status).toBe(400)
    expect(screen.queryByTestId('tool-held-sheet')).toBeNull()
    expect(requests('placeorder')).toHaveLength(1)
  })

  test('the outcome on show counts the next order, already first in the gateway, as waiting', async () => {
    await setup({ 'POST /api/v1/placeorder': () => new Promise<ScriptedReply>(() => {}) })
    await openReady()
    const a = await placeorder()
    await pass(200)
    await press('tool-held-confirm')
    const b = await placeorder({ ...ORDER, quantity: 75 })
    expect(text('tool-held-queue')).toBe('1 more order from this tool is waiting')
    // the client gives up after its 15 s: the check stays on the sheet, the next order waits
    await pass(15_100)
    expect(a.reply).toEqual({ status: 502, body: { status: 'error', message: CHECKING } })
    expect(screen.getByTestId('tool-held-result')).toBeTruthy()
    expect(text('tool-held-queue')).toBe('1 more order from this tool is waiting')
    expect(b.reply).toBeNull()
    await press('tool-held-done')
    await pass(200)
    expect(text('tool-held-summary')).toBe('LIMIT 1L (75) @ 120.50')
    expect(screen.queryByTestId('tool-held-queue')).toBeNull()
    await press('tool-held-cancel')
    expect(b.reply?.status).toBe(400)
    expect(requests('placeorder')).toHaveLength(1)
  })

  test('the page gives up before the send begins: it hears cancelled and nothing goes', async () => {
    await setup()
    await openReady()
    const r = await placeorder()
    await pass(200)
    r.abort()
    await pass(50)
    expect(r.reply).toEqual({ status: 400, body: { status: 'error', message: CANCELLED_COPY } })
    expect(screen.queryByTestId('tool-held-sheet')).toBeNull()
    expect(requests('placeorder')).toHaveLength(0)
  })

  describe('the one-time live notice (controller follow-up 2)', () => {
    beforeEach(() => usePrefs.setState({ liveRiskAck: false }))

    test('the first LIVE held order asks it: Cancel answers the page cancelled and sends nothing; "I understand" sends once', async () => {
      await setup()
      await openReady()
      const a = await placeorder()
      await pass(200)
      await press('tool-held-confirm')
      expect(screen.getByTestId('live-risk-notice')).toBeTruthy()
      expect(requests('placeorder')).toHaveLength(0)
      expect(a.reply).toBeNull()
      await press('live-risk-cancel')
      expect(screen.queryByTestId('live-risk-notice')).toBeNull()
      expect(a.reply).toEqual({ status: 400, body: { status: 'error', message: CANCELLED_COPY } })
      expect(requests('placeorder')).toHaveLength(0)
      expect(usePrefs.getState().liveRiskAck).toBe(false)

      const b = await placeorder()
      await pass(200)
      await press('tool-held-confirm')
      expect(screen.getByTestId('live-risk-notice')).toBeTruthy()
      await press('live-risk-ack')
      await pass(50)
      expect(requests('placeorder')).toHaveLength(1)
      expect(b.reply?.status).toBe(200)
      expect(usePrefs.getState().liveRiskAck).toBe(true)

      // acked: the next held order goes without it
      const c = await placeorder()
      await pass(1_000)
      await press('tool-held-confirm')
      await pass(50)
      expect(screen.queryByTestId('live-risk-notice')).toBeNull()
      expect(requests('placeorder')).toHaveLength(2)
      expect(c.reply?.status).toBe(200)
    })

    test('a double tap on confirm, and on "I understand", sends once', async () => {
      await setup()
      await openReady()
      const r = await placeorder()
      await pass(200)
      const tap = screen.getByTestId('tool-held-confirm').props.onClick as (e: object) => void
      await act(async () => {
        tap({})
        tap({})
      })
      await pass(20)
      expect(screen.getAllByTestId('live-risk-notice')).toHaveLength(1)
      const ack = screen.getByTestId('live-risk-ack').props.onClick as (e: object) => void
      await act(async () => {
        ack({})
        ack({})
      })
      await pass(50)
      expect(requests('placeorder')).toHaveLength(1)
      await pass(10_000)
      expect(requests('placeorder')).toHaveLength(1)
      expect(r.reply?.status).toBe(200)
    })

    test('the server goes to ANALYZE while it is open: nothing is sent, and the review shows ANALYZE', async () => {
      const changed = expectLog(
        'info',
        /\[orders\] place: the server is now in analyze mode, not sent$/,
      )
      let mode: 'live' | 'analyze' = 'live'
      await setup({ 'POST /api/v1/analyzer': () => analyzer(mode) })
      await openReady()
      const r = await placeorder()
      await pass(200)
      await press('tool-held-confirm')
      expect(screen.getByTestId('live-risk-notice')).toBeTruthy()
      mode = 'analyze'
      await press('live-risk-ack')
      await pass(50)
      expect(changed).toHaveLength(1)
      expect(requests('placeorder')).toHaveLength(0)
      expect(text('tool-held-mode')).toBe('ANALYZE')
      expect(r.reply).toBeNull()
    })

    test('the page gives up while it is open: it hears cancelled, and "I understand" sends nothing', async () => {
      await setup()
      await openReady()
      const r = await placeorder()
      await pass(200)
      await press('tool-held-confirm')
      r.abort()
      await pass(20)
      expect(r.reply).toEqual({ status: 400, body: { status: 'error', message: CANCELLED_COPY } })
      await press('live-risk-ack')
      await pass(50)
      expect(requests('placeorder')).toHaveLength(0)
      expect(text('toast')).toBe(WITHDRAWN)
    })

    test('never in ANALYZE', async () => {
      await setup({
        'POST /api/v1/analyzer': analyzer('analyze'),
        'POST /api/v1/placeorder': ok({ status: 'success', orderid: 'A1', mode: 'analyze' }),
      })
      await openReady()
      const r = await placeorder()
      await pass(200)
      expect(text('tool-held-mode')).toBe('ANALYZE')
      await press('tool-held-confirm')
      await pass(50)
      expect(screen.queryByTestId('live-risk-notice')).toBeNull()
      expect(requests('placeorder')).toHaveLength(1)
      expect(r.reply?.status).toBe(200)
      expect(usePrefs.getState().liveRiskAck).toBe(false)
    })
  })
})

describe('held basket review', () => {
  const PE = 'NIFTY30DEC2624000PE'
  const builderLeg = (o: Record<string, unknown> = {}) => ({
    symbol: CE,
    exchange: 'NFO',
    action: 'SELL',
    quantity: 75,
    pricetype: 'LIMIT',
    product: 'NRML',
    price: 120.5,
    trigger_price: 0,
    ...o,
  })
  /**
   * Strategy Builder's basket, as ExecuteBasketDialog sends it through placeBasketOrder: the
   * builder's page is plan F's T11, so a page of this build holds it here (any page's basketorder
   * is held the same way).
   */
  const BASKET = {
    apikey: '__native__',
    strategy: 'Short Straddle',
    orders: [builderLeg(), builderLeg({ symbol: PE, price: 98.25 })],
  }
  /** The live server's reply: each leg in completion order, with no sandbox tag. */
  const PLACED_BASKET = {
    status: 'success',
    results: [
      { symbol: PE, exchange: 'NFO', product: 'NRML', status: 'success', orderid: '2002' },
      { symbol: CE, exchange: 'NFO', product: 'NRML', status: 'success', orderid: '2001' },
    ],
  }
  /** XL-1: every answer to a held basket other than placed and queued. */
  const pageError = (message: string) => ({ status: 200, body: { status: 'error', message } })

  /** The page's held basketorder, with `body` (Strategy Builder's by default). */
  async function basketorder(body: JSONValue = BASKET) {
    const r = request('POST', '/api/v1/basketorder', { body })
    await pass(200)
    return r
  }
  /** The tool opens again, as it would from the Tools tab after it was left. */
  async function reopen() {
    if (!services || !view) throw new Error('open first')
    mockParams = { toolId: 'maxpain' }
    await view.rerender(tree(services, <ToolRoute />))
    await pass(10)
    await load()
    await ready()
  }

  test("held basketorder from Strategy Builder opens the sheet; confirm answers the page with the server's reply", async () => {
    const success = jest.spyOn(haptics, 'notifySuccess')
    await setup({ 'POST /api/v1/basketorder': ok(PLACED_BASKET) })
    await openReady()
    const r = await basketorder()
    // the basket's own review, never the single order's
    expect(screen.getByTestId('tool-held-basket')).toBeTruthy()
    expect(screen.queryByTestId('tool-held-sheet')).toBeNull()
    expect(text('basket-title')).toBe('Short Straddle')
    expect(text('basket-mode-badge')).toBe('LIVE')
    expect(text('basket-leg-2')).toContain('NIFTY 30 DEC 24000 PE')
    expect(r.reply).toBeNull()
    expect(requests('basketorder')).toHaveLength(0)

    await press('basket-confirm')
    await pass(50)
    expect(requests('basketorder')).toHaveLength(1)
    expect(requests('basketorder')[0]?.body).toEqual({
      strategy: 'Short Straddle',
      orders: [
        { ...builderLeg(), disclosed_quantity: 0 },
        { ...builderLeg({ symbol: PE, price: 98.25 }), disclosed_quantity: 0 },
      ],
    })
    // the page hears the server's reply as it came, which ExecuteBasketDialog reads per leg
    expect(r.reply).toEqual({ status: 200, body: PLACED_BASKET })
    expect(text('basket-result-text')).toBe('2 of 2 legs placed')
    expect(text('basket-result-leg-1')).toBe('Placed · #2001')
    expect(success).toHaveBeenCalledTimes(1)
    await press('basket-done')
    expect(screen.queryByTestId('tool-held-basket')).toBeNull()
    await pass(10_000)
    expect(requests('basketorder')).toHaveLength(1)
  })

  test("a leg the broker never answered holds NEW_ORDER until the book is checked: the page's next basket waits (RF 1)", async () => {
    // utils/httpx_client.py:28 at c8b2896, on leg 2 of the short straddle inside a 200
    const UNANSWERED =
      'The connection to the broker dropped after the order was sent, so it may have been placed. Check the order book before placing it again.'
    const PARTIAL = {
      status: 'success',
      results: [
        { symbol: CE, exchange: 'NFO', product: 'NRML', status: 'success', orderid: '2001' },
        { symbol: PE, status: 'error', message: UNANSWERED },
      ],
    }
    await setup({ 'POST /api/v1/basketorder': ok(PARTIAL) })
    await openReady()
    const a = await basketorder()
    await press('basket-confirm')
    await pass(50)
    // the page hears the server's reply as it came; the review checks the leg in the book
    expect(a.reply).toEqual({ status: 200, body: PARTIAL })
    expect(text('basket-result-text')).toBe(
      '1 of 2 legs placed, 1 unclear. Checking the order book.',
    )
    expect(text('basket-result-leg-2')).toBe('Unclear · check the order book')
    await press('basket-done')
    expect(screen.queryByTestId('tool-held-basket')).toBeNull()
    // ExecuteBasketDialog keeps Execute enabled: the trader sends the basket again
    const b = await basketorder()
    expect(screen.getByTestId('tool-held-basket')).toBeTruthy()
    expect(text('basket-reason')).toBe(OTHER_OUT)
    expect(disabled('basket-confirm')).toBe(true)
    await press('basket-confirm')
    expect(requests('basketorder')).toHaveLength(1)
    // the check reads past the server's broker timeout and finds nothing; the toast says so,
    // and the review, its book read afresh, may then go
    await pass(128_000)
    expect(text('toast')).toBe('Basket: 1 of 2 legs placed, 1 unclear')
    expect(screen.queryByTestId('basket-reason')).toBeNull()
    expect(disabled('basket-confirm')).toBe(false)
    expect(b.reply).toBeNull()
    expect(requests('basketorder')).toHaveLength(1)
  })

  test('Back, the backdrop and Android back cancel a basket review before its send; while sending they do nothing (BR-1)', async () => {
    jest.replaceProperty(Platform, 'OS', 'android')
    const basket = gate()
    await setup({ 'POST /api/v1/basketorder': basket.route })
    await openReady()
    const a = await basketorder()
    await press('basket-back')
    expect(a.reply).toEqual(pageError(CANCELLED_COPY))
    expect(screen.queryByTestId('tool-held-basket')).toBeNull()
    const b = await basketorder()
    await press('tool-held-basket-backdrop')
    await pass(SHEET_CLOSE_MS)
    expect(b.reply).toEqual(pageError(CANCELLED_COPY))
    const c = await basketorder()
    // the sheet takes Android's back first: the page is not asked, the stack does not pop
    expect(await hardwareBack()).toBe(true)
    expect(c.reply).toEqual(pageError(CANCELLED_COPY))
    expect(pushes('tool.back')).toEqual([])
    expect(mockRouter.back).not.toHaveBeenCalled()

    const d = await basketorder()
    await press('basket-confirm')
    expect(requests('basketorder')).toHaveLength(1)
    await press('tool-held-basket-backdrop')
    await pass(SHEET_CLOSE_MS)
    expect(await hardwareBack()).toBe(true)
    expect(text('toast')).toBe(HOLD_COPY)
    await press('basket-back')
    expect(screen.getByTestId('tool-held-basket')).toBeTruthy()
    expect(d.reply).toBeNull()
    await act(async () => basket.open(ok(PLACED_BASKET)))
    await pass(50)
    expect(d.reply).toEqual({ status: 200, body: PLACED_BASKET })
    expect(requests('basketorder')).toHaveLength(1)
  })

  /**
   * A fling down on the sheet's header, past its close point. Its release reaches JS in a
   * microtask (scheduleOnRN), which the fake clock runs: the close has begun once this returns.
   */
  async function flingDown() {
    await act(async () =>
      fireGestureHandler(getByGestureTestId('tool-held-basket-pan'), [
        { translationY: 0, velocityY: 0 },
        { translationY: 40, velocityY: 1200 },
        { translationY: 40, velocityY: 1200 },
      ]),
    )
    await pass(20)
  }

  test('confirm tapped while a backdrop close slides out wins: the page gets the real outcome, never CANCELLED_COPY (RF 2, BR-1)', async () => {
    const basket = gate()
    await setup({ 'POST /api/v1/basketorder': basket.route })
    await openReady()
    const r = await basketorder()
    // the backdrop starts the slide out; the confirm lands within it
    await fireEvent.press(screen.getByTestId('tool-held-basket-backdrop'))
    await press('basket-confirm')
    expect(requests('basketorder')).toHaveLength(1)
    await pass(SHEET_CLOSE_MS)
    // the sheet springs back over the send: not answered, not put away
    expect(r.reply).toBeNull()
    expect(screen.getByTestId('tool-held-basket')).toBeTruthy()
    expect(text('basket-confirm')).toBe('Placing…')
    await act(async () => basket.open(ok(PLACED_BASKET)))
    await pass(50)
    expect(r.reply).toEqual({ status: 200, body: PLACED_BASKET })
    expect(text('basket-result-text')).toBe('2 of 2 legs placed')
    // the review never went mid-send, so no toast stood in for it
    expect(screen.queryByText(BASKET_STILL_SENDING)).toBeNull()
    await pass(10_000)
    expect(requests('basketorder')).toHaveLength(1)
  })

  test('confirm tapped while a drag-down close slides out wins too; a drag alone cancels (RF 2, BR-1)', async () => {
    let basket = gate()
    await setup({ 'POST /api/v1/basketorder': () => basket.route() })
    await openReady()
    // a drag down past the close point, alone, cancels as the backdrop does
    const a = await basketorder()
    await flingDown()
    await pass(SHEET_CLOSE_MS)
    expect(a.reply).toEqual(pageError(CANCELLED_COPY))
    expect(screen.queryByTestId('tool-held-basket')).toBeNull()

    basket = gate()
    const r = await basketorder()
    await flingDown()
    await press('basket-confirm')
    expect(requests('basketorder')).toHaveLength(1)
    await pass(SHEET_CLOSE_MS)
    expect(r.reply).toBeNull()
    expect(screen.getByTestId('tool-held-basket')).toBeTruthy()
    expect(text('basket-confirm')).toBe('Placing…')
    await act(async () => basket.open(ok(PLACED_BASKET)))
    await pass(50)
    expect(r.reply).toEqual({ status: 200, body: PLACED_BASKET })
    expect(text('basket-result-text')).toBe('2 of 2 legs placed')
    await pass(10_000)
    expect(requests('basketorder')).toHaveLength(1)
  })

  test('leaving before confirm answers CANCELLED_COPY and never sends; during a begun send a toast tells the outcome and NEW_ORDER holds until known (RF 2)', async () => {
    const basket = gate()
    await setup({ 'POST /api/v1/basketorder': basket.route })
    await openReady()
    const a = await basketorder()
    expect(screen.getByTestId('tool-held-basket')).toBeTruthy()
    await leave()
    expect(a.reply).toEqual(pageError(CANCELLED_COPY))
    await pass(10_000)
    expect(requests('basketorder')).toHaveLength(0)

    await reopen()
    const b = await basketorder()
    await press('basket-confirm')
    expect(requests('basketorder')).toHaveLength(1)
    await leave()
    expect(text('toast')).toBe(BASKET_STILL_SENDING)
    expect(BASKET_STILL_SENDING).toBe(
      'Your basket is still being sent. Its outcome will show here.',
    )
    expect(b.reply).toBeNull()
    const t = trading as Trading
    // the new-order scope holds until the outcome is known: no other ticket sends meanwhile
    expect(otherOrderOut(t, {})).toBe(true)
    await act(async () => basket.open(ok(PLACED_BASKET)))
    await pass(50)
    // never cancelled: the page hears what came of it
    expect(b.reply).toEqual({ status: 200, body: PLACED_BASKET })
    expect(text('toast')).toBe('Basket: 2 of 2 legs placed')
    expect(otherOrderOut(t, {})).toBe(false)
    expect(requests('basketorder')).toHaveLength(1)
  })

  test('confirm, then a DOM abort while sending: the page gets the real outcome, never CANCELLED_COPY (RF 2)', async () => {
    const basket = gate()
    await setup({ 'POST /api/v1/basketorder': basket.route })
    await openReady()
    const r = await basketorder()
    await press('basket-confirm')
    r.abort()
    await pass(50)
    expect(r.reply).toBeNull()
    expect(screen.getByTestId('tool-held-basket')).toBeTruthy()
    await act(async () => basket.open(ok(PLACED_BASKET)))
    await pass(50)
    expect(r.reply).toEqual({ status: 200, body: PLACED_BASKET })
    expect(text('basket-result-text')).toBe('2 of 2 legs placed')
    expect(requests('basketorder')).toHaveLength(1)
  })

  test('backgrounding the app with the review open leaves it unsent (RF 2)', async () => {
    const s = await setup({}, { appLock: true })
    await openReady()
    const r = await basketorder()
    // the app goes to the background and locks on its way back
    await act(async () => {
      s.lock.handleAppState('background')
      s.lock.handleAppState('active')
    })
    await setFocus(false)
    await pass(10_000)
    expect(s.lock.isLocked()).toBe(true)
    // nothing goes while locked, a tap that reaches the review included; a back cancels nothing
    await press('basket-confirm')
    expect(await hardwareBack()).toBe(true)
    expect(requests('basketorder')).toHaveLength(0)
    expect(r.reply).toBeNull()
    await act(async () => {
      await s.lock.unlock()
    })
    await setFocus(true)
    await pass(200)
    // back in front, the review is as it was: unsent, unanswered, waiting for the trader
    expect(screen.getByTestId('tool-held-basket')).toBeTruthy()
    expect(r.reply).toBeNull()
    expect(requests('basketorder')).toHaveLength(0)
    await press('basket-back')
    expect(r.reply).toEqual(pageError(CANCELLED_COPY))
  })

  test('a basket with no reply answers the page CHECKING and checks the order book, never resending', async () => {
    await setup({ 'POST /api/v1/basketorder': () => new Promise<ScriptedReply>(() => {}) })
    await openReady()
    const r = await basketorder()
    await press('basket-confirm')
    // the client gives up on the basket after its 30 s
    await pass(30_100)
    expect(r.reply).toEqual(pageError(CHECKING))
    expect(text('basket-result-text')).toBe(CHECKING)
    await pass(128_000)
    expect(text('basket-result-leg-1')).toBe('Missing · check the order book')
    expect(screen.getByTestId('basket-view-orders')).toBeTruthy()
    await press('basket-view-orders')
    // the book's own stack screen over the tool, not the Orders tab (a second tab shell), so
    // Back returns to the live builder with its legs (ux-bar F12-04; test/app/orderBookPush.test.tsx)
    expect(mockRouter.push).toHaveBeenCalledWith('/orderbook?segment=all')
    expect(mockRouter.push).not.toHaveBeenCalledWith('/orders?segment=all')
    expect(mockRouter.dismissTo).not.toHaveBeenCalled()
    expect(screen.queryByTestId('tool-held-basket')).toBeNull()
    expect(requests('basketorder')).toHaveLength(1)
  })

  test('a queued basket answers 200 semi_auto and shows Action Center, which opens the web page and leaves the tool as it is', async () => {
    await setup({
      'POST /api/v1/basketorder': ok({
        status: 'success',
        mode: 'semi_auto',
        pending_order_id: 7,
        message: 'Order queued for approval in Action Center',
      }),
    })
    await openReady()
    const r = await basketorder()
    await press('basket-confirm')
    await pass(50)
    expect(r.reply).toEqual({
      status: 200,
      body: { status: 'success', mode: 'semi_auto', pending_order_id: '7', message: QUEUED_COPY },
    })
    expect(text('basket-result-text')).toBe(QUEUED_COPY)
    const opened = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined)
    await press('basket-action-center')
    // the server's own page, in the browser: the tool screen stays where it is
    expect(opened).toHaveBeenCalledWith(`${ORIGIN}/action-center`)
    for (const f of [mockRouter.push, mockRouter.replace, mockRouter.dismissTo, mockRouter.back]) {
      expect(f).not.toHaveBeenCalled()
    }
  })

  test('a Semi-Auto 403 answers the page with its message, as a 200 error (XL-1)', async () => {
    const SEMI =
      'Basket order operation is not allowed in Semi-Auto mode. Please use the Action Center.'
    await setup({
      'POST /api/v1/basketorder': { status: 403, body: { status: 'error', message: SEMI } },
    })
    const error = jest.spyOn(haptics, 'notifyError')
    await openReady()
    const r = await basketorder()
    await press('basket-confirm')
    await pass(50)
    expect(r.reply).toEqual(pageError(SEMI))
    expect(text('basket-result-text')).toBe(SEMI)
    expect(screen.getByTestId('basket-action-center')).toBeTruthy()
    expect(error).toHaveBeenCalledTimes(1)
  })

  test('an unreadable basket answers UNREADABLE_ORDER without a send; splitorder and optionsmultiorder stay 501', async () => {
    await setup()
    await openReady()
    const r = await basketorder({ ...BASKET, orders: [builderLeg({ quantity: 1.5 })] })
    expect(r.reply).toEqual(pageError(UNREADABLE_ORDER))
    expect(screen.queryByTestId('tool-held-basket')).toBeNull()
    expect(screen.queryByTestId('tool-held-sheet')).toBeNull()
    // the next readable one is reviewed as usual
    const next = await basketorder()
    expect(screen.getByTestId('tool-held-basket')).toBeTruthy()
    await press('basket-back')
    expect(next.reply).toEqual(pageError(CANCELLED_COPY))
    // their legs carry what no review can show: optionsmultiorder's offsets, a split's children
    for (const path of ['/api/v1/splitorder', '/api/v1/optionsmultiorder']) {
      const w = request('POST', path, { body: ORDER })
      await pass(20)
      expect(w.reply).toEqual({
        status: 501,
        body: { status: 'error', message: TOOL_ORDERS_LATER },
      })
    }
    expect(requests('basketorder')).toHaveLength(0)
    expect(requests('splitorder')).toHaveLength(0)
    expect(requests('optionsmultiorder')).toHaveLength(0)
  })

  test('the first LIVE held basket asks the one-time notice: Cancel answers the page cancelled; "I understand" sends one basketorder', async () => {
    usePrefs.setState({ liveRiskAck: false })
    await setup({ 'POST /api/v1/basketorder': ok(PLACED_BASKET) })
    await openReady()
    const a = await basketorder()
    await press('basket-confirm')
    expect(screen.getByTestId('live-risk-notice')).toBeTruthy()
    expect(requests('basketorder')).toHaveLength(0)
    await press('live-risk-cancel')
    await pass(SHEET_CLOSE_MS)
    expect(a.reply).toEqual(pageError(CANCELLED_COPY))
    expect(screen.queryByTestId('tool-held-basket')).toBeNull()
    expect(requests('basketorder')).toHaveLength(0)
    expect(usePrefs.getState().liveRiskAck).toBe(false)

    const b = await basketorder()
    await press('basket-confirm')
    expect(screen.getByTestId('live-risk-notice')).toBeTruthy()
    await press('live-risk-ack')
    await pass(50)
    expect(requests('basketorder')).toHaveLength(1)
    expect(b.reply).toEqual({ status: 200, body: PLACED_BASKET })
    expect(usePrefs.getState().liveRiskAck).toBe(true)
    await pass(10_000)
    expect(requests('basketorder')).toHaveLength(1)
  })
})
