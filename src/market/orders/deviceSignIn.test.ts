// Order safety on a device profile (device sign-in design 8.4): every refusal that provably sent
// nothing reaches the order shells as `refused` through `settle`, never as `maybe` (so nothing is
// reconciled), and the order goes out at most once.
import { z } from 'zod'
import type { DeviceEndpoints } from '~/core/auth/contract'
import { createDeviceSession } from '~/core/auth/session'
import { createTokenStore } from '~/core/auth/tokenStore'
import { createDeviceWire } from '~/core/auth/wire'
import { createHttpClient } from '~/core/http/client'
import { keepExpectedLogs } from '../../../test/helpers/consoleLogs'
import { fakeDeviceAuth } from '../../../test/helpers/fakeDeviceAuth'
import { memoryKV } from '../../../test/helpers/memoryKV'
import { settle } from './outcome'
import { submitOrderAction } from './submit'

const ORIGIN = 'https://algo.example.com'
const PID = 'p0123456789ab'
const T0 = Date.UTC(2026, 10, 24, 4, 0)
const S = 1000
const E: DeviceEndpoints = {
  origin: ORIGIN,
  authorization: `${ORIGIN}/oauth/device/code`,
  token: `${ORIGIN}/oauth/device/token`,
  revocation: `${ORIGIN}/oauth/device/revoke`,
  verification: `${ORIGIN}/device`,
  scopes: ['read:market', 'read:account', 'write:orders'],
  websocket: { url: null, reachableFromNetwork: true },
}
const PLACED = { status: 200, body: { status: 'success', orderid: '2611240001', mode: 'analyze' } }
const ORDER = {
  symbol: 'SBIN',
  exchange: 'NSE',
  action: 'BUY',
  quantity: 1,
  pricetype: 'MARKET',
  product: 'MIS',
}

type Setup = {
  scopes?: ('read:market' | 'read:account' | 'write:orders')[]
  /** Seconds the stored access token has left. */
  leftS?: number
  placeorder?: unknown
  /** Refreshes get no answer until `release()`, or until the wire's own timeout aborts them. */
  holdRefresh?: boolean
}

async function setup(o: Setup = {}) {
  const fake = fakeDeviceAuth({
    origin: ORIGIN,
    now: () => Date.now(),
    routes: { 'POST /api/v1/placeorder': (o.placeorder ?? PLACED) as never },
  })
  const scopes = o.scopes ?? ['read:market', 'read:account', 'write:orders']
  const grant = fake.signIn(scopes)
  let release = () => {}
  const held = new Promise<void>((r) => (release = r))
  const fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
    o.holdRefresh && String(input).endsWith('/oauth/device/token')
      ? new Promise<Response>((resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
          void held.then(() => resolve(fake.fetch(input, init)))
        })
      : fake.fetch(input, init)) as typeof globalThis.fetch
  const store = createTokenStore(memoryKV(), memoryKV(), PID)
  await store.save({
    refresh: grant.refresh_token,
    access: grant.access_token,
    expiresInS: 900,
    receivedAt: Date.now() - (900 - (o.leftS ?? 900)) * S,
  })
  const leave = jest.fn()
  const session = createDeviceSession({
    store,
    wire: createDeviceWire({ fetch, now: () => Date.now() }),
    endpoints: () => E,
    scopes: () => scopes,
    readDiscovery: async () => ({ kind: 'on', endpoints: E }),
    deviceName: () => 'Pixel 8',
    signedOut: { halt: jest.fn(), notice: async () => {}, leave },
    now: () => Date.now(),
  })
  await session.unlock()
  const http = createHttpClient({
    origin: ORIGIN,
    fetch: fake.fetch,
    auth: session.requestAuth,
    resolveAuth403: async () => 'broker_logged_out',
  })
  const books = { poke: jest.fn() }
  const place = () =>
    submitOrderAction({
      kind: 'place',
      shownMode: 'analyze',
      send: () => http.request('placeorder', ORDER, z.unknown()),
      gate: { read: async () => 'analyze', noteReply: jest.fn(), invalidate: jest.fn() },
      riskNotice: async () => 'acked',
      confirmLive: async () => 'ok',
      books,
    }).then((out) => settle(out, 'placeorder'))
  const orders = () => fake.fetch.calls.filter((c) => c.url.endsWith('/api/v1/placeorder')).length
  return { fake, place, orders, leave, release, grant }
}

beforeEach(() => {
  jest.useFakeTimers({ now: T0 })
  keepExpectedLogs({ info: /\[(http|device|auth)\]/, warn: /\[(auth|orders)\]/ })
})
afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
})

test('a full grant places over Bearer, once', async () => {
  const h = await setup()
  expect((await h.place()).kind).toBe('ok')
  expect(h.orders()).toBe(1)
  expect(h.fake.stats.lastAuth.placeorder).toBe('bearer')
})

