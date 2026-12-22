import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, within } from '@testing-library/react-native'
import type { ReactElement } from 'react'
import { BackHandler, StyleSheet } from 'react-native'
import InstrumentRoute from '~/app/(app)/instrument/[key]'
import OptionChainRoute from '~/app/(app)/optionchain/[key]'
import ToolRoute from '~/app/(app)/tools/[toolId]'
import type { Capabilities } from '~/core/capabilities/gates'
import { profileStorage } from '~/core/config/storage'
import { createOrderEventBus } from '~/core/realtime/orderEvents'
import type { QuotePatch } from '~/core/realtime/protocol'
import type { SubRequest } from '~/core/realtime/subscriptions'
import { createTickStore } from '~/core/realtime/tickStore'
import { LiveContext, type LiveServices } from '~/core/realtime/useLive'
import { TickStoreContext } from '~/core/realtime/useQuote'
import { useScreenActive } from '~/core/realtime/useScreenActive'
import { useConnection } from '~/core/services/connection'
import { type Services, ServicesProvider } from '~/core/services/services'
import { chartHref, depthHref, optionChainHref, ticketHref } from '~/market/links'
import { liveChain } from '~/market/options/live'
import { type ChainLeg, type OptionChain, OptionChainSchema } from '~/market/options/schemas'
import { VIEW_ONLY_REASON } from '~/market/tradeAccess'
import { TradingProvider } from '~/market/trading'
import { fmtOi, fmtPrice } from '~/ui/format'
import { ToastHost } from '~/ui/Toast'
import { buildTheme } from '~/ui/theme'
import * as motion from '~/ui/useReduceMotion'
import { chainReply } from '../../../test/helpers/chains'
import { expectLog, keepExpectedLogs } from '../../../test/helpers/consoleLogs'
import { memoryKV } from '../../../test/helpers/memoryKV'
import { CHAIN_LINK_INCOMPLETE, legTicket, OptionChainScreen, targetFromKey, targetFromU } from '.'
import { expiryPickerLook } from './components/ExpiryPicker'
import { legSheetLook } from './components/LegSheet'
import { strikeRowLook } from './components/StrikeRow'
import { underlyingPickerLook } from './components/UnderlyingPicker'
import { chainSession, type LadderRow, ladderItems, noExpiries, ticketCaption } from './model'
import { optionChainScreenLook } from './screens/OptionChainScreen'

jest.mock('~/core/realtime/useScreenActive', () => ({ useScreenActive: jest.fn() }))
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn() }
let mockParams: Record<string, string> = {}
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
}))
// FlashList measures native layout, which jest has none of: this stand-in renders every item and
// records what the screen asked of the list (its props at each render, its mounts, its scrolls).
const mockList = {
  props: [] as Record<string, unknown>[],
  mounts: 0,
  scrollToIndex: jest.fn(),
}
jest.mock('@shopify/flash-list', () => {
  const { createElement, Fragment, useEffect, useImperativeHandle } = require('react')
  const { ScrollView } = require('react-native')
  type MockListProps = {
    ref?: unknown
    testID?: string
    data: unknown[]
    keyExtractor: (item: unknown, i: number) => string
    renderItem: (info: { item: unknown; index: number }) => unknown
  }
  function FlashList(p: MockListProps) {
    useEffect(() => {
      mockList.mounts++
    }, [])
    useImperativeHandle(p.ref, () => ({ scrollToIndex: mockList.scrollToIndex }))
    mockList.props.push(p as unknown as Record<string, unknown>)
    return createElement(
      ScrollView,
      { testID: p.testID },
      p.data.map((item, index) =>
        createElement(
          Fragment,
          { key: p.keyExtractor(item, index) },
          p.renderItem({ item, index }),
        ),
      ),
    )
  }
  return { FlashList }
})

const PID = 'p1'
const EXPIRIES = ['02-DEC-26', '09-DEC-26', '30-DEC-26']
const NOW = Date.UTC(2026, 10, 30, 5, 0) // Mon 30 Nov 2026, 10:30 IST
const HOME = 'http://192.168.1.20:5000'
const TUNNEL = 'https://x.ngrok-free.app'
const { c, trade } = buildTheme('dark')

const capsOf = (version: string): Capabilities => ({
  host: 'https://algo.example.com',
  version,
  versionSource: 'app-info',
  endpoints: [],
  probed: {},
  fields: {},
  features: {},
  ws: { orderStream: true, ping: true, close1012: true, authDeadline: true },
  probedAt: 1,
})

type Body = Record<string, unknown>
type Answer = (body: Body) => unknown

type SetupOptions = {
  version?: string
  origin?: string
  /** Server minus device, as the clock read it from the `Date` header. */
  offsetMs?: number
  answers?: Record<string, Answer>
  /** A phone signed in without Trading (tradeAccess). */
  viewOnly?: boolean
}

function setup(o: SetupOptions = {}) {
  const version = o.version ?? '2.0.3.5'
  const old = version === '2.0.0.0'
  const caps = capsOf(version)
  const store = createTickStore((fn) => fn(), { evictAfterMs: 0 })
  const answers: Record<string, Answer> = {
    expiry: () => ({ status: 'success', data: EXPIRIES }),
    optionchain: (b) =>
      chainReply({ expiry: String(b.expiry_date), each: Number(b.strike_count), old }),
    symbol: (b) => ({
      status: 'success',
      data: { symbol: b.symbol, exchange: b.exchange, name: `${b.symbol}`, lotsize: 1 },
    }),
    ...o.answers,
  }
  const call = jest.fn(async (id: string, body: Body, schema: { parse(v: unknown): unknown }) => {
    const a = answers[id]
    if (!a) throw new Error(`unexpected ${id}`)
    return schema.parse(await a(body))
  })
  const releases: jest.Mock[] = []
  const acquire = jest.fn((_r: SubRequest) => {
    const release = jest.fn()
    releases.push(release)
    return release
  })
  const realtime = {
    acquire,
    isLive: () => false,
    confirmedDepth: () => undefined,
    status: () => ({ broker: null }),
    onStatus: () => () => {},
  }
  const polling = { register: () => () => {}, health: () => 'none', onHealth: () => () => {} }
  const live = { realtime, polling, store } as unknown as LiveServices
  const offset = o.offsetMs ?? 0
  const clock = {
    now: () => Date.now() + offset,
    offsetMs: () => offset,
    noteServerTs: jest.fn(),
    noteDate: jest.fn(),
  }
  // no gc timer: it would hold the test process open
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Number.POSITIVE_INFINITY } },
  })
  const services = {
    api: {
      call,
      get: jest.fn(async () => {
        throw new Error('no instruments here')
      }),
    },
    store,
    realtime,
    polling,
    caps: { get: () => caps, subscribe: () => () => {}, setFeature: jest.fn() },
    clock,
    queryClient: client,
    storage: profileStorage(memoryKV(), PID),
    profile: { get: () => ({ id: PID, broker: null, restOrigin: o.origin ?? HOME }) },
    orderEvents: createOrderEventBus(),
    auth: { getState: () => ({ viewOnly: o.viewOnly ?? false }), subscribe: () => () => {} },
  } as unknown as Services
  const tree = (node: ReactElement) => (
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
  let view: Awaited<ReturnType<typeof render>> | null = null
  return {
    store,
    call,
    acquire,
    releases,
    tree,
    async show(node: ReactElement = <OptionChainScreen initial={null} />) {
      view = await render(tree(node))
      await settle()
      return view
    },
    async rerender(node: ReactElement = <OptionChainScreen initial={null} />) {
      await view?.rerender(tree(node))
      await settle()
    },
    /** The bodies of each read of `id`, in order. */
    bodies: (id: string) => call.mock.calls.filter(([i]) => i === id).map(([, b]) => b),
    ids: () => call.mock.calls.map(([i]) => i),
    tick: (key: string, patch: QuotePatch) => act(async () => store.put(key, patch, 'ws')),
  }
}

/** The flash tint of the cell that holds `id`'s text (the nearest View above it), or null. */
function cellTint(id: string): string | null {
  let n = screen.getByTestId(id).parent
  while (n && n.type !== 'View') n = n.parent
  return (StyleSheet.flatten(n?.props.style)?.backgroundColor as string | undefined) ?? null
}

const settle = () =>
  act(async () => {
    // react-query tells its observers from a 0 ms timer
    await new Promise((r) => setTimeout(r, 0))
    for (let i = 0; i < 20; i++) await Promise.resolve()
    await new Promise((r) => setTimeout(r, 0))
    for (let i = 0; i < 20; i++) await Promise.resolve()
  })

