import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react-native'
import {
  Alert,
  type AlertButton,
  BackHandler,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
} from 'react-native'
import { type EdgeInsets, SafeAreaInsetsContext } from 'react-native-safe-area-context'
import OrdersTab from '~/app/(app)/(tabs)/orders'
import ModifyOrderRoute from '~/app/(app)/order/[id]/modify'
import OrderBookRoute from '~/app/(app)/orderbook'
import type { DeviceScope } from '~/core/auth/contract'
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
import type { OrderRow } from '~/market/books/schemas'
import { LiveRiskNoticeHost } from '~/market/components/LiveRiskNotice'
import { BrokerBanner } from '~/market/components/SessionBanners'
import { CHECKING } from '~/market/orders/outcome'
import { CONFIRM_FAILED, liveSurpriseText } from '~/market/orders/submit'
import { VIEW_ONLY_REASON } from '~/market/tradeAccess'
import { TradingProvider } from '~/market/trading'
import { segmentedLook } from '~/ui/Segmented'
import { ToastHost } from '~/ui/Toast'
import funds from '../../../test/fixtures/openalgo-docs/funds.json'
import symbolNse from '../../../test/fixtures/openalgo-docs/symbol-nse.json'
import trades from '../../../test/fixtures/openalgo-docs/tradebook.json'
import { expectLog, keepExpectedLogs } from '../../../test/helpers/consoleLogs'
import {
  type Route,
  type ScriptedReply,
  type ScriptedRequest,
  scriptedFetch,
} from '../../../test/helpers/fakeFetch'
import { fakeSockets } from '../../../test/helpers/fakeSocket'
import { memoryKV } from '../../../test/helpers/memoryKV'
import { bearerOf, signedIn } from '../../../test/helpers/signedIn'
import { orderActionsLook } from './components/OrderActions'
import { orderRowLook } from './components/OrderRow'
import { earlierChange, ORDER_OUT, ROW_OUT } from './hooks/useOrderWrites'
import { orderSummary, useOrderWrites } from './index'
import { MODIFY_HOLD, MODIFY_STILL_SENDING, modifySheetLook } from './screens/ModifySheet'
import { orderBookLook } from './screens/OrderBookScreen'
import { ordersLook } from './screens/OrdersScreen'

jest.mock('~/core/realtime/useScreenActive', () => ({ useScreenActive: () => true }))
const mockRouter = { back: jest.fn(), push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() }
let mockParams: Record<string, string> = {}
/** Each render's `usePreventRemove(prevent, …)`, as the native stack would see it. */
const mockPreventRemove = jest.fn()
/** Each render's `<Stack.Screen options>`: what a screen sets on its stack header. */
const mockHeader = jest.fn()
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
  usePreventRemove: (prevent: boolean, cb: unknown) => mockPreventRemove(prevent, cb),
  Stack: {
    Screen: ({ options }: { options: unknown }) => {
      mockHeader(options)
      return null
    },
  },
}))
jest.mock('expo-local-authentication', () => ({
  SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
  authenticateAsync: jest.fn(),
  getEnrolledLevelAsync: jest.fn(),
}))
const auth: { authenticateAsync: jest.Mock; getEnrolledLevelAsync: jest.Mock } = jest.requireMock(
  'expo-local-authentication',
)

const ORIGIN = 'https://algo.example.com'
const PID = 'p0123456789ab'
// A Tuesday, 09:30 IST: NSE and NFO are open.
const T0 = Date.UTC(2026, 10, 24, 4, 0)
const FUT = 'NIFTY30DEC26FUT'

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

/** Today's metadata for the future, as the instrument cache stores it: 65 a lot. */
const FUT_META = {
  exchange: 'NFO',
  symbol: FUT,
  name: 'NIFTY',
  lotsize: 65,
  tick: 0.1,
  freezeQty: 1800,
  instrumenttype: 'FUT',
  expiry: '30-DEC-26',
  strike: null,
  quoteOnly: false,
  lots: true,
}

const ok = (body: unknown): ScriptedReply => ({ status: 200, body })
const analyzer = (mode: 'live' | 'analyze') =>
  ok({ status: 'success', data: { mode, analyze_mode: mode === 'analyze', total_logs: 0 } })
const BAD_GATEWAY: ScriptedReply = { status: 502, contentType: 'text/html', body: 'Bad Gateway' }

const CANCEL_SEMI_AUTO =
  'Cancel order operation is not allowed in Semi-Auto mode. Please switch to Auto mode to cancel orders.'

/** An orderbook row as the stock server sends it; a key set to undefined is left out. */
const order = (o: Record<string, unknown> = {}) => ({
  action: 'BUY',
  symbol: 'YESBANK',
  exchange: 'NSE',
  orderid: 'A1',
  product: 'MIS',
  quantity: '1',
  price: 16.5,
  pricetype: 'LIMIT',
  order_status: 'open',
  trigger_price: 0,
  timestamp: '24-Nov-2026 09:30:00',
  ...o,
})
const book = (rows: unknown[], statistics: Record<string, unknown> = {}) =>
  ok({ status: 'success', data: { orders: rows, statistics } })

const symbolReply = (req: ScriptedRequest): ScriptedReply => {
  const { symbol, exchange } = req.body as { symbol: string; exchange: string }
  return ok({ ...symbolNse, data: { ...symbolNse.data, symbol, exchange } })
}

const BASE_ROUTES: Record<string, Route> = {
  'POST /api/v1/funds': ok(funds),
  'POST /api/v1/analyzer': analyzer('live'),
  'POST /api/v1/symbol': symbolReply,
  'POST /api/v1/multiquotes': ok({ status: 'success', results: [] }),
  'POST /api/v1/orderbook': book([order()]),
  'POST /api/v1/tradebook': ok(trades),
}

let services: Services | null = null
let fetchFake = scriptedFetch({})
/** The access token the last setup signed in with. */
let bearer = ''
const INSETS: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 }

/**
 * The real container over a scripted server; the instrument cache already knows the future.
 * `features`: what earlier GTT replies showed, as the caps keep it. `unknown`: the contracts
 * today's metadata cache marks expired or unknown (`EXCHANGE:SYMBOL`).
 */
async function setup(
  routes: Record<string, Route> = {},
  o: {
    features?: Capabilities['features']
    unknown?: string[]
    scopes?: readonly DeviceScope[]
  } = {},
) {
  // The device's sign-in, as onboarding leaves it (device-only design 8.1).
  const seed = signedIn(PROFILE, o.scopes ? { scopes: o.scopes } : {})
  bearer = seed.accessToken
  fetchFake = scriptedFetch({ ...BASE_ROUTES, ...routes })
  const kv = memoryKV({
    [`oa.${PID}.hasDevice`]: '1',
    [`oa.${PID}.caps`]: JSON.stringify({ ...CAPS, features: o.features ?? {} }),
    [`oa.${PID}.instruments`]: JSON.stringify({
      day: '2026-11-24',
      items: [FUT_META],
      unknown: (o.unknown ?? []).map((k) => ({ k, at: T0 })),
    }),
  })
  await createProfileRepo(kv).save(seed.profile)
  const deps: AppDeps = {
    fetch: fetchFake,
    WebSocketImpl: fakeSockets().WebSocketImpl,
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
  await s.caps.load()
  await s.lock.unlock()
  // the unlock's own book refresh (a 500 ms debounce) goes before any screen reads a book
  await pass(600)
  return s
}

/** What the chart does: a cancel of its own, through the feature's index, tagged 'mobile-chart'. */
function ChartCancel() {
  const w = useOrderWrites()
  const row = {
    orderid: 'A1',
    symbol: 'YESBANK',
    exchange: 'NSE',
    action: 'BUY',
    product: 'MIS',
    pricetype: 'LIMIT',
    quantity: 1,
    price: 16.5,
    trigger_price: 0,
    status: 'open',
    timestamp: '',
    placedAt: null,
  } as OrderRow
  return (
    <Pressable
      testID="chart-cancel"
      onPress={() => w.cancel(row, orderSummary(row, undefined), { strategy: 'mobile-chart' })}
    />
  )
}

type Shown = 'orders' | 'orderbook' | 'modify' | 'chart'

/** The app shell: the Orders tab under the tabs layout's own broker banner (ruling 9). */
const tree = (s: Services, shown: readonly Shown[]) => (
  <SafeAreaInsetsContext.Provider value={INSETS}>
    <ServicesProvider value={s}>
      <TradingProvider now={Date.now}>
        <QueryClientProvider client={s.queryClient}>
          <TickStoreContext.Provider value={s.store}>
            <LiveContext.Provider
              value={{ realtime: s.realtime, polling: s.polling, store: s.store }}
            >
              {shown.includes('orders') ? (
                <>
                  <BrokerBanner />
                  <OrdersTab />
                </>
              ) : null}
              {/* the book's own stack screen, with no tabs layout over it */}
              {shown.includes('orderbook') ? <OrderBookRoute /> : null}
              {shown.includes('modify') ? <ModifyOrderRoute /> : null}
              {shown.includes('chart') ? <ChartCancel /> : null}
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

let view: { rerender: (el: React.ReactElement) => Promise<unknown> } | null = null

/** Shows these screens; the providers stay mounted from one call to the next (one session). */
async function show(shown: readonly Shown[]) {
  if (!services) throw new Error('setup first')
  const el = tree(services, shown)
  if (view) await view.rerender(el)
  else view = await render(el)
  await pass(10)
}

/** The modify sheet for `id` over the Orders tab, as the stack shows it. */
async function openModify(
  id: string,
  o: { alone?: boolean; preset?: Record<string, string> } = {},
) {
  mockParams = { id, ...o.preset }
  await show(o.alone ? ['modify'] : ['orders', 'modify'])
  // the reads it makes wait their turn in the read bucket
  await pass(1_000)
}

const pass = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms)
  })

const press = async (id: string) => {
  await fireEvent.press(screen.getByTestId(id))
  await pass(10)
}
const type = async (id: string, text: string) => {
  await fireEvent.changeText(screen.getByTestId(id), text)
  await fireEvent(screen.getByTestId(id), 'blur')
}
const requests = (id: string) => fetchFake.calls.filter((c) => c.url.endsWith(`/api/v1/${id}`))
const bodyOf = (id: string, i = 0) => requests(id)[i]?.body as Record<string, unknown>
const disabled = (id: string) => screen.getByTestId(id).props.accessibilityState?.disabled
const textOf = (n: unknown): string =>
  typeof n === 'string' ? n : ((n as { children?: unknown[] }).children ?? []).map(textOf).join('')
/** The text an element shows, its descendants' included. */
const text = (id: string) => textOf(screen.getByTestId(id))
/** The order rows on screen, top to bottom. */
const rowIds = () =>
  screen
    .queryAllByTestId(/^order-row-/)
    .map((n) => String(n.props.testID).slice('order-row-'.length))

/**
 * The log lines every test here makes over the real services container: the http client's line
 * for each request, and the feed's over a fake socket that never authenticates (its state, and
 * the auth deadline when a test runs past it). Any other line reaches the console; a test that
 * expects one says so (`expectLog`).
 */
const HARNESS_LOGS = {
  info: / INFO \[(http\] \w+ (\d{3}|failed|timeout) \d+ms|ws\] state \w+)$/,
  warn: / WARN \[ws\] no auth_ok in time$/,
}

/** The order log's warning for a write the server took LIVE after an ANALYZE confirm. */
const expectLiveSurprise = (kind: string) =>
  expectLog(
    'warn',
    new RegExp(`\\[orders\\] ${kind}: the review showed ANALYZE, but the server answered LIVE$`),
  )

/** Each native confirm asked: its title and body, answered with `answer`. */
let asked: { title: string; body?: string; ok?: string; keep?: string }[] = []
let answer = true

