// The trader's custom JavaScript indicators on the chart page (chart sync design 11.6). A module's
// code never runs in this page's realm: each runs in a dedicated classic Worker made from a `blob:`
// URL of the worker runtime (public/chart-runtime/indicator-worker-2.7.5.js, its loop
// scripts/chart-runtime/worker-loop.js), which imports the module from a `blob:` of its verified
// bytes. A `blob:` worker inherits the page's policy (`connect-src 'none'`), and has no DOM, no
// frames, no navigation, no peer connection, no page storage and no bridge. The page registers each
// indicator a module declares as an asynchronous study (`createTier2Indicator`): a calculation posts
// the bars and settings to the worker and resolves with what the worker computed, which the page
// checks as data and never evaluates.
//
// A classic worker, not a module worker: the library ships its tiers as classic builds (a `var`
// global and `this.` assignments), which a classic worker runs as they are, with every helper the
// web hands a module (`{...core, ...indicators}`); a classic worker is also what every WebView with
// workers starts, where `type: 'module'` needs a newer one. The module itself is imported with
// `import()` of its blob, which a classic worker supports.
//
// Only when the setup says custom JavaScript may load on this platform (`setup.customJs`, the
// device test's switch) and lists a module; then the probe runs first, in the first worker, and
// anything but `ok` keeps custom JavaScript off for the page.
import type { Bar, IndicatorInput, IndicatorPlot, IndicatorSettings } from 'openalgo-charts'
import { registerIndicator } from 'openalgo-charts'
import {
  createTier2Indicator,
  type Tier2Context,
  type Tier2Point,
} from 'openalgo-charts/indicators'
import {
  CHART_NATIVE_PATHS,
  type ChartModuleRef,
  type ChartSetupInit,
  type CustomJsProbe,
  type DroppedReason,
  type DroppedStudy,
} from '~/dom/bridge/protocol'
import type { DomClient } from '~/dom/web/client'
import { nativeFile } from './nativeFile'
import { loadRuntime, RUNTIME_FILES } from './runtime'
import { dropped, type Outcome } from './setup'

/** Each calculation's limit (design 11.6). */
export const CALC_MS = 2_000
/** A worker that says nothing in this long did not start. */
export const START_MS = 5_000
/** The probe's answer, and a module's import and registration. */
export const PROBE_MS = 3_000
export const LOAD_MS = 5_000
/** The server's limits: modules and bytes per page. */
export const MODULES_MAX = 64
export const BYTES_MAX = 4 * 1024 * 1024

/** What the page takes from before `withoutDownloads` (ChartDom.tsx), for these workers only. */
export type WorkerDeps = {
  createObjectURL: ((blob: Blob) => string) | undefined
  revokeObjectURL: ((url: string) => void) | undefined
  Worker: (new (url: string) => Worker) | undefined
}

/** This page's custom JavaScript: the probe, each module by file, and its runtime failures. */
export type CustomJs = {
  probe: CustomJsProbe
  modules: ReadonlyMap<string, Outcome>
  /** Settles once every calculation in flight now has (each within CALC_MS). */
  settled(): Promise<void>
  /** Studies whose calculation failed since they loaded (for `ready`, while it has not gone). */
  failures(): DroppedStudy[]
  dispose(): void
}

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x)
const text = (e: unknown) => (e instanceof Error ? e.message : String(e))

const OFF = (probe: CustomJsProbe): CustomJs => ({
  probe,
  modules: new Map(),
  settled: () => Promise.resolve(),
  failures: () => [],
  dispose() {},
})

/** One worker, its messages by kind, the page's view of it. */
class Channel {
  readonly worker: Worker
  /** The one answer awaited: its kinds, and who takes it. */
  private wait: { kinds: string[]; take(m: Record<string, unknown> | 'error'): void } | null = null
  constructor(worker: Worker, onData: (m: Record<string, unknown>) => void) {
    this.worker = worker
    worker.onmessage = (e: MessageEvent) => {
      const m: unknown = e.data
      if (!isObj(m) || typeof m.t !== 'string') return
      const w = this.wait
      if (w?.kinds.includes(m.t)) {
        this.wait = null
        w.take(m)
      } else onData(m)
    }
    worker.onerror = (e: Event) => {
      e.preventDefault?.()
      const w = this.wait
      this.wait = null
      w?.take('error')
    }
  }
  /** The next message of one of `kinds`; 'error' on the worker's error; null after `ms`. */
  next(kinds: string[], ms: number): Promise<Record<string, unknown> | 'error' | null> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.wait = null
        resolve(null)
      }, ms)
      this.wait = {
        kinds,
        take: (m) => {
          clearTimeout(timer)
          resolve(m)
        },
      }
    })
  }
  post(m: Record<string, unknown>) {
    this.worker.postMessage(m)
  }
}

