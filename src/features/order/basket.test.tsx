import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react-native'
import { type EdgeInsets, SafeAreaInsetsContext } from 'react-native-safe-area-context'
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
import { QUEUED_COPY } from '~/market/components/SessionBanners'
import { type BasketLeg, type BasketSpec, LEGGING_RISK } from '~/market/orders/basket'
import { CHECKING } from '~/market/orders/outcome'
import { holdOrder, NEW_ORDER, otherOrderOut } from '~/market/orders/pending'
import { liveSurpriseText } from '~/market/orders/submit'
import { VIEW_ONLY_REASON } from '~/market/tradeAccess'
import { type Trading, TradingProvider, useTrading } from '~/market/trading'
import { ToastHost } from '~/ui/Toast'
import { tokens } from '~/ui/v3-tokens'
import funds from '../../../test/fixtures/openalgo-docs/funds.json'
import margin from '../../../test/fixtures/openalgo-docs/margin.json'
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
import { BasketReview, legLabel } from './components/BasketReview'
import { OTHER_OUT } from './components/ReviewStep'
import { type BasketOutcome, basketLine } from './hooks/useBasketSubmit'

jest.mock('~/core/realtime/useScreenActive', () => ({ useScreenActive: () => true }))
const mockRouter = { back: jest.fn(), push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() }
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  usePreventRemove: () => {},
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
// A Tuesday, 09:30 IST: NFO is open.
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

const CE = 'NIFTY01DEC2624500CE'
const PE = 'NIFTY01DEC2624500PE'
const leg = (o: Partial<BasketLeg> = {}): BasketLeg => ({
  symbol: CE,
  exchange: 'NFO',
  action: 'SELL',
  quantity: 75,
  pricetype: 'LIMIT',
  product: 'NRML',
  price: 120.5,
  trigger_price: 0,
  disclosed_quantity: 0,
  ...o,
})
/** A short straddle, as Strategy Builder holds it. */
const STRADDLE: BasketSpec = {
  endpoint: 'basketorder',
  strategy: 'Short Straddle',
  legs: [leg(), leg({ symbol: PE, price: 98.25 })],
}

const ok = (body: unknown): ScriptedReply => ({ status: 200, body })
const analyzer = (mode: 'live' | 'analyze') =>
  ok({ status: 'success', data: { mode, analyze_mode: mode === 'analyze', total_logs: 0 } })
const book = (rows: unknown[]) => ok({ status: 'success', data: { orders: rows, statistics: {} } })
/** An orderbook row as the stock server sends it, placed `sec` seconds after 09:30 IST. */
const row = (orderid: string, symbol: string, sec = 0) => ({
  action: 'SELL',
  symbol,
  exchange: 'NFO',
  orderid,
  product: 'NRML',
  quantity: '75',
  price: 120.5,
  pricetype: 'LIMIT',
  order_status: 'open',
  trigger_price: 0,
  timestamp: `24-Nov-2026 09:3${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`,
})
/** The sandbox's reply: SELL legs in completion order, each tagged. */
const sandboxReply = (results: unknown[]) => ok({ status: 'success', mode: 'analyze', results })
const placedLeg = (symbol: string, orderid: string) => ({
  symbol,
  exchange: 'NFO',
  product: 'NRML',
  status: 'success',
  orderid,
})
const symbolReply = (req: ScriptedRequest): ScriptedReply => {
  const { symbol, exchange } = req.body as { symbol: string; exchange: string }
  if (symbol.startsWith('GONE')) {
    return {
      status: 404,
      body: { status: 'error', message: `Symbol ${symbol} not found in exchange ${exchange}` },
    }
  }
  return ok({
    status: 'success',
    data: { symbol, exchange, name: 'NIFTY', lotsize: 75, tick_size: 0.05, freeze_qty: 1800 },
  })
}

const BASE_ROUTES: Record<string, Route> = {
  'POST /api/v1/funds': ok(funds),
  'POST /api/v1/analyzer': analyzer('analyze'),
  'POST /api/v1/symbol': symbolReply,
  'POST /api/v1/multiquotes': ok({ status: 'success', results: [] }),
  'POST /api/v1/orderbook': book([]),
  'POST /api/v1/margin': ok(margin),
  'POST /api/v1/basketorder': sandboxReply([placedLeg(PE, '1002'), placedLeg(CE, '1001')]),
}

let services: Services | null = null
let fetchFake = scriptedFetch({})
/** The access token the last setup signed in with. */
let bearer = ''
const INSETS: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 }
const outcomes: BasketOutcome[] = []
const onClose = jest.fn()
let trading: Trading | undefined
const Grab = () => {
  trading = useTrading()
  return null
}

