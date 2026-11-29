// The chart page's native routes for chart sync (design 12.2, 14.3): a module's and a script's
// verified bytes by hash, and an OpenScript study's instrument facts, which native forwards with
// the device token. Only on a page that was posted a setup; the module route marks the page.
import type { Api } from '~/core/http/api'
import { ApiError } from '~/core/http/errors'
import { clearLogs } from '~/core/log/logger'
import { CHART_NATIVE_PATHS, type DomRequest, type Inst } from '~/dom/bridge/protocol'
import { expectLog, keepExpectedLogs } from '../../../test/helpers/consoleLogs'
import { fakeChartSync } from '../../../test/helpers/fakeChartSync'
import { createChartRoutes } from './chartRoutes'
import { createRequestRouter, REFUSED_COPY } from './requests'

const MOD = 'a'.repeat(64)
const SCRIPT = 'b'.repeat(64)
const UNLISTED = 'c'.repeat(64)
const REFUSED = { status: 403, body: { status: 'error', message: REFUSED_COPY } }
const FACTS = {
  status: 'success',
  symbol: 'INFY',
  contractFound: true,
  instrument: { hasVolume: true, exchange: 'NSE', tickSize: 0.05 },
  today: '2026-11-29',
}

const get = (path: string, query?: Record<string, string>): DomRequest => ({
  v: 1,
  kind: 'request',
  rid: 1,
  method: 'GET',
  path,
  ...(query ? { query } : {}),
})

function setup(o: { setup?: boolean; sync?: boolean } = {}) {
  const sync = fakeChartSync()
  sync.modules = { indicator: { [MOD]: 'export default () => {}' }, openscript: { [SCRIPT]: 'x' } }
  sync.facts = FACTS
  const call = jest.fn(async () => {
    throw new Error('the chart sync routes never call the API')
  })
  const marks = { n: 0 }
  const histories: Inst[] = []
  const routes = createChartRoutes({ call } as unknown as Pick<Api, 'call'>, {
    sync: o.sync === false ? null : sync,
    hasSetup: () => o.setup ?? true,
    markCustomCode: () => {
      marks.n++
    },
    onHistory: (inst) => histories.push(inst),
  })
  const router = createRequestRouter(routes)
  const ctl = new AbortController()
  return { sync, call, marks, histories, route: (r: DomRequest) => router(r, ctl.signal) }
}

beforeEach(() => {
  clearLogs()
  keepExpectedLogs()
})
afterEach(() => jest.restoreAllMocks())

describe('the module route', () => {
  test('answers the verified text as a JSON string, marks the page first, and never the network', async () => {
    const s = setup()
    let markedBeforeRead = false
    const read = s.sync.readModule.bind(s.sync)
    s.sync.readModule = async (kind, sha) => {
      markedBeforeRead = s.marks.n === 1
      return read(kind, sha)
    }
    expect(await s.route(get(CHART_NATIVE_PATHS.module + MOD))).toEqual({
      status: 200,
      body: 'export default () => {}',
    })
    expect(markedBeforeRead).toBe(true)
    expect(s.sync.readModuleCalls).toEqual([{ kind: 'indicator', sha256: MOD }])
    expect(s.call).not.toHaveBeenCalled()
  })

  test('an unlisted hash, and a script hash asked as a module, are a JSON 404; the page is marked all the same', async () => {
    const s = setup()
    for (const sha of [UNLISTED, SCRIPT]) {
      const r = await s.route(get(CHART_NATIVE_PATHS.module + sha))
      expect(r.status).toBe(404)
      expect(r.body).toEqual({ status: 'error', message: expect.any(String) })
    }
    // readModule decides by kind: the script's hash was asked for as an indicator
    expect(s.sync.readModuleCalls.map((c) => c.kind)).toEqual(['indicator', 'indicator'])
    expect(s.marks.n).toBe(2)
  })

  test('a hash that is not 64 lower-case hex matches no route: refused, nothing read or marked', async () => {
    const s = setup()
    for (const bad of [
      'a'.repeat(63),
      'a'.repeat(65),
      'A'.repeat(64),
      `${'a'.repeat(63)}g`,
      `${MOD}/`,
      `${MOD}.js`,
      '',
    ]) {
      expect(await s.route(get(CHART_NATIVE_PATHS.module + bad))).toEqual(REFUSED)
    }
    expect(await s.route({ ...get(CHART_NATIVE_PATHS.module + MOD), method: 'POST' })).toEqual(
      REFUSED,
    )
    expect(s.sync.readModuleCalls).toEqual([])
    expect(s.marks.n).toBe(0)
  })
})

describe('the script route', () => {
  test('answers an OpenScript source and does not mark the page', async () => {
    const s = setup()
    expect(await s.route(get(CHART_NATIVE_PATHS.script + SCRIPT))).toEqual({
      status: 200,
      body: 'x',
    })
    // an indicator's hash is never served as a script
    expect((await s.route(get(CHART_NATIVE_PATHS.script + MOD))).status).toBe(404)
    expect(s.sync.readModuleCalls).toEqual([
      { kind: 'openscript', sha256: SCRIPT },
      { kind: 'openscript', sha256: MOD },
    ])
    expect(s.marks.n).toBe(0)
    expect(await s.route(get(`${CHART_NATIVE_PATHS.script}${'s'.repeat(64)}`))).toEqual(REFUSED)
  })
})

