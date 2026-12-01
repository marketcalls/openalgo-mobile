// How far back the chart's first load of a series reaches (ruling V-R11): OpenAlgo web's window,
// a port of frontend/src/lib/trading/intervals.ts:11-29 (lookbackDays), so the phone and the web
// open a chart on the same history. The widget's own lookbackBars is bars of clock time, which
// ignores market hours: 500 bars of 15m is about 78 market bars on a Tuesday morning, short of
// a study with a long run-in (HalfTrend's 100-bar ATR, EMA 200). One number of bars cannot fit
// every interval either; days per interval can.
//
// Pure: the web registers a calendar code it has not seen (ensureInterval) before it reads its
// parts; here an unregistered calendar code is read the way that registration would read it
// (dom/chart/intervals.ts), so the answer is the same and nothing is registered.
import { intervalParts, isKnownInterval } from 'openalgo-charts'

/** A day, in seconds: the unit of a request's `from` and `to`. */
export const DAY_SECONDS = 86_400

/** The most days any interval reaches back: a bound on a very large user-entered count. */
const MAX_DAYS = 30 * 365

/** An optional count then a calendar letter (dom/chart/intervals.ts CALENDAR_TOKEN). */
const CALENDAR_TOKEN = /^(\d*)([MQY])$/
/** Months in each calendar letter, as intervalParts reads a registered one: Q is 3M, Y is 12M. */
const MONTHS: Readonly<Record<string, number>> = { M: 1, Q: 3, Y: 12 }

type Parts = { multiplier: number; unit: string }

/** The interval's count and unit, or null for a code nothing can resolve. */
function partsOf(interval: string): Parts | null {
  if (isKnownInterval(interval)) return intervalParts(interval)
  const match = CALENDAR_TOKEN.exec(interval)
  const months = match?.[2] === undefined ? undefined : MONTHS[match[2]]
  if (!match || months === undefined) return null
  const count = match[1] === '' ? 1 : Number(match[1])
  if (!Number.isInteger(count) || count <= 0) return null
  return { multiplier: count * months, unit: 'M' }
}

/** History lookback (days) for an interval token: deeper for coarser frames. */
export function lookbackDays(interval: string): number {
  const m = /^(\d+)([smh])$/.exec(interval)
  if (m) {
    const n = Number(m[1])
    if (m[2] === 's') return 2
    if (m[2] === 'm') return n <= 1 ? 7 : n <= 5 ? 30 : n <= 15 ? 60 : 120
    return 180 // hours
  }
  if (interval === 'D') return 3 * 365
  if (interval === 'W') return 5 * 365
  if (interval === 'M') return 10 * 365
  const parts = partsOf(interval)
  // Coarse custom charts need several periods on the first load; the span is bounded so a very
  // large user-entered count cannot ask for an unlimited backfill.
  if (parts?.unit === 'M') return Math.min(MAX_DAYS, Math.max(10 * 365, parts.multiplier * 31 * 40))
  if (parts?.unit === 'D') return Math.min(MAX_DAYS, 3 * 365 * parts.multiplier)
  if (parts?.unit === 'W') return Math.min(MAX_DAYS, 5 * 365 * parts.multiplier)
  return 30
}
