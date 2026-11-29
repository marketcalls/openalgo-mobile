// What the line under the chart header says about chart sync, and what its sheet lists (chart sync
// design 12.4, task M12): one sentence per status of useChartSyncState(), the four-second hint
// after a change made here, and the studies the page left out, worded from the page's `ready`
// (shown to the trader only: nothing native decides rests on it). No provider, or a server
// without chart sync: no line at all, the chart as before.
import { useCallback, useEffect, useRef, useState } from 'react'
import { type SkippedModule, useChartSync, useChartSyncState } from '~/core/chartsync/contract'
import { istClock, istDate } from '~/core/realtime/marketHours'
import type { DroppedReason, DroppedStudy } from '~/dom/bridge/protocol'

/** How long the line says that a change made here is temporary. */
export const HINT_MS = 4_000

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** '28 Nov at 4:42 pm', in IST. */
export function fetchedWhen(ms: number): string {
  const [, m, d] = istDate(ms).split('-')
  const { hh, mm } = istClock(ms)
  const h12 = hh % 12 === 0 ? 12 : hh % 12
  return `${Number(d)} ${MONTHS[Number(m) - 1] ?? '?'} at ${h12}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'am' : 'pm'}`
}

export const SETUP_COPY = {
  synced: 'Chart setup comes from OpenAlgo web',
  syncedAsOf: (ms: number) =>
    `Chart setup comes from OpenAlgo web, as fetched on ${fetchedWhen(ms)}`,
  waiting: 'Chart setup from OpenAlgo web will appear when OpenAlgo can be reached',
  empty: 'Open the chart on OpenAlgo web once to bring its setup here',
  changed: 'Chart setup changed on OpenAlgo web. Reopen the chart to see it.',
  noScope:
    'This device was not allowed to read charts. Sign it out and sign it in again with Charts ticked.',
  updateApp: 'Update the app to use your chart setup from OpenAlgo web',
  offer: 'Sign in with a code to use your chart setup from OpenAlgo web',
  notNow: 'Not now',
  hint: 'Changes made here last until the app is opened again',
  title: 'Chart setup',
  explain:
    'Studies, drawings and chart settings come from OpenAlgo web each time the app opens. Changes made here last until the app is opened again.',
  droppedTitle: 'Not available on this phone:',
  left: (n: number) =>
    `Drawings on ${n} ${n === 1 ? 'instrument' : 'instruments'} stayed on OpenAlgo web.`,
  close: 'Close',
} as const

/** A dropped study, by the page's reason (`file` the module it came from, when known). */
const DROPPED: Record<DroppedReason, (id: string, file: string | undefined) => string> = {
  unknown_study: (id) => `${id} (needs a newer app)`,
  module_failed: (id) => `${id} (the indicator could not be loaded)`,
  module_not_loaded: (id, file) =>
    file
      ? `${id} (comes from your indicator ${file}, which this phone does not run)`
      : `${id} (comes from your own indicator, which this phone does not run)`,
  custom_js_off: (id) => `${id} (not supported on this phone yet)`,
  not_allowed: (id) => `${id} (uses something this phone does not allow)`,
  settings_mismatch: (id) => `${id} (its settings do not match this phone's version)`,
  script_newer: (id) => `${id} (needs a newer app)`,
  script_error: (id) => `${id} (could not be compiled)`,
}

/** A dropped study whose file the server (or the phone) did not deliver: that reason first. */
const SKIPPED: Record<Exclude<SkippedModule['reason'], 'other'>, (id: string) => string> = {
  contains_credential: (id) =>
    `${id} (holds one of your saved keys or tokens, so OpenAlgo did not send it)`,
  too_large: (id) => `${id} (too large to send to devices)`,
  too_many: (id) => `${id} (more indicators than OpenAlgo sends to devices)`,
  outside_folder: (id) => `${id} (not in OpenAlgo's indicator folder)`,
  not_verified: (id) => `${id} (did not arrive intact; it is fetched again next time)`,
}

/** The line: its sentence, what a tap does, and whether it carries the offer's "Not now". */
export type SetupLine = {
  text: string
  tap: 'sheet' | 'signin' | null
  offer: boolean
}

/** What the page reported at `ready`, with the setup's custom_ids it was posted (their files). */
export type PageReport = {
  dropped: readonly DroppedStudy[]
  customIds: Readonly<Record<string, string>>
}
export const NO_PAGE_REPORT: PageReport = { dropped: [], customIds: {} }

/** One row of the sheet's "Not available on this phone:" list. */
export type DroppedRow = { key: string; text: string }

export function droppedRows(page: PageReport, skipped: readonly SkippedModule[]): DroppedRow[] {
  return page.dropped.map((d, i) => {
    const file = d.file ?? page.customIds[d.id]
    const skip = file === undefined ? undefined : skipped.find((m) => m.file === file)
    const text =
      skip !== undefined && skip.reason !== 'other'
        ? SKIPPED[skip.reason](d.id)
        : DROPPED[d.reason](d.id, file)
    return { key: `${i}:${d.id}`, text }
  })
}

export function useChartSetupNote(page: PageReport): {
  /** Null: nothing is shown (no chart sync here). */
  line: SetupLine | null
  rows: DroppedRow[]
  /** The sheet's "Drawings on n instruments stayed on OpenAlgo web.", or null. */
  left: string | null
  /** A change made here, after the page was ready: the hint, for HINT_MS. */
  changed(): void
  /** The offer's "Not now". */
  dismissOffer(): void
} {
  const sync = useChartSync()
  const state = useChartSyncState()
  const [hint, setHint] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current)
    },
    [],
  )
  const changed = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current)
    setHint(true)
    timer.current = setTimeout(() => {
      timer.current = null
      setHint(false)
    }, HINT_MS)
  }, [])
  const dismissOffer = useCallback(() => {
    void sync?.dismissOffer()
  }, [sync])

  const status = state?.status ?? { kind: 'off' as const }
  const report = state?.report
  const sheet = (text: string): SetupLine => ({ text, tap: 'sheet', offer: false })
  const said = (text: string): SetupLine => ({ text, tap: null, offer: false })
  let line: SetupLine | null
  switch (status.kind) {
    case 'off':
      line = null
      break
    case 'offer':
      line = { text: SETUP_COPY.offer, tap: 'signin', offer: true }
      break
    case 'no_scope':
      line = said(status.message ?? SETUP_COPY.noScope)
      break
    case 'update_app':
      line = said(SETUP_COPY.updateApp)
      break
    case 'waiting':
      line = sheet(SETUP_COPY.waiting)
      break
    case 'empty':
      line = sheet(SETUP_COPY.empty)
      break
    case 'changed':
      line = sheet(hint ? SETUP_COPY.hint : SETUP_COPY.changed)
      break
    case 'synced':
      line = sheet(
        hint
          ? SETUP_COPY.hint
          : status.asOf === null
            ? SETUP_COPY.synced
            : SETUP_COPY.syncedAsOf(status.asOf),
      )
      break
  }
  const n = report?.drawingsLeftOnWeb ?? 0
  return {
    line,
    rows: droppedRows(page, report?.skippedModules ?? []),
    left: n > 0 ? SETUP_COPY.left(n) : null,
    changed,
    dismissOffer,
  }
}
