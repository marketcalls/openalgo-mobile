// The web's chart setup on the chart page (chart sync design 10.3, 11.4): what the page checks
// before the widget sees the state native's reset wrote, so a study this phone cannot run never
// costs the trader the whole layout. The widget refuses a layout over one unknown study, or one
// whose inputs its descriptor refuses, then toasts and stops saving over it
// (openalgo-charts widget-persist.ts applySavedLayout). So, when `chart.init` carries a setup:
//
// 1. the journal: an epoch other than the one the page last saw removes the widget's write journal,
//    so a phone change journaled before native's reset never lands over the web's setup;
// 2. the trader's code registers (dom/chart/openscript.ts, dom/chart/customModules.ts);
// 3. the state is taken out of the widget's storage and filtered: custom studies this page did
//    not load, then studies not registered, an unknown chart type made candlestick;
// 4. the widget is built as without a setup (on the tapped instrument, no toast), then
//    `restoreState` lays the filtered state on it, again without each study it refuses;
// 5. the setup pane's flat settings, once per epoch (`applyChartSettings`, a marker in native's
//    storage);
// 6. what was left out, and the custom JavaScript check, for `ready`.
//
// The page holds no token and no endpoint: everything here came in `chart.init` or from native.
import {
  applyChartSettings,
  hasIndicator,
  registeredChartTypes,
  registeredSeriesTransforms,
} from 'openalgo-charts'
import type { AsyncStorageLike, StorageLike, Widget } from 'openalgo-charts/widget'
import type {
  ChartSetupInit,
  CustomJsProbe,
  DroppedReason,
  DroppedStudy,
} from '~/dom/bridge/protocol'
import { VIEW_SETTINGS, withoutSavedView } from './phoneView'

/** Where the page keeps the epoch it last saw, beside the journal in its own localStorage. */
export const EPOCH_KEY = 'oa-chart:epoch'
/** The widget's write journal for its `chart` namespace (openalgo-charts widget-storage.ts). */
export const JOURNAL_KEY = 'oac-widget-journal:chart'
/** The epoch whose settings this phone applied, in native's storage, outside the widget's
 *  namespace (so the widget never reads it); native's reset leaves it. */
export const SETTINGS_EPOCH_KEY = 'oac-widget:oa-mobile:settings-epoch'
/** The widget's saved state (STORAGE_PREFIX, the persist name, STATE_KEY). */
export const STATE_KEY = 'oac-widget:chart:state'

/** The bridge schema's limits for one dropped study (dom/bridge/schemas.ts). */
const ID_MAX = 128
const DETAIL_MAX = 200

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x)

/** How a file of the trader's code fared on this page. */
export type Outcome =
  | { ok: true; ids: ReadonlySet<string> }
  | { ok: false; reason: DroppedReason; detail: string }

/** What step 2 registered: the custom JavaScript check, each module by file, each script by id. */
export type Registration = {
  customJs: CustomJsProbe
  modules: ReadonlyMap<string, Outcome>
  scripts: ReadonlyMap<string, Outcome>
}

export const NOTHING_REGISTERED: Registration = {
  customJs: 'off',
  modules: new Map(),
  scripts: new Map(),
}

export function dropped(
  id: string,
  reason: DroppedReason,
  file?: string,
  detail?: string,
): DroppedStudy {
  return {
    id: id.slice(0, ID_MAX),
    reason,
    ...(file === undefined ? {} : { file: file.slice(0, ID_MAX) }),
    ...(detail === undefined || detail === '' ? {} : { detail: detail.slice(0, DETAIL_MAX) }),
  }
}

/**
 * Step 1 (design 10.3): on an epoch other than the one this page's storage last saw, remove the
 * widget's journal and record the epoch. A lower one is a reset too: the epoch lives in the
 * profile's chartSync record, which sign-out, Clear data and a server move delete, so it restarts
 * at 1, and this key is the WebView's, shared by every profile. Within one epoch the journal works
 * as without a setup. A page without a real localStorage (Android's in-memory stand-in) has no
 * journal to clear.
 */
