// Chart sync while an app group runs (chart sync design 5, 9, 10, 12.4): the contract's ChartSync
// over the fetch, the local copy, the module cache and the projection. One way only: nothing here
// writes to the server. An open (`cold` when the group mounts, `long` after two minutes or more
// in the background, `quick` before) fetches the web's setup with the device token once the app
// is unlocked and talking; a cold or long open then resets the chart storage to the best local
// copy, behind the epoch, so the phone's temporary changes go, a chart on screen included (its
// page is keyed by the epoch and posted again). API key profiles send nothing, keep no file and
// stay at epoch 0; the one thing they may show is the offer to sign in.
//
// Size (design 15): only the four flows that wait in several steps (an open, the state read, the
// apply, prepareChart) are async functions; everything else is synchronous or a promise chain,
// because Hermes compiles each async function several times larger than the same chain.
import { CHART_SYNC_PATHS, type DeviceAvailability } from '~/core/auth/contract'
import { isOriginPath } from '~/core/auth/discovery'
import type { ServerProfile } from '~/core/config/profile'
import type { ProfileStorage } from '~/core/config/storage'
import type { AppStateName } from '~/core/credentials/lock'
import {
  type BearerSource,
  type ConditionalReply,
  createConditionalGet,
  type XhrFactory,
} from '~/core/http/conditional'
import { ApiError, isRecord } from '~/core/http/errors'
import { log } from '~/core/log/logger'
import type { ChartModuleRef, ChartSetupInit, Inst, JSONValue } from '~/dom/bridge/protocol'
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
  type ChartSyncState,
  type ChartSyncStatus,
  CUSTOM_JS_PLATFORMS,
  LONG_BACKGROUND_MS,
  MODULE_MAX_BYTES,
  OFFER_SNOOZE_MS,
  OPEN_WAIT_MS,
  type SkippedModule,
} from './contract'
import type { ChartSyncFiles } from './files'
import { CHART_STATE_VERSION, LIBRARY_MAJOR } from './libraryVersions'
import { createModuleCache } from './modules'
import {
  admitDrawing,
  type PhoneChart,
  type Projection,
  project,
  STATE_KEY,
  setupOf,
} from './project'
import { type ChartSetup, ChartSetupSchema, StateReplySchema } from './schemas'
import { type AppliedSetup, type ChartSyncRecord, createChartSyncStore, freshRecord } from './store'

const TAG = 'chartsync'

/** The server's sentence for a grant without Charts (design 3.1), shown when the app knows first. */
export const NO_SCOPE_MESSAGE =
  'This device was not allowed to read charts. Sign it out and sign it in again with Charts ticked.'
/** A state reply's largest body: 1.2 MB of drawings, a 512 KiB workspace, 64 KiB of preferences. */
const STATE_MAX_CHARS = 4 * 1024 * 1024
/** The instrument facts route's reply, as the chart route bounds it (design 12.2). */
const INSTRUMENT_MAX_CHARS = 64 * 1024
const RAIL_KEY = 'oac-widget:chart:rail'
/** The epoch whose settings a page applied (design 10.3): user content, so it outlives the record. */
const SETTINGS_MARKER = 'oac-widget:oa-mobile:settings-epoch'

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
  /** The lock's clock the user cannot set (LockDeps.monotonicNow); with `now`, the time away. */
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
  /**
   * Sign-out (design 7.4): stops, then deletes both folders and the record; `keepBeforeSync` (a
   * sign-out that keeps the user's content) leaves before-sync.json.
   */
  forget(o?: { keepBeforeSync?: boolean }): Promise<void>
  /** The group unmounts: nothing more is sent or written. */
  dispose(): void
  /** Resolves when no open is running and no apply is in progress (tests, diagnostics). */
  idle(): Promise<void>
}

type Mode = 'apikey' | 'off' | 'no_scope' | 'sync'
type Run = { kind: OpenKind; apply: boolean; ready: Promise<void>; markReady: () => void }