beforeEach(() => {
  jest.useFakeTimers({ now: T0 })
  useConnection.getState().reset()
  // acked on an earlier order (the notice's own tests: market/orders/liveRisk.test.ts, ticket)
  usePrefs.setState({ liveRiskAck: true })
  mockParams = {}
  asked = []
  answer = true
  jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined)
  jest.spyOn(Alert, 'alert').mockImplementation((title, body, buttons?: AlertButton[]) => {
    asked.push({
      title: String(title),
      body: body ?? undefined,
      ok: buttons?.[1]?.text,
      keep: buttons?.[0]?.text,
    })
    const b = buttons?.find((x) => (answer ? x.style !== 'cancel' : x.style === 'cancel'))
    b?.onPress?.()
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

describe('the books', () => {
  const BOOK = book(
    [
      order({ orderid: 'A1', timestamp: '24-Nov-2026 09:30:00' }),
      order({
        orderid: 'C1',
        order_status: 'complete',
        pricetype: 'MARKET',
        price: 16.6,
        timestamp: '24-Nov-2026 09:31:00',
      }),
      order({
        orderid: 'T1',
        action: 'SELL',
        order_status: 'Trigger Pending',
        pricetype: 'SL',
        price: 16,
        trigger_price: 16.1,
        timestamp: '24-Nov-2026 09:32:00',
      }),
    ],
    {
      total_buy_orders: 2,
      total_sell_orders: 1,
      total_completed_orders: 1,
      total_open_orders: 2,
      total_rejected_orders: 0,
    },
  )

  test('Open lists the working rows, All every row newest first; the header shows the statistics', async () => {
    await setup({ 'POST /api/v1/orderbook': BOOK })
    await show(['orders'])
    expect(screen.getByTestId('orders-seg-open').props.accessibilityState?.selected).toBe(true)
    expect(rowIds()).toEqual(['T1', 'A1'])
    // the statistics as compact chips, never a sentence that wraps
    expect(text('orders-stat-open')).toBe('Open 2')
    expect(text('orders-stat-completed')).toBe('Completed 1')
    expect(text('orders-stat-rejected')).toBe('Rejected 0')
    expect(text('orders-stat-buy')).toBe('Buy 2')
    expect(text('orders-stat-sell')).toBe('Sell 1')

    const a1 = screen.getByTestId('order-row-A1')
    for (const part of ['YESBANK', 'NSE', 'BUY', 'LIMIT', 'MIS']) {
      expect(a1).toHaveTextContent(new RegExp(part))
    }
    expect(text('order-qty-A1')).toBe('1')
    expect(text('order-price-A1')).toBe('16.50')
    expect(text('order-status-A1')).toBe('Open')
    expect(text('order-time-A1')).toBe('09:30:00')
    // the side in its colour, the stop with its trigger
    expect(screen.getByTestId('order-side-A1')).toHaveStyle({ color: '#5ea1ff' })
    expect(screen.getByTestId('order-side-T1')).toHaveStyle({ color: '#fe973b' })
    expect(text('order-price-T1')).toBe('16.00 / trg 16.10')
    expect(text('order-status-T1')).toBe('Trigger pending')

    await press('orders-seg-all')
    expect(rowIds()).toEqual(['T1', 'C1', 'A1'])
    expect(text('order-status-C1')).toBe('Complete')
  })

  // v3 board "Orders / Live dark": the body on the surface, the Tabs strip (current tab over the
  // accent underline, the rest in text 2, every tab a 44 dp target), and BookStats (raised chips,
  // the counts in the sides' colours, ruled off below; Cancel all at the right at 48 dp).
  test('the tab follows the board: the Tabs strip, the raised statistic chips, Cancel all at the right', async () => {
    const look = ordersLook('dark')
    await setup({ 'POST /api/v1/orderbook': BOOK })
    await show(['orders'])
    const flat = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style)
    expect(flat('orders-screen').backgroundColor).toBe(look.surface)
    expect(flat('orders-segments')).toMatchObject({
      borderBottomColor: look.line,
      borderBottomWidth: 1,
    })
    expect(flat('orders-seg-open')).toMatchObject({ borderBottomColor: look.accent })
    expect(flat('orders-seg-all')).toMatchObject({ borderBottomColor: 'transparent' })
    expect(flat('orders-seg-open-label')).toMatchObject({ color: look.text, fontSize: 14 })
    expect(flat('orders-seg-all-label')).toMatchObject({ color: look.text2, fontSize: 14 })
    for (const id of ['open', 'all', 'trades']) {
      expect(flat(`orders-seg-${id}`).minHeight).toBeGreaterThanOrEqual(44)
      expect(flat(`orders-seg-${id}`).minWidth).toBeGreaterThanOrEqual(44)
    }
    expect(flat('orders-header')).toMatchObject({
      borderBottomColor: look.line,
      borderBottomWidth: 1,
    })
    expect(flat('orders-stat-open-chip')).toMatchObject({ backgroundColor: look.raised })
    expect(flat('orders-stat-open')).toMatchObject({ color: look.text2 })
    expect(flat('orders-stat-open-count')).toMatchObject({ color: look.text })
    expect(flat('orders-stat-buy-count')).toMatchObject({ color: look.buy })
    expect(flat('orders-stat-sell-count')).toMatchObject({ color: look.sell })
    expect(flat('orders-cancel-all').minHeight).toBeGreaterThanOrEqual(48)
  })

  test("a link naming the segment opens it: the ticket's result opens All orders", async () => {
    await setup({ 'POST /api/v1/orderbook': BOOK })
    mockParams = { segment: 'all' }
    await show(['orders'])
    expect(screen.getByTestId('orders-seg-all').props.accessibilityState?.selected).toBe(true)
    expect(rowIds()).toEqual(['T1', 'C1', 'A1'])
  })

  test("the book's own screen (a tool's View in order book): the linked segment, one mode badge and its own broker banner", async () => {
    await setup({ 'POST /api/v1/orderbook': BOOK })
    await act(async () => useConnection.getState().set({ analyzer: 'live' }))
    mockParams = { segment: 'all' }
    await show(['orderbook'])
    expect(screen.getByTestId('orderbook-screen')).toBeTruthy()
    expect(screen.getByTestId('orders-seg-all').props.accessibilityState?.selected).toBe(true)
    expect(rowIds()).toEqual(['T1', 'C1', 'A1'])
    // the tabs layout is not over it, so the badges are its own: LIVE once
    expect(screen.getAllByTestId('mode-badge')).toHaveLength(1)
    expect(text('mode-badge')).toBe('LIVE')
    expect(screen.queryByTestId('banner-broker')).toBeNull()
    await act(async () => useConnection.getState().set({ brokerSession: 'logged_out' }))
    expect(screen.getAllByTestId('banner-broker')).toHaveLength(1)
    expect(screen.getByTestId('badge-broker')).toBeTruthy()
  })

  // v3 board "Orders / Live dark": the header on the canvas over a hairline, the book on the
  // surface. The stack's header (title, back) and the badge strip under it share the canvas.
  test("the book's own screen wears the board's header: the stack's header and the badges on the canvas, the book on the surface", async () => {
    const look = orderBookLook('dark')
    await setup({ 'POST /api/v1/orderbook': BOOK })
    mockHeader.mockClear()
    await show(['orderbook'])
    expect(mockHeader).toHaveBeenLastCalledWith({
      headerStyle: { backgroundColor: look.canvas },
      headerTintColor: look.text,
      headerTitleStyle: { fontSize: 18, fontWeight: '600', color: look.text },
    })
    const style = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style)
    expect(style('orderbook-screen').backgroundColor).toBe(look.surface)
    const strip = style('orderbook-badges')
    expect([strip.backgroundColor, strip.borderBottomColor, strip.borderBottomWidth]).toEqual([
      look.canvas,
      look.line,
      1,
    ])
    expect(within(screen.getByTestId('orderbook-badges')).getByTestId('mode-badge')).toBeTruthy()
  })

  test("owner 2026-11-28: the broker banner goes by itself once the minute's check finds the broker logged in", async () => {
    await setup({ 'POST /api/v1/orderbook': BOOK })
    mockParams = { segment: 'all' }
    await show(['orderbook'])
    await act(async () => useConnection.getState().set({ brokerSession: 'logged_out' }))
    expect(screen.getAllByTestId('banner-broker')).toHaveLength(1)
    // funds answers (the broker was logged in on the web): the next minute's check sees it
    await pass(59_000)
    expect(screen.getAllByTestId('banner-broker')).toHaveLength(1)
    await pass(1_000)
    expect(useConnection.getState().brokerSession).toBe('active')
    expect(screen.queryByTestId('banner-broker')).toBeNull()
  })

  test('Trades lists the tradebook', async () => {
    await setup()
    await show(['orders'])
    expect(requests('tradebook')).toHaveLength(0)
    await press('orders-seg-trades')
    expect(requests('tradebook')).toHaveLength(1)
    const row = screen.getByTestId('trade-row-250408001086129')
    for (const part of ['NHPC', 'SELL', '83.74', 'MIS', '14:28:49']) {
      expect(row).toHaveTextContent(new RegExp(part))
    }
    expect(screen.getByTestId('trade-row-250408000989443')).toHaveTextContent(/RELIANCE/)
  })

  test('a derivative quantity shows in lots when the instrument is known', async () => {
    await setup({
      'POST /api/v1/orderbook': book([
        order({ orderid: 'F1', exchange: 'NFO', symbol: FUT, product: 'NRML', quantity: '130' }),
        order({ orderid: 'F2', exchange: 'NFO', symbol: 'NIFTY30DEC2624000CE', quantity: '130' }),
      ]),
    })
    await show(['orders'])
    expect(text('order-qty-F1')).toBe('2L (130)')
    // not in the cache: units, and no /symbol call for a row
    expect(text('order-qty-F2')).toBe('130')
    expect(requests('symbol')).toHaveLength(0)
  })

  test('the empty states', async () => {
    await setup({
      'POST /api/v1/orderbook': book([]),
      'POST /api/v1/tradebook': ok({ status: 'success', data: [] }),
    })
    await show(['orders'])
    expect(screen.getByText('No open orders')).toBeTruthy()
    // nothing to cancel: no Cancel all
    expect(screen.queryByTestId('orders-cancel-all')).toBeNull()
    await press('orders-seg-all')
    expect(screen.getByText('No orders today')).toBeTruthy()
    await press('orders-seg-trades')
    expect(screen.getByText('No trades today')).toBeTruthy()
  })

  test("an empty Open: an icon, one line on what shows here, and a next step to the day's orders", async () => {
    await setup({
      'POST /api/v1/orderbook': book([order({ orderid: 'C1', order_status: 'complete' })]),
    })
    await show(['orders'])
    const empty = screen.getByTestId('orders-empty')
    expect(within(empty).getByTestId('orders-empty-icon')).toBeTruthy()
    expect(empty).toHaveTextContent(/No open orders/)
    expect(empty).toHaveTextContent(/until they fill or are cancelled/)
    expect(text('orders-empty-action')).toBe("See today's orders")
    await press('orders-empty-action')
    expect(screen.getByTestId('orders-seg-all').props.accessibilityState?.selected).toBe(true)
    expect(rowIds()).toEqual(['C1'])
  })

  test('an empty day: the next step is the watchlist', async () => {
    await setup({ 'POST /api/v1/orderbook': book([]) })
    await show(['orders'])
    expect(text('orders-empty-action')).toBe('Go to Watchlist')
    await press('orders-empty-action')
    expect(mockRouter.push).toHaveBeenCalledWith('/')
  })

  test('Trades shows neither the order summary nor Cancel all', async () => {
    await setup()
    await show(['orders'])
    expect(screen.getByTestId('orders-stats')).toBeTruthy()
    expect(screen.getByTestId('orders-cancel-all')).toBeTruthy()
    await press('orders-seg-trades')
    expect(screen.queryByTestId('orders-stats')).toBeNull()
    expect(screen.queryByTestId('orders-cancel-all')).toBeNull()
  })

  test('Cancel all sits on Open only, where the open orders are', async () => {
    await setup()
    await show(['orders'])
    await press('orders-seg-all')
    expect(screen.getByTestId('orders-stats')).toBeTruthy()
    expect(screen.queryByTestId('orders-cancel-all')).toBeNull()
  })

  // v3 board "Orders / Live dark" (StatusPill, plate form): the status's colour is on its dot; the
  // word sits in the text colour on the raised plate (its 4.5:1 is pinned in OrderRow.look.test).
  test('each status in its own colour: complete green, rejected red, working grey, cancelled dim grey', async () => {
    const look = orderRowLook('dark')
    await setup({
      'POST /api/v1/orderbook': book([
        order({ orderid: 'O1' }),
        order({ orderid: 'C1', order_status: 'complete' }),
        order({ orderid: 'R1', order_status: 'rejected' }),
        order({ orderid: 'X1', order_status: 'cancelled' }),
      ]),
    })
    await show(['orders'])
    await press('orders-seg-all')
    const pill = (id: string) => {
      const box = StyleSheet.flatten(screen.getByTestId(`order-status-${id}`).props.style)
      const label = StyleSheet.flatten(screen.getByTestId(`order-status-${id}-label`).props.style)
      return [box.backgroundColor, label.color]
    }
    const dot = (id: string) =>
      StyleSheet.flatten(screen.getByTestId(`order-status-${id}-dot`).props.style).backgroundColor
    expect(dot('C1')).toBe(look.profit)
    expect(dot('R1')).toBe(look.loss)
    expect(dot('O1')).toBe(look.text2)
    expect(dot('X1')).toBe(look.text3)
    // still each its own colour
    expect(new Set(['C1', 'R1', 'O1', 'X1'].map(dot)).size).toBe(4)
    for (const id of ['C1', 'R1', 'O1', 'X1']) expect(pill(id)).toEqual([look.raised, look.text])
    expect(text('order-status-R1')).toBe('Rejected')
  })

  test('(RF 4) a row without an orderid is dropped and counted; a missing price shows --', async () => {
    await setup({
      'POST /api/v1/orderbook': book([
        order({ orderid: undefined }),
        order({ orderid: 'A2', price: undefined, timestamp: '2026-11-24 09:30:00' }),
      ]),
    })
    await show(['orders'])
    expect(text('books-dropped')).toBe('1 row could not be read')
    expect(rowIds()).toEqual(['A2'])
    expect(text('order-price-A2')).toBe('--')
    // a timestamp in another format still gives its time
    expect(text('order-time-A2')).toBe('09:30:00')
  })

  test('a book that cannot be read is an error with a retry', async () => {
    let up = false
    await setup({ 'POST /api/v1/orderbook': () => (up ? book([order()]) : 'throw') })
    await show(['orders'])
    // the read's own two retries
    await pass(10_000)
    expect(
      screen.getByText("Can't reach the server. Check your connection and try again."),
    ).toBeTruthy()
    up = true
    await fireEvent.press(screen.getByText('Try again'))
    await pass(10)
    expect(rowIds()).toEqual(['A1'])
  })
})

describe('row actions', () => {
  test('a trigger pending row in Open has Modify and Cancel; a complete row has neither', async () => {
    await setup({
      'POST /api/v1/orderbook': book([
        order({ orderid: 'T1', order_status: 'Trigger Pending', pricetype: 'SL-M' }),
        order({ orderid: 'C1', order_status: 'complete' }),
      ]),
    })
    await show(['orders'])
    expect(screen.queryByTestId('order-modify')).toBeNull()
    await press('order-row-T1')
    expect(screen.getByTestId('order-modify')).toBeTruthy()
    expect(screen.getByTestId('order-cancel')).toBeTruthy()
    expect(screen.getByTestId('order-depth')).toBeTruthy()
    expect(screen.getByTestId('order-chart')).toBeTruthy()

    await press('orders-seg-all')
    await press('order-row-C1')
    expect(screen.queryByTestId('order-modify')).toBeNull()
    expect(screen.queryByTestId('order-cancel')).toBeNull()
    await press('order-depth')
    expect(mockRouter.push).toHaveBeenLastCalledWith('/depth/NSE%3AYESBANK')
    await press('order-chart')
    expect(mockRouter.push).toHaveBeenLastCalledWith('/chart/NSE%3AYESBANK')
  })

  test("a tapped row shows its details: order id, filled of total and the average from the day's trades", async () => {
    await setup({
      'POST /api/v1/orderbook': book([
        order({
          orderid: '250408000989443',
          symbol: 'RELIANCE',
          order_status: 'complete',
          quantity: '1',
          price: 1186,
        }),
        order({ orderid: 'A1' }),
      ]),
    })
    await show(['orders'])
    await press('orders-seg-all')
    await press('order-row-250408000989443')
    await pass(1_000)
    expect(text('order-detail-id')).toBe('250408000989443')
    // the tradebook fixture's fill of that order
    expect(text('order-detail-filled')).toBe('1 / 1')
    expect(text('order-detail-avg')).toBe('1,180.10')
    await press('order-row-A1')
    await pass(1_000)
    expect(text('order-detail-id')).toBe('A1')
    expect(text('order-detail-filled')).toBe('0 / 1')
    expect(text('order-detail-avg')).toBe('--')
  })

  // v3 board "Orders / Live dark", expanded row: the details on the canvas ground inside a line,
  // Cancel the danger outline (loss line and label, no fill), every action a 48 dp target.
  test('the details and actions follow the board: canvas grid, Cancel in the loss outline', async () => {
    const look = orderActionsLook('dark')
    await setup()
    await show(['orders'])
    await press('order-row-A1')
    const flat = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style)
    expect(flat('order-details')).toMatchObject({
      backgroundColor: look.canvas,
      borderColor: look.line,
      borderWidth: 1,
    })
    expect(flat('order-detail-id')).toMatchObject({ color: look.text, fontSize: 14 })
    expect(flat('order-cancel')).toMatchObject({
      backgroundColor: 'transparent',
      borderColor: look.loss,
      borderWidth: 1,
      minHeight: 48,
    })
    expect(within(screen.getByTestId('order-cancel')).getByText('Cancel')).toHaveStyle({
      color: look.loss,
    })
    for (const id of ['order-modify', 'order-depth', 'order-chart'])
      expect(flat(id).minHeight).toBeGreaterThanOrEqual(48)
  })

  test('Modify opens the modify sheet for the row', async () => {
    await setup()
    await show(['orders'])
    await press('order-row-A1')
    await press('order-modify')
    expect(mockRouter.push).toHaveBeenCalledWith('/order/A1/modify')
  })
})

