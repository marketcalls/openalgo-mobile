import type { Quote } from '~/core/realtime/protocol'
import {
  ARB_STRATEGY,
  type ArbQuote,
  computeRow,
  defaultLegPrice,
  extractQuote,
  FRESH_MS,
  filterRows,
  NO_FILTER,
  rankRows,
  type SpreadRow,
  spreadBasket,
} from './spread'
import type { ArbLeg, ArbPair } from './universe'

const leg = (symbol: string, expiry: string, o: Partial<ArbLeg> = {}): ArbLeg => ({
  symbol,
  exchange: 'NFO',
  expiry,
  lotsize: 75,
  tick_size: 0.1,
  ...o,
})
const pair = (
  underlying: string,
  type: ArbPair['type'] = 'near-next',
  o: Partial<ArbPair> = {},
) => {
  const exchange = o.exchange ?? 'NFO'
  return {
    id: `${exchange}:${underlying}:${type}`,
    underlying,
    exchange,
    type,
    near: leg(`${underlying}29DEC26FUT`, '29-DEC-26', { exchange }),
    far: leg(`${underlying}26JAN27FUT`, '26-JAN-27', { exchange }),
    ...o,
  }
}
const NIFTY = pair('NIFTY')
const T = 1_000_000

/** Quotes by key, each at `ts`. */
const quotes = (m: Record<string, ArbQuote>) => (key: string) => m[key]
const nearKey = (p: ArbPair) => `${p.near.exchange}:${p.near.symbol}`
const farKey = (p: ArbPair) => `${p.far.exchange}:${p.far.symbol}`

const tick = (o: Partial<Quote>): Quote => ({ ts: T, dir: 0, source: 'ws', ...o })

test('extractQuote: depth level 0 first, else bid and ask; a price of 0 or less is no price', () => {
  expect(extractQuote(undefined)).toBeUndefined()
  expect(
    extractQuote(
      tick({
        ltp: 100,
        bid: 99,
        ask: 101,
        depth: {
          buy: [{ price: 99.5, quantity: 450 }],
          sell: [{ price: 100.5, quantity: 75 }],
          levels: 1,
        },
      }),
    ),
  ).toEqual({ bid: 99.5, ask: 100.5, ltp: 100, ts: T })
  expect(extractQuote(tick({ ltp: 100, bid: 99, ask: 101 }))).toEqual({
    bid: 99,
    ask: 101,
    ltp: 100,
    ts: T,
  })
  // an empty book side falls back to the quote's own bid or ask
  expect(extractQuote(tick({ bid: 98, ask: 0, depth: { buy: [], sell: [], levels: 0 } }))).toEqual({
    bid: 98,
    ask: undefined,
    ltp: undefined,
    ts: T,
  })
  expect(extractQuote(tick({ ltp: -1, bid: 0 }))).toEqual({
    bid: undefined,
    ask: undefined,
    ltp: undefined,
    ts: T,
  })
})

test('computeRow: short and long credits, spread % on the near mid, fresh within 6 s, liquid needs four quotes', () => {
  // SHORT: sell far at its bid, buy near at its ask = 26,180.10 − 26,012.80 = 167.30;
  // LONG: sell near at its bid, buy far at its ask = 26,012.00 − 26,180.50, worse
  const q = quotes({
    [nearKey(NIFTY)]: { bid: 26012, ask: 26012.8, ltp: 26012.4, ts: T - 2000 },
    [farKey(NIFTY)]: { bid: 26180.1, ask: 26180.5, ltp: 26180.3, ts: T - 5000 },
  })
  const r = computeRow(NIFTY, q, T)
  expect(r.direction).toBe('SHORT_SPREAD')
  expect(r.bestCredit).toBeCloseTo(167.3, 9)
  expect(r.nearMid).toBeCloseTo(26012.4, 9)
  expect(r.farMid).toBeCloseTo(26180.3, 9)
  expect(r.rawSpread).toBeCloseTo(167.9, 9)
  expect(r.spreadPct).toBeCloseTo((167.3 / 26012.4) * 100, 9)
  expect([r.fresh, r.liquid, r.hasData]).toEqual([true, true, true])

  // the near trades rich: LONG pays
  const long = computeRow(
    NIFTY,
    quotes({
      [nearKey(NIFTY)]: { bid: 26300, ask: 26301, ts: T },
      [farKey(NIFTY)]: { bid: 26200, ask: 26201, ts: T },
    }),
    T,
  )
  expect(long.direction).toBe('LONG_SPREAD')
  expect(long.bestCredit).toBe(99)
  // the mid is the near's bid and ask, LTP only without both
  expect(long.spreadPct).toBeCloseTo((99 / 26300.5) * 100, 9)

  // 6 s after the newest tick it is stale
  expect(computeRow(NIFTY, q, T - 2000 + FRESH_MS).fresh).toBe(false)
  expect(computeRow(NIFTY, q, T - 2000 + FRESH_MS - 1).fresh).toBe(true)
  // a longer window while polling (ux-bar section 4 item 16)
  expect(computeRow(NIFTY, q, T + 6000, 9000).fresh).toBe(true)

  // three of four quotes: one credit, never liquid; the near mid falls back to its LTP
  const three = computeRow(
    NIFTY,
    quotes({
      [nearKey(NIFTY)]: { ask: 26012.8, ltp: 26010, ts: T },
      [farKey(NIFTY)]: { bid: 26180.1, ask: 26180.5, ts: T },
    }),
    T,
  )
  expect([three.direction, three.liquid, three.nearMid]).toEqual(['SHORT_SPREAD', false, 26010])
  // nothing at all: no data, not fresh
  const none = computeRow(NIFTY, quotes({}), T)
  expect(none).toEqual({ pair: NIFTY, fresh: false, liquid: false, hasData: false })
})

