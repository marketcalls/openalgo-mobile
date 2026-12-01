import { MAX_SAVE_BASE64, SAVE_MIMES, TOOL_PAGE_IDS, TOOL_TOPICS } from './protocol'
import {
  ChartIntentSchema,
  DomToNativeSchema,
  NativeToDomBatchSchema,
  parseDomToNative,
  TOOL_PUSH_TOPICS,
  ToolIntentSchema,
} from './schemas'

const req = {
  v: 1,
  kind: 'request',
  rid: 1,
  method: 'POST',
  path: '/api/v1/history',
  body: { symbol: 'INFY' },
}
const inst = { exchange: 'NSE', symbol: 'INFY' }
const ok = (x: unknown) => DomToNativeSchema.safeParse(x).success

test('a DOM request parses', () => expect(ok(req)).toBe(true))

test('a PUT and a DELETE parse (the Strategy Portfolio routes); another verb does not', () => {
  expect(ok({ ...req, method: 'PUT', path: '/api/strategy-portfolio/7' })).toBe(true)
  expect(ok({ ...req, method: 'DELETE', path: '/api/strategy-portfolio/7', body: undefined })).toBe(
    true,
  )
  expect(ok({ ...req, method: 'PATCH' })).toBe(false)
})

test('another version, an unknown kind or an extra key is refused', () => {
  expect(ok({ ...req, v: 2 })).toBe(false)
  const { v: _v, ...noVersion } = req
  expect(ok(noVersion)).toBe(false)
  expect(ok({ ...req, query: { a: 1 } })).toBe(false)
  expect(ok({ ...req, query: { a: 'b' } })).toBe(true)
  expect(ok({ ...req, kind: 'eval' })).toBe(false)
  expect(ok({ ...req, x: 1 })).toBe(false)
})

test.each(['https://evil.example/x', '/api/../auth/x', '//host/x', '\\x', 'api/v1/x'])(
  'the path %s is refused',
  (path) => expect(ok({ ...req, path })).toBe(false),
)

test('every message kind parses', () => {
  for (const m of [
    { v: 1, kind: 'abort', rid: 3 },
    { v: 1, kind: 'socket', sid: 0, op: 'open', url: 'wss://native.invalid/ws' },
    { v: 1, kind: 'socket', sid: 999, op: 'send', data: '{}' },
    { v: 1, kind: 'socket', sid: 1, op: 'close' },
    { v: 1, kind: 'storage', op: 'entries', prefix: 'oac-' },
    { v: 1, kind: 'storage', op: 'get', key: 'k' },
    { v: 1, kind: 'storage', op: 'set', key: 'k', value: 'v' },
    { v: 1, kind: 'storage', op: 'remove', key: 'k' },
    { v: 1, kind: 'intent', intent: { type: 'depth', inst } },
    { v: 1, kind: 'event', name: 'loaded' },
    {
      v: 1,
      kind: 'event',
      name: 'ready',
      info: { bars: 1, indicators: 0, mobile: true, csp: true },
    },
    { v: 1, kind: 'event', name: 'error', message: 'x' },
    { v: 1, kind: 'event', name: 'error', message: 'x', load: true },
    { v: 1, kind: 'event', name: 'link', url: 'https://openalgo.in' },
  ])
    expect(ok(m)).toBe(true)
})