const press = (id: string) => act(async () => fireEvent.press(screen.getByTestId(id)))
const text = (id: string) => {
  const parts: string[] = []
  const walk = (n: unknown): void => {
    if (typeof n === 'string') parts.push(n)
    else if (Array.isArray(n)) n.forEach(walk)
    else if (n && typeof n === 'object' && 'children' in n)
      walk((n as { children: unknown }).children)
  }
  walk(screen.getByTestId(id).children)
  return parts.join(' ')
}

/** The chain the fake server sends for these reads, parsed as the app parses it. */
const chainOf = (spec: Parameters<typeof chainReply>[0] = {}): OptionChain =>
  OptionChainSchema.parse(chainReply(spec))
/** The ATM (nearest-strike) call of the default chain: spot 24567.8, so 24550. */
const ATM = 24550
const legAt = (ch: OptionChain, strike: number, side: 'ce' | 'pe'): ChainLeg => {
  const leg = ch.chain.find((r) => r.strike === strike)?.[side]
  if (!leg) throw new Error(`no ${side} at ${strike}`)
  return leg
}

beforeEach(() => {
  ;(useScreenActive as jest.Mock).mockReturnValue(true)
  useConnection.getState().reset()
  mockList.props.length = 0
  mockList.mounts = 0
  chainSession.view = 'price'
  chainSession.greeks = ['iv', 'delta']
  mockParams = {}
  keepExpectedLogs()
})
afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
  jest.clearAllMocks()
})

describe('model', () => {
  test('links name the chain by the underlying or by the options exchange', () => {
    expect(targetFromKey('NSE_INDEX:NIFTY')).toEqual({
      optionsExchange: 'NFO',
      underlying: 'NIFTY',
    })
    expect(targetFromKey('NSE_INDEX%3ANIFTY')).toEqual({
      optionsExchange: 'NFO',
      underlying: 'NIFTY',
    })
    expect(targetFromKey('BSE_INDEX:SENSEX')).toEqual({
      optionsExchange: 'BFO',
      underlying: 'SENSEX',
    })
    expect(targetFromKey('NSE:M&M')).toEqual({ optionsExchange: 'NFO', underlying: 'M&M' })
    expect(targetFromKey('MCX:CRUDEOIL')).toEqual({
      optionsExchange: 'MCX',
      underlying: 'CRUDEOIL',
    })
    expect(targetFromU('NFO:NIFTY')).toEqual({ optionsExchange: 'NFO', underlying: 'NIFTY' })
    expect(targetFromU(undefined)).toBeNull()
    for (const bad of ['', 'NIFTY', 'NSE_INDEX:', 'MCX_INDEX:MCXCOMDEX', 'NFO:nifty', 'NFO:A B']) {
      expect(targetFromKey(bad)).toBeNull()
    }
  })

  test('legTicket: BUY at ask, SELL at bid, LTP when the book is empty, LIMIT with no price when nothing is priced; quantity in units', () => {
    const leg = legAt(chainOf(), ATM, 'ce')
    const priced = { ...leg, ltp: 120.5, bid: 120.45, ask: 120.55, lotsize: 75 }
    const base = { exchange: 'NFO', symbol: leg.symbol, quantity: 150 }
    expect(legTicket(priced, 'BUY', 2, 'NFO')).toEqual({
      ...base,
      action: 'BUY',
      pricetype: 'LIMIT',
      price: 120.55,
    })
    expect(legTicket(priced, 'SELL', 2, 'NFO')).toEqual({
      ...base,
      action: 'SELL',
      pricetype: 'LIMIT',
      price: 120.45,
    })
    const bookless = { ...priced, bid: 0, ask: 0 }
    expect(legTicket(bookless, 'BUY', 2, 'NFO')).toMatchObject({ pricetype: 'LIMIT', price: 120.5 })
    expect(legTicket(bookless, 'SELL', 2, 'NFO')).toMatchObject({
      pricetype: 'LIMIT',
      price: 120.5,
    })
    // never MARKET on an unpriced, likely illiquid option (controller ruling 2026-11-28): LIMIT
    // with no price, which the ticket never fills from a quote, so Review waits for a typed one
    const unpriced = { ...bookless, ltp: 0 }
    expect(legTicket(unpriced, 'BUY', 3, 'BFO')).toEqual({
      exchange: 'BFO',
      symbol: leg.symbol,
      action: 'BUY',
      pricetype: 'LIMIT',
      quantity: 225,
    })
    expect(ticketCaption(priced, 'BUY')).toBe('at 120.55 ask')
    expect(ticketCaption(bookless, 'SELL')).toBe('at 120.50 LTP')
    expect(ticketCaption(unpriced, 'BUY')).toBe('no quote: enter a price')
  })

  test('one live spot marks ATM, the money and its own place (ux OC-3)', () => {
    const rows = [24400, 24500, 24600].map((strike) => ({ strike, ce: null, pe: null }))
    const { items, atmIndex } = ladderItems(rows, 24567.8)
    expect(items.map((i) => (i.kind === 'spot' ? 'spot' : i.row.strike))).toEqual([
      24400,
      24500,
      'spot',
      24600,
    ])
    expect(atmIndex).toBe(3)
    const marks = items.filter((i): i is LadderRow => i.kind === 'row')
    expect(marks.map((m) => [m.atm, m.ceItm, m.peItm])).toEqual([
      [false, true, false],
      [false, true, false],
      [true, false, true],
    ])
    expect(ladderItems(rows, 24300).items[0]).toEqual({ kind: 'spot', spot: 24300 })
    expect(ladderItems(rows, 24700).items.at(-1)).toEqual({ kind: 'spot', spot: 24700 })
  })
})

