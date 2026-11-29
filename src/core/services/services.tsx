// The services container (design 7.4): one per server profile, built when the app group mounts
// and disposed when it unmounts. It owns the wiring between the layers: bans and a bad key stop
// all traffic, lock and unlock start and stop the feed, and the feed reports to the connection
// store. A device profile signs in with its tokens instead of the key (device sign-in design 7-10).
// It imports no native module, so the compat suite builds it with Node's fetch and `ws`.
import { onlineManager, type QueryClient } from '@tanstack/react-query'
import { createContext, type ReactNode, useContext } from 'react'
import { create } from 'zustand'
import type {
  AuthControl,
  AuthMethod,
  DeviceAvailability,
  DeviceEndpoints,
} from '~/core/auth/contract'
import { createAuthControl } from '~/core/auth/control'
import { createAvailabilityCache, readDiscovery } from '~/core/auth/discovery'
import { writeSignedOutNotice } from '~/core/auth/notice'
import { createDeviceSession, type DeviceSession } from '~/core/auth/session'
import { createTokenStore } from '~/core/auth/tokenStore'
import { createDeviceWire } from '~/core/auth/wire'
import { probeServer, readAppVersion } from '~/core/capabilities/probe'
import { type CapabilityStore, createCapabilityStore } from '~/core/capabilities/store'
import { type ChartSyncController, createChartSyncController } from '~/core/chartsync/controller'
import type { ChartSyncFiles } from '~/core/chartsync/files'
import { createProfileRepo, type ServerProfile } from '~/core/config/profile'
import { type KV, type ProfileStorage, profileStorage } from '~/core/config/storage'
import { pollNetwork } from '~/core/config/urlRules'
import { createKeyStore, type SecureKV } from '~/core/credentials/keyStore'
import {
  type AppStateName,
  createLockController,
  type LockController,
  type LockDeps,
  type PromptResult,
} from '~/core/credentials/lock'
import { type BrokerStatus, createBrokerStatus } from '~/core/credentials/status'
import { createKeyVault, type KeyVault } from '~/core/credentials/vault'
import { createApi, type FieldGate, type KeyedApi } from '~/core/http/api'
import { createHttpClient, type HttpClient } from '~/core/http/client'
import type { XhrFactory } from '~/core/http/conditional'
import { ApiError, SIGN_IN_COPY, userMessage } from '~/core/http/errors'
import { createScheduler, type Scheduler } from '~/core/http/scheduler'
import { createServerClock, type ServerClock } from '~/core/http/serverClock'
import { log } from '~/core/log/logger'
import {
  type BookInvalidator,
  createBookInvalidator,
  resetBooksOnModeChange,
} from '~/core/query/invalidate'
import { qk } from '~/core/query/keys'
import { createQueryClient } from '~/core/query/queryClient'
import { testLiveFeed } from '~/core/realtime/handshake'
import { isExchangeOpen } from '~/core/realtime/marketHours'
import { createOrderEventBus, type OrderEventBus } from '~/core/realtime/orderEvents'
import { createPollingEngine, type PollingEngine } from '~/core/realtime/polling'
import { pricesStale } from '~/core/realtime/staleness'
import { createTickStore, type TickStore } from '~/core/realtime/tickStore'
import { createRealtime, type Realtime, type WebSocketCtor } from '~/core/realtime/wsClient'
import {
  CONNECTION_DEFAULTS,
  type ConnectionState,
  markSemiAuto,
  transportOf,
  useConnection,
} from './connection'

const TAG = 'services'

/** Everything the app takes from the platform. `defaultDeps` (deps.ts) binds the native ones. */
export type AppDeps = {
  fetch: typeof fetch
  WebSocketImpl: WebSocketCtor
  secureKV: SecureKV
  kv: KV
  now: () => number
  uuid: () => string
  allowDevHosts: boolean
  /** The app lock's prompt, device check, settings and clock (ruling 6: the lock lives in Services). */
  lock: Pick<LockDeps, 'settings' | 'authenticate' | 'available' | 'monotonicNow'> & {
    /** The live-write prompt (ruling 5), titled with what it confirms. */
    confirm: (promptMessage: string) => Promise<PromptResult>
  }
  /**
   * Chart sync's platform (chart sync design 4.3, 7): the phone's files, its XMLHttpRequest and
   * its OS (CUSTOM_JS_PLATFORMS). Absent, chart sync is off for every profile: nothing is fetched,
   * stored or shown, and the chart page's storage is today's.
   */
  chartSync?: { files: ChartSyncFiles; xhr: XhrFactory; os: string }
}

