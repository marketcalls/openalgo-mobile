// The broker status over a device's requests (device sign-in design 8.3, 15; device-only design
// 5.1): funds says whether the broker is logged in, and "Invalid openalgo apikey" is the broker's
// logout, recorded at once with no `search`.
import { asyncStorageKV as kv } from '~/core/config/bindings'
import { createApi } from '~/core/http/api'
import { createHttpClient } from '~/core/http/client'
import { ApiError } from '~/core/http/errors'
import { createScheduler } from '~/core/http/scheduler'
import { FundsSchema } from '~/core/http/schemas'
import { CONNECTION_DEFAULTS, useConnection } from '~/core/services/connection'
import { fixedTokenAuth } from '../../../test/helpers/fakeDeviceAuth'
import { type Route, scriptedFetch } from '../../../test/helpers/fakeFetch'
import { createBrokerStatus } from './status'

const LOGGED_OUT = { status: 403, body: { status: 'error', message: 'Invalid openalgo apikey' } }
const FUNDS_OK = {
  status: 200,
  body: { status: 'success', data: { availablecash: '320.66', collateral: '0' } },
}

beforeEach(() => {
  useConnection.getState().reset()
  for (const m of ['debug', 'info', 'warn', 'error'] as const) {
    jest.spyOn(console, m).mockImplementation(() => {})
  }
})
afterEach(() => jest.restoreAllMocks())

function setup(routes: Record<string, Route>) {
  const fetch = scriptedFetch(routes)
  const auth = fixedTokenAuth()
  const ref: { status?: ReturnType<typeof createBrokerStatus> } = {}
  const http = createHttpClient({
    origin: 'https://algo.example.com',
    auth,
    fetch,
    onBrokerLoggedOut: () => ref.status?.loggedOut(),
  })
  const api = createApi({
    http,
    scheduler: createScheduler(),
    fields: { adapt: (_id, b) => b, markUnsupported: () => {} },
  })
  const status = createBrokerStatus({ api, conn: useConnection })
  ref.status = status
  const searches = () => fetch.calls.filter((c) => c.url.endsWith('/api/v1/search'))
  return { status, http, fetch, searches, token: auth.bearer }
}

test('check: funds 200 is active, sent with the token and no key', async () => {
  const { status, fetch, token } = setup({ 'POST /api/v1/funds': FUNDS_OK })
  expect(await status.check()).toBe('active')
  expect(useConnection.getState().brokerSession).toBe('active')
  expect(fetch.calls[0]?.headers.authorization).toBe(`Bearer ${token}`)
  expect(fetch.calls[0]?.body).toEqual({})
})

test('check: "Invalid openalgo apikey" is the broker logged out, with no search', async () => {
  const { status, searches } = setup({ 'POST /api/v1/funds': LOGGED_OUT })
  expect(await status.check()).toBe('logged_out')
  expect(useConnection.getState().brokerSession).toBe('logged_out')
  expect(searches()).toHaveLength(0)
})

test('check: anything else is unknown', async () => {
  const { status } = setup({ 'POST /api/v1/funds': { status: 500, body: 'oops' } })
  expect(await status.check()).toBe('unknown')
  expect(useConnection.getState().brokerSession).toBe('unknown')
})

// Owner 2026-11-28: a logged-out broker is checked once a minute while the app is in front. A check
// that learns nothing (no reply, a 5xx, a 429) is no news of a login: the session it found logged
// out stays so, with its banner and blocked orders, and the next minute asks again.
describe('check: an inconclusive answer leaves a logged-out broker logged out', () => {
  const loggedOut = () => useConnection.getState().set({ brokerSession: 'logged_out' })
  test.each([
    ['no reply', 'throw' as const],
    ['a 500', { status: 500, body: 'oops' }],
    ['a 429', { status: 429, body: { status: 'error', message: 'Rate limit exceeded' } }],
  ])('%s', async (_name, reply) => {
    const { status } = setup({ 'POST /api/v1/funds': reply })
    loggedOut()
    expect(await status.check()).toBe('logged_out')
    expect(useConnection.getState().brokerSession).toBe('logged_out')
  })

  test('an active or unknown session still turns unknown', async () => {
    const { status } = setup({ 'POST /api/v1/funds': 'throw' })
    useConnection.getState().set({ brokerSession: 'active' })
    expect(await status.check()).toBe('unknown')
    expect(useConnection.getState().brokerSession).toBe('unknown')
    expect(await status.check()).toBe('unknown')
    expect(useConnection.getState().brokerSession).toBe('unknown')
  })

  test('a funds 200 after it is active', async () => {
    const fetch: Record<string, Route> = { 'POST /api/v1/funds': 'throw' }
    const { status } = setup(fetch)
    loggedOut()
    await status.check()
    fetch['POST /api/v1/funds'] = FUNDS_OK
    expect(await status.check()).toBe('active')
    expect(useConnection.getState().brokerSession).toBe('active')
  })
})

test('20 concurrent 403s on any read all reject BrokerLoggedOut and record it at once, with no search', async () => {
  const { http, searches, fetch } = setup({
    'POST /api/v1/funds': LOGGED_OUT,
    'POST /api/v1/search': LOGGED_OUT,
  })
  const results = await Promise.allSettled([
    ...Array.from({ length: 19 }, () => http.request('funds', {}, FundsSchema)),
    http.request('search', { query: 'NIFTY', exchange: 'NSE_INDEX' }, FundsSchema),
  ])
  for (const r of results) {
    expect((r as PromiseRejectedResult).reason).toBeInstanceOf(ApiError)
    expect((r as PromiseRejectedResult).reason).toMatchObject({ kind: 'BrokerLoggedOut' })
  }
  expect(useConnection.getState().brokerSession).toBe('logged_out')
  // the one search is the caller's own; none is sent to split the 403
  expect(searches()).toHaveLength(1)
  expect(fetch.calls).toHaveLength(20)
})

test('loggedOut records the broker logged out and sends nothing', () => {
  const { status, fetch } = setup({})
  useConnection.getState().set({ brokerSession: 'active' })
  status.loggedOut()
  expect(useConnection.getState().brokerSession).toBe('logged_out')
  expect(fetch.calls).toHaveLength(0)
})

test('fetchBrokerName reads ping; null when it fails', async () => {
  const ok = setup({
    'POST /api/v1/ping': {
      status: 200,
      body: { status: 'success', data: { message: 'pong', broker: 'zerodha' } },
    },
  })
  expect(await ok.status.fetchBrokerName()).toBe('zerodha')
  expect(useConnection.getState().broker).toBe('zerodha')
  expect(await setup({ 'POST /api/v1/ping': 'throw' }).status.fetchBrokerName()).toBeNull()
})

test('the serialized state never contains the token', async () => {
  const { status, token } = setup({ 'POST /api/v1/funds': LOGGED_OUT })
  await status.check()
  const state = JSON.stringify(useConnection.getState())
  const stored = JSON.stringify(await Promise.all((await kv.keys('oa.')).map((k) => kv.get(k))))
  expect(state).not.toContain(token)
  expect(stored).not.toContain(token)
  expect(Object.keys(useConnection.getState())).toEqual(
    expect.arrayContaining(Object.keys(CONNECTION_DEFAULTS)),
  )
})