describe('cancel', () => {
  test('confirm "LIVE · Cancel this order?" with the row; it sends {orderid, strategy:"mobile"}', async () => {
    await setup({ 'POST /api/v1/cancelorder': ok({ status: 'success', orderid: 'A1' }) })
    await show(['orders'])
    await press('order-row-A1')

    answer = false
    await press('order-cancel')
    expect(asked).toEqual([
      {
        title: 'LIVE · Cancel this order?',
        body: 'BUY LIMIT 1 YESBANK @ 16.50 · MIS',
        ok: 'Cancel order',
        keep: 'Keep order',
      },
    ])
    expect(requests('cancelorder')).toHaveLength(0)

    answer = true
    await pass(200)
    await press('order-cancel')
    expect(requests('cancelorder')).toHaveLength(1)
    expect(bodyOf('cancelorder')).toEqual({ orderid: 'A1', strategy: 'mobile' })
    expect(text('toast')).toBe('Order cancelled')
  })

  test('in analyzer mode the confirm title starts with ANALYZE', async () => {
    const error = jest.spyOn(haptics, 'notifyError')
    await setup({
      'POST /api/v1/analyzer': analyzer('analyze'),
      'POST /api/v1/cancelorder': ok({ status: 'success', orderid: 'A1', mode: 'analyze' }),
    })
    await show(['orders'])
    await press('order-row-A1')
    await press('order-cancel')
    expect(asked[0]?.title).toMatch(/^ANALYZE/)
    expect(requests('cancelorder')).toHaveLength(1)
    // the sandbox answered, as the confirm said: no LIVE notice, and the sandbox mark (7.10)
    expect(text('toast')).toBe('Sandbox · Order cancelled')
    expect(screen.queryByTestId('live-surprise')).toBeNull()
    expect(error).not.toHaveBeenCalled()
  })

  test('confirmed as ANALYZE, cancelled LIVE: the danger notice and the error haptic; the next confirm reads the mode again', async () => {
    const warned = expectLiveSurprise('cancel')
    const error = jest.spyOn(haptics, 'notifyError')
    const success = jest.spyOn(haptics, 'notifySuccess')
    let mode: 'live' | 'analyze' = 'analyze'
    await setup({
      'POST /api/v1/analyzer': () => analyzer(mode),
      // no mode:'analyze': the broker took it (C4)
      'POST /api/v1/cancelorder': () => {
        mode = 'live'
        return ok({ status: 'success', orderid: 'A1' })
      },
    })
    await show(['orders'])
    await press('order-row-A1')
    await press('order-cancel')
    expect(asked[0]?.title).toMatch(/^ANALYZE/)
    expect(requests('cancelorder')).toHaveLength(1)
    expect(text('live-surprise')).toContain(
      'This cancellation was sent in LIVE mode. The server switched to LIVE after your review.',
    )
    expect(error).toHaveBeenCalledTimes(1)
    expect(warned).toHaveLength(1)
    expect(success).not.toHaveBeenCalled()
    await press('live-surprise-dismiss')
    expect(screen.queryByTestId('live-surprise')).toBeNull()

    // within 5 s of the ANALYZE reading, the next tap asks the server: it is LIVE now, so the
    // rows on screen were read in ANALYZE, and nothing is asked until the books are read again
    const reads = requests('analyzer').length
    const books = requests('orderbook').length
    answer = false
    await pass(200)
    await press('order-cancel')
    await pass(1_000)
    expect(Date.now() - T0).toBeLessThan(5_600)
    expect(requests('analyzer').length).toBe(reads + 1)
    expect(asked).toHaveLength(1)
    expect(text('write-outcome-text')).toBe('The server is now in LIVE mode. Nothing was sent.')
    expect(requests('orderbook').length).toBeGreaterThan(books)
    // the next tap, on the books as LIVE shows them, says LIVE
    await pass(1_000)
    await press('order-cancel')
    expect(asked[1]?.title).toMatch(/^LIVE/)
  })

  test('a 502: the order book is checked, and the row shows its new status', async () => {
    let cancelled = false
    await setup({
      'POST /api/v1/orderbook': () =>
        book([order({ order_status: cancelled ? 'cancelled' : 'open' })]),
      'POST /api/v1/cancelorder': () => {
        cancelled = true
        return BAD_GATEWAY
      },
    })
    await show(['orders'])
    await press('order-row-A1')
    await press('order-cancel')
    expect(text('toast')).toBe('Status unknown: checking order book')
    const before = requests('orderbook').length
    await pass(2_100)
    expect(requests('orderbook').length).toBeGreaterThan(before)
    expect(text('toast')).toBe('Order status: cancelled')
    expect(requests('cancelorder')).toHaveLength(1)
    // gone from Open; All shows its status
    expect(rowIds()).toEqual([])
    await press('orders-seg-all')
    expect(text('order-status-A1')).toBe('Cancelled')
  })

  test('a 502 and a book that lags past 2 s: the check reads again and still reports the change', async () => {
    let cancelledAt: number | null = null
    await setup({
      // the broker's book shows the cancel 3 s after it went
      'POST /api/v1/orderbook': () =>
        book([
          order({
            order_status:
              cancelledAt !== null && Date.now() - cancelledAt >= 3_000 ? 'cancelled' : 'open',
          }),
        ]),
      'POST /api/v1/cancelorder': () => {
        cancelledAt = Date.now()
        return BAD_GATEWAY
      },
    })
    await show(['orders'])
    await press('order-row-A1')
    await press('order-cancel')
    expect(text('toast')).toBe('Status unknown: checking order book')
    const before = requests('orderbook').length
    // the read at 2 s still shows it open: that is not the answer while the series runs
    await pass(2_100)
    expect(requests('orderbook').length).toBeGreaterThan(before)
    expect(screen.queryByText('Order status: open')).toBeNull()
    expect(text('order-pending')).toBe(ROW_OUT)
    // the next read, 5 s later, shows the cancel
    await pass(5_000)
    expect(text('toast')).toBe('Order status: cancelled')
    expect(requests('cancelorder')).toHaveLength(1)
    expect(screen.queryByTestId('order-pending')).toBeNull()
  })

  test('a Semi-Auto 403 shows the server reason and the Action Center link', async () => {
    await setup({
      'POST /api/v1/cancelorder': {
        status: 403,
        body: { status: 'error', message: CANCEL_SEMI_AUTO },
      },
    })
    await show(['orders'])
    await press('order-row-A1')
    await press('order-cancel')
    expect(screen.getByTestId('banner-semi-auto-blocked')).toHaveTextContent(CANCEL_SEMI_AUTO, {
      exact: false,
    })
    expect(useConnection.getState().semiAutoSeen).toBe(true)
    // the standing Semi-Auto note hides while it shows (ruling 21)
    expect(screen.queryByTestId('banner-semi-auto')).toBeNull()
    expect(screen.queryByTestId('open-action-center')).toBeNull()
    await press('blocked-open-action-center')
    expect(Linking.openURL).toHaveBeenCalledWith(`${ORIGIN}/action-center`)
  })

  test('once Semi-Auto has been seen, the standing banner shows', async () => {
    useConnection.getState().set({ semiAutoSeen: true })
    await setup()
    await show(['orders'])
    expect(screen.getByTestId('banner-semi-auto')).toHaveTextContent(
      /Orders need approval in the web Action Center/,
    )
  })
})

