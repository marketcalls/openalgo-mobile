// The Option Greeks route on the phone: its history reads through the history lane and the
// per-candle IV and Greeks (the golden test holds its figures to the server's Python).
import { QueryClient } from '@tanstack/react-query'
import { createApi, type FieldGate } from '~/core/http/api'
import type { HttpClient } from '~/core/http/client'
import { ApiError } from '~/core/http/errors'
import { createScheduler } from '~/core/http/scheduler'
import { createServerClock } from '~/core/http/serverClock'
import type { DomReply, JSONValue } from '~/dom/bridge/protocol'
import { rawGreeks, rawIvAny } from '~/market/options/black76'
import { createOptionsData } from '~/market/options/data'
import { pyRound } from '~/market/options/pyRound'
import { chainReply } from '../../../test/helpers/chains'
import { keepExpectedLogs } from '../../../test/helpers/consoleLogs'
import { testRouteDeps } from '../../../test/helpers/routeDeps'
import { createDeviceRoutes } from './index'

const IST_OFFSET_MS = 330 * 60_000
/** An IST wall time on a date, epoch seconds. */
const istSec = (iso: string, hhmm: string) =>
  (Date.parse(`${iso}T${hhmm}:00Z`) - IST_OFFSET_MS) / 1000

// Wed 25 Nov 2026, 10:30 IST
const NOW = istSec('2026-11-25', '10:30') * 1000
const EXPIRY = '01DEC26'
const SPOT = 24000
const IV = '/ivchart/api/iv-data'
const QUERY = { underlying: 'NIFTY', exchange: 'NFO', expiry_date: EXPIRY }
const READ_MS = 1_000
const PASS_THROUGH: FieldGate = { adapt: (_id, body) => body, markUnsupported: () => {} }

type Body = Record<string, unknown>
/** What the fake server answers: a reply body, or an ApiError to fail with. */
type Answer = (id: string, body: Body) => unknown

const ok = (data: unknown) => ({ status: 'success', data })

/**
 * The real api and scheduler (the history lane: 3 in flight, 3 a second) over a server whose
 * history replies take a second and any other 50 ms; the screen shown.
 */
function setup(o: { answer: Answer }) {
  const { answer } = o
  const sent: Body[] = []
  const http: Pick<HttpClient, 'request'> = {
    request: (id, body, schema, opt) =>
      new Promise((resolve, reject) => {
        sent.push({ id, ...body })
        const timer = setTimeout(
          () => {
            try {
              const r = answer(id, body)
              if (r instanceof Error) reject(r)
              else resolve(schema.parse(r))
            } catch (e) {
              reject(e)
            }
          },
          id === 'history' ? READ_MS : 50,
        )
        opt?.signal?.addEventListener('abort', () => {
          clearTimeout(timer)
          reject(new ApiError({ kind: 'Network', status: 0, endpoint: id }))
        })
      }),
  }
  const api = createApi({ http, scheduler: createScheduler(), fields: PASS_THROUGH })
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const clock = createServerClock(() => Date.now())
  const options = createOptionsData({ api, queryClient, pid: 'p1', clock })

  /** One tool screen: its device routes. */
  function open() {
    const routes = createDeviceRoutes(testRouteDeps({ options, api, now: clock.now }))
    let rid = 0
    const post = (path: string, body: JSONValue): Promise<DomReply> => {
      const route = routes.find((r) => r.method === 'POST' && r.path === path)
      if (!route) throw new Error(`no route ${path}`)
      return route.handle(
        { v: 1, kind: 'request', rid: ++rid, method: 'POST', path, body },
        new AbortController().signal,
      )
    }
    return { post }
  }

  return { sent, open }
}

/** Waits for `p` while the clock runs, a step at a time; the device ms it settled at. */
async function settle<T>(p: Promise<T>, maxMs = 120_000): Promise<{ value: T; at: number }> {
  let out: { value: T; at: number } | undefined
  void p.then((value) => {
    out = { value, at: Date.now() }
  })
  for (let t = 0; t < maxMs && out === undefined; t += 100) await jest.advanceTimersByTimeAsync(100)
  if (out === undefined) throw new Error('still waiting')
  return out
}

