import { profileStorage } from '~/core/config/storage'
import type { RawResponse } from '~/core/http/client'
import { ApiError } from '~/core/http/errors'
import { memoryKV } from '../../../test/helpers/memoryKV'
import {
  createAvailabilityCache,
  discoveryProduct,
  parseDiscovery,
  readDiscovery,
} from './discovery'

const ORIGIN = 'https://demo.openalgo.in'
const LAN = 'http://192.168.1.20:5000'

/** The PRD's discovery document, at `base`. */
function doc(base: string, patch: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    device_sign_in: true,
    device_auth_version: 1,
    openalgo_version: '2.0',
    device_authorization_endpoint: `${base}/oauth/device/code`,
    token_endpoint: `${base}/oauth/device/token`,
    revocation_endpoint: `${base}/oauth/device/revoke`,
    verification_uri: `${base}/device`,
    grant_types_supported: ['urn:ietf:params:oauth:grant-type:device_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none'],
    clients_supported: ['openalgo-mobile', 'openalgo-tv'],
    scopes_supported: ['read:market', 'read:account', 'write:orders'],
    scopes_reserved: ['read:charts', 'write:charts'],
    api_bearer: true,
    websocket: {
      url: 'wss://demo.openalgo.in/ws',
      auth_field: 'access_token',
      reachable_from_network: true,
    },
    ...patch,
  }
}

const json = (body: unknown, status = 200): RawResponse => ({
  status,
  contentType: 'application/json',
  text: JSON.stringify(body),
  json: body,
})

const parse = (raw: RawResponse, origin = ORIGIN) =>
  parseDiscovery(raw, origin, { allowDevHosts: false })

describe('table 4.2', () => {
  test('on: the endpoints, the scopes in DEVICE_SCOPES order and the live-feed hint', () => {
    const a = parse(
      json(doc(ORIGIN, { scopes_supported: ['write:orders', 'read:account', 'read:market'] })),
    )
    expect(a).toEqual({
      kind: 'on',
      endpoints: {
        origin: ORIGIN,
        authorization: `${ORIGIN}/oauth/device/code`,
        token: `${ORIGIN}/oauth/device/token`,
        revocation: `${ORIGIN}/oauth/device/revoke`,
        verification: `${ORIGIN}/device`,
        scopes: ['read:market', 'read:account', 'write:orders'],
        websocket: { url: 'wss://demo.openalgo.in/ws', reachableFromNetwork: true },
      },
    })
  })

  test('off: turned_off, server_not_ready, or another reason', () => {
    const off = (reason?: string) =>
      parse(json({ device_sign_in: false, device_auth_version: 1, ...(reason ? { reason } : {}) }))
    expect(off('turned_off')).toEqual({ kind: 'off', reason: 'turned_off' })
    expect(off('server_not_ready')).toEqual({ kind: 'off', reason: 'server_not_ready' })
    expect(off('maintenance')).toEqual({ kind: 'off', reason: 'other' })
    expect(off()).toEqual({ kind: 'off', reason: 'other' })
  })

  test('absent: 404, HTML at any status, not JSON, or no boolean device_sign_in', () => {
    expect(parse(json({ error: 'not found' }, 404))).toEqual({ kind: 'absent' })
    expect(parse({ status: 404, contentType: 'text/html', text: '<html>' })).toEqual({
      kind: 'absent',
    })
    expect(parse({ status: 200, contentType: 'text/html', text: '<!doctype html>' })).toEqual({
      kind: 'absent',
    })
    expect(parse({ status: 200, contentType: 'text/plain', text: 'ok' })).toEqual({
      kind: 'absent',
    })
    expect(parse(json({ device_sign_in: 'yes' }))).toEqual({ kind: 'absent' })
    expect(parse(json([1, 2]))).toEqual({ kind: 'absent' })
  })

  test('unusable: version, api_bearer or this client missing', () => {
    const version = { kind: 'unusable', reason: 'version' }
    expect(parse(json(doc(ORIGIN, { device_auth_version: 2 })))).toEqual(version)
    expect(parse(json(doc(ORIGIN, { api_bearer: false })))).toEqual(version)
    expect(parse(json(doc(ORIGIN, { clients_supported: ['openalgo-tv'] })))).toEqual(version)
    // clients_supported is checked only when present
    const { clients_supported: _, ...noClients } = doc(ORIGIN)
    expect(parse(json(noClients)).kind).toBe('on')
  })

  test('unusable: scopes without Market data or Account', () => {
    expect(parse(json(doc(ORIGIN, { scopes_supported: ['read:market', 'write:orders'] })))).toEqual(
      {
        kind: 'unusable',
        reason: 'scopes',
      },
    )
    expect(parse(json(doc(ORIGIN, { scopes_supported: undefined })))).toEqual({
      kind: 'unusable',
      reason: 'scopes',
    })
  })

  test('unknown: a 5xx or a 429 says nothing', () => {
    const a = parse(json({ status: 'error' }, 503))
    expect(a.kind).toBe('unknown')
    expect(a.kind === 'unknown' && a.error.kind).toBe('Server')
    const b = parse({ status: 502, contentType: 'text/html', text: '<html>Bad gateway</html>' })
    expect(b.kind).toBe('unknown')
    const c = parse(json({ error: 'slow down' }, 429))
    expect(c.kind === 'unknown' && c.error.kind).toBe('RateLimited')
  })
})

