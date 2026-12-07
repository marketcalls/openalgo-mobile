// The interval words the chart's bar and its interval sheet show (design 2.3, 4).

import { CHART_RANGE_IDS } from '~/dom/bridge/protocol'
import { HISTORY_INTERVAL_LABELS } from '../../../test/fixtures/intervalLabels'
import {
  CHART_RANGES,
  DEFAULT_FAVOURITES,
  favouritesOf,
  groupIntervals,
  intervalKey,
  intervalLabel,
  intervalName,
  sameInterval,
  withCustom,
} from './intervalSheet'
import { chartIntervals } from './intervals'

test('intervalLabel: 1m, 15m, 1h, 30s, D, W, M', () => {
  expect(intervalLabel('1m')).toBe('1m')
  expect(intervalLabel('15m')).toBe('15m')
  expect(intervalLabel('1h')).toBe('1h')
  expect(intervalLabel('30s')).toBe('30s')
  expect(intervalLabel('D')).toBe('D')
  expect(intervalLabel('W')).toBe('W')
  expect(intervalLabel('M')).toBe('M')
  // the widget's other spellings of a day and a week read as it writes them
  expect(intervalLabel('1d')).toBe('D')
  expect(intervalLabel('1W')).toBe('W')
  expect(intervalLabel('2W')).toBe('2W')
})

// The native bundle may not run openalgo-charts: the widget's labels reach this test as the
// fixture's literals, which the chart page's test (dom/chart/chart.test.ts) holds the widget to.
test("intervalLabel is the widget's pill label for every code history accepts", () => {
  // every code chartIntervals keeps from a wide offer is one the fixture covers, and no more
  const units = ['s', 'm', 'h', 'd', 'D', 'w', 'W', 'M']
  const offer = ['', ...Array.from({ length: 60 }, (_, i) => String(i + 1))].flatMap((n) =>
    units.map((u) => `${n}${u}`),
  )
  const kept = chartIntervals(
    { seconds: offer, minutes: [], hours: [], days: [], weeks: [], months: [] },
    false,
  )
  expect([...kept].sort()).toEqual(Object.keys(HISTORY_INTERVAL_LABELS).sort())
  for (const [code, label] of Object.entries(HISTORY_INTERVAL_LABELS)) {
    expect([code, intervalLabel(code)]).toEqual([code, label])
  }
})

const MOCK = ['1m', '3m', '5m', '10m', '15m', '30m', '1h', 'D', 'W', 'M']

test("groups the server's codes as Seconds to Months, in its order, leaving empty groups out", () => {
  expect(groupIntervals(MOCK)).toEqual([
    { title: 'Minutes', codes: ['1m', '3m', '5m', '10m', '15m', '30m'] },
    { title: 'Hours', codes: ['1h'] },
    { title: 'Days', codes: ['D'] },
    { title: 'Weeks', codes: ['W'] },
    { title: 'Months', codes: ['M'] },
  ])
  expect(groupIntervals(['1s', '30s', ...MOCK])[0]).toEqual({
    title: 'Seconds',
    codes: ['1s', '30s'],
  })
})

test('names and keys', () => {
  expect(intervalName('15m')).toBe('15 minutes')
  expect(intervalName('1m')).toBe('1 minute')
  expect(intervalName('1h')).toBe('1 hour')
  expect(intervalName('D')).toBe('1 day')
  expect(intervalName('W')).toBe('1 week')
  expect(intervalName('M')).toBe('1 month')
  expect(intervalName('30s')).toBe('30 seconds')
  expect(intervalKey('5m')).toBe('5MIN')
  expect(intervalKey('1h')).toBe('1H')
  expect(intervalKey('30s')).toBe('30S')
  expect(intervalKey('D')).toBe('D')
  expect(intervalKey('M')).toBe('M')
  expect(intervalKey('W')).toBe('W')
})

test('the same interval in another spelling: 1d, 1D and D; 1W and W; never 1m and M', () => {
  expect(sameInterval('1d', 'D')).toBe(true)
  expect(sameInterval('1D', 'D')).toBe(true)
  expect(sameInterval('1W', 'W')).toBe(true)
  expect(sameInterval('1m', 'M')).toBe(false)
  expect(sameInterval('5m', 'M')).toBe(false)
  expect(sameInterval('15m', '15m')).toBe(true)
  expect(sameInterval('1h', '60m')).toBe(false)
})

test("favourites: the web's or the defaults, matched in any spelling, only what the server offers, in its order, with the phone's stars (RF 5)", () => {
  const none = new Map<string, boolean>()
  expect(DEFAULT_FAVOURITES).toEqual(['1m', '5m', '15m', '1h', 'D'])
  expect(favouritesOf({ web: null, stars: none, offered: MOCK })).toEqual([
    '1m',
    '5m',
    '15m',
    '1h',
    'D',
  ])
  expect(favouritesOf({ web: ['1d', '15m', '2h'], stars: none, offered: MOCK })).toEqual([
    '15m',
    'D',
  ])
  expect(
    favouritesOf({
      web: ['1d', '15m'],
      stars: new Map([
        ['1h', true],
        ['D', false],
      ]),
      offered: MOCK,
    }),
  ).toEqual(['15m', '1h'])
  expect(favouritesOf({ web: [], stars: none, offered: MOCK })).toEqual([])
})

test('the ranges are 1D 5D 1M 3M 6M YTD 1Y 5Y All', () => {
  expect(CHART_RANGES.map((r) => r.id)).toEqual([...CHART_RANGE_IDS])
  expect(CHART_RANGES.map((r) => r.label)).toEqual([
    '1D',
    '5D',
    '1M',
    '3M',
    '6M',
    'YTD',
    '1Y',
    '5Y',
    'All',
  ])
})

test('custom intervals (0.5.0) join their unit group in duration order, never twice, Quarters and Years too', () => {
  const served = ['1m', '5m', '15m', '1h', 'D', 'W', 'M']
  expect(withCustom(served, [])).toEqual(served)
  expect(withCustom(served, ['7m', '2h', '3D', '2W', '6M'])).toEqual([
    '1m',
    '5m',
    '7m',
    '15m',
    '1h',
    '2h',
    'D',
    '3D',
    'W',
    '2W',
    'M',
    '6M',
  ])
  // a served one in another spelling is not added again
  // 60 minutes is a minutes code, so it sits in Minutes after 15m
  expect(withCustom(served, ['60m'])).toEqual(['1m', '5m', '15m', '60m', '1h', 'D', 'W', 'M'])
  expect(withCustom(served, ['1D'])).toEqual(served)
  expect(groupIntervals(withCustom(served, ['Q', 'Y'])).map((g) => g.title)).toEqual([
    'Minutes',
    'Hours',
    'Days',
    'Weeks',
    'Months',
    'Quarters',
    'Years',
  ])
})
