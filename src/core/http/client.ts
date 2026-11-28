// The one place that talks HTTP to the server (design 7.5). The key goes only in a POST
// body; a device profile's token only in the Authorization header (device sign-in design 8.1);
// logs carry only `id status ms`.
import type { z } from 'zod'
import { NGROK_HEADER } from '~/core/config/constants'
import { log } from '~/core/log/logger'
import {
  DEFAULT_TIMEOUT_MS,
  ENDPOINTS,
  type EndpointDef,
  type EndpointId,
  KEYED_GETS,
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
  /** POSTs `body` plus the key, classifies the reply, and parses a success with `schema`. */
  request<T>(
    id: EndpointId,
    body: Record<string, unknown>,
    schema: z.ZodType<T>,
    o?: RequestOptions,
  ): Promise<T>
  /**
   * A GET-only route. `withKey` must be true exactly for the ids in `KEYED_GETS`, whose key is
   * appended last in the query; the log line is `id status ms`, never the URL.
   */
  get<T>(
    id: EndpointId,
    query: Record<string, string>,
    schema: z.ZodType<T>,
    o?: RequestOptions & { withKey?: boolean },
  ): Promise<T>
  /** A keyless GET. Throws only Network or IpBanned; any other reply comes back raw. */
  getPublic(path: string): Promise<RawResponse>
  /** POSTs `{}` with no key: an existing endpoint answers 400 JSON (S7). A ban throws. */
  probe(id: EndpointId): Promise<'present' | 'absent' | 'unknown'>
}

/**
 * How one request authenticates: contract's `WireAuth`, restated so the client needs nothing from
 * core/auth (whose contract reaches this file through the scheduler).
 */
export type WireAuth = { kind: 'apikey'; key: string } | { kind: 'bearer'; token: string }

/**
 * A request auth source (device sign-in design 8.1): per request, `{kind:'apikey', key}` or
 * `{kind:'bearer', token}`. Every method rejects with an ApiError, so a request it refuses is
 * never mistaken for one that may have gone (design 8.4).
 */
export type RequestAuth = {
  /** The credential for one request to `id`; `order` asks for one that lasts the send. */
  credential(id: EndpointId, o: { order: boolean }): Promise<WireAuth>
  /** A 401 `invalid_token` to `token`: the credential to send a read once more with. */
  rejected(token: string): Promise<WireAuth>
  /** A bearer request got any other answer. */
  accepted?(token: string): void
}

type KeySource = {
  /** Today's API key source (kept: onboarding's keyStep and every API key profile use it). */
  getKey: () => string
  auth?: never
}
type AuthSource = { auth: RequestAuth; getKey?: never }

export type HttpClientDeps = {
  origin: string
  fetch: typeof fetch
  /** Splits a 403 "Invalid openalgo apikey" on an endpoint that also checks the broker. */
  resolveAuth403: () => Promise<'key_invalid' | 'broker_logged_out'>
  /** Sees every endpoint response (request and probe) before it is classified. */
  onResponse?: (id: EndpointId, res: RawResponse) => void
} & (KeySource | AuthSource)

const TAG = 'http'
const GET_HEADERS = { Accept: 'application/json', ...NGROK_HEADER }
// A keyed GET carries the API key in its URL. no-store keeps OkHttp (Android) from writing
// that URL to the HTTP disk cache; iOS honouring a request-side no-store is unverified.
const KEYED_GET_HEADERS = { ...GET_HEADERS, 'Cache-Control': 'no-store' }
// Flask refuses request.json without it, and the handlers turn that into a 500 (GC).
const POST_HEADERS = { ...GET_HEADERS, 'Content-Type': 'application/json' }
const ORDER_LANES: ReadonlySet<string> = new Set(['order', 'smart'])
const INVALID_KEY = 'Invalid openalgo apikey'
/** The body fields the server's gate reads as an API key: a bearer request carries none. */
const KEY_FIELDS = ['apikey', 'api_key']

