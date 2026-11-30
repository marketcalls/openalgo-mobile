// A device profile's sign-in while the app runs (design 7.2-7.5, 10). It is what the app lock
// opens: the tokens are in memory only between unlock and lock, and every caller (REST, the live
// feed, a 401, the re-auth timer) gets its access token here. One refresh is in flight at a time
// (two refreshes of one token look like a replay and sign the device out), its result is stored
// before it is used, and nothing loops: `invalid_grant` signs out, the statuses of 10.2 stop
// refreshes until the user acts, and the transient answers are bounded and demand-driven.

import type { ServerProduct } from '~/core/config/product'
import type { RequestAuth } from '~/core/http/client'
import type { ApiError as ApiErrorT } from '~/core/http/errors'
import { ApiError } from '~/core/http/errors'
import type { SetTimer } from '~/core/http/scheduler'
import { log } from '~/core/log/logger'
import type {
  DeviceAvailability,
  DeviceEndpoints,
  DeviceScope,
  SignedOutNotice,
  SignInStatus,
} from './contract'
import { refusalFor } from './scopes'
import type { StoredTokens, TokenStore } from './tokenStore'
import { type DeviceWire, SIGN_IN_ENDPOINT } from './wire'

const TAG = 'auth'

/** Refresh when less than this share of the lifetime is left (180 s of 900: the PRD's ~80 %). */
const REFRESH_AT = 0.2
/** An order needs this much left before it is sent (design 8.4)... */
const ORDER_MIN_MS = 60_000
/**
 * ...and below it waits this long at most for the refresh that gives it one, then is refused
 * unsent: an order goes out when the user sent it or not at all (ruling 3a), never when a slow
 * refresh happens to land.
 */
const ORDER_REFRESH_WAIT_MS = 5_000
/** ...and a socket this much at connect (design 9). */
const SOCKET_MIN_MS = 300_000
/** A token younger than this that the server refuses is "fresh" (design 8.3). */
const FRESH_MS = 60_000
/** After a refresh got no reply: automatic retries, inside the server's 60 s retry grace. */
const NO_REPLY_RETRIES_S = [2, 5, 10, 20] as const
const BACKOFF_START_MS = 5_000
const BACKOFF_MAX_MS = 60_000
const MIN_RETRY_AFTER_S = 5

export type Purpose = 'read' | 'order' | 'socket'

export type SessionDeps = {
  store: Pick<TokenStore, 'load' | 'write' | 'clear' | 'forget'>
  wire: Pick<DeviceWire, 'refresh'>
  /** The profile's validated endpoints. */
  endpoints: () => DeviceEndpoints
  /** The scopes the profile holds for this device. */
  scopes: () => readonly DeviceScope[]
  /** A refresh answered with other (narrower) scopes: the profile keeps them. */
  onScopes?: (scopes: readonly DeviceScope[]) => void
  /** One discovery read at the profile's origin (a refresh found the token endpoint gone). */
  readDiscovery: () => Promise<DeviceAvailability>
  deviceName: () => string
  /**
   * The server's product: a refusal carries it, so its sentence is that product's (owner
   * 2026-11-30: never web's floor on an OpenAlgo Desktop). None: web.
   */
  product?: () => ServerProduct
  /** Design 10.1, steps 1, 3 and 4 (the session itself deletes the tokens, step 2). */
  signedOut: {
    /** Stop the feed and halt the scheduler: queued requests fail with `e`. */
    halt(e: ApiErrorT): void
    notice(n: SignedOutNotice): Promise<void>
    /** The session goes to onboarding: the app group unmounts. */
    leave(): void
  }
  /** A refresh met a ban: all traffic stops (the services container's guard). */
  onBan?: (e: ApiErrorT) => void
  now: () => number
  setTimer?: SetTimer
}

const defaultTimer: SetTimer = (fn, ms) => {
  const h = setTimeout(fn, ms)
  return () => clearTimeout(h)
}