async function setup(
  routes: Record<string, Route> = {},
  o: { scopes?: readonly DeviceScope[] } = {},
) {
  // The device's sign-in, as onboarding leaves it (device-only design 8.1).
  const seed = signedIn(PROFILE, o.scopes ? { scopes: o.scopes } : {})
  bearer = seed.accessToken
  fetchFake = scriptedFetch({ ...BASE_ROUTES, ...routes })
  const sockets = fakeSockets()
  const kv = memoryKV({
    [`oa.${PID}.hasDevice`]: '1',
    [`oa.${PID}.caps`]: JSON.stringify(CAPS),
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
  await s.caps.load()
  await s.lock.unlock()
  // the unlock's own book refresh (a 500 ms debounce) goes before the review opens
  await pass(600)
  return s
}

/** The review as a host shows it: the outcomes it hears are kept, in order. */
async function review(spec: BasketSpec = STRADDLE) {
  if (!services) throw new Error('setup first')
  const s = services
  await render(
    <SafeAreaInsetsContext.Provider value={INSETS}>
      <ServicesProvider value={s}>
        <TradingProvider now={Date.now}>
          <Grab />
          <QueryClientProvider client={s.queryClient}>
            <TickStoreContext.Provider value={s.store}>
              <LiveContext.Provider
                value={{ realtime: s.realtime, polling: s.polling, store: s.store }}
              >
                <BasketReview
                  spec={spec}
                  title={spec.strategy}
                  onOutcome={(o) => outcomes.push(o)}
                  onClose={onClose}
                />
                <ToastHost />
                {/* the app shell's (app/(app)/_layout.tsx) */}
                <LiveRiskNoticeHost locked={false} />
              </LiveContext.Provider>
            </TickStoreContext.Provider>
          </QueryClientProvider>
        </TradingProvider>
      </ServicesProvider>
    </SafeAreaInsetsContext.Provider>,
  )
  // the mode read and the review's book read land
  await pass(200)
}

const pass = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms)
  })
const press = async (id: string) => {
  await fireEvent.press(screen.getByTestId(id))
  await pass(20)
}
const requests = (id: string) => fetchFake.calls.filter((c) => c.url.endsWith(`/api/v1/${id}`))
const disabled = (id: string) => screen.getByTestId(id).props.accessibilityState?.disabled
const textOf = (n: unknown): string =>
  typeof n === 'string' ? n : ((n as { children?: unknown[] }).children ?? []).map(textOf).join('')
const text = (id: string) => textOf(screen.getByTestId(id))
/** A route the test settles: still out until then. */
function gate() {
  let open: (r: ScriptedReply) => void = () => {}
  const promise = new Promise<ScriptedReply>((resolve) => {
    open = resolve
  })
  return { route: () => promise, open }
}

const HARNESS_LOGS = {
  info: / INFO \[(http\] \w+ (\d{3}|failed|timeout) \d+ms|ws\] state \w+)$/,
  warn: / WARN \[ws\] no auth_ok in time$/,
  debug: / DEBUG \[ws\] (→ \w+|← \w+)$/,
}

beforeEach(() => {
  jest.useFakeTimers({ now: T0 })
  useConnection.getState().reset()
  // acked on an earlier order (the notice's own tests: market/orders/liveRisk.test.ts, ticket)
  usePrefs.setState({ liveRiskAck: true })
  outcomes.length = 0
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
  trading = undefined
  jest.clearAllMocks()
  jest.restoreAllMocks()
  jest.useRealTimers()
})

test('the review shows each leg in its side colour, the net credit, the ANALYZE badge and the legging warning', async () => {
  await setup()
  await review()
  // the head: the strategy, its one mode badge, and what the legs share
  expect(text('basket-title')).toBe('Short Straddle')
  expect(text('basket-mode-badge')).toBe('ANALYZE')
  expect(screen.getAllByText('ANALYZE')).toHaveLength(1)
  expect(text('basket-meta')).toBe('NFO · NRML · LIMIT')
  // Kite leg rows: the side in its colour, the readable contract, lots, the price with its type
  expect(text('basket-leg-side-1')).toBe('SELL')
  expect(screen.getByTestId('basket-leg-side-1')).toHaveStyle({ color: tokens.trade.dark.sell })
  const first = text('basket-leg-1')
  for (const part of ['NIFTY 01 DEC 24500 CE', 'NFO', '75 · 1 lot', 'LMT 120.50']) {
    expect(first).toContain(part)
  }
  expect(screen.getByLabelText('Sell 75 NIFTY 01 DEC 24500 CE, limit 120.50')).toBeTruthy()
  expect(text('basket-leg-2')).toContain('24500 PE')
  // the net is neutral text: a credit here, (120.50 + 98.25) × 75
  expect(text('basket-net')).toBe('Net credit ₹16,406.25')
  expect(screen.getByTestId('basket-net')).toHaveStyle({ color: tokens.dark.foreground })
  // one margin call with every leg
  expect(requests('margin')).toHaveLength(1)
  expect(requests('margin')[0]?.body).toMatchObject({
    positions: [
      { symbol: CE, action: 'SELL', quantity: '75', price: '120.5' },
      { symbol: PE, action: 'SELL', quantity: '75', price: '98.25' },
    ],
  })
  expect(text('basket-margin')).toBe('Margin ≈ ₹91,555.76')
  expect(text('basket-legging')).toContain(LEGGING_RISK)
  // confirm is neutral and counts what it sends; it sits in the footer, never in the legs' scroll
  expect(text('basket-confirm')).toBe('Place 2 orders')
  expect(screen.getByTestId('basket-confirm')).toHaveStyle({ backgroundColor: tokens.dark.primary })
  expect(disabled('basket-confirm')).toBe(false)
  expect(within(screen.getByTestId('basket-legs')).queryByTestId('basket-confirm')).toBeNull()
  expect(within(screen.getByTestId('basket-footer')).getByTestId('basket-confirm')).toBeTruthy()
  expect(requests('basketorder')).toHaveLength(0)
})

