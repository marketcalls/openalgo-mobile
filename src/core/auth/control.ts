// The running app group's sign-in (contract AuthControl, design 12): Account and diagnostics use
// it, and no caller ever sees a token. The services container builds one per profile, over the
// device session.
import { z } from 'zod'
import type { ProfileAuth, ServerProfile } from '~/core/config/profile'
import { tokenClient } from '~/core/http/clients'
import { ApiError } from '~/core/http/errors'
import type { HandshakeResult } from '~/core/realtime/handshake'
import type {
  AuthControl,
  AuthState,
  DeviceAvailability,
  DeviceEndpoints,
  DeviceInfo,
  WireAuth,
} from './contract'
import type { DeviceSession } from './session'
import type { DeviceWire } from './wire'

export type AuthControlDeps = {
  profile: {
    get(): ServerProfile
    update(patch: Partial<Omit<ServerProfile, 'id'>>): Promise<void>
  }
  session: DeviceSession
  wire: Pick<DeviceWire, 'revoke'>
  /** Reads discovery at the profile's origin, caches it and reports it (setAvailability). */
  readAvailability: () => Promise<DeviceAvailability>
  /** Reads discovery at another origin (moveTo), uncached. */
  readDiscoveryAt: (origin: string) => Promise<DeviceAvailability>
  testLiveFeed: (wsUrl: string, auth: WireAuth) => Promise<HandshakeResult>
  fetch: typeof fetch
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
    const device = deviceOf(d.profile.get().auth)
    return {
      device,
      availability,
      status: d.session.status(),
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
   * under the sign-out the user is running. It stays quiet until the local sign-out or `stay()`.
   */
  async function revoke(): Promise<'revoked' | 'unreachable'> {
    const session = d.session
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
    if (!session.isLeaving() || session.isSignedOut()) return
    session.stay()
    d.resume()
  }

  /** One `ping` at `origin` with this device's access token: does it know this phone? */
  async function proveAt(
    origin: string,
    token: string,
  ): Promise<'ok' | 'not_this_server' | 'unreachable'> {
    const http = tokenClient(origin, d.fetch, token)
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

    revokeAtServer: () => revoke(),

    wipe: () => d.session.wipe(),

    async testFeed(wsUrl) {
      let token: string
      try {
        token = (await d.session.socketToken()).token
      } catch {
        return { ok: false, reason: 'auth_error' }
      }
      return d.testLiveFeed(wsUrl, { kind: 'bearer', token })
    },

    async moveTo(origin) {
      const session = d.session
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
      const diag = d.session.diagnostics()
      return {
        status: d.session.status(),
        scopes: d.profile.get().auth?.scopes ?? [],
        accessValidForS: diag.accessValidForS,
        lastRefreshAgoS: diag.lastRefreshAgoS,
        refreshFailures: diag.refreshFailures,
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