const OFF: ChartSyncStatus = { kind: 'off' }
/**
 * The manifest's skip reasons the sheet words itself. Any other is `other`, on purpose for the
 * server's `not_on_devices` (OpenAlgo 2.0.3.7 sends a device no custom JavaScript indicator):
 * the sheet then words the page's own reason, `custom_js_off`, "not supported on this phone yet".
 */
const SKIP_REASONS = ['too_large', 'too_many', 'outside_folder', 'contains_credential']
const NOT_FOR_A_PAGE = ['off', 'offer', 'no_scope', 'waiting', 'update_app']

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

const check = (raw: unknown): ChartSetup | null => {
  const r = ChartSetupSchema.safeParse(raw)
  return r.success ? r.data : null
}

/** Design 9: whether this build can read the copy before anything is reset. */
export function readable(doc: ChartSetup): boolean {
  const library = isRecord(doc.writer) ? doc.writer.library : undefined
  const major = typeof library === 'string' ? Number.parseInt(library, 10) : 0
  return (
    doc.format === CHART_SYNC_FORMAT &&
    doc.version === CHART_SYNC_VERSION &&
    !(major > LIBRARY_MAJOR) &&
    (doc.workspace?.panes ?? []).every(
      (p) => !(typeof p.chart.version === 'number' && p.chart.version > CHART_STATE_VERSION),
    )
  )
}

const isBan = (e: unknown): e is ApiError => e instanceof ApiError && e.kind === 'IpBanned'
/** The `message` of a 403 `insufficient_scope`, or undefined for any other answer. */
const scopeRefusal = (r: ConditionalReply): string | null | undefined => {
  const j = r.kind === 'reply' && r.status === 403 && isRecord(r.json) ? r.json : null
  if (j?.error !== 'insufficient_scope') return undefined
  return typeof j.message === 'string' ? j.message : null
}

