// The services container on a device profile (device sign-in design 7-13, table 18's Services
// row), against the in-memory OpenAlgo with device sign-in.

import type { DeviceEndpoints, DeviceSignIn } from '~/core/auth/contract'
import { SIGNED_OUT_NOTICE_KEY } from '~/core/auth/notice'
import type { Capabilities } from '~/core/capabilities/gates'
import type { ServerProfile } from '~/core/config/profile'
import { ApiError } from '~/core/http/errors'
import { FundsSchema } from '~/core/http/schemas'
import { clearLogs, getLogLines } from '~/core/log/logger'
import { useConnection } from '~/core/services/connection'
import { fakeDeviceAuth } from '../../../test/helpers/fakeDeviceAuth'
import { AUTH_OK, fakeSockets, wsError } from '../../../test/helpers/fakeSocket'
import { memoryKV } from '../../../test/helpers/memoryKV'
import {
  type AppDeps,
  BROKER_RECHECK_MS,
  bootSession,
  createServices,
  disposeServices,
  forgetStoredKey,
  type Services,
  shellBanners,
  useSession,
} from './services'

const ORIGIN = 'https://algo.example.com'
const WS_URL = 'wss://algo.example.com/ws'
const PID = 'p0123456789ab'
const KEY = 'ab'.repeat(32)
const T0 = Date.UTC(2026, 10, 24, 4, 0)
const S = 1000

const E: DeviceEndpoints = {
  origin: ORIGIN,
  authorization: `${ORIGIN}/oauth/device/code`,
  token: `${ORIGIN}/oauth/device/token`,
  revocation: `${ORIGIN}/oauth/device/revoke`,
  verification: `${ORIGIN}/device`,
  scopes: ['read:market', 'read:account', 'write:orders'],
  websocket: { url: WS_URL, reachableFromNetwork: true },
}
const CAPS: Capabilities = {
  host: ORIGIN,
  version: '2.0.3.7',
  versionSource: 'app-info',
  endpoints: ['multioptiongreeks', 'funds', 'search'],
  probed: {},
  fields: {},
  features: {},
  ws: { orderStream: null, ping: null, close1012: true, authDeadline: true },
  probedAt: T0,
}
const FUNDS_OK = { status: 200, body: { status: 'success', data: { availablecash: '320.66' } } }
const LOGGED_OUT = { status: 403, body: { status: 'error', message: 'Invalid openalgo apikey' } }

const made: Services[] = []

type Setup = {
  scopes?: ('read:market' | 'read:account' | 'write:orders')[]
  /** The stored access token's age, in seconds. */
  ageS?: number
  routes?: Record<string, unknown>
  device?: boolean
}

function setup(o: Setup = {}) {
  const fake = fakeDeviceAuth({
    origin: ORIGIN,
    apiKey: KEY,
    now: () => Date.now(),
    wsUrl: WS_URL,
    routes: {
      'GET /auth/app-info': { status: 200, body: { status: 'success', version: '2.0.3.7' } },
      'POST /api/v1/funds': FUNDS_OK,
      'POST /api/v1/ping': {
        status: 200,
        body: { status: 'success', data: { broker: 'zerodha', message: 'pong' } },
      },
      ...(o.routes as object),
    },
  })
  const device = o.device ?? true
  const scopes = o.scopes ?? ['read:market', 'read:account', 'write:orders']
  const grant = fake.signIn(scopes)
  const profile: ServerProfile = {
    id: PID,
    restOrigin: ORIGIN,
    wsUrl: WS_URL,
    feedMode: 'live',
    httpWarningAcked: false,
    serverVersion: '2.0.3.7',
    broker: 'zerodha',
    createdAt: T0,
    lastFeedRetryAt: null,
    ...(device
      ? {
          auth: {
            method: 'device' as const,
            deviceName: 'Pixel 8',
            deviceId: grant.device_id,
            scopes,
            endpoints: E,
            signedInAt: T0,
          },
        }
      : {}),
  }
  const kv = memoryKV({
    'oa.profiles.v1': JSON.stringify({ activeId: PID, profiles: [profile] }),
    [`oa.${PID}.caps`]: JSON.stringify(CAPS),
    ...(device ? { [`oa.${PID}.hasDevice`]: '1' } : { [`oa.${PID}.hasKey`]: '1' }),
  })
  const secure = memoryKV(
    device
      ? {
          [`oa.${PID}.device`]: JSON.stringify({
            v: 1,
            refresh: grant.refresh_token,
            access: grant.access_token,
            accessExpiresInS: 900,
            accessReceivedAt: Date.now() - (o.ageS ?? 0) * S,
          }),
        }
      : { [`oa.${PID}.apikey`]: KEY },
  )
  const ws = fakeSockets()
  /** OpenAlgo's revocation, played by the test: `send()` passes it to the fake, which ends the grant. */
  let revoke: Revoke | null = null
  const fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
    revoke && String(input).endsWith('/oauth/device/revoke')
      ? revoke(() => fake.fetch(input, init), init?.signal ?? undefined)
      : fake.fetch(input, init)) as typeof globalThis.fetch
  const deps: AppDeps = {
    fetch,
    WebSocketImpl: ws.WebSocketImpl,
    secureKV: secure,
    kv,
    now: () => Date.now(),
    uuid: () => '00000000-0000-4000-8000-000000000000',
    allowDevHosts: false,
    lock: {
      settings: () => ({ enabled: false, lockAfterMs: 300_000 }),
      authenticate: async () => true,
      available: async () => true,
      confirm: async () => 'ok',
    },
  }
  const s = createServices(profile, deps)
  made.push(s)
  const nav = { go: jest.fn() }
  const banner = (id: string) =>
    shellBanners(useConnection.getState(), s, nav).find((b) => b.testID === id)
  return {
    s,
    fake,
    kv,
    secure,
    ws,
    deps,
    grant,
    nav,
    banner,
    revokeWith(fn: Revoke) {
      revoke = fn
    },
  }
}