/** The active profile in memory (ruling 26); `update` applies at once and stores after. */
export type ProfileHandle = {
  get(): ServerProfile
  update(patch: Partial<Omit<ServerProfile, 'id'>>): Promise<void>
}

export type Lifecycle = {
  /** On mount: the stored caps, then the app-info check and a re-probe when needed. Keyless. */
  coldStart(): Promise<void>
  /** An AppState change, for the lock, the feed, polling and the scheduler. */
  appState(next: AppStateName): Promise<void>
  /**
   * The banned banner's "Try again": unhalt, re-probe, then restart the feed. When the ban has
   * lifted it also checks the broker and refetches this profile's queries.
   */
  retryAfterBan(): Promise<void>
  /** The lock overlay's way out when the stored key cannot be read; see `forgetStoredKey`. */
  forgetKey(): Promise<void>
  /**
   * The sign-in banner's "Try again" (device sign-in design 10.2): discovery again and, when it
   * is on, one refresh. Nothing on the API key path.
   */
  retrySignIn(): Promise<void>
  /**
   * Account's device sign-out was left without signing out after `auth.revokeAtServer()`
   * answered 'unreachable' (device sign-in design 12.4): the sign-in the revoke quietened works
   * again, and what the server says about it is heard again. Nothing on the API key path, after
   * a revoke that was confirmed and signed out, or once these services are disposed.
   */
  cancelSignOut(): void
}

export type Services = {
  profile: ProfileHandle
  vault: KeyVault
  lock: LockController
  http: HttpClient
  scheduler: Scheduler
  api: KeyedApi
  /** The server's clock; every response's `Date` header feeds it. */
  clock: ServerClock
  caps: CapabilityStore & FieldGate
  broker: BrokerStatus
  realtime: Realtime
  polling: PollingEngine
  store: TickStore
  storage: ProfileStorage
  queryClient: QueryClient
  books: BookInvalidator
  /** Every `order_update` the feed delivers, once each (design 7.6); each one refreshes the books. */
  orderEvents: OrderEventBus
  lifecycle: Lifecycle
  /** The sign-in (contract AuthControl): the key or this device's tokens, never shown. */
  auth: AuthControl
  /**
   * Chart sync (chart sync design 4.3, 4.4): the contract's ChartSync, which the app group
   * provides as ChartSyncContext, driven by the lifecycle here. Never sees the key.
   */
  chartSync: ChartSyncController
}

type SessionStatus = 'loading' | 'onboarding' | 'ready'
type SessionState = {
  status: SessionStatus
  profileId: string | null
  set: (patch: Partial<Pick<SessionState, 'status' | 'profileId'>>) => void
}

/** Which group the root stack shows. Never holds the key. */
export const useSession = create<SessionState>()((set) => ({
  status: 'loading',
  profileId: null,
  set: (patch) => set(patch),
}))

/**
 * `ready` when a profile exists and its key or device marker is set, else `onboarding`. It reads
 * only the markers: the key or the tokens are read by the unlock, after the lock.
 */
export async function bootSession(d: Pick<AppDeps, 'kv' | 'secureKV'>): Promise<void> {
  let profile: ServerProfile | null = null
  let ready = false
  try {
    profile = await createProfileRepo(d.kv).load()
    if (profile !== null) {
      ready =
        (await createKeyStore(d.secureKV, d.kv, profile.id).hasKey()) ||
        (await createTokenStore(d.secureKV, d.kv, profile.id).hasDevice())
    }
  } catch (e) {
    log.warn(TAG, 'could not read the saved profile', e)
  }
  useSession
    .getState()
    .set({ status: ready ? 'ready' : 'onboarding', profileId: profile?.id ?? null })
}

/**
 * The way out when the stored key or sign-in cannot be used: deletes the key, a device's tokens
 * and their markers, each whether or not the other deletes work (a broken keystore must not keep
 * a marker, or every start would come back to the lock), then goes to onboarding. Never rejects.
 */
