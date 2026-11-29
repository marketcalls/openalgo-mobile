// The device sign-in contract (docs/superpowers/specs/2026-11-28-device-signin-design.md, section
// 19). Tracks A (core), B (sign-in screens), C (mock server) and D (Account) build against it at
// the same time, so only a change to the design changes this file. It holds types, constants and
// two React seams: no secret is kept here and nothing here talks to the network.
import { createContext, useContext, useSyncExternalStore } from 'react'
import type { ApiError } from '~/core/http/errors'
import type { HandshakeResult } from '~/core/realtime/handshake'
import type { BrokerSession } from '~/core/services/connection'

/** The first-party public client the server knows this app as (PRD "Clients"). */
export const DEVICE_CLIENT_ID = 'openalgo-mobile'
/** The discovery version this app speaks; any other is `unusable: version`. */
export const DEVICE_AUTH_VERSION = 1
/** Read at the profile's own origin, keyless. */
export const DISCOVERY_PATH = '/.well-known/openalgo-device'
/**
 * The only paths device sign-in reaches outside /api/v1 and the live feed. Discovery's URLs must
 * be the profile's origin plus exactly these, so a token can never reach a Remote MCP route
 * (design section 11; scripts/no-mcp-routes.test.mjs keeps their names out of src/).
 */
export const DEVICE_PATHS = {
  authorization: '/oauth/device/code',
  token: '/oauth/device/token',
  revocation: '/oauth/device/revoke',
  verification: '/device',
} as const

/**
 * Chart sync's device routes (chart sync design 4.1). Discovery's `chart_sync` block counts only
 * when each URL is the profile's origin plus exactly its path here; otherwise chart sync is off for
 * that server and device sign-in is unaffected. A module's URL is `modules` plus 64 hex.
 */
export const CHART_SYNC_PATHS = {
  state: '/chart-sync/api/state',
  modules: '/chart-sync/api/modules/',
  instrument: '/chart-sync/api/instrument',
} as const

/** Discovery's `chart_sync` block once validated (chart sync design 4.1). Not secret. */
export type ChartSyncEndpoints = {
  /** The block's own `version` (a positive integer); the envelope version is asked per read. */
  version: number
  state: string
  modules: string
  instrument: string
}

/** What the app asks for, in this order, of whatever discovery's scopes_supported holds. */
export const DEVICE_SCOPES = ['read:market', 'read:account', 'write:orders', 'read:charts'] as const
export type DeviceScope = (typeof DEVICE_SCOPES)[number]
/** Without both the app cannot show prices or the books: such a sign-in is not kept. */
export const REQUIRED_SCOPES = [
  'read:market',
  'read:account',
] as const satisfies readonly DeviceScope[]
/** The approval page's labels (PRD "Scopes"), for the app's own lines. */
export const SCOPE_LABELS: Record<DeviceScope, string> = {
  'read:market': 'Market data',
  'read:account': 'Account',
  'write:orders': 'Trading',
  'read:charts': 'Charts',
}
/** The PRD's limit; the app sends ASCII letters, digits, space and -_.()' only. */
export const DEVICE_NAME_MAX = 40

export type AuthMethod = 'apikey' | 'device'

/** Discovery's URLs once validated against the profile's origin (design section 4). */
export type DeviceEndpoints = {
  /** The REST origin they were validated against: scheme, host and port, no path. */
  origin: string
  authorization: string
  token: string
  revocation: string
  verification: string
  /** scopes_supported ∩ DEVICE_SCOPES, in DEVICE_SCOPES order; always holds REQUIRED_SCOPES. */
  scopes: readonly DeviceScope[]
  /** Discovery's live-feed hint; `url` is null when absent or refused by the app's URL rules. */
  websocket: { url: string | null; reachableFromNetwork: boolean }
  /**
   * Discovery's `chart_sync` block (chart sync design 4.1): absent or null on a server without
   * chart sync, or when a URL is not the origin plus its CHART_SYNC_PATHS path.
   */
  chartSync?: ChartSyncEndpoints | null
}

/** What GET /.well-known/openalgo-device said (design section 4, table 4.2). */
export type DeviceAvailability =
  | { kind: 'on'; endpoints: DeviceEndpoints }
  | { kind: 'off'; reason: 'turned_off' | 'server_not_ready' | 'other' }
  /** 404, HTML, or JSON without `device_sign_in`: a server without device sign-in. */
  | { kind: 'absent' }
  | { kind: 'unusable'; reason: 'address_mismatch' | 'version' | 'scopes' }
  /** No usable answer (no reply, a 5xx, a ban): nothing is known. */
  | { kind: 'unknown'; error: ApiError }