type Revoke = (send: () => Promise<Response>, signal?: AbortSignal) => Promise<Response>

/** Every promise turn a refresh, its answer and a sign-out need, without moving the clock. */
async function settle(): Promise<void> {
  for (let i = 0; i < 200; i++) await Promise.resolve()
}

/** An answer that never comes: the caller's own timeout ends the request. */
const noAnswer = (signal?: AbortSignal) =>
  new Promise<Response>((_, reject) =>
    signal?.addEventListener('abort', () => reject(new Error('aborted'))),
  )

/** The gate's answer to a token whose device was signed out (PRD; the mock's SAY.signedOut). */
const REVOKED_401 = {
  status: 401,
  headers: { 'www-authenticate': 'Bearer realm="openalgo", error="invalid_token"' },
  body: {
    status: 'error',
    message: 'This device was signed out. Sign in again from the app.',
    error: 'invalid_token',
  },
}

const flush = () => jest.advanceTimersByTimeAsync(0)
/** A timer set to 0 inside another runs on the next fake millisecond. */
const tick = () => jest.advanceTimersByTimeAsync(1)

beforeEach(() => {
  jest.useFakeTimers({ now: T0 })
  clearLogs()
  useConnection.getState().reset()
  useSession.setState({ status: 'ready', profileId: PID })
  for (const m of ['debug', 'info', 'warn', 'error'] as const) {
    jest.spyOn(console, m).mockImplementation(() => {})
  }
})
afterEach(() => {
  for (const s of made.splice(0)) disposeServices(s)
  jest.useRealTimers()
  jest.restoreAllMocks()
})

describe('boot and unlock', () => {
  test('a profile with the device marker boots ready, reading no secret', async () => {
    const kv = memoryKV({
      'oa.profiles.v1': JSON.stringify({
        activeId: PID,
        profiles: [
          {
            id: PID,
            restOrigin: ORIGIN,
            wsUrl: null,
            feedMode: 'live',
            httpWarningAcked: true,
            serverVersion: null,
            broker: null,
            createdAt: T0,
            lastFeedRetryAt: null,
          },
        ],
      }),
      [`oa.${PID}.hasDevice`]: '1',
    })
    const secureKV = { get: jest.fn(), set: jest.fn(), del: jest.fn() }
    await bootSession({ kv, secureKV })
    expect(useSession.getState()).toMatchObject({ status: 'ready', profileId: PID })
    expect(secureKV.get).not.toHaveBeenCalled()
  })

  test('the unlock reads the tokens; REST sends Bearer and never the key', async () => {
    const h = setup()
    expect(await h.s.lock.unlock()).toBe(true)
    await h.s.api.call('funds', {}, FundsSchema)
    const funds = h.fake.fetch.calls.find((c) => c.url.endsWith('/api/v1/funds'))
    expect(funds?.headers.authorization).toBe(`Bearer ${h.grant.access_token}`)
    expect(funds?.body).toEqual({})
    expect(h.fake.stats.lastAuth.funds).toBe('bearer')
    expect(h.fake.sentAnywhere(KEY)).toBe(false)
    expect(h.s.auth.getState()).toMatchObject({ method: 'device', status: 'ok', viewOnly: false })
    expect(h.s.auth.getState().device).toEqual({
      name: 'Pixel 8',
      scopes: ['read:market', 'read:account', 'write:orders'],
      signedInAt: T0,
      deviceId: h.grant.device_id,
    })
  })

  test('the live feed authenticates with the token, never api_key', async () => {
    const h = setup()
    await h.s.lock.unlock()
    await flush()
    const sock = h.ws.last()
    sock.serverOpen()
    expect(sock.frames()[0]).toEqual({ action: 'authenticate', access_token: h.grant.access_token })
    expect(sock.sent.join('')).not.toMatch(/api_key/)
    sock.serverSend({ ...AUTH_OK, auth_method: 'device' })
    await flush()
    expect(useConnection.getState().feed).toBe('live')
  })

  test('forgetKey forgets the tokens and the key, both markers', async () => {
    const h = setup()
    h.secure.data.set(`oa.${PID}.apikey`, KEY)
    h.kv.data.set(`oa.${PID}.hasKey`, '1')
    await h.s.lifecycle.forgetKey()
    for (const k of [`oa.${PID}.device`, `oa.${PID}.apikey`])
      expect(h.secure.data.has(k)).toBe(false)
    for (const k of [`oa.${PID}.hasDevice`, `oa.${PID}.hasKey`])
      expect(h.kv.data.has(k)).toBe(false)
    expect(useSession.getState().status).toBe('onboarding')
    // forgetStoredKey on its own does both too
    h.kv.data.set(`oa.${PID}.hasDevice`, '1')
    await forgetStoredKey(h.deps, PID)
    expect(h.kv.data.has(`oa.${PID}.hasDevice`)).toBe(false)
  })
})