describe('section 4.3: the address the phone used, and nothing that reaches MCP', () => {
  const mismatch = { kind: 'unusable', reason: 'address_mismatch' }
  const withUrl = (field: string, url: unknown, origin = ORIGIN) =>
    parse(json(doc(origin, { [field]: url })), origin)
  const FIELDS = [
    'device_authorization_endpoint',
    'token_endpoint',
    'revocation_endpoint',
    'verification_uri',
  ]

  test.each(FIELDS)('%s on another host, port or scheme is a mismatch', (field) => {
    const path = String(doc(ORIGIN)[field]).slice(ORIGIN.length)
    expect(withUrl(field, `https://evil.example.com${path}`)).toEqual(mismatch)
    expect(withUrl(field, `https://demo.openalgo.in:8443${path}`)).toEqual(mismatch)
    // a downgrade
    expect(withUrl(field, `http://demo.openalgo.in${path}`)).toEqual(mismatch)
    expect(withUrl(field, `http://192.168.1.21:5000${path}`, LAN)).toEqual(mismatch)
    expect(withUrl(field, `http://127.0.0.1:5000${path}`, LAN)).toEqual(mismatch)
  })

  test.each(FIELDS)(
    '%s with user info, a query, a fragment or another path is a mismatch',
    (field) => {
      const path = String(doc(ORIGIN)[field]).slice(ORIGIN.length)
      expect(withUrl(field, `https://user@demo.openalgo.in${path}`)).toEqual(mismatch)
      expect(withUrl(field, `${ORIGIN}${path}?x=1`)).toEqual(mismatch)
      expect(withUrl(field, `${ORIGIN}${path}#x`)).toEqual(mismatch)
      expect(withUrl(field, `${ORIGIN}${path}/`)).toEqual(mismatch)
      expect(withUrl(field, `${ORIGIN}/api${path}`)).toEqual(mismatch)
      expect(withUrl(field, undefined)).toEqual(mismatch)
      expect(withUrl(field, 42)).toEqual(mismatch)
    },
  )

  test("Remote MCP's routes are refused", () => {
    expect(withUrl('token_endpoint', `${ORIGIN}/oauth/token`)).toEqual(mismatch)
    expect(withUrl('device_authorization_endpoint', `${ORIGIN}/oauth/authorize`)).toEqual(mismatch)
    expect(withUrl('revocation_endpoint', `${ORIGIN}/oauth/revoke`)).toEqual(mismatch)
    expect(withUrl('verification_uri', `${ORIGIN}/mcp`)).toEqual(mismatch)
  })

  test('default ports and host case fold; a LAN install keeps its port', () => {
    const a = parse(
      json(
        doc('HTTPS://Demo.OpenAlgo.in:443', { token_endpoint: `${ORIGIN}:443/oauth/device/token` }),
      ),
    )
    expect(a.kind).toBe('on')
    const lan = parse(json(doc(LAN, { websocket: { url: 'ws://192.168.1.20:8765' } })), LAN)
    expect(lan.kind === 'on' && lan.endpoints.token).toBe(`${LAN}/oauth/device/token`)
  })

  test('the websocket hint goes through checkWsUrl; reachable_from_network defaults to true', () => {
    const ws = (websocket: unknown, origin = ORIGIN) => {
      const a = parse(json(doc(origin, { websocket })), origin)
      return a.kind === 'on' ? a.endpoints.websocket : null
    }
    expect(ws({ url: 'ws://demo.openalgo.in/ws' })).toEqual({
      url: null,
      reachableFromNetwork: true,
    })
    expect(ws({ url: 'ws://192.168.1.20:8765', reachable_from_network: false }, LAN)).toEqual({
      url: 'ws://192.168.1.20:8765',
      reachableFromNetwork: false,
    })
    expect(ws({ url: 'https://demo.openalgo.in/ws' })).toEqual({
      url: null,
      reachableFromNetwork: true,
    })
    expect(ws(undefined)).toEqual({ url: null, reachableFromNetwork: true })
    expect(ws({ url: 'wss://demo.openalgo.in:443/ws' })).toEqual({
      url: 'wss://demo.openalgo.in/ws',
      reachableFromNetwork: true,
    })
  })

  test('read:charts is kept once advertised; write:charts never', () => {
    const a = parse(
      json(
        doc(ORIGIN, {
          scopes_supported: ['read:market', 'read:account', 'read:charts', 'write:charts'],
        }),
      ),
    )
    expect(a.kind === 'on' && a.endpoints.scopes).toEqual([
      'read:market',
      'read:account',
      'read:charts',
    ])
  })
})

