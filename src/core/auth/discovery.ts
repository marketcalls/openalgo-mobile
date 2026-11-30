// Device sign-in detection (design section 4): one keyless GET of /.well-known/openalgo-device at
// the profile's own origin. The app never rebuilds the URLs it gives: it checks that each one is
// the origin the phone used plus exactly its fixed path, so a token or a code can never reach any
// other route (Remote MCP's /oauth/* among them, design section 11).
import { z } from 'zod'
import { readProduct, SERVER_PRODUCTS, type ServerProduct } from '~/core/config/product'
import { DeviceEndpointsSchema } from '~/core/config/profile'
import type { ProfileStorage } from '~/core/config/storage'
import { checkWsUrl, normalizeServerUrl } from '~/core/config/urlRules'
import type { HttpClient, RawResponse } from '~/core/http/client'
import { ApiError, isRecord } from '~/core/http/errors'
import {
  CHART_SYNC_PATHS,
  type ChartSyncEndpoints,
  DEVICE_AUTH_VERSION,
  DEVICE_CLIENT_ID,
  DEVICE_PATHS,
  DEVICE_SCOPES,
  type DeviceAvailability,
  type DeviceEndpoints,
  type DeviceScope,
  DISCOVERY_PATH,
  REQUIRED_SCOPES,
} from './contract'

type Opts = { allowDevHosts: boolean }

const isHtml = (raw: RawResponse) => raw.contentType.toLowerCase().includes('text/html')

// scheme://authority/path with no query and no fragment: anything else fails to match.
const URL_SHAPE = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)(\/[^?#]*)?$/i

/** The origin as urlRules folds it (scheme and host lowercased, default ports dropped). */
function originOf(url: string): string | null {
  const n = normalizeServerUrl(url, { allowDevHosts: true })
  return n.ok ? n.url : null
}

/**
 * `url` is `origin` (scheme, host and port, after folding) plus exactly `path`, with no user
 * info, query or fragment. A scheme downgrade is a different origin.
 */
export function isOriginPath(url: unknown, origin: string, path: string): url is string {
  if (typeof url !== 'string') return false
  const m = URL_SHAPE.exec(url)
  if (!m) return false
  const [, scheme = '', authority = '', p = ''] = m
  if (p !== path || authority.includes('@')) return false
  const mine = originOf(origin)
  return mine !== null && originOf(`${scheme}://${authority}`) === mine
}

const VERSION: DeviceAvailability = { kind: 'unusable', reason: 'version' }
const MISMATCH: DeviceAvailability = { kind: 'unusable', reason: 'address_mismatch' }

function offReason(v: unknown): 'turned_off' | 'server_not_ready' | 'other' {
  return v === 'turned_off' || v === 'server_not_ready' ? v : 'other'
}

/** scopes_supported ∩ DEVICE_SCOPES, in DEVICE_SCOPES order. */
function scopesOf(v: unknown): DeviceScope[] {
  const listed = Array.isArray(v) ? v : []
  return DEVICE_SCOPES.filter((s) => listed.includes(s))
}

/**
 * Discovery's `chart_sync` block (chart sync design 4.1): each URL the origin plus exactly its
 * CHART_SYNC_PATHS path, as the sign-in URLs are, and a positive integer `version`; anything else
 * turns chart sync off for this server (null) and leaves device sign-in as it is. Undefined when
 * the server sent no block, so a server without chart sync reads exactly as before.
 */
function chartSyncOf(v: unknown, base: string): ChartSyncEndpoints | null | undefined {
  if (v === undefined) return undefined
  if (!isRecord(v)) return null
  const { version, state_endpoint: state, module_endpoint: modules } = v
  const instrument = v.instrument_endpoint
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return null
  if (
    !isOriginPath(state, base, CHART_SYNC_PATHS.state) ||
    !isOriginPath(modules, base, CHART_SYNC_PATHS.modules) ||
    !isOriginPath(instrument, base, CHART_SYNC_PATHS.instrument)
  ) {
    return null
  }
  return { version, state, modules, instrument }
}

/** The product a reading's discovery document named (owner 2026-11-30), or null. */
export function discoveryProduct(a: DeviceAvailability): ServerProduct | null {
  return 'product' in a && a.product !== undefined ? a.product : null
}

/**
 * Every outcome of design table 4.2 from one discovery reply, checked against `origin` as 4.3
 * says, with the `product` the document names. Pure: `readDiscovery` sends the request.
 */
export function parseDiscovery(raw: RawResponse, origin: string, o: Opts): DeviceAvailability {
  const s = raw.status
  if (s >= 500 || s === 429) {
    const kind = s === 429 ? 'RateLimited' : 'Server'
    return { kind: 'unknown', error: new ApiError({ kind, status: s, endpoint: DISCOVERY_PATH }) }
  }
  if (s === 404 || isHtml(raw)) return { kind: 'absent' }
  const j = raw.json
  if (s !== 200 || !isRecord(j) || typeof j.device_sign_in !== 'boolean') return { kind: 'absent' }
  const product = readProduct(j.product)
  const named = product === null ? {} : { product }
  if (!j.device_sign_in) return { kind: 'off', reason: offReason(j.reason), ...named }

  if (j.device_auth_version !== DEVICE_AUTH_VERSION || j.api_bearer !== true) {
    return { ...VERSION, ...named }
  }
  if (
    'clients_supported' in j &&
    !(Array.isArray(j.clients_supported) && j.clients_supported.includes(DEVICE_CLIENT_ID))
  ) {
    return { ...VERSION, ...named }
  }

  const base = originOf(origin)
  if (base === null) return { ...MISMATCH, ...named }
  const urls = {
    authorization: j.device_authorization_endpoint,
    token: j.token_endpoint,
    revocation: j.revocation_endpoint,
    verification: j.verification_uri,
  }
  if (
    !isOriginPath(urls.authorization, base, DEVICE_PATHS.authorization) ||
    !isOriginPath(urls.token, base, DEVICE_PATHS.token) ||
    !isOriginPath(urls.revocation, base, DEVICE_PATHS.revocation) ||
    !isOriginPath(urls.verification, base, DEVICE_PATHS.verification)
  ) {
    return { ...MISMATCH, ...named }
  }

  const scopes = scopesOf(j.scopes_supported)
  if (!REQUIRED_SCOPES.every((r) => scopes.includes(r))) {
    return { kind: 'unusable', reason: 'scopes', ...named }
  }

  const ws = isRecord(j.websocket) ? j.websocket : {}
  const wsCheck = typeof ws.url === 'string' ? checkWsUrl(ws.url, o) : null
  const chartSync = chartSyncOf(j.chart_sync, base)
  const endpoints: DeviceEndpoints = {
    origin: base,
    // The server's own URLs, never rebuilt by the app (PRD item 2), now known to be safe.
    authorization: urls.authorization,
    token: urls.token,
    revocation: urls.revocation,
    verification: urls.verification,
    scopes,
    websocket: {
      url: wsCheck?.ok ? wsCheck.url : null,
      reachableFromNetwork: ws.reachable_from_network !== false,
    },
    ...(chartSync === undefined ? {} : { chartSync }),
  }
  return { kind: 'on', endpoints, ...named }
}

/** GET /.well-known/openalgo-device, keyless, through the client's `getPublic` (design 4.1). */
export async function readDiscovery(
  http: Pick<HttpClient, 'getPublic'>,
  origin: string,
  o: Opts,
): Promise<DeviceAvailability> {
  let raw: RawResponse
  try {
    raw = await http.getPublic(DISCOVERY_PATH)
  } catch (e) {
    const error =
      e instanceof ApiError
        ? e
        : new ApiError({ kind: 'Network', status: 0, endpoint: DISCOVERY_PATH })
    return { kind: 'unknown', error }
  }
  return parseDiscovery(raw, origin, o)
}

// --- The last reading, per profile (design 4.1): `oa.<pid>.deviceAvailability`, not secret ---

const DAY_MS = 86_400_000
const NAME = 'deviceAvailability'

// discovery's product, kept (a reading stored before products has none)
const product = z.enum(SERVER_PRODUCTS).optional().catch(undefined)
const StoredAvailability = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('on'), endpoints: DeviceEndpointsSchema, product }),
  z.object({
    kind: z.literal('off'),
    reason: z.enum(['turned_off', 'server_not_ready', 'other']),
    product,
  }),
  z.object({ kind: z.literal('absent') }),
  z.object({
    kind: z.literal('unusable'),
    reason: z.enum(['address_mismatch', 'version', 'scopes']),
    product,
  }),
  // The error is kept by its kind and status only.
  z.object({
    kind: z.literal('unknown'),
    error: z.object({ kind: z.string(), status: z.number(), endpoint: z.string() }),
  }),
])
const StoredSchema = z.object({
  at: z.number(),
  origin: z.string(),
  availability: StoredAvailability,
})