test("the chart's ready carries chart sync's dropped studies and custom JavaScript check, bounded", () => {
  const ready = (extra: object) => ({
    v: 1,
    kind: 'event',
    name: 'ready',
    info: { bars: 1, indicators: 0, mobile: true, csp: true, ...extra },
  })
  const one = { id: 'vwap_bands', reason: 'module_failed', file: 'vwap_bands.js', detail: 'x' }
  expect(ok(ready({ dropped: [one], customJs: 'ok' }))).toBe(true)
  expect(ok(ready({ dropped: [], customJs: 'off' }))).toBe(true)
  expect(ok(ready({ dropped: [{ id: 'ema', reason: 'module_not_loaded' }] }))).toBe(true)
  expect(ok(ready({ dropped: [{ ...one, reason: 'because' }] }))).toBe(false)
  expect(ok(ready({ dropped: [{ ...one, extra: 1 }] }))).toBe(false)
  expect(ok(ready({ dropped: [{ ...one, id: '' }] }))).toBe(false)
  expect(ok(ready({ dropped: [{ ...one, id: 'x'.repeat(129) }] }))).toBe(false)
  expect(ok(ready({ dropped: [{ ...one, detail: 'x'.repeat(201) }] }))).toBe(false)
  expect(ok(ready({ dropped: Array.from({ length: 257 }, () => one) }))).toBe(false)
  expect(ok(ready({ customJs: 'maybe' }))).toBe(false)
  // a ready without them is today's
  expect(ok(ready({}))).toBe(true)
})

test('size limits hold', () => {
  const set = { v: 1, kind: 'storage', op: 'set', key: 'k' }
  expect(ok({ ...set, value: 'x'.repeat(1_000_000) })).toBe(true)
  expect(ok({ ...set, value: 'x'.repeat(1_000_001) })).toBe(false)
  const send = { v: 1, kind: 'socket', sid: 1, op: 'send' }
  expect(ok({ ...send, data: 'x'.repeat(65_536) })).toBe(true)
  expect(ok({ ...send, data: 'x'.repeat(65_537) })).toBe(false)
  expect(ok({ ...send, sid: 1000, data: '' })).toBe(false)
  expect(ok({ ...send, sid: -1, data: '' })).toBe(false)
  expect(ok({ v: 1, kind: 'abort', rid: -1 })).toBe(false)
  expect(ok({ v: 1, kind: 'abort', rid: 2 ** 53 })).toBe(false)
  expect(ok({ ...req, path: `/${'a'.repeat(256)}` })).toBe(false)
  expect(ok({ v: 1, kind: 'event', name: 'error', message: 'x'.repeat(501) })).toBe(false)
  expect(ok({ v: 1, kind: 'event', name: 'error', message: 'x', load: false })).toBe(false)
  expect(ok({ v: 1, kind: 'event', name: 'link', url: 'x'.repeat(2_049) })).toBe(false)
  expect(ok({ v: 1, kind: 'storage', op: 'get', key: 'k'.repeat(257) })).toBe(false)
})

test('an intent needs its instrument and sane numbers', () => {
  const good = { type: 'trade', inst, side: 'BUY', lots: 1 }
  expect(ChartIntentSchema.safeParse(good).success).toBe(true)
  expect(ChartIntentSchema.safeParse({ type: 'trade', side: 'BUY', lots: 1 }).success).toBe(false)
  for (const lots of [0, 10_000, 1.5])
    expect(ChartIntentSchema.safeParse({ ...good, lots }).success).toBe(false)
  for (const price of [NaN, -1, 0, Infinity]) {
    expect(ChartIntentSchema.safeParse({ type: 'priceMenu', inst, price }).success).toBe(false)
    expect(ChartIntentSchema.safeParse({ type: 'modify', inst, orderid: 'a', price }).success).toBe(
      false,
    )
  }
  expect(
    ChartIntentSchema.safeParse({ type: 'modify', inst, orderid: 'a'.repeat(65), price: 1 })
      .success,
  ).toBe(false)
  expect(ChartIntentSchema.safeParse({ type: 'close', inst, product: 'XX' }).success).toBe(false)
  expect(
    ChartIntentSchema.safeParse({ ...good, inst: { exchange: 'nse', symbol: 'A' } }).success,
  ).toBe(false)
  expect(
    ChartIntentSchema.safeParse({ ...good, inst: { ...inst, symbol: 'A'.repeat(65) } }).success,
  ).toBe(false)
})