describe('refresh and sign-out through the services', () => {
  test('an expired token: one refresh for many reads, stored before use', async () => {
    const h = setup({ ageS: 901 })
    await h.s.lock.unlock()
    await Promise.all(Array.from({ length: 20 }, () => h.s.http.request('funds', {}, FundsSchema)))
    expect(h.fake.stats.refreshes).toBe(1)
    const stored = JSON.parse(h.secure.data.get(`oa.${PID}.device`) ?? '{}')
    expect(stored.refresh).not.toBe(h.grant.refresh_token)
  })

  test('revoked on the web: the next refresh signs out to onboarding with the notice, tokens gone', async () => {
    const h = setup()
    await h.s.lock.unlock()
    h.fake.revokeAll()
    const e = await h.s.http.request('funds', {}, FundsSchema).catch((x: unknown) => x)
    expect(e).toMatchObject({ kind: 'SignedOut' })
    expect(useSession.getState().status).toBe('onboarding')
    expect(JSON.parse(h.kv.data.get(SIGNED_OUT_NOTICE_KEY) ?? '{}')).toEqual({
      reason: 'revoked',
      deviceName: 'Pixel 8',
      at: T0,
    })
    expect(h.secure.data.has(`oa.${PID}.device`)).toBe(false)
    expect(h.kv.data.has(`oa.${PID}.hasDevice`)).toBe(false)
    // queued requests fail with SignedOut; nothing more goes out
    const before = h.fake.fetch.calls.length
    await expect(h.s.api.call('funds', {}, FundsSchema)).rejects.toMatchObject({
      kind: 'SignedOut',
    })
    expect(h.fake.fetch.calls.length).toBe(before)
    expect(h.fake.stats.refreshes).toBe(1)
  })

  test('the broker logged out (03:00 IST): BrokerLoggedOut with no search, the banner state, no sign-out', async () => {
    const h = setup({ routes: { 'POST /api/v1/funds': LOGGED_OUT } })
    await h.s.lock.unlock()
    expect(await h.s.broker.check()).toBe('logged_out')
    expect(useConnection.getState()).toMatchObject({ brokerSession: 'logged_out', keyState: 'ok' })
    expect(h.fake.fetch.calls.some((c) => c.url.endsWith('/search'))).toBe(false)
    expect(await h.s.broker.resolveAuth403()).toBe('broker_logged_out')
    expect(useSession.getState().status).toBe('ready')
    expect(h.secure.data.has(`oa.${PID}.device`)).toBe(true)
  })

  test('after 03:00 any read that meets the logged-out broker shows it, as with a key; funds brings it back', async () => {
    let brokerIn = true
    const h = setup({
      routes: {
        'POST /api/v1/funds': () => (brokerIn ? FUNDS_OK : LOGGED_OUT),
        'POST /api/v1/positionbook': () =>
          brokerIn ? { status: 200, body: { status: 'success', data: [] } } : LOGGED_OUT,
      },
    })
    await h.s.lock.unlock()
    await flush()
    expect(useConnection.getState().brokerSession).toBe('active')
    brokerIn = false
    await expect(h.s.http.request('positionbook', {}, FundsSchema)).rejects.toMatchObject({
      kind: 'BrokerLoggedOut',
    })
    // the broker banner's state (banner-broker, stale styling, polling paused), and no search
    expect(useConnection.getState()).toMatchObject({ brokerSession: 'logged_out', keyState: 'ok' })
    expect(h.fake.fetch.calls.some((c) => c.url.endsWith('/search'))).toBe(false)
    // nothing signs the device out for it
    expect(useSession.getState().status).toBe('ready')
    expect(useConnection.getState().signIn).toBe('ok')
    expect(h.secure.data.has(`oa.${PID}.device`)).toBe(true)
    // the broker login on the web: the funds check flips it back, over the same token
    brokerIn = true
    expect(await h.s.broker.check()).toBe('active')
    expect(useConnection.getState().brokerSession).toBe('active')
    expect(h.fake.stats.lastAuth.funds).toBe('bearer')
  })

  test('device sign-in turned off: banner-device-off with Try again; tokens kept; back on resumes', async () => {
    const h = setup({ ageS: 901 })
    await h.s.lock.unlock()
    h.fake.control.deviceAuth = 'off'
    await expect(h.s.http.request('funds', {}, FundsSchema)).rejects.toMatchObject({
      kind: 'SignInUnavailable',
      signIn: 'turned_off',
    })
    expect(useConnection.getState().signIn).toBe('turned_off')
    expect(h.s.realtime.status().state).toBe('stopped')
    const b = h.banner('banner-device-off')
    expect(b?.text).toBe(
      'Device sign-in is turned off on this server. Turn it on in OpenAlgo, or use your API key.',
    )
    expect(b?.action.label).toBe('Try again')
    expect(h.s.auth.getState().status).toBe('turned_off')
    expect(h.secure.data.has(`oa.${PID}.device`)).toBe(true)
    // requests fail fast: nothing is sent
    const before = h.fake.fetch.calls.length
    await expect(h.s.http.request('quotes', {}, FundsSchema)).rejects.toMatchObject({
      kind: 'SignInUnavailable',
    })
    expect(h.fake.fetch.calls.length).toBe(before)
    h.fake.control.deviceAuth = 'on'
    b?.action.onPress()
    await flush()
    await flush()
    expect(useConnection.getState().signIn).toBe('ok')
    expect(h.banner('banner-device-off')).toBeUndefined()
    await h.s.http.request('funds', {}, FundsSchema)
  })

  test('no longer offered: the banner says so and offers the API key', async () => {
    const h = setup({ ageS: 901 })
    await h.s.lock.unlock()
    h.fake.control.deviceAuth = 'absent'
    await h.s.http.request('funds', {}, FundsSchema).catch(() => {})
    const b = h.banner('banner-device-off')
    expect(b?.text).toBe('This server no longer offers device sign-in. Use your API key.')
    expect(b?.action.label).toBe('Use API key')
    b?.action.onPress()
    expect(h.nav.go).toHaveBeenCalledWith('/account/key')
  })

  test('a view-only device: orders refused unsent; the mode switch too', async () => {
    const h = setup({ scopes: ['read:market', 'read:account'] })
    await h.s.lock.unlock()
    expect(h.s.auth.getState().viewOnly).toBe(true)
    const before = h.fake.fetch.calls.length
    for (const id of ['placeorder', 'analyzer/toggle'] as const) {
      const e = await h.s.http.request(id, {}, FundsSchema).catch((x: unknown) => x)
      expect(e).toBeInstanceOf(ApiError)
      expect(e).toMatchObject({ kind: 'NotPermitted' })
    }
    expect(h.fake.fetch.calls.length).toBe(before)
  })
})

