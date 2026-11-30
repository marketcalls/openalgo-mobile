// Chart sync's routes on the 2.0.3.7 mock (chartSync.mjs; the app's chart sync design 13.1):
// every control, the guard order and its sentences, the version and budget rules, the ETag over
// the server's inputs, If-None-Match, gzip, the headers, revision 0, the modules and the
// instrument facts, stall and trickle, and stats that never hold a token. No token is written in
// this file: each comes from a sign-in at run time.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import http from 'node:http'
import { test } from 'node:test'
import { gunzipSync } from 'node:zlib'
import { canonical, etagMatches } from './chartSync.mjs'
import { startMockServer } from './server.mjs'
import { control, signIn } from './test-helpers.mjs'

const FIXTURE = JSON.parse(
  readFileSync(new URL('../../test/fixtures/chartSync/state-reply.json', import.meta.url), 'utf8'),
).data
const moduleText = (name) =>
  readFileSync(new URL(`../../test/fixtures/chartSync/modules/${name}`, import.meta.url), 'utf8')
const VWAP_SHA = FIXTURE.modules.indicators[0].sha256
const RSI_SHA = FIXTURE.modules.openscript[0].sha256
/**
 * The fixture's manifest as OpenAlgo 2.0.3.7 sends it to a device (services/chart_sync_service.py
 * `device_manifest`): no custom JavaScript indicator, each moved to `skipped` as not_on_devices
 * beside the listing's own skips, sorted by file; OpenScript as listed.
 */
const DEVICE_MODULES = {
  indicators: [],
  openscript: FIXTURE.modules.openscript,
  skipped: [
    { file: 'oi_feed.js', reason: 'contains_credential', credential: 'api_key' },
    { file: 'vwap_bands.js', reason: 'not_on_devices' },
  ],
}
const NOT_ON_DEVICES = {
  status: 'error',
  message:
    'Custom JavaScript indicators are not sent to devices yet. They run on the OpenAlgo web.',
  reason: 'not_on_devices',
}
const STATE = '/chart-sync/api/state'
const NO_CHARTS =
  'This device was not allowed to read charts. Sign it out and sign it in again with Charts ticked.'
const ETAG = /^"cs1-[0-9a-f]{32}"$/
const T0 = Date.UTC(2026, 10, 29, 4, 0)

async function mock(t, o = {}) {
  const m = await startMockServer({ profile: '2.0.3.7', wsPort: 'off', now: () => T0, ...o })
  t.after(() => m.close())
  return m
}

/** One request with node:http: exact headers, and the body as it came over the wire. */
function raw(m, path, headers = {}, method = 'GET') {
  const { hostname, port } = new URL(m.origin)
  return new Promise((resolve, reject) => {
    const started = Date.now()
    const req = http.request({ host: hostname, port, method, path, headers }, (res) => {
      const chunks = []
      const arrivals = []
      res.on('data', (d) => {
        chunks.push(d)
        arrivals.push(Date.now() - started)
      })
      res.on('end', () => {
        const body = Buffer.concat(chunks)
        const plain = res.headers['content-encoding'] === 'gzip' ? gunzipSync(body) : body
        const text = plain.toString('utf8')
        let json
        try {
          json = JSON.parse(text)
        } catch {}
        resolve({ status: res.statusCode, headers: res.headers, body, text, json, arrivals })
      })
    })
    req.on('error', reject)
    req.end()
  })
}

/** A mock with chart sync on, the fixture stored, and a device signed in with Charts. */
async function synced(t, patch = {}) {
  const m = await mock(t)
  await control(m, { chartSync: true, chartSyncDoc: 'fixture', ...patch })
  const tokens = await signIn(m)
  const auth = { Authorization: `Bearer ${tokens.access_token}` }
  const get = (path, headers = {}) => raw(m, path, { ...auth, ...headers })
  return { m, tokens, auth, get }
}

const snapshot = async (m) => (await raw(m, '/__mock/control')).json

