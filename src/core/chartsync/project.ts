// The projection (chart sync design 8): the web's document, and the phone's own rail and theme,
// in; the widget's records and a report out. Pure. No library code runs here (the native bundle
// never imports openalgo-charts at run time, design 15): the shapes are the library's
// `restorePane` (openalgo-charts@2.7.5 src/widget/layouts-target.ts:84-97) and
// `instrumentDrawingsKey` (src/draw/instrument-drawings.ts:273-278), restated and pinned by
// project.test.ts against the shared fixture.
import type { Inst } from '~/dom/bridge/protocol'
import { type DomStoreRecord, MAX_DOM_KEY, utf8Length } from '~/dom/gateway/domStorage'
import {
  PROJECTION_MAX_BYTES,
  PROJECTION_MAX_ENTRY_BYTES,
  PROJECTION_MAX_RECORDS,
} from './contract'
import type { ChartSetup, SetupPane } from './schemas'
import type { AppliedSetup } from './store'

/** The widget's keys under its `chart` namespace (STORAGE_PREFIX, persist 'chart', the name). */
export const STATE_KEY = 'oac-widget:chart:state'
export const TIMEFRAMES_KEY = 'oac-widget:chart:timeframes'
export const DRAWINGS_PREFIX = 'oac-widget:chart:drawings:'

/** What the projection takes from the phone's own chart: the app keeps its palette and pins. */
export type PhoneChart = {
  /** The phone's rail preferences now (its state's `rail`, else its `rail` record), or null. */
  rail: Record<string, unknown> | null
  theme: 'dark' | 'light'
}

export type ProjectionLimits = { maxBytes: number; maxRecords: number }
const LIMITS: ProjectionLimits = {
  maxBytes: PROJECTION_MAX_BYTES,
  maxRecords: PROJECTION_MAX_RECORDS,
}

/** A drawings record, with when its newest source changed (ms) and its UTF-8 size. */
export type ProjectedRecord = DomStoreRecord & { changed: number; bytes: number }

