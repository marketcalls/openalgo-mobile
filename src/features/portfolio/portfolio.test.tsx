import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native'
import { Alert, type AlertButton, Dimensions, Linking, Pressable, StyleSheet } from 'react-native'
import { type EdgeInsets, SafeAreaInsetsContext } from 'react-native-safe-area-context'
import PortfolioTab from '~/app/(app)/(tabs)/portfolio'
import type { DeviceScope } from '~/core/auth/contract'
import type { Capabilities } from '~/core/capabilities/gates'
import { usePrefs } from '~/core/config/prefs'
import { createProfileRepo, type ServerProfile } from '~/core/config/profile'
import { qk } from '~/core/query/keys'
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
import type { PositionRow } from '~/market/books/schemas'
import { LiveRiskNoticeHost } from '~/market/components/LiveRiskNotice'
import { chartHref, ticketHref } from '~/market/links'
import { VIEW_ONLY_REASON } from '~/market/tradeAccess'
import { TradingProvider } from '~/market/trading'
import { ToastHost } from '~/ui/Toast'
import { buildTheme } from '~/ui/theme'
import funds from '../../../test/fixtures/openalgo-docs/funds.json'
import holdings from '../../../test/fixtures/openalgo-docs/holdings.json'
import { expectLog, keepExpectedLogs } from '../../../test/helpers/consoleLogs'
import { type Route, type ScriptedReply, scriptedFetch } from '../../../test/helpers/fakeFetch'
import { fakeSockets } from '../../../test/helpers/fakeSocket'
import { memoryKV } from '../../../test/helpers/memoryKV'
import { bearerOf, signedIn } from '../../../test/helpers/signedIn'
import { freshInks, fundsLook, staleInks } from './components/FundsView'
import { holdingRowLook } from './components/HoldingRow'
import { closedInks, positionRowLook } from './components/PositionRow'
import { rowSheetLook } from './components/RowSheets'
import { CLOSE_ALL_OUT, CLOSE_OUT, usePositionWrites } from './index'
import { portfolioLook, totalPnlSize } from './screens/PortfolioScreen'

jest.mock('~/core/realtime/useScreenActive', () => ({ useScreenActive: () => true }))
const mockRouter = { back: jest.fn(), push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() }
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => ({}),
}))
jest.mock('expo-local-authentication', () => ({
  SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
  authenticateAsync: jest.fn(),
  getEnrolledLevelAsync: jest.fn(),
}))

const ORIGIN = 'https://algo.example.com'
const PID = 'p0123456789ab'
// A Tuesday, 09:30 IST: NSE is open.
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

const ok = (body: unknown): ScriptedReply => ({ status: 200, body })
const analyzer = (mode: 'live' | 'analyze') =>
  ok({ status: 'success', data: { mode, analyze_mode: mode === 'analyze', total_logs: 0 } })

/** A positionbook row as the stock server sends it (strings, as the docs show). */
const pos = (o: Record<string, unknown> = {}) => ({
  symbol: 'RELIANCE',
  exchange: 'NSE',
  product: 'CNC',
  quantity: '10',
  average_price: '100',
  ltp: '101',
  pnl: '9',
  ...o,
})
const posBook = (rows: unknown[]) => ok({ status: 'success', data: rows })
/** An orderbook row as the stock server sends it. */
const order = (o: Record<string, unknown> = {}) => ({
  action: 'SELL',
  symbol: 'RELIANCE',
  exchange: 'NSE',
  orderid: 'X1',
  product: 'CNC',
  quantity: '10',
  price: 0,
  pricetype: 'MARKET',
  order_status: 'open',
  trigger_price: 0,
  timestamp: '24-Nov-2026 09:30:01',
  ...o,
})
const orderBook = (rows: unknown[]) =>
  ok({ status: 'success', data: { orders: rows, statistics: {} } })
/** Every read of a check after no reply (`NO_REPLY_DELAYS_MS`, 127 s), and a little more. */
const NO_REPLY_CHECK_MS = 127_500

const BASE_ROUTES: Record<string, Route> = {
  'POST /api/v1/funds': ok(funds),
  'POST /api/v1/analyzer': analyzer('live'),
  'POST /api/v1/multiquotes': ok({ status: 'success', results: [] }),
  'POST /api/v1/positionbook': posBook([pos()]),
  'POST /api/v1/holdings': ok(holdings),
  'POST /api/v1/orderbook': orderBook([]),
}

let services: Services | null = null
let fetchFake = scriptedFetch({})
/** The access token the last setup signed in with. */
let bearer = ''
const INSETS: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 }

async function setup(
  routes: Record<string, Route> = {},
  o: { scopes?: readonly DeviceScope[] } = {},
) {
  // The device's sign-in, as onboarding leaves it (device-only design 8.1).
  const seed = signedIn(PROFILE, o.scopes ? { scopes: o.scopes } : {})
  bearer = seed.accessToken
  fetchFake = scriptedFetch({ ...BASE_ROUTES, ...routes })
  const kv = memoryKV({
    [`oa.${PID}.hasDevice`]: '1',
    [`oa.${PID}.caps`]: JSON.stringify(CAPS),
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

const pass = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms)
  })

/** What the chart does: a close of its own, through the feature's index, tagged 'mobile-chart'. */
/** Another screen's position writes (the chart's): its own submit guard and session owner. */
function ChartClose() {
  const w = usePositionWrites()
  const row = { symbol: 'RELIANCE', exchange: 'NSE', product: 'CNC', quantity: 10 } as PositionRow
  return (
    <>
      <Pressable
        testID="chart-close"
        onPress={() => w.closeOne(row, { strategy: 'mobile-chart' })}
      />
      <Pressable testID="other-close-all" onPress={() => w.closeAll(1)} />
    </>
  )
}

async function show(o: { chart?: boolean } = {}) {
  if (!services) throw new Error('setup first')
  await render(
    <SafeAreaInsetsContext.Provider value={INSETS}>
      <ServicesProvider value={services}>
        <TradingProvider now={Date.now}>
          <QueryClientProvider client={services.queryClient}>
            <TickStoreContext.Provider value={services.store}>
              <LiveContext.Provider
                value={{
                  realtime: services.realtime,
                  polling: services.polling,
                  store: services.store,
                }}
              >
                <PortfolioTab />
                {o.chart ? <ChartClose /> : null}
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
  await pass(10)
}

const press = async (id: string) => {
  await fireEvent.press(screen.getByTestId(id))
  await pass(10)
}
/** The open sheet's Modal: its onDismiss is iOS's, which the jest Modal never runs itself. */
const sheetModal = () => {
  const m = screen.container.queryAll((n) => typeof n.props.onDismiss === 'function')[0]
  if (!m) throw new Error('no sheet')
  return m.props as { onDismiss: () => void }
}
/**
 * Opens a sheet with `opener` and picks `action` in it: the sheet goes first (on iOS once it is
 * dismissed), then the pick acts.
 */
async function pick(opener: string, action: string) {
  await press(opener)
  const m = sheetModal()
  await press(action)
  await act(async () => m.onDismiss())
  await pass(10)
}
/** Close from the position's sheet. */
const closeRow = (id = 'NSE-RELIANCE-CNC') => pick(`pos-row-${id}`, `pos-close-${id}`)
/** Close all from the positions' overflow. */
const closeAll = () => pick('pf-more', 'pf-close-all')
/** A sheet opened only to look: closed again with its own close button. */
async function dismissSheet(id: string) {
  const m = sheetModal()
  await press(`${id}-close`)
  await act(async () => m.onDismiss())
  await pass(10)
}
const requests = (id: string) => fetchFake.calls.filter((c) => c.url.endsWith(`/api/v1/${id}`))
const bodyOf = (id: string, i = 0) => requests(id)[i]?.body as Record<string, unknown>
const textOf = (n: unknown): string =>
  typeof n === 'string' ? n : ((n as { children?: unknown[] }).children ?? []).map(textOf).join('')
const text = (id: string) => textOf(screen.getByTestId(id))
const tick = async (key: string, ltp: number) => {
  services?.store.put(key, { ltp }, 'ws')
  await pass(50)
}

const HARNESS_LOGS = {
  info: / INFO \[(http\] \w+ (\d{3}|failed|timeout) \d+ms|ws\] state \w+)$/,
  warn: / WARN \[ws\] no auth_ok in time$/,
}