beforeEach(() => {
  jest.useFakeTimers({ now: NOW })
  keepExpectedLogs()
})
afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
})

describe('Option Greeks', () => {
  const BODY = { ...QUERY, interval: '1m', days: 1 }

  /** 1m candles of the option and the reference at the same times, with their closes. */
  const minutes = (times: readonly number[], close: (sec: number) => number) =>
    times.map((t) => ({ timestamp: t, open: 1, high: 1, low: 1, close: close(t), volume: 10 }))

  function ivServer(o: {
    times: readonly number[]
    ref?: (sec: number) => number
    ce?: (sec: number) => number
    pe?: (sec: number) => number
    chain?: Parameters<typeof chainReply>[0]
    refSymbol?: string
  }): Answer {
    return (id, body) => {
      if (id === 'optionchain') {
        return chainReply({
          expiry: String(body.expiry_date),
          spot: SPOT,
          each: Number(body.strike_count),
          serverTs: Math.floor(Date.now() / 1000),
          ...o.chain,
        })
      }
      if (id === 'intervals') return ok({ minutes: ['1m', '5m'] })
      if (id === 'expiry') return ok(['18-DEC-26', '19-JAN-27'])
      if (id === 'history') {
        const s = String(body.symbol)
        if (s.endsWith('CE')) return ok(minutes(o.times, o.ce ?? (() => 150)))
        if (s.endsWith('PE')) return ok(minutes(o.times, o.pe ?? (() => 150)))
        return ok(minutes(o.times, o.ref ?? (() => SPOT)))
      }
      throw new Error(`no reply for ${id}`)
    }
  }

  type Point = {
    time: number
    iv: number | null
    delta: number | null
    gamma: number | null
    theta: number | null
    vega: number | null
    option_price: number
    underlying_price: number
  }
  type Chart = {
    status: string
    data: {
      underlying: string
      underlying_ltp: number
      atm_strike: number
      ce_symbol: string
      pe_symbol: string
      interval: string
      series: { symbol: string; option_type: string; strike: number; iv_data: Point[] }[]
    }
  }
  const chartOf = (r: DomReply) => r.body as unknown as Chart

  /** The point the service makes of one candle at t years (iv_chart_service.py:436-454). */
  function expected(flag: 'c' | 'p', price: number, F: number, t: number): Omit<Point, 'time'> {
    const sigma = rawIvAny(price, F, SPOT, 0, t, flag)
    const g = sigma === null ? null : rawGreeks(flag, F, SPOT, t, 0, sigma)
    return {
      iv: sigma === null ? null : pyRound(sigma * 100, 2),
      delta: g ? pyRound(g.delta, 4) : null,
      gamma: g ? pyRound(g.gamma, 6) : null,
      theta: g ? pyRound(g.theta, 4) : null,
      vega: g ? pyRound(g.vega, 4) : null,
      option_price: price,
      underlying_price: F,
    }
  }

  test('ivChart: three history reads; t is 1e-4 at the floor and the leg is null after the cut-off', async () => {
    // expiry day, Tue 01 Dec: 14:00 is 90 minutes out, 15:00 and 15:29 under the hour floor,
    // 15:30 the cut-off itself and 15:31 past it
    const day = '2026-12-01'
    const times = ['14:00', '15:00', '15:29', '15:30', '15:31'].map((t) => istSec(day, t))
    jest.setSystemTime(istSec(day, '16:00') * 1000)
    const h = setup({ answer: ivServer({ times }) })
    const { value: r } = await settle(h.open().post(IV, BODY))
    expect(r.status).toBe(200)

    const history = h.sent.filter((b) => b.id === 'history')
    expect(history).toEqual(
      [
        ['NIFTY', 'NSE_INDEX'],
        ['NIFTY01DEC2624000CE', 'NFO'],
        ['NIFTY01DEC2624000PE', 'NFO'],
      ].map(([symbol, exchange]) => ({
        id: 'history',
        symbol,
        exchange,
        interval: '1m',
        start_date: '2026-11-26',
        end_date: '2026-12-01',
      })),
    )
    expect(h.sent.find((b) => b.id === 'optionchain')).toEqual({
      id: 'optionchain',
      ...QUERY,
      strike_count: 1,
    })

    const c = chartOf(r)
    expect(c.data).toMatchObject({
      underlying: 'NIFTY',
      underlying_ltp: SPOT,
      atm_strike: SPOT,
      ce_symbol: 'NIFTY01DEC2624000CE',
      pe_symbol: 'NIFTY01DEC2624000PE',
      interval: '1m',
    })
    const [ce, pe] = c.data.series
    expect([ce?.symbol, ce?.option_type, ce?.strike]).toEqual(['NIFTY01DEC2624000CE', 'CE', SPOT])
    expect(pe?.option_type).toBe('PE')
    const cutoff = istSec(day, '15:30')
    const yearsAt = (sec: number) => Math.max((cutoff - sec) / 86_400 / 365, 0.0001)
    expect(ce?.iv_data).toEqual([
      { time: times[0], ...expected('c', 150, SPOT, yearsAt(times[0] as number)) },
      { time: times[1], ...expected('c', 150, SPOT, 0.0001) },
      { time: times[2], ...expected('c', 150, SPOT, 0.0001) },
      ...[times[3], times[4]].map((time) => ({
        time,
        iv: null,
        delta: null,
        gamma: null,
        theta: null,
        vega: null,
        option_price: 150,
        underlying_price: SPOT,
      })),
    ])
    expect(ce?.iv_data[0]?.iv).not.toBe(ce?.iv_data[1]?.iv)
  })

  test('ivChart: overpriced → iv 500.0, Greeks at σ 4.999999999999996; at intrinsic → iv 0.0, Greeks at 1e-6; below → null', async () => {
    // Tue 01 Dec, 10:00 to 10:02: the call overpriced, then at its intrinsic value, then below
    const day = '2026-12-01'
    const times = ['10:00', '10:01', '10:02'].map((t) => istSec(day, t))
    jest.setSystemTime(istSec(day, '10:30') * 1000)
    const ref = new Map([
      [times[0], SPOT],
      [times[1], SPOT + 500],
      [times[2], SPOT + 500],
    ])
    const ce = new Map([
      [times[0], 23_000],
      [times[1], 500],
      [times[2], 450],
    ])
    const h = setup({
      answer: ivServer({
        times,
        ref: (t) => ref.get(t) ?? 0,
        ce: (t) => ce.get(t) ?? 0,
        pe: () => 0,
      }),
    })
    const { value: r } = await settle(h.open().post(IV, BODY))
    const [call, put] = chartOf(r).data.series
    const t = (sec: number) => (istSec(day, '15:30') - sec) / 86_400 / 365
    const [over, intrinsic, below] = call?.iv_data ?? []
    expect(over?.iv).toBe(500)
    expect(over).toEqual({ time: times[0], ...expected('c', 23_000, SPOT, t(times[0] as number)) })
    expect(over?.delta).toBe(
      pyRound(
        rawGreeks('c', SPOT, SPOT, t(times[0] as number), 0, 4.999999999999996)?.delta ?? 0,
        4,
      ),
    )
    expect(intrinsic?.iv).toBe(0)
    expect(intrinsic).toEqual({
      time: times[1],
      ...expected('c', 500, SPOT + 500, t(times[1] as number)),
    })
    expect(intrinsic?.delta).toBe(
      pyRound(rawGreeks('c', SPOT + 500, SPOT, t(times[1] as number), 0, 1e-6)?.delta ?? 0, 4),
    )
    expect(below).toMatchObject({ iv: null, delta: null, gamma: null, theta: null, vega: null })
    // a close of 0 is never priced
    expect(put?.iv_data.every((p) => p.iv === null && p.delta === null)).toBe(true)
  })

  test('2.0.0.0: ivChart reads NSE_INDEX:NIFTY, and for CRUDEOIL its near FUT (RF 4)', async () => {
    const times = [istSec('2026-11-25', '10:00')]
    const nifty = setup({ answer: ivServer({ times, chain: { old: true } }) })
    const r = await settle(nifty.open().post(IV, BODY))
    expect(r.value.status).toBe(200)
    expect(nifty.sent.filter((b) => b.id === 'history')[0]).toMatchObject({
      symbol: 'NIFTY',
      exchange: 'NSE_INDEX',
    })

    const crude = setup({
      answer: ivServer({
        times,
        chain: { old: true, underlying: 'CRUDEOIL', spot: 6_000, step: 50 },
      }),
    })
    const c = await settle(
      crude.open().post(IV, {
        underlying: 'CRUDEOIL',
        exchange: 'MCX',
        expiry_date: '16DEC26',
        interval: '1m',
      }),
    )
    expect(c.value.status).toBe(200)
    expect(crude.sent.filter((b) => b.id === 'expiry')).toEqual([
      { id: 'expiry', symbol: 'CRUDEOIL', exchange: 'MCX', instrumenttype: 'futures' },
    ])
    expect(crude.sent.filter((b) => b.id === 'history').map((b) => [b.symbol, b.exchange])).toEqual(
      [
        ['CRUDEOIL18DEC26FUT', 'MCX'],
        ['CRUDEOIL16DEC266000CE', 'MCX'],
        ['CRUDEOIL16DEC266000PE', 'MCX'],
      ],
    )
  })

  test('a stock whose F&O symbols keep & or - (M&M, BAJAJ-AUTO) is charted, as the server answers it', async () => {
    // ivchart.py:41-51 at c8b2896 checks presence only; iv_chart_service builds M&M01DEC26…CE.
    // The tool's own underlying picker lists both from the NFO master.
    const times = [istSec('2026-11-25', '10:00')]
    for (const underlying of ['M&M', 'BAJAJ-AUTO']) {
      const h = setup({
        answer: ivServer({
          times,
          chain: { underlying, spot: 3_050, step: 50, underlyingExchange: 'NSE' },
        }),
      })
      const { value: r } = await settle(
        h.open().post(IV, { ...BODY, underlying, exchange: 'NFO', expiry_date: EXPIRY }),
      )
      expect(r.status).toBe(200)
      expect(chartOf(r).data).toMatchObject({
        underlying,
        atm_strike: 3_050,
        ce_symbol: `${underlying}${EXPIRY}3050CE`,
        pe_symbol: `${underlying}${EXPIRY}3050PE`,
      })
      expect(h.sent.filter((b) => b.id === 'history').map((b) => [b.symbol, b.exchange])).toEqual([
        [underlying, 'NSE'],
        [`${underlying}${EXPIRY}3050CE`, 'NFO'],
        [`${underlying}${EXPIRY}3050PE`, 'NFO'],
      ])
    }
    // the route's refusal is a missing field
    const h = setup({ answer: ivServer({ times }) })
    const { value: missing } = await settle(h.open().post(IV, { ...BODY, underlying: '   ' }))
    expect([missing.status, missing.body]).toEqual([
      400,
      { status: 'error', message: 'underlying, exchange, and expiry_date are required' },
    ])
    // and no field the page sends goes on to the server's reads unbounded or with a character no
    // master symbol has (a space, a control, a quote's lookalike past ASCII): 400, nothing sent
    const odd = [
      { underlying: 'A'.repeat(65) },
      { underlying: 'M&M\nNIFTY' },
      { underlying: 'NIFTY 50' },
      { underlying: 'M&M’' },
      { exchange: 'N'.repeat(65) },
      { exchange: 'NFO\t' + 'X' },
      { expiry_date: `${EXPIRY}${'9'.repeat(60)}` },
    ]
    for (const field of odd) {
      const { value: r } = await settle(h.open().post(IV, { ...BODY, exchange: 'NFO', ...field }))
      expect([field, r.status, r.body]).toEqual([
        field,
        400,
        { status: 'error', message: 'Invalid input format' },
      ])
    }
    expect(h.sent).toEqual([])
  })

  test('ivChart errors: the reference read failed → 400; no reference candles → 404; no option candles → 404', async () => {
    const times = [istSec('2026-11-25', '10:00')]
    const base = ivServer({ times })
    const failing = (fail: (b: Body) => unknown) =>
      setup({
        answer: (id, body) => (id === 'history' ? (fail(body) ?? base(id, body)) : base(id, body)),
      })
    const busy = new ApiError({
      kind: 'Validation',
      status: 400,
      endpoint: 'history',
      serverMessage: 'Invalid symbol',
    })

    const noRef = await settle(
      failing((b) => (b.symbol === 'NIFTY' ? busy : undefined))
        .open()
        .post(IV, BODY),
    )
    expect([noRef.value.status, noRef.value.body]).toEqual([
      400,
      { status: 'error', message: 'Failed to fetch underlying history: Invalid symbol' },
    ])
    const empty = await settle(
      failing((b) => (b.symbol === 'NIFTY' ? ok([]) : undefined))
        .open()
        .post(IV, BODY),
    )
    expect([empty.value.status, empty.value.body]).toEqual([
      404,
      { status: 'error', message: 'No underlying history data available for today' },
    ])
    // one leg's read failing leaves the other; both leave no series
    const oneLeg = await settle(
      failing((b) => (String(b.symbol).endsWith('PE') ? busy : undefined))
        .open()
        .post(IV, BODY),
    )
    expect(chartOf(oneLeg.value).data.series.map((s) => s.option_type)).toEqual(['CE'])
    const noLegs = await settle(
      failing((b) => (b.symbol === 'NIFTY' ? undefined : ok([])))
        .open()
        .post(IV, BODY),
    )
    expect([noLegs.value.status, noLegs.value.body]).toEqual([
      404,
      { status: 'error', message: 'No option history data available for today' },
    ])
    // an interval the broker does not offer, and days past 30
    const h = setup({ answer: base })
    const bad = await settle(h.open().post(IV, { ...BODY, interval: '2m' }))
    expect([bad.value.status, bad.value.body]).toEqual([
      400,
      { status: 'error', message: 'Invalid interval. Allowed: 1m, 5m' },
    ])
    expect(h.sent.map((b) => b.id)).toEqual(['intervals'])
    await settle(h.open().post(IV, { ...BODY, days: 45 }))
    expect(h.sent.find((b) => b.id === 'history')).toMatchObject({ start_date: '2026-08-25' })
  })
})

test("the interval route: Option Greeks' intraday ones", async () => {
  const calls: string[] = []
  const deps = testRouteDeps({
    api: {
      call: async (id, _body, schema) => {
        calls.push(id)
        return schema.parse(
          ok({ seconds: ['5s'], minutes: ['1m', '3m', '5m', '15m'], days: ['D'] }),
        )
      },
    },
  })
  const routes = createDeviceRoutes(deps)
  const get = (path: string) => {
    const route = routes.find((r) => r.method === 'GET' && r.path === path)
    if (!route) throw new Error(`no route ${path}`)
    return route.handle(
      { v: 1, kind: 'request', rid: 1, method: 'GET', path },
      new AbortController().signal,
    )
  }
  expect((await get('/ivchart/api/intervals')).body).toEqual(
    ok({ seconds: ['5s'], minutes: ['1m', '3m', '5m', '15m'], hours: [] }),
  )
  // through RouteDeps.intervals, the screen's one query in the app
  expect(calls).toEqual(['intervals'])
})
