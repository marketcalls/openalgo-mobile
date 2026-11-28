// The running app group's sign-in (contract AuthControl, design 12): Account, the in-app switch
// and diagnostics use it, and no caller ever sees a token. The services container builds one per
// profile, over the key vault on the API key path or the device session on a device profile.
import { z } from 'zod'
import type { ProfileAuth, ServerProfile } from '~/core/config/profile'
import type { KeyStore } from '~/core/credentials/keyStore'
import type { KeyVault } from '~/core/credentials/vault'
import { createHttpClient } from '~/core/http/client'
import { ApiError } from '~/core/http/errors'
import { log } from '~/core/log/logger'
import type { HandshakeResult } from '~/core/realtime/handshake'
import type {
  AuthControl,
  AuthMethod,
  AuthState,
  DeviceAvailability,
  DeviceEndpoints,
  DeviceInfo,
  WireAuth,
} from './contract'
import { signInRecord, storedPair } from './kit'
import { oneTokenAuth } from './oneToken'
import type { DeviceSession } from './session'
import type { TokenStore } from './tokenStore'
import type { DeviceWire } from './wire'

const TAG = 'auth'

export type AuthControlDeps = {
  method: AuthMethod
  profile: {
    get(): ServerProfile
    update(patch: Partial<Omit<ServerProfile, 'id'>>): Promise<void>
  }
  /** The key in memory (API key path) and at rest. */
  keys: Pick<KeyVault, 'get' | 'lock'>
  keyStore: Pick<KeyStore, 'save' | 'clear'>
  /** Null on the API key path. */
  session: DeviceSession | null
  tokenStore: Pick<TokenStore, 'write' | 'mark' | 'clear'>
  wire: Pick<DeviceWire, 'revoke'>
  /** Reads discovery at the profile's origin, caches it and reports it (setAvailability). */
  readAvailability: () => Promise<DeviceAvailability>
  /** Reads discovery at another origin (moveTo), uncached. */
  readDiscoveryAt: (origin: string) => Promise<DeviceAvailability>
  /** The vault's sign-out for the API key path: memory and the stored key with its marker. */
  wipeKey: () => Promise<void>
  testLiveFeed: (wsUrl: string, auth: WireAuth) => Promise<HandshakeResult>
  fetch: typeof fetch
  /** Unmounts and remounts the app group on the next tick, as a server change does (19.3). */
  restart: () => void
  /**
   * The app revokes this device itself: the feed stops, price polls pause and the scheduler
   * halts, so nothing goes to the server between the revocation and the local sign-out.
   */
  quiet: () => void
  /** The sign-out did not go ahead: what `quiet` stopped starts again. */
  resume: () => void
}

/** Two snapshots that say the same thing, so useSyncExternalStore re-renders only on change. */
function sameState(a: AuthState, b: AuthState): boolean {
  const da = a.device
  const db = b.device
  const sameDevice =
    da === db ||
    (da !== null &&
      db !== null &&
      da.name === db.name &&
      da.deviceId === db.deviceId &&
      da.signedInAt === db.signedInAt &&
      da.scopes.join(' ') === db.scopes.join(' '))
  return (
    a.method === b.method &&
    sameDevice &&
    a.availability === b.availability &&
    a.status === b.status &&
    a.viewOnly === b.viewOnly
  )
}

const deviceOf = (auth: ProfileAuth | undefined): DeviceInfo | null =>
  auth
    ? {
        name: auth.deviceName,
        scopes: auth.scopes,
        signedInAt: auth.signedInAt,
        deviceId: auth.deviceId,
      }
    : null