describe("chart sync's block (chart sync design 4.1)", () => {
  const block = (base: string, patch: Record<string, unknown> = {}) => ({
    version: 1,
    state_endpoint: `${base}/chart-sync/api/state`,
    module_endpoint: `${base}/chart-sync/api/modules/`,
    instrument_endpoint: `${base}/chart-sync/api/instrument`,
    ...patch,
  })
  const SCOPES = ['read:market', 'read:account', 'write:orders', 'read:charts']
  const withBlock = (chartSync: unknown, origin = ORIGIN) =>
    parse(json(doc(origin, { scopes_supported: SCOPES, chart_sync: chartSync })), origin)
  const chartSyncOf = (a: ReturnType<typeof parse>) =>
    a.kind === 'on' ? a.endpoints.chartSync : 'not on'

  test('a valid block gives the endpoints, read from the server as they are', () => {
    expect(chartSyncOf(withBlock(block(ORIGIN)))).toEqual({
      version: 1,
      state: `${ORIGIN}/chart-sync/api/state`,
      modules: `${ORIGIN}/chart-sync/api/modules/`,
      instrument: `${ORIGIN}/chart-sync/api/instrument`,
    })
    expect(chartSyncOf(withBlock(block(LAN), LAN))).toMatchObject({
      state: `${LAN}/chart-sync/api/state`,
    })
    // a later block version is still a positive integer
    expect(chartSyncOf(withBlock(block(ORIGIN, { version: 2 })))).toMatchObject({ version: 2 })
  })

  test('no block: no chartSync at all, so the endpoints read as before chart sync', () => {
    const a = parse(json(doc(ORIGIN)))
    expect(a.kind === 'on' && 'chartSync' in a.endpoints).toBe(false)
  })

  const FIELDS = ['state_endpoint', 'module_endpoint', 'instrument_endpoint']
  test.each(FIELDS)(
    '%s on another origin, path, with a query or a downgrade: chart sync off, device sign-in on',
    (field) => {
      const path = String(block(ORIGIN)[field as keyof ReturnType<typeof block>]).slice(
        ORIGIN.length,
      )
      for (const url of [
        `https://evil.example.com${path}`,
        `https://demo.openalgo.in:8443${path}`,
        `http://demo.openalgo.in${path}`,
        `${ORIGIN}${path}?x=1`,
        `${ORIGIN}${path}#x`,
        `${ORIGIN}/api${path}`,
        `${ORIGIN}/mcp`,
        `${ORIGIN}/oauth/device/token`,
        undefined,
        42,
      ]) {
        const a = withBlock(block(ORIGIN, { [field]: url }))
        expect([url, a.kind]).toEqual([url, 'on'])
        expect([url, chartSyncOf(a)]).toEqual([url, null])
      }
    },
  )

  test('a version that is not a positive integer, or a block that is not an object, is off', () => {
    for (const version of [0, -1, 1.5, '1', null, undefined]) {
      const a = withBlock(block(ORIGIN, { version }))
      expect(a.kind).toBe('on')
      expect([version, chartSyncOf(a)]).toEqual([version, null])
    }
    for (const bad of [null, 'yes', [1], true]) expect(chartSyncOf(withBlock(bad))).toBeNull()
  })

  test('the block survives the availability cache', async () => {
    const cache = createAvailabilityCache(profileStorage(memoryKV(), 'p1'))
    const on = withBlock(block(ORIGIN))
    await cache.save(ORIGIN, on, 1000)
    expect(await cache.load(ORIGIN)).toEqual({ at: 1000, availability: on })
    const refused = withBlock(block(ORIGIN, { version: 0 }))
    await cache.save(ORIGIN, refused, 1000)
    const back = await cache.load(ORIGIN)
    expect(back?.availability.kind === 'on' && back.availability.endpoints.chartSync).toBeNull()
  })
})