test('off by default: the routes are missing, read:charts is reserved, discovery has no block', async (t) => {
  const m = await mock(t)
  const r = await raw(m, STATE)
  assert.equal(r.status, 404)
  assert.match(r.headers['content-type'], /text\/html/)
  const d = (await raw(m, '/.well-known/openalgo-device')).json
  assert.equal('chart_sync' in d, false)
  assert.deepEqual(d.scopes_supported, ['read:market', 'read:account', 'write:orders'])
  assert.deepEqual(d.scopes_reserved, ['read:charts', 'write:charts'])
  // read:charts is not grantable: asked for, approved or auto-approved
  const code = await fetch(`${m.origin}/oauth/device/code`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: 'openalgo-mobile', scope: 'read:market read:charts' }),
  })
  assert.equal((await code.json()).error, 'invalid_scope')
  const bad = await fetch(`${m.origin}/__mock/control`, {
    method: 'POST',
    body: JSON.stringify({ deviceAutoApprove: { afterPolls: 1, scopes: ['read:charts'] } }),
  })
  assert.equal(bad.status, 400)
  assert.match((await bad.json()).error, /read:charts is not grantable/)
  // the default grant is exactly the three scopes it was
  assert.deepEqual((await signIn(m)).scope, 'read:market read:account write:orders')
})

test('only on a device profile (2.0.3.6, 2.0.3.7): an older profile refuses the control', async (t) => {
  const m = await startMockServer({ profile: '2.0.3.5', wsPort: 'off' })
  t.after(() => m.close())
  const r = await fetch(`${m.origin}/__mock/control`, {
    method: 'POST',
    body: JSON.stringify({ chartSync: true }),
  })
  assert.equal(r.status, 400)
  assert.match((await r.json()).error, /PROFILE 2\.0\.3\.6 or 2\.0\.3\.7/)
  // and its stats are only there
  assert.equal('chartSync' in (await snapshot(m)).stats, false)
})

test('on: discovery names the three endpoints at the address used; read:charts is a default', async (t) => {
  const m = await mock(t)
  await control(m, { chartSync: true })
  const d = (await raw(m, '/.well-known/openalgo-device', { Host: 'algo.example.com:5099' })).json
  assert.deepEqual(d.chart_sync, {
    version: 1,
    state_endpoint: 'http://algo.example.com:5099/chart-sync/api/state',
    module_endpoint: 'http://algo.example.com:5099/chart-sync/api/modules/',
    instrument_endpoint: 'http://algo.example.com:5099/chart-sync/api/instrument',
  })
  assert.deepEqual(d.scopes_supported, [
    'read:market',
    'read:account',
    'write:orders',
    'read:charts',
  ])
  assert.deepEqual(d.scopes_reserved, ['write:charts'])
  assert.equal((await signIn(m)).scope, 'read:market read:account write:orders read:charts')
  // a list without it is the no-Charts grant
  assert.equal(
    (await signIn(m, { scopes: ['read:market', 'read:account'] })).scope,
    'read:market read:account',
  )
})

