// The one place that talks HTTP to the server (design 7.5). The device's token goes only in the
// Authorization header (device sign-in design 8.1), never an API key in a body or a query; logs
// carry only `id status ms`.
import type { z } from 'zod'
import { NGROK_HEADER } from '~/core/config/constants'
import { log } from '~/core/log/logger'
import {
  DEFAULT_TIMEOUT_MS,
  ENDPOINTS,
  type EndpointDef,
  type EndpointId,
  AUTHED_GETS,
  type Lane,
} from './endpoints'
import {
  ApiError,
  type ApiErrorInit,
  type BanForm,
  invalidSymbols,
  isRecord,
  refusedIndexes,
  unknownFields,
} from './errors'

export type RawResponse = {
  status: number
  contentType: string
  text: string
  json?: unknown
  /** The `date` response header (1 s resolution), for the server clock. */
  date?: string
  /** Request start to the body read; `onResponse` runs after it. */
  elapsedMs?: number
}

export type RequestOptions = {
  signal?: AbortSignal
  /**
   * A read that must go out now, never joined to the same read already out (the scheduler's
   * dedupe): a read sent before an event the caller checks for, such as an order, may not show it.
   */
  fresh?: boolean
}

export type HttpClient = {
  /** POSTs `body` with the sign-in's token, classifies the reply, and parses a success with `schema`. */
  request<T>(
    id: EndpointId,
    body: Record<string, unknown>,
    schema: z.ZodType<T>,
    o?: RequestOptions,
  ): Promise<T>
  /**
   * A GET-only route. `authed` must be true exactly for the ids in `AUTHED_GETS`, which carry the
   * sign-in's token in the header; the log line is `id status ms`, never the URL.
   */
  get<T>(
    id: EndpointId,
    query: Record<string, string>,
    schema: z.ZodType<T>,
    o?: RequestOptions & { authed?: boolean },
  ): Promise<T>
  /** A GET with no credential. Throws only Network or IpBanned; any other reply comes back raw. */
  getPublic(path: string): Promise<RawResponse>
  /** POSTs `{}` with no credential: an existing endpoint answers 400 JSON (S7). A ban throws. */
  probe(id: EndpointId): Promise<'present' | 'absent' | 'unknown'>
}

/**
 * How one request authenticates: contract's `WireAuth`, restated so the client needs nothing from
 * core/auth (whose contract reaches this file through the scheduler).
 */
export type WireAuth = { kind: 'bearer'; token: string }

/**
 * A request auth source (device sign-in design 8.1): a device's access token per request. Every
 * method rejects with an ApiError, so a request it refuses is never mistaken for one that may have
 * gone (design 8.4).
 */
export type RequestAuth = {
  /** The credential for one request to `id`; `order` asks for one that lasts the send. */
  credential(id: EndpointId, o: { order: boolean }): Promise<WireAuth>
  /** A 401 `invalid_token` to `token`: the credential to send a read once more with. */
  rejected(token: string): Promise<WireAuth>
  /** A request got any other answer. */
  accepted?(token: string): void
}

export type HttpClientDeps = {
  origin: string
  fetch: typeof fetch
  /**
   * The sign-in every /api/v1 request carries. Without it the client is keyless: `getPublic` and
   * `probe` only, and `request` or `get` is a programming error.
   */
  auth?: RequestAuth
  /** Sees every endpoint response (request and probe) before it is classified. */
  onResponse?: (id: EndpointId, res: RawResponse) => void
  /**
   * A 403 "Invalid openalgo apikey": the server's gate put the account's own key in for the
   * token, so it can only mean the broker's session has ended (device sign-in design 8.3, 15).
   * Called once per such reply, before the request rejects with BrokerLoggedOut.
   */
  onBrokerLoggedOut?: () => void
}

