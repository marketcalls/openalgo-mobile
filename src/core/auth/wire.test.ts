import { clearLogs, getLogLines } from '~/core/log/logger'
import { keepExpectedLogs } from '../../../test/helpers/consoleLogs'
import {
  fakeAccessToken,
  fakeDeviceCode,
  fakeRefreshToken,
} from '../../../test/helpers/fakeDeviceAuth'
import { type Route, scriptedFetch } from '../../../test/helpers/fakeFetch'
import type { DeviceEndpoints } from './contract'
import { createDeviceWire, normalizeUserCode } from './wire'

const ORIGIN = 'http://192.168.1.20:5000'
const E: DeviceEndpoints = {
  origin: ORIGIN,
  authorization: `${ORIGIN}/oauth/device/code`,
  token: `${ORIGIN}/oauth/device/token`,
  revocation: `${ORIGIN}/oauth/device/revoke`,
  verification: `${ORIGIN}/device`,
  scopes: ['read:market', 'read:account', 'write:orders'],
  websocket: { url: 'ws://192.168.1.20:8765', reachableFromNetwork: true },
}
const T0 = 1_764_300_000_000
const ACCESS = fakeAccessToken()
const REFRESH = fakeRefreshToken()
const DEVICE_CODE = fakeDeviceCode()

const tokenBody = (patch: Record<string, unknown> = {}) => ({
  access_token: ACCESS,
  token_type: 'Bearer',
  expires_in: 900,
  refresh_token: REFRESH,
  scope: 'read:account read:market write:orders',
  device_id: 'grant-1',
  ...patch,
})
const oauth = (error: string, status = 400, extra: Record<string, unknown> = {}) => ({
  status,
  body: { error, ...extra },
})

function setup(routes: Record<string, Route>) {
  const fetch = scriptedFetch(routes)
  const wire = createDeviceWire({ fetch, now: () => T0 })
  return { fetch, wire }
}

beforeEach(() => {
  clearLogs()
  keepExpectedLogs({ info: /\[device\] device / })
})
afterEach(() => jest.restoreAllMocks())