test('the guard, in the server order, with its sentences', async (t) => {
  const { m, tokens } = await synced(t)
  // no Bearer: the browser path, and this mock has no web session
  for (const headers of [{}, { 'X-API-KEY': 'ab'.repeat(32) }, { Authorization: 'Basic x' }]) {
    const r = await raw(m, STATE, headers)
    assert.equal(r.status, 401)
    assert.deepEqual(r.json, { error: 'session_expired' })
  }
  assert.equal((await raw(m, `${STATE}?apikey=${'ab'.repeat(32)}`)).status, 401)
  // a token that is not one
  const junk = await raw(m, STATE, { Authorization: 'Bearer not.a.token' })
  assert.equal(junk.status, 401)
  assert.equal(junk.json.error, 'invalid_token')
  // a grant without Charts: 403 with the scope named
  const narrow = await signIn(m, { scopes: ['read:market', 'read:account'] })
  const r = await raw(m, STATE, { Authorization: `Bearer ${narrow.access_token}` })
  assert.equal(r.status, 403)
  assert.deepEqual(r.json, { status: 'error', message: NO_CHARTS, error: 'insufficient_scope' })
  assert.match(r.headers['www-authenticate'], /error="insufficient_scope", scope="read:charts"/)
  for (const path of [
    `/chart-sync/api/modules/${VWAP_SHA}`,
    '/chart-sync/api/instrument?symbol=INFY&exchange=NSE',
  ]) {
    assert.equal(
      (await raw(m, path, { Authorization: `Bearer ${narrow.access_token}` })).status,
      403,
    )
  }
  // a revoked grant
  await control(m, { deviceRevoke: { device_id: tokens.device_id } })
  const gone = await raw(m, STATE, { Authorization: `Bearer ${tokens.access_token}` })
  assert.equal(gone.status, 401)
  assert.equal(gone.json.error, 'invalid_token')
  // device sign-in turned off
  await control(m, { deviceAuth: 'off' })
  const off = await raw(m, STATE, { Authorization: `Bearer ${narrow.access_token}` })
  assert.equal(off.status, 401)
  assert.equal(off.json.message, 'Device sign-in is turned off on this server.')
  // GET only
  const post = await raw(m, STATE, { Authorization: `Bearer ${narrow.access_token}` }, 'POST')
  assert.equal(post.status, 405)
})

test('the fixture, as the device reads it: the shared example with the mock store and revision', async (t) => {
  const { get } = await synced(t)
  const r = await get(`${STATE}?v=1&budget=1200000`)
  assert.equal(r.status, 200)
  assert.match(r.headers.etag, ETAG)
  assert.equal(r.headers['cache-control'], 'private, no-cache')
  assert.equal(r.headers.vary, 'Authorization, Cookie, Accept-Encoding')
  assert.equal(r.headers['x-content-type-options'], 'nosniff')
  assert.equal(r.headers['content-type'], 'application/json')
  assert.equal(r.json.status, 'success')
  const d = r.json.data
  assert.match(d.store_id, /^[0-9a-f]{16}$/)
  assert.equal(d.revision, 1)
  assert.equal(d.saved_at, '2026-11-29T04:00:00Z')
  const { store_id: _s, revision: _r, saved_at: _a, modules, ...rest } = d
  const { store_id: _fs, revision: _fr, saved_at: _fa, modules: _m, ...expected } = FIXTURE
  assert.deepEqual(rest, expected)
  // the fixture's modules with their real hashes, as a device gets them: no custom JavaScript
  assert.deepEqual(modules, DEVICE_MODULES)
})

test('revision 0: nothing saved, store_id null, and the manifest still there', async (t) => {
  const { m, get } = await synced(t)
  await control(m, { chartSyncDoc: null })
  const d = (await get(STATE)).json.data
  assert.deepEqual(d, {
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
    modules: DEVICE_MODULES,
  })
})

test('v: absent is 1, the highest known not above it, a 400 for anything but a positive integer', async (t) => {
  const { m, get } = await synced(t)
  const one = await get(`${STATE}?v=1`)
  assert.equal((await get(STATE)).headers.etag, one.headers.etag)
  assert.equal((await get(`${STATE}?v=5`)).json.data.version, 1)
  assert.equal((await get(`${STATE}?v=5`)).headers.etag, one.headers.etag)
  for (const v of ['0', '-1', 'abc', '1.5', '']) {
    const r = await get(`${STATE}?v=${v}`)
    assert.equal(r.status, 400, v)
    assert.deepEqual(r.json, {
      status: 'error',
      message: 'The chart setup could not be read. Update the app and try again.',
      reason: 'malformed',
    })
  }
  // a broken server's forced version
  await control(m, { chartSyncVersion: 2 })
  assert.equal((await get(`${STATE}?v=1`)).json.data.version, 2)
})