describe('from the chart', () => {
  test('a chart cancel asks the same confirm and sends mobile-chart; the tab keeps mobile', async () => {
    await setup({ 'POST /api/v1/cancelorder': ok({ status: 'success', orderid: 'A1' }) })
    await show(['orders', 'chart'])
    await press('chart-cancel')
    expect(asked.map((a) => [a.title, a.body])).toEqual([
      ['LIVE · Cancel this order?', 'BUY LIMIT 1 YESBANK @ 16.50 · MIS'],
    ])
    expect(bodyOf('cancelorder')).toEqual({ orderid: 'A1', strategy: 'mobile-chart' })

    await pass(200)
    await press('order-row-A1')
    await press('order-cancel')
    expect(bodyOf('cancelorder', 1)).toMatchObject({ strategy: 'mobile' })
  })
})

describe('cancel all', () => {
  const twoOpen = () =>
    book([
      order({ orderid: 'A1' }),
      order({ orderid: 'A2', symbol: 'ITC' }),
      order({ orderid: 'C1', order_status: 'complete' }),
    ])

  test('with 2 open orders the confirm names 2; the reply shows "Cancelled 2. Failed 0."', async () => {
    await setup({
      'POST /api/v1/orderbook': twoOpen(),
      'POST /api/v1/cancelallorder': ok({
        status: 'success',
        message: 'Canceled 2 orders. Failed to cancel 0 orders.',
        canceled_orders: ['A1', 'A2'],
        failed_cancellations: [],
      }),
    })
    await show(['orders'])
    expect(text('orders-cancel-all')).toBe('Cancel all (2)')
    await press('orders-cancel-all')
    expect(asked).toEqual([
      {
        title: 'LIVE · Cancel all 2 open orders?',
        body: 'This cancels every open order in the account, including ones placed by strategies or the web.',
        ok: 'Cancel all',
        keep: 'Keep orders',
      },
    ])
    expect(bodyOf('cancelallorder')).toEqual({ strategy: 'mobile' })
    expect(text('toast')).toBe('Cancelled 2. Failed 0.')
  })

  test('confirmed as ANALYZE, a cancel all reply without the sandbox tag shows the LIVE notice', async () => {
    const warned = expectLiveSurprise('cancelAll')
    const error = jest.spyOn(haptics, 'notifyError')
    await setup({
      'POST /api/v1/analyzer': analyzer('analyze'),
      'POST /api/v1/orderbook': twoOpen(),
      'POST /api/v1/cancelallorder': ok({
        status: 'success',
        message: 'Canceled 2 orders. Failed to cancel 0 orders.',
        canceled_orders: ['A1', 'A2'],
        failed_cancellations: [],
      }),
    })
    await show(['orders'])
    await press('orders-cancel-all')
    expect(asked[0]?.title).toMatch(/^ANALYZE/)
    expect(text('live-surprise')).toContain(
      'Cancel all was sent in LIVE mode. The server switched to LIVE after your review.',
    )
    expect(text('toast')).toBe('Cancelled 2. Failed 0.')
    expect(error).toHaveBeenCalledTimes(1)
    expect(warned).toHaveLength(1)
  })

  test('a 502 refetches the order book: "Status unknown. 2 orders still open."', async () => {
    await setup({
      'POST /api/v1/orderbook': twoOpen(),
      'POST /api/v1/cancelallorder': BAD_GATEWAY,
    })
    await show(['orders'])
    await press('orders-cancel-all')
    expect(text('toast')).toBe('Status unknown: checking order book')
    // the book lags a write: while it still shows them open, it is read again at 2, 7 and 17 s
    await pass(2_100)
    expect(screen.queryByText(/still open/)).toBeNull()
    await pass(15_000)
    expect(text('toast')).toBe('Status unknown. 2 orders still open.')
    expect(requests('cancelallorder')).toHaveLength(1)
  })

  test('a 502 and a book that lags past 2 s: the check reads until none is open', async () => {
    let sentAt: number | null = null
    await setup({
      'POST /api/v1/orderbook': () =>
        sentAt !== null && Date.now() - sentAt >= 3_000
          ? book([order({ orderid: 'A1', order_status: 'cancelled' })])
          : twoOpen(),
      'POST /api/v1/cancelallorder': () => {
        sentAt = Date.now()
        return BAD_GATEWAY
      },
    })
    await show(['orders'])
    await press('orders-cancel-all')
    await pass(2_100)
    expect(screen.queryByText(/still open/)).toBeNull()
    await pass(5_000)
    expect(text('toast')).toBe('Status unknown. 0 orders still open.')
    expect(requests('cancelallorder')).toHaveLength(1)
  })

  test('hidden with no open orders', async () => {
    await setup({ 'POST /api/v1/orderbook': book([order({ order_status: 'complete' })]) })
    await show(['orders'])
    expect(screen.queryByTestId('orders-cancel-all')).toBeNull()
  })

  test('a view-only phone: Cancel all, Modify and Cancel are disabled, each with the reason', async () => {
    await setup({}, { scopes: ['read:market', 'read:account'] })
    await show(['orders'])
    expect(disabled('orders-cancel-all')).toBe(true)
    expect(text('view-only-note')).toBe(VIEW_ONLY_REASON)
    await press('order-row-A1')
    expect(disabled('order-modify')).toBe(true)
    expect(disabled('order-cancel')).toBe(true)
    // a disabled Cancel in dark dims as a disabled Button does: a quarter outline, a muted label
    const off = orderActionsLook('dark')
    expect(StyleSheet.flatten(screen.getByTestId('order-cancel').props.style).borderColor).toBe(
      `${off.loss}40`,
    )
    expect(within(screen.getByTestId('order-cancel')).getByText('Cancel')).toHaveStyle({
      color: off.text3,
    })
    expect(screen.getAllByTestId('view-only-note')).toHaveLength(2)
    // reading stays open
    expect(disabled('order-depth')).toBe(false)
  })
})

