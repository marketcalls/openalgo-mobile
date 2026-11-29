import { createProfileRepo, type ServerProfile } from '~/core/config/profile'
import type { KV } from '~/core/config/storage'
import { keepExpectedLogs } from '../../../test/helpers/consoleLogs'
import { fakeDeviceAuth } from '../../../test/helpers/fakeDeviceAuth'
import { fakeSockets } from '../../../test/helpers/fakeSocket'
import { memoryKV } from '../../../test/helpers/memoryKV'
import type { DeviceEndpoints, DeviceSignIn } from './contract'
import { deviceNameFrom } from './deviceName'
import { createDeviceKit, type DeviceKitDeps } from './kit'
import { SIGNED_OUT_NOTICE_KEY } from './notice'

const ORIGIN = 'http://192.168.1.20:5000'
const PID = 'p0123456789ab'
const E: DeviceEndpoints = {
  origin: ORIGIN,
  authorization: `${ORIGIN}/oauth/device/code`,
  token: `${ORIGIN}/oauth/device/token`,
  revocation: `${ORIGIN}/oauth/device/revoke`,
  verification: `${ORIGIN}/device`,
  scopes: ['read:market', 'read:account', 'write:orders'],
  websocket: { url: 'ws://192.168.1.20:8765', reachableFromNetwork: true },
}
const PROFILE: ServerProfile = {
  id: PID,
  restOrigin: ORIGIN,
  wsUrl: 'ws://192.168.1.20:8765',
  feedMode: 'live',
  httpWarningAcked: true,
  serverVersion: '2.0.3.7',
  broker: null,
  createdAt: 1,
  lastFeedRetryAt: null,
}

beforeEach(() => keepExpectedLogs({ info: /\[(http|device)\]/, warn: /\[auth\]/ }))
afterEach(() => jest.restoreAllMocks())

function setup(o: Partial<DeviceKitDeps> & { routes?: Record<string, unknown> } = {}) {
  const fake = fakeDeviceAuth({
    origin: ORIGIN,
    routes: {
      'POST /api/v1/funds': {
        status: 200,
        body: { status: 'success', data: { availablecash: '1' } },
      },
      'POST /api/v1/ping': {
        status: 200,
        body: { status: 'success', data: { broker: 'zerodha', message: 'pong' } },
      },
      ...(o.routes as object),
    },
  })
  const kv = memoryKV()
  const secure = memoryKV()
  const ops: string[] = []
  const tracked = (name: string, store: KV): KV => ({
    ...store,
    get: store.get,
    keys: store.keys,
    set: async (k, v) => {
      ops.push(`${name}.set ${k}`)
      await store.set(k, v)
    },
    del: store.del,
  })
  const deps: DeviceKitDeps = {
    fetch: fake.fetch,
    secureKV: tracked('secure', secure),
    kv: tracked('kv', kv),
    now: () => 5_000,
    WebSocketImpl: fakeSockets().WebSocketImpl,
    allowDevHosts: false,
    openBrowser: jest.fn(async () => {}),
    openURL: jest.fn(async () => {}),
    modelName: () => 'Pixel 8',
    ...o,
  }
  return { kit: createDeviceKit(deps), fake, kv, secure, deps, ops }
}

test("deviceName: the model in ASCII letters, digits, space and -_.()', at most 40, else OpenAlgo Mobile", () => {
  expect(deviceNameFrom('Pixel 8')).toBe('Pixel 8')
  expect(deviceNameFrom("iPhone 15 Pro (Ann's)")).toBe("iPhone 15 Pro (Ann's)")
  expect(deviceNameFrom('Galaxy S24 Ultra™ 5G')).toBe('Galaxy S24 Ultra 5G')
  expect(deviceNameFrom('小米 14')).toBe('14')
  expect(deviceNameFrom('小米')).toBe('OpenAlgo Mobile')
  expect(deviceNameFrom(null)).toBe('OpenAlgo Mobile')
  expect(deviceNameFrom('<script>')).toBe('script')
  expect(deviceNameFrom('x'.repeat(60))).toHaveLength(40)
  expect(setup({ modelName: () => null }).kit.deviceName()).toBe('OpenAlgo Mobile')
})

test('openApproval opens a browser tab, never a WebView; the system browser is the fallback', async () => {
  const a = setup()
  await a.kit.openApproval(`${ORIGIN}/device?user_code=BDKF-QRTW`)
  expect(a.deps.openBrowser).toHaveBeenCalledWith(`${ORIGIN}/device?user_code=BDKF-QRTW`)
  expect(a.deps.openURL).not.toHaveBeenCalled()
  const b = setup({ openBrowser: jest.fn(async () => Promise.reject(new Error('no tab'))) })
  jest.spyOn(console, 'warn').mockImplementation(() => {})
  await b.kit.openApproval(`${ORIGIN}/device?user_code=BDKF-QRTW`)
  expect(b.deps.openURL).toHaveBeenCalledWith(`${ORIGIN}/device?user_code=BDKF-QRTW`)
  jest.restoreAllMocks()
})

