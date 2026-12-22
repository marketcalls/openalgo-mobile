import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, within } from '@testing-library/react-native'
import type { ReactElement } from 'react'
import { StyleSheet } from 'react-native'
import { usePrefs } from '~/core/config/prefs'
import { profileStorage } from '~/core/config/storage'
import { ApiError } from '~/core/http/errors'
import { createOrderEventBus } from '~/core/realtime/orderEvents'
import { createTickStore } from '~/core/realtime/tickStore'
import { type Services, ServicesProvider } from '~/core/services/services'
import { awaitSymbolPick } from '~/market/chart/symbolPick'
import { instrumentHref } from '~/market/links'
import { TradingProvider } from '~/market/trading'
import { WATCHLIST_LIMITS, WatchlistsSchema } from '~/market/watchlists/model'
import { TOAST_MS, ToastHost } from '~/ui/Toast'
import { ThemeProvider } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import { memoryKV } from '../../../test/helpers/memoryKV'
import SearchRoute from '../../app/(app)/search'
import { DEBOUNCE_MS, normalizeQuery } from './api'
import { CATEGORY_LABEL, SEARCH_CATEGORIES } from './categories'
import { SearchScreen } from './screens/SearchScreen'

const mockReplace = jest.fn()
const mockBack = jest.fn()
let mockParams: Record<string, string> = {}
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace, back: mockBack }),
  useLocalSearchParams: () => mockParams,
}))

beforeEach(() => {
  jest.useFakeTimers()
  mockParams = {}
})
afterEach(() => {
  jest.useRealTimers()
  jest.clearAllMocks()
})

type Row = Record<string, unknown>
const ITC: Row = { symbol: 'ITC', name: 'ITC LTD', exchange: 'NSE', lotsize: 1, tick_size: 0.05 }
const NIFTY: Row = { symbol: 'NIFTY', name: 'NIFTY 50', exchange: 'NSE_INDEX', tick_size: 0.05 }
const FUT: Row = { symbol: 'NIFTY30DEC26FUT', exchange: 'NFO', instrumenttype: 'FUTIDX' }
const CE: Row = { symbol: 'NIFTY30DEC2624000CE', exchange: 'NFO', instrumenttype: 'CE' }

const setup = (o: { rows?: Row[]; fail?: boolean } = {}) => {
  const kv = memoryKV()
  // the quote store the ranking reads an underlying's last price from
  const store = createTickStore((fn) => fn(), { evictAfterMs: 0 })
  const storage = profileStorage(kv, 'p1')
  const call = jest.fn(async (_id: string, _body: unknown, _schema: unknown) => {
    if (o.fail) throw new ApiError({ kind: 'Server', status: 500, endpoint: 'search' })
    return o.rows ?? [ITC, NIFTY]
  })
  const services = {
    api: { call },
    store,
    storage,
    caps: { get: () => ({ version: '2.0.3.5' }) },
    profile: { get: () => ({ id: 'p1' }) },
    orderEvents: createOrderEventBus(),
  } as unknown as Services
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrap = (node: ReactElement) => (
    <ServicesProvider value={services}>
      <TradingProvider now={Date.now}>
        <QueryClientProvider client={client}>
          {node}
          <ToastHost />
        </QueryClientProvider>
      </TradingProvider>
    </ServicesProvider>
  )
  const ui = (addTo?: string, pick?: string) => wrap(<SearchScreen addTo={addTo} pick={pick} />)
  /** The route itself, which reads its params. */
  const route = () => wrap(<SearchRoute />)
  return { kv, call, ui, route, store }
}

const type = (t: string) => fireEvent.changeText(screen.getByTestId('search-input'), t)
const textOf = (n: unknown): string =>
  typeof n === 'string' ? n : ((n as { children?: unknown[] }).children ?? []).map(textOf).join('')
/** The rows on screen, by id. */
const shown = () =>
  screen
    .queryAllByTestId(/^search-row-/)
    .map((n) => String(n.props.testID).slice('search-row-'.length))
/**
 * The rows the list holds, by id: here it renders only its first few, so they are read off its
 * scroll view, which carries the list's data.
 */
const listed = (): string[] => {
  let n = screen.getAllByTestId(/^search-row-/)[0]?.parent ?? null
  while (n && !Array.isArray(n.props.data)) n = n.parent
  return ((n?.props.data ?? []) as { exchange: string; symbol: string }[]).map(
    (r) => `${r.exchange}-${r.symbol}`,
  )
}
const settle = async (ms = DEBOUNCE_MS) => {
  await act(async () => void jest.advanceTimersByTime(ms))
  // let the request, the query and the cache write finish
  // (react-query notifies through a 0 ms timer)
  for (let i = 0; i < 5; i++) await act(async () => void jest.advanceTimersByTime(1))
}

