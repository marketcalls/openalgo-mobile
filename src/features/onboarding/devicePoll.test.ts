import type { DeviceAuthorization, PollResult, TokenSet } from '~/core/auth/contract'
import { ApiError, type ApiErrorKind } from '~/core/http/errors'
import { type PollOutcome, type PollStatus, startDevicePoll } from './devicePoll'

const T0 = Date.UTC(2026, 10, 28, 10, 0)
// built at run time: no token-shaped literal is committed
const TOKENS: TokenSet = {
  accessToken: ['h', 'p', 's'].join('.'),
  refreshToken: `r-${'x'.repeat(8)}`,
  expiresInS: 900,
  scopes: ['read:market', 'read:account', 'write:orders'],
  deviceId: 'dev-1',
  receivedAt: T0,
}

const authz = (o: Partial<DeviceAuthorization> = {}): DeviceAuthorization => ({
  deviceCode: `dc-${'y'.repeat(8)}`,
  userCode: 'BDKF-QRTW',
  verificationUri: 'http://192.168.1.20:5000/device',
  verificationUriComplete: 'http://192.168.1.20:5000/device?user_code=BDKF-QRTW',
  expiresInS: 600,
  intervalS: 5,
  receivedAt: T0,
  ...o,
})

const failed = (kind: ApiErrorKind, status = 0): PollResult => ({
  kind: 'failed',
  error: new ApiError({ kind, status, endpoint: 'device-token' }),
})

const timer = (fn: () => void, ms: number) => {
  const h = setTimeout(fn, ms)
  return () => clearTimeout(h)
}

/** A poll loop over a scripted server; each answer is used once, then the last one repeats. */
function run(answers: (PollResult | (() => Promise<PollResult>))[], o: Partial<Opts> = {}) {
  const sent: number[] = []
  const statuses: PollStatus[] = []
  const ctl = new AbortController()
  let i = 0
  const poll = jest.fn(async (code: string) => {
    expect(code).toBe(o.authorization?.deviceCode ?? authz().deviceCode)
    sent.push(Date.now() - T0)
    const a = answers[Math.min(i++, answers.length - 1)]
    if (!a) throw new Error('no answer')
    return typeof a === 'function' ? a() : a
  })
  const p = startDevicePoll({
    authorization: o.authorization ?? authz(),
    poll,
    now: () => Date.now(),
    setTimer: o.setTimer ?? timer,
    signal: ctl.signal,
    onStatus: (s) => statuses.push(s),
  })
  let outcome: PollOutcome | null = null
  void p.done.then((r) => {
    outcome = r
  })
  return { p, poll, sent, statuses, ctl, outcome: () => outcome }
}
type Opts = { authorization: DeviceAuthorization; setTimer: typeof timer }

beforeEach(() => jest.useFakeTimers({ now: T0 }))
afterEach(() => jest.useRealTimers())

test('pending waits the interval after each poll is sent, one poll in flight at a time', async () => {
  const r = run([{ kind: 'pending' }])
  await jest.advanceTimersByTimeAsync(4999)
  expect(r.sent).toEqual([])
  await jest.advanceTimersByTimeAsync(1)
  expect(r.sent).toEqual([5000])
  await jest.advanceTimersByTimeAsync(10_000)
  expect(r.sent).toEqual([5000, 10_000, 15_000])
  expect(r.statuses.every((s) => s === 'waiting')).toBe(true)
  expect(r.outcome()).toBeNull()
})

test('a slow answer is waited for, and the next poll goes an interval after the last was sent', async () => {
  let answer: (v: PollResult) => void = () => {}
  const slow = () =>
    new Promise<PollResult>((resolve) => {
      answer = resolve
    })
  const r = run([slow, { kind: 'pending' }])
  await jest.advanceTimersByTimeAsync(5000)
  expect(r.sent).toEqual([5000])
  // 8 s in flight: nothing else is sent meanwhile
  await jest.advanceTimersByTimeAsync(8000)
  expect(r.sent).toEqual([5000])
  answer({ kind: 'pending' })
  await jest.advanceTimersByTimeAsync(0)
  // due since 10 s: sent at once on the answer, never two at a time
  expect(r.sent).toEqual([5000, 13_000])
  await jest.advanceTimersByTimeAsync(5000)
  expect(r.sent).toEqual([5000, 13_000, 18_000])
})

test('the interval is at least 1 s', async () => {
  const r = run([{ kind: 'pending' }], { authorization: authz({ intervalS: 0 }) })
  await jest.advanceTimersByTimeAsync(3000)
  expect(r.sent).toEqual([1000, 2000, 3000])
})