test('the budget: the panes on screen first, then newest changed, an entry too large passed over', async (t) => {
  const { get } = await synced(t)
  const size = (ctx, pane, key) => canonical(FIXTURE.drawings[ctx][pane][key]).length
  // p0's NIFTY and p1's INFY are the instruments on screen: they come first, whatever their age
  const onScreen = size('grid', 'p0', 'NSE_INDEX:NIFTY') + size('grid', 'p1', 'NSE:INFY')
  const r = (await get(`${STATE}?budget=${onScreen}`)).json.data
  assert.deepEqual(r.drawings, {
    grid: {
      p0: { 'NSE_INDEX:NIFTY': FIXTURE.drawings.grid.p0['NSE_INDEX:NIFTY'] },
      p1: { 'NSE:INFY': FIXTURE.drawings.grid.p1['NSE:INFY'] },
    },
  })
  assert.equal(r.drawings_omitted, 4)
  assert.deepEqual(Object.keys(r.drawings_changed.grid.p0), ['NSE_INDEX:NIFTY'])
  // one byte more than NIFTY only: INFY (on screen, larger) is passed over, a small one fits
  const sbin = size('grid', 'p0', 'NSE:SBIN')
  const some = (await get(`${STATE}?budget=${size('grid', 'p0', 'NSE_INDEX:NIFTY') + sbin}`)).json
    .data
  assert.deepEqual(Object.keys(some.drawings.grid.p0).sort(), ['NSE:SBIN', 'NSE_INDEX:NIFTY'])
  assert.equal((await get(`${STATE}?budget=0`)).json.data.drawings_omitted, 6)
  assert.deepEqual((await get(`${STATE}?budget=0`)).json.data.drawings, {})
  for (const b of ['8388609', 'x', '-1'])
    assert.equal((await get(`${STATE}?budget=${b}`)).status, 400)
  assert.equal((await get(`${STATE}?budget=8388608`)).status, 200)
})

test('If-None-Match: 304 with the ETag and no body, compared weakly, * for any', async (t) => {
  const { get, m } = await synced(t)
  const etag = (await get(STATE)).headers.etag
  for (const inm of [etag, `W/${etag}`, `"cs1-other", ${etag}`, '*']) {
    const r = await get(STATE, { 'If-None-Match': inm })
    assert.equal(r.status, 304, inm)
    assert.equal(r.headers.etag, etag)
    assert.equal(r.body.length, 0)
    assert.equal(r.headers['cache-control'], 'private, no-cache')
  }
  assert.equal((await get(STATE, { 'If-None-Match': '"cs1-other"' })).status, 200)
  const s = (await snapshot(m)).stats.chartSync
  assert.equal(s.notModified, 4)
  assert.equal(s.lastIfNoneMatch, '"cs1-other"')
  assert.equal(etagMatches(null, etag), false)
})

test('the ETag names the exact reply: it changes with every input and only then', async (t) => {
  const { m, get } = await synced(t)
  const tag = async (q = '') => (await get(`${STATE}${q}`)).headers.etag
  const seen = new Set([await tag()])
  assert.equal(await tag(), [...seen][0])
  const changes = [
    // a web save of the same content is still a new revision
    () => control(m, { chartSyncDoc: 'fixture' }),
    () => {
      const { workspace, drawings, drawings_changed, preferences, custom_ids, writer } = FIXTURE
      const doc = { workspace, drawings, drawings_changed, preferences, custom_ids, writer }
      return control(m, { chartSyncDoc: { ...doc, workspace_context: 'draft' } })
    },
    () => control(m, { chartSyncModules: [] }),
    () => control(m, { chartSyncSkipped: [] }),
    () => control(m, { chartSyncReplace: true }),
  ]
  for (const change of changes) {
    await change()
    const t2 = await tag()
    assert.equal(seen.has(t2), false)
    seen.add(t2)
  }
  // the budget is part of it
  const b = await tag('?budget=1000')
  assert.equal(seen.has(b), false)
})

