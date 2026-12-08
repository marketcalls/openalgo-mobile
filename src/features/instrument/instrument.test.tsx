import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, within } from '@testing-library/react-native'
import { Dimensions, Platform, StyleSheet } from 'react-native'
import type { Capabilities } from '~/core/capabilities/gates'
import { profileStorage } from '~/core/config/storage'
import { ApiError } from '~/core/http/errors'
import { createOrderEventBus } from '~/core/realtime/orderEvents'
import { type DepthBook, parseInbound, tickToPatch } from '~/core/realtime/protocol'
import { createTickStore } from '~/core/realtime/tickStore'
import { LiveContext, type LiveServices } from '~/core/realtime/useLive'
import { TickStoreContext } from '~/core/realtime/useQuote'
import { useScreenActive } from '~/core/realtime/useScreenActive'
import { useConnection } from '~/core/services/connection'
import { type Services, ServicesProvider } from '~/core/services/services'
import { ladderPeek } from '~/features/depth'
import { chartHref, depthHref, gttHref, optionChainHref, ticketHref } from '~/market/links'
import { VIEW_ONLY_REASON } from '~/market/tradeAccess'
import { TradingProvider } from '~/market/trading'
import { WatchlistsSchema } from '~/market/watchlists/model'
import { SHEET_CLOSE_MS } from '~/ui/sheetMath'
import { ToastHost } from '~/ui/Toast'
import { buildTheme } from '~/ui/theme'
import { memoryKV } from '../../../test/helpers/memoryKV'
import ChartRoute from '../../app/(app)/chart/[key]'
import InstrumentRoute from '../../app/(app)/instrument/[key]'
import { InstrumentSheet } from './screens/InstrumentSheet'

jest.mock('~/core/realtime/useScreenActive', () => ({ useScreenActive: jest.fn() }))
// The chart screen has its own suite (features/chart); here only the route's hand-off to it.
jest.mock('~/features/chart/screens/ChartScreen', () => {
  const { createElement } = require('react')
  const { Text } = require('react-native')
  return {
    ChartScreen: ({ initial }: { initial: { exchange: string; symbol: string } }) =>
      createElement(Text, { testID: 'chart-screen' }, `${initial.exchange}|${initial.symbol}`),
  }
})
const mockReplace = jest.fn()
const mockBack = jest.fn()
const mockPush = jest.fn()
let mockParams: Record<string, string> = {}
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace, back: mockBack, push: mockPush }),
  useLocalSearchParams: () => mockParams,
}))

beforeEach(() => {
  ;(useScreenActive as jest.Mock).mockReturnValue(true)
  useConnection.getState().reset()
})
afterEach(() => {
  jest.useRealTimers()
  // the platform a test chose
  jest.restoreAllMocks()
  jest.clearAllMocks()
})

const { trade } = buildTheme('dark')

const NOT_FOUND = new ApiError({
  kind: 'Unsupported',
  status: 404,
  endpoint: 'symbol',
  serverMessage: 'Symbol GONE not found in exchange NFO',
})

/** The `/symbol` names of the derivatives here: the underlying, as the server lists it. */
const NAMES: Record<string, string> = {
  NIFTY30DEC26FUT: 'NIFTY',
  USDINR26DEC26FUT: 'USDINR',
}

const CAPS: Capabilities = {
  host: 'https://algo.example.com',
  version: '2.0.3.5',
  versionSource: 'app-info',
  endpoints: ['gttorderbook', 'placegttorder'],
  probed: {},
  fields: {},
  features: {},
  ws: { orderStream: true, ping: true, close1012: true, authDeadline: true },
  probedAt: 1,
}

type SetupOptions = {
  /** The probed caps; none (not probed yet) by default. */
  caps?: Capabilities
  /** The server's broker, as the ping saved it on the profile. */
  broker?: string
  /** A device signed in without Trading (device sign-in design 8.5). */
  viewOnly?: boolean
  /** The holdings and positionbook rows the account's books read. */
  holdings?: object[]
  positions?: object[]
}

