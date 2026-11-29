// The trader's OpenScript studies on the chart page (chart sync design 11.5): each source the
// setup lists is asked of native by hash, compiled with openalgo-script as the web compiles it, and
// registered as `openscript:<stem>`, a study hosted per chart on its instrument's facts. A port of
// the web's frontend/src/lib/trading/openscriptStudies.ts (programFor, wallClockReader,
// hostedStudy, loadOpenScriptStudies) and instrumentFacts.ts at feat/chart-sync, not an import:
// the frontend stays out of dom/chart. Two differences: the compiler comes from the chart runtime
// file (dom/chart/runtime.ts), loaded only when a study is listed, and the phone runs no chart
// alerts (alerts never sync), so a study's alert conditions are not registered with it.
//
// OpenScript is interpreted (openalgo-script has no eval): it needs no policy change, and it does
// not mark the page as running custom code. A strategy runs against the language's own simulated
// venue (`simulateOrders`), exactly as on the web: it places nothing.
import {
  type IndicatorAttachContext,
  isValidTimezone,
  registerIndicator,
  VERSION,
  zonedWallClockToUtcSeconds,
} from 'openalgo-charts'
import type { Instrument } from 'openalgo-script'
import type {
  ChartAdapterOptions,
  ChartDescriptor,
  ChartStore,
} from 'openalgo-script/adapters/charts'
import { CHART_NATIVE_PATHS, type ChartScriptRef } from '~/dom/bridge/protocol'
import { type DomClient, isOk } from '~/dom/web/client'
import { askNative, nativeFile } from './nativeFile'
import { loadRuntime, RUNTIME_FILES } from './runtime'
import type { Outcome } from './setup'

/** What public/chart-runtime/openscript-0.9.0.js sets (scripts/chart-runtime/openscript-entry.js). */
type ScriptRuntime = Readonly<{
  VERSION: string
  LANGUAGE_VERSIONS: readonly number[]
  lex: typeof import('openalgo-script').lex
  parseTokens: typeof import('openalgo-script').parseTokens
  check: typeof import('openalgo-script').check
  emit: typeof import('openalgo-script').emit
  sourceFile: typeof import('openalgo-script').sourceFile
  DiagnosticBag: typeof import('openalgo-script').DiagnosticBag
  renderDiagnostics: typeof import('openalgo-script').renderDiagnostics
  descriptorFor: typeof import('openalgo-script/adapters/charts').descriptorFor
}>

/** The engine's record, less the two facts the chart supplies itself (instrumentFacts.ts). */
export type InstrumentFacts = Omit<Instrument, 'symbol' | 'interval'>
type SessionHours = NonNullable<Instrument['session']>
type Writable<T> = { -readonly [K in keyof T]: T[K] }

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

// ---- Instrument facts (instrumentFacts.ts), from native's forwarded route, cached per instrument

/** How long a failed request is left before it is tried again. */
const RETRY_AFTER_MS = 30_000
const INSTRUMENT_TYPES = new Set([
  'equity',
  'future',
  'option',
  'index',
  'currency',
  'commodity',
  'other',
])
/** `"HH:MM"`, with `"24:00"` for midnight at the end of the day. */
const CLOCK = /^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/

function parseSession(value: unknown): SessionHours | undefined {
  if (!isRecord(value)) return undefined
  const { start, end, days } = value
  if (typeof start !== 'string' || !CLOCK.test(start)) return undefined
  if (typeof end !== 'string' || !CLOCK.test(end)) return undefined
  if (days === undefined) return Object.freeze({ start, end })
  if (!Array.isArray(days) || days.length === 0) return undefined
  if (!days.every((day) => Number.isInteger(day) && day >= 1 && day <= 7)) return undefined
  return Object.freeze({ start, end, days: Object.freeze([...days] as number[]) })
}

const positive = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined

