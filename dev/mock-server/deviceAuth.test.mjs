// Device sign-in's machine endpoints on the 2.0.3.7 profile, against the PRD (openalgo-deviceauth
// docs/prd/device-auth.md at c17a4c263) and design section 16. No token, device code or refresh
// token is written in this file: each comes from a response at run time.
import assert from 'node:assert/strict'
import http from 'node:http'
import { test } from 'node:test'
import { PROFILES } from './profiles.mjs'
import { startMockServer } from './server.mjs'
import { runMain } from './test-helpers.mjs'

const T0 = Date.UTC(2026, 10, 28, 4, 0)
const DAY = 86_400_000
const ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ'
const USER_CODE = new RegExp(`^[${ALPHABET}]{4}-[${ALPHABET}]{4}$`)
const URL_SAFE_43 = /^[A-Za-z0-9_-]{43}$/
const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
const ALL_SCOPES = ['read:market', 'read:account', 'write:orders']
const HTML =
  '<!doctype html><html><head><title>OpenAlgo</title></head><body><div id="root"></div></body></html>'
// The server's own words where the PRD gives none (blueprints/device_oauth.py on feat/device-auth).
const INCOMPLETE = "The app's sign-in request is incomplete. Update the app and try again."
const UNREADABLE = 'The app sent a request this server cannot read. Update the app and try again.'
const BAD_HOST = "This server's address could not be read. Use the address you open OpenAlgo with."
const ONLY_CODE = 'This server signs devices in with a code only.'

/** A mock on `profile` (2.0.3.7) with its own clock; `clock.t` moves only when a test moves it. */
async function mock(t, o = {}) {
  const clock = { t: T0 }
  const m = await startMockServer({
    profile: '2.0.3.7',
    wsPort: 'off',
    now: () => clock.t,
    ...o,
  })
  t.after(() => m.close())
  return Object.assign(m, { clock })
}

/** One request with node:http, so a test can set Host and the forwarding headers. */
function raw(m, method, path, { headers = {}, body } = {}) {
  const { hostname, port } = new URL(m.origin)
  return new Promise((resolve, reject) => {
    const req = http.request({ host: hostname, port, method, path, headers }, (res) => {
      let text = ''
      res.setEncoding('utf8')
      res.on('data', (d) => {
        text += d
      })
      res.on('end', () => {
        let json
        try {
          json = JSON.parse(text)
        } catch {}
        resolve({ status: res.statusCode, headers: res.headers, text, json })
      })
    })
    req.on('error', reject)
    req.end(body)
  })
}

const FORM = 'application/x-www-form-urlencoded'
const form = (m, path, fields, headers = {}) =>
  raw(m, 'POST', path, {
    headers: { 'Content-Type': FORM, ...headers },
    body: new URLSearchParams(fields).toString(),
  })
const discover = (m, headers) => raw(m, 'GET', '/.well-known/openalgo-device', { headers })
const codeReq = (m, fields = {}, headers) =>
  form(m, '/oauth/device/code', { client_id: 'openalgo-mobile', ...fields }, headers)
const poll = (m, deviceCode, clientId = 'openalgo-mobile') =>
  form(m, '/oauth/device/token', {
    grant_type: DEVICE_GRANT,
    device_code: deviceCode,
    client_id: clientId,
  })
const refresh = (m, token, o = {}) =>
  form(m, '/oauth/device/token', {
    grant_type: 'refresh_token',
    refresh_token: token,
    client_id: 'openalgo-mobile',
    ...o,
  })
const revoke = (m, token, o = {}) =>
  form(m, '/oauth/device/revoke', { token, client_id: 'openalgo-mobile', ...o })

async function control(m, patch) {
  const r = await raw(m, 'POST', '/__mock/control', {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  })
  assert.equal(r.status, 200, `${JSON.stringify(patch)}: ${r.text}`)
  return r.json
}
const patchControl = (m, patch) =>
  raw(m, 'POST', '/__mock/control', {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  })
const snapshot = async (m) => (await raw(m, 'GET', '/__mock/control')).json
const deviceStats = async (m) => (await snapshot(m)).stats.device

const oauth = (error, description, extra = {}) => ({
  error,
  error_description: description,
  ...extra,
})

/** A code, approved by the control, then polled into tokens. */
async function signIn(m, { scopes, fields } = {}) {
  const start = await codeReq(m, fields)
  assert.equal(start.status, 200, start.text)
  await control(m, { deviceApprove: scopes ? { scopes } : true })
  const r = await poll(m, start.json.device_code)
  assert.equal(r.status, 200, r.text)
  return r.json
}

const decode = (part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))

// --- Discovery ----------------------------------------------------------------------------

test('discovery: every profile without device sign-in answers it as a missing route', async (t) => {
  for (const profile of Object.keys(PROFILES).filter((p) => !PROFILES[p].deviceAuth)) {
    const m = await mock(t, { profile })
    const r = await discover(m)
    // 404 html, or the SPA's 200 html on 2.0.0.0-2.0.2.0: never JSON (design 4.2 `absent`).
    assert.equal(r.status, PROFILES[profile].missing === 'html200' ? 200 : 404, profile)
    assert.equal(r.text, HTML, profile)
  }
})

test('2.0.3.6 (the OpenAlgo candidate): app-info names 2.0.3.6, discovery says on, a code signs in', async (t) => {
  const m = await mock(t, { profile: '2.0.3.6' })
  const info = await raw(m, 'GET', '/auth/app-info')
  assert.equal(info.json.version, '2.0.3.6')
  const d = await discover(m)
  assert.equal(d.status, 200)
  assert.equal(d.json.device_sign_in, true)
  const start = await codeReq(m)
  assert.equal(start.status, 200)
  await (
    await fetch(`${m.origin}/__mock/control`, {
      method: 'POST',
      body: JSON.stringify({ deviceApprove: { user_code: start.json.user_code } }),
    })
  ).text()
  const r = await form(m, '/oauth/device/token', {
    grant_type: DEVICE_GRANT,
    device_code: start.json.device_code,
    client_id: 'openalgo-mobile',
  })
  assert.equal(r.status, 200)
  assert.equal(r.json.token_type, 'Bearer')
})

