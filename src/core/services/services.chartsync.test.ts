// Chart sync in the services container (chart sync design 4.3, 4.4): the cold start is an open
// whose fetch waits for the unlock, the AppState changes decide quick and long returns on the
// lock's monotonic clock, API key profiles and servers without chart sync send nothing, and
// dispose stops it.
import type { DeviceEndpoints, DeviceScope } from '~/core/auth/contract'
import type { Capabilities } from '~/core/capabilities/gates'
import { LONG_BACKGROUND_MS } from '~/core/chartsync/contract'
import { testFiles } from '~/core/chartsync/testFiles'
import type { ServerProfile } from '~/core/config/profile'
import type { XhrLike } from '~/core/http/conditional'
import { useConnection } from '~/core/services/connection'
import { WIDGET_KEYS } from '../../../test/fixtures/chartKeys'
import fixture from '../../../test/fixtures/chartSync/state-reply.json'
import { fakeDeviceAuth } from '../../../test/helpers/fakeDeviceAuth'
import { fakeSockets } from '../../../test/helpers/fakeSocket'
import { memoryKV } from '../../../test/helpers/memoryKV'
import { type AppDeps, createServices, disposeServices, type Services } from './services'

const ORIGIN = 'https://algo.example.com'
const PID = 'p0123456789ab'
const KEY = 'ab'.repeat(32)
const T0 = Date.UTC(2026, 10, 29, 4, 0)
const S = 1000
const CS = {
  version: 1,
  state: `${ORIGIN}/chart-sync/api/state`,
  modules: `${ORIGIN}/chart-sync/api/modules/`,
  instrument: `${ORIGIN}/chart-sync/api/instrument`,
}
const ALL: DeviceScope[] = ['read:market', 'read:account', 'write:orders', 'read:charts']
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
const ETAG = '"cs1-00000000000000000000000000000042"'

/** The chart sync routes behind XMLHttpRequest: the fixture, 304 on its ETag, modules by hash. */
function chartSyncServer() {
  const requests: { url: string; headers: Record<string, string> }[] = []
  const xhr = (): XhrLike => {
    const headers: Record<string, string> = {}
    const res: Record<string, string> = { 'content-type': 'application/json', etag: ETAG }
    const x: XhrLike & { url: string } = {
      url: '',
      readyState: 0,
      status: 0,
      responseText: '',
      responseType: '',
      withCredentials: true,
      timeout: 0,
      onreadystatechange: null,
      onprogress: null,
      onload: null,
      onerror: null,
      ontimeout: null,
      onabort: null,
      open(_m, url) {
        x.url = url
      },
      setRequestHeader(k, v) {
        headers[k] = v
      },
      getResponseHeader: (k) => res[k.toLowerCase()] ?? null,
      abort() {},
      send() {
        requests.push({ url: x.url, headers: { ...headers } })
        const state = x.url.startsWith(`${CS.state}?`)
        const notModified = state && headers['If-None-Match'] === ETAG
        void Promise.resolve().then(() => {
          ;(x as { status: number }).status = notModified ? 304 : state ? 200 : 404
          ;(x as { responseText: string }).responseText =
            state && !notModified ? JSON.stringify({ status: 'success', data: fixture.data }) : ''
          x.onload?.()
        })
      },
    }
    return x
  }
  return {
    xhr: jest.fn(xhr),
    requests,
    stateReads: () => requests.filter((r) => r.url.startsWith(CS.state)).length,
  }
}

const made: Services[] = []

function setup(o: { device?: boolean; chartSync?: boolean } = {}) {
  const device = o.device ?? true
  const fake = fakeDeviceAuth({
    origin: ORIGIN,
    apiKey: KEY,
    now: () => Date.now(),
    routes: {
      'GET /auth/app-info': { status: 200, body: { status: 'success', version: '2.0.3.7' } },
      'POST /api/v1/funds': {
        status: 200,
        body: { status: 'success', data: { availablecash: '320.66' } },
      },
      'POST /api/v1/ping': {
        status: 200,
        body: { status: 'success', data: { broker: 'zerodha', message: 'pong' } },
      },
    },
  })
  const grant = fake.signIn(ALL)
  const E: DeviceEndpoints = {
    origin: ORIGIN,
    authorization: `${ORIGIN}/oauth/device/code`,
    token: `${ORIGIN}/oauth/device/token`,
    revocation: `${ORIGIN}/oauth/device/revoke`,
    verification: `${ORIGIN}/device`,
    scopes: ALL,
    websocket: { url: null, reachableFromNetwork: true },
    ...(o.chartSync === false ? {} : { chartSync: CS }),
  }
  const profile: ServerProfile = {
    id: PID,
    restOrigin: ORIGIN,
    wsUrl: null,
    feedMode: 'polling',
    httpWarningAcked: true,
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
            scopes: ALL,
            endpoints: E,
            signedInAt: T0,
          },
        }
      : {}),
  }
  const kv = memoryKV({
    'oa.profiles.v1': JSON.stringify({ activeId: PID, profiles: [profile] }),
    [`oa.${PID}.caps`]: JSON.stringify(CAPS),
    // a fresh discovery reading, so the cold start reads none
    [`oa.${PID}.deviceAvailability`]: JSON.stringify({
      at: T0,
      origin: ORIGIN,
      availability: { kind: 'on', endpoints: E },
    }),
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
            accessReceivedAt: Date.now(),
          }),
        }
      : { [`oa.${PID}.apikey`]: KEY },
  )
  const server = chartSyncServer()
  const files = testFiles()
  let mono = 0
  const deps: AppDeps = {
    fetch: fake.fetch as typeof fetch,
    WebSocketImpl: fakeSockets().WebSocketImpl,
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
      monotonicNow: () => mono,
    },
    chartSync: { files, xhr: server.xhr, os: 'android' },
  }
  const s = createServices(profile, deps)
  made.push(s)
  return {
    s,
    kv,
    files,
    server,
    grant,
    async away(ms: number) {
      await s.lifecycle.appState('background')
      mono += ms
      jest.setSystemTime(Date.now() + ms)
      await s.lifecycle.appState('active')
      await s.chartSync.idle()
    },
  }
}