test('slow_down grows the interval by 5 s, takes a larger server interval, and caps at 60 s', async () => {
  const r = run([
    { kind: 'slow_down', intervalS: 10 }, // 5 -> 10
    { kind: 'slow_down', intervalS: 5 }, // 10 -> 15 (a smaller server value never shrinks it)
    { kind: 'slow_down', intervalS: 40 }, // 15 -> 40
    { kind: 'slow_down', intervalS: 45 }, // 40 -> 45
    { kind: 'slow_down', intervalS: 0 }, // 45 -> 50
    { kind: 'slow_down', intervalS: 90 }, // 50 -> 60, the cap
    { kind: 'slow_down', intervalS: 0 }, // stays 60
    { kind: 'pending' },
  ])
  await jest.advanceTimersByTimeAsync(5000 + 10_000 + 15_000 + 40_000 + 45_000 + 50_000 + 60_000)
  const gaps = r.sent.map((t, k) => t - (r.sent[k - 1] ?? 0))
  expect(gaps).toEqual([5000, 10_000, 15_000, 40_000, 45_000, 50_000, 60_000])
  await jest.advanceTimersByTimeAsync(60_000)
  expect((r.sent.at(-1) ?? 0) - (r.sent.at(-2) ?? 0)).toBe(60_000)
})

test('the deadline ends in expired, with no further poll', async () => {
  const r = run([{ kind: 'pending' }], { authorization: authz({ expiresInS: 12 }) })
  await jest.advanceTimersByTimeAsync(11_999)
  expect(r.sent).toEqual([5000, 10_000])
  expect(r.outcome()).toBeNull()
  await jest.advanceTimersByTimeAsync(1)
  expect(r.outcome()).toEqual({ kind: 'expired' })
  await jest.advanceTimersByTimeAsync(60_000)
  expect(r.sent).toEqual([5000, 10_000])
})

test('the deadline counts from when the code arrived, not from when the loop started', async () => {
  jest.setSystemTime(T0 + 9000)
  const r = run([{ kind: 'pending' }], { authorization: authz({ expiresInS: 12 }) })
  // the first poll was due at 5 s: sent at once
  await jest.advanceTimersByTimeAsync(0)
  expect(r.sent).toEqual([9000])
  await jest.advanceTimersByTimeAsync(3000)
  expect(r.outcome()).toEqual({ kind: 'expired' })
  expect(r.sent).toEqual([9000])
})

test.each([
  ['approved', { kind: 'approved', tokens: TOKENS }, { kind: 'approved', tokens: TOKENS }],
  ['denied', { kind: 'denied' }, { kind: 'denied' }],
  ['expired', { kind: 'expired' }, { kind: 'expired' }],
  [
    'refused',
    { kind: 'refused', error: 'invalid_client', message: null },
    { kind: 'refused', error: 'invalid_client', message: null },
  ],
  ['gone', { kind: 'gone' }, { kind: 'gone' }],
] as const)('%s ends the loop', async (_, answer, outcome) => {
  const r = run([{ kind: 'pending' }, answer as PollResult])
  await jest.advanceTimersByTimeAsync(10_000)
  expect(r.outcome()).toEqual(outcome)
  await jest.advanceTimersByTimeAsync(60_000)
  expect(r.sent).toEqual([5000, 10_000])
})

test.each([
  ['no reply', 'Network'],
  ['a server error', 'Server'],
] as const)('%s keeps polling at the same interval, saying "Still trying"', async (_, kind) => {
  const r = run([failed(kind), failed(kind), { kind: 'pending' }])
  await jest.advanceTimersByTimeAsync(5000)
  expect(r.statuses).toEqual(['retrying'])
  await jest.advanceTimersByTimeAsync(10_000)
  expect(r.sent).toEqual([5000, 10_000, 15_000])
  expect(r.statuses).toEqual(['retrying', 'retrying', 'waiting'])
  expect(r.outcome()).toBeNull()
})

test('a poll that throws counts as no reply', async () => {
  const r = run([
    () => Promise.reject(new TypeError('Network request failed')),
    { kind: 'pending' },
  ])
  await jest.advanceTimersByTimeAsync(10_000)
  expect(r.statuses).toEqual(['retrying', 'waiting'])
  expect(r.sent).toEqual([5000, 10_000])
})

test('a 429 doubles the interval, up to 60 s', async () => {
  const r = run([failed('RateLimited', 429)])
  await jest.advanceTimersByTimeAsync(5000 + 10_000 + 20_000 + 40_000 + 60_000 + 60_000)
  const gaps = r.sent.map((t, k) => t - (r.sent[k - 1] ?? 0))
  expect(gaps).toEqual([5000, 10_000, 20_000, 40_000, 60_000, 60_000])
})

