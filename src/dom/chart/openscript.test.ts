// OpenScript studies on the chart page (chart sync design 11.5; task M8), through the real
// openalgo-script: the generated runtime file (public/chart-runtime/openscript-0.9.0.js), loaded by
// a <script> as the WebView loads it and evaluated in this window.
import './tiers'
import { getIndicator, hasIndicator, registeredIndicators } from 'openalgo-charts'
import {
  CHART_NATIVE_PATHS,
  type ChartScriptRef,
  type DomReply,
  type DomToNative,
  type JSONValue,
} from '~/dom/bridge/protocol'
import { createDomClient } from '~/dom/web/client'
import { createFacts, parseFacts, registerScripts, wallClockReader } from './openscript'
import { filesAnswer, fixtureFile, SYNC, serveRuntime, withSubtle } from './testSync'

const { createHash } = jest.requireActual<typeof import('node:crypto')>('node:crypto')
const sha = (text: string) => createHash('sha256').update(text).digest('hex')
const REF: ChartScriptRef = SYNC.modules.openscript[0] as ChartScriptRef
const SOURCE = fixtureFile('rsi_div.oscript')
const ok = (data: JSONValue): DomReply => ({ status: 200, body: data })

/** A client over native's answers; what the page asked. */
function native(answer: (m: DomToNative) => DomReply | undefined = () => undefined) {
  const asked: DomToNative[] = []
  const client = createDomClient(async (m) => {
    const msg = m as DomToNative
    asked.push(msg)
    return answer(msg) ?? filesAnswer(msg) ?? { status: 404, body: { status: 'error' } }
  })
  return { client, asked }
}

/** A script ref whose bytes native serves from `files` (by a made-up hash). */
const ref = (stem: string, sha: string): ChartScriptRef => ({
  sha256: sha.padEnd(64, '0'),
  file: `${stem}.oscript`,
  id: `openscript:${stem}`,
})

const FACTS = {
  status: 'success',
  symbol: 'INFY',
  contractFound: true,
  instrument: {
    hasVolume: true,
    exchange: 'NSE',
    timezone: 'Asia/Kolkata',
    tickSize: 0.05,
    lotSize: 1,
    instrumentType: 'equity',
    hasOpenInterest: false,
    session: { start: '09:15', end: '15:30', days: [1, 2, 3, 4, 5] },
  },
  today: null,
}

let scripts: string[]
beforeEach(() => {
  scripts = serveRuntime()
})
afterEach(() => jest.restoreAllMocks())

test("the fixture's rsi_div.oscript compiles and registers openscript:rsi_div, which calculates", async () => {
  const { client, asked } = native()
  const before = registeredIndicators().length
  const out = await registerScripts(client, [REF], createFacts(client))
  expect(out).toEqual(
    new Map([['openscript:rsi_div', { ok: true, ids: new Set(['openscript:rsi_div']) }]]),
  )
  expect(hasIndicator('openscript:rsi_div')).toBe(true)
  expect(registeredIndicators().length).toBe(before + 1)
  const d = getIndicator('openscript:rsi_div')
  expect(d).toMatchObject({
    id: 'openscript:rsi_div',
    category: 'OpenScript',
    placement: 'pane',
    markerAnchor: 'price',
  })
  // the phone shows no source and runs no chart alerts
  expect(d).not.toHaveProperty('hasSource')
  expect(d).not.toHaveProperty('alerts')
  // the source came from native by its hash; the runtime from the page's own origin, once
  expect(asked).toEqual([
    {
      v: 1,
      kind: 'request',
      rid: expect.any(Number),
      method: 'GET',
      path: `${CHART_NATIVE_PATHS.script}${REF.sha256}`,
    },
  ])
  expect(scripts).toEqual(['/chart-runtime/openscript-0.9.0.js'])
  // no bars yet is empty columns, not the engine's refusal; then an RSI over the bars
  const store = {}
  expect(d.calc([], { len: 14 }, store, { symbol: 'INFY' } as never)).toEqual({ p0: [] })
  const bars = Array.from({ length: 30 }, (_, i) => ({
    time: 1764300600 + i * 300,
    open: 100 + i,
    high: 101 + i,
    low: 99 + i,
    close: 100 + (i % 3),
    volume: 10,
  }))
  const values = d.calc(bars, { len: 14 }, store)
  expect(values.p0).toHaveLength(30)
  expect(values.p0?.at(-1)).toEqual(expect.any(Number))
})

test('a compile error, a newer language, a refused or altered source, each its own reason; the rest register', async () => {
  const restore = withSubtle()
  try {
    const broken = SOURCE.replace('rsi(close, len)', 'rsi(close, len')
    const future = SOURCE.replace('version 1', 'version 2')
    const files: Record<string, string> = {
      [sha(broken)]: broken,
      [sha(future)]: future,
      [REF.sha256]: SOURCE,
      // served under a hash that is not its own
      ['d'.padEnd(64, '0')]: SOURCE,
    }
    const { client } = native((m) => filesAnswer(m, files))
    const refs = [
      ref('broken', sha(broken)),
      ref('future', sha(future)),
      ref('gone', 'c'),
      REF,
      ref('swapped', 'd'),
    ]
    const out = await registerScripts(client, refs, createFacts(client))
    expect(out.get('openscript:broken')).toEqual({
      ok: false,
      reason: 'script_error',
      detail: expect.stringContaining('OS1012'),
    })
    expect(out.get('openscript:future')).toEqual({
      ok: false,
      reason: 'script_newer',
      detail: 'written for language version 2; this app reads 1',
    })
    expect(out.get('openscript:gone')).toEqual({
      ok: false,
      reason: 'script_error',
      detail: 'not served by the app (404)',
    })
    expect(out.get('openscript:swapped')).toEqual({
      ok: false,
      reason: 'script_error',
      detail: 'did not arrive intact',
    })
    // the good one between them is unaffected
    expect(out.get('openscript:rsi_div')?.ok).toBe(true)
    for (const id of [
      'openscript:broken',
      'openscript:future',
      'openscript:gone',
      'openscript:swapped',
    ]) {
      expect([id, hasIndicator(id)]).toEqual([id, false])
    }
  } finally {
    restore()
  }
})