test('discovery on 2.0.3.7: the PRD body, every URL from the Host the device used', async (t) => {
  const m = await mock(t, { wsPort: 0 })
  const wsPort = new URL(m.wsUrl).port
  const r = await discover(m, { Host: '192.168.1.20:5000' })
  assert.equal(r.status, 200)
  assert.match(r.headers['content-type'], /^application\/json/)
  assert.equal(r.headers['cache-control'], 'no-store')
  assert.equal(r.headers.pragma, 'no-cache')
  assert.equal(r.headers.vary, 'Host')
  const o = 'http://192.168.1.20:5000'
  assert.deepEqual(r.json, {
    device_sign_in: true,
    device_auth_version: 1,
    openalgo_version: '2.0',
    device_authorization_endpoint: `${o}/oauth/device/code`,
    token_endpoint: `${o}/oauth/device/token`,
    revocation_endpoint: `${o}/oauth/device/revoke`,
    verification_uri: `${o}/device`,
    grant_types_supported: [DEVICE_GRANT, 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none'],
    clients_supported: ['openalgo-mobile', 'openalgo-tv'],
    scopes_supported: ALL_SCOPES,
    scopes_reserved: ['read:charts', 'write:charts'],
    api_bearer: true,
    websocket: {
      url: `ws://192.168.1.20:${wsPort}`,
      auth_field: 'access_token',
      reachable_from_network: true,
    },
  })

  // The default Host (the address the test used), a domain, IPv6, and https from a trusted proxy.
  const here = await discover(m)
  assert.equal(here.json.token_endpoint, `${m.origin}/oauth/device/token`)
  const domain = await discover(m, { Host: 'Demo.OpenAlgo.in', 'X-Forwarded-Proto': 'https' })
  assert.equal(domain.json.verification_uri, 'https://demo.openalgo.in/device')
  assert.equal(domain.json.websocket.url, `wss://demo.openalgo.in:${wsPort}`)
  const v6 = await discover(m, { Host: '[fd00::5]:5000' })
  assert.equal(v6.json.device_authorization_endpoint, 'http://[fd00::5]:5000/oauth/device/code')
  assert.equal(v6.json.websocket.url, `ws://[fd00::5]:${wsPort}`)
  // X-Forwarded-Host is never read.
  const forwarded = await discover(m, { Host: '10.0.2.2:5000', 'X-Forwarded-Host': 'evil.example' })
  assert.equal(forwarded.json.verification_uri, 'http://10.0.2.2:5000/device')
})

test('discovery refuses a Host that is not a plain host and port, echoing nothing', async (t) => {
  const m = await mock(t)
  for (const host of ['user@192.168.1.20', 'a b', 'host/path', 'h:99999', 'h:1:2', '-x.in']) {
    const r = await discover(m, { Host: host })
    assert.equal(r.status, 400, host)
    assert.deepEqual(r.json, oauth('invalid_request', BAD_HOST), host)
    assert.equal(r.headers['cache-control'], 'no-store', host)
    assert.ok(!r.text.includes(host), host)
    // The code endpoint builds its links from the Host too.
    assert.deepEqual(
      (await codeReq(m, {}, { Host: host })).json,
      oauth('invalid_request', BAD_HOST),
    )
  }
})

test('discovery per control: off, not_ready, deviceWrite, deviceWsLoopback, no WS proxy', async (t) => {
  const m = await mock(t)
  assert.equal('url' in (await discover(m)).json.websocket, false)
  await control(m, { deviceWrite: false, deviceWsLoopback: true })
  const ro = (await discover(m)).json
  assert.deepEqual(ro.scopes_supported, ['read:market', 'read:account'])
  assert.equal(ro.websocket.reachable_from_network, false)
  await control(m, { deviceAuth: 'off' })
  const off = await discover(m)
  assert.equal(off.status, 200)
  assert.equal(off.headers['cache-control'], 'no-store')
  assert.deepEqual(off.json, {
    device_sign_in: false,
    device_auth_version: 1,
    reason: 'turned_off',
  })
  await control(m, { deviceAuth: 'not_ready' })
  assert.deepEqual((await discover(m)).json, {
    device_sign_in: false,
    device_auth_version: 1,
    reason: 'server_not_ready',
  })
  assert.equal((await raw(m, 'POST', '/.well-known/openalgo-device')).status, 405)
})

test('the device endpoints are missing routes before 2.0.3.7 and while deviceAuth is not on', async (t) => {
  const old = await mock(t, { profile: '2.0.3.5' })
  for (const path of ['/oauth/device/code', '/oauth/device/token', '/oauth/device/revoke']) {
    const r = await form(old, path, { client_id: 'openalgo-mobile' })
    assert.equal(r.status, 404, path)
    assert.equal(r.text, HTML, path)
  }
  const m = await mock(t)
  for (const mode of ['off', 'not_ready']) {
    await control(m, { deviceAuth: mode })
    const r = await codeReq(m)
    assert.equal(r.status, 404, mode)
    assert.equal(r.text, HTML, mode)
  }
  await control(m, { deviceAuth: 'on' })
  assert.equal((await codeReq(m)).status, 200)
  assert.equal((await raw(m, 'GET', '/oauth/device/code')).status, 405)
})

// --- POST /oauth/device/code --------------------------------------------------------------

test('code: the RFC 8628 answer, the user-code alphabet and the link at the address used', async (t) => {
  const m = await mock(t)
  const r = await codeReq(m, { device_name: 'Pixel 8' }, { Host: '192.168.1.20:5000' })
  assert.equal(r.status, 200)
  assert.equal(r.headers['cache-control'], 'no-store')
  assert.deepEqual(Object.keys(r.json).sort(), [
    'device_code',
    'expires_in',
    'interval',
    'user_code',
    'verification_uri',
    'verification_uri_complete',
  ])
  assert.match(r.json.device_code, URL_SAFE_43)
  assert.match(r.json.user_code, USER_CODE)
  assert.equal(r.json.verification_uri, 'http://192.168.1.20:5000/device')
  assert.equal(
    r.json.verification_uri_complete,
    `http://192.168.1.20:5000/device?user_code=${r.json.user_code}`,
  )
  assert.equal(r.json.expires_in, 600)
  assert.equal(r.json.interval, 5)
  assert.deepEqual((await deviceStats(m)).pending, [
    {
      userCode: r.json.user_code,
      deviceName: 'Pixel 8',
      scopesRequested: ALL_SCOPES,
      status: 'pending',
    },
  ])
  // deviceCodeTtlS and deviceInterval shape the next request.
  await control(m, { deviceCodeTtlS: 60, deviceInterval: 1 })
  const fast = await codeReq(m)
  assert.equal(fast.json.expires_in, 60)
  assert.equal(fast.json.interval, 1)
})

test('code: device names as the PRD cleans them, and each client’s default scopes', async (t) => {
  const m = await mock(t)
  const cases = [
    [{ device_name: "  Rahul's Pixel 8 (work)  " }, "Rahul's Pixel 8 (work)"],
    [{ device_name: 'Pixél 8' }, 'OpenAlgo Mobile'],
    [{ device_name: 'Pixel\t8' }, 'OpenAlgo Mobile'],
    [{ device_name: '   ' }, 'OpenAlgo Mobile'],
    [{ device_name: `${'a'.repeat(39)} b` }, 'a'.repeat(39)],
    [{}, 'OpenAlgo Mobile'],
    [{ client_id: 'openalgo-tv', device_name: 'Living room' }, 'Living room'],
    [{ client_id: 'openalgo-tv', device_name: '<b>' }, 'OpenAlgo TV'],
  ]
  for (const [i, [fields]] of cases.entries()) {
    // Three per address: each case from its own.
    const r = await codeReq(m, fields, { 'X-Real-IP': `192.168.1.${i + 10}` })
    assert.equal(r.status, 200, r.text)
  }
  const { pending } = await deviceStats(m)
  assert.deepEqual(
    pending.map((p) => p.deviceName),
    cases.map(([, name]) => name),
  )
  assert.deepEqual(pending.at(-1).scopesRequested, ['read:market', 'read:account'])
  const named = await codeReq(m, { scope: 'write:orders read:market  read:market' })
  assert.equal(named.status, 200)
  assert.deepEqual((await deviceStats(m)).pending.at(-1).scopesRequested, [
    'read:market',
    'write:orders',
  ])
})

test('code: invalid_client, invalid_scope (unknown, reserved, Trading while off)', async (t) => {
  const m = await mock(t)
  const badClient = oauth('invalid_client', 'This app is not one that can sign in here.')
  const badScope = oauth(
    'invalid_scope',
    'The app asked for a permission this server does not offer.',
  )
  for (const fields of [{ client_id: 'openalgo-web' }, { client_id: 'toString' }]) {
    const r = await codeReq(m, fields)
    assert.equal(r.status, 400, JSON.stringify(fields))
    assert.equal(r.headers['cache-control'], 'no-store')
    assert.equal(r.headers.pragma, 'no-cache')
    assert.deepEqual(r.json, badClient)
  }
  // No client_id at all is an incomplete request.
  assert.deepEqual((await codeReq(m, { client_id: '' })).json, oauth('invalid_request', INCOMPLETE))
  assert.deepEqual(
    (await form(m, '/oauth/device/code', {})).json,
    oauth('invalid_request', INCOMPLETE),
  )
  for (const scope of ['read:everything', 'read:charts', 'write:charts', 'read:market mcp']) {
    const r = await codeReq(m, { scope })
    assert.equal(r.status, 400, scope)
    assert.deepEqual(r.json, badScope, scope)
  }
  await control(m, { deviceWrite: false })
  assert.deepEqual((await codeReq(m, { scope: 'read:market write:orders' })).json, badScope)
  // The default leaves Trading out rather than refusing it.
  assert.equal((await codeReq(m)).status, 200)
  assert.deepEqual((await deviceStats(m)).pending.at(-1).scopesRequested, [
    'read:market',
    'read:account',
  ])
  // Not a form body: refused before anything is read, on every device endpoint.
  for (const path of ['/oauth/device/code', '/oauth/device/token', '/oauth/device/revoke']) {
    for (const headers of [{ 'Content-Type': 'application/json' }, {}]) {
      const r = await raw(m, 'POST', path, {
        headers,
        body: JSON.stringify({ client_id: 'openalgo-mobile' }),
      })
      assert.equal(r.status, 400, path)
      assert.equal(r.headers['cache-control'], 'no-store', path)
      assert.deepEqual(r.json, oauth('invalid_request', UNREADABLE), path)
    }
  }
})

test('code: 3 pending per address and 20 in all, then 429 with Retry-After 60', async (t) => {
  const m = await mock(t)
  const tooMany = oauth(
    'temporarily_unavailable',
    'Too many sign-in requests are waiting. Try again in a few minutes.',
  )
  for (let i = 0; i < 3; i++) assert.equal((await codeReq(m)).status, 200)
  const fourth = await codeReq(m)
  assert.equal(fourth.status, 429)
  assert.equal(fourth.headers['retry-after'], '60')
  assert.equal(fourth.headers['cache-control'], 'no-store')
  assert.deepEqual(fourth.json, tooMany)
  // Other addresses (X-Real-IP from the loopback proxy) fill the install's 20.
  for (let i = 0; i < 17; i++) {
    const r = await codeReq(m, {}, { 'X-Real-IP': `192.168.1.${100 + i}` })
    assert.equal(r.status, 200, `${i}: ${r.text}`)
  }
  const full = await codeReq(m, {}, { 'X-Real-IP': '192.168.1.250' })
  assert.equal(full.status, 429)
  assert.deepEqual(full.json, tooMany)
  // Expired requests stop counting, by the clock or by the control.
  m.clock.t += 600_000
  assert.equal((await codeReq(m)).status, 200)
  await control(m, { deviceExpireCodes: true })
  assert.equal((await codeReq(m)).status, 200)
  assert.equal((await deviceStats(m)).codeRequests, 24)
})

// --- POST /oauth/device/token: the device-code grant -------------------------------------

test('poll: pending, slow_down when sooner than the interval (+5 s to 60), approved, claimed once', async (t) => {
  const m = await mock(t)
  const { device_code: code } = (await codeReq(m)).json
  const pending = oauth('authorization_pending', 'Waiting for approval.')
  const first = await poll(m, code)
  assert.equal(first.status, 400)
  assert.equal(first.headers['cache-control'], 'no-store')
  assert.deepEqual(first.json, pending)
  m.clock.t += 4_000
  assert.deepEqual(
    (await poll(m, code)).json,
    oauth('slow_down', 'Polling too often; wait longer between checks.', { interval: 10 }),
  )
  // The interval counts from the slow_down poll: 9 s later is still too soon.
  m.clock.t += 9_000
  assert.equal((await poll(m, code)).json.interval, 15)
  m.clock.t += 15_000
  assert.deepEqual((await poll(m, code)).json, pending)
  const seen = []
  for (let i = 0; i < 12; i++) seen.push((await poll(m, code)).json.interval)
  assert.deepEqual(seen, [20, 25, 30, 35, 40, 45, 50, 55, 60, 60, 60, 60])

  await control(m, { deviceApprove: true })
  assert.equal((await deviceStats(m)).pending[0].status, 'approved')
  m.clock.t += 60_000
  const ok = await poll(m, code)
  assert.equal(ok.status, 200)
  assert.equal(ok.headers['cache-control'], 'no-store')
  assert.deepEqual(Object.keys(ok.json).sort(), [
    'access_token',
    'device_id',
    'expires_in',
    'refresh_token',
    'scope',
    'token_type',
  ])
  assert.equal(ok.json.token_type, 'Bearer')
  assert.equal(ok.json.expires_in, 900)
  assert.equal(ok.json.scope, 'read:market read:account write:orders')
  assert.match(ok.json.refresh_token, /^oadr_[A-Za-z0-9_-]{43}$/)
  assert.match(ok.json.device_id, /^[A-Za-z0-9_-]{22}$/)
  const [header, claims, signature] = ok.json.access_token.split('.')
  assert.deepEqual(decode(header), { alg: 'RS256', typ: 'at+jwt', kid: 'mock' })
  const c = decode(claims)
  assert.deepEqual(Object.keys(c), [
    'iss',
    'aud',
    'sub',
    'client_id',
    'did',
    'scope',
    'iat',
    'exp',
    'jti',
  ])
  assert.equal(c.iss, 'urn:openalgo:device-auth')
  assert.equal(c.aud, 'urn:openalgo:api')
  assert.equal(c.sub, 'mock')
  assert.equal(c.client_id, 'openalgo-mobile')
  assert.equal(c.did, ok.json.device_id)
  assert.equal(c.scope, ok.json.scope)
  assert.equal(c.iat, Math.floor(m.clock.t / 1000))
  assert.equal(c.exp, c.iat + 900)
  assert.match(c.jti, /^[A-Za-z0-9_-]{22}$/)
  assert.match(signature, /^[A-Za-z0-9_-]{342}$/)

  // Claimed once: the code is spent.
  m.clock.t += 60_000
  const again = await poll(m, code)
  assert.deepEqual(
    again.json,
    oauth('invalid_grant', 'This sign-in is no longer valid. Start again.'),
  )
  const stats = await deviceStats(m)
  assert.equal(stats.polls, 18)
  assert.equal(stats.pending[0].status, 'consumed')
  assert.deepEqual(stats.grants, [
    {
      deviceId: ok.json.device_id,
      deviceName: 'OpenAlgo Mobile',
      scopes: ALL_SCOPES,
      revoked: false,
      revokeReason: null,
    },
  ])
})

test('deviceSlowDown: the next poll answers slow_down and the interval grows', async (t) => {
  const m = await mock(t)
  const { device_code: code } = (await codeReq(m)).json
  await control(m, { deviceSlowDown: true })
  const r = await poll(m, code)
  assert.equal(r.json.error, 'slow_down')
  assert.equal(r.json.interval, 10)
  m.clock.t += 10_000
  assert.equal((await poll(m, code)).json.error, 'authorization_pending')
})

test('deviceApprove: the newest or the named request, its scopes a subset of the requested', async (t) => {
  const m = await mock(t)
  const refused = async (patch, why) => {
    const r = await patchControl(m, patch)
    assert.equal(r.status, 400, JSON.stringify(patch))
    assert.match(r.json.error, why)
  }
  await refused({ deviceApprove: true }, /no pending sign-in request/)
  const a = (await codeReq(m)).json
  const b = (await codeReq(m, { client_id: 'openalgo-tv' })).json
  await refused({ deviceApprove: { user_code: 'BBBB-BBBB' } }, /no pending sign-in request has/)
  await refused({ deviceApprove: { scopes: ['write:orders'] } }, /write:orders was not requested/)
  await refused({ deviceApprove: { userCode: a.user_code } }, /must be true or/)
  // The newest is the TV's; approving it leaves the phone's pending.
  await control(m, { deviceApprove: { scopes: ['read:market'] } })
  const tv = await poll(m, b.device_code, 'openalgo-tv')
  assert.equal(tv.json.scope, 'read:market')
  assert.equal((await poll(m, a.device_code)).json.error, 'authorization_pending')
  // By its code, typed any way the PRD normalises.
  const typed = a.user_code.toLowerCase().replace('-', ' ')
  await control(m, { deviceWrite: false })
  await refused(
    { deviceApprove: { user_code: typed, scopes: ALL_SCOPES } },
    /write:orders is not grantable/,
  )
  await control(m, { deviceApprove: { user_code: typed } })
  m.clock.t += 5_000
  // Requested with Trading, approved while Trading is off: left out.
  assert.equal((await poll(m, a.device_code)).json.scope, 'read:market read:account')
})

test('deviceAutoApprove: a pending request is approved on its Nth poll', async (t) => {
  const m = await mock(t)
  await control(m, {
    deviceAutoApprove: { afterPolls: 2, scopes: ['read:market', 'read:account'] },
  })
  const { device_code: code } = (await codeReq(m)).json
  assert.equal((await poll(m, code)).json.error, 'authorization_pending')
  m.clock.t += 5_000
  const ok = await poll(m, code)
  assert.equal(ok.status, 200)
  assert.equal(ok.json.scope, 'read:market read:account')
  await control(m, { deviceAutoApprove: { afterPolls: 1 } })
  const next = (await codeReq(m)).json
  assert.equal((await poll(m, next.device_code)).json.scope, ALL_SCOPES.join(' '))
})

test('denied and expired: deviceDeny, deviceExpireCodes and the code’s own lifetime', async (t) => {
  const m = await mock(t)
  const denied = (await codeReq(m)).json
  await control(m, { deviceDeny: true })
  assert.deepEqual(
    (await poll(m, denied.device_code)).json,
    oauth('access_denied', 'The sign-in was denied on the OpenAlgo web.'),
  )
  const expired = oauth('expired_token', 'The sign-in code expired. Start again.')
  const byControl = (await codeReq(m)).json
  await control(m, { deviceExpireCodes: true })
  assert.deepEqual((await poll(m, byControl.device_code)).json, expired)
  await control(m, { deviceCodeTtlS: 2 })
  const byClock = (await codeReq(m)).json
  m.clock.t += 2_000
  assert.deepEqual((await poll(m, byClock.device_code)).json, expired)
  // Approved too late is expired as well.
  const late = (await codeReq(m)).json
  await control(m, { deviceApprove: { user_code: late.user_code } })
  m.clock.t += 2_000
  assert.deepEqual((await poll(m, late.device_code)).json, expired)
  assert.deepEqual(
    (await deviceStats(m)).pending.map((p) => p.status),
    ['denied', 'expired', 'expired', 'expired'],
  )
  const named = (await codeReq(m)).json
  await control(m, { deviceDeny: { user_code: named.user_code } })
  assert.equal((await poll(m, named.device_code)).json.error, 'access_denied')
})

test('poll refusals: incomplete, unknown client, an unknown or another client’s code, a bad grant type', async (t) => {
  const m = await mock(t)
  const { device_code: code } = (await codeReq(m)).json
  const token = (fields) => form(m, '/oauth/device/token', fields)
  // A missing parameter: incomplete (the grant type, then the client, then the code).
  const incomplete = oauth('invalid_request', INCOMPLETE)
  for (const fields of [
    { client_id: 'openalgo-mobile' },
    { grant_type: DEVICE_GRANT, device_code: code },
    { grant_type: DEVICE_GRANT, client_id: 'openalgo-mobile' },
    { grant_type: 'refresh_token', client_id: 'openalgo-mobile' },
  ]) {
    assert.deepEqual((await token(fields)).json, incomplete, JSON.stringify(Object.keys(fields)))
  }
  // An over-long device code: the poll's own sentence.
  assert.deepEqual(
    (await poll(m, 'x'.repeat(129))).json,
    oauth('invalid_request', 'The sign-in request is incomplete.'),
  )
  assert.deepEqual(
    (await token({ grant_type: DEVICE_GRANT, device_code: code, client_id: 'x' })).json,
    oauth('invalid_client', 'This app is not one that can sign in here.'),
  )
  const invalid = oauth('invalid_grant', 'This sign-in is no longer valid. Start again.')
  assert.deepEqual((await poll(m, `${code}x`)).json, invalid)
  assert.deepEqual((await poll(m, code, 'openalgo-tv')).json, invalid)
  // The grant type is read before the client.
  for (const grant_type of ['authorization_code', 'client_credentials', 'password']) {
    for (const client_id of ['openalgo-mobile', 'x']) {
      const r = await token({ grant_type, client_id })
      assert.equal(r.status, 400)
      assert.deepEqual(r.json, oauth('unsupported_grant_type', ONLY_CODE), grant_type)
    }
  }
})

// --- POST /oauth/device/token: the refresh grant ---------------------------------------

test('refresh: every call rotates; the old token gets one grace within 60 s; reuse signs out', async (t) => {
  const m = await mock(t)
  const first = await signIn(m)
  const second = await refresh(m, first.refresh_token)
  assert.equal(second.status, 200)
  assert.equal(second.headers['cache-control'], 'no-store')
  assert.notEqual(second.json.refresh_token, first.refresh_token)
  assert.notEqual(second.json.access_token, first.access_token)
  assert.equal(second.json.device_id, first.device_id)
  assert.equal(second.json.scope, first.scope)

  // The answer was lost: the old token again, within 60 s, its successor unused: once.
  m.clock.t += 59_000
  const retried = await refresh(m, first.refresh_token)
  assert.equal(retried.status, 200)
  // The successor it replaced is superseded, not reuse.
  const noLongerValid = oauth(
    'invalid_grant',
    "This device's sign-in is no longer valid. Sign in again from the app.",
  )
  assert.deepEqual((await refresh(m, second.json.refresh_token)).json, noLongerValid)
  // That presentation was itself reuse: the whole device is out.
  let { grants } = await deviceStats(m)
  assert.deepEqual(grants[0], {
    deviceId: first.device_id,
    deviceName: 'OpenAlgo Mobile',
    scopes: ALL_SCOPES,
    revoked: true,
    revokeReason: 'reuse_detected',
  })
  assert.deepEqual((await refresh(m, retried.json.refresh_token)).json, noLongerValid)

  // A second presentation in the grace is reuse.
  const b = await signIn(m)
  const b2 = await refresh(m, b.refresh_token)
  assert.equal((await refresh(m, b.refresh_token)).status, 200)
  assert.deepEqual((await refresh(m, b.refresh_token)).json, noLongerValid)
  assert.equal((await refresh(m, b2.json.refresh_token)).status, 400)
  ;({ grants } = await deviceStats(m))
  assert.equal(grants[1].revokeReason, 'reuse_detected')

  // After 60 s, or once the successor was used, an old token is reuse at once.
  const c = await signIn(m)
  await refresh(m, c.refresh_token)
  m.clock.t += 60_000
  assert.deepEqual((await refresh(m, c.refresh_token)).json, noLongerValid)
  const d = await signIn(m)
  const d2 = await refresh(m, d.refresh_token)
  assert.equal((await refresh(m, d2.json.refresh_token)).status, 200)
  assert.deepEqual((await refresh(m, d.refresh_token)).json, noLongerValid)
  ;({ grants } = await deviceStats(m))
  assert.deepEqual(
    grants.map((g) => g.revokeReason),
    ['reuse_detected', 'reuse_detected', 'reuse_detected', 'reuse_detected'],
  )
  assert.equal((await deviceStats(m)).refreshes, 13)
})

test('refresh refusals, narrowing, another client, and the 30-day and 90-day limits', async (t) => {
  const m = await mock(t)
  const s = await signIn(m)
  assert.deepEqual((await refresh(m, '')).json, oauth('invalid_request', INCOMPLETE))
  assert.deepEqual(
    (await refresh(m, 'r'.repeat(129))).json,
    oauth('invalid_request', 'The sign-in refresh is incomplete.'),
  )
  assert.deepEqual(
    (await refresh(m, s.refresh_token, { client_id: '' })).json,
    oauth('invalid_request', INCOMPLETE),
  )
  assert.equal(
    (await refresh(m, s.refresh_token, { client_id: 'other' })).json.error,
    'invalid_client',
  )
  const noLongerValid = "This device's sign-in is no longer valid. Sign in again from the app."
  assert.deepEqual(
    (await refresh(m, `oadr_${'A'.repeat(43)}`)).json,
    oauth('invalid_grant', noLongerValid),
  )
  // Another first-party client's name: refused, and the device stays signed in.
  assert.equal(
    (await refresh(m, s.refresh_token, { client_id: 'openalgo-tv' })).json.error,
    'invalid_grant',
  )
  assert.equal((await deviceStats(m)).grants[0].revoked, false)
  // Narrow, never widen.
  const narrow = await refresh(m, s.refresh_token, { scope: 'read:market' })
  assert.equal(narrow.json.scope, 'read:market')
  assert.deepEqual(
    (await refresh(m, narrow.json.refresh_token, { scope: 'read:market read:account' })).json,
    oauth('invalid_scope', 'A refresh can only keep or narrow permissions.'),
  )
  assert.deepEqual((await deviceStats(m)).grants[0].scopes, ['read:market'])

  // A refresh token lapses 30 days after it was issued.
  m.clock.t += 30 * DAY
  assert.deepEqual(
    (await refresh(m, narrow.json.refresh_token)).json,
    oauth('invalid_grant', noLongerValid),
  )

  // A grant with Trading ends 90 days after approval, however often it refreshes.
  const trading = await signIn(m)
  let rt = trading.refresh_token
  for (let day = 20; day < 90; day += 20) {
    m.clock.t += 20 * DAY
    const r = await refresh(m, rt)
    assert.equal(r.status, 200, `day ${day}`)
    rt = r.json.refresh_token
  }
  m.clock.t += 10 * DAY
  assert.deepEqual(
    (await refresh(m, rt)).json,
    oauth('invalid_grant', "This device's Trading period ended. Approve it again on the web."),
  )
  assert.equal((await deviceStats(m)).grants.at(-1).revokeReason, 'trading_period_ended')
  // A watch-only grant has no such end.
  let watch = (await signIn(m, { scopes: ['read:market', 'read:account'] })).refresh_token
  for (let day = 25; day <= 125; day += 25) {
    m.clock.t += 25 * DAY
    const r = await refresh(m, watch)
    assert.equal(r.status, 200, `day ${day}`)
    watch = r.json.refresh_token
  }
})

test('deviceAccessTtlS: expires_in and exp follow it', async (t) => {
  const m = await mock(t)
  await control(m, { deviceAccessTtlS: 2 })
  const s = await signIn(m)
  assert.equal(s.expires_in, 2)
  const c = decode(s.access_token.split('.')[1])
  assert.equal(c.exp - c.iat, 2)
  assert.equal((await refresh(m, s.refresh_token)).json.expires_in, 2)
})

// --- POST /oauth/device/revoke ----------------------------------------------------------

test('revoke: always 200; a known refresh token, current or rotated, signs its device out', async (t) => {
  const m = await mock(t)
  for (const fields of [{}, { token: 'nothing' }, { token: `oadr_${'B'.repeat(43)}` }]) {
    const r = await form(m, '/oauth/device/revoke', fields)
    assert.equal(r.status, 200)
    assert.equal(r.headers['cache-control'], 'no-store')
    assert.deepEqual(r.json, {})
  }
  const a = await signIn(m)
  const a2 = await refresh(m, a.refresh_token)
  assert.equal((await revoke(m, a2.json.refresh_token)).status, 200)
  const noLongerValid = "This device's sign-in is no longer valid. Sign in again from the app."
  assert.deepEqual(
    (await refresh(m, a2.json.refresh_token)).json,
    oauth('invalid_grant', noLongerValid),
  )
  const b = await signIn(m)
  const b2 = await refresh(m, b.refresh_token)
  await revoke(m, b.refresh_token, { token_type_hint: 'refresh_token' })
  assert.equal((await refresh(m, b2.json.refresh_token)).json.error, 'invalid_grant')
  // Another client's name, or none, revokes nothing (and still answers 200).
  const c = await signIn(m)
  assert.equal((await revoke(m, c.refresh_token, { client_id: 'openalgo-tv' })).status, 200)
  const bare = await form(m, '/oauth/device/revoke', { token: c.refresh_token })
  assert.equal(bare.status, 200)
  assert.equal(bare.headers.pragma, 'no-cache')
  assert.equal((await refresh(m, c.refresh_token)).status, 200)
  const stats = await deviceStats(m)
  assert.deepEqual(
    stats.grants.map((g) => [g.revoked, g.revokeReason]),
    [
      [true, 'device_signed_out'],
      [true, 'device_signed_out'],
      [false, null],
    ],
  )
  assert.equal(stats.revokes, 7)
})

test('deviceRevoke: every grant, or the one named; an unknown id is refused', async (t) => {
  const m = await mock(t)
  const a = await signIn(m)
  const b = await signIn(m)
  const unknown = await patchControl(m, { deviceRevoke: { device_id: 'nope' } })
  assert.equal(unknown.status, 400)
  assert.match(unknown.json.error, /no device has the id nope/)
  await control(m, { deviceRevoke: { device_id: a.device_id } })
  assert.equal((await refresh(m, a.refresh_token)).json.error, 'invalid_grant')
  const b2 = await refresh(m, b.refresh_token)
  assert.equal(b2.status, 200)
  const c = await signIn(m)
  await control(m, { deviceRevoke: true })
  for (const rt of [b2.json.refresh_token, c.refresh_token]) {
    assert.equal((await refresh(m, rt)).json.error, 'invalid_grant')
  }
  assert.deepEqual(
    (await deviceStats(m)).grants.map((g) => g.revokeReason),
    ['signed_out', 'signed_out', 'signed_out'],
  )
})

// --- Controls -------------------------------------------------------------------------

test('deviceRequireTls: code and token need https from a trusted proxy; discovery and revoke do not', async (t) => {
  const m = await mock(t)
  const s = await signIn(m)
  await control(m, { deviceRequireTls: true })
  const useTls = oauth('invalid_request', "Use this server's https address to sign in.")
  assert.deepEqual((await codeReq(m)).json, useTls)
  // Before the Host is read.
  assert.deepEqual((await codeReq(m, {}, { Host: 'a b' })).json, useTls)
  assert.deepEqual((await refresh(m, s.refresh_token)).json, useTls)
  assert.deepEqual((await poll(m, 'whatever')).json, useTls)
  const https = { 'X-Forwarded-Proto': 'https' }
  const ok = await codeReq(m, {}, https)
  assert.equal(ok.status, 200)
  assert.match(ok.json.verification_uri, /^https:\/\//)
  const viaProxy = await form(
    m,
    '/oauth/device/token',
    { grant_type: 'refresh_token', refresh_token: s.refresh_token, client_id: 'openalgo-mobile' },
    https,
  )
  assert.equal(viaProxy.status, 200)
  assert.equal((await discover(m)).status, 200)
  assert.equal((await revoke(m, viaProxy.json.refresh_token)).status, 200)
})

test('failNext and delayNext work on the device paths: a lost refresh answer, then the grace', async (t) => {
  const m = await mock(t)
  const s = await signIn(m)
  await control(m, {
    failNext: {
      path: '/oauth/device/token',
      status: 502,
      body: '<html>502</html>',
      afterApply: true,
    },
  })
  const lost = await refresh(m, s.refresh_token)
  assert.equal(lost.status, 502)
  // The rotation happened; the old token's grace answers once.
  const recovered = await refresh(m, s.refresh_token)
  assert.equal(recovered.status, 200)
  assert.equal((await refresh(m, recovered.json.refresh_token)).status, 200)
  await control(m, { delayNext: { path: '/oauth/device/code', ms: 150 } })
  const started = Date.now()
  assert.equal((await codeReq(m)).status, 200)
  assert.ok(Date.now() - started >= 140)
  await control(m, { failNext: { path: '/.well-known/openalgo-device', status: 503 } })
  assert.equal((await discover(m)).status, 503)
})

test('stats.device counts and lists without any token or device code; reset forgets them', async (t) => {
  const m = await mock(t)
  const start = (await codeReq(m, { device_name: 'Pixel 8' })).json
  await poll(m, start.device_code)
  await control(m, { deviceApprove: true })
  m.clock.t += 5_000
  const tokens = (await poll(m, start.device_code)).json
  const next = (await refresh(m, tokens.refresh_token)).json
  await revoke(m, next.refresh_token)
  const text = (await raw(m, 'GET', '/__mock/control')).text
  for (const secret of [
    start.device_code,
    tokens.access_token,
    tokens.refresh_token,
    next.access_token,
    next.refresh_token,
  ]) {
    assert.ok(!text.includes(secret))
    assert.ok(!text.includes(secret.slice(0, 20)))
  }
  assert.ok(!/oadr_|eyJ/.test(text))
  const s = JSON.parse(text)
  assert.deepEqual(s.stats.device, {
    codeRequests: 1,
    polls: 2,
    refreshes: 1,
    revokes: 1,
    pending: [
      {
        userCode: start.user_code,
        deviceName: 'Pixel 8',
        scopesRequested: ALL_SCOPES,
        status: 'consumed',
      },
    ],
    grants: [
      {
        deviceId: tokens.device_id,
        deviceName: 'Pixel 8',
        scopes: ALL_SCOPES,
        revoked: true,
        revokeReason: 'device_signed_out',
      },
    ],
    lastAuth: {},
    mcpHits: {},
  })
  assert.deepEqual(s.stats.requests, {
    '/oauth/device/code': 1,
    '/oauth/device/token': 3,
    '/oauth/device/revoke': 1,
  })
  assert.deepEqual(s.stats.lastBody, {})

  await control(m, {
    deviceAuth: 'off',
    deviceWrite: false,
    deviceAccessTtlS: 5,
    deviceCodeTtlS: 5,
    deviceInterval: 1,
    deviceAutoApprove: { afterPolls: 1 },
    deviceRefuseTokens: true,
    deviceRequireTls: true,
    deviceWsLoopback: true,
    deviceWsGraceMs: 0,
    mcp: true,
  })
  const reset = (await raw(m, 'POST', '/__mock/reset')).json
  assert.deepEqual(
    {
      deviceAuth: reset.deviceAuth,
      deviceWrite: reset.deviceWrite,
      deviceAccessTtlS: reset.deviceAccessTtlS,
      deviceCodeTtlS: reset.deviceCodeTtlS,
      deviceInterval: reset.deviceInterval,
      deviceAutoApprove: reset.deviceAutoApprove,
      deviceRefuseTokens: reset.deviceRefuseTokens,
      deviceRequireTls: reset.deviceRequireTls,
      deviceWsLoopback: reset.deviceWsLoopback,
      deviceWsGraceMs: reset.deviceWsGraceMs,
      mcp: reset.mcp,
    },
    {
      deviceAuth: 'on',
      deviceWrite: true,
      deviceAccessTtlS: 900,
      deviceCodeTtlS: 600,
      deviceInterval: 5,
      deviceAutoApprove: null,
      deviceRefuseTokens: false,
      deviceRequireTls: false,
      deviceWsLoopback: false,
      deviceWsGraceMs: 30_000,
      mcp: false,
    },
  )
  assert.deepEqual(reset.stats.device.pending, [])
  assert.deepEqual(reset.stats.device.grants, [])
  assert.equal(reset.stats.device.codeRequests, 0)
  assert.equal((await refresh(m, next.refresh_token)).json.error, 'invalid_grant')
})

test('the device controls and actions refuse a bad value with 400', async (t) => {
  const m = await mock(t)
  for (const patch of [
    { deviceAuth: true },
    { deviceAuth: 'maybe' },
    { deviceWrite: 'no' },
    { deviceAccessTtlS: 0 },
    { deviceAccessTtlS: 901 },
    { deviceCodeTtlS: 601 },
    { deviceInterval: 0 },
    { deviceInterval: 1.5 },
    { deviceAutoApprove: true },
    { deviceAutoApprove: { afterPolls: 0 } },
    { deviceAutoApprove: { afterPolls: 1, scopes: [] } },
    { deviceAutoApprove: { afterPolls: 1, scopes: ['read:charts'] } },
    { deviceAutoApprove: { afterPolls: 1, extra: 1 } },
    { deviceRefuseTokens: 1 },
    { deviceRequireTls: 'yes' },
    { deviceWsLoopback: null },
    { deviceWsGraceMs: -1 },
    { mcp: 'on' },
    { deviceApprove: false },
    { deviceApprove: { scopes: 'read:market' } },
    { deviceDeny: { scopes: ['read:market'] } },
    { deviceExpireCodes: false },
    { deviceSlowDown: 1 },
    { deviceRevoke: { device_id: 5 } },
    { deviceRevoke: false },
    { deviceExpireAccess: 'now' },
  ]) {
    const r = await patchControl(m, patch)
    assert.equal(r.status, 400, JSON.stringify(patch))
    assert.equal(typeof r.json.error, 'string')
  }
  // A refused action leaves the stored controls as they were.
  const r = await patchControl(m, { deviceWrite: false, deviceApprove: true })
  assert.equal(r.status, 400)
  assert.equal((await snapshot(m)).deviceWrite, true)
})

test('main.mjs PROFILE=2.0.3.7 serves discovery from the address used', async (t) => {
  const ready = await runMain(t, { PORT: '0', WS_PORT: '0', HOST: '127.0.0.1', PROFILE: '2.0.3.7' })
  const [, origin, wsPort] = /rest=(\S+) ws=ws:\/\/127\.0\.0\.1:(\d+)$/.exec(ready)
  const r = await (await fetch(`${origin}/.well-known/openalgo-device`)).json()
  assert.equal(r.device_sign_in, true)
  assert.equal(r.token_endpoint, `${origin}/oauth/device/token`)
  assert.equal(r.websocket.url, `ws://127.0.0.1:${wsPort}`)
  assert.equal((await (await fetch(`${origin}/auth/app-info`)).json()).version, '2.0.3.7')
})