test('a view-only phone (signed in without Trading): Place is disabled, with the reason, and nothing goes (re-score)', async () => {
  await setup({}, { scopes: ['read:market', 'read:account'] })
  await review()
  expect(text('basket-view-only')).toBe(VIEW_ONLY_REASON)
  expect(disabled('basket-confirm')).toBe(true)
  await press('basket-confirm')
  expect(requests('basketorder')).toHaveLength(0)
  expect(disabled('basket-back')).toBe(false)
})

test('a leg\'s contract wraps to a second line, never cut before its strike and type (UI audit: basket-review-360-dark-1.3x read "NIFTY 01 DEC 240…" on both legs)', async () => {
  await setup()
  await review()
  for (const n of [1, 2]) {
    const symbol = screen.getByTestId(`basket-leg-symbol-${n}`)
    expect(symbol.props.numberOfLines).toBe(2)
  }
  expect(text('basket-leg-symbol-1')).toBe('NIFTY 01 DEC 24500 CE')
  expect(text('basket-leg-symbol-2')).toBe('NIFTY 01 DEC 24500 PE')
})

test('one leg: no legging warning, "Place 1 order"; a MARKET leg with no LTP yet leaves the net at market', async () => {
  await setup()
  await review({ ...STRADDLE, legs: [leg({ pricetype: 'MARKET', price: 0, action: 'BUY' })] })
  expect(screen.queryByTestId('basket-legging')).toBeNull()
  expect(text('basket-confirm')).toBe('Place 1 order')
  expect(text('basket-leg-1')).toContain('MKT')
  expect(text('basket-net')).toBe('Net premium at market (1 leg at market)')
  expect(screen.getByTestId('basket-leg-side-1')).toHaveStyle({ color: tokens.trade.dark.buy })
})

test('a MARKET leg priced at its LTP makes the net an estimate at market, never a firm credit', async () => {
  await setup()
  const s = services as Services
  await review({
    ...STRADDLE,
    legs: [leg({ pricetype: 'MARKET', price: 0 }), leg({ symbol: PE, price: 98.25 })],
  })
  expect(text('basket-net')).toBe('Net premium at market (1 leg at market)')
  await act(async () => s.store.put(`NFO:${CE}`, { ltp: 121 }, 'ws'))
  await pass(50)
  expect(text('basket-leg-1')).toContain('MKT ≈ 121.00')
  // (121 + 98.25) × 75, an estimate at the leg's LTP
  expect(text('basket-net')).toBe('Net credit ≈ ₹16,443.75 (1 leg at market)')
})

test('a future carries no premium: the net counts the option legs; futures alone show the spread', async () => {
  const FUT = 'NIFTY29DEC26FUT'
  const FAR = 'NIFTY26JAN27FUT'
  await setup()
  // BUY 1 lot NIFTY FUT @ 26,000 and SELL 1 lot 26,500 CE @ 100: the builder's Net credit ₹7,500
  await review({
    ...STRADDLE,
    legs: [
      leg({ symbol: FUT, action: 'BUY', price: 26_000 }),
      leg({ symbol: 'NIFTY01DEC2626500CE', price: 100 }),
    ],
  })
  expect(text('basket-net')).toBe('Net credit ₹7,500.00')
  await cleanup()
  // one future alone: no premium to net
  await review({ ...STRADDLE, legs: [leg({ symbol: FUT, action: 'BUY', price: 26_000 })] })
  expect(text('basket-net')).toBe('No option premium')
  await cleanup()
  // a calendar spread: SELL far − BUY near, 75 each, signed as the Arbitrage sheet's net
  await review({
    ...STRADDLE,
    legs: [
      leg({ symbol: FUT, action: 'BUY', price: 26_012.4 }),
      leg({ symbol: FAR, action: 'SELL', price: 26_180.1 }),
    ],
  })
  expect(text('basket-net')).toBe('Net spread +₹12,577.50')
  expect(screen.getByTestId('basket-net')).toHaveStyle({ color: tokens.dark.foreground })
  await cleanup()
  await review({
    ...STRADDLE,
    legs: [
      leg({ symbol: FUT, action: 'SELL', pricetype: 'MARKET', price: 0 }),
      leg({ symbol: FAR, action: 'BUY', pricetype: 'MARKET', price: 0 }),
    ],
  })
  expect(text('basket-net')).toBe('Net spread at market (2 legs at market)')
  const s = services as Services
  await act(async () => {
    s.store.put(`NFO:${FUT}`, { ltp: 26_000 }, 'ws')
    s.store.put(`NFO:${FAR}`, { ltp: 26_150 }, 'ws')
  })
  await pass(50)
  expect(text('basket-net')).toBe('Net spread ≈ -₹11,250.00 (2 legs at market)')
})

