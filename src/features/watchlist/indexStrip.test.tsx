import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, within } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import type { z } from 'zod'
import { profileStorage } from '~/core/config/storage'
import { createOrderEventBus } from '~/core/realtime/orderEvents'
import { createTickStore } from '~/core/realtime/tickStore'
import { LiveContext, type LiveServices } from '~/core/realtime/useLive'
import { TickStoreContext } from '~/core/realtime/useQuote'
import { useScreenActive } from '~/core/realtime/useScreenActive'
import { useConnection } from '~/core/services/connection'
import { type Services, ServicesProvider } from '~/core/services/services'
import { TradingProvider } from '~/market/trading'
import * as themeModule from '~/ui/theme'
import { buildTheme } from '~/ui/theme'
import funds from '../../../test/fixtures/openalgo-docs/funds.json'
import { memoryKV } from '../../../test/helpers/memoryKV'
import { IndexStrip } from './components/IndexStrip'
import { loadIndexStrip, loadIndexStripOpen, normalizeStrip, toggleIndex } from './indexStrip'

jest.mock('~/core/realtime/useScreenActive', () => ({ useScreenActive: jest.fn() }))

beforeEach(() => {
  ;(useScreenActive as jest.Mock).mockReturnValue(true)
  useConnection.getState().reset()
})

const NIFTY = 'NSE_INDEX:NIFTY'
const SENSEX = 'BSE_INDEX:SENSEX'
const VIX = 'NSE_INDEX:INDIAVIX'

const setup = async (seed?: unknown, o: { kv?: ReturnType<typeof memoryKV> } = {}) => {
  const store = createTickStore((fn) => fn(), { evictAfterMs: 0 })
  const kv = o.kv ?? memoryKV(seed ? { 'oa.p1.indexStrip': JSON.stringify(seed) } : {})
  const call = jest.fn(async (id: string, _body: unknown, schema: z.ZodType) => {
    if (id === 'funds') return schema.parse(funds)
    throw new Error(`unexpected ${id}`)
  })
  /** The feed subscriptions the chips hold now, by key. */
  const held = new Map<string, number>()
  const acquire = (r: { exchange: string; symbol: string }) => {
    const k = `${r.exchange}:${r.symbol}`
    held.set(k, (held.get(k) ?? 0) + 1)
    return () => held.set(k, (held.get(k) ?? 1) - 1)
  }
  const live = {
    realtime: { acquire, confirmedDepth: () => undefined },
    polling: { register: () => () => {} },
    store,
  } as unknown as LiveServices
  const services = {
    api: { call },
    store,
    storage: profileStorage(kv, 'p1'),
    profile: { get: () => ({ id: 'p1' }) },
    orderEvents: createOrderEventBus(),
  } as unknown as Services
  // no gc timer: it would hold the test process open
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Number.POSITIVE_INFINITY } },
  })
  const { unmount } = await render(
    <ServicesProvider value={services}>
      <TradingProvider now={Date.now}>
        <QueryClientProvider client={client}>
          <TickStoreContext.Provider value={store}>
            <LiveContext.Provider value={live}>
              <IndexStrip />
            </LiveContext.Provider>
          </TickStoreContext.Provider>
        </QueryClientProvider>
      </TradingProvider>
    </ServicesProvider>,
  )
  const funded = () => call.mock.calls.filter((c) => c[0] === 'funds').length
  const saved = () => JSON.parse(kv.data.get('oa.p1.indexStrip') ?? 'null')
  const holds = (k: string) => held.get(k) ?? 0
  return { store, kv, funded, saved, holds, unmount }
}

const settle = () =>
  act(async () => {
    // react-query tells its observers from a 0 ms timer
    await new Promise((r) => setTimeout(r, 0))
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })

describe('strip choices', () => {
  test('toggling keeps the choices order and never empties the strip', () => {
    expect(toggleIndex([NIFTY, SENSEX], VIX)).toEqual([NIFTY, SENSEX, VIX])
    expect(toggleIndex([NIFTY, SENSEX], NIFTY)).toEqual([SENSEX])
    expect(toggleIndex([NIFTY], NIFTY)).toEqual([NIFTY])
    expect(toggleIndex([NIFTY], 'NSE:RELIANCE')).toEqual([NIFTY])
  })

  test('a saved value is cleaned, and a bad one gives the default', async () => {
    expect(normalizeStrip([VIX, 'junk', NIFTY, NIFTY])).toEqual([NIFTY, VIX])
    expect(normalizeStrip([])).toEqual([NIFTY, SENSEX])
    const s = profileStorage(memoryKV({ 'oa.p1.indexStrip': '{"a":1}' }), 'p1')
    expect(await loadIndexStrip(s)).toEqual([NIFTY, SENSEX])
  })
})

