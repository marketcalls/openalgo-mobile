// The projection (chart sync design 8): every rule against the shared fixture, which
// test/fixtures/chartSync/README.md says each part of covers.
import { WIDGET_KEYS } from '../../../test/fixtures/chartKeys'
import fixture from '../../../test/fixtures/chartSync/state-reply.json'
import { PROJECTION_MAX_BYTES, PROJECTION_MAX_ENTRY_BYTES } from './contract'
import {
  admitDrawing,
  DRAWINGS_PREFIX,
  instrumentKey,
  type PhoneChart,
  project,
  STATE_KEY,
  TIMEFRAMES_KEY,
  widgetInstrumentKey,
} from './project'
import { type ChartSetup, ChartSetupSchema } from './schemas'

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T
const parse = (d: unknown): ChartSetup => ChartSetupSchema.parse(d)
const DOC = parse(fixture.data)
const PHONE: PhoneChart = {
  theme: 'light',
  rail: {
    favorites: ['trend-line', 'horizontal-line'],
    magnet: 'off',
    stay: true,
    last: { lines: 'ray' },
  },
}
const recordValue = (records: { k: string; v: string }[], k: string) => {
  const r = records.find((x) => x.k === k)
  return r ? (JSON.parse(r.v) as Record<string, unknown>) : undefined
}
const KEY = {
  nifty: `${DRAWINGS_PREFIX}NSE_INDEX:NIFTY`,
  infy: `${DRAWINGS_PREFIX}NSE:INFY`,
  mm: `${DRAWINGS_PREFIX}NSE:M%26M`,
  sbin: `${DRAWINGS_PREFIX}NSE:SBIN`,
}

describe('keys', () => {
  test("the widget's own keys", () => {
    expect(STATE_KEY).toBe(WIDGET_KEYS.state)
    expect(TIMEFRAMES_KEY).toBe(WIDGET_KEYS.timeframes)
    expect(`${DRAWINGS_PREFIX}NSE:INFY`).toBe(WIDGET_KEYS.drawings)
  })

  test('rebuilt as the widget keys an instrument: decoded, the symbol in capitals, encoded again', () => {
    // openalgo-charts instrumentDrawingsKey (src/draw/instrument-drawings.ts:273-278) encodes each
    // part with encodeURIComponent, and the widget upper-cases its symbol (widget.ts:767).
    expect(widgetInstrumentKey('NSE:M%26M')).toBe('NSE:M%26M')
    expect(widgetInstrumentKey('NSE:m%26m')).toBe('NSE:M%26M')
    expect(widgetInstrumentKey('NSE:infy')).toBe('NSE:INFY')
    expect(widgetInstrumentKey('NSE_INDEX:NIFTY')).toBe('NSE_INDEX:NIFTY')
    expect(widgetInstrumentKey('BAJAJ-AUTO')).toBe('BAJAJ-AUTO')
    expect(widgetInstrumentKey('NSE:%E0%A4')).toBeNull()
    expect(widgetInstrumentKey('NSE:')).toBeNull()
    expect(instrumentKey('NSE', 'm&m')).toBe('NSE:M%26M')
    expect(instrumentKey('NSE', ' INFY ')).toBe('NSE:INFY')
  })
})

describe('the state (8.2)', () => {
  test('from the setup pane (panes[0], whatever activePaneId says), with the phone theme and rail', () => {
    expect(DOC.workspace?.activePaneId).toBe('p1')
    const p = project(DOC, PHONE)
    const state = recordValue(p.prefs, STATE_KEY)
    expect(state).toEqual({
      version: 1,
      symbol: 'NIFTY',
      exchange: 'NSE_INDEX',
      interval: '5m',
      chartType: 'candlestick',
      chart: fixture.data.workspace.panes[0]?.chart,
      theme: 'light',
      rail: {
        favorites: ['trend-line', 'horizontal-line'],
        last: { lines: 'ray' },
        magnet: 'weak',
        stay: false,
      },
    })
  })

  test("the pane's chart without drawings or alerts; volume, comparisons and layout unused", () => {
    const d = clone(fixture.data)
    const chart = d.workspace.panes[0]?.chart as Record<string, unknown>
    chart.drawings = { drawings: [] }
    chart.alerts = { alerts: [] }
    const state = recordValue(project(parse(d), PHONE).prefs, STATE_KEY) as Record<string, unknown>
    expect(Object.keys(state.chart as object).sort()).toEqual(['grid', 'indicators', 'version'])
    for (const k of ['volume', 'comparisons', 'comparisonMode', 'layout', 'sync', 'settings']) {
      expect(state).not.toHaveProperty(k)
    }
  })

  test('a phone with no rail yet: the pane magnet and stay over the empty rail', () => {
    const state = recordValue(project(DOC, { theme: 'dark', rail: null }).prefs, STATE_KEY)
    expect(state).toMatchObject({
      theme: 'dark',
      rail: { favorites: [], magnet: 'weak', stay: false, last: {} },
    })
  })

  test('no workspace (revision 0): no state record', () => {
    const d = clone(fixture.data) as unknown as Record<string, unknown>
    d.workspace = null
    expect(recordValue(project(parse(d), PHONE).prefs, STATE_KEY)).toBeUndefined()
  })
})