test('readDiscovery, start, poll: the flow end to end against the device endpoints', async () => {
  const h = setup()
  const a = await h.kit.readDiscovery(ORIGIN)
  expect(a.kind).toBe('on')
  const e = a.kind === 'on' ? a.endpoints : E
  const started = await h.kit.start(e, { deviceName: 'Pixel 8', scopes: e.scopes })
  expect(started.kind).toBe('ok')
  const code = started.kind === 'ok' ? started.authorization.deviceCode : ''
  expect(await h.kit.poll(e, code)).toEqual({ kind: 'pending' })
  h.fake.approve(['read:market', 'read:account'])
  const r = await h.kit.poll(e, code)
  expect(r.kind === 'approved' && r.tokens.scopes).toEqual(['read:market', 'read:account'])
  expect(h.fake.stats.mcpHits).toEqual([])
})

test('check: funds then ping with the new token, and no key anywhere', async () => {
  const h = setup()
  const t = h.fake.signIn()
  const tokens = {
    accessToken: t.access_token,
    refreshToken: t.refresh_token,
    expiresInS: 900,
    scopes: ['read:market', 'read:account'] as const,
    deviceId: t.device_id,
    receivedAt: 5_000,
  }
  expect(await h.kit.check(ORIGIN, { ...tokens, scopes: [...tokens.scopes] })).toEqual({
    kind: 'ok',
    brokerSession: 'active',
    broker: 'zerodha',
  })
  const urls = h.fake.fetch.calls.map((c) => c.url)
  expect(urls).toEqual([`${ORIGIN}/api/v1/funds`, `${ORIGIN}/api/v1/ping`])
  for (const c of h.fake.fetch.calls) {
    expect(c.headers.authorization).toBe(`Bearer ${t.access_token}`)
    expect(c.body).toEqual({})
  }
  expect(h.fake.stats.lastAuth).toEqual({ funds: 'bearer', ping: 'bearer' })

  // readDiscovery sends no credential at all
  const d = setup()
  await d.kit.readDiscovery(ORIGIN)
  for (const c of d.fake.fetch.calls) expect(c.headers.authorization).toBeUndefined()

  const out = setup({
    routes: {
      'POST /api/v1/funds': {
        status: 403,
        body: { status: 'error', message: 'Invalid openalgo apikey' },
      },
    },
  })
  const t2 = out.fake.signIn()
  const r = await out.kit.check(ORIGIN, {
    ...tokens,
    scopes: [...tokens.scopes],
    accessToken: t2.access_token,
  })
  expect(r).toMatchObject({ kind: 'ok', brokerSession: 'logged_out' })
})

test('save: the tokens, the profile’s sign-in record, then the marker last', async () => {
  const h = setup()
  await createProfileRepo(h.deps.kv).save(PROFILE)
  h.ops.length = 0
  const t = h.fake.signIn()
  const s: DeviceSignIn = {
    tokens: {
      accessToken: t.access_token,
      refreshToken: t.refresh_token,
      expiresInS: 900,
      scopes: ['read:market', 'read:account', 'write:orders'],
      deviceId: t.device_id,
      receivedAt: 5_000,
    },
    endpoints: E,
    deviceName: 'Pixel 8',
  }
  await h.kit.save(PID, s)
  expect(h.ops).toEqual([
    `secure.set oa.${PID}.device`,
    'kv.set oa.profiles.v1',
    `kv.set oa.${PID}.hasDevice`,
  ])
  expect((await createProfileRepo(h.kv).load())?.auth).toEqual({
    method: 'device',
    deviceName: 'Pixel 8',
    deviceId: t.device_id,
    scopes: ['read:market', 'read:account', 'write:orders'],
    endpoints: E,
    signedInAt: 5_000,
  })
  // the profile record holds no secret
  expect(h.kv.data.get('oa.profiles.v1')).not.toContain(t.refresh_token)
  expect(h.kv.data.get('oa.profiles.v1')).not.toContain(t.access_token)
  // no profile saved for that id: nothing is marked
  const other = setup()
  await expect(other.kit.save(PID, s)).rejects.toThrow()
  expect(other.kv.data.has(`oa.${PID}.hasDevice`)).toBe(false)
})

test('the signed-out notice: read, then cleared', async () => {
  const h = setup()
  expect(await h.kit.takeSignedOutNotice()).toBeNull()
  await h.kv.set(
    SIGNED_OUT_NOTICE_KEY,
    JSON.stringify({ reason: 'revoked', deviceName: 'Pixel 8', at: 9 }),
  )
  expect(await h.kit.takeSignedOutNotice()).toEqual({
    reason: 'revoked',
    deviceName: 'Pixel 8',
    at: 9,
  })
  await h.kit.clearSignedOutNotice()
  expect(await h.kit.takeSignedOutNotice()).toBeNull()
})

test('revoke is best effort and never throws', async () => {
  const h = setup()
  const t = h.fake.signIn()
  await h.kit.revoke(E, t.refresh_token)
  expect(h.fake.grants()[0]?.revoked).toBe(true)
  h.fake.control.failNext.set('/oauth/device/revoke', 'throw')
  jest.spyOn(console, 'warn').mockImplementation(() => {})
  jest.spyOn(console, 'info').mockImplementation(() => {})
  await expect(h.kit.revoke(E, t.refresh_token)).resolves.toBeUndefined()
  jest.restoreAllMocks()
})