/** The route's answer (`{status, instrument}`, the server's get_instrument_facts) as facts. */
export function parseFacts(body: unknown): InstrumentFacts | undefined {
  if (!isRecord(body) || body.status !== 'success' || !isRecord(body.instrument)) return undefined
  const raw = body.instrument
  // the one fact the engine requires of a host
  if (typeof raw.hasVolume !== 'boolean') return undefined
  const facts: Writable<InstrumentFacts> = { hasVolume: raw.hasVolume }
  if (typeof raw.exchange === 'string' && raw.exchange) facts.exchange = raw.exchange
  if (typeof raw.timezone === 'string' && raw.timezone) facts.timezone = raw.timezone
  const tick = positive(raw.tickSize)
  if (tick !== undefined) facts.tickSize = tick
  const lot = positive(raw.lotSize)
  if (lot !== undefined) facts.lotSize = lot
  if (typeof raw.instrumentType === 'string' && INSTRUMENT_TYPES.has(raw.instrumentType)) {
    facts.instrumentType = raw.instrumentType as InstrumentFacts['instrumentType']
  }
  if (typeof raw.hasOpenInterest === 'boolean') facts.hasOpenInterest = raw.hasOpenInterest
  // a session is wall clock: with no zone to read it in, it stays behind
  const session = parseSession(raw.session)
  if (session && facts.timezone) facts.session = session
  return Object.freeze(facts)
}

/** The facts helper: synchronous reads from the cache, one request per instrument, news to listeners. */
export type Facts = {
  cached(symbol: string, exchange: string): InstrumentFacts | undefined
  subscribe(fn: (symbol: string, exchange: string) => void): () => void
}

export function createFacts(client: DomClient): Facts {
  const entries = new Map<string, InstrumentFacts>()
  const inflight = new Set<string>()
  const failedAt = new Map<string, number>()
  const listeners = new Set<(symbol: string, exchange: string) => void>()
  const load = (key: string, symbol: string, exchange: string) => {
    inflight.add(key)
    askNative(client, CHART_NATIVE_PATHS.instrument, { symbol, exchange })
      .then((r) => (isOk(r) ? parseFacts(r.body) : undefined))
      .catch(() => undefined)
      .then((facts) => {
        inflight.delete(key)
        if (facts === undefined) return void failedAt.set(key, Date.now())
        entries.set(key, facts)
        failedAt.delete(key)
        for (const fn of [...listeners]) {
          try {
            fn(symbol, exchange)
          } catch {
            // one listener's failure keeps the news from no other
          }
        }
      })
  }
  return {
    cached(symbol, exchange) {
      const s = symbol.trim()
      const x = exchange.trim().toUpperCase()
      if (!s || !x) return undefined
      const key = `${x}|${s}`
      const facts = entries.get(key)
      if (facts !== undefined) return facts
      const at = failedAt.get(key)
      if (!inflight.has(key) && (at === undefined || Date.now() - at >= RETRY_AFTER_MS)) {
        load(key, s, x)
      }
      return undefined
    },
    subscribe(fn) {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },
  }
}

// ---- Compiling (openscriptStudies.ts programFor, placesOrders, wallClockReader)

/** Throws with every diagnostic the compiler produced, rendered for the trader. */
function programFor(R: ScriptRuntime, file: string, text: string): unknown {
  const source = R.sourceFile(file, text)
  const bag = new R.DiagnosticBag()
  const tokens = R.lex(source, bag)
  const tree = R.parseTokens(source, tokens, bag)
  const checked = R.check(source, tree, bag)
  const result = R.emit(source, checked, bag, {})
  // The emitter recovers past an error and may still give a program: any error is a failure here,
  // so a study the trader's source does not say is never drawn (the web registers it).
  const errors = bag.ordered().filter((d) => d.severity === 'error')
  if (result.program === undefined || errors.length > 0) {
    throw new Error(R.renderDiagnostics(source, errors) || 'the script did not compile')
  }
  return result.program
}

const placesOrders = (program: unknown) => {
  const requires = (program as { requires?: unknown })?.requires
  return Array.isArray(requires) && requires.includes('orders')
}

/** The language version a program was written for, from its compiled record. */
const languageOf = (program: unknown): number | undefined => {
  const v = (program as { openscript?: { language?: unknown } })?.openscript?.language
  return typeof v === 'number' ? v : undefined
}

const STAMP = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/

/** A `"time"` input's wall clock string, read in the chart's zone, as UTC seconds. */
export function wallClockReader(): (text: string, zone: string) => number {
  return (text, zone) => {
    const parsed = STAMP.exec(text.trim())
    if (parsed === null) throw new Error('a time is written as YYYY-MM-DD HH:MM')
    const [year, month, day, hour, minute, second] = parsed
      .slice(1)
      .map((part) => Number(part ?? '0')) as [number, number, number, number, number, number]
    const probe = new Date(Date.UTC(year, month - 1, day, hour, minute, second))
    if (
      probe.getUTCFullYear() !== year ||
      probe.getUTCMonth() !== month - 1 ||
      probe.getUTCDate() !== day ||
      probe.getUTCHours() !== hour ||
      probe.getUTCMinutes() !== minute ||
      probe.getUTCSeconds() !== second
    ) {
      throw new Error('that date and time does not exist')
    }
    if (zone === '') return probe.getTime() / 1000
    if (!isValidTimezone(zone)) throw new Error('the chart timezone could not be read')
    return zonedWallClockToUtcSeconds(year, month, day, hour, minute, second, zone)
  }
}

