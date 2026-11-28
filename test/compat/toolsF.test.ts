// Plan F's tools against the stock-server mock on every profile (design 12): the request budget
// table of the new pages, Greeks before and after 2.0.2.0 (RF 4), a Strategy Builder basket
// through the order path, the Arbitrage universe from the instruments CSV, the phone's Strategy
// Portfolio, and the allowlist of each new page. The gateway is built from useToolGateway's pieces
// (test/helpers/toolGateway.ts); no screen is rendered.
import { gate } from '~/core/capabilities/gates'
import { useConnection } from '~/core/services/connection'
import type { ToolPageId } from '~/dom/bridge/protocol'
import { REFUSED_COPY } from '~/dom/gateway/requests'
import { TOOL_ALLOWLIST } from '~/dom/gateway/toolAllowlist'
import { readUniverse } from '~/market/arbitrage/universe'
import { createOrderApi } from '~/market/orders/api'
import {
  BasketReplySchema,
  basketBody,
  matchBasketResults,
  parseHeldBasket,
} from '~/market/orders/basket'
import { reconcileBasket } from '~/market/orders/reconcile'
import { FUTURES_UNIVERSE } from '../../dev/mock-server/toolsF.mjs'
import { type App, apiCalls, makeApp, PROFILE_IDS, sleep, until } from '../helpers/compatApp'
import { type MockServerProcess, startMockServerProcess } from '../helpers/mockServer'
import { type ToolGateway, toolGateway } from '../helpers/toolGateway'

/** The eight pages plan F adds. */
const NEW_PAGES: readonly ToolPageId[] = [
  'strikeprofile',
  'volsurface',
  'ivchart',
  'oiprofile',
  'straddle',
  'straddlepnl',
  'strategybuilder',
  'strategybuilder-portfolio',
]

const mocks: MockServerProcess[] = []
const apps: App[] = []
afterEach(async () => {
  for (const a of apps.splice(0)) a.dispose()
  await Promise.all(mocks.splice(0).map((m) => m.stop()))
})

async function start(profile: string, page: ToolPageId) {
  const mock = await startMockServerProcess({ PROFILE: profile })
  mocks.push(mock)
  const app = await makeApp(mock)
  apps.push(app)
  // the unlock's broker check has answered: the app's own cold-start calls are not in a window
  await until(() => useConnection.getState().brokerSession === 'active', 3000, 'broker checked')
  await sleep(300)
  return { mock, app, gw: toolGateway(app, page) }
}

const counts = async (mock: MockServerProcess) => apiCalls((await mock.stats()).requests)
const diff = (a: Record<string, number>, b: Record<string, number>) =>
  Object.fromEntries(
    Object.entries(b)
      .map(([k, v]) => [k, v - (a[k] ?? 0)] as const)
      .filter(([, v]) => v > 0),
  )
const body = (r: { status: number; body: unknown }) => {
  expect(r.status).toBe(200)
  return r.body as Record<string, unknown>
}
const total = (c: Record<string, number>) => Object.values(c).reduce((a, b) => a + b, 0)

/** A Strategy Builder's expiries: its own /api/v1/expiry read (it has no picker route for them). */
async function builderExpiries(gw: ToolGateway) {
  const r = body(
    await gw.send('POST', '/api/v1/expiry', {
      body: { symbol: 'NIFTY', exchange: 'NFO', instrumenttype: 'options', apikey: '__native__' },
    }),
  )
  return (r.data as string[]).map((e) => e.replaceAll('-', ''))
}

/** The picker's reads the page makes first; the symbol master is warmed before, as in tools.test.ts. */
async function pickers(gw: ToolGateway) {
  await gw.trading.master.ensure('NFO')
  expect(
    body(await gw.send('GET', '/search/api/underlyings', { query: { exchange: 'NFO' } }))
      .underlyings,
  ).toContain('NIFTY')
  const expiries = body(
    await gw.send('GET', '/search/api/expiries', {
      query: { exchange: 'NFO', underlying: 'NIFTY', instrumenttype: 'options' },
    }),
  ).expiries as string[]
  return expiries.map((e) => e.replaceAll('-', ''))
}