describe('the interval favourites (8.4)', () => {
  test('preferences.timeframes as it is; absent, no record', () => {
    expect(recordValue(project(DOC, PHONE).prefs, TIMEFRAMES_KEY)).toEqual(
      fixture.data.preferences.timeframes,
    )
    const d = clone(fixture.data) as unknown as Record<string, unknown>
    d.preferences = {}
    expect(recordValue(project(parse(d), PHONE).prefs, TIMEFRAMES_KEY)).toBeUndefined()
  })
})

describe('the drawings (8.1, 8.3)', () => {
  const p = project(DOC, PHONE)

  test('every instrument once, keyed as the widget keys it; the emptied NSE:SBIN writes nothing', () => {
    expect(p.drawings.map((r) => r.k).sort()).toEqual([KEY.infy, KEY.mm, KEY.nifty].sort())
    expect(p.drawings.find((r) => r.k === KEY.sbin)).toBeUndefined()
  })

  test("the setup pane's drawings, then other panes' price-pane ones not fixed to the screen", () => {
    const infy = recordValue(p.drawings, KEY.infy) as { drawings: Record<string, unknown>[] }
    // p0's dshared, p1's dshared at another price (the clash, suffixed with p1's index), p1's d7;
    // p1's d5 (a study pane) and d6 (fixed to the screen) stay on the web
    expect(infy.drawings.map((d) => d.id)).toEqual(['dshared', 'dshared-p1', 'd7'])
    expect(infy.drawings[1]?.points).toEqual([{ time: 1764300600, price: 1530 }])
    expect(infy.drawings[0]?.points).toEqual([{ time: 1764300600, price: 1520 }])
  })

  test('an exact duplicate is dropped; groups only from the setup pane, members it kept', () => {
    const nifty = recordValue(p.drawings, KEY.nifty) as {
      drawings: { id: string }[]
      groups: { id: string; members: string[] }[]
    }
    expect(nifty.drawings.map((d) => d.id)).toEqual(['d1'])
    expect(nifty.groups).toEqual([{ id: 'g1', name: 'Levels', members: ['d1'] }])
    const d = clone(fixture.data)
    const g = d.drawings.grid.p0['NSE_INDEX:NIFTY'] as { groups: { members: string[] }[] }
    g.groups = [{ id: 'g2', name: 'Gone', members: ['d-gone'] } as never]
    const out = recordValue(project(parse(d), PHONE).drawings, KEY.nifty) as Record<string, unknown>
    expect(out).not.toHaveProperty('groups')
  })

  test("the document's version is the highest of its sources", () => {
    expect(recordValue(p.drawings, KEY.mm)).toMatchObject({ version: 3, drawings: [{ id: 'd3' }] })
    const d = clone(fixture.data)
    ;(d.drawings.grid.p1['NSE:INFY'] as { version: number }).version = 3
    expect(recordValue(project(parse(d), PHONE).drawings, KEY.infy)).toMatchObject({ version: 3 })
  })

  test("the on-screen context's entry wins, grid fills an instrument it lacks", () => {
    const d = clone(fixture.data) as typeof fixture.data & Record<string, unknown>
    d.workspace_context = 'ws:0123456789abcdef'
    const ws = {
      p0: {
        'NSE:INFY': {
          version: 2,
          drawings: [
            { id: 'w1', tool: 'horizontal-line', points: [{ time: 1, price: 1 }], paneIndex: 0 },
          ],
        },
      },
    }
    ;(d.drawings as Record<string, unknown>)['ws:0123456789abcdef'] = ws
    const out = project(parse(d), PHONE)
    const infy = recordValue(out.drawings, KEY.infy) as { drawings: { id: string }[] }
    // p0's INFY from the workspace, p1's INFY from grid (the workspace has none for p1)
    expect(infy.drawings.map((x) => x.id)).toEqual(['w1', 'dshared', 'd7'])
    // NIFTY is only in grid: grid fills it
    expect(recordValue(out.drawings, KEY.nifty)).toMatchObject({ drawings: [{ id: 'd1' }] })
  })

  test('written newest drawings_changed first (the latest of its sources)', () => {
    // NIFTY 28 Nov 11:12 (p0), INFY 28 Nov 10:00 (p1's), M&M 25 Nov
    expect(p.drawings.map((r) => r.k)).toEqual([KEY.nifty, KEY.infy, KEY.mm])
  })
})