test('nothing listed loads nothing; a runtime that does not load fails each study, never the page', async () => {
  const { client, asked } = native()
  expect(await registerScripts(client, [], createFacts(client))).toEqual(new Map())
  expect(asked).toEqual([])
  expect(scripts).toEqual([])

  // a page whose runtime file does not load (fresh modules: the first test loaded it here)
  const g = window as { OpenAlgoScriptRuntime?: unknown }
  const had = g.OpenAlgoScriptRuntime
  delete g.OpenAlgoScriptRuntime
  jest.restoreAllMocks()
  jest.spyOn(HTMLScriptElement.prototype, 'src', 'set').mockImplementation(function (
    this: HTMLScriptElement,
  ) {
    queueMicrotask(() => this.dispatchEvent(new Event('error')))
  })
  try {
    let fresh = {} as typeof import('./openscript')
    jest.isolateModules(() => {
      fresh = require('./openscript')
    })
    const out = await fresh.registerScripts(client, [REF], fresh.createFacts(client))
    expect(out).toEqual(
      new Map([
        [
          'openscript:rsi_div',
          {
            ok: false,
            reason: 'script_error',
            detail: 'chart-runtime/openscript-0.9.0.js did not load',
          },
        ],
      ]),
    )
  } finally {
    g.OpenAlgoScriptRuntime = had
  }
})

test("an instrument's facts are asked once, answered from the cache, and a listener hears them", async () => {
  const facts: Array<Record<string, string> | undefined> = []
  const { client, asked } = native((m) => {
    if (m.kind !== 'request' || m.path !== CHART_NATIVE_PATHS.instrument) return undefined
    facts.push(m.query)
    return ok(FACTS as never)
  })
  const f = createFacts(client)
  const heard: string[] = []
  f.subscribe((s, x) => heard.push(`${x}:${s}`))
  expect(f.cached('INFY', 'nse')).toBeUndefined()
  expect(f.cached(' INFY ', 'NSE')).toBeUndefined()
  await new Promise((r) => setTimeout(r, 0))
  expect(f.cached('INFY', 'NSE')).toEqual({
    hasVolume: true,
    exchange: 'NSE',
    timezone: 'Asia/Kolkata',
    tickSize: 0.05,
    lotSize: 1,
    instrumentType: 'equity',
    hasOpenInterest: false,
    session: { start: '09:15', end: '15:30', days: [1, 2, 3, 4, 5] },
  })
  f.cached('INFY', 'NSE')
  expect(facts).toEqual([{ symbol: 'INFY', exchange: 'NSE' }])
  expect(heard).toEqual(['NSE:INFY'])
  // another instrument is its own request
  f.cached('TCS', 'NSE')
  expect(facts).toHaveLength(2)
  expect(asked.every((m) => m.kind === 'request' && m.method === 'GET')).toBe(true)
})

test('a failed facts request is not asked again at once; facts the engine would refuse are left out', async () => {
  const { client, asked } = native(() => ({ status: 502, body: { status: 'error' } }))
  const f = createFacts(client)
  f.cached('INFY', 'NSE')
  await new Promise((r) => setTimeout(r, 0))
  f.cached('INFY', 'NSE')
  expect(asked).toHaveLength(1)

  expect(parseFacts({ status: 'error' })).toBeUndefined()
  expect(parseFacts({ status: 'success', instrument: { exchange: 'NSE' } })).toBeUndefined()
  // a session with no zone, a bad clock, an unknown type, a lot of zero: each left behind alone
  expect(
    parseFacts({
      status: 'success',
      instrument: {
        hasVolume: false,
        session: { start: '09:15', end: '15:30' },
        instrumentType: 'bond',
        lotSize: 0,
      },
    }),
  ).toEqual({ hasVolume: false })
  expect(
    parseFacts({
      status: 'success',
      instrument: {
        hasVolume: true,
        timezone: 'Asia/Kolkata',
        session: { start: '9:15', end: '15:30' },
      },
    }),
  ).toEqual({ hasVolume: true, timezone: 'Asia/Kolkata' })
})

test("a time input's wall clock is read in the chart's zone, and a date that does not exist is refused", () => {
  const read = wallClockReader()
  // 09:15 IST is 03:45 UTC
  expect(read('2026-11-27 09:15', 'Asia/Kolkata')).toBe(Date.parse('2026-11-27T03:45:00Z') / 1000)
  expect(read('2026-11-27', '')).toBe(Date.parse('2026-11-27T00:00:00Z') / 1000)
  expect(() => read('2026-02-30 09:15', 'Asia/Kolkata')).toThrow('does not exist')
  expect(() => read('soon', 'Asia/Kolkata')).toThrow('YYYY-MM-DD HH:MM')
  expect(() => read('2026-11-27 09:15', 'Not/AZone')).toThrow('timezone')
})
