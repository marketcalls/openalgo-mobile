// Custom JavaScript indicators in a worker (chart sync design 11.6; task M9). jsdom has no Worker:
// testSync.ts's fake runs the real worker source (public/chart-runtime/indicator-worker-2.7.5.js,
// served as the page's <script>) in a vm context of its own, with no document, window or peer
// connection, and fetch, XMLHttpRequest and import() failing as the chart policy makes them, or
// succeeding as without the policy. The studies are drawn on a real widget.
import './tiers'
import { getIndicator, hasIndicator, type IndicatorApi as Study } from 'openalgo-charts'
import { createWidget, type Widget } from 'openalgo-charts/widget'
import {
  CHART_NATIVE_PATHS,
  type ChartInit,
  type ChartModuleRef,
  type ChartScriptRef,
  type ChartSetupInit,
  type DomReply,
  type DomToNative,
} from '~/dom/bridge/protocol'
import { createDomClient } from '~/dom/web/client'
import { CALC_MS, declared, loadCustomModules, START_MS, valuesError } from './customModules'
import { FILES_AT_ONCE } from './nativeFile'
import { createFacts, registerScripts } from './openscript'
import { stubCanvas } from './testCanvas'
import {
  byHash,
  type FakeWorker,
  fakeWorkers,
  filesAnswer,
  fixtureFile,
  fixtureSetup,
  liveBlobs,
  SYNC,
  serveRuntime,
  withSubtle,
  workerDeps,
} from './testSync'
import { widgetOptions } from './widgetOptions'

const { createHash } = jest.requireActual<typeof import('node:crypto')>('node:crypto')
const sha = (text: string) => createHash('sha256').update(text).digest('hex')

const VWAP = SYNC.modules.indicators[0] as ChartModuleRef

/** A module of `body` (an `export default` function's source), and its ref. */
const mod = (file: string, text: string) => ({ ref: { file, sha256: sha(text) }, text })

/** A setup with custom JavaScript on and these modules; native serves their bytes. */
function world(
  modules: Array<{ ref: ChartModuleRef; text: string }>,
  o: { customJs?: boolean } = {},
) {
  const files: Record<string, string> = Object.fromEntries(
    modules.map((m) => [m.ref.sha256, m.text]),
  )
  const asked: DomToNative[] = []
  const client = createDomClient(async (m) => {
    const msg = m as DomToNative
    asked.push(msg)
    return (
      filesAnswer(msg, files) ?? ({ status: 404, body: { status: 'error' } } satisfies DomReply)
    )
  })
  const setup: ChartSetupInit = {
    ...fixtureSetup({ customJs: o.customJs ?? true }),
    modules: { indicators: modules.map((m) => m.ref), openscript: [] },
  }
  return { client, setup, asked }
}

const indicator = (id: string, calc: string, extra = '') => `export default function (api) {
  api.registerIndicator({
    id: '${id}', name: '${id}', placement: 'pane', inputs: [{ key: 'n', type: 'number', label: 'N', default: 2 }],
    plots: [{ key: 'v', type: 'line' }], ${extra}
    calc(bars, settings) { ${calc} },
  })
}`