test('twelve legs: confirm stays in the footer, outside the scrolling legs', async () => {
  await setup()
  const legs = Array.from({ length: 12 }, (_, i) =>
    leg({ symbol: `NIFTY01DEC26${24000 + i * 50}CE`, action: i % 2 ? 'BUY' : 'SELL' }),
  )
  await review({ ...STRADDLE, legs })
  const scroll = within(screen.getByTestId('basket-legs'))
  expect(scroll.getByTestId('basket-leg-12')).toBeTruthy()
  expect(scroll.queryByTestId('basket-confirm')).toBeNull()
  expect(text('basket-meta')).toBe('NFO · NRML · LIMIT')
  expect(text('basket-confirm')).toBe('Place 12 orders')
  // each leg's metadata read is paced by the read lane: they all land before the test ends
  await pass(10_000)
  expect(requests('symbol')).toHaveLength(12)
  expect(text('basket-leg-12')).toContain('75 · 1 lot')
})

test('confirm sends basketorder once after a mode read; a second tap or Back while sending does nothing', async () => {
  const basket = gate()
  await setup({ 'POST /api/v1/basketorder': basket.route })
  const success = jest.spyOn(haptics, 'notifySuccess')
  await review()
  // the review's reading is 5 s old by the confirm: the mode is read again before the send
  await pass(6_000)
  const reads = requests('analyzer').length
  await press('basket-confirm')
  expect(requests('analyzer')).toHaveLength(reads + 1)
  expect(requests('basketorder')).toHaveLength(1)
  expect(requests('basketorder')[0]?.body).toEqual({
    strategy: 'Short Straddle',
    orders: [
      {
        symbol: CE,
        exchange: 'NFO',
        action: 'SELL',
        quantity: 75,
        pricetype: 'LIMIT',
        product: 'NRML',
        price: 120.5,
        trigger_price: 0,
        disclosed_quantity: 0,
      },
      {
        symbol: PE,
        exchange: 'NFO',
        action: 'SELL',
        quantity: 75,
        pricetype: 'LIMIT',
        product: 'NRML',
        price: 98.25,
        trigger_price: 0,
        disclosed_quantity: 0,
      },
    ],
  })
  // while it is on its way: confirm says so, a second tap sends nothing, Back does nothing
  expect(text('basket-confirm')).toBe('Placing…')
  await press('basket-confirm')
  expect(disabled('basket-back')).toBe(true)
  await press('basket-back')
  expect(onClose).not.toHaveBeenCalled()
  expect(requests('basketorder')).toHaveLength(1)
  expect(outcomes).toEqual([])

  await act(async () => basket.open(sandboxReply([placedLeg(PE, '1002'), placedLeg(CE, '1001')])))
  await pass(50)
  expect(text('basket-result-text')).toBe('Sandbox · 2 of 2 legs placed')
  expect(text('basket-result-leg-1')).toBe('Placed · #1001')
  expect(text('basket-result-leg-2')).toBe('Placed · #1002')
  expect(success).toHaveBeenCalledTimes(1)
  expect(outcomes).toEqual([
    {
      kind: 'placed',
      legs: [
        { leg: 0, state: 'placed', orderid: '1001' },
        { leg: 1, state: 'placed', orderid: '1002' },
      ],
      analyze: true,
      raw: {
        status: 'success',
        mode: 'analyze',
        results: [placedLeg(PE, '1002'), placedLeg(CE, '1001')],
      },
    },
  ])
  // nothing offers a resend; Done closes
  expect(screen.queryByTestId('basket-confirm')).toBeNull()
  await press('basket-done')
  expect(onClose).toHaveBeenCalledTimes(1)
  await pass(10_000)
  expect(requests('basketorder')).toHaveLength(1)
})

test('owner 2026-11-28: a LIVE basket asks no biometrics, with biometrics enrolled, and goes once', async () => {
  auth.getEnrolledLevelAsync.mockResolvedValue(3)
  auth.authenticateAsync.mockResolvedValue({ success: false, error: 'user_cancel' })
  await setup({ 'POST /api/v1/analyzer': analyzer('live') })
  await review()
  expect(text('basket-mode-badge')).toBe('LIVE')
  await press('basket-confirm')
  await pass(50)
  expect(auth.authenticateAsync).not.toHaveBeenCalled()
  expect(requests('basketorder')).toHaveLength(1)
  expect(outcomes).not.toContainEqual({ kind: 'cancelled' })
})

