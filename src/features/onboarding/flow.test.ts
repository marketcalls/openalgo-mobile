import type {
  DeviceAvailability,
  DeviceEndpoints,
  DeviceKit,
  DeviceSignIn,
} from '~/core/auth/contract'
import { createDeviceKit } from '~/core/auth/kit'
import type { Capabilities } from '~/core/capabilities/gates'
import { MIN_SERVER_VERSION } from '~/core/config/constants'
import { newProfileId, type ServerProfile } from '~/core/config/profile'
import { ApiError } from '~/core/http/errors'
import { clearLogs, getLogLines } from '~/core/log/logger'
import { bootSession, useSession } from '~/core/services/services'
import { type Route, scriptedFetch } from '../../../test/helpers/fakeFetch'
import { fakeSockets } from '../../../test/helpers/fakeSocket'
import { memoryKV } from '../../../test/helpers/memoryKV'
import { deviceFeedStep, saveOnboarding, serverRoute, serverStep } from './flow'

const ORIGIN = 'https://algo.example.com'
const LAN = 'http://192.168.1.20:5000'
const WS_URL = 'wss://algo.example.com/ws'
const UUID = '0123abcd-4567-4890-a123-456789abcdef'
const T0 = Date.UTC(2026, 10, 24, 4, 0)

const APP_INFO = (version: string): Route => ({
  status: 200,
  body: { status: 'success', version, name: 'OpenAlgo' },
})
const SWAGGER: Route = {
  status: 200,
  body: { paths: { '/multioptiongreeks/': {}, '/funds/': {}, '/sectorrotation/': {} } },
}
const HTML: Route = { status: 404, contentType: 'text/html', body: '<html>Not found</html>' }

const ENDPOINTS: DeviceEndpoints = {
  origin: ORIGIN,
  authorization: `${ORIGIN}/oauth/device/code`,
  token: `${ORIGIN}/oauth/device/token`,
  revocation: `${ORIGIN}/oauth/device/revoke`,
  verification: `${ORIGIN}/device`,
  scopes: ['read:market', 'read:account', 'write:orders'],
  websocket: { url: WS_URL, reachableFromNetwork: true },
}
// built at run time: no token-shaped literal is committed
const ACCESS = ['hdr', 'claims', 'sig'].join('.')
const REFRESH = `r-${'z'.repeat(12)}`
const SIGN_IN: DeviceSignIn = {
  tokens: {
    accessToken: ACCESS,
    refreshToken: REFRESH,
    expiresInS: 900,
    scopes: ['read:market', 'read:account', 'write:orders'],
    deviceId: 'dev-1',
    receivedAt: T0,
  },
  endpoints: ENDPOINTS,
  deviceName: 'Pixel 8',
}

const CAPS: Capabilities = {
  host: ORIGIN,
  version: '2.0.3.7',
  versionSource: 'app-info',
  endpoints: ['multioptiongreeks'],
  probed: {},
  fields: {},
  features: {},
  ws: { orderStream: null, ping: null, close1012: true, authDeadline: true },
  probedAt: T0,
}

/** Discovery as OpenAlgo 2.0.3.7 answers it at `origin` with device sign-in on (PRD). */
const discoveryOn = (origin: string, o: Record<string, unknown> = {}): Route => ({
  status: 200,
  body: {
    device_sign_in: true,
    device_auth_version: 1,
    device_authorization_endpoint: `${origin}/oauth/device/code`,
    token_endpoint: `${origin}/oauth/device/token`,
    revocation_endpoint: `${origin}/oauth/device/revoke`,
    verification_uri: `${origin}/device`,
    clients_supported: ['openalgo-mobile', 'openalgo-tv'],
    scopes_supported: ['read:market', 'read:account', 'write:orders'],
    api_bearer: true,
    websocket: { url: null, auth_field: 'access_token', reachable_from_network: true },
    ...o,
  },
})
const discoveryOff = (reason: string): Route => ({
  status: 200,
  body: { device_sign_in: false, device_auth_version: 1, reason },
})

beforeEach(() => {
  clearLogs()
  for (const m of ['debug', 'info', 'warn', 'error'] as const) {
    jest.spyOn(console, m).mockImplementation(() => {})
  }
})
afterEach(() => jest.restoreAllMocks())