const row = (id: string, spreadPct?: number): SpreadRow =>
  ({
    pair: { ...NIFTY, id },
    spreadPct,
    fresh: true,
    liquid: true,
    hasData: spreadPct !== undefined,
  }) as SpreadRow

test('rankRows puts rows without data last and keeps ties in place', () => {
  const rows = [row('a'), row('b', 0.2), row('c', 0.5), row('d'), row('e', 0.2), row('f', -0.1)]
  expect(rankRows(rows).map((r) => r.pair.id)).toEqual(['c', 'b', 'e', 'f', 'a', 'd'])
  // the input is left as it was
  expect(rows.map((r) => r.pair.id)).toEqual(['a', 'b', 'c', 'd', 'e', 'f'])
})

test('filterRows: exchange, type, two-sided only, a minimum spread %; a search lists exact, then prefix, then the rest', () => {
  const at = (
    underlying: string,
    pct: number | undefined,
    o: Partial<ArbPair> = {},
    liquid = true,
  ) =>
    ({
      pair: pair(underlying, o.type, o),
      spreadPct: pct,
      liquid,
      fresh: true,
      hasData: pct !== undefined,
    }) as SpreadRow
  const rows = [
    at('BANKNIFTY', 0.9),
    at('NIFTYNXT50', 0.8),
    at('GOLD', 0.7, { exchange: 'MCX' }),
    at('NIFTY', 0.6),
    at('NIFTY', 0.4, { type: 'near-third' }),
    at('FINNIFTY', 0.3, {}, false),
    at('INFY', undefined),
  ]
  const ids = (f: Partial<typeof NO_FILTER>) =>
    filterRows(rows, { ...NO_FILTER, ...f }).map((r) => r.pair.id)
  expect(ids({})).toEqual(rows.map((r) => r.pair.id))
  expect(ids({ exchange: 'MCX' })).toEqual(['MCX:GOLD:near-next'])
  expect(ids({ type: 'near-third' })).toEqual(['NFO:NIFTY:near-third'])
  expect(ids({ liquid: true })).not.toContain('NFO:FINNIFTY:near-next')
  // a row without a spread is out
  expect(ids({ min: 0.65 })).toEqual([
    'NFO:BANKNIFTY:near-next',
    'NFO:NIFTYNXT50:near-next',
    'MCX:GOLD:near-next',
  ])
  // NIFTY itself, then the names that start with it, then those that hold it, each by rank
  expect(ids({ search: 'nifty' })).toEqual([
    'NFO:NIFTY:near-next',
    'NFO:NIFTY:near-third',
    'NFO:NIFTYNXT50:near-next',
    'NFO:BANKNIFTY:near-next',
    'NFO:FINNIFTY:near-next',
  ])
})

test('defaultLegPrice: a SELL at the bid, a BUY at the ask, else the LTP; snapped to the tick', () => {
  const q: ArbQuote = { bid: 26012.37, ask: 26012.83, ltp: 26012.5, ts: T }
  expect(defaultLegPrice(q, 'SELL', 0.05)).toBe(26012.35)
  expect(defaultLegPrice(q, 'BUY', 0.05)).toBe(26012.85)
  expect(defaultLegPrice(q, 'BUY', 0.1)).toBe(26012.8)
  // GOLD's tick is 1
  expect(defaultLegPrice({ bid: 132456.4, ts: T }, 'SELL', 1)).toBe(132456)
  // no tick: to the paisa
  expect(defaultLegPrice({ ask: 101.236, ts: T }, 'BUY', null)).toBe(101.24)
  expect(defaultLegPrice({ ltp: 99.97, ts: T }, 'BUY', 0.05)).toBe(99.95)
  expect(defaultLegPrice({ ts: T }, 'BUY', 0.05)).toBeNull()
  expect(defaultLegPrice(undefined, 'SELL', 0.05)).toBeNull()
})