let asked: { title: string; body?: string; ok?: string; keep?: string }[] = []

beforeEach(() => {
  jest.useFakeTimers({ now: T0 })
  useConnection.getState().reset()
  // acked on an earlier order (the notice's own tests: market/orders/liveRisk.test.ts, ticket)
  usePrefs.setState({ liveRiskAck: true })
  asked = []
  jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined)
  jest.spyOn(Alert, 'alert').mockImplementation((title, body, buttons?: AlertButton[]) => {
    asked.push({
      title: String(title),
      body: body ?? undefined,
      ok: buttons?.[1]?.text,
      keep: buttons?.[0]?.text,
    })
    buttons?.find((x) => x.style !== 'cancel')?.onPress?.()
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
  jest.clearAllMocks()
  jest.restoreAllMocks()
  jest.useRealTimers()
})

describe('positions', () => {
  test('a tick on RELIANCE updates the row and the total with no refetch', async () => {
    await setup({
      'POST /api/v1/positionbook': posBook([
        pos(),
        pos({
          symbol: 'YESBANK',
          product: 'MIS',
          quantity: '-104',
          average_price: '17.2',
          ltp: '17.2',
          pnl: '0',
        }),
      ]),
    })
    await show()
    expect(text('pos-pnl-NSE-RELIANCE-CNC')).toBe('+₹9.00')
    const reads = requests('positionbook').length
    await tick('NSE:RELIANCE', 105)
    expect(text('pos-pnl-NSE-RELIANCE-CNC')).toBe('+₹50.00')
    expect(text('pos-ltp-NSE-RELIANCE-CNC')).toBe('105.00')
    expect(text('pf-total-pnl')).toBe('+₹50.00')
    await tick('NSE:YESBANK', 17.31)
    expect(text('pf-total-pnl')).toBe('+₹38.56')
    expect(requests('positionbook')).toHaveLength(reads)
  })

  test('a row without a symbol is dropped and counted', async () => {
    await setup({ 'POST /api/v1/positionbook': posBook([pos(), pos({ symbol: undefined })]) })
    await show()
    expect(text('books-dropped')).toBe('1 row could not be read')
    expect(screen.getByTestId('pos-row-NSE-RELIANCE-CNC')).toBeTruthy()
  })

  test("a row opens its sheet; the sheet's Chart opens the chart once the sheet has gone", async () => {
    await setup()
    await show()
    // no order button on the row itself
    expect(screen.queryByTestId('pos-close-NSE-RELIANCE-CNC')).toBeNull()
    await press('pos-row-NSE-RELIANCE-CNC')
    expect(text('pos-sheet-qty')).toBe('10')
    expect(text('pos-sheet-avg')).toBe('100.00')
    // the book gave no percentage, and no tick has come to count one
    expect(text('pos-sheet-pnl')).toBe('+₹9.00')
    const m = sheetModal()
    await press('pos-chart-NSE-RELIANCE-CNC')
    expect(mockRouter.push).not.toHaveBeenCalled()
    await act(async () => m.onDismiss())
    expect(mockRouter.push).toHaveBeenCalledWith(chartHref('NSE', 'RELIANCE'))
    expect(screen.queryByTestId('pos-sheet')).toBeNull()
  })

  test("each order button takes its side's colour: a long's Close is a SELL, its Add a BUY", async () => {
    const { trade } = buildTheme('dark')
    const bg = (id: string) =>
      (StyleSheet.flatten(screen.getByTestId(id).props.style) as { backgroundColor?: string })
        .backgroundColor
    await setup({
      'POST /api/v1/positionbook': posBook([
        pos(),
        pos({ symbol: 'ITC', product: 'MIS', quantity: '-5', average_price: '400' }),
      ]),
    })
    await show()
    await press('pos-row-NSE-RELIANCE-CNC')
    expect(text('pos-close-NSE-RELIANCE-CNC')).toBe('Close (SELL 10)')
    expect(bg('pos-close-NSE-RELIANCE-CNC')).toBe(trade.sell)
    expect(text('pos-add-NSE-RELIANCE-CNC')).toBe('Add (BUY)')
    expect(bg('pos-add-NSE-RELIANCE-CNC')).toBe(trade.buy)
    await dismissSheet('pos-sheet')
    await press('pos-row-NSE-ITC-MIS')
    expect(text('pos-close-NSE-ITC-MIS')).toBe('Close (BUY 5)')
    expect(bg('pos-close-NSE-ITC-MIS')).toBe(trade.buy)
    // Add opens the ticket on the position's side and product
    await pick('pos-row-NSE-ITC-MIS', 'pos-add-NSE-ITC-MIS')
    expect(mockRouter.push).toHaveBeenLastCalledWith(
      ticketHref({ exchange: 'NSE', symbol: 'ITC', action: 'SELL', product: 'MIS' }),
    )
  })

  test('a closed row has no Close or Add; with nothing open there is no Close all', async () => {
    await setup({ 'POST /api/v1/positionbook': posBook([pos({ quantity: '0' })]) })
    await show()
    expect(text('pf-open-count')).toBe('0 open')
    expect(screen.queryByTestId('pf-more')).toBeNull()
    await press('pos-row-NSE-RELIANCE-CNC')
    expect(screen.queryByTestId('pos-close-NSE-RELIANCE-CNC')).toBeNull()
    expect(screen.queryByTestId('pos-add-NSE-RELIANCE-CNC')).toBeNull()
    expect(screen.getByTestId('pos-chart-NSE-RELIANCE-CNC')).toBeTruthy()
  })

  test("a position's sheet draws the v3 look: figures in their box, P&L green or red, notes in text 2", async () => {
    const look = rowSheetLook('dark')
    await setup({
      'POST /api/v1/positionbook': posBook([
        pos(),
        pos({
          symbol: 'ITC',
          product: 'MIS',
          quantity: '-5',
          average_price: '400',
          ltp: '404',
          pnl: '-20',
        }),
      ]),
    })
    await show()
    await press('pos-row-NSE-RELIANCE-CNC')
    expect(screen.getByTestId('pos-sheet-title')).toHaveStyle({ color: look.text })
    expect(text('pos-sheet-subtitle')).toBe('NSE · CNC')
    expect(screen.getByTestId('pos-sheet-subtitle')).toHaveStyle({ color: look.text2 })
    expect(screen.getByTestId('sheet-figures')).toHaveStyle({
      backgroundColor: look.canvas,
      borderColor: look.line,
    })
    expect(screen.getByTestId('pos-sheet-qty')).toHaveStyle({ color: look.text })
    expect(screen.getByTestId('pos-sheet-pnl')).toHaveStyle({ color: look.profit })
    await dismissSheet('pos-sheet')
    await press('pos-row-NSE-ITC-MIS')
    expect(screen.getByTestId('pos-sheet-pnl')).toHaveStyle({ color: look.loss })
    await dismissSheet('pos-sheet')
    await press('pf-more')
    expect(screen.getByTestId('pf-more-note')).toHaveStyle({ color: look.text2 })
  })

  test('a row draws the v3 look: P&L green or red, a closed row quieter but never faded', async () => {
    const look = positionRowLook('dark')
    await setup({
      'POST /api/v1/positionbook': posBook([
        pos(),
        pos({
          symbol: 'ITC',
          product: 'MIS',
          quantity: '-5',
          average_price: '400',
          ltp: '404',
          pnl: '-20',
        }),
        pos({ symbol: 'YESBANK', product: 'MIS', quantity: '0', ltp: '17.2', pnl: '0' }),
      ]),
    })
    await show()
    expect(screen.getByTestId('pos-pnl-NSE-RELIANCE-CNC')).toHaveStyle({ color: look.profit })
    expect(screen.getByTestId('pos-pnl-NSE-ITC-MIS')).toHaveStyle({ color: look.loss })
    expect(screen.getByTestId('pos-qty-NSE-RELIANCE-CNC')).toHaveStyle({ color: look.text2 })
    // a closed row keeps every text at 4.5:1: quieter colours, no 60% fade
    const closed = closedInks(look)
    expect(screen.getByTestId('pos-pnl-NSE-YESBANK-MIS')).toHaveStyle({ color: closed.flat })
    expect(screen.getByTestId('pos-qty-NSE-YESBANK-MIS')).toHaveStyle({ color: closed.figure })
    const row = StyleSheet.flatten(screen.getByTestId('pos-row-NSE-YESBANK-MIS').props.style) as {
      opacity?: number
    }
    expect(row.opacity ?? 1).toBe(1)
  })

  // v3 board "Portfolio / Live dark": the body on the surface, the Tabs strip (the current tab over
  // the accent underline, the rest in text 2, every tab a 44 dp target), and the summary on the
  // canvas, ruled off below: the caption in text 3, the total green or red, the open count in
  // text 2 under it, More a 44 dp target at the right.
  test('the tab follows the board: the Tabs strip, the summary on the canvas, More at 44 dp', async () => {
    const look = portfolioLook('dark')
    await setup()
    await show()
    const flat = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style)
    expect(flat('portfolio-screen').backgroundColor).toBe(look.surface)
    expect(flat('pf-segments')).toMatchObject({
      borderBottomColor: look.line,
      borderBottomWidth: 1,
    })
    expect(flat('pf-seg-positions')).toMatchObject({ borderBottomColor: look.accent })
    expect(flat('pf-seg-holdings')).toMatchObject({ borderBottomColor: 'transparent' })
    expect(flat('pf-seg-positions-label')).toMatchObject({ color: look.text, fontSize: 14 })
    expect(flat('pf-seg-holdings-label')).toMatchObject({ color: look.text2, fontSize: 14 })
    for (const id of ['positions', 'holdings', 'funds']) {
      expect(flat(`pf-seg-${id}`).minHeight).toBeGreaterThanOrEqual(44)
      expect(flat(`pf-seg-${id}`).minWidth).toBeGreaterThanOrEqual(44)
    }
    expect(flat('pf-summary')).toMatchObject({
      backgroundColor: look.canvas,
      borderBottomColor: look.line,
      borderBottomWidth: 1,
    })
    expect(flat('pf-total-caption')).toMatchObject({ color: look.text3 })
    expect(flat('pf-total-pnl')).toMatchObject({ color: look.profit, fontSize: 30 })
    expect(text('pf-open-count')).toBe('1 open')
    expect(flat('pf-open-count')).toMatchObject({ color: look.text2 })
    expect(flat('pf-more')).toMatchObject({ width: 44, height: 44 })
    // a loss turns the total red
    await tick('NSE:RELIANCE', 90)
    expect(text('pf-total-pnl')).toBe('-₹100.00')
    expect(flat('pf-total-pnl')).toMatchObject({ color: look.loss })
  })

  // The total P&L stays one line, whole, on a 360 dp phone at the OS font scale 1.0 and 1.3 (review
  // 2026-12-21: the v3 total is 30 in the mono face, so a lakh-sized loss, -₹12,34,567.89, broke
  // inside the figure at 1.3). It shrinks to fit, and no further than it still reads.
  // React Native 0.88 runs only the new architecture, whose layout parses minimumFontScale but never
  // reads it (review 2026-12-22): a total left to adjustsFontSizeToFit had no floor. So the tab
  // reckons the total's size itself, and these tests read the size it passes.
  // RNTL lays nothing out, so a text's width is reckoned from its glyphs' advances: every glyph of
  // the mono face is 0.602 em (Menlo, measured with CoreText 2026-12-21; Android's monospace is
  // 0.600 em); the rupee sign, which Menlo lacks, falls back to a narrower glyph (0.520 em, 0.553
  // bold), so 0.602 bounds it. The tracking (-0.02 em) narrows the figure and is left out.
  describe.each([1, 1.3])('the total P&L at 360 dp and font scale %s', (scale) => {
    const MONO_EM = 0.602
    const WIDTH = 360
    /** The least the total is drawn at, in dp: the holdings' figures are 16. */
    const FLOOR = 16
    type Box = {
      paddingLeft: number
      paddingRight: number
      gap: number
      width: number
      fontSize: number
    }
    const flat = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style) as Box
    /** The room beside More: the line less the summary's padding, More's 44 and the gap between. */
    const roomOf = () => {
      const summary = flat('pf-summary')
      return (
        WIDTH - summary.paddingLeft - summary.paddingRight - flat('pf-more').width - summary.gap
      )
    }
    const mockWindow = () =>
      jest.spyOn(Dimensions, 'get').mockImplementation(() => ({
        width: WIDTH,
        height: 740,
        scale: 3,
        fontScale: scale,
      }))
    test.each([
      ["the review's lakh-sized loss", '-1234567.89', '-₹12,34,567.89'],
      ['a crore-sized loss', '-12345678.9', '-₹1,23,45,678.90'],
      ['a hundred-crore profit', '1234567890.12', '+₹1,23,45,67,890.12'],
    ])('%s, %s: one line, whole, shrunk no further than it reads', async (_, pnl, shown) => {
      mockWindow()
      await setup({ 'POST /api/v1/positionbook': posBook([pos({ pnl })]) })
      await show()
      expect(text('pf-total-pnl')).toBe(shown)
      const total = screen.getByTestId('pf-total-pnl')
      // one line, never broken inside the figure; the size is the tab's own (React Native's shrink
      // to fit has no floor on the new architecture)
      expect(total.props.numberOfLines).toBe(1)
      expect(total.props.adjustsFontSizeToFit).toBeUndefined()
      expect(total.props.minimumFontScale).toBeUndefined()
      const room = roomOf()
      // before the summary is laid out it reckons from the window, after from the stats' own width:
      // the same here, and either way the whole figure fits at the size it is drawn at, which reads
      for (const phase of ['window', 'laid out']) {
        if (phase === 'laid out') {
          await fireEvent(screen.getByTestId('pf-total-stats'), 'layout', {
            nativeEvent: { layout: { x: 0, y: 0, width: room, height: 64 } },
          })
        }
        const size = flat('pf-total-pnl').fontSize * scale
        // at the size it is drawn at the whole figure fits: nothing of it is cut
        expect([phase, shown, shown.length * MONO_EM * size <= room]).toEqual([phase, shown, true])
        // and the size it shrinks to still reads: at least its floor, 0.6 of its 30 (18 dp at 1.0)
        expect(size).toBeGreaterThanOrEqual(FLOOR)
        expect(size).toBeGreaterThanOrEqual(30 * 0.6 * scale)
        expect(flat('pf-total-pnl').fontSize).toBe(totalPnlSize(shown, room, scale))
      }
    })

    test('a figure too long for the line takes the floor and stays one line', async () => {
      mockWindow()
      await setup({ 'POST /api/v1/positionbook': posBook([pos({ pnl: '-123456789012345.6' })]) })
      await show()
      const shown = text('pf-total-pnl')
      expect(shown).toBe('-₹12,34,56,78,90,12,345.60')
      expect(shown.length * MONO_EM * 30 * 0.6 * scale).toBeGreaterThan(roomOf())
      expect(flat('pf-total-pnl').fontSize).toBeCloseTo(18, 6)
      expect(screen.getByTestId('pf-total-pnl').props.numberOfLines).toBe(1)
    })
  })

  test('a view-only phone: Close, Add and Close all are disabled, each with the reason', async () => {
    await setup({}, { scopes: ['read:market', 'read:account'] })
    await show()
    await press('pos-row-NSE-RELIANCE-CNC')
    expect(text('view-only-note')).toBe(VIEW_ONLY_REASON)
    expect(screen.getByTestId('pos-close-NSE-RELIANCE-CNC')).toBeDisabled()
    expect(screen.getByTestId('pos-add-NSE-RELIANCE-CNC')).toBeDisabled()
    // reading stays open
    expect(screen.getByTestId('pos-chart-NSE-RELIANCE-CNC')).toBeEnabled()
    await dismissSheet('pos-sheet')
    await press('pf-more')
    expect(text('view-only-note')).toBe(VIEW_ONLY_REASON)
    expect(screen.getByTestId('pf-close-all')).toBeDisabled()
    await press('pf-close-all')
    expect(asked).toHaveLength(0)
  })

  test('in polling mode the positions are read every 5 s', async () => {
    await setup()
    await show()
    const reads = requests('positionbook').length
    await pass(5_100)
    expect(requests('positionbook').length).toBeGreaterThan(reads)
  })
})