// Owner 2026-11-28's minute check (a broker logged in again while the app stays open) behaves on a
// device exactly as with a key (device sign-in design 15): one funds call a minute while the
// broker is logged out, over Bearer with no search, through the token's renewals, and never a
// sign-out; a sign-in status that stops traffic stops it too, and its return starts it again.
describe('owner 2026-11-28: the minute broker check on a device', () => {
  const funds = (h: ReturnType<typeof setup>) =>
    h.fake.fetch.calls.filter((c) => c.url.endsWith('/api/v1/funds'))

  test('03:00 to 8 a.m.: a funds check a minute over Bearer, through the renewals; the login brings the feed back and ends the checks', async () => {
    let brokerIn = true
    const h = setup({ routes: { 'POST /api/v1/funds': () => (brokerIn ? FUNDS_OK : LOGGED_OUT) } })
    await h.s.lock.unlock()
    await flush()
    const sock = h.ws.last()
    sock.serverOpen()
    sock.serverSend({ ...AUTH_OK, auth_method: 'device' })
    await flush()
    expect(useConnection.getState()).toMatchObject({ feed: 'live', brokerSession: 'active' })

    // 03:00 IST: the feed says the broker is gone, and funds agrees
    brokerIn = false
    sock.serverSend(wsError('BROKER_ERROR', 'No broker configuration found for user'))
    await flush()
    expect(useConnection.getState().brokerSession).toBe('logged_out')
    const n = funds(h).length
    const refreshes = h.fake.stats.refreshes
    // 20 minutes logged out: one check each minute, the 15-minute access token renewed on the way
    for (let m = 1; m <= 20; m++) {
      await jest.advanceTimersByTimeAsync(BROKER_RECHECK_MS)
      expect(funds(h)).toHaveLength(n + m)
      expect(useConnection.getState().brokerSession).toBe('logged_out')
    }
    expect(h.fake.stats.refreshes).toBeGreaterThan(refreshes)
    for (const c of funds(h).slice(n)) {
      expect(c.headers.authorization).toMatch(/^Bearer /)
      expect(c.body).toEqual({})
    }
    expect(h.fake.sentAnywhere(KEY)).toBe(false)
    expect(h.fake.fetch.calls.some((c) => c.url.endsWith('/search'))).toBe(false)
    expect(useConnection.getState()).toMatchObject({ signIn: 'ok', keyState: 'ok' })
    expect(useSession.getState().status).toBe('ready')
    expect(h.secure.data.has(`oa.${PID}.device`)).toBe(true)

    // 8 a.m.: the trader logs in to the broker on the web; the next minute's check sees it
    const sockets = h.ws.sockets.length
    brokerIn = true
    await jest.advanceTimersByTimeAsync(BROKER_RECHECK_MS)
    expect(useConnection.getState().brokerSession).toBe('active')
    expect(h.ws.sockets.length).toBeGreaterThan(sockets)
    const again = h.ws.last()
    again.serverOpen()
    expect(again.frames()[0]).toMatchObject({ action: 'authenticate' })
    expect(again.sent.join('')).not.toMatch(/api_key/)
    again.serverSend({ ...AUTH_OK, auth_method: 'device' })
    await flush()
    expect(useConnection.getState().feed).toBe('live')
    const done = funds(h).length
    await jest.advanceTimersByTimeAsync(3 * BROKER_RECHECK_MS)
    expect(funds(h)).toHaveLength(done)
  })

  test('a sign-in status stops the minute check; back on, the broker is checked and the minute check runs again', async () => {
    const h = setup({ routes: { 'POST /api/v1/funds': LOGGED_OUT } })
    await h.s.lock.unlock()
    await flush()
    expect(useConnection.getState().brokerSession).toBe('logged_out')
    const check = jest.spyOn(h.s.broker, 'check')
    await jest.advanceTimersByTimeAsync(BROKER_RECHECK_MS)
    expect(check).toHaveBeenCalledTimes(1)

    // device sign-in turned off on the server: the next minute's check learns it
    h.fake.control.deviceAuth = 'off'
    h.fake.expireAccess()
    await jest.advanceTimersByTimeAsync(BROKER_RECHECK_MS)
    expect(check).toHaveBeenCalledTimes(2)
    expect(useConnection.getState().signIn).toBe('turned_off')
    expect(h.banner('banner-device-off')).toBeDefined()
    // nothing more: no check, no request, however long
    const sent = h.fake.fetch.calls.length
    await jest.advanceTimersByTimeAsync(5 * BROKER_RECHECK_MS)
    expect(check).toHaveBeenCalledTimes(2)
    expect(h.fake.fetch.calls.length).toBe(sent)
    expect(h.secure.data.has(`oa.${PID}.device`)).toBe(true)

    // back on: Try again; the broker is checked at once, then once a minute again
    h.fake.control.deviceAuth = 'on'
    await h.s.lifecycle.retrySignIn()
    await flush()
    expect(useConnection.getState().signIn).toBe('ok')
    expect(check).toHaveBeenCalledTimes(3)
    expect(useConnection.getState().brokerSession).toBe('logged_out')
    await jest.advanceTimersByTimeAsync(BROKER_RECHECK_MS)
    expect(check).toHaveBeenCalledTimes(4)
  })
})