test('spreadBasket SHORT sells far and buys near, lots × lotsize, a price only for LIMIT; no lot size → the web message', () => {
  const short = spreadBasket({
    pair: NIFTY,
    dir: 'SHORT_SPREAD',
    lots: 3,
    pricetype: 'LIMIT',
    product: 'NRML',
    nearPrice: 26012.8,
    farPrice: 26180.1,
  })
  expect(short).toEqual({
    endpoint: 'basketorder',
    strategy: ARB_STRATEGY,
    legs: [
      {
        symbol: 'NIFTY29DEC26FUT',
        exchange: 'NFO',
        action: 'BUY',
        quantity: 225,
        pricetype: 'LIMIT',
        product: 'NRML',
        price: 26012.8,
        trigger_price: 0,
        disclosed_quantity: 0,
      },
      {
        symbol: 'NIFTY26JAN27FUT',
        exchange: 'NFO',
        action: 'SELL',
        quantity: 225,
        pricetype: 'LIMIT',
        product: 'NRML',
        price: 26180.1,
        trigger_price: 0,
        disclosed_quantity: 0,
      },
    ],
  })
  expect(ARB_STRATEGY).toBe('calendar_arbitrage')

  // LONG at market on MIS: the near is sold, the far bought, no price goes
  const long = spreadBasket({
    pair: NIFTY,
    dir: 'LONG_SPREAD',
    lots: 1,
    pricetype: 'MARKET',
    product: 'MIS',
    nearPrice: 26012.8,
  })
  if (typeof long === 'string') throw new Error(long)
  expect(long.legs.map((l) => [l.action, l.quantity, l.pricetype, l.product, l.price])).toEqual([
    ['SELL', 75, 'MARKET', 'MIS', 0],
    ['BUY', 75, 'MARKET', 'MIS', 0],
  ])

  const base = { pair: NIFTY, dir: 'SHORT_SPREAD', pricetype: 'LIMIT', product: 'NRML' } as const
  for (const lots of [0, -1, 1.5, Number.NaN]) {
    expect(spreadBasket({ ...base, lots, nearPrice: 1, farPrice: 1 })).toBe(
      'Lots must be a positive whole number',
    )
  }
  for (const lotsize of [null, 0]) {
    expect(
      spreadBasket({
        ...base,
        pair: { ...NIFTY, far: { ...NIFTY.far, lotsize } },
        lots: 1,
        nearPrice: 1,
        farPrice: 1,
      }),
    ).toBe('Missing lot size for one of the legs')
  }
  for (const prices of [
    {},
    { nearPrice: 1 },
    { nearPrice: 0, farPrice: 1 },
    { nearPrice: 1, farPrice: -2 },
  ]) {
    expect(spreadBasket({ ...base, lots: 1, ...prices })).toBe(
      'Enter valid limit prices for both legs',
    )
  }
})

test('spreadBasket puts each LIMIT price on its own leg’s tick, however it was typed; one that rounds to nothing is the web message', () => {
  const base = { dir: 'SHORT_SPREAD', lots: 1, pricetype: 'LIMIT', product: 'NRML' } as const
  const prices = (b: ReturnType<typeof spreadBasket>) => {
    if (typeof b === 'string') throw new Error(b)
    return b.legs.map((l) => l.price)
  }
  // NIFTY's tick is 0.10: 26,012.43 would be refused by the broker while the far leg fills
  expect(
    prices(spreadBasket({ ...base, pair: NIFTY, nearPrice: 26012.43, farPrice: 26180.16 })),
  ).toEqual([26012.4, 26180.2])
  // GOLD's tick is 1; each leg keeps its own (a far leg at 0.05 here)
  const gold = pair('GOLD', 'near-next', { exchange: 'MCX' })
  const mixed = {
    ...gold,
    near: { ...gold.near, tick_size: 1 },
    far: { ...gold.far, tick_size: 0.05 },
  }
  expect(
    prices(spreadBasket({ ...base, pair: mixed, nearPrice: 132455.6, farPrice: 133100.07 })),
  ).toEqual([132456, 133100.05])
  // no tick: to the paisa
  const loose = { ...NIFTY, near: { ...NIFTY.near, tick_size: null } }
  expect(
    prices(spreadBasket({ ...base, pair: loose, nearPrice: 101.236, farPrice: 26180.1 })),
  ).toEqual([101.24, 26180.1])
  // a price that is on no tick above zero goes nowhere
  expect(spreadBasket({ ...base, pair: NIFTY, nearPrice: 0.04, farPrice: 26180.1 })).toBe(
    'Enter valid limit prices for both legs',
  )
  // MARKET still carries no price
  expect(
    prices(spreadBasket({ ...base, pair: NIFTY, pricetype: 'MARKET', nearPrice: 26012.43 })),
  ).toEqual([0, 0])
})