export function checkJournal(
  journal: StorageLike | null,
  epoch: number,
): 'cleared' | 'kept' | 'none' {
  if (journal === null) return 'none'
  try {
    const seen = Number(journal.getItem(EPOCH_KEY) ?? 0)
    if (epoch === seen) return 'kept'
    journal.removeItem(JOURNAL_KEY)
    journal.setItem(EPOCH_KEY, String(epoch))
    return 'cleared'
  } catch {
    return 'none'
  }
}

/** The journal's own pending write of the state (2.7.3 on: `{entries, was}`), taken out of it so
 *  the widget never replays it; undefined when it holds none. */
function takeJournaled(
  journal: StorageLike | null,
): { text: string | null; was?: unknown } | undefined {
  if (journal === null) return undefined
  try {
    const raw = journal.getItem(JOURNAL_KEY)
    const parsed: unknown = raw === null ? null : JSON.parse(raw)
    if (!isObj(parsed) || !isObj(parsed.entries) || !(STATE_KEY in parsed.entries)) return undefined
    const text = parsed.entries[STATE_KEY]
    const was = isObj(parsed.was) ? parsed.was[STATE_KEY] : undefined
    delete parsed.entries[STATE_KEY]
    if (isObj(parsed.was)) delete parsed.was[STATE_KEY]
    if (Object.keys(parsed.entries).length === 0) journal.removeItem(JOURNAL_KEY)
    else journal.setItem(JOURNAL_KEY, JSON.stringify(parsed))
    return { text: typeof text === 'string' ? text : null, was }
  } catch {
    return undefined
  }
}

/**
 * Step 3's first half: the state as the widget would read it, native's or the newer journaled
 * one by the widget's own rule (replayed over what native holds only when the journal says so),
 * and a storage for the widget that holds no state, so it opens on its defaults with no toast.
 * `written` settles at the widget's next state write that landed.
 */
export async function takeState(
  bridged: AsyncStorageLike,
): Promise<{ state: unknown; storage: AsyncStorageLike; written(): Promise<void> }> {
  const journal = bridged.journal ?? null
  const journaled = takeJournaled(journal)
  let stored: string | null = null
  try {
    stored = (await bridged.getItem?.(STATE_KEY)) ?? null
  } catch {
    // the widget reports its own storage trouble once it loads
  }
  const replay =
    journaled !== undefined && (!Array.isArray(journaled.was) || journaled.was.includes(stored))
  const text = replay ? journaled.text : stored
  let state: unknown = null
  try {
    state = text === null ? null : JSON.parse(text)
  } catch {
    state = null
  }
  const waiting: Array<() => void> = []
  const storage: AsyncStorageLike = {
    journal,
    async entries(prefix) {
      return (await bridged.entries(prefix)).filter(([key]) => key !== STATE_KEY)
    },
    async getItem(key) {
      return key === STATE_KEY ? null : ((await bridged.getItem?.(key)) ?? null)
    },
    async setItem(key, value) {
      await bridged.setItem(key, value)
      if (key === STATE_KEY) for (const done of waiting.splice(0)) done()
    },
    removeItem: (key) => bridged.removeItem(key),
  }
  return { state, storage, written: () => new Promise<void>((r) => waiting.push(r)) }
}

const isChartType = (t: unknown): t is string =>
  typeof t === 'string' &&
  (registeredChartTypes().includes(t) || registeredSeriesTransforms().includes(t))

/** The `<stem>.oscript` an OpenScript study id names, as the web names it (openscriptFiles.ts). */
export const scriptFile = (id: string): string | undefined =>
  id.startsWith('openscript:') ? `${id.slice('openscript:'.length)}.oscript` : undefined

