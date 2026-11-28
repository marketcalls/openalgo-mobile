// Arbitrage's universe (design 7.8): the calendar pairs of every underlying with futures on NFO
// and MCX, from the symbol master, as services/arbitrage_service.py:65-200 builds them on the
// server for the web's /arbitrage. Each underlying's three nearest futures make two pairs, near
// against next and near against third. Nothing here calls the server: the master is the source.
// One deliberate difference: the master hides contracts past their expiry instant
// (master.futures), which the server lists until its own reload.
import type { MasterRow } from '~/market/master/db'
import type { MasterState, SymbolMaster } from '~/market/master/master'

/** DEFAULT_EXCHANGES: the exchanges the web's scanner asks for, in its order. */
export const ARB_EXCHANGES = ['NFO', 'MCX'] as const

/** MAX_LEGS: the nearest three monthly futures per underlying. */
const MAX_LEGS = 3

/** _leg: what the scanner keeps of a contract. */
export type ArbLeg = {
  symbol: string
  exchange: string
  /** DD-MMM-YY, as the master holds it. */
  expiry: string
  lotsize: number | null
  tick_size: number | null
}

export type ArbPair = {
  /** `${exchange}:${underlying}:${type}`. */
  id: string
  underlying: string
  exchange: string
  type: 'near-next' | 'near-third'
  near: ArbLeg
  far: ArbLeg
}

export type ArbUniverse = {
  pairs: ArbPair[]
  /** Every leg once, in the pairs' order. */
  symbols: { symbol: string; exchange: string }[]
  counts: { underlyings: number; pairs: number; symbols: number }
  /** The server's own summary line. */
  message: string
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
/** strptime's %d-%b-%y or %d-%b-%Y, after strip().upper(). */
const EXPIRY = /^(\d{1,2})-([A-Z]{3})-(\d{4}|\d{2})$/

/**
 * _parse_expiry as a sort key: the expiry day as epoch ms, or Infinity (datetime.max) when it is
 * not a calendar date in either form. %y reads 69-99 as 19xx and 00-68 as 20xx, as Python does.
 */
function expiryOrder(expiry: string): number {
  const m = EXPIRY.exec(expiry.trim().toUpperCase())
  if (!m) return Number.POSITIVE_INFINITY
  const [, dd = '', mmm = '', yy = ''] = m
  const month = MONTHS.indexOf(mmm)
  if (month < 0) return Number.POSITIVE_INFINITY
  const short = Number(yy)
  const year = yy.length === 4 ? short : short < 69 ? 2000 + short : 1900 + short
  const day = Number(dd)
  const at = Date.UTC(year, month, day)
  const d = new Date(at)
  // Date.UTC rolls 31 NOV over to 1 DEC, where strptime refuses it
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month || d.getUTCDate() !== day) {
    return Number.POSITIVE_INFINITY
  }
  return at
}

const legOf = (r: MasterRow): ArbLeg => ({
  symbol: r.symbol,
  exchange: r.exchange,
  expiry: r.expiry,
  lotsize: r.lotsize,
  tick_size: r.tick,
})

/**
 * _nearest_futures: per underlying (the CSV's `name`), its futures by expiry, nearest first, at
 * most three. Rows group in the master's order; a symbol listed twice keeps its first place and
 * its last row, as the server's dict does. A row with no name or no expiry is skipped.
 */
function nearestFutures(rows: readonly MasterRow[]): Map<string, MasterRow[]> {
  const grouped = new Map<string, Map<string, MasterRow>>()
  for (const r of rows) {
    const symbol = r.symbol.toUpperCase()
    if (!symbol.endsWith('FUT') || !r.name || !r.expiry) continue
    const bySymbol = grouped.get(r.name) ?? new Map<string, MasterRow>()
    bySymbol.set(symbol, r)
    grouped.set(r.name, bySymbol)
  }
  const nearest = new Map<string, MasterRow[]>()
  for (const [underlying, bySymbol] of grouped) {
    // a stable sort, as Python's sorted()
    const contracts = [...bySymbol.values()].sort(
      (a, b) => expiryOrder(a.expiry) - expiryOrder(b.expiry) || 0,
    )
    nearest.set(underlying, contracts.slice(0, MAX_LEGS))
  }
  return nearest
}