const signedOutError = () =>
  new ApiError({ kind: 'SignedOut', status: 400, endpoint: SIGN_IN_ENDPOINT })
/** The app is signing this device out itself: nothing is sent meanwhile. */
const leavingError = () =>
  new ApiError({ kind: 'SignedOut', status: 0, endpoint: SIGN_IN_ENDPOINT })
/** No token in memory: the app is locked (no request runs then) or the sign-in was wiped. */
const lockedError = () => new ApiError({ kind: 'AuthRetry', status: 0, endpoint: SIGN_IN_ENDPOINT })

const isKind = (e: unknown, kind: ApiErrorT['kind']) => e instanceof ApiError && e.kind === kind

export function createDeviceSession(d: SessionDeps) {
  const setTimer = d.setTimer ?? defaultTimer
  let pair: StoredTokens | null = null
  let unlocked = false
  let inflight: Promise<StoredTokens> | null = null
  /** Bumped by wipe(): a refresh that started before it must not store its result. */
  let generation = 0
  let signedOut = false
  /**
   * The app is ending this sign-in itself (Account's sign-out): the server's revocation closes
   * the socket 4403 and refuses the tokens before it answers, and none of that may sign the phone
   * out under the user's own sign-out (design 12.3, 12.4).
   */
  let leaving = false
  let status: SignInStatus = 'ok'
  let statusMessage: string | null = null
  /** An access token the server refused: never offered again. */
  let refusedAccess: string | null = null
  let freshRejections = 0
  /** The last token a REST 401 counted as fresh: each token counts once. */
  let countedAccess: string | null = null
  /** Refreshes in a row that got no answer (no reply, a 5xx, a 429): diagnostics. */
  let failures = 0
  /** On-demand failures since the last success, for the 5 s to 60 s backoff. */
  let demandFailures = 0
  /** Automatic retries used since a refresh got no reply. */
  let noReplyRetries = 0
  /** No on-demand refresh before this (a 429's Retry-After, the backoff, a pending retry). */
  let blockedUntil = 0
  let lastError: ApiErrorT | null = null
  let cancelRetry: (() => void) | null = null
  let lastRefreshAt: number | null = null
  /** The last rotation could not be stored: it is stored again before the next refresh. */
  let unsaved = false
  /**
   * While locked, a rotation the store has not taken: memory keeps it until a write lands, and the
   * next unlock uses it, or that unlock would present a refresh token the server has already
   * replaced (design 7.2, 7.4). No request can use it while locked.
   */
  let pending: StoredTokens | null = null
  /** The lock's last try to store `pending`; the unlock, a wipe and a sign-out wait for it. */
  let lockWrite: Promise<void> | null = null
  const listeners = new Set<() => void>()

  const emit = () => {
    for (const fn of [...listeners]) fn()
  }

  const lifetimeMs = (p: StoredTokens) => p.expiresInS * 1000
  /** On the wall clock, which keeps counting through sleep; a clock set back is expired. */
  function validFor(p: StoredTokens): number {
    if (p.access === null || p.access === refusedAccess) return 0
    const t = d.now()
    if (t < p.receivedAt) return 0
    return lifetimeMs(p) - (t - p.receivedAt)
  }
  // Floors that a fresh token always meets, even one the server made shorter than them.
  const minFor = (p: StoredTokens, purpose: Purpose) =>
    purpose === 'read'
      ? 0
      : Math.min(purpose === 'order' ? ORDER_MIN_MS : SOCKET_MIN_MS, lifetimeMs(p) * 0.8)
  const usable = (
    p: StoredTokens | null,
    purpose: Purpose,
  ): p is StoredTokens & { access: string } =>
    p !== null && p.access !== null && validFor(p) > minFor(p, purpose)
  const due = (p: StoredTokens) => validFor(p) <= lifetimeMs(p) * REFRESH_AT

  function setStatus(next: SignInStatus, message: string | null = null) {
    if (next === status && message === statusMessage) return
    status = next
    statusMessage = message
    if (next !== 'ok') stopRetries()
    log.info(TAG, `sign-in ${next}`)
    emit()
  }

  function unavailable(): ApiErrorT {
    return new ApiError({
      kind: 'SignInUnavailable',
      status: 0,
      endpoint: SIGN_IN_ENDPOINT,
      signIn: status === 'ok' ? 'refused' : status,
      serverMessage: statusMessage ?? undefined,
      ...(d.product ? { product: d.product() } : {}),
    })
  }

  /** Why no token can be had right now, or null. */
  function blocked(): ApiErrorT | null {
    if (signedOut) return signedOutError()
    if (leaving) return leavingError()
    if (status !== 'ok') return unavailable()
    if (!unlocked || pair === null) return lockedError()
    return null
  }

  function stopRetries() {
    cancelRetry?.()
    cancelRetry = null
  }

  /** One more try to store `pending`, after any earlier one (writes land in the order asked). */
  function storePending(): void {
    if (pending === null) return
    const gen = generation
    const before = lockWrite
    const w: Promise<void> = (async () => {
      await before
      const p = pending
      if (p === null || gen !== generation) return
      try {
        await d.store.write(p)
        if (gen === generation && pending === p) pending = null
      } catch (e) {
        log.warn(TAG, 'could not store the renewed sign-in while locked; it is kept in memory', e)
      }
    })().finally(() => {
      if (lockWrite === w) lockWrite = null
    })
    lockWrite = w
  }

  function block(ms: number, e: ApiErrorT) {
    blockedUntil = d.now() + ms
    lastError = e
  }

  const backoff = (n: number) =>
    Math.min(BACKOFF_MAX_MS, BACKOFF_START_MS * 2 ** Math.max(0, n - 1))

  /** No reply: the server may have rotated without our hearing. Retry while its grace lasts. */
  function noReply(e: ApiErrorT) {
    failures++
    if (noReplyRetries >= NO_REPLY_RETRIES_S.length) {
      demandFailures++
      block(backoff(demandFailures), e)
      return
    }
    const delay = (NO_REPLY_RETRIES_S[noReplyRetries] ?? 20) * 1000
    noReplyRetries++
    // On-demand callers wait for the scheduled retry instead of crowding the grace.
    block(delay, e)
    stopRetries()
    cancelRetry = setTimer(() => {
      cancelRetry = null
      if (!unlocked || signedOut || leaving || status !== 'ok') return
      void start().catch(() => {})
    }, delay)
  }

  async function signOut(): Promise<void> {
    // Leaving: the app's own sign-out deletes the tokens; the server's word changes nothing.
    if (signedOut || leaving) return
    signedOut = true
    stopRetries()
    const name = d.deviceName()
    log.warn(TAG, 'the server ended this sign-in: signed out')
    // 1. the feed and every queued request stop
    try {
      d.signedOut.halt(signedOutError())
    } catch (e) {
      log.warn(TAG, 'could not stop the services', e)
    }
    // 2. the tokens and the marker go (no revoke: the server already ended it)
    pair = null
    pending = null
    unlocked = false
    unsaved = false
    await lockWrite
    try {
      await d.store.forget()
    } catch (e) {
      log.warn(TAG, 'could not delete the tokens', e)
    }
    // 3. the notice for the signed-out screen
    try {
      await d.signedOut.notice({ reason: 'revoked', deviceName: name, at: d.now() })
    } catch (e) {
      log.warn(TAG, 'could not store the signed-out notice', e)
    }
    emit()
    // 4. onboarding
    d.signedOut.leave()
  }

  /** The status a refresh endpoint that is gone means, by one discovery read (design 7.4). */
  async function explainGone(): Promise<ApiErrorT> {
    const a = await d.readDiscovery().catch(
      (): DeviceAvailability => ({
        kind: 'unknown',
        error: new ApiError({ kind: 'Network', status: 0, endpoint: SIGN_IN_ENDPOINT }),
      }),
    )
    if (a.kind === 'unknown') {
      failures++
      demandFailures++
      block(backoff(demandFailures), a.error)
      return a.error
    }
    setStatus(a.kind === 'off' ? 'turned_off' : a.kind === 'on' ? 'refused' : 'not_offered')
    return unavailable()
  }

  async function run(p: StoredTokens): Promise<StoredTokens> {
    const gen = generation
    if (unsaved) {
      try {
        await d.store.write(p)
        unsaved = false
      } catch {}
    }
    const r = await d.wire.refresh(d.endpoints(), p.refresh)
    if (gen !== generation) throw lockedError()
    switch (r.kind) {
      case 'ok': {
        const next: StoredTokens = {
          refresh: r.tokens.refreshToken,
          access: r.tokens.accessToken,
          expiresInS: r.tokens.expiresInS,
          receivedAt: r.tokens.receivedAt,
        }
        // Store first: a rotation used but lost would sign the device out at the next start.
        let stored = false
        try {
          await d.store.write(next)
          stored = true
          unsaved = false
        } catch (e) {
          unsaved = true
          log.warn(TAG, 'could not store the renewed sign-in; it is kept in memory', e)
        }
        if (gen !== generation) {
          // Wiped while the write ran: the write may have put the tokens back.
          await d.store.clear().catch(() => {})
          throw lockedError()
        }
        if (unlocked) pair = next
        // Locked meanwhile: stored, it leaves memory (and replaces any pair the lock kept);
        // refused, memory keeps it for the unlock, and this refresh's end tries the write again.
        else pending = stored ? null : next
        failures = 0
        demandFailures = 0
        noReplyRetries = 0
        blockedUntil = 0
        lastError = null
        stopRetries()
        lastRefreshAt = d.now()
        const scopes = r.tokens.scopes
        const had = d.scopes()
        if (scopes.length > 0 && scopes.join(' ') !== had.join(' ')) d.onScopes?.(scopes)
        emit()
        return next
      }
      case 'invalid_grant': {
        await signOut()
        throw signedOutError()
      }
      case 'refused':
        setStatus('refused', r.message)
        throw unavailable()
      case 'gone':
        throw await explainGone()
      case 'rate_limited':
        failures++
        block(Math.max(MIN_RETRY_AFTER_S, r.retryAfterS ?? MIN_RETRY_AFTER_S) * 1000, r.error)
        throw r.error
      case 'server':
        // Inside a no-reply sequence, keep to its schedule: the grace may still be open.
        if (noReplyRetries > 0) noReply(r.error)
        else {
          failures++
          demandFailures++
          block(backoff(demandFailures), r.error)
        }
        throw r.error
      case 'no_reply':
        noReply(r.error)
        throw r.error
      case 'banned':
        failures++
        block(BACKOFF_MAX_MS, r.error)
        d.onBan?.(r.error)
        throw r.error
    }
  }

  /** The one refresh: joins the one in flight, else starts one. */
  function start(): Promise<StoredTokens> {
    if (inflight) return inflight
    const e = blocked()
    if (e) return Promise.reject(e)
    const p = pair as StoredTokens
    const mine = run(p).finally(() => {
      if (inflight === mine) inflight = null
      // Locked meanwhile: the lock left storing what memory keeps to this refresh's end.
      if (!unlocked) storePending()
    })
    inflight = mine
    return mine
  }

  /** A refresh a caller needs: refused at once while the backoff holds. */
  function onDemand(): Promise<StoredTokens> {
    if (inflight) return inflight
    if (d.now() < blockedUntil && lastError) return Promise.reject(lastError)
    return start()
  }

  /**
   * The refresh an order needs, for ORDER_REFRESH_WAIT_MS at most: then the order is refused
   * unsent (AuthRetry of the sign-in's endpoint, never the order's: design 8.4) and the refresh
   * goes on for the next one.
   */
  function forOrder(refresh: Promise<StoredTokens>): Promise<StoredTokens> {
    let cancel = () => {}
    const late = new Promise<never>((_, reject) => {
      cancel = setTimer(() => reject(lockedError()), ORDER_REFRESH_WAIT_MS)
    })
    return Promise.race([refresh, late]).finally(cancel)
  }

  /**
   * An access token good for `purpose`. One that is due but still good for a read or an order is
   * used at once, with the refresh behind it: a request never waits for a refresh it can do
   * without (design 7.3, 8.4). Rejects with an ApiError.
   */
  async function access(purpose: Purpose): Promise<string> {
    const e = blocked()
    if (e) throw e
    const p = pair as StoredTokens
    if (usable(p, purpose)) {
      if (!due(p)) return p.access
      // The live feed re-authenticates at the refresh point, so it takes the renewed token.
      if (purpose !== 'socket') {
        void onDemand().catch(() => {})
        return p.access
      }
    }
    try {
      const next = await (purpose === 'order' ? forOrder(onDemand()) : onDemand())
      if (next.access !== null) return next.access
    } catch (err) {
      // A transient failure: the token in hand still does if it is good enough for this use.
      if (!isKind(err, 'SignedOut') && !isKind(err, 'SignInUnavailable') && usable(pair, purpose)) {
        return pair.access
      }
      throw err
    }
    throw lockedError()
  }

  /** A REST 401 `invalid_token` for `token` (design 8.3): the token for the one retry. */
  async function rejected(token: string): Promise<string> {
    const e = blocked()
    if (e) throw e
    const p = pair as StoredTokens
    if (p.access !== token) return access('read')
    if (inflight) {
      const next = await inflight
      return next.access ?? Promise.reject(lockedError())
    }
    const age = d.now() - p.receivedAt
    // Each token counts once: another 401 for it (a request sent before the first one's refresh
    // failed) is not a second fresh token.
    if (age >= 0 && age < FRESH_MS && countedAccess !== token) {
      countedAccess = token
      freshRejections++
      if (freshRejections >= 2) {
        log.warn(TAG, 'the server refused two fresh tokens in a row')
        setStatus('refused')
        throw unavailable()
      }
    }
    refusedAccess = token
    const next = await onDemand()
    return next.access ?? Promise.reject(lockedError())
  }

  return {
    /** Reads the tokens into memory; none stored drops the marker and returns false. */
    async unlock(): Promise<boolean> {
      if (signedOut) return false
      await inflight?.catch(() => {})
      await lockWrite
      if (pending !== null) {
        // The store never took the last rotation: memory's pair is the one the server knows, and
        // it is stored before the next refresh.
        pair = pending
        pending = null
        unsaved = true
        unlocked = true
        return true
      }
      const stored = await d.store.load()
      if (stored === null) {
        await d.store.clear().catch((e) => log.warn(TAG, 'could not drop the marker', e))
        return false
      }
      pair = stored
      // Memory is what the store holds now.
      unsaved = false
      unlocked = true
      return true
    },
    lock(): void {
      // A rotation the store refused is tried once more, and memory keeps it until a write lands:
      // the next unlock would otherwise present a refresh token the server has already replaced
      // (design 7.4). With a refresh in flight, its end does that try, so this pair is never
      // written over the newer one that refresh is storing.
      const keep = unsaved && pair !== null
      if (keep) pending = pair
      unlocked = false
      pair = null
      stopRetries()
      if (keep && inflight === null) storePending()
    },
    has: (): boolean => pair !== null,
    access,
    rejected,
    /** A bearer request got an answer other than 401 `invalid_token`. */
    accepted(token: string): void {
      if (pair?.access === token) freshRejections = 0
    },
    /**
     * The live feed's credential: at least 5 minutes left, and when to re-authenticate. With
     * `after` (the token the socket was refused with), a newer token, refreshing if there is none.
     */
    async socketToken(o: { after?: string } = {}): Promise<{ token: string; reauthInMs: number }> {
      if (o.after !== undefined && pair?.access === o.after) refusedAccess = o.after
      const token = await access('socket')
      const p = pair
      const reauthInMs = p ? Math.max(0, validFor(p) - lifetimeMs(p) * REFRESH_AT) : 0
      return { token, reauthInMs }
    },
    /** A 4403 close: one refresh confirms it. `signed_out` only on `invalid_grant`. */
    async confirmRevocation(): Promise<'signed_out' | 'ok' | 'unknown'> {
      // Leaving: the close is the app's own revocation; the feed stays stopped, unconfirmed.
      if (signedOut || leaving) return 'signed_out'
      try {
        await (inflight ?? start())
        return 'ok'
      } catch (e) {
        return signedOut || isKind(e, 'SignedOut') ? 'signed_out' : 'unknown'
      }
    },
    /**
     * "Try again" on the sign-in banner, and a return to the foreground: discovery again, and
     * when it is on, one refresh.
     */
    async retrySignIn(): Promise<void> {
      if (signedOut || leaving || status === 'ok') return
      const a = await d.readDiscovery().catch(() => null)
      if (a === null || a.kind === 'unknown') return
      if (a.kind !== 'on') {
        setStatus(a.kind === 'off' ? 'turned_off' : 'not_offered')
        return
      }
      freshRejections = 0
      countedAccess = null
      refusedAccess = null
      blockedUntil = 0
      setStatus('ok')
      if (pair !== null && unlocked) await start().catch(() => {})
    },
    status: (): SignInStatus => status,
    statusMessage: (): string | null => statusMessage,
    isSignedOut: (): boolean => signedOut,
    /**
     * Before the app revokes this device itself (design 12.3, 12.4): from here no refresh
     * starts, every request fails unsent, and nothing the server says (a 4403 close, a 401, an
     * `invalid_grant`) signs the phone out. A refresh already in flight still stores its result;
     * `refreshToken()` waits for it.
     */
    leave(): void {
      leaving = true
      stopRetries()
    },
    /** The app did not sign out after all (its revocation was not confirmed): as before `leave`. */
    stay(): void {
      leaving = false
    },
    isLeaving: (): boolean => leaving,
    subscribe(fn: () => void): () => void {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    /** The refresh token for the revocation, once any refresh in flight has settled. */
    async refreshToken(): Promise<string | null> {
      await inflight?.catch(() => {})
      if (pair) return pair.refresh
      return (await d.store.load().catch(() => null))?.refresh ?? null
    },
    /** Deletes the tokens and the marker; a refresh still in flight is not stored. */
    async wipe(): Promise<void> {
      generation++
      pair = null
      pending = null
      unlocked = false
      unsaved = false
      stopRetries()
      // A lock's write still out would put the tokens back after the delete.
      await lockWrite
      await d.store.clear()
    },
    diagnostics() {
      const p = pair
      return {
        accessValidForS: p ? Math.max(0, Math.floor(validFor(p) / 1000)) : null,
        lastRefreshAgoS:
          lastRefreshAt === null ? null : Math.max(0, Math.floor((d.now() - lastRefreshAt) / 1000)),
        refreshFailures: failures,
      }
    },
    /** The HTTP client's credential source (design 8.1). */
    requestAuth: {
      async credential(id, o) {
        const refusal = refusalFor(id, d.scopes())
        if (refusal) throw refusal
        return { kind: 'bearer', token: await access(o.order ? 'order' : 'read') }
      },
      async rejected(token) {
        return { kind: 'bearer', token: await rejected(token) }
      },
      accepted(token) {
        if (pair?.access === token) freshRejections = 0
      },
    } satisfies RequestAuth,
    dispose(): void {
      stopRetries()
      listeners.clear()
    },
  }
}

export type DeviceSession = ReturnType<typeof createDeviceSession>