/** Why this page cannot run `id`, or null when it can (design 11.4 step 3, in its order). */
function whyNot(id: string, setup: ChartSetupInit, reg: Registration): DroppedStudy | null {
  if (Object.hasOwn(setup.customIds, id)) {
    const file = String(setup.customIds[id])
    if (reg.customJs !== 'ok') return dropped(id, 'custom_js_off', file)
    if (!setup.modules.indicators.some((m) => m.file === file)) {
      return dropped(id, 'module_not_loaded', file)
    }
    const outcome = reg.modules.get(file)
    if (outcome === undefined || !outcome.ok) {
      return dropped(
        id,
        outcome?.reason ?? 'module_failed',
        file,
        outcome?.ok === false ? outcome.detail : undefined,
      )
    }
    if (!outcome.ids.has(id))
      return dropped(id, 'module_failed', file, `${file} did not register ${id}`)
    return null
  }
  if (hasIndicator(id)) return null
  const script = reg.scripts.get(id)
  if (script !== undefined && !script.ok)
    return dropped(id, script.reason, scriptFile(id), script.detail)
  return dropped(id, 'unknown_study', scriptFile(id))
}

/**
 * Step 3's second half: the state less each study this page cannot run (reported once per id),
 * its chart type a registered one, its theme left to the app (the app keeps its palette, as the
 * widget's own `theme` option does without a setup). Null for a state there is nothing to lay.
 */
export function filterState(
  state: unknown,
  setup: ChartSetupInit,
  reg: Registration,
): { state: Record<string, unknown> | null; dropped: DroppedStudy[] } {
  const out: DroppedStudy[] = []
  if (!isObj(state) || !isObj(state.chart)) return { state: null, dropped: out }
  const seen = new Set<string>()
  const studies = Array.isArray(state.chart.indicators) ? state.chart.indicators : []
  const kept = studies.filter((s) => {
    if (!isObj(s) || typeof s.indicatorId !== 'string') return false
    const why = whyNot(s.indicatorId, setup, reg)
    if (why === null) return true
    if (!seen.has(s.indicatorId)) out.push(why)
    seen.add(s.indicatorId)
    return false
  })
  const { theme: _app, ...rest } = state
  return {
    state: {
      ...rest,
      chartType: isChartType(state.chartType) ? state.chartType : 'candlestick',
      chart: { ...state.chart, indicators: kept },
    },
    dropped: out,
  }
}

const quoted = (reason: string, name: unknown) =>
  typeof name === 'string' && (reason.includes(`"${name}"`) || reason.endsWith(` ${name}`))

/**
 * Step 4: `restoreState`, on the instrument and interval the widget opened on, and on a refusal
 * again without the study the report names, else without each remaining custom or OpenScript study
 * in turn: each study at most once (`settings_mismatch`). The widget then saves what it applied.
 */
export function restoreWithRetry(
  w: Widget,
  state: Record<string, unknown>,
  custom: (id: string) => boolean,
): { applied: boolean; dropped: DroppedStudy[] } {
  const out: DroppedStudy[] = []
  // the phone's own view, never the saved one (phoneView.ts): `at` makes this the same instrument
  // to the widget, which would otherwise keep the state's bar positions and spacing
  const clean = withoutSavedView(state)
  const chart = clean.chart as Record<string, unknown>
  let studies = (chart.indicators as Record<string, unknown>[]).slice()
  const at = { symbol: w.symbol(), exchange: w.exchange(), interval: w.interval() }
  for (;;) {
    const report = w.restoreState({ ...clean, ...at, chart: { ...chart, indicators: studies } })
    if (report.applied) return { applied: true, dropped: out }
    const reason = String(report.reason ?? '')
    const victim =
      studies.find((s) => quoted(reason, s.instanceId) || quoted(reason, s.indicatorId)) ??
      studies.find((s) => custom(String(s.indicatorId)))
    if (victim === undefined) return { applied: false, dropped: out }
    studies = studies.filter((s) => s !== victim)
    out.push(dropped(String(victim.indicatorId), 'settings_mismatch', undefined, reason))
  }
}