test('partial success lists placed and failed legs and offers View in order book, never a resend (RF 1)', async () => {
  await setup({
    'POST /api/v1/basketorder': sandboxReply([
      { symbol: PE, status: 'error', message: 'Insufficient funds' },
      placedLeg(CE, '1001'),
    ]),
  })
  const warning = jest.spyOn(haptics, 'notifyWarning')
  await review()
  await press('basket-confirm')
  await pass(50)
  expect(text('basket-result-text')).toBe('Sandbox · 1 of 2 legs placed')
  expect(text('basket-result-leg-1')).toBe('Placed · #1001')
  expect(text('basket-result-leg-2')).toBe('Failed · Insufficient funds')
  expect(warning).toHaveBeenCalledTimes(1)
  // the order book is the way on, first; nothing sends the failed leg again
  const buttons = within(screen.getByTestId('basket-footer')).getAllByRole('button')
  expect(buttons[0]?.props.testID).toBe('basket-view-orders')
  expect(screen.queryByText(/retry|resend|again/i)).toBeNull()
  expect(screen.queryByTestId('basket-confirm')).toBeNull()
  await press('basket-view-orders')
  expect(mockRouter.dismissTo).toHaveBeenCalledWith('/orders?segment=all')
  expect(requests('basketorder')).toHaveLength(1)
})

test('timeout: CHECKING, reconcileBasket with the review knownIds, found legs shown, no resend (RF 1)', async () => {
  let sent = false
  await setup({
    'POST /api/v1/basketorder': () => {
      sent = true
      return new Promise<ScriptedReply>(() => {})
    },
    // an identical CE order placed before the review is in the book; after the send the CE leg
    // shows up, the PE leg never does
    'POST /api/v1/orderbook': () =>
      book(sent ? [row('N1', CE, 40), row('OLD1', CE)] : [row('OLD1', CE)]),
  })
  const warning = jest.spyOn(haptics, 'notifyWarning')
  await review()
  await press('basket-confirm')
  // the client gives up on the basket after its 30 s
  await pass(30_100)
  expect(text('basket-result-text')).toBe(CHECKING)
  expect(text('basket-result-leg-1')).toBe('Unclear · check the order book')
  expect(text('basket-wait')).toMatch(/reads the order book for up to 2 minutes/)
  expect(warning).toHaveBeenCalledTimes(1)
  expect(outcomes).toEqual([
    { kind: 'checking', found: null, checked: false, earlier: false, waitSec: 127 },
  ])
  // the check reads past the server's 120 s broker timeout; the old order is not this one
  await pass(128_000)
  expect(text('basket-result-leg-1')).toBe('Placed · #N1')
  expect(text('basket-result-leg-2')).toBe('Missing · check the order book')
  expect(text('basket-result-text')).toBe(
    'Found 1 of 2 legs in the order book. The server may still be sending the rest, so check the order book before placing any again.',
  )
  expect(outcomes).toHaveLength(2)
  expect(outcomes[1]).toMatchObject({ kind: 'checking', checked: true, earlier: false })
  expect(screen.getByTestId('basket-view-orders')).toBeTruthy()
  expect(screen.queryByTestId('basket-confirm')).toBeNull()
  expect(requests('basketorder')).toHaveLength(1)
})

/** utils/httpx_client.py:28 at c8b2896, verbatim: a leg sent to the broker and never answered. */
const UNANSWERED =
  'The connection to the broker dropped after the order was sent, so it may have been placed. Check the order book before placing it again.'

test('a 200 reply with a leg the broker never answered: that leg is checked against the book, and NEW_ORDER stays held until the check ends (RF 1)', async () => {
  let sent = false
  await setup({
    // the broker connection drops on leg 2 of the short straddle
    'POST /api/v1/basketorder': () => {
      sent = true
      return sandboxReply([
        placedLeg(CE, '1001'),
        { symbol: PE, status: 'error', message: UNANSWERED },
      ])
    },
    // the PE leg reached the broker after all; an identical PE placed before the review is not it
    'POST /api/v1/orderbook': () =>
      book(sent ? [row('1001', CE, 40), row('N2', PE, 41), row('OLD2', PE)] : [row('OLD2', PE)]),
  })
  const warning = jest.spyOn(haptics, 'notifyWarning')
  await review()
  if (!trading) throw new Error('no trading')
  const t = trading
  await press('basket-confirm')
  await pass(50)
  expect(text('basket-result-text')).toBe(
    'Sandbox · 1 of 2 legs placed, 1 unclear. Checking the order book.',
  )
  expect(text('basket-result-leg-1')).toBe('Placed · #1001')
  expect(text('basket-result-leg-2')).toBe('Unclear · check the order book')
  // the server may still be sending it to the broker: the check reads past its 120 s timeout
  expect(text('basket-wait')).toMatch(/reads the order book for up to 2 minutes/)
  expect(warning).toHaveBeenCalledTimes(1)
  // no other order, basket or ticket, can be confirmed while the leg may be working
  expect(otherOrderOut(t, {}, NEW_ORDER)).toBe(true)
  expect(outcomes).toHaveLength(1)
  expect(outcomes[0]).toMatchObject({
    kind: 'placed',
    legs: [
      { leg: 0, state: 'placed', orderid: '1001' },
      { leg: 1, state: 'unclear' },
    ],
    check: { found: null, checked: false, earlier: false, waitSec: 127 },
  })
  const booksBefore = requests('orderbook').length

  // the first read, 2 s on, finds it: the check ends there
  await pass(2_100)
  expect(requests('orderbook').length).toBe(booksBefore + 1)
  expect(text('basket-result-leg-2')).toBe('Placed · #N2')
  expect(text('basket-result-text')).toBe('Sandbox · 2 of 2 legs placed')
  expect(otherOrderOut(t, {}, NEW_ORDER)).toBe(false)
  expect(outcomes).toHaveLength(2)
  expect(outcomes[1]).toMatchObject({ kind: 'placed', check: { checked: true, earlier: false } })
  expect(screen.queryByTestId('basket-confirm')).toBeNull()
  await pass(130_000)
  expect(requests('basketorder')).toHaveLength(1)
  expect(requests('orderbook').length).toBe(booksBefore + 1)
})