/**
 * get_arbitrage_universe over the master's futures of each exchange (`rowsByExchange`, keyed by
 * exchange; those of ARB_EXCHANGES present are scanned, in that order).
 */
export function buildUniverse(
  rowsByExchange: Readonly<Record<string, readonly MasterRow[]>>,
): ArbUniverse {
  const scan = ARB_EXCHANGES.filter((ex) => rowsByExchange[ex] !== undefined)
  const pairs: ArbPair[] = []
  const symbols = new Map<string, { symbol: string; exchange: string }>()
  let underlyings = 0
  for (const exchange of scan) {
    for (const [underlying, contracts] of nearestFutures(rowsByExchange[exchange] ?? [])) {
      // a calendar pair needs two expiries
      const [near, next, third] = contracts
      if (!near || !next) continue
      underlyings++
      const fars: [ArbPair['type'], MasterRow | undefined][] = [
        ['near-next', next],
        ['near-third', third],
      ]
      for (const [type, far] of fars) {
        if (!far) continue
        pairs.push({
          id: `${exchange}:${underlying}:${type}`,
          underlying,
          exchange,
          type,
          near: legOf(near),
          far: legOf(far),
        })
        for (const l of [near, far]) {
          symbols.set(`${l.exchange}:${l.symbol}`, { symbol: l.symbol, exchange: l.exchange })
        }
      }
    }
  }
  const list = [...symbols.values()]
  return {
    pairs,
    symbols: list,
    counts: { underlyings, pairs: pairs.length, symbols: list.length },
    message: `Found ${pairs.length} calendar pairs across ${list.length} futures in ${scan.join(', ')}`,
  }
}

export type UniverseRead =
  /** Neither exchange's master is stored: nothing to scan yet. */
  | { kind: 'none' }
  /**
   * `master` 'earlier' when a stored master is not today's; `fetched` 'downloaded' when this read
   * waited for a list to come down, 'cached' when every list was already stored (ux-bar ARB-L12).
   */
  | {
      kind: 'ready'
      universe: ArbUniverse
      master: 'today' | 'earlier'
      fetched: 'cached' | 'downloaded'
    }

/**
 * The universe from the symbol master: each exchange's master is made sure of (downloaded unless
 * today's is stored), then its unexpired futures are read. An exchange with no master is left
 * out; with neither, none. What was stored is read first, so the read says if it downloaded.
 */
export async function readUniverse(
  master: Pick<SymbolMaster, 'stored' | 'ensure' | 'futures'>,
): Promise<UniverseRead> {
  // only the log's wording hangs on it: a read that fails counts as nothing stored
  const before: MasterState[] = await Promise.all(
    ARB_EXCHANGES.map((ex) => master.stored(ex).catch((): MasterState => 'none')),
  )
  const states: MasterState[] = await Promise.all(ARB_EXCHANGES.map((ex) => master.ensure(ex)))
  const rows: Record<string, readonly MasterRow[]> = {}
  let earlier = false
  for (const [i, ex] of ARB_EXCHANGES.entries()) {
    const futures = await master.futures(ex)
    if (futures === null) continue
    rows[ex] = futures
    if (states[i] !== 'today') earlier = true
  }
  if (Object.keys(rows).length === 0) return { kind: 'none' }
  const downloaded = states.some((st, i) => st === 'today' && before[i] !== 'today')
  return {
    kind: 'ready',
    universe: buildUniverse(rows),
    master: earlier ? 'earlier' : 'today',
    fetched: downloaded ? 'downloaded' : 'cached',
  }
}
