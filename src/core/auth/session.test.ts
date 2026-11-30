import { ApiError, DESKTOP_SIGN_IN_COPY, SIGN_IN_COPY, userMessage } from '~/core/http/errors'
import { clearLogs, getLogLines } from '~/core/log/logger'
import { keepExpectedLogs } from '../../../test/helpers/consoleLogs'
import {
  fakeAccessToken,
  fakeDeviceAuth,
  fakeRefreshToken,
} from '../../../test/helpers/fakeDeviceAuth'
import { memoryKV } from '../../../test/helpers/memoryKV'
import type { DeviceAvailability, DeviceEndpoints, DeviceScope, SignedOutNotice } from './contract'
import { createDeviceSession, type SessionDeps } from './session'
import { createTokenStore, type StoredTokens } from './tokenStore'
import { createDeviceWire, type RefreshResult } from './wire'

const ORIGIN = 'https://demo.openalgo.in'
const PID = 'p0123456789ab'
const E: DeviceEndpoints = {
  origin: ORIGIN,
  authorization: `${ORIGIN}/oauth/device/code`,
  token: `${ORIGIN}/oauth/device/token`,
  revocation: `${ORIGIN}/oauth/device/revoke`,
  verification: `${ORIGIN}/device`,
  scopes: ['read:market', 'read:account', 'write:orders'],
  websocket: { url: 'wss://demo.openalgo.in/ws', reachableFromNetwork: true },
}
const T0 = Date.UTC(2026, 10, 28, 4, 0)
const S = 1000

const ON: DeviceAvailability = { kind: 'on', endpoints: E }

/** A token response, as the wire parses it, arriving now. */
function okAnswer(expiresInS = 900, scopes: DeviceScope[] = [...E.scopes]): RefreshResult {
  return {
    kind: 'ok',
    tokens: {
      accessToken: fakeAccessToken(),
      refreshToken: fakeRefreshToken(),
      expiresInS,
      scopes,
      deviceId: 'grant-1',
      receivedAt: Date.now(),
    },
  }
}
const network = () => new ApiError({ kind: 'Network', status: 0, endpoint: 'device-sign-in' })
const server = () => new ApiError({ kind: 'Server', status: 503, endpoint: 'device-sign-in' })

type Setup = {
  stored?: StoredTokens | null
  answers?: (RefreshResult | Promise<RefreshResult> | (() => Promise<RefreshResult>))[]
  discovery?: DeviceAvailability
  failWrite?: boolean
  /** The first n writes fail, the later ones work. */
  failWrites?: number
  /** The server's product, as the services container reads it from the caps. */
  product?: 'web' | 'desktop'
}

function setup(o: Setup = {}) {
  const secure = memoryKV()
  const kv = memoryKV({ [`oa.${PID}.hasDevice`]: '1' })
  const store = createTokenStore(secure, kv, PID)
  const stored: StoredTokens | null =
    o.stored === undefined
      ? {
          refresh: fakeRefreshToken(),
          access: fakeAccessToken(),
          expiresInS: 900,
          receivedAt: Date.now(),
        }
      : o.stored
  if (stored)
    secure.data.set(
      `oa.${PID}.device`,
      JSON.stringify({
        v: 1,
        refresh: stored.refresh,
        access: stored.access,
        accessExpiresInS: stored.expiresInS,
        accessReceivedAt: stored.receivedAt,
      }),
    )
  const answers = [...(o.answers ?? [])]
  const sent: string[] = []
  const refresh = jest.fn(async (_e: DeviceEndpoints, token: string): Promise<RefreshResult> => {
    sent.push(token)
    const next = answers.shift() ?? okAnswer()
    return typeof next === 'function' ? next() : next
  })
  const writes: StoredTokens[] = []
  const realWrite = store.write
  const order: string[] = []
  let failsLeft = o.failWrites ?? 0
  store.write = async (t) => {
    order.push('write')
    if (o.failWrite || failsLeft-- > 0) throw new Error('keystore')
    writes.push(t)
    await realWrite(t)
  }
  let scopes: readonly DeviceScope[] = E.scopes
  const halt = jest.fn((_e: ApiError) => order.push('halt'))
  const notices: SignedOutNotice[] = []
  const leave = jest.fn(() => order.push('leave'))
  const readDiscovery = jest.fn(async () => o.discovery ?? ON)
  const deps: SessionDeps = {
    store,
    wire: { refresh },
    endpoints: () => E,
    scopes: () => scopes,
    onScopes: (next) => {
      scopes = next
    },
    readDiscovery,
    deviceName: () => 'Pixel 8',
    ...(o.product ? { product: () => o.product ?? 'web' } : {}),
    signedOut: {
      halt,
      notice: async (n) => {
        order.push('notice')
        notices.push(n)
      },
      leave,
    },
    now: () => Date.now(),
  }
  const session = createDeviceSession(deps)
  return {
    session,
    store,
    refresh,
    sent,
    writes,
    secure,
    kv,
    halt,
    leave,
    notices,
    order,
    readDiscovery,
    stored,
    scopes: () => scopes,
  }
}

beforeEach(() => {
  jest.useFakeTimers({ now: T0 })
  clearLogs()
  keepExpectedLogs({ info: /\[auth\]/, warn: /\[auth\]/ })
})
afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
})