const setup = (seed: Record<string, string> = {}, o: SetupOptions = {}) => {
  const store = createTickStore((fn) => fn(), { evictAfterMs: 0 })
  const kv = memoryKV(seed)
  const call = jest.fn(async (id: string, body: Record<string, string>) => {
    if (id === 'symbol') {
      if (body.symbol === 'GONE') throw NOT_FOUND
      const name = NAMES[body.symbol ?? ''] ?? `${body.symbol} FULL NAME`
      return { symbol: body.symbol, exchange: body.exchange, name }
    }
    // no NSE stock here lists options (optionchain.test.tsx opens one that does)
    if (id === 'expiry') return []
    // the books, as their schemas leave them
    if (id === 'holdings' && o.holdings) return { rows: o.holdings, stats: {}, dropped: 0 }
    if (id === 'positionbook' && o.positions) return { rows: o.positions, dropped: 0 }
    throw new Error(`unexpected ${id}`)
  })
  const acquire = jest.fn((_r: unknown) => () => {})
  const realtime = {
    acquire,
    isLive: () => false,
    confirmedDepth: () => undefined,
    status: () => ({ broker: null }),
    onStatus: () => () => {},
  }
  const polling = { register: () => () => {}, health: () => 'none', onHealth: () => () => {} }
  const live = { realtime, polling, store } as unknown as LiveServices
  const caps = { get: () => o.caps ?? null, subscribe: () => () => {}, setFeature: jest.fn() }
  // no gc timer: it would hold the test process open
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Number.POSITIVE_INFINITY } },
  })
  const clock = { now: Date.now, offsetMs: () => 0, noteServerTs: jest.fn(), noteDate: jest.fn() }
  const services = {
    api: { call },
    store,
    realtime,
    polling,
    caps,
    storage: profileStorage(kv, 'p1'),
    profile: { get: () => ({ id: 'p1', broker: o.broker ?? null }) },
    orderEvents: createOrderEventBus(),
    queryClient: client,
    clock,
    auth: {
      getState: () => ({ viewOnly: o.viewOnly ?? false }),
      subscribe: () => () => {},
    },
  } as unknown as Services
  const tree = (node: React.ReactElement) => (
    <ServicesProvider value={services}>
      <TradingProvider now={Date.now}>
        <QueryClientProvider client={client}>
          <TickStoreContext.Provider value={store}>
            <LiveContext.Provider value={live}>
              {node}
              <ToastHost />
            </LiveContext.Provider>
          </TickStoreContext.Provider>
        </QueryClientProvider>
      </TradingProvider>
    </ServicesProvider>
  )
  const show = (exchange: string, symbol: string) =>
    render(tree(<InstrumentSheet exchange={exchange} symbol={symbol} />))
  const saved = () => WatchlistsSchema.parse(JSON.parse(kv.data.get('oa.p1.watchlists') ?? 'null'))
  const requested = () => call.mock.calls.map(([id]) => id)
  return { store, call, acquire, show, tree, saved, requested }
}

const settle = () =>
  act(async () => {
    // react-query tells its observers from a 0 ms timer
    await new Promise((r) => setTimeout(r, 0))
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })

const open = async (
  exchange: string,
  symbol: string,
  seed?: Record<string, string>,
  o?: SetupOptions,
) => {
  const h = setup(seed, o)
  await h.show(exchange, symbol)
  await settle()
  return h
}

/** A market_data frame as the socket sends it, through the app's own parse into the store. */
const tick = (h: ReturnType<typeof setup>, ex: string, sym: string, data: object) =>
  act(async () => {
    const m = parseInbound(JSON.stringify({ type: 'market_data', symbol: sym, exchange: ex, data }))
    if (m?.t !== 'tick') throw new Error('not a tick')
    h.store.put(`${ex}:${sym}`, tickToPatch(m.data), 'ws')
  })

/** `n` priced levels a side, the best bid and ask first. */
const book = (n: number): DepthBook => ({
  buy: Array.from({ length: n }, (_, i) => ({ price: 1423.9 - i, quantity: 100 + i, orders: 1 })),
  sell: Array.from({ length: n }, (_, i) => ({ price: 1424 + i, quantity: 100 + i, orders: 2 })),
  levels: n,
})

const modes = (h: ReturnType<typeof setup>) => h.acquire.mock.calls.map(([r]) => r)
const expand = () => fireEvent.press(screen.getByTestId('instrument-sheet-handle'))