test('a success with no order id is checked at the reconcile delays; a leg the book never shows reads missing, and the hold lasts until then', async () => {
  await setup({
    'POST /api/v1/basketorder': sandboxReply([
      placedLeg(CE, '1001'),
      { symbol: PE, exchange: 'NFO', product: 'NRML', status: 'success' },
    ]),
  })
  await review()
  if (!trading) throw new Error('no trading')
  const t = trading
  await press('basket-confirm')
  await pass(50)
  expect(text('basket-result-leg-2')).toBe('Unclear · check the order book')
  // a reply came, so the check reads at 2, 5 and 10 s, with no wait line
  expect(screen.queryByTestId('basket-wait')).toBeNull()
  expect(otherOrderOut(t, {}, NEW_ORDER)).toBe(true)
  await pass(16_000)
  expect(otherOrderOut(t, {}, NEW_ORDER)).toBe(true)
  await pass(1_100)
  expect(otherOrderOut(t, {}, NEW_ORDER)).toBe(false)
  expect(text('basket-result-leg-2')).toBe('Missing · check the order book')
  expect(text('basket-result-text')).toBe(
    'Sandbox · 1 of 2 legs placed, 1 unclear. Check the order book before placing any again.',
  )
  expect(screen.getAllByRole('button')[0]?.props.testID).toBe('basket-view-orders')
  expect(requests('basketorder')).toHaveLength(1)
})

test('basketLine, the toast once the review has gone, says how many legs are unclear', () => {
  const legs = [
    { leg: 0, state: 'placed' as const, orderid: '1001' },
    { leg: 1, state: 'unclear' as const },
  ]
  const placed: BasketOutcome = { kind: 'placed', legs, analyze: true, raw: null }
  expect(basketLine(placed, 2)).toBe('Sandbox · Basket: 1 of 2 legs placed, 1 unclear')
  expect(basketLine({ ...placed, check: { found: null, checked: false, earlier: false } }, 2)).toBe(
    'Sandbox · Basket: 1 of 2 legs placed, 1 unclear. Checking the order book',
  )
  const found = { ...row('N2', PE), placedAt: T0, quantity: 75 } as unknown as OrderRow
  expect(
    basketLine({ ...placed, check: { found: [null, found], checked: true, earlier: false } }, 2),
  ).toBe('Sandbox · Basket: 2 of 2 legs placed')
  expect(
    basketLine({ ...placed, check: { found: [null, found], checked: true, earlier: true } }, 2),
  ).toBe('Sandbox · Basket: 1 of 2 legs placed, 1 unclear')
  expect(basketLine({ ...placed, liveSurprise: true, analyze: false }, 2)).toBe(
    'LIVE basket: 1 of 2 legs placed, 1 unclear. The server switched to LIVE after your review.',
  )
})

test('mode changed after the review: nothing sent, the review shows again', async () => {
  const changed = expectLog(
    'info',
    /\[orders\] basket: the server is now in analyze mode, not sent$/,
  )
  let mode: 'live' | 'analyze' = 'live'
  await setup({ 'POST /api/v1/analyzer': () => analyzer(mode) })
  await review()
  expect(text('basket-mode-badge')).toBe('LIVE')
  mode = 'analyze'
  await pass(6_000)
  await press('basket-confirm')
  await pass(50)
  expect(changed).toHaveLength(1)
  expect(requests('basketorder')).toHaveLength(0)
  expect(outcomes).toEqual([{ kind: 'mode_changed', now: 'analyze' }])
  expect(text('basket-notice')).toBe('The server is now in ANALYZE mode. Nothing was sent.')
  expect(text('basket-mode-badge')).toBe('ANALYZE')
  // it reads the new mode's book before confirm can send again
  await pass(200)
  expect(disabled('basket-confirm')).toBe(false)
})