describe('normalizeQuery', () => {
  test('trims, collapses spaces, upper-cases and cuts to 40', () => {
    expect(normalizeQuery('  bank   nifty ')).toBe('BANK NIFTY')
    expect(normalizeQuery('a'.repeat(50))).toBe('A'.repeat(40))
  })
})

describe('SearchScreen', () => {
  test('typing r, re, rel inside 300 ms sends one search for REL; one letter sends none', async () => {
    const h = setup()
    await render(h.ui())
    expect(screen.getByText('Type at least 2 letters')).toBeOnTheScreen()
    await type('r')
    await settle(1000)
    expect(h.call).not.toHaveBeenCalled()
    await type('re')
    await settle(100)
    await type('rel')
    await settle(100)
    expect(h.call).not.toHaveBeenCalled()
    await settle(DEBOUNCE_MS)
    expect(h.call).toHaveBeenCalledTimes(1)
    expect(h.call.mock.calls[0]?.slice(0, 2)).toEqual(['search', { query: 'REL' }])
  })

  test('tabs filter one search: no exchange is sent, and a tab shows only its rows', async () => {
    const h = setup({ rows: [ITC, NIFTY, FUT, CE] })
    await render(h.ui())
    const tabs = SEARCH_CATEGORIES.map((c) => screen.getByTestId(`search-tab-${c}`))
    expect(tabs.map((t) => t.props.accessibilityRole)).toEqual(SEARCH_CATEGORIES.map(() => 'tab'))
    expect(tabs.map((t) => textOf(t))).toEqual(SEARCH_CATEGORIES.map((c) => CATEGORY_LABEL[c]))
    expect(screen.getByTestId('search-tab-ALL')).toBeSelected()
    await type('ni')
    await settle()
    // ranked (rank.ts): the matches first, a share or index before its contracts; ITC, which the
    // fixture answers to any query, last
    const all = ['NSE_INDEX-NIFTY', 'NFO-NIFTY30DEC26FUT', 'NFO-NIFTY30DEC2624000CE', 'NSE-ITC']
    expect(shown()).toEqual(all)

    await fireEvent.press(screen.getByTestId('search-tab-FUTURES'))
    await settle()
    expect(screen.getByTestId('search-tab-FUTURES')).toBeSelected()
    expect(screen.getByTestId('search-tab-ALL')).not.toBeSelected()
    expect(shown()).toEqual(['NFO-NIFTY30DEC26FUT'])
    expect(screen.queryByTestId('search-row-NFO-NIFTY30DEC2624000CE')).toBeNull()
    await fireEvent.press(screen.getByTestId('search-tab-OPTIONS'))
    expect(shown()).toEqual(['NFO-NIFTY30DEC2624000CE'])
    await fireEvent.press(screen.getByTestId('search-tab-INDICES'))
    expect(shown()).toEqual(['NSE_INDEX-NIFTY'])
    await fireEvent.press(screen.getByTestId('search-tab-STOCKS'))
    expect(shown()).toEqual(['NSE-ITC'])
    await fireEvent.press(screen.getByTestId('search-tab-ALL'))
    await settle()
    expect(shown()).toEqual(all)

    // one search, with no exchange: the tabs only filter what it answered
    expect(h.call).toHaveBeenCalledTimes(1)
    expect(h.call.mock.calls[0]?.slice(0, 2)).toEqual(['search', { query: 'NI' }])
    expect(screen.queryByTestId('search-chip-NFO')).toBeNull()
  })

  test('UX review 2026-12-07: the strip never shrinks under a long list (that cut the underline off), underlines in the theme colour, and fades at its scrolling edge', async () => {
    const h = setup()
    await render(h.ui())
    const strip = screen.getByTestId('search-tabs')
    expect(StyleSheet.flatten(strip.props.style)).toMatchObject({ flexGrow: 0, flexShrink: 0 })
    // Android fades the edge a tab scrolls under, so a cut label reads as more to scroll to
    expect(strip.props.fadingEdgeLength).toBeGreaterThan(0)
    // the board's current underline is the accent (Live dark: #f94ad3)
    expect(screen.getByTestId('search-tab-ALL')).toHaveStyle({
      borderBottomColor: tokens.roles.dark.accent,
    })
    expect(screen.getByTestId('search-tab-STOCKS')).toHaveStyle({
      borderBottomColor: 'transparent',
    })
    void h
  })

  test('a tab with none of the results says so (RF 4)', async () => {
    const h = setup({ rows: [ITC, NIFTY] })
    await render(h.ui())
    await type('ni')
    await settle()
    await fireEvent.press(screen.getByTestId('search-tab-FUTURES'))
    expect(screen.getByTestId('search-tab-empty')).toHaveTextContent(
      'No futures in these results. Type more of the name.',
    )
    expect(screen.queryByText('No matching symbols')).toBeNull()
    expect(screen.queryByTestId('search-row-NSE-ITC')).toBeNull()
    await fireEvent.press(screen.getByTestId('search-tab-COMMODITIES'))
    expect(screen.getByTestId('search-tab-empty')).toHaveTextContent(
      'No commodities in these results. Type more of the name.',
    )
    // a query that finds nothing at all says that instead, on any tab
    h.call.mockImplementation(async () => [])
    await type('zz')
    await settle()
    expect(screen.getByText('No matching symbols')).toBeOnTheScreen()
    expect(screen.queryByTestId('search-tab-empty')).toBeNull()
  })

  test('100 rows per tab, out of everything the server answered', async () => {
    const calls = Array.from({ length: 120 }, (_, i) => ({
      symbol: `C${i}`,
      exchange: 'NFO',
      instrumenttype: 'CE',
    }))
    const futures = Array.from({ length: 5 }, (_, i) => ({
      symbol: `F${i}`,
      exchange: 'NFO',
      instrumenttype: 'FUTIDX',
    }))
    const h = setup({ rows: [...calls, ...futures] })
    await render(h.ui())
    await type('ni')
    await settle()
    expect(listed()).toHaveLength(100)
    // futures before options in All, then the calls in number order
    expect(listed().slice(0, 6)).toEqual([
      'NFO-F0',
      'NFO-F1',
      'NFO-F2',
      'NFO-F3',
      'NFO-F4',
      'NFO-C0',
    ])
    expect(listed().at(-1)).toBe('NFO-C94')
    await fireEvent.press(screen.getByTestId('search-tab-FUTURES'))
    expect(listed()).toEqual(['NFO-F0', 'NFO-F1', 'NFO-F2', 'NFO-F3', 'NFO-F4'])
    await fireEvent.press(screen.getByTestId('search-tab-OPTIONS'))
    expect(listed()).toHaveLength(100)
    expect(listed().at(-1)).toBe('NFO-C99')
    await fireEvent.press(screen.getByTestId('search-tab-ALL'))
    expect(listed()).toHaveLength(100)
    expect(h.call).toHaveBeenCalledTimes(1)
    // what a tab can show warms the instrument cache: the futures past the first 100 rows too
    const raw = h.kv.data.get('oa.p1.instruments') ?? ''
    expect(raw).toContain('"symbol":"F4"')
    expect(raw).toContain('"symbol":"C99"')
    expect(raw).not.toContain('"symbol":"C100"')
  })

  test('the toggle adds to and removes from the current list, from browse mode too', async () => {
    const h = setup()
    h.kv.data.set(
      'oa.p1.watchlists',
      JSON.stringify({
        version: 2,
        activeId: 'b',
        lists: [
          { id: 'a', name: 'Main', items: [{ exchange: 'NSE', symbol: 'SBIN' }] },
          { id: 'b', name: 'Swing', items: [] },
        ],
      }),
    )
    await render(h.ui())
    await type('it')
    await settle()
    const toggle = () => screen.getByTestId('search-toggle-NSE-ITC')
    expect(toggle()).toHaveProp('accessibilityLabel', 'Add ITC to Swing')
    expect(toggle()).not.toBeChecked()
    expect(screen.queryByTestId('search-added-NSE-ITC')).toBeNull()

    await act(async () => void fireEvent.press(toggle()))
    const saved = () =>
      WatchlistsSchema.parse(JSON.parse(h.kv.data.get('oa.p1.watchlists') ?? 'null')).lists
    expect(saved().map((l) => [l.id, l.items])).toEqual([
      ['a', [{ exchange: 'NSE', symbol: 'SBIN' }]],
      ['b', [{ exchange: 'NSE', symbol: 'ITC' }]],
    ])
    expect(within(toggle()).getByTestId('search-added-NSE-ITC')).toBeOnTheScreen()
    expect(toggle()).toBeChecked()
    expect(toggle()).toHaveProp('accessibilityLabel', 'Remove ITC from Swing')
    expect(screen.getByTestId('search-status')).toHaveTextContent('Added ITC to Swing')
    // the toggle is not the row: no sheet opened
    expect(mockReplace).not.toHaveBeenCalled()

    await act(async () => void fireEvent.press(toggle()))
    expect(saved().map((l) => [l.id, l.items.length])).toEqual([
      ['a', 1],
      ['b', 0],
    ])
    expect(screen.queryByTestId('search-added-NSE-ITC')).toBeNull()
    expect(toggle()).not.toBeChecked()
    expect(screen.getByTestId('search-status')).toHaveTextContent('Removed ITC from Swing')
    expect(mockReplace).not.toHaveBeenCalled()
    // a row press is still the sheet
    await fireEvent.press(screen.getByTestId('search-row-NSE-ITC'))
    expect(mockReplace).toHaveBeenCalledWith(instrumentHref('NSE', 'ITC'))
  })

  test('a full current list disables the plus and says This list is full; a tick still removes', async () => {
    const h = setup()
    const items = [
      ...Array.from({ length: WATCHLIST_LIMITS.items - 1 }, (_, i) => ({
        exchange: 'NSE',
        symbol: `X${i}`,
      })),
      { exchange: 'NSE', symbol: 'ITC' },
    ]
    h.kv.data.set(
      'oa.p1.watchlists',
      JSON.stringify({
        version: 2,
        activeId: 'default',
        lists: [{ id: 'default', name: 'Full', items }],
      }),
    )
    await render(h.ui())
    await type('ni')
    await settle()
    expect(screen.getByTestId('search-full')).toHaveTextContent('This list is full')
    const plus = screen.getByTestId('search-toggle-NSE_INDEX-NIFTY')
    expect(plus).toBeDisabled()
    expect(plus).toHaveProp('accessibilityLabel', 'This list is full')
    await act(async () => void fireEvent.press(plus))
    expect(screen.queryByTestId('search-status')).toBeNull()
    // the plus takes the touch: the row under it does not open
    expect(mockReplace).not.toHaveBeenCalled()
    const stored = () =>
      WatchlistsSchema.parse(JSON.parse(h.kv.data.get('oa.p1.watchlists') ?? 'null')).lists[0]
        ?.items ?? []
    expect(stored()).toHaveLength(WATCHLIST_LIMITS.items)

    const tick = screen.getByTestId('search-toggle-NSE-ITC')
    expect(tick).toBeEnabled()
    expect(tick).toBeChecked()
    expect(tick).toHaveProp('accessibilityLabel', 'Remove ITC from Full')
    await act(async () => void fireEvent.press(tick))
    expect(screen.getByTestId('search-status')).toHaveTextContent('Removed ITC from Full')
    expect(stored()).toHaveLength(WATCHLIST_LIMITS.items - 1)
    // room again: the plus is back
    expect(screen.queryByTestId('search-full')).toBeNull()
    expect(screen.getByTestId('search-toggle-NSE_INDEX-NIFTY')).toBeEnabled()
    expect(screen.getByTestId('search-toggle-NSE_INDEX-NIFTY')).toHaveProp(
      'accessibilityLabel',
      'Add NIFTY to Full',
    )
  })

  test('pick mode: a row goes to the chart that asked and the modal closes; a pick nobody waits for opens the instrument sheet', async () => {
    const onPick = jest.fn()
    const waiter = awaitSymbolPick(onPick)
    const h = setup()
    await render(h.ui(undefined, waiter.token))
    await type('it')
    await settle()
    await act(async () => void fireEvent.press(screen.getByTestId('search-row-NSE-ITC')))
    // the instrument alone, not the row's other fields
    expect(onPick.mock.calls).toEqual([[{ exchange: 'NSE', symbol: 'ITC' }]])
    expect(mockBack).toHaveBeenCalledTimes(1)
    expect(mockReplace).not.toHaveBeenCalled()
    // nothing went to a list
    expect(screen.queryByTestId('search-status')).toBeNull()

    // the pick was taken: another press finds nobody waiting, and opens the sheet
    await act(async () => void fireEvent.press(screen.getByTestId('search-row-NSE-ITC')))
    expect(onPick).toHaveBeenCalledTimes(1)
    expect(mockBack).toHaveBeenCalledTimes(1)
    expect(mockReplace).toHaveBeenCalledWith(instrumentHref('NSE', 'ITC'))
  })

  test('the route passes on a pick only in its token shape', async () => {
    const onPick = jest.fn()
    const waiter = awaitSymbolPick(onPick)
    mockParams = { pick: waiter.token }
    const h = setup()
    const { unmount } = await render(h.route())
    await type('it')
    await settle()
    await act(async () => void fireEvent.press(screen.getByTestId('search-row-NSE-ITC')))
    expect(onPick).toHaveBeenCalledTimes(1)
    expect(mockBack).toHaveBeenCalledTimes(1)
    await unmount()

    // not a token: browse mode, whatever a waiter's token is
    const other = jest.fn()
    const next = awaitSymbolPick(other)
    mockParams = { pick: `${next.token}/` }
    const again = setup()
    await render(again.route())
    await type('it')
    await settle()
    await act(async () => void fireEvent.press(screen.getByTestId('search-row-NSE-ITC')))
    expect(other).not.toHaveBeenCalled()
    expect(mockReplace).toHaveBeenCalledWith(instrumentHref('NSE', 'ITC'))
    next.cancel()
  })

  test('rows show the exchange, a Quote only badge for an index, and nothing else is flagged', async () => {
    const h = setup({
      rows: [
        ITC,
        NIFTY,
        { symbol: 'NIFTY30DEC26FUT', exchange: 'NFO', expiry: '30-DEC-26', strike: 0 },
      ],
    })
    await render(h.ui())
    await type('ni')
    await settle()
    expect(screen.getByTestId('search-row-NSE_INDEX-NIFTY')).toHaveTextContent(/Quote only/)
    expect(screen.getByTestId('search-row-NSE-ITC')).not.toHaveTextContent(/Quote only/)
    // a contract by the name a trader says, its symbol in the line under it
    expect(screen.getByTestId('search-row-NFO-NIFTY30DEC26FUT')).toHaveTextContent(
      'NIFTY FUT · 30 Dec 26NFO · NIFTY30DEC26FUT',
    )
  })

  // UX review 2026-12-07: "tata" listed BSE first, the far expiry first, and TATASTEEL late
  test('the answer is ranked before it is shown: TATASTEEL early, NSE before BSE, the nearest expiry first', async () => {
    const eq = (symbol: string, exchange: string, name: string) => ({
      symbol,
      exchange,
      name,
      instrumenttype: 'EQ',
    })
    const fut = (symbol: string, expiry: string) => ({
      symbol,
      exchange: 'NFO',
      name: 'TATASTEEL',
      expiry,
      instrumenttype: 'FUTSTK',
    })
    const h = setup({
      rows: [
        eq('TATACAP', 'BSE', 'TATA CAPITAL '),
        eq('TATACAP', 'NSE', 'TATA CAPITAL'),
        fut('TATASTEEL23FEB27FUT', '23-FEB-27'),
        fut('TATASTEEL25JAN27FUT', '25-JAN-27'),
        fut('TATASTEEL29DEC26FUT', '29-DEC-26'),
        eq('TATASTEEL', 'BSE', 'TATA STEEL'),
        eq('TATASTEEL', 'NSE', 'TATA STEEL'),
      ],
    })
    await render(h.ui())
    await type('tata')
    await settle()
    expect(shown()).toEqual([
      'NSE-TATASTEEL',
      'NSE-TATACAP',
      'BSE-TATASTEEL',
      'BSE-TATACAP',
      'NFO-TATASTEEL29DEC26FUT',
      'NFO-TATASTEEL25JAN27FUT',
      'NFO-TATASTEEL23FEB27FUT',
    ])
    // the name is trimmed: one space before the exchange
    expect(screen.getByTestId('search-row-BSE-TATACAP')).toHaveTextContent(
      'TATACAPTATA CAPITAL · BSE',
    )
  })

  // UX re-score 2026-12-07: NIFTY's options started at deep in-the-money strikes
  test("the options list nearest the money first when the quote store holds the underlying's price", async () => {
    const ce = (k: number) => ({
      symbol: `NIFTY08DEC26${k}CE`,
      exchange: 'NFO',
      name: 'NIFTY',
      expiry: '08-DEC-26',
      strike: k,
      instrumenttype: 'CE',
    })
    const h = setup({ rows: [NIFTY, ce(22050), ce(22100), ce(25700), ce(25750), ce(25800)] })
    // the watchlist's index strip had NIFTY a moment ago
    h.store.put('NSE_INDEX:NIFTY', { ltp: 25763.85 }, 'ws')
    await render(h.ui())
    await type('nifty')
    await settle()
    await fireEvent.press(screen.getByTestId('search-tab-OPTIONS'))
    expect(listed()).toEqual([
      'NFO-NIFTY08DEC2625750CE',
      'NFO-NIFTY08DEC2625800CE',
      'NFO-NIFTY08DEC2625700CE',
      'NFO-NIFTY08DEC2622100CE',
      'NFO-NIFTY08DEC2622050CE',
    ])
  })

  test('shows at most 100 rows', async () => {
    const many = Array.from({ length: 130 }, (_, i) => ({ symbol: `S${i}`, exchange: 'NSE' }))
    const h = setup({ rows: many })
    await render(h.ui())
    await type('z')
    // a query none of them starts with: they keep their number order
    await type('zz')
    await settle()
    expect(screen.getByTestId('search-row-NSE-S0')).toBeOnTheScreen()
    expect(screen.queryByTestId('search-row-NSE-S100')).toBeNull()
  })

  test('no rows says so; an error offers a retry', async () => {
    const empty = setup({ rows: [] })
    const { unmount } = await render(empty.ui())
    await type('zz')
    await settle()
    expect(screen.getByText('No matching symbols')).toBeOnTheScreen()
    await unmount()

    const bad = setup({ fail: true })
    await render(bad.ui())
    await type('zz')
    await settle()
    expect(screen.getByText('Try again')).toBeOnTheScreen()
    await fireEvent.press(screen.getByText('Try again'))
    await settle(0)
    expect(bad.call.mock.calls.length).toBeGreaterThan(1)
  })

  test('browse mode replaces the route with the instrument sheet', async () => {
    const h = setup()
    await render(h.ui())
    await type('it')
    await settle()
    expect(screen.queryByTestId('search-open-NSE-ITC')).toBeNull()
    await fireEvent.press(screen.getByTestId('search-row-NSE-ITC'))
    expect(mockReplace).toHaveBeenCalledWith('/instrument/NSE%3AITC')
  })

  test('add mode: search-open replaces the route with the instrument sheet and adds nothing', async () => {
    const h = setup()
    await render(h.ui('default'))
    await type('it')
    await settle()
    const open = screen.getByTestId('search-open-NSE-ITC')
    expect(open).toHaveProp('accessibilityLabel', 'Open ITC')
    await act(async () => void fireEvent.press(open))
    expect(mockReplace).toHaveBeenCalledWith(instrumentHref('NSE', 'ITC'))
    expect(screen.queryByTestId('search-status')).toBeNull()
    expect(screen.queryByTestId('search-added-NSE-ITC')).toBeNull()
  })

  test('add mode adds the symbol, shows a tick and a toast; a second tap says already there', async () => {
    const h = setup()
    await render(h.ui('default'))
    await type('it')
    await settle()
    expect(screen.queryByTestId('search-added-NSE-ITC')).toBeNull()
    await act(async () => void fireEvent.press(screen.getByTestId('search-row-NSE-ITC')))
    expect(screen.getByTestId('search-status')).toHaveTextContent('Added ITC to Watchlist')
    // rendered inside the search screen, not by the root host
    expect(screen.queryByTestId('toast')).toBeNull()
    expect(screen.getByTestId('search-added-NSE-ITC')).toBeOnTheScreen()
    expect(mockReplace).not.toHaveBeenCalled()
    const saved = WatchlistsSchema.parse(JSON.parse(h.kv.data.get('oa.p1.watchlists') ?? 'null'))
    expect(saved.lists[0]?.items.at(-1)).toEqual({ exchange: 'NSE', symbol: 'ITC' })
    // the saved defaults are kept, not replaced
    expect(saved.lists[0]?.items.length).toBeGreaterThan(1)

    await act(async () => void fireEvent.press(screen.getByTestId('search-row-NSE-ITC')))
    expect(screen.getByTestId('search-status')).toHaveTextContent('Already in this list')
    await act(async () => void jest.advanceTimersByTime(TOAST_MS))
    expect(screen.queryByTestId('search-status')).toBeNull()
  })

  test('add mode names the list as stored at tap time', async () => {
    const h = setup()
    h.kv.data.set(
      'oa.p1.watchlists',
      JSON.stringify({
        version: 2,
        activeId: 'default',
        lists: [{ id: 'default', name: 'Swing picks', items: [] }],
      }),
    )
    await render(h.ui('default'))
    await type('it')
    await settle()
    await act(async () => void fireEvent.press(screen.getByTestId('search-row-NSE-ITC')))
    expect(screen.getByTestId('search-status')).toHaveTextContent('Added ITC to Swing picks')
  })

  test('add mode on a full list says so', async () => {
    const h = setup()
    const items = Array.from({ length: WATCHLIST_LIMITS.items }, (_, i) => ({
      exchange: 'NSE',
      symbol: `X${i}`,
    }))
    h.kv.data.set(
      'oa.p1.watchlists',
      JSON.stringify({
        version: 2,
        activeId: 'default',
        lists: [{ id: 'default', name: 'Full', items }],
      }),
    )
    await render(h.ui('default'))
    await type('it')
    await settle()
    await act(async () => void fireEvent.press(screen.getByTestId('search-row-NSE-ITC')))
    expect(screen.getByTestId('search-status')).toHaveTextContent('This list is full (250)')
  })

  test('search results warm the instrument cache', async () => {
    const h = setup()
    await render(h.ui())
    await type('it')
    await settle()
    const raw = h.kv.data.get('oa.p1.instruments') ?? ''
    expect(raw).toContain('"symbol":"ITC"')
  })

  // UX review 2026-12-07: no recent searches. The phone keeps the last ten it opened or added.
  describe('recent searches', () => {
    const stored = (kv: ReturnType<typeof setup>['kv']) =>
      JSON.parse(kv.data.get('oa.p1.recentSearches') ?? 'null') as { symbol: string }[] | null

    test('a row opened from the results is remembered, and shows first when search opens again', async () => {
      const h = setup()
      const view = await render(h.ui())
      expect(screen.queryByTestId('search-recents')).toBeNull()
      expect(screen.getByText('Type at least 2 letters')).toBeOnTheScreen()
      await type('it')
      await settle()
      await act(async () => void fireEvent.press(screen.getByTestId('search-row-NSE-ITC')))
      await settle(0)
      expect(stored(h.kv)?.map((r) => r.symbol)).toEqual(['ITC'])
      await view.unmount()

      await render(h.ui())
      await settle(0)
      const recents = screen.getByTestId('search-recents')
      expect(recents).toHaveTextContent(/^Recent searches/)
      expect(within(recents).getByTestId('search-row-NSE-ITC')).toHaveTextContent(/ITC LTD · NSE/)
      // a recent is a result: its press opens the sheet, its toggle adds it
      mockReplace.mockClear()
      await act(async () => void fireEvent.press(screen.getByTestId('search-row-NSE-ITC')))
      expect(mockReplace).toHaveBeenCalledWith(instrumentHref('NSE', 'ITC'))
      expect(screen.getByTestId('search-toggle-NSE-ITC')).toBeOnTheScreen()
      // typing hides them for the results
      await type('ni')
      await settle()
      expect(screen.queryByTestId('search-recents')).toBeNull()
    })

    test('newest first, never twice, at most ten; Clear forgets them', async () => {
      const s = (i: number) => ({ symbol: `S${i}`, exchange: 'NSE' })
      const h = setup({ rows: [s(10), s(11), s(3)] })
      // ten already, newest first: S9 to S0
      h.kv.data.set(
        'oa.p1.recentSearches',
        JSON.stringify(Array.from({ length: 10 }, (_, i) => s(9 - i))),
      )
      await render(h.ui('default'))
      await type('zz')
      await settle()
      for (const sym of ['S10', 'S11']) {
        await act(async () => void fireEvent.press(screen.getByTestId(`search-open-NSE-${sym}`)))
      }
      // a repeat moves to the top
      await act(async () => void fireEvent.press(screen.getByTestId('search-open-NSE-S3')))
      await settle(0)
      expect(stored(h.kv)?.map((r) => r.symbol)).toEqual([
        'S3',
        'S11',
        'S10',
        'S9',
        'S8',
        'S7',
        'S6',
        'S5',
        'S4',
        'S2',
      ])
      await type('')
      await settle(0)
      expect(screen.getAllByTestId(/^search-row-/)).toHaveLength(10)
      const clear = screen.getByRole('button', { name: 'Clear recent searches' })
      expect(clear).toHaveStyle({ minHeight: 44 })
      await act(async () => void fireEvent.press(clear))
      await settle(0)
      expect(screen.queryByTestId('search-recents')).toBeNull()
      expect(h.kv.data.has('oa.p1.recentSearches')).toBe(false)
    })

    // UX re-score 2026-12-07: only a row opened was remembered, not one added to the watchlist
    test('a toggle that adds to the watchlist is remembered as a search; one that removes is not', async () => {
      const h = setup()
      await render(h.ui())
      await type('it')
      await settle()
      await act(async () => void fireEvent.press(screen.getByTestId('search-toggle-NSE-ITC')))
      await settle(0)
      expect(stored(h.kv)?.map((r) => r.symbol)).toEqual(['ITC'])
      // it shows as a recent once the query is cleared
      await type('')
      await settle(0)
      expect(
        within(screen.getByTestId('search-recents')).getByTestId('search-row-NSE-ITC'),
      ).toBeOnTheScreen()
      // a removal is not a search: NIFTY, added then removed, is remembered once, for its add
      await type('ni')
      await settle()
      await act(
        async () => void fireEvent.press(screen.getByTestId('search-toggle-NSE_INDEX-NIFTY')),
      )
      await settle(0)
      await act(
        async () => void fireEvent.press(screen.getByTestId('search-toggle-NSE_INDEX-NIFTY')),
      )
      await settle(0)
      expect(stored(h.kv)?.map((r) => r.symbol)).toEqual(['NIFTY', 'ITC'])
    })
  })

  // The v3 board (Pa8 Search, Search / Live dark and Search / Live light), pinned to the values
  // Paper reads off it. Each look is drawn with the theme's own tokens (v3-tokens.ts).
  describe('v3 board, Live light and Live dark', () => {
    const initialTheme = usePrefs.getState().theme
    afterEach(() => usePrefs.setState({ theme: initialTheme }))

    const BOARD = {
      dark: {
        accent: '#f94ad3',
        text: '#f3f3f3',
        text2: '#ababab',
        text3: '#828282',
        canvas: '#040404',
        surface: '#0a0a0a',
        raised: '#131313',
        edge: '#636363',
        line: '#1e1e1e',
        grid: '#141414',
        ink: '#f3f3f3',
      },
      light: {
        accent: '#c003a0',
        text: '#0f0f0f',
        text2: '#525252',
        text3: '#6e6e6e',
        canvas: '#f5f5f5',
        surface: '#ffffff',
        raised: '#f6f6f6',
        edge: '#808080',
        line: '#e3e3e3',
        grid: '#f0f0f0',
        ink: '#0f0f0f',
      },
    } as const

    /** The nearest ancestor of a node whose style has the given border radius (the input box). */
    const boxOf = (node: { parent: unknown; props: { style?: unknown } }) => {
      let n: { parent: unknown; props: { style?: unknown } } | null = node
      while (n && StyleSheet.flatten(n.props.style as never)?.borderRadius !== 6)
        n = n.parent as typeof n
      return n
    }

    test.each(['dark', 'light'] as const)('the %s look draws the board colours', async (look) => {
      usePrefs.setState({ theme: look })
      const L = BOARD[look]
      const h = setup({ rows: [ITC, NIFTY] })
      await render(<ThemeProvider>{h.ui()}</ThemeProvider>)

      // the input box sits on the raised ground with the edge line, 44 high
      expect(boxOf(screen.getByTestId('search-input'))).toHaveStyle({
        backgroundColor: L.raised,
        borderColor: L.edge,
        height: 44,
      })
      // the active tab: text, a 2 px accent underline; the others in text 2
      expect(screen.getByTestId('search-tab-ALL')).toHaveStyle({ borderBottomColor: L.accent })
      expect(within(screen.getByTestId('search-tab-ALL')).getByText('All')).toHaveStyle({
        color: L.text,
      })
      expect(within(screen.getByTestId('search-tab-STOCKS')).getByText('Stocks')).toHaveStyle({
        color: L.text2,
      })
      expect(screen.getByTestId('search-tabs')).toHaveStyle({ height: 40 })

      await type('ni')
      await settle()
      // a row: surface ground, grid rule, 60 high, title in text
      const row = screen.getByTestId('search-row-NSE_INDEX-NIFTY')
      expect(row).toHaveStyle({
        backgroundColor: L.surface,
        borderBottomColor: L.grid,
        minHeight: 60,
      })
      expect(within(row).getByText('NIFTY')).toHaveStyle({ color: L.text })
      // the line under it in text 3: the name, then the exchange, drawn apart so only the name is cut
      expect(row).toHaveTextContent(/NIFTY 50 · NSE_INDEX/)
      expect(within(row).getByText('NIFTY 50')).toHaveStyle({ color: L.text3 })
      expect(within(row).getByText('· NSE_INDEX')).toHaveStyle({ color: L.text3 })
      // the Quote only tag reads in text 2; the toggle is a 44 square hit area
      expect(within(row).getByText('Quote only')).toHaveStyle({ color: L.text2 })
      expect(screen.getByTestId('search-toggle-NSE_INDEX-NIFTY')).toHaveStyle({
        width: 44,
        height: 44,
      })

      // a toggle add shows the status pill in ink, its text on the canvas
      await act(async () => void fireEvent.press(screen.getByTestId('search-toggle-NSE-ITC')))
      await settle(0)
      expect(screen.getByTestId('search-status')).toHaveStyle({ backgroundColor: L.ink })
      expect(within(screen.getByTestId('search-status')).getByText(/Added ITC/)).toHaveStyle({
        color: L.canvas,
      })
    })
  })
})
