// The chart's first-load window (ruling V-R11): OpenAlgo web's lookbackDays, every branch.
import { isKnownInterval } from 'openalgo-charts'
import { lookbackDays } from './lookback'

test.each([
  // seconds: two days
  ['1s', 2],
  ['5s', 2],
  ['30s', 2],
  // minutes: a week up to 1m, 30 days up to 5m, 60 up to 15m, 120 above
  ['1m', 7],
  ['2m', 30],
  ['3m', 30],
  ['5m', 30],
  ['10m', 60],
  ['15m', 60],
  ['30m', 120],
  ['75m', 120],
  // hours: 180 days
  ['1h', 180],
  ['2h', 180],
  ['4h', 180],
  // the three named periods
  ['D', 3 * 365],
  ['W', 5 * 365],
  ['M', 10 * 365],
  // a count of days: three years each, at most thirty
  ['1D', 3 * 365],
  ['1d', 3 * 365],
  ['2D', 6 * 365],
  ['20D', 30 * 365],
  // a count of weeks: five years each, at most thirty
  ['1W', 5 * 365],
  ['3W', 15 * 365],
  ['7W', 30 * 365],
  // a count of months: 40 periods of 31 days, at least ten years and at most thirty
  ['2M', 10 * 365],
  ['3M', 3 * 31 * 40],
  ['6M', 6 * 31 * 40],
  ['Q', 3 * 31 * 40],
  ['2Q', 6 * 31 * 40],
  ['Y', 30 * 365],
  ['9M', 30 * 365],
  // nothing resolves: 30 days
  ['bogus', 30],
  ['0M', 30],
  ['10t', 30],
  ['', 30],
])('lookbackDays(%p) is %p', (interval, days) => {
  expect(lookbackDays(interval)).toBe(days)
})

test('an unregistered calendar code is read without registering it', () => {
  expect(isKnownInterval('4M')).toBe(false)
  expect(lookbackDays('4M')).toBe(4 * 31 * 40)
  expect(isKnownInterval('4M')).toBe(false)
})