/** The probe's answer as one of CUSTOM_JS_PROBES: each refusal is the policy holding. */
function probeResult(m: Record<string, unknown> | 'error' | null): CustomJsProbe {
  if (m === null) return 'no_worker'
  if (m === 'error' || !isObj(m.checks)) return 'runtime_failed'
  const c = m.checks
  const held = [
    'document',
    'window',
    'peer',
    'channel',
    'fetchData',
    'fetchBlob',
    'xhrData',
    'importData',
  ]
  if (!held.every((k) => c[k] === true)) return 'policy_not_inherited'
  return c.importBlob === true ? 'ok' : 'runtime_failed'
}

// ---- What a worker declares, checked again as data (the web's descriptorErrors, less calc)

const INPUT_TYPES = new Set([
  'number',
  'boolean',
  'color',
  'text',
  'select',
  'source',
  'interval',
  'time',
])

type Declared = {
  id: string
  name: string
  category: string
  placement: 'onchart' | 'pane'
  inputs: IndicatorInput[]
  plots: IndicatorPlot[]
  fills?: unknown[]
  levels: boolean
  range: { min: number; max: number } | null
}

export function declared(d: unknown): Declared | string {
  if (!isObj(d)) return 'not a descriptor'
  const { id, name, placement, inputs, plots, fills, range } = d
  if (typeof id !== 'string' || !/^\S{1,128}$/.test(id))
    return 'descriptor.id must be a non-empty string'
  if (typeof name !== 'string' || name.trim() === '') return 'descriptor.name is required'
  if (placement !== 'onchart' && placement !== 'pane')
    return "placement must be 'onchart' or 'pane'"
  if (!Array.isArray(inputs)) return 'inputs must be an array'
  for (const i of inputs) {
    if (!isObj(i) || typeof i.key !== 'string' || i.key === '') return 'every input needs a key'
    if (!INPUT_TYPES.has(String(i.type)))
      return `input '${i.key}' has unsupported type '${String(i.type)}'`
    if (i.default === undefined) return `input '${i.key}' has no default`
  }
  if (!Array.isArray(plots) || plots.length === 0) return 'plots must be a non-empty array'
  const keys = new Set<string>()
  for (const p of plots) {
    if (!isObj(p) || typeof p.key !== 'string' || p.key === '') return 'every plot needs a key'
    if (keys.has(p.key)) return `duplicate plot key '${p.key}'`
    keys.add(p.key)
    if (typeof p.type !== 'string' || p.type === '') return `plot '${p.key}' needs a type`
  }
  if (fills !== undefined && !Array.isArray(fills)) return 'fills must be an array'
  const ranged =
    isObj(range) && Number.isFinite(range.min) && Number.isFinite(range.max)
      ? { min: range.min as number, max: range.max as number }
      : null
  return {
    id,
    name,
    category: typeof d.category === 'string' ? d.category : 'Custom',
    placement,
    inputs: inputs as IndicatorInput[],
    plots: plots as IndicatorPlot[],
    ...(fills === undefined ? {} : { fills }),
    levels: d.levels === true,
    range: ranged,
  }
}

/** The columns a plot draws from: its own key, or the four an OHLC plot names. */
const columnsOf = (plot: IndicatorPlot): string[] => {
  const o = (plot as { ohlc?: Record<string, unknown> }).ohlc
  return isObj(o) ? [o.open, o.high, o.low, o.close].map(String) : [plot.key]
}

/**
 * The web's calcOutputError, and every value a finite number or null (design 11.6): what the
 * worker computed, read as data. Null when it is fit to draw. The worker's loop already posts a
 * number that is not finite as null (a gap, as the web draws a helper's warm-up NaN), so one that
 * arrives here did not come from it.
 */