export async function forgetStoredKey(
  d: Pick<AppDeps, 'kv' | 'secureKV'>,
  pid: string,
): Promise<void> {
  try {
    await createKeyStore(d.secureKV, d.kv, pid).forget()
  } catch (e) {
    log.warn(TAG, 'could not delete the stored key', e)
  }
  try {
    await createTokenStore(d.secureKV, d.kv, pid).forget()
  } catch (e) {
    log.warn(TAG, 'could not delete the stored sign-in', e)
  }
  useSession.getState().set({ status: 'onboarding' })
}

/**
 * Remounts the app group on the next tick (a server change, a switch of sign-in method): the
 * root layout unmounts the old group before the new one mounts, and a toast survives it.
 */
export function restartAppGroup(pid: string): void {
  setTimeout(() => {
    const status = useSession.getState().status
    if (status !== 'ready') return
    useSession.getState().set({ status: 'loading' })
    setTimeout(() => useSession.getState().set({ status, profileId: pid }), 0)
  }, 0)
}

/** Two endpoint sets that say the same thing. */
const sameEndpoints = (a: DeviceEndpoints, b: DeviceEndpoints) =>
  JSON.stringify(a) === JSON.stringify(b)

function createProfileHandle(kv: KV, initial: ServerProfile): ProfileHandle {
  const repo = createProfileRepo(kv)
  let current = initial
  // Writes land in the order they were made.
  let writes: Promise<unknown> = Promise.resolve()
  return {
    get: () => current,
    update(patch) {
      current = { ...current, ...patch, id: current.id }
      const done = writes.then(() => repo.update(patch))
      writes = done.catch((e) => log.warn(TAG, 'could not store the profile', e))
      return writes.then(() => {})
    },
  }
}

const KEY_INVALID = () => new ApiError({ kind: 'KeyInvalid', status: 403, endpoint: 'search' })

/** How long a REST outcome says whether the server can be reached (the reconnects take ~3 min). */
const REST_EVIDENCE_MS = 300_000

/**
 * How often a logged-out broker is checked again while the app is in front (owner, 2026-11-28:
 * "the user freshly login at 8a.m then mobile app should start functioning normally").
 */
export const BROKER_RECHECK_MS = 60_000

/** A request that got no reply: a dropped connection or a timeout, not a refusal. */
const noReply = (e: unknown) =>
  e instanceof ApiError && e.status === 0 && (e.kind === 'Network' || e.kind === 'MaybePlaced')

// Node (the compat suite) has no requestAnimationFrame; the store then flushes on a timer.
const tickSchedule =
  typeof requestAnimationFrame === 'function'
    ? undefined
    : (flush: () => void) => void setTimeout(flush, 16)

/** Unsubscribes a container's listeners; see `disposeServices`. */
const disposers = new WeakMap<Services, () => void>()