test('an ANALYZE review with an untagged reply shows the LIVE notice', async () => {
  await setup({
    'POST /api/v1/basketorder': ok({
      status: 'success',
      results: [placedLeg(PE, 'L2'), placedLeg(CE, 'L1')],
    }),
  })
  const error = jest.spyOn(haptics, 'notifyError')
  const warned = expectLog(
    'warn',
    /\[orders\] basket: the review showed ANALYZE, but the server answered LIVE$/,
  )
  await review()
  expect(text('basket-mode-badge')).toBe('ANALYZE')
  await press('basket-confirm')
  await pass(50)
  expect(warned).toHaveLength(1)
  expect(text('live-surprise')).toBe(liveSurpriseText('basket'))
  expect(liveSurpriseText('basket')).toBe(
    'This basket was placed in LIVE mode. The server switched to LIVE after your review.',
  )
  // a LIVE result has no sandbox mark
  expect(text('basket-result-text')).toBe('2 of 2 legs placed')
  expect(error).toHaveBeenCalledTimes(1)
  expect(outcomes[0]).toMatchObject({ kind: 'placed', analyze: false, liveSurprise: true })
})

test('a queued basket shows the Action Center; a Semi-Auto refusal shows its message and the same link', async () => {
  const SEMI =
    'Basket order operation is not allowed in Semi-Auto mode. Please use the Action Center.'
  let reply: ScriptedReply = ok({
    status: 'success',
    mode: 'semi_auto',
    pending_order_id: 7,
    message: 'Order queued for approval in Action Center',
  })
  await setup({ 'POST /api/v1/basketorder': () => reply })
  const warning = jest.spyOn(haptics, 'notifyWarning')
  await review()
  await press('basket-confirm')
  await pass(50)
  expect(text('basket-result-text')).toBe(QUEUED_COPY)
  expect(screen.getByTestId('basket-action-center')).toBeTruthy()
  expect(screen.queryByTestId('basket-result-leg-1')).toBeNull()
  expect(warning).toHaveBeenCalledTimes(1)
  expect(outcomes).toEqual([{ kind: 'queued', pendingId: '7', message: QUEUED_COPY }])
  await cleanup()

  reply = { status: 403, body: { status: 'error', message: SEMI } }
  outcomes.length = 0
  await review()
  await press('basket-confirm')
  await pass(50)
  expect(text('basket-result-text')).toBe(SEMI)
  expect(screen.getByTestId('basket-action-center')).toBeTruthy()
  expect(outcomes).toEqual([{ kind: 'semi_auto_blocked', message: SEMI, status: 403 }])
})

test('legLabel reads an option and a future as a trader does, and keeps anything else as sent', () => {
  expect(legLabel(CE)).toBe('NIFTY 01 DEC 24500 CE')
  expect(legLabel('BANKNIFTY30DEC2652500.5PE')).toBe('BANKNIFTY 30 DEC 52500.5 PE')
  expect(legLabel('CRUDEOIL19DEC26FUT')).toBe('CRUDEOIL 19 DEC FUT')
  expect(legLabel('M&M30DEC26FUT')).toBe('M&M 30 DEC FUT')
  expect(legLabel('RELIANCE')).toBe('RELIANCE')
  expect(legLabel('NIFTY01XYZ26FUT')).toBe('NIFTY01XYZ26FUT')
})

test('a leg this server does not know holds confirm, and the review says why', async () => {
  await setup()
  await review({ ...STRADDLE, legs: [leg(), leg({ symbol: 'GONE01DEC2624500PE' })] })
  await pass(1_000)
  expect(text('basket-leg-2')).toContain('NFO · Expired or unknown')
  expect(disabled('basket-confirm')).toBe(true)
  expect(text('basket-reason')).toBe(
    'A leg is expired or unknown here, so the basket cannot be sent.',
  )
  await press('basket-confirm')
  expect(requests('basketorder')).toHaveLength(0)
})

