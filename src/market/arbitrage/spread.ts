// A calendar pair's spread as the web's /arbitrage scanner reads it (frontend/src/pages/
// Arbitrage.tsx:41-131, 286-410 at c8b2896): each leg's best bid and ask, the credit of trading
// the spread either way at those prices, the better way as a share of the near mid, how fresh the
// prices are, and the two-leg basket that trades it. Nothing here sends.
import type { Quote } from '~/core/realtime/protocol'
import { quoteKey } from '~/core/realtime/protocol'
import { tickDecimals } from '~/market/instruments/tick'
import type { BasketLeg, BasketSpec } from '~/market/orders/basket'
import type { Side } from '~/market/types'
import type { ArbLeg, ArbPair } from './universe'

/** The rows recompute on this cadence, not on every tick. */
export const REFRESH_MS = 750
/** A pair is live while its newest tick is younger than this. */
export const FRESH_MS = 6000
/** The whole universe is quoted (and may re-rank) this often while the screen shows. */
export const ARB_SNAPSHOT_MS = 60_000
/** At most this many symbols are held on the socket for the rows in view (RF 5). */
export const ARB_MAX_LIVE = 200
/** A row's legs are let go this long after it leaves the screen. */
export const ARB_RELEASE_MS = 2000
/** Symbols per multiquotes call in a snapshot. */
export const ARB_CHUNK = 500

export type Direction = 'SHORT_SPREAD' | 'LONG_SPREAD'
export type ArbQuote = { bid?: number; ask?: number; ltp?: number; ts?: number }

export type SpreadRow = {
  pair: ArbPair
  near?: ArbQuote
  far?: ArbQuote
  nearMid?: number
  farMid?: number
  rawSpread?: number
  /** The better credit per unit (cash received; negative is paid). */
  bestCredit?: number
  direction?: Direction
  spreadPct?: number
  fresh: boolean
  /** Both legs quote a bid and an ask. */
  liquid: boolean
  hasData: boolean
}

export const legKey = (l: Pick<ArbLeg, 'exchange' | 'symbol'>): string =>
  quoteKey(l.exchange, l.symbol)

const positive = (v: number | undefined): number | undefined =>
  v !== undefined && v > 0 ? v : undefined

/** extractQuote: the book's best level, else the quote's bid and ask; 0 or less is no price. */
export function extractQuote(
  q: (Pick<Quote, 'ltp' | 'bid' | 'ask' | 'depth'> & { ts?: number }) | undefined,
): ArbQuote | undefined {
  if (!q) return undefined
  return {
    bid: positive(q.depth?.buy[0]?.price ?? q.bid),
    ask: positive(q.depth?.sell[0]?.price ?? q.ask),
    ltp: positive(q.ltp),
    ts: q.ts,
  }
}

function midPrice(q: ArbQuote | undefined): number | undefined {
  if (!q) return undefined
  if (q.bid && q.ask) return (q.bid + q.ask) / 2
  return q.ltp
}

/** The credit per unit of trading `pair` `dir` at these prices, or undefined without them. */
export function creditOf(
  dir: Direction,
  near: ArbQuote | undefined,
  far: ArbQuote | undefined,
): number | undefined {
  // SHORT: sell far at its bid, buy near at its ask. LONG: buy far at its ask, sell near at its bid.
  if (dir === 'SHORT_SPREAD') {
    return far?.bid != null && near?.ask != null ? far.bid - near.ask : undefined
  }
  return near?.bid != null && far?.ask != null ? near.bid - far.ask : undefined
}

/** The near leg's action for a direction (the far leg's is the other). */
export const nearAction = (dir: Direction): Side => (dir === 'SHORT_SPREAD' ? 'BUY' : 'SELL')
export const farAction = (dir: Direction): Side => (dir === 'SHORT_SPREAD' ? 'SELL' : 'BUY')

/**
 * computeRow: the pair at the quotes `quote` gives (by quote key) at `now`. `freshMs` is how young
 * the newest tick must be: longer while polling, whose rows refresh only every few seconds.
 */
export function computeRow(
  pair: ArbPair,
  quote: (key: string) => ArbQuote | undefined,
  now: number,
  freshMs: number = FRESH_MS,
): SpreadRow {
  const near = quote(legKey(pair.near))
  const far = quote(legKey(pair.far))
  const nearMid = midPrice(near)
  const farMid = midPrice(far)
  const creditShort = creditOf('SHORT_SPREAD', near, far)
  const creditLong = creditOf('LONG_SPREAD', near, far)

  let bestCredit: number | undefined
  let direction: Direction | undefined
  if (creditShort != null) {
    bestCredit = creditShort
    direction = 'SHORT_SPREAD'
  }
  if (creditLong != null && (bestCredit == null || creditLong > bestCredit)) {
    bestCredit = creditLong
    direction = 'LONG_SPREAD'
  }

  const spreadPct =
    bestCredit != null && nearMid && nearMid > 0 ? (bestCredit / nearMid) * 100 : undefined
  const rawSpread = farMid != null && nearMid != null ? farMid - nearMid : undefined
  const newest = Math.max(near?.ts ?? 0, far?.ts ?? 0)
  return {
    pair,
    near,
    far,
    nearMid,
    farMid,
    rawSpread,
    bestCredit,
    direction,
    spreadPct,
    fresh: newest > 0 && now - newest < freshMs,
    liquid: Boolean(near?.bid && near?.ask && far?.bid && far?.ask),
    hasData: spreadPct != null,
  }
}