// ---- A study hosted per chart (openscriptStudies.ts hostedStudy, without its alerts)

const HOST = 'openalgo:host'
type Identity = { readonly symbol: string; readonly exchange: string }
type Choice = { readonly descriptor: ChartDescriptor; readonly facts: InstrumentFacts | undefined }
type HostState = {
  context?: () => { readonly symbol?: string; readonly exchange?: string } | undefined
  ran?: Choice & { readonly zone: string | undefined }
}

function stateIn(store: ChartStore): HostState {
  const held = store[HOST] as HostState | undefined
  if (held !== undefined) return held
  const made: HostState = {}
  store[HOST] = made
  return made
}

function normalised(symbol: unknown, exchange: unknown): Identity | undefined {
  if (typeof symbol !== 'string' || typeof exchange !== 'string') return undefined
  const s = symbol.trim()
  const x = exchange.trim().toUpperCase()
  return s && x ? { symbol: s, exchange: x } : undefined
}

/** The exchange each symbol was last shown on: the first calculation's guess, before `attach`. */
const exchangeGuess = new Map<string, string>()

function identityOf(store: ChartStore, symbol: string | undefined): Identity | undefined {
  const state = store[HOST] as HostState | undefined
  if (state?.context !== undefined) {
    const context = state.context()
    return normalised(context?.symbol, context?.exchange)
  }
  if (symbol === undefined) return undefined
  return normalised(symbol, exchangeGuess.get(symbol.trim()))
}

const canonicalZone = (zone: string) => {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: zone }).resolvedOptions().timeZone
  } catch {
    return zone
  }
}

/** Whether the facts' session can be read in the zone the engine will use. */
function sessionFits(facts: InstrumentFacts, chartZone: string | undefined): boolean {
  if (facts.session === undefined || !chartZone) return true
  if (!facts.timezone) return false
  return chartZone === facts.timezone || canonicalZone(chartZone) === canonicalZone(facts.timezone)
}

type HostedStudy = Omit<ChartDescriptor, 'attach' | 'alerts'> & {
  attach(ctx: IndicatorAttachContext): () => void
}

/**
 * One registered study that runs each chart's copy on that chart's instrument: one descriptor
 * built without facts, one per facts record on first use; a tail only ever continues the one that
 * ran the full calculation, in the zone it ran in; the chart is asked to recompute when facts arrive.
 */