const flush = () => jest.advanceTimersByTimeAsync(0)

beforeEach(() => {
  jest.useFakeTimers({ now: T0 })
  useConnection.getState().reset()
})
afterEach(() => {
  for (const s of made.splice(0)) disposeServices(s)
  jest.useRealTimers()
})

test('the cold start is an open: it fetches with the token after the unlock, then applies', async () => {
  const t = setup()
  await t.s.lifecycle.coldStart()
  await flush()
  expect(t.server.xhr).not.toHaveBeenCalled()
  expect(t.s.chartSync.getState().epoch).toBe(0)
  await t.s.lock.unlock()
  await t.s.chartSync.idle()
  expect(t.server.stateReads()).toBe(1)
  expect(t.server.requests[0]?.headers.Authorization).toBe(`Bearer ${t.grant.access_token}`)
  expect(t.s.chartSync.getState()).toMatchObject({
    status: { kind: 'synced', asOf: null },
    epoch: 1,
  })
  expect(t.kv.data.has(`oa.${PID}.chartPrefs:${WIDGET_KEYS.state}`)).toBe(true)
})

test('back after 119 s: a conditional read and no apply; after 120 s: applied', async () => {
  const t = setup()
  await t.s.lifecycle.coldStart()
  await t.s.lock.unlock()
  await t.s.chartSync.idle()
  await t.away(LONG_BACKGROUND_MS - S)
  expect(t.server.stateReads()).toBe(2)
  const reads = t.server.requests.filter((r) => r.url.startsWith(CS.state))
  expect(reads.at(-1)?.headers['If-None-Match']).toBe(ETAG)
  expect(t.s.chartSync.getState().epoch).toBe(1)
  await t.away(LONG_BACKGROUND_MS)
  expect(t.server.stateReads()).toBe(3)
  expect(t.s.chartSync.getState().epoch).toBe(2)
})

test('an API key profile sends nothing and keeps no file', async () => {
  const t = setup({ device: false })
  await t.s.lifecycle.coldStart()
  await t.s.lock.unlock()
  await t.s.chartSync.idle()
  await t.away(LONG_BACKGROUND_MS)
  expect(t.server.xhr).not.toHaveBeenCalled()
  expect([...t.files.data.keys()]).toEqual([])
  expect(t.s.chartSync.getState()).toMatchObject({ status: { kind: 'offer' }, epoch: 0 })
})

test('a server without chart sync sends nothing', async () => {
  const t = setup({ chartSync: false })
  await t.s.lifecycle.coldStart()
  await t.s.lock.unlock()
  await t.s.chartSync.idle()
  await t.away(LONG_BACKGROUND_MS)
  expect(t.server.xhr).not.toHaveBeenCalled()
  expect(t.s.chartSync.getState()).toMatchObject({ status: { kind: 'off' }, epoch: 0 })
})

test('nothing goes out while banned; it starts once the ban lifts', async () => {
  const t = setup()
  useConnection.getState().set({ banned: 'text' })
  await t.s.lifecycle.coldStart()
  await t.s.lock.unlock()
  await flush()
  expect(t.server.xhr).not.toHaveBeenCalled()
  useConnection.getState().set({ banned: null })
  await t.s.chartSync.idle()
  expect(t.server.stateReads()).toBe(1)
})

test('dispose stops it: an open waiting for the unlock never sends', async () => {
  const t = setup()
  await t.s.lifecycle.coldStart()
  const s = made.pop() as Services
  disposeServices(s)
  await s.lock.unlock().catch(() => {})
  await s.chartSync.idle()
  expect(t.server.xhr).not.toHaveBeenCalled()
})

test('Services.chartSync is the contract every chart screen reads', () => {
  const t = setup()
  const c = t.s.chartSync
  for (const m of [
    'getState',
    'subscribe',
    'prepareChart',
    'chartMounted',
    'storageHandler',
    'readModule',
    'instrumentFacts',
    'dismissOffer',
    'beforeSync',
  ] as const) {
    expect(typeof c[m]).toBe('function')
  }
})