/** RFC 8628's device authorization response, as the app keeps it in memory. */
export type DeviceAuthorization = {
  /** 256 bits; never logged, never shown, never stored. */
  deviceCode: string
  /** 'BDKF-QRTW', shown large. */
  userCode: string
  verificationUri: string
  /** Same origin as the profile (validated), opened in a Custom Tab, encoded in the QR. */
  verificationUriComplete: string
  expiresInS: number
  intervalS: number
  /** When it arrived, on the kit's wall clock (ms). */
  receivedAt: number
}

export type StartResult =
  | { kind: 'ok'; authorization: DeviceAuthorization }
  /**
   * An OAuth error from the device authorization endpoint: `temporarily_unavailable` (429, with
   * `retryAfterS`), `invalid_scope`, `invalid_client` or `invalid_request` (plain HTTP from the
   * internet). `message` is the server's sentence when it sent one.
   */
  | { kind: 'refused'; error: string; message: string | null; retryAfterS?: number }
  /** The endpoint is gone (404 or HTML) since discovery: device sign-in is no longer offered. */
  | { kind: 'gone' }
  /** No reply, a ban or a server error, as an ApiError (Network, IpBanned, Server, RateLimited). */
  | { kind: 'failed'; error: ApiError }

/** A token response, parsed. Secrets: memory and the secure store only (design section 7). */
export type TokenSet = {
  accessToken: string
  refreshToken: string
  expiresInS: number
  /** The granted `scope`, in DEVICE_SCOPES order; unknown names are dropped. */
  scopes: readonly DeviceScope[]
  /** The grant's public id (`device_id`): not a secret, never logged. */
  deviceId: string
  /** When it arrived, on the wall clock (ms). */
  receivedAt: number
}

/** One poll of the token endpoint with the device code (RFC 8628 section 3.5). */
export type PollResult =
  | { kind: 'pending' }
  /** Wait `intervalS` (the server's grown interval) from now on. */
  | { kind: 'slow_down'; intervalS: number }
  | { kind: 'approved'; tokens: TokenSet }
  | { kind: 'denied' }
  /** `expired_token`, or `invalid_grant` for the device code (used or unknown). */
  | { kind: 'expired' }
  /** Any other OAuth error (invalid_client, invalid_request, unsupported_grant_type). */
  | { kind: 'refused'; error: string; message: string | null }
  | { kind: 'gone' }
  /** No reply, a server error, a ban or a 429: the loop decides (design 5.4). */
  | { kind: 'failed'; error: ApiError }

/** What onboarding learns with a fresh sign-in, as keyStep does with a key. */
export type SignInCheck =
  | { kind: 'ok'; brokerSession: BrokerSession; broker: string | null }
  | { kind: 'error'; error: unknown }

/** How one request or one socket authenticates. */
export type WireAuth = { kind: 'apikey'; key: string } | { kind: 'bearer'; token: string }

/** A finished approval, before it is stored. */
export type DeviceSignIn = { tokens: TokenSet; endpoints: DeviceEndpoints; deviceName: string }

/** The signed-in device, as Account shows it. Not secret; still never logged. */
export type DeviceInfo = {
  /** The name this app sent as `device_name`. */
  name: string
  scopes: readonly DeviceScope[]
  signedInAt: number
  deviceId: string
}

/**
 * Whether a device profile's sign-in works now: `turned_off` (discovery says so), `not_offered`
 * (the server no longer has device sign-in), `refused` (two fresh tokens in a row were refused).
 * None of them wipes the tokens; only an authoritative `invalid_grant` signs the device out.
 */
export type SignInStatus = 'ok' | 'turned_off' | 'not_offered' | 'refused'

/** A snapshot: the same object until something changes (useSyncExternalStore). */
export type AuthState = {
  method: AuthMethod
  /** Non-null exactly when `method` is 'device'. */
  device: DeviceInfo | null
  /** The last discovery read for this profile's origin; null before the first. */
  availability: DeviceAvailability | null
  /** Always 'ok' on the API key path. */
  status: SignInStatus
  /** A device signed in without `write:orders`: every order write is refused unsent. */
  viewOnly: boolean
}

/** Why the server ended this device's sign-in (the signed-out screen's reason). */
export type SignedOutReason = 'revoked'

export type SignedOutNotice = { reason: SignedOutReason; deviceName: string; at: number }