test('a native batch parses and a malformed one does not', () => {
  const batch = [
    { kind: 'socket', sid: 1, event: 'open' },
    { kind: 'socket', sid: 1, event: 'message', data: '{}' },
    { kind: 'push', topic: 'chart.redraw', payload: null },
  ]
  expect(NativeToDomBatchSchema.safeParse(batch).success).toBe(true)
  expect(
    NativeToDomBatchSchema.safeParse([{ kind: 'socket', sid: 1, event: 'message' }]).success,
  ).toBe(false)
  expect(NativeToDomBatchSchema.safeParse([{ kind: 'eval', code: 'x' }]).success).toBe(false)
  expect(NativeToDomBatchSchema.safeParse({}).success).toBe(false)
})

describe('request body bounds', () => {
  const req = (body: unknown) => ({
    v: 1,
    kind: 'request',
    rid: 1,
    method: 'POST',
    path: '/api/v1/x',
    body,
  })
  const deep = (n: number) => JSON.parse('['.repeat(n) + ']'.repeat(n))
  it('refuses a deeply nested body without throwing', () => {
    for (const n of [10, 5_000, 20_000]) {
      expect(() => DomToNativeSchema.safeParse(req(deep(n)))).not.toThrow()
      expect(DomToNativeSchema.safeParse(req(deep(n))).success).toBe(false)
      expect(parseDomToNative(req(deep(n))).success).toBe(false)
    }
  })
  it('refuses an oversized body and accepts a flat one', () => {
    expect(DomToNativeSchema.safeParse(req(Array(1_001).fill(1))).success).toBe(false)
    expect(DomToNativeSchema.safeParse(req({ symbol: 'INFY', n: 1, a: [1, 2] })).success).toBe(true)
    expect(parseDomToNative(req({ symbol: 'INFY' })).success).toBe(true)
  })
})

