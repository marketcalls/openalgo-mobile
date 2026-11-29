// The Remote MCP stubs (control `mcp`) and the separation of MCP and device tokens (design
// sections 11 and 16; owner decision 11: "the existing Remote MCP must not be affected").
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MCP_PATHS } from './mcp.mjs'
import { bearer, call, control, mock, postForm, signIn, stats } from './test-helpers.mjs'

const HTML =
  '<!doctype html><html><head><title>OpenAlgo</title></head><body><div id="root"></div></body></html>'
// An MCP token is no device token: the gate's "not valid" (utils/device_auth/guard.py).
const NOT_VALID = "This device's sign-in is not valid. Sign in again from the app."
const decode = (part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))

async function send(m, method, path, { headers = {}, body } = {}) {
  const res = await fetch(m.origin + path, { method, headers, body })
  const text = await res.text()
  let json
  try {
    json = JSON.parse(text)
  } catch {}
  return { status: res.status, headers: res.headers, text, json }
}

const rpc = (m, token, method) =>
  send(m, 'POST', '/mcp', {
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method }),
  })

/** An MCP-shaped token pair from the stub's /oauth/token. */
async function mcpTokens(m) {
  const r = await postForm(m, '/oauth/token', {
    grant_type: 'authorization_code',
    code: 'any',
    client_id: 'claude',
    scope: 'read:market read:account',
  })
  assert.equal(r.status, 200, JSON.stringify(r.json))
  return r.json
}

test('mcp off: the eight routes answer as missing, on every profile, and every hit is counted', async (t) => {
  for (const profile of ['2.0.3.5', '2.0.3.7']) {
    const m = await mock(t, { profile })
    for (const path of MCP_PATHS) {
      const r = await send(
        m,
        path.startsWith('/oauth/') && path !== '/oauth/jwks.json' ? 'POST' : 'GET',
        path,
      )
      assert.equal(r.status, 404, `${profile} ${path}`)
      assert.equal(r.text, HTML, `${profile} ${path}`)
    }
    await send(m, 'GET', '/.well-known/oauth-protected-resource/mcp')
    await send(m, 'GET', '/mcp')
    assert.deepEqual((await stats(m)).device.mcpHits, {
      ...Object.fromEntries(MCP_PATHS.map((p) => [p, 1])),
      '/mcp': 2,
      '/.well-known/oauth-protected-resource/mcp': 1,
    })
  }
})

test('mcp on: discovery, JWKS, registration, the consent page and the 401 challenge', async (t) => {
  const m = await mock(t, { profile: '2.0.3.7' })
  await control(m, { mcp: true })
  const as = await send(m, 'GET', '/.well-known/oauth-authorization-server')
  assert.equal(as.status, 200)
  assert.equal(as.json.issuer, m.origin)
  assert.equal(as.json.token_endpoint, `${m.origin}/oauth/token`)
  assert.equal(as.json.registration_endpoint, `${m.origin}/oauth/register`)
  assert.deepEqual(as.json.code_challenge_methods_supported, ['S256'])
  for (const path of [
    '/.well-known/oauth-protected-resource',
    '/.well-known/oauth-protected-resource/mcp',
  ]) {
    const pr = await send(m, 'GET', path)
    assert.equal(pr.json.resource, `${m.origin}/mcp`, path)
    assert.deepEqual(pr.json.authorization_servers, [m.origin], path)
  }
  const jwks = await send(m, 'GET', '/oauth/jwks.json')
  assert.equal(jwks.json.keys[0].kid, 'mock-mcp')
  const reg = await send(m, 'POST', '/oauth/register', {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_name: 'Claude', redirect_uris: ['https://claude.ai/cb'] }),
  })
  assert.equal(reg.status, 201)
  assert.match(reg.json.client_id, /^mcp-[0-9a-f]{16}$/)
  const page = await send(m, 'GET', '/oauth/authorize?client_id=x')
  assert.equal(page.status, 200)
  assert.match(page.headers.get('content-type'), /^text\/html/)

  const none = await rpc(m, null, 'initialize')
  assert.equal(none.status, 401)
  assert.deepEqual(none.json, {
    error: 'invalid_token',
    error_description: 'Missing Bearer token.',
  })
  assert.equal(
    none.headers.get('www-authenticate'),
    'Bearer realm="openalgo-mcp", error="invalid_token", error_description="Missing Bearer token.", ' +
      `resource_metadata="${m.origin}/.well-known/oauth-protected-resource"`,
  )
  // failNext and delayNext reach the MCP routes too.
  await control(m, { failNext: { path: '/oauth/token', status: 503, body: { error: 'busy' } } })
  assert.equal(
    (await postForm(m, '/oauth/token', { grant_type: 'authorization_code', code: 'x' })).status,
    503,
  )
  await control(m, { delayNext: { path: '/mcp', ms: 120 } })
  const started = Date.now()
  assert.equal((await rpc(m, null, 'ping')).status, 401)
  assert.ok(Date.now() - started >= 110)
  const hits = (await stats(m)).device.mcpHits
  assert.equal(hits['/mcp'], 2)
  assert.equal(hits['/oauth/token'], 1)
  assert.equal(hits['/.well-known/oauth-protected-resource/mcp'], 1)
})