/** By spread % (widest first); rows without one last; ties keep their place (a stable sort). */
export function rankRows(rows: readonly SpreadRow[]): SpreadRow[] {
  return [...rows].sort((a, b) => {
    if (a.spreadPct == null && b.spreadPct == null) return 0
    if (a.spreadPct == null) return 1
    if (b.spreadPct == null) return -1
    return b.spreadPct - a.spreadPct
  })
}

export type ArbFilter = {
  exchange: 'ALL' | 'NFO' | 'MCX'
  type: 'ALL' | ArbPair['type']
  /** The minimum spread %, or null for none. */
  min: number | null
  search: string
  /** Two-sided quotes only. */
  liquid: boolean
}

export const NO_FILTER: ArbFilter = {
  exchange: 'ALL',
  type: 'ALL',
  min: null,
  search: '',
  liquid: false,
}

/**
 * The rows the filters keep, in their order (the web's visibleRows). A search keeps the
 * underlyings that hold it, and lists those that are it first, then those that start with it,
 * then the rest, each in the rows' order (ux-bar ARB-L5).
 */
export function filterRows(rows: readonly SpreadRow[], f: ArbFilter): SpreadRow[] {
  const { min } = f
  const q = f.search.trim().toUpperCase()
  const kept = rows.filter((r) => {
    if (f.exchange !== 'ALL' && r.pair.exchange !== f.exchange) return false
    if (f.type !== 'ALL' && r.pair.type !== f.type) return false
    if (f.liquid && !r.liquid) return false
    if (q && !r.pair.underlying.toUpperCase().includes(q)) return false
    if (min !== null && (r.spreadPct == null || r.spreadPct < min)) return false
    return true
  })
  if (!q) return kept
  const rank = (r: SpreadRow) => {
    const u = r.pair.underlying.toUpperCase()
    return u === q ? 0 : u.startsWith(q) ? 1 : 2
  }
  return kept.sort((a, b) => rank(a) - rank(b))
}

/** roundToTick, at the tick's own decimals: to the paisa with no tick. */
export function roundToTick(price: number, tick: number | null | undefined): number {
  if (!tick || tick <= 0) return Math.round(price * 100) / 100
  return Number((Math.round(price / tick) * tick).toFixed(tickDecimals(tick, 0)))
}

/** defaultLegPrice: a SELL at the bid, a BUY at the ask, else the LTP, on the tick. */
export function defaultLegPrice(
  q: ArbQuote | undefined,
  action: Side,
  tick: number | null,
): number | null {
  if (!q) return null
  const price = (action === 'SELL' ? q.bid : q.ask) ?? q.ltp
  return price == null ? null : roundToTick(price, tick)
}

/** The web's strategy tag for a spread's basket. */
export const ARB_STRATEGY = 'calendar_arbitrage'

/**
 * submitTrade's basket: near first, then far, each lots × its lot size, the price only on a
 * LIMIT leg, on that leg's tick however it was typed (an off-tick leg is refused by the broker
 * while the other fills, which leaves the spread half on). A string is the web's refusal, word
 * for word; a price with no tick above zero is one.
 */
export function spreadBasket(o: {
  pair: ArbPair
  dir: Direction
  lots: number
  pricetype: 'LIMIT' | 'MARKET'
  product: 'NRML' | 'MIS'
  nearPrice?: number
  farPrice?: number
}): BasketSpec | string {
  if (!Number.isInteger(o.lots) || o.lots < 1) return 'Lots must be a positive whole number'
  const { near, far } = o.pair
  const nearLot = near.lotsize ?? 0
  const farLot = far.lotsize ?? 0
  if (nearLot <= 0 || farLot <= 0) return 'Missing lot size for one of the legs'
  const limit = o.pricetype === 'LIMIT'
  const onTick = (price: number | undefined, l: ArbLeg) =>
    price === undefined ? Number.NaN : roundToTick(price, l.tick_size)
  const nearPx = limit ? onTick(o.nearPrice, near) : 0
  const farPx = limit ? onTick(o.farPrice, far) : 0
  if (limit && (!(nearPx > 0) || !(farPx > 0))) return 'Enter valid limit prices for both legs'
  const legOf = (l: ArbLeg, action: Side, quantity: number, price: number): BasketLeg => ({
    symbol: l.symbol,
    exchange: l.exchange,
    action,
    quantity,
    pricetype: o.pricetype,
    product: o.product,
    price,
    trigger_price: 0,
    disclosed_quantity: 0,
  })
  return {
    endpoint: 'basketorder',
    strategy: ARB_STRATEGY,
    legs: [
      legOf(near, nearAction(o.dir), o.lots * nearLot, nearPx),
      legOf(far, farAction(o.dir), o.lots * farLot, farPx),
    ],
  }
}