// Owner 2026-11-30: OpenAlgo Desktop names itself in discovery ("product": "desktop") when it gets
// device sign-in; when app-info names another product, discovery's wins (the server step).
describe("discovery's product", () => {
  test('on, off and unusable carry the product discovery names; an unknown one is web', () => {
    const on = parse(json(doc(ORIGIN, { product: 'desktop' })))
    expect(on).toMatchObject({ kind: 'on', product: 'desktop' })
    expect(discoveryProduct(on)).toBe('desktop')
    const off = parse(json({ device_sign_in: false, reason: 'turned_off', product: 'desktop' }))
    expect(off).toEqual({ kind: 'off', reason: 'turned_off', product: 'desktop' })
    const old = parse(json(doc(ORIGIN, { device_auth_version: 2, product: 'desktop' })))
    expect(old).toEqual({ kind: 'unusable', reason: 'version', product: 'desktop' })
    expect(discoveryProduct(parse(json(doc(ORIGIN, { product: 'tv' }))))).toBe('web')
  })

  test('a discovery that names none, or a reading with no document, has none', () => {
    const on = parse(json(doc(ORIGIN)))
    expect(on).not.toHaveProperty('product')
    expect(discoveryProduct(on)).toBeNull()
    expect(discoveryProduct(parse(json(doc(ORIGIN, { product: 3 }))))).toBeNull()
    expect(discoveryProduct({ kind: 'absent' })).toBeNull()
    expect(
      discoveryProduct({
        kind: 'unknown',
        error: new ApiError({ kind: 'Network', status: 0, endpoint: 'x' }),
      }),
    ).toBeNull()
  })

  test('the product survives the availability cache', async () => {
    const cache = createAvailabilityCache(profileStorage(memoryKV(), 'p1'))
    for (const a of [
      parse(json(doc(ORIGIN, { product: 'desktop' }))),
      parse(json({ device_sign_in: false, reason: 'other', product: 'desktop' })),
    ]) {
      await cache.save(ORIGIN, a, 1000)
      expect(await cache.load(ORIGIN)).toEqual({ at: 1000, availability: a })
    }
  })
})

describe('readDiscovery', () => {
  test('GETs the discovery path keyless and parses the answer', async () => {
    const getPublic = jest.fn(async (_path: string) => json(doc(ORIGIN)))
    const a = await readDiscovery({ getPublic }, ORIGIN, { allowDevHosts: false })
    expect(getPublic).toHaveBeenCalledWith('/.well-known/openalgo-device')
    expect(a.kind).toBe('on')
  })

  test('no reply or a ban is unknown, with the error', async () => {
    const e = new ApiError({ kind: 'IpBanned', status: 403, endpoint: 'x', banForm: 'text' })
    const a = await readDiscovery({ getPublic: async () => Promise.reject(e) }, ORIGIN, {
      allowDevHosts: false,
    })
    expect(a).toEqual({ kind: 'unknown', error: e })
    const b = await readDiscovery(
      { getPublic: async () => Promise.reject(new TypeError('boom')) },
      ORIGIN,
      { allowDevHosts: false },
    )
    expect(b.kind === 'unknown' && b.error.kind).toBe('Network')
  })
})

describe('the cache (oa.<pid>.deviceAvailability)', () => {
  const H = 3_600_000
  test('holds 24 h for its own origin only, and never holds an unknown reading as fresh', async () => {
    const kv = memoryKV()
    const cache = createAvailabilityCache(profileStorage(kv, 'p1'))
    const on = parse(json(doc(ORIGIN)))
    await cache.save(ORIGIN, on, 1000)
    expect(JSON.parse(kv.data.get('oa.p1.deviceAvailability') ?? '{}')).toMatchObject({
      at: 1000,
      origin: ORIGIN,
    })
    expect(await cache.load(ORIGIN)).toEqual({ at: 1000, availability: on })
    expect(await cache.load(LAN)).toBeNull()
    expect(cache.isFresh({ at: 1000, availability: on }, 1000 + 23 * H)).toBe(true)
    expect(cache.isFresh({ at: 1000, availability: on }, 1000 + 25 * H)).toBe(false)
    // a clock set back is stale
    expect(cache.isFresh({ at: 1000, availability: on }, 0)).toBe(false)

    const unknown = {
      kind: 'unknown' as const,
      error: new ApiError({ kind: 'Network', status: 0, endpoint: 'x' }),
    }
    await cache.save(ORIGIN, unknown, 2000)
    const back = await cache.load(ORIGIN)
    expect(back?.availability.kind).toBe('unknown')
    expect(back?.availability.kind === 'unknown' && back.availability.error).toBeInstanceOf(
      ApiError,
    )
    expect(back && cache.isFresh(back, 2001)).toBe(false)
  })

  test('an unreadable entry is no entry', async () => {
    const kv = memoryKV({ 'oa.p1.deviceAvailability': '{"at":"x"}' })
    expect(await createAvailabilityCache(profileStorage(kv, 'p1')).load(ORIGIN)).toBeNull()
  })
})