const TAG = 'http'
const GET_HEADERS = { Accept: 'application/json', ...NGROK_HEADER }
// An /api/v1 GET answers with account data. no-store keeps OkHttp (Android) from writing it to
// the HTTP disk cache; iOS honouring a request-side no-store is unverified.
const API_GET_HEADERS = { ...GET_HEADERS, 'Cache-Control': 'no-store' }
// Flask refuses request.json without it, and the handlers turn that into a 500 (GC).
const POST_HEADERS = { ...GET_HEADERS, 'Content-Type': 'application/json' }
const ORDER_LANES: ReadonlySet<string> = new Set(['order', 'smart'])
/** The server's sentence that, on a token's request, means the broker is logged out (design 7). */
const INVALID_KEY = 'Invalid openalgo apikey'
/**
 * The fields the server's gate reads as an API key: a key anywhere sends it down the API key
 * path, ignoring the token, so none is ever sent (device-only design 7). The pinned web pages
 * still put their placeholder key in some bodies; it is dropped here.
 */
const KEY_FIELDS = ['apikey', 'api_key']

const withoutKey = (o: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(o).filter(([k]) => !KEY_FIELDS.includes(k)))

const keyless = (id: EndpointId): never => {
  throw new Error(`${id} needs a sign-in; this client is keyless`)
}

/** The gate refused the token before any endpoint ran (PRD "the device path", step 3). */
const isInvalidToken = (raw: RawResponse) =>
  raw.status === 401 && isRecord(raw.json) && raw.json.error === 'invalid_token'

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/**
 * What a request that got no reply rejects with: a dropped connection, a timeout or the
 * caller's abort. On an order lane the order may still have gone.
 */
export function noReplyError(id: EndpointId, lane: Lane = ENDPOINTS[id].lane): ApiError {
  const kind = ORDER_LANES.has(lane) ? 'MaybePlaced' : 'Network'
  return new ApiError({ kind, status: 0, endpoint: id })
}

/** A reply counts only if it is JSON with a string `status` (S6). */
const hasStatus = (json: unknown): json is Record<string, unknown> & { status: string } =>
  isRecord(json) && typeof json.status === 'string'

const isHtml = (raw: RawResponse) => raw.contentType.toLowerCase().includes('text/html')

/** Which of the two ban replies (S4) `raw` is, if any. The device sign-in wire uses it too. */
export function banFormOf(
  raw: Pick<RawResponse, 'status' | 'contentType' | 'text' | 'json'>,
): BanForm | undefined {
  if (raw.status !== 403) return undefined
  if (
    raw.contentType.toLowerCase().includes('text/plain') &&
    raw.text.startsWith('Access Denied')
  ) {
    return 'text'
  }
  if (isRecord(raw.json) && raw.json.error === 'Access Denied' && !('status' in raw.json)) {
    return 'json'
  }
  return undefined
}