export type CachedAvailability = { at: number; availability: DeviceAvailability }

function revive(a: z.infer<typeof StoredAvailability>): DeviceAvailability {
  if (a.kind !== 'unknown') return a
  return {
    kind: 'unknown',
    error: new ApiError({
      kind: a.error.kind as ApiError['kind'],
      status: a.error.status,
      endpoint: a.error.endpoint,
    }),
  }
}

export function createAvailabilityCache(storage: Pick<ProfileStorage, 'getJSON' | 'setJSON'>) {
  return {
    /** The last reading for `origin`; a reading for another origin is none. */
    async load(origin: string): Promise<CachedAvailability | null> {
      const v = await storage.getJSON(NAME, StoredSchema)
      if (!v || v.origin !== origin) return null
      return { at: v.at, availability: revive(v.availability) }
    },
    async save(origin: string, availability: DeviceAvailability, at: number): Promise<void> {
      const stored =
        availability.kind === 'unknown'
          ? {
              kind: 'unknown',
              error: {
                kind: availability.error.kind,
                status: availability.error.status,
                endpoint: availability.error.endpoint,
              },
            }
          : availability
      await storage.setJSON(NAME, { at, origin, availability: stored })
    },
    /** Younger than 24 h and an answer; an unknown reading is always read again. */
    isFresh(c: CachedAvailability, now: number): boolean {
      const age = now - c.at
      return c.availability.kind !== 'unknown' && age >= 0 && age < DAY_MS
    },
  }
}

export type AvailabilityCache = ReturnType<typeof createAvailabilityCache>