describe('memory and the lock (design 7.2)', () => {
  test('the tokens are read at unlock and dropped at lock', async () => {
    const h = setup()
    expect(h.session.has()).toBe(false)
    await expect(h.session.access('read')).rejects.toMatchObject({ kind: 'AuthRetry' })
    expect(await h.session.unlock()).toBe(true)
    expect(await h.session.access('read')).toBe(h.stored?.access)
    h.session.lock()
    expect(h.session.has()).toBe(false)
    await expect(h.session.access('read')).rejects.toMatchObject({ kind: 'AuthRetry' })
    expect(h.refresh).not.toHaveBeenCalled()
  })

  test('no tokens stored: the marker goes and the unlock says so', async () => {
    const h = setup({ stored: null })
    expect(await h.session.unlock()).toBe(false)
    expect(h.kv.data.has(`oa.${PID}.hasDevice`)).toBe(false)
  })

  test('a lock during a refresh still stores the rotation, then drops it from memory', async () => {
    let answer: (r: RefreshResult) => void = () => {}
    const h = setup({
      stored: {
        refresh: fakeRefreshToken(),
        access: fakeAccessToken(),
        expiresInS: 900,
        receivedAt: T0 - 900 * S,
      },
      answers: [() => new Promise((r) => (answer = r))],
    })
    await h.session.unlock()
    const req = h.session.access('read')
    await jest.advanceTimersByTimeAsync(0)
    h.session.lock()
    const next = okAnswer()
    answer(next)
    await expect(req).resolves.toBe(next.kind === 'ok' ? next.tokens.accessToken : '')
    expect(h.writes).toHaveLength(1)
    expect(h.writes[0]?.refresh).toBe(next.kind === 'ok' ? next.tokens.refreshToken : '')
    expect(h.session.has()).toBe(false)
    // the next unlock reads the rotated pair, not the one it replaced
    await h.session.unlock()
    expect(await h.session.access('read')).toBe(next.kind === 'ok' ? next.tokens.accessToken : '')
    expect(h.refresh).toHaveBeenCalledTimes(1)
  })
})

describe('lifetime and clock (design 7.3)', () => {
  test('refresh at 20 % left (80 % of the lifetime)', async () => {
    const h = setup()
    await h.session.unlock()
    await jest.advanceTimersByTimeAsync(719 * S)
    await h.session.access('read')
    expect(h.refresh).not.toHaveBeenCalled()
    await jest.advanceTimersByTimeAsync(2 * S)
    await h.session.access('read')
    expect(h.refresh).toHaveBeenCalledTimes(1)
  })

  test('an order needs 60 s: below it the refresh runs first, and its failure is the order’s error', async () => {
    const h = setup({ answers: [{ kind: 'no_reply', error: network() }] })
    await h.session.unlock()
    await jest.advanceTimersByTimeAsync(850 * S) // 50 s left
    const e = await h.session.access('order').catch((x: unknown) => x)
    expect(e).toBeInstanceOf(ApiError)
    expect(e).toMatchObject({ kind: 'Network', endpoint: 'device-sign-in' })
    // a read makes do with the token in hand while the refresh cannot be had
    expect(await h.session.access('read')).toBe(h.stored?.access)
    expect(h.refresh).toHaveBeenCalledTimes(1)
  })

  test('an order with 61-180 s left goes at once on the token in hand; the refresh runs behind it', async () => {
    let answer: (r: RefreshResult) => void = () => {}
    const h = setup({ answers: [() => new Promise((r) => (answer = r))] })
    await h.session.unlock()
    await jest.advanceTimersByTimeAsync(780 * S) // 120 s left: due, still good for an order
    const got: string[] = []
    void h.session.access('order').then((t) => got.push(t))
    await jest.advanceTimersByTimeAsync(0)
    // no wait for the refresh, which hangs
    expect(got).toEqual([h.stored?.access])
    expect(h.refresh).toHaveBeenCalledTimes(1)
    // a read does the same, joining that one refresh
    expect(await h.session.access('read')).toBe(h.stored?.access)
    expect(h.refresh).toHaveBeenCalledTimes(1)
    const next = okAnswer()
    answer(next)
    await jest.advanceTimersByTimeAsync(0)
    expect(await h.session.access('order')).toBe(next.kind === 'ok' ? next.tokens.accessToken : '')
    expect(h.refresh).toHaveBeenCalledTimes(1)
  })

  test('below 60 s an order waits for its refresh at most 5 s, then is refused unsent as AuthRetry', async () => {
    let answer: (r: RefreshResult) => void = () => {}
    const h = setup({ answers: [() => new Promise((r) => (answer = r))] })
    await h.session.unlock()
    await jest.advanceTimersByTimeAsync(850 * S) // 50 s left
    let out: unknown = 'waiting'
    h.session.access('order').then(
      (t) => (out = t),
      (e: unknown) => (out = e),
    )
    await jest.advanceTimersByTimeAsync(4_999)
    expect(out).toBe('waiting')
    await jest.advanceTimersByTimeAsync(1)
    expect(out).toBeInstanceOf(ApiError)
    // the refresh's own endpoint, never the order's: the shells settle it as refused, not maybe
    expect(out).toMatchObject({ kind: 'AuthRetry', endpoint: 'device-sign-in' })
    // the refresh goes on, is stored, and the next order takes its token
    const next = okAnswer()
    answer(next)
    await jest.advanceTimersByTimeAsync(0)
    expect(h.writes).toHaveLength(1)
    expect(await h.session.access('order')).toBe(next.kind === 'ok' ? next.tokens.accessToken : '')
    expect(h.refresh).toHaveBeenCalledTimes(1)
  })

  test('below 60 s a refresh that lands within the wait gives the order its new token', async () => {
    let answer: (r: RefreshResult) => void = () => {}
    const h = setup({ answers: [() => new Promise((r) => (answer = r))] })
    await h.session.unlock()
    await jest.advanceTimersByTimeAsync(850 * S)
    const order = h.session.access('order')
    await jest.advanceTimersByTimeAsync(1_000)
    const next = okAnswer()
    answer(next)
    await expect(order).resolves.toBe(next.kind === 'ok' ? next.tokens.accessToken : '')
  })

  test('the live feed gets at least 5 minutes, refreshing first', async () => {
    const h = setup()
    await h.session.unlock()
    await jest.advanceTimersByTimeAsync(650 * S) // 250 s left: a read is fine, a socket is not
    expect(await h.session.access('read')).toBe(h.stored?.access)
    const { token, reauthInMs } = await h.session.socketToken()
    expect(token).not.toBe(h.stored?.access)
    expect(reauthInMs).toBe(720 * S)
    expect(h.refresh).toHaveBeenCalledTimes(1)
  })

  test('a clock set back counts as expired; set forward it only refreshes early', async () => {
    const back = setup({
      stored: {
        refresh: fakeRefreshToken(),
        access: fakeAccessToken(),
        expiresInS: 900,
        receivedAt: T0 + 60 * S,
      },
    })
    await back.session.unlock()
    await back.session.access('read')
    expect(back.refresh).toHaveBeenCalledTimes(1)

    const forward = setup()
    await forward.session.unlock()
    jest.setSystemTime(T0 + 3_600 * S)
    await forward.session.access('read')
    expect(forward.refresh).toHaveBeenCalledTimes(1)
  })
})

