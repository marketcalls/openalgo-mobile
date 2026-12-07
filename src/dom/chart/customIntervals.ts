// Custom intervals on the phone (0.5.0), as on OpenAlgo web's /trading: the trader adds an interval
// the broker does not serve (7 minutes, 2 hours, 3 days), the timeframe feed builds it from the
// native ones (timeframes.ts), and it stays in the list with the favourites.
//
// The widget keeps both lists in one TimeframePreferences record, `oac-widget:chart:timeframes`,
// the record chart sync fills from the web (design 8.2). The page builds that handle itself, as
// the web's terminal does (timeframePreferences.ts), over native's store: read once before the
// widget is built and written back on each change, so the page is the record's only writer. With
// chart sync, as with a study added on the phone, an interval added here lasts until the app next
// opens and takes the web's record again.
import {
  type AsyncStorageLike,
  createTimeframePreferences,
  customTimeframeCode,
  STORAGE_PREFIX,
  type TimeframePreferences,
  type TimeframeUnit,
} from 'openalgo-charts/widget'
import { CUSTOM_INTERVAL_CODE } from '~/dom/bridge/protocol'
import { PERSIST } from './widgetOptions'

/** The widget's interval record (its TimeframePreferences' storage key, `timeframes`). */
export const TIMEFRAMES_KEY = `${STORAGE_PREFIX}${PERSIST}:timeframes`
/** The bridge's cap on a list of codes (MAX_FAVOURITES in dom/bridge/schemas.ts). */
const MAX_CODES = 128

/**
 * The widget's interval favourites and custom intervals over native's store. `saved` is the
 * record's text as read before the widget, null when there is none; `defaults` are the favourites
 * of a page with no record, the widget's own (its offered intervals).
 */
export function phoneTimeframePreferences(
  storage: AsyncStorageLike,
  saved: string | null,
  defaults: readonly string[],
): TimeframePreferences {
  let text = saved
  return createTimeframePreferences({
    key: TIMEFRAMES_KEY,
    defaults,
    storage: {
      getItem: (key) => (key === TIMEFRAMES_KEY ? text : null),
      setItem: (key, value) => {
        if (key !== TIMEFRAMES_KEY) return
        text = value
        // a refused write keeps the change for this page; the next open reads what native holds
        void storage.setItem(key, value).catch(() => {})
      },
      removeItem: (key) => {
        if (key !== TIMEFRAMES_KEY) return
        text = null
        void Promise.resolve(storage.removeItem(key)).catch(() => {})
      },
    },
  })
}

const UNITS: Readonly<Record<string, TimeframeUnit>> = {
  s: 'seconds',
  m: 'minutes',
  h: 'hours',
  D: 'days',
  W: 'weeks',
  M: 'months',
  Q: 'quarters',
  Y: 'years',
}

/** The code as the web's dialog makes it (`7m`, `D` for one day), or null for one it refuses. */
export function normalCode(code: string): string | null {
  const m = /^(\d*)([smhDWMQY])$/.exec(code)
  const unit = m === null ? undefined : UNITS[m[2] as string]
  if (m === null || unit === undefined) return null
  try {
    return customTimeframeCode(m[1] === '' ? 1 : Number(m[1]), unit)
  } catch {
    return null
  }
}

/** The custom intervals native may list: ones the data can build, in the bridge's pattern. */
export function customList(
  preferences: TimeframePreferences,
  canBuild: (code: string) => boolean,
): string[] {
  return preferences
    .custom()
    .filter((code) => CUSTOM_INTERVAL_CODE.test(code) && canBuild(code))
    .slice(0, MAX_CODES)
}

/**
 * Adds `code` as a custom interval; the code added (normalised), or null when the page refused it:
 * a count the web's dialog refuses, or an interval the data cannot build ("The current data source
 * cannot build this interval", TimeframeMenu.tsx). One the server serves is not custom: it is
 * already in the list, so it is shown, not added.
 */
export function addCustom(
  preferences: TimeframePreferences,
  code: string,
  o: { offered: readonly string[]; canBuild(code: string): boolean },
): string | null {
  const normal = normalCode(code)
  if (normal === null || !o.canBuild(normal)) return null
  if (o.offered.includes(normal) || preferences.custom().includes(normal)) return normal
  try {
    preferences.addCustom(normal)
    return normal
  } catch {
    return null
  }
}

/** Lets a custom interval go, unless it is the one on screen. Whether it went. */
export function removeCustom(
  preferences: TimeframePreferences,
  code: string,
  current: string,
): boolean {
  if (code === current || !preferences.custom().includes(code)) return false
  try {
    preferences.removeCustom(code)
    return true
  } catch {
    return false
  }
}