export function createServices(initial: ServerProfile, deps: AppDeps): Services {
  const conn = useConnection
  const profile = createProfileHandle(deps.kv, initial)
  const pid = initial.id
  const storage = profileStorage(deps.kv, pid)
  const keyStore = createKeyStore(deps.secureKV, deps.kv, pid)
  const keys = createKeyVault(keyStore)
  // Device sign-in (design 7): a profile with a sign-in record holds tokens, not the key.
  const method: AuthMethod = initial.auth?.method === 'device' ? 'device' : 'apikey'
  const tokenStore = createTokenStore(deps.secureKV, deps.kv, pid)
  const wire = createDeviceWire({ fetch: deps.fetch, now: deps.now })
  const availabilityCache = createAvailabilityCache(storage)
  const deviceAuth = () => {
    const a = profile.get().auth
    if (!a) throw new ApiError({ kind: 'SignedOut', status: 0, endpoint: 'device-sign-in' })
    return a
  }
  const session: DeviceSession | null =
    method === 'device'
      ? createDeviceSession({
          store: tokenStore,
          wire,
          endpoints: () => deviceAuth().endpoints,
          scopes: () => profile.get().auth?.scopes ?? [],
          onScopes: (scopes) => {
            const a = profile.get().auth
            if (a) void profile.update({ auth: { ...a, scopes: [...scopes] } })
          },
          readDiscovery: () => readAvailability(),
          deviceName: () => profile.get().auth?.deviceName ?? '',
          signedOut: {
            // Design 10.1: the feed and every queued request stop; the group then unmounts.
            halt: (e) => {
              scheduler.halt(e)
              realtime.stop()
            },
            notice: (n) => writeSignedOutNotice(deps.kv, n),
            leave: () => useSession.getState().set({ status: 'onboarding' }),
          },
          onBan: (e) => {
            try {
              guard(e)
            } catch {}
          },
          now: deps.now,
        })
      : null
  const lock = createLockController({ ...deps.lock, now: deps.now, vault: session ?? keys })
  const caps = createCapabilityStore(storage)
  const scheduler = createScheduler({ now: deps.now })
  const store = createTickStore(tickSchedule)
  const queryClient = createQueryClient()
  const books = createBookInvalidator(queryClient, pid)
  const orderEvents = createOrderEventBus()

  let appActive = true
  let probing: Promise<void> | null = null
  /** The last REST exchange: whether the server replied (with anything) or not. */
  let rest: { at: number; replied: boolean } | null = null
  const noteRest = (replied: boolean) => {
    rest = { at: deps.now(), replied }
  }

  /** Neither a ban nor a bad key has stopped all traffic. */
  const reachable = () => {
    const c = conn.getState()
    return c.banned === null && c.keyState !== 'invalid'
  }
  /** ...and a device profile's sign-in works (design 10.2: its statuses stop the feed too). */
  const talking = () => reachable() && conn.getState().signIn === 'ok'
  const syncPause = () => (appActive && !lock.isLocked() ? scheduler.resume() : scheduler.pause())
  /** Ruling 7: price polls stop in the background and while the broker is logged out. */
  const syncPolling = () =>
    polling.setAppActive(appActive && conn.getState().brokerSession !== 'logged_out')
  const startFeed = () => {
    if (!lock.isLocked() && talking()) realtime.start()
  }

  /**
   * A broker logged in on the web while the app stays open in front: nothing else asks again
   * (price polls stop while it is logged out, ruling 7), so while the session is logged_out and
   * the app is in front, unlocked and talking, `broker.check()` runs once a minute: one funds
   * call, whose 403 the 30 s cached search splits (a device's 403 is the broker's at once, device
   * sign-in design 8.3). Turning active then starts the feed, names the broker and resumes polling
   * (the connection listener below). Stopped in the background, while locked, banned, with a bad
   * key or a sign-in status (talking), once the session is anything but logged_out, and on dispose;
   * while the app's own revoke is out the halted scheduler sends nothing for it;
   * a check still out when the minute comes round is not joined by another. A check that gets no
   * answer leaves the session logged_out (broker.check), so the next minute asks again.
   */
  let recheck: ReturnType<typeof setInterval> | null = null
  let rechecking = false
  let disposed = false
  const recheckWanted = () =>
    !disposed &&
    appActive &&
    !lock.isLocked() &&
    talking() &&
    conn.getState().brokerSession === 'logged_out'
  const syncRecheck = () => {
    if (recheckWanted()) {
      recheck ??= setInterval(() => {
        if (rechecking || !recheckWanted()) return
        rechecking = true
        void broker.check().finally(() => {
          rechecking = false
        })
      }, BROKER_RECHECK_MS)
    } else if (recheck !== null) {
      clearInterval(recheck)
      recheck = null
    }
  }

  /** Design 7.5: a ban stops all traffic to the server until "Try again". */
  function guard(e: unknown): never {
    if (e instanceof ApiError && e.kind === 'IpBanned') {
      scheduler.halt(e)
      realtime.stop()
      conn.getState().set({ banned: e.banForm ?? 'text' })
    }
    throw e
  }

  const clock = createServerClock(deps.now)
  const raw = createHttpClient({
    origin: initial.restOrigin,
    ...(session ? { auth: session.requestAuth } : { getKey: () => keys.get() }),
    fetch: deps.fetch,
    resolveAuth403: () => broker.resolveAuth403(),
    onResponse: (_id, res) => {
      noteRest(true)
      markSemiAuto(res.json)
      clock.noteDate(res.date, deps.now(), res.elapsedMs)
    },
  })
  const http: HttpClient = {
    request: (id, body, schema, o) =>
      raw.request(id, body, schema, o).catch((e: unknown) => {
        // A caller's abort says nothing about the server.
        if (noReply(e) && !o?.signal?.aborted) noteRest(false)
        return guard(e)
      }),
    get: (id, query, schema, o) =>
      raw.get(id, query, schema, o).catch((e: unknown) => {
        if (noReply(e) && !o?.signal?.aborted) noteRest(false)
        return guard(e)
      }),
    getPublic: (path) =>
      raw.getPublic(path).then(
        (r) => {
          noteRest(true)
          return r
        },
        (e: unknown) => {
          if (noReply(e)) noteRest(false)
          return guard(e)
        },
      ),
    probe: (id) => raw.probe(id).catch(guard),
  }
  const api = createApi({ http, scheduler, fields: caps })
  const broker = createBrokerStatus({ api, http, conn, now: deps.now, device: method === 'device' })

  /**
   * Discovery at this profile's origin (device sign-in design 4.1), keyless: the cache keeps it,
   * Account reads it, and a device profile keeps endpoints that changed and still pass 4.3. A
   * reading never changes the sign-in status by itself.
   */
  async function readAvailability(): Promise<DeviceAvailability> {
    const origin = profile.get().restOrigin
    const a = await readDiscovery(http, origin, { allowDevHosts: deps.allowDevHosts })
    if (profile.get().restOrigin !== origin) return a
    await availabilityCache
      .save(origin, a, deps.now())
      .catch((e) => log.warn(TAG, 'could not store the discovery reading', e))
    auth.setAvailability(a)
    const current = profile.get().auth
    if (a.kind === 'on' && current && !sameEndpoints(current.endpoints, a.endpoints)) {
      await profile.update({ auth: { ...current, endpoints: a.endpoints } })
      auth.changed()
    }
    return a
  }

  /** The broker's name while one ping for it is out. */
  let naming: Promise<void> | null = null
  /**
   * Ruling 11's residue: the feed's auth reply names the broker, and else only onboarding's ping,
   * which needs a logged-in broker (c8b2896 services/ping_service.py:47-50 answers 403 otherwise).
   * A profile onboarded while the broker was logged out and run in polling mode (a v0.1.0 one
   * too) would never learn it, and GTT would stay "the broker is not known yet". So when the
   * broker session turns active with no broker named, one ping names it (the connection's, at
   * once), and the profile keeps it, as onboarding would have. A failed ping waits for the next
   * time the session turns active.
   */
  function learnBroker(): void {
    if (naming || realtime.status().broker || conn.getState().broker || profile.get().broker) {
      return
    }
    naming = broker
      .fetchBrokerName()
      .then(async (name) => {
        if (name && profile.get().broker === null) await profile.update({ broker: name })
      })
      .finally(() => {
        naming = null
      })
  }

  /** One probe at a time; a probe that does not come back ok keeps the caps there are. */
  function reprobe(): Promise<void> {
    probing ??= (async () => {
      const out = await probeServer({ http, host: profile.get().restOrigin, now: deps.now() })
      if (out.kind !== 'ok') {
        log.warn(TAG, `re-probe: ${out.kind}`)
        return
      }
      await caps.save(out.caps)
      if (out.caps.version !== profile.get().serverVersion) {
        await profile.update({ serverVersion: out.caps.version })
      }
      // Device sign-in may have come or gone with the version (design 4.1, item 4).
      await readAvailability()
    })()
      .catch((e) => log.warn(TAG, 're-probe failed', e))
      .finally(() => {
        probing = null
      })
    return probing
  }

  const realtime: Realtime = createRealtime({
    url: () => profile.get().wsUrl,
    feedMode: () => profile.get().feedMode,
    ...(session
      ? {
          auth: {
            token: (o?: { after?: string }) => session.socketToken(o),
            confirmRevocation: () => session.confirmRevocation(),
          },
        }
      : { getKey: () => keys.get() }),
    WebSocketImpl: deps.WebSocketImpl,
    lastFeedRetryAt: () => profile.get().lastFeedRetryAt,
    store,
    caps,
    isExchangeOpen,
    onBrokerError: () => broker.check(),
    onKeyInvalid: () => {
      broker.resolveAuth403().catch((e) => log.warn(TAG, 'key check failed', e))
    },
    on1012: () => {
      void reprobe().then(() => (talking() ? broker.check() : undefined))
    },
    onSilence: () => void broker.check(),
    // Ruling 13: the books refresh from the bus (below), so any emit on it refreshes them.
    onOrderUpdate: (u) => orderEvents.emit(u),
    onResync: () => books.poke(),
    // Ruling 7: the in-memory profile reads the new mode at once.
    onPollingRetry: (ok) =>
      void profile.update({ lastFeedRetryAt: deps.now(), feedMode: ok ? 'live' : 'polling' }),
    isOnline: () => onlineManager.isOnline(),
    serverReachable: () => (rest && deps.now() - rest.at < REST_EVIDENCE_MS ? rest.replied : null),
    now: deps.now,
  })

  const polling = createPollingEngine({
    api,
    store,
    isLive: (ex, sym) => realtime.isLive(ex, sym),
    // A quote-only subscription carries no book: depth counts once the socket delivers it.
    isDepthLive: (ex, sym) =>
      realtime.isLive(ex, sym) && realtime.confirmedDepth(ex, sym) !== undefined,
    network: () => pollNetwork(profile.get().restOrigin),
    now: deps.now,
    isExchangeOpen,
  })

  /** B11: stale styling follows the feed, the broker session and how polling is doing. */
  const syncStale = () =>
    store.setStale(
      pricesStale(realtime.status().state, conn.getState().brokerSession, polling.health()),
    )

  /** The app revokes this device itself (device sign-in design 12.3, 12.4): nothing more goes out. */
  function quiet() {
    scheduler.halt(new ApiError({ kind: 'SignedOut', status: 0, endpoint: 'device-sign-in' }))
    realtime.stop()
    polling.setAppActive(false)
  }
  /** The sign-out did not go ahead: as after a ban lifts, traffic starts again. */
  function resume() {
    if (disposed) return
    if (reachable()) scheduler.unhalt()
    syncPolling()
    startFeed()
    // What failed while quiet is stale.
    if (!talking() || lock.isLocked()) return
    void broker.check()
    void queryClient.invalidateQueries({ queryKey: qk.root(pid) })
  }

  /** Ruling 5: the key is in memory again, so everything that needs it starts. */
  function onUnlocked() {
    syncPause()
    // A token can be had now: the open's fetch may start (chart sync design 4.3).
    chartSync.poke()
    if (!talking()) return
    void broker.check()
    realtime.start()
    // re-read the foreground so the 10-minute live-feed retry (B8) runs after an unlock
    realtime.setAppState(appActive ? 'active' : 'background')
    books.poke()
  }

  const auth = createAuthControl({
    method,
    profile,
    keys,
    keyStore,
    session,
    tokenStore,
    wire,
    readAvailability: () => readAvailability(),
    readDiscoveryAt: (origin) =>
      readDiscovery(
        createHttpClient({
          origin,
          fetch: deps.fetch,
          getKey: () => {
            throw new Error('Discovery is keyless')
          },
          resolveAuth403: async () => 'key_invalid',
        }),
        origin,
        { allowDevHosts: deps.allowDevHosts },
      ),
    wipeKey: () => keys.wipe(),
    testLiveFeed: (wsUrl, a) => testLiveFeed(wsUrl, a, { WebSocketImpl: deps.WebSocketImpl }),
    fetch: deps.fetch,
    restart: () => restartAppGroup(pid),
    quiet,
    resume,
  })

  // Chart sync (chart sync design 4.3): the device token for each read, a request only while
  // unlocked and talking, a ban through the guard. An API key profile's sends nothing at all.
  const chartSync = createChartSyncController({
    profile: () => profile.get(),
    availability: () => auth.control.getState().availability,
    storage,
    platform: deps.chartSync ?? null,
    bearer: session
      ? {
          token: () => session.access('read'),
          rejected: (token) => session.rejected(token),
          accepted: (token) => session.accepted(token),
        }
      : null,
    canSend: () => !disposed && !lock.isLocked() && talking(),
    onBan: (e) => {
      try {
        guard(e)
      } catch {}
    },
    now: deps.now,
    monotonicNow: deps.lock.monotonicNow ?? deps.now,
  })

  conn.getState().set({
    ...CONNECTION_DEFAULTS,
    semiAutoSeen: conn.getState().semiAutoSeen,
    transport: transportOf(initial.restOrigin),
    feed: realtime.status().state,
  })
  const unsubs = [
    orderEvents.subscribe(() => books.poke()),
    resetBooksOnModeChange(queryClient, pid),
    realtime.onStatus((st) => {
      conn.getState().set({ feed: st.state })
      syncStale()
    }),
    polling.onHealth(syncStale),
    session
      ? session.subscribe(() => {
          const c = conn.getState()
          const signIn = session.status()
          const signInMessage = session.statusMessage()
          if (c.signIn !== signIn || c.signInMessage !== signInMessage) {
            c.set({ signIn, signInMessage })
          }
          auth.changed()
        })
      : () => {},
    conn.subscribe((st, prev) => {
      // Design 10.2: a sign-in that stopped working stops the feed; back on, everything resumes.
      if (st.signIn !== 'ok' && prev.signIn === 'ok') realtime.stop()
      if (st.signIn === 'ok' && prev.signIn !== 'ok' && reachable()) {
        startFeed()
        if (!lock.isLocked()) {
          void broker.check()
          void queryClient.invalidateQueries({ queryKey: qk.root(pid) })
        }
      }
      if (st.brokerSession !== prev.brokerSession) {
        syncStale()
        syncPolling()
      }
      if (st.keyState === 'invalid' && prev.keyState !== 'invalid') {
        scheduler.halt(KEY_INVALID())
        realtime.stop()
      }
      if (st.brokerSession === 'active' && prev.brokerSession !== 'active') {
        startFeed()
        learnBroker()
      }
      syncRecheck()
      // A ban lifted or a sign-in working again: a chart sync open waiting to talk may start.
      chartSync.poke()
    }),
    onlineManager.subscribe((online) => {
      if (online) realtime.networkBack()
    }),
    lock.subscribe((st) => {
      if (st === 'unlocked') onUnlocked()
      else if (st === 'locked') {
        realtime.stop()
        syncPause()
      } else useSession.getState().set({ status: 'onboarding' })
      syncRecheck()
    }),
    () => {
      disposed = true
      syncRecheck()
      chartSync.dispose()
    },
  ]
  syncPause()
  syncStale()
  syncRecheck()

  const lifecycle: Lifecycle = {
    async coldStart() {
      // Every group mount is an open (chart sync design 4.4): it fetches once unlocked and talking.
      chartSync.open('cold')
      let version: string | null
      const origin = profile.get().restOrigin
      const cached = await availabilityCache.load(origin).catch(() => null)
      if (cached) auth.setAvailability(cached.availability)
      try {
        await caps.load()
        if (!talking()) return
        version = await readAppVersion(http)
      } catch (e) {
        // unreachable: the next foreground checks again; banned: `guard` has stopped everything
        log.warn(TAG, 'cold-start version check failed', e)
        return
      }
      if (caps.needsReprobe({ now: deps.now(), host: profile.get().restOrigin, version })) {
        await reprobe()
      } else if (!cached || !availabilityCache.isFresh(cached, deps.now())) {
        // Design 4.1 item 3: the reading is missing, older than 24 h or another origin's.
        await readAvailability()
      }
    },

    async appState(next) {
      lock.handleAppState(next)
      chartSync.appState(next)
      if (next !== 'active' && next !== 'background') return
      appActive = next === 'active'
      syncPause()
      realtime.setAppState(next)
      syncPolling()
      syncRecheck()
      // Design 10.2: a sign-in status is tried again once on each return to the foreground.
      if (appActive && session && conn.getState().signIn !== 'ok' && reachable()) {
        await session.retrySignIn()
      }
      // Ruling 6: no traffic at all while banned or with a bad key.
      if (!appActive || !talking()) return
      // The re-probe is keyless, so it runs even when this resume has just locked the app: after
      // a day away it always has (lockAfterMs is at most 15 min), and an unlock never re-probes.
      const version = caps.get()?.version ?? null
      if (caps.needsReprobe({ now: deps.now(), host: profile.get().restOrigin, version })) {
        await reprobe()
      }
      // The broker check needs the key; while locked, the unlock runs it (onUnlocked).
      if (!lock.isLocked() && talking()) await broker.check()
    },

    async retryAfterBan() {
      conn.getState().set({ banned: null })
      if (conn.getState().keyState !== 'invalid') scheduler.unhalt()
      await reprobe()
      // The probe hit the ban again (`guard` has re-halted) or the key is bad: send nothing more.
      if (!talking()) return
      startFeed()
      // The broker check needs the key; while locked, the unlock runs it (onUnlocked).
      if (lock.isLocked()) return
      await broker.check()
      // What failed during the ban is stale: refetch this profile's queries.
      if (talking()) void queryClient.invalidateQueries({ queryKey: qk.root(pid) })
    },

    async forgetKey() {
      keys.lock()
      session?.lock()
      await forgetStoredKey(deps, pid)
    },

    async retrySignIn() {
      if (!session || !reachable()) return
      await session.retrySignIn()
    },

    cancelSignOut() {
      if (!disposed) auth.stay()
    },
  }

  const vault: KeyVault = {
    ...keys,
    /**
     * The wiring row for a new key: forget the old split, then let traffic go again. As after a
     * ban, what failed with the old key is stale: the broker is checked and this profile's
     * queries (the analyzer badge among them) are fetched again.
     */
    async replace(next) {
      await keys.replace(next)
      broker.reset()
      conn.getState().set({ keyState: 'ok' })
      if (conn.getState().banned === null) scheduler.unhalt()
      startFeed()
      if (!talking() || lock.isLocked()) return
      void broker.check()
      void queryClient.invalidateQueries({ queryKey: qk.root(pid) })
    },
  }

  const s: Services = {
    profile,
    vault,
    lock,
    http,
    scheduler,
    api,
    clock,
    caps,
    broker,
    realtime,
    polling,
    store,
    storage,
    queryClient,
    books,
    orderEvents,
    lifecycle,
    auth: auth.control,
    chartSync,
  }
  disposers.set(s, () => {
    disposed = true
    for (const off of unsubs.splice(0)) off()
    session?.lock()
    session?.dispose()
  })
  return s
}

