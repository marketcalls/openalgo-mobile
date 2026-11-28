// The device sign-in endpoints on the wire (design 5, 7.4; PRD "Endpoints"): RFC 8628's code and
// token requests, the refresh grant and RFC 7009's revoke, form-encoded to the validated
// endpoints only. No Authorization header and no API key ever goes with them; the codes and
// tokens travel in the form body and nowhere else, and a log line is `device <step> <status> <ms>`.
import { NGROK_HEADER } from '~/core/config/constants'
import { banFormOf } from '~/core/http/client'
import { ApiError, isRecord } from '~/core/http/errors'
import { log } from '~/core/log/logger'
import {
  DEVICE_CLIENT_ID,
  DEVICE_PATHS,
  DEVICE_SCOPES,
  type DeviceEndpoints,
  type DeviceScope,
  type PollResult,
  type StartResult,
  type TokenSet,
} from './contract'
import { isOriginPath } from './discovery'

const TAG = 'device'
/** The endpoint id a refresh's own failure carries: never an order's (design 8.4). */
export const SIGN_IN_ENDPOINT = 'device-sign-in'
const TIMEOUT_MS = 15_000
const REVOKE_TIMEOUT_MS = 5_000
const DEVICE_CODE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
const HEADERS = {
  Accept: 'application/json',
  'Content-Type': 'application/x-www-form-urlencoded',
  ...NGROK_HEADER,
}
const USER_CODE_ALPHABET = /[^BCDFGHJKLMNPQRSTVWXZ]/g
const ADDRESS_MISMATCH =
  "This server's sign-in link does not match the address you entered. Use the address you open OpenAlgo with, or your API key."

/** A refresh's answer, as design 7.4's table reads it. */
export type RefreshResult =
  | { kind: 'ok'; tokens: TokenSet }
  /** Signed out: never retried. */
  | { kind: 'invalid_grant' }
  /** invalid_request, invalid_client, invalid_scope, unsupported_grant_type (or another error). */
  | { kind: 'refused'; error: string; message: string | null }
  /** 404 or HTML: discovery decides what it means. */
  | { kind: 'gone' }
  | { kind: 'rate_limited'; retryAfterS: number | null; error: ApiError }
  /** A 5xx with a JSON body: the server answered and did not rotate. */
  | { kind: 'server'; error: ApiError }
  /** No reply, a proxy's page, or a 200 the app cannot read: the server may have rotated. */
  | { kind: 'no_reply'; error: ApiError }
  | { kind: 'banned'; error: ApiError }

export type DeviceWire = {
  start(
    e: DeviceEndpoints,
    o: { deviceName: string; scopes: readonly DeviceScope[] },
  ): Promise<StartResult>
  poll(e: DeviceEndpoints, deviceCode: string): Promise<PollResult>
  refresh(e: DeviceEndpoints, refreshToken: string): Promise<RefreshResult>
  /** RFC 7009, within 5 s: 'revoked' when the server answered 2xx. */
  revoke(e: DeviceEndpoints, refreshToken: string): Promise<'revoked' | 'unreachable'>
}

type Reply = {
  status: number
  contentType: string
  text: string
  json: unknown
  retryAfter: string | null
}

/** RFC 8628 6.1's normalisation: uppercase, every character outside the alphabet dropped. */
export function normalizeUserCode(code: string): string {
  return code.toUpperCase().replace(USER_CODE_ALPHABET, '')
}

/** application/x-www-form-urlencoded, built by hand (React Native's URLSearchParams is partial). */
function formBody(fields: Record<string, string>): string {
  return Object.entries(fields)
    .map(([k, v]) => `${encode(k)}=${encode(v)}`)
    .join('&')
}
const encode = (v: string) => encodeURIComponent(v).replace(/%20/g, '+')

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

const isHtml = (r: Reply) => r.contentType.toLowerCase().includes('text/html')
const errorOf = (r: Reply) =>
  isRecord(r.json) && typeof r.json.error === 'string' ? r.json.error : null
const messageOf = (r: Reply): string | null => {
  if (!isRecord(r.json)) return null
  const m = r.json.error_description ?? r.json.message
  return typeof m === 'string' && m.trim() !== '' ? m : null
}
const retryAfterS = (r: Reply): number | null => {
  const n = r.retryAfter === null ? Number.NaN : Number(r.retryAfter.trim())
  return Number.isFinite(n) && n >= 0 ? Math.ceil(n) : null
}
/** 404 or an HTML page: the route is not there (any more). */
const isGone = (r: Reply) => r.status === 404 || isHtml(r)