describe('discovery (design 4.1, 13)', () => {
  test('read on cold start when stale, cached, and not again while fresh', async () => {
    const h = setup({ device: false })
    await h.s.lifecycle.coldStart()
    const reads = () =>
      h.fake.fetch.calls.filter((c) => c.url.endsWith('/.well-known/openalgo-device'))
    expect(reads()).toHaveLength(1)
    expect(reads()[0]?.headers.authorization).toBeUndefined()
    expect(h.s.auth.getState().availability?.kind).toBe('on')
    expect(JSON.parse(h.kv.data.get(`oa.${PID}.deviceAvailability`) ?? '{}')).toMatchObject({
      at: T0,
      origin: ORIGIN,
      availability: { kind: 'on' },
    })
    // the next start within 24 h uses the reading
    const again = createServices(h.s.profile.get(), h.deps)
    made.push(again)
    await again.lifecycle.coldStart()
    expect(reads()).toHaveLength(1)
    expect(again.auth.getState().availability?.kind).toBe('on')
    jest.setSystemTime(T0 + 25 * 3_600 * S)
    const later = createServices(h.s.profile.get(), h.deps)
    made.push(later)
    await later.lifecycle.coldStart()
    expect(reads()).toHaveLength(2)
  })

  test('never reads Remote MCP discovery, and sends nothing to any MCP route', async () => {
    const h = setup()
    await h.s.lifecycle.coldStart()
    await h.s.lock.unlock()
    await h.s.http.request('funds', {}, FundsSchema)
    await h.s.auth.refreshAvailability()
    expect(h.fake.stats.mcpHits).toEqual([])
    for (const c of h.fake.fetch.calls)
      expect(c.url).not.toMatch(/\/oauth\/(?!device\/)|\/mcp|oauth-/)
  })
})