export function valuesError(
  values: unknown,
  bars: number,
  plots: readonly IndicatorPlot[],
): string | null {
  if (!isObj(values)) return 'calc must return an object of columns'
  for (const plot of plots) {
    for (const key of columnsOf(plot)) {
      const col = values[key]
      if (col === undefined) return `calc returned no column '${key}' for plot '${plot.key}'`
      if (!Array.isArray(col)) return `column '${key}' is a ${typeof col}, expected an array`
      if (col.length !== bars)
        return `column '${key}' returned ${col.length} values for ${bars} bars`
      for (const v of col) {
        if (v !== null && !(typeof v === 'number' && Number.isFinite(v))) {
          return `column '${key}' holds ${String(v)}, not a finite number or null`
        }
      }
    }
  }
  return null
}

const barOf = (b: Bar) => ({
  time: b.time,
  open: b.open,
  high: b.high,
  low: b.low,
  close: b.close,
  ...(typeof b.volume === 'number' ? { volume: b.volume } : {}),
  ...(typeof b.oi === 'number' ? { oi: b.oi } : {}),
})

/** A calculation in flight: its two ends, and `over`, which settles however it ends (its answer,
 *  its failure, its 2 s, the module's end, or the widget's abort). */
type Pending = {
  done(m: Record<string, unknown>): void
  fail(e: Error): void
  over: Promise<void>
}

/** One module in its worker: its calculations, and its end. */
class Module {
  readonly file: string
  private readonly ch: Channel
  private readonly pending = new Map<number, Pending>()
  private rid = 0
  private dead: string | null = null
  private readonly noteFailure: (id: string | null, reason: DroppedReason, detail: string) => void
  ids: string[] = []
  constructor(file: string, ch: Channel, noteFailure: Module['noteFailure']) {
    this.file = file
    this.ch = ch
    this.noteFailure = noteFailure
  }
  /** What the worker posted unasked: a calculation's answer, or a name it refused. */
  data(m: Record<string, unknown>) {
    // a name refused while the module loads is its load's failure, which follows; after, its end
    if (m.t === 'denied') {
      if (this.ids.length > 0) this.end('not_allowed', `the indicator used ${String(m.what)}`)
      return
    }
    if (m.t !== 'values' && m.t !== 'error') return
    const p = typeof m.rid === 'number' ? this.pending.get(m.rid) : undefined
    if (p === undefined) return
    this.pending.delete(m.rid as number)
    if (m.t === 'values') p.done(m)
    else {
      if (m.reason === 'not_allowed') this.end('not_allowed', String(m.detail ?? ''))
      p.fail(new Error(String(m.detail ?? 'the calculation failed')))
    }
  }
  /** The worker goes: every calculation in flight fails, and so does every later one. */
  end(reason: DroppedReason, detail: string) {
    if (this.dead !== null) return
    this.dead = detail
    this.ch.worker.terminate()
    for (const id of this.ids) this.noteFailure(id, reason, detail)
    for (const p of this.pending.values()) p.fail(new Error(detail))
    this.pending.clear()
  }
  /** One calculation in the worker, within CALC_MS; a newer one or the study's removal aborts it. */
  calc(
    d: Declared,
    ctx: Tier2Context,
    levels: Map<string, unknown>,
  ): Promise<readonly Tier2Point[]> {
    if (this.dead !== null) return Promise.reject(new Error(this.dead))
    const rid = ++this.rid
    const bars = ctx.bars.map(barOf)
    const settings: IndicatorSettings = JSON.parse(JSON.stringify(ctx.settings ?? {}))
    const market = ctx.dataContext
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => this.end('module_failed', 'a calculation ran past 2 s'),
        CALC_MS,
      )
      let over = () => {}
      // every way a calculation ends comes through here, so whoever waits on it is let go
      const stop = () => {
        clearTimeout(timer)
        this.pending.delete(rid)
        over()
      }
      ctx.signal?.addEventListener(
        'abort',
        () => {
          stop()
          this.ch.post({ t: 'cancel', rid })
          reject(new DOMException('The calculation was replaced', 'AbortError'))
        },
        { once: true },
      )
      this.pending.set(rid, {
        over: new Promise<void>((r) => {
          over = r
        }),
        fail: (e) => {
          stop()
          this.noteFailure(d.id, 'module_failed', e.message)
          reject(e)
        },
        done: (m) => {
          stop()
          const problem = valuesError(m.values, bars.length, d.plots)
          if (problem !== null) {
            this.noteFailure(d.id, 'module_failed', problem)
            return reject(new Error(`${this.file}: ${d.id}: ${problem}`))
          }
          if (d.levels && Array.isArray(m.levels)) levels.set(levelKey(d, settings), m.levels)
          const values = m.values as Record<string, (number | null)[]>
          const keys = d.plots.flatMap(columnsOf)
          resolve(
            bars.map((b, i) => ({
              time: b.time,
              values: Object.fromEntries(keys.map((k) => [k, values[k]?.[i] ?? null])),
            })),
          )
        },
      })
      this.ch.post({
        t: 'calc',
        rid,
        id: d.id,
        bars,
        settings,
        ctx: { symbol: market?.symbol, exchange: market?.exchange, interval: market?.interval },
      })
    })
  }
  /** Settles once every calculation in flight now has ended, by any way (within CALC_MS). */
  settled(): Promise<void> {
    return Promise.all([...this.pending.values()].map((p) => p.over)).then(() => {})
  }
}