function hostedStudy(
  build: (instrument?: InstrumentFacts) => ChartDescriptor,
  facts: Facts,
): HostedStudy {
  const { alerts: _phoneRunsNone, ...base } = build()
  const noValues = Object.fromEntries(
    base.plots
      .flatMap((p) => {
        const o = (p as { ohlc?: Record<string, string> }).ohlc
        return o ? [o.open, o.high, o.low, o.close] : [p.key]
      })
      .map((k) => [k, []]),
  )
  const withFacts = new WeakMap<
    InstrumentFacts,
    { whole?: ChartDescriptor; sessionless?: ChartDescriptor }
  >()
  const descriptorWith = (f: InstrumentFacts, keepSession: boolean): ChartDescriptor => {
    let pair = withFacts.get(f)
    if (pair === undefined) {
      pair = {}
      withFacts.set(f, pair)
    }
    if (keepSession) {
      pair.whole ??= build(f)
      return pair.whole
    }
    if (pair.sessionless === undefined) {
      const { session: _unread, ...rest } = f
      pair.sessionless = build(rest)
    }
    return pair.sessionless
  }
  const choose = (
    store: ChartStore,
    symbol: string | undefined,
    zone: string | undefined,
  ): Choice => {
    const identity = identityOf(store, symbol)
    const known = identity ? facts.cached(identity.symbol, identity.exchange) : undefined
    if (known === undefined) return { descriptor: base as ChartDescriptor, facts: undefined }
    return { descriptor: descriptorWith(known, sessionFits(known, zone)), facts: known }
  }
  return {
    ...base,
    calc(bars, settings, store, ctx) {
      // No bars yet (the restore runs before the first history lands): empty columns. The engine
      // refuses an empty dataset (OS6010), and the widget refuses a whole restore over a study
      // that throws in its first calculation; the chart calculates again when the bars come.
      if (bars.length === 0) return noValues
      const choice = choose(store, ctx?.symbol, ctx?.timezone)
      const values = choice.descriptor.calc(bars, settings, store, ctx)
      stateIn(store).ran = { ...choice, zone: ctx?.timezone }
      return values
    },
    calcTail(bars, settings, fromIndex, previous, store, ctx) {
      const state = stateIn(store)
      const choice = choose(store, ctx?.symbol, ctx?.timezone)
      const ran = state.ran
      if (ran?.descriptor !== choice.descriptor || ran.zone !== ctx?.timezone) return null
      return choice.descriptor.calcTail?.(bars, settings, fromIndex, previous, store, ctx) ?? null
    },
    attach(ctx: IndicatorAttachContext) {
      const state = stateIn(ctx.store)
      state.context = () => ctx.dataContext?.()
      const identity = identityOf(ctx.store, undefined)
      if (identity !== undefined) exchangeGuess.set(identity.symbol, identity.exchange)
      // calculate again when what the chart should run on is not what it ran on
      const settle = () => {
        if (ctx.signal?.aborted || state.ran === undefined) return
        const wanted = choose(ctx.store, undefined, ctx.timezone?.())
        if (wanted.descriptor !== state.ran.descriptor) ctx.requestRecompute()
      }
      const unsubscribe = facts.subscribe((symbol, exchange) => {
        const current = identityOf(ctx.store, undefined)
        if (current?.symbol === symbol && current.exchange === exchange) settle()
      })
      settle()
      const inner = base.attach?.(ctx as never)
      return () => {
        unsubscribe()
        if (typeof inner === 'function') inner()
        state.context = undefined
      }
    },
  }
}

// ---- Registering the setup's sources (openscriptStudies.ts loadOpenScriptStudies)

const failed = (reason: 'script_newer' | 'script_error', e: unknown): Outcome => ({
  ok: false,
  reason,
  detail: e instanceof Error ? e.message : String(e),
})

/**
 * Fetches, compiles and registers each listed source, by its id; one failing takes nothing else
 * down. A program written for a newer language version than this compiler knows is `script_newer`
 * (the compiler reads it, the engine would refuse it); any other failure is `script_error`.
 */
export async function registerScripts(
  client: DomClient,
  refs: readonly ChartScriptRef[],
  facts: Facts,
): Promise<Map<string, Outcome>> {
  const out = new Map<string, Outcome>()
  if (refs.length === 0) return out
  let R: ScriptRuntime
  try {
    await loadRuntime(RUNTIME_FILES.openscript, 'OpenAlgoScriptRuntime')
    R = (window as unknown as { OpenAlgoScriptRuntime: ScriptRuntime }).OpenAlgoScriptRuntime
  } catch (e) {
    for (const ref of refs) out.set(ref.id, failed('script_error', e))
    return out
  }
  const texts = await Promise.all(
    refs.map((ref) =>
      nativeFile(client, CHART_NATIVE_PATHS.script, ref.sha256).catch((e: unknown) => e),
    ),
  )
  const newest = Math.max(...R.LANGUAGE_VERSIONS)
  const resolveTime = wallClockReader()
  refs.forEach((ref, i) => {
    try {
      const text = texts[i]
      if (typeof text !== 'string') throw text
      const program = programFor(R, ref.file, text)
      const language = languageOf(program)
      if (language !== undefined && language > newest) {
        out.set(
          ref.id,
          failed(
            'script_newer',
            `written for language version ${language}; this app reads ${newest}`,
          ),
        )
        return
      }
      const options: ChartAdapterOptions = {
        id: ref.id,
        category: 'OpenScript',
        ...(placesOrders(program) ? { simulateOrders: true } : {}),
        resolveTime,
        chartVersion: VERSION,
      }
      const study = hostedStudy(
        (instrument) =>
          R.descriptorFor(program as never, instrument ? { ...options, instrument } : options),
        facts,
      )
      // marks against the candles, as the web registers them; no source button (the phone shows no file)
      registerIndicator({ ...(study as object), markerAnchor: 'price' } as never)
      out.set(ref.id, { ok: true, ids: new Set([ref.id]) })
    } catch (e) {
      out.set(ref.id, failed('script_error', e))
    }
  })
  return out
}
