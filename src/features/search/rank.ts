// Search's order and its row names (UX review 2026-12-07). The server answers in its own order
// (BSE before NSE, the far expiry first, a match of the name before one of the symbol), so the
// phone ranks what it answered before keeping its first rows:
//   0. the query's first word as the symbol or a contract's underlying, exactly: "NIFTY 25700 ce"
//      lists NIFTY's contracts before FINNIFTY's (UX re-score 2026-12-07);
//   1. how the query matches: the symbol (or a contract's underlying) exactly, then as a prefix,
//      then as the start of a word of the name, then anything else the server found;
//   2. a share or an index, then futures, then options, as Kite lists them;
//   3. NSE's segments before BSE's (NSE, NFO, CDS before BSE, BFO, BCD);
//   4. a share with futures or options in the answer before one without (TATASTEEL, TATAMOTORS
//      before an ETF or a new listing): the phone has no popularity data, and having F&O is the
//      nearest it has;
//   5. the symbol or underlying, numbers as numbers; then the nearest expiry, the strike nearest
//      the money when the underlying's last price is known (else the strike), CE before PE.
// A contract is named as a trader says it ("TATAPOWER 260 CE · 23 Feb 27"), its symbol kept in
// the line under it. OpenAlgo's symbols share one format across brokers (BASE, DDMMMYY, then FUT
// or the strike and CE or PE), so a contract without the expiry or strike fields is read from it.
import type { Instrument } from '~/core/http/schemas'
import { inCategory } from './categories'

/** What ranking and naming read of a search row. */
export type SearchRow = Pick<Instrument, 'symbol' | 'exchange'> & Partial<Instrument>
type Row = SearchRow

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']

/** BASE, DDMMMYY, then FUT, or the strike and CE or PE. */
const CONTRACT = /^(.+?)(\d{2}[A-Z]{3}\d{2})(?:(FUT)|(\d+(?:\.\d+)?)(CE|PE))$/

type Contract =
  | { kind: 'FUT'; base: string; expiry: string }
  | { kind: 'CE' | 'PE'; base: string; expiry: string; strike: number }

function contractOf(row: Row): Contract | null {
  const m = CONTRACT.exec(row.symbol.trim().toUpperCase())
  if (!m) return null
  const [, base = '', date = '', future, strike, right] = m
  const expiry = row.expiry?.trim() || date
  if (future) return { kind: 'FUT', base, expiry }
  const k = row.strike != null && row.strike > 0 ? row.strike : Number(strike)
  return { kind: right === 'PE' ? 'PE' : 'CE', base, expiry, strike: k }
}

/** `23-FEB-27`, `23FEB27` or `23-FEB-2027` as epoch ms; null when it is none of them. */
function expiryTime(s: string): number | null {
  const m = /^(\d{1,2})-?([A-Za-z]{3})-?(\d{2}|\d{4})$/.exec(s.trim())
  if (!m) return null
  const [, d = '', mon = '', y = ''] = m
  const month = MONTHS.indexOf(mon.toUpperCase())
  if (month < 0) return null
  const year = y.length === 2 ? 2000 + Number(y) : Number(y)
  return Date.UTC(year, month, Number(d))
}

/** `23-FEB-27` reads `23 Feb 27`; a value of another shape stays as it is. */
export function expiryLabel(s: string): string {
  const t = expiryTime(s)
  if (t === null) return s
  const d = new Date(t)
  const mon = MONTHS[d.getUTCMonth()] ?? ''
  const yy = String(d.getUTCFullYear() % 100).padStart(2, '0')
  return `${d.getUTCDate()} ${mon.charAt(0)}${mon.slice(1).toLowerCase()} ${yy}`
}

/** A strike as a contract's name carries it: `260`, `25850.5`, never grouped. */
const strikeText = (n: number) => String(Number(n.toFixed(2)))

/** The row's title and the line under it. */
export function displayOf(row: Row): { title: string; subtitle: string } {
  const c = contractOf(row)
  if (c) {
    const what = c.kind === 'FUT' ? 'FUT' : `${strikeText(c.strike)} ${c.kind}`
    return {
      title: `${c.base} ${what} · ${expiryLabel(c.expiry)}`,
      subtitle: `${row.exchange} · ${row.symbol}`,
    }
  }
  const parts: string[] = []
  const name = row.name?.trim()
  if (name) parts.push(name)
  parts.push(row.exchange)
  if (row.expiry) parts.push(row.expiry)
  if (row.strike != null && row.strike > 0) parts.push(strikeText(row.strike))
  return { title: row.symbol, subtitle: parts.join(' · ') }
}

