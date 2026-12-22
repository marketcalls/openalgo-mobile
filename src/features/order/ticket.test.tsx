import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react-native'
import { BackHandler, Linking, Platform, StyleSheet } from 'react-native'
import { type EdgeInsets, SafeAreaInsetsContext } from 'react-native-safe-area-context'
import NewOrderRoute from '~/app/(app)/order/new'
import type { DeviceScope } from '~/core/auth/contract'
import type { Capabilities } from '~/core/capabilities/gates'
import { usePrefs } from '~/core/config/prefs'
import { createProfileRepo, type ServerProfile } from '~/core/config/profile'
import { ENDPOINTS } from '~/core/http/endpoints'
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
import { LiveRiskNoticeHost } from '~/market/components/LiveRiskNotice'
import { ticketHref } from '~/market/links'
import { LIVE_RISK_COPY } from '~/market/orders/liveRisk'
import { LIVE_SURPRISE } from '~/market/orders/submit'
import { HOLD_COPY } from '~/market/orders/useHoldSheet'
import { BOOK_WAIT_MS } from '~/market/orders/useReviewBook'
import { VIEW_ONLY_REASON } from '~/market/tradeAccess'
import { type Trading, TradingProvider, useTrading } from '~/market/trading'
import type { TicketParams } from '~/market/types'
import { segmentedLook } from '~/ui/Segmented'
import { ToastHost } from '~/ui/Toast'
import { buildTheme } from '~/ui/theme'
import funds from '../../../test/fixtures/openalgo-docs/funds.json'
import margin from '../../../test/fixtures/openalgo-docs/margin.json'
import symbolNse from '../../../test/fixtures/openalgo-docs/symbol-nse.json'
import { expectLog, keepExpectedLogs } from '../../../test/helpers/consoleLogs'
import {
  type Route,
  type ScriptedReply,
  type ScriptedRequest,
  scriptedFetch,
} from '../../../test/helpers/fakeFetch'
import { AUTH_OK, fakeSockets } from '../../../test/helpers/fakeSocket'
import { memoryKV } from '../../../test/helpers/memoryKV'
import { bearerOf, signedIn } from '../../../test/helpers/signedIn'
import { earlierOutcome, OTHER_OUT } from './components/ReviewStep'
import { STILL_SENDING, ticketLook } from './screens/TicketScreen'

jest.mock('~/core/realtime/useScreenActive', () => ({ useScreenActive: () => true }))
const mockRouter = { back: jest.fn(), push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() }
let mockParams: Record<string, string> = {}
/** Each render's `usePreventRemove(prevent, …)`, as the native stack would see it. */
const mockPreventRemove = jest.fn()
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
  usePreventRemove: (prevent: boolean, cb: unknown) => mockPreventRemove(prevent, cb),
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

/** No swagger list: whether splitorder and margin exist is unknown, so both are tried. */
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

const FUT = 'NIFTY30DEC26FUT'
/** A link that names no type: LIMIT at the LTP (controller follow-up 4, 'the LIMIT default'). */
const RELIANCE_LINK: TicketParams = { exchange: 'NSE', symbol: 'RELIANCE', action: 'BUY' }
// The order-safety tests send what these links name, MARKET, so they need no price or quote.
const RELIANCE: TicketParams = { ...RELIANCE_LINK, pricetype: 'MARKET' }
const NIFTY_FUT: TicketParams = { exchange: 'NFO', symbol: FUT, action: 'BUY', pricetype: 'MARKET' }

const ok = (body: unknown): ScriptedReply => ({ status: 200, body })
const analyzer = (mode: 'live' | 'analyze') =>
  ok({ status: 'success', data: { mode, analyze_mode: mode === 'analyze', total_logs: 0 } })
const PLACED = ok({ status: 'success', orderid: '250408000989443' })
const BAD_GATEWAY: ScriptedReply = { status: 502, contentType: 'text/html', body: 'Bad Gateway' }

const NOT_FOUND =
  'Not in the order book yet. The server may still be sending it, so check the order book before placing it again.'
/** Every read of the check after no reply (`NO_REPLY_DELAYS_MS`, 127 s), and a little more. */
const NO_REPLY_CHECK_MS = 127_100
const MAYBE_EARLIER =
  'A matching order is in the order book, but it may be an earlier one. Check the order book before trying again.'

/** `HH:MM:SS` IST, `sec` seconds from 09:30:00 (T0). */
const istTime = (sec: number) => {
  const at = 9 * 3600 + 30 * 60 + sec
  return [Math.floor(at / 3600), Math.floor(at / 60) % 60, at % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
}

/** An orderbook row as the stock server sends it, placed `sec` seconds after 09:30 IST. */
const row = (o: {
  orderid: string
  symbol?: string
  exchange?: string
  quantity: number
  status?: string
  sec?: number
}) => ({
  action: 'BUY',
  symbol: o.symbol ?? 'RELIANCE',
  exchange: o.exchange ?? 'NSE',
  orderid: o.orderid,
  product: o.exchange === 'NFO' ? 'NRML' : 'CNC',
  quantity: String(o.quantity),
  price: 0,
  pricetype: 'MARKET',
  order_status: o.status ?? 'open',
  trigger_price: 0,
  timestamp: `24-Nov-2026 ${istTime(o.sec ?? 0)}`,
})
const book = (rows: unknown[]) => ok({ status: 'success', data: { orders: rows, statistics: {} } })

const symbolReply = (req: ScriptedRequest): ScriptedReply => {
  const { symbol, exchange } = req.body as { symbol: string; exchange: string }
  if (symbol === 'GONE') {
    return {
      status: 404,
      body: { status: 'error', message: `Symbol GONE not found in exchange ${exchange}` },
    }
  }
  if (exchange === 'NFO') {
    return ok({
      status: 'success',
      data: { symbol, exchange, name: 'NIFTY', lotsize: 65, tick_size: 0.1, freeze_qty: 1800 },
    })
  }
  return ok({ ...symbolNse, data: { ...symbolNse.data, symbol, exchange } })
}

const BASE_ROUTES: Record<string, Route> = {
  'POST /api/v1/funds': ok(funds),
  'POST /api/v1/analyzer': analyzer('live'),
  'POST /api/v1/symbol': symbolReply,
  'POST /api/v1/multiquotes': ok({ status: 'success', results: [] }),
  'POST /api/v1/orderbook': book([]),
  'POST /api/v1/margin': ok(margin),
  'POST /api/v1/placeorder': PLACED,
}

let services: Services | null = null
let fetchFake = scriptedFetch({})
/** The access token the last setup signed in with. */
let bearer = ''
let trading: Trading | undefined
const INSETS: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 }

/**
 * The real container over a scripted server; `live` opens the feed for a zerodha server, and
 * `caps` replaces the stored capabilities.
 */
