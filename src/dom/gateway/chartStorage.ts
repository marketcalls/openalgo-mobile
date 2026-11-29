// The chart's storage (design 7.9.5): drawings per profile and instrument, everything else the
// widget keeps (its state, layout, template choices) as preferences. Both are USER_CONTENT, so
// they survive "clear data" when asked to and travel in the backup.
import type { ProfileStorage } from '~/core/config/storage'
import type { DomReply, DomStorageMsg } from '~/dom/bridge/protocol'
import {
  createDomStorageHandler,
  type DomStoreRecord,
  readDomRecords,
  removeDomRecords,
  writeDomRecords,
} from './domStorage'

const DRAWINGS = 'chartDrawings:'
const PREFS = 'chartPrefs:'
export const CHART_AREAS = [DRAWINGS, PREFS] as const

/** `oac-widget:<namespace>:drawings:EX:SYM` (openalgo-charts DRAWINGS_KEY_PREFIX), namespace optional. */
const DRAWING_KEY = /^oac-widget:(?:[^:]+:)?drawings:(.+)$/

/** The stored name for a widget key: drawings by instrument, anything else a preference. */
export function chartStoreName(key: string): string {
  const m = DRAWING_KEY.exec(key)
  return m?.[1] !== undefined ? DRAWINGS + m[1] : PREFS + key
}

/** Only the widget's own keys are kept; a key outside its prefix is refused. */
const nameOf = (key: string): string | null =>
  key.startsWith('oac-widget:') ? chartStoreName(key) : null

export function createChartStorageHandler(
  storage: ProfileStorage,
): (m: DomStorageMsg) => Promise<DomReply> {
  return createDomStorageHandler({ storage, areas: CHART_AREAS, nameOf })
}

export async function readChartRecords(
  storage: ProfileStorage,
): Promise<{ drawings: DomStoreRecord[]; prefs: DomStoreRecord[] }> {
  return {
    drawings: await readDomRecords(storage, DRAWINGS),
    prefs: await readDomRecords(storage, PREFS),
  }
}

/** True when `writeChartRecords` would store a record with this key in this section. */
export function chartRecordStorable(section: 'drawings' | 'prefs', key: string): boolean {
  return nameOf(key)?.startsWith(section === 'drawings' ? DRAWINGS : PREFS) ?? false
}

/** Restores records: same key replaced, the rest kept. A record in the wrong section is skipped. */
export async function writeChartRecords(
  storage: ProfileStorage,
  r: { drawings: DomStoreRecord[]; prefs: DomStoreRecord[] },
): Promise<number> {
  const into = (area: string) => (key: string) => {
    const name = nameOf(key)
    return name?.startsWith(area) ? name : null
  }
  return (
    (await writeDomRecords(storage, r.drawings, into(DRAWINGS))) +
    (await writeDomRecords(storage, r.prefs, into(PREFS)))
  )
}

/** The widget preferences a chart sync reset replaces (design 10.1): its state and favourites. */
const RESET_PREFS = ['oac-widget:chart:state', 'oac-widget:chart:timeframes'] as const
const STALE: DomReply = { status: 403, body: null }

export type GatedChartStorage = {
  /**
   * The storage handler of a page posted under `pageEpoch` (chart sync design 10.2): every
   * message is refused (403, nothing read or stored) once the epoch has moved past it.
   */
  handler(pageEpoch: number): (m: DomStorageMsg) => Promise<DomReply>
  /** The same handler with no epoch: a profile without chart sync (today's behaviour). */
  ungated: (m: DomStorageMsg) => Promise<DomReply>
  /** Resolves when every message admitted so far has been carried out. */
  settled(): Promise<void>
}

/**
 * Today's handler (one per profile, so its per-name write queues stay shared), behind the chart
 * sync epoch: a reset bumps `epoch()` first, waits for `settled()`, and only then changes the
 * records, so the write-behind of a page being replaced can never land on the new setup.
 */
export function createGatedChartStorage(
  storage: ProfileStorage,
  epoch: () => number,
): GatedChartStorage {
  const base = createChartStorageHandler(storage)
  let inFlight = 0
  const idle: (() => void)[] = []
  const done = () => {
    inFlight--
    if (inFlight === 0) for (const fn of idle.splice(0)) fn()
  }
  return {
    ungated: base,
    handler: (pageEpoch) => (m) => {
      if (pageEpoch !== epoch()) return Promise.resolve(STALE)
      inFlight++
      const run = base(m)
      run.then(done, done)
      return run
    },
    settled: () =>
      inFlight === 0 ? Promise.resolve() : new Promise<void>((resolve) => idle.push(resolve)),
  }
}

/**
 * Chart sync's reset (design 10.1, steps 1 and 2): every drawings record and the state and
 * timeframes preferences go, then the projected records are written. The phone's own keymap,
 * rail, templates and the page's settings marker stay. The count written.
 */
export function resetChartStorage(
  storage: ProfileStorage,
  projected: { drawings: DomStoreRecord[]; prefs: DomStoreRecord[] },
): Promise<number> {
  return removeDomRecords(storage, DRAWINGS)
    .then(() => Promise.all(RESET_PREFS.map((key) => storage.del(PREFS + key))))
    .then(() => writeChartRecords(storage, projected))
}