describe('AuthControl', () => {
  const signIn = (fake: ReturnType<typeof fakeDeviceAuth>): DeviceSignIn => {
    const t = fake.signIn()
    return {
      tokens: {
        accessToken: t.access_token,
        refreshToken: t.refresh_token,
        expiresInS: 900,
        scopes: ['read:market', 'read:account', 'write:orders'],
        deviceId: t.device_id,
        receivedAt: Date.now(),
      },
      endpoints: E,
      deviceName: 'Pixel 8',
    }
  }

  test('adoptDeviceSignIn stores the sign-in, deletes the API key and its marker, then restarts', async () => {
    const h = setup({ device: false })
    await h.s.lock.unlock()
    const sign = signIn(h.fake)
    await h.s.auth.adoptDeviceSignIn(sign)
    expect(h.secure.data.has(`oa.${PID}.apikey`)).toBe(false)
    expect(h.kv.data.has(`oa.${PID}.hasKey`)).toBe(false)
    expect(h.kv.data.get(`oa.${PID}.hasDevice`)).toBe('1')
    expect(JSON.parse(h.secure.data.get(`oa.${PID}.device`) ?? '{}').refresh).toBe(
      sign.tokens.refreshToken,
    )
    expect(h.s.profile.get().auth).toMatchObject({ method: 'device', deviceName: 'Pixel 8' })
    // resolved first; the group restarts on the next tick
    expect(useSession.getState().status).toBe('ready')
    await flush()
    expect(useSession.getState().status).toBe('loading')
    await tick()
    expect(useSession.getState()).toMatchObject({ status: 'ready', profileId: PID })
  })

  test('adoptApiKey stores the key, revokes the grant, deletes the tokens, then restarts', async () => {
    const h = setup()
    await h.s.lock.unlock()
    expect(await h.s.auth.adoptApiKey(KEY)).toEqual({ revoked: 'revoked' })
    expect(h.fake.grants()[0]?.revoked).toBe(true)
    expect(h.secure.data.get(`oa.${PID}.apikey`)).toBe(KEY)
    expect(h.kv.data.get(`oa.${PID}.hasKey`)).toBe('1')
    expect(h.secure.data.has(`oa.${PID}.device`)).toBe(false)
    expect(h.kv.data.has(`oa.${PID}.hasDevice`)).toBe(false)
    expect(h.s.profile.get().auth).toBeUndefined()
    await flush()
    expect(useSession.getState().status).toBe('loading')
  })

  test('adoptApiKey when OpenAlgo cannot be reached: unreachable, the switch still happens', async () => {
    const h = setup()
    await h.s.lock.unlock()
    h.fake.control.failNext.set('/oauth/device/revoke', 'throw')
    expect(await h.s.auth.adoptApiKey(KEY)).toEqual({ revoked: 'unreachable' })
    expect(h.secure.data.has(`oa.${PID}.device`)).toBe(false)
  })

  test('adoptApiKey: the profile is the API key’s before the tokens go, so a failed delete strands nothing', async () => {
    const h = setup()
    await h.s.lock.unlock()
    const del = h.secure.del.bind(h.secure)
    jest.spyOn(h.secure, 'del').mockImplementation(async (k: string) => {
      if (k === `oa.${PID}.device`) throw new Error('keystore')
      return del(k)
    })
    expect(await h.s.auth.adoptApiKey(KEY)).toEqual({ revoked: 'revoked' })
    // the next start is an API key profile with its key, whatever the token delete did
    expect(h.s.profile.get().auth).toBeUndefined()
    expect(JSON.parse(h.kv.data.get('oa.profiles.v1') ?? '{}').profiles[0].auth).toBeUndefined()
    expect(h.secure.data.get(`oa.${PID}.apikey`)).toBe(KEY)
    expect(h.kv.data.get(`oa.${PID}.hasKey`)).toBe('1')
    await flush()
    expect(useSession.getState().status).toBe('loading')
  })

  test('revokeAtServer and wipe: the device path, and the API key path', async () => {
    const h = setup()
    await h.s.lock.unlock()
    expect(await h.s.auth.revokeAtServer()).toBe('revoked')
    await h.s.auth.wipe()
    expect(h.secure.data.has(`oa.${PID}.device`)).toBe(false)
    const k = setup({ device: false })
    expect(await k.s.auth.revokeAtServer()).toBe('not_needed')
    await k.s.lock.unlock()
    await k.s.auth.wipe()
    expect(k.secure.data.has(`oa.${PID}.apikey`)).toBe(false)
    expect(k.kv.data.has(`oa.${PID}.hasKey`)).toBe(false)
  })

  test('moveTo: the same server proves itself with the access token; the refresh token stays home', async () => {
    const h = setup()
    await h.s.lock.unlock()
    expect(await h.s.auth.moveTo(ORIGIN)).toBe('ok')
    const sent = h.fake.fetch.calls.filter((c) => c.url.startsWith(ORIGIN))
    expect(sent.some((c) => c.url.endsWith('/api/v1/ping'))).toBe(true)
    expect(h.fake.sentAnywhere(h.grant.refresh_token)).toBe(false)
    expect(await setup({ device: false }).s.auth.moveTo('https://other.example.com')).toBe('ok')
  })

  test('moveTo: another server, no device sign-in there, or no reply', async () => {
    const h = setup()
    await h.s.lock.unlock()
    const other = fakeDeviceAuth({ origin: 'https://other.example.com', now: () => Date.now() })
    const route =
      (fetch: typeof globalThis.fetch) => (input: RequestInfo | URL, init?: RequestInit) =>
        String(input).startsWith('https://other.example.com')
          ? fetch(input, init)
          : h.fake.fetch(input, init)
    h.deps.fetch = route(other.fetch)
    const s2 = createServices(h.s.profile.get(), h.deps)
    made.push(s2)
    await s2.lock.unlock()
    expect(await s2.auth.moveTo('https://other.example.com')).toBe('not_this_server')
    other.control.deviceAuth = 'off'
    expect(await s2.auth.moveTo('https://other.example.com')).toBe('no_device_sign_in')
    h.deps.fetch = route((async () => Promise.reject(new TypeError('offline'))) as typeof fetch)
    const s3 = createServices(h.s.profile.get(), h.deps)
    made.push(s3)
    await s3.lock.unlock()
    expect(await s3.auth.moveTo('https://other.example.com')).toBe('unreachable')
  })

  test('testFeed uses this profile’s credential on both paths', async () => {
    const h = setup()
    await h.s.lock.unlock()
    await flush()
    const before = h.ws.sockets.length
    const r = h.s.auth.testFeed(WS_URL)
    await flush()
    const probe = h.ws.sockets[before]
    probe?.serverOpen()
    expect(probe?.frames()[0]).toEqual({
      action: 'authenticate',
      access_token: h.grant.access_token,
    })
    probe?.serverSend(AUTH_OK)
    probe?.serverSend({ type: 'pong', status: 'success' })
    await expect(r).resolves.toMatchObject({ ok: true })
  })

  test('diagnostics hold no secret', async () => {
    const h = setup()
    await h.s.lock.unlock()
    const d = h.s.auth.diagnostics()
    expect(d).toEqual({
      method: 'device',
      status: 'ok',
      scopes: ['read:market', 'read:account', 'write:orders'],
      accessValidForS: 900,
      lastRefreshAgoS: null,
      refreshFailures: 0,
    })
    const text = JSON.stringify(d)
    for (const secret of [h.grant.access_token, h.grant.refresh_token, h.grant.device_id]) {
      expect(text).not.toContain(secret)
    }
  })
})