test('an MCP token works on /mcp and nowhere else: the REST gate refuses it as invalid_token', async (t) => {
  const m = await mock(t, { profile: '2.0.3.7' })
  await control(m, { mcp: true })
  const mcp = await mcpTokens(m)
  const [header, claims] = mcp.access_token.split('.')
  assert.deepEqual(decode(header), { alg: 'RS256', typ: 'JWT', kid: 'mock-mcp' })
  assert.equal(decode(claims).aud, `${m.origin}/mcp`)
  assert.equal(decode(claims).iss, m.origin)
  const init = await rpc(m, mcp.access_token, 'initialize')
  assert.equal(init.status, 200)
  assert.equal(init.json.result.serverInfo.name, 'openalgo')
  assert.deepEqual((await rpc(m, mcp.access_token, 'tools/list')).json.result, { tools: [] })

  for (const endpoint of ['funds', 'quotes', 'ping']) {
    const r = await bearer(m, 'POST', endpoint, mcp.access_token, {})
    assert.equal(r.status, 401, endpoint)
    assert.deepEqual(
      r.json,
      { status: 'error', message: NOT_VALID, error: 'invalid_token' },
      endpoint,
    )
  }
  assert.equal((await bearer(m, 'GET', 'instruments', mcp.access_token)).status, 401)
  // The device endpoints know none of MCP's tokens.
  const deviceRefresh = await postForm(m, '/oauth/device/token', {
    grant_type: 'refresh_token',
    refresh_token: mcp.refresh_token,
    client_id: 'openalgo-mobile',
  })
  assert.equal(deviceRefresh.status, 400)
  assert.equal(deviceRefresh.json.error, 'invalid_grant')
  assert.equal(
    (await postForm(m, '/oauth/device/revoke', { token: mcp.refresh_token })).status,
    200,
  )
  // ... so MCP's refresh token still works at MCP's token endpoint.
  const rotated = await postForm(m, '/oauth/token', {
    grant_type: 'refresh_token',
    refresh_token: mcp.refresh_token,
  })
  assert.equal(rotated.status, 200)
  assert.equal((await rpc(m, rotated.json.access_token, 'ping')).status, 200)
})

test('a device token works on /api/v1 and nowhere in MCP: /mcp and MCP’s endpoints refuse it', async (t) => {
  const m = await mock(t, { profile: '2.0.3.7' })
  await control(m, { mcp: true })
  const tokens = await signIn(m)
  assert.equal((await bearer(m, 'POST', 'funds', tokens.access_token, {})).status, 200)
  const refused = await rpc(m, tokens.access_token, 'initialize')
  assert.equal(refused.status, 401)
  assert.equal(refused.json.error, 'invalid_token')
  assert.match(refused.headers.get('www-authenticate'), /resource_metadata=/)
  const viaMcp = await postForm(m, '/oauth/token', {
    grant_type: 'refresh_token',
    refresh_token: tokens.refresh_token,
    client_id: 'openalgo-mobile',
  })
  assert.equal(viaMcp.status, 400)
  assert.equal(viaMcp.json.error, 'invalid_grant')
  const deviceGrant = await postForm(m, '/oauth/token', {
    grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
    device_code: 'x',
    client_id: 'openalgo-mobile',
  })
  assert.equal(deviceGrant.json.error, 'unsupported_grant_type')
  // MCP's revoke does not sign the device out.
  assert.equal((await postForm(m, '/oauth/revoke', { token: tokens.refresh_token })).status, 200)
  const rotated = await postForm(m, '/oauth/device/token', {
    grant_type: 'refresh_token',
    refresh_token: tokens.refresh_token,
    client_id: 'openalgo-mobile',
  })
  assert.equal(rotated.status, 200)
  assert.equal((await stats(m)).device.grants[0].revoked, false)
})

test('device discovery names no MCP route, and each feature works with the other off', async (t) => {
  const m = await mock(t, { profile: '2.0.3.7' })
  const off = (await call(m, 'GET', '/.well-known/openalgo-device')).json
  await control(m, { mcp: true })
  const on = (await call(m, 'GET', '/.well-known/openalgo-device')).json
  assert.deepEqual(on, off)
  const urls = Object.values(on).filter((v) => typeof v === 'string' && v.startsWith('http'))
  assert.equal(urls.length, 4)
  for (const url of urls) {
    assert.match(new URL(url).pathname, /^\/(oauth\/device\/(code|token|revoke)|device)$/, url)
  }
  // MCP with device sign-in off, and device sign-in with MCP off.
  await control(m, { deviceAuth: 'off' })
  assert.equal((await rpc(m, (await mcpTokens(m)).access_token, 'ping')).status, 200)
  await control(m, { deviceAuth: 'on', mcp: false })
  const tokens = await signIn(m)
  assert.equal((await bearer(m, 'POST', 'ping', tokens.access_token, {})).status, 200)
  assert.equal((await send(m, 'POST', '/oauth/token')).status, 404)
  // A reset forgets MCP's tokens too.
  await control(m, { mcp: true })
  const mcp = await mcpTokens(m)
  await call(m, 'POST', '/__mock/reset')
  await control(m, { mcp: true })
  assert.equal((await rpc(m, mcp.access_token, 'ping')).status, 401)
})
