// Chart sync while an app group runs (chart sync design 5, 9, 10, 12.4): the contract's ChartSync
// over the fetch, the local copy, the module cache and the projection. One way only: nothing here
// writes to the server. An open (`cold` when the group mounts, `long` after two minutes or more
// in the background, `quick` before) fetches the web's setup with the device token once the app
// is unlocked and talking; a cold or long open then resets the chart storage to the best local
// copy, behind the epoch, so the phone's temporary changes go. API key profiles send nothing,
// keep no file and stay at epoch 0; the one thing they may show is the offer to sign in.
import { CHART_SYNC_PATHS, type DeviceAvailability } from '~/core/auth/contract'
import { isOriginPath } from '~/core/auth/discovery'
import type { ServerProfile } from '~/core/config/profile'
import type { ProfileStorage } from '~/core/config/storage'
import type { AppStateName } from '~/core/credentials/lock'
import {
  type BearerSource,
  type ConditionalGet,
  createConditionalGet,
  type XhrFactory,
} from '~/core/http/conditional'
import { ApiError, isRecord } from '~/core/http/errors'
import { log } from '~/core/log/logger'
import type {
  ChartModuleRef,
  ChartScriptRef,
  ChartSetupInit,
  Inst,
  JSONValue,
} from '~/dom/bridge/protocol'
import {
  chartStoreName,
  createGatedChartStorage,
  readChartRecords,
  resetChartStorage,
  writeChartRecords,
} from '~/dom/gateway/chartStorage'
import {
  CHART_SYNC_BUDGET,
  CHART_SYNC_FORMAT,
  CHART_SYNC_VERSION,
  type ChartSync,
  type ChartSyncReport,
  type ChartSyncState,
  type ChartSyncStatus,
  CUSTOM_JS_PLATFORMS,
  LONG_BACKGROUND_MS,
  MODULE_MAX_BYTES,
  type ModuleKind,
  OFFER_SNOOZE_MS,
  OPEN_WAIT_MS,
  type SkippedModule,
} from './contract'
import type { ChartSyncFiles } from './files'
import { CHART_STATE_VERSION, LIBRARY_MAJOR } from './libraryVersions'
import { createModuleCache, type ModuleListing } from './modules'
import { admitDrawing, type PhoneChart, type Projection, project, STATE_KEY } from './project'
import { type ChartSetup, ChartSetupSchema, StateReplySchema } from './schemas'
import { type AppliedSetup, type ChartSyncRecord, createChartSyncStore, freshRecord } from './store'

const TAG = 'chartsync'

/** The server's sentence for a grant without Charts (design 3.1), shown when the app knows first. */
export const NO_SCOPE_MESSAGE =
  'This device was not allowed to read charts. Sign it out and sign it in again with Charts ticked.'
/** A state reply's largest body: 1.2 MB of drawings, a 512 KiB workspace, 64 KiB of preferences. */
export const STATE_MAX_CHARS = 4 * 1024 * 1024
/** The instrument facts route's reply, as the chart route bounds it (design 12.2). */
export const INSTRUMENT_MAX_CHARS = 64 * 1024
const RAIL_KEY = 'oac-widget:chart:rail'

export type OpenKind = 'cold' | 'long' | 'quick'

export type ChartSyncDeps = {
  /** The profile now: its origin, its sign-in method, scopes and endpoints. */
  profile: () => ServerProfile
  /** The last discovery reading for this profile (an API key profile's offer). */
  availability: () => DeviceAvailability | null
  storage: ProfileStorage
  /** The phone's files, XMLHttpRequest and OS; null where the build has none (chart sync off). */
  platform: { files: ChartSyncFiles; xhr: XhrFactory; os: string } | null
  /** The device session's token (design 4.3); null on an API key profile. */
  bearer: BearerSource | null
  /** Unlocked and talking (design 4.3): a request may go out now. `poke()` when it may change. */
  canSend: () => boolean
  /** A ban: the services guard stops all traffic (P1 7.5). */
  onBan: (e: ApiError) => void
  now: () => number
  /** The lock's clock the user cannot set (LockDeps.monotonicNow), for the time in background. */
  monotonicNow: () => number
  setTimer?: (fn: () => void, ms: number) => () => void
}