describe('single-flight (design 7.4)', () => {
  test('50 concurrent requests on an expired token: exactly one refresh, all get its token', async () => {
    let answer: (r: RefreshResult) => void = () => {}
    const h = setup({
      stored: {
        refresh: fakeRefreshToken(),
        access: fakeAccessToken(),
        expiresInS: 900,
        receivedAt: T0 - 901 * S,
      },
      answers: [() => new Promise((r) => (answer = r))],
    })
    await h.session.unlock()
    const reqs = Array.from({ length: 50 }, (_, i) =>
      h.session.access(i % 3 === 0 ? 'order' : i % 3 === 1 ? 'read' : 'socket'),
    )
    await jest.advanceTimersByTimeAsync(0)
    const next = okAnswer()
    answer(next)
    const tokens = await Promise.all(reqs)
    expect(new Set(tokens)).toEqual(new Set([next.kind === 'ok' ? next.tokens.accessToken : '']))
    expect(h.refresh).toHaveBeenCalledTimes(1)
  })

  test('a 401 on an older token takes the current one without a refresh', async () => {
    const h = setup()
    await h.session.unlock()
    await jest.advanceTimersByTimeAsync(901 * S) // expired: the read waits for the refresh
    const fresh = await h.session.access('read')
    expect(h.refresh).toHaveBeenCalledTimes(1)
    expect(await h.session.rejected(h.stored?.access ?? '')).toBe(fresh)
    expect(h.refresh).toHaveBeenCalledTimes(1)
  })

  test('many 401s on one token share one refresh', async () => {
    const h = setup()
    await h.session.unlock()
    await jest.advanceTimersByTimeAsync(120 * S)
    const t = await h.session.access('read')
    const out = await Promise.all(Array.from({ length: 20 }, () => h.session.rejected(t)))
    expect(new Set(out).size).toBe(1)
    expect(out[0]).not.toBe(t)
    expect(h.refresh).toHaveBeenCalledTimes(1)
  })
})

describe('store first', () => {
  test('the new pair is stored before it is used', async () => {
    const h = setup({
      stored: {
        refresh: fakeRefreshToken(),
        access: fakeAccessToken(),
        expiresInS: 900,
        receivedAt: T0 - 901 * S,
      },
    })
    await h.session.unlock()
    const token = await h.session.access('read')
    expect(h.order).toEqual(['write'])
    expect(JSON.parse(h.secure.data.get(`oa.${PID}.device`) ?? '{}').access).toBe(token)
  })

  test('a failed store keeps the pair in memory, warns without a token, and is tried again', async () => {
    const h = setup({
      stored: {
        refresh: fakeRefreshToken(),
        access: fakeAccessToken(),
        expiresInS: 900,
        receivedAt: T0 - 901 * S,
      },
      failWrite: true,
    })
    await h.session.unlock()
    const token = await h.session.access('read')
    expect(await h.session.access('read')).toBe(token)
    expect(getLogLines().some((l) => l.includes('could not store the renewed sign-in'))).toBe(true)
    expect(getLogLines().join('\n')).not.toContain(token)
    await jest.advanceTimersByTimeAsync(901 * S) // expired: the read waits for the refresh
    await h.session.access('read')
    // the earlier pair first, then the new one
    expect(h.order).toEqual(['write', 'write', 'write'])
  })
})