describe('modify', () => {
  test("the body is the row's C3 fields with only the price changed; done toasts and closes", async () => {
    await setup({ 'POST /api/v1/modifyorder': ok({ status: 'success', orderid: 'A1' }) })
    await show(['orders'])
    await openModify('A1')
    // the row came from the cache
    expect(requests('orderbook')).toHaveLength(1)
    expect(text('modify-mode-badge')).toBe('LIVE')
    expect(screen.getByTestId('modify-price').props.value).toBe('16.5')
    await type('modify-price', '17')
    await press('modify-confirm')
    expect(requests('modifyorder')).toHaveLength(1)
    const sent = bodyOf('modifyorder')
    expect(sent).toEqual({
      orderid: 'A1',
      strategy: 'mobile',
      symbol: 'YESBANK',
      action: 'BUY',
      exchange: 'NSE',
      pricetype: 'LIMIT',
      product: 'MIS',
      quantity: 1,
      price: 17,
      trigger_price: 0,
      disclosed_quantity: 0,
    })
    // the twelfth, the apikey, is the server's gate's: the phone sends the token
    expect(Object.keys(sent)).toHaveLength(11)
    expect(text('toast')).toBe('Order modified')
    expect(mockRouter.back).toHaveBeenCalledTimes(1)
  })

  // The order ticket's board ("Order ticket / Live dark"), as the modify sheet takes it: the
  // order's side as the 4 dp rule and the head's word, the fields on the raised ground, the chosen
  // type lifted, Modify order in the side's colour at the Button's 48 dp.
  test('the sheet follows the order ticket board: side rule, v3 fields, confirm in the side colour', async () => {
    const look = modifySheetLook('dark')
    await setup()
    await show(['orders'])
    await openModify('A1')
    const flat = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style)
    expect(flat('modify-sheet')).toMatchObject({
      backgroundColor: look.sheet,
      borderTopLeftRadius: 12,
    })
    expect(flat('modify-head-rule')).toMatchObject({ backgroundColor: look.buy, height: 4 })
    expect(text('modify-head-side')).toBe('BUY')
    expect(flat('modify-head-side')).toMatchObject({ color: look.buy, fontSize: 18 })
    expect(screen.getByTestId('modify-price').props.accessibilityLabel).toBe('Price')
    expect(flat('modify-price')).toMatchObject({ color: look.text, fontSize: 14 })
    // the chosen type in the shared segmented look, unmistakable beside the bare ones
    const { chosen, other } = segmentedLook('dark')
    const word = (id: string, label: string) =>
      StyleSheet.flatten(within(screen.getByTestId(id)).getByText(label).props.style)
    expect(flat('modify-type-LIMIT')).toMatchObject({
      backgroundColor: chosen.fill,
      borderColor: chosen.edge,
      minHeight: 40,
    })
    expect(word('modify-type-LIMIT', 'LIMIT')).toMatchObject({
      color: chosen.text,
      fontWeight: '600',
    })
    expect(flat('modify-type-MARKET')).toMatchObject({
      backgroundColor: other.fill,
      borderColor: other.edge,
      minHeight: 40,
    })
    expect(word('modify-type-MARKET', 'MARKET')).toMatchObject({
      color: other.text,
      fontWeight: '500',
    })
    expect(flat('modify-ltp')).toMatchObject({ color: look.text2 })
    expect(disabled('modify-confirm')).toBe(false)
    expect(flat('modify-confirm')).toMatchObject({ backgroundColor: look.buy, minHeight: 48 })
  })

  // The route asks for the system's grabber (sheetGrabberVisible, src/app/(app)/_layout.tsx),
  // which only iOS draws: the sheet's own bar shows only on Android, so iOS never shows two.
  test.each([
    ['ios', false],
    ['android', true],
  ] as const)("%s: the sheet's own grabber only where the system draws none", async (os, own) => {
    jest.replaceProperty(Platform, 'OS', os)
    await setup()
    await show(['orders'])
    await openModify('A1')
    expect(screen.getByTestId('modify-head-rule')).toBeTruthy()
    // any grabber-sized bar, testID or not
    const bars = screen.container.queryAll((n) => {
      const s = StyleSheet.flatten(n.props.style) ?? {}
      return s.width === 36 && s.height === 4
    })
    expect(bars).toHaveLength(own ? 1 : 0)
    if (!own) {
      expect(screen.queryByTestId('modify-grabber')).toBeNull()
      return
    }
    expect(StyleSheet.flatten(screen.getByTestId('modify-grabber').props.style)).toMatchObject({
      width: 36,
      height: 4,
      backgroundColor: modifySheetLook('dark').lineStrong,
    })
  })

  test('a view-only phone (a modify link from the chart): Modify order is disabled, with the reason', async () => {
    await setup({}, { scopes: ['read:market', 'read:account'] })
    await show(['orders'])
    await openModify('A1', { alone: true })
    await type('modify-price', '17')
    expect(text('view-only-note')).toBe(VIEW_ONLY_REASON)
    expect(disabled('modify-confirm')).toBe(true)
    await press('modify-confirm')
    expect(requests('modifyorder')).toHaveLength(0)
  })

  test('the first LIVE modify asks the one-time notice: Cancel sends nothing and the sheet stays; "I understand" sends once', async () => {
    usePrefs.setState({ liveRiskAck: false })
    await setup({ 'POST /api/v1/modifyorder': ok({ status: 'success', orderid: 'A1' }) })
    await show(['orders'])
    await openModify('A1')
    await type('modify-price', '17')
    await press('modify-confirm')
    expect(screen.getByTestId('live-risk-notice')).toBeTruthy()
    expect(requests('modifyorder')).toHaveLength(0)
    await press('live-risk-cancel')
    expect(screen.queryByTestId('live-risk-notice')).toBeNull()
    expect(requests('modifyorder')).toHaveLength(0)
    expect(screen.getByTestId('modify-price').props.value).toBe('17')
    expect(mockRouter.back).not.toHaveBeenCalled()
    expect(usePrefs.getState().liveRiskAck).toBe(false)

    await pass(200)
    await press('modify-confirm')
    expect(screen.getByTestId('live-risk-notice')).toBeTruthy()
    await press('live-risk-ack')
    await pass(50)
    expect(requests('modifyorder')).toHaveLength(1)
    expect(bodyOf('modifyorder').price).toBe(17)
    expect(text('toast')).toBe('Order modified')
    expect(usePrefs.getState().liveRiskAck).toBe(true)
  })

  test('a modify preset fills the sheet and still needs the confirm; a chart one sends mobile-chart', async () => {
    await setup({ 'POST /api/v1/modifyorder': ok({ status: 'success', orderid: 'A1' }) })
    await show(['orders'])
    await openModify('A1', { preset: { price: '17.03', source: 'chart' } })
    // the price snaps to the tick (0.05) and shows; nothing has been sent
    expect(screen.getByTestId('modify-price').props.value).toBe('17.05')
    expect(text('modify-mode-badge')).toBe('LIVE')
    expect(requests('modifyorder')).toHaveLength(0)
    expect(disabled('modify-confirm')).toBe(false)
    await press('modify-confirm')
    expect(requests('modifyorder')).toHaveLength(1)
    expect(bodyOf('modifyorder')).toMatchObject({
      strategy: 'mobile-chart',
      price: 17.05,
      quantity: 1,
    })
  })

  test('a trigger preset fills an SL order, and its form rules still apply', async () => {
    await setup({
      'POST /api/v1/orderbook': book([
        order({
          pricetype: 'SL',
          price: 16.5,
          trigger_price: 16.4,
          order_status: 'trigger pending',
        }),
      ]),
      'POST /api/v1/modifyorder': ok({ status: 'success', orderid: 'A1' }),
    })
    await show(['orders'])
    await openModify('A1', { preset: { trigger_price: '16.2' } })
    expect(screen.getByTestId('modify-trigger').props.value).toBe('16.2')
    expect(screen.getByTestId('modify-price').props.value).toBe('16.5')
    expect(requests('modifyorder')).toHaveLength(0)
    await press('modify-confirm')
    // no source: the sheet's own write, as ever
    expect(bodyOf('modifyorder')).toMatchObject({ strategy: 'mobile', trigger_price: 16.2 })
  })

  test('a bad preset opens the incomplete message, not the sheet', async () => {
    await setup()
    await show(['orders'])
    await openModify('A1', { preset: { price: 'x' } })
    expect(screen.queryByTestId('modify-screen')).toBeNull()
    expect(screen.getByText('This link is incomplete.')).toBeTruthy()
  })

  test('a 400 keeps the sheet open with the message', async () => {
    await setup({
      'POST /api/v1/modifyorder': {
        status: 400,
        body: { status: 'error', message: 'Price is outside the circuit limits' },
      },
    })
    await show(['orders'])
    await openModify('A1')
    await type('modify-price', '17')
    await press('modify-confirm')
    expect(text('modify-error')).toBe('Price is outside the circuit limits')
    expect(screen.getByTestId('modify-confirm')).toBeTruthy()
    expect(mockRouter.back).not.toHaveBeenCalled()
  })

  test('a derivative takes lots; the mode reads ANALYZE in analyzer mode', async () => {
    await setup({
      'POST /api/v1/analyzer': analyzer('analyze'),
      'POST /api/v1/orderbook': book([
        order({
          orderid: 'F1',
          exchange: 'NFO',
          symbol: FUT,
          product: 'NRML',
          quantity: '130',
          price: 24100,
        }),
      ]),
      'POST /api/v1/modifyorder': ok({ status: 'success', orderid: 'F1', mode: 'analyze' }),
    })
    await show(['orders'])
    await openModify('F1')
    expect(text('modify-mode-badge')).toBe('ANALYZE')
    expect(screen.getByTestId('modify-qty').props.value).toBe('2')
    expect(text('modify-qty-units')).toBe('2 × 65 = 130')
    await type('modify-qty', '3')
    await press('modify-confirm')
    expect(bodyOf('modifyorder')).toMatchObject({ quantity: 195, price: 24100, product: 'NRML' })
  })

  test('shown as ANALYZE, modified LIVE: the sheet stays with the notice, and its badge reads the mode again', async () => {
    const warned = expectLiveSurprise('modify')
    const error = jest.spyOn(haptics, 'notifyError')
    const success = jest.spyOn(haptics, 'notifySuccess')
    let mode: 'live' | 'analyze' = 'analyze'
    await setup({
      'POST /api/v1/analyzer': () => analyzer(mode),
      'POST /api/v1/modifyorder': () => {
        mode = 'live'
        return ok({ status: 'success', orderid: 'A1' })
      },
    })
    await show(['orders'])
    await openModify('A1')
    expect(text('modify-mode-badge')).toBe('ANALYZE')
    await type('modify-price', '17')
    await press('modify-confirm')
    expect(requests('modifyorder')).toHaveLength(1)
    expect(text('live-surprise')).toContain(
      'This change was sent in LIVE mode. The server switched to LIVE after your review.',
    )
    expect(error).toHaveBeenCalledTimes(1)
    expect(warned).toHaveLength(1)
    expect(success).not.toHaveBeenCalled()
    // it does not close by itself: the user reads it first
    await pass(500)
    expect(mockRouter.back).not.toHaveBeenCalled()
    await pass(1_000)
    expect(text('modify-mode-badge')).toBe('LIVE')
    await press('modify-done')
    expect(mockRouter.back).toHaveBeenCalledTimes(1)
  })

  test('a LIMIT row whose price could not be read cannot be sent until a price is given', async () => {
    await setup({ 'POST /api/v1/orderbook': book([order({ price: undefined })]) })
    await show(['orders'])
    await openModify('A1')
    expect(screen.getByText('Enter a price above 0.')).toBeTruthy()
    expect(disabled('modify-confirm')).toBe(true)
    await type('modify-price', '16.55')
    expect(disabled('modify-confirm')).toBe(false)
  })

  test('the row is read once when the cache lacks it; still missing says so', async () => {
    await setup({ 'POST /api/v1/orderbook': book([order({ orderid: 'A1' })]) })
    await openModify('A1', { alone: true })
    expect(requests('orderbook')).toHaveLength(1)
    expect(screen.getByTestId('modify-confirm')).toBeTruthy()
    await cleanup()
    view = null

    await openModify('GONE', { alone: true })
    expect(requests('orderbook')).toHaveLength(2)
    expect(screen.getByText('This order is no longer open.')).toBeTruthy()
    expect(screen.queryByTestId('modify-confirm')).toBeNull()
  })

  test('a 502: the sheet checks the order book and shows the status, never sending again', async () => {
    let modified = false
    await setup({
      'POST /api/v1/orderbook': () => book([order({ price: modified ? 17 : 16.5 })]),
      'POST /api/v1/modifyorder': () => {
        modified = true
        return BAD_GATEWAY
      },
    })
    await show(['orders'])
    await openModify('A1')
    await type('modify-price', '17')
    await press('modify-confirm')
    expect(text('modify-check')).toBe('Status unknown: checking order book')
    await pass(2_100)
    // the order as the book shows it now, beside what was sent: the change took
    expect(text('modify-check')).toBe(
      'Order status: open · Now LIMIT 1 @ 17.00 · Sent LIMIT 1 @ 17.00',
    )
    expect(screen.queryByTestId('modify-confirm')).toBeNull()
    expect(requests('modifyorder')).toHaveLength(1)
    await press('modify-done')
    expect(mockRouter.back).toHaveBeenCalledTimes(1)
  })

  test('a 502 and a book that lags past 2 s: the check reads again, then shows the quantity and price now', async () => {
    let modifiedAt: number | null = null
    const shown = () => modifiedAt !== null && Date.now() - modifiedAt >= 3_000
    await setup({
      'POST /api/v1/orderbook': () => book([order(shown() ? { quantity: '2', price: 17 } : {})]),
      'POST /api/v1/modifyorder': () => {
        modifiedAt = Date.now()
        return BAD_GATEWAY
      },
    })
    await show(['orders'])
    await openModify('A1')
    await type('modify-qty', '2')
    await type('modify-price', '17')
    await press('modify-confirm')
    expect(bodyOf('modifyorder')).toMatchObject({ quantity: 2, price: 17 })
    // the read at 2 s still shows the order as it was: the check goes on
    await pass(2_100)
    expect(text('modify-check')).toBe('Status unknown: checking order book')
    await pass(5_000)
    expect(text('modify-check')).toBe(
      'Order status: open · Now LIMIT 2 @ 17.00 · Sent LIMIT 2 @ 17.00',
    )
    expect(requests('modifyorder')).toHaveLength(1)
  })

  test('a 502 whose change never shows: after the last read, the order as it is beside what was sent', async () => {
    await setup({ 'POST /api/v1/modifyorder': BAD_GATEWAY })
    await show(['orders'])
    await openModify('A1')
    await type('modify-price', '17')
    await press('modify-confirm')
    const before = requests('orderbook').length
    await pass(7_100)
    expect(text('modify-check')).toBe('Status unknown: checking order book')
    await pass(10_000)
    expect(text('modify-check')).toBe(
      'Order status: open · Now LIMIT 1 @ 16.50 · Sent LIMIT 1 @ 17.00',
    )
    // the check's three reads, and the books' own refresh after the send
    expect(requests('orderbook').length - before).toBeGreaterThanOrEqual(3)
    expect(requests('modifyorder')).toHaveLength(1)
  })

  test('a Semi-Auto 403 on modify shows the reason and the Action Center link', async () => {
    const text403 =
      'Modify order operation is not allowed in Semi-Auto mode. Please switch to Auto mode to modify orders.'
    await setup({
      'POST /api/v1/modifyorder': { status: 403, body: { status: 'error', message: text403 } },
    })
    await openModify('A1', { alone: true })
    await type('modify-price', '17')
    await press('modify-confirm')
    expect(screen.getByTestId('banner-semi-auto-blocked')).toHaveTextContent(text403, {
      exact: false,
    })
    expect(screen.getByTestId('blocked-open-action-center')).toBeTruthy()
    expect(screen.getByTestId('modify-confirm')).toBeTruthy()
  })
})

