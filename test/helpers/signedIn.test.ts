// The shared device-profile seed (device-only design 9.1) boots, unlocks and signs every request
// with its access token, on the services container as it is.
import { FundsSchema } from '~/core/http/schemas'
import {
  type AppDeps,
  bootSession,
  createServices,
  disposeServices,
  type Services,
  useSession,
} from '~/core/services/services'
import { scriptedFetch } from './fakeFetch'
import { fakeSockets } from './fakeSocket'
import { memoryKV } from './memoryKV'
import { bearerOf, signedIn } from './signedIn'

const ORIGIN = 'https://algo.example.com'
const PID = 'p0123456789ab'
const made: Services[] = []

beforeEach(() => {
  for (const m of ['debug', 'info', 'warn', 'error'] as const) {
    jest.spyOn(console, m).mockImplementation(() => {})
  }
})
afterEach(() => {
  for (const s of made.splice(0)) disposeServices(s)
  jest.restoreAllMocks()
})

test('a seeded device profile boots ready, unlocks and sends its token, never an apikey', async () => {
  const seed = signedIn({
    id: PID,
    restOrigin: ORIGIN,
    wsUrl: null,
    feedMode: 'polling',
    httpWarningAcked: false,
    serverVersion: '2.0.3.7',
    broker: 'zerodha',
    createdAt: Date.now(),
    lastFeedRetryAt: null,
  })
  const kv = memoryKV(seed.kv)
  const secureKV = memoryKV(seed.secure)
  const fetch = scriptedFetch({
    'POST /api/v1/funds': { status: 200, body: { status: 'success', data: {} } },
  })
  await bootSession({ kv, secureKV })
  expect(useSession.getState()).toMatchObject({ status: 'ready', profileId: PID })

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
  }
  const s = createServices(seed.profile, deps)
  made.push(s)
  expect(await s.lock.unlock()).toBe(true)
  expect(s.auth.getState().device?.name).toBe('Pixel 8')
  await s.api.call('funds', {}, FundsSchema)

  expect(fetch.calls.length).toBeGreaterThan(0)
  for (const c of fetch.calls) {
    expect(bearerOf(c)).toBe(seed.accessToken)
    expect(JSON.stringify(c.body ?? {})).not.toMatch(/api_?key/i)
    expect(c.url).not.toMatch(/api_?key/i)
  }
  // nothing was refreshed: the year-long access token was used as stored
  expect(fetch.calls.some((c) => c.url.includes('/oauth/'))).toBe(false)
})
