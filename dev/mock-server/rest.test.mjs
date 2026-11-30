import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { SCOPE_MAP } from './deviceAuth.mjs'
import { optionExpiries } from './options.mjs'
import { appVersionOf, endpointsOf, GET_ROUTES, PROFILES } from './profiles.mjs'
import { startMockServer } from './server.mjs'
import { bearer, postForm, runMain, signIn } from './test-helpers.mjs'

const KEY = 'ab'.repeat(32)
const WRONG_KEY = 'cd'.repeat(32)
const HTML =
  '<!doctype html><html><head><title>OpenAlgo</title></head><body><div id="root"></div></body></html>'
const UNEXPECTED = { status: 'error', message: 'An unexpected error occurred' }
const INVALID_KEY = { status: 'error', message: 'Invalid openalgo apikey' }
const MISSING = ['Missing data for required field.']
const UNKNOWN = ['Unknown field.']
// 2.0.3.6 and 2.0.3.7 are 2.0.3.5 plus device sign-in (deviceAuth.test.mjs); OpenAlgo Desktop's
// profile is 2.0.3.5's surface under its own app-info version.
const FROM_2035 = ['2.0.3.5', '2.0.3.6', '2.0.3.7', 'desktop-1.0.11']
const FROM_2020 = ['2.0.2.0', ...FROM_2035]

const ORDER = {
  strategy: 'mobile',
  exchange: 'NSE',
  symbol: 'RELIANCE',
  action: 'BUY',
  quantity: 1,
  pricetype: 'MARKET',
  product: 'MIS',
  price: 0,
  trigger_price: 0,
}

// A valid request body (without the key) for every endpoint the mock serves.
const BODIES = {
  ping: {},
  funds: {},
  search: { query: 'REL', exchange: 'NSE' },
  analyzer: {},
  'analyzer/toggle': { mode: true },
  quotes: { symbol: 'RELIANCE', exchange: 'NSE' },
  multiquotes: { symbols: [{ symbol: 'RELIANCE', exchange: 'NSE' }] },
  depth: { symbol: 'RELIANCE', exchange: 'NSE' },
  history: {
    symbol: 'RELIANCE',
    exchange: 'NSE',
    interval: 'D',
    start_date: '2026-11-02',
    end_date: '2026-11-20',
  },
  // The first listed expiry as the chain takes it (DDMMMYY).
  optionchain: {
    underlying: 'NIFTY',
    exchange: 'NSE_INDEX',
    expiry_date: optionExpiries(Date.now())[0].replaceAll('-', ''),
  },
  expiry: { symbol: 'NIFTY', exchange: 'NFO', instrumenttype: 'options' },
  multioptiongreeks: { symbols: [{ symbol: 'NIFTY30DEC2624000CE', exchange: 'NFO' }] },
  'portfolio/backtest': {
    holdings: [{ symbol: 'RELIANCE', weight: 1 }],
    start_date: '2025-01-01',
    end_date: '2025-12-31',
  },
  'portfolio/tearsheet': {
    holdings: [{ symbol: 'RELIANCE', weight: 1 }],
    start_date: '2025-01-01',
    end_date: '2025-12-31',
  },
  'portfolio/holdings': {},
  'sip/backtest': {
    symbol: 'NIFTY',
    start_date: '2025-01-01',
    end_date: '2025-12-31',
    amount: 1000,
  },
  sectorrotation: {},
  // The trading endpoints (plan B Task 1); orders.test.mjs covers their behaviour.
  symbol: { symbol: 'RELIANCE', exchange: 'NSE' },
  orderbook: {},
  tradebook: {},
  positionbook: {},
  holdings: {},
  placeorder: ORDER,
  placesmartorder: { ...ORDER, quantity: 1, position_size: 0 },
  splitorder: { ...ORDER, quantity: 10, splitsize: 5 },
  modifyorder: {
    ...ORDER,
    orderid: '251124000000001',
    pricetype: 'LIMIT',
    price: 100,
    disclosed_quantity: 0,
  },
  cancelorder: { strategy: 'mobile', orderid: '251124000000001' },
  cancelallorder: { strategy: 'mobile' },
  closeposition: { strategy: 'mobile' },
  margin: {
    positions: [
      {
        symbol: 'RELIANCE',
        exchange: 'NSE',
        action: 'BUY',
        quantity: '1',
        product: 'MIS',
        pricetype: 'MARKET',
      },
    ],
  },
}
const ENDPOINTS = Object.keys(BODIES)
// These two need an order that exists; the success test places it first.
const NEEDS_ORDER = ['modifyorder', 'cancelorder']
// Answers a file, not JSON; options.test.mjs covers it.
const HTML_REPLY = ['portfolio/tearsheet']

async function mock(t, o = {}) {
  const m = await startMockServer({ wsPort: 'off', ...o })
  t.after(() => m.close())
  return m
}

async function call(m, method, path, body, contentType = 'application/json') {
  const init = { method, headers: {} }
  if (body !== undefined) {
    init.headers['Content-Type'] = contentType
    init.body = typeof body === 'string' ? body : JSON.stringify(body)
  }
  const res = await fetch(m.origin + path, init)
  const text = await res.text()
  let json
  try {
    json = JSON.parse(text)
  } catch {}
  return { status: res.status, type: res.headers.get('content-type') ?? '', text, json }
}

const post = (m, endpoint, body, contentType) =>
  call(m, 'POST', `/api/v1/${endpoint}`, body, contentType)
const withKey = (endpoint, apikey = KEY) => ({ apikey, ...BODIES[endpoint] })
const patchControl = (m, patch) => call(m, 'POST', '/__mock/control', patch)
/** Applies a control patch, which must be accepted. */
async function control(m, patch) {
  const r = await patchControl(m, patch)
  assert.equal(r.status, 200, `${JSON.stringify(patch)}: ${r.text}`)
  return r
}

function assertHtml(r, status) {
  assert.equal(r.status, status)
  assert.match(r.type, /^text\/html/)
  assert.equal(r.text, HTML)
}