test('a save is a new revision of the same store; chartSyncReplace a new store from 1', async (t) => {
  const { m, get } = await synced(t)
  const first = (await get(STATE)).json.data
  await control(m, {
    chartSyncDoc: {
      workspace: FIXTURE.workspace,
      workspace_context: 'grid',
      drawings: { grid: { p0: { 'NSE:TCS': { version: 2, drawings: [] } } } },
      preferences: {},
      custom_ids: {},
    },
  })
  const second = (await get(STATE)).json.data
  assert.equal(second.store_id, first.store_id)
  assert.equal(second.revision, 2)
  // no drawings_changed given: the save's time
  assert.deepEqual(second.drawings_changed, { grid: { p0: { 'NSE:TCS': '2026-11-29T04:00:00Z' } } })
  assert.deepEqual(second.writer, { library: '2.7.5', openalgo: '2.0.3.7' })
  await control(m, { chartSyncReplace: true })
  const third = (await get(STATE)).json.data
  assert.notEqual(third.store_id, first.store_id)
  assert.equal(third.revision, 1)
  // reset: nothing saved again
  await raw(m, '/__mock/reset', {}, 'POST')
  await control(m, { chartSync: true })
  const tokens = await signIn(m)
  assert.equal(
    (await raw(m, STATE, { Authorization: `Bearer ${tokens.access_token}` })).json.data.revision,
    0,
  )
})

test('gzip when asked and at 1 KiB or more, never otherwise', async (t) => {
  const { m, get } = await synced(t)
  const zipped = await get(STATE, { 'Accept-Encoding': 'gzip, deflate' })
  assert.equal(zipped.headers['content-encoding'], 'gzip')
  assert.equal(zipped.body.subarray(0, 2).toString('hex'), '1f8b')
  const plain = await get(STATE)
  assert.equal(plain.headers['content-encoding'], undefined)
  assert.deepEqual(zipped.json, plain.json)
  assert.equal(
    (await get(STATE, { 'Accept-Encoding': 'gzip;q=0' })).headers['content-encoding'],
    undefined,
  )
  // revision 0 with no modules is under 1 KiB
  await control(m, { chartSyncDoc: null, chartSyncModules: [], chartSyncSkipped: [] })
  const small = await get(STATE, { 'Accept-Encoding': 'gzip' })
  assert.equal(small.headers['content-encoding'], undefined)
  assert.ok(small.body.length < 1024)
  assert.equal((await snapshot(m)).stats.chartSync.gzipReplies, 1)
})

test('modules by exact hash: the bytes, their type, immutable; a JSON 404 otherwise', async (t) => {
  const { m, get } = await synced(t)
  const os = await get(`/chart-sync/api/modules/${RSI_SHA}`)
  assert.equal(os.status, 200)
  assert.equal(os.text, moduleText('rsi_div.oscript'))
  assert.equal(createHash('sha256').update(os.body).digest('hex'), RSI_SHA)
  assert.equal(os.headers['content-type'], 'text/plain; charset=utf-8')
  assert.equal(os.headers['cache-control'], 'private, max-age=31536000, immutable')
  assert.equal(os.headers.etag, `"${RSI_SHA}"`)
  assert.equal(os.headers['x-content-type-options'], 'nosniff')
  // a custom JavaScript indicator's hash: the device's JSON 404 that says why, never the bytes
  // (blueprints/chart_sync.py `_device_module`, `_not_on_devices`)
  const js = await get(`/chart-sync/api/modules/${VWAP_SHA}`)
  assert.deepEqual([js.status, js.json], [404, NOT_ON_DEVICES])
  assert.equal(js.headers['content-type'], 'application/json')
  assert.equal(js.headers['cache-control'], 'no-store')
  assert.equal(js.headers['x-content-type-options'], 'nosniff')
  assert.equal(js.text.includes('vwap'), false)
  const notHex = await get('/chart-sync/api/modules/ABC')
  assert.deepEqual(
    [notHex.status, notHex.json],
    [404, { status: 'error', message: 'This indicator is not on OpenAlgo.' }],
  )
  const changed = await get(`/chart-sync/api/modules/${'0'.repeat(64)}`)
  assert.deepEqual(changed.json, {
    status: 'error',
    message: 'This indicator changed on OpenAlgo. Open the chart again to fetch it.',
  })
  // past the limit: listed as skipped, and its hash not served
  const big = 'x'.repeat(256 * 1024 + 1)
  await control(m, { chartSyncModules: [{ kind: 'indicator', file: 'big.js', text: big }] })
  const d = (await get(STATE)).json.data
  assert.deepEqual(d.modules.indicators, [])
  assert.deepEqual(d.modules.skipped, [
    { file: 'big.js', reason: 'too_large' },
    { file: 'oi_feed.js', reason: 'contains_credential', credential: 'api_key' },
  ])
  const gone = await get(`/chart-sync/api/modules/${VWAP_SHA}`)
  assert.deepEqual([gone.status, gone.json.reason], [404, undefined])
  const s = (await snapshot(m)).stats.chartSync
  assert.equal(s.moduleReads[VWAP_SHA], 2)
  assert.equal(s.lastAuth.modules, 'bearer')
})