export function createChartSyncController(d: ChartSyncDeps): ChartSyncController {
  const setTimer =
    d.setTimer ??
    ((fn: () => void, ms: number) => {
      const h = setTimeout(fn, ms)
      return () => clearTimeout(h)
    })
  const platform = d.platform
  let forgotten = false
  let disposed = false

  // Every write goes through these, so nothing lands once forget() has run.
  const files: ChartSyncFiles | null = platform && {
    ...platform.files,
    write: (root, path, text) =>
      forgotten ? Promise.resolve() : platform.files.write(root, path, text),
  }
  const store =
    files &&
    createChartSyncStore({
      storage: {
        ...d.storage,
        setJSON: (name, value) => (forgotten ? Promise.resolve() : d.storage.setJSON(name, value)),
      },
      files,
      pid: d.profile().id,
    })
  const gate = createGatedChartStorage(d.storage, () => epoch)
  const get =
    platform && d.bearer
      ? createConditionalGet({ xhr: platform.xhr, auth: d.bearer, now: d.now, setTimer })
      : null
  const customJs = (CUSTOM_JS_PLATFORMS as Record<string, boolean>)[platform?.os ?? ''] === true
  const cache =
    files &&
    store &&
    createModuleCache({ files, dir: store.modulesDir, fetchModule: (sha) => fetchModule(sha) })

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
  let answered = false
  /** An apply waits for the next chart opened with no other chart on screen (design 5.3). */
  let pendingApply = false
  let phoneSkipped: SkippedModule[] = []
  let mounted = 0
  /** The monotonic and the wall clock at the last `background`. */
  let backgroundSince: [number, number] | null = null
  let snapshot: ChartSyncState = {
    status: OFF,
    report: { drawingsLeftOnWeb: 0, skippedModules: [] },
    epoch: 0,
  }
  let snapshotText = JSON.stringify(snapshot)
  const listeners = new Set<() => void>()
  const sendWaiters = new Set<() => void>()
  const aborts = new Set<AbortController>()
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

  // --- What applies to this profile ---------------------------------------------------------

  /** The validated endpoints, still the profile's origin plus their paths (a server move). */
  function endpoints() {
    const p = d.profile()
    const cs = p.auth?.method === 'device' ? p.auth.endpoints.chartSync : null
    const ok =
      cs &&
      (['state', 'modules', 'instrument'] as const).every((k) =>
        isOriginPath(cs[k], p.restOrigin, CHART_SYNC_PATHS[k]),
      )
    return ok ? cs : null
  }

  function mode(): Mode {
    const auth = d.profile().auth
    if (auth?.method !== 'device') return 'apikey'
    const cs = endpoints()
    if (!get || !cs || goneFor === JSON.stringify(cs)) return 'off'
    return auth.scopes.includes('read:charts') ? 'sync' : 'no_scope'
  }

  /** A request may be sent: chart sync applies and no 403 stopped it. */
  const mayRequest = () => !disposed && !forgotten && mode() === 'sync' && scopeStopped === null

  /**
   * Whether the copy is the one the chart storage was last reset to: by ETag when both have one,
   * else by store and revision (a 200 with no ETag names no version: 1550ac0).
   */
  function copyIsApplied(): boolean {
    const a = record.applied
    if (!copy || !a) return false
    if (record.etag !== null && a.etag !== null) return record.etag === a.etag
    return copy.store_id === a.storeId && copy.revision === a.revision
  }

  const newerThanApplied = () => copy !== null && copy.revision > 0 && !copyIsApplied()

  function statusNow(): ChartSyncStatus {
    const m = mode()
    if (m === 'apikey') {
      const a = d.availability()
      const dismissed = d.now() - (record.offerDismissedAt ?? -OFFER_SNOOZE_MS) < OFFER_SNOOZE_MS
      return platform && a?.kind === 'on' && a.endpoints.chartSync && !dismissed
        ? { kind: 'offer' }
        : OFF
    }
    if (m === 'off') return OFF
    if (m === 'no_scope' || scopeStopped) {
      return { kind: 'no_scope', message: scopeStopped ? scopeStopped.message : NO_SCOPE_MESSAGE }
    }
    if (refusedEnvelope || (copy && !readable(copy))) return { kind: 'update_app' }
    if (pendingApply && newerThanApplied()) return { kind: 'changed' }
    if (copy?.revision === 0) return { kind: 'empty' }
    if (record.applied) return { kind: 'synced', asOf: answered ? null : record.fetchedAt }
    return { kind: 'waiting' }
  }

  function emit() {
    const next: ChartSyncState = {
      status: statusNow(),
      report: {
        drawingsLeftOnWeb: projection?.report.drawingsLeftOnWeb ?? copy?.drawings_omitted ?? 0,
        skippedModules: [
          ...(copy?.modules.skipped ?? []).map((s) => ({
            file: s.file,
            reason: (SKIP_REASONS.includes(s.reason)
              ? s.reason
              : 'other') as SkippedModule['reason'],
            ...(typeof s.credential === 'string' ? { credential: s.credential } : {}),
          })),
          ...phoneSkipped,
        ],
      },
      epoch: mode() === 'apikey' ? 0 : epoch,
    }
    const text = JSON.stringify(next)
    if (text === snapshotText) return
    snapshot = next
    snapshotText = text
    for (const fn of [...listeners]) fn()
  }

  function save(patch: Partial<ChartSyncRecord>): Promise<void> {
    record = { ...record, ...patch }
    return store ? store.save(record) : Promise.resolve()
  }

  const loaded: Promise<void> = store
    ? store
        .load(d.profile().restOrigin)
        .then((r) => {
          record = r
          epoch = r.epoch
          return mode() === 'apikey' ? null : store.readCopy()
        })
        .then((raw) => {
          copy = raw === null ? null : check(raw)
          // A record over a file that is gone or unreadable names no copy: fetch afresh.
          if (!copy) record = { ...record, etag: null }
        })
        .catch((e: unknown) => log.warn(TAG, 'the local copy could not be read', e))
        .then(emit)
    : Promise.resolve()

  // --- The fetch ----------------------------------------------------------------------------

  function request(
    route: string,
    url: string,
    o: { etag?: string | null; accept?: string; maxChars: number; signal?: AbortSignal },
  ) {
    const c = new AbortController()
    aborts.add(c)
    return (get as NonNullable<typeof get>)({ route, url, signal: c.signal, ...o }).catch(
      (e: unknown) => {
        if (isBan(e)) d.onBan(e)
        throw e
      },
    )
  }

  /** One module's text for the cache (the same 401, 403 and ban rules as the state read). */
  function fetchModule(sha: string): Promise<string | null> {
    const cs = endpoints()
    if (!cs || !mayRequest() || !d.canSend()) return Promise.resolve(null)
    const accept = 'text/javascript, text/plain'
    return request('module', cs.modules + sha, { accept, maxChars: MODULE_MAX_BYTES }).then((r) => {
      const refused = scopeRefusal(r)
      if (refused !== undefined) scopeStopped = { message: refused }
      return r.kind === 'ok' ? r.text : null
    })
  }

  /**
   * The latest manifest's modules, keeping the hashes the applied setup still lists. Custom
   * JavaScript indicators only where the switch is on: elsewhere the phone never fetches nor
   * keeps their bytes, whatever a server lists (OpenAlgo 2.0.3.7 lists none to a device).
   */
  function syncModules(): Promise<void> {
    if (!cache || !copy) return Promise.resolve()
    const m = record.applied?.setup.modules
    const indicators = <T>(list: readonly T[] | undefined): readonly T[] =>
      customJs ? (list ?? []) : []
    const keep = new Set(
      [...indicators(m?.indicators), ...(m?.openscript ?? [])].map((x) => x.sha256),
    )
    const listed = [
      ...indicators(copy.modules.indicators).map((x) => ({ ...x, kind: 'indicator' as const })),
      ...copy.modules.openscript.map((x) => ({ ...x, kind: 'openscript' as const })),
    ]
    return cache.sync(listed, keep).then((skipped) => {
      phoneSkipped = skipped
    })
  }

  /** The state read and the modules after it (design 6, 7.3). Never rejects. */
  async function fetchState(): Promise<void> {
    const cs = endpoints()
    if (!cs || !mayRequest()) return
    let result = 'failed'
    answered = false
    try {
      const r = await request(
        'state',
        `${cs.state}?v=${CHART_SYNC_VERSION}&budget=${CHART_SYNC_BUDGET}`,
        {
          etag: copy ? record.etag : null,
          maxChars: STATE_MAX_CHARS,
        },
      )
      const refused = scopeRefusal(r)
      // A page means chart sync is gone only at 200: at any other status (nginx's 429 or 503, a
      // proxy's 502) it is a failure, as discovery reads one, the status first.
      const html = r.kind === 'ok' && r.contentType.toLowerCase().includes('text/html')
      const data = r.kind === 'ok' && !html ? StateReplySchema.safeParse(parseJson(r.text)) : null
      const doc = data?.success && isRecord(data.data.data) ? data.data.data : null
      const next = doc && check(doc)
      if (refused !== undefined) {
        scopeStopped = { message: refused }
        result = 'no_scope'
      } else if (html || r.status === 404) {
        goneFor = JSON.stringify(cs)
        result = 'gone'
      } else if (
        r.kind === 'not_modified' ||
        (r.kind === 'ok' && copy && r.etag != null && r.etag === record.etag)
      ) {
        // A platform cache can turn a 304 into a 200 of its own: the same ETag is a 304. A 200 with
        // no ETag is never a 304, even when the stored copy has none either.
        result = 'not_modified'
      } else if (
        doc &&
        ((typeof doc.format === 'string' && doc.format !== CHART_SYNC_FORMAT) ||
          (typeof doc.version === 'number' && doc.version !== CHART_SYNC_VERSION))
      ) {
        // Another format or envelope version: kept out, the copy kept (only a broken server).
        result = 'update_app'
      } else if (r.kind === 'ok' && next && store) {
        const patch = {
          etag: r.etag,
          storeId: next.store_id,
          revision: next.revision,
          savedAt: next.saved_at,
        }
        // The file first, then the record (design 7.2); the copy and its ETag change together.
        await exclusive(() =>
          store.writeCopy(JSON.stringify(doc), { ...record, ...patch }).then(() => {
            record = { ...record, ...patch }
            copy = next
          }),
        )
        result = 'ok'
      } else if (r.kind === 'ok') result = 'refused'
      answered = ['ok', 'not_modified', 'update_app'].includes(result)
      // Only an answer decides it: a failed read leaves a refused envelope refused.
      if (answered) refusedEnvelope = result === 'update_app'
      await save({ lastResult: result, ...(answered ? { fetchedAt: d.now() } : {}) })
      if (result === 'ok' || result === 'not_modified') await syncModules()
    } catch {
      await save({ lastResult: result }).catch(() => {})
    }
    emit()
  }

  // --- The apply ----------------------------------------------------------------------------

  /** The phone's own rail and theme, from its stored state or its rail record (design 8.2). */
  function phoneChart(prefs: { k: string; v: string }[]): PhoneChart {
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
    if (
      !doc ||
      !readable(doc) ||
      doc.revision === 0 ||
      !store ||
      !mayRequest() ||
      refusedEnvelope
    ) {
      return emit()
    }
    const before = await readChartRecords(d.storage)
    const p = project(doc, phoneChart(before.prefs))
    // Above the marker too: a sign-out or a server move drops the record, not the chart's records,
    // and a page skips settings at an epoch no higher than the one it last applied them at.
    const marker = Number(before.prefs.find((r) => r.k === SETTINGS_MARKER)?.v)
    epoch = Math.max(record.epoch, marker >= 0 && marker < 2 ** 31 ? Math.floor(marker) : 0) + 1
    // The new epoch's messages wait for step 3; from here every message of the old one fails.
    const release = gate.hold()
    try {
      await save({ epoch })
      emit()
      // What a page admitted under the old epoch lands first.
      await gate.settled()
      if (!record.beforeSyncTaken) {
        const now = await readChartRecords(d.storage)
        if (now.drawings.length + now.prefs.length > 0) await store.writeBeforeSync(now)
        await save({ beforeSyncTaken: true })
      }
      if (forgotten) return
      await resetChartStorage(d.storage, {
        drawings: p.drawings.map(({ k, v }) => ({ k, v })),
        prefs: p.prefs,
      })
      projection = p
      await save({
        applied: {
          etag,
          storeId: doc.store_id,
          revision: doc.revision,
          at: d.now(),
          setup: p.setup,
        },
      })
      log.info(TAG, `applied revision ${doc.revision} at epoch ${epoch}`)
    } finally {
      release()
    }
    emit()
  }

  /** One apply at a time; a second waits for the first. */
  function apply(): Promise<void> {
    const mine: Promise<void> = exclusive(doApply)
      .catch((e: unknown) => log.warn(TAG, 'the apply failed', e))
      .then(() => {
        if (applying === mine) applying = null
      })
    applying = mine
    return mine
  }

  // --- The opens ----------------------------------------------------------------------------

  /** A timer as a promise, and its cancel. */
  function deadline(ms: number): { done: Promise<void>; cancel: () => void } {
    let cancel = () => {}
    const done = new Promise<void>((resolve) => {
      cancel = setTimer(resolve, ms)
    })
    return { done, cancel }
  }

  async function sync(r: Run): Promise<void> {
    await loaded
    if (mode() !== 'sync') return
    if (!disposed && !d.canSend()) await new Promise<void>((resolve) => sendWaiters.add(resolve))
    if (disposed || forgotten || mode() !== 'sync') return
    let settled = false
    const fetching = fetchState().then(() => {
      settled = true
    })
    const wait = deadline(OPEN_WAIT_MS)
    await Promise.race([fetching, wait.done])
    wait.cancel()
    // The best local copy: the new one when the fetch settled in time, else the last one. A cold
    // or long open applies with a chart on screen too: its page is keyed by the epoch, so the
    // screen posts it again over the web's setup (design 5.4), and the phone's changes go.
    const applied = r.apply
    if (applied) await apply()
    r.markReady()
    if (!settled) await fetching
    if (r.apply && !applied) await apply()
    // A late answer, or a quick return, with a revision the storage does not hold: applied at
    // once with no chart on screen, else on the next chart opened fresh (one bump per open).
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
      if (applies && !run.apply) Object.assign(run, { apply: true, kind })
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
      .then(() => {
        r.markReady()
        if (run === r) run = null
        emit()
      })
  }

  // --- What the page is told ----------------------------------------------------------------

  /**
   * The setup the chart storage holds, for a page: the applied one, or revision 0's. Wherever the
   * storage still holds an applied setup that no status lets the page use (a 403, update_app, chart
   * sync gone from the server, revision 0 after an apply), its custom ids still go, with no module,
   * no settings and no custom JavaScript (`held`): the page then leaves out each custom, OpenScript
   * or unknown study, rather than give the widget a layout it refuses whole, or run a custom `ema`
   * as the built-in one (design 11.4). Null with no chart sync, and on the phone's own chart.
   */
  function currentSetup(): { revision: number; setup: AppliedSetup; held: boolean } | null {
    if (mode() === 'apikey') return null
    const kind = statusNow().kind
    const a = record.applied
    if (kind === 'empty' && copy) {
      const zero = setupOf(copy, undefined)
      const customIds = { ...a?.setup.customIds, ...zero.customIds }
      return { revision: 0, setup: { ...zero, customIds }, held: false }
    }
    if (!a) return null
    if (!NOT_FOR_A_PAGE.includes(kind)) return { revision: a.revision, setup: a.setup, held: false }
    const none = { indicators: [], openscript: [] }
    const setup = { settings: null, customIds: { ...a.setup.customIds }, modules: none }
    return { revision: a.revision, setup, held: true }
  }

  /** The refs whose bytes the cache holds intact. */
  function verified<T extends ChartModuleRef>(refs: readonly T[]): Promise<T[]> {
    if (!cache) return Promise.resolve([])
    return Promise.all(refs.map((m) => cache.read(m.sha256))).then((texts) =>
      refs.filter((_, i) => texts[i] !== null),
    )
  }

  /** A chart opens on `inst`: its drawings, when the budget left them out (design 8.5). */
  function admit(inst: Inst): Promise<unknown> {
    if (!projection && copy && copyIsApplied()) {
      projection = project(copy, { rail: null, theme: 'dark' })
    }
    const a = projection && admitDrawing(projection, inst)
    if (!a?.write) return Promise.resolve()
    const write = a.write
    projection = a.projection
    return Promise.all(a.evict.map((k) => d.storage.del(chartStoreName(k))))
      .then(() => writeChartRecords(d.storage, { drawings: [write], prefs: [] }))
      .then(emit)
  }

  const init = (
    current: { revision: number; setup: AppliedSetup; held: boolean },
    at: number,
    modules: ChartSetupInit['modules'],
  ): ChartSetupInit => ({
    revision: current.revision,
    epoch: at,
    settings: current.setup.settings as ChartSetupInit['settings'],
    customIds: { ...current.setup.customIds },
    modules,
    customJs: customJs && !current.held,
  })

  /** A refusal of the instrument route as an ApiError (design 12.2: never a 401 to a page). */
  function factsError(r: ConditionalReply): ApiError {
    const s = r.status
    const kind: ApiError['kind'] =
      scopeRefusal(r) !== undefined
        ? 'NotPermitted'
        : s === 404
          ? 'Unsupported'
          : s === 429
            ? 'RateLimited'
            : 'Server'
    return new ApiError({ kind, status: s, endpoint: 'chartsync.instrument' })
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
        const pending = [run?.ready, applying].filter(Boolean) as Promise<void>[]
        for (const p of pending) await Promise.race([p, wait.done])
        wait.cancel()
        if (mode() === 'apikey') return null
        if (pendingApply && mounted <= 1) await apply()
        // A reset under way is waited for to its end, past the window (design 10.1): its epoch
        // is already current. The setup and its epoch are then taken together.
        await gate.held()
        const current = currentSetup()
        const at = epoch
        if (!current) return null
        if (current.revision > 0 && !current.held) await admit(inst)
        const { indicators, openscript } = current.setup.modules
        return init(current, at, {
          indicators: customJs ? await verified(indicators) : [],
          openscript: await verified(openscript),
        })
      } catch (e) {
        wait.cancel()
        log.warn(TAG, 'prepareChart answered what the storage holds', e)
        const current = currentSetup()
        return current ? init(current, epoch, { indicators: [], openscript: [] }) : null
      }
    },

    chartMounted() {
      mounted++
      let held = true
      return () => {
        if (held) mounted--
        held = false
      }
    },

    storageHandler(pageEpoch) {
      const gated = gate.handler(pageEpoch)
      return (m) => (mode() === 'sync' ? gated(m) : gate.ungated(m))
    },

    readModule: (kind, sha256) =>
      loaded.then(() => {
        const modules = mode() === 'sync' ? currentSetup()?.setup.modules : undefined
        const list =
          kind === 'indicator' ? (customJs ? modules?.indicators : []) : modules?.openscript
        return cache && list?.some((m) => m.sha256 === sha256) ? cache.read(sha256) : null
      }),

    instrumentFacts(q, signal) {
      const cs = endpoints()
      if (!cs || !mayRequest() || !d.canSend()) {
        const kind = cs && mayRequest() ? 'Network' : 'Unsupported'
        return Promise.reject(new ApiError({ kind, status: 0, endpoint: 'chartsync.instrument' }))
      }
      const query = `symbol=${encodeURIComponent(q.symbol)}&exchange=${encodeURIComponent(q.exchange)}`
      return request('instrument', `${cs.instrument}?${query}`, {
        maxChars: INSTRUMENT_MAX_CHARS,
        signal,
      }).then((r) => {
        const body = r.kind === 'ok' ? parseJson(r.text) : undefined
        if (body === undefined) throw factsError(r)
        return body as JSONValue
      })
    },

    dismissOffer: () =>
      loaded.then(() => (store ? save({ offerDismissedAt: d.now() }).then(emit) : undefined)),

    beforeSync: () => loaded.then(() => (store ? store.readBeforeSync() : null)),

    open,

    appState(next) {
      if (next === 'background') backgroundSince ??= [d.monotonicNow(), d.now()]
      if (next !== 'active' || backgroundSince === null) return
      const mono = d.monotonicNow() - backgroundSince[0]
      const wall = d.now() - backgroundSince[1]
      backgroundSince = null
      // Either clock, as the lock reads them: the monotonic one may stand still while the phone
      // sleeps, and a wall clock set while away costs at worst one extra reset (design 5.1).
      open(wall < 0 || Math.max(mono, wall) >= LONG_BACKGROUND_MS ? 'long' : 'quick')
    },

    poke() {
      if (!disposed && !d.canSend()) return
      for (const fn of [...sendWaiters]) fn()
      sendWaiters.clear()
      emit()
    },

    forget(o) {
      controller.dispose()
      forgotten = true
      return store ? store.forget(o) : Promise.resolve()
    },

    dispose() {
      disposed = true
      for (const c of aborts) c.abort()
      aborts.clear()
      controller.poke()
    },

    idle() {
      const r = runDone
      const a = applying
      return loaded
        .then(() => r)
        .then(() => a)
        .then(() => (runDone === r && applying === null ? undefined : controller.idle()))
    },
  }
  return controller
}