/** The granted scopes in DEVICE_SCOPES order; names this app does not know are dropped. */
function scopesOf(scope: unknown): DeviceScope[] {
  const names = typeof scope === 'string' ? scope.split(/\s+/) : []
  return DEVICE_SCOPES.filter((s) => names.includes(s))
}

function tokensOf(json: unknown, receivedAt: number): TokenSet | null {
  if (!isRecord(json)) return null
  const { access_token, refresh_token, expires_in, token_type, scope, device_id } = json
  if (typeof access_token !== 'string' || access_token === '') return null
  if (typeof refresh_token !== 'string' || refresh_token === '') return null
  if (typeof expires_in !== 'number' || !Number.isFinite(expires_in) || expires_in <= 0) return null
  if (
    token_type !== undefined &&
    (typeof token_type !== 'string' || token_type.toLowerCase() !== 'bearer')
  ) {
    return null
  }
  return {
    accessToken: access_token,
    refreshToken: refresh_token,
    expiresInS: expires_in,
    scopes: scopesOf(scope),
    deviceId: typeof device_id === 'string' ? device_id : '',
    receivedAt,
  }
}

/** `complete` is `verificationUri` plus exactly one `user_code` whose value is `userCode`. */
function completeMatches(complete: unknown, verificationUri: string, userCode: string): boolean {
  if (typeof complete !== 'string' || !complete.startsWith(`${verificationUri}?`)) return false
  const query = complete.slice(verificationUri.length + 1)
  if (query.includes('#') || query.includes('&')) return false
  const [k, v = ''] = query.split('=')
  if (k !== 'user_code') return false
  let value: string
  try {
    value = decodeURIComponent(v.replace(/\+/g, ' '))
  } catch {
    return false
  }
  const shown = normalizeUserCode(userCode)
  return shown.length === 8 && normalizeUserCode(value) === shown
}

const failure = (kind: ApiError['kind'], status: number, endpoint: string, extra = {}) =>
  new ApiError({ kind, status, endpoint, ...extra })