describe('a rotation the store refused, across a lock', () => {
  const expired = () => ({
    refresh: fakeRefreshToken(),
    access: fakeAccessToken(),
    expiresInS: 900,
    receivedAt: T0 - 901 * S,
  })

  test('is stored at the lock before it leaves memory; the next unlock uses it, no refresh', async () => {
    const h = setup({ stored: expired(), failWrites: 1 })
    await h.session.unlock()
    const token = await h.session.access('read')
    expect(h.writes).toHaveLength(0)
    h.session.lock()
    expect(h.session.has()).toBe(false)
    await h.session.unlock()
    // the rotated pair, not the refresh token the server has already replaced
    expect(await h.session.access('read')).toBe(token)
    expect(h.refresh).toHaveBeenCalledTimes(1)
    expect(h.writes).toHaveLength(1)
  })

  test('a wipe right after the lock leaves no tokens behind', async () => {
    let release: () => void = () => {}
    const h = setup({ stored: expired(), failWrites: 1 })
    await h.session.unlock()
    await h.session.access('read')
    // the lock's write is slow: the wipe must not be undone by it
    const realWrite = createTokenStore(h.secure, h.kv, PID).write
    const slow = jest.fn(
      (t: StoredTokens) =>
        new Promise<void>((r) => {
          release = () => void realWrite(t).then(r)
        }),
    )
    h.store.write = slow
    h.session.lock()
    const wiped = h.session.wipe()
    // the delete would be done by now; only then does the lock's write land
    await jest.advanceTimersByTimeAsync(0)
    release()
    await wiped
    expect(h.secure.data.has(`oa.${PID}.device`)).toBe(false)
    expect(h.kv.data.has(`oa.${PID}.hasDevice`)).toBe(false)
  })

  /** A pair with an expired access token, one refresh held until `answer`, the app locked meanwhile. */
  async function lockedMidRefresh(o: Pick<Setup, 'failWrites'>) {
    let answer: (r: RefreshResult) => void = () => {}
    const h = setup({ stored: expired(), ...o, answers: [() => new Promise((r) => (answer = r))] })
    await h.session.unlock()
    void h.session.access('read').catch(() => {})
    await jest.advanceTimersByTimeAsync(0)
    h.session.lock()
    const next = okAnswer()
    if (next.kind !== 'ok') throw new Error('an ok answer')
    answer(next)
    await jest.advanceTimersByTimeAsync(0)
    return { h, next: next.tokens }
  }

  test.each([
    ['the lock’s retry stores it', 1],
    ['memory keeps it until the unlock', 2],
  ])(
    'a refresh that lands after the lock and cannot be stored: %s; the next refresh sends it',
    async (_how, failWrites) => {
      const { h, next } = await lockedMidRefresh({ failWrites })
      expect(h.session.has()).toBe(false)
      expect(await h.session.unlock()).toBe(true)
      // the rotated pair, with no refresh at the unlock
      expect(await h.session.access('read')).toBe(next.accessToken)
      expect(h.refresh).toHaveBeenCalledTimes(1)
      await jest.advanceTimersByTimeAsync(901 * S) // expired: the read waits for the refresh
      await h.session.access('read')
      // not the refresh token the server has already replaced
      expect(h.sent).toEqual([h.stored?.refresh, next.refreshToken])
      // and the rotated pair is in the store before it is sent
      expect(h.writes[0]?.refresh).toBe(next.refreshToken)
    },
  )

  test('a wipe drops a rotation memory kept across the lock', async () => {
    const { h } = await lockedMidRefresh({ failWrites: 2 })
    await h.session.wipe()
    expect(h.secure.data.has(`oa.${PID}.device`)).toBe(false)
    expect(h.kv.data.has(`oa.${PID}.hasDevice`)).toBe(false)
    expect(await h.session.unlock()).toBe(false)
    expect(h.refresh).toHaveBeenCalledTimes(1)
  })

  test('a lock while the next rotation is being stored never writes the older pair over it', async () => {
    const h = setup({ stored: expired() })
    const realWrite = createTokenStore(h.secure, h.kv, PID).write
    // The first rotation is refused twice (its refresh, then the next refresh's retry); while
    // `holding`, writes land in the order they were asked for, when the test lets them.
    let refused = 2
    let holding = false
    const held: (() => Promise<void>)[] = []
    h.store.write = jest.fn(async (t: StoredTokens) => {
      if (refused-- > 0) throw new Error('keystore')
      if (holding) await new Promise<void>((r) => held.push(() => realWrite(t).then(r)))
      else await realWrite(t)
    })
    await h.session.unlock()
    await h.session.access('read')
    const older = h.sent.length
    await jest.advanceTimersByTimeAsync(901 * S) // expired: the read waits for the refresh
    holding = true
    const second = h.session.access('read')
    await jest.advanceTimersByTimeAsync(0)
    // the second rotation is being stored when the app locks
    expect(held).toHaveLength(1)
    h.session.lock()
    holding = false
    for (const land of held.splice(0)) await land()
    const latest = await second
    await jest.advanceTimersByTimeAsync(0)
    expect(held).toHaveLength(0)
    expect(JSON.parse(h.secure.data.get(`oa.${PID}.device`) ?? '{}').access).toBe(latest)
    await h.session.unlock()
    expect(await h.session.access('read')).toBe(latest)
    expect(h.sent).toHaveLength(older + 1)
  })

  test('a lock during a refresh that gets no answer still stores the unsaved pair', async () => {
    let answer: (r: RefreshResult) => void = () => {}
    const h = setup({
      stored: expired(),
      failWrites: 2,
      answers: [okAnswer(), () => new Promise((r) => (answer = r))],
    })
    await h.session.unlock()
    const unsaved = await h.session.access('read')
    await jest.advanceTimersByTimeAsync(800 * S)
    void h.session.access('read').catch(() => {})
    await jest.advanceTimersByTimeAsync(0)
    h.session.lock()
    answer({ kind: 'no_reply', error: network() })
    await jest.advanceTimersByTimeAsync(0)
    expect(JSON.parse(h.secure.data.get(`oa.${PID}.device`) ?? '{}').access).toBe(unsaved)
    await h.session.unlock()
    // past the no-reply wait
    await jest.advanceTimersByTimeAsync(5 * S)
    await h.session.access('read').catch(() => {})
    // the unsaved pair's refresh token, as the refresh that got no answer sent it
    expect(h.sent[2]).toBe(h.sent[1])
  })
})

