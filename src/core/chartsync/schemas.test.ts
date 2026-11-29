// The envelope check (chart sync design 7.1): the shape only, and never strict, so a field the
// server adds within version 1 passes through at every level.
import fixture from '../../../test/fixtures/chartSync/state-reply.json'
import { ChartSetupSchema, ModuleManifestSchema, StateReplySchema } from './schemas'

const DATA = fixture.data
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T
const ok = (d: unknown) => ChartSetupSchema.safeParse(d).success

const EMPTY = {
  format: 'openalgo.chart-setup',
  version: 1,
  store_id: null,
  revision: 0,
  saved_at: null,
  writer: null,
  workspace_context: null,
  workspace: null,
  drawings: {},
  drawings_changed: {},
  drawings_omitted: 0,
  preferences: {},
  custom_ids: {},
  modules: { indicators: [], openscript: [], skipped: [] },
}

test('the shared example and revision 0 (nothing saved yet) are accepted', () => {
  expect(ok(DATA)).toBe(true)
  expect(ok(EMPTY)).toBe(true)
  expect(StateReplySchema.safeParse(fixture).success).toBe(true)
})

test('unknown fields pass through at every level, never refused', () => {
  const d = clone(DATA) as Record<string, unknown> & typeof DATA
  ;(d as Record<string, unknown>).added_in_v1 = { x: 1 }
  ;(d.workspace as Record<string, unknown>).later = true
  ;(d.workspace.panes[0] as Record<string, unknown>).newField = [1]
  ;(d.workspace.panes[0]?.chart as Record<string, unknown>).other = 'x'
  ;(d.modules as Record<string, unknown>).fonts = []
  ;(d.modules.indicators[0] as Record<string, unknown>).signed = 'y'
  const r = ChartSetupSchema.safeParse(d)
  expect(r.success).toBe(true)
  const out = r.data as unknown as Record<string, Record<string, unknown>>
  expect(out.added_in_v1).toEqual({ x: 1 })
  expect(out.workspace?.later).toBe(true)
  expect((out.modules?.indicators as Record<string, unknown>[] | undefined)?.[0]?.signed).toBe('y')
})

test('the fields it checks', () => {
  const bad = (patch: (d: typeof EMPTY & Record<string, unknown>) => void) => {
    const d = clone(EMPTY) as typeof EMPTY & Record<string, unknown>
    patch(d)
    return ok(d)
  }
  expect(bad((d) => (d.store_id = 'xyz' as never))).toBe(false)
  expect(bad((d) => (d.store_id = '7F3A9C01B2D4E6F8' as never))).toBe(false)
  expect(bad((d) => (d.store_id = '7f3a9c01b2d4e6f8' as never))).toBe(true)
  expect(bad((d) => (d.revision = -1))).toBe(false)
  expect(bad((d) => (d.revision = 1.5))).toBe(false)
  expect(bad((d) => (d.version = '1' as never))).toBe(false)
  expect(bad((d) => (d.format = 1 as never))).toBe(false)
  expect(bad((d) => (d.drawings = { grid: { p0: [] } } as never))).toBe(false)
  expect(bad((d) => (d.drawings = { grid: { p0: { 'NSE:X': {} } } } as never))).toBe(true)
  expect(bad((d) => (d.drawings_omitted = -1))).toBe(false)
  expect(bad((d) => (d.custom_ids = { a: 1 } as never))).toBe(false)
  const many = Object.fromEntries(Array.from({ length: 513 }, (_, i) => [`id${i}`, 'x.js']))
  expect(bad((d) => (d.custom_ids = many as never))).toBe(false)
  delete (many as Record<string, string>).id0
  expect(bad((d) => (d.custom_ids = many as never))).toBe(true)
  expect(bad((d) => delete (d as Record<string, unknown>).modules)).toBe(false)
})

test('the workspace: null, or up to 16 panes with the fields the projection reads', () => {
  const pane = DATA.workspace.panes[0]
  const withPanes = (panes: unknown[]) => ok({ ...EMPTY, revision: 1, workspace: { panes } })
  expect(withPanes([pane])).toBe(true)
  expect(withPanes(Array.from({ length: 16 }, () => pane))).toBe(true)
  expect(withPanes(Array.from({ length: 17 }, () => pane))).toBe(false)
  for (const k of ['id', 'symbol', 'exchange', 'interval', 'chartType', 'chart']) {
    const { [k as keyof typeof pane]: _, ...rest } = pane
    expect([k, withPanes([rest])]).toEqual([k, false])
  }
  expect(withPanes([{ ...pane, chart: 'x' }])).toBe(false)
  expect(ok({ ...EMPTY, workspace: { panes: 'x' } })).toBe(false)
})

test('the manifest: 64 lower-case hex hashes, at most 64 per kind, openscript:<stem> ids', () => {
  const m = DATA.modules
  expect(ModuleManifestSchema.safeParse(m).success).toBe(true)
  const ind = m.indicators[0]
  const os = m.openscript[0]
  const check = (patch: Record<string, unknown>) =>
    ModuleManifestSchema.safeParse({ ...m, ...patch }).success
  expect(check({ indicators: [{ ...ind, sha256: ind?.sha256.toUpperCase() }] })).toBe(false)
  expect(check({ indicators: [{ ...ind, sha256: 'ab' }] })).toBe(false)
  expect(check({ indicators: Array.from({ length: 64 }, () => ind) })).toBe(true)
  expect(check({ indicators: Array.from({ length: 65 }, () => ind) })).toBe(false)
  expect(check({ openscript: Array.from({ length: 65 }, () => os) })).toBe(false)
  expect(check({ openscript: [{ ...os, id: 'rsi_div' }] })).toBe(false)
  expect(check({ openscript: [{ ...os, id: 'openscript:' }] })).toBe(false)
  expect(check({ skipped: [{ file: 'x.js', reason: 'a_new_reason' }] })).toBe(true)
  expect(check({ skipped: [{ reason: 'too_large' }] })).toBe(false)
})