export function createDeviceWire(d: { fetch: typeof fetch; now: () => number }): DeviceWire {
  /** One form POST; null when no reply came (a dropped connection or the timeout). */
  async function post(
    step: string,
    url: string,
    fields: Record<string, string>,
    timeoutMs = TIMEOUT_MS,
  ): Promise<Reply | null> {
    const started = d.now()
    const ctrl = new AbortController()
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      ctrl.abort()
    }, timeoutMs)
    try {
      const res = await d.fetch(url, {
        method: 'POST',
        headers: HEADERS,
        body: formBody(fields),
        credentials: 'omit',
        signal: ctrl.signal,
      })
      const text = await res.text()
      log.info(TAG, `device ${step} ${res.status} ${d.now() - started}ms`)
      return {
        status: res.status,
        contentType: res.headers.get('content-type') ?? '',
        text,
        json: parseJson(text),
        retryAfter: res.headers.get('retry-after'),
      }
    } catch {
      log.info(TAG, `device ${step} ${timedOut ? 'timeout' : 'failed'} ${d.now() - started}ms`)
      return null
    } finally {
      clearTimeout(timer)
    }
  }

  /** A ban, a 429 or a 5xx, as the ApiError the callers share; null for anything else. */
  function commonFailure(r: Reply, endpoint: string): ApiError | null {
    const banForm = banFormOf(r)
    if (banForm) return failure('IpBanned', r.status, endpoint, { banForm })
    if (r.status === 429) return failure('RateLimited', 429, endpoint)
    if (r.status >= 500) return failure('Server', r.status, endpoint)
    return null
  }

  return {
    async start(e, o) {
      const r = await post('code', e.authorization, {
        client_id: DEVICE_CLIENT_ID,
        scope: o.scopes.join(' '),
        device_name: o.deviceName,
      })
      if (r !== null && r.status === 429 && !banFormOf(r)) {
        return {
          kind: 'refused',
          error: errorOf(r) ?? 'temporarily_unavailable',
          message: messageOf(r),
          retryAfterS: retryAfterS(r) ?? 60,
        }
      }
      if (r === null)
        return { kind: 'failed', error: failure('Network', 0, DEVICE_PATHS.authorization) }
      const common = commonFailure(r, DEVICE_PATHS.authorization)
      if (common) return { kind: 'failed', error: common }
      if (isGone(r)) return { kind: 'gone' }
      const error = errorOf(r)
      if (r.status !== 200 || error !== null) {
        return { kind: 'refused', error: error ?? 'invalid_response', message: messageOf(r) }
      }
      const j = isRecord(r.json) ? r.json : {}
      const { device_code, user_code, verification_uri, verification_uri_complete } = j
      const expiresIn = j.expires_in
      const interval = j.interval ?? 5
      if (
        typeof device_code !== 'string' ||
        device_code === '' ||
        typeof user_code !== 'string' ||
        typeof expiresIn !== 'number' ||
        !(expiresIn > 0) ||
        typeof interval !== 'number' ||
        !(interval > 0)
      ) {
        return { kind: 'refused', error: 'invalid_response', message: null }
      }
      // The links must be the address the phone used (design 4.3): verified, never rebuilt.
      if (
        !isOriginPath(verification_uri, e.origin, DEVICE_PATHS.verification) ||
        !completeMatches(verification_uri_complete, verification_uri, user_code)
      ) {
        return { kind: 'refused', error: 'address_mismatch', message: ADDRESS_MISMATCH }
      }
      return {
        kind: 'ok',
        authorization: {
          deviceCode: device_code,
          userCode: user_code,
          verificationUri: verification_uri,
          verificationUriComplete: verification_uri_complete as string,
          expiresInS: expiresIn,
          intervalS: interval,
          receivedAt: d.now(),
        },
      }
    },

    async poll(e, deviceCode) {
      const r = await post('poll', e.token, {
        grant_type: DEVICE_CODE_GRANT,
        device_code: deviceCode,
        client_id: DEVICE_CLIENT_ID,
      })
      if (r === null) return { kind: 'failed', error: failure('Network', 0, DEVICE_PATHS.token) }
      const common = commonFailure(r, DEVICE_PATHS.token)
      if (common) return { kind: 'failed', error: common }
      if (isGone(r)) return { kind: 'gone' }
      const error = errorOf(r)
      if (r.status === 200 && error === null) {
        const tokens = tokensOf(r.json, d.now())
        return tokens
          ? { kind: 'approved', tokens }
          : { kind: 'refused', error: 'invalid_response', message: null }
      }
      switch (error) {
        case 'authorization_pending':
          return { kind: 'pending' }
        case 'slow_down': {
          const i = isRecord(r.json) ? r.json.interval : undefined
          return { kind: 'slow_down', intervalS: typeof i === 'number' && i > 0 ? i : 0 }
        }
        case 'access_denied':
          return { kind: 'denied' }
        case 'expired_token':
        case 'invalid_grant':
          return { kind: 'expired' }
        default:
          return { kind: 'refused', error: error ?? 'invalid_response', message: messageOf(r) }
      }
    },

    async refresh(e, refreshToken) {
      const r = await post('refresh', e.token, {
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: DEVICE_CLIENT_ID,
      })
      const noReply = (status: number) =>
        ({ kind: 'no_reply', error: failure('Network', status, SIGN_IN_ENDPOINT) }) as const
      if (r === null) return noReply(0)
      const banForm = banFormOf(r)
      if (banForm) {
        return {
          kind: 'banned',
          error: failure('IpBanned', r.status, SIGN_IN_ENDPOINT, { banForm }),
        }
      }
      if (r.status === 429) {
        return {
          kind: 'rate_limited',
          retryAfterS: retryAfterS(r),
          error: failure('RateLimited', 429, SIGN_IN_ENDPOINT),
        }
      }
      if (r.status >= 500) {
        // A proxy's page (nginx 502/504, Cloudflare 52x) may hide a rotation; a JSON error does not.
        return isRecord(r.json)
          ? { kind: 'server', error: failure('Server', r.status, SIGN_IN_ENDPOINT) }
          : noReply(r.status)
      }
      if (isGone(r)) return { kind: 'gone' }
      const error = errorOf(r)
      if (r.status === 200 && error === null) {
        const tokens = tokensOf(r.json, d.now())
        // A 200 the app cannot read: the server rotated, and its answer is lost.
        return tokens ? { kind: 'ok', tokens } : noReply(200)
      }
      if (error === 'invalid_grant') return { kind: 'invalid_grant' }
      return { kind: 'refused', error: error ?? 'invalid_response', message: messageOf(r) }
    },

    async revoke(e, refreshToken) {
      const r = await post(
        'revoke',
        e.revocation,
        { token: refreshToken, token_type_hint: 'refresh_token', client_id: DEVICE_CLIENT_ID },
        REVOKE_TIMEOUT_MS,
      )
      return r !== null && r.status >= 200 && r.status < 300 && !isHtml(r)
        ? 'revoked'
        : 'unreachable'
    },
  }
}