describe('close one', () => {
  const placed = ok({ status: 'success', orderid: '250408000989443' })

  test('the confirm names the position; the body follows C3 with the row product, at market; it goes once', async () => {
    await setup({ 'POST /api/v1/placesmartorder': placed })
    await show()
    await closeRow()
    await pass(1_000)
    expect(asked).toEqual([
      {
        title: 'LIVE · Close RELIANCE CNC?',
        body: 'This closes the whole net position (10) for RELIANCE CNC at market, including quantity opened by strategies or the web.',
        ok: 'Close position',
        keep: 'Keep position',
      },
    ])
    expect(requests('placesmartorder')).toHaveLength(1)
    expect(bodyOf('placesmartorder')).toEqual({
      strategy: 'mobile',
      exchange: 'NSE',
      symbol: 'RELIANCE',
      product: 'CNC',
      action: 'SELL',
      quantity: '0',
      position_size: '0',
      pricetype: 'MARKET',
      price: '0',
      trigger_price: '0',
      disclosed_quantity: '0',
    })
    expect(text('toast')).toBe('Close order sent')
  })

  // The guard before the confirm (controller rulings 2026-11-28; review I-1, O-2): an order
  // already working on the closing side would close the position too, and the two would reverse
  // it. A book that cannot be read cannot rule one out, so Close fails closed; close all stays
  // the emergency exit.
  test('an order working on the closing side: no confirm and nothing sent; the line names that order', async () => {
    await setup({
      'POST /api/v1/orderbook': orderBook([order({ pricetype: 'LIMIT', price: 102 })]),
      'POST /api/v1/placesmartorder': placed,
    })
    await show()
    await closeRow()
    await pass(1_000)
    expect(asked).toHaveLength(0)
    expect(requests('placesmartorder')).toHaveLength(0)
    expect(text('write-outcome-text')).toBe(
      'A SELL LIMIT order for 10 RELIANCE is working (#X1, open). Check it in the order book before closing this position.',
    )
  })

  test('a protective stop on the closing side holds it too', async () => {
    await setup({
      'POST /api/v1/orderbook': orderBook([
        order({
          orderid: 'S1',
          pricetype: 'SL-M',
          trigger_price: 95,
          order_status: 'trigger pending',
        }),
      ]),
      'POST /api/v1/placesmartorder': placed,
    })
    await show()
    await closeRow()
    await pass(1_000)
    expect(requests('placesmartorder')).toHaveLength(0)
    expect(text('write-outcome-text')).toBe(
      'A SELL SL-M order for 10 RELIANCE is working (#S1, trigger pending). Check it in the order book before closing this position.',
    )
  })

  test('the order book cannot be read: no confirm and nothing sent, "Can\'t check your open orders right now. Try again."', async () => {
    await setup({
      'POST /api/v1/orderbook': { status: 500, body: { status: 'error', message: 'x' } },
      'POST /api/v1/placesmartorder': placed,
    })
    await show()
    await closeRow()
    await pass(10_000)
    expect(asked).toHaveLength(0)
    expect(requests('placesmartorder')).toHaveLength(0)
    expect(text('write-outcome-text')).toBe("Can't check your open orders right now. Try again.")
  })

  test('a book with an unreadable row and no working exit cannot rule one out either: refused the same way', async () => {
    await setup({
      'POST /api/v1/orderbook': orderBook([
        order({ orderid: 'X1', action: 'BUY' }),
        order({ symbol: undefined }),
      ]),
      'POST /api/v1/placesmartorder': placed,
    })
    await show()
    await closeRow()
    await pass(1_000)
    expect(asked).toHaveLength(0)
    expect(requests('placesmartorder')).toHaveLength(0)
    expect(text('write-outcome-text')).toBe("Can't check your open orders right now. Try again.")
  })

  test('orders that do not close it (the other side, another product, a filled one) do not hold it: one smart close at market', async () => {
    await setup({
      'POST /api/v1/orderbook': orderBook([
        order({ orderid: 'X1', action: 'BUY' }),
        order({ orderid: 'X2', product: 'MIS' }),
        order({ orderid: 'X3', order_status: 'complete' }),
      ]),
      'POST /api/v1/placesmartorder': placed,
    })
    await show()
    await closeRow()
    await pass(1_000)
    expect(asked).toHaveLength(1)
    expect(requests('placesmartorder')).toHaveLength(1)
    expect(bodyOf('placesmartorder')).toMatchObject({
      pricetype: 'MARKET',
      price: '0',
      position_size: '0',
      quantity: '0',
    })
  })

  test('the first LIVE close asks the one-time notice after the confirm: Cancel sends nothing; "I understand" sends once', async () => {
    usePrefs.setState({ liveRiskAck: false })
    await setup({ 'POST /api/v1/placesmartorder': placed })
    await show()
    await closeRow()
    expect(asked).toHaveLength(1)
    expect(screen.getByTestId('live-risk-notice')).toBeTruthy()
    expect(requests('placesmartorder')).toHaveLength(0)
    await press('live-risk-cancel')
    expect(screen.queryByTestId('live-risk-notice')).toBeNull()
    expect(requests('placesmartorder')).toHaveLength(0)
    expect(usePrefs.getState().liveRiskAck).toBe(false)

    await pass(200)
    await closeRow()
    expect(screen.getByTestId('live-risk-notice')).toBeTruthy()
    await press('live-risk-ack')
    // the mode is read afresh after the ack, behind the close's own book and symbol reads
    await pass(1_000)
    expect(requests('placesmartorder')).toHaveLength(1)
    expect(text('toast')).toBe('Close order sent')
    expect(usePrefs.getState().liveRiskAck).toBe(true)
  })

  test('a chart close sends mobile-chart, behind the same confirm', async () => {
    await setup({ 'POST /api/v1/placesmartorder': placed })
    await show({ chart: true })
    await press('chart-close')
    expect(asked.map((a) => a.title)).toEqual(['LIVE · Close RELIANCE CNC?'])
    expect(requests('placesmartorder')).toHaveLength(1)
    expect(bodyOf('placesmartorder')).toMatchObject({ strategy: 'mobile-chart', product: 'CNC' })
  })

  // The duplicate close that reverses a position (rulings 5): the session's hold, not the buttons.
  test("the tab's close still out: a chart close of that position sends nothing and asks nothing", async () => {
    let reply: (r: ScriptedReply) => void = () => {}
    await setup({
      'POST /api/v1/placesmartorder': () =>
        new Promise<ScriptedReply>((resolve) => {
          reply = resolve
        }),
    })
    await show({ chart: true })
    await closeRow()
    expect(asked).toHaveLength(1)
    expect(requests('placesmartorder')).toHaveLength(1)

    await press('chart-close')
    expect(asked).toHaveLength(1)
    expect(requests('placesmartorder')).toHaveLength(1)
    expect(text('toast')).toBe(CLOSE_OUT)
    // close all from another screen waits for it too
    await pass(200)
    await press('other-close-all')
    expect(asked).toHaveLength(1)
    expect(requests('closeposition')).toHaveLength(0)
    expect(text('toast')).toBe(CLOSE_ALL_OUT)

    // its outcome known once the check after it ends, the chart's close may go
    await act(async () => reply(placed))
    await pass(30_000)
    await press('chart-close')
    expect(asked).toHaveLength(2)
    expect(requests('placesmartorder')).toHaveLength(2)
  })

  test("a close all still out: the chart's close sends nothing", async () => {
    let reply: (r: ScriptedReply) => void = () => {}
    await setup({
      'POST /api/v1/closeposition': () =>
        new Promise<ScriptedReply>((resolve) => {
          reply = resolve
        }),
    })
    await show({ chart: true })
    await closeAll()
    expect(requests('closeposition')).toHaveLength(1)
    await press('chart-close')
    expect(asked).toHaveLength(1)
    expect(requests('placesmartorder')).toHaveLength(0)
    expect(text('toast')).toBe(CLOSE_OUT)
    await act(async () =>
      reply(ok({ status: 'success', message: 'All Open Positions Squared Off' })),
    )
  })

  test('a flat reply says "Already flat"', async () => {
    await setup({
      'POST /api/v1/placesmartorder': ok({
        status: 'success',
        message: 'Positions Already Matched. No Action needed.',
      }),
    })
    await show()
    await closeRow()
    expect(text('toast')).toBe('Already flat')
  })

  test('a queued reply says it is queued', async () => {
    await setup({
      'POST /api/v1/placesmartorder': ok({
        status: 'success',
        message: 'Order queued for approval in Action Center',
        mode: 'semi_auto',
        pending_order_id: 12,
      }),
    })
    await show()
    await closeRow()
    expect(text('toast')).toBe('Queued for approval in the web Action Center')
  })

  test('a 500 is checked against the positionbook: closed', async () => {
    let sent = false
    await setup({
      'POST /api/v1/positionbook': () => posBook([pos({ quantity: sent ? '0' : '10' })]),
      'POST /api/v1/placesmartorder': () => {
        sent = true
        return { status: 500, body: { status: 'error', message: 'No OpenPosition Found' } }
      },
    })
    await show()
    await closeRow()
    expect(text('toast')).toBe('Close may have gone through: checking positions.')
    await pass(2_100)
    expect(text('toast')).toBe('Position is closed')
    expect(requests('placesmartorder')).toHaveLength(1)
  })

  test('a 502, the position still open and a closing order working: never "try Close again"', async () => {
    let sent = false
    await setup({
      'POST /api/v1/placesmartorder': () => {
        sent = true
        return { status: 502, contentType: 'text/html', body: 'Bad Gateway' }
      },
      // the exit was accepted but does not fill (a circuit): the position stays at 10
      'POST /api/v1/orderbook': () => orderBook(sent ? [order()] : []),
    })
    await show()
    await closeRow()
    // no reply: the server may still be sending it, so the check reads on past 120 s
    await pass(17_500)
    expect(text('write-outcome-text')).toBe('Close may have gone through: checking positions.')
    // the row's Close waits for the check, and so does close all
    await press('pos-row-NSE-RELIANCE-CNC')
    expect(screen.getByTestId('pos-close-NSE-RELIANCE-CNC')).toBeDisabled()
    expect(text('pf-sheet-out')).toBe(CLOSE_OUT)
    await dismissSheet('pos-sheet')
    await press('pf-more')
    expect(screen.getByTestId('pf-close-all')).toBeDisabled()
    await dismissSheet('pf-more-sheet')
    await pass(NO_REPLY_CHECK_MS - 17_500)
    expect(text('write-outcome-text')).toBe(
      'A closing order is working (open). Check the order book before closing again.',
    )
    expect(screen.queryByText(/try Close again/)).toBeNull()
    expect(requests('placesmartorder')).toHaveLength(1)
    // the line stays once the toast has gone, and links to the order book
    await pass(5_000)
    expect(screen.queryByTestId('toast')).toBeNull()
    await press('write-outcome-orderbook')
    expect(mockRouter.push).toHaveBeenCalledWith('/orders?segment=all')
    await press('write-outcome-dismiss')
    expect(screen.queryByTestId('write-outcome')).toBeNull()
  })

  test('a 500, still open and no closing order in the book: says so, and points to the book', async () => {
    await setup({
      'POST /api/v1/placesmartorder': { status: 500, body: { status: 'error', message: 'boom' } },
    })
    await show()
    await closeRow()
    await pass(17_500)
    expect(text('write-outcome-text')).toBe(
      'Still open: 10. No closing order is working in the order book. Check it before closing again.',
    )
    expect(screen.getByTestId('write-outcome-orderbook')).toBeTruthy()
  })

  test('the orderbook unreadable as well: a closing order may still be working', async () => {
    let sent = false
    await setup({
      'POST /api/v1/placesmartorder': () => {
        sent = true
        return { status: 500, body: { status: 'error', message: 'boom' } }
      },
      'POST /api/v1/orderbook': () => (sent ? 'throw' : orderBook([])),
    })
    await show()
    await closeRow()
    await pass(17_500)
    expect(text('write-outcome-text')).toBe(
      'Still open: 10. A closing order may still be working. Check the order book before closing again.',
    )
  })

  test('a positionbook with an unreadable row and the position missing is not "closed"', async () => {
    let sent = false
    await setup({
      'POST /api/v1/positionbook': () => posBook(sent ? [pos({ symbol: undefined })] : [pos()]),
      'POST /api/v1/placesmartorder': () => {
        sent = true
        return { status: 500, body: { status: 'error', message: 'boom' } }
      },
    })
    await show()
    await closeRow()
    await pass(17_500)
    expect(text('write-outcome-text')).toBe(
      "Couldn't check the positions. Check the order book before closing again.",
    )
    expect(screen.queryByText('Position is closed')).toBeNull()
  })

  test('"Close order sent": the row\'s Close waits until the positionbook shows it closed', async () => {
    let sent = false
    let filled = false
    await setup({
      'POST /api/v1/positionbook': () => posBook([pos({ quantity: filled ? '0' : '10' })]),
      'POST /api/v1/placesmartorder': () => {
        sent = true
        return placed
      },
      'POST /api/v1/orderbook': () =>
        orderBook(sent ? [order({ orderid: '250408000989443', order_status: 'open' })] : []),
    })
    await show()
    await closeRow()
    expect(text('toast')).toBe('Close order sent')
    await press('pos-row-NSE-RELIANCE-CNC')
    expect(screen.getByTestId('pos-close-NSE-RELIANCE-CNC')).toBeDisabled()
    await dismissSheet('pos-sheet')
    // still 10 after every read: the close order is working, so Close stays a pointer to the book
    await pass(17_500)
    expect(text('write-outcome-text')).toBe(
      'A closing order is working (open). Check the order book before closing again.',
    )
    expect(requests('placesmartorder')).toHaveLength(1)
    // a fill the positionbook shows ends it at the next close's first read
    filled = true
  })

  test('the close order rejected: says so, with what is still open', async () => {
    let sent = false
    await setup({
      'POST /api/v1/placesmartorder': () => {
        sent = true
        return placed
      },
      'POST /api/v1/orderbook': () =>
        orderBook(sent ? [order({ orderid: '250408000989443', order_status: 'rejected' })] : []),
    })
    await show()
    await closeRow()
    await pass(17_500)
    expect(text('write-outcome-text')).toBe('The closing order was rejected. Still open: 10.')
    await press('pos-row-NSE-RELIANCE-CNC')
    expect(screen.getByTestId('pos-close-NSE-RELIANCE-CNC')).not.toBeDisabled()
  })

  test('confirmed as ANALYZE, closed LIVE: the danger notice, never a success', async () => {
    let mode: 'live' | 'analyze' = 'analyze'
    await setup({
      'POST /api/v1/analyzer': () => analyzer(mode),
      // no mode:'analyze': the broker took it (C4)
      'POST /api/v1/placesmartorder': () => {
        mode = 'live'
        return placed
      },
    })
    const warned = expectLog(
      'warn',
      /\[orders\] closeOne: the review showed ANALYZE, but the server answered LIVE$/,
    )
    await show()
    await closeRow()
    expect(asked[0]?.title).toMatch(/^ANALYZE/)
    expect(warned).toHaveLength(1)
    expect(text('live-surprise')).toContain(
      'This closing order was placed in LIVE mode. The server switched to LIVE after your review.',
    )
    await press('live-surprise-dismiss')
    expect(screen.queryByTestId('live-surprise')).toBeNull()
  })

  test('in analyzer mode the outcome carries the sandbox mark', async () => {
    await setup({
      'POST /api/v1/analyzer': analyzer('analyze'),
      'POST /api/v1/placesmartorder': ok({
        status: 'success',
        message: 'No OpenPosition Found. Not placing Exit order.',
        mode: 'analyze',
      }),
    })
    await show()
    await closeRow()
    expect(text('toast')).toBe('Sandbox · Already flat')
  })

  test('the server flipped mode since the book was read: nothing is asked or sent, and the books are read again', async () => {
    let mode: 'live' | 'analyze' = 'live'
    await setup({ 'POST /api/v1/analyzer': () => analyzer(mode) })
    await show()
    // the header badge read the mode when the live book showed
    services?.queryClient.setQueryData(qk.analyzer(PID), {
      mode: 'live',
      analyze_mode: false,
      total_logs: 0,
    })
    await pass(6_000)
    mode = 'analyze'
    const reads = requests('positionbook').length
    await closeRow()
    expect(asked).toEqual([])
    expect(requests('placesmartorder')).toHaveLength(0)
    expect(text('write-outcome-text')).toBe('The server is now in ANALYZE mode. Nothing was sent.')
    await pass(100)
    expect(requests('positionbook').length).toBeGreaterThan(reads)
  })

  test('a check that cannot read the book says so', async () => {
    let sent = false
    await setup({
      'POST /api/v1/positionbook': () => (sent ? 'throw' : posBook([pos()])),
      'POST /api/v1/placesmartorder': () => {
        sent = true
        return { status: 500, body: { status: 'error', message: 'boom' } }
      },
    })
    await show()
    await closeRow()
    await pass(17_500)
    expect(text('toast')).toBe(
      "Couldn't check the positions. Check the order book before closing again.",
    )
  })

  test('a double tap sends one call', async () => {
    await setup({ 'POST /api/v1/placesmartorder': placed })
    await show()
    await closeRow()
    // the sheet opened again at once: its Close waits for the first
    await press('pos-row-NSE-RELIANCE-CNC')
    expect(screen.getByTestId('pos-close-NSE-RELIANCE-CNC')).toBeDisabled()
    await fireEvent.press(screen.getByTestId('pos-close-NSE-RELIANCE-CNC'))
    await pass(10)
    expect(requests('placesmartorder')).toHaveLength(1)
  })

  test('declining the confirm sends nothing', async () => {
    await setup()
    await show()
    jest.spyOn(Alert, 'alert').mockImplementation((_t, _b, buttons?: AlertButton[]) => {
      buttons?.find((x) => x.style === 'cancel')?.onPress?.()
    })
    await closeRow()
    expect(requests('placesmartorder')).toHaveLength(0)
  })
})