describe('the budget (8.5)', () => {
  const size = (r: { k: string; v: string }) => Buffer.byteLength(r.k) + Buffer.byteLength(r.v)

  test('the full budget holds the fixture; nothing is left on the web but what the server left', () => {
    const p = project(DOC, PHONE)
    expect(p.report).toMatchObject({ leftOut: 0, drawingsLeftOnWeb: 0 })
    const d = clone(fixture.data)
    d.drawings_omitted = 3
    expect(project(parse(d), PHONE).report.drawingsLeftOnWeb).toBe(3)
  })

  test('past the byte or the record limit, the oldest are left out and counted', () => {
    const full = project(DOC, PHONE)
    const prefs = full.prefs.reduce((n, r) => n + size(r), 0)
    const [nifty, infy] = full.drawings
    if (!nifty || !infy) throw new Error('fixture')
    const tight = project(DOC, PHONE, {
      maxBytes: prefs + size(nifty) + size(infy),
      maxRecords: 1800,
    })
    expect(tight.drawings.map((r) => r.k)).toEqual([KEY.nifty, KEY.infy])
    expect(tight.report).toMatchObject({ leftOut: 1, drawingsLeftOnWeb: 1 })
    expect(tight.report.omitted.map((r) => r.k)).toEqual([KEY.mm])
    const one = project(DOC, PHONE, { maxBytes: PROJECTION_MAX_BYTES, maxRecords: 1 })
    expect(one.drawings.map((r) => r.k)).toEqual([KEY.nifty])
    expect(one.report.leftOut).toBe(2)
  })

  test('a record over 1,000,000 bytes is never written, nor admitted later', () => {
    const d = clone(fixture.data)
    const big = d.drawings.grid.p0['NSE:INFY'] as { drawings: Record<string, unknown>[] }
    big.drawings[0] = {
      ...big.drawings[0],
      text: { value: 'x'.repeat(PROJECTION_MAX_ENTRY_BYTES) },
    }
    const p = project(parse(d), PHONE)
    expect(p.drawings.map((r) => r.k)).toEqual([KEY.nifty, KEY.mm])
    expect(p.report.leftOut).toBe(1)
    expect(p.report.omitted).toEqual([])
    expect(admitDrawing(p, { exchange: 'NSE', symbol: 'INFY' }).write).toBeNull()
  })

  test('the opened instrument is always written, evicting the oldest written', () => {
    const full = project(DOC, PHONE)
    const prefs = full.prefs.reduce((n, r) => n + size(r), 0)
    const [nifty, infy, mm] = full.drawings
    if (!nifty || !infy || !mm) throw new Error('fixture')
    const limits = { maxBytes: prefs + size(nifty) + size(infy), maxRecords: 1800 }
    const tight = project(DOC, PHONE, limits)
    const a = admitDrawing(tight, { exchange: 'NSE', symbol: 'm&m' }, limits)
    expect(a.write?.k).toBe(KEY.mm)
    expect(a.write?.v).toBe(mm.v)
    // INFY is the oldest written (28 Nov 10:00); M&M fits once it goes
    expect(a.evict).toEqual([KEY.infy])
    expect(a.projection.drawings.map((r) => r.k).sort()).toEqual([KEY.mm, KEY.nifty].sort())
    expect(a.projection.report.omitted.map((r) => r.k)).toEqual([KEY.infy])
    // written already, or on no record: nothing to do
    expect(admitDrawing(a.projection, { exchange: 'NSE', symbol: 'M&M' }, limits).write).toBeNull()
    expect(admitDrawing(a.projection, { exchange: 'NSE', symbol: 'TCS' }, limits).write).toBeNull()
  })
})

test("the setup the page is told: the pane's flat settings, custom_ids and the manifest", () => {
  const p = project(DOC, PHONE)
  expect(p.setup).toEqual({
    settings: { 'canvas.grid.vertLines': false },
    customIds: { vwap_bands: 'vwap_bands.js', ema: 'my_ema.js', oi_feed: 'oi_feed.js' },
    modules: {
      indicators: [
        {
          sha256: '1703d8b7439d03fa214d81899c1a95ddea591bbeee6d72d9c7c61400e6163473',
          file: 'vwap_bands.js',
        },
      ],
      openscript: [
        {
          sha256: '9d4bbd0bd662f403e86258a93bc1957879c9334de57192f88202948f62185f31',
          file: 'rsi_div.oscript',
          id: 'openscript:rsi_div',
        },
      ],
    },
  })
  const d = clone(fixture.data)
  ;(d.workspace.panes[0] as { settings: object }).settings = {}
  expect(project(parse(d), PHONE).setup.settings).toBeNull()
})

test('pure: the document it is given is not changed', () => {
  const d = clone(fixture.data)
  const before = JSON.stringify(d)
  project(parse(d), PHONE)
  expect(JSON.stringify(d)).toBe(before)
})