describe('the app ends the sign-in itself: what the revoke sets off signs nothing out', () => {
  /** Unlocked, the live feed live, and a positionbook read the test answers itself. */
  async function signedIn() {
    let answerRead: (r: unknown) => void = () => {}
    const h = setup({
      routes: {
        'POST /api/v1/positionbook': () => new Promise((r) => (answerRead = r)),
      },
    })
    await h.s.lock.unlock()
    await flush()
    const sock = h.ws.last()
    sock.serverOpen()
    sock.serverSend(AUTH_OK)
    await flush()
    expect(useConnection.getState().feed).toBe('live')
    return { ...h, sock, answerRead: (r: unknown) => answerRead(r) }
  }

  /** OpenAlgo ends the grant, closes the socket 4403 and refuses the read in flight, then answers. */
  function serverEnds(h: Awaited<ReturnType<typeof signedIn>>, answer: 'now' | 'never') {
    h.revokeWith(async (send, signal) => {
      const r = await send()
      h.sock.serverClose(4403)
      h.answerRead(REVOKED_401)
      await settle()
      return answer === 'now' ? r : noAnswer(signal)
    })
  }

  const notSignedOut = (h: Awaited<ReturnType<typeof signedIn>>) => {
    expect(useSession.getState().status).toBe('ready')
    expect(h.kv.data.has(SIGNED_OUT_NOTICE_KEY)).toBe(false)
    expect(h.fake.stats.refreshes).toBe(0)
  }

  test.each([
    ['a 4403 close', false],
    ['a REST 401 on a read in flight', true],
  ])(
    'adoptApiKey: %s during the revoke; the switch goes through and restarts',
    async (_n, rest) => {
      const h = await signedIn()
      const read = rest ? h.s.http.request('positionbook', {}, FundsSchema).catch((e) => e) : null
      await flush()
      serverEnds(h, 'now')
      expect(await h.s.auth.adoptApiKey(KEY)).toEqual({ revoked: 'revoked' })
      notSignedOut(h)
      if (read) expect(await read).toMatchObject({ kind: 'SignedOut' })
      expect(h.fake.grants()[0]?.revoked).toBe(true)
      expect(h.secure.data.get(`oa.${PID}.apikey`)).toBe(KEY)
      expect(h.secure.data.has(`oa.${PID}.device`)).toBe(false)
      // the restart the switch asked for, which a sign-out would have cut short
      await flush()
      expect(useSession.getState().status).toBe('loading')
    },
  )

  test.each([
    ['a 4403 close', false],
    ['a REST 401 on a read in flight', true],
  ])('revokeAtServer: %s during the revoke; the sign-out screen goes on', async (_n, rest) => {
    const h = await signedIn()
    const read = rest ? h.s.http.request('positionbook', {}, FundsSchema).catch((e) => e) : null
    await flush()
    serverEnds(h, 'now')
    expect(await h.s.auth.revokeAtServer()).toBe('revoked')
    notSignedOut(h)
    if (read) expect(await read).toMatchObject({ kind: 'SignedOut' })
    // nothing more goes to the server before the local sign-out
    expect(h.s.realtime.status().state).toBe('stopped')
    const before = h.fake.fetch.calls.length
    await expect(h.s.api.call('funds', {}, FundsSchema)).rejects.toMatchObject({
      kind: 'SignedOut',
    })
    await jest.advanceTimersByTimeAsync(60 * S)
    expect(h.fake.fetch.calls.length).toBe(before)
    notSignedOut(h)
    await h.s.auth.wipe()
    expect(h.secure.data.has(`oa.${PID}.device`)).toBe(false)
  })

  test('a revoke the server did but answered after 5 s: unreachable, and the choice stays open', async () => {
    const h = await signedIn()
    const read = h.s.http.request('positionbook', {}, FundsSchema).catch((e) => e)
    await flush()
    serverEnds(h, 'never')
    const r = h.s.auth.revokeAtServer()
    await jest.advanceTimersByTimeAsync(5 * S)
    expect(await r).toBe('unreachable')
    expect(await read).toMatchObject({ kind: 'SignedOut' })
    // the 4403 and the 401 that came with the revoke sign nothing out under the screen's choice
    await jest.advanceTimersByTimeAsync(60 * S)
    notSignedOut(h)
    expect(h.secure.data.has(`oa.${PID}.device`)).toBe(true)
  })

  test('cancelSignOut: the user left the screen; traffic resumes, and the server is heard again', async () => {
    const h = await signedIn()
    h.revokeWith((_send, signal) => noAnswer(signal))
    const r = h.s.auth.revokeAtServer()
    await jest.advanceTimersByTimeAsync(5 * S)
    expect(await r).toBe('unreachable')
    expect(h.s.realtime.status().state).toBe('stopped')
    h.s.lifecycle.cancelSignOut()
    await flush()
    // the feed reconnects, and requests go out again over the same sign-in
    expect(h.ws.sockets).toHaveLength(2)
    await h.s.api.call('funds', {}, FundsSchema)
    expect(useSession.getState().status).toBe('ready')
    // had the revoke in fact landed, the next refresh says so and the device is signed out
    h.fake.revokeAll()
    await expect(h.s.http.request('funds', {}, FundsSchema)).rejects.toMatchObject({
      kind: 'SignedOut',
    })
    expect(useSession.getState().status).toBe('onboarding')
    expect(h.kv.data.has(SIGNED_OUT_NOTICE_KEY)).toBe(true)
  })

  test('the minute broker check while the revoke is out sends nothing; after cancelSignOut it runs again', async () => {
    const h = setup({ routes: { 'POST /api/v1/funds': LOGGED_OUT } })
    await h.s.lock.unlock()
    await flush()
    expect(useConnection.getState().brokerSession).toBe('logged_out')
    const funds = () => h.fake.fetch.calls.filter((c) => c.url.endsWith('/api/v1/funds')).length
    h.revokeWith((_send, signal) => noAnswer(signal))
    const r = h.s.auth.revokeAtServer()
    await jest.advanceTimersByTimeAsync(5 * S)
    expect(await r).toBe('unreachable')
    // the sign-out screen's choice is open: three minutes go by with nothing sent
    const before = h.fake.fetch.calls.length
    await jest.advanceTimersByTimeAsync(3 * BROKER_RECHECK_MS)
    expect(h.fake.fetch.calls.length).toBe(before)
    expect(useConnection.getState().brokerSession).toBe('logged_out')
    expect(useSession.getState().status).toBe('ready')
    // the user stays: the broker is checked again, then once a minute
    const n = funds()
    h.s.lifecycle.cancelSignOut()
    await flush()
    expect(funds()).toBe(n + 1)
    await jest.advanceTimersByTimeAsync(BROKER_RECHECK_MS)
    expect(funds()).toBe(n + 2)
    expect(useConnection.getState().brokerSession).toBe('logged_out')
  })

  test('cancelSignOut after the local sign-out, or on the API key path, does nothing', async () => {
    const h = await signedIn()
    h.revokeWith((send) => send())
    expect(await h.s.auth.revokeAtServer()).toBe('revoked')
    disposeServices(h.s)
    h.s.lifecycle.cancelSignOut()
    await flush()
    expect(h.s.scheduler.stats().halted).toBe(true)
    expect(h.ws.sockets).toHaveLength(1)
    const k = setup({ device: false })
    await k.s.lock.unlock()
    k.s.lifecycle.cancelSignOut()
    expect(k.s.scheduler.stats().halted).toBe(false)
  })
})