describe('the screen', () => {
  test('opens on NIFTY NFO nearest expiry with 21 rows and ATM in view', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW)
    const h = setup()
    await h.show()
    // the budget's first load: one expiry read, one chain (design 12)
    expect(h.call.mock.calls.map(([id, body]) => [id, body])).toEqual([
      ['expiry', { symbol: 'NIFTY', exchange: 'NFO', instrumenttype: 'options' }],
      [
        'optionchain',
        {
          underlying: 'NIFTY',
          exchange: 'NFO',
          expiry_date: '02DEC26',
          strike_count: 10,
          with_greeks: true,
        },
      ],
    ])
    expect(text('oc-underlying')).toContain('NIFTY')
    expect(text('oc-expiry-0')).toBe('02 Dec · 2d')
    expect(text('oc-count')).toBe('±10')
    expect(screen.getAllByTestId(/^oc-row-/)).toHaveLength(21)
    // ATM is the strike nearest the spot, centred at the first layout
    const atmRow = screen.getByTestId(`oc-row-${ATM}`)
    expect(within(atmRow).getByTestId('oc-ce-ATM')).toBeTruthy()
    expect(within(atmRow).getByTestId('oc-pe-ATM')).toBeTruthy()
    const list = mockList.props.at(-1) as {
      initialScrollIndex: number
      initialScrollIndexParams: { viewOffset: number }
    }
    expect(list.initialScrollIndex).toBe(10)
    expect(list.initialScrollIndexParams.viewOffset).toBeLessThan(0)
    // the spot sits between the strikes around it
    const order = screen
      .getAllByTestId(/^oc-(row-\d+|spot)$/)
      .map((n) => String(n.props.testID))
      .slice(10, 13)
    expect(order).toEqual([`oc-row-${ATM}`, 'oc-spot', 'oc-row-24600'])
    // only the ladder scrolls: the header and the column heads are outside it (ux OC-1)
    const ladder = screen.getByTestId('oc-ladder')
    expect(within(ladder).queryByTestId('oc-colhead')).toBeNull()
    expect(within(ladder).queryByTestId('oc-expiry-0')).toBeNull()
    expect(screen.getByTestId('oc-colhead')).toBeTruthy()
    expect(text('oc-footer')).toMatch(/^PCR \d\.\d\d · CE OI .+ · PE OI .+ · Updated 10:30:00$/)
  })

  test('the header keeps the spot on one line at its width and More always in view (G9, OC-1)', async () => {
    const h = setup()
    await h.show()
    // the live price and its change never wrap: one line each, shrinking only as a last resort
    for (const id of ['oc-spot-ltp', 'oc-spot-change']) {
      const t = screen.getByTestId(id)
      expect([id, t.props.numberOfLines, t.props.adjustsFontSizeToFit]).toEqual([id, 1, true])
    }
    // the spot takes its own width; the underlying (flexShrink 1) gives way first
    let box = screen.getByTestId('oc-spot-ltp').parent
    while (box && StyleSheet.flatten(box.props.style)?.alignItems !== 'flex-end') box = box.parent
    const spot = StyleSheet.flatten(box?.props.style)
    expect(spot).toMatchObject({ flexShrink: 0, marginLeft: 'auto' })
    expect(spot.flex).toBeUndefined()
    expect(StyleSheet.flatten(screen.getByTestId('oc-underlying').props.style).flexShrink).toBe(1)
    // More sits outside the expiry chips' scroll, beside Greeks and the count
    const chip0 = screen.getByTestId('oc-expiry-0')
    let scroll = chip0.parent
    while (scroll && !scroll.props.horizontal) scroll = scroll.parent
    expect(scroll).toBeTruthy()
    if (!scroll) return
    expect(within(scroll).queryByTestId('oc-expiry')).toBeNull()
    expect(within(scroll).getByTestId('oc-expiry-1')).toBeTruthy()
    expect(screen.getByTestId('oc-expiry')).toBeTruthy()
  })

  // UX re-score 2026-12-07: no CALLS | PUTS line, and the strike count touched the right edge
  test("CALLS and PUTS name the halves over the column heads; the chips keep the board's 12 dp gutter", async () => {
    const h = setup()
    await h.show()
    const sides = screen.getByTestId('oc-sides')
    expect(within(sides).getByText('CALLS')).toBeTruthy()
    expect(within(sides).getByText('PUTS')).toBeTruthy()
    // CALLS on the left, PUTS on the right, the strike column's width between them
    expect(text('oc-sides')).toBe('CALLS PUTS')
    // just above the column heads
    const header = sides.parent
    const kids = header?.children.filter((n) => typeof n !== 'string') ?? []
    const ids = kids.map((n) => (typeof n === 'string' ? n : n.props.testID))
    expect(ids.indexOf('oc-colhead') - ids.indexOf('oc-sides')).toBe(1)
    // the row of chips (the v3 board's 48 dp row): the count ends on the gutter, the first expiry
    // starts on it
    let row = screen.getByTestId('oc-count').parent
    while (row && StyleSheet.flatten(row.props.style)?.height !== 48) row = row.parent
    expect(StyleSheet.flatten(row?.props.style).paddingRight).toBe(12)
    let scroll = screen.getByTestId('oc-expiry-0').parent
    while (scroll && !scroll.props.horizontal) scroll = scroll.parent
    expect(StyleSheet.flatten(scroll?.props.contentContainerStyle).paddingLeft).toBe(12)
  })

  // Review 2026-12-22: the expiry chips' scroll was as tall as a chip (32 dp) and clips what lies
  // outside it, so their 6 dp slop above and below was cut and their targets were 32 dp high
  test('every chip in the row of chips keeps a 44 dp target, its plate still drawn 32 high', async () => {
    const h = setup()
    await h.show()
    const style = (n: { props: { style?: unknown } }) =>
      StyleSheet.flatten(n.props.style as never) as Record<string, unknown>
    let row = screen.getByTestId('oc-count').parent
    while (row && style(row).height !== 48) row = row.parent
    if (!row) throw new Error('no row of chips')
    const rowHeight = style(row).height as number
    /** A chip's plate as drawn at the OS font scale: its 32, unless its word's line outgrows it. */
    const plateAt = (id: string, scale: number) => {
      const chip = screen.getByTestId(id)
      const word = within(chip).getByText(/./)
      const drawn = Math.min(scale, word.props.maxFontSizeMultiplier as number)
      const line = (style(word).lineHeight as number) * drawn
      return Math.max(
        style(chip).minHeight as number,
        line + 2 * (style(chip).borderWidth as number),
      )
    }
    for (const scale of [1, 1.3]) {
      for (const id of ['oc-expiry-0', 'oc-expiry-1']) {
        const chip = screen.getByTestId(id)
        let scroll = chip.parent
        while (scroll && !scroll.props.horizontal) scroll = scroll.parent
        if (!scroll) throw new Error(`no scroll around ${id}`)
        // the scroll fills the 48 dp row; its content is at least 44 high, the chips centred in it
        expect(style(scroll).alignSelf).toBe('stretch')
        const content = StyleSheet.flatten(scroll.props.contentContainerStyle)
        expect(content.alignItems).toBe('center')
        const inside = content.minHeight as number
        expect(inside).toBeGreaterThanOrEqual(44)
        expect(inside).toBeLessThanOrEqual(rowHeight)
        // the plate is drawn 32 high; its slop makes the target 44, all of it inside the scroll
        expect([id, scale, plateAt(id, scale)]).toEqual([id, scale, 32])
        const target = plateAt(id, scale) + 2 * chip.props.hitSlop
        expect([id, scale, target >= 44, target <= inside]).toEqual([id, scale, true, true])
      }
      // More, Greeks and the count sit in the 48 dp row itself, which holds their 44 dp targets
      for (const id of ['oc-expiry', 'oc-greeks', 'oc-count']) {
        expect([id, scale, plateAt(id, scale)]).toEqual([id, scale, 32])
        const target = plateAt(id, scale) + 2 * screen.getByTestId(id).props.hitSlop
        expect([id, scale, target >= 44, target <= rowHeight]).toEqual([id, scale, true, true])
      }
    }
  })

  test('a cell reads as a sentence; OI bars are neutral and the largest OI is bold', async () => {
    const h = setup()
    await h.show()
    const ch = chainOf()
    const atm = legAt(ch, ATM, 'ce')
    expect(screen.getByTestId('oc-ce-ATM').props.accessibilityLabel).toBe(
      `NIFTY 24,550 call, LTP ${fmtPrice(atm.ltp)}, OI ${fmtOi(atm.oi).replace('L', ' lakh')}`,
    )
    const bar = StyleSheet.flatten(screen.getByTestId('oc-oibar-ce-24550').props.style)
    expect([trade.profit, trade.loss, trade.buy, trade.sell]).not.toContain(bar.backgroundColor)
    // the v3 board's bar: the strong line colour
    expect(bar.backgroundColor).toBe(strikeRowLook('dark').lineStrong)
    // the ATM row holds the largest OI each side (the fixture's OI falls away from it)
    const oi = StyleSheet.flatten(screen.getByTestId('oc-ce-oi-24550').props.style)
    expect(oi.fontWeight).toBe('700')
    expect(
      StyleSheet.flatten(screen.getByTestId('oc-ce-oi-24600').props.style).fontWeight,
    ).not.toBe('700')
    // a number on the ATM row keeps the foreground colour (ux G20)
    expect(StyleSheet.flatten(screen.getByTestId('oc-ce-ltp-24550').props.style).color).toBe(
      c.foreground,
    )
    expect(h.ids()).not.toContain('search')
  })

  test('Greeks view shows IV and delta per side; a 2.0.0.0 server still shows them, from the derived expiry and the Date clock (RF 4)', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW)
    const h = setup({ version: '2.0.0.0', offsetMs: 180_000 })
    await h.show()
    // an older server is never sent with_greeks
    expect(h.bodies('optionchain')[0]).not.toHaveProperty('with_greeks')
    await press('oc-greeks')
    const want = liveChain(chainOf({ old: true }), () => undefined, {
      optionsExchange: 'NFO',
      underlyingKey: 'NSE_INDEX:NIFTY',
      clockOffsetMs: 180_000,
    })
    const ce = legAt(want, ATM, 'ce')
    const pe = legAt(want, ATM, 'pe')
    expect(ce.implied_volatility).toBeGreaterThan(0)
    expect(text('oc-colhead')).toBe('IV Delta Strike Delta IV')
    expect(text('oc-ce-ATM')).toBe(`${fmtPrice(ce.implied_volatility, 2)} ${fmtPrice(ce.delta, 4)}`)
    expect(text('oc-pe-ATM')).toBe(`${fmtPrice(pe.delta, 4)} ${fmtPrice(pe.implied_volatility, 2)}`)
    // the view and the pair stay for the session (ux OC-9)
    expect(chainSession.view).toBe('greeks')
  })

  test('the Greek chips switch to gamma and vega, two at a time', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW)
    const h = setup()
    await h.show()
    await press('oc-greeks')
    await press('oc-greek-gamma')
    expect(text('oc-colhead')).toBe('Delta Gamma Strike Gamma Delta')
    await press('oc-greek-vega')
    expect(text('oc-colhead')).toBe('Gamma Vega Strike Vega Gamma')
    const want = liveChain(chainOf(), () => undefined, {
      optionsExchange: 'NFO',
      underlyingKey: 'NSE_INDEX:NIFTY',
      clockOffsetMs: 0,
    })
    const ce = legAt(want, ATM, 'ce')
    expect(text('oc-ce-ATM')).toBe(`${fmtPrice(ce.gamma, 4)} ${fmtPrice(ce.vega, 2)}`)
    expect(screen.getByTestId('oc-greek-vega').props.accessibilityState).toMatchObject({
      selected: true,
    })
    expect(screen.getByTestId('oc-greek-iv').props.accessibilityState).toMatchObject({
      selected: false,
    })
    // a picked chip stays as it is
    await press('oc-greek-vega')
    expect(text('oc-colhead')).toBe('Gamma Vega Strike Vega Gamma')
  })

  test('on 2.0.0.0 the feed holds NSE_INDEX:NIFTY for the underlying (RF 4)', async () => {
    const h = setup({ version: '2.0.0.0' })
    await h.show()
    const held = h.acquire.mock.calls.map(([r]) => r)
    expect(held).toContainEqual({ exchange: 'NSE_INDEX', symbol: 'NIFTY', mode: 2 })
    const legs = held.filter((r) => r.exchange === 'NFO')
    expect(legs).toHaveLength(42)
    expect(legs.every((r) => r.mode === 3 && r.depth === 5)).toBe(true)
    // the underlying's tick drives the header
    await h.tick('NSE_INDEX:NIFTY', { ltp: 24601.25, close: 24447.8 })
    expect(text('oc-spot-ltp')).toBe('24,601.25')
  })

  test('tapping a CE opens the leg sheet; BUY pushes a LIMIT ticket for 2 lots in units', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW)
    const h = setup()
    await h.show()
    const leg = legAt(chainOf(), ATM, 'ce')
    await press('oc-ce-ATM')
    expect(screen.getByTestId('oc-leg-sheet')).toBeTruthy()
    expect(text('oc-leg-title')).toBe('NIFTY 24,550 CE')
    expect(text('oc-leg-sub')).toBe('02 Dec 26 · NFO · Lot 75')
    expect(text('oc-leg-lots')).toBe('1 lot · 75 qty')
    await press('oc-leg-lots-inc')
    expect(text('oc-leg-lots')).toBe('2 lots · 150 qty')
    expect(text('oc-leg-buy-caption')).toBe(`at ${fmtPrice(leg.ask)} ask`)
    expect(text('oc-leg-sell-caption')).toBe(`at ${fmtPrice(leg.bid)} bid`)
    expect(text('oc-leg-greeks')).toMatch(/IV .+Delta .+Gamma .+Theta .+Vega /)
    // the sheet follows the leg's own ticks: a new ask is the new BUY price
    await h.tick(`NFO:${leg.symbol}`, {
      ltp: 131.2,
      depth: {
        buy: [{ price: 131.1, quantity: 75 }],
        sell: [{ price: 131.35, quantity: 150 }],
        levels: 1,
      },
    })
    expect(text('oc-leg-buy-caption')).toBe('at 131.35 ask')
    await press('oc-leg-buy')
    expect(mockRouter.push).toHaveBeenLastCalledWith(
      ticketHref({
        exchange: 'NFO',
        symbol: leg.symbol,
        action: 'BUY',
        pricetype: 'LIMIT',
        price: 131.35,
        quantity: 150,
      }),
    )
    await press('oc-leg-sell')
    expect(mockRouter.push).toHaveBeenLastCalledWith(
      ticketHref({
        exchange: 'NFO',
        symbol: leg.symbol,
        action: 'SELL',
        pricetype: 'LIMIT',
        price: 131.1,
        quantity: 150,
      }),
    )
    // BUY is blue and on the left, SELL orange (the trade palette's fills)
    const pair = screen.getByTestId('oc-leg-trade')
    const ids = within(pair)
      .getAllByRole('button')
      .map((b) => b.props.testID)
    expect(ids).toEqual(['oc-leg-buy', 'oc-leg-sell'])
    expect(StyleSheet.flatten(screen.getByTestId('oc-leg-buy').props.style).backgroundColor).toBe(
      trade.buy,
    )
  })

  // UX re-score 2026-12-07: BUY and SELL were bright and live on a view-only phone, no reason
  test("a view-only phone: the leg sheet's BUY and SELL are disabled, with the reason and the header's chips", async () => {
    useConnection.getState().set({ analyzer: 'analyze' })
    const h = setup({ viewOnly: true })
    await h.show()
    await press('oc-ce-ATM')
    const sheet = within(screen.getByTestId('oc-leg-sheet'))
    // the chips the scrim hides: ANALYZE and View only, in the sheet's own header
    expect(sheet.getByTestId('mode-chips')).toBeTruthy()
    expect(sheet.getByTestId('mode-badge')).toHaveTextContent('ANALYZE')
    expect(sheet.getByTestId('badge-view-only')).toBeTruthy()
    expect(sheet.getByTestId('view-only-note')).toHaveTextContent(VIEW_ONLY_REASON)
    expect(screen.getByTestId('oc-leg-buy')).toBeDisabled()
    expect(screen.getByTestId('oc-leg-sell')).toBeDisabled()
    await press('oc-leg-buy')
    await press('oc-leg-sell')
    expect(mockRouter.push).not.toHaveBeenCalled()
    // the chart and the depth still open
    await press('oc-leg-chart')
    expect(mockRouter.push).toHaveBeenCalledTimes(1)
  })

  test('a phone that may trade: the leg sheet shows no reason and BUY is live', async () => {
    const h = setup()
    await h.show()
    await press('oc-ce-ATM')
    expect(screen.queryByTestId('view-only-note')).toBeNull()
    expect(screen.queryByTestId('badge-view-only')).toBeNull()
    expect(screen.getByTestId('oc-leg-buy')).toBeEnabled()
  })

  test('the v3 leg sheet: the contract and its LTP side by side, one stepper box, BUY blue and SELL orange over their captions, the facts labelled in text 3', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW)
    const h = setup()
    await h.show()
    await press('oc-ce-ATM')
    const look = legSheetLook('dark')
    const style = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style)
    const inkOf = (id: string, words: string) =>
      StyleSheet.flatten(within(screen.getByTestId(id)).getByText(words).props.style).color
    // the contract over its expiry line, the LTP over its change
    expect(style('oc-leg-title')).toMatchObject({
      color: look.text,
      fontSize: 18,
      lineHeight: 28,
      fontWeight: '600',
    })
    expect(style('oc-leg-sub')).toMatchObject({ color: look.text3, fontSize: 12 })
    expect(style('oc-leg-ltp')).toMatchObject({ color: look.text, fontSize: 16, fontWeight: '600' })
    expect([look.profit, look.loss, look.text3]).toContain(style('oc-leg-change').color)
    // one box inside the line; at 1 lot the − step is dead, in text 3 at full strength
    expect(style('oc-leg-stepper')).toMatchObject({ borderColor: look.line, borderWidth: 1 })
    expect(style('oc-leg-lots').color).toBe(look.text)
    expect(screen.getByTestId('oc-leg-lots-dec')).toBeDisabled()
    expect(inkOf('oc-leg-lots-dec', '−')).toBe(look.text3)
    expect(inkOf('oc-leg-lots-inc', '+')).toBe(look.text)
    for (const id of ['oc-leg-lots-dec', 'oc-leg-lots-inc']) {
      expect(style(id)).toMatchObject({ width: 44, minHeight: 44 })
      expect(style(id).opacity).toBeUndefined()
    }
    // BUY on the buy blue and SELL on the sell orange, their words on-fill, captions in text 2
    expect(style('oc-leg-buy')).toMatchObject({ backgroundColor: look.buy, minHeight: 48 })
    expect(style('oc-leg-sell')).toMatchObject({ backgroundColor: look.sell, minHeight: 48 })
    expect(inkOf('oc-leg-buy', 'BUY')).toBe(look.onFill)
    expect(inkOf('oc-leg-sell', 'SELL')).toBe(look.onFill)
    expect(style('oc-leg-buy-caption').color).toBe(look.text2)
    expect(style('oc-leg-sell-caption').color).toBe(look.text2)
    // Chart and Depth: ghost words in text 2, still 44 dp targets
    expect(inkOf('oc-leg-chart', 'Chart')).toBe(look.text2)
    expect(inkOf('oc-leg-depth', 'Depth')).toBe(look.text2)
    expect(style('oc-leg-chart').minHeight).toBe(44)
    expect(style('oc-leg-depth').minHeight).toBe(44)
    // a fact's label in text 3 over its value in the text colour (a missing one's dash in text 3)
    const labels = ['Bid', 'Ask', 'OI', 'Volume', 'IV', 'Delta', 'Gamma', 'Theta', 'Vega']
    for (const label of labels) expect(inkOf('oc-leg-greeks', label)).toBe(look.text3)
    const values = within(screen.getByTestId('oc-leg-greeks'))
      .getAllByText(/./)
      .filter((n) => !labels.includes(String(n.props.children)))
    expect(values).toHaveLength(labels.length)
    for (const v of values) {
      expect(StyleSheet.flatten(v.props.style).color).toBe(
        v.props.children === '–' ? look.text3 : look.text,
      )
    }
  })

  test("a view-only phone: the leg sheet's disabled BUY and SELL are the raised plate with their words in text 3, never faded", async () => {
    const h = setup({ viewOnly: true })
    await h.show()
    await press('oc-ce-ATM')
    const look = legSheetLook('dark')
    for (const [id, words] of [
      ['oc-leg-buy', 'BUY'],
      ['oc-leg-sell', 'SELL'],
    ] as const) {
      expect(screen.getByTestId(id)).toBeDisabled()
      const s = StyleSheet.flatten(screen.getByTestId(id).props.style)
      expect(s).toMatchObject({ backgroundColor: look.raised, borderColor: look.line })
      expect(s.opacity).toBeUndefined()
      expect(
        StyleSheet.flatten(within(screen.getByTestId(id)).getByText(words).props.style).color,
      ).toBe(look.text3)
    }
  })

  test('chart and depth open from the leg sheet', async () => {
    const h = setup()
    await h.show()
    const leg = legAt(chainOf(), 24600, 'pe')
    await press('oc-pe-24600')
    await press('oc-leg-chart')
    expect(mockRouter.push).toHaveBeenLastCalledWith(chartHref('NFO', leg.symbol))
    await press('oc-leg-depth')
    expect(mockRouter.push).toHaveBeenLastCalledWith(depthHref('NFO', leg.symbol))
  })

  test('switching expiry twice fast renders only the last reply (RF 3)', async () => {
    const held = new Map<string, (v: unknown) => void>()
    const h = setup({
      answers: {
        optionchain: (b) => {
          const expiry = String(b.expiry_date)
          const reply = chainReply({ expiry, bump: expiry === '30DEC26' ? 7 : 3 })
          if (expiry === '02DEC26') return reply
          return new Promise((resolve) => held.set(expiry, () => resolve(reply)))
        },
      },
    })
    await h.show()
    await press('oc-expiry-1')
    expect(screen.getByTestId('oc-skeleton')).toBeTruthy()
    await press('oc-expiry')
    await press('oc-expiry-row-2')
    expect(h.bodies('optionchain').map((b) => b.expiry_date)).toEqual([
      '02DEC26',
      '09DEC26',
      '30DEC26',
    ])
    await act(async () => held.get('30DEC26')?.(null))
    await settle()
    await act(async () => held.get('09DEC26')?.(null))
    await settle()
    const last = legAt(chainOf({ expiry: '30DEC26', bump: 7 }), ATM, 'ce')
    const stale = legAt(chainOf({ expiry: '09DEC26', bump: 3 }), ATM, 'ce')
    expect(text(`oc-ce-ltp-${ATM}`)).toBe(fmtPrice(last.ltp))
    expect(text(`oc-ce-ltp-${ATM}`)).not.toBe(fmtPrice(stale.ltp))
    expect(screen.queryByTestId('oc-skeleton')).toBeNull()
    expect(text('oc-expiry')).toBe('30 Dec ▾')
  })

  test('the expiry and count sheets mark the chosen row with its tint, its name in the accent and a tick; rows stay 48 dp', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW)
    const h = setup()
    await h.show()
    const look = expiryPickerLook('dark')
    const style = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style)
    const inkOf = (row: string, words: string) =>
      StyleSheet.flatten(within(screen.getByTestId(row)).getByText(words).props.style).color
    await press('oc-expiry')
    const sheet = within(screen.getByTestId('oc-expiry-sheet'))
    // the nearest expiry is the chain's: tinted, its name and tick in the accent, its days in text 2
    expect(style('oc-expiry-row-0').backgroundColor).toBe(look.accentSoft)
    expect(inkOf('oc-expiry-row-0', '02 Dec 26')).toBe(look.accent)
    expect(inkOf('oc-expiry-row-0', '2d')).toBe(look.text2)
    expect(sheet.getAllByTestId('oc-expiry-sheet-current')).toHaveLength(1)
    expect(
      within(screen.getByTestId('oc-expiry-row-0')).getByTestId('oc-expiry-sheet-current'),
    ).toBeTruthy()
    // the others: no tint, the name in the text colour, the days in text 3
    expect(style('oc-expiry-row-1').backgroundColor).toBe('transparent')
    expect(inkOf('oc-expiry-row-1', '09 Dec 26')).toBe(look.text)
    expect(inkOf('oc-expiry-row-1', '9d')).toBe(look.text3)
    for (const i of [0, 1, 2]) expect(style(`oc-expiry-row-${i}`).minHeight).toBe(48)
    await press('oc-expiry-row-1')
    await settle()
    await press('oc-count')
    expect(style('oc-count-10').backgroundColor).toBe(look.accentSoft)
    expect(inkOf('oc-count-10', '±10 strikes')).toBe(look.accent)
    expect(
      within(screen.getByTestId('oc-count-10')).getByTestId('oc-count-sheet-current'),
    ).toBeTruthy()
    expect(style('oc-count-25').backgroundColor).toBe('transparent')
    expect(style('oc-count-25').minHeight).toBe(48)
  })

  test('live: optionchain every 30 s; polling home 5 s, tunnel 10 s; hidden: none (RF 3)', async () => {
    jest.useFakeTimers({ now: NOW })
    const advance = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)))
    const h = setup({ origin: HOME })
    await render(h.tree(<OptionChainScreen initial={null} />))
    await advance(0)
    const chains = () => h.bodies('optionchain').length
    expect(chains()).toBe(1)
    await advance(29_000)
    expect(chains()).toBe(1)
    await advance(1_000)
    expect(chains()).toBe(2)
    // a refetch never moves the ladder (ux OC-4)
    expect(mockList.scrollToIndex).not.toHaveBeenCalled()
    expect(mockList.mounts).toBe(1)

    await act(async () => useConnection.getState().set({ feed: 'polling' }))
    expect(text('oc-polling-note')).toBe('Polling: prices refresh every 5 s.')
    await advance(5_000)
    expect(chains()).toBe(3)
    await advance(5_000)
    expect(chains()).toBe(4)

    ;(useScreenActive as jest.Mock).mockReturnValue(false)
    await screen.rerender(h.tree(<OptionChainScreen initial={null} />))
    await advance(60_000)
    expect(chains()).toBe(4)
    expect(h.ids().filter((id) => id === 'expiry')).toHaveLength(1)
    await screen.unmount()

    const t = setup({ origin: TUNNEL })
    ;(useScreenActive as jest.Mock).mockReturnValue(true)
    await render(t.tree(<OptionChainScreen initial={null} />))
    await advance(0)
    expect(text('oc-polling-note')).toBe('Polling: prices refresh every 10 s.')
    await advance(9_000)
    expect(t.bodies('optionchain')).toHaveLength(1)
    await advance(1_000)
    expect(t.bodies('optionchain')).toHaveLength(2)
  })

  test('legs are held at Depth while active and all released on blur', async () => {
    const h = setup()
    await h.show()
    expect(h.acquire).toHaveBeenCalledTimes(43)
    expect(h.acquire).toHaveBeenCalledWith({ exchange: 'NSE_INDEX', symbol: 'NIFTY', mode: 2 })
    expect(h.releases.every((r) => r.mock.calls.length === 0)).toBe(true)
    // a refetch of the same chain holds nothing again
    await act(async () => h.store.put('NSE_INDEX:NIFTY', { ltp: 24570 }, 'ws'))
    expect(h.acquire).toHaveBeenCalledTimes(43)
    ;(useScreenActive as jest.Mock).mockReturnValue(false)
    await h.rerender()
    expect(h.releases).toHaveLength(43)
    expect(h.releases.every((r) => r.mock.calls.length === 1)).toBe(true)
  })

  test('±25 strikes: 51 rows, at most 103 symbols held, the ladder centred anew', async () => {
    const h = setup()
    await h.show()
    expect(mockList.mounts).toBe(1)
    await press('oc-count')
    await press('oc-count-25')
    await settle()
    expect(h.bodies('optionchain').at(-1)).toMatchObject({ strike_count: 25 })
    expect(text('oc-count')).toBe('±25')
    expect(screen.getAllByTestId(/^oc-row-/)).toHaveLength(51)
    // the ±10 holds went with the old chain; the new one holds its 102 legs and the underlying
    expect(h.releases.slice(0, 43).every((r) => r.mock.calls.length === 1)).toBe(true)
    expect(h.acquire).toHaveBeenCalledTimes(43 + 103)
    expect(mockList.mounts).toBe(2)
    expect((mockList.props.at(-1) as { initialScrollIndex: number }).initialScrollIndex).toBe(25)
  })

  test('polling holds nothing on the feed; a stale store is not merged into the chain', async () => {
    useConnection.getState().set({ feed: 'polling' })
    const h = setup()
    const leg = legAt(chainOf(), ATM, 'ce')
    h.store.put(`NFO:${leg.symbol}`, { ltp: 999 }, 'ws')
    await h.show()
    expect(h.acquire).not.toHaveBeenCalled()
    expect(text(`oc-ce-ltp-${ATM}`)).toBe(fmtPrice(leg.ltp))
  })

  test('first load is a skeleton; a failed read offers Try again; an empty chain says what to do', async () => {
    let fail = true
    const h = setup({
      answers: {
        optionchain: (b) => {
          if (fail) throw new Error('down')
          return { ...chainReply({ expiry: String(b.expiry_date) }), chain: [] }
        },
      },
    })
    await render(h.tree(<OptionChainScreen initial={null} />))
    expect(screen.getByTestId('oc-skeleton')).toBeTruthy()
    expect(screen.getAllByTestId(/^oc-skeleton-row-/)).toHaveLength(11)
    // the header is usable meanwhile
    expect(screen.getByTestId('oc-underlying')).toBeTruthy()
    await settle()
    expect(screen.getByTestId('oc-error')).toBeTruthy()
    fail = false
    await act(async () => fireEvent.press(screen.getByText('Try again')))
    await settle()
    expect(screen.getByText('No strikes for NIFTY 02 Dec.')).toBeTruthy()
    await press('oc-empty-expiry')
    expect(screen.getByTestId('oc-expiry-sheet')).toBeTruthy()
  })

  test('no expiries listed (the server mid-reload): Try again reads the list again, and the chain follows', async () => {
    let listed: string[] = []
    const h = setup({ answers: { expiry: () => ({ status: 'success', data: listed }) } })
    await render(h.tree(<OptionChainScreen initial={null} />))
    await settle()
    expect(screen.getByText(noExpiries('NIFTY'))).toBeTruthy()
    expect(screen.getByTestId('oc-empty-underlying')).toBeTruthy()
    listed = EXPIRIES
    await press('oc-empty-retry')
    await settle()
    expect(screen.queryByText(noExpiries('NIFTY'))).toBeNull()
    expect(screen.getByTestId(`oc-ce-ltp-${ATM}`)).toBeTruthy()
  })

  test('a failed refresh keeps the rows and says when it failed', async () => {
    jest.useFakeTimers({ now: NOW })
    const advance = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)))
    let n = 0
    const h = setup({
      answers: {
        optionchain: (b) => {
          n++
          if (n === 2) throw new Error('down')
          return chainReply({ expiry: String(b.expiry_date) })
        },
      },
    })
    await render(h.tree(<OptionChainScreen initial={null} />))
    await advance(0)
    // the failed refresh at 30 s, and react-query's notification after it
    await advance(30_050)
    expect(n).toBe(2)
    expect(screen.getAllByTestId(/^oc-row-/)).toHaveLength(21)
    expect(text('oc-refresh-error')).toBe("Couldn't refresh at 10:30:30. Retrying.")
    // v3: the ToolFrame's failed status line, on the canvas over the line colour's rule; it may
    // wrap, so the time it failed is never cut off
    const look = optionChainScreenLook('dark')
    const words = screen.getByTestId('oc-refresh-error')
    expect(StyleSheet.flatten(words.props.style)).toMatchObject({
      color: look.warning,
      fontSize: 12,
      lineHeight: 16,
    })
    expect(words.props.numberOfLines).toBeUndefined()
    let band = words.parent
    while (band && band.type !== 'View') band = band.parent
    expect(StyleSheet.flatten(band?.props.style)).toMatchObject({
      backgroundColor: look.canvas,
      borderBottomColor: look.line,
      borderBottomWidth: 1,
      minHeight: 24,
      paddingHorizontal: 12,
    })
    await advance(30_000)
    expect(n).toBe(3)
    expect(screen.queryByTestId('oc-refresh-error')).toBeNull()
  })

  test("a refresh that drops the open leg's strike keeps its sheet, lots and back; the sheet holds its leg", async () => {
    jest.useFakeTimers({ now: NOW })
    const advance = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)))
    // Android's back, to the last listener that takes it
    type Listener = Parameters<typeof BackHandler.addEventListener>[1]
    const listening = new Set<Listener>()
    const add = BackHandler.addEventListener.bind(BackHandler)
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((name, fn) => {
      listening.add(fn)
      const sub = add(name, fn)
      return {
        remove: () => {
          listening.delete(fn)
          sub.remove()
        },
      }
    })
    const back = () =>
      act(async () => {
        for (const fn of [...listening].reverse()) {
          if (fn({ timeStamp: Date.now() } as Parameters<Listener>[0])) return
        }
      })
    let spot = 24567.8
    const h = setup({
      answers: {
        optionchain: (b) =>
          chainReply({ expiry: String(b.expiry_date), each: Number(b.strike_count), spot }),
      },
    })
    await render(h.tree(<OptionChainScreen initial={null} />))
    await advance(0)
    const edge = 24050
    const symbol = legAt(chainOf(), edge, 'pe').symbol
    await act(async () => fireEvent.press(screen.getByTestId(`oc-pe-${edge}`)))
    await act(async () => fireEvent.press(screen.getByTestId('oc-leg-lots-inc')))
    expect(text('oc-leg-lots')).toBe('2 lots · 150 qty')
    const held = (sym: string) =>
      h.acquire.mock.calls.flatMap(([r], i) => (r.symbol === sym ? [h.releases[i]] : []))
    // the chain's hold and the sheet's own
    expect(held(symbol)).toHaveLength(2)

    // the ATM moves up 150: the next refresh's ±10 window no longer has the strike
    spot = 24700
    await advance(30_050)
    expect(screen.queryByTestId(`oc-row-${edge}`)).toBeNull()
    expect(screen.getByTestId('oc-leg-sheet')).toBeTruthy()
    expect(text('oc-leg-lots')).toBe('2 lots · 150 qty')
    // the chain let go of it; the open sheet did not
    expect(held(symbol).filter((r) => r?.mock.calls.length === 0)).toHaveLength(1)
    // back closes the sheet nobody lost, and only the sheet
    await back()
    expect(screen.queryByTestId('oc-leg-sheet')).toBeNull()
    expect(held(symbol).every((r) => (r?.mock.calls.length ?? 0) > 0)).toBe(true)
  })

  test('a moving LTP flashes at most once per 400 ms, never flickering (G14)', async () => {
    jest.useFakeTimers({ now: NOW })
    const advance = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)))
    const h = setup()
    await render(h.tree(<OptionChainScreen initial={null} />))
    await advance(0)
    const leg = legAt(chainOf(), ATM, 'ce')
    const key = `NFO:${leg.symbol}`
    const tintOf = () => cellTint(`oc-ce-ltp-${ATM}`)
    // the theme's neutral flash, either way (UX re-score 2026-12-07): never a red tint under the
    // cell's red change, which read poorly in dark
    const { ui } = buildTheme('dark')
    const up = ui.flash
    const down = ui.flash
    expect([up, down]).not.toContain(ui.flashDown)
    expect(tintOf()).toBeNull()
    await h.tick(key, { ltp: leg.ltp + 1 })
    expect(tintOf()).toBe(up)
    // a fall 100 ms later, while the rise shows: still the one flash, which ends on time
    await advance(100)
    await h.tick(key, { ltp: leg.ltp - 1 })
    expect(tintOf()).toBe(up)
    await advance(310)
    expect(tintOf()).toBeNull()
    // past the 400 ms the next move flashes
    await h.tick(key, { ltp: leg.ltp - 2 })
    expect(tintOf()).toBe(down)
    await advance(400)
    expect(tintOf()).toBeNull()
  })

  test('the v3 ladder: the money on the warm fill, OI at the edges, LTPs by the strike, the flash under the LTP alone', async () => {
    jest.useFakeTimers({ now: NOW })
    const advance = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)))
    const h = setup()
    await render(h.tree(<OptionChainScreen initial={null} />))
    await advance(0)
    const look = strikeRowLook('dark')
    const style = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style)
    // the row on the surface over the grid rule; spot 24567.8, so the 24550 call is in the money
    // and its put is not, and the 24600 put is in the money and its call is not
    expect(style(`oc-row-${ATM}`)).toMatchObject({
      backgroundColor: look.surface,
      borderBottomColor: look.grid,
      borderBottomWidth: 1,
    })
    expect(style('oc-ce-ATM').backgroundColor).toBe(look.warningSoft)
    expect(style('oc-pe-ATM').backgroundColor).toBe('transparent')
    expect(style('oc-ce-24600').backgroundColor).toBe('transparent')
    expect(style('oc-pe-24600').backgroundColor).toBe(look.warningSoft)
    // the ATM row stands out by its strike: accent soft inside a 1 dp accent edge; the next
    // strike, like every other, sits on the row's surface with no edge
    const strikeCell = (strike: number, label: string) => {
      let cell = within(screen.getByTestId(`oc-row-${strike}`)).getByText(label).parent
      while (cell && cell.type !== 'View') cell = cell.parent
      if (!cell) throw new Error(`no strike cell for ${label}`)
      return StyleSheet.flatten(cell.props.style)
    }
    expect(strikeCell(ATM, '24,550')).toMatchObject({
      backgroundColor: look.accentSoft,
      borderColor: look.accent,
      borderWidth: 1,
    })
    const next = strikeCell(24600, '24,600')
    expect(next.backgroundColor).toBeUndefined()
    expect(next.borderWidth).toBeUndefined()
    // the OI and its bar at the screen's edges, the LTPs by the strike
    expect(style(`oc-ce-oi-${ATM}`)).toMatchObject({ textAlign: 'left', color: look.text2 })
    expect(style(`oc-oibar-ce-${ATM}`).alignSelf).toBe('flex-start')
    expect(style(`oc-ce-ltp-${ATM}`).textAlign).toBe('right')
    expect(style(`oc-pe-ltp-${ATM}`).textAlign).toBe('left')
    expect(style(`oc-pe-oi-${ATM}`).textAlign).toBe('right')
    expect(style(`oc-oibar-pe-${ATM}`).alignSelf).toBe('flex-end')
    // the spot's price on its accent pill
    const spot = screen.getByTestId('oc-spot')
    const price = within(spot).getByText(/^\d/)
    expect(StyleSheet.flatten(price.props.style).color).toBe(look.onFill)
    let pill = price.parent
    while (pill && pill.type !== 'View') pill = pill.parent
    expect(StyleSheet.flatten(pill?.props.style)?.backgroundColor).toBe(look.accent)
    // a tick flashes the LTP's own line; the change under it stays on the half's ground
    const leg = legAt(chainOf(), ATM, 'ce')
    await h.tick(`NFO:${leg.symbol}`, { ltp: leg.ltp + 1 })
    const { ui } = buildTheme('dark')
    expect(cellTint(`oc-ce-ltp-${ATM}`)).toBe(ui.flash)
    let cell = screen.getByTestId(`oc-ce-ltp-${ATM}`).parent
    while (cell && cell.type !== 'View') cell = cell.parent
    cell = cell?.parent ?? null
    while (cell && cell.type !== 'View') cell = cell.parent
    if (!cell) throw new Error('no LTP cell')
    const change = within(cell).getByText(/%$/)
    let under = change.parent
    while (under && under.type !== 'View') under = under.parent
    expect(under).toBe(cell)
    expect(StyleSheet.flatten(cell.props.style).backgroundColor).toBeUndefined()
    await advance(400)
  })

  // Review 2026-12-22: text 3 reads under 4.5:1 on the warm in-the-money fill (light 4.41, dark
  // 3.55), and text 2 under 4.5:1 on the theme's 14% flash over it in dark (3.92)
  test('on the warm fill a flat change is in text 2 (text 3 out of the money), and a late LTP flashes at 8%', async () => {
    jest.useFakeTimers({ now: NOW })
    const advance = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)))
    const h = setup()
    await render(h.tree(<OptionChainScreen initial={null} />))
    await advance(0)
    const look = strikeRowLook('dark')
    const { ui } = buildTheme('dark')
    /** The change under the LTP `id`, in the LTP's cell. */
    const changeUnder = (id: string) => {
      let cell = screen.getByTestId(id).parent
      while (cell && cell.type !== 'View') cell = cell.parent
      cell = cell?.parent ?? null
      while (cell && cell.type !== 'View') cell = cell.parent
      if (!cell) throw new Error(`no LTP cell for ${id}`)
      return within(cell).getByText(/%$|^--$/)
    }
    // the ATM call is in the money (on the warm fill), its put is not: each ticks to its close
    const ce = legAt(chainOf(), ATM, 'ce')
    const pe = legAt(chainOf(), ATM, 'pe')
    expect(StyleSheet.flatten(screen.getByTestId('oc-ce-ATM').props.style).backgroundColor).toBe(
      look.warningSoft,
    )
    expect(StyleSheet.flatten(screen.getByTestId('oc-pe-ATM').props.style).backgroundColor).toBe(
      'transparent',
    )
    await h.tick(`NFO:${ce.symbol}`, { ltp: ce.prev_close })
    await h.tick(`NFO:${pe.symbol}`, { ltp: pe.prev_close })
    for (const id of [`oc-ce-ltp-${ATM}`, `oc-pe-ltp-${ATM}`]) {
      expect(changeUnder(id).props.children).toBe('0.00%')
    }
    expect(StyleSheet.flatten(changeUnder(`oc-ce-ltp-${ATM}`).props.style).color).toBe(look.text2)
    expect(StyleSheet.flatten(changeUnder(`oc-pe-ltp-${ATM}`).props.style).color).toBe(look.text3)
    // a live tick flashes the theme's flash on either half
    expect(cellTint(`oc-ce-ltp-${ATM}`)).toBe(ui.flash)
    expect(cellTint(`oc-pe-ltp-${ATM}`)).toBe(ui.flash)
    await advance(400)
    // the feed goes late: the LTPs take text 2, and a tick in the money flashes the text colour at
    // 8%, out of the money the theme's flash
    await act(async () => h.store.setStale(true))
    await h.tick(`NFO:${ce.symbol}`, { ltp: ce.prev_close + 1 })
    await h.tick(`NFO:${pe.symbol}`, { ltp: pe.prev_close + 1 })
    for (const id of [`oc-ce-ltp-${ATM}`, `oc-pe-ltp-${ATM}`]) {
      expect(StyleSheet.flatten(screen.getByTestId(id).props.style).color).toBe(look.text2)
    }
    expect(cellTint(`oc-ce-ltp-${ATM}`)).toBe(`${look.text}14`)
    expect(cellTint(`oc-pe-ltp-${ATM}`)).toBe(ui.flash)
    await advance(400)
    expect(cellTint(`oc-ce-ltp-${ATM}`)).toBeNull()
  })

  test("the v3 screen: the surface under the ladder, the footer line on the canvas under its rule, Back to ATM as the Button's primary", async () => {
    const look = optionChainScreenLook('dark')
    const h = setup()
    await h.show()
    const style = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style)
    expect(style('oc-screen').backgroundColor).toBe(look.surface)
    // the footer line: 12 on a 16 line in text 2, on one line, on the canvas under the line's rule
    const footer = screen.getByTestId('oc-footer')
    expect(footer.props.numberOfLines).toBe(1)
    expect(style('oc-footer')).toMatchObject({ color: look.text2, fontSize: 12, lineHeight: 16 })
    let band = footer.parent
    while (band && band.type !== 'View') band = band.parent
    expect(StyleSheet.flatten(band?.props.style)).toMatchObject({
      backgroundColor: look.canvas,
      borderTopColor: look.line,
      borderTopWidth: 1,
      paddingHorizontal: 12,
      paddingVertical: 8,
    })
    // Back to ATM shows once the ATM row has scrolled away, and takes the ladder back to it
    expect(screen.queryByTestId('oc-jump-atm')).toBeNull()
    const list = mockList.props.at(-1) as {
      onViewableItemsChanged: (info: { viewableItems: unknown[] }) => void
    }
    await act(async () => list.onViewableItemsChanged({ viewableItems: [] }))
    const jump = screen.getByTestId('oc-jump-atm')
    expect(jump.props.accessibilityLabel).toBe('Back to ATM')
    expect(style('oc-jump-atm')).toMatchObject({
      backgroundColor: look.ink,
      borderRadius: 6,
      minHeight: 36,
      minWidth: 56,
    })
    // its 4 dp slop keeps the target 44 high
    expect(style('oc-jump-atm').minHeight + 2 * jump.props.hitSlop).toBeGreaterThanOrEqual(44)
    expect(StyleSheet.flatten(within(jump).getByText('ATM').props.style)).toMatchObject({
      color: look.onInk,
      fontSize: 14,
      fontWeight: '500',
    })
    await press('oc-jump-atm')
    expect(mockList.scrollToIndex).toHaveBeenCalledWith(
      expect.objectContaining({ index: 10, viewPosition: 0.5 }),
    )
  })

  test('under reduced motion a moving LTP never flashes (G14)', async () => {
    jest.useFakeTimers({ now: NOW })
    jest.spyOn(motion, 'useReduceMotion').mockReturnValue(true)
    const advance = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)))
    const h = setup()
    await render(h.tree(<OptionChainScreen initial={null} />))
    await advance(0)
    await advance(50)
    const leg = legAt(chainOf(), ATM, 'ce')
    for (const d of [1, -1, 2]) {
      await h.tick(`NFO:${leg.symbol}`, { ltp: leg.ltp + d })
      expect(cellTint(`oc-ce-ltp-${ATM}`)).toBeNull()
      await advance(500)
    }
  })

  test('one LIVE badge, in the header (ux G16)', async () => {
    useConnection.getState().set({ analyzer: 'live', transport: 'http' })
    const h = setup()
    await h.show()
    expect(screen.getAllByText('LIVE')).toHaveLength(1)
    expect(screen.getByTestId('oc-mode')).toBeTruthy()
    expect(screen.getByTestId('badge-http')).toBeTruthy()
  })
})