describe('every refresh answer of design 7.4', () => {
  const expired = () => ({
    refresh: fakeRefreshToken(),
    access: fakeAccessToken(),
    expiresInS: 900,
    receivedAt: T0 - 901 * S,
  })

  test('invalid_grant signs out (10.1 steps 1-4, in order) and is never retried', async () => {
    const h = setup({ stored: expired(), answers: [{ kind: 'invalid_grant' }] })
    await h.session.unlock()
    const e = await h.session.access('read').catch((x: unknown) => x)
    expect(e).toMatchObject({ kind: 'SignedOut' })
    expect(h.order).toEqual(['halt', 'notice', 'leave'])
    expect(h.halt.mock.calls[0]?.[0]).toMatchObject({ kind: 'SignedOut' })
    expect(h.notices).toEqual([{ reason: 'revoked', deviceName: 'Pixel 8', at: T0 }])
    expect(h.secure.data.has(`oa.${PID}.device`)).toBe(false)
    expect(h.kv.data.has(`oa.${PID}.hasDevice`)).toBe(false)
    await jest.advanceTimersByTimeAsync(120 * S)
    await expect(h.session.access('read')).rejects.toMatchObject({ kind: 'SignedOut' })
    await expect(h.session.rejected('x')).rejects.toMatchObject({ kind: 'SignedOut' })
    expect(h.refresh).toHaveBeenCalledTimes(1)
    expect(h.halt).toHaveBeenCalledTimes(1)
  })

  test.each(['invalid_request', 'invalid_client', 'invalid_scope', 'unsupported_grant_type'])(
    '%s: refused, tokens kept, the server sentence shown, no further refresh',
    async (error) => {
      const h = setup({
        stored: expired(),
        answers: [
          { kind: 'refused', error, message: "Use this server's https address to sign in." },
        ],
      })
      await h.session.unlock()
      const e = await h.session.access('read').catch((x: unknown) => x)
      expect(e).toMatchObject({
        kind: 'SignInUnavailable',
        signIn: 'refused',
        serverMessage: "Use this server's https address to sign in.",
      })
      expect(h.session.status()).toBe('refused')
      expect(h.secure.data.has(`oa.${PID}.device`)).toBe(true)
      await h.session.access('order').catch(() => {})
      expect(h.refresh).toHaveBeenCalledTimes(1)
    },
  )

  test('gone: discovery decides between turned_off, not_offered and refused', async () => {
    const cases: [DeviceAvailability, string][] = [
      [{ kind: 'off', reason: 'turned_off' }, 'turned_off'],
      [{ kind: 'off', reason: 'server_not_ready' }, 'turned_off'],
      [{ kind: 'absent' }, 'not_offered'],
      [{ kind: 'unusable', reason: 'version' }, 'not_offered'],
      [ON, 'refused'],
    ]
    for (const [discovery, status] of cases) {
      const h = setup({ stored: expired(), answers: [{ kind: 'gone' }], discovery })
      await h.session.unlock()
      await expect(h.session.access('read')).rejects.toMatchObject({
        kind: 'SignInUnavailable',
        signIn: status,
      })
      expect(h.session.status()).toBe(status)
      expect(h.readDiscovery).toHaveBeenCalledTimes(1)
      expect(h.secure.data.has(`oa.${PID}.device`)).toBe(true)
    }
  })

  test("owner 2026-11-30: on an OpenAlgo Desktop the refusal carries the product, so it reads Desktop's sentence", async () => {
    const h = setup({
      stored: expired(),
      answers: [{ kind: 'gone' }],
      discovery: { kind: 'absent' },
      product: 'desktop',
    })
    await h.session.unlock()
    const e = await h.session.access('read').catch((x: unknown) => x)
    expect(e).toMatchObject({
      kind: 'SignInUnavailable',
      signIn: 'not_offered',
      product: 'desktop',
    })
    expect(userMessage(e as ApiError)).toBe(DESKTOP_SIGN_IN_COPY.not_offered)
    // without one (web), the error names none and reads web's
    const web = setup({
      stored: expired(),
      answers: [{ kind: 'gone' }],
      discovery: { kind: 'absent' },
    })
    await web.session.unlock()
    const w = await web.session.access('read').catch((x: unknown) => x)
    expect(userMessage(w as ApiError)).toBe(SIGN_IN_COPY.not_offered)
  })

  test('429: the next try waits for Retry-After, at least 5 s', async () => {
    const limited = new ApiError({ kind: 'RateLimited', status: 429, endpoint: 'device-sign-in' })
    const h = setup({
      stored: expired(),
      answers: [
        { kind: 'rate_limited', retryAfterS: 12, error: limited },
        { kind: 'rate_limited', retryAfterS: 1, error: limited },
      ],
    })
    await h.session.unlock()
    await expect(h.session.access('read')).rejects.toBe(limited)
    await jest.advanceTimersByTimeAsync(11 * S)
    await expect(h.session.access('read')).rejects.toBe(limited)
    expect(h.refresh).toHaveBeenCalledTimes(1)
    await jest.advanceTimersByTimeAsync(1 * S)
    await expect(h.session.access('read')).rejects.toBe(limited)
    expect(h.refresh).toHaveBeenCalledTimes(2)
    await jest.advanceTimersByTimeAsync(4 * S)
    await h.session.access('read').catch(() => {})
    expect(h.refresh).toHaveBeenCalledTimes(2)
    await jest.advanceTimersByTimeAsync(1 * S)
    await h.session.access('read')
    expect(h.refresh).toHaveBeenCalledTimes(3)
  })

  test('5xx with JSON: on demand only, 5 s doubling to 60 s', async () => {
    const e = server()
    const h = setup({
      stored: expired(),
      answers: Array.from({ length: 6 }, () => ({ kind: 'server' as const, error: e })),
    })
    await h.session.unlock()
    const gaps = [5, 10, 20, 40, 60]
    await h.session.access('read').catch(() => {})
    for (const [i, gap] of gaps.entries()) {
      await jest.advanceTimersByTimeAsync((gap - 1) * S)
      await h.session.access('read').catch(() => {})
      expect(h.refresh).toHaveBeenCalledTimes(i + 1)
      await jest.advanceTimersByTimeAsync(1 * S)
      await h.session.access('read').catch(() => {})
      expect(h.refresh).toHaveBeenCalledTimes(i + 2)
    }
    // nothing ran on its own
    await jest.advanceTimersByTimeAsync(600 * S)
    expect(h.refresh).toHaveBeenCalledTimes(6)
    expect(h.session.diagnostics().refreshFailures).toBe(6)
  })

  test('no reply: four automatic retries at +2, +5, +10 and +20 s (37 s), then on demand only', async () => {
    const h = setup({
      stored: expired(),
      answers: Array.from({ length: 5 }, () => ({ kind: 'no_reply' as const, error: network() })),
    })
    await h.session.unlock()
    await expect(h.session.access('read')).rejects.toMatchObject({ kind: 'Network' })
    const at: number[] = []
    h.refresh.mockImplementation(async () => {
      at.push(Date.now() - T0)
      return { kind: 'no_reply', error: network() }
    })
    // demand meanwhile waits for the schedule
    await h.session.access('read').catch(() => {})
    await jest.advanceTimersByTimeAsync(60 * S)
    expect(at).toEqual([2 * S, 7 * S, 17 * S, 37 * S])
    // after them, only a demand refreshes
    await jest.advanceTimersByTimeAsync(600 * S)
    expect(at).toHaveLength(4)
    await h.session.access('read').catch(() => {})
    expect(at).toHaveLength(5)
  })

  test('a lost answer recovered by the retry grace: one retry, the device stays signed in', async () => {
    const fake = fakeDeviceAuth({ origin: ORIGIN, now: () => Date.now() })
    const first = fake.signIn()
    const secure = memoryKV()
    const kv = memoryKV()
    const store = createTokenStore(secure, kv, PID)
    await store.save({
      refresh: first.refresh_token,
      access: first.access_token,
      expiresInS: 900,
      receivedAt: T0 - 901 * S,
    })
    const leave = jest.fn()
    const session = createDeviceSession({
      store,
      wire: createDeviceWire({ fetch: fake.fetch, now: () => Date.now() }),
      endpoints: () => E,
      scopes: () => E.scopes,
      readDiscovery: async () => ON,
      deviceName: () => 'Pixel 8',
      signedOut: { halt: jest.fn(), notice: async () => {}, leave },
      now: () => Date.now(),
    })
    await session.unlock()
    fake.control.loseNextRefreshReply = true
    await expect(session.access('read')).rejects.toMatchObject({ kind: 'Network' })
    await jest.advanceTimersByTimeAsync(2 * S)
    expect(fake.stats.refreshes).toBe(2)
    expect(await session.access('read')).toMatch(/^ey/)
    expect(leave).not.toHaveBeenCalled()
    expect(fake.grants()[0]?.revoked).toBe(false)
  })
})

