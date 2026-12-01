// The interval words the chart's bar and its interval sheet show (design 2.3, 4).
import { HISTORY_INTERVAL_LABELS } from '../../../test/fixtures/intervalLabels'
import { intervalLabel } from './intervalSheet'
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