describe('the header', () => {
  test('the symbol, then the exchange, LTP and change in the colour of the change', async () => {
    const h = await open('NSE', 'RELIANCE')
    await act(async () => h.store.put('NSE:RELIANCE', { ltp: 1500, close: 1490 }, 'ws'))
    expect(screen.getByText('RELIANCE')).toBeTruthy()
    expect(screen.getByTestId('inst-sub')).toHaveTextContent('NSE · 1,500.00 +10.00 (+0.67%)')
    expect(screen.getByTestId('inst-ltp').props.children).toBe('1,500.00')
    expect(screen.getByTestId('inst-ltp')).toHaveStyle({ color: trade.profit })
    expect(screen.getByTestId('inst-change')).toHaveStyle({ color: trade.profit })
    await act(async () => h.store.put('NSE:RELIANCE', { ltp: 1480 }, 'ws'))
    expect(screen.getByTestId('inst-ltp')).toHaveStyle({ color: trade.loss })
    expect(screen.getByTestId('inst-change').props.children.join('')).toContain('-10.00')
  })

  test('an index shows INDICES for its exchange', async () => {
    await open('NSE_INDEX', 'NIFTY')
    expect(screen.getByTestId('inst-sub')).toHaveTextContent(/^INDICES · /)
  })
})

describe('indices', () => {
  test('NIFTY has no BUY, SELL, depth or GTT; its option chain opens its own', async () => {
    const h = await open('NSE_INDEX', 'NIFTY', {}, { caps: gttCaps(true), broker: 'zerodha' })
    await act(() => useConnection.getState().set({ analyzer: 'live' }))
    expect(screen.queryByTestId('inst-buy')).toBeNull()
    expect(screen.queryByTestId('inst-sell')).toBeNull()
    expect(screen.queryByTestId('depth-ladder')).toBeNull()
    expect(screen.queryByTestId('skeleton')).toBeNull()
    expect(screen.queryByTestId('inst-gtt')).toBeNull()
    // the quote alone, in mode 2: there is no book to hold
    expect(modes(h)).toEqual([{ exchange: 'NSE_INDEX', symbol: 'NIFTY', mode: 2 }])
    await fireEvent.press(screen.getByTestId('inst-optionchain'))
    expect(mockReplace).toHaveBeenLastCalledWith('/optionchain/NSE_INDEX%3ANIFTY')
  })

  test('INDIAVIX has no option chain', async () => {
    await open('NSE_INDEX', 'INDIAVIX')
    expect(screen.getByTestId('inst-chart')).toBeTruthy()
    expect(screen.queryByTestId('inst-optionchain')).toBeNull()
  })
})

describe('trading', () => {
  test('BUY and SELL replace the sheet with the ticket on that side; View chart opens the chart', async () => {
    await open('NSE', 'RELIANCE')
    expect(screen.getByTestId('inst-buy')).toHaveTextContent('BUY')
    await fireEvent.press(screen.getByTestId('inst-buy'))
    expect(mockReplace).toHaveBeenLastCalledWith(
      ticketHref({ exchange: 'NSE', symbol: 'RELIANCE', action: 'BUY' }),
    )
    await fireEvent.press(screen.getByTestId('inst-sell'))
    expect(mockReplace).toHaveBeenLastCalledWith(
      ticketHref({ exchange: 'NSE', symbol: 'RELIANCE', action: 'SELL' }),
    )
    expect(screen.getByTestId('inst-chart')).toHaveTextContent('Chart')
    await fireEvent.press(screen.getByTestId('inst-chart'))
    expect(mockReplace).toHaveBeenLastCalledWith(chartHref('NSE', 'RELIANCE'))
  })

  test('BUY and SELL are pinned in the footer, above the gesture bar, at any height', async () => {
    await open('NSE', 'RELIANCE')
    const footer = screen.getByTestId('instrument-sheet-footer')
    expect(within(footer).getByTestId('inst-buy')).toBeTruthy()
    expect(within(footer).getByTestId('inst-sell')).toBeTruthy()
    expect(within(screen.getByTestId('instrument-sheet-body')).queryByTestId('inst-buy')).toBeNull()
  })

  test('a view-only phone: BUY, SELL and Create GTT are disabled, with the reason over them', async () => {
    await open('NSE', 'RELIANCE', {}, { caps: gttCaps(true), broker: 'zerodha', viewOnly: true })
    await act(() => useConnection.getState().set({ analyzer: 'live' }))
    const footer = screen.getByTestId('instrument-sheet-footer')
    expect(within(footer).getByTestId('view-only-note')).toHaveTextContent(VIEW_ONLY_REASON)
    expect(screen.getByTestId('inst-buy')).toBeDisabled()
    expect(screen.getByTestId('inst-sell')).toBeDisabled()
    expect(screen.getByTestId('inst-gtt')).toBeDisabled()
    await fireEvent.press(screen.getByTestId('inst-buy'))
    await fireEvent.press(screen.getByTestId('inst-gtt'))
    expect(mockReplace).not.toHaveBeenCalled()
    // reading stays open: the chart and the depth page
    await fireEvent.press(screen.getByTestId('inst-chart'))
    expect(mockReplace).toHaveBeenLastCalledWith(chartHref('NSE', 'RELIANCE'))
  })

  test('a phone that may trade shows no reason', async () => {
    await open('NSE', 'RELIANCE')
    expect(screen.queryByTestId('view-only-note')).toBeNull()
    expect(screen.getByTestId('inst-buy')).toBeEnabled()
  })
})