describe('two fresh rejections (design 8.3)', () => {
  test('refused, requests fail fast, and no third refresh', async () => {
    const h = setup()
    await h.session.unlock()
    await jest.advanceTimersByTimeAsync(120 * S)
    const t1 = await h.session.access('read')
    // t1 is two minutes old: not fresh
    const t2 = await h.session.rejected(t1)
    const t3 = await h.session.rejected(t2) // fresh: one
    expect(h.refresh).toHaveBeenCalledTimes(2)
    await expect(h.session.rejected(t3)).rejects.toMatchObject({
      kind: 'SignInUnavailable',
      signIn: 'refused',
    })
    expect(h.session.status()).toBe('refused')
    await expect(h.session.access('read')).rejects.toMatchObject({ kind: 'SignInUnavailable' })
    await jest.advanceTimersByTimeAsync(3_600 * S)
    await h.session.access('order').catch(() => {})
    expect(h.refresh).toHaveBeenCalledTimes(2)
    expect(h.secure.data.has(`oa.${PID}.device`)).toBe(true)
  })

  test('a token the server accepted resets the count', async () => {
    const h = setup()
    await h.session.unlock()
    const t1 = await h.session.access('read')
    const t2 = await h.session.rejected(t1) // fresh: one
    h.session.accepted(t2)
    const t3 = await h.session.rejected(t2) // fresh: one again
    expect(t3).not.toBe(t2)
    expect(h.session.status()).toBe('ok')
  })

  const limited = () =>
    new ApiError({ kind: 'RateLimited', status: 429, endpoint: 'device-sign-in' })
  test.each([
    ['no reply', (): RefreshResult => ({ kind: 'no_reply', error: network() }), 'Network'],
    [
      'a 429',
      (): RefreshResult => ({ kind: 'rate_limited', retryAfterS: 5, error: limited() }),
      'RateLimited',
    ],
    ['a 5xx', (): RefreshResult => ({ kind: 'server', error: server() }), 'Server'],
  ])(
    'one fresh token refused again after its refresh failed (%s) counts once',
    async (_, failed, kind) => {
      const h = setup({ answers: [failed()] })
      await h.session.unlock()
      const t1 = await h.session.access('read')
      // fresh: one, and its refresh fails
      await expect(h.session.rejected(t1)).rejects.toMatchObject({ kind })
      // a poll sent before that 401 gets its own 401 for the same token
      await expect(h.session.rejected(t1)).rejects.toMatchObject({ kind })
      expect(h.session.status()).toBe('ok')
      expect(h.refresh).toHaveBeenCalledTimes(1)
      await jest.advanceTimersByTimeAsync(60 * S)
      const t2 = await h.session.access('read')
      expect(t2).not.toBe(t1)
      expect(h.refresh).toHaveBeenCalledTimes(2)
      expect(h.session.status()).toBe('ok')
      expect(getLogLines().join('\n')).not.toMatch(/two fresh tokens/)
    },
  )

  test('one fresh token refused again after no reply keeps the automatic retries', async () => {
    const h = setup({ answers: [{ kind: 'no_reply', error: network() }] })
    await h.session.unlock()
    const t1 = await h.session.access('read')
    await h.session.rejected(t1).catch(() => {})
    await h.session.rejected(t1).catch(() => {})
    // the +2 s retry runs on its own, inside the server's 60 s grace
    await jest.advanceTimersByTimeAsync(2 * S)
    expect(h.refresh).toHaveBeenCalledTimes(2)
    expect(h.sent).toEqual([h.stored?.refresh, h.stored?.refresh])
    expect(h.session.status()).toBe('ok')
    expect(await h.session.access('read')).not.toBe(t1)
  })

  test('a token the live feed refused first still counts when REST refuses it', async () => {
    const h = setup({ answers: [{ kind: 'no_reply', error: network() }] })
    await h.session.unlock()
    const t1 = await h.session.access('read')
    await h.session.socketToken({ after: t1 }).catch(() => {})
    await h.session.rejected(t1).catch(() => {}) // fresh: one
    await jest.advanceTimersByTimeAsync(2 * S)
    const t2 = await h.session.access('read')
    expect(t2).not.toBe(t1)
    await expect(h.session.rejected(t2)).rejects.toMatchObject({
      kind: 'SignInUnavailable',
      signIn: 'refused',
    })
    expect(h.refresh).toHaveBeenCalledTimes(2)
  })
})