export type AuthDiagnostics = {
  method: AuthMethod
  status: SignInStatus
  scopes: readonly DeviceScope[] | null
  /** Seconds the access token has left on the app's clock; null on the API key path. */
  accessValidForS: number | null
  lastRefreshAgoS: number | null
  /** Refreshes that failed in a row without an answer (no reply, 5xx, 429). */
  refreshFailures: number
}

/**
 * The sign-in a running app group holds (track A implements it; AppShell provides it). Account
 * and the in-app switch use it; no caller ever sees a token.
 */
export type AuthControl = {
  getState(): AuthState
  subscribe(fn: () => void): () => void
  /** Reads discovery again at the profile's origin (Account's offer and its "Check again"). */
  refreshAvailability(): Promise<DeviceAvailability>
  /**
   * Device: POSTs the refresh token to the revocation endpoint, within 5 s. 'revoked' when the
   * server answered (RFC 7009 always answers 200). API key: 'not_needed'.
   */
  revokeAtServer(): Promise<'revoked' | 'unreachable' | 'not_needed'>
  /** Deletes this profile's credential (key or tokens) and its marker. Sign-out calls it. */
  wipe(): Promise<void>
  /**
   * API key to device: stores the sign-in and deletes the API key, then resolves; the app group
   * restarts on the next tick, so the caller tells the outcome with a toast (ui/Toast survives it).
   */
  adoptDeviceSignIn(s: DeviceSignIn): Promise<void>
  /**
   * Device to API key (`key` already checked by keyStep): stores the key, revokes the grant
   * (best effort, 5 s), deletes the tokens, then resolves; the app group restarts on the next tick.
   */
  adoptApiKey(key: string): Promise<{ revoked: 'revoked' | 'unreachable' }>
  /** Account's live-feed test with this profile's credential. */
  testFeed(wsUrl: string): Promise<HandshakeResult>
  /**
   * Before a new server address is saved: on a device profile, reads discovery there and checks
   * that the address takes this device's access token (one `ping`); on 'ok' the new endpoints
   * are kept for the restart. The API key path answers 'ok' at once.
   */
  moveTo(origin: string): Promise<'ok' | 'not_this_server' | 'no_device_sign_in' | 'unreachable'>
  diagnostics(): AuthDiagnostics
}

/**
 * Device sign-in before (and outside) an app group: onboarding and the in-app switch use it
 * (track A implements it over the app's fetch, secure store and browser; the root layout provides it).
 */
export type DeviceKit = {
  readDiscovery(origin: string): Promise<DeviceAvailability>
  start(
    e: DeviceEndpoints,
    o: { deviceName: string; scopes: readonly DeviceScope[] },
  ): Promise<StartResult>
  poll(e: DeviceEndpoints, deviceCode: string): Promise<PollResult>
  /** `funds` (the broker session), then `ping` (its name), with the new access token. */
  check(origin: string, tokens: TokenSet): Promise<SignInCheck>
  testFeed(wsUrl: string, auth: WireAuth, o?: { attempts?: number }): Promise<HandshakeResult>
  /** Revokes a sign-in the app will not keep (a required permission was unticked). Best effort. */
  revoke(e: DeviceEndpoints, refreshToken: string): Promise<void>
  /**
   * Stores a new sign-in for profile `pid`, after the profile itself is saved: the tokens, the
   * profile's sign-in record, the marker last (boot sees a finished sign-in or none).
   */
  save(pid: string, s: DeviceSignIn): Promise<void>
  /** This phone's `device_name`: its model, ASCII, at most DEVICE_NAME_MAX, else 'OpenAlgo Mobile'. */
  deviceName(): string
  /** Opens the approval link in a Custom Tab (SFSafariViewController on iOS), never a WebView. */
  openApproval(url: string): Promise<void>
  /** The notice core left when the server signed this device out, or null. */
  takeSignedOutNotice(): Promise<SignedOutNotice | null>
  clearSignedOutNotice(): Promise<void>
}

export const DeviceKitContext = createContext<DeviceKit | null>(null)
export const AuthControlContext = createContext<AuthControl | null>(null)

/** The device kit the root layout provides. */
export function useDeviceKit(): DeviceKit {
  const kit = useContext(DeviceKitContext)
  if (!kit) throw new Error('DeviceKitContext is missing')
  return kit
}

/** The running app group's sign-in; AppShell provides it. */
export function useAuthControl(): AuthControl {
  const control = useContext(AuthControlContext)
  if (!control) throw new Error('AuthControlContext is missing')
  return control
}

/** The sign-in's state, re-rendering when it changes. */
export function useAuthState(): AuthState {
  const control = useAuthControl()
  return useSyncExternalStore(control.subscribe, control.getState)
}