describe('tool messages', () => {
  const save = {
    type: 'save',
    name: 'Sector_Rotation_NIFTY_daily_2026-11-27.png',
    mime: 'image/png',
    base64: 'iVBORw0KGgo=',
  }
  const saves = (x: unknown) => ToolIntentSchema.safeParse(x).success
  const event = (e: object) => ({ v: 1, kind: 'event', ...e })
  const ready = (info: object) => event({ name: 'toolReady', info })

  test('a ToolIntent save parses; a bad name, MIME or a 4,000,001-character body is refused', () => {
    expect(saves(save)).toBe(true)
    expect(ok({ v: 1, kind: 'intent', intent: save })).toBe(true)
    // a chart intent is still an intent
    expect(ok({ v: 1, kind: 'intent', intent: { type: 'depth', inst } })).toBe(true)
    expect(ok({ v: 1, kind: 'intent', intent: { ...save, type: 'open' } })).toBe(false)
    expect(saves({ ...save, extra: 1 })).toBe(false)

    for (const name of ['portfolio-tearsheet.html', 'a', 'Sector Rotation 1.png', 'x'.repeat(128)])
      expect(saves({ ...save, name })).toBe(true)
    for (const name of [
      '',
      'x'.repeat(129),
      '../x.png',
      'a/b.png',
      'a\\b.png',
      'a:b.png',
      'a\n.png',
      'ä.png',
      '.',
      '..',
    ])
      expect(saves({ ...save, name })).toBe(false)

    for (const mime of SAVE_MIMES) expect(saves({ ...save, mime })).toBe(true)
    for (const mime of ['image/jpeg', 'IMAGE/PNG', 'text/html;charset=utf-8', 'application/pdf'])
      expect(saves({ ...save, mime })).toBe(false)

    expect(MAX_SAVE_BASE64).toBe(4_000_000)
    expect(saves({ ...save, base64: 'A'.repeat(MAX_SAVE_BASE64) })).toBe(true)
    expect(saves({ ...save, base64: 'A'.repeat(4_000_001) })).toBe(false)
    // too long even when it is well-formed base64
    expect(saves({ ...save, base64: 'A'.repeat(4_000_004) })).toBe(false)
    expect(saves({ ...save, base64: '' })).toBe(true)
    for (const base64 of ['abc', 'ab=c', 'A===', '****', 'iVBORw0KGgo=\n', 'iVBO Rw0K'])
      expect(saves({ ...save, base64 })).toBe(false)
  })

  test('toolReady and violation events parse; an unknown page id does not', () => {
    for (const page of TOOL_PAGE_IDS)
      expect(ok(ready({ page, csp: true, webgl: false }))).toBe(true)
    // tools of the web frontend that are not pages of the app, and malformed info
    for (const page of ['arbitrage', 'optionchain', 'OITRACKER', '', 1])
      expect(ok(ready({ page, csp: true, webgl: true }))).toBe(false)
    expect(ok(ready({ page: 'gex', csp: true }))).toBe(false)
    expect(ok(ready({ page: 'gex', csp: 'yes', webgl: true }))).toBe(false)
    expect(ok(ready({ page: 'gex', csp: true, webgl: true, extra: 1 }))).toBe(false)

    expect(ok(event({ name: 'violation', directive: 'img-src' }))).toBe(true)
    expect(ok(event({ name: 'violation', directive: 'x'.repeat(64) }))).toBe(true)
    expect(ok(event({ name: 'violation', directive: 'x'.repeat(65) }))).toBe(false)
    expect(ok(event({ name: 'violation' }))).toBe(false)
    expect(ok(event({ name: 'violation', directive: 1 }))).toBe(false)
    expect(ok(event({ name: 'violation', directive: 'img-src', url: 'https://x' }))).toBe(false)
  })

  test('the shell events parse within their bounds; the push topics extend TOOL_TOPICS', () => {
    expect(TOOL_PUSH_TOPICS).toEqual({
      init: TOOL_TOPICS.init,
      back: 'tool.back',
      top: 'tool.top',
      surfaceMode: 'tool.surfaceMode',
      refresh: 'tool.refresh',
    })

    for (const overflow of [0, 1, 360, 100_000])
      expect(ok(event({ name: 'layout', overflow }))).toBe(true)
    for (const overflow of [-1, 0.5, 100_001, Number.NaN, '0', null])
      expect(ok(event({ name: 'layout', overflow }))).toBe(false)
    expect(ok(event({ name: 'layout' }))).toBe(false)

    expect(ok(event({ name: 'route', path: '/portfolio-backtester/results' }))).toBe(true)
    expect(ok(event({ name: 'route', path: `/${'x'.repeat(63)}` }))).toBe(true)
    expect(ok(event({ name: 'route', path: `/${'x'.repeat(64)}` }))).toBe(false)
    expect(ok(event({ name: 'route', path: 1 }))).toBe(false)

    expect(ok(event({ name: 'back', handled: true }))).toBe(true)
    expect(ok(event({ name: 'back', handled: false }))).toBe(true)
    expect(ok(event({ name: 'back', handled: 'yes' }))).toBe(false)
    expect(ok(event({ name: 'back' }))).toBe(false)

    expect(ok(event({ name: 'pageError', message: 'x'.repeat(200) }))).toBe(true)
    expect(ok(event({ name: 'pageError', message: 'x'.repeat(201) }))).toBe(false)
    expect(ok(event({ name: 'pageError' }))).toBe(false)

    expect(ok(event({ name: 'reload' }))).toBe(true)
    expect(ok(event({ name: 'reload', page: 'gex' }))).toBe(false)
  })

  test('the six new ids parse; an open intent with path /a?b or 65 characters does not', () => {
    const PART_F = [
      'strikeprofile',
      'volsurface',
      'ivchart',
      'straddle',
      'strategybuilder',
      'strategybuilder-portfolio',
    ] as const
    for (const page of PART_F) {
      expect((TOOL_PAGE_IDS as readonly string[]).includes(page)).toBe(true)
      expect(ok(ready({ page, csp: true, webgl: true }))).toBe(true)
      expect(ok(event({ name: 'toolRoute', page }))).toBe(true)
    }
    expect(TOOL_PAGE_IDS).toHaveLength(16)
    expect(ok(event({ name: 'toolRoute', page: 'arbitrage' }))).toBe(false)
    expect(ok(event({ name: 'toolRoute' }))).toBe(false)
    expect(ok(event({ name: 'toolRoute', page: 'gex', path: '/gex' }))).toBe(false)

    // Vol Surface says what it drew with; nothing else rides on toolReady
    for (const surface of ['3d', 'heatmap'])
      expect(ok(ready({ page: 'volsurface', csp: true, webgl: true, surface }))).toBe(true)
    expect(ok(ready({ page: 'volsurface', csp: true, webgl: true, surface: 'map' }))).toBe(false)

    const open = (path: unknown, search: unknown = '') => ({ type: 'open', path, search })
    const opens = (i: object) => ok({ v: 1, kind: 'intent', intent: i })
    for (const path of ['/optionchain', '/strategybuilder', '/strategybuilder/portfolio', '/a-1'])
      expect(opens(open(path))).toBe(true)
    expect(opens(open('/strategybuilder', 'load=3'))).toBe(true)
    expect(opens(open(`/${'a'.repeat(63)}`))).toBe(true)
    expect(opens(open('/x', `load=${'9'.repeat(251)}`))).toBe(true)
    for (const path of [
      '/a?b',
      `/${'a'.repeat(64)}`,
      '/',
      'optionchain',
      '/OptionChain',
      '/a.b',
      '/a#b',
      'https://evil.example/x',
      '/a b',
      1,
    ])
      expect({ path, ok: opens(open(path)) }).toEqual({ path, ok: false })
    for (const search of ['?load=3', 'load=3#x', 'a=%20', 'a=b c', `load=${'9'.repeat(252)}`, null])
      expect({ search, ok: opens(open('/strategybuilder', search)) }).toEqual({ search, ok: false })
    expect(opens({ type: 'open', path: '/gex' })).toBe(false)
    expect(opens({ ...open('/gex'), name: 'x.png' })).toBe(false)
  })
})

