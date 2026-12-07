// The words for the chart's intervals that native shows (0.3.0 design 2.3, 4): the bar's interval
// button now, the interval sheet's rows later. The native bundle runs none of openalgo-charts
// (chart-libraries-in-dom-pages), so the widget's own pill label is spelled again here, and
// dom/chart/chart.test.ts holds the two equal for every code `history` accepts. The interval sheet
// (0.3.0 design 8.6) groups, names and keys the server's codes, and says which are favourites.
import type { ChartRangeId } from '~/dom/bridge/protocol'

/** An optional count, then one unit letter. */
const CODE = /^(\d*)([A-Za-z])$/

/**
 * The widget's pill label (openalgo-charts `intervalLabel`): seconds, minutes and hours keep
 * their lower-case unit (`30s`, `5m`, `1h`); a day, a week and a month read as a capital, without
 * a count of 1 (`D`, `W`, `2W`, `M`); anything else is upper-cased as written.
 */
export function intervalLabel(code: string): string {
  const token = code.trim()
  const m = CODE.exec(token)
  if (m === null) return token.toUpperCase()
  const count = m[1] ?? ''
  const unit = m[2] ?? ''
  if (unit === 's' || unit === 'm' || unit === 'h' || unit === 'H') {
    return `${count === '' ? '1' : count}${unit.toLowerCase()}`
  }
  if (/^[dDwWM]$/.test(unit)) {
    const letter = unit.toUpperCase()
    return count === '' || count === '1' ? letter : `${count}${letter}`
  }
  return token.toUpperCase()
}

export type IntervalGroupTitle =
  | 'Seconds'
  | 'Minutes'
  | 'Hours'
  | 'Days'
  | 'Weeks'
  | 'Months'
  | 'Quarters'
  | 'Years'
export type IntervalGroup = { title: IntervalGroupTitle; codes: string[] }

/** The date ranges the sheet's top row offers, in the widget's own order. */
export const CHART_RANGES: ReadonlyArray<{ id: ChartRangeId; label: string }> = Object.freeze([
  { id: '1D', label: '1D' },
  { id: '5D', label: '5D' },
  { id: '1M', label: '1M' },
  { id: '3M', label: '3M' },
  { id: '6M', label: '6M' },
  { id: 'YTD', label: 'YTD' },
  { id: '1Y', label: '1Y' },
  { id: '5Y', label: '5Y' },
  { id: 'ALL', label: 'All' },
])

/** The web's favourites when it has none of its own. */
export const DEFAULT_FAVOURITES: readonly string[] = Object.freeze(['1m', '5m', '15m', '1h', 'D'])

const PARTS = /^(\d*)([smhdwDWMQY])$/

type Unit = 's' | 'm' | 'h' | 'd' | 'w' | 'M' | 'Q' | 'Y'
function parse(code: string): { count: number; unit: Unit } | null {
  const m = PARTS.exec(code.trim())
  if (m === null) return null
  const letter = m[2] ?? ''
  const unit = (letter === 'D' ? 'd' : letter === 'W' ? 'w' : letter) as Unit
  return { count: m[1] === '' || m[1] === undefined ? 1 : Number(m[1]), unit }
}

const GROUP_OF: Partial<Record<Unit, IntervalGroupTitle>> = {
  s: 'Seconds',
  m: 'Minutes',
  h: 'Hours',
  d: 'Days',
  w: 'Weeks',
  M: 'Months',
  Q: 'Quarters',
  Y: 'Years',
}
const GROUP_ORDER: readonly IntervalGroupTitle[] = [
  'Seconds',
  'Minutes',
  'Hours',
  'Days',
  'Weeks',
  'Months',
  'Quarters',
  'Years',
]

/** Seconds to Months, each in the server's order; a group with no code is left out. */
export function groupIntervals(codes: readonly string[]): IntervalGroup[] {
  const by = new Map<IntervalGroupTitle, string[]>()
  for (const code of codes) {
    const p = parse(code)
    const title = p === null ? undefined : GROUP_OF[p.unit]
    if (title === undefined) continue
    by.set(title, [...(by.get(title) ?? []), code])
  }
  return GROUP_ORDER.flatMap((title) => {
    const list = by.get(title)
    return list === undefined ? [] : [{ title, codes: list }]
  })
}

const WORD: Record<Unit, string> = {
  s: 'second',
  m: 'minute',
  h: 'hour',
  d: 'day',
  w: 'week',
  M: 'month',
  Q: 'quarter',
  Y: 'year',
}

/** `15m` as "15 minutes", `D` as "1 day". */
export function intervalName(code: string): string {
  const p = parse(code)
  if (p === null) return code
  return `${p.count} ${WORD[p.unit]}${p.count === 1 ? '' : 's'}`
}

/** The testID part: `5m` is 5MIN, `1h` 1H, `30s` 30S, and a day, a week or a month its letter. */
export function intervalKey(code: string): string {
  const p = parse(code)
  if (p === null) return code.toUpperCase().replace(/[^A-Z0-9&_-]/g, '')
  if (p.unit === 'm') return `${p.count}MIN`
  const letter = p.unit.toUpperCase()
  if (p.count === 1 && (p.unit === 'd' || p.unit === 'w' || p.unit === 'M')) return letter
  return `${p.count}${letter}`
}

/** The same interval in another spelling: 1d, 1D and D; never 1m (a minute) and M (a month). */
export function sameInterval(a: string, b: string): boolean {
  const x = parse(a)
  const y = parse(b)
  if (x === null || y === null) return a === b
  return x.count === y.count && x.unit === y.unit
}

/**
 * The favourites the sheet shows: the web's (or the defaults), with the phone's stars on top, kept
 * to what the server offers, in the server's order and spelling.
 */
export function favouritesOf(o: {
  web: readonly string[] | null
  stars: ReadonlyMap<string, boolean>
  offered: readonly string[]
}): string[] {
  let base = [...(o.web ?? DEFAULT_FAVOURITES)]
  for (const [code, on] of o.stars) {
    base = base.filter((c) => !sameInterval(c, code))
    if (on) base.push(code)
  }
  return o.offered.filter((code) => base.some((c) => sameInterval(c, code)))
}

/**
 * The served intervals with the custom ones among them (0.5.0): each custom code in its unit's
 * group, the group in duration order, a code the server serves never twice.
 */
export function withCustom(served: readonly string[], custom: readonly string[]): string[] {
  const extra = custom.filter((c) => !served.some((s) => sameInterval(s, c)))
  if (extra.length === 0) return [...served]
  const all = [...served, ...extra]
  const count = (code: string) => parse(code)?.count ?? 0
  // a group's codes by count; the server's order is ascending, so its own stay as they were
  return groupIntervals(all).flatMap((g) => [...g.codes].sort((a, b) => count(a) - count(b)))
}