describe('the statuses of 10.2 and "Try again"', () => {
  test('retrySignIn reads discovery and, when on, refreshes once', async () => {
    const h = setup({
      stored: {
        refresh: fakeRefreshToken(),
        access: fakeAccessToken(),
        expiresInS: 900,
        receivedAt: T0 - 901 * S,
      },
      answers: [{ kind: 'gone' }],
      discovery: { kind: 'off', reason: 'turned_off' },
    })
    await h.session.unlock()
    await h.session.access('read').catch(() => {})
    expect(h.session.status()).toBe('turned_off')
    await h.session.retrySignIn()
    expect(h.session.status()).toBe('turned_off')
    expect(h.refresh).toHaveBeenCalledTimes(1)
    h.readDiscovery.mockResolvedValue(ON)
    await h.session.retrySignIn()
    expect(h.session.status()).toBe('ok')
    expect(h.refresh).toHaveBeenCalledTimes(2)
    expect(await h.session.access('read')).toMatch(/^ey/)
  })
})

describe('confirmRevocation (a 4403 close)', () => {
  test('signed out only when the refresh says invalid_grant', async () => {
    const a = setup({ answers: [{ kind: 'invalid_grant' }] })
    await a.session.unlock()
    expect(await a.session.confirmRevocation()).toBe('signed_out')
    expect(a.leave).toHaveBeenCalledTimes(1)
    const b = setup()
    await b.session.unlock()
    expect(await b.session.confirmRevocation()).toBe('ok')
    expect(b.leave).not.toHaveBeenCalled()
    const c = setup({ answers: [{ kind: 'no_reply', error: network() }] })
    await c.session.unlock()
    expect(await c.session.confirmRevocation()).toBe('unknown')
  })
})