describe('the header chips', () => {
  test("LIVE or ANALYZE and View only sit in the sheet's own header, above the scrim", async () => {
    await open('NSE', 'RELIANCE', {}, { viewOnly: true })
    await act(() => useConnection.getState().set({ analyzer: 'analyze' }))
    const header = screen.getByTestId('instrument-sheet-header')
    expect(within(header).getByTestId('mode-badge')).toHaveTextContent('ANALYZE')
    expect(within(header).getByTestId('badge-view-only')).toBeTruthy()
  })
})

describe('the actions', () => {
  test('one row, never wrapped: Chart, GTT and Depth, each an equal share', async () => {
    await open('NSE', 'RELIANCE', {}, { caps: gttCaps(true), broker: 'zerodha' })
    await act(() => useConnection.getState().set({ analyzer: 'live' }))
    const row = StyleSheet.flatten(screen.getByTestId('inst-actions').props.style)
    expect(row.flexDirection).toBe('row')
    expect(row.flexWrap).not.toBe('wrap')
    for (const id of ['inst-chart', 'inst-gtt', 'inst-depth']) {
      expect(StyleSheet.flatten(screen.getByTestId(id).props.style).flex).toBe(1)
      expect(
        StyleSheet.flatten(screen.getByTestId(id).props.style).minHeight,
      ).toBeGreaterThanOrEqual(44)
    }
  })

  // UX re-score 2026-12-07: Back from the depth page closed the sheet and landed on the watchlist
  test('Android: Depth opens the market depth page over the sheet, which stays under it for Back', async () => {
    jest.replaceProperty(Platform, 'OS', 'android')
    await open('NSE', 'RELIANCE')
    expect(screen.getByTestId('inst-depth')).toHaveTextContent('Depth')
    await fireEvent.press(screen.getByTestId('inst-depth'))
    expect(mockPush).toHaveBeenLastCalledWith(depthHref('NSE', 'RELIANCE'))
    expect(mockReplace).not.toHaveBeenCalled()
  })

  test('iOS: Depth replaces the sheet, saying it came from it (its Back opens the sheet again)', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios')
    await open('NSE', 'RELIANCE')
    await fireEvent.press(screen.getByTestId('inst-depth'))
    expect(mockReplace).toHaveBeenLastCalledWith(`${depthHref('NSE', 'RELIANCE')}?from=sheet`)
    expect(mockPush).not.toHaveBeenCalled()
  })

  test('an index has no Depth: it has no book', async () => {
    await open('NSE_INDEX', 'NIFTY')
    expect(screen.queryByTestId('inst-depth')).toBeNull()
  })
})