describe('a write on an order while it is out', () => {
  /** A route that answers `reply` when `release` is called. */
  const heldRoute = (reply: ScriptedReply) => {
    const held = { release: () => {} }
    const route: Route = () =>
      new Promise<ScriptedReply>((resolve) => {
        held.release = () => resolve(reply)
      })
    return { held, route }
  }
  const MODIFIED_OK = ok({ status: 'success', orderid: 'A1' })

  test("the sheet is held while the change is on its way: iOS refuses the dismissal, Android's back does nothing", async () => {
    const { held, route } = heldRoute(MODIFIED_OK)
    const back = jest.spyOn(BackHandler, 'addEventListener')
    await setup({ 'POST /api/v1/modifyorder': route })
    await show(['orders'])
    await openModify('A1')
    expect(mockPreventRemove).toHaveBeenLastCalledWith(false, expect.any(Function))
    expect(back).not.toHaveBeenCalled()

    await type('modify-price', '17')
    await press('modify-confirm')
    expect(requests('modifyorder')).toHaveLength(1)
    expect(mockPreventRemove).toHaveBeenLastCalledWith(true, expect.any(Function))
    // a dismissal the stack refused says why
    const refusedCb = mockPreventRemove.mock.calls.at(-1)?.[1] as () => void
    await act(async () => refusedCb())
    expect(text('toast')).toBe(MODIFY_HOLD)
    // the back button is consumed
    expect(back).toHaveBeenCalledWith('hardwareBackPress', expect.any(Function))
    const onBack = back.mock.calls.at(-1)?.[1] as () => boolean
    let consumed = false
    await act(async () => {
      consumed = onBack()
    })
    expect(consumed).toBe(true)
    expect(text('toast')).toBe(MODIFY_HOLD)
    const sub = back.mock.results.at(-1)?.value as { remove: () => void }
    const removed = jest.spyOn(sub, 'remove')

    // modified: the sheet goes back only once the hold is lifted (iOS would refuse it before)
    const holdAtBack: unknown[] = []
    mockRouter.back.mockImplementationOnce(() => {
      holdAtBack.push(mockPreventRemove.mock.calls.at(-1)?.[0])
    })
    await act(async () => held.release())
    await pass(10)
    expect(text('toast')).toBe('Order modified')
    expect(mockRouter.back).toHaveBeenCalledTimes(1)
    expect(holdAtBack).toEqual([false])
    expect(removed).toHaveBeenCalledTimes(1)
  })

  test('gone mid-send: the tab holds the row, a reopened sheet waits, then shows the outcome and the row afresh', async () => {
    const { held, route } = heldRoute(MODIFIED_OK)
    let modified = false
    await setup({
      'POST /api/v1/orderbook': () => book([order({ price: modified ? 17 : 16.5 })]),
      'POST /api/v1/modifyorder': route,
    })
    await show(['orders'])
    await openModify('A1')
    await type('modify-price', '17')
    await press('modify-confirm')
    expect(requests('modifyorder')).toHaveLength(1)
    // an Android sheet can be swiped away mid-send
    await show(['orders'])
    expect(text('toast')).toBe(MODIFY_STILL_SENDING)

    // the tab's Modify and Cancel on that order wait for the outcome
    await press('order-row-A1')
    expect(text('order-pending')).toBe(ROW_OUT)
    expect(disabled('order-modify')).toBe(true)
    expect(disabled('order-cancel')).toBe(true)

    // a sheet opened on it anyway (its own guard knows nothing of the first change) waits too
    await openModify('A1')
    expect(text('modify-wait')).toBe(ORDER_OUT)
    expect(screen.queryByTestId('modify-confirm')).toBeNull()

    const reads = requests('orderbook').length
    modified = true
    await act(async () => held.release())
    await pass(10)
    expect(text('toast')).toBe('Order modified')
    // on iOS that toast is beneath this sheet, so the sheet says it
    expect(text('modify-earlier')).toBe(earlierChange('Order modified'))
    expect(screen.queryByTestId('modify-wait')).toBeNull()
    // and its form is the order as it is now, read afresh: one from before would undo the change
    await pass(1_000)
    expect(requests('orderbook').length).toBeGreaterThan(reads)
    expect(screen.getByTestId('modify-price').props.value).toBe('17')
    expect(disabled('modify-confirm')).toBe(false)
    expect(requests('modifyorder')).toHaveLength(1)
    // the tab's actions on the order are back
    expect(screen.queryByTestId('order-pending')).toBeNull()
    expect(disabled('order-modify')).toBe(false)
  })

  test('a 502, then Done during the check: the tab and a reopened sheet wait for the check', async () => {
    let modified = false
    await setup({
      'POST /api/v1/orderbook': () => book([order({ price: modified ? 17 : 16.5 })]),
      'POST /api/v1/modifyorder': () => {
        modified = true
        return BAD_GATEWAY
      },
    })
    await show(['orders'])
    await openModify('A1')
    await type('modify-price', '17')
    await press('modify-confirm')
    expect(text('modify-check')).toBe('Status unknown: checking order book')
    // the check does not hold the sheet: Done is allowed, and the sheet goes
    expect(mockPreventRemove).toHaveBeenLastCalledWith(false, expect.any(Function))
    await press('modify-done')
    expect(mockRouter.back).toHaveBeenCalledTimes(1)
    await show(['orders'])

    await press('order-row-A1')
    expect(text('order-pending')).toBe(ROW_OUT)
    expect(disabled('order-modify')).toBe(true)
    await openModify('A1')
    expect(text('modify-wait')).toBe(ORDER_OUT)

    await pass(2_100)
    const line = 'Order status: open · Now LIMIT 1 @ 17.00 · Sent LIMIT 1 @ 17.00'
    expect(text('toast')).toBe(line)
    expect(text('modify-earlier')).toBe(earlierChange(line))
    await pass(1_000)
    expect(screen.getByTestId('modify-price').props.value).toBe('17')
    expect(disabled('modify-confirm')).toBe(false)
    expect(requests('modifyorder')).toHaveLength(1)
  })

  test('an outcome only the toast carried shows at the next sheet for that order, once', async () => {
    const { held, route } = heldRoute(MODIFIED_OK)
    await setup({
      'POST /api/v1/orderbook': book([order({ orderid: 'A1' }), order({ orderid: 'B1' })]),
      'POST /api/v1/modifyorder': route,
    })
    await show(['orders'])
    await openModify('A1')
    await type('modify-price', '17')
    await press('modify-confirm')
    await show(['orders'])
    // the outcome lands with no sheet open: a sheet presented then would hide its toast on iOS
    await act(async () => held.release())
    await pass(10)
    expect(text('toast')).toBe('Order modified')

    // another order's sheet does not show it
    await openModify('B1')
    expect(screen.queryByTestId('modify-earlier')).toBeNull()
    expect(screen.getByTestId('modify-confirm')).toBeTruthy()
    await show(['orders'])

    await openModify('A1')
    expect(text('modify-earlier')).toBe(earlierChange('Order modified'))
    expect(screen.getByTestId('modify-confirm')).toBeTruthy()
    await show(['orders'])
    // the next sheet for it does not show it again
    await openModify('A1')
    expect(screen.queryByTestId('modify-earlier')).toBeNull()
  })

  test("the tab's cancel holds its order: a modify sheet for it waits, then finds the order gone", async () => {
    const { held, route } = heldRoute(ok({ status: 'success', orderid: 'A1' }))
    let cancelled = false
    await setup({
      'POST /api/v1/orderbook': () =>
        book([order({ order_status: cancelled ? 'cancelled' : 'open' })]),
      'POST /api/v1/cancelorder': route,
    })
    await show(['orders'])
    await press('order-row-A1')
    await press('order-cancel')
    await pass(1_000)
    expect(requests('cancelorder')).toHaveLength(1)
    expect(text('order-pending')).toBe(ROW_OUT)

    await openModify('A1')
    expect(text('modify-wait')).toBe(ORDER_OUT)
    cancelled = true
    await act(async () => held.release())
    await pass(1_000)
    expect(text('toast')).toBe('Order cancelled')
    expect(screen.getByText('This order is no longer open.')).toBeTruthy()
    expect(screen.queryByTestId('modify-confirm')).toBeNull()
    expect(requests('modifyorder')).toHaveLength(0)
  })
})

describe('logged out', () => {
  test('the banner shows, the rows are dimmed, StaleNote shows, and no orderbook call in 60 s', async () => {
    let loggedIn = true
    await setup({
      // the broker logs out: funds says 403 while search still takes the key (S3)
      'POST /api/v1/funds': () =>
        loggedIn
          ? ok(funds)
          : { status: 403, body: { status: 'error', message: 'Invalid openalgo apikey' } },
      'POST /api/v1/search': ok({ status: 'success', data: [] }),
    })
    await show(['orders'])
    expect(requests('orderbook')).toHaveLength(1)
    loggedIn = false
    await act(async () => useConnection.getState().set({ brokerSession: 'logged_out' }))
    await pass(10)
    // one banner: the tabs layout's (ruling 9)
    expect(screen.getAllByTestId('banner-broker')).toHaveLength(1)
    expect(screen.getByTestId('broker-banner-login')).toBeTruthy()
    expect(screen.getByTestId('orders-list')).toHaveStyle({ opacity: 0.5 })
    expect(text('stale-note')).toBe('Last updated 09:30:00')
    expect(rowIds()).toEqual(['A1'])
    expect(disabled('orders-cancel-all')).toBe(true)
    await press('order-row-A1')
    expect(disabled('order-cancel')).toBe(true)
    expect(disabled('order-modify')).toBe(true)
    const checks = requests('funds').length
    await pass(60_000)
    expect(requests('orderbook')).toHaveLength(1)
    // the minute's broker check (owner, 2026-11-28) found it still logged out
    expect(requests('funds')).toHaveLength(checks + 1)
    expect(screen.getAllByTestId('banner-broker')).toHaveLength(1)
  })

  test('a refetch that fails keeps the rows, dimmed, with StaleNote', async () => {
    let up = true
    await setup({ 'POST /api/v1/orderbook': () => (up ? book([order()]) : 'throw') })
    await show(['orders'])
    expect(screen.queryByTestId('stale-note')).toBeNull()
    up = false
    await act(async () => services?.books.poke())
    // the debounce, then the read and its two retries
    await pass(10_000)
    expect(rowIds()).toEqual(['A1'])
    expect(screen.getByTestId('stale-note')).toBeTruthy()
    expect(screen.getByTestId('orders-list')).toHaveStyle({ opacity: 0.5 })
  })
})

describe('order events', () => {
  test('a bus order_update refetches the orderbook once, after 500 ms', async () => {
    await setup()
    await show(['orders'])
    expect(requests('orderbook')).toHaveLength(1)
    await act(async () =>
      services?.orderEvents.emit({
        t: 'order_update',
        user_id: 'u1',
        mode: 'live',
        broker: 'zerodha',
        orderid: 'A1',
        symbol: 'YESBANK',
        exchange: 'NSE',
        action: 'BUY',
        quantity: 1,
        price: 16.5,
        trigger_price: 0,
        pricetype: 'LIMIT',
        product: 'MIS',
        order_status: 'complete',
        filled_quantity: 1,
        pending_quantity: 0,
        average_price: 16.5,
        rejection_reason: '',
      }),
    )
    await pass(480)
    expect(requests('orderbook')).toHaveLength(1)
    await pass(30)
    expect(requests('orderbook')).toHaveLength(2)
    await pass(1_000)
    expect(requests('orderbook')).toHaveLength(2)
  })
})