export type Projection = {
  /** The state and the interval favourites, as there are. */
  prefs: DomStoreRecord[]
  /** The drawings records within the budget, newest first. */
  drawings: ProjectedRecord[]
  report: {
    /** Instruments the phone's budget left out, the too-large ones included. */
    leftOut: number
    /** The server's `drawings_omitted` plus `leftOut`: ChartSyncReport.drawingsLeftOnWeb. */
    drawingsLeftOnWeb: number
    /** Left out for the budget only: written when a chart opens on one (`admitDrawing`). */
    omitted: ProjectedRecord[]
    /** UTF-8 bytes of every record written, prefs included. */
    bytes: number
  }
  /** What the page is told about this setup (ChartSetupInit's settings, customIds, modules). */
  setup: AppliedSetup
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const sizeOf = (r: DomStoreRecord) => utf8Length(r.k) + utf8Length(r.v)

/** The library's `instrumentDrawingsKey` of the widget's instrument (its symbol upper-cased). */
export function instrumentKey(exchange: string, symbol: string): string | null {
  const sym = symbol.toUpperCase().trim()
  if (sym === '') return null
  const ex = exchange.trim()
  return ex === ''
    ? encodeURIComponent(sym)
    : `${encodeURIComponent(ex)}:${encodeURIComponent(sym)}`
}

/** A document's instrument key (`NSE:M%26M`), decoded and keyed again as the widget keys it. */
export function widgetInstrumentKey(docKey: string): string | null {
  const at = docKey.indexOf(':')
  try {
    const ex = at === -1 ? '' : decodeURIComponent(docKey.slice(0, at))
    const sym = decodeURIComponent(at === -1 ? docKey : docKey.slice(at + 1))
    return instrumentKey(ex, sym)
  } catch {
    return null
  }
}

/** JSON with sorted keys: "same content" whatever order the keys came in. */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`
  if (isRecord(v)) {
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable(v[k])}`)
      .join(',')}}`
  }
  return JSON.stringify(v) ?? 'null'
}

const timeOf = (v: unknown): number => {
  const t = typeof v === 'string' ? Date.parse(v) : Number.NaN
  return Number.isFinite(t) ? t : 0
}

/** One pane's entry for an instrument: its document and when it changed. */
type Source = { pane: number; doc: Record<string, unknown>; changed: number }

/**
 * Each pane's entries in the on-screen context, and `grid`'s for an instrument the context has
 * none for (design 8.1), keyed as the widget keys them.
 */
function sourcesOf(doc: ChartSetup, panes: readonly SetupPane[]): Map<string, Source[]> {
  const context = doc.workspace_context ?? 'grid'
  const out = new Map<string, Source[]>()
  panes.forEach((pane, index) => {
    const own = doc.drawings[context]?.[pane.id] ?? {}
    const grid = context === 'grid' ? {} : (doc.drawings.grid?.[pane.id] ?? {})
    const picks: [string, Record<string, unknown>, string][] = [
      ...Object.entries(own).map(([k, d]) => [k, d, context] as [string, typeof d, string]),
      ...Object.entries(grid)
        .filter(([k]) => !(k in own))
        .map(([k, d]) => [k, d, 'grid'] as [string, typeof d, string]),
    ]
    for (const [docKey, d, from] of picks) {
      const key = widgetInstrumentKey(docKey)
      if (key === null) continue
      const changed = timeOf(doc.drawings_changed[from]?.[pane.id]?.[docKey])
      const list = out.get(key) ?? []
      list.push({ pane: index, doc: d, changed })
      out.set(key, list)
    }
  })
  return out
}

/** A drawing another pane contributes: on the price pane, and not fixed to the screen. */
const fromOtherPane = (d: Record<string, unknown>) =>
  (d.paneIndex ?? 0) === 0 && d.space !== 'viewport'

/** One instrument's drawings document from its sources (design 8.3), or null when empty. */
function merged(sources: Source[]): Record<string, unknown> | null {
  const ordered = [...sources].sort((a, b) => a.pane - b.pane)
  const setup = ordered.filter((s) => s.pane === 0)
  const drawings: unknown[] = []
  const seen = new Map<string, string>()
  const keptOfSetup = new Set<string>()
  for (const s of ordered) {
    const list = Array.isArray(s.doc.drawings) ? s.doc.drawings : []
    for (const d of list) {
      if (!isRecord(d)) continue
      if (s.pane !== 0 && !fromOtherPane(d)) continue
      const id = typeof d.id === 'string' ? d.id : null
      if (id === null) {
        drawings.push(d)
        continue
      }
      const text = stable(d)
      const before = seen.get(id)
      if (before === undefined) {
        seen.set(id, text)
        drawings.push(d)
        if (s.pane === 0) keptOfSetup.add(id)
        continue
      }
      // An exact duplicate is dropped; the same id with other content is kept as its pane's.
      if (before === text) continue
      const renamed = { ...d, id: `${id}-p${s.pane}` }
      const again = seen.get(renamed.id)
      if (again !== undefined) continue
      seen.set(renamed.id, stable(renamed))
      drawings.push(renamed)
    }
  }
  if (drawings.length === 0) return null
  const versions = ordered.map((s) => s.doc.version).filter((v) => typeof v === 'number')
  const groups = setup
    .flatMap((s) => (Array.isArray(s.doc.groups) ? s.doc.groups : []))
    .filter(isRecord)
    .map((g) => ({
      ...g,
      members: Array.isArray(g.members) ? g.members.filter((m) => keptOfSetup.has(m)) : [],
    }))
    .filter((g) => g.members.length > 0)
  const { groups: _, ...base } = setup[0]?.doc ?? {}
  return {
    ...base,
    ...(versions.length > 0 ? { version: Math.max(...(versions as number[])) } : {}),
    drawings,
    ...(groups.length > 0 ? { groups } : {}),
  }
}

/** The setup pane's state record (design 8.2), restorePane's shape. */
function stateOf(pane: SetupPane, phone: PhoneChart): DomStoreRecord {
  const { drawings: _d, alerts: _a, ...chart } = pane.chart
  const base = phone.rail ?? { favorites: [], magnet: 'off', stay: false, last: {} }
  const rail = {
    ...base,
    magnet: typeof pane.magnet === 'string' ? pane.magnet : base.magnet,
    stay: typeof pane.stay === 'boolean' ? pane.stay : base.stay,
  }
  const state = {
    version: 1,
    symbol: pane.symbol,
    exchange: pane.exchange,
    interval: pane.interval,
    chartType: pane.chartType,
    chart,
    theme: phone.theme,
    rail,
  }
  return { k: STATE_KEY, v: JSON.stringify(state) }
}

function setupOf(doc: ChartSetup, pane: SetupPane | undefined): AppliedSetup {
  const settings = isRecord(pane?.settings) ? pane.settings : null
  return {
    settings: settings && Object.keys(settings).length > 0 ? settings : null,
    customIds: { ...doc.custom_ids },
    modules: {
      indicators: doc.modules.indicators.map((m) => ({ sha256: m.sha256, file: m.file })),
      openscript: doc.modules.openscript.map((m) => ({ sha256: m.sha256, file: m.file, id: m.id })),
    },
  }
}

/** Whether a record can be stored at all: the bridge's value limit and the store's key limit. */
const storable = (r: DomStoreRecord) =>
  utf8Length(r.v) <= PROJECTION_MAX_ENTRY_BYTES && r.k.length <= MAX_DOM_KEY

/** The web's document as the widget's records (design 8). */
export function project(
  doc: ChartSetup,
  phone: PhoneChart,
  limits: ProjectionLimits = LIMITS,
): Projection {
  const panes = doc.workspace?.panes ?? []
  const pane = panes[0]
  const prefs: DomStoreRecord[] = []
  if (pane) prefs.push(stateOf(pane, phone))
  const timeframes = doc.preferences.timeframes
  if (timeframes !== undefined && timeframes !== null) {
    prefs.push({ k: TIMEFRAMES_KEY, v: JSON.stringify(timeframes) })
  }

  const candidates: ProjectedRecord[] = []
  for (const [key, sources] of sourcesOf(doc, panes)) {
    const value = merged(sources)
    if (value === null) continue
    const r = { k: DRAWINGS_PREFIX + key, v: JSON.stringify(value) }
    candidates.push({ ...r, changed: Math.max(...sources.map((s) => s.changed)), bytes: sizeOf(r) })
  }
  candidates.sort((a, b) => b.changed - a.changed || (a.k < b.k ? -1 : a.k > b.k ? 1 : 0))

  let bytes = prefs.reduce((n, r) => n + sizeOf(r), 0)
  const drawings: ProjectedRecord[] = []
  const omitted: ProjectedRecord[] = []
  let never = 0
  for (const r of candidates) {
    if (!storable(r)) never++
    else if (bytes + r.bytes > limits.maxBytes || drawings.length + 1 > limits.maxRecords) {
      omitted.push(r)
    } else {
      drawings.push(r)
      bytes += r.bytes
    }
  }
  const leftOut = never + omitted.length
  return {
    prefs,
    drawings,
    report: { leftOut, drawingsLeftOnWeb: doc.drawings_omitted + leftOut, omitted, bytes },
    setup: setupOf(doc, pane),
  }
}

/**
 * A chart opens on `inst` (design 8.5): its record, when the budget left it out, is written,
 * evicting the written records with the oldest `drawings_changed` until it fits. `write` is null
 * when there is nothing to write (already written, or no record of the web's).
 */
export function admitDrawing(
  p: Projection,
  inst: Inst,
  limits: ProjectionLimits = LIMITS,
): { projection: Projection; write: DomStoreRecord | null; evict: string[] } {
  const key = instrumentKey(inst.exchange, inst.symbol)
  const rec = key === null ? undefined : p.report.omitted.find((r) => r.k === DRAWINGS_PREFIX + key)
  if (!rec) return { projection: p, write: null, evict: [] }
  let bytes = p.report.bytes + rec.bytes
  let count = p.drawings.length + 1
  const oldestFirst = [...p.drawings].sort((a, b) => a.changed - b.changed)
  const evicted: ProjectedRecord[] = []
  while ((bytes > limits.maxBytes || count > limits.maxRecords) && oldestFirst.length > 0) {
    const out = oldestFirst.shift() as ProjectedRecord
    evicted.push(out)
    bytes -= out.bytes
    count--
  }
  const gone = new Set(evicted.map((r) => r.k))
  const drawings = [...p.drawings.filter((r) => !gone.has(r.k)), rec].sort(
    (a, b) => b.changed - a.changed,
  )
  const omitted = [...p.report.omitted.filter((r) => r.k !== rec.k), ...evicted]
  const leftOut = p.report.leftOut - 1 + evicted.length
  return {
    projection: {
      ...p,
      drawings,
      report: {
        leftOut,
        drawingsLeftOnWeb: p.report.drawingsLeftOnWeb - p.report.leftOut + leftOut,
        omitted,
        bytes,
      },
    },
    write: { k: rec.k, v: rec.v },
    evict: evicted.map((r) => r.k),
  }
}