describe("the account's own holding", () => {
  test('a holding shows its quantity at its average', async () => {
    await open(
      'NSE',
      'RELIANCE',
      {},
      {
        holdings: [
          {
            symbol: 'RELIANCE',
            exchange: 'NSE',
            product: 'CNC',
            quantity: 100,
            average_price: 1335.7,
          },
          { symbol: 'TCS', exchange: 'NSE', product: 'CNC', quantity: 5, average_price: 3000 },
        ],
        positions: [],
      },
    )
    expect(screen.getByTestId('inst-held')).toHaveTextContent('You hold 100 @ 1,335.70')
    expect(screen.queryByTestId('inst-position')).toBeNull()
  })

  test("an open position shows each product's net quantity at its average; a closed one none", async () => {
    await open(
      'NSE',
      'INFY',
      {},
      {
        holdings: [],
        positions: [
          { symbol: 'INFY', exchange: 'NSE', product: 'MIS', quantity: -50, average_price: 1213.1 },
          { symbol: 'INFY', exchange: 'NSE', product: 'CNC', quantity: 0, average_price: 1200 },
        ],
      },
    )
    expect(screen.getByTestId('inst-position')).toHaveTextContent('Position -50 MIS @ 1,213.10')
    expect(screen.queryByTestId('inst-held')).toBeNull()
  })

  // UX re-score 2026-12-07: the lines said what is held, not how it is doing
  test('the holding and each position carry their P&L at the live price, in the colour of its sign', async () => {
    const h = await open(
      'NSE',
      'RELIANCE',
      {},
      {
        holdings: [
          {
            symbol: 'RELIANCE',
            exchange: 'NSE',
            product: 'CNC',
            quantity: 100,
            average_price: 1335.7,
            pnl: -50,
            pnlpercent: -0.04,
          },
        ],
        positions: [
          {
            symbol: 'RELIANCE',
            exchange: 'NSE',
            product: 'MIS',
            quantity: -10,
            average_price: 1340,
          },
        ],
      },
    )
    // before a price comes, the book's own figure
    expect(screen.getByTestId('inst-held-pnl')).toHaveTextContent('P&L -₹50.00 (-0.04%)')
    await act(async () => h.store.put('NSE:RELIANCE', { ltp: 1332 }, 'ws'))
    // (1332 - 1335.70) x 100, against 1,33,570 invested
    expect(screen.getByTestId('inst-held')).toHaveTextContent('You hold 100 @ 1,335.70')
    expect(screen.getByTestId('inst-held-pnl')).toHaveTextContent('P&L -₹370.00 (-0.28%)')
    expect(screen.getByText('-₹370.00 (-0.28%)')).toHaveStyle({ color: trade.loss })
    // a short gains as the price falls: (1340 - 1332) x 10
    expect(screen.getByTestId('inst-position')).toHaveTextContent('Position -10 MIS @ 1,340.00')
    expect(screen.getByTestId('inst-position-pnl')).toHaveTextContent('P&L +₹80.00 (+0.60%)')
    expect(screen.getByText('+₹80.00 (+0.60%)')).toHaveStyle({ color: trade.profit })
    // it follows the price
    await act(async () => h.store.put('NSE:RELIANCE', { ltp: 1340.7 }, 'ws'))
    expect(screen.getByTestId('inst-held-pnl')).toHaveTextContent('P&L +₹500.00 (+0.37%)')
  })

  test('nothing held: no line', async () => {
    await open('NSE', 'WIPRO', {}, { holdings: [], positions: [] })
    expect(screen.queryByTestId('inst-held')).toBeNull()
    expect(screen.queryByTestId('inst-position')).toBeNull()
  })

  test('BUY and SELL are disabled while the broker is logged out', async () => {
    await open('NSE', 'RELIANCE')
    await act(() => useConnection.getState().set({ brokerSession: 'logged_out' }))
    expect(screen.getByTestId('inst-buy')).toBeDisabled()
    expect(screen.getByTestId('inst-sell')).toBeDisabled()
    await fireEvent.press(screen.getByTestId('inst-buy'))
    await fireEvent.press(screen.getByTestId('inst-sell'))
    expect(mockReplace).not.toHaveBeenCalled()
  })
})