describe('close all', () => {
  const two = posBook([pos(), pos({ symbol: 'ITC', quantity: '-5', product: 'MIS' })])

  test('the confirm names the count; the reply message shows', async () => {
    await setup({
      'POST /api/v1/positionbook': two,
      'POST /api/v1/closeposition': ok({
        status: 'success',
        message: 'All Open Positions Squared Off',
      }),
    })
    await show()
    expect(text('pf-open-count')).toBe('2 open')
    await press('pf-more')
    expect(text('pf-close-all')).toBe('Close all 2 positions')
    await dismissSheet('pf-more-sheet')
    await closeAll()
    expect(asked).toEqual([
      {
        title: 'LIVE · Close all 2 open positions?',
        body: 'This closes every open position in the account at market, across all strategies and the web.',
        ok: 'Close all',
        keep: 'Keep positions',
      },
    ])
    expect(bodyOf('closeposition')).toEqual({ strategy: 'mobile' })
    expect(text('toast')).toBe('All Open Positions Squared Off')
  })

  test('a Semi-Auto 403 shows the banner', async () => {
    const reason =
      'Close position operation is not allowed in Semi-Auto mode. Please switch to Auto mode to close positions.'
    await setup({
      'POST /api/v1/positionbook': two,
      'POST /api/v1/closeposition': { status: 403, body: { status: 'error', message: reason } },
    })
    await show()
    await closeAll()
    expect(screen.getByTestId('banner-semi-auto-blocked')).toHaveTextContent(reason, {
      exact: false,
    })
    expect(screen.queryByTestId('banner-semi-auto')).toBeNull()
  })

  test('a 502 refetches the positionbook and counts what is still open', async () => {
    await setup({
      'POST /api/v1/positionbook': two,
      'POST /api/v1/closeposition': { status: 502, contentType: 'text/html', body: 'Bad Gateway' },
    })
    await show()
    await closeAll()
    expect(text('toast')).toBe('Status unknown: checking order book')
    await pass(NO_REPLY_CHECK_MS)
    expect(text('write-outcome-text')).toBe(
      'Status unknown. 2 positions still open. Check the order book before closing again.',
    )
    expect(requests('closeposition')).toHaveLength(1)
  })

  test('a 500 whose check shows none open says all are closed, never "0 positions still open"', async () => {
    let sent = false
    await setup({
      'POST /api/v1/positionbook': () => (sent ? posBook([pos({ quantity: '0' })]) : two),
      'POST /api/v1/closeposition': () => {
        sent = true
        return { status: 500, body: { status: 'error', message: 'boom' } }
      },
    })
    await show()
    await closeAll()
    await pass(2_500)
    expect(text('write-outcome-text')).toBe('All positions are closed')
  })

  test('the first LIVE close all asks the one-time notice after the confirm: Cancel sends nothing; "I understand" sends once', async () => {
    usePrefs.setState({ liveRiskAck: false })
    const closed = ok({ status: 'success', message: 'All Open Positions Squared Off' })
    await setup({ 'POST /api/v1/closeposition': closed })
    await show()
    await closeAll()
    expect(asked).toHaveLength(1)
    expect(screen.getByTestId('live-risk-notice')).toBeTruthy()
    expect(requests('closeposition')).toHaveLength(0)
    await press('live-risk-cancel')
    expect(screen.queryByTestId('live-risk-notice')).toBeNull()
    expect(requests('closeposition')).toHaveLength(0)
    expect(usePrefs.getState().liveRiskAck).toBe(false)

    await pass(200)
    await closeAll()
    expect(screen.getByTestId('live-risk-notice')).toBeTruthy()
    await press('live-risk-ack')
    await pass(1_000)
    expect(requests('closeposition')).toHaveLength(1)
    expect(usePrefs.getState().liveRiskAck).toBe(true)
  })
})

