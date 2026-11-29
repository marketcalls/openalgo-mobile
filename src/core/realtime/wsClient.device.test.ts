// The live feed's sign-in (device sign-in design 9): the token before the socket, its renewal on
// the open socket, the refusals, 4401 and 4403. No frame ever carries a key.
import type { WsCaps } from '~/core/capabilities/gates'
import { ApiError } from '~/core/http/errors'
import { clearLogs, getLogLines } from '~/core/log/logger'
import { fakeAccessToken } from '../../../test/helpers/fakeDeviceAuth'
import {
  AUTH_OK,
  type FakeSocket,
  fakeSockets,
  PONG,
  wsError,
} from '../../../test/helpers/fakeSocket'
import { testLiveFeed } from './handshake'
import { parseInbound, tokenAuthMsg } from './protocol'
import { createTickStore } from './tickStore'
import { createRealtime, type SocketAuth } from './wsClient'

const URL = 'wss://demo.openalgo.in/ws'
const S = 1000
const MIN = 60 * S
const DEVICE_OK = {
  ...AUTH_OK,
  auth_method: 'device',
  scopes: ['read:market', 'read:account'],
  expires_at: 1_764_331_200,
}
const REAUTH_OK = {
  type: 'auth',
  status: 'success',
  reauthenticated: true,
  expires_at: 1_764_332_100,
}

beforeEach(() => {
  jest.useFakeTimers({ now: 0 })
  clearLogs()
  for (const m of ['debug', 'info', 'warn', 'error'] as const) {
    jest.spyOn(console, m).mockImplementation(() => {})
  }
})
/** Every socket the tests made: none may ever send a key (device-only design 5.1). */
const feeds: ReturnType<typeof fakeSockets>[] = []
afterEach(() => {
  for (const f of feeds.splice(0)) {
    for (const s of f.sockets) expect(s.sent.join('\n')).not.toMatch(/api_?key/i)
  }
  jest.useRealTimers()
  jest.restoreAllMocks()
})

/** A token source the test drives: each call gives a new token valid for `reauthInMs` more. */
function tokens(o: { reauthInMs?: number } = {}) {
  const given: string[] = []
  let failWith: ApiError | null = null
  const auth = {
    token: jest.fn(async (_o?: { after?: string }) => {
      if (failWith) throw failWith
      const token = fakeAccessToken()
      given.push(token)
      return { token, reauthInMs: o.reauthInMs ?? 12 * MIN }
    }),
    confirmRevocation: jest.fn(async (): Promise<'signed_out' | 'ok' | 'unknown'> => 'ok'),
  } satisfies SocketAuth
  return {
    auth,
    given,
    fail(e: ApiError | null) {
      failWith = e
    },
  }
}

function setup(t = tokens()) {
  const f = fakeSockets()
  feeds.push(f)
  // No pings: these sockets answer none, and the renewal timing is what is tested.
  let ws: WsCaps = { orderStream: null, ping: false, close1012: true, authDeadline: true }
  const profile = { feedMode: 'live' as 'live' | 'polling', lastFeedRetryAt: null as number | null }
  const d = {
    url: () => URL,
    feedMode: () => profile.feedMode,
    auth: t.auth,
    WebSocketImpl: f.WebSocketImpl,
    lastFeedRetryAt: () => profile.lastFeedRetryAt,
    store: createTickStore((fn) => fn()),
    caps: {
      ws: () => ws,
      setWs: jest.fn((p: Partial<WsCaps>) => {
        ws = { ...ws, ...p }
      }),
    },
    isExchangeOpen: () => true,
    onBrokerError: jest.fn(async () => 'active' as const),
    on1012: jest.fn(),
    onSilence: jest.fn(),
    onOrderUpdate: jest.fn(),
    onResync: jest.fn(),
    onPollingRetry: jest.fn((ok: boolean) => {
      profile.lastFeedRetryAt = Date.now()
      profile.feedMode = ok ? 'live' : 'polling'
    }),
  }
  const rt = createRealtime(d)
  return { rt, d, f, t, ws: () => ws }
}

/** Lets the token promise settle, then the server opens the socket. */
async function opened(f: ReturnType<typeof fakeSockets>, n: number): Promise<FakeSocket> {
  await jest.advanceTimersByTimeAsync(0)
  expect(f.sockets).toHaveLength(n)
  const s = f.last()
  s.serverOpen()
  return s
}

test('the credential comes before the socket; the frame is the token, never a key', async () => {
  const h = setup()
  h.rt.start()
  expect(h.f.sockets).toHaveLength(0)
  expect(h.rt.status().state).toBe('connecting')
  const s = await opened(h.f, 1)
  expect(s.sent).toEqual([tokenAuthMsg(h.t.given[0] ?? '')])
  expect(s.frames()[0]).toEqual({ action: 'authenticate', access_token: h.t.given[0] })
  expect(s.sent.join('')).not.toMatch(/api_?key/)
  s.serverSend(DEVICE_OK)
  expect(h.rt.status()).toMatchObject({ state: 'live', broker: 'zerodha' })
  expect(getLogLines().join('\n')).not.toContain(h.t.given[0])
})