/** Bars a feed serves: `n` closed 5-minute candles up to now. */
function bars(n: number) {
  const last = Math.floor(Date.now() / 300_000) * 300 - 300
  return Array.from({ length: n }, (_, i) => {
    const k = n - 1 - i
    return {
      time: last - 300 * k,
      open: 100 + i,
      high: 103 + i,
      low: 98 + i,
      close: 101 + i,
      volume: 10,
    }
  })
}
const INIT: ChartInit = {
  inst: { exchange: 'NSE', symbol: 'INFY' },
  intervals: ['5m'],
  calendars: {},
  meta: null,
  ltp: null,
  polling: false,
}
const widgets: Widget[] = []
async function chartWith(id: string, settings: Record<string, unknown> = {}) {
  const container = document.createElement('div')
  document.body.append(container)
  const w = createWidget(
    container,
    widgetOptions(INIT, {
      scheme: 'dark',
      feed: { getBars: async () => bars(20) },
      storage: { entries: async () => [], setItem: async () => {}, removeItem: async () => {} },
    }),
  )
  widgets.push(w)
  await w.ready
  const study = w.chart.addIndicator(id, settings)
  return { w, study }
}
async function until(check: () => unknown, ms = 4000) {
  const end = Date.now() + ms
  while (!check()) {
    if (Date.now() > end) throw new Error('until timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}

let restoreCanvas: () => void
let runtimeAsked: string[]
beforeAll(() => {
  restoreCanvas = stubCanvas()
})
afterAll(() => restoreCanvas())
beforeEach(() => {
  runtimeAsked = serveRuntime()
  fakeWorkers.reset()
})
afterEach(() => {
  for (const w of widgets.splice(0)) w.destroy()
  document.body.innerHTML = ''
  jest.useRealTimers()
  jest.restoreAllMocks()
})

test('the fixture module registers an asynchronous study whose values come from its worker', async () => {
  const { client, setup, asked } = world([{ ref: VWAP, text: fixtureFile('vwap_bands.js') }])
  const js = await loadCustomModules(client, setup, workerDeps())
  expect(js.probe).toBe('ok')
  expect(js.modules).toEqual(
    new Map([['vwap_bands.js', { ok: true, ids: new Set(['vwap_bands']) }]]),
  )
  // the runtime from the page's own origin; the bytes from native, by hash, never fetched
  expect(runtimeAsked).toEqual(['/chart-runtime/indicator-worker-2.7.5.js'])
  expect(asked.map((m) => (m.kind === 'request' ? m.path : m.kind))).toEqual([
    `${CHART_NATIVE_PATHS.module}${VWAP.sha256}`,
  ])
  // one worker, which ran the probe first and then the module; every blob URL revoked once used
  expect(fakeWorkers.all).toHaveLength(1)
  expect(liveBlobs()).toEqual([])
  // registered in the page as a study with an external lifecycle (createTier2Indicator)
  const d = getIndicator('vwap_bands')
  expect(d).toMatchObject({
    id: 'vwap_bands',
    name: 'VWAP Bands (fixture)',
    category: 'Custom',
    placement: 'onchart',
  })
  expect(typeof d.attach).toBe('function')
  const { study } = await chartWith('vwap_bands', { width: 1 })
  await until(() => study.dataStatus()?.state === 'ready')
  const want = bars(20).map((b) => ((b.high + b.low + b.close) / 3) * 1.01)
  expect(study.values().upper?.length).toBe(20)
  for (const [i, v] of (study.values().upper ?? []).entries()) {
    expect(v).toBeCloseTo(want[i] as number, 9)
  }
  // what the worker computed, never code: the page holds no function of the module
  expect(js.failures()).toEqual([])
  await js.settled()
  js.dispose()
  expect(fakeWorkers.all.every((w) => w.terminated)).toBe(true)
})

test('each broken module is refused with its reason, and the others still load', async () => {
  const modules = [
    mod('nodefault.js', 'export const nothing = 1'),
    mod('throws.js', "export default function () { throw new Error('boom') }"),
    mod('silent.js', 'export default function () {}'),
    mod('dom.js', "export default function () { document.title = 'mine' }"),
    mod('net.js', "export default function () { fetch('https://example.invalid/') }"),
    mod('hook.js', indicator('hooked', 'return { v: bars.map(() => 1) }', 'draws: () => [],')),
    mod(
      'badinput.js',
      indicator('badinput', 'return {}').replace("type: 'number'", "type: 'symbol'"),
    ),
    { ref: VWAP, text: fixtureFile('vwap_bands.js') },
    // native's bytes are not the ones the hash names
    {
      ref: { file: 'swapped.js', sha256: sha('something else') },
      text: indicator('swapped', 'return {}'),
    },
  ]
  const restore = withSubtle()
  try {
    const { client, setup } = world(modules)
    const js = await loadCustomModules(client, setup, workerDeps())
    expect(js.probe).toBe('ok')
    const outcome = Object.fromEntries(js.modules)
    expect(outcome).toEqual({
      'nodefault.js': {
        ok: false,
        reason: 'module_failed',
        detail: 'module has no default-exported function',
      },
      'throws.js': { ok: false, reason: 'module_failed', detail: 'boom' },
      'silent.js': {
        ok: false,
        reason: 'module_failed',
        detail: 'module never called registerIndicator',
      },
      'dom.js': { ok: false, reason: 'not_allowed', detail: 'document is not defined' },
      'net.js': {
        ok: false,
        reason: 'not_allowed',
        detail: 'fetch is not allowed in a chart indicator on the phone',
      },
      'hook.js': {
        ok: false,
        reason: 'not_allowed',
        detail: 'hooked uses draws, which runs on the chart itself',
      },
      'badinput.js': {
        ok: false,
        reason: 'module_failed',
        detail: "input 'n' has unsupported type 'symbol'",
      },
      'vwap_bands.js': { ok: true, ids: new Set(['vwap_bands']) },
      'swapped.js': { ok: false, reason: 'module_failed', detail: 'did not arrive intact' },
    })
    expect(hasIndicator('hooked')).toBe(false)
    // one worker per module that arrived, each of a failed module terminated
    expect(fakeWorkers.all).toHaveLength(8)
    expect(fakeWorkers.all.filter((w) => !w.terminated)).toHaveLength(1)
    js.dispose()
  } finally {
    restore()
  }
})

test('a calculation that throws, runs past 2 s, or gives values the page refuses: the study errs and is reported', async () => {
  const modules = [
    mod('throwcalc.js', indicator('throwcalc', "throw new Error('no values')")),
    mod('short.js', indicator('short', 'return { v: [1] }')),
    mod('text.js', indicator('text', "return { v: bars.map(() => 'x') }")),
    mod('object.js', indicator('object', 'return { v: bars.map(() => ({ n: 1 })) }')),
    mod('fine.js', indicator('fine', 'return { v: bars.map((b) => b.close * settings.n) }')),
    mod(
      'slow.js',
      indicator(
        'slow',
        `const end = Date.now() + ${CALC_MS + 150}; while (Date.now() < end) {} return { v: bars.map(() => 1) }`,
      ),
    ),
  ]
  const { client, setup } = world(modules)
  const js = await loadCustomModules(client, setup, workerDeps())
  expect([...js.modules.values()].every((o) => o.ok)).toBe(true)
  const ids = ['throwcalc', 'short', 'text', 'object', 'fine']
  const studies = await Promise.all(ids.map((id) => chartWith(id, { n: 2 })))
  const status = (i: number) => studies[i]?.study.dataStatus()?.state
  const settledAll = () => ids.every((_, i) => ['ready', 'error'].includes(String(status(i))))
  await until(settledAll, 6000)
  await js.settled()
  expect(ids.map((_, i) => status(i))).toEqual(['error', 'error', 'error', 'error', 'ready'])
  expect(studies[4]?.study.values().v?.at(-1)).toBe((bars(20).at(-1)?.close ?? 0) * 2)
  // a worker busy past 2 s (on this one thread it blocks everything, so on its own)
  const { study: slow } = await chartWith('slow', { n: 2 })
  await until(() => slow.dataStatus()?.state === 'error', 6000)
  expect(js.failures()).toEqual([
    { id: 'throwcalc', reason: 'module_failed', file: 'throwcalc.js', detail: 'no values' },
    {
      id: 'short',
      reason: 'module_failed',
      file: 'short.js',
      detail: "column 'v' returned 1 values for 20 bars",
    },
    {
      id: 'text',
      reason: 'module_failed',
      file: 'text.js',
      detail: "column 'v' holds x, not a finite number or null",
    },
    {
      id: 'object',
      reason: 'module_failed',
      file: 'object.js',
      detail: "column 'v' holds [object Object], not a finite number or null",
    },
    { id: 'slow', reason: 'module_failed', file: 'slow.js', detail: 'a calculation ran past 2 s' },
  ])
  // the slow one's worker is gone, and every later calculation of it fails at once
  expect(fakeWorkers.all[5]?.terminated).toBe(true)
  expect(fakeWorkers.all.filter((w) => w.terminated)).toHaveLength(1)
  js.dispose()
}, 15_000)

// The library's helpers (sma, rsi, stdev, highest...) give NaN for the bars before their window
// fills, and the web draws those bars as gaps: the worker posts a number that is not finite as
// null, so an ordinary indicator built on them draws as on the web.
test("a helper's warm-up NaN, and any number not finite, is a gap, as the web draws it", async () => {
  const modules = [
    mod(
      'warm.js',
      indicator('warm', 'return { v: api.sma(bars.map((b) => b.close), settings.n) }'),
    ),
    mod(
      'odd.js',
      indicator(
        'odd',
        'return { v: bars.map((b, i) => [NaN, Infinity, -Infinity][i] ?? b.close) }',
      ),
    ),
  ]
  const { client, setup } = world(modules)
  const js = await loadCustomModules(client, setup, workerDeps())
  expect([...js.modules.values()].every((o) => o.ok)).toBe(true)
  const [warm, odd] = await Promise.all([chartWith('warm', { n: 3 }), chartWith('odd')])
  const ready = () => [warm, odd].every((c) => c?.study.dataStatus()?.state === 'ready')
  await until(ready)
  const closes = bars(20).map((b) => b.close)
  const sma3 = closes.map((_, i) =>
    i < 2 ? null : ((closes[i - 2] ?? 0) + (closes[i - 1] ?? 0) + (closes[i] ?? 0)) / 3,
  )
  expect(warm.study.values().v).toEqual(sma3)
  expect(odd.study.values().v).toEqual([null, null, null, ...closes.slice(3)])
  expect(js.failures()).toEqual([])
  js.dispose()
})

// `ready` waits on settled() for the first calculation of each custom study; the widget aborts a
// calculation in flight on any key change (an input, the symbol, the interval), on a history
// revision that is not a prepend, and when the study goes. An aborted one settles its waiter too,
// or the page never posts `ready` and the screen fails the chart after CHART_READY_TIMEOUT_MS.
test.each([
  ['an input changes', (study: Study) => study.setSettings({ n: 3 })],
  ['the study is removed', (study: Study) => study.remove()],
])('a calculation aborted in flight as %s still settles what waits on it', async (_what, cut) => {
  const { client, setup } = world([
    mod('cut.js', indicator('cut', 'return { v: bars.map((b) => b.close * settings.n) }')),
  ])
  const js = await loadCustomModules(client, setup, workerDeps())
  const worker = fakeWorkers.all[0] as FakeWorker
  const post = worker.postMessage.bind(worker)
  const sent: unknown[] = []
  let posted = () => {}
  const calcPosted = new Promise<void>((r) => {
    posted = r
  })
  jest.spyOn(worker, 'postMessage').mockImplementation((m: unknown) => {
    sent.push(m)
    post(m)
    if ((m as { t?: unknown }).t === 'calc') posted()
  })
  const { study } = await chartWith('cut', { n: 2 })
  // the worker has the calculation and has not answered it
  await calcPosted
  const waiting = js.settled().then(() => 'settled')
  cut(study)
  // the worker was told: the first calculation is cancelled
  expect(sent).toContainEqual({ t: 'cancel', rid: (sent[0] as { rid: number }).rid })
  const stuck = new Promise((r) => setTimeout(() => r('stuck'), 500))
  expect(await Promise.race([waiting, stuck])).toBe('settled')
  // an abort is no failure
  expect(js.failures()).toEqual([])
  js.dispose()
})

// The page asks native for every listed file while it registers the trader's code, scripts and
// modules at once (ChartDom.tsx registerCode), and the chart's request router answers one request
// beyond its 8 in flight with 429 at once (dom/gateway/requests.ts MAX_DOM_INFLIGHT): with more
// than 8 files, the later ones must still arrive.
test('more files than the chart router takes in flight all arrive, scripts and modules together', async () => {
  const modules = Array.from({ length: 9 }, (_, i) =>
    mod(`many${i}.js`, indicator(`many${i}`, 'return { v: bars.map((b) => b.close) }')),
  )
  const { setup } = world(modules)
  const script = SYNC.modules.openscript[0] as ChartScriptRef
  const scripts = Array.from({ length: 9 }, (_, i) => ({
    ...script,
    id: `openscript:many${i}`,
    file: `many${i}.oscript`,
  }))
  const files = { ...Object.fromEntries(modules.map((m) => [m.ref.sha256, m.text])), ...byHash() }
  let inFlight = 0
  let most = 0
  const client = createDomClient(async (m) => {
    const msg = m as DomToNative
    if (msg.kind !== 'request') return { status: 404, body: null }
    // the router's cap: one more is 429 at once and sends nothing
    if (inFlight >= 8) return { status: 429, body: { status: 'error', code: 'TOO_MANY' } }
    inFlight++
    most = Math.max(most, inFlight)
    try {
      await new Promise((r) => setTimeout(r, 5))
      return filesAnswer(msg, files) ?? { status: 404, body: { status: 'error' } }
    } finally {
      inFlight--
    }
  })
  const [registered, js] = await Promise.all([
    registerScripts(client, scripts, createFacts(client)),
    loadCustomModules(client, setup, workerDeps()),
  ])
  expect([...registered.values()]).toEqual(scripts.map((s) => ({ ok: true, ids: new Set([s.id]) })))
  expect([...js.modules.values()]).toEqual(
    modules.map((_, i) => ({ ok: true, ids: new Set([`many${i}`]) })),
  )
  expect(most).toBeLessThanOrEqual(FILES_AT_ONCE)
  js.dispose()
})

test("a first module native does not serve leaves no worker behind: the probe's ends", async () => {
  const gone = mod('gone.js', indicator('gone', 'return {}'))
  const { client, setup } = world([gone])
  // native serves nothing under that hash (the file changed on OpenAlgo)
  const refusing = createDomClient(async (m) => {
    const msg = m as DomToNative
    return msg.kind === 'request' ? { status: 404, body: { status: 'error' } } : client.call(msg)
  })
  const js = await loadCustomModules(refusing, setup, workerDeps())
  expect(js.probe).toBe('ok')
  expect(js.modules.get('gone.js')).toEqual({
    ok: false,
    reason: 'module_failed',
    detail: 'not served by the app (404)',
  })
  expect(fakeWorkers.all.map((w) => w.terminated)).toEqual([true])
})

test('custom JavaScript off, or no module listed, loads nothing', async () => {
  for (const [modules, customJs] of [
    [[{ ref: VWAP, text: fixtureFile('vwap_bands.js') }], false],
    [[], true],
  ] as const) {
    const { client, setup, asked } = world([...modules], { customJs })
    const js = await loadCustomModules(client, setup, workerDeps())
    expect(js.probe).toBe('off')
    expect(js.modules).toEqual(new Map())
    expect(asked).toEqual([])
  }
  expect(runtimeAsked).toEqual([])
  expect(fakeWorkers.all).toEqual([])
})

describe('the probe (design 11.6): each failing case is its customJs value, and custom JavaScript stays off', () => {
  const one = () => world([{ ref: VWAP, text: fixtureFile('vwap_bands.js') }])
  async function probe(deps = workerDeps()) {
    const { client, setup, asked } = one()
    const js = await loadCustomModules(client, setup, deps)
    // nothing of the module is asked for when the probe fails
    if (js.probe !== 'ok') expect(asked).toEqual([])
    return js.probe
  }

  test('a worker that inherits the policy is ok', async () => {
    expect(await probe()).toBe('ok')
  })

  test('a worker where fetch, XMLHttpRequest and import() get through is policy_not_inherited', async () => {
    fakeWorkers.world = 'leaky'
    expect(await probe()).toBe('policy_not_inherited')
    expect(fakeWorkers.all.every((w) => w.terminated)).toBe(true)
  })

  test.each([
    ['a document', { document: {} }],
    ['a window', { window: {} }],
    // a constructor of each, as a worker that kept the page's would hold it
    ['a peer connection', Object.fromEntries([['RTCPeerConnection', function peer() {}]])],
    ['a webkit peer connection', { webkitRTCPeerConnection: function peer() {} }],
    [
      'a fetch of data: that answers',
      {
        fetch: (u: string) =>
          u.startsWith('data:') ? Promise.resolve(1) : Promise.reject(new Error('x')),
      },
    ],
    [
      'a fetch of blob: that answers',
      {
        fetch: (u: string) =>
          u.startsWith('blob:') ? Promise.resolve(1) : Promise.reject(new Error('x')),
      },
    ],
  ])('a worker with %s is policy_not_inherited', async (_what, extra) => {
    fakeWorkers.extra = extra
    expect(await probe()).toBe('policy_not_inherited')
  })

  // Chromium exposes RTCDataChannel in dedicated workers (a channel a page transfers there), as
  // desktop Chrome showed for this probe. It has no constructor, and the page that could open a
  // channel has no RTCPeerConnection (its prelude), so it is no way out: the loop removes it as
  // the preludes remove it from the page, before the probe reads it. One it cannot remove fails.
  test("a worker's RTCDataChannel is removed before the probe; one held in place is policy_not_inherited", async () => {
    fakeWorkers.extra = Object.fromEntries([['RTCDataChannel', function channel() {}]])
    expect(await probe()).toBe('ok')
    fakeWorkers.extra = {}
    fakeWorkers.fixed = Object.fromEntries([['RTCDataChannel', function channel() {}]])
    expect(await probe()).toBe('policy_not_inherited')
  })

  test('no Worker, or one the page may not start, is no_worker', async () => {
    expect(await probe({ ...workerDeps(), Worker: undefined })).toBe('no_worker')
    const refused = class {
      constructor() {
        throw new DOMException('Refused to create a worker: worker-src', 'SecurityError')
      }
    }
    expect(await probe({ ...workerDeps(), Worker: refused as never })).toBe('no_worker')
  })

  test('a worker that never says a word is no_worker', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask'] })
    fakeWorkers.silent = true
    const p = probe()
    await jest.advanceTimersByTimeAsync(START_MS + 10)
    expect(await p).toBe('no_worker')
  })

  test('a runtime that does not load, does not run, or cannot import a module blob is runtime_failed', async () => {
    // the worker's own runtime throws as it evaluates
    fakeWorkers.extra = {
      postMessage: () => {
        throw new Error('cannot post')
      },
    }
    expect(await probe()).toBe('runtime_failed')
    // the library's builds did not load in the worker: its hello says so
    fakeWorkers.extra = { __oaRuntimeError: 'no core' }
    expect(await probe()).toBe('runtime_failed')
    // a module blob cannot be imported
    fakeWorkers.extra = {}
    const deps = workerDeps()
    const mute = {
      ...deps,
      createObjectURL: (b: Blob) =>
        b.type === 'text/javascript' && b.size < 20 ? 'blob:fake/none' : deps.createObjectURL(b),
    }
    expect(await probe(mute)).toBe('runtime_failed')
    // the runtime file does not load in the page
    jest.restoreAllMocks()
    jest.spyOn(HTMLScriptElement.prototype, 'src', 'set').mockImplementation(function (
      this: HTMLScriptElement,
    ) {
      queueMicrotask(() => this.dispatchEvent(new Event('error')))
    })
    const g = window as { OpenAlgoChartWorker?: unknown }
    const had = g.OpenAlgoChartWorker
    delete g.OpenAlgoChartWorker
    try {
      let fresh = {} as typeof import('./customModules')
      jest.isolateModules(() => {
        fresh = require('./customModules')
      })
      const { client, setup } = one()
      expect((await fresh.loadCustomModules(client, setup, workerDeps())).probe).toBe(
        'runtime_failed',
      )
    } finally {
      g.OpenAlgoChartWorker = had
    }
  })
})

test('what a worker declares is checked again as data, and so are its values', () => {
  expect(
    declared({
      id: 'a b',
      name: 'x',
      placement: 'pane',
      inputs: [],
      plots: [{ key: 'v', type: 'line' }],
    }),
  ).toBe('descriptor.id must be a non-empty string')
  expect(declared({ id: 'a', name: 'x', placement: 'pane', inputs: [], plots: [] })).toBe(
    'plots must be a non-empty array',
  )
  expect(
    declared({
      id: 'a',
      name: 'x',
      placement: 'pane',
      inputs: [{ key: 'k', type: 'eval', default: 1 }],
      plots: [{ key: 'v', type: 'line' }],
    }),
  ).toBe("input 'k' has unsupported type 'eval'")
  expect(
    declared({
      id: 'a',
      name: 'x',
      placement: 'pane',
      inputs: [],
      plots: [{ key: 'v', type: 'line' }],
      range: { min: 0, max: 100 },
    }),
  ).toEqual({
    id: 'a',
    name: 'x',
    category: 'Custom',
    placement: 'pane',
    inputs: [],
    plots: [{ key: 'v', type: 'line' }],
    levels: false,
    range: { min: 0, max: 100 },
  })
  const plots = [
    { key: 'v', type: 'line' },
    { key: 'c', type: 'candle', ohlc: { open: 'o', high: 'h', low: 'l', close: 'c2' } },
  ] as never
  expect(
    valuesError({ v: [1, null], o: [1, 2], h: [1, 2], l: [1, 2], c2: [1, 2] }, 2, plots),
  ).toBeNull()
  expect(valuesError({ v: [1, null] }, 2, plots)).toBe("calc returned no column 'o' for plot 'c'")
  // the worker posts no number that is not finite; one that arrives anyway is refused
  expect(
    valuesError({ v: [1, Number.POSITIVE_INFINITY] }, 2, [{ key: 'v', type: 'line' }] as never),
  ).toBe("column 'v' holds Infinity, not a finite number or null")
  expect(valuesError({ v: [Number.NaN, 1] }, 2, [{ key: 'v', type: 'line' }] as never)).toBe(
    "column 'v' holds NaN, not a finite number or null",
  )
  expect(valuesError([1, 2], 2, [] as never)).toBe('calc must return an object of columns')
})