describe('depth', () => {
  test('the ladder shows inside the sheet, and a bid opens a SELL LIMIT ticket at its price', async () => {
    useConnection.getState().set({ feed: 'live' })
    const h = await open('NSE', 'RELIANCE')
    await act(async () => h.store.put('NSE:RELIANCE', { ltp: 1424, depth: book(5) }, 'ws'))
    expect(screen.getByTestId('depth-ladder')).toBeOnTheScreen()
    await fireEvent.press(screen.getByTestId('depth-bid-0'))
    expect(mockReplace).toHaveBeenLastCalledWith(
      ticketHref({
        exchange: 'NSE',
        symbol: 'RELIANCE',
        action: 'SELL',
        pricetype: 'LIMIT',
        price: 1423.9,
      }),
    )
    // the panel's book is the sheet's one subscription: the header only reads its quote
    expect(modes(h)).toEqual([{ exchange: 'NSE', symbol: 'RELIANCE', mode: 3, depth: 5 }])
  })

  // UX re-score 2026-12-07 (a regression): at half height, with the holding and position lines
  // and the view-only reason, the depth showed its column heads and no level
  describe('at half height', () => {
    const layout = (y: number, height: number) => ({
      nativeEvent: { layout: { x: 0, y, width: 360, height } },
    })
    /** Lays the sheet out as an 800 dp phone does: its header, footer and actions row. */
    async function layOut(actions: { y: number; height: number }) {
      await fireEvent(screen.getByTestId('instrument-sheet'), 'layout', layout(0, 800))
      await fireEvent(screen.getByTestId('instrument-sheet-header'), 'layout', layout(0, 112))
      await fireEvent(screen.getByTestId('instrument-sheet-footer'), 'layout', layout(0, 150))
      await fireEvent(
        screen.getByTestId('inst-actions'),
        'layout',
        layout(actions.y, actions.height),
      )
    }
    const shown = () =>
      StyleSheet.flatten(
        screen.getByTestId('inst-depth-block', { includeHiddenElements: true }).props.style,
      )?.display !== 'none'
    const bodySpace = () =>
      StyleSheet.flatten(screen.getByTestId('instrument-sheet-body').props.style).maxHeight

    test('the sheet grows to keep three levels in view under the held lines and the reason', async () => {
      const h = await open('NSE', 'RELIANCE', {}, { viewOnly: true })
      await act(async () => h.store.put('NSE:RELIANCE', { ltp: 1424, depth: book(5) }, 'ws'))
      // the held lines and the actions above the depth end 128 dp down the body
      await layOut({ y: 60, height: 68 })
      const need = 128 + 16 + ladderPeek(3, Dimensions.get('window').fontScale)
      expect(bodySpace()).toBeGreaterThanOrEqual(need)
      // not the whole screen: what the sheet covers shows above it
      expect(bodySpace()).toBeLessThan(800 - 112 - 150)
      expect(shown()).toBe(true)
      expect(screen.getByTestId('depth-bid-2')).toBeOnTheScreen()
    })

    test('when three quarters of the screen cannot show three levels, the depth waits for full height', async () => {
      const h = await open('NSE', 'RELIANCE', {}, { viewOnly: true })
      await act(async () => h.store.put('NSE:RELIANCE', { ltp: 1424, depth: book(5) }, 'ws'))
      await layOut({ y: 300, height: 68 })
      // capped at three quarters: 600 - 112 - 150
      expect(bodySpace()).toBe(338)
      expect(shown()).toBe(false)
      // never a bare header: the ladder's heads are hidden with it
      expect(screen.queryByTestId('depth-ladder')).toBeNull()
      // still mounted, so the sheet's one subscription holds
      expect(screen.getByTestId('depth-ladder', { includeHiddenElements: true })).toBeTruthy()
      expect(modes(h)).toEqual([{ exchange: 'NSE', symbol: 'RELIANCE', mode: 3, depth: 5 }])
      await expand()
      expect(shown()).toBe(true)
      expect(screen.getByTestId('depth-bid-0')).toBeOnTheScreen()
      await expand()
      expect(shown()).toBe(false)
    })
  })
})

/** Caps on which a GTT reply for zerodha in LIVE showed `seen`. */
function gttCaps(seen: boolean): Capabilities {
  return { ...CAPS, features: { 'gtt:zerodha:live': seen } }
}