test('re-auth at the refresh point on the open socket; subscriptions untouched', async () => {
  const h = setup(tokens({ reauthInMs: 12 * MIN }))
  h.rt.start()
  const s = await opened(h.f, 1)
  s.serverSend(DEVICE_OK)
  h.rt.acquire({ exchange: 'NSE', symbol: 'SBIN', mode: 2 })
  await jest.advanceTimersByTimeAsync(12 * MIN - S)
  expect(h.t.auth.token).toHaveBeenCalledTimes(1)
  await jest.advanceTimersByTimeAsync(S)
  expect(h.t.auth.token).toHaveBeenCalledTimes(2)
  const renewal = s.frames().at(-1)
  expect(renewal).toEqual({ action: 'authenticate', access_token: h.t.given[1] })
  s.serverSend(REAUTH_OK)
  await jest.advanceTimersByTimeAsync(10 * S)
  // the same socket, still live, and the next renewal is armed
  expect(h.f.sockets).toHaveLength(1)
  expect(h.rt.status().state).toBe('live')
  expect(s.actions().filter((a) => a === 'unsubscribe')).toHaveLength(0)
  // the next renewal: 12 minutes after this token came
  await jest.advanceTimersByTimeAsync(12 * MIN - 10 * S - 1)
  expect(h.t.auth.token).toHaveBeenCalledTimes(2)
  await jest.advanceTimersByTimeAsync(1)
  expect(h.t.auth.token).toHaveBeenCalledTimes(3)
})

test('a token that lasts longer than a timer can wait is renewed late, never at once', async () => {
  const h = setup(tokens({ reauthInMs: 300 * 24 * 60 * MIN }))
  h.rt.start()
  const s = await opened(h.f, 1)
  s.serverSend(DEVICE_OK)
  await jest.advanceTimersByTimeAsync(24 * 60 * MIN)
  expect(h.t.auth.token).toHaveBeenCalledTimes(1)
  expect(s.actions().filter((a) => a === 'authenticate')).toHaveLength(1)
  h.rt.stop()
})

test('no answer to the renewal in 10 s: the socket is released and reopened', async () => {
  const h = setup(tokens({ reauthInMs: MIN }))
  h.rt.start()
  const s = await opened(h.f, 1)
  s.serverSend(DEVICE_OK)
  await jest.advanceTimersByTimeAsync(MIN)
  await jest.advanceTimersByTimeAsync(10 * S - 1)
  expect(h.f.sockets).toHaveLength(1)
  await jest.advanceTimersByTimeAsync(1)
  await jest.advanceTimersByTimeAsync(0)
  expect(s.closeCode).toBe(1000)
  expect(h.f.sockets).toHaveLength(2)
})

test('AUTHENTICATION_ERROR once: a refresh past the refused token and one reconnect; twice: polling', async () => {
  const h = setup()
  h.rt.start()
  const s1 = await opened(h.f, 1)
  s1.serverSend(
    wsError(
      'AUTHENTICATION_ERROR',
      "Your device's sign-in has lapsed. Refresh it and connect again.",
    ),
  )
  expect(h.t.auth.token).toHaveBeenLastCalledWith({ after: h.t.given[0] })
  const s2 = await opened(h.f, 2)
  expect(s2.frames()[0]).toEqual({ action: 'authenticate', access_token: h.t.given[1] })
  s2.serverSend(wsError('AUTHENTICATION_ERROR', 'Device sign-in is turned off on this server.'))
  await jest.advanceTimersByTimeAsync(0)
  expect(h.f.sockets).toHaveLength(2)
  expect(h.rt.status()).toMatchObject({ state: 'polling', authRefused: true })
  expect(h.d.onPollingRetry).toHaveBeenCalledWith(false)
  // the 10-minute polling retry tries again with a fresh token
  await jest.advanceTimersByTimeAsync(10 * MIN)
  expect(h.t.auth.token).toHaveBeenCalledTimes(3)
  const probe = await opened(h.f, 3)
  expect(probe.frames()[0]).toEqual({ action: 'authenticate', access_token: h.t.given[2] })
})

test('an auth_ok between two refusals starts the count again', async () => {
  const h = setup()
  h.rt.start()
  const s1 = await opened(h.f, 1)
  s1.serverSend(wsError('AUTHENTICATION_ERROR', 'x'))
  const s2 = await opened(h.f, 2)
  s2.serverSend(DEVICE_OK)
  s2.serverSend(wsError('AUTHENTICATION_ERROR', 'x'))
  await opened(h.f, 3)
  expect(h.rt.status().state).toBe('authenticating')
})