test('view only: refused with the trading sentence, nothing sent', async () => {
  const h = await setup({ scopes: ['read:market', 'read:account'] })
  expect(await h.place()).toEqual({
    kind: 'refused',
    message:
      'This phone was signed in without Trading. To trade here, sign out of this device and sign in again with Trading ticked.',
  })
  expect(h.orders()).toBe(0)
})

describe('a pre-send refresh (under 60 s left) that fails is refused, not maybe', () => {
  test('no reply to the refresh', async () => {
    const h = await setup({ leftS: 30 })
    h.fake.control.failNext.set('/oauth/device/token', 'throw')
    const r = await h.place()
    expect(r).toEqual({
      kind: 'refused',
      message: "Can't reach the server. Check your connection and try again.",
    })
    expect(h.orders()).toBe(0)
  })

  test('a 5xx from the token endpoint is Server of device-sign-in, never the order’s', async () => {
    const h = await setup({ leftS: 30 })
    h.fake.control.failNext.set('/oauth/device/token', {
      status: 503,
      body: { error: 'server_error' },
    })
    expect((await h.place()).kind).toBe('refused')
    expect(h.orders()).toBe(0)
  })

  test('signed out on the web', async () => {
    const h = await setup({ leftS: 30 })
    h.fake.revokeAll()
    expect(await h.place()).toEqual({
      kind: 'refused',
      message: 'This device was signed out. Sign in again.',
    })
    expect(h.orders()).toBe(0)
    expect(h.leave).toHaveBeenCalledTimes(1)
  })

  test('device sign-in turned off', async () => {
    const h = await setup({ leftS: 30 })
    h.fake.control.deviceAuth = 'off'
    const r = await h.place()
    expect(r.kind).toBe('refused')
    expect(h.orders()).toBe(0)
  })
})

describe('a refresh that hangs never makes an order late (design 7.3, 8.4; ruling 3a)', () => {
  test('61-180 s left: the order goes at once on the token in hand', async () => {
    const h = await setup({ leftS: 120, holdRefresh: true })
    let out: unknown = 'waiting'
    void h.place().then((r) => (out = r))
    await jest.advanceTimersByTimeAsync(50)
    expect(out).toEqual({ kind: 'ok', reply: expect.anything() })
    expect(h.orders()).toBe(1)
    const sent = h.fake.fetch.calls.find((c) => c.url.endsWith('/api/v1/placeorder'))
    expect(sent?.headers.authorization).toBe(`Bearer ${h.grant.access_token}`)
    // the refresh that started behind it lands later; the order is not sent again
    h.release()
    await jest.advanceTimersByTimeAsync(60 * S)
    expect(h.fake.stats.refreshes).toBe(1)
    expect(h.orders()).toBe(1)
  })

  test('under 60 s: refused unsent after a 5 s wait, never sent when the refresh lands', async () => {
    const h = await setup({ leftS: 30, holdRefresh: true })
    let out: unknown = 'waiting'
    void h.place().then((r) => (out = r))
    await jest.advanceTimersByTimeAsync(4 * S)
    expect(out).toBe('waiting')
    await jest.advanceTimersByTimeAsync(1 * S)
    expect(out).toEqual({
      kind: 'refused',
      message: 'Not sent: this phone was renewing its sign-in. Review and send again.',
    })
    expect(h.orders()).toBe(0)
    h.release()
    await jest.advanceTimersByTimeAsync(60 * S)
    expect(h.fake.stats.refreshes).toBe(1)
    expect(h.orders()).toBe(0)
  })
})

test('401 invalid_token from the gate: AuthRetry, refused, sent once and never again', async () => {
  const h = await setup()
  h.fake.control.refuseTokens = true
  const r = await h.place()
  expect(r).toEqual({
    kind: 'refused',
    message: 'Not sent: this phone was renewing its sign-in. Review and send again.',
  })
  expect(h.orders()).toBe(1)
  await jest.advanceTimersByTimeAsync(60 * S)
  expect(h.orders()).toBe(1)
})

test("403 insufficient_scope: the server's sentence, refused", async () => {
  const message =
    'This device was not allowed to trade. Sign it out and sign it in again with Trading ticked.'
  const h = await setup({
    placeorder: { status: 403, body: { status: 'error', message, error: 'insufficient_scope' } },
  })
  expect(await h.place()).toEqual({ kind: 'refused', message })
  expect(h.orders()).toBe(1)
})

test('a send that got no reply is still maybe, as on the API key path', async () => {
  const h = await setup({ placeorder: 'throw' })
  expect(await h.place()).toEqual({ kind: 'maybe', noReply: true })
})