test('a ban stops the loop', async () => {
  const banned = failed('IpBanned', 403)
  const r = run([{ kind: 'pending' }, banned])
  await jest.advanceTimersByTimeAsync(10_000)
  expect(r.outcome()).toEqual({ kind: 'banned', error: (banned as { error: ApiError }).error })
  await jest.advanceTimersByTimeAsync(60_000)
  expect(r.sent).toEqual([5000, 10_000])
})

test('abort while waiting sends nothing more', async () => {
  const r = run([{ kind: 'pending' }])
  await jest.advanceTimersByTimeAsync(7000)
  r.ctl.abort()
  await jest.advanceTimersByTimeAsync(0)
  expect(r.outcome()).toEqual({ kind: 'aborted' })
  await jest.advanceTimersByTimeAsync(60_000)
  expect(r.sent).toEqual([5000])
})

test('abort before the first poll sends nothing at all', async () => {
  const r = run([{ kind: 'pending' }])
  r.ctl.abort()
  await jest.advanceTimersByTimeAsync(60_000)
  expect(r.sent).toEqual([])
  expect(r.outcome()).toEqual({ kind: 'aborted' })
})

test('abort during a poll ends at once and drops its answer, even an approval', async () => {
  let answer: (v: PollResult) => void = () => {}
  const r = run([
    () =>
      new Promise<PollResult>((resolve) => {
        answer = resolve
      }),
  ])
  await jest.advanceTimersByTimeAsync(5000)
  expect(r.sent).toEqual([5000])
  r.ctl.abort()
  await jest.advanceTimersByTimeAsync(0)
  expect(r.outcome()).toEqual({ kind: 'aborted' })
  answer({ kind: 'approved', tokens: TOKENS })
  await jest.advanceTimersByTimeAsync(60_000)
  expect(r.outcome()).toEqual({ kind: 'aborted' })
  expect(r.sent).toEqual([5000])
})

describe('back in the foreground', () => {
  // the OS paused JS timers while the app was away: only resume() can start a poll
  const paused = () => () => {}

  test('a due poll goes at once', async () => {
    const r = run([{ kind: 'pending' }], { setTimer: paused })
    jest.setSystemTime(T0 + 47_000)
    r.p.resume()
    await jest.advanceTimersByTimeAsync(0)
    expect(r.sent).toEqual([47_000])
    // and the next waits a full interval from then
    jest.setSystemTime(T0 + 50_000)
    r.p.resume()
    await jest.advanceTimersByTimeAsync(0)
    expect(r.sent).toEqual([47_000])
    jest.setSystemTime(T0 + 52_000)
    r.p.resume()
    await jest.advanceTimersByTimeAsync(0)
    expect(r.sent).toEqual([47_000, 52_000])
  })

  test('a poll not yet due waits', async () => {
    const r = run([{ kind: 'pending' }], { setTimer: paused })
    jest.setSystemTime(T0 + 3000)
    r.p.resume()
    await jest.advanceTimersByTimeAsync(0)
    expect(r.sent).toEqual([])
  })

  test('past the deadline it ends in expired without a poll', async () => {
    const r = run([{ kind: 'pending' }], { setTimer: paused })
    jest.setSystemTime(T0 + 601_000)
    r.p.resume()
    await jest.advanceTimersByTimeAsync(0)
    expect(r.outcome()).toEqual({ kind: 'expired' })
    expect(r.sent).toEqual([])
  })

  test('a resume while a poll is in flight sends nothing more', async () => {
    let answer: (v: PollResult) => void = () => {}
    const r = run([
      () =>
        new Promise<PollResult>((resolve) => {
          answer = resolve
        }),
      { kind: 'pending' },
    ])
    await jest.advanceTimersByTimeAsync(5000)
    jest.setSystemTime(T0 + 20_000)
    r.p.resume()
    await jest.advanceTimersByTimeAsync(0)
    expect(r.sent).toEqual([5000])
    answer({ kind: 'pending' })
    await jest.advanceTimersByTimeAsync(0)
    expect(r.sent).toEqual([5000, 20_000])
  })
})

test('nothing the loop reports holds the device code', async () => {
  const r = run([failed('Network'), { kind: 'denied' }])
  await jest.advanceTimersByTimeAsync(10_000)
  expect(JSON.stringify([r.statuses, r.outcome()])).not.toContain(authz().deviceCode)
})