export function createAuthControl(d: AuthControlDeps) {
  let availability: DeviceAvailability | null = null
  const listeners = new Set<() => void>()

  function build(): AuthState {
    const device = d.method === 'device' ? deviceOf(d.profile.get().auth) : null
    return {
      method: d.method,
      device,
      availability,
      status: d.session?.status() ?? 'ok',
      viewOnly: device !== null && !device.scopes.includes('write:orders'),
    }
  }
  let snapshot = build()

  /** Rebuilds the snapshot; listeners hear only a change. */
  function changed(): void {
    const next = build()
    if (sameState(next, snapshot)) return
    snapshot = next
    for (const fn of [...listeners]) fn()
  }

  const endpoints = (): DeviceEndpoints | null => d.profile.get().auth?.endpoints ?? null

  /**
   * Ends the grant at the server (RFC 7009), the session quietened first (design 12.3, 12.4):
   * OpenAlgo closes a revoked device's socket (4403) and refuses its tokens (401) before it
   * answers the revoke, or answers after the 5 s the app waits; neither may sign the phone out
   * under the sign-out or the switch the user is running. It stays quiet until the local
   * sign-out, the switch's restart, or `stay()`.
   */
  async function revoke(): Promise<'revoked' | 'unreachable'> {
    const session = d.session
    if (!session) return 'unreachable'
    session.leave()
    d.quiet()
    const e = endpoints()
    // Once any refresh in flight has stored its rotation: no other can start now.
    const token = await session.refreshToken()
    if (!e || !token) return 'unreachable'
    return d.wire.revoke(e, token)
  }

  /** The sign-out did not go ahead: the quietened sign-in works again. */
  function stay(): void {
    const session = d.session
    if (!session?.isLeaving() || session.isSignedOut()) return
    session.stay()
    d.resume()
  }

  /** One `ping` at `origin` with this device's access token: does it know this phone? */
  async function proveAt(
    origin: string,
    token: string,
  ): Promise<'ok' | 'not_this_server' | 'unreachable'> {
    const http = createHttpClient({
      origin,
      fetch: d.fetch,
      auth: oneTokenAuth(token),
      resolveAuth403: async () => 'broker_logged_out',
    })
    try {
      // Any success says the token was taken; what ping says does not matter here.
      await http.request('ping', {}, z.unknown())
      return 'ok'
    } catch (e) {
      if (!(e instanceof ApiError)) return 'unreachable'
      // A logged-out broker is the service's own answer: the token was taken.
      if (e.kind === 'BrokerLoggedOut') return 'ok'
      if (e.kind === 'Network' || e.kind === 'IpBanned' || e.kind === 'RateLimited')
        return 'unreachable'
      if (e.kind === 'Server' && e.status >= 500) return 'unreachable'
      return 'not_this_server'
    }
  }

  const control: AuthControl = {
    getState: () => snapshot,
    subscribe(fn) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },

    refreshAvailability: () => d.readAvailability(),

    async revokeAtServer() {
      if (d.method !== 'device') return 'not_needed'
      return revoke()
    },

    async wipe() {
      if (d.session) await d.session.wipe()
      else await d.wipeKey()
    },

    async adoptDeviceSignIn(s) {
      await d.tokenStore.write(storedPair(s.tokens))
      await d.profile.update({ auth: signInRecord(s) })
      await d.tokenStore.mark()
      // The point of the switch (design 12.2): the API key leaves the phone.
      d.keys.lock()
      await d.keyStore.clear()
      log.info(TAG, 'switched to device sign-in')
      d.restart()
    },

    async adoptApiKey(key) {
      await d.keyStore.save(key)
      let revoked: 'revoked' | 'unreachable'
      try {
        revoked = d.session ? await revoke() : 'revoked'
        // The profile is the API key's before the tokens go: a stop in between leaves a working
        // key profile with stray tokens (forgotten with the key), never a sign-in with no tokens.
        await d.profile.update({ auth: undefined })
      } catch (e) {
        // No switch: the device's sign-in goes on (the server says whether the revoke landed).
        stay()
        throw e
      }
      try {
        if (d.session) await d.session.wipe()
        else await d.tokenStore.clear()
      } catch (e) {
        log.warn(TAG, 'could not delete the device sign-in after the switch', e)
      }
      log.info(TAG, `switched to the API key (${revoked})`)
      d.restart()
      return { revoked }
    },

    async testFeed(wsUrl) {
      let auth: WireAuth
      try {
        auth = d.session
          ? { kind: 'bearer', token: (await d.session.socketToken()).token }
          : { kind: 'apikey', key: d.keys.get() }
      } catch {
        return { ok: false, reason: 'auth_error' }
      }
      return d.testLiveFeed(wsUrl, auth)
    },

    async moveTo(origin) {
      const session = d.session
      if (!session) return 'ok'
      // Only the access token (minutes, scope-limited) goes to an address not yet proven; it
      // needs a minute left, refreshed here at the current address if it has not.
      let token: string
      try {
        token = await session.access('order')
      } catch {
        return 'unreachable'
      }
      const a = await d.readDiscoveryAt(origin)
      if (a.kind === 'unknown') return 'unreachable'
      if (a.kind !== 'on') return 'no_device_sign_in'
      const proof = await proveAt(origin, token)
      if (proof !== 'ok') return proof
      // The same server: the restart uses the new address's endpoints.
      const auth = d.profile.get().auth
      if (auth) await d.profile.update({ auth: { ...auth, endpoints: a.endpoints } })
      return 'ok'
    },

    diagnostics() {
      const s = d.session
      const diag = s?.diagnostics()
      return {
        method: d.method,
        status: s?.status() ?? 'ok',
        scopes: d.method === 'device' ? (d.profile.get().auth?.scopes ?? []) : null,
        accessValidForS: diag?.accessValidForS ?? null,
        lastRefreshAgoS: diag?.lastRefreshAgoS ?? null,
        refreshFailures: diag?.refreshFailures ?? 0,
      }
    },
  }

  return {
    control,
    changed,
    /**
     * Account's sign-out screen was left without signing out after its revocation could not be
     * confirmed: the sign-in `revokeAtServer` quietened works again. Nothing otherwise.
     */
    stay,
    /** A discovery reading for this profile's origin (cold start, re-probe, "Check again"). */
    setAvailability(a: DeviceAvailability): void {
      availability = a
      changed()
    },
  }
}