/** The app's own device kit over the scripted fetch, so discovery's request is on the record. */
function realKit(fetch: typeof globalThis.fetch, kv = memoryKV(), secureKV = memoryKV()) {
  return createDeviceKit({
    fetch,
    secureKV,
    kv,
    now: () => T0,
    WebSocketImpl: fakeSockets().WebSocketImpl,
    allowDevHosts: false,
    openBrowser: async () => {},
    openURL: async () => {},
    modelName: () => 'Pixel 8',
  })
}

/** No request before a sign-in carries a credential of any kind (device-only design 8.1). */
function expectNoCredential(f: ReturnType<typeof scriptedFetch>) {
  for (const c of f.calls) {
    expect([c.url, c.headers.authorization]).toEqual([c.url, undefined])
    expect(c.url).not.toMatch(/api_?key/i)
    expect(JSON.stringify(c.body ?? {})).not.toMatch(/api_?key/i)
  }
}

const paths = (f: ReturnType<typeof scriptedFetch>) =>
  f.calls.map((c) => `${c.method} ${c.url.replace(/^https?:\/\/[^/]+/, '')}`)

describe('serverStep (device-only design 3)', () => {
  const deps = (fetch: typeof globalThis.fetch, allowDevHosts = false) => ({
    fetch,
    allowDevHosts,
    now: () => T0,
    kit: realKit(fetch),
  })
  /** A 2.0.3.7 server whose discovery answers `discovery`. */
  const at = (discovery: Route, routes: Record<string, Route> = {}) =>
    scriptedFetch({
      'GET /auth/app-info': APP_INFO('2.0.3.7'),
      'GET /api/v1/swagger.json': SWAGGER,
      'GET /.well-known/openalgo-device': discovery,
      ...routes,
    })

  test("'192.168.1.20' becomes http://192.168.1.20:5000: probed there, then asked about device sign-in", async () => {
    const fetch = at(discoveryOn(LAN))
    const r = await serverStep('192.168.1.20', deps(fetch))
    expect(r).toMatchObject({ kind: 'ok', url: LAN, device: { kind: 'on' } })
    if (r.kind !== 'ok') throw new Error('not ok')
    expect(r.caps).toMatchObject({ host: LAN, version: '2.0.3.7' })
    expect(r.caps.probedAt).toBe(T0)
    expect(fetch.calls.map((c) => c.url)).toEqual([
      `${LAN}/auth/app-info`,
      `${LAN}/api/v1/swagger.json`,
      `${LAN}/.well-known/openalgo-device`,
    ])
    expectNoCredential(fetch)
  })

  test('a URL the rule refuses sends nothing', async () => {
    const fetch = scriptedFetch({})
    expect(await serverStep('http://algo.example.com', deps(fetch))).toEqual({
      kind: 'url_error',
      reason: 'cleartext_public',
    })
    expect(await serverStep('localhost:5000', deps(fetch))).toEqual({
      kind: 'url_error',
      reason: 'dev_host_in_release',
    })
    expect(fetch.calls).toHaveLength(0)
  })

  test('localhost is allowed when dev hosts are', async () => {
    const fetch = at(discoveryOn('http://localhost:5000'))
    const r = await serverStep('localhost', { ...deps(fetch, true), kit: realKit(fetch) })
    expect(r).toMatchObject({ kind: 'ok', url: 'http://localhost:5000' })
  })

  test('owner 2026-11-29: any version with device sign-in on is ok (2.0.3.6, the candidate)', async () => {
    for (const version of ['2.0.3.6', '2.0.3.5', '2.0.2.9']) {
      const fetch = at(discoveryOn(ORIGIN), { 'GET /auth/app-info': APP_INFO(version) })
      expect(await serverStep(ORIGIN, deps(fetch))).toMatchObject({
        kind: 'ok',
        caps: { version },
        device: { kind: 'on' },
      })
      expectNoCredential(fetch)
    }
  })

  test('below the floor with discovery switched off: ok with off, for /device-off', async () => {
    const fetch = at(discoveryOff('turned_off'), { 'GET /auth/app-info': APP_INFO('2.0.3.6') })
    expect(await serverStep(ORIGIN, deps(fetch))).toMatchObject({
      kind: 'ok',
      caps: { version: '2.0.3.6' },
      device: { kind: 'off', reason: 'turned_off' },
    })
  })

  test('below the floor with no discovery: too_old with the version, after one discovery read', async () => {
    for (const version of ['1.0.0.41', '2.0.2.9', '2.0.3.5', '2.0.3.6']) {
      const fetch = at(HTML, { 'GET /auth/app-info': APP_INFO(version) })
      expect(await serverStep(ORIGIN, deps(fetch))).toEqual({ kind: 'too_old', version })
      expect(paths(fetch).filter((x) => x === 'GET /.well-known/openalgo-device')).toHaveLength(1)
      expectNoCredential(fetch)
    }
  })

  test('at the floor the probe passes', async () => {
    const fetch = at(discoveryOn(ORIGIN), { 'GET /auth/app-info': APP_INFO(MIN_SERVER_VERSION) })
    expect(await serverStep(ORIGIN, deps(fetch))).toMatchObject({
      kind: 'ok',
      caps: { version: MIN_SERVER_VERSION },
      device: { kind: 'on' },
    })
  })

  test('no app-info and no 2.0.3.0 marker: too_old with no version when there is no discovery', async () => {
    const swagger = { status: 200, body: { paths: { '/funds/': {} } } } as Route
    const fetch = at(HTML, { 'GET /auth/app-info': HTML, 'GET /api/v1/swagger.json': swagger })
    expect(await serverStep(ORIGIN, deps(fetch))).toEqual({ kind: 'too_old', version: null })
    expect(paths(fetch)).toContain('GET /.well-known/openalgo-device')
    // and the same server with device sign-in on is ok: discovery is the gate
    const on = at(discoveryOn(ORIGIN), {
      'GET /auth/app-info': HTML,
      'GET /api/v1/swagger.json': swagger,
    })
    expect(await serverStep(ORIGIN, deps(on))).toMatchObject({
      kind: 'ok',
      caps: { version: null, versionSource: 'none' },
      device: { kind: 'on' },
    })
  })

  test('on: ok with the validated endpoints', async () => {
    const fetch = at(discoveryOn(ORIGIN, { websocket: { url: WS_URL } }))
    const r = await serverStep(ORIGIN, deps(fetch))
    expect(r).toMatchObject({
      kind: 'ok',
      url: ORIGIN,
      device: { kind: 'on', endpoints: { ...ENDPOINTS, websocket: { url: WS_URL } } },
    })
    expectNoCredential(fetch)
  })

  test.each<[string, Route, DeviceAvailability]>([
    ['turned off', discoveryOff('turned_off'), { kind: 'off', reason: 'turned_off' }],
    ['not ready', discoveryOff('server_not_ready'), { kind: 'off', reason: 'server_not_ready' }],
    ['off for another reason', discoveryOff('maintenance'), { kind: 'off', reason: 'other' }],
    [
      'unusable: version',
      discoveryOn(ORIGIN, { device_auth_version: 2 }),
      { kind: 'unusable', reason: 'version' },
    ],
    [
      'unusable: address_mismatch',
      discoveryOn('https://other.example.com'),
      { kind: 'unusable', reason: 'address_mismatch' },
    ],
    [
      'unusable: scopes',
      discoveryOn(ORIGIN, { scopes_supported: ['read:market'] }),
      { kind: 'unusable', reason: 'scopes' },
    ],
  ])('%s: ok, with what discovery said', async (_, discovery, device) => {
    const fetch = at(discovery)
    const r = await serverStep(ORIGIN, deps(fetch))
    expect(r).toEqual({ kind: 'ok', url: ORIGIN, caps: expect.anything(), device })
    expectNoCredential(fetch)
  })

  test('absent at 2.0.3.7 (a proxy dropping /.well-known/): ok, with absent, for the missing variant', async () => {
    for (const discovery of [HTML, { status: 404, body: { error: 'not found' } } as Route]) {
      const fetch = at(discovery)
      const r = await serverStep(ORIGIN, deps(fetch))
      expect(r).toMatchObject({
        kind: 'ok',
        caps: { version: '2.0.3.7' },
        device: { kind: 'absent' },
      })
    }
  })

  test('absent with no version (app-info silent, the marker there): too_old with no version', async () => {
    const fetch = at(HTML, { 'GET /auth/app-info': HTML })
    expect(await serverStep(ORIGIN, deps(fetch))).toEqual({ kind: 'too_old', version: null })
    // the marker proved OpenAlgo, discovery's absence says it is older than the floor
    expect(paths(fetch)).toContain('GET /.well-known/openalgo-device')
    expectNoCredential(fetch)
  })

  test('unknown (no reply, a 5xx): ok with unknown, never a failed server step', async () => {
    for (const discovery of ['throw' as const, { status: 503, body: { error: 'busy' } } as Route]) {
      const fetch = at(discovery)
      const r = await serverStep(ORIGIN, deps(fetch))
      expect(r.kind).toBe('ok')
      if (r.kind !== 'ok') return
      expect(r.device.kind).toBe('unknown')
    }
  })

  test('a ban at discovery: unknown with the IpBanned error, whose copy the screens show', async () => {
    const fetch = at({ status: 403, body: 'Access Denied: Your IP has been banned' })
    const r = await serverStep(ORIGIN, deps(fetch))
    expect(r.kind === 'ok' && r.device.kind === 'unknown' && r.device.error.kind).toBe('IpBanned')
  })

  test('a discovery read that throws is unknown, never a failed server step', async () => {
    const fetch = at(discoveryOn(ORIGIN))
    const kit = { readDiscovery: jest.fn(async () => Promise.reject(new Error('boom'))) }
    const r = await serverStep(ORIGIN, { ...deps(fetch), kit })
    expect(r.kind).toBe('ok')
    if (r.kind !== 'ok') return
    expect(r.device.kind).toBe('unknown')
    expect(r.device.kind === 'unknown' && r.device.error).toBeInstanceOf(ApiError)
  })

  // Owner 2026-11-30: OpenAlgo Desktop answers app-info as web does, numbered 1.0.x, and has no
  // device sign-in yet. Discovery stays the gate: once Desktop offers it, it signs in as web does.
  describe('OpenAlgo Desktop', () => {
    const DESKTOP = { 'GET /auth/app-info': APP_INFO('1.0.11') }

    test('no discovery: desktop_not_yet at the address as typed, never too_old', async () => {
      for (const version of ['1.0.10', '1.0.11']) {
        const fetch = at(HTML, { 'GET /auth/app-info': APP_INFO(version) })
        const r = await serverStep('192.168.1.20:5000', deps(fetch))
        expect(r).toEqual({ kind: 'desktop_not_yet', url: LAN, version })
        expect(serverRoute(r)).toBe('/desktop-not-yet')
        expect(paths(fetch).filter((x) => x === 'GET /.well-known/openalgo-device')).toHaveLength(1)
        expectNoCredential(fetch)
      }
      // the port it listens on is kept, whatever it is
      const other = at(HTML, DESKTOP)
      expect(await serverStep('192.168.1.20:5050', deps(other))).toMatchObject({
        kind: 'desktop_not_yet',
        url: 'http://192.168.1.20:5050',
      })
    })

    test("app-info's product names it: desktop_not_yet whatever the version", async () => {
      const fetch = at(HTML, {
        'GET /auth/app-info': {
          status: 200,
          body: { status: 'success', version: '2.1.0', name: 'OpenAlgo', product: 'desktop' },
        },
      })
      expect(await serverStep(ORIGIN, deps(fetch))).toEqual({
        kind: 'desktop_not_yet',
        url: ORIGIN,
        version: '2.1.0',
      })
    })

    test('discovery on: ok, to sign in, as Desktop (its own version table)', async () => {
      const fetch = at(discoveryOn(ORIGIN), DESKTOP)
      const r = await serverStep(ORIGIN, deps(fetch))
      expect(r).toMatchObject({
        kind: 'ok',
        caps: {
          version: '1.0.11',
          product: 'desktop',
          ws: { close1012: true, authDeadline: true },
        },
        device: { kind: 'on' },
      })
      expect(serverRoute(r)).toBe('/device')
    })

    test('discovery switched off: ok with off, for /device-off', async () => {
      const fetch = at(discoveryOff('turned_off'), DESKTOP)
      const r = await serverStep(ORIGIN, deps(fetch))
      expect(r).toMatchObject({
        kind: 'ok',
        caps: { product: 'desktop' },
        device: { kind: 'off', reason: 'turned_off' },
      })
      expect(serverRoute(r)).toBe('/device-off')
    })

    test("discovery's product wins over app-info's, and the feed's floors follow it", async () => {
      const named = (product: string) => ({
        status: 200,
        body: { status: 'success', version: '1.0.11', name: 'OpenAlgo', product },
      })
      const fetch = at(discoveryOn(ORIGIN, { product: 'desktop' }), {
        'GET /auth/app-info': named('web'),
      })
      expect(await serverStep(ORIGIN, deps(fetch))).toMatchObject({
        kind: 'ok',
        caps: { product: 'desktop', ws: { close1012: true, authDeadline: true } },
        device: { kind: 'on', product: 'desktop' },
      })
      const web = at(discoveryOn(ORIGIN, { product: 'web' }), DESKTOP)
      expect(await serverStep(ORIGIN, deps(web))).toMatchObject({
        kind: 'ok',
        caps: { product: 'web', ws: { close1012: false, authDeadline: false } },
      })
    })

    test('web stays web: 2.0.3.6 with no discovery is too_old, 2.0.3.8 with it is ok as web', async () => {
      const old = at(HTML, { 'GET /auth/app-info': APP_INFO('2.0.3.6') })
      const r = await serverStep(ORIGIN, deps(old))
      expect(r).toEqual({ kind: 'too_old', version: '2.0.3.6' })
      expect(serverRoute(r)).toBe('/update')
      const on = at(discoveryOn(ORIGIN), { 'GET /auth/app-info': APP_INFO('2.0.3.8') })
      expect(await serverStep(ORIGIN, deps(on))).toMatchObject({
        kind: 'ok',
        caps: { version: '2.0.3.8', product: 'web' },
      })
    })
  })

  test('serverRoute: discovery with no answer, and every error, stay on the server step', () => {
    const unknown: DeviceAvailability = {
      kind: 'unknown',
      error: new ApiError({ kind: 'Network', status: 0, endpoint: 'x' }),
    }
    expect(serverRoute({ kind: 'ok', url: ORIGIN, caps: CAPS, device: unknown })).toBeNull()
    expect(serverRoute({ kind: 'ok', url: ORIGIN, caps: CAPS, device: { kind: 'absent' } })).toBe(
      '/device-off',
    )
    for (const r of [
      { kind: 'unreachable' },
      { kind: 'not_openalgo' },
      { kind: 'banned', form: 'text' },
      { kind: 'url_error', reason: 'empty' },
    ] as const) {
      expect(serverRoute(r)).toBeNull()
    }
  })

  test('a server that fails the probe is never asked about device sign-in', async () => {
    const kit = {
      readDiscovery: jest.fn(
        async (): Promise<DeviceAvailability> => ({ kind: 'on', endpoints: ENDPOINTS }),
      ),
    }
    const down = scriptedFetch({ 'GET /auth/app-info': 'throw' })
    expect(await serverStep(ORIGIN, { ...deps(down), kit })).toEqual({ kind: 'unreachable' })
    const banned = scriptedFetch({
      'GET /auth/app-info': { status: 403, body: 'Access Denied: Your IP has been banned' },
    })
    expect((await serverStep(ORIGIN, { ...deps(banned), kit })).kind).toBe('banned')
    const other = scriptedFetch({
      'GET /auth/app-info': HTML,
      'GET /api/v1/swagger.json': HTML,
      'POST /api/v1/sectorrotation': { status: 200, contentType: 'text/html', body: '<p>' },
      'POST /api/v1/ping': { status: 200, contentType: 'text/html', body: '<p>' },
    })
    expect(await serverStep(ORIGIN, { ...deps(other), kit })).toEqual({ kind: 'not_openalgo' })
    expect(await serverStep('http://algo.example.com', { ...deps(down), kit })).toMatchObject({
      kind: 'url_error',
    })
    expect(kit.readDiscovery).not.toHaveBeenCalled()
    for (const f of [down, banned, other]) expectNoCredential(f)
  })
})