describe('Create GTT', () => {
  test('shows while the server serves GTT for the broker in this mode, and opens the GTT ticket', async () => {
    const h = await open('NSE', 'RELIANCE', {}, { caps: gttCaps(true), broker: 'zerodha' })
    expect(screen.queryByTestId('inst-gtt')).toBeNull() // the mode is not known yet
    await act(() => useConnection.getState().set({ analyzer: 'live' }))
    expect(screen.getByTestId('inst-gtt')).toHaveTextContent('Create GTT')
    await fireEvent.press(screen.getByTestId('inst-gtt'))
    expect(mockReplace).toHaveBeenLastCalledWith(gttHref({ exchange: 'NSE', symbol: 'RELIANCE' }))
    expect(h.requested()).not.toContain('gttorderbook')
  })

  test.each([
    ['a GTT reply showed none', { caps: gttCaps(false), broker: 'zerodha' }],
    ['the server is not probed yet', { broker: 'zerodha' }],
  ])('is hidden when %s', async (_n, o) => {
    const h = await open('NSE', 'RELIANCE', {}, o)
    await act(() => useConnection.getState().set({ analyzer: 'live' }))
    expect(screen.getByTestId('inst-buy')).toBeTruthy()
    expect(screen.queryByTestId('inst-gtt')).toBeNull()
    expect(h.requested()).not.toContain('gttorderbook')
  })
})

describe('option chain', () => {
  test.each([
    ['NFO', 'NIFTY30DEC26FUT', optionChainHref('NSE_INDEX', 'NIFTY')],
    ['CDS', 'USDINR26DEC26FUT', optionChainHref('CDS', 'USDINR')],
  ])("%s %s opens its underlying's chain", async (ex, sym, href) => {
    await open(ex, sym)
    expect(screen.getByTestId('inst-optionchain')).toHaveTextContent('Option chain')
    await fireEvent.press(screen.getByTestId('inst-optionchain'))
    expect(mockReplace).toHaveBeenLastCalledWith(href)
  })

  test('an NSE stock that lists no options has none (the one expiry read says so)', async () => {
    const h = await open('NSE', 'RELIANCE')
    expect(h.call).toHaveBeenCalledWith(
      'expiry',
      { symbol: 'RELIANCE', exchange: 'NFO', instrumenttype: 'options' },
      expect.anything(),
    )
    expect(screen.queryByTestId('inst-optionchain')).toBeNull()
  })
})

describe('(RF 5) the sheet without a drag', () => {
  const QUOTE = {
    ltp: 1424.5,
    open: 1410,
    high: 1430,
    low: 1405.25,
    close: 1418,
    volume: 1234567,
    average_price: 1420.1,
    last_quantity: 25,
    ltt: 1764150045, // 15:10:45 IST, in epoch seconds
    upper_circuit: '1559.8',
    lower_circuit: '1276.2',
  }

  test('the quote details show only at full height: the handle toggles them', async () => {
    const h = await open('NSE', 'RELIANCE')
    await tick(h, 'NSE', 'RELIANCE', QUOTE)
    expect(screen.queryByTestId('inst-quote-details')).toBeNull()
    await expand()
    expect(screen.getByTestId('inst-quote-details')).toBeOnTheScreen()
    const figure = (id: string) => screen.getByTestId(`inst-q-${id}`)
    expect(figure('open')).toHaveTextContent('1,410.00')
    expect(figure('high')).toHaveTextContent('1,430.00')
    expect(figure('low')).toHaveTextContent('1,405.25')
    expect(figure('close')).toHaveTextContent('1,418.00')
    expect(figure('volume')).toHaveTextContent('12,34,567')
    expect(figure('avg')).toHaveTextContent('1,420.10')
    expect(figure('ltq')).toHaveTextContent('25')
    expect(figure('ltt')).toHaveTextContent('15:10:45')
    expect(figure('lc')).toHaveTextContent('1,276.20')
    expect(figure('uc')).toHaveTextContent('1,559.80')
    // equities have no open interest
    expect(screen.queryByTestId('inst-q-oi')).toBeNull()
    await expand()
    expect(screen.queryByTestId('inst-quote-details')).toBeNull()
  })

  test('a figure the quote does not carry is left out; contracts in lots show OI', async () => {
    const h = await open('NFO', 'NIFTY30DEC26FUT')
    await tick(h, 'NFO', 'NIFTY30DEC26FUT', { ltp: 24100, close: 24000, oi: 750000 })
    await expand()
    expect(screen.getByTestId('inst-q-oi')).toHaveTextContent('7,50,000')
    expect(screen.getByTestId('inst-q-close')).toHaveTextContent('24,000.00')
    for (const id of ['open', 'high', 'low', 'volume', 'avg', 'ltq', 'ltt', 'lc', 'uc']) {
      expect(screen.queryByTestId(`inst-q-${id}`)).toBeNull()
    }
  })

  test('an index shows its quote details from its own mode-2 quote', async () => {
    const h = await open('NSE_INDEX', 'NIFTY')
    await tick(h, 'NSE_INDEX', 'NIFTY', { ltp: 24100, close: 24000, high: 24150 })
    await expand()
    expect(screen.getByTestId('inst-q-high')).toHaveTextContent('24,150.00')
  })

  test('an index shows its day (open, high, low, prev close) at half height, without volume', async () => {
    const h = await open('NSE_INDEX', 'NIFTY')
    await tick(h, 'NSE_INDEX', 'NIFTY', {
      ltp: 24100,
      open: 24010,
      high: 24150,
      low: 23990,
      close: 24000,
      volume: 1500,
      average_price: 24080,
      last_quantity: 3,
    })
    expect(screen.getByTestId('inst-q-open')).toHaveTextContent('24,010.00')
    expect(screen.getByTestId('inst-q-low')).toHaveTextContent('23,990.00')
    // an index trades nothing of its own: no volume, average or last quantity
    for (const id of ['volume', 'avg', 'ltq'])
      expect(screen.queryByTestId(`inst-q-${id}`)).toBeNull()
  })

  test('the backdrop closes the sheet: router.back once it has slid down', async () => {
    await open('NSE', 'RELIANCE')
    jest.useFakeTimers()
    await fireEvent.press(screen.getByTestId('instrument-sheet-backdrop'))
    await act(async () => jest.advanceTimersByTime(SHEET_CLOSE_MS - 1))
    expect(mockBack).not.toHaveBeenCalled()
    await act(async () => jest.advanceTimersByTime(1))
    expect(mockBack).toHaveBeenCalledTimes(1)
  })
})