describe('leave: the app ends the sign-in itself (design 12.3, 12.4)', () => {
  const expired = () => ({
    refresh: fakeRefreshToken(),
    access: fakeAccessToken(),
    expiresInS: 900,
    receivedAt: T0 - 901 * S,
  })

  test('nothing the revocation sets off signs out, and no refresh starts', async () => {
    const h = setup({ answers: [{ kind: 'invalid_grant' }] })
    await h.session.unlock()
    const token = h.stored?.access ?? ''
    h.session.leave()
    expect(h.session.isLeaving()).toBe(true)
    // a 4403 close, a REST 401 on a read in flight, an order's 401, a new request
    expect(await h.session.confirmRevocation()).toBe('signed_out')
    await expect(h.session.rejected(token)).rejects.toMatchObject({ kind: 'SignedOut' })
    await expect(h.session.requestAuth.rejected(token)).rejects.toMatchObject({
      kind: 'SignedOut',
    })
    await expect(h.session.access('read')).rejects.toMatchObject({ kind: 'SignedOut' })
    await expect(h.session.socketToken()).rejects.toMatchObject({ kind: 'SignedOut' })
    await h.session.retrySignIn()
    await jest.advanceTimersByTimeAsync(60 * S)
    expect(h.refresh).not.toHaveBeenCalled()
    expect(h.order).toEqual([])
    expect(h.leave).not.toHaveBeenCalled()
    // the revocation still gets the refresh token
    expect(await h.session.refreshToken()).toBe(h.stored?.refresh)
  })

  test('a refresh already in flight is stored, and the revocation takes its token', async () => {
    let answer: (r: RefreshResult) => void = () => {}
    const h = setup({ stored: expired(), answers: [() => new Promise((r) => (answer = r))] })
    await h.session.unlock()
    void h.session.access('read').catch(() => {})
    await jest.advanceTimersByTimeAsync(0)
    h.session.leave()
    const token = h.session.refreshToken()
    const next = okAnswer()
    if (next.kind !== 'ok') throw new Error('an ok answer')
    answer(next)
    expect(await token).toBe(next.tokens.refreshToken)
    expect(h.writes[0]?.refresh).toBe(next.tokens.refreshToken)
    expect(h.refresh).toHaveBeenCalledTimes(1)
  })

  test('an invalid_grant already in flight signs nothing out', async () => {
    let answer: (r: RefreshResult) => void = () => {}
    const h = setup({ stored: expired(), answers: [() => new Promise((r) => (answer = r))] })
    await h.session.unlock()
    const req = h.session.access('read').catch((e: unknown) => e)
    await jest.advanceTimersByTimeAsync(0)
    h.session.leave()
    answer({ kind: 'invalid_grant' })
    expect(await req).toMatchObject({ kind: 'SignedOut' })
    expect(h.order).toEqual([])
    expect(h.leave).not.toHaveBeenCalled()
    expect(h.session.isSignedOut()).toBe(false)
  })

  test('stay: the sign-in works again, and the server’s word on it is heard again', async () => {
    const h = setup({ answers: [{ kind: 'invalid_grant' }] })
    await h.session.unlock()
    h.session.leave()
    h.session.stay()
    expect(h.session.isLeaving()).toBe(false)
    expect(await h.session.access('read')).toBe(h.stored?.access)
    expect(await h.session.confirmRevocation()).toBe('signed_out')
    expect(h.order).toEqual(['halt', 'notice', 'leave'])
  })
})

describe('wipe and the revocation token', () => {
  test('a refresh in flight during a wipe is not stored', async () => {
    let answer: (r: RefreshResult) => void = () => {}
    const h = setup({
      stored: {
        refresh: fakeRefreshToken(),
        access: fakeAccessToken(),
        expiresInS: 900,
        receivedAt: T0 - 901 * S,
      },
      answers: [() => new Promise((r) => (answer = r))],
    })
    await h.session.unlock()
    const req = h.session.access('read').catch((e: unknown) => e)
    await jest.advanceTimersByTimeAsync(0)
    await h.session.wipe()
    answer(okAnswer())
    expect(await req).toMatchObject({ kind: 'AuthRetry' })
    expect(h.secure.data.has(`oa.${PID}.device`)).toBe(false)
    expect(h.kv.data.has(`oa.${PID}.hasDevice`)).toBe(false)
  })

  test('the revocation waits for a refresh in flight and takes its token', async () => {
    let answer: (r: RefreshResult) => void = () => {}
    const h = setup({
      stored: {
        refresh: fakeRefreshToken(),
        access: fakeAccessToken(),
        expiresInS: 900,
        receivedAt: T0 - 901 * S,
      },
      answers: [() => new Promise((r) => (answer = r))],
    })
    await h.session.unlock()
    void h.session.access('read')
    await jest.advanceTimersByTimeAsync(0)
    const token = h.session.refreshToken()
    const next = okAnswer()
    answer(next)
    expect(await token).toBe(next.kind === 'ok' ? next.tokens.refreshToken : '')
  })
})

test('a narrower scope answer updates the profile (view only)', async () => {
  const h = setup({
    stored: {
      refresh: fakeRefreshToken(),
      access: fakeAccessToken(),
      expiresInS: 900,
      receivedAt: T0 - 901 * S,
    },
    answers: [okAnswer(900, ['read:market', 'read:account'])],
  })
  await h.session.unlock()
  await h.session.access('read')
  expect(h.scopes()).toEqual(['read:market', 'read:account'])
})

test('requestAuth refuses unsent what the grant does not allow', async () => {
  const h = setup({
    stored: {
      refresh: fakeRefreshToken(),
      access: fakeAccessToken(),
      expiresInS: 900,
      receivedAt: T0 - 901 * S,
    },
    answers: [okAnswer(900, ['read:market', 'read:account'])],
  })
  await h.session.unlock()
  const { token } = await h.session.requestAuth.credential('funds', { order: false })
  await expect(
    h.session.requestAuth.credential('placeorder', { order: true }),
  ).rejects.toMatchObject({ kind: 'NotPermitted', status: 0 })
  expect(await h.session.requestAuth.credential('funds', { order: false })).toEqual({
    kind: 'bearer',
    token,
  })
})

test('no log line carries a token', async () => {
  const h = setup({
    stored: {
      refresh: fakeRefreshToken(),
      access: fakeAccessToken(),
      expiresInS: 900,
      receivedAt: T0 - 901 * S,
    },
    answers: [okAnswer(), { kind: 'invalid_grant' }],
  })
  await h.session.unlock()
  const t = await h.session.access('read')
  await jest.advanceTimersByTimeAsync(900 * S)
  await h.session.access('read').catch(() => {})
  const all = getLogLines().join('\n')
  expect(all).not.toContain(t)
  expect(all).not.toMatch(/oadr_|eyJ/)
})