describe('IndexStrip', () => {
  test('shows NIFTY and SENSEX chips with their price and change by default', async () => {
    const h = await setup()
    await settle()
    expect(screen.getByTestId('index-NIFTY')).toBeTruthy()
    expect(screen.getByTestId('index-SENSEX')).toBeTruthy()
    expect(screen.queryByTestId('index-INDIAVIX')).toBeNull()
    await act(async () => h.store.put(NIFTY, { ltp: 24500, close: 24400 }, 'ws'))
    expect(screen.getByTestId('index-NIFTY')).toHaveTextContent(/24,500\.00/)
    expect(screen.getByTestId('index-NIFTY')).toHaveTextContent(/\+100\.00/)
  })

  test('adding INDIAVIX persists and shows its chip', async () => {
    const h = await setup()
    await settle()
    await fireEvent.press(screen.getByTestId('index-edit'))
    await fireEvent.press(screen.getByTestId('index-pick-INDIAVIX'))
    await settle()
    expect(h.saved()).toEqual([NIFTY, SENSEX, VIX])
    expect(screen.getByTestId('index-INDIAVIX')).toBeTruthy()
  })

  test('a saved choice is read back', async () => {
    await setup([VIX])
    await settle()
    expect(screen.getByTestId('index-INDIAVIX')).toBeTruthy()
    expect(screen.queryByTestId('index-NIFTY')).toBeNull()
  })

  test('the last chip cannot be removed', async () => {
    const h = await setup([NIFTY])
    await settle()
    await fireEvent.press(screen.getByTestId('index-edit'))
    await fireEvent.press(screen.getByTestId('index-pick-NIFTY'))
    await settle()
    expect(screen.getByTestId('index-NIFTY')).toBeTruthy()
    expect(h.saved()).toEqual([NIFTY])
  })

  test('funds load only after expanding, and the panel shows the docs fixture', async () => {
    const h = await setup()
    await settle()
    expect(h.funded()).toBe(0)
    expect(screen.queryByTestId('index-panel')).toBeNull()
    await act(async () =>
      h.store.put(NIFTY, { ltp: 24500, open: 24410, high: 24550, low: 24390, close: 24400 }, 'ws'),
    )
    await fireEvent.press(screen.getByTestId('index-NIFTY'))
    await settle()
    expect(h.funded()).toBe(1)
    expect(screen.getByTestId('index-panel-available')).toHaveTextContent(/320\.66/)
    expect(screen.getByTestId('index-panel-used')).toHaveTextContent(/679\.34/)
    expect(screen.getByTestId('index-panel-open')).toHaveTextContent(/24,410\.00/)
    expect(screen.getByTestId('index-panel-high')).toHaveTextContent(/24,550\.00/)
    expect(screen.getByTestId('index-panel-low')).toHaveTextContent(/24,390\.00/)
    expect(screen.getByTestId('index-panel-close')).toHaveTextContent(/24,400\.00/)
    await fireEvent.press(screen.getByTestId('index-NIFTY'))
    expect(screen.queryByTestId('index-panel')).toBeNull()
  })

  test('index-toggle collapses the strip to its Indices bar and saves indexStripOpen false; a remount stays collapsed', async () => {
    const h = await setup()
    await settle()
    const toggle = () => screen.getByTestId('index-toggle')
    expect(toggle()).toHaveProp('accessibilityState', expect.objectContaining({ expanded: true }))
    expect(h.holds(NIFTY)).toBe(1)
    await fireEvent.press(screen.getByTestId('index-NIFTY'))
    await settle()
    expect(screen.getByTestId('index-panel')).toBeOnTheScreen()

    await fireEvent.press(toggle())
    await settle()
    expect(screen.queryByTestId('index-NIFTY')).toBeNull()
    expect(screen.queryByTestId('index-SENSEX')).toBeNull()
    expect(screen.queryByTestId('index-panel')).toBeNull()
    expect(screen.queryByTestId('index-edit')).toBeNull()
    expect(toggle()).toHaveProp('accessibilityState', expect.objectContaining({ expanded: false }))
    // UX review 2026-12-07: not the bare word "Indices" but a one-line ticker of each index,
    // which keeps its feed slot for that
    expect(screen.queryByText('Indices')).toBeNull()
    await act(async () => h.store.put(NIFTY, { ltp: 24500, close: 24400 }, 'ws'))
    expect(screen.getByTestId('index-ticker-NIFTY')).toHaveTextContent('NIFTY 24,500.00 +0.41%')
    expect(screen.getByTestId('index-ticker-SENSEX')).toHaveTextContent(/^SENSEX --/)
    expect(h.holds(NIFTY)).toBe(1)
    expect(h.holds(SENSEX)).toBe(1)
    expect(h.kv.data.get('oa.p1.indexStripOpen')).toBe('false')
    expect(await loadIndexStripOpen(profileStorage(h.kv, 'p1'))).toBe(false)

    await h.unmount()
    const again = await setup(undefined, { kv: h.kv })
    await settle()
    expect(screen.queryByTestId('index-NIFTY')).toBeNull()
    expect(screen.getByTestId('index-ticker-NIFTY')).toBeOnTheScreen()
    expect(again.holds(NIFTY)).toBe(1)
    await fireEvent.press(screen.getByTestId('index-toggle'))
    await settle()
    expect(screen.getByTestId('index-NIFTY')).toBeOnTheScreen()
    expect(h.kv.data.get('oa.p1.indexStripOpen')).toBe('true')
  })

  test('a tap on the collapsed ticker opens the strip again', async () => {
    await setup()
    await settle()
    await fireEvent.press(screen.getByTestId('index-toggle'))
    await settle()
    const ticker = screen.getByTestId('index-ticker')
    expect(ticker).toHaveProp('accessibilityRole', 'button')
    expect(ticker).toHaveAccessibleName(/Show indices/)
    await fireEvent.press(ticker)
    await settle()
    expect(screen.getByTestId('index-NIFTY')).toBeOnTheScreen()
    expect(screen.queryByTestId('index-ticker')).toBeNull()
  })

  test('UX review 2026-12-07: at font scale 1.3 the cards share the row and wrap, never cut off', async () => {
    await setup([NIFTY, 'NSE_INDEX:BANKNIFTY', SENSEX, VIX])
    await settle()
    const row = screen.getByTestId('index-chips')
    // a wrapping row, not a horizontal scroll that cuts the last card at the edge
    expect(row).toHaveStyle({ flexDirection: 'row', flexWrap: 'wrap' })
    for (const sym of ['NIFTY', 'BANKNIFTY', 'SENSEX', 'INDIAVIX']) {
      const chip = StyleSheet.flatten(screen.getByTestId(`index-${sym}`).props.style)
      // each card grows into the row's space and may shrink below its text's width
      expect(chip).toMatchObject({ flexGrow: 1, minWidth: 0 })
      expect(chip.width).toBeUndefined()
    }
  })

  test('the strip is open by default, and an unreadable saved value opens it too', async () => {
    expect(await loadIndexStripOpen(profileStorage(memoryKV(), 'p1'))).toBe(true)
    const bad = memoryKV({ 'oa.p1.indexStripOpen': '"no"' })
    expect(await loadIndexStripOpen(profileStorage(bad, 'p1'))).toBe(true)
  })

  test('funds are not asked for while the broker is logged out', async () => {
    const h = await setup()
    await act(() => useConnection.getState().set({ brokerSession: 'logged_out' }))
    await settle()
    await fireEvent.press(screen.getByTestId('index-NIFTY'))
    await settle()
    expect(screen.getByTestId('index-panel')).toBeTruthy()
    expect(h.funded()).toBe(0)
  })
})