describe('the GTT segment', () => {
  /** A G4 row as the sandbox lists it: SELL 1 RELIANCE, trigger 1500 → LIMIT 1499. */
  const GTT_ROW = {
    trigger_id: '1001',
    trigger_type: 'single',
    status: 'active',
    symbol: 'RELIANCE',
    exchange: 'NSE',
    trigger_prices: [1500],
    last_price: 1800,
    legs: [{ action: 'SELL', quantity: 1, price: 1499, pricetype: 'LIMIT', product: 'CNC' }],
    created_at: '2026-11-24T04:00:00.000Z',
    updated_at: '2026-11-24T04:00:00.000Z',
    expires_at: '2027-11-24T04:00:00.000Z',
  }
  const gtt = (o: Record<string, unknown> = {}) => ({ ...GTT_ROW, ...o })
  /** An OCO in Kite's shape: the stop-loss SELL 1419 at 1420, the target SELL 1521 at 1520. */
  const OCO = gtt({
    trigger_id: '1002',
    trigger_type: 'two-leg',
    trigger_prices: [1420, 1520],
    legs: [
      { action: 'SELL', quantity: 1, price: 1419, pricetype: 'LIMIT', product: 'CNC' },
      { action: 'SELL', quantity: 1, price: 1521, pricetype: 'LIMIT', product: 'CNC' },
    ],
  })
  /** The book; the sandbox tags the envelope with `mode` (G3). */
  const gttBook = (rows: unknown[], mode: 'live' | 'analyze' = 'analyze') =>
    ok({ status: 'success', data: rows, ...(mode === 'analyze' ? { mode } : {}) })
  const CANCELLED = ok({ status: 'success', trigger_id: '1001', mode: 'analyze' })
  const NOT_ACTIVE = "No active GTT with trigger_id '1001'"
  const SUMMARY = 'GTT · SELL 1 RELIANCE · trigger 1,500.00 → LIMIT 1,499.00 · CNC'

  /**
   * A server that serves GTT for zerodha in `mode`, as an earlier GTT reply showed, with the
   * header badge on that mode; the book holds `GTT_ROW` unless `routes` say otherwise.
   */
  async function setupGtt(
    mode: 'live' | 'analyze',
    routes: Record<string, Route> = {},
    o: { unknown?: string[]; scopes?: readonly DeviceScope[] } = {},
  ) {
    const s = await setup(
      {
        'POST /api/v1/analyzer': analyzer(mode),
        'POST /api/v1/gttorderbook': gttBook([GTT_ROW], mode),
        ...routes,
      },
      { features: { [`gtt:zerodha:${mode}`]: true }, unknown: o.unknown, scopes: o.scopes },
    )
    useConnection.getState().set({ analyzer: mode })
    return s
  }

  /** The Orders tab on its GTT segment, with the book read. */
  async function openGtt() {
    await show(['orders'])
    await press('orders-seg-gtt')
    // the read waits its turn in the read lane's bucket
    await pass(1_000)
  }

  const gttRowIds = () =>
    screen.queryAllByTestId(/^gtt-row-/).map((n) => String(n.props.testID).slice('gtt-row-'.length))

  test('served here: the segment lists the GTT book, each row with its status, triggers and legs', async () => {
    await setupGtt('analyze', {
      'POST /api/v1/gttorderbook': gttBook([GTT_ROW, OCO]),
    })
    await show(['orders'])
    expect(text('orders-seg-gtt')).toBe('GTT')
    await press('orders-seg-gtt')
    await pass(1_000)
    expect(screen.getByTestId('orders-seg-gtt').props.accessibilityState?.selected).toBe(true)
    expect(gttRowIds()).toEqual(['1001', '1002'])
    expect(text('gtt-status-1001')).toBe('active')

    const single = screen.getByTestId('gtt-row-1001')
    for (const part of [
      'RELIANCE',
      'NSE',
      'Single',
      'Trigger 1,500.00',
      'SELL 1 @ 1,499.00 LIMIT · CNC',
    ]) {
      expect(single).toHaveTextContent(part, { exact: false })
    }
    const oco = screen.getByTestId('gtt-row-1002')
    for (const part of [
      'OCO',
      'Trigger 1,420.00 / 1,520.00',
      'SELL 1 @ 1,419.00 LIMIT · CNC',
      'SELL 1 @ 1,521.00 LIMIT · CNC',
    ]) {
      expect(oco).toHaveTextContent(part, { exact: false })
    }
    // the live price, once the feed or the poll gives one
    expect(text('gtt-ltp-1001')).toBe('--')
    await act(async () => services?.store.put('NSE:RELIANCE', { ltp: 1800 }, 'poll'))
    await pass(20)
    expect(text('gtt-ltp-1001')).toBe('1,800.00')

    // the order book's header is not the GTT book's: no statistics, and Cancel all cancels no GTT
    expect(screen.queryByTestId('orders-stats')).toBeNull()
    expect(screen.queryByTestId('orders-cancel-all')).toBeNull()
    await press('orders-seg-open')
    expect(screen.getByTestId('orders-cancel-all')).toBeTruthy()
  })

  test('opening the segment reads the GTT book once, and 60 s add no read', async () => {
    await setupGtt('analyze')
    await show(['orders'])
    // support was known: no detection read either
    expect(requests('gttorderbook')).toHaveLength(0)
    await press('orders-seg-gtt')
    await pass(1_000)
    expect(requests('gttorderbook')).toHaveLength(1)
    await pass(60_000)
    expect(requests('gttorderbook')).toHaveLength(1)
  })

  test('not served for the broker in this mode: no segment, and a link to it opens Open', async () => {
    await setup({}, { features: { 'gtt:zerodha:live': false } })
    useConnection.getState().set({ analyzer: 'live' })
    mockParams = { segment: 'gtt' }
    await show(['orders'])
    expect(screen.queryByTestId('orders-seg-gtt')).toBeNull()
    expect(screen.getByTestId('orders-seg-open').props.accessibilityState?.selected).toBe(true)
    expect(rowIds()).toEqual(['A1'])
    expect(requests('gttorderbook')).toHaveLength(0)
  })

  test("served here, a link to the segment opens it (the GTT ticket's View in GTT list)", async () => {
    await setupGtt('analyze')
    mockParams = { segment: 'gtt' }
    await show(['orders'])
    await pass(1_000)
    expect(screen.getByTestId('orders-seg-gtt').props.accessibilityState?.selected).toBe(true)
    expect(gttRowIds()).toEqual(['1001'])
  })

  test('the empty book, rows it could not read, and a book that cannot be read', async () => {
    let up = true
    await setupGtt('analyze', {
      'POST /api/v1/gttorderbook': () => (up ? gttBook([gtt({ trigger_id: undefined })]) : 'throw'),
    })
    await openGtt()
    expect(screen.getByTestId('gtt-empty')).toHaveTextContent(/No GTTs/)
    expect(text('books-dropped')).toBe('1 row could not be read')
    await cleanup()
    if (services) disposeServices(services)
    view = null

    up = false
    await setupGtt('analyze', {
      'POST /api/v1/gttorderbook': () => (up ? gttBook([GTT_ROW]) : 'throw'),
    })
    await openGtt()
    // the read's own two retries
    await pass(10_000)
    expect(
      screen.getByText("Can't reach the server. Check your connection and try again."),
    ).toBeTruthy()
    up = true
    await fireEvent.press(screen.getByText('Try again'))
    await pass(1_000)
    expect(gttRowIds()).toEqual(['1001'])
  })

  test('an empty GTT book explains what a GTT is and offers Create GTT, which starts at search', async () => {
    await setupGtt('analyze', { 'POST /api/v1/gttorderbook': gttBook([], 'analyze') })
    await openGtt()
    const empty = screen.getByTestId('gtt-empty')
    expect(within(empty).getByTestId('gtt-empty-icon')).toBeTruthy()
    expect(empty).toHaveTextContent(/No GTTs/)
    expect(empty).toHaveTextContent(/places your order when the price reaches the trigger/)
    expect(text('gtt-empty-hint')).toBe('Pick the instrument, then Create GTT in its sheet.')
    await press('gtt-empty-create')
    expect(mockRouter.push).toHaveBeenCalledWith('/search')
  })

  test('a view-only phone: Create GTT, Modify and Cancel are disabled, with the reason', async () => {
    await setupGtt(
      'analyze',
      { 'POST /api/v1/gttorderbook': gttBook([], 'analyze') },
      {
        scopes: ['read:market', 'read:account'],
      },
    )
    await openGtt()
    expect(disabled('gtt-empty-create')).toBe(true)
    expect(text('view-only-note')).toBe(VIEW_ONLY_REASON)
    await cleanup()
    if (services) disposeServices(services)
    view = null

    await setupGtt('analyze', {}, { scopes: ['read:market', 'read:account'] })
    await openGtt()
    await press('gtt-row-1001')
    expect(disabled('gtt-modify')).toBe(true)
    expect(disabled('gtt-cancel')).toBe(true)
    expect(text('view-only-note')).toBe(VIEW_ONLY_REASON)
  })

  test('a known derivative shows its lots and tick; an unknown contract takes no live price', async () => {
    await setupGtt(
      'analyze',
      {
        'POST /api/v1/gttorderbook': gttBook([
          gtt({
            trigger_id: '1002',
            exchange: 'NFO',
            symbol: FUT,
            trigger_prices: [24000.3],
            legs: [
              { action: 'BUY', quantity: 130, price: 24010, pricetype: 'LIMIT', product: 'NRML' },
            ],
          }),
          gtt({ trigger_id: '1003', exchange: 'NFO', symbol: 'NIFTY25NOV25FUT' }),
        ]),
      },
      { unknown: ['NFO:NIFTY25NOV25FUT'] },
    )
    await openGtt()
    const fut = screen.getByTestId('gtt-row-1002')
    expect(fut).toHaveTextContent('Trigger 24,000.30', { exact: false })
    expect(fut).toHaveTextContent('BUY 2L (130) @ 24,010.00 LIMIT · NRML', { exact: false })
    expect(screen.getByTestId('gtt-ltp-1002')).toBeTruthy()
    // expired or unknown: no feed slot and no quote call for it (ruling 8)
    expect(screen.queryByTestId('gtt-ltp-1003')).toBeNull()
    await pass(10_000)
    const asked = requests('multiquotes').flatMap(
      (r) => (r.body as { symbols: { symbol: string }[] }).symbols,
    )
    expect(asked.map((x) => x.symbol)).toContain(FUT)
    expect(asked.map((x) => x.symbol)).not.toContain('NIFTY25NOV25FUT')
  })

  test('a pull reads the GTT book again', async () => {
    await setupGtt('analyze')
    await openGtt()
    expect(requests('gttorderbook')).toHaveLength(1)
    // the list's scroll view takes the pull (its RefreshControl)
    const [scroll] = screen
      .getByTestId('gtt-list')
      .queryAll((n) => typeof n.props.onRefresh === 'function')
    if (!scroll) throw new Error('no pull to refresh')
    await fireEvent(scroll, 'refresh')
    await pass(1_000)
    expect(requests('gttorderbook')).toHaveLength(2)
  })

  test('an active row offers Modify and Cancel; disabled only Cancel; triggered neither, and the dead rows dim', async () => {
    await setupGtt('analyze', {
      'POST /api/v1/gttorderbook': gttBook([
        GTT_ROW,
        gtt({ trigger_id: '1002', status: 'disabled' }),
        gtt({ trigger_id: '1003', status: 'triggered' }),
        gtt({ trigger_id: '1004', status: 'cancelled' }),
      ]),
    })
    await openGtt()
    expect(screen.queryByTestId('gtt-modify')).toBeNull()
    await press('gtt-row-1001')
    expect(screen.getByTestId('gtt-cancel')).toBeTruthy()
    await press('gtt-modify')
    expect(mockRouter.push).toHaveBeenCalledWith('/gtt/1001/modify')

    await press('gtt-row-1002')
    expect(screen.queryByTestId('gtt-modify')).toBeNull()
    expect(screen.getByTestId('gtt-cancel')).toBeTruthy()

    await press('gtt-row-1003')
    expect(text('gtt-status-1003')).toBe('triggered')
    expect(screen.queryByTestId('gtt-modify')).toBeNull()
    expect(screen.queryByTestId('gtt-cancel')).toBeNull()
    // only an active GTT takes a live price
    expect(screen.queryByTestId('gtt-ltp-1003')).toBeNull()
    expect(screen.getByTestId('gtt-ltp-1001')).toBeTruthy()

    expect(screen.getByTestId('gtt-row-1004')).toHaveStyle({ opacity: 0.6 })
    expect(screen.getByTestId('gtt-row-1003')).not.toHaveStyle({ opacity: 0.6 })
    expect(screen.getByTestId('gtt-row-1001')).not.toHaveStyle({ opacity: 0.6 })
  })

  test('cancel: "ANALYZE · Cancel this GTT?" with the GTT, one cancelgttorder, then "Sandbox · GTT cancelled"', async () => {
    let cancelled = false
    await setupGtt('analyze', {
      'POST /api/v1/gttorderbook': () =>
        gttBook([gtt({ status: cancelled ? 'cancelled' : 'active' })]),
      'POST /api/v1/cancelgttorder': () => {
        cancelled = true
        return CANCELLED
      },
    })
    await openGtt()
    await press('gtt-row-1001')

    answer = false
    await press('gtt-cancel')
    expect(asked).toEqual([
      { title: 'ANALYZE · Cancel this GTT?', body: SUMMARY, ok: 'Cancel GTT', keep: 'Keep GTT' },
    ])
    expect(requests('cancelgttorder')).toHaveLength(0)

    answer = true
    await pass(200)
    await press('gtt-cancel')
    expect(requests('cancelgttorder')).toHaveLength(1)
    expect(bodyOf('cancelgttorder')).toEqual({
      strategy: 'mobile',
      trigger_id: '1001',
    })
    expect(text('write-outcome-text')).toBe('Sandbox · GTT cancelled')
    expect(text('toast')).toBe('Sandbox · GTT cancelled')
    // the write's poke reads the GTT book again: the row shows the cancel
    await pass(1_500)
    expect(text('gtt-status-1001')).toBe('cancelled')
    expect(screen.getByTestId('gtt-row-1001')).toHaveStyle({ opacity: 0.6 })
  })

  test("the cancel confirm names the GTT's own product, as its row does, never its segment's", async () => {
    await setupGtt('analyze', {
      'POST /api/v1/gttorderbook': gttBook([
        gtt({ legs: [{ ...GTT_ROW.legs[0], product: 'NRML' }] }),
      ]),
    })
    await openGtt()
    await press('gtt-row-1001')
    answer = false
    await press('gtt-cancel')
    expect(asked[0]?.body).toBe('GTT · SELL 1 RELIANCE · trigger 1,500.00 → LIMIT 1,499.00 · NRML')
    expect(requests('cancelgttorder')).toHaveLength(0)
  })

  test.each([
    [
      'cancelled',
      () => gttBook([gtt({ status: 'cancelled' })]),
      'The GTT book shows it cancelled.',
    ],
    ['deleted', () => gttBook([gtt({ status: 'deleted' })]), 'The GTT book shows it deleted.'],
    ['gone', () => gttBook([]), 'The GTT is no longer in the book.'],
    [
      'still active',
      () => gttBook([GTT_ROW]),
      'The GTT book still shows it active. Check it before trying again.',
    ],
    [
      'not readable',
      (): ScriptedReply | 'throw' => 'throw',
      "Couldn't check the GTT book. Check it before trying again.",
    ],
  ])(
    'MaybePlaced, then the book shows it %s: CHECKING, then its line, and nothing sent again',
    async (_, after, line) => {
      let sent = false
      await setupGtt('analyze', {
        'POST /api/v1/gttorderbook': () => (sent ? after() : gttBook([GTT_ROW])),
        'POST /api/v1/cancelgttorder': () => {
          sent = true
          return BAD_GATEWAY
        },
      })
      await openGtt()
      await press('gtt-row-1001')
      await press('gtt-cancel')
      expect(text('write-outcome-text')).toBe(CHECKING)
      // no reply: the check reads on past the broker's timeout (127 s)
      await pass(130_000)
      expect(text('write-outcome-text')).toBe(line)
      expect(requests('cancelgttorder')).toHaveLength(1)
    },
  )

  test('no reply: the check reads on past the broker timeout, never answering early', async () => {
    let sent = false
    await setupGtt('analyze', {
      'POST /api/v1/gttorderbook': gttBook([GTT_ROW]),
      'POST /api/v1/cancelgttorder': () => {
        sent = true
        return BAD_GATEWAY
      },
    })
    await openGtt()
    await press('gtt-row-1001')
    await press('gtt-cancel')
    expect(sent).toBe(true)
    // the short series (2, 5 and 10 s) would have answered by now
    await pass(20_000)
    expect(text('write-outcome-text')).toBe(CHECKING)
    await pass(110_000)
    expect(text('write-outcome-text')).toBe(
      'The GTT book still shows it active. Check it before trying again.',
    )
  })

  test('a success without a trigger id is checked too, on the short series', async () => {
    await setupGtt('analyze', {
      'POST /api/v1/gttorderbook': gttBook([GTT_ROW]),
      'POST /api/v1/cancelgttorder': ok({ status: 'success', mode: 'analyze' }),
    })
    await openGtt()
    await press('gtt-row-1001')
    await press('gtt-cancel')
    expect(text('write-outcome-text')).toBe(CHECKING)
    await pass(17_100)
    expect(text('write-outcome-text')).toBe(
      'The GTT book still shows it active. Check it before trying again.',
    )
    expect(requests('cancelgttorder')).toHaveLength(1)
  })

  test('the check stops at the first read that settles it', async () => {
    let sent = false
    await setupGtt('analyze', {
      'POST /api/v1/gttorderbook': () => gttBook([gtt({ status: sent ? 'deleted' : 'active' })]),
      'POST /api/v1/cancelgttorder': () => {
        sent = true
        return BAD_GATEWAY
      },
    })
    await openGtt()
    await press('gtt-row-1001')
    await press('gtt-cancel')
    await pass(2_100)
    expect(text('write-outcome-text')).toBe('The GTT book shows it deleted.')
    expect(text('toast')).toBe('The GTT book shows it deleted.')
  })

  describe('order safety', () => {
    test('a double tap sends one cancel', async () => {
      await setupGtt('analyze', { 'POST /api/v1/cancelgttorder': CANCELLED })
      await openGtt()
      await press('gtt-row-1001')
      await fireEvent.press(screen.getByTestId('gtt-cancel'))
      await fireEvent.press(screen.getByTestId('gtt-cancel'))
      await pass(500)
      expect(asked).toHaveLength(1)
      expect(requests('cancelgttorder')).toHaveLength(1)
    })

    test('the mode flips between the confirm and the send: nothing is sent', async () => {
      let mode: 'live' | 'analyze' = 'analyze'
      await setupGtt('analyze', {
        'POST /api/v1/analyzer': () => analyzer(mode),
        'POST /api/v1/cancelgttorder': CANCELLED,
      })
      await openGtt()
      await press('gtt-row-1001')
      // the confirm stays up while the server goes LIVE, until its reading is over 5 s old
      let yes: AlertButton['onPress']
      jest.spyOn(Alert, 'alert').mockImplementation((title, _body, buttons?: AlertButton[]) => {
        asked.push({ title: String(title) })
        yes = buttons?.find((b) => b.style !== 'cancel')?.onPress
      })
      await press('gtt-cancel')
      expect(asked).toEqual([{ title: 'ANALYZE · Cancel this GTT?' }])
      mode = 'live'
      await pass(6_000)
      await act(async () => yes?.())
      await pass(500)
      expect(requests('cancelgttorder')).toHaveLength(0)
      expect(text('write-outcome-text')).toBe('The server is now in LIVE mode. Nothing was sent.')
    })

    test('confirmed as ANALYZE, answered without the sandbox tag: the danger notice, never a success', async () => {
      const warned = expectLiveSurprise('gttCancel')
      const error = jest.spyOn(haptics, 'notifyError')
      await setupGtt('analyze', {
        'POST /api/v1/cancelgttorder': ok({ status: 'success', trigger_id: '1001' }),
      })
      await openGtt()
      await press('gtt-row-1001')
      await press('gtt-cancel')
      expect(asked[0]?.title).toBe('ANALYZE · Cancel this GTT?')
      expect(requests('cancelgttorder')).toHaveLength(1)
      expect(text('live-surprise')).toContain(liveSurpriseText('gttCancel'))
      expect(text('write-outcome-text')).toBe('GTT cancelled')
      expect(error).toHaveBeenCalledTimes(1)
      expect(warned).toHaveLength(1)
    })

    test('owner 2026-11-28: a LIVE GTT cancel asks no biometrics, with biometrics enrolled, and goes once', async () => {
      auth.getEnrolledLevelAsync.mockResolvedValue(3)
      auth.authenticateAsync.mockResolvedValue({ success: false, error: 'lockout' })
      await setupGtt('live', { 'POST /api/v1/cancelgttorder': CANCELLED })
      await openGtt()
      await press('gtt-row-1001')
      await press('gtt-cancel')
      expect(asked[0]?.title).toBe('LIVE · Cancel this GTT?')
      expect(auth.authenticateAsync).not.toHaveBeenCalled()
      expect(requests('cancelgttorder')).toHaveLength(1)
      expect(text('toast')).not.toBe(CONFIRM_FAILED)
    })
  })

  test('a cancel answered "No active GTT" (it fired after the list was read): its text, the book read again, the segment kept', async () => {
    await setupGtt('analyze', {
      'POST /api/v1/cancelgttorder': {
        status: 404,
        body: { status: 'error', message: NOT_ACTIVE, mode: 'analyze' },
      },
    })
    await openGtt()
    await press('gtt-row-1001')
    const reads = requests('gttorderbook').length
    await press('gtt-cancel')
    await pass(100)
    expect(text('write-outcome-text')).toBe(NOT_ACTIVE)
    // read again at once, before the write's own poke (500 ms)
    expect(requests('gttorderbook')).toHaveLength(reads + 1)
    expect(requests('cancelgttorder')).toHaveLength(1)
    // not a missing route: GTT is still served here
    expect(screen.getByTestId('orders-seg-gtt').props.accessibilityState?.selected).toBe(true)
  })

  test('Semi-Auto in LIVE refuses the cancel: the server reason and the Action Center link', async () => {
    const REFUSAL = 'Cancel GTT order is not allowed in Semi-Auto mode. Switch to Auto mode.'
    await setupGtt('live', {
      'POST /api/v1/cancelgttorder': { status: 403, body: { status: 'error', message: REFUSAL } },
    })
    await openGtt()
    await press('gtt-row-1001')
    await press('gtt-cancel')
    expect(text('banner-semi-auto-blocked')).toContain(REFUSAL)
    expect(screen.queryByTestId('banner-semi-auto')).toBeNull()
    await press('blocked-open-action-center')
    expect(Linking.openURL).toHaveBeenCalledWith(`${ORIGIN}/action-center`)
    await pass(30_000)
    expect(requests('cancelgttorder')).toHaveLength(1)
  })

  test('blocked: the rows stay, dimmed, and Modify and Cancel are disabled', async () => {
    await setupGtt('analyze')
    await openGtt()
    await act(async () => useConnection.getState().set({ brokerSession: 'logged_out' }))
    await pass(10)
    expect(gttRowIds()).toEqual(['1001'])
    expect(screen.getByTestId('gtt-list')).toHaveStyle({ opacity: 0.5 })
    expect(screen.getByTestId('stale-note')).toBeTruthy()
    await press('gtt-row-1001')
    expect(disabled('gtt-modify')).toBe(true)
    expect(disabled('gtt-cancel')).toBe(true)
  })
})