test('4401: reconnect at once with a token good for 5 minutes; again within a minute backs off', async () => {
  const h = setup()
  h.rt.start()
  const s1 = await opened(h.f, 1)
  s1.serverSend(DEVICE_OK)
  s1.serverClose(4401, 'sign-in expired')
  await opened(h.f, 2)
  expect(h.t.auth.token).toHaveBeenCalledTimes(2)
  h.f.last().serverSend(DEVICE_OK)
  h.f.last().serverClose(4401, 'sign-in expired')
  await jest.advanceTimersByTimeAsync(0)
  expect(h.f.sockets).toHaveLength(2)
  expect(h.rt.status().state).toBe('reconnecting')
  await jest.advanceTimersByTimeAsync(1 * S)
  expect(h.f.sockets).toHaveLength(3)
})

test('4403 confirmed by the refresh: the feed stops for good', async () => {
  const h = setup()
  h.t.auth.confirmRevocation.mockResolvedValue('signed_out')
  h.rt.start()
  const s = await opened(h.f, 1)
  s.serverSend(DEVICE_OK)
  s.serverClose(4403, 'device signed out')
  await jest.advanceTimersByTimeAsync(0)
  expect(h.t.auth.confirmRevocation).toHaveBeenCalledTimes(1)
  expect(h.rt.status().state).toBe('stopped')
  await jest.advanceTimersByTimeAsync(10 * MIN)
  expect(h.f.sockets).toHaveLength(1)
})

test('a spurious 4403 reconnects once; a second within 60 s hands the feed to polling', async () => {
  const h = setup()
  h.rt.start()
  const s1 = await opened(h.f, 1)
  s1.serverSend(DEVICE_OK)
  s1.serverClose(4403)
  const s2 = await opened(h.f, 2)
  s2.serverSend(DEVICE_OK)
  s2.serverClose(4403)
  await jest.advanceTimersByTimeAsync(0)
  expect(h.t.auth.confirmRevocation).toHaveBeenCalledTimes(2)
  expect(h.rt.status().state).toBe('polling')
  expect(h.f.sockets).toHaveLength(2)
})

test('1012 reconnects with a fresh token', async () => {
  const h = setup()
  h.rt.start()
  const s = await opened(h.f, 1)
  s.serverSend(DEVICE_OK)
  s.serverClose(1012, 'Broker credentials changed')
  expect(h.d.on1012).toHaveBeenCalled()
  const s2 = await opened(h.f, 2)
  expect(s2.frames()[0]).toEqual({ action: 'authenticate', access_token: h.t.given[1] })
})

test('NOT_PERMITTED on subscribe_orders: order updates come from the books', async () => {
  const h = setup()
  h.rt.start()
  const s = await opened(h.f, 1)
  s.serverSend(DEVICE_OK)
  expect(s.actions()).toContain('subscribe_orders')
  s.serverSend(wsError('NOT_PERMITTED', 'This device was not given account access.'))
  expect(h.d.caps.setWs).toHaveBeenCalledWith({ orderStream: false })
})

test('no token: signed out, sign-in off or locked stop the feed; a refresh that got no reply backs off', async () => {
  for (const [kind, state] of [
    ['SignedOut', 'stopped'],
    ['SignInUnavailable', 'stopped'],
    ['AuthRetry', 'stopped'],
    ['Network', 'reconnecting'],
  ] as const) {
    const t = tokens()
    t.fail(new ApiError({ kind, status: 0, endpoint: 'device-sign-in' }))
    const h = setup(t)
    h.rt.start()
    await jest.advanceTimersByTimeAsync(0)
    expect(h.f.sockets).toHaveLength(0)
    expect(h.rt.status().state).toBe(state)
    h.rt.stop()
  }
})

test('stop while the token is on its way opens nothing', async () => {
  const h = setup()
  h.rt.start()
  h.rt.stop()
  await jest.advanceTimersByTimeAsync(0)
  expect(h.f.sockets).toHaveLength(0)
  expect(h.rt.status().state).toBe('stopped')
})

describe('the frames', () => {
  test('tokenAuthMsg is the only authenticate frame', () => {
    expect(tokenAuthMsg('t')).toBe('{"action":"authenticate","access_token":"t"}')
  })

  test('a re-authentication success is reauth_ok, a first success auth_ok', () => {
    expect(parseInbound(JSON.stringify(REAUTH_OK))).toEqual({ t: 'reauth_ok' })
    expect(parseInbound(JSON.stringify(DEVICE_OK))).toEqual({ t: 'auth_ok', broker: 'zerodha' })
  })

  test('testLiveFeed authenticates with the token', async () => {
    const f = fakeSockets()
    feeds.push(f)
    const token = fakeAccessToken()
    const r = testLiveFeed(URL, { kind: 'bearer', token }, { WebSocketImpl: f.WebSocketImpl })
    f.last().serverOpen()
    expect(f.last().sent).toEqual([tokenAuthMsg(token)])
    f.last().serverSend(DEVICE_OK)
    f.last().serverSend(PONG)
    await expect(r).resolves.toEqual({ ok: true, broker: 'zerodha', ping: true })
  })
})