describe('the underlying picker', () => {
  test('defaults-only master: typing BANK searches and offers BANKNIFTY', async () => {
    const warned = expectLog('warn', /the instruments CSV was not stored/)
    const row = (symbol: string) => ({ symbol, exchange: 'NFO', name: symbol })
    const h = setup({
      answers: {
        search: () => ({
          status: 'success',
          data: [
            row('BANKNIFTY30DEC2652000CE'),
            row('BANKNIFTY30DEC2652000PE'),
            row('BANKBARODA30DEC26250CE'),
            row('BANKBARODA30DEC26FUT'),
          ],
        }),
      },
    })
    await h.show()
    await press('oc-underlying')
    await settle()
    expect(screen.getByTestId('oc-underlying-sheet')).toBeTruthy()
    // the web's defaults, indices first, while no master is stored
    expect(screen.getAllByTestId(/^oc-pick-[A-Z]/).map((n) => n.props.testID)).toEqual([
      'oc-pick-NIFTY',
      'oc-pick-BANKNIFTY',
      'oc-pick-FINNIFTY',
      'oc-pick-MIDCPNIFTY',
    ])
    await act(async () => fireEvent.changeText(screen.getByTestId('oc-pick-search'), 'BANK'))
    await settle()
    expect(h.bodies('search')).toEqual([])
    await act(async () => void (await new Promise((r) => setTimeout(r, 320))))
    await settle()
    expect(h.bodies('search')).toEqual([{ query: 'BANK', exchange: 'NFO' }])
    expect(screen.getAllByTestId(/^oc-pick-[A-Z]/).map((n) => n.props.testID)).toEqual([
      'oc-pick-BANKNIFTY',
      'oc-pick-BANKBARODA',
    ])
    await press('oc-pick-BANKNIFTY')
    await settle()
    expect(text('oc-underlying')).toContain('BANKNIFTY')
    expect(h.bodies('expiry').at(-1)).toEqual({
      symbol: 'BANKNIFTY',
      exchange: 'NFO',
      instrumenttype: 'options',
    })
    expect(warned.length).toBeGreaterThan(0)
  })

  test('the sheet: the field on the raised fill, the picked exchange and the current underlying in the accent with a tick; rows stay 48 dp', async () => {
    expectLog('warn', /the instruments CSV was not stored/)
    const h = setup({ answers: { search: () => ({ status: 'success', data: [] }) } })
    await h.show()
    await press('oc-underlying')
    await settle()
    const look = underlyingPickerLook('dark')
    const style = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style)
    const inkOf = (row: string, words: string) =>
      StyleSheet.flatten(within(screen.getByTestId(row)).getByText(words).props.style).color
    // SearchBody's field: the raised fill inside the edge, at least 44 high
    expect(style('oc-pick-field')).toMatchObject({
      backgroundColor: look.raised,
      borderColor: look.edge,
      minHeight: 44,
    })
    expect(screen.getByTestId('oc-pick-search').props.placeholderTextColor).toBe(look.text3)
    // the chain's exchange is picked: the accent on its soft plate inside the accent
    expect(style('oc-exchange-NFO')).toMatchObject({
      backgroundColor: look.accentSoft,
      borderColor: look.accent,
    })
    expect(inkOf('oc-exchange-NFO', 'NFO')).toBe(look.accent)
    // the chain's underlying is the current row: tinted, its name and tick in the accent
    expect(style('oc-pick-NIFTY').backgroundColor).toBe(look.accentSoft)
    expect(inkOf('oc-pick-NIFTY', 'NIFTY')).toBe(look.accent)
    expect(screen.getAllByTestId('oc-underlying-sheet-current')).toHaveLength(1)
    expect(
      within(screen.getByTestId('oc-pick-NIFTY')).getByTestId('oc-underlying-sheet-current'),
    ).toBeTruthy()
    // the others: no tint, the name in the text colour
    expect(style('oc-pick-BANKNIFTY').backgroundColor).toBe('transparent')
    expect(inkOf('oc-pick-BANKNIFTY', 'BANKNIFTY')).toBe(look.text)
    for (const n of screen.getAllByTestId(/^oc-pick-[A-Z]/)) {
      expect(StyleSheet.flatten(n.props.style).minHeight).toBe(48)
    }
    // nothing matches: the line in text 2
    await act(async () => fireEvent.changeText(screen.getByTestId('oc-pick-search'), 'ZZZ'))
    await act(async () => void (await new Promise((r) => setTimeout(r, 320))))
    await settle()
    expect(screen.queryAllByTestId(/^oc-pick-[A-Z]/)).toHaveLength(0)
    expect(style('oc-pick-none').color).toBe(look.text2)
    expect(screen.getByText(/No underlying matches/)).toBeTruthy()
  })
})