describe('the requests', () => {
  test('code, poll, refresh and revoke are form posts with no Authorization header and no key', async () => {
    const { fetch, wire } = setup({
      'POST /oauth/device/code': {
        status: 200,
        body: {
          device_code: DEVICE_CODE,
          user_code: 'BDKF-QRTW',
          verification_uri: `${ORIGIN}/device`,
          verification_uri_complete: `${ORIGIN}/device?user_code=BDKF-QRTW`,
          expires_in: 600,
          interval: 5,
        },
      },
      'POST /oauth/device/token': { status: 200, body: tokenBody() },
      'POST /oauth/device/revoke': { status: 200, body: {} },
    })
    await wire.start(E, { deviceName: "Pixel 8 (Ann's)", scopes: E.scopes })
    await wire.poll(E, DEVICE_CODE)
    await wire.refresh(E, REFRESH)
    await wire.revoke(E, REFRESH)
    expect(fetch.calls.map((c) => c.url)).toEqual([E.authorization, E.token, E.token, E.revocation])
    for (const c of fetch.calls) {
      expect(c.method).toBe('POST')
      expect(c.credentials).toBe('omit')
      expect(c.headers).toEqual({
        accept: 'application/json',
        'content-type': 'application/x-www-form-urlencoded',
        'ngrok-skip-browser-warning': '1',
      })
      expect(JSON.stringify(c)).not.toMatch(/apikey|api_key|authorization"/i)
    }
    expect(fetch.calls.map((c) => c.body)).toEqual([
      "client_id=openalgo-mobile&scope=read%3Amarket+read%3Aaccount+write%3Aorders&device_name=Pixel+8+(Ann's)",
      `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Adevice_code&device_code=${DEVICE_CODE}&client_id=openalgo-mobile`,
      `grant_type=refresh_token&refresh_token=${REFRESH}&client_id=openalgo-mobile`,
      `token=${REFRESH}&token_type_hint=refresh_token&client_id=openalgo-mobile`,
    ])
  })

  test('the log carries `device <step> <status> <ms>` only: no body, code or token', async () => {
    const { wire } = setup({
      'POST /oauth/device/token': { status: 200, body: tokenBody() },
      'POST /oauth/device/revoke': 'throw',
    })
    await wire.poll(E, DEVICE_CODE)
    await wire.refresh(E, REFRESH)
    await wire.revoke(E, REFRESH)
    const lines = getLogLines()
    expect(lines.map((l) => l.replace(/^\S+ /, ''))).toEqual([
      'INFO [device] device poll 200 0ms',
      'INFO [device] device refresh 200 0ms',
      'INFO [device] device revoke failed 0ms',
    ])
    const all = lines.join('\n')
    for (const secret of [ACCESS, REFRESH, DEVICE_CODE, 'grant-1'])
      expect(all).not.toContain(secret)
  })
})

describe('start (POST /oauth/device/code)', () => {
  const ok = {
    device_code: DEVICE_CODE,
    user_code: 'BDKF-QRTW',
    verification_uri: `${ORIGIN}/device`,
    verification_uri_complete: `${ORIGIN}/device?user_code=BDKF-QRTW`,
    expires_in: 600,
    interval: 5,
  }
  const start = (reply: Route) =>
    setup({ 'POST /oauth/device/code': reply }).wire.start(E, {
      deviceName: 'Pixel 8',
      scopes: E.scopes,
    })

  test('ok: the authorization, stamped on arrival', async () => {
    expect(await start({ status: 200, body: ok })).toEqual({
      kind: 'ok',
      authorization: {
        deviceCode: DEVICE_CODE,
        userCode: 'BDKF-QRTW',
        verificationUri: `${ORIGIN}/device`,
        verificationUriComplete: `${ORIGIN}/device?user_code=BDKF-QRTW`,
        expiresInS: 600,
        intervalS: 5,
        receivedAt: T0,
      },
    })
    const noInterval = { ...ok, interval: undefined }
    const r = await start({ status: 200, body: noInterval })
    expect(r.kind === 'ok' && r.authorization.intervalS).toBe(5)
  })

  test('a complete link that is not the verification URI plus this code is refused', async () => {
    for (const verification_uri_complete of [
      `${ORIGIN}/device?user_code=XXXX-XXXX`,
      `http://127.0.0.1:5000/device?user_code=BDKF-QRTW`,
      `${ORIGIN}/oauth/authorize?user_code=BDKF-QRTW`,
      `${ORIGIN}/device?user_code=BDKF-QRTW&next=/mcp`,
      `${ORIGIN}/device?user_code=BDKF-QRTW#x`,
    ]) {
      const r = await start({ status: 200, body: { ...ok, verification_uri_complete } })
      expect(r).toMatchObject({ kind: 'refused', error: 'address_mismatch' })
    }
    const other = await start({
      status: 200,
      body: { ...ok, verification_uri: 'http://192.168.1.21:5000/device' },
    })
    expect(other).toMatchObject({
      kind: 'refused',
      error: 'address_mismatch',
      message:
        "This server's sign-in link does not match the address you entered. Use the address you open OpenAlgo with.",
    })
    // the code in the link may be spelled differently and still be the same code
    const spaced = await start({
      status: 200,
      body: { ...ok, verification_uri_complete: `${ORIGIN}/device?user_code=bdkf%20qrtw` },
    })
    expect(spaced.kind).toBe('ok')
  })

  test('OAuth errors, 429 with Retry-After, gone, ban, 5xx and no reply', async () => {
    expect(
      await start({
        status: 429,
        headers: { 'retry-after': '60' },
        body: {
          error: 'temporarily_unavailable',
          error_description: 'Too many sign-in requests are waiting. Try again in a few minutes.',
        },
      }),
    ).toEqual({
      kind: 'refused',
      error: 'temporarily_unavailable',
      message: 'Too many sign-in requests are waiting. Try again in a few minutes.',
      retryAfterS: 60,
    })
    expect(
      await start(
        oauth('invalid_request', 400, {
          error_description: "Use this server's https address to sign in.",
        }),
      ),
    ).toEqual({
      kind: 'refused',
      error: 'invalid_request',
      message: "Use this server's https address to sign in.",
    })
    expect(await start(oauth('invalid_scope'))).toEqual({
      kind: 'refused',
      error: 'invalid_scope',
      message: null,
    })
    expect(await start({ status: 404, body: { error: 'nope' } })).toEqual({ kind: 'gone' })
    expect(await start({ status: 200, contentType: 'text/html', body: '<html>' })).toEqual({
      kind: 'gone',
    })
    const banned = await start({ status: 403, body: 'Access Denied: banned' })
    expect(banned.kind === 'failed' && banned.error.kind).toBe('IpBanned')
    const server = await start({ status: 500, body: { error: 'server_error' } })
    expect(server.kind === 'failed' && server.error.kind).toBe('Server')
    const none = await start('throw')
    expect(none.kind === 'failed' && none.error.kind).toBe('Network')
  })
})

describe('poll (the device-code grant)', () => {
  const poll = (reply: Route) =>
    setup({ 'POST /oauth/device/token': reply }).wire.poll(E, DEVICE_CODE)

  test('every answer of RFC 8628 section 3.5', async () => {
    expect(await poll(oauth('authorization_pending'))).toEqual({ kind: 'pending' })
    expect(await poll(oauth('slow_down', 400, { interval: 10 }))).toEqual({
      kind: 'slow_down',
      intervalS: 10,
    })
    expect(await poll(oauth('slow_down'))).toEqual({ kind: 'slow_down', intervalS: 0 })
    expect(await poll(oauth('access_denied'))).toEqual({ kind: 'denied' })
    expect(await poll(oauth('expired_token'))).toEqual({ kind: 'expired' })
    expect(await poll(oauth('invalid_grant'))).toEqual({ kind: 'expired' })
    expect(await poll(oauth('invalid_client'))).toEqual({
      kind: 'refused',
      error: 'invalid_client',
      message: null,
    })
    expect(await poll({ status: 404, body: '<html>', contentType: 'text/html' })).toEqual({
      kind: 'gone',
    })
    const limited = await poll({ status: 429, body: { error: 'slow' } })
    expect(limited.kind === 'failed' && limited.error.kind).toBe('RateLimited')
    const banned = await poll({ status: 403, body: { error: 'Access Denied' } })
    expect(banned.kind === 'failed' && banned.error.kind).toBe('IpBanned')
    const down = await poll({
      status: 502,
      contentType: 'text/html',
      body: '<html>bad gateway</html>',
    })
    expect(down.kind === 'failed' && down.error.kind).toBe('Server')
  })

  test('approved: the token set, scopes in DEVICE_SCOPES order, unknown names dropped', async () => {
    expect(
      await poll({
        status: 200,
        body: tokenBody({ scope: 'write:orders read:account read:market write:charts' }),
      }),
    ).toEqual({
      kind: 'approved',
      tokens: {
        accessToken: ACCESS,
        refreshToken: REFRESH,
        expiresInS: 900,
        scopes: ['read:market', 'read:account', 'write:orders'],
        deviceId: 'grant-1',
        receivedAt: T0,
      },
    })
    const broken = await poll({ status: 200, body: tokenBody({ access_token: '' }) })
    expect(broken.kind).toBe('refused')
    const mac = await poll({ status: 200, body: tokenBody({ token_type: 'mac' }) })
    expect(mac.kind).toBe('refused')
  })
})

describe('refresh (design 7.4)', () => {
  const refresh = (reply: Route) =>
    setup({ 'POST /oauth/device/token': reply }).wire.refresh(E, REFRESH)

  test('each answer', async () => {
    expect((await refresh({ status: 200, body: tokenBody() })).kind).toBe('ok')
    expect(await refresh(oauth('invalid_grant'))).toEqual({ kind: 'invalid_grant' })
    for (const error of [
      'invalid_request',
      'invalid_client',
      'invalid_scope',
      'unsupported_grant_type',
    ]) {
      expect(await refresh(oauth(error, 400, { error_description: 'Why.' }))).toEqual({
        kind: 'refused',
        error,
        message: 'Why.',
      })
    }
    expect(await refresh({ status: 404, body: { error: 'x' } })).toEqual({ kind: 'gone' })
    expect(await refresh({ status: 200, contentType: 'text/html', body: '<html>' })).toEqual({
      kind: 'gone',
    })
    expect(
      await refresh({ status: 429, headers: { 'Retry-After': '12' }, body: { error: 'slow' } }),
    ).toMatchObject({ kind: 'rate_limited', retryAfterS: 12 })
    expect(await refresh({ status: 429, body: {} })).toMatchObject({
      kind: 'rate_limited',
      retryAfterS: null,
    })
    const server = await refresh({ status: 503, body: { error: 'server_error' } })
    expect(server.kind).toBe('server')
    // a proxy page or nothing at all: the server may have rotated without our hearing
    for (const reply of [
      { status: 502, contentType: 'text/html', body: '<html>nginx</html>' },
      { status: 524, body: 'A timeout occurred' },
      'throw' as const,
      // a 200 the app cannot read: the rotation happened, its answer is lost
      { status: 200, body: tokenBody({ refresh_token: undefined }) },
    ]) {
      const r = await refresh(reply)
      expect(r.kind).toBe('no_reply')
      expect(r.kind === 'no_reply' && r.error.endpoint).toBe('device-sign-in')
    }
    const banned = await refresh({ status: 403, body: 'Access Denied: banned' })
    expect(banned.kind === 'banned' && banned.error.kind).toBe('IpBanned')
  })

  test('a timeout is no reply', async () => {
    jest.useFakeTimers()
    try {
      const fetch = scriptedFetch({ 'POST /oauth/device/token': () => new Promise(() => {}) })
      const wire = createDeviceWire({ fetch, now: () => T0 })
      const r = wire.refresh(E, REFRESH)
      await jest.advanceTimersByTimeAsync(15_000)
      expect((await r).kind).toBe('no_reply')
    } finally {
      jest.useRealTimers()
    }
  })
})

describe('revoke', () => {
  test('revoked when the server answered 2xx; unreachable otherwise', async () => {
    const ok = setup({ 'POST /oauth/device/revoke': { status: 200, body: {} } }).wire
    expect(await ok.revoke(E, REFRESH)).toBe('revoked')
    const gone = setup({ 'POST /oauth/device/revoke': { status: 404, body: {} } }).wire
    expect(await gone.revoke(E, REFRESH)).toBe('unreachable')
    const none = setup({ 'POST /oauth/device/revoke': 'throw' }).wire
    expect(await none.revoke(E, REFRESH)).toBe('unreachable')
  })

  test('gives up after 5 s', async () => {
    jest.useFakeTimers()
    try {
      const fetch = scriptedFetch({ 'POST /oauth/device/revoke': () => new Promise(() => {}) })
      const r = createDeviceWire({ fetch, now: () => T0 }).revoke(E, REFRESH)
      await jest.advanceTimersByTimeAsync(5_000)
      expect(await r).toBe('unreachable')
    } finally {
      jest.useRealTimers()
    }
  })
})

test('normalizeUserCode keeps the alphabet only, uppercased', () => {
  expect(normalizeUserCode('bdkf qrtw')).toBe('BDKFQRTW')
  expect(normalizeUserCode('BDKF-QRTW')).toBe('BDKFQRTW')
  expect(normalizeUserCode('A0E1-I2O3')).toBe('')
})
