// The progress line the long device routes share (ux-bar F12-01): which load of a tool screen
// tells it, and when a load lets go of its bar.
import type { ToolProgress } from './deps'
import { loadProgress, QUIET_READS } from './progress'

function screenLine() {
  const lines: string[] = []
  const life = new AbortController()
  const d = {
    get lifetime() {
      return life.signal
    },
    progress: (p: ToolProgress) => lines.push(`${p.label}: ${p.done} of ${p.total}`),
  }
  return { lines, life, d }
}

test('a load of 3 reads or fewer says nothing; one of more tells each step once, and its end', () => {
  const { lines, d } = screenLine()
  expect(QUIET_READS).toBe(3)
  const quiet = loadProgress(d, 'Expiries')
  quiet.report(0, 3)
  quiet.report(1, 3)
  quiet.end()
  expect(lines).toEqual([])

  // the probe's second read takes three expiries past the quiet ones
  const load = loadProgress(d, 'Expiries')
  load.report(0, 3, 3)
  load.report(0, 3, 4)
  load.report(0, 3, 4)
  load.report(1, 3, 4)
  load.end()
  load.end()
  expect(lines).toEqual(['Expiries: 0 of 3', 'Expiries: 1 of 3', 'Expiries: 3 of 3'])
})

test('a load that reaches its total has no bar left to let go of; one that grows shows again', () => {
  const { lines, d } = screenLine()
  const load = loadProgress(d, 'Price history')
  load.report(9, 9)
  load.report(9, 13)
  load.report(13, 13)
  load.end()
  expect(lines).toEqual([
    'Price history: 9 of 9',
    'Price history: 9 of 13',
    'Price history: 13 of 13',
  ])
})

test('the latest load to report owns the line: an older one goes quiet, its end too; a quiet load never takes it', () => {
  const { lines, d } = screenLine()
  const auto = loadProgress(d, 'Expiries')
  auto.report(0, 6)
  auto.report(1, 6)
  // a single-expiry load meanwhile reads too few to report: the older one keeps the line
  const small = loadProgress(d, 'Expiries')
  small.report(0, 1)
  small.end()
  auto.report(2, 6)
  // a tap's load takes it
  const tap = loadProgress(d, 'Expiries')
  tap.report(0, 4)
  auto.report(3, 6)
  auto.end()
  tap.report(1, 4)
  tap.end()
  expect(lines).toEqual([
    'Expiries: 0 of 6',
    'Expiries: 1 of 6',
    'Expiries: 2 of 6',
    'Expiries: 0 of 4',
    'Expiries: 1 of 4',
    'Expiries: 4 of 4',
  ])
})

test('once the screen goes or its page loads again (the lifetime ends) nothing reports', () => {
  const { lines, life, d } = screenLine()
  const load = loadProgress(d, 'Expiries')
  load.report(0, 6)
  life.abort()
  load.report(1, 6)
  load.end()
  expect(lines).toEqual(['Expiries: 0 of 6'])
})
