// Custom intervals (customIntervals.ts): the record over native's store, and add and remove as
// OpenAlgo web's dialog and menu do them.
import type { AsyncStorageLike } from 'openalgo-charts/widget'
import { customIntervalCode } from '~/dom/bridge/protocol'
import {
  addCustom,
  customList,
  normalCode,
  phoneTimeframePreferences,
  removeCustom,
  TIMEFRAMES_KEY,
} from './customIntervals'

function store(init: Record<string, string> = {}) {
  const data = new Map(Object.entries(init))
  const sets: Array<[string, string]> = []
  const storage: AsyncStorageLike = {
    entries: async (prefix) => [...data].filter(([k]) => k.startsWith(prefix)),
    getItem: async (k) => data.get(k) ?? null,
    setItem: async (k, v) => {
      sets.push([k, v])
      data.set(k, v)
    },
    removeItem: async (k) => void data.delete(k),
  }
  return { data, sets, storage }
}

const NATIVE = ['1m', '5m', '15m', '1h', 'D']
/** The resampler's answer for NSE (timeframes.test.ts): any minute, hour or calendar interval. */
const canBuild = (code: string) => /^\d*[mhDWMQY]$/.test(code)

test("the record is the web's: its custom intervals and favourites are read, and a change is written back", async () => {
  const saved = JSON.stringify({ version: 1, favorites: ['15m', 'D'], custom: ['2h'] })
  const s = store({ [TIMEFRAMES_KEY]: saved })
  const prefs = phoneTimeframePreferences(s.storage, saved, NATIVE)
  expect(prefs.custom()).toEqual(['2h'])
  expect(prefs.favorites()).toEqual(['15m', 'D'])
  expect(addCustom(prefs, '7m', { offered: NATIVE, canBuild })).toBe('7m')
  await Promise.resolve()
  expect(s.sets.map(([k]) => k)).toEqual([TIMEFRAMES_KEY])
  expect(JSON.parse(s.data.get(TIMEFRAMES_KEY) as string).custom).toEqual(['2h', '7m'])
  expect(prefs.custom()).toEqual(['2h', '7m'])
})

test('with no record, the favourites are the served intervals and nothing is custom', () => {
  const prefs = phoneTimeframePreferences(store().storage, null, NATIVE)
  expect(prefs.favorites()).toEqual(NATIVE)
  expect(prefs.custom()).toEqual([])
})

test("a code is the web dialog's: one day is D, a count it refuses is no code", () => {
  expect(normalCode('7m')).toBe('7m')
  expect(normalCode('1D')).toBe('D')
  expect(normalCode('2W')).toBe('2W')
  expect(normalCode('0m')).toBeNull()
  expect(normalCode('100001m')).toBeNull()
  expect(normalCode('x')).toBeNull()
  // native's own spelling of the dialog's rule gives the same codes
  expect(customIntervalCode(7, 'minutes')).toBe('7m')
  expect(customIntervalCode(1, 'days')).toBe('D')
  expect(customIntervalCode(3, 'weeks')).toBe('3W')
  expect(customIntervalCode(0, 'hours')).toBeNull()
  expect(customIntervalCode(1.5, 'hours')).toBeNull()
})

test('an interval the data cannot build is refused; a served one is shown, not added; the list is only what can be built', () => {
  const prefs = phoneTimeframePreferences(store().storage, null, NATIVE)
  // seconds need a seconds source (timeframes.test.ts)
  expect(addCustom(prefs, '45s', { offered: NATIVE, canBuild })).toBeNull()
  expect(addCustom(prefs, '15m', { offered: NATIVE, canBuild })).toBe('15m')
  expect(prefs.custom()).toEqual([])
  expect(addCustom(prefs, '2h', { offered: NATIVE, canBuild })).toBe('2h')
  expect(addCustom(prefs, '2h', { offered: NATIVE, canBuild })).toBe('2h')
  expect(prefs.custom()).toEqual(['2h'])
  expect(customList(prefs, (c) => c !== '2h')).toEqual([])
  expect(customList(prefs, canBuild)).toEqual(['2h'])
})

test('a custom interval goes, unless it is the one on screen', () => {
  const prefs = phoneTimeframePreferences(store().storage, null, NATIVE)
  addCustom(prefs, '7m', { offered: NATIVE, canBuild })
  addCustom(prefs, '2h', { offered: NATIVE, canBuild })
  expect(removeCustom(prefs, '7m', '7m')).toBe(false)
  expect(removeCustom(prefs, '7m', '5m')).toBe(true)
  expect(removeCustom(prefs, '5m', '1m')).toBe(false)
  expect(prefs.custom()).toEqual(['2h'])
})