describe('why confirm waits (BR-3)', () => {
  test('another order whose outcome is unknown disables confirm with OTHER_OUT; once it is known the basket can go', async () => {
    await setup()
    await review()
    if (!trading) throw new Error('no trading')
    const t = trading
    expect(disabled('basket-confirm')).toBe(false)
    // a ticket's order goes out: its outcome is not known yet
    let release: (outcome?: string | null) => void = () => {}
    await act(async () => {
      release = holdOrder(t, {}, NEW_ORDER)
    })
    expect(disabled('basket-confirm')).toBe(true)
    expect(text('basket-reason')).toBe(OTHER_OUT)
    await press('basket-confirm')
    expect(requests('basketorder')).toHaveLength(0)
    expect(outcomes).toEqual([])
    // its outcome lands: the review reads the book again, then confirm sends once
    await act(async () => release())
    await pass(200)
    expect(screen.queryByTestId('basket-reason')).toBeNull()
    expect(disabled('basket-confirm')).toBe(false)
    await press('basket-confirm')
    await pass(50)
    expect(requests('basketorder')).toHaveLength(1)
    expect(text('basket-result-text')).toBe('Sandbox · 2 of 2 legs placed')
  })

  test('confirm waits for the review\'s own book read: "Reading the order book"', async () => {
    let held: Promise<ScriptedReply> | null = null
    let open: () => void = () => {}
    await setup({ 'POST /api/v1/orderbook': () => held ?? book([]) })
    held = new Promise<ScriptedReply>((resolve) => {
      open = () => resolve(book([]))
    })
    await review()
    expect(text('basket-mode-badge')).toBe('ANALYZE')
    expect(disabled('basket-confirm')).toBe(true)
    expect(text('basket-reason')).toBe('Reading the order book')
    await press('basket-confirm')
    expect(requests('basketorder')).toHaveLength(0)
    await act(async () => open())
    await pass(50)
    expect(screen.queryByTestId('basket-reason')).toBeNull()
    expect(disabled('basket-confirm')).toBe(false)
  })

  test('a mode read that fails shows the error with a retry; confirm waits until the retry reads it', async () => {
    let up = true
    await setup({ 'POST /api/v1/analyzer': () => (up ? analyzer('analyze') : 'throw') })
    up = false
    await review()
    // the read's own retries
    await pass(10_000)
    expect(
      screen.getByText("Can't reach the server. Check your connection and try again."),
    ).toBeTruthy()
    expect(screen.queryByTestId('basket-mode-badge')).toBeNull()
    expect(disabled('basket-confirm')).toBe(true)
    await press('basket-confirm')
    expect(requests('basketorder')).toHaveLength(0)
    up = true
    await fireEvent.press(screen.getByText('Try again'))
    await pass(50)
    expect(screen.queryByText('Try again')).toBeNull()
    expect(text('basket-mode-badge')).toBe('ANALYZE')
    expect(disabled('basket-confirm')).toBe(false)
    expect(requests('basketorder')).toHaveLength(0)
  })
})

describe('the one-time live notice (controller follow-up 2)', () => {
  const LIVE = {
    'POST /api/v1/analyzer': analyzer('live'),
    'POST /api/v1/basketorder': ok({
      status: 'success',
      results: [placedLeg(PE, '2002'), placedLeg(CE, '2001')],
    }),
  }
  beforeEach(() => usePrefs.setState({ liveRiskAck: false }))

  test('Cancel sends nothing and the review stays; "I understand" then sends one basketorder, once for the install', async () => {
    await setup(LIVE)
    await review()
    expect(text('basket-mode-badge')).toBe('LIVE')
    await press('basket-confirm')
    expect(screen.getByTestId('live-risk-notice')).toBeTruthy()
    expect(requests('basketorder')).toHaveLength(0)

    await press('live-risk-cancel')
    expect(screen.queryByTestId('live-risk-notice')).toBeNull()
    expect(requests('basketorder')).toHaveLength(0)
    expect(outcomes).toEqual([{ kind: 'cancelled' }])
    expect(text('basket-mode-badge')).toBe('LIVE')
    expect(text('basket-leg-1')).toContain('24500 CE')
    expect(usePrefs.getState().liveRiskAck).toBe(false)

    // never acked, so the next confirm asks again, once the guard's cooldown is over
    await pass(200)
    await press('basket-confirm')
    expect(screen.getByTestId('live-risk-notice')).toBeTruthy()
    await press('live-risk-ack')
    await pass(50)
    expect(screen.queryByTestId('live-risk-notice')).toBeNull()
    expect(requests('basketorder')).toHaveLength(1)
    expect(text('basket-result-text')).toBe('2 of 2 legs placed')
    expect(usePrefs.getState().liveRiskAck).toBe(true)
  })

  test('a double tap on confirm, and on "I understand", sends one basketorder', async () => {
    await setup(LIVE)
    await review()
    const tap = screen.getByTestId('basket-confirm').props.onClick as (e: object) => void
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
    expect(requests('basketorder')).toHaveLength(1)
    await pass(10_000)
    expect(requests('basketorder')).toHaveLength(1)
  })

  test('the server goes to ANALYZE while it is open: nothing is sent, and the review shows ANALYZE', async () => {
    const changed = expectLog(
      'info',
      /\[orders\] basket: the server is now in analyze mode, not sent$/,
    )
    let mode: 'live' | 'analyze' = 'live'
    await setup({ ...LIVE, 'POST /api/v1/analyzer': () => analyzer(mode) })
    await review()
    await press('basket-confirm')
    expect(screen.getByTestId('live-risk-notice')).toBeTruthy()
    mode = 'analyze'
    await press('live-risk-ack')
    await pass(50)
    expect(changed).toHaveLength(1)
    expect(requests('basketorder')).toHaveLength(0)
    expect(outcomes).toEqual([{ kind: 'mode_changed', now: 'analyze' }])
    expect(text('basket-mode-badge')).toBe('ANALYZE')
  })

  test('never in ANALYZE', async () => {
    await setup()
    await review()
    await press('basket-confirm')
    await pass(50)
    expect(screen.queryByTestId('live-risk-notice')).toBeNull()
    expect(requests('basketorder')).toHaveLength(1)
    expect(usePrefs.getState().liveRiskAck).toBe(false)
  })
})