const readyEvent = (info: Record<string, unknown>) => ({
  v: 1,
  kind: 'event',
  name: 'ready',
  info: { bars: 1, indicators: 0, mobile: false, csp: true, ...info },
})

test('a chartState event parses; a bad interval or chart type, a missing field or an extra key is refused', () => {
  const ev = (state: Record<string, unknown>) => ({
    v: 1,
    kind: 'event',
    name: 'chartState',
    state,
  })
  const state = { interval: '15m', chartType: 'heikin-ashi', drawing: false }
  expect(ok(ev(state))).toBe(true)
  expect(ok(ev({ ...state, interval: '15 m' }))).toBe(false)
  expect(ok(ev({ ...state, interval: '' }))).toBe(false)
  expect(ok(ev({ ...state, chartType: 'Heikin Ashi' }))).toBe(false)
  const { drawing: _d, ...noDrawing } = state
  expect(ok(ev(noDrawing))).toBe(false)
  expect(ok(ev({ ...state, x: 1 }))).toBe(false)
})

test('ready may name 32 chart types and 128 favourites; more, a 41-character label or a 17-character code is refused', () => {
  const types = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `t${i}`, label: 'L' }))
  const favs = (n: number) => Array.from({ length: n }, () => '5m')
  expect(ok(readyEvent({ chartTypes: types(32), favourites: favs(128) }))).toBe(true)
  expect(ok(readyEvent({ favourites: null }))).toBe(true)
  expect(ok(readyEvent({ chartTypes: types(33) }))).toBe(false)
  expect(ok(readyEvent({ favourites: favs(129) }))).toBe(false)
  expect(ok(readyEvent({ chartTypes: [{ id: 'bars', label: 'L'.repeat(41) }] }))).toBe(false)
  expect(ok(readyEvent({ favourites: ['1'.repeat(16) + 'm'] }))).toBe(false)
})

test('a ready without the new facts still parses', () => {
  expect(ok(readyEvent({}))).toBe(true)
})
