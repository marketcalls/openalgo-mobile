// The device-code poll (design 5.4, RFC 8628 section 3.5), pure over an injected poll, clock and
// timer so the screens, the tests and the compat suite run the same loop. One poll in flight at a
// time, never sooner than `interval` after the last one was sent; slow_down adds 5 s (at most
// 60), a 429 doubles it; no reply keeps polling ("Still trying") until the code expires; a ban
// stops. Abort ends it at once: nothing is sent after it, and an answer still in flight is
// dropped. The device code is never stored, logged or reported.
import type { DeviceAuthorization, PollResult, TokenSet } from '~/core/auth/contract'
import { ApiError } from '~/core/http/errors'
import type { SetTimer } from '~/core/http/scheduler'

/** `retrying` while polls get no usable answer: "Can't reach the server. Still trying…". */
export type PollStatus = 'waiting' | 'retrying'

export type PollOutcome =
  | { kind: 'approved'; tokens: TokenSet }
  | { kind: 'denied' }
  /** `expired_token`, `invalid_grant` on the code, or the deadline. */
  | { kind: 'expired' }
  | { kind: 'refused'; error: string; message: string | null }
  | { kind: 'gone' }
  | { kind: 'banned'; error: ApiError }
  | { kind: 'aborted' }

export type DevicePollDeps = {
  authorization: DeviceAuthorization
  poll: (deviceCode: string) => Promise<PollResult>
  /** The wall clock (ms), the one `authorization.receivedAt` was read on. */
  now: () => number
  setTimer: SetTimer
  signal: AbortSignal
  onStatus?: (s: PollStatus) => void
}

export type DevicePoll = {
  done: Promise<PollOutcome>
  /** The app is in the foreground again: a poll that is due goes at once (timers may have slept). */
  resume(): void
}

export const MAX_INTERVAL_S = 60
const SLOW_DOWN_S = 5

const asApiError = (e: unknown) =>
  e instanceof ApiError ? e : new ApiError({ kind: 'Network', status: 0, endpoint: 'device-token' })

export function startDevicePoll(d: DevicePollDeps): DevicePoll {
  const a = d.authorization
  const deadline = a.receivedAt + a.expiresInS * 1000
  let interval = Math.max(1, a.intervalS)
  /** Wakes the current wait if it is due; null while a poll is in flight. */
  let wake: (() => void) | null = null

  const aborted = new Promise<'aborted'>((resolve) => {
    if (d.signal.aborted) resolve('aborted')
    else d.signal.addEventListener('abort', () => resolve('aborted'), { once: true })
  })

  /** Until `at` on the clock, the abort, or a resume() at or after `at`. */
  const waitUntil = (at: number) =>
    new Promise<void>((resolve) => {
      let cancel = () => {}
      let over = false
      const finish = () => {
        if (over) return
        over = true
        cancel()
        wake = null
        resolve()
      }
      cancel = d.setTimer(finish, Math.max(0, at - d.now()))
      wake = () => {
        if (d.now() >= at) finish()
      }
      void aborted.then(finish)
    })

  const loop = async (): Promise<PollOutcome> => {
    let last = a.receivedAt
    for (;;) {
      const next = last + interval * 1000
      if (d.now() < Math.min(next, deadline)) await waitUntil(Math.min(next, deadline))
      if (d.signal.aborted) return { kind: 'aborted' }
      if (d.now() >= deadline) return { kind: 'expired' }
      if (d.now() < next) continue

      last = d.now()
      const sent = d.poll(a.deviceCode).catch(
        (e): PollResult => ({
          kind: 'failed',
          error: asApiError(e),
        }),
      )
      const r = await Promise.race([sent, aborted])
      if (r === 'aborted' || d.signal.aborted) return { kind: 'aborted' }

      switch (r.kind) {
        case 'pending':
          d.onStatus?.('waiting')
          break
        case 'slow_down':
          interval = Math.min(MAX_INTERVAL_S, Math.max(interval + SLOW_DOWN_S, r.intervalS))
          d.onStatus?.('waiting')
          break
        case 'approved':
          return { kind: 'approved', tokens: r.tokens }
        case 'denied':
          return { kind: 'denied' }
        case 'expired':
          return { kind: 'expired' }
        case 'refused':
          return { kind: 'refused', error: r.error, message: r.message }
        case 'gone':
          return { kind: 'gone' }
        case 'failed':
          if (r.error.kind === 'IpBanned') return { kind: 'banned', error: r.error }
          if (r.error.kind === 'RateLimited') {
            interval = Math.min(MAX_INTERVAL_S, interval * 2)
            d.onStatus?.('waiting')
          } else d.onStatus?.('retrying')
          break
      }
    }
  }

  return { done: loop(), resume: () => wake?.() }
}