const levelKey = (d: Declared, s: Record<string, unknown>) =>
  JSON.stringify(d.inputs.map((i) => s[i.key] ?? null))

/** The study the page registers for one declared indicator: its values come from the worker. */
function register(mod: Module, d: Declared): void {
  const levels = new Map<string, unknown>()
  const study = createTier2Indicator({
    id: d.id,
    name: d.name,
    category: d.category,
    placement: d.placement,
    inputs: d.inputs,
    plots: d.plots,
    series: d.plots.flatMap(columnsOf),
    // every input changes what the worker computes
    refetchOn: d.inputs.map((i) => i.key),
    ...(d.levels
      ? { levels: (s: Record<string, unknown>) => (levels.get(levelKey(d, s)) ?? []) as never }
      : {}),
    ...(d.range === null ? {} : { range: () => d.range }),
    fetch: (ctx) => mod.calc(d, ctx, levels),
  })
  registerIndicator(d.fills === undefined ? study : ({ ...study, fills: d.fills } as never))
}

/**
 * Loads the setup's indicator modules, each in its own worker, after the probe; registers what
 * each declares, in the manifest's order. Never rejects: every failure is an outcome.
 */
export async function loadCustomModules(
  client: DomClient,
  setup: ChartSetupInit,
  deps: WorkerDeps,
): Promise<CustomJs> {
  const refs = setup.modules.indicators
  if (!setup.customJs || refs.length === 0) return OFF('off')
  const { createObjectURL, revokeObjectURL, Worker: Make } = deps
  try {
    await loadRuntime(RUNTIME_FILES.worker, 'OpenAlgoChartWorker')
  } catch {
    return OFF('runtime_failed')
  }
  const source = (window as unknown as { OpenAlgoChartWorker?: unknown }).OpenAlgoChartWorker
  if (typeof source !== 'string') return OFF('runtime_failed')
  if (Make === undefined || createObjectURL === undefined) return OFF('no_worker')
  const revoke = (url: string) => {
    try {
      revokeObjectURL?.(url)
    } catch {
      // a URL the page can no longer revoke goes with the page
    }
  }
  const blobUrl = (body: string, type: string) => createObjectURL(new Blob([body], { type }))

  const workers: Worker[] = []
  const failures: DroppedStudy[] = []
  const noted = new Set<string>()
  const noteFailure =
    (file: string) => (id: string | null, reason: DroppedReason, detail: string) => {
      if (id === null || noted.has(id)) return
      noted.add(id)
      failures.push(dropped(id, reason, file, detail))
    }
  const modules: Module[] = []
  const runtime = blobUrl(source, 'text/javascript')
  /** A started worker: its channel, or why it did not start. */
  const start = async (onData: (m: Record<string, unknown>) => void) => {
    let worker: Worker
    try {
      worker = new Make(runtime)
    } catch {
      return 'no_worker' as const
    }
    workers.push(worker)
    const ch = new Channel(worker, onData)
    const hello = await ch.next(['hello'], START_MS)
    if (hello === null) return 'no_worker' as const
    if (hello === 'error' || hello.runtime !== true) return 'runtime_failed' as const
    return ch
  }
  const dispose = () => {
    for (const w of workers) w.terminate()
    revoke(runtime)
  }

  // the probe, in the first worker, before any module
  let first: Module | null = null
  const ch = await start((m) => first?.data(m))
  let probe: CustomJsProbe
  if (typeof ch === 'string') probe = ch
  else {
    const blob = blobUrl('0', 'text/plain')
    const module = blobUrl('export default 1', 'text/javascript')
    ch.post({ t: 'probe', blob, module })
    probe = probeResult(await ch.next(['probe'], PROBE_MS))
    revoke(blob)
    revoke(module)
  }
  if (probe !== 'ok' || typeof ch === 'string') {
    dispose()
    return OFF(probe)
  }

  // each module: its verified bytes, its own worker, its declarations
  let bytes = 0
  const load = async (
    ref: ChartModuleRef,
    i: number,
  ): Promise<{ mod: Module; decl: Declared[] } | Outcome> => {
    const fail = (detail: string, reason: DroppedReason = 'module_failed'): Outcome => {
      // the probe's worker is the first module's: with no module it has nothing to do
      if (i === 0) ch.worker.terminate()
      return { ok: false, reason, detail }
    }
    if (i >= MODULES_MAX) return fail(`more than ${MODULES_MAX} indicators`)
    let code: string
    try {
      code = await nativeFile(client, CHART_NATIVE_PATHS.module, ref.sha256)
    } catch (e) {
      return fail(text(e))
    }
    bytes += code.length
    if (bytes > BYTES_MAX) return fail('more than 4 MiB of indicators')
    let mod: Module | null = null
    const own = i === 0 ? ch : await start((m) => mod?.data(m))
    if (typeof own === 'string')
      return fail(own === 'no_worker' ? 'its worker did not start' : 'its worker did not load')
    mod = new Module(ref.file, own, noteFailure(ref.file))
    if (i === 0) first = mod
    const url = blobUrl(code, 'text/javascript')
    own.post({ t: 'load', url })
    const answer = await own.next(['loaded', 'failed'], LOAD_MS)
    revoke(url)
    // a worker whose module did not load has nothing to do
    const refuse = (detail: string, reason: DroppedReason = 'module_failed') => {
      own.worker.terminate()
      return fail(detail, reason)
    }
    if (answer === null) return refuse('did not finish loading')
    if (answer === 'error') return refuse('its worker failed')
    if (answer.t === 'failed') {
      const reason = answer.reason === 'not_allowed' ? 'not_allowed' : 'module_failed'
      return refuse(String(answer.detail ?? ''), reason)
    }
    const decl: Declared[] = []
    for (const d of Array.isArray(answer.indicators) ? answer.indicators : []) {
      const ok = declared(d)
      if (typeof ok === 'string') return refuse(ok)
      decl.push(ok)
    }
    if (decl.length === 0) return refuse('module never called registerIndicator')
    return { mod, decl }
  }
  const loaded = await Promise.all(refs.map(load))
  // every worker has started: the runtime's URL is not needed again
  revoke(runtime)
  const outcomes = new Map<string, Outcome>()
  refs.forEach((ref, i) => {
    const r = loaded[i] as { mod: Module; decl: Declared[] } | Outcome
    if ('ok' in r) {
      outcomes.set(ref.file, r)
      return
    }
    try {
      for (const d of r.decl) register(r.mod, d)
      r.mod.ids = r.decl.map((d) => d.id)
      modules.push(r.mod)
      outcomes.set(ref.file, { ok: true, ids: new Set(r.mod.ids) })
    } catch (e) {
      // the library refused a descriptor (its inputs)
      r.mod.end('module_failed', text(e))
      outcomes.set(ref.file, { ok: false, reason: 'module_failed', detail: text(e) })
    }
  })
  return {
    probe,
    modules: outcomes,
    settled: () => Promise.all(modules.map((m) => m.settled())).then(() => {}),
    failures: () => failures.slice(),
    dispose,
  }
}