describe('unchanged', () => {
  test('an expired contract shows only that: no actions, no depth and no feed slot', async () => {
    const h = await open('NFO', 'GONE')
    expect(screen.getByTestId('inst-unknown')).toBeTruthy()
    await expand()
    for (const id of ['inst-buy', 'inst-chart', 'inst-optionchain', 'inst-gtt', 'depth-ladder']) {
      expect(screen.queryByTestId(id)).toBeNull()
    }
    expect(screen.queryByTestId('inst-ltp')).toBeNull()
    expect(screen.queryByTestId('inst-quote-details')).toBeNull()
    expect(h.acquire).not.toHaveBeenCalled()
  })

  test('inst-watch adds to the active list, then removes', async () => {
    const h = await open('NSE', 'WIPRO')
    expect(screen.getByTestId('inst-watch')).toHaveAccessibleName('Add to Watchlist')
    await fireEvent.press(screen.getByTestId('inst-watch'))
    await settle()
    expect(h.saved().lists[0]?.items).toContainEqual({ exchange: 'NSE', symbol: 'WIPRO' })
    expect(screen.getByTestId('inst-watch')).toHaveAccessibleName('Remove from Watchlist')
    await fireEvent.press(screen.getByTestId('inst-watch'))
    await settle()
    expect(h.saved().lists[0]?.items).not.toContainEqual({ exchange: 'NSE', symbol: 'WIPRO' })
  })
})

describe('the instrument route', () => {
  test('a malformed link says so, in a sheet that closes', async () => {
    mockParams = { key: 'NSE' }
    await render(setup().tree(<InstrumentRoute />))
    expect(screen.getByText('This link is incomplete.')).toBeTruthy()
    jest.useFakeTimers()
    await fireEvent.press(screen.getByTestId('instrument-sheet-backdrop'))
    await act(async () => jest.advanceTimersByTime(SHEET_CLOSE_MS))
    expect(mockBack).toHaveBeenCalledTimes(1)
  })
})

describe('the chart route', () => {
  test('the chart route renders ChartScreen', async () => {
    mockParams = { key: 'NSE%3ARELIANCE' }
    await render(<ChartRoute />)
    expect(screen.getByTestId('chart-screen')).toHaveTextContent('NSE|RELIANCE')
  })
})

// The option chain route is the Option Chain feature's: features/optionchain/optionchain.test.tsx;
// the tools route the Tools feature's: features/tools/tools.test.tsx.