// The answer each profile gives for an endpoint it does not have (S6).
function assertMissing(r, profile, path) {
  if (FROM_2035.includes(profile)) {
    assert.equal(r.status, 404)
    assert.deepEqual(r.json, { status: 'error', message: 'Not found', path })
  } else {
    assertHtml(r, profile === '1.0.0.41' ? 404 : 200)
  }
}

// --- Profile table: one test per column, ✓ and – rows alike ------------------

test('profiles are exactly the eight table rows', () => {
  assert.deepEqual(Object.keys(PROFILES), [
    '1.0.0.41',
    '2.0.0.0',
    '2.0.1.6',
    '2.0.2.0',
    '2.0.3.5',
    '2.0.3.6',
    '2.0.3.7',
    'desktop-1.0.11',
  ])
})

test('desktop-1.0.11: OpenAlgo Desktop, 2.0.3.5 under its own version, without device sign-in', async (t) => {
  const { appVersion, ...flags } = PROFILES['desktop-1.0.11']
  assert.equal(appVersion, '1.0.11')
  assert.deepEqual(flags, PROFILES['2.0.3.5'])
  assert.equal(appVersionOf('desktop-1.0.11'), '1.0.11')
  assert.equal(appVersionOf('2.0.3.7'), '2.0.3.7')
  const m = await mock(t, { profile: 'desktop-1.0.11' })
  // web's shape, Desktop's version, and no product field (src-tauri/src/server/routes/auth.rs)
  const info = await call(m, 'GET', '/auth/app-info')
  assert.deepEqual(info.json, { status: 'success', version: '1.0.11', name: 'OpenAlgo' })
  const discovery = await call(m, 'GET', '/.well-known/openalgo-device')
  assert.equal(discovery.status, 404)
  assert.ok(!('device_sign_in' in (discovery.json ?? {})))
  // the e2e flow switches a running 2.0.3.7 mock to it with a control, and a reset puts it back
  const live = await mock(t)
  await control(live, { profile: 'desktop-1.0.11' })
  assert.equal((await call(live, 'GET', '/auth/app-info')).json.version, '1.0.11')
  await call(live, 'POST', '/__mock/reset')
  assert.equal((await call(live, 'GET', '/auth/app-info')).json.version, '2.0.3.7')
})

test('column device: deviceAuth on 2.0.3.6 (the candidate) and 2.0.3.7 only, otherwise 2.0.3.5', () => {
  const device = ['2.0.3.6', '2.0.3.7']
  for (const [id, p] of Object.entries(PROFILES)) {
    assert.equal(p.deviceAuth, device.includes(id), id)
  }
  for (const id of device) {
    assert.deepEqual({ ...PROFILES[id], deviceAuth: false }, PROFILES['2.0.3.5'], id)
  }
})

test('column app-info: 404 html on 1.0.0.41, the version JSON from 2.0.0.0', async (t) => {
  for (const profile of Object.keys(PROFILES)) {
    const m = await mock(t, { profile })
    const r = await call(m, 'GET', '/auth/app-info')
    if (profile === '1.0.0.41') assertHtml(r, 404)
    else {
      assert.equal(r.status, 200)
      assert.deepEqual(r.json, {
        status: 'success',
        version: appVersionOf(profile),
        name: 'OpenAlgo',
      })
    }
  }
})

test('column missing endpoint: 404 html, then 200 html, then 404 JSON from 2.0.3.5', async (t) => {
  for (const profile of Object.keys(PROFILES)) {
    const m = await mock(t, { profile })
    const r = await post(m, 'nosuchendpoint', { apikey: KEY })
    assertMissing(r, profile, '/api/v1/nosuchendpoint')
  }
})

test('column with_greeks: optionchain refuses the field before 2.0.2.0 (S7 third shape)', async (t) => {
  for (const profile of Object.keys(PROFILES)) {
    const m = await mock(t, { profile })
    const r = await post(m, 'optionchain', { ...withKey('optionchain'), with_greeks: true })
    if (FROM_2020.includes(profile)) {
      assert.equal(r.status, 200)
      assert.equal(r.json.status, 'success')
    } else {
      assert.equal(r.status, 400)
      assert.deepEqual(r.json, {
        status: 'error',
        message: 'Validation error',
        errors: { with_greeks: UNKNOWN },
      })
    }
  }
})

test('column portfolio+sip: portfolio/backtest and sip/backtest exist from 2.0.2.0', async (t) => {
  for (const profile of Object.keys(PROFILES)) {
    const m = await mock(t, { profile })
    for (const endpoint of ['portfolio/backtest', 'sip/backtest']) {
      const r = await post(m, endpoint, {})
      if (FROM_2020.includes(profile)) {
        assert.equal(r.status, 400)
        assert.equal(r.json.message.apikey[0], MISSING[0])
      } else assertMissing(r, profile, `/api/v1/${endpoint}`)
    }
  }
})

test('column sectorrotation: present from 2.0.3.5', async (t) => {
  for (const profile of Object.keys(PROFILES)) {
    const m = await mock(t, { profile })
    const r = await post(m, 'sectorrotation', {})
    if (FROM_2035.includes(profile)) {
      assert.equal(r.status, 400)
      assert.equal(r.json.status, 'error')
    } else assertMissing(r, profile, '/api/v1/sectorrotation')
  }
})

test('from 2.0.0.0 every profile has multioptiongreeks and history.source', async (t) => {
  for (const profile of Object.keys(PROFILES)) {
    const m = await mock(t, { profile })
    const presence = await post(m, 'multioptiongreeks', {})
    const source = await post(m, 'history', { ...withKey('history'), source: 'db' })
    if (profile === '1.0.0.41') {
      assertHtml(presence, 404)
      assert.equal(source.status, 400)
      // S7 second shape
      assert.deepEqual(source.json, { status: 'error', message: { source: UNKNOWN } })
    } else {
      assert.equal(presence.status, 400)
      assert.equal(presence.json.message, 'Validation failed')
      assert.equal(source.status, 200)
      assert.equal(source.json.status, 'success')
    }
  }
})