/** Stops the feed and every request, then drops the ticks, the queries and the key. */
export function disposeServices(s: Services): void {
  disposers.get(s)?.()
  s.books.dispose()
  s.polling.setAppActive(false)
  s.realtime.stop()
  s.scheduler.halt(new Error('These services were disposed'))
  s.store.reset()
  s.queryClient.clear()
  s.vault.lock()
}

const ServicesContext = createContext<Services | null>(null)

export function ServicesProvider({ value, children }: { value: Services; children: ReactNode }) {
  return <ServicesContext.Provider value={value}>{children}</ServicesContext.Provider>
}

export function useServices(): Services {
  const s = useContext(ServicesContext)
  if (!s) throw new Error('ServicesProvider is missing')
  return s
}

export type ShellBanner = {
  testID: 'banner-banned' | 'banner-key' | 'banner-device-off' | 'banner-polling'
  tone: 'danger' | 'warning'
  text: string
  action: { label: string; onPress: () => void }
}

/** How a banner leaves the shell: a route in the app. */
export type ShellNav = {
  go: (href: '/help' | '/account/key') => void
}

export const POLLING_BANNER = 'Live feed unavailable: prices refresh every few seconds'

const copyOf = (kind: 'IpBanned' | 'KeyInvalid') =>
  userMessage(new ApiError({ kind, status: 0, endpoint: 'app' }))

