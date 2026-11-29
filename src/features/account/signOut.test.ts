// Sign-out deletes chart sync's local copy, its module cache and its record (chart sync design
// 7.4), on top of what it always did; its copy of the chart from before sync goes with the content.
import type { DeviceScope } from '~/core/auth/contract'
import type { Capabilities } from '~/core/capabilities/gates'
import { testFiles } from '~/core/chartsync/testFiles'
import type { ServerProfile } from '~/core/config/profile'
import type { XhrLike } from '~/core/http/conditional'
import { useConnection } from '~/core/services/connection'
import {
  type AppDeps,
  createServices,
  disposeServices,
  type Services,
  useSession,
} from '~/core/services/services'
import type { DomStorageMsg } from '~/dom/bridge/protocol'
import { createMemoryMasterDb } from '~/market/master/memoryDb'
import { createTrading } from '~/market/trading'
import fixture from '../../../test/fixtures/chartSync/state-reply.json'
import { scriptedFetch } from '../../../test/helpers/fakeFetch'
import { fakeSockets } from '../../../test/helpers/fakeSocket'
import { memoryKV } from '../../../test/helpers/memoryKV'
import { signedIn } from '../../../test/helpers/signedIn'
import { signOut } from './signOut'

const ORIGIN = 'https://algo.example.com'
const PID = 'p0123456789ab'
const T0 = Date.UTC(2026, 10, 29, 4, 0)
const ALL: DeviceScope[] = ['read:market', 'read:account', 'write:orders', 'read:charts']
const CS = {
  version: 1,
  state: `${ORIGIN}/chart-sync/api/state`,
  modules: `${ORIGIN}/chart-sync/api/modules/`,
  instrument: `${ORIGIN}/chart-sync/api/instrument`,
}
const CAPS: Capabilities = {
  host: ORIGIN,
  version: '2.0.3.7',
  versionSource: 'app-info',
  endpoints: ['funds'],
  probed: {},
  fields: {},
  features: {},
  ws: { orderStream: null, ping: null, close1012: true, authDeadline: true },
  probedAt: T0,
}

/** The state read answers the fixture; everything else is a 404. */
const xhr = (): XhrLike => {
  const x = {
    url: '',
    readyState: 0,
    status: 0,
    responseText: '',
    responseType: '' as const,
    withCredentials: false,
    timeout: 0,
    onreadystatechange: null,
    onprogress: null,
    onload: null as (() => void) | null,
    onerror: null,
    ontimeout: null,
    onabort: null,
    open(_m: string, url: string) {
      x.url = url
    },
    setRequestHeader() {},
    getResponseHeader: (k: string) => (k === 'etag' ? '"cs1-1"' : 'application/json'),
    abort() {},
    send() {
      const state = x.url.startsWith(CS.state)
      x.status = state ? 200 : 404
      x.responseText = state ? JSON.stringify({ status: 'success', data: fixture.data }) : ''
      void Promise.resolve().then(() => x.onload?.())
    },
  }
  return x
}

let made: Services | null = null
afterEach(() => {
  if (made) disposeServices(made)
  made = null
  jest.useRealTimers()
})

test.each([
  ['keeps the content: the copy from before sync stays with it', false],
  ['deletes the content: the copy from before sync goes too', true],
])(
  'sign-out deletes chart sync files under both roots and its record; one that %s',
  async (_name, deleteUserContent) => {
    jest.useFakeTimers({ now: T0 })
    useConnection.getState().reset()
    // a phone signed in with Charts (device-only design 9.1), whose discovery carried chart sync
    const seed = signedIn(
      {
        id: PID,
        restOrigin: ORIGIN,
        wsUrl: null,
        feedMode: 'polling',
        httpWarningAcked: true,
        serverVersion: '2.0.3.7',
        broker: 'zerodha',
        createdAt: T0,
        lastFeedRetryAt: null,
      },
      { scopes: ALL, receivedAt: T0 },
    )
    const signIn = seed.profile.auth
    if (!signIn) throw new Error('signedIn gives a sign-in record')
    const profile: ServerProfile = {
      ...seed.profile,
      auth: { ...signIn, endpoints: { ...signIn.endpoints, chartSync: CS } },
    }
    const kv = memoryKV({
      ...seed.kv,
      'oa.profiles.v1': JSON.stringify({ activeId: PID, profiles: [profile] }),
      [`oa.${PID}.caps`]: JSON.stringify(CAPS),
    })
    const secureKV = memoryKV(seed.secure)
    const fetch = scriptedFetch({
      'GET /auth/app-info': { status: 200, body: { status: 'success', version: '2.0.3.7' } },
      'POST /api/v1/funds': { status: 200, body: { status: 'success', data: {} } },
    })
    const files = testFiles()
    const deps: AppDeps = {
      fetch,
      WebSocketImpl: fakeSockets().WebSocketImpl,
      secureKV,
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
      chartSync: { files, xhr, os: 'android' },
    }
    const s = createServices(profile, deps)
    made = s
    // the phone's own chart before the first apply, which copies it to before-sync.json
    await s.chartSync.storageHandler(0)({
      v: 1,
      kind: 'storage',
      op: 'set',
      key: 'oac-widget:chart:drawings:NSE:TCS',
      value: '{"version":2,"drawings":[]}',
    } as DomStorageMsg)
    s.chartSync.open('cold')
    await s.lock.unlock()
    await s.chartSync.idle()
    expect(s.chartSync.getState().epoch).toBe(1)
    expect(files.data.has(`document/chart-sync/${PID}/before-sync.json`)).toBe(true)
    // another profile's files are its own
    await files.write('document', 'chart-sync/pother/state.json', '{}')
    expect([...files.data.keys()].some((k) => k.startsWith(`document/chart-sync/${PID}/`))).toBe(
      true,
    )
    expect(kv.data.has(`oa.${PID}.chartSync`)).toBe(true)

    const trading = createTrading(s, {
      now: () => T0,
      masterDb: Promise.resolve(createMemoryMasterDb()),
    })
    // the container's own sign-in ends with them (no control passed)
    await signOut(s, trading, { deleteUserContent })
    made = null
    expect([...files.data.keys()].sort()).toEqual(
      deleteUserContent
        ? ['document/chart-sync/pother/state.json']
        : [`document/chart-sync/${PID}/before-sync.json`, 'document/chart-sync/pother/state.json'],
    )
    expect(kv.data.has(`oa.${PID}.chartSync`)).toBe(false)
    expect(secureKV.data.has(`oa.${PID}.device`)).toBe(false)
    expect(kv.data.has(`oa.${PID}.hasDevice`)).toBe(false)
    expect(useSession.getState().status).toBe('onboarding')
  },
)