// Paper "OpenAlgo Mobile v3" IndexStrip skin: literal values pinned for both looks (Foundations).
describe.each([
  [
    'light',
    {
      canvas: '#f5f5f5',
      line: '#e3e3e3',
      muted: '#6e6e6e',
      secondary: '#525252',
      profit: '#007a34',
      loss: '#cd1622',
    },
  ],
  [
    'dark',
    {
      canvas: '#040404',
      line: '#1e1e1e',
      muted: '#828282',
      secondary: '#ababab',
      profit: '#3ddf7d',
      loss: '#ff5e5e',
    },
  ],
] as const)('IndexStrip v3 skin, %s look', (scheme, want) => {
  let spy: jest.SpyInstance
  beforeEach(() => {
    spy = jest.spyOn(themeModule, 'useTheme').mockImplementation(() => buildTheme(scheme))
  })
  afterEach(() => {
    spy.mockRestore()
  })

  test('the strip sits on the canvas ground, with its divider line', async () => {
    await setup()
    await settle()
    const wrap = screen.getByTestId('index-chips').parent?.parent
    expect(wrap).toBeTruthy()
    expect(wrap).toHaveStyle({ backgroundColor: want.canvas, borderBottomColor: want.line })
  })

  test('a chip symbol and the expand chevron take the look colours', async () => {
    await setup()
    await settle()
    expect(screen.getByText('NIFTY')).toHaveStyle({ color: want.muted })
    expect(screen.getByText('SENSEX')).toHaveStyle({ color: want.muted })
  })

  test('the collapsed ticker shows a rise in profit, a fall in loss and a flat day in the secondary colour', async () => {
    const h = await setup()
    await settle()
    await fireEvent.press(screen.getByTestId('index-toggle'))
    await settle()
    const ticker = () => screen.getByTestId('index-ticker-NIFTY')

    await act(async () => h.store.put(NIFTY, { ltp: 24500, close: 24400 }, 'ws'))
    expect(within(ticker()).getByText(/^\+/)).toHaveStyle({ color: want.profit })

    await act(async () => h.store.put(NIFTY, { ltp: 24300, close: 24400 }, 'ws'))
    expect(within(ticker()).getByText(/^-\d/)).toHaveStyle({ color: want.loss })

    await act(async () => h.store.put(NIFTY, { ltp: 24400, close: 24400 }, 'ws'))
    expect(within(ticker()).getByText(/0\.00%/)).toHaveStyle({ color: want.secondary })
  })
})