test("a device's manifest: every listed indicator not_on_devices, by file among the skips, the digest its own", async (t) => {
  const { m, get } = await synced(t)
  const js = (file) => ({ kind: 'indicator', file, text: `export default ${JSON.stringify(file)}` })
  await control(m, {
    chartSyncModules: [
      js('zeta.js'),
      js('alpha.js'),
      { kind: 'openscript', file: 'rsi_div.oscript', text: moduleText('rsi_div.oscript') },
    ],
    chartSyncSkipped: [
      { file: 'oi_feed.js', reason: 'contains_credential', credential: 'api_key' },
    ],
  })
  const first = await get(STATE)
  assert.deepEqual(first.json.data.modules, {
    indicators: [],
    openscript: FIXTURE.modules.openscript,
    skipped: [
      { file: 'alpha.js', reason: 'not_on_devices' },
      { file: 'oi_feed.js', reason: 'contains_credential', credential: 'api_key' },
      { file: 'zeta.js', reason: 'not_on_devices' },
    ],
  })
  // an indicator edited on OpenAlgo changes nothing a device reads: the same ETag, a 304
  await control(m, {
    chartSyncModules: [
      js('zeta.js'),
      { ...js('alpha.js'), text: 'export default 2' },
      { kind: 'openscript', file: 'rsi_div.oscript', text: moduleText('rsi_div.oscript') },
    ],
  })
  const again = await get(STATE, { 'If-None-Match': first.headers.etag })
  assert.equal(again.status, 304)
  // one more indicator does
  await control(m, {
    chartSyncModules: [
      js('zeta.js'),
      js('alpha.js'),
      js('beta.js'),
      { kind: 'openscript', file: 'rsi_div.oscript', text: moduleText('rsi_div.oscript') },
    ],
  })
  assert.notEqual((await get(STATE)).headers.etag, first.headers.etag)
})

test('instrument facts, device only, from the mock instruments', async (t) => {
  const { m, get } = await synced(t)
  const r = await get('/chart-sync/api/instrument?symbol=INFY&exchange=NSE')
  assert.equal(r.status, 200)
  assert.deepEqual(r.json, {
    status: 'success',
    symbol: 'INFY',
    contractFound: true,
    instrument: {
      exchange: 'NSE',
      timezone: 'Asia/Kolkata',
      tickSize: 0.05,
      lotSize: 1,
      hasVolume: true,
      hasOpenInterest: false,
    },
    today: null,
  })
  assert.equal(
    (await get('/chart-sync/api/instrument?symbol=NOPE&exchange=NSE')).json.contractFound,
    false,
  )
  assert.equal((await get('/chart-sync/api/instrument?symbol=INFY')).status, 400)
  assert.equal((await snapshot(m)).stats.chartSync.instrumentReads, 3)
})