test('no log line holds a token after all of it', async () => {
  const h = setup({ ageS: 901 })
  await h.s.lifecycle.coldStart()
  await h.s.lock.unlock()
  await h.s.http.request('funds', {}, FundsSchema)
  h.fake.revokeAll()
  h.fake.expireAccess()
  await h.s.http.request('funds', {}, FundsSchema).catch(() => {})
  const all = getLogLines().join('\n')
  expect(all).not.toMatch(/oadr_|eyJ[\w-]+\.eyJ/)
  expect(all).not.toContain(h.grant.access_token)
})

test('banner-device-off per status: three sentences, a refused one shows the server’s', () => {
  const lifecycle = { retrySignIn: jest.fn(async () => {}) } as unknown as Services['lifecycle']
  const nav = { go: jest.fn() }
  const base = useConnection.getState()
  const of = (
    signIn: 'turned_off' | 'not_offered' | 'refused',
    signInMessage: string | null = null,
  ) =>
    shellBanners({ ...base, signIn, signInMessage }, { lifecycle }, nav).find(
      (b) => b.testID === 'banner-device-off',
    )
  expect(of('refused')?.text).toBe(
    "OpenAlgo is refusing this phone's sign-in. Try again, or sign in again.",
  )
  expect(of('refused', "Use this server's https address to sign in.")?.text).toBe(
    "Use this server's https address to sign in.",
  )
  of('refused')?.action.onPress()
  expect(lifecycle.retrySignIn).toHaveBeenCalledTimes(1)
  expect(of('turned_off')?.action.label).toBe('Try again')
  expect(of('not_offered')?.action.label).toBe('Use API key')
  expect(shellBanners({ ...base, signIn: 'ok' }, { lifecycle }, nav)).toEqual([])
})