describe('holdings', () => {
  test('the statistics, the rows and Sell', async () => {
    await setup()
    await show()
    await press('pf-seg-holdings')
    expect(text('hold-stat-value')).toBe('₹1,768.00')
    expect(text('hold-stat-invested')).toBe('₹2,001.00')
    expect(text('hold-stat-pnl')).toBe('-₹233.15')
    expect(text('hold-stat-pct')).toBe('-11.65%')
    expect(text('hold-pnl-NSE-RELIANCE')).toBe('-₹149.00')
    expect(screen.queryByTestId('hold-avg-NSE-RELIANCE')).toBeNull()
    // no Sell on the row: it is in the holding's sheet
    expect(screen.queryByTestId('hold-sell-NSE-CANBK')).toBeNull()
    await pick('hold-row-NSE-CANBK', 'hold-sell-NSE-CANBK')
    expect(mockRouter.push).toHaveBeenCalledWith(
      ticketHref({
        exchange: 'NSE',
        symbol: 'CANBK',
        action: 'SELL',
        product: 'CNC',
        quantity: 5,
      }),
    )
    await pick('hold-row-NSE-RELIANCE', 'hold-chart-NSE-RELIANCE')
    expect(mockRouter.push).toHaveBeenCalledWith(chartHref('NSE', 'RELIANCE'))
    await pick('hold-row-NSE-CANBK', 'hold-add-NSE-CANBK')
    expect(mockRouter.push).toHaveBeenLastCalledWith(
      ticketHref({ exchange: 'NSE', symbol: 'CANBK', action: 'BUY', product: 'CNC' }),
    )
  })

  test('a live tick recomputes a holding that has its average price', async () => {
    const withAvg = {
      ...holdings,
      data: {
        ...holdings.data,
        holdings: [
          {
            symbol: 'RELIANCE',
            exchange: 'NSE',
            product: 'CNC',
            quantity: 10,
            average_price: 100,
            pnl: 0,
            pnlpercent: 0,
          },
        ],
      },
    }
    await setup({ 'POST /api/v1/holdings': ok(withAvg) })
    await show()
    await press('pf-seg-holdings')
    expect(text('hold-avg-NSE-RELIANCE')).toBe('100.00')
    await tick('NSE:RELIANCE', 110)
    expect(text('hold-pnl-NSE-RELIANCE')).toBe('+₹100.00')
    expect(text('hold-pct-NSE-RELIANCE')).toBe('+10.00%')
    expect(text('hold-stat-pnl')).toBe('+₹100.00')
  })

  test('a row draws the v3 look: P&L and P&L % green or red, the figures in text 2', async () => {
    const look = holdingRowLook('dark')
    const mixed = {
      ...holdings,
      data: {
        ...holdings.data,
        holdings: [
          { ...holdings.data.holdings[0], pnl: 100, pnlpercent: 10 },
          holdings.data.holdings[2],
        ],
      },
    }
    await setup({ 'POST /api/v1/holdings': ok(mixed) })
    await show()
    await press('pf-seg-holdings')
    expect(screen.getByTestId('hold-pnl-NSE-RELIANCE')).toHaveStyle({ color: look.profit })
    expect(screen.getByTestId('hold-pct-NSE-RELIANCE')).toHaveStyle({ color: look.profit })
    expect(screen.getByTestId('hold-pnl-NSE-CANBK')).toHaveStyle({ color: look.loss })
    expect(screen.getByTestId('hold-pct-NSE-CANBK')).toHaveStyle({ color: look.loss })
    expect(screen.getByTestId('hold-qty-NSE-CANBK')).toHaveStyle({ color: look.text2 })
    expect(screen.getByTestId('hold-ltp-NSE-CANBK')).toHaveStyle({ color: look.text2 })
    expect(screen.getByTestId('hold-row-NSE-CANBK')).toHaveStyle({
      backgroundColor: look.surface,
      borderBottomColor: look.grid,
    })
  })

  // v3 board "Portfolio / Live dark / Holdings": the five figures on the canvas, ruled off below,
  // two to a line, each its caption in text 3 over the figure: value and investment in the text
  // colour, P&L and P&L % green or red, an unknown day's P&L flat.
  test('the statistics follow the board: on the canvas, two to a line, green, red or flat', async () => {
    const look = portfolioLook('dark')
    await setup()
    await show()
    await press('pf-seg-holdings')
    const flat = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style)
    expect(flat('pf-seg-holdings')).toMatchObject({ borderBottomColor: look.accent })
    expect(flat('pf-seg-holdings-label')).toMatchObject({ color: look.text })
    expect(flat('pf-seg-positions-label')).toMatchObject({ color: look.text2 })
    expect(flat('hold-stats')).toMatchObject({
      backgroundColor: look.canvas,
      borderBottomColor: look.line,
      borderBottomWidth: 1,
    })
    expect(text('hold-stat-value-label')).toBe('Current value')
    expect(flat('hold-stat-value-label')).toMatchObject({ color: look.text3 })
    expect(flat('hold-stat-value')).toMatchObject({ color: look.text, fontSize: 16 })
    expect(flat('hold-stat-invested')).toMatchObject({ color: look.text })
    expect(flat('hold-stat-pnl')).toMatchObject({ color: look.loss })
    expect(flat('hold-stat-pct')).toMatchObject({ color: look.loss })
    expect(text('hold-stat-day')).toBe('--')
    expect(flat('hold-stat-day')).toMatchObject({ color: look.text })
  })

  test("the day's P&L: each holding's quantity times its change on the day, once every one is known", async () => {
    await setup()
    await show()
    await press('pf-seg-holdings')
    // the holdings take the quote (mode 2), whose previous close gives the change
    expect(text('hold-stat-day')).toBe('--')
    await act(async () => {
      services?.store.put('NSE:RELIANCE', { ltp: 1310, close: 1300 }, 'ws')
      services?.store.put('NSE:TATASTEEL', { ltp: 140, close: 142 }, 'ws')
    })
    await pass(50)
    // CANBK's change is not known yet: a part of the book would mislead
    expect(text('hold-stat-day')).toBe('--')
    await act(async () => services?.store.put('NSE:CANBK', { ltp: 101, close: 100 }, 'ws'))
    await pass(50)
    // 1 × +10, 1 × -2, 5 × +1 = +13, against yesterday's 1,300 + 142 + 500 = 1,942
    expect(text('hold-stat-day')).toBe('+₹13.00 (+0.67%)')
    await press('hold-row-NSE-CANBK')
    expect(text('hold-sheet-day')).toBe('+₹5.00')
    expect(text('hold-sheet-value')).toBe('₹505.00')
  })

  test('a view-only phone: Sell and Add are disabled, with the reason; Chart still opens', async () => {
    await setup({}, { scopes: ['read:market', 'read:account'] })
    await show()
    await press('pf-seg-holdings')
    await press('hold-row-NSE-CANBK')
    expect(text('view-only-note')).toBe(VIEW_ONLY_REASON)
    expect(screen.getByTestId('hold-sell-NSE-CANBK')).toBeDisabled()
    expect(screen.getByTestId('hold-add-NSE-CANBK')).toBeDisabled()
    expect(screen.getByTestId('hold-chart-NSE-CANBK')).toBeEnabled()
  })

  test('a row without a symbol is dropped and counted', async () => {
    const bad = {
      ...holdings,
      data: {
        ...holdings.data,
        holdings: [...holdings.data.holdings, { exchange: 'NSE', quantity: 1 }],
      },
    }
    await setup({ 'POST /api/v1/holdings': ok(bad) })
    await show()
    await press('pf-seg-holdings')
    expect(text('books-dropped')).toBe('1 row could not be read')
  })
})