test('swagger lists each profile’s endpoints in the S9 form', async (t) => {
  for (const profile of Object.keys(PROFILES)) {
    const m = await mock(t, { profile })
    const r = await call(m, 'GET', '/api/v1/swagger.json')
    assert.equal(r.status, 200)
    const keys = Object.keys(r.json.paths)
    assert.ok(keys.includes('/ping/'))
    assert.ok(keys.includes('/analyzer/toggle'))
    const ids = keys.map((k) => k.replace(/^\/+|\/+$/g, ''))
    for (const id of ids) assert.equal((await post(m, id, {})).status, 400, id)
    assert.equal(ids.includes('multioptiongreeks'), profile !== '1.0.0.41')
    for (const id of ['symbol', 'orderbook', 'placeorder', 'splitorder', 'margin']) {
      assert.equal(ids.includes(id), profile !== '1.0.0.41', `${profile} ${id}`)
    }
    assert.equal(ids.includes('portfolio/backtest'), FROM_2020.includes(profile))
    assert.equal(ids.includes('sectorrotation'), FROM_2035.includes(profile))
  }
})

// --- Errors -------------------------------------------------------------------

test('POST {} gets a 400 naming apikey, in each endpoint’s own shape', async (t) => {
  const m = await mock(t)
  assert.deepEqual((await post(m, 'ping', {})).json, {
    status: 'error',
    message: { apikey: MISSING },
  })
  assert.deepEqual((await post(m, 'analyzer', {})).json, {
    status: 'error',
    message: "{'apikey': ['Missing data for required field.']}",
  })
  const mog = await post(m, 'multioptiongreeks', {})
  assert.deepEqual(mog.json, {
    status: 'error',
    message: 'Validation failed',
    errors: { apikey: MISSING, symbols: MISSING },
  })
  for (const endpoint of ENDPOINTS) {
    const r = await post(m, endpoint, {})
    assert.equal(r.status, 400, endpoint)
    assert.equal(r.json.status, 'error', endpoint)
    if (endpoint !== 'sectorrotation') assert.match(JSON.stringify(r.json), /apikey/, endpoint)
  }
})

test('a POST without a JSON Content-Type gets the Flask 3.1 500', async (t) => {
  const m = await mock(t)
  for (const endpoint of ENDPOINTS) {
    const r = await post(m, endpoint, '{}', 'text/plain;charset=UTF-8')
    assert.equal(r.status, 500, endpoint)
    assert.deepEqual(r.json, UNEXPECTED, endpoint)
  }
  assert.equal((await post(m, 'ping', { apikey: KEY }, 'text/plain')).status, 500)
})

test('a wrong key gets 403 Invalid openalgo apikey (multioptiongreeks: 401)', async (t) => {
  const m = await mock(t)
  for (const endpoint of ENDPOINTS) {
    const r = await post(m, endpoint, withKey(endpoint, WRONG_KEY))
    // restx_api/multi_option_greeks.py:104-110 answers 401 for a bad key.
    assert.equal(r.status, endpoint === 'multioptiongreeks' ? 401 : 403, endpoint)
    assert.deepEqual(r.json, INVALID_KEY, endpoint)
  }
})

test('every endpoint answers a valid request with success', async (t) => {
  const m = await mock(t)
  const limit = { apikey: KEY, ...ORDER, pricetype: 'LIMIT', price: 100 }
  const { orderid } = (await post(m, 'placeorder', limit)).json
  for (const endpoint of ENDPOINTS) {
    const body = NEEDS_ORDER.includes(endpoint)
      ? { ...withKey(endpoint), orderid }
      : withKey(endpoint)
    const r = await post(m, endpoint, body)
    assert.equal(r.status, 200, endpoint)
    if (HTML_REPLY.includes(endpoint)) assert.match(r.type, /^text\/html/, endpoint)
    else assert.equal(r.json.status, 'success', endpoint)
  }
})

test('S7 unknown fields: an extra analyzer field and an extra multioptiongreeks field', async (t) => {
  const m = await mock(t)
  assert.deepEqual((await post(m, 'analyzer', { apikey: KEY, extra: 1 })).json, {
    status: 'error',
    message: "{'extra': ['Unknown field.']}",
  })
  const r = await post(m, 'multioptiongreeks', { ...withKey('multioptiongreeks'), extra: 1 })
  assert.equal(r.status, 400)
  assert.deepEqual(r.json, {
    status: 'error',
    message: 'Validation failed',
    errors: { extra: UNKNOWN },
  })
})

// --- Data ---------------------------------------------------------------------

test('multiquotes returns number prices, as /quotes does, with an error entry for an unknown symbol', async (t) => {
  const m = await mock(t)
  const r = await post(m, 'multiquotes', {
    apikey: KEY,
    symbols: [
      { symbol: 'RELIANCE', exchange: 'NSE' },
      { symbol: 'NOT LISTED', exchange: 'NSE' },
    ],
  })
  assert.equal(r.status, 200)
  const [bad, good] = r.json.results
  assert.deepEqual(Object.keys(bad).sort(), ['error', 'exchange', 'symbol'])
  assert.equal(bad.symbol, 'NOT LISTED')
  assert.match(bad.error, /^Symbol 'NOT LISTED' not found for exchange 'NSE'/)
  assert.equal(good.symbol, 'RELIANCE')
  for (const f of ['ltp', 'open', 'high', 'low', 'prev_close', 'bid', 'ask', 'volume', 'oi']) {
    assert.equal(typeof good.data[f], 'number', f)
    assert.ok(Number.isFinite(good.data[f]), f)
  }
  // on a 0.05 tick, two decimals at most
  assert.equal(Math.round(good.data.ltp * 100) / 100, good.data.ltp)
  // the same keys and kinds as /quotes
  const one = await post(m, 'quotes', { apikey: KEY, symbol: 'RELIANCE', exchange: 'NSE' })
  assert.deepEqual(Object.keys(good.data).sort(), Object.keys(one.json.data).sort())
  for (const [k, v] of Object.entries(one.json.data)) assert.equal(typeof good.data[k], typeof v, k)
  const none = await post(m, 'multiquotes', {
    apikey: KEY,
    symbols: [{ symbol: 'NOT LISTED', exchange: 'NSE' }],
  })
  assert.equal(none.status, 400)
  assert.equal(none.json.status, 'error')
  assert.equal(none.json.invalid_symbols[0].symbol, 'NOT LISTED')
})