const withoutKey = (o: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(o).filter(([k]) => !KEY_FIELDS.includes(k)))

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
  async function failureOf(
    id: EndpointId,
    def: EndpointDef,
    raw: RawResponse,
    bearer: boolean,
  ): Promise<ApiError | null> {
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
    if (bearer) {
      const oauthError = typeof raw.json.error === 'string' ? raw.json.error : null
      // A malformed header is a bug in the app, not something to send again.
      if (s === 401 && oauthError === 'invalid_request') return fail('Server')
      if (s === 403 && oauthError !== null) return fail('NotPermitted')
      if (s === 403 && serverMessage === INVALID_KEY) {
        // The gate substituted the account's own key, so this can only be the broker's session
        // (design 8.3, 15). The split is still asked, so the logged-out broker is recorded as on
        // the key path (the banner, stale styling, polling paused); a device profile's sends no
        // `search` (core/credentials/status.ts), and its answer cannot make this a bad key.
        try {
          await d.resolveAuth403()
        } catch (e) {
          if (e instanceof ApiError && e.kind === 'IpBanned') return e
        }
        return fail('BrokerLoggedOut')
      }
    }
    if (s === 403 && serverMessage?.includes('Semi-Auto')) return fail('SemiAutoBlocked')
    if (s === 403 && serverMessage === INVALID_KEY) {
      if (def.keyOnly) return fail('KeyInvalid')
      let split: 'key_invalid' | 'broker_logged_out'
      try {
        split = await d.resolveAuth403()
      } catch (e) {
        if (e instanceof ApiError && e.kind === 'IpBanned') return e
        // The key check got no answer: the 403 stands (status 403), so it is never retried.
        log.warn(TAG, `${id} 403: the key check failed`)
        return fail('Server')
      }
      return fail(split === 'key_invalid' ? 'KeyInvalid' : 'BrokerLoggedOut')
    }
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
  async function settle<T>(
    id: EndpointId,
    def: EndpointDef,
    raw: RawResponse,
    schema: z.ZodType<T>,
    bearer = false,
  ): Promise<T> {
    d.onResponse?.(id, raw)
    const failure = await failureOf(id, def, raw, bearer)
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
      if (cred.kind === 'bearer' && isInvalidToken(raw)) {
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
      if (cred.kind === 'bearer') auth.accepted?.(cred.token)
      return settle(id, def, raw, schema, cred.kind === 'bearer')
    }
  }

  return {
    async request(id, body, schema, o) {
      const def = ENDPOINTS[id]
      if (def.method !== 'POST') {
        throw new Error(`${id} is a GET route, which takes the key in its URL; the app sends none`)
      }
      if (d.auth) {
        return authed(
          d.auth,
          id,
          def,
          (cred) => ({
            path: def.path,
            init:
              cred.kind === 'apikey'
                ? {
                    method: 'POST',
                    headers: POST_HEADERS,
                    body: JSON.stringify({ ...body, apikey: cred.key }),
                  }
                : {
                    method: 'POST',
                    headers: { ...POST_HEADERS, Authorization: `Bearer ${cred.token}` },
                    // A key anywhere sends the gate down the API key path, ignoring the token.
                    body: JSON.stringify(withoutKey(body)),
                  },
          }),
          schema,
          o?.signal,
        )
      }
      const payload = JSON.stringify({ ...body, apikey: (d.getKey as () => string)() })
      let raw: RawResponse
      try {
        raw = await exchange(
          id,
          def.path,
          { method: 'POST', headers: POST_HEADERS, body: payload },
          def.timeoutMs,
          o?.signal,
        )
      } catch {
        throw noReplyError(id, def.lane)
      }
      return settle(id, def, raw, schema)
    },

    async get(id, query, schema, o) {
      const def = ENDPOINTS[id]
      if (def.method !== 'GET') {
        throw new Error(`${id} is a POST route; get() takes GET routes only`)
      }
      const keyed = KEYED_GETS.has(id)
      if (!!o?.withKey !== keyed) {
        throw new Error(`${id} ${keyed ? 'needs withKey: true' : 'takes no key'}`)
      }
      const pairs = Object.entries(query).map(
        ([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`,
      )
      if (keyed && d.auth) {
        const plain = Object.entries(query)
          .filter(([k]) => !KEY_FIELDS.includes(k))
          .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
        return authed(
          d.auth,
          id,
          def,
          (cred) =>
            cred.kind === 'apikey'
              ? {
                  path: `${def.path}?${[...pairs, `apikey=${encodeURIComponent(cred.key)}`].join('&')}`,
                  init: { method: 'GET', headers: KEYED_GET_HEADERS },
                }
              : {
                  // No key in the URL at all: the header carries the credential.
                  path: def.path + (plain.length ? `?${plain.join('&')}` : ''),
                  init: {
                    method: 'GET',
                    headers: { ...KEYED_GET_HEADERS, Authorization: `Bearer ${cred.token}` },
                  },
                },
          schema,
          o?.signal,
        )
      }
      if (keyed) pairs.push(`apikey=${encodeURIComponent((d.getKey as () => string)())}`)
      const path = def.path + (pairs.length ? `?${pairs.join('&')}` : '')
      let raw: RawResponse
      try {
        raw = await exchange(
          id,
          path,
          { method: 'GET', headers: KEYED_GET_HEADERS },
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