/** The contract, plus what the services container drives it with. */
export type ChartSyncController = ChartSync & {
  /** An open (design 5.1): a cold start, or a return to the foreground (appState). */
  open(kind: OpenKind): void
  /** Each AppState change: `background` to `active` is an open, `long` or `quick`. */
  appState(next: AppStateName): void
  /** `canSend()` may have turned true: an unlock, a ban lifted, a sign-in working again. */
  poke(): void
  /** Sign-out (design 7.4): stops, then deletes both folders and the record. */
  forget(): Promise<void>
  /** The group unmounts: nothing more is sent or written. */
  dispose(): void
  /** Resolves when no open is running and no apply is in progress (tests, diagnostics). */
  idle(): Promise<void>
}

type Mode = 'apikey' | 'off' | 'no_scope' | 'sync'

const OFF: ChartSyncStatus = { kind: 'off' }
const NO_REPORT: ChartSyncReport = { drawingsLeftOnWeb: 0, skippedModules: [] }
const SKIP_REASONS = new Set(['too_large', 'too_many', 'outside_folder', 'contains_credential'])
const NOT_FOR_A_PAGE = new Set(['off', 'offer', 'no_scope', 'waiting', 'update_app'])

const defaultTimer = (fn: () => void, ms: number) => {
  const h = setTimeout(fn, ms)
  return () => clearTimeout(h)
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** Design 9: whether this build can read the copy before anything is reset. */
export function readable(doc: ChartSetup): boolean {
  if (doc.format !== CHART_SYNC_FORMAT || doc.version !== CHART_SYNC_VERSION) return false
  for (const pane of doc.workspace?.panes ?? []) {
    const v = pane.chart.version
    if (typeof v === 'number' && v > CHART_STATE_VERSION) return false
  }
  const library = isRecord(doc.writer) ? doc.writer.library : undefined
  if (typeof library === 'string') {
    const major = Number.parseInt(library.split('.')[0] ?? '', 10)
    if (Number.isFinite(major) && major > LIBRARY_MAJOR) return false
  }
  return true
}

const skippedOf = (doc: ChartSetup | null): SkippedModule[] =>
  (doc?.modules.skipped ?? []).map((s) => ({
    file: s.file,
    reason: SKIP_REASONS.has(s.reason) ? (s.reason as SkippedModule['reason']) : 'other',
    ...(typeof s.credential === 'string' ? { credential: s.credential } : {}),
  }))

const listingsOf = (doc: ChartSetup): ModuleListing[] => [
  ...doc.modules.indicators.map((m) => ({
    kind: 'indicator' as const,
    file: m.file,
    sha256: m.sha256,
    bytes: m.bytes,
  })),
  ...doc.modules.openscript.map((m) => ({
    kind: 'openscript' as const,
    file: m.file,
    sha256: m.sha256,
    bytes: m.bytes,
  })),
]

const isBan = (e: unknown): e is ApiError => e instanceof ApiError && e.kind === 'IpBanned'

export function createChartSyncController(d: ChartSyncDeps): ChartSyncController {
  const setTimer = d.setTimer ?? defaultTimer
  const platform = d.platform
  const pid = d.profile().id
  let forgotten = false
  let disposed = false

  // Every write goes through here, so nothing lands once forget() has run.
  const files: ChartSyncFiles | null = platform && {
    ...platform.files,
    write: async (root, path, text) => {
      if (!forgotten) await platform.files.write(root, path, text)
    },
  }
  const storage: ProfileStorage = {
    ...d.storage,
    setJSON: async (name, value) => {
      if (!forgotten) await d.storage.setJSON(name, value)
    },
  }
  const store = files && createChartSyncStore({ storage, files, pid })
  const gate = createGatedChartStorage(d.storage, () => epoch)
  const get: ConditionalGet | null =
    platform && d.bearer
      ? createConditionalGet({ xhr: platform.xhr, auth: d.bearer, now: d.now, setTimer })
      : null
  const customJs = platform
    ? (CUSTOM_JS_PLATFORMS as Record<string, boolean>)[platform.os] === true
    : false

  let record: ChartSyncRecord = freshRecord(d.profile().restOrigin)
  /** The copy in state.json, checked; null while there is none this build can use. */
  let copy: ChartSetup | null = null
  let epoch = 0
  /** The projection the chart storage holds, when it was made this run. */
  let projection: Projection | null = null
  /** A 403 `insufficient_scope` this run: no more requests until the next cold start. */
  let scopeStopped: { message: string | null } | null = null
  /** A 404 or a page: chart sync is gone from this server, for these endpoints. */
  let goneFor: string | null = null
  /** A 200 whose envelope this build does not read (only a broken server sends one). */
  let refusedEnvelope = false
  /** Whether the last state read this run got an answer (a 200 or a 304). */
  let answered: boolean | null = null
  /** An apply waits for the next chart opened with no other chart on screen (design 5.3). */
  let pendingApply = false
  let phoneSkipped: SkippedModule[] = []
  let mounted = 0
  let backgroundSince: number | null = null
  let snapshot: ChartSyncState = { status: OFF, report: NO_REPORT, epoch: 0 }
  const listeners = new Set<() => void>()
  const sendWaiters = new Set<() => void>()
  const aborts = new Set<AbortController>()

  type Run = { kind: OpenKind; apply: boolean; ready: Promise<void>; markReady: () => void }
  let run: Run | null = null
  let runDone: Promise<void> = Promise.resolve()
  let applying: Promise<void> | null = null
  /** A fetch's commit (the new copy) and an apply never interleave. */
  let exclusiveTail: Promise<unknown> = Promise.resolve()
  function exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const next = exclusiveTail.then(fn, fn)
    exclusiveTail = next.catch(() => {})
    return next
  }

  const cache =
    files &&
    store &&
    createModuleCache({ files, dir: store.modulesDir, fetchModule: (sha) => fetchModule(sha) })

  // --- What applies to this profile ---------------------------------------------------------

  function endpoints() {
    const p = d.profile()
    const cs = p.auth?.method === 'device' ? p.auth.endpoints.chartSync : null
    if (!cs) return null
    const origin = p.restOrigin
    // Discovery checked them; a server move must not leave them pointing at the old origin.
    return isOriginPath(cs.state, origin, CHART_SYNC_PATHS.state) &&
      isOriginPath(cs.modules, origin, CHART_SYNC_PATHS.modules) &&
      isOriginPath(cs.instrument, origin, CHART_SYNC_PATHS.instrument)
      ? cs
      : null
  }

  function mode(): Mode {
    const p = d.profile()
    if (p.auth?.method !== 'device') return 'apikey'
    const cs = endpoints()
    if (!platform || !d.bearer || !cs) return 'off'
    if (!p.auth.scopes.includes('read:charts')) return 'no_scope'
    if (goneFor === JSON.stringify(cs)) return 'off'
    return 'sync'
  }

  /** A request may be sent: chart sync applies and neither a 403 nor the lock stops it. */
  const mayRequest = () => !disposed && !forgotten && mode() === 'sync' && scopeStopped === null
  /** The web's setup may replace the phone's: not while a 403 or a refused envelope stands. */
  const mayApply = () => mayRequest() && !refusedEnvelope

  const newerThanApplied = () =>
    copy !== null && copy.revision > 0 && record.etag !== (record.applied?.etag ?? null)

  function statusNow(): ChartSyncStatus {
    const m = mode()
    if (m === 'apikey') {
      const a = d.availability()
      const offered = a?.kind === 'on' && !!a.endpoints.chartSync
      const dismissed =
        record.offerDismissedAt !== null && d.now() - record.offerDismissedAt < OFFER_SNOOZE_MS
      return platform && offered && !dismissed ? { kind: 'offer' } : OFF
    }
    if (m === 'off') return OFF
    if (m === 'no_scope') return { kind: 'no_scope', message: NO_SCOPE_MESSAGE }
    if (scopeStopped) return { kind: 'no_scope', message: scopeStopped.message }
    if (refusedEnvelope || (copy !== null && !readable(copy))) return { kind: 'update_app' }
    if (pendingApply && newerThanApplied()) return { kind: 'changed' }
    if (copy !== null && copy.revision === 0) return { kind: 'empty' }
    if (record.applied) return { kind: 'synced', asOf: answered ? null : record.fetchedAt }
    return { kind: 'waiting' }
  }

  function reportNow(): ChartSyncReport {
    const left = projection?.report.drawingsLeftOnWeb ?? copy?.drawings_omitted ?? 0
    return { drawingsLeftOnWeb: left, skippedModules: [...skippedOf(copy), ...phoneSkipped] }
  }

  function emit() {
    const next: ChartSyncState = {
      status: statusNow(),
      report: reportNow(),
      epoch: mode() === 'apikey' ? 0 : epoch,
    }
    if (JSON.stringify(next) === JSON.stringify(snapshot)) return
    snapshot = next
    for (const fn of [...listeners]) fn()
  }

  // --- Loading ------------------------------------------------------------------------------

  async function check(raw: unknown): Promise<ChartSetup | null> {
    const r = ChartSetupSchema.safeParse(raw)
    return r.success ? r.data : null
  }

  const loaded: Promise<void> = (async () => {
    if (!store) return
    try {
      record = await store.load(d.profile().restOrigin)
      epoch = record.epoch
      if (mode() !== 'apikey') {
        copy = await check(await store.readCopy())
        // A record over a file that is gone or unreadable names no copy: fetch afresh.
        if (copy === null && record.etag !== null) record = { ...record, etag: null }
      }
    } catch (e) {
      log.warn(TAG, 'the local copy could not be read', e)
    }
    emit()
  })()

  // --- The fetch ----------------------------------------------------------------------------

  function tracked(): AbortSignal {
    const c = new AbortController()
    aborts.add(c)
    return c.signal
  }

  async function save(patch: Partial<ChartSyncRecord>): Promise<void> {
    record = { ...record, ...patch }
    await store?.save(record)
  }

  /** One module's text for the cache (the same 401, 403 and ban rules as the state read). */
  async function fetchModule(sha: string): Promise<string | null> {
    const cs = endpoints()
    if (!get || !cs || !mayRequest() || !d.canSend()) return null
    try {
      const r = await get({
        route: 'module',
        url: cs.modules + sha,
        accept: 'text/javascript, text/plain',
        maxChars: MODULE_MAX_BYTES,
        signal: tracked(),
      })
      if (r.kind === 'ok') return r.text
      if (r.kind === 'reply' && r.status === 403 && isRecord(r.json)) {
        if (r.json.error === 'insufficient_scope') {
          scopeStopped = { message: typeof r.json.message === 'string' ? r.json.message : null }
        }
      }
      return null
    } catch (e) {
      if (isBan(e)) d.onBan(e)
      return null
    }
  }

  async function syncModules(): Promise<void> {
    if (!cache || !copy) return
    const keep = new Set(
      [
        ...(record.applied?.setup.modules.indicators ?? []),
        ...(record.applied?.setup.modules.openscript ?? []),
      ].map((m) => m.sha256),
    )
    phoneSkipped = await cache.sync(listingsOf(copy), keep)
  }

  /** The state read and the modules after it (design 6, 7.3). Never rejects. */
  async function fetchState(): Promise<void> {
    const cs = endpoints()
    if (!get || !cs || !mayRequest()) return
    const url = `${cs.state}?v=${CHART_SYNC_VERSION}&budget=${CHART_SYNC_BUDGET}`
    try {
      const r = await get({
        route: 'state',
        url,
        etag: copy ? record.etag : null,
        maxChars: STATE_MAX_CHARS,
        signal: tracked(),
      })
      if (r.kind === 'not_modified' || (r.kind === 'ok' && copy && r.etag === record.etag)) {
        // A platform cache can turn a 304 into a 200 of its own: the same ETag is a 304.
        answered = true
        refusedEnvelope = false
        await save({ fetchedAt: d.now(), lastResult: 'not_modified' })
        await syncModules()
        return
      }
      if (r.kind === 'reply') {
        const json = isRecord(r.json) ? r.json : null
        if (r.status === 403 && json?.error === 'insufficient_scope') {
          scopeStopped = { message: typeof json.message === 'string' ? json.message : null }
          await save({ lastResult: 'no_scope' })
        } else if (r.status === 404 || r.contentType.toLowerCase().includes('text/html')) {
          goneFor = JSON.stringify(cs)
          await save({ lastResult: 'gone' })
        } else {
          answered = false
          await save({ lastResult: `failed ${r.status}` })
        }
        return
      }
      if (r.contentType.toLowerCase().includes('text/html')) {
        goneFor = JSON.stringify(cs)
        await save({ lastResult: 'gone' })
        return
      }
      const body = StateReplySchema.safeParse(parseJson(r.text))
      const data = body.success && isRecord(body.data.data) ? body.data.data : null
      // Another format or envelope version is a document this build cannot read (update_app); a
      // body without them is a shape refused, as any other (a failure, the copy kept).
      const otherFormat = typeof data?.format === 'string' && data.format !== CHART_SYNC_FORMAT
      const otherVersion = typeof data?.version === 'number' && data.version !== CHART_SYNC_VERSION
      if (otherFormat || otherVersion) {
        answered = true
        refusedEnvelope = true
        await save({ fetchedAt: d.now(), lastResult: 'update_app' })
        return
      }
      const doc = data && (await check(data))
      if (!doc || !store) {
        answered = false
        await save({ lastResult: 'refused' })
        return
      }
      answered = true
      refusedEnvelope = false
      const patch: Partial<ChartSyncRecord> = {
        etag: r.etag,
        storeId: doc.store_id,
        revision: doc.revision,
        savedAt: doc.saved_at,
        fetchedAt: d.now(),
        lastResult: 'ok',
      }
      // The file first, then the record (design 7.2); the copy and its ETag change together.
      await exclusive(async () => {
        await store.writeCopy(JSON.stringify(data), { ...record, ...patch })
        record = { ...record, ...patch }
        copy = doc
      })
      await syncModules()
    } catch (e) {
      if (isBan(e)) d.onBan(e)
      answered = false
      await save({ lastResult: 'failed' }).catch(() => {})
    } finally {
      emit()
    }
  }

  // --- The apply ----------------------------------------------------------------------------

  /** The phone's own rail and theme, from its stored state or its rail record (design 8.2). */
  async function phoneChart(prefs: { k: string; v: string }[]): Promise<PhoneChart> {
    const parsed = (k: string) => {
      const v = parseJson(prefs.find((r) => r.k === k)?.v ?? '')
      return isRecord(v) ? v : null
    }
    const state = parsed(STATE_KEY)
    const rail = isRecord(state?.rail) ? state.rail : parsed(RAIL_KEY)
    return { rail, theme: state?.theme === 'light' ? 'light' : 'dark' }
  }

  /** Design 9 and 10: the version check, the epoch first, before-sync.json once, the reset. */
  async function doApply(): Promise<void> {
    pendingApply = false
    const doc = copy
    const etag = record.etag
    if (!doc || !readable(doc) || doc.revision === 0 || !store || !mayApply()) {
      emit()
      return
    }
    const existing = await readChartRecords(d.storage)
    const p = project(doc, await phoneChart(existing.prefs))
    epoch = record.epoch + 1
    await save({ epoch })
    emit()
    // What a page admitted under the old epoch lands first; from here every message of it fails.
    await gate.settled()
    if (!record.beforeSyncTaken) {
      const before = await readChartRecords(d.storage)
      if (before.drawings.length > 0 || before.prefs.length > 0) await store.writeBeforeSync(before)
      await save({ beforeSyncTaken: true })
    }
    if (forgotten) return
    await resetChartStorage(d.storage, {
      drawings: p.drawings.map(({ k, v }) => ({ k, v })),
      prefs: p.prefs,
    })
    projection = p
    await save({ applied: { etag, revision: doc.revision, at: d.now(), setup: p.setup } })
    log.info(TAG, `applied revision ${doc.revision} at epoch ${epoch}`)
    emit()
  }

  /** One apply at a time; a second waits for the first. */
  function apply(): Promise<void> {
    const next = exclusive(doApply).catch((e: unknown) => {
      log.warn(TAG, 'the apply failed', e)
    })
    const mine = next.finally(() => {
      if (applying === mine) applying = null
    })
    applying = mine
    return mine
  }

  /** A cold open applies; a long one only with no chart on screen, or it waits (design 5.4). */
  async function applyFor(kind: OpenKind): Promise<void> {
    if (kind === 'cold' || mounted === 0) await apply()
    else {
      pendingApply = true
      emit()
    }
  }

  // --- The opens ----------------------------------------------------------------------------

  function untilCanSend(): Promise<void> {
    if (disposed || d.canSend()) return Promise.resolve()
    return new Promise((resolve) => sendWaiters.add(resolve))
  }

  /** A timer as a promise, and its cancel. */
  function deadline(ms: number): { done: Promise<void>; cancel: () => void } {
    let cancel = () => {}
    const done = new Promise<void>((resolve) => {
      cancel = setTimer(resolve, ms)
    })
    return { done, cancel }
  }

  /** True when `p` settled within `ms`. */
  function within(p: Promise<unknown>, ms: number): Promise<boolean> {
    return new Promise((resolve) => {
      const cancel = setTimer(() => resolve(false), ms)
      void p.then(
        () => {
          cancel()
          resolve(true)
        },
        () => {
          cancel()
          resolve(true)
        },
      )
    })
  }

  async function sync(r: Run): Promise<void> {
    await loaded
    if (mode() !== 'sync' || !store) return
    await untilCanSend()
    if (disposed || forgotten || mode() !== 'sync') return
    const fetching = fetchState()
    const inTime = await within(fetching, OPEN_WAIT_MS)
    let applied = false
    if (r.apply) {
      // The best local copy: the new one when the fetch settled in time, else the last one.
      await applyFor(r.kind)
      applied = true
    }
    r.markReady()
    if (!inTime) await fetching
    if (r.apply && !applied) await applyFor(r.kind)
    // A late answer, or a quick return, with a revision the storage does not hold.
    if (newerThanApplied() && !disposed) {
      if (r.apply && mounted === 0) await apply()
      else pendingApply = true
    }
    emit()
  }

  function open(kind: OpenKind): void {
    if (disposed || forgotten) return
    const applies = kind !== 'quick'
    if (run) {
      // At most one sync at a time: this open joins the running one (design 5.1).
      if (applies && !run.apply) {
        run.apply = true
        run.kind = kind
      }
      return
    }
    let markReady = () => {}
    const ready = new Promise<void>((resolve) => {
      markReady = resolve
    })
    const r: Run = { kind, apply: applies, ready, markReady }
    run = r
    runDone = sync(r)
      .catch((e: unknown) => log.warn(TAG, `the ${kind} open failed`, e))
      .finally(() => {
        r.markReady()
        if (run === r) run = null
        emit()
      })
  }

  // --- What the page is told ----------------------------------------------------------------

  /** The setup the chart storage holds: the applied one, or revision 0's (nothing applied). */
  function currentSetup(): { revision: number; setup: AppliedSetup } | null {
    const s = statusNow()
    if (s.kind === 'empty' && copy) {
      const p = project(copy, { rail: null, theme: 'dark' })
      return { revision: 0, setup: { ...p.setup, settings: null } }
    }
    if (NOT_FOR_A_PAGE.has(s.kind) || !record.applied) return null
    return { revision: record.applied.revision, setup: record.applied.setup }
  }

  async function verified<T extends ChartModuleRef>(refs: readonly T[]): Promise<T[]> {
    if (!cache) return []
    const out: T[] = []
    for (const m of refs) if ((await cache.read(m.sha256)) !== null) out.push(m)
    return out
  }

  /** The projection of the applied copy, for a chart opening on an instrument it left out. */
  function appliedProjection(): Projection | null {
    if (projection) return projection
    if (copy && record.applied && record.etag === record.applied.etag) {
      projection = project(copy, { rail: null, theme: 'dark' })
      return projection
    }
    return null
  }

  async function admit(inst: Inst): Promise<void> {
    const p = appliedProjection()
    if (!p) return
    const a = admitDrawing(p, inst)
    if (!a.write) return
    for (const k of a.evict) await d.storage.del(chartStoreName(k))
    await writeChartRecords(d.storage, { drawings: [a.write], prefs: [] })
    projection = a.projection
    emit()
  }

  const controller: ChartSyncController = {
    getState: () => snapshot,
    subscribe(fn) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },

    async prepareChart(inst) {
      const wait = deadline(OPEN_WAIT_MS)
      try {
        await Promise.race([loaded, wait.done])
        const r = run
        if (r) await Promise.race([r.ready, wait.done])
        if (applying) await Promise.race([applying, wait.done])
        wait.cancel()
        if (mode() !== 'sync') return null
        if (pendingApply && mounted <= 1) await apply()
        const current = currentSetup()
        if (!current) return null
        if (current.revision > 0) await admit(inst)
        const { setup } = current
        const init: ChartSetupInit = {
          revision: current.revision,
          epoch,
          settings: setup.settings as ChartSetupInit['settings'],
          customIds: { ...setup.customIds },
          modules: {
            indicators: customJs ? await verified(setup.modules.indicators) : [],
            openscript: await verified<ChartScriptRef>(setup.modules.openscript),
          },
          customJs,
        }
        return init
      } catch (e) {
        wait.cancel()
        log.warn(TAG, 'prepareChart answered what the storage holds', e)
        const current = currentSetup()
        return current
          ? {
              revision: current.revision,
              epoch,
              settings: current.setup.settings as ChartSetupInit['settings'],
              customIds: { ...current.setup.customIds },
              modules: { indicators: [], openscript: [] },
              customJs,
            }
          : null
      }
    },

    chartMounted() {
      mounted++
      let held = true
      return () => {
        if (!held) return
        held = false
        mounted--
      }
    },

    storageHandler(pageEpoch) {
      const gated = gate.handler(pageEpoch)
      return (m) => (mode() === 'sync' ? gated(m) : gate.ungated(m))
    },

    async readModule(kind: ModuleKind, sha256: string) {
      await loaded
      if (!cache || mode() !== 'sync') return null
      if (kind === 'indicator' && !customJs) return null
      const setup = currentSetup()?.setup
      const list = kind === 'indicator' ? setup?.modules.indicators : setup?.modules.openscript
      if (!list?.some((m) => m.sha256 === sha256)) return null
      return cache.read(sha256)
    },

    async instrumentFacts(q, signal) {
      const endpoint = 'chartsync.instrument'
      const cs = endpoints()
      if (!get || !cs || !mayRequest()) {
        throw new ApiError({ kind: 'Unsupported', status: 0, endpoint })
      }
      if (!d.canSend()) throw new ApiError({ kind: 'Network', status: 0, endpoint })
      const query = `symbol=${encodeURIComponent(q.symbol)}&exchange=${encodeURIComponent(q.exchange)}`
      let r: Awaited<ReturnType<ConditionalGet>>
      try {
        r = await get({
          route: 'instrument',
          url: `${cs.instrument}?${query}`,
          maxChars: INSTRUMENT_MAX_CHARS,
          signal,
        })
      } catch (e) {
        if (isBan(e)) d.onBan(e)
        throw e
      }
      if (r.kind === 'ok') {
        const body = parseJson(r.text)
        if (body === undefined) throw new ApiError({ kind: 'Server', status: 200, endpoint })
        return body as JSONValue
      }
      const status = r.status
      const json = r.kind === 'reply' && isRecord(r.json) ? r.json : null
      const serverMessage = typeof json?.message === 'string' ? json.message : undefined
      const kind: ApiError['kind'] =
        status === 403 && json?.error === 'insufficient_scope'
          ? 'NotPermitted'
          : status === 404 || (r.kind === 'reply' && r.contentType.includes('text/html'))
            ? 'Unsupported'
            : status === 429
              ? 'RateLimited'
              : status >= 400 && status < 500
                ? 'Validation'
                : 'Server'
      throw new ApiError({ kind, status, endpoint, serverMessage })
    },

    async dismissOffer() {
      await loaded
      if (!store) return
      await save({ offerDismissedAt: d.now() })
      emit()
    },

    async beforeSync() {
      await loaded
      return store ? store.readBeforeSync() : null
    },

    open,

    appState(next) {
      if (next === 'background') {
        backgroundSince ??= d.monotonicNow()
        return
      }
      if (next !== 'active' || backgroundSince === null) return
      const away = d.monotonicNow() - backgroundSince
      backgroundSince = null
      open(away >= LONG_BACKGROUND_MS ? 'long' : 'quick')
    },

    poke() {
      if (!d.canSend() && !disposed) return
      for (const fn of [...sendWaiters]) fn()
      sendWaiters.clear()
      emit()
    },

    async forget() {
      controller.dispose()
      forgotten = true
      await store?.forget()
    },

    dispose() {
      disposed = true
      for (const c of aborts) c.abort()
      aborts.clear()
      for (const fn of [...sendWaiters]) fn()
      sendWaiters.clear()
    },

    async idle() {
      await loaded
      for (;;) {
        const r = runDone
        const a = applying
        await r
        if (a) await a
        if (runDone === r && applying === null) return
      }
    },
  }
  return controller
}