describe('deviceFeedStep', () => {
  const kitWith = (r: Awaited<ReturnType<DeviceKit['testFeed']>>) => ({
    testFeed: jest.fn(async () => r),
  })

  test('the test sends the access token as a bearer, three tries, and is live with the broker', async () => {
    const kit = kitWith({ ok: true, broker: 'zerodha', ping: true })
    await expect(deviceFeedStep(WS_URL, ACCESS, kit)).resolves.toEqual({
      mode: 'live',
      broker: 'zerodha',
    })
    expect(kit.testFeed.mock.calls).toEqual([
      [WS_URL, { kind: 'bearer', token: ACCESS }, { attempts: 3 }],
    ])
  })

  test('a broker error is live with the broker logged out; anything else is polling', async () => {
    await expect(
      deviceFeedStep(WS_URL, ACCESS, kitWith({ ok: false, reason: 'broker_error' })),
    ).resolves.toEqual({ mode: 'live', broker: null, reason: 'broker_logged_out' })
    for (const reason of ['timeout', 'closed', 'auth_error'] as const) {
      await expect(deviceFeedStep(WS_URL, ACCESS, kitWith({ ok: false, reason }))).resolves.toEqual(
        { mode: 'polling', reason },
      )
    }
  })
})

describe('saveOnboarding (design 7.1 step 5, device sign-in design 5.5 item 5)', () => {
  const RESULT = {
    url: ORIGIN,
    caps: CAPS,
    signIn: SIGN_IN,
    broker: 'zerodha',
    wsUrl: WS_URL,
    feedMode: 'live' as const,
    httpWarningAcked: false,
  }

  /** The stores and the app's own kit over them, as the feed screen saves. */
  function stores(seed: Record<string, string> = {}) {
    const kv = memoryKV(seed)
    const secureKV = memoryKV()
    const kit = realKit(scriptedFetch({}), kv, secureKV)
    return { kv, secureKV, uuid: () => UUID, now: () => T0, kit }
  }

  const saved = (kv: ReturnType<typeof memoryKV>) =>
    JSON.parse(kv.data.get('oa.profiles.v1') ?? 'null') as {
      activeId: string
      profiles: ServerProfile[]
    }

  test("a Desktop's profile says so (Account's and Diagnostics' name for it)", async () => {
    const d = stores()
    const caps: Capabilities = { ...CAPS, version: '1.0.11', product: 'desktop' }
    const kit = { save: jest.fn(async () => {}) }
    const profile = await saveOnboarding({ ...RESULT, caps }, { ...d, kit })
    expect(profile).toMatchObject({ serverVersion: '1.0.11', serverProduct: 'desktop' })
    expect(saved(d.kv).profiles[0]).toMatchObject({ serverProduct: 'desktop' })
  })

  test('writes the profile and its caps first, then hands the sign-in to kit.save', async () => {
    const d = stores()
    const seen: { profile: unknown; caps: unknown }[] = []
    const kit = {
      save: jest.fn(async (pid: string) => {
        seen.push({
          profile: saved(d.kv).profiles.find((p) => p.id === pid),
          caps: JSON.parse(d.kv.data.get(`oa.${pid}.caps`) ?? 'null'),
        })
      }),
    }
    const profile = await saveOnboarding(RESULT, { ...d, kit })
    const id = newProfileId(UUID)
    expect(profile).toEqual({
      id,
      restOrigin: ORIGIN,
      wsUrl: WS_URL,
      feedMode: 'live',
      httpWarningAcked: false,
      serverVersion: '2.0.3.7',
      serverProduct: 'web',
      broker: 'zerodha',
      createdAt: T0,
      lastFeedRetryAt: null,
    })
    expect(kit.save.mock.calls).toEqual([[id, SIGN_IN]])
    expect(seen).toEqual([{ profile, caps: CAPS }])
    // no key and no key marker; nothing secret in the KV or the secure store from here
    expect(d.kv.data.get(`oa.${id}.hasKey`)).toBeUndefined()
    expect(d.secureKV.data.size).toBe(0)
    for (const v of d.kv.data.values()) {
      expect(v).not.toContain(ACCESS)
      expect(v).not.toContain(REFRESH)
    }
  })

  test("through the app's kit: the tokens in the secure store only, the record, the marker; boot goes to the app", async () => {
    const d = stores()
    const { id } = await saveOnboarding(RESULT, d)
    expect([...d.secureKV.data.keys()]).toEqual([`oa.${id}.device`])
    expect(d.secureKV.data.has(`oa.${id}.apikey`)).toBe(false)
    expect(d.kv.data.get(`oa.${id}.hasDevice`)).toBe('1')
    expect(saved(d.kv).profiles[0]?.auth).toMatchObject({
      deviceName: 'Pixel 8',
      deviceId: 'dev-1',
    })
    for (const v of d.kv.data.values()) {
      expect(v).not.toContain(ACCESS)
      expect(v).not.toContain(REFRESH)
    }
    useSession.setState({ status: 'loading', profileId: null })
    await bootSession(d)
    expect(useSession.getState()).toMatchObject({ status: 'ready', profileId: id })
    expect(getLogLines().join('\n')).not.toContain(ACCESS)
  })

  test('stores the probed caps, so the first cold start needs no re-probe', async () => {
    const d = stores()
    const { id } = await saveOnboarding(RESULT, d)
    expect(JSON.parse(d.kv.data.get(`oa.${id}.caps`) ?? 'null')).toEqual(CAPS)
  })

  test('reuses the existing profile id, and keeps its creation time and http ack', async () => {
    const old: ServerProfile = {
      id: 'pexisting0001',
      restOrigin: 'https://old.trycloudflare.com',
      wsUrl: null,
      feedMode: 'polling',
      httpWarningAcked: true,
      serverVersion: '2.0.3.7',
      broker: 'angel',
      createdAt: 1000,
      lastFeedRetryAt: 2000,
    }
    const d = stores({
      'oa.profiles.v1': JSON.stringify({ activeId: old.id, profiles: [old] }),
      'oa.pexisting0001.watchlists': '[]',
    })
    const profile = await saveOnboarding(RESULT, d)
    expect(profile).toMatchObject({
      id: old.id,
      restOrigin: ORIGIN,
      createdAt: 1000,
      httpWarningAcked: true,
      feedMode: 'live',
      lastFeedRetryAt: null,
    })
    expect(saved(d.kv).profiles).toEqual([{ ...profile, auth: expect.anything() }])
    expect(d.secureKV.data.has('oa.pexisting0001.device')).toBe(true)
    expect(d.kv.data.get('oa.pexisting0001.watchlists')).toBe('[]')
  })

  test('a polling save records the live-feed try, so the next waits 10 minutes (ruling 7)', async () => {
    const d = stores()
    const profile = await saveOnboarding({ ...RESULT, feedMode: 'polling' }, d)
    expect(profile).toMatchObject({ feedMode: 'polling', lastFeedRetryAt: T0, wsUrl: WS_URL })
  })

  test('a broker-logged-out feed saves live, with no live-feed retry recorded', async () => {
    const feed = await deviceFeedStep(WS_URL, ACCESS, {
      testFeed: async () => ({ ok: false, reason: 'broker_error' }),
    })
    const d = stores()
    const profile = await saveOnboarding({ ...RESULT, broker: null, feedMode: feed.mode }, d)
    expect(profile).toMatchObject({ feedMode: 'live', lastFeedRetryAt: null, wsUrl: WS_URL })
  })

  test('a sign-in another origin issued is refused before anything is written', async () => {
    const d = stores()
    const kit = { save: jest.fn(async () => {}) }
    const other = 'http://192.168.1.20:5000'
    await expect(saveOnboarding({ ...RESULT, url: other }, { ...d, kit })).rejects.toThrow(
      'the sign-in is for another server',
    )
    expect(kit.save).not.toHaveBeenCalled()
    expect(d.kv.data.size).toBe(0)
    expect(d.secureKV.data.size).toBe(0)
  })

  test('a failed kit.save rejects, so the screen says the save failed', async () => {
    const d = stores()
    const kit = { save: jest.fn(async () => Promise.reject(new Error('keystore'))) }
    await expect(saveOnboarding(RESULT, { ...d, kit })).rejects.toThrow('keystore')
  })
})