describe('the instrument route', () => {
  test('forwards only symbol and exchange to instrumentFacts (the token, never the key) and passes the body through', async () => {
    const s = setup()
    const r = await s.route(
      get(CHART_NATIVE_PATHS.instrument, { symbol: 'INFY', exchange: 'NSE', apikey: '__native__' }),
    )
    expect(r).toEqual({ status: 200, body: FACTS })
    expect(s.sync.factsCalls.map((c) => c.q)).toEqual([{ symbol: 'INFY', exchange: 'NSE' }])
    expect(s.sync.factsCalls[0]?.signal).toBeInstanceOf(AbortSignal)
    // the key-adding client is never used
    expect(s.call).not.toHaveBeenCalled()
  })

  test('a missing, empty or long symbol, or an exchange the app does not list, is refused', async () => {
    const s = setup()
    const queries: (Record<string, string> | undefined)[] = [
      undefined,
      { exchange: 'NSE' },
      { symbol: 'INFY' },
      { symbol: '', exchange: 'NSE' },
      { symbol: 'X'.repeat(65), exchange: 'NSE' },
      { symbol: 'INFY', exchange: 'NASDAQ' },
      { symbol: 'INFY', exchange: 'nse' },
    ]
    for (const q of queries) {
      expect(await s.route(get(CHART_NATIVE_PATHS.instrument, q))).toEqual(REFUSED)
    }
    expect(await s.route(get(`${CHART_NATIVE_PATHS.instrument}/x`))).toEqual(REFUSED)
    expect(s.sync.factsCalls).toEqual([])
  })

  test('a reply over 64 KiB is refused; an error goes as fromApiError, never as a 401', async () => {
    const s = setup()
    s.sync.facts = { ...FACTS, pad: 'x'.repeat(65_536) }
    const warned = expectLog('warn', /\[chart\] instrument facts over 64 KiB were not passed/)
    const big = await s.route(
      get(CHART_NATIVE_PATHS.instrument, { symbol: 'INFY', exchange: 'NSE' }),
    )
    expect(big.status).toBe(502)
    expect(big.body).toEqual({ status: 'error', message: expect.any(String) })
    expect(warned).toHaveLength(1)

    for (const [kind, status] of [
      ['SignedOut', 403],
      ['NotPermitted', 403],
      ['Unsupported', 404],
      ['RateLimited', 429],
      ['Network', 502],
    ] as const) {
      s.sync.facts = new ApiError({ kind, status: 401, endpoint: 'chartsync.instrument' })
      const r = await s.route(
        get(CHART_NATIVE_PATHS.instrument, { symbol: 'INFY', exchange: 'NSE' }),
      )
      expect(r.status).toBe(status)
      expect(r.body).toEqual({ status: 'error', message: expect.any(String) })
    }
  })
})

test('no setup on the page, or no chart sync at all: the three routes are absent and nothing is read or marked', async () => {
  for (const o of [{ setup: false }, { sync: false }]) {
    const s = setup(o)
    expect(await s.route(get(CHART_NATIVE_PATHS.module + MOD))).toEqual(REFUSED)
    expect(await s.route(get(CHART_NATIVE_PATHS.script + SCRIPT))).toEqual(REFUSED)
    expect(
      await s.route(get(CHART_NATIVE_PATHS.instrument, { symbol: 'INFY', exchange: 'NSE' })),
    ).toEqual(REFUSED)
    expect(s.sync.readModuleCalls).toEqual([])
    expect(s.sync.factsCalls).toEqual([])
    expect(s.marks.n).toBe(0)
  }
})

test("each history request records its instrument for the order frames' filter", async () => {
  const call = jest.fn(async () => ({ rows: [], dropped: 0 }))
  const histories: Inst[] = []
  const router = createRequestRouter(
    createChartRoutes({ call } as unknown as Pick<Api, 'call'>, {
      onHistory: (inst) => histories.push(inst),
    }),
  )
  const body = (symbol: string) => ({
    symbol,
    exchange: 'NSE',
    interval: '5m',
    start_date: '2026-11-20',
    end_date: '2026-11-26',
  })
  const signal = new AbortController().signal
  const post = (b: unknown) =>
    router(
      { v: 1, kind: 'request', rid: 1, method: 'POST', path: '/api/v1/history', body: b as never },
      signal,
    )
  await post(body('INFY'))
  await post(body('SBIN'))
  // a refused body records nothing
  await post({ symbol: 'TCS' })
  expect(histories).toEqual([
    { exchange: 'NSE', symbol: 'INFY' },
    { exchange: 'NSE', symbol: 'SBIN' },
  ])
})