test('depth returns 5 bid and 5 ask levels around the LTP', async (t) => {
  const m = await mock(t)
  const { data } = (await post(m, 'depth', withKey('depth'))).json
  assert.equal(data.bids.length, 5)
  assert.equal(data.asks.length, 5)
  for (const level of [...data.bids, ...data.asks]) {
    assert.deepEqual(Object.keys(level).sort(), ['price', 'quantity'])
  }
  assert.ok(data.bids[0].price < data.asks[0].price)
  assert.ok(data.bids[0].price > data.bids[4].price)
})

test('funds, depth, multiquotes and analyzer carry the docs fixtures’ fields', async (t) => {
  const m = await mock(t)
  const fixture = (name) =>
    JSON.parse(
      readFileSync(new URL(`../../test/fixtures/openalgo-docs/${name}.json`, import.meta.url)),
    )
  const keys = (o) => Object.keys(o).sort()
  for (const name of ['funds', 'depth', 'analyzer-live']) {
    const endpoint = name.replace('-live', '')
    const r = await post(m, endpoint, withKey(endpoint))
    assert.ok(fixture(name)._source.startsWith('openalgo-docs/'))
    assert.deepEqual(keys(r.json.data), keys(fixture(name).data), name)
  }
  const mq = await post(m, 'multiquotes', withKey('multiquotes'))
  assert.deepEqual(keys(mq.json.results[0].data), keys(fixture('multiquotes').results[0].data))
  await control(m, { analyzer: true })
  const an = await post(m, 'analyzer', withKey('analyzer'))
  assert.equal(an.json.data.mode, fixture('analyzer-analyze').data.mode)
  assert.deepEqual(keys(an.json.data), keys(fixture('analyzer-analyze').data))
})

// --- Controls: one test per field ----------------------------------------------

test('control profile switches the emulated version', async (t) => {
  const m = await mock(t)
  await control(m, { profile: '2.0.0.0' })
  assert.equal((await call(m, 'GET', '/auth/app-info')).json.version, '2.0.0.0')
  assertMissing(await post(m, 'sectorrotation', {}), '2.0.0.0')
})

test('control brokerLoggedOut: 403 everywhere except search', async (t) => {
  const m = await mock(t)
  await control(m, { brokerLoggedOut: true })
  for (const endpoint of ENDPOINTS) {
    const r = await post(m, endpoint, withKey(endpoint))
    if (endpoint === 'search') assert.equal(r.status, 200)
    else {
      assert.equal(r.status, 403, endpoint)
      assert.deepEqual(r.json, INVALID_KEY, endpoint)
    }
  }
})

test('control semiAuto: analyzer/toggle still succeeds (the server bug, spec 5.9)', async (t) => {
  const m = await mock(t)
  assert.equal((await call(m, 'GET', '/__mock/control')).json.semiAuto, false)
  assert.equal((await control(m, { semiAuto: true })).json.semiAuto, true)
  const r = await post(m, 'analyzer/toggle', { apikey: KEY, mode: true })
  assert.equal(r.status, 200)
  assert.equal(r.json.data.mode, 'analyze')
  assert.equal(r.json.data.message, 'Analyzer mode switched to analyze')
  assert.equal((await call(m, 'GET', '/__mock/control')).json.semiAuto, true)
})

test('control analyzer: sets the mode that analyzer reports and toggle changes', async (t) => {
  const m = await mock(t)
  await control(m, { analyzer: true })
  const on = await post(m, 'analyzer', { apikey: KEY })
  assert.deepEqual(on.json.data, { mode: 'analyze', analyze_mode: true, total_logs: 0 })
  const off = await post(m, 'analyzer/toggle', { apikey: KEY, mode: false })
  assert.equal(off.json.data.mode, 'live')
  assert.equal((await call(m, 'GET', '/__mock/control')).json.analyzer, false)
  const bad = await post(m, 'analyzer/toggle', { apikey: KEY, mode: 'analyze' })
  assert.deepEqual(bad.json, { status: 'error', message: "{'mode': ['Not a valid boolean.']}" })
})

test('control appInfo: false makes app-info answer as a missing route', async (t) => {
  const m = await mock(t)
  await control(m, { appInfo: false })
  assertHtml(await call(m, 'GET', '/auth/app-info'), 404)
  await control(m, { profile: '2.0.0.0' })
  assertHtml(await call(m, 'GET', '/auth/app-info'), 200)
})

test('control swagger: false makes swagger.json answer as a missing route', async (t) => {
  const m = await mock(t)
  await control(m, { swagger: false })
  assertMissing(await call(m, 'GET', '/api/v1/swagger.json'), '2.0.3.7', '/api/v1/swagger.json')
  await control(m, { profile: '2.0.2.0' })
  assertHtml(await call(m, 'GET', '/api/v1/swagger.json'), 200)
})

test('control banned: both S4 forms, and control keeps working while banned', async (t) => {
  const m = await mock(t)
  await control(m, { banned: 'text' })
  for (const r of [
    await post(m, 'funds', withKey('funds')),
    await call(m, 'GET', '/auth/app-info'),
  ]) {
    assert.equal(r.status, 403)
    assert.match(r.type, /^text\/plain/)
    assert.equal(r.text, 'Access Denied: Your IP has been banned')
  }
  assert.equal((await control(m, { banned: 'json' })).status, 200)
  const r = await post(m, 'funds', withKey('funds'))
  assert.equal(r.status, 403)
  assert.match(r.type, /^application\/json/)
  assert.deepEqual(r.json, { error: 'Access Denied' })
  assert.equal((await call(m, 'GET', '/__mock/control')).json.banned, 'json')
  await control(m, { banned: false })
  assert.equal((await post(m, 'funds', withKey('funds'))).status, 200)
})