describe('links into the chain', () => {
  test('the instrument sheet offers Option chain for RELIANCE when it has options', async () => {
    const h = setup({
      answers: {
        expiry: (b) => ({ status: 'success', data: b.symbol === 'RELIANCE' ? EXPIRIES : [] }),
      },
    })
    mockParams = { key: 'NSE%3ARELIANCE' }
    await h.show(<InstrumentRoute />)
    await settle()
    // no master stored: one expiry read for the day says it has options
    expect(h.bodies('expiry')).toEqual([
      { symbol: 'RELIANCE', exchange: 'NFO', instrumenttype: 'options' },
    ])
    await press('inst-optionchain')
    expect(mockRouter.replace).toHaveBeenLastCalledWith(optionChainHref('NSE', 'RELIANCE'))
    expect(targetFromKey('NSE:RELIANCE')).toEqual({
      optionsExchange: 'NFO',
      underlying: 'RELIANCE',
    })
    await screen.unmount()

    mockParams = { key: 'NSE%3AIDEA' }
    await h.show(<InstrumentRoute />)
    await settle()
    expect(screen.queryByTestId('inst-optionchain')).toBeNull()
  })

  test('/optionchain/NSE_INDEX%3ANIFTY and /tools/optionchain?u=NFO%3ANIFTY render the same chain', async () => {
    const a = setup()
    mockParams = { key: 'NSE_INDEX%3ANIFTY' }
    await a.show(<OptionChainRoute />)
    expect(screen.getByTestId('oc-screen')).toBeTruthy()
    const viaKey = a.call.mock.calls.map(([id, body]) => [id, body])
    const rowsViaKey = screen.getAllByTestId(/^oc-row-/).map((n) => n.props.testID)
    await screen.unmount()

    const b = setup()
    mockParams = { toolId: 'optionchain', u: 'NFO%3ANIFTY' }
    await b.show(<ToolRoute />)
    expect(screen.getByTestId('oc-screen')).toBeTruthy()
    expect(b.call.mock.calls.map(([id, body]) => [id, body])).toEqual(viaKey)
    expect(screen.getAllByTestId(/^oc-row-/).map((n) => n.props.testID)).toEqual(rowsViaKey)
    await screen.unmount()

    // without u, the tool opens NIFTY on NFO; a bad link says so and offers a way back
    const d = setup()
    mockParams = { toolId: 'optionchain' }
    await d.show(<ToolRoute />)
    expect(d.bodies('optionchain')[0]).toMatchObject({ underlying: 'NIFTY', exchange: 'NFO' })
    await screen.unmount()

    const e = setup()
    mockParams = { key: 'NIFTY' }
    await e.show(<OptionChainRoute />)
    expect(screen.getByText(CHAIN_LINK_INCOMPLETE)).toBeTruthy()
    expect(e.call).not.toHaveBeenCalled()
    // v3: the screen on the surface (the status bar's strip over it on the canvas)
    expect(
      StyleSheet.flatten(screen.getByTestId('oc-screen-incomplete').props.style).backgroundColor,
    ).toBe(optionChainScreenLook('dark').surface)
    await press('oc-back')
    expect(mockRouter.back).toHaveBeenCalledTimes(1)
  })
})