describe.each(PROFILE_IDS)('part F tools on %s', (profile) => {
  test('first loads cost the budget table: Strike Profile 1 + 7 chains, Vol Surface 5, Option Greeks 6, OI Profile ≤ 87', async () => {
    const run = async (
      page: ToolPageId,
      call: (gw: ToolGateway, expiries: string[]) => Promise<Record<string, unknown>>,
    ) => {
      const { mock, gw } = await start(profile, page)
      const expiries = await pickers(gw)
      const before = await counts(mock)
      const reply = await call(gw, expiries)
      expect(reply.status).toBe('success')
      return diff(before, await counts(mock))
    }
    const q = { underlying: 'NIFTY', exchange: 'NFO' }
    // the table's counts are for the first six expiries; the mock lists fewer
    const N = 4

    // Strike Profile: the expiry list (cached by the picker), 6 chains and the first expiry's
    // refetch, which the "All" window always needs
    const strike = await run('strikeprofile', async (gw, e) =>
      body(
        await gw.send('POST', '/strikeprofile/api/profile-data', {
          body: { ...q, expiry_dates: e.slice(0, 6), range_pct: null },
        }),
      ),
    )
    expect(strike).toEqual({ optionchain: Math.min(6, N) + 1 })

    // Vol Surface: N = 4 chains (the default), serial
    const surface = await run('volsurface', async (gw, e) =>
      body(
        await gw.send('POST', '/volsurface/api/surface-data', {
          body: { ...q, expiry_dates: e.slice(0, 4) },
        }),
      ),
    )
    expect(surface).toEqual({ optionchain: Math.min(4, N) })

    // Option Greeks (IV Chart): intervals, chain 1 and 3 history
    const greeks = await run('ivchart', async (gw, e) => {
      body(await gw.send('GET', '/ivchart/api/intervals'))
      return body(
        await gw.send('POST', '/ivchart/api/iv-data', {
          body: { ...q, expiry_date: e[0], interval: '5m', days: 1 },
        }),
      )
    })
    expect(greeks).toEqual({ intervals: 1, optionchain: 1, history: 3 })

    // OI Profile: intervals, chain 20, the futures expiry, the FUT history and the daily reads
    const oi = await run('oiprofile', async (gw, e) => {
      body(await gw.send('GET', '/oiprofile/api/intervals'))
      return body(
        await gw.send('POST', '/oiprofile/api/profile-data', {
          body: { ...q, expiry_date: e[0], interval: '5m', days: 5 },
        }),
      )
    })
    // the future's candles and one daily read per leg with open interest (at most 82)
    expect({ ...oi, history: undefined }).toEqual({
      expiry: 1,
      intervals: 1,
      optionchain: 1,
      history: undefined,
    })
    expect(oi.history).toBeGreaterThan(1)
    expect(oi.history).toBeLessThanOrEqual(83)
    expect(total(oi) + 1).toBeLessThanOrEqual(87) // + the picker's expiry list
  }, 60_000)

  test('Strike Profile and Strategy Builder show Greeks; with_greeks is sent only from 2.0.2.0 (RF 4)', async () => {
    const onServer = profile === '2.0.2.0' || profile === '2.0.3.5'
    const { mock, app, gw } = await start(profile, 'strikeprofile')
    expect(gate(app.caps.get() ?? ({} as never), 'optionchainGreeks').on).toBe(onServer)
    const expiries = await pickers(gw)

    // Strike Profile: the walls come from the Greeks, priced by the server or on the phone
    const profileReply = body(
      await gw.send('POST', '/strikeprofile/api/profile-data', {
        body: {
          underlying: 'NIFTY',
          exchange: 'NFO',
          expiry_dates: expiries.slice(0, 2),
          range_pct: 5,
        },
      }),
    )
    expect(profileReply.status).toBe('success')
    expect(typeof profileReply.call_wall).toBe('number')
    expect(typeof profileReply.put_wall).toBe('number')
    expect(profileReply.net_gex).not.toBe(0)
    // the page's chain read carries with_greeks only to a server that prices it
    const sent = (await mock.stats()).lastBody.optionchain ?? {}
    expect('with_greeks' in sent).toBe(onServer)

    // Strategy Builder: its chain through the adapter, every priced leg with its IV and Greeks
    const builder = toolGateway(app, 'strategybuilder')
    const chain = body(
      await builder.send('POST', '/api/v1/optionchain', {
        body: {
          underlying: 'NIFTY',
          exchange: 'NFO',
          expiry_date: expiries[0],
          strike_count: 20,
          with_greeks: true,
        },
      }),
    )
    expect(chain.greeks_included).toBe(true)
    const legs = (chain.chain as Array<{ ce?: Record<string, unknown> }>).flatMap((r) =>
      r.ce && typeof r.ce.ltp === 'number' && r.ce.ltp > 0 ? [r.ce] : [],
    )
    expect(legs.length).toBeGreaterThan(5)
    expect(
      legs.some((l) => typeof l.delta === 'number' && typeof l.implied_volatility === 'number'),
    ).toBe(true)
    const sentByBuilder = (await mock.stats()).lastBody.optionchain ?? {}
    expect('with_greeks' in sentByBuilder).toBe(onServer)
  })

  test("a Strategy Builder basket is held, goes to the mock once on the review's confirm, and the page gets the reply", async () => {
    const { mock, app, gw } = await start(profile, 'strategybuilder')
    const expiries = await builderExpiries(gw)
    const chain = body(
      await gw.send('POST', '/api/v1/optionchain', {
        body: { underlying: 'NIFTY', exchange: 'NFO', expiry_date: expiries[0], strike_count: 10 },
      }),
    )
    const atm = (
      chain.chain as Array<{ strike: number; ce: { symbol: string }; pe: { symbol: string } }>
    ).find((r) => r.strike === chain.atm_strike)
    expect(atm).toBeDefined()
    // a short straddle, as the page's Execute sends it
    const page = {
      apikey: '__native__',
      strategy: 'strategy_builder',
      orders: [atm?.ce.symbol, atm?.pe.symbol].map((symbol) => ({
        symbol,
        exchange: 'NFO',
        action: 'SELL',
        quantity: 75,
        pricetype: 'MARKET',
        product: 'NRML',
      })),
    }
    // the page's basketorder is held by the gateway (REVIEWABLE_WRITES, as the app holds it)
    const before = await counts(mock)
    const answer = gw.send('POST', '/api/v1/basketorder', { body: page })
    await until(() => gw.held.getState().current !== null, 3000, 'the held basket')
    const write = gw.held.getState().current
    expect(write?.endpoint).toBe('basketorder')
    if (!write) return
    // nothing goes while it waits for its review
    await sleep(200)
    expect(diff(before, await counts(mock))).toEqual({})
    // the review's confirm (HeldBasketSheet): the basket read strictly, the send begun, sent once
    const spec = parseHeldBasket(write.body)
    expect(spec?.legs).toHaveLength(2)
    if (!spec) return
    expect(gw.held.begin(write.id)).toBe(true)
    const sentAt = Date.now()
    const reply = await app.api.call('basketorder', basketBody(spec), BasketReplySchema)
    expect(diff(before, await counts(mock))).toEqual({ basketorder: 1 })
    expect(reply.kind).toBe('basket')
    if (reply.kind !== 'basket') return
    // the page gets the server's reply as it came (HeldBasketSheet replyFor 'placed')
    gw.held.settle(write.id, { status: 200, body: reply.raw })
    expect(await answer).toEqual({ status: 200, body: reply.raw })
    expect(gw.held.getState()).toEqual({ current: null, waiting: 0 })
    expect(matchBasketResults(spec, reply.results).map((l) => l.state)).toEqual([
      'placed',
      'placed',
    ])
    // the order book shows each leg (the reconcile a lost reply would run), read once more
    const found = await reconcileBasket({
      fetchOrders: () => createOrderApi(app.api).orderbook(),
      legs: spec.legs,
      sentAt,
      knownIds: new Set(),
      sleep: async () => {},
      delaysMs: [0],
    })
    expect(found.found.map((r) => r !== null)).toEqual([true, true])
    // nothing else was sent: the one basket is the only order write
    const calls = await counts(mock)
    expect(calls.basketorder).toBe(1)
    expect(calls.placeorder).toBeUndefined()
  })

  test('Arbitrage pairs every FUTURES_UNIVERSE name from the instruments CSV', async () => {
    const { mock, gw } = await start(profile, 'strategybuilder')
    const before = await counts(mock)
    const read = await readUniverse(gw.trading.master)
    expect(read.kind).toBe('ready')
    if (read.kind !== 'ready') return
    const names = (exchange: string) =>
      new Set(read.universe.pairs.filter((p) => p.exchange === exchange).map((p) => p.underlying))
    for (const [exchange, list] of Object.entries(FUTURES_UNIVERSE)) {
      expect([...names(exchange)].sort()).toEqual([...list].sort())
    }
    // each name pairs the nearest with the next, and with the third where there is one
    expect(read.universe.pairs.every((p) => p.near.symbol !== p.far.symbol)).toBe(true)
    expect(read.universe.counts.pairs).toBeGreaterThanOrEqual(14)
    // the lists came down once each; nothing else was asked
    expect(diff(before, await counts(mock))).toEqual({ instruments: 2 })
  })

  test('Strategy Portfolio saves, lists and deletes with no server call', async () => {
    const { mock, gw } = await start(profile, 'strategybuilder-portfolio')
    const before = await counts(mock)
    const fetched = (await mock.stats()).requests
    const saved = body(
      await gw.send('POST', '/api/strategy-portfolio', {
        body: {
          name: 'Short straddle',
          watchlist: 'mytrades',
          underlying: 'NIFTY',
          exchange: 'NFO',
          expiry: '27NOV25',
          legs: [
            {
              segment: 'OPTION',
              side: 'SELL',
              lots: 1,
              lotSize: 75,
              expiry: '27NOV25',
              strike: 24500,
              optionType: 'CE',
              price: 120,
              symbol: 'NIFTY27NOV2524500CE',
            },
          ],
        },
      }),
    )
    const id = (saved.item as { id: number }).id
    const list = body(
      await gw.send('GET', '/api/strategy-portfolio', { query: { watchlist: 'mytrades' } }),
    )
    expect((list.items as Array<{ id: number }>).map((e) => e.id)).toEqual([id])
    expect(body(await gw.send('DELETE', `/api/strategy-portfolio/${id}`)).status).toBe('success')
    expect((body(await gw.send('GET', '/api/strategy-portfolio')).items as unknown[]).length).toBe(
      0,
    )
    // not one request reached the mock, whatever its path
    expect(diff(before, await counts(mock))).toEqual({})
    expect((await mock.stats()).requests).toEqual(fetched)
  })

  test("Strategy Builder's first-load burst is within the tool cap: no refusal", async () => {
    const { gw } = await start(profile, 'strategybuilder')
    const expiries = await builderExpiries(gw)
    const q = { underlying: 'NIFTY', exchange: 'NFO' }
    const sends = [
      gw.send('GET', '/auth/csrf-token'),
      gw.send('GET', '/api/broker/capabilities'),
      gw.send('GET', '/auth/analyzer-mode'),
      gw.send('GET', '/api/websocket/config'),
      gw.send('GET', '/api/websocket/apikey'),
      gw.send('GET', '/search/api/underlyings', { query: { exchange: 'NFO' } }),
      gw.send('POST', '/api/v1/expiry', {
        body: { ...q, instrumenttype: 'options', apikey: '__native__' },
      }),
      gw.send('POST', '/api/v1/expiry', {
        body: { ...q, instrumenttype: 'futures', apikey: '__native__' },
      }),
      gw.send('POST', '/api/v1/optionchain', {
        body: { ...q, expiry_date: expiries[0], strike_count: 20, with_greeks: true },
      }),
      gw.send('GET', '/scalping/api/futures', { query: { exchange: 'NFO' } }),
      gw.send('POST', '/api/v1/quotes', { body: { symbol: 'NIFTY', exchange: 'NSE_INDEX' } }),
      gw.send('POST', '/api/v1/multiquotes', {
        body: { symbols: [{ symbol: 'NIFTY', exchange: 'NSE_INDEX' }] },
      }),
      gw.send('GET', '/strategybuilder/api/intervals'),
      gw.send('GET', '/api/strategy-portfolio', { query: { watchlist: 'mytrades' } }),
    ]
    const replies = await Promise.all(sends)
    expect(sends.length).toBeGreaterThan(8)
    expect(replies.map((r) => r.status).filter((st) => st === 403 || st === 429)).toEqual([])
  })

  test("every request outside a new page's allowlist gets 403 and never reaches the mock", async () => {
    const { mock, app } = await start(profile, 'strikeprofile')
    const everyone = [
      ...new Set(
        Object.values(TOOL_ALLOWLIST)
          .flat()
          .flatMap((r) => [
            `${r.method} ${r.path}`,
            `${r.method === 'GET' ? 'POST' : 'GET'} ${r.path}`,
          ]),
      ),
      'POST /api/v1/funds',
      'POST /api/v1/orderbook',
      'POST /api/v1/cancelallorder',
      'POST /api/v1/closeposition',
      'GET /auth/logout',
      'GET /api/v1/instruments',
      'GET /strategy/api/list',
      'POST /scalping/api/futures',
      'POST /search/api/expiries',
    ]
    const before = await counts(mock)
    const fetchesBefore = app.fetchCalls()
    let refused = 0
    for (const page of NEW_PAGES) {
      const gw = toolGateway(app, page)
      const own = new Set(TOOL_ALLOWLIST[page].map((r) => `${r.method} ${r.path}`))
      for (const id of everyone) {
        const [method, path] = id.split(' ') as ['GET' | 'POST', string]
        if (own.has(id) || path.startsWith('/auth/csrf')) continue
        // the startup answers and the held order writes are on every page, by design
        if (/^\/(auth\/(analyzer|csrf)|api\/(broker|websocket)|admin)/.test(path)) continue
        if (
          /^\/api\/v1\/(placeorder|placesmartorder|basketorder|optionsmultiorder|splitorder)$/.test(
            path,
          )
        )
          continue
        const r = await gw.send(method, path, method === 'POST' ? { body: {} } : {})
        expect({
          id,
          page,
          status: r.status,
          message: (r.body as { message?: string })?.message,
        }).toEqual({
          id,
          page,
          status: 403,
          message: REFUSED_COPY,
        })
        refused++
      }
    }
    expect(refused).toBeGreaterThan(100)
    expect(app.fetchCalls()).toBe(fetchesBefore)
    expect(diff(before, await counts(mock))).toEqual({})
  })
})