test('control rateLimited: the three S5 shapes on /api/v1, swagger exempt', async (t) => {
  const m = await mock(t)
  await control(m, { rateLimited: 'restx' })
  const restx = await post(m, 'funds', withKey('funds'))
  assert.equal(restx.status, 429)
  assert.deepEqual(restx.json, { message: '10 per 1 second' })
  assert.equal((await call(m, 'GET', '/api/v1/swagger.json')).status, 200)
  await control(m, { rateLimited: 'busy' })
  const busy = await post(m, 'funds', withKey('funds'))
  assert.equal(busy.status, 429)
  assert.equal(busy.json.status, 'error')
  assert.match(busy.json.message, /pacing requests to stay within your broker's rate limit/)
  await control(m, { rateLimited: 'nginx' })
  const nginx = await post(m, 'funds', withKey('funds'))
  assert.equal(nginx.status, 429)
  assert.match(nginx.type, /^text\/html/)
  assert.match(nginx.text, /<title>429 Too Many Requests<\/title>[\s\S]*nginx/)
  await control(m, { rateLimited: false })
  assert.equal((await post(m, 'funds', withKey('funds'))).status, 200)
})

test('control failNext: the next request to that path gets the given answer, once', async (t) => {
  const m = await mock(t)
  await control(m, {
    failNext: {
      path: 'funds',
      status: 502,
      body: '<html>Bad gateway</html>',
      contentType: 'text/html',
    },
  })
  assert.equal((await post(m, 'ping', withKey('ping'))).status, 200)
  const failed = await post(m, 'funds', withKey('funds'))
  assert.equal(failed.status, 502)
  assert.match(failed.type, /^text\/html/)
  assert.equal(failed.text, '<html>Bad gateway</html>')
  assert.equal((await post(m, 'funds', withKey('funds'))).status, 200)
  await control(m, { failNext: { path: '/auth/app-info', status: 500, body: { status: 'error' } } })
  const json = await call(m, 'GET', '/auth/app-info')
  assert.equal(json.status, 500)
  assert.deepEqual(json.json, { status: 'error' })
  assert.equal((await call(m, 'GET', '/__mock/control')).json.failNext, null)
})

test('control rejects an unknown field or a bad value with 400', async (t) => {
  const m = await mock(t)
  for (const patch of [
    { nope: true },
    { profile: '9.9.9.9' },
    { banned: 'yes' },
    { rateLimited: true },
    { maxDepth: 10 },
    { absentFields: 'close' },
    { failNext: { status: 500 } },
    { closeSockets: 1005 },
  ]) {
    const r = await patchControl(m, patch)
    assert.equal(r.status, 400, JSON.stringify(patch))
    assert.equal(typeof r.json.error, 'string')
  }
  assert.equal((await call(m, 'GET', '/__mock/control')).json.profile, '2.0.3.7')
})

test('POST /__mock/reset restores the start state and clears the stats', async (t) => {
  const m = await mock(t, { profile: '2.0.2.0' })
  const initial = (await call(m, 'GET', '/__mock/control')).json
  await post(m, 'funds', withKey('funds'))
  await control(m, { profile: '2.0.3.5', banned: 'json', analyzer: true, maxDepth: 20 })
  await control(m, { failNext: { path: 'funds', status: 500, body: {} } })
  const reset = await call(m, 'POST', '/__mock/reset')
  assert.equal(reset.status, 200)
  assert.deepEqual(reset.json, initial)
  assert.deepEqual(initial.stats, {
    requests: {},
    wsConnections: 0,
    wsAuthAttempts: 0,
    lastBody: {},
    device: {
      codeRequests: 0,
      polls: 0,
      refreshes: 0,
      revokes: 0,
      pending: [],
      grants: [],
      lastAuth: {},
      mcpHits: {},
    },
    orders: {},
  })
  assert.equal((await post(m, 'funds', withKey('funds'))).status, 200)
  assert.equal((await call(m, 'GET', '/auth/app-info')).json.version, '2.0.2.0')
})

// --- Device sign-in: the /api/v1 gate (2.0.3.7; design section 16) ------------------------

const device = (t, o = {}) => mock(t, { profile: '2.0.3.7', ...o })
const challenge = (error, scope) =>
  `Bearer realm="openalgo", error="${error}"${scope ? `, scope="${scope}"` : ''}`
// The PRD's sentences, and the server's (utils/device_auth/guard.py, api_gate.py) where the
// PRD gives none.
const TURNED_OFF = 'Device sign-in is turned off on this server.'
const NOT_READY = 'Device sign-in is not ready on this server. Use your API key for now.'
const NO_SIGN_IN = 'This request did not carry a valid sign-in. Sign in again from the app.'
const NOT_VALID = "This device's sign-in is not valid. Sign in again from the app."
const EXPIRED = "This device's sign-in has expired. The app renews it on its own; try again."
const SIGNED_OUT = 'This device was signed out. Sign in again from the app.'
const UNMAPPED = 'Signed-in devices cannot use this part of the API. Use your API key for it.'
const NO_TRADING =
  'This device was not allowed to trade. Sign it out and sign it in again with Trading ticked.'
const NO_MARKET =
  'This device was not allowed to read market data. Sign it out and sign it in again with ' +
  'Market data ticked.'
const NO_ACCOUNT =
  'This device was not allowed to see your account. Sign it out and sign it in again with ' +
  'Account ticked.'
const TRADING_OFF = 'Trading from signed-in devices is turned off on this server.'
const NOTHING_GRANTED = 'This device has no permissions left. Sign it out and sign it in again.'
const UNREADABLE = 'The app sent a request this server cannot read. Update the app and try again.'

/** A refusal: the API's body with the OAuth error, the RFC 6750 challenge, and no-store. */
function assertRefused(r, status, error, message, scope) {
  assert.equal(r.status, status, r.text)
  assert.deepEqual(r.json, { status: 'error', message, error })
  assert.equal(r.headers.get('www-authenticate'), challenge(error, scope))
  assert.equal(r.headers.get('cache-control'), 'no-store')
}

async function lastAuth(m) {
  return (await call(m, 'GET', '/__mock/control')).json.stats.device.lastAuth
}

test('gate precedence: an API key anywhere takes today’s path, and the Bearer is not verified', async (t) => {
  const m = await device(t)
  const junk = 'not.a.token'
  // In the body: the key decides, right or wrong.
  const ok = await bearer(m, 'POST', 'funds', junk, { apikey: KEY })
  assert.equal(ok.status, 200)
  assert.equal(ok.json.status, 'success')
  assert.deepEqual(
    (await bearer(m, 'POST', 'funds', junk, { apikey: WRONG_KEY })).json,
    INVALID_KEY,
  )
  // In the query or X-API-KEY: today's path, whose body then lacks the key.
  for (const [path, headers] of [
    ['funds?apikey=x', {}],
    ['funds', { 'X-API-KEY': KEY }],
  ]) {
    const r = await bearer(m, 'POST', path, junk, {}, headers)
    assert.equal(r.status, 400, path)
    assert.deepEqual(r.json, { status: 'error', message: { apikey: MISSING } }, path)
  }
  const csv = await bearer(m, 'GET', `instruments?apikey=${KEY}&format=csv`, junk)
  assert.equal(csv.status, 200)
  assert.match(csv.type, /^text\/csv/)
  // Not Bearer: today's path.
  const basic = await call(m, 'POST', '/api/v1/funds', {})
  assert.equal(basic.status, 400)
  const other = await fetch(`${m.origin}/api/v1/funds`, {
    method: 'POST',
    headers: { Authorization: 'Basic dXNlcjpwYXNz', 'Content-Type': 'application/json' },
    body: '{}',
  })
  assert.equal(other.status, 400)
  assert.deepEqual(await lastAuth(m), { funds: 'none', instruments: 'apikey' })
  // A key in a body not sent as JSON counts too (the server parses the raw body): today's path,
  // where Flask refuses request.json without a JSON Content-Type.
  const plain = await fetch(`${m.origin}/api/v1/funds`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${junk}`, 'Content-Type': 'text/plain' },
    body: JSON.stringify({ apikey: KEY }),
  })
  assert.equal(plain.status, 500)
  assert.equal(plain.headers.get('www-authenticate'), null)
  assert.equal((await lastAuth(m)).funds, 'apikey')
  // A token is read from the Authorization header only, never from the query or the body.
  const { access_token: token } = await signIn(m)
  for (const [path, body] of [
    [`funds?access_token=${token}`, {}],
    ['funds', { access_token: token }],
  ]) {
    // Today's validation: the key is missing (and a body access_token is an unknown field).
    const r = await call(m, 'POST', `/api/v1/${path}`, body)
    assert.equal(r.status, 400, path.slice(0, 5))
    assert.deepEqual(r.json.message.apikey, MISSING)
    assert.equal('error' in r.json, false)
  }
  // A key still works whatever the device controls say.
  await control(m, { deviceAuth: 'off', deviceRefuseTokens: true })
  assert.equal((await bearer(m, 'POST', 'ping', junk, { apikey: KEY })).status, 200)
  assert.equal((await lastAuth(m)).ping, 'apikey')
  // OPTIONS and a wrong method never reach the gate.
  assert.equal((await bearer(m, 'OPTIONS', 'funds', junk)).status, 405)
  assert.equal((await bearer(m, 'GET', 'funds', junk)).status, 405)
  // Before 2.0.3.7 there is no gate: a Bearer without a key is today's validation error.
  const old = await mock(t, { profile: '2.0.3.5' })
  const tokenless = await bearer(old, 'POST', 'funds', junk, {})
  assert.deepEqual(tokenless.json, { status: 'error', message: { apikey: MISSING } })
  assert.equal((await lastAuth(old)).funds, 'bearer')
})

test('gate refusals: off, malformed, unknown, expired, refused, revoked, each with its sentence', async (t) => {
  const m = await device(t)
  const tokens = await signIn(m)
  const funds = (token = tokens.access_token, o) => bearer(m, 'POST', 'funds', token, {}, o)
  assert.equal((await funds()).status, 200)
  assert.equal((await lastAuth(m)).funds, 'bearer')

  for (const [mode, sentence] of [
    ['off', TURNED_OFF],
    ['not_ready', NOT_READY],
  ]) {
    await control(m, { deviceAuth: mode })
    assertRefused(await funds(), 401, 'invalid_token', sentence)
  }
  await control(m, { deviceAuth: 'on' })
  for (const header of ['Bearer', 'Bearer a b', 'Bearer a,b', 'bearer "quoted"']) {
    const r = await fetch(`${m.origin}/api/v1/funds`, {
      method: 'POST',
      headers: { Authorization: header, 'Content-Type': 'application/json' },
      body: '{}',
    })
    assertRefused(
      { status: r.status, headers: r.headers, text: header, json: await r.json() },
      401,
      'invalid_request',
      NO_SIGN_IN,
    )
  }
  assertRefused(await funds('abc.def.ghi'), 401, 'invalid_token', NOT_VALID)
  // The scheme is case-insensitive.
  assert.equal(
    (await funds(undefined, { Authorization: `bearer ${tokens.access_token}` })).status,
    200,
  )
  await control(m, { deviceRefuseTokens: true })
  assertRefused(await funds(), 401, 'invalid_token', NOT_VALID)
  await control(m, { deviceRefuseTokens: false })
  assert.equal((await funds()).status, 200)

  await control(m, { deviceExpireAccess: true })
  assertRefused(await funds(), 401, 'invalid_token', EXPIRED)
  const fresh = await signIn(m)
  assert.equal((await funds(fresh.access_token)).status, 200)
  await control(m, { deviceRevoke: { device_id: fresh.device_id } })
  assertRefused(await funds(fresh.access_token), 401, 'invalid_token', SIGNED_OUT)
  // The scope check comes before the grant check (PRD steps 4 and 5).
  assertRefused(
    await bearer(m, 'POST', 'analyzer/toggle', fresh.access_token, { mode: true }),
    403,
    'insufficient_scope',
    UNMAPPED,
  )
})

test('gate scopes: each route needs its scope; Trading counts for nothing while deviceWrite is off', async (t) => {
  const m = await device(t)
  const market = (await signIn(m, { scopes: ['read:market'] })).access_token
  const account = (await signIn(m, { scopes: ['read:account'] })).access_token
  const all = (await signIn(m)).access_token
  assertRefused(
    await bearer(m, 'POST', 'funds', market, {}),
    403,
    'insufficient_scope',
    NO_ACCOUNT,
    'read:account',
  )
  assertRefused(
    await bearer(m, 'POST', 'quotes', account, BODIES.quotes),
    403,
    'insufficient_scope',
    NO_MARKET,
    'read:market',
  )
  assertRefused(
    await bearer(m, 'POST', 'placeorder', account, ORDER),
    403,
    'insufficient_scope',
    NO_TRADING,
    'write:orders',
  )
  assertRefused(
    await bearer(m, 'GET', 'instruments?format=csv', account),
    403,
    'insufficient_scope',
    NO_MARKET,
    'read:market',
  )
  // ping takes any scope.
  for (const token of [market, account]) {
    assert.equal((await bearer(m, 'POST', 'ping', token, {})).status, 200)
  }
  // Not for devices, whatever the token holds; HEAD is unmapped.
  for (const [method, path, body] of [
    ['POST', 'analyzer/toggle', { mode: true }],
    ['GET', 'swagger.json'],
    ['HEAD', 'instruments'],
  ]) {
    const r = await bearer(m, method, path, all, body)
    assert.equal(r.status, 403, path)
    assert.equal(r.headers.get('www-authenticate'), challenge('insufficient_scope'), path)
    if (method !== 'HEAD')
      assert.deepEqual(r.json, { status: 'error', message: UNMAPPED, error: 'insufficient_scope' })
  }
  assert.equal((await call(m, 'GET', '/__mock/control')).json.analyzer, false)
  // deviceWrite off (the server's switch that keeps Trading from devices): Trading is refused in
  // any token, and a token that held only Trading holds nothing.
  const tradingOnly = (await signIn(m, { scopes: ['write:orders'] })).access_token
  await control(m, { deviceWrite: false })
  for (const token of [all, tradingOnly]) {
    assertRefused(
      await bearer(m, 'POST', 'placeorder', token, ORDER),
      403,
      'insufficient_scope',
      TRADING_OFF,
      'write:orders',
    )
  }
  assert.equal((await bearer(m, 'POST', 'funds', all, {})).status, 200)
  assertRefused(
    await bearer(m, 'POST', 'ping', tradingOnly, {}),
    403,
    'insufficient_scope',
    NOTHING_GRANTED,
  )
  await control(m, { deviceWrite: true })
  assert.equal((await bearer(m, 'POST', 'ping', tradingOnly, {})).status, 200)
})

test('gate scopes follow the grant: a narrowing refresh limits the older access tokens too', async (t) => {
  const m = await device(t)
  const wide = await signIn(m)
  assert.equal((await bearer(m, 'POST', 'funds', wide.access_token, {})).status, 200)
  const narrow = await postForm(m, '/oauth/device/token', {
    grant_type: 'refresh_token',
    refresh_token: wide.refresh_token,
    client_id: 'openalgo-mobile',
    scope: 'read:market',
  })
  assert.equal(narrow.json.scope, 'read:market')
  for (const token of [wide.access_token, narrow.json.access_token]) {
    assertRefused(
      await bearer(m, 'POST', 'funds', token, {}),
      403,
      'insufficient_scope',
      NO_ACCOUNT,
      'read:account',
    )
    assert.equal((await bearer(m, 'POST', 'quotes', token, BODIES.quotes)).status, 200)
  }
})

test('scope map: the PRD’s 77 pairs plus restx’s two, and every route a profile serves is in it', async (t) => {
  const byScope = {}
  for (const scope of Object.values(SCOPE_MAP)) byScope[scope] = (byScope[scope] ?? 0) + 1
  assert.deepEqual(byScope, {
    'write:orders': 17,
    'read:account': 17,
    'read:market': 25,
    any: 1,
    not_for_devices: 19,
  })
  for (const profile of Object.keys(PROFILES)) {
    const v = PROFILES[profile]
    for (const id of endpointsOf(v)) assert.ok(`POST ${id}` in SCOPE_MAP, `${profile} POST ${id}`)
    for (const [id, served] of Object.entries(GET_ROUTES)) {
      if (served(v)) assert.ok(`GET ${id}` in SCOPE_MAP, `${profile} GET ${id}`)
    }
  }
  // Through the gate with every scope: each served route reaches its handler (which then
  // validates the empty body), except the toggle.
  const m = await device(t)
  const token = (await signIn(m)).access_token
  for (const id of endpointsOf(PROFILES['2.0.3.7'])) {
    const r = await bearer(m, 'POST', id, token, {})
    if (id === 'analyzer/toggle') assert.equal(r.status, 403, id)
    else {
      assert.notEqual(r.status, 401, id)
      assert.notEqual(r.json?.error, 'insufficient_scope', id)
      assert.notEqual(r.json?.error, 'invalid_token', id)
    }
  }
  for (const id of Object.keys(GET_ROUTES)) {
    assert.equal((await bearer(m, 'GET', id, token)).status, 200, id)
  }
})

test('substitution: today’s handlers answer a token as they answer the key', async (t) => {
  const m = await device(t)
  const { access_token: token } = await signIn(m)
  const limit = { ...ORDER, pricetype: 'LIMIT', price: 100 }
  const { orderid } = (await bearer(m, 'POST', 'placeorder', token, limit)).json
  assert.ok(orderid)
  for (const endpoint of ENDPOINTS.filter((e) => e !== 'analyzer/toggle')) {
    const body = NEEDS_ORDER.includes(endpoint)
      ? { ...BODIES[endpoint], orderid }
      : BODIES[endpoint]
    const r = await bearer(m, 'POST', endpoint, token, body)
    assert.equal(r.status, 200, `${endpoint}: ${r.text.slice(0, 200)}`)
    if (HTML_REPLY.includes(endpoint)) assert.match(r.type, /^text\/html/, endpoint)
    else assert.equal(r.json.status, 'success', endpoint)
  }
  for (const id of ['instruments', 'portfolio/benchmarks']) {
    assert.equal((await bearer(m, 'GET', id, token)).json.status, 'success', id)
  }
  // The validation errors are the key's own (the key is in the body the handler sees).
  assert.deepEqual((await bearer(m, 'POST', 'analyzer', token, { extra: 1 })).json, {
    status: 'error',
    message: "{'extra': ['Unknown field.']}",
  })
  // A body that is not a JSON object has nowhere to put the key.
  const funds = (body, headers) =>
    fetch(`${m.origin}/api/v1/funds`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, ...headers },
      body,
    })
  for (const [body, type] of [
    ['[1]', 'application/json'],
    ['not json', 'application/json'],
    ['"text"', 'text/plain'],
  ]) {
    const sent = await funds(body, { 'Content-Type': type })
    const r = { status: sent.status, headers: sent.headers, text: body, json: await sent.json() }
    assertRefused(r, 400, 'invalid_request', UNREADABLE)
  }
  // An object, or no body at all, gets the key whatever the Content-Type says: the gate replaces
  // the request's parsed JSON, which the endpoint then reads.
  for (const [body, headers] of [
    ['{}', { 'Content-Type': 'text/plain' }],
    ['{}', {}],
    ['', { 'Content-Type': 'application/json' }],
    [undefined, {}],
  ]) {
    const sent = await funds(body, headers)
    assert.equal(sent.status, 200, JSON.stringify([body, headers]))
    assert.equal((await sent.json()).status, 'success')
  }
  const stats = (await call(m, 'GET', '/__mock/control')).json.stats
  assert.equal(stats.device.lastAuth.placeorder, 'bearer')
  assert.equal(stats.device.lastAuth.instruments, 'bearer')
  // The body as sent: the substituted key is not kept.
  assert.deepEqual(stats.lastBody.placeorder, ORDER)
})

test('substitution keeps every control: analyzer, semiAuto and brokerLoggedOut answer as for the key', async (t) => {
  const m = await device(t)
  const { access_token: token } = await signIn(m)
  await control(m, { analyzer: true })
  const placed = await bearer(m, 'POST', 'placeorder', token, ORDER)
  const keyed = await post(m, 'placeorder', { apikey: KEY, ...ORDER })
  assert.equal(placed.status, keyed.status)
  assert.deepEqual(Object.keys(placed.json).sort(), Object.keys(keyed.json).sort())
  assert.equal(placed.json.mode, 'analyze')
  const book = (await bearer(m, 'POST', 'orderbook', token, {})).json.data.orders
  assert.ok(book.some((o) => o.orderid === placed.json.orderid))
  await control(m, { analyzer: false, semiAuto: true })
  const queued = await bearer(m, 'POST', 'placeorder', token, ORDER)
  const queuedKey = await post(m, 'placeorder', { apikey: KEY, ...ORDER })
  assert.equal(queued.status, queuedKey.status)
  assert.equal(queued.json.mode, queuedKey.json.mode)
  assert.equal(queued.json.status, queuedKey.json.status)
  await control(m, { semiAuto: false, brokerLoggedOut: true })
  for (const endpoint of ['funds', 'quotes', 'placeorder', 'orderbook', 'ping']) {
    const r = await bearer(m, 'POST', endpoint, token, BODIES[endpoint])
    assert.equal(r.status, 403, endpoint)
    assert.deepEqual(r.json, INVALID_KEY, endpoint)
    assert.equal(r.headers.get('www-authenticate'), null, endpoint)
  }
  assert.equal((await bearer(m, 'POST', 'search', token, BODIES.search)).status, 200)
  // The 429s answer a token as they answer the key.
  await control(m, { brokerLoggedOut: false, rateLimited: 'restx' })
  assert.deepEqual((await bearer(m, 'POST', 'funds', token, {})).json, {
    message: '10 per 1 second',
  })
  // nginx answers before the app, so before the gate.
  await control(m, { rateLimited: 'nginx' })
  assert.equal((await bearer(m, 'POST', 'funds', 'junk', {})).status, 429)
  await control(m, { rateLimited: 'restx' })
  assert.equal((await bearer(m, 'POST', 'funds', 'junk', {})).status, 401)
})

test('no secret in lastBody, lastAuth or the snapshot after Bearer requests', async (t) => {
  const m = await device(t)
  const tokens = await signIn(m)
  await bearer(m, 'POST', 'placeorder', tokens.access_token, ORDER)
  await bearer(m, 'GET', 'instruments', tokens.access_token)
  await bearer(m, 'POST', 'funds', 'junk.token.here', {})
  const text = (await call(m, 'GET', '/__mock/control')).text
  for (const secret of [tokens.access_token, tokens.refresh_token, KEY]) {
    assert.ok(!text.includes(secret))
  }
  assert.ok(!text.includes('junk.token.here'))
  const { lastAuth: auth } = JSON.parse(text).stats.device
  assert.deepEqual(auth, { placeorder: 'bearer', instruments: 'bearer', funds: 'bearer' })
})

// --- main.mjs ---------------------------------------------------------------------

test('main.mjs reads the env and prints MOCK_READY with a loopback origin', async (t) => {
  const off = await runMain(t, { PORT: '0', WS_PORT: 'off', HOST: '0.0.0.0' })
  const [, origin] = /^MOCK_READY rest=(http:\/\/127\.0\.0\.1:\d+) ws=off$/.exec(off) ?? []
  assert.ok(origin, off)
  assert.equal((await (await fetch(`${origin}/auth/app-info`)).json()).version, '2.0.3.7')

  const on = await runMain(t, {
    PORT: '0',
    WS_PORT: '0',
    HOST: '127.0.0.1',
    PROFILE: '2.0.0.0',
    MOCK_API_KEY: WRONG_KEY,
  })
  const [, origin2] =
    /^MOCK_READY rest=(http:\/\/127\.0\.0\.1:\d+) ws=ws:\/\/127\.0\.0\.1:\d+$/.exec(on) ?? []
  assert.ok(origin2, on)
  assert.equal((await (await fetch(`${origin2}/auth/app-info`)).json()).version, '2.0.0.0')
  const funds = await fetch(`${origin2}/api/v1/funds`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ apikey: WRONG_KEY }),
  })
  assert.equal(funds.status, 200)
})