/** The server's `message` as one line; a dict of field errors reads `field: reason; …`. */
function messageOf(json: unknown): string | undefined {
  if (!isRecord(json)) return undefined
  const m = json.message
  if (typeof m === 'string') return m
  if (!isRecord(m)) return undefined
  return Object.entries(m)
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(' ') : JSON.stringify(v)}`)
    .join('; ')
}

export function createHttpClient(d: HttpClientDeps): HttpClient {
  const base = d.origin.replace(/\/+$/, '')

  async function exchange(
    label: string,
    path: string,
    init: RequestInit,
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<RawResponse> {
    const started = Date.now()
    const ctrl = new AbortController()
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      ctrl.abort()
    }, timeoutMs)
    const forward = () => ctrl.abort()
    if (signal?.aborted) ctrl.abort()
    else signal?.addEventListener('abort', forward, { once: true })
    try {
      const res = await d.fetch(base + path, { ...init, credentials: 'omit', signal: ctrl.signal })
      const text = await res.text()
      const contentType = res.headers.get('content-type') ?? ''
      const elapsedMs = Date.now() - started
      log.info(TAG, `${label} ${res.status} ${elapsedMs}ms`)
      return {
        status: res.status,
        contentType,
        text,
        json: parseJson(text),
        date: res.headers.get('date') ?? undefined,
        elapsedMs,
      }
    } catch (e) {
      log.info(TAG, `${label} ${timedOut ? 'timeout' : 'failed'} ${Date.now() - started}ms`)
      throw e
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', forward)
    }
  }

  /** The classification table (first match wins); null means a success to parse. */
  function failureOf(id: EndpointId, def: EndpointDef, raw: RawResponse): ApiError | null {
    const s = raw.status
    const ok = s >= 200 && s < 300
    const orderLane = ORDER_LANES.has(def.lane)
    const serverMessage = messageOf(raw.json)
    const fail = (kind: ApiErrorInit['kind'], extra: Partial<ApiErrorInit> = {}) =>
      new ApiError({ kind, status: s, endpoint: id, serverMessage, ...extra })

    const banForm = banFormOf(raw)
    if (banForm) return fail('IpBanned', { banForm })
    if (s === 429) return fail('RateLimited')
    if (!hasStatus(raw.json)) {
      if (ok && def.expect !== 'json') return null
      if ((s === 200 || s === 404) && isHtml(raw)) return fail('Unsupported')
      // A proxy's page (nginx 502/504, Cloudflare 520/524) or a crash page: the order may have
      // reached the broker. 501 and 503 mean the request was never forwarded. A 2xx the app
      // cannot read was still accepted, so the order may exist too.
      if (orderLane && (ok || (s >= 500 && s !== 501 && s !== 503))) return fail('MaybePlaced')
      return fail('Server')
    }
    const oauthError = typeof raw.json.error === 'string' ? raw.json.error : null
    // A malformed header is a bug in the app, not something to send again.
    if (s === 401 && oauthError === 'invalid_request') return fail('Server')
    if (s === 403 && oauthError !== null) return fail('NotPermitted')
    if (s === 403 && serverMessage === INVALID_KEY) {
      // The gate substituted the account's own key, so this can only be the broker's session
      // (design 8.3, 15): recorded at once (the banner, stale styling, polling paused).
      try {
        d.onBrokerLoggedOut?.()
      } catch (e) {
        log.warn(TAG, 'the broker logout could not be recorded', e)
      }
      return fail('BrokerLoggedOut')
    }
    if (s === 403 && serverMessage?.includes('Semi-Auto')) return fail('SemiAutoBlocked')
    const unknown = s === 400 ? unknownFields(raw.json) : undefined
    if (unknown || s === 404 || s === 501) return fail('Unsupported', { unknownFields: unknown })
    if ((s >= 400 && s < 500) || (ok && raw.json.status === 'error')) {
      return fail(
        'Validation',
        s === 400
          ? { invalidSymbols: invalidSymbols(raw.json), refusedAt: refusedIndexes(raw.json) }
          : {},
      )
    }
    if (s === 502 && orderLane) return fail('MaybePlaced')
    if (!ok) return fail('Server')
    return null
  }

  /** Reports the reply, classifies it, and parses a success with `schema`. */
  function settle<T>(id: EndpointId, def: EndpointDef, raw: RawResponse, schema: z.ZodType<T>): T {
    d.onResponse?.(id, raw)
    const failure = failureOf(id, def, raw)
    if (failure) throw failure
    const parsed = schema.safeParse(def.expect === 'json' ? raw.json : raw.text)
    if (parsed.success) return parsed.data
    const paths = new Set(parsed.error.issues.map((i) => i.path.map(String).join('.') || '(root)'))
    log.warn(TAG, `${id} schema mismatch at ${[...paths].join(', ')}`)
    // Only a 2xx gets here. On an order lane the server took the request, so the order may
    // exist: never Server, which would invite a second send (design 7.10).
    const kind = ORDER_LANES.has(def.lane) ? 'MaybePlaced' : 'Server'
    throw new ApiError({ kind, status: raw.status, endpoint: id })
  }

  /**
   * A request with the auth source's credential (design 8.1, 8.3): a 401 `invalid_token` gets one
   * more try for a read, after the refresh; an order is never sent again (AuthRetry, 8.4).
   */
  async function authed<T>(
    auth: RequestAuth,
    id: EndpointId,
    def: EndpointDef,
    build: (cred: WireAuth) => { path: string; init: RequestInit },
    schema: z.ZodType<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    const order = ORDER_LANES.has(def.lane)
    /**
     * A credential that could not be had sent nothing: the auth source's own ApiError, and
     * anything else it throws becomes one, so an order shell never takes it for a send that
     * threw (design 8.4: never MaybePlaced, never Server for the order's endpoint).
     */
    const credentialFor = async (get: () => Promise<WireAuth>): Promise<WireAuth> => {
      try {
        return await get()
      } catch (e) {
        if (e instanceof ApiError) throw e
        throw new ApiError({ kind: 'AuthRetry', status: 0, endpoint: id })
      }
    }
    let cred = await credentialFor(() => auth.credential(id, { order }))
    for (let attempt = 0; ; attempt++) {
      const { path, init } = build(cred)
      let raw: RawResponse
      try {
        raw = await exchange(id, path, init, def.timeoutMs, signal)
      } catch {
        throw noReplyError(id, def.lane)
      }
      if (isInvalidToken(raw)) {
        d.onResponse?.(id, raw)
        const refused = cred.token
        if (order || attempt > 0) {
          // The refresh starts for the next attempt; this one is not sent again.
          void credentialFor(() => auth.rejected(refused)).catch(() => {})
          throw new ApiError({ kind: 'AuthRetry', status: 401, endpoint: id })
        }
        cred = await credentialFor(() => auth.rejected(refused))
        continue
      }
      auth.accepted?.(cred.token)
      return settle(id, def, raw, schema)
    }
  }

  return {
    async request(id, body, schema, o) {
      const def = ENDPOINTS[id]
      if (def.method !== 'POST') {
        throw new Error(`${id} is a GET route; request() takes POST routes only`)
      }
      const auth = d.auth ?? keyless(id)
      return authed(
        auth,
        id,
        def,
        (cred) => ({
          path: def.path,
          init: {
            method: 'POST',
            headers: { ...POST_HEADERS, Authorization: `Bearer ${cred.token}` },
            body: JSON.stringify(withoutKey(body)),
          },
        }),
        schema,
        o?.signal,
      )
    },

    async get(id, query, schema, o) {
      const def = ENDPOINTS[id]
      if (def.method !== 'GET') {
        throw new Error(`${id} is a POST route; get() takes GET routes only`)
      }
      const needsAuth = AUTHED_GETS.has(id)
      if (!!o?.authed !== needsAuth) {
        throw new Error(`${id} ${needsAuth ? 'needs authed: true' : 'takes no sign-in'}`)
      }
      const auth = d.auth ?? keyless(id)
      const pairs = Object.entries(withoutKey(query)).map(
        ([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`,
      )
      const path = def.path + (pairs.length ? `?${pairs.join('&')}` : '')
      if (needsAuth) {
        return authed(
          auth,
          id,
          def,
          (cred) => ({
            path,
            init: {
              method: 'GET',
              headers: { ...API_GET_HEADERS, Authorization: `Bearer ${cred.token}` },
            },
          }),
          schema,
          o?.signal,
        )
      }
      // A route the server takes with no credential (`none` in core/auth/scopes.ts).
      let raw: RawResponse
      try {
        raw = await exchange(
          id,
          path,
          { method: 'GET', headers: API_GET_HEADERS },
          def.timeoutMs,
          o?.signal,
        )
      } catch {
        throw noReplyError(id, def.lane)
      }
      return settle(id, def, raw, schema)
    },

    async getPublic(path) {
      let raw: RawResponse
      try {
        raw = await exchange(
          path,
          path,
          { method: 'GET', headers: GET_HEADERS },
          DEFAULT_TIMEOUT_MS,
        )
      } catch {
        throw new ApiError({ kind: 'Network', status: 0, endpoint: path })
      }
      const banForm = banFormOf(raw)
      if (banForm) {
        throw new ApiError({ kind: 'IpBanned', status: raw.status, endpoint: path, banForm })
      }
      return raw
    },

    async probe(id) {
      let raw: RawResponse
      try {
        raw = await exchange(
          `probe ${id}`,
          ENDPOINTS[id].path,
          { method: 'POST', headers: POST_HEADERS, body: '{}' },
          DEFAULT_TIMEOUT_MS,
        )
      } catch {
        return 'unknown'
      }
      d.onResponse?.(id, raw)
      const banForm = banFormOf(raw)
      if (banForm) {
        throw new ApiError({ kind: 'IpBanned', status: raw.status, endpoint: id, banForm })
      }
      if (raw.status === 404) return 'absent'
      if (raw.status === 400 && hasStatus(raw.json)) return 'present'
      if (raw.status === 200 && !hasStatus(raw.json) && isHtml(raw)) return 'absent'
      return 'unknown'
    },
  }
}