test('chartSyncStall stops mid-body; chartSyncTrickle sends it a chunk at a time', async (t) => {
  const { m, get, auth } = await synced(t)
  await control(m, { chartSyncStall: { afterBytes: 10, ms: 300 } })
  const stalled = await get(STATE)
  assert.equal(stalled.json.status, 'success')
  assert.ok(stalled.arrivals.at(-1) - stalled.arrivals[0] >= 250, String(stalled.arrivals))
  await control(m, { chartSyncStall: null, chartSyncTrickle: { bytesPerChunk: 1000, everyMs: 30 } })
  const trickled = await get(STATE)
  assert.equal(trickled.json.status, 'success')
  assert.ok(trickled.arrivals.length >= 3, String(trickled.arrivals))
  assert.ok(trickled.arrivals.at(-1) >= 60)
  // a client that gives up mid-stall does not take the mock down
  await control(m, { chartSyncTrickle: null, chartSyncStall: { afterBytes: 5, ms: 200 } })
  const { hostname, port } = new URL(m.origin)
  await new Promise((resolve) => {
    const req = http.request({ host: hostname, port, path: STATE, headers: auth }, (res) => {
      res.once('data', () => {
        req.destroy()
        resolve()
      })
    })
    req.on('error', resolve)
    req.end()
  })
  await new Promise((r) => setTimeout(r, 250))
  assert.equal((await snapshot(m)).chartSync, true)
})

test('failNext and delayNext work on chart sync paths', async (t) => {
  const { m, get } = await synced(t)
  await control(m, {
    failNext: {
      path: STATE,
      status: 503,
      body: {
        status: 'error',
        message:
          'Chart sync is paused: a saved key or token could not be read. Generate the API key again or log in to the broker again.',
        reason: 'check_unavailable',
      },
    },
  })
  const r = await get(STATE)
  assert.equal(r.status, 503)
  assert.equal(r.json.reason, 'check_unavailable')
  assert.equal((await get(STATE)).status, 200)
  await control(m, { delayNext: { path: STATE, ms: 200 } })
  const started = Date.now()
  assert.equal((await get(STATE)).status, 200)
  assert.ok(Date.now() - started >= 180)
})

test('the controls refuse what they cannot use', async (t) => {
  const m = await mock(t)
  for (const patch of [
    { chartSyncDoc: 'other' },
    { chartSyncDoc: { panes: [] } },
    { chartSyncDoc: { workspace: { panes: 'x' } } },
    { chartSyncModules: [{ kind: 'css', file: 'a.css', text: '' }] },
    { chartSyncModules: [{ kind: 'indicator', file: 'a.oscript', text: '' }] },
    { chartSyncSkipped: [{ reason: 'too_large' }] },
    { chartSyncVersion: 'two' },
    { chartSyncStall: { afterBytes: -1, ms: 1 } },
    { chartSyncTrickle: { bytesPerChunk: 0, everyMs: 1 } },
    { chartSyncReplace: false },
  ]) {
    const r = await fetch(`${m.origin}/__mock/control`, {
      method: 'POST',
      body: JSON.stringify(patch),
    })
    assert.equal(r.status, 400, JSON.stringify(patch))
  }
})

test('the stats: what was asked, never a token', async (t) => {
  const { m, tokens, get } = await synced(t)
  const etag = (await get(`${STATE}?v=1&budget=1200000`)).headers.etag
  await get(`${STATE}?v=1&budget=1200000`, { 'If-None-Match': etag })
  await get(`/chart-sync/api/modules/${RSI_SHA}`)
  await raw(m, `${STATE}?apikey=x`)
  const snap = await snapshot(m)
  const s = snap.stats.chartSync
  assert.deepEqual(s, {
    stateReads: 2,
    notModified: 1,
    moduleReads: { [RSI_SHA]: 1 },
    instrumentReads: 0,
    lastQuery: { v: '1', budget: '1200000' },
    lastIfNoneMatch: etag,
    lastAuth: { state: 'apikey', modules: 'bearer' },
    gzipReplies: 0,
  })
  const all = JSON.stringify(snap)
  for (const secret of [tokens.access_token, tokens.refresh_token]) {
    assert.equal(all.includes(secret), false)
  }
})