describe('funds', () => {
  test('the labels map from the docs fixture', async () => {
    await setup()
    await show()
    await press('pf-seg-funds')
    expect(screen.getByTestId('funds-view')).toBeTruthy()
    for (const label of [
      'Available margin',
      'Collateral',
      'Unrealised M2M',
      'Realised M2M',
      'Used margin',
    ]) {
      expect(screen.getByText(label)).toBeTruthy()
    }
    // the headline: what can be traded with, and when it was read (IST)
    expect(text('funds-available')).toBe('₹320.66')
    expect(text('funds-updated')).toMatch(/^Updated \d\d:\d\d:\d\d$/)
    expect(text('funds-collateral')).toBe('₹0.00')
    // an M2M is a gain or a loss: signed, in its colour
    expect(text('funds-m2m-unrealised')).toBe('-₹7.88')
    expect(screen.getByTestId('funds-m2m-unrealised')).toHaveStyle({
      color: buildTheme('dark').trade.loss,
    })
    expect(text('funds-m2m-realised')).toBe('+₹3.27')
    expect(text('funds-margin-used')).toBe('₹679.34')
  })

  test('the time under the headline is when the funds were read, in IST', async () => {
    await setup()
    await show()
    await press('pf-seg-funds')
    // T0 is 04:00 UTC: 09:30 IST; the read lands a moment after
    expect(text('funds-updated')).toMatch(/^Updated 09:30:\d\d$/)
  })

  test('the funds draw the v3 look: the headline on the canvas, M2M green or red', async () => {
    const look = fundsLook('dark')
    const fresh = freshInks(look)
    await setup({
      'POST /api/v1/funds': ok({ ...funds, data: { ...funds.data, m2mrealized: '418.75' } }),
    })
    await show()
    await press('pf-seg-funds')
    expect(screen.getByTestId('funds-headline')).toHaveStyle({
      backgroundColor: look.canvas,
      borderBottomColor: look.line,
    })
    expect(screen.getByTestId('funds-available')).toHaveStyle({ color: fresh.available })
    expect(screen.getByTestId('funds-updated')).toHaveStyle({ color: fresh.caption })
    expect(screen.getByTestId('funds-margin-used')).toHaveStyle({ color: fresh.figure })
    expect(screen.getByTestId('funds-collateral')).toHaveStyle({ color: fresh.figure })
    expect(screen.getByTestId('funds-m2m-unrealised')).toHaveStyle({ color: look.loss })
    expect(screen.getByTestId('funds-m2m-realised')).toHaveStyle({ color: look.profit })
    expect(screen.getByText('Used margin')).toHaveStyle({ color: fresh.label })
    expect(screen.getByTestId('funds-row-margin-used')).toHaveStyle({
      minHeight: 52,
      borderBottomColor: look.grid,
    })
    // the last row is not ruled off
    const last = StyleSheet.flatten(screen.getByTestId('funds-row-m2m-realised').props.style) as {
      borderBottomWidth?: number
    }
    expect(last.borderBottomWidth ?? 0).toBe(0)
  })

  test('stale funds keep every figure, quieter but never faded, under the stale note', async () => {
    const look = fundsLook('dark')
    const stale = staleInks(look)
    let loggedIn = true
    await setup({
      'POST /api/v1/funds': () =>
        loggedIn
          ? ok(funds)
          : { status: 403, body: { status: 'error', message: 'Invalid openalgo apikey' } },
    })
    await show()
    await press('pf-seg-funds')
    expect(screen.queryByTestId('stale-note')).toBeNull()
    loggedIn = false
    await act(async () => useConnection.getState().set({ brokerSession: 'logged_out' }))
    await pass(10)
    expect(screen.getByTestId('stale-note')).toBeTruthy()
    expect(screen.queryByTestId('funds-updated')).toBeNull()
    // the same figures as before
    expect(text('funds-available')).toBe('₹320.66')
    expect(text('funds-margin-used')).toBe('₹679.34')
    expect(text('funds-m2m-unrealised')).toBe('-₹7.88')
    // quieter colours at full strength: every text keeps 4.5:1
    expect(screen.getByTestId('funds-available')).toHaveStyle({ color: stale.available })
    expect(screen.getByTestId('funds-margin-used')).toHaveStyle({ color: stale.figure })
    expect(screen.getByTestId('funds-m2m-unrealised')).toHaveStyle({ color: look.loss })
    expect(screen.getByText('Used margin')).toHaveStyle({ color: stale.label })
    const body = StyleSheet.flatten(screen.getByTestId('funds-body').props.style) as {
      opacity?: number
    }
    expect(body?.opacity ?? 1).toBe(1)
  })

  test('funds are refetched every 60 s while visible', async () => {
    await setup()
    await show()
    await press('pf-seg-funds')
    const reads = requests('funds').length
    await pass(61_000)
    expect(requests('funds').length).toBeGreaterThan(reads)
  })
})