/**
 * The banners the connection state calls for, most serious first. None can be dismissed. A
 * logged-out broker has its own banner, market's `BrokerBanner` (ruling 9).
 */
export function shellBanners(
  c: ConnectionState,
  s: Pick<Services, 'lifecycle'>,
  nav: ShellNav,
): ShellBanner[] {
  const out: ShellBanner[] = []
  if (c.banned !== null) {
    out.push({
      testID: 'banner-banned',
      tone: 'danger',
      text: copyOf('IpBanned'),
      action: { label: 'Try again', onPress: () => void s.lifecycle.retryAfterBan() },
    })
  }
  if (c.keyState === 'invalid') {
    out.push({
      testID: 'banner-key',
      tone: 'danger',
      text: copyOf('KeyInvalid'),
      action: { label: 'Enter key', onPress: () => nav.go('/account/key') },
    })
  }
  if (c.signIn !== 'ok') {
    // Device sign-in design 6 and 10.2: the tokens are kept; requests fail fast meanwhile.
    out.push({
      testID: 'banner-device-off',
      tone: 'danger',
      text: (c.signIn === 'refused' ? c.signInMessage : null) ?? SIGN_IN_COPY[c.signIn],
      action:
        c.signIn === 'not_offered'
          ? { label: 'Use API key', onPress: () => nav.go('/account/key') }
          : { label: 'Try again', onPress: () => void s.lifecycle.retrySignIn() },
    })
  }
  if (c.feed === 'polling') {
    out.push({
      testID: 'banner-polling',
      tone: 'warning',
      text: POLLING_BANNER,
      action: { label: 'Setup help', onPress: () => nav.go('/help') },
    })
  }
  return out
}