const BSE_SIDE = new Set(['BSE', 'BSE_INDEX', 'BFO', 'BCD'])
const NSE_SIDE = new Set(['NSE', 'NSE_INDEX', 'NFO', 'CDS'])
const exchangeRank = (ex: string) => (NSE_SIDE.has(ex) ? 0 : BSE_SIDE.has(ex) ? 1 : 2)

/** 0 a share or an index (or anything else), 1 a future, 2 an option. */
function kindRank(row: Row, c: Contract | null): number {
  if (c?.kind === 'FUT' || inCategory(row, 'FUTURES')) return 1
  if (c || inCategory(row, 'OPTIONS')) return 2
  return 0
}

function matchRank(q: string, symbol: string, base: string, name: string): number {
  if (q === '') return 3
  if (symbol === q || base === q) return 0
  if (symbol.startsWith(q) || base.startsWith(q)) return 1
  if (name.split(/[^A-Z0-9&]+/).some((w) => w.startsWith(q))) return 2
  if (name.startsWith(q)) return 2
  return 3
}

const natural = new Intl.Collator('en', { numeric: true })

type Keyed = {
  row: Row
  i: number
  head: number
  match: number
  kind: number
  exchange: number
  noFno: number
  base: string
  expiry: number
  strike: number
  /** How far the strike is from the underlying's last price; 0 when that is not known. */
  money: number
  right: number
  symbol: string
}

/**
 * The underlying's last price for an option's base on its exchange (`NIFTY`, `NFO`), when the
 * phone knows it; the options then list nearest the money first.
 */
export type SpotOf = (base: string, exchange: string) => number | undefined

/** The rows in search order for the normalised `query`; the input is not changed. */
export function rankResults<T extends Row>(
  rows: readonly T[],
  query: string,
  spotOf?: SpotOf,
): T[] {
  const q = query.trim().toUpperCase()
  const first = q.split(' ')[0] ?? ''
  const contracts = rows.map(contractOf)
  const spots = new Map<string, number | undefined>()
  const spot = (base: string, exchange: string) => {
    const k = `${exchange}:${base}`
    if (!spots.has(k)) {
      const v = spotOf?.(base, exchange)
      spots.set(k, v !== undefined && v > 0 ? v : undefined)
    }
    return spots.get(k)
  }
  // the underlyings that have a future or an option in this answer
  const fno = new Set<string>()
  for (const c of contracts) if (c) fno.add(c.base)
  const keyed: Keyed[] = rows.map((row, i) => {
    const c = contracts[i] ?? null
    const symbol = row.symbol.trim().toUpperCase()
    const base = c?.base ?? symbol
    const kind = kindRank(row, c)
    const option = c !== null && c.kind !== 'FUT'
    const atSpot = option ? spot(base, row.exchange) : undefined
    return {
      row,
      i,
      head: first !== '' && (symbol === first || base === first) ? 0 : 1,
      match: matchRank(q, symbol, base, (row.name ?? '').trim().toUpperCase()),
      kind,
      exchange: exchangeRank(row.exchange),
      noFno: kind === 0 && !fno.has(symbol) ? 1 : 0,
      base,
      expiry: (c && expiryTime(c.expiry)) ?? Number.POSITIVE_INFINITY,
      strike: option ? c.strike : 0,
      money: option && atSpot !== undefined ? Math.abs(c.strike - atSpot) : 0,
      right: c?.kind === 'PE' ? 1 : 0,
      symbol,
    }
  })
  keyed.sort(
    (a, b) =>
      a.head - b.head ||
      a.match - b.match ||
      a.kind - b.kind ||
      a.exchange - b.exchange ||
      a.noFno - b.noFno ||
      natural.compare(a.base, b.base) ||
      a.expiry - b.expiry ||
      a.money - b.money ||
      a.strike - b.strike ||
      a.right - b.right ||
      natural.compare(a.symbol, b.symbol) ||
      a.i - b.i,
  )
  return keyed.map((k) => k.row as T)
}