/** The epoch whose settings this phone applied (0: none), read before the widget is built. */
export async function readSettingsEpoch(bridged: AsyncStorageLike): Promise<number> {
  try {
    return Number((await bridged.getItem?.(SETTINGS_EPOCH_KEY)) ?? 0) || 0
  } catch {
    // unread: applied again, which is what an unread marker means
    return 0
  }
}

/**
 * Step 5, right after the restore: the setup pane's flat settings, when there are any and this
 * epoch's are not applied yet (`marker` is another epoch). A marker above the epoch counts: it is a
 * chartPrefs key (USER_CONTENT), which sign-out and Clear data that keep content, and a server
 * move, keep while they delete the profile's chartSync record, so its epochs restart at 1.
 * `applyChartSettings` writes only the keys it knows, and the save the restore scheduled carries
 * them. The marker goes to native once that state write has landed, so a page that dies first
 * applies them again next time rather than never.
 */
export function applySettingsOnce(
  w: Widget,
  setup: ChartSetupInit,
  marker: number,
  bridged: AsyncStorageLike,
  written: () => Promise<void>,
): boolean {
  if (setup.settings === null || marker === setup.epoch || w.isDestroyed) return false
  // a settings value is a string, a number or a boolean; keys it does not know it leaves alone
  // the default view is the phone's own (phoneView.ts): a navigation default is left out
  const patch = Object.fromEntries(
    Object.entries(setup.settings).filter(
      ([k, v]) => ['string', 'number', 'boolean'].includes(typeof v) && !VIEW_SETTINGS.has(k),
    ),
  ) as Record<string, string | number | boolean>
  const landed = written()
  try {
    applyChartSettings(w.chart, patch)
  } catch {
    // a value its field refuses: the rest of the chart stands, and the next epoch tries again
    return false
  }
  void landed.then(() => bridged.setItem(SETTINGS_EPOCH_KEY, String(setup.epoch))).catch(() => {})
  return true
}

/** A page's setup, once its trader code is registered and its state taken and filtered. */
export type SetupRun = {
  /** The widget's storage: native's, with the state taken out. */
  storage: AsyncStorageLike
  /** The interval the setup's state holds, for the widget to open on (null: none). */
  interval: string | null
  /** Steps 4 and 5 on the widget just built; never rejects. */
  finish(w: Widget): Promise<void>
  /** Step 6: the studies left out so far, and the custom JavaScript check. */
  report(): { dropped: DroppedStudy[]; customJs: CustomJsProbe }
}

/**
 * Steps 2 and 3 (design 11.4) before the widget exists; the journal (step 1) is the caller's,
 * before it builds its storage. `register` is the trader's code (OpenScript, then custom modules).
 */
export async function startSetup(o: {
  setup: ChartSetupInit
  bridged: AsyncStorageLike
  register: () => Promise<Registration>
}): Promise<SetupRun> {
  const { setup, bridged } = o
  const marker = readSettingsEpoch(bridged)
  const reg = await o.register().catch(() => NOTHING_REGISTERED)
  const taken = await takeState(bridged)
  const filtered = filterState(taken.state, setup, reg)
  const out = filtered.dropped
  const custom = (id: string) => Object.hasOwn(setup.customIds, id) || id.startsWith('openscript:')
  const interval =
    filtered.state !== null && typeof filtered.state.interval === 'string'
      ? filtered.state.interval
      : null
  return {
    storage: taken.storage,
    interval,
    async finish(w) {
      const epoch = await marker
      await w.ready
      if (w.isDestroyed) return
      if (filtered.state !== null) out.push(...restoreWithRetry(w, filtered.state, custom).dropped)
      applySettingsOnce(w, setup, epoch, bridged, taken.written)
    },
    report: () => ({ dropped: out.slice(), customJs: reg.customJs }),
  }
}