async function setup(
  routes: Record<string, Route> = {},
  o: { live?: boolean; caps?: Capabilities; scopes?: readonly DeviceScope[] } = {},
) {
  // The device's sign-in, as onboarding leaves it (device-only design 8.1).
  const seed = signedIn(PROFILE, o.scopes ? { scopes: o.scopes } : {})
  bearer = seed.accessToken
  fetchFake = scriptedFetch({ ...BASE_ROUTES, ...routes })
  const sockets = fakeSockets()
  const kv = memoryKV({
    [`oa.${PID}.hasDevice`]: '1',
    [`oa.${PID}.caps`]: JSON.stringify(o.caps ?? CAPS),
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
  await pass(0)
  if (o.live) {
    sockets.last().serverOpen()
    sockets.last().serverSend(AUTH_OK)
    await pass(0)
  }
  return s
}

const Grab = () => {
  trading = useTrading()
  return null
}

/** The app shell around the ticket; `sheet` false is the sheet gone, the shell still up. */
const tree = (s: Services, n: number, sheet = true) => (
  <SafeAreaInsetsContext.Provider value={INSETS}>
    <ServicesProvider value={s}>
      <TradingProvider now={Date.now}>
        <QueryClientProvider client={s.queryClient}>
          <TickStoreContext.Provider value={s.store}>
            <LiveContext.Provider
              value={{ realtime: s.realtime, polling: s.polling, store: s.store }}
            >
              <Grab />
              {/* one screen per open, as the stack gives each pushed ticket its own */}
              {sheet ? <NewOrderRoute key={n} /> : null}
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

/** The route params a link carries, as expo-router hands them to the screen. */
const paramsOf = (href: string) => Object.fromEntries(new URLSearchParams(href.split('?')[1]))

let view: { rerender: (el: React.ReactElement) => Promise<unknown> } | null = null
let opened = 0

/**
 * Opens `/order/new` with these route params and waits for the instrument's metadata. The
 * providers stay mounted from one open to the next, as the app shell's do: one session.
 */
async function openRaw(params: Record<string, string>) {
  if (!services) throw new Error('setup first')
  mockParams = params
  const el = tree(services, opened++)
  if (view) await view.rerender(el)
  else view = await render(el)
  await pass(10)
}

/** Opens the ticket a link to `p` opens. */
const open = (p: TicketParams) => openRaw(paramsOf(ticketHref(p)))

/** The sheet goes (an Android swipe, which nothing can refuse); the shell and its toast stay. */
async function closeSheet() {
  if (!services || !view) throw new Error('open first')
  await view.rerender(tree(services, opened++, false))
  await pass(10)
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
}
const requests = (id: string) => fetchFake.calls.filter((c) => c.url.endsWith(`/api/v1/${id}`))
const bodyOf = (id: string, i = 0) => requests(id)[i]?.body as Record<string, unknown>
const selected = (id: string) => screen.getByTestId(id).props.accessibilityState?.selected
const disabled = (id: string) => screen.getByTestId(id).props.accessibilityState?.disabled
const textOf = (n: unknown): string =>
  typeof n === 'string' ? n : ((n as { children?: unknown[] }).children ?? []).map(textOf).join('')
/** The text an element shows, its descendants' included. */
const text = (id: string) => textOf(screen.getByTestId(id))

/** Edit → review, and the mode read and orderbook settle. */
const toReview = () => press('ticket-review')
const confirm = () => press('ticket-confirm')

/**
 * The log lines every test here makes over the real services container: the http client's line
 * for each request, and the feed's over the fake socket (its state; the auth deadline, since the
 * fake server answers only with `live`; and that handshake). Any other line reaches the console;
 * a test that expects one says so (`expectLog`).
 */
const HARNESS_LOGS = {
  info: / INFO \[(http\] \w+ (\d{3}|failed|timeout) \d+ms|ws\] state \w+)$/,
  warn: / WARN \[ws\] no auth_ok in time$/,
  debug: / DEBUG \[ws\] (→ authenticate|← auth_ok)$/,
}

beforeEach(() => {
  jest.useFakeTimers({ now: T0 })
  useConnection.getState().reset()
  // acked on an earlier order; the notice's own tests below clear it
  usePrefs.setState({ liveRiskAck: true })
  mockParams = {}
  jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined)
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

describe('edit', () => {
  test('from depth: the ask presets BUY LIMIT at its price; MARKET hides the price', async () => {
    await setup()
    // the depth screen's ask tap (features/depth levelTicket('ask', 1424.05, …))
    await open({ ...RELIANCE, action: 'BUY', pricetype: 'LIMIT', price: 1424.05 })
    expect(selected('ticket-side-buy')).toBe(true)
    expect(selected('ticket-side-sell')).toBe(false)
    expect(selected('ticket-type-LIMIT')).toBe(true)
    expect(screen.getByTestId('ticket-price').props.value).toBe('1424.05')
    // cash: MIS and CNC, CNC by default
    expect(selected('ticket-product-CNC')).toBe(true)
    expect(screen.queryByTestId('ticket-product-NRML')).toBeNull()

    await press('ticket-type-MARKET')
    expect(selected('ticket-type-MARKET')).toBe(true)
    expect(screen.queryByTestId('ticket-price')).toBeNull()
    expect(screen.queryByTestId('ticket-trigger')).toBeNull()
    expect(disabled('ticket-review')).toBe(false)
  })

  test('prices snap to the tick on blur; a LIMIT without a price cannot go to review', async () => {
    await setup()
    await open({ ...RELIANCE, pricetype: 'LIMIT' })
    expect(screen.getByText('Enter a price above 0.')).toBeTruthy()
    expect(disabled('ticket-review')).toBe(true)

    await type('ticket-price', '1424.03')
    await fireEvent(screen.getByTestId('ticket-price'), 'blur')
    expect(screen.getByTestId('ticket-price').props.value).toBe('1424.05')
    expect(screen.queryByText('Enter a price above 0.')).toBeNull()
    expect(disabled('ticket-review')).toBe(false)

    await press('ticket-type-SL-M')
    expect(screen.queryByTestId('ticket-price')).toBeNull()
    expect(screen.getByTestId('ticket-trigger')).toBeTruthy()
    expect(screen.getByText('Enter a trigger price above 0.')).toBeTruthy()
  })

  test('a decimal comma (iOS decimal-pad in many regions) is the decimal point, never a group', async () => {
    await setup()
    await open({ ...RELIANCE, pricetype: 'LIMIT' })
    await type('ticket-price', '1424,05')
    await fireEvent(screen.getByTestId('ticket-price'), 'blur')
    expect(screen.getByTestId('ticket-price').props.value).toBe('1424.05')
    // a text that reads two ways is refused, not guessed
    await type('ticket-price', '1,424')
    expect(screen.getByText('Enter a price above 0.')).toBeTruthy()
    expect(disabled('ticket-review')).toBe(true)
  })

  test('derivatives take lots and show the units; products are MIS and NRML', async () => {
    await setup()
    await open(NIFTY_FUT)
    expect(selected('ticket-product-NRML')).toBe(true)
    expect(screen.queryByTestId('ticket-product-CNC')).toBeNull()
    await type('ticket-qty', '3')
    expect(text('ticket-qty-units')).toBe('3 × 65 = 195')
  })

  test('an index or an unknown symbol shows only its issue text', async () => {
    await setup()
    await open({ exchange: 'NSE_INDEX', symbol: 'NIFTY', action: 'BUY' })
    expect(
      screen.getByText("Indices can't be traded. Open the futures or options contract instead."),
    ).toBeTruthy()
    expect(screen.queryByTestId('ticket-review')).toBeNull()
    expect(screen.queryByTestId('ticket-qty')).toBeNull()
    expect(requests('symbol')).toHaveLength(0)

    await open({ exchange: 'NFO', symbol: 'GONE', action: 'SELL' })
    expect(
      screen.getByText("This symbol isn't on the server's list (expired or misspelt)."),
    ).toBeTruthy()
    expect(screen.queryByTestId('ticket-review')).toBeNull()
    // neither takes a feed slot nor a quotes poll
    expect(requests('multiquotes')).toHaveLength(0)
  })

  test('metadata that cannot be read is an error with a retry', async () => {
    let up = false
    await setup({ 'POST /api/v1/symbol': (req) => (up ? symbolReply(req) : 'throw') })
    await open(RELIANCE)
    // the read's own two retries
    await pass(10_000)
    expect(
      screen.getByText("Can't reach the server. Check your connection and try again."),
    ).toBeTruthy()
    expect(screen.queryByTestId('ticket-qty')).toBeNull()
    up = true
    await fireEvent.press(screen.getByText('Try again'))
    await pass(10)
    expect(screen.getByTestId('ticket-qty')).toBeTruthy()
  })

  test('params that do not parse show that the link is incomplete', async () => {
    await setup()
    await openRaw({ exchange: 'NSE', action: 'BUY' })
    expect(screen.getByText('This order link is incomplete.')).toBeTruthy()
    expect(requests('symbol')).toHaveLength(0)
  })

  test('while the broker is logged out the banner shows and review is disabled', async () => {
    await setup()
    useConnection.getState().set({ brokerSession: 'logged_out' })
    await open(RELIANCE)
    expect(screen.getByTestId('broker-banner-login')).toBeTruthy()
    expect(disabled('ticket-review')).toBe(true)
  })
})

describe('the head, the chips and Review', () => {
  const { trade } = buildTheme('dark')
  const bg = (id: string) =>
    (StyleSheet.flatten(screen.getByTestId(id).props.style) as { backgroundColor?: string })
      .backgroundColor

  test("the head carries the side's colour as a rule and names the side", async () => {
    await setup()
    await open(RELIANCE)
    expect(bg('ticket-head-rule')).toBe(trade.buy)
    expect(bg('ticket-head')).toBeUndefined()
    expect(text('ticket-head-side')).toBe('BUY')
    await press('ticket-side-sell')
    expect(bg('ticket-head-rule')).toBe(trade.sell)
    expect(text('ticket-head-side')).toBe('SELL')
  })

  // The route asks for the system's grabber (sheetGrabberVisible, src/app/(app)/_layout.tsx),
  // which only iOS draws: the ticket's own bar shows only on Android, so iOS never shows two.
  test.each([
    ['ios', false],
    ['android', true],
  ] as const)("%s: the sheet's own grabber only where the system draws none", async (os, own) => {
    jest.replaceProperty(Platform, 'OS', os)
    await setup()
    await open(RELIANCE)
    expect(screen.getByTestId('ticket-head')).toBeTruthy()
    // any grabber-sized bar, testID or not
    const bars = screen.container.queryAll((n) => {
      const s = StyleSheet.flatten(n.props.style) ?? {}
      return s.width === 36 && s.height === 4
    })
    expect(bars).toHaveLength(own ? 1 : 0)
    if (!own) {
      expect(screen.queryByTestId('ticket-grabber')).toBeNull()
      return
    }
    expect(StyleSheet.flatten(screen.getByTestId('ticket-grabber').props.style)).toMatchObject({
      width: 36,
      height: 4,
      backgroundColor: ticketLook('dark').lineStrong,
    })
  })

  test('Review names the side, in its colour', async () => {
    await setup()
    await open(RELIANCE)
    expect(text('ticket-review')).toBe('Review BUY')
    expect(bg('ticket-review')).toBe(trade.buy)
    await press('ticket-side-sell')
    expect(text('ticket-review')).toBe('Review SELL')
    expect(bg('ticket-review')).toBe(trade.sell)
  })

  // At v0.5.1 the chosen product and type were filled and bold; the v3 board's white lift on the
  // raised grey read 1.08:1, so MIS and CNC, MARKET and LIMIT barely differed.
  test('the chosen product and type are unmistakable: the shared segmented look, the others bare', async () => {
    await setup()
    await open({ ...RELIANCE, pricetype: 'LIMIT' })
    const { chosen, other } = segmentedLook('dark')
    const seg = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style)
    const word = (id: string, label: string) =>
      StyleSheet.flatten(within(screen.getByTestId(id)).getByText(label).props.style)
    const expectInk = (id: string, label: string, on: boolean) => {
      const ink = on ? chosen : other
      expect([id, seg(id)]).toMatchObject([
        id,
        { backgroundColor: ink.fill, borderColor: ink.edge },
      ])
      expect([id, word(id, label)]).toMatchObject([id, { color: ink.text, fontWeight: ink.weight }])
    }
    expectInk('ticket-type-LIMIT', 'LIMIT', true)
    expectInk('ticket-type-MARKET', 'MARKET', false)
    expectInk('ticket-product-CNC', 'CNC', true)
    expectInk('ticket-product-MIS', 'MIS', false)
    await press('ticket-type-MARKET')
    await press('ticket-product-MIS')
    expectInk('ticket-type-MARKET', 'MARKET', true)
    expectInk('ticket-type-LIMIT', 'LIMIT', false)
    expectInk('ticket-product-MIS', 'MIS', true)
    expectInk('ticket-product-CNC', 'CNC', false)
  })

  test('the close button leaves the ticket', async () => {
    await setup()
    await open(RELIANCE)
    expect(screen.getByTestId('ticket-close')).toHaveAccessibleName('Close')
    await press('ticket-close')
    expect(mockRouter.back).toHaveBeenCalledTimes(1)
  })

  test("the header's chips: LIVE or ANALYZE as the server was read", async () => {
    await setup()
    useConnection.getState().set({ analyzer: 'analyze' })
    await open(RELIANCE)
    expect(screen.getByTestId('mode-badge')).toHaveTextContent('ANALYZE')
    expect(screen.queryByTestId('badge-view-only')).toBeNull()
  })

  test('a view-only phone: Review and Create GTT are disabled, with the reason, and View only shows', async () => {
    await setup(
      {},
      {
        scopes: ['read:market', 'read:account'],
        caps: { ...CAPS, features: { 'gtt:zerodha:live': true } },
      },
    )
    useConnection.getState().set({ analyzer: 'live' })
    await open(RELIANCE)
    expect(text('view-only-note')).toBe(VIEW_ONLY_REASON)
    expect(screen.getByTestId('badge-view-only')).toBeTruthy()
    expect(disabled('ticket-review')).toBe(true)
    expect(disabled('ticket-gtt')).toBe(true)
    await press('ticket-review')
    expect(screen.queryByTestId('ticket-review-step')).toBeNull()
  })

  test('a phone that may trade shows no reason', async () => {
    await setup()
    await open(RELIANCE)
    expect(screen.queryByTestId('view-only-note')).toBeNull()
    expect(disabled('ticket-review')).toBe(false)
  })
})

describe('the LIMIT default (controller follow-up 4)', () => {
  const quote = (ltp: number) =>
    act(async () => {
      services?.store.put('NSE:RELIANCE', { ltp }, 'poll')
      await jest.advanceTimersByTimeAsync(20)
    })
  const price = () => screen.getByTestId('ticket-price').props.value

  test('a link with no type opens on LIMIT at the LTP on the tick, and sends that', async () => {
    await setup()
    await quote(1424.47)
    await open(RELIANCE_LINK)
    expect(selected('ticket-type-LIMIT')).toBe(true)
    expect(selected('ticket-type-MARKET')).toBe(false)
    expect(price()).toBe('1424.45')
    expect(disabled('ticket-review')).toBe(false)
    await toReview()
    expect(screen.getByText('BUY LIMIT 1 RELIANCE @ 1,424.45 · CNC')).toBeTruthy()
    await confirm()
    expect(bodyOf('placeorder')).toMatchObject({ pricetype: 'LIMIT', price: 1424.45 })
  })

  test('no LTP yet: review waits with the price message, and the first quote fills the price', async () => {
    await setup()
    await open(RELIANCE_LINK)
    expect(selected('ticket-type-LIMIT')).toBe(true)
    expect(price()).toBe('')
    expect(screen.getByText('Enter a price above 0.')).toBeTruthy()
    expect(disabled('ticket-review')).toBe(true)
    // a focus that types nothing is not a price
    await fireEvent(screen.getByTestId('ticket-price'), 'blur')

    await quote(1424.47)
    expect(price()).toBe('1424.45')
    expect(screen.queryByText('Enter a price above 0.')).toBeNull()
    expect(disabled('ticket-review')).toBe(false)
    // only the first: the price is the trader's from then on
    await quote(1430)
    expect(price()).toBe('1424.45')
    await toReview()
    await confirm()
    expect(bodyOf('placeorder')).toMatchObject({ pricetype: 'LIMIT', price: 1424.45 })
  })

  test('a price the trader typed before the first quote stays, even one cleared again', async () => {
    await setup()
    await open(RELIANCE_LINK)
    await type('ticket-price', '1410')
    await quote(1424.47)
    expect(price()).toBe('1410')

    await open({ ...RELIANCE_LINK, action: 'SELL' })
    await type('ticket-price', '1')
    await type('ticket-price', '')
    await quote(1424.5)
    expect(price()).toBe('')
    expect(disabled('ticket-review')).toBe(true)
  })

  test('MARKET is one tap away, and sends no price', async () => {
    await setup()
    await quote(1424.47)
    await open(RELIANCE_LINK)
    await press('ticket-type-MARKET')
    expect(selected('ticket-type-MARKET')).toBe(true)
    expect(screen.queryByTestId('ticket-price')).toBeNull()
    expect(disabled('ticket-review')).toBe(false)
    await toReview()
    expect(screen.getByText('BUY MARKET 1 RELIANCE · CNC')).toBeTruthy()
    await confirm()
    expect(bodyOf('placeorder')).toMatchObject({ pricetype: 'MARKET', price: 0 })
  })

  test("an unpriced option leg's link (LIMIT, no price) stays empty, quote or not: Review waits for a typed price", async () => {
    await setup()
    await open({ ...RELIANCE_LINK, pricetype: 'LIMIT' })
    expect(selected('ticket-type-LIMIT')).toBe(true)
    await quote(1424.47)
    expect(price()).toBe('')
    expect(screen.getByText('Enter a price above 0.')).toBeTruthy()
    expect(disabled('ticket-review')).toBe(true)
    await type('ticket-price', '1400')
    expect(disabled('ticket-review')).toBe(false)
  })

  test('a link that names MARKET keeps it, quote or not', async () => {
    await setup()
    await quote(1424.47)
    await open(RELIANCE)
    expect(selected('ticket-type-MARKET')).toBe(true)
    expect(screen.queryByTestId('ticket-price')).toBeNull()
    expect(disabled('ticket-review')).toBe(false)
  })
})

describe('margin preview', () => {
  test('debounced: three edits within 600 ms make one call, shown as "Margin ≈ ₹x"', async () => {
    await setup()
    await open(RELIANCE)
    await type('ticket-qty', '2')
    await pass(100)
    await type('ticket-qty', '3')
    await pass(100)
    await type('ticket-qty', '4')
    await pass(599)
    expect(requests('margin')).toHaveLength(0)
    await pass(20)
    expect(requests('margin')).toHaveLength(1)
    expect(bodyOf('margin')).toMatchObject({
      positions: [{ symbol: 'RELIANCE', exchange: 'NSE', action: 'BUY', quantity: '4' }],
    })
    expect(text('ticket-margin')).toBe('Required ≈ ₹91,555.76')
  })

  test("required beside the funds' available cash; more than it says so", async () => {
    await setup()
    // the unlock's broker check reads the funds too; the ticket's own reads come after
    const before = requests('funds').length
    await open(RELIANCE)
    // the funds are read once there is a margin to compare with, never ahead of a review's reads
    while (screen.queryByTestId('ticket-margin') === null) {
      expect(requests('funds')).toHaveLength(before)
      await pass(100)
    }
    expect(text('ticket-margin')).toBe('Required ≈ ₹91,555.76')
    // then in its turn in the read bucket
    await pass(5_000)
    expect(requests('funds')).toHaveLength(before + 1)
    // the funds fixture's availablecash
    expect(text('ticket-available')).toBe('Available ₹320.66')
    expect(text('ticket-shortfall')).toBe('₹91,235.10 more than available')
  })

  test('funds that cannot be read leave the required margin alone, never a guess', async () => {
    await setup({ 'POST /api/v1/funds': { status: 500, body: { status: 'error', message: 'x' } } })
    await open(RELIANCE)
    await pass(10_000)
    expect(text('ticket-margin')).toBe('Required ≈ ₹91,555.76')
    expect(screen.queryByTestId('ticket-available')).toBeNull()
    expect(screen.queryByTestId('ticket-shortfall')).toBeNull()
  })

  test('a CNC sell needs no margin: the zero says why', async () => {
    const zero = ok({ status: 'success', data: { total_margin_required: 0 } })
    await setup({ 'POST /api/v1/margin': zero })
    await open({ ...RELIANCE, action: 'SELL' })
    await pass(700)
    expect(text('ticket-margin')).toBe('Required ₹0.00')
    expect(text('ticket-margin-note')).toBe(
      'A CNC sell delivers shares you hold, so it needs no margin.',
    )
    expect(screen.queryByTestId('ticket-shortfall')).toBeNull()
  })

  test('a zero margin on any other order is not shown: it does not apply', async () => {
    const zero = ok({ status: 'success', data: { total_margin_required: 0 } })
    await setup({ 'POST /api/v1/margin': zero })
    await open(RELIANCE)
    await pass(700)
    expect(screen.queryByTestId('ticket-margin')).toBeNull()
    expect(screen.queryByTestId('ticket-margin-note')).toBeNull()
  })

  test('after a 501, no more margin calls that session and no margin line', async () => {
    const hidden = expectLog(
      'info',
      /\[order\] margin is not supported here: hidden for the session$/,
    )
    await setup({
      'POST /api/v1/margin': {
        status: 501,
        body: { status: 'error', message: 'Margin calculation is not supported for this broker' },
      },
    })
    await open(RELIANCE)
    await pass(700)
    expect(requests('margin')).toHaveLength(1)
    expect(screen.queryByTestId('ticket-margin')).toBeNull()

    await type('ticket-qty', '5')
    await pass(700)
    expect(requests('margin')).toHaveLength(1)

    // another ticket in the same session
    await open(NIFTY_FUT)
    await type('ticket-qty', '2')
    await pass(700)
    expect(requests('margin')).toHaveLength(1)
    expect(screen.queryByTestId('ticket-margin')).toBeNull()
    expect(hidden).toHaveLength(1)
  })

  test('another error hides the line quietly, and the next edit asks again', async () => {
    await setup({ 'POST /api/v1/margin': { status: 500, body: { status: 'error', message: 'x' } } })
    await open(RELIANCE)
    await pass(700)
    expect(screen.queryByTestId('ticket-margin')).toBeNull()
    await type('ticket-qty', '2')
    await pass(700)
    expect(requests('margin')).toHaveLength(2)
  })
})

describe('review and send', () => {
  test('the body carries strategy mobile; a placed order shows its id; the badge reads LIVE', async () => {
    await setup()
    await open(RELIANCE)
    await toReview()
    expect(text('review-mode-badge')).toBe('LIVE')
    expect(screen.getByText('BUY MARKET 1 RELIANCE · CNC')).toBeTruthy()
    expect(text('ticket-confirm')).toBe('Place BUY order')
    await confirm()
    expect(requests('placeorder')).toHaveLength(1)
    expect(bodyOf('placeorder')).toEqual({
      strategy: 'mobile',
      exchange: 'NSE',
      symbol: 'RELIANCE',
      action: 'BUY',
      quantity: 1,
      pricetype: 'MARKET',
      product: 'CNC',
      price: 0,
      trigger_price: 0,
      disclosed_quantity: 0,
    })
    expect(screen.getByTestId('order-result')).toBeTruthy()
    expect(screen.getByText('Order placed')).toBeTruthy()
    expect(screen.getByText('Order ID 250408000989443')).toBeTruthy()
    expect(screen.queryByText('Analyzer (sandbox)')).toBeNull()

    await press('ticket-done')
    expect(mockRouter.back).toHaveBeenCalledTimes(1)
  })

  test('a chart ticket places with strategy mobile-chart, and nothing else changes', async () => {
    await setup()
    await open({ ...RELIANCE, source: 'chart' })
    await toReview()
    await confirm()
    expect(requests('placeorder')).toHaveLength(1)
    expect(bodyOf('placeorder')).toEqual({
      strategy: 'mobile-chart',
      exchange: 'NSE',
      symbol: 'RELIANCE',
      action: 'BUY',
      quantity: 1,
      pricetype: 'MARKET',
      product: 'CNC',
      price: 0,
      trigger_price: 0,
      disclosed_quantity: 0,
    })
  })

  test('a chart ticket above the freeze limit splits with mobile-chart too', async () => {
    await setup({
      'POST /api/v1/splitorder': ok({
        status: 'success',
        total_quantity: 1820,
        split_size: 1755,
        results: [
          { order_num: 1, quantity: 1755, status: 'success', orderid: 'S1' },
          { order_num: 2, quantity: 65, status: 'success', orderid: 'S2' },
        ],
      }),
    })
    await open({ ...NIFTY_FUT, source: 'chart' })
    await type('ticket-qty', '28')
    await toReview()
    await confirm()
    expect(bodyOf('splitorder')).toMatchObject({ strategy: 'mobile-chart', splitsize: 1755 })
  })

  test('a stop link opens as SL with price and trigger set', async () => {
    await setup()
    await open({ ...RELIANCE_LINK, action: 'SELL', price: 1400, trigger: 1405, source: 'chart' })
    expect(selected('ticket-type-SL')).toBe(true)
    expect(screen.getByTestId('ticket-price').props.value).toBe('1400')
    expect(screen.getByTestId('ticket-trigger').props.value).toBe('1405')
    expect(disabled('ticket-review')).toBe(false)
    await toReview()
    await confirm()
    expect(bodyOf('placeorder')).toMatchObject({
      strategy: 'mobile-chart',
      action: 'SELL',
      pricetype: 'SL',
      price: 1400,
      trigger_price: 1405,
    })
  })

  test('after "Order placed" the book says what became of it: a broker rejection in danger', async () => {
    const error = jest.spyOn(haptics, 'notifyError')
    let placed = false
    await setup({
      'POST /api/v1/placeorder': () => {
        placed = true
        return PLACED
      },
      'POST /api/v1/orderbook': () =>
        book(
          placed
            ? [row({ orderid: '250408000989443', quantity: 1, status: 'rejected', sec: 1 })]
            : [],
        ),
    })
    await open(RELIANCE)
    await toReview()
    await confirm()
    expect(screen.getByText('Order placed')).toBeTruthy()
    expect(screen.queryByTestId('order-result-status')).toBeNull()
    expect(error).not.toHaveBeenCalled()
    await pass(1_600)
    expect(text('order-result-status')).toBe(
      'Rejected by the broker. See the order book for the reason.',
    )
    expect(error).toHaveBeenCalledTimes(1)
    // a rejected order is not in Open: the link opens All orders
    await press('view-orderbook')
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/orders?segment=all')
    // a status it cannot leave ends the reads
    const reads = requests('orderbook').length
    await pass(10_000)
    expect(requests('orderbook')).toHaveLength(reads)
  })

  test('an order event for the placed order reads its status at once', async () => {
    let placed = false
    await setup(
      {
        'POST /api/v1/placeorder': () => {
          placed = true
          return PLACED
        },
        'POST /api/v1/orderbook': () =>
          book(
            placed
              ? [row({ orderid: '250408000989443', quantity: 1, status: 'complete', sec: 1 })]
              : [],
          ),
      },
      { live: true },
    )
    await open(RELIANCE)
    await toReview()
    await confirm()
    const reads = requests('orderbook').length
    await act(async () => {
      ;(services as Services).orderEvents.emit({
        t: 'order_update',
        user_id: 'u',
        mode: 'live',
        broker: 'zerodha',
        orderid: '250408000989443',
        symbol: 'RELIANCE',
        exchange: 'NSE',
        action: 'BUY',
        quantity: 1,
        price: 0,
        trigger_price: 0,
        pricetype: 'MARKET',
        product: 'CNC',
        order_status: 'complete',
        filled_quantity: 1,
        pending_quantity: 0,
      } as never)
    })
    await pass(10)
    expect(requests('orderbook').length).toBeGreaterThan(reads)
    expect(text('order-result-status')).toBe('Status: complete')
  })

  test('an analyze reply shows "Analyzer (sandbox)"; the SELL confirm reads so', async () => {
    const error = jest.spyOn(haptics, 'notifyError')
    const success = jest.spyOn(haptics, 'notifySuccess')
    await setup({
      'POST /api/v1/analyzer': analyzer('analyze'),
      'POST /api/v1/placeorder': ok({ status: 'success', orderid: 'A1', mode: 'analyze' }),
    })
    await open({ ...RELIANCE, action: 'SELL' })
    await toReview()
    expect(text('review-mode-badge')).toBe('ANALYZE')
    expect(text('ticket-confirm')).toBe('Place SELL order')
    await confirm()
    expect(screen.getByText('Order placed')).toBeTruthy()
    expect(screen.getByText('Analyzer (sandbox)')).toBeTruthy()
    // the sandbox answered, as the review said: no LIVE notice
    expect(screen.queryByTestId('live-surprise')).toBeNull()
    expect(error).not.toHaveBeenCalled()
    expect(success).toHaveBeenCalledTimes(1)
  })

  test('reviewed as ANALYZE, placed LIVE: the danger notice, the error haptic, and the next review reads the mode again', async () => {
    const warned = expectLog(
      'warn',
      /\[orders\] place: the review showed ANALYZE, but the server answered LIVE$/,
    )
    const error = jest.spyOn(haptics, 'notifyError')
    const success = jest.spyOn(haptics, 'notifySuccess')
    let mode: 'live' | 'analyze' = 'analyze'
    await setup({
      'POST /api/v1/analyzer': () => analyzer(mode),
      // no mode:'analyze': the server's own broker took it (C4)
      'POST /api/v1/placeorder': PLACED,
    })
    await open(RELIANCE)
    await toReview()
    expect(text('review-mode-badge')).toBe('ANALYZE')
    // the server switches to LIVE inside the gate's 5 s, so the send reads no mode
    mode = 'live'
    await confirm()
    expect(requests('analyzer')).toHaveLength(1)
    expect(requests('placeorder')).toHaveLength(1)
    expect(text('live-surprise')).toBe(LIVE_SURPRISE)
    expect(LIVE_SURPRISE).toBe(
      'This order was placed in LIVE mode. The server switched to LIVE after your review.',
    )
    expect(screen.getByText('Order ID 250408000989443')).toBeTruthy()
    expect(screen.queryByText('Analyzer (sandbox)')).toBeNull()
    expect(error).toHaveBeenCalledTimes(1)
    expect(success).not.toHaveBeenCalled()
    expect(warned).toHaveLength(1)

    // still within 5 s of the ANALYZE reading: the next review asks the server, and shows LIVE
    await press('ticket-done')
    await open(RELIANCE)
    await toReview()
    // the read waits its turn in the read lane's bucket
    await pass(1_000)
    expect(Date.now() - T0).toBeLessThan(5_000)
    expect(requests('analyzer')).toHaveLength(2)
    expect(text('review-mode-badge')).toBe('LIVE')
  })

  test('back returns to the edit step with the ticket as it was', async () => {
    await setup()
    await open(RELIANCE)
    await type('ticket-qty', '7')
    await toReview()
    await press('ticket-back')
    expect(screen.getByTestId('ticket-qty').props.value).toBe('7')
    expect(requests('placeorder')).toHaveLength(0)
  })

  test('single flight: a double tap on confirm sends one placeorder', async () => {
    let release = () => {}
    await setup({
      'POST /api/v1/placeorder': () =>
        new Promise<ScriptedReply>((resolve) => {
          release = () => resolve(PLACED)
        }),
    })
    await open(RELIANCE)
    await toReview()
    // Two taps before the screen re-renders, in one act (fireEvent's own acts would overlap):
    // Pressability's click handler is the press, as an accessibility tap delivers it.
    const tap = screen.getByTestId('ticket-confirm').props.onClick as (e: object) => void
    await act(async () => {
      tap({})
      tap({})
    })
    await pass(10)
    expect(requests('placeorder')).toHaveLength(1)
    // a tap while it is in flight does nothing either
    expect(disabled('ticket-confirm')).toBe(true)
    await act(async () => release())
    await pass(200)
    expect(screen.getByText('Order placed')).toBeTruthy()
    expect(requests('placeorder')).toHaveLength(1)
  })

  test('the mode changed since the review: nothing is sent, and the review shows the new mode', async () => {
    const notSent = expectLog('info', /\[orders\] place: the server is now in live mode, not sent$/)
    let mode: 'live' | 'analyze' = 'analyze'
    await setup({ 'POST /api/v1/analyzer': () => analyzer(mode) })
    await open(RELIANCE)
    await toReview()
    expect(text('review-mode-badge')).toBe('ANALYZE')
    mode = 'live'
    // the gate's reading is older than 5 s
    await pass(6_000)
    await confirm()
    expect(requests('placeorder')).toHaveLength(0)
    expect(notSent).toHaveLength(1)
    expect(screen.getByText('The server is now in LIVE mode. Review again.')).toBeTruthy()
    expect(text('review-mode-badge')).toBe('LIVE')
    // confirm stays disabled through the 120 ms cooldown
    expect(disabled('ticket-confirm')).toBe(true)
    await pass(120)
    expect(disabled('ticket-confirm')).toBe(false)
    await confirm()
    expect(requests('placeorder')).toHaveLength(1)
    expect(screen.getByText('Order placed')).toBeTruthy()
  })

  test('a stop the LTP has crossed since the review goes back to edit, unsent', async () => {
    await setup()
    const ltp = (n: number) =>
      act(async () => {
        services?.store.put('NSE:RELIANCE', { ltp: n }, 'poll')
        await jest.advanceTimersByTimeAsync(20)
      })
    await open({ ...RELIANCE, pricetype: 'SL-M' })
    await ltp(1400)
    expect(text('ticket-ltp')).toBe('LTP 1,400.00')
    await type('ticket-trigger', '1450')
    await toReview()
    await ltp(1460)
    await confirm()
    expect(requests('placeorder')).toHaveLength(0)
    expect(screen.getByText('BUY stop must be above LTP 1,460.00.')).toBeTruthy()
    expect(text('ticket-error')).toBe('The price moved since the review. The order was not sent.')
    expect(disabled('ticket-review')).toBe(true)
  })

  test('a refusal shows the server message back on the edit step', async () => {
    await setup({
      'POST /api/v1/placeorder': {
        status: 400,
        body: { status: 'error', message: 'Quantity must be a multiple of the lot size' },
      },
    })
    await open(RELIANCE)
    await toReview()
    await confirm()
    expect(screen.getByText('Quantity must be a multiple of the lot size')).toBeTruthy()
    expect(screen.getByTestId('ticket-review')).toBeTruthy()
    expect(screen.queryByTestId('order-result')).toBeNull()
  })
})

describe('biometrics', () => {
  test('owner 2026-11-28: a live order asks no biometrics, with biometrics enrolled, and goes once', async () => {
    auth.getEnrolledLevelAsync.mockResolvedValue(3)
    auth.authenticateAsync.mockResolvedValue({ success: false, error: 'user_cancel' })
    await setup()
    await open(RELIANCE)
    await toReview()
    await confirm()
    expect(auth.authenticateAsync).not.toHaveBeenCalled()
    expect(requests('placeorder')).toHaveLength(1)
    expect(screen.queryByText('Could not confirm with biometrics. Try again.')).toBeNull()
  })

  test('in analyzer mode there is no prompt', async () => {
    await setup({
      'POST /api/v1/analyzer': analyzer('analyze'),
      // the sandbox's reply (C4)
      'POST /api/v1/placeorder': ok({ status: 'success', orderid: 'A1', mode: 'analyze' }),
    })
    await open(RELIANCE)
    await toReview()
    await confirm()
    expect(auth.authenticateAsync).not.toHaveBeenCalled()
    expect(requests('placeorder')).toHaveLength(1)
  })
})

describe('the one-time live notice (controller follow-up 2)', () => {
  const MARKET_BUY: TicketParams = { ...RELIANCE, pricetype: 'MARKET' }
  beforeEach(() => usePrefs.setState({ liveRiskAck: false }))

  test('shown once: the first LIVE order waits for "I understand", then goes once; the next is not asked', async () => {
    await setup()
    await open(MARKET_BUY)
    await toReview()
    await confirm()
    const notice = screen.getByTestId('live-risk-notice')
    expect(within(notice).getByText(LIVE_RISK_COPY.title)).toBeTruthy()
    expect(within(notice).getByText(LIVE_RISK_COPY.body)).toBeTruthy()
    expect(text('live-risk-ack')).toBe('I understand')
    expect(text('live-risk-cancel')).toBe('Cancel')
    expect(requests('placeorder')).toHaveLength(0)

    await press('live-risk-ack')
    await pass(10)
    expect(screen.queryByTestId('live-risk-notice')).toBeNull()
    expect(requests('placeorder')).toHaveLength(1)
    expect(screen.getByText('Order placed')).toBeTruthy()
    expect(usePrefs.getState().liveRiskAck).toBe(true)

    await press('ticket-done')
    await open(MARKET_BUY)
    await toReview()
    // the first order's reads used the scheduler's 5-a-second tokens: the fresh book read waits
    await pass(1_000)
    expect(disabled('ticket-confirm')).toBe(false)
    await confirm()
    expect(screen.queryByTestId('live-risk-notice')).toBeNull()
    expect(requests('placeorder')).toHaveLength(2)
  })

  test('never in ANALYZE', async () => {
    await setup({
      'POST /api/v1/analyzer': analyzer('analyze'),
      'POST /api/v1/placeorder': ok({ status: 'success', orderid: 'A1', mode: 'analyze' }),
    })
    await open(MARKET_BUY)
    await toReview()
    await confirm()
    expect(screen.queryByTestId('live-risk-notice')).toBeNull()
    expect(requests('placeorder')).toHaveLength(1)
    expect(usePrefs.getState().liveRiskAck).toBe(false)
  })

  test('Cancel sends nothing, and the ticket stays on its review as it was', async () => {
    await setup()
    await open(MARKET_BUY)
    await type('ticket-qty', '3')
    await toReview()
    await confirm()
    await press('live-risk-cancel')
    expect(screen.queryByTestId('live-risk-notice')).toBeNull()
    expect(requests('placeorder')).toHaveLength(0)
    expect(text('review-mode-badge')).toBe('LIVE')
    expect(screen.getByText('BUY MARKET 3 RELIANCE · CNC')).toBeTruthy()
    expect(usePrefs.getState().liveRiskAck).toBe(false)
    // never acked, so the next confirm asks again
    await pass(200)
    await confirm()
    expect(screen.getByTestId('live-risk-notice')).toBeTruthy()
    await press('live-risk-ack')
    await pass(10)
    expect(requests('placeorder')).toHaveLength(1)
    expect(bodyOf('placeorder').quantity).toBe(3)
  })

  test('a double tap during the notice sends once', async () => {
    await setup()
    await open(MARKET_BUY)
    await toReview()
    // two taps on confirm in one act, as in the single-flight test above
    const tap = screen.getByTestId('ticket-confirm').props.onClick as (e: object) => void
    await act(async () => {
      tap({})
      tap({})
    })
    await pass(10)
    expect(screen.getAllByTestId('live-risk-notice')).toHaveLength(1)
    // a tap under the open notice does nothing
    await act(async () => tap({}))
    await pass(10)
    expect(screen.getAllByTestId('live-risk-notice')).toHaveLength(1)
    // and two taps on "I understand"
    const ack = screen.getByTestId('live-risk-ack').props.onClick as (e: object) => void
    await act(async () => {
      ack({})
      ack({})
    })
    await pass(10)
    expect(requests('placeorder')).toHaveLength(1)
    await pass(1_000)
    expect(requests('placeorder')).toHaveLength(1)
    expect(screen.getByText('Order placed')).toBeTruthy()
  })

  test('a mode change while it is open sends nothing, and the review shows the new mode', async () => {
    const notSent = expectLog(
      'info',
      /\[orders\] place: the server is now in analyze mode, not sent$/,
    )
    let mode: 'live' | 'analyze' = 'live'
    await setup({ 'POST /api/v1/analyzer': () => analyzer(mode) })
    await open(MARKET_BUY)
    await toReview()
    await confirm()
    expect(screen.getByTestId('live-risk-notice')).toBeTruthy()
    // the web turns analyzer mode on while the trader reads; the ack reads the mode afresh
    mode = 'analyze'
    await press('live-risk-ack')
    await pass(10)
    expect(requests('placeorder')).toHaveLength(0)
    expect(notSent).toHaveLength(1)
    expect(screen.getByText('The server is now in ANALYZE mode. Review again.')).toBeTruthy()
    expect(text('review-mode-badge')).toBe('ANALYZE')
  })
})

describe('split orders', () => {
  test('28 lots: the split note, the review "1,755 + 65", one splitorder, "1 of 2 placed"', async () => {
    await setup({
      'POST /api/v1/splitorder': ok({
        status: 'success',
        total_quantity: 1820,
        split_size: 1755,
        results: [
          { order_num: 1, quantity: 1755, status: 'success', orderid: 'S1' },
          { order_num: 2, quantity: 65, status: 'error', message: 'Order rejected by the broker' },
        ],
      }),
    })
    await open(NIFTY_FUT)
    await type('ticket-qty', '28')
    expect(text('ticket-qty-units')).toBe('28 × 65 = 1,820')
    expect(screen.getByText('Sent as 2 orders (freeze limit 1,800)')).toBeTruthy()

    await toReview()
    expect(text('review-split')).toContain('1,755 + 65')
    await confirm()
    expect(requests('placeorder')).toHaveLength(0)
    expect(requests('splitorder')).toHaveLength(1)
    expect(bodyOf('splitorder')).toMatchObject({
      strategy: 'mobile',
      exchange: 'NFO',
      symbol: FUT,
      quantity: 1820,
      product: 'NRML',
      splitsize: 1755,
    })
    expect(screen.getByTestId('split-child-1')).toBeTruthy()
    expect(screen.getByTestId('split-child-2')).toBeTruthy()
    expect(screen.getByText('Order rejected by the broker')).toBeTruthy()
    expect(screen.getByText('1 of 2 placed')).toBeTruthy()
    expect(screen.getByTestId('view-orderbook')).toBeTruthy()
    // no way to send the failed child again
    for (const id of ['ticket-confirm', 'ticket-review', 'ticket-back']) {
      expect(screen.queryByTestId(id)).toBeNull()
    }
    await press('view-orderbook')
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/orders?segment=all')
  })

  test('a split timeout reconciles: "Found 2 of 2 child orders", never "probably not placed"', async () => {
    let sent = false
    await setup({
      'POST /api/v1/splitorder': () => {
        sent = true
        return new Promise<never>(() => {})
      },
      'POST /api/v1/orderbook': () =>
        book(
          sent
            ? [
                row({ orderid: 'C2', symbol: FUT, exchange: 'NFO', quantity: 65, sec: 2 }),
                row({ orderid: 'C1', symbol: FUT, exchange: 'NFO', quantity: 1755, sec: 1 }),
              ]
            : [],
        ),
    })
    await open(NIFTY_FUT)
    await type('ticket-qty', '28')
    await toReview()
    await confirm()
    await pass(ENDPOINTS.splitorder.timeoutMs)
    expect(screen.getByText('Status unknown: checking order book')).toBeTruthy()
    await pass(2_100)
    expect(screen.getByText('Found 2 of 2 child orders in the order book.')).toBeTruthy()
    expect(screen.queryByText(/probably not placed/)).toBeNull()
    expect(screen.getByTestId('view-orderbook')).toBeTruthy()
    expect(screen.queryByTestId('ticket-confirm')).toBeNull()
    expect(requests('splitorder')).toHaveLength(1)
  })
})

describe('status unknown', () => {
  test.each<[string, ScriptedReply]>([
    ['a 502 page', { status: 502, contentType: 'text/html', body: '<html>Bad Gateway</html>' }],
    ['a 500 error', { status: 500, body: { status: 'error', message: 'Broker timed out' } }],
    ['a success without an id', ok({ status: 'success' })],
  ])('%s: "Status unknown", then the reconcile finds it open', async (_name, reply) => {
    let sent = false
    await setup({
      'POST /api/v1/placeorder': () => {
        sent = true
        return reply
      },
      'POST /api/v1/orderbook': () =>
        book(sent ? [row({ orderid: 'N1', quantity: 1, status: 'open', sec: 1 })] : []),
    })
    await open(RELIANCE)
    await toReview()
    await confirm()
    expect(screen.getByText('Status unknown: checking order book')).toBeTruthy()
    expect(screen.queryByText(/Found in the order book/)).toBeNull()
    await pass(2_100)
    expect(screen.getByText('Found in the order book: open')).toBeTruthy()
    expect(screen.getByTestId('view-orderbook')).toBeTruthy()
    // never a plain resend (rulings 5)
    for (const id of ['ticket-confirm', 'ticket-review', 'ticket-back']) {
      expect(screen.queryByTestId(id)).toBeNull()
    }
    expect(requests('placeorder')).toHaveLength(1)
  })

  test('an identical order already in the book is not reported as found (ruling 26)', async () => {
    await setup({
      'POST /api/v1/placeorder': { status: 502, contentType: 'text/html', body: 'Bad Gateway' },
      // a strategy's order 30 s before, the same contract, side, product and quantity
      'POST /api/v1/orderbook': book([row({ orderid: 'OLD1', quantity: 1, sec: -30 })]),
    })
    await open(RELIANCE)
    await toReview()
    await confirm()
    await pass(NO_REPLY_CHECK_MS)
    expect(screen.queryByText(/Found in the order book/)).toBeNull()
    expect(screen.getByText(NOT_FOUND)).toBeTruthy()
    expect(requests('placeorder')).toHaveLength(1)
  })

  test("the mode changed at confirm: the review reads the new mode's book, so an order already in it is not taken for this one", async () => {
    const notSent = expectLog('info', /\[orders\] place: the server is now in live mode, not sent$/)
    let mode: 'live' | 'analyze' = 'analyze'
    await setup({
      'POST /api/v1/analyzer': () => analyzer(mode),
      'POST /api/v1/placeorder': BAD_GATEWAY,
      // a strategy's LIVE order 30 s before, the same contract, side, product and quantity
      'POST /api/v1/orderbook': () =>
        book(mode === 'analyze' ? [] : [row({ orderid: 'LIVE1', quantity: 1, sec: -30 })]),
    })
    await open(RELIANCE)
    await toReview()
    expect(text('review-mode-badge')).toBe('ANALYZE')
    expect(requests('orderbook')).toHaveLength(1)
    mode = 'live'
    // the gate's reading is older than 5 s
    await pass(6_000)
    await confirm()
    expect(notSent).toHaveLength(1)
    expect(screen.getByText('The server is now in LIVE mode. Review again.')).toBeTruthy()
    // the sandbox's book is not the LIVE one: the review reads it again, and confirm waits
    expect(requests('orderbook')).toHaveLength(2)
    await pass(200)
    expect(disabled('ticket-confirm')).toBe(false)
    await confirm()
    expect(requests('placeorder')).toHaveLength(1)
    await pass(NO_REPLY_CHECK_MS)
    expect(screen.queryByText(/Found in the order book/)).toBeNull()
    expect(screen.getByText(NOT_FOUND)).toBeTruthy()
    expect(requests('placeorder')).toHaveLength(1)
  })

  test("the review reads the book afresh: the last ticket's order is not taken for this one", async () => {
    // A write only marks the cached book stale, and no screen refetches it: the last review's
    // book, from before the first order, is what the cache still holds.
    let placed = 0
    let bookHeld: Promise<void> | null = null
    let releaseBook = () => {}
    await setup({
      'POST /api/v1/placeorder': () => (++placed === 1 ? PLACED : BAD_GATEWAY),
      'POST /api/v1/orderbook': async () => {
        if (bookHeld) await bookHeld
        return book(placed > 0 ? [row({ orderid: '250408000989443', quantity: 1, sec: 1 })] : [])
      },
    })
    await open(RELIANCE)
    await toReview()
    await confirm()
    expect(screen.getByText('Order placed')).toBeTruthy()
    await press('ticket-done')

    // the same order again, inside reconcile's 120 s window
    bookHeld = new Promise<void>((resolve) => {
      releaseBook = resolve
    })
    await open(RELIANCE)
    await toReview()
    // the analyzer reading is under 5 s old, but confirm waits for the book
    expect(text('review-mode-badge')).toBe('LIVE')
    expect(disabled('ticket-confirm')).toBe(true)
    bookHeld = null
    await act(async () => releaseBook())
    await pass(10)
    expect(disabled('ticket-confirm')).toBe(false)
    await confirm()
    await pass(NO_REPLY_CHECK_MS)
    expect(screen.queryByText(/Found in the order book/)).toBeNull()
    expect(screen.getByText(NOT_FOUND)).toBeTruthy()
    expect(requests('placeorder')).toHaveLength(2)
  })

  test("a read still out from the last review is not joined: it was sent before that review's order", async () => {
    // A slow broker: the first review's read is still unanswered when its order is placed, and
    // when the next review opens. It holds the book as it stood before the first order.
    let placed = 0
    let reads = 0
    let answerFirst = () => {}
    await setup({
      'POST /api/v1/placeorder': () => (++placed === 1 ? PLACED : BAD_GATEWAY),
      'POST /api/v1/orderbook': () => {
        const reply = book(
          placed > 0 ? [row({ orderid: '250408000989443', quantity: 1, sec: 1 })] : [],
        )
        if (++reads > 1) return reply
        return new Promise<ScriptedReply>((resolve) => {
          answerFirst = () => resolve(reply)
        })
      },
    })
    await open(RELIANCE)
    await toReview()
    await pass(BOOK_WAIT_MS)
    expect(disabled('ticket-confirm')).toBe(false)
    await confirm()
    expect(screen.getByText('Order placed')).toBeTruthy()
    await press('ticket-done')

    await open(RELIANCE)
    await toReview()
    // this review sent a read of its own, after the first order, beside the one still out
    expect(requests('orderbook')).toHaveLength(2)
    // the first read is answered only now, with the book from before the first order
    await act(async () => answerFirst())
    await pass(10)
    expect(disabled('ticket-confirm')).toBe(false)
    await confirm()
    await pass(NO_REPLY_CHECK_MS)
    // the first order is in this review's book, so it is not taken for the second
    expect(screen.queryByText(/Found in the order book/)).toBeNull()
    expect(screen.getByText(NOT_FOUND)).toBeTruthy()
    expect(requests('placeorder')).toHaveLength(2)
  })

  test.each<[string, TicketParams, string, unknown[], string]>([
    ['an order', RELIANCE, '1', [row({ orderid: 'OLD1', quantity: 1, sec: -30 })], MAYBE_EARLIER],
    [
      'a split',
      NIFTY_FUT,
      '28',
      [
        row({ orderid: 'OLD2', symbol: FUT, exchange: 'NFO', quantity: 65, sec: -30 }),
        row({ orderid: 'OLD1', symbol: FUT, exchange: 'NFO', quantity: 1755, sec: -31 }),
      ],
      'Found 2 of 2 matching orders in the order book, but they may be earlier ones. Check the order book before trying again.',
    ],
  ])(
    '%s: a review book read that failed never reports a match as this order',
    async (_n, p, qty, earlier, copy) => {
      let sent = false
      await setup({
        'POST /api/v1/placeorder': () => {
          sent = true
          return BAD_GATEWAY
        },
        'POST /api/v1/splitorder': () => {
          sent = true
          return BAD_GATEWAY
        },
        // unreadable at the review; afterwards it shows identical orders from 30 s before
        'POST /api/v1/orderbook': () => (sent ? book(earlier) : 'throw'),
      })
      await open(p)
      await type('ticket-qty', qty)
      await toReview()
      // confirm waits while the read retries
      expect(disabled('ticket-confirm')).toBe(true)
      await pass(3_100)
      expect(disabled('ticket-confirm')).toBe(false)
      await confirm()
      await pass(2_100)
      expect(screen.queryByText(/Found in the order book/)).toBeNull()
      expect(screen.queryByText(/child orders in the order book/)).toBeNull()
      expect(screen.getByText(copy)).toBeTruthy()
      expect(requests(p === RELIANCE ? 'placeorder' : 'splitorder')).toHaveLength(1)
    },
  )

  test('confirm waits 5 s at most for the book; a read that lands after the send does not count', async () => {
    let sent = false
    let releaseBook = () => {}
    const earlier = book([row({ orderid: 'OLD1', quantity: 1, sec: -30 })])
    await setup({
      'POST /api/v1/placeorder': () => {
        sent = true
        return BAD_GATEWAY
      },
      'POST /api/v1/orderbook': () =>
        sent
          ? earlier
          : new Promise<ScriptedReply>((resolve) => {
              releaseBook = () => resolve(earlier)
            }),
    })
    await open(RELIANCE)
    await toReview()
    await pass(BOOK_WAIT_MS - 100)
    expect(disabled('ticket-confirm')).toBe(true)
    await pass(100)
    expect(disabled('ticket-confirm')).toBe(false)
    await confirm()
    // the review's read is answered only now, after the order went: it could hold that order
    await act(async () => releaseBook())
    await pass(2_100)
    expect(screen.queryByText(/Found in the order book/)).toBeNull()
    expect(screen.getByText(MAYBE_EARLIER)).toBeTruthy()
  })

  test('a check read goes out after the order, never joined to a read sent before it', async () => {
    let sent = false
    let reads = 0
    let answerPoll = () => {}
    await setup({
      'POST /api/v1/placeorder': () => {
        sent = true
        return BAD_GATEWAY
      },
      'POST /api/v1/orderbook': () => {
        const reply = book(
          sent ? [row({ orderid: 'N1', quantity: 1, status: 'open', sec: 1 })] : [],
        )
        // the second read is another screen's poll: sent before the order, answered late
        if (++reads !== 2) return reply
        return new Promise<ScriptedReply>((resolve) => {
          answerPoll = () => resolve(reply)
        })
      },
    })
    await open(RELIANCE)
    await toReview()
    // the Orders tab's poll goes out before the order, a plain read as useOrderbook makes
    const poll = (trading as Trading).orders.orderbook()
    await pass(10)
    await confirm()
    // the check's first read, at 2 s, then the poll's late answer: the book before the order
    await pass(2_100)
    await act(async () => {
      answerPoll()
      await poll
    })
    await pass(10)
    // the check read was a request of its own, sent after the order, so it found it at once
    expect(requests('orderbook')).toHaveLength(3)
    expect(screen.getByText('Found in the order book: open')).toBeTruthy()
  })

  test('a book that cannot be read says so, never "probably not placed"', async () => {
    let sent = false
    await setup({
      'POST /api/v1/placeorder': () => {
        sent = true
        return { status: 502, contentType: 'text/html', body: 'Bad Gateway' }
      },
      'POST /api/v1/orderbook': () => (sent ? 'throw' : book([])),
    })
    await open(RELIANCE)
    await toReview()
    await confirm()
    await pass(NO_REPLY_CHECK_MS)
    expect(
      screen.getByText("Couldn't check the order book. Check it before trying again."),
    ).toBeTruthy()
    expect(screen.queryByText(/not placed/)).toBeNull()
  })

  test("no reply: the check reads on past the server's 120 s broker timeout, and the hold stays", async () => {
    let sentAt: number | null = null
    await setup({
      'POST /api/v1/placeorder': () => {
        sentAt ??= Date.now()
        return new Promise<never>(() => {})
      },
      // the broker answers the server only 70 s after the send: the book lists it then
      'POST /api/v1/orderbook': () =>
        book(
          sentAt !== null && Date.now() >= sentAt + 70_000
            ? [row({ orderid: 'LATE1', quantity: 1, status: 'open', sec: 70 })]
            : [],
        ),
    })
    await open(RELIANCE)
    await toReview()
    await confirm()
    await pass(ENDPOINTS.placeorder.timeoutMs)
    expect(screen.getByText('Status unknown: checking order book')).toBeTruthy()
    expect(text('result-wait')).toBe(
      'The server may still be sending it to the broker, so this reads the order book for up to 2 minutes.',
    )
    // the reads at 2, 5 and 10 s (17 s after the timeout) find nothing: still checking
    await pass(17_100)
    expect(screen.queryByTestId('result-reconcile')).toBeNull()
    expect(screen.queryByText(NOT_FOUND)).toBeNull()
    // another ticket waits through the whole check
    await press('ticket-done')
    await closeSheet()
    await open(RELIANCE)
    await toReview()
    expect(text('review-wait')).toBe(OTHER_OUT)
    expect(disabled('ticket-confirm')).toBe(true)
    // the 20 s read finds nothing yet; the 30 s one, 67 s after the timeout, finds it
    await pass(20_000 + 30_000)
    expect(text('toast')).toBe('Found in the order book: open')
    expect(disabled('ticket-confirm')).toBe(false)
    expect(requests('placeorder')).toHaveLength(1)
  })

  test('a 500 from the server itself is checked for the 17 s the book lags, and never says "not placed"', async () => {
    await setup({
      'POST /api/v1/placeorder': { status: 500, body: { status: 'error', message: 'boom' } },
    })
    await open(RELIANCE)
    await toReview()
    await confirm()
    expect(screen.queryByTestId('result-wait')).toBeNull()
    await pass(2_100 + 5_000 + 10_000)
    expect(text('result-reconcile')).toBe(NOT_FOUND)
    expect(screen.queryByText(/not placed/)).toBeNull()
    expect(requests('orderbook').length).toBeLessThanOrEqual(4)
  })

  test('a split that got no reply reads on longer, and "Found 1 of 2" says more may follow', async () => {
    let sent = false
    await setup({
      'POST /api/v1/splitorder': () => {
        sent = true
        return BAD_GATEWAY
      },
      'POST /api/v1/orderbook': () =>
        book(
          sent
            ? [row({ orderid: 'C1', symbol: FUT, exchange: 'NFO', quantity: 1755, sec: 1 })]
            : [],
        ),
    })
    await open(NIFTY_FUT)
    await type('ticket-qty', '28')
    await toReview()
    await confirm()
    // 127 s, and 30 s for the children the server may still be placing
    expect(text('result-wait')).toContain('up to 3 minutes')
    await pass(NO_REPLY_CHECK_MS)
    expect(screen.queryByTestId('result-reconcile')).toBeNull()
    await pass(30_000)
    expect(text('result-reconcile')).toBe(
      'Found 1 of 2 child orders in the order book. The server may still be sending the rest, so check the order book before placing any again.',
    )
    expect(requests('splitorder')).toHaveLength(1)
  })
})

describe('the sheet while the order is out', () => {
  /** A placeorder that answers when `release` is called. */
  const heldPlace = (reply: ScriptedReply) => {
    const held = { release: () => {} }
    const route: Route = () =>
      new Promise<ScriptedReply>((resolve) => {
        held.release = () => resolve(reply)
      })
    return { held, route }
  }

  test("it is held while the order is on its way: iOS refuses the dismissal, Android's back does nothing", async () => {
    const { held, route } = heldPlace(PLACED)
    const back = jest.spyOn(BackHandler, 'addEventListener')
    await setup({ 'POST /api/v1/placeorder': route })
    await open(RELIANCE)
    await toReview()
    expect(mockPreventRemove).toHaveBeenLastCalledWith(false, expect.any(Function))
    expect(back).not.toHaveBeenCalled()

    await confirm()
    expect(mockPreventRemove).toHaveBeenLastCalledWith(true, expect.any(Function))
    // a dismissal the stack refused says why
    const refusedCb = mockPreventRemove.mock.calls.at(-1)?.[1] as () => void
    await act(async () => refusedCb())
    expect(text('toast')).toBe(HOLD_COPY)
    // the back button is consumed
    expect(back).toHaveBeenCalledWith('hardwareBackPress', expect.any(Function))
    const onBack = back.mock.calls.at(-1)?.[1] as () => boolean
    let consumed = false
    await act(async () => {
      consumed = onBack()
    })
    expect(consumed).toBe(true)
    const sub = back.mock.results.at(-1)?.value as { remove: () => void }
    const removed = jest.spyOn(sub, 'remove')

    await act(async () => held.release())
    await pass(10)
    expect(screen.getByText('Order placed')).toBeTruthy()
    expect(mockPreventRemove).toHaveBeenLastCalledWith(false, expect.any(Function))
    expect(removed).toHaveBeenCalledTimes(1)
  })

  test('gone mid-send: the outcome shows as a toast, and no other ticket sends until it is known', async () => {
    const { held, route } = heldPlace(PLACED)
    await setup({ 'POST /api/v1/placeorder': route }, { live: true })
    await open(RELIANCE)
    const expectSpy = jest.spyOn((trading as Trading).eventWatch, 'expect')
    await toReview()
    await confirm()
    expect(requests('placeorder')).toHaveLength(1)
    await closeSheet()
    expect(text('toast')).toBe(STILL_SENDING)

    // opened again from depth: its own guard knows nothing of the first order
    await open(RELIANCE)
    await toReview()
    expect(text('review-wait')).toBe(OTHER_OUT)
    expect(disabled('ticket-confirm')).toBe(true)

    const reads = requests('orderbook').length
    await act(async () => held.release())
    await pass(10)
    expect(text('toast')).toBe('Order placed: 250408000989443')
    // on iOS that toast is beneath this sheet, so the sheet says it too
    expect(text('review-earlier')).toBe(earlierOutcome('Order placed: 250408000989443'))
    // the gone sheet's order still counts as the app's own (T11)
    expect(expectSpy).toHaveBeenCalledWith('250408000989443')
    expect(screen.queryByTestId('review-wait')).toBeNull()
    // this review read the book while that order was out: it reads it again, and confirm waits
    await pass(1_000)
    expect(requests('orderbook')).toHaveLength(reads + 1)
    expect(disabled('ticket-confirm')).toBe(false)
    expect(requests('placeorder')).toHaveLength(1)
  })

  test("Done during the check: the waiting ticket shows the earlier order's outcome, and reads the book again", async () => {
    let firstSent: number | null = null
    await setup({
      'POST /api/v1/placeorder': () => {
        firstSent ??= Date.now()
        return BAD_GATEWAY
      },
      // the broker lists the first order a second after it went; the second never shows
      'POST /api/v1/orderbook': () =>
        book(
          firstSent !== null && Date.now() >= firstSent + 1_000
            ? [row({ orderid: 'N1', quantity: 1, status: 'open', sec: 1 })]
            : [],
        ),
    })
    await open(RELIANCE)
    await toReview()
    await confirm()
    expect(screen.getByText('Status unknown: checking order book')).toBeTruthy()
    // Done is allowed during the check, and the sheet goes
    await press('ticket-done')
    expect(mockRouter.back).toHaveBeenCalledTimes(1)
    await closeSheet()

    // opened again: its review reads the book before the broker lists the first order
    await open(RELIANCE)
    await toReview()
    expect(text('review-wait')).toBe(OTHER_OUT)
    expect(disabled('ticket-confirm')).toBe(true)
    expect(screen.queryByTestId('review-earlier')).toBeNull()

    // the check finds the first order: its toast is beneath this sheet on iOS, so the sheet says it
    await pass(2_100)
    expect(text('toast')).toBe('Found in the order book: open')
    expect(text('review-earlier')).toBe(earlierOutcome('Found in the order book: open'))
    expect(screen.queryByTestId('review-wait')).toBeNull()
    expect(disabled('ticket-confirm')).toBe(false)

    // the book was read again once the first order's outcome was known, so it is not this one
    await confirm()
    await pass(NO_REPLY_CHECK_MS)
    expect(screen.queryByText(/Found in the order book/)).toBeNull()
    expect(screen.queryByText(MAYBE_EARLIER)).toBeNull()
    expect(screen.getByText(NOT_FOUND)).toBeTruthy()
    expect(requests('placeorder')).toHaveLength(2)
  })

  test('an outcome only the toast carried shows at the next review, once', async () => {
    const { held, route } = heldPlace(PLACED)
    await setup({ 'POST /api/v1/placeorder': route })
    await open(RELIANCE)
    await toReview()
    await confirm()
    await closeSheet()
    // the outcome lands with no ticket open: a sheet presented over the shell (the instrument
    // sheet) would hide its toast on iOS
    await act(async () => held.release())
    await pass(10)
    expect(text('toast')).toBe('Order placed: 250408000989443')

    await open(RELIANCE)
    expect(screen.queryByTestId('review-earlier')).toBeNull()
    await toReview()
    expect(text('review-earlier')).toBe(earlierOutcome('Order placed: 250408000989443'))
    // still there when this ticket comes back to review
    await press('ticket-back')
    await toReview()
    expect(text('review-earlier')).toBe(earlierOutcome('Order placed: 250408000989443'))

    // a later ticket does not show it again
    await open(RELIANCE)
    await toReview()
    expect(screen.queryByTestId('review-earlier')).toBeNull()
  })

  test('gone mid-send with an unknown outcome: the check still runs, and its result shows as a toast', async () => {
    const { held, route } = heldPlace({
      status: 502,
      contentType: 'text/html',
      body: 'Bad Gateway',
    })
    let sent = false
    await setup({
      'POST /api/v1/placeorder': (req) => {
        sent = true
        return (route as (r: ScriptedRequest) => Promise<ScriptedReply>)(req)
      },
      'POST /api/v1/orderbook': () =>
        book(sent ? [row({ orderid: 'N1', quantity: 1, status: 'open', sec: 1 })] : []),
    })
    await open(RELIANCE)
    await toReview()
    await confirm()
    await closeSheet()
    await act(async () => held.release())
    await pass(10)
    expect(text('toast')).toBe('Status unknown: checking order book')

    // another ticket waits through the check too
    await open(RELIANCE)
    await toReview()
    expect(disabled('ticket-confirm')).toBe(true)
    expect(text('review-wait')).toBe(OTHER_OUT)

    await pass(2_100)
    expect(text('toast')).toBe('Found in the order book: open')
    expect(text('review-earlier')).toBe(earlierOutcome('Found in the order book: open'))
    expect(disabled('ticket-confirm')).toBe(false)
    expect(requests('placeorder')).toHaveLength(1)
  })
})

describe('Semi-Auto', () => {
  test('a queued reply shows the queued copy, the link opens the Action Center', async () => {
    await setup({
      'POST /api/v1/placeorder': ok({
        status: 'success',
        message: 'Order queued for approval in Action Center',
        mode: 'semi_auto',
        pending_order_id: 12,
      }),
    })
    await open(RELIANCE)
    await toReview()
    await confirm()
    expect(screen.getByText('Queued for approval in the web Action Center')).toBeTruthy()
    expect(screen.queryByText('Order placed')).toBeNull()
    expect(useConnection.getState().semiAutoSeen).toBe(true)
    await press('open-action-center')
    expect(Linking.openURL).toHaveBeenCalledWith(`${ORIGIN}/action-center`)
  })
})

describe('Create GTT', () => {
  test('shown when the server serves GTT here; it opens the GTT ticket over this one, so Back returns here', async () => {
    await setup({}, { caps: { ...CAPS, features: { 'gtt:zerodha:live': true } } })
    useConnection.getState().set({ analyzer: 'live' })
    await open({ ...NIFTY_FUT, action: 'SELL' })
    await type('ticket-qty', '3')
    expect(text('ticket-gtt')).toBe('Create GTT')
    await press('ticket-gtt')
    // the side and the quantity in units, as the GTT ticket's link takes them
    expect(mockRouter.push).toHaveBeenCalledWith(
      `/gtt/new?exchange=NFO&symbol=${FUT}&action=SELL&quantity=195`,
    )
    expect(mockRouter.replace).not.toHaveBeenCalled()
    expect(requests('gttorderbook')).toHaveLength(0)
  })

  test('hidden while support is not known, and where the broker has no GTT', async () => {
    await setup()
    await open(RELIANCE)
    expect(screen.queryByTestId('ticket-gtt')).toBeNull()

    await cleanup()
    if (services) disposeServices(services)
    view = null
    await setup({}, { caps: { ...CAPS, features: { 'gtt:zerodha:live': false } } })
    useConnection.getState().set({ analyzer: 'live' })
    await open(RELIANCE)
    expect(screen.getByTestId('ticket-review')).toBeTruthy()
    expect(screen.queryByTestId('ticket-gtt')).toBeNull()
    expect(requests('gttorderbook')).toHaveLength(0)
  })
})

describe('order events', () => {
  test('a placed order with zerodha live is handed to eventWatch.expect', async () => {
    await setup({}, { live: true })
    await open(RELIANCE)
    const spy = jest.spyOn((trading as Trading).eventWatch, 'expect')
    await toReview()
    await confirm()
    expect(spy).toHaveBeenCalledWith('250408000989443')
  })

  test('with the feed not live it is not', async () => {
    await setup()
    await open(RELIANCE)
    const spy = jest.spyOn((trading as Trading).eventWatch, 'expect')
    await toReview()
    await confirm()
    expect(screen.getByText('Order placed')).toBeTruthy()
    expect(spy).not.toHaveBeenCalled()
  })
})

// The v3 ticket's look, pinned to the Paper board "Order ticket / Live light" and "/ Live dark"
// (file "OpenAlgo Mobile v3"). If the board changes, change both.
describe('the v3 ticket look', () => {
  test('Live dark', () => {
    expect(ticketLook('dark')).toEqual({
      canvas: '#040404',
      sheet: '#171717',
      line: '#1e1e1e',
      lineStrong: '#3d3d3d',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      buy: '#5ea1ff',
      sell: '#fe973b',
    })
  })

  test('Live light', () => {
    expect(ticketLook('light')).toEqual({
      canvas: '#f5f5f5',
      sheet: '#ffffff',
      line: '#e3e3e3',
      lineStrong: '#cacaca',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
      buy: '#1957d2',
      sell: '#c14900',
    })
  })
})
