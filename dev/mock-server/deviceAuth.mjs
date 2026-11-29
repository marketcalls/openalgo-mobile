// Device sign-in on the 2.0.3.7 profile (openalgo-deviceauth docs/prd/device-auth.md at
// c17a4c263, "the PRD"; the app's design section 16): discovery, the RFC 8628 device-code
// grant, refresh rotation, revocation, the scope map, and the token checks the /api/v1 gate
// (rest.mjs) and the live feed (feed.mjs) run. It emulates the PRD's wire contract, not
// OpenAlgo's internals. Where the PRD gives no sentence or leaves the order of checks open, the
// mock follows the server being built on feat/device-auth (blueprints/device_oauth.py,
// services/device_auth_service.py, utils/device_auth/guard.py and api_gate.py,
// websocket_proxy/device_auth.py).
//
// Secrets: device codes, refresh tokens and access tokens are kept only as SHA-256 digests,
// and nothing here puts one in a snapshot, a log line or an error message. User codes appear
// in the stats' `pending` list only. Access tokens are JWT-shaped with a random signature and
// are verified by lookup.
import { createHash, randomBytes, randomInt } from 'node:crypto'
import { isIP } from 'node:net'
import {
  ALL_DEVICE_SCOPES,
  CHART_SCOPE,
  ControlError,
  DEVICE_SCOPES,
  RESERVED_SCOPES,
  USER_ID,
} from './state.mjs'

export const DISCOVERY_PATH = '/.well-known/openalgo-device'
export const DEVICE_PATHS = Object.freeze({
  code: '/oauth/device/code',
  token: '/oauth/device/token',
  revoke: '/oauth/device/revoke',
})
const ROUTES = new Set([DISCOVERY_PATH, ...Object.values(DEVICE_PATHS)])
export const USER_CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ'
export const DEVICE_CODE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code'
export const ISSUER = 'urn:openalgo:device-auth'
export const AUDIENCE = 'urn:openalgo:api'
/**
 * The PRD's first-party clients: display name and default scopes. read:charts joins both while
 * the `chartSync` control is on (the server's deferred task D2); until then it is not grantable,
 * so the defaults are exactly what they were.
 */
export const CLIENTS = Object.freeze({
  'openalgo-mobile': { name: 'OpenAlgo Mobile', defaults: ALL_DEVICE_SCOPES },
  'openalgo-tv': { name: 'OpenAlgo TV', defaults: ['read:market', 'read:account', CHART_SCOPE] },
})

const MAX_PENDING = 20
const MAX_PENDING_PER_ADDRESS = 3
const SLOW_DOWN_STEP_S = 5
const MAX_INTERVAL_S = 60
const RETRY_GRACE_MS = 60_000
const REFRESH_TTL_MS = 30 * 86_400_000
const TRADING_LIFETIME_MS = 90 * 86_400_000
/** The verifiers accept a token this long past its exp (PRD "Access token"). */
export const LEEWAY_S = 30
const DEVICE_NAME_MAX = 40
const NAME_ALLOWED = /^[A-Za-z0-9 \-_.()']+$/

/** The sentences a trader sees, as the server words them. */
export const SAY = Object.freeze({
  // The machine endpoints.
  tooMany: 'Too many sign-in requests are waiting. Try again in a few minutes.',
  useTls: "Use this server's https address to sign in.",
  unreadable: 'The app sent a request this server cannot read. Update the app and try again.',
  incomplete: "The app's sign-in request is incomplete. Update the app and try again.",
  badClient: 'This app is not one that can sign in here.',
  badScope: 'The app asked for a permission this server does not offer.',
  narrowOnly: 'A refresh can only keep or narrow permissions.',
  badHost: "This server's address could not be read. Use the address you open OpenAlgo with.",
  pollIncomplete: 'The sign-in request is incomplete.',
  refreshIncomplete: 'The sign-in refresh is incomplete.',
  badGrantType: 'This server signs devices in with a code only.',
  codeInvalid: 'This sign-in is no longer valid. Start again.',
  slowDown: 'Polling too often; wait longer between checks.',
  denied: 'The sign-in was denied on the OpenAlgo web.',
  expired: 'The sign-in code expired. Start again.',
  pending: 'Waiting for approval.',
  noLongerValid: "This device's sign-in is no longer valid. Sign in again from the app.",
  tradingEnded: "This device's Trading period ended. Approve it again on the web.",
  // The gate and the feed (PRD "The device path" and "Authenticating").
  off: 'Device sign-in is turned off on this server.',
  notReady: 'Device sign-in is not ready on this server. Use your API key for now.',
  signedOut: 'This device was signed out. Sign in again from the app.',
  notValid: "This device's sign-in is not valid. Sign in again from the app.",
  expiredApi: "This device's sign-in has expired. The app renews it on its own; try again.",
  lapsedWs: "Your device's sign-in has lapsed. Refresh it and connect again.",
  noSignIn: 'This request did not carry a valid sign-in. Sign in again from the app.',
  unmapped: 'Signed-in devices cannot use this part of the API. Use your API key for it.',
  tradingOff: 'Trading from signed-in devices is turned off on this server.',
  nothingGranted: 'This device has no permissions left. Sign it out and sign it in again.',
  wsNotForDevices: 'Signed-in devices cannot do that on the live feed.',
})
/** The gate's 403 insufficient_scope sentence, by the scope a route needs (PRD step 4). */
export const API_NEEDS = Object.freeze({
  'write:orders':
    'This device was not allowed to trade. Sign it out and sign it in again with Trading ticked.',
  'read:market':
    'This device was not allowed to read market data. Sign it out and sign it in again with ' +
    'Market data ticked.',
  'read:account':
    'This device was not allowed to see your account. Sign it out and sign it in again with ' +
    'Account ticked.',
  // Chart sync's routes (server design "Errors in the API's shape").
  'read:charts':
    'This device was not allowed to read charts. Sign it out and sign it in again with Charts ' +
    'ticked.',
})
/** The live feed's NOT_PERMITTED sentence, by the scope an action needs (PRD "Scope per action"). */
export const WS_NEEDS = Object.freeze({
  'read:market': 'This device was not given market data access.',
  'read:account': 'This device was not given account access.',
})

// The PRD's scope map: every /api/v1 method and path (77 pairs, plus restx's own two routes),
// to a scope, 'any' (any granted scope) or 'not_for_devices'. Anything else is refused.
const pairs = (scope, method, ids) => ids.map((id) => [`${method} ${id}`, scope])
export const SCOPE_MAP = Object.freeze(
  Object.fromEntries([
    ...pairs('write:orders', 'POST', [
      'placeorder',
      'placesmartorder',
      'modifyorder',
      'cancelorder',
      'closeposition',
      'cancelallorder',
      'basketorder',
      'splitorder',
      'optionsorder',
      'optionsmultiorder',
      'placegttorder',
      'modifygttorder',
      'cancelgttorder',
      'strategy/start',
      'strategy/stop',
      'strategy/close_all',
      'strategy/close_leg',
    ]),
    ...pairs('read:account', 'POST', [
      'funds',
      'orderbook',
      'tradebook',
      'positionbook',
      'holdings',
      'orderstatus',
      'openposition',
      'margin',
      'analyzer',
      'gttorderbook',
      'pnl/symbols',
      'portfolio/holdings',
      'strategy/list',
      'strategy/status',
      'strategy/runs',
      'strategy/orders',
      'strategy/events',
    ]),
    ...pairs('read:market', 'POST', [
      'quotes',
      'multiquotes',
      'depth',
      'history',
      'intervals',
      'symbol',
      'search',
      'expiry',
      'optionsymbol',
      'optionchain',
      'optiongreeks',
      'multioptiongreeks',
      'syntheticfuture',
      'market/holidays',
      'market/timings',
      'charges',
      'portfolio/backtest',
      'portfolio/tearsheet',
      'sip/backtest',
      'sectorrotation',
    ]),
    ...pairs('read:market', 'GET', [
      'ticker/<string:symbol>',
      'instruments',
      'portfolio/benchmarks',
      'sip/frequencies',
      'sectorrotation/options',
    ]),
    ['POST ping', 'any'],
    ...pairs('not_for_devices', 'POST', [
      'analyzer/toggle',
      'telegram/config',
      'telegram/start',
      'telegram/stop',
      'telegram/webhook',
      'telegram/broadcast',
      'telegram/preferences',
      'telegram/notify',
      'whatsapp/notify',
      'slack/notify',
      'discord/notify',
      'chart',
    ]),
    ...pairs('not_for_devices', 'GET', [
      'telegram/config',
      'telegram/users',
      'telegram/stats',
      'telegram/preferences',
      'chart',
      // flask-restx's own routes (M-14).
      'swagger.json',
      '',
    ]),
  ]),
)

const digest = (secret) => createHash('sha256').update(secret).digest('hex')
const b64json = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const sortScopes = (names) => ALL_DEVICE_SCOPES.filter((s) => names.includes(s))

/** `bdkf qrtw`, `BDKF-QRTW` and `bdkfqrtw` give BDKFQRTW; null unless 8 alphabet letters stay. */
export function normalizeUserCode(raw) {
  if (typeof raw !== 'string' || raw.length > 64) return null
  const kept = [...raw.toUpperCase()].filter((c) => USER_CODE_ALPHABET.includes(c)).join('')
  return kept.length === 8 ? kept : null
}

/** The PRD's M-11 rule: trimmed, at most 40, ASCII letters, digits, space and -_.()' only. */
export function cleanDeviceName(raw, clientName) {
  if (typeof raw !== 'string') return clientName
  const name = raw.replace(/^ +| +$/g, '')
  if (!name || !NAME_ALLOWED.test(name)) return clientName
  return name.slice(0, DEVICE_NAME_MAX).replace(/ +$/, '') || clientName
}

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/

/** A Host header as [host, port|null] (host lowercased, IPv6 bracketed), or null (PRD rule 1). */
export function parseHost(raw) {
  if (typeof raw !== 'string' || !raw || raw.length > 255 || /[\s@/\\?#%]/.test(raw)) return null
  const value = raw.toLowerCase()
  let host
  let portText = null
  if (value.startsWith('[')) {
    const end = value.indexOf(']')
    if (end === -1) return null
    host = value.slice(0, end + 1)
    if (isIP(host.slice(1, -1)) !== 6) return null
    const rest = value.slice(end + 1)
    if (rest && !rest.startsWith(':')) return null
    if (rest) portText = rest.slice(1)
  } else {
    if ((value.match(/:/g) ?? []).length > 1) return null
    const at = value.indexOf(':')
    host = at === -1 ? value : value.slice(0, at)
    if (at !== -1) portText = value.slice(at + 1)
    if (!host) return null
    if (isIP(host) !== 4) {
      const labels = host.replace(/\.$/, '').split('.')
      if (!labels.every((l) => LABEL.test(l))) return null
    }
  }
  if (portText === null) return [host, null]
  const port = Number(portText)
  if (!/^\d{1,5}$/.test(portText) || port < 1 || port > 65535) return null
  return [host, port]
}

function peerOf(req) {
  const a = req.socket?.remoteAddress ?? ''
  return a.startsWith('::ffff:') ? a.slice(7) : a
}
const isLoopback = (a) => a === '' || a === '::1' || a.startsWith('127.')

/**
 * The client's address under the PRD's default trust (DEVICE_AUTH_TRUSTED_PROXIES=local,
 * DEVICE_AUTH_CLIENT_IP_HEADER=X-Real-IP): the header from a loopback peer, else the peer.
 */
export function clientAddress(req) {
  const peer = peerOf(req)
  const header = req.headers['x-real-ip']
  if (isLoopback(peer) && typeof header === 'string' && isIP(header.trim())) return header.trim()
  return peer
}

/** The mock serves plain HTTP: TLS only as a trusted (loopback) proxy's X-Forwarded-Proto says. */
export function requestIsTls(req) {
  const proto = req.headers['x-forwarded-proto']
  return isLoopback(peerOf(req)) && typeof proto === 'string' && proto.trim() === 'https'
}

const JSON_TYPE = 'application/json'
const NO_STORE = { 'Cache-Control': 'no-store', Pragma: 'no-cache' }
const reply = (status, obj, headers = {}) => ({
  status,
  contentType: JSON_TYPE,
  headers: { ...NO_STORE, ...headers },
  body: JSON.stringify(obj),
})
const oauthError = (status, error, description, extra = {}, headers = {}) =>
  reply(status, { error, error_description: description, ...extra }, headers)
const METHOD_NOT_ALLOWED = {
  status: 405,
  contentType: 'text/html; charset=utf-8',
  body:
    '<!doctype html>\n<html lang=en>\n<title>405 Method Not Allowed</title>\n' +
    '<h1>Method Not Allowed</h1>\n<p>The method is not allowed for the requested URL.</p>\n',
}

/** The /api/v1 gate's refusal: the API's body plus the OAuth fields (RFC 6750 section 3). */
export function apiError(status, error, message, scope) {
  const challenge = `Bearer realm="openalgo", error="${error}"${scope ? `, scope="${scope}"` : ''}`
  return {
    status,
    contentType: JSON_TYPE,
    headers: { 'WWW-Authenticate': challenge, 'Cache-Control': 'no-store' },
    body: JSON.stringify({ status: 'error', message, error }),
  }
}

/** The form body, or null when the request is not a form (the endpoints then refuse it). */
function formOf(req, text) {
  const type = (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase()
  return type === 'application/x-www-form-urlencoded' ? new URLSearchParams(text) : null
}

// The b64token of RFC 6750 section 2.1.
const B64TOKEN = /^[A-Za-z0-9\-._~+/]+=*$/

/**
 * `now` is the clock for every lifetime here (tests pass their own); `wsPort()` is the live
 * feed's port for discovery, null without one.
 */
export function createDeviceAuth({ state, wsPort = () => null, now = Date.now }) {
  // Sign-in requests in creation order; grants by device_id; tokens by digest.
  let requests = []
  let grants = new Map()
  let refreshTokens = new Map()
  let accessTokens = new Map()
  let slowDownNext = false
  const revoked = new Set()
  const nowS = () => Math.floor(now() / 1000)
  const counters = () => state.stats.device

  // A request not claimed within its lifetime is expired, approved or not.
  const statusOf = (r) =>
    (r.status === 'pending' || r.status === 'approved') && now() >= r.expiresAt
      ? 'expired'
      : r.status
  const pending = () => requests.filter((r) => statusOf(r) === 'pending')
  // write:orders while deviceWrite is on; read:charts while chartSync is; write:charts never.
  const grantable = (s) =>
    s === 'write:orders'
      ? state.current.deviceWrite
      : s === CHART_SCOPE
        ? state.current.chartSync
        : DEVICE_SCOPES.includes(s)
  const grantLive = (g) =>
    !g.revoked && (g.absoluteExpiresAt === null || now() < g.absoluteExpiresAt)

  function base(req) {
    const parsed = parseHost(req.headers.host)
    if (!parsed) return null
    const [host, port] = parsed
    const scheme = requestIsTls(req) ? 'https' : 'http'
    return { scheme, host, origin: `${scheme}://${host}${port === null ? '' : `:${port}`}` }
  }

  function signOut(g, reason) {
    if (g.revoked) return false
    g.revoked = true
    g.revokeReason = reason
    for (const rt of refreshTokens.values()) {
      if (rt.grant === g && rt.revokedAt === null) {
        rt.revokedAt = now()
        rt.revokeReason = 'grant_revoked'
      }
    }
    for (const fn of revoked) fn(g)
    return true
  }

  // --- Discovery ------------------------------------------------------------------

  function discovery(req) {
    const vary = { Vary: 'Host' }
    const mode = state.current.deviceAuth
    if (mode !== 'on') {
      const reason = mode === 'off' ? 'turned_off' : 'server_not_ready'
      return reply(200, { device_sign_in: false, device_auth_version: 1, reason }, vary)
    }
    const b = base(req)
    if (!b) return oauthError(400, 'invalid_request', SAY.badHost, {}, vary)
    const port = wsPort()
    const websocket = {
      ...(port === null
        ? {}
        : { url: `${b.scheme === 'https' ? 'wss' : 'ws'}://${b.host}:${port}` }),
      auth_field: 'access_token',
      reachable_from_network: !state.current.deviceWsLoopback,
    }
    return reply(
      200,
      {
        device_sign_in: true,
        device_auth_version: 1,
        openalgo_version: '2.0',
        device_authorization_endpoint: b.origin + DEVICE_PATHS.code,
        token_endpoint: b.origin + DEVICE_PATHS.token,
        revocation_endpoint: b.origin + DEVICE_PATHS.revoke,
        verification_uri: `${b.origin}/device`,
        grant_types_supported: [DEVICE_CODE_GRANT, 'refresh_token'],
        token_endpoint_auth_methods_supported: ['none'],
        clients_supported: Object.keys(CLIENTS),
        scopes_supported: ALL_DEVICE_SCOPES.filter(grantable),
        scopes_reserved: RESERVED_SCOPES.filter((sc) => !grantable(sc)),
        api_bearer: true,
        websocket,
        // Chart sync's endpoints, built from the address the device used (server design D2).
        ...(state.current.chartSync
          ? {
              chart_sync: {
                version: 1,
                state_endpoint: `${b.origin}/chart-sync/api/state`,
                module_endpoint: `${b.origin}/chart-sync/api/modules/`,
                instrument_endpoint: `${b.origin}/chart-sync/api/instrument`,
              },
            }
          : {}),
      },
      vary,
    )
  }

  // --- POST /oauth/device/code ----------------------------------------------------

  function newUserCode() {
    const taken = new Set(pending().map((r) => r.userCode))
    for (;;) {
      const raw = Array.from({ length: 8 }, () => USER_CODE_ALPHABET[randomInt(20)]).join('')
      const code = `${raw.slice(0, 4)}-${raw.slice(4)}`
      if (!taken.has(code)) return code
    }
  }

  // The checks every endpoint but revoke runs first, in the server's order: a form body, then
  // https when deviceRequireTls says so.
  function refusedUpFront(req, form) {
    if (!form) return oauthError(400, 'invalid_request', SAY.unreadable)
    if (state.current.deviceRequireTls && !requestIsTls(req)) {
      return oauthError(400, 'invalid_request', SAY.useTls)
    }
    return null
  }

  function code(req, form) {
    counters().codeRequests++
    const refused = refusedUpFront(req, form)
    if (refused) return refused
    const b = base(req)
    if (!b) return oauthError(400, 'invalid_request', SAY.badHost)
    const clientId = form.get('client_id')
    if (!clientId) return oauthError(400, 'invalid_request', SAY.incomplete)
    const client = Object.hasOwn(CLIENTS, clientId) ? CLIENTS[clientId] : null
    if (!client) return oauthError(400, 'invalid_client', SAY.badClient)
    const named = (form.get('scope') ?? '').split(' ').filter(Boolean)
    if (named.some((s) => !ALL_DEVICE_SCOPES.includes(s) || !grantable(s))) {
      return oauthError(400, 'invalid_scope', SAY.badScope)
    }
    const scopes = sortScopes(named.length ? named : client.defaults.filter(grantable))
    if (!scopes.length) return oauthError(400, 'invalid_scope', SAY.badScope)
    const address = clientAddress(req)
    const waiting = pending()
    if (
      waiting.length >= MAX_PENDING ||
      waiting.filter((r) => r.address === address).length >= MAX_PENDING_PER_ADDRESS
    ) {
      return oauthError(429, 'temporarily_unavailable', SAY.tooMany, {}, { 'Retry-After': '60' })
    }
    const deviceCode = randomBytes(32).toString('base64url')
    const userCode = newUserCode()
    const t = now()
    const { deviceCodeTtlS, deviceInterval } = state.current
    requests.push({
      deviceDigest: digest(deviceCode),
      userCode,
      clientId,
      deviceName: cleanDeviceName(form.get('device_name'), client.name),
      scopesRequested: scopes,
      status: 'pending',
      grantedScopes: null,
      intervalS: deviceInterval,
      lastPollAt: null,
      polls: 0,
      expiresAt: t + deviceCodeTtlS * 1000,
      address,
    })
    const verification = `${b.origin}/device`
    return reply(200, {
      device_code: deviceCode,
      user_code: userCode,
      verification_uri: verification,
      verification_uri_complete: `${verification}?user_code=${userCode}`,
      expires_in: deviceCodeTtlS,
      interval: deviceInterval,
    })
  }

  // --- POST /oauth/device/token ---------------------------------------------------

  function issueAccess(g, scopes) {
    const iat = nowS()
    let exp = iat + state.current.deviceAccessTtlS
    if (g.absoluteExpiresAt !== null) exp = Math.min(exp, Math.floor(g.absoluteExpiresAt / 1000))
    const claims = {
      iss: ISSUER,
      aud: AUDIENCE,
      sub: USER_ID,
      client_id: g.clientId,
      did: g.deviceId,
      scope: scopes.join(' '),
      iat,
      exp,
      jti: randomBytes(16).toString('base64url'),
    }
    const header = { alg: 'RS256', typ: 'at+jwt', kid: 'mock' }
    const jwt = `${b64json(header)}.${b64json(claims)}.${randomBytes(256).toString('base64url')}`
    accessTokens.set(digest(jwt), { grant: g, scopes, exp })
    return { jwt, expiresIn: exp - iat }
  }

  function tokenReply(g, parent, scopes) {
    const refresh = `oadr_${randomBytes(32).toString('base64url')}`
    const t = now()
    const rt = {
      grant: g,
      expiresAt: t + REFRESH_TTL_MS,
      usedAt: null,
      revokedAt: null,
      revokeReason: null,
      graceUsedAt: null,
      successor: null,
    }
    refreshTokens.set(digest(refresh), rt)
    if (parent) parent.successor = rt
    const access = issueAccess(g, scopes)
    return reply(200, {
      access_token: access.jwt,
      token_type: 'Bearer',
      expires_in: access.expiresIn,
      refresh_token: refresh,
      scope: scopes.join(' '),
      device_id: g.deviceId,
    })
  }

  // With no scopes (or none left once the ungrantable are dropped), the requested ones.
  function approve(r, scopes) {
    const given = sortScopes((scopes ?? []).filter(grantable))
    r.status = 'approved'
    r.grantedScopes = given.length ? given : sortScopes(r.scopesRequested.filter(grantable))
  }

  function poll(deviceCode, clientId) {
    if (deviceCode.length > 128) return oauthError(400, 'invalid_request', SAY.pollIncomplete)
    const key = digest(deviceCode)
    const r = requests.find((x) => x.deviceDigest === key)
    if (!r || r.clientId !== clientId || r.status === 'consumed') {
      return oauthError(400, 'invalid_grant', SAY.codeInvalid)
    }
    const t = now()
    r.polls++
    if (slowDownNext || (r.lastPollAt !== null && t - r.lastPollAt < r.intervalS * 1000)) {
      slowDownNext = false
      r.intervalS = Math.min(r.intervalS + SLOW_DOWN_STEP_S, MAX_INTERVAL_S)
      r.lastPollAt = t
      return oauthError(400, 'slow_down', SAY.slowDown, { interval: r.intervalS })
    }
    r.lastPollAt = t
    const auto = state.current.deviceAutoApprove
    if (auto && statusOf(r) === 'pending' && r.polls >= auto.afterPolls) {
      approve(r, auto.scopes && r.scopesRequested.filter((s) => auto.scopes.includes(s)))
    }
    const status = statusOf(r)
    if (status === 'denied') return oauthError(400, 'access_denied', SAY.denied)
    if (status === 'expired') return oauthError(400, 'expired_token', SAY.expired)
    if (status === 'pending') return oauthError(400, 'authorization_pending', SAY.pending)
    // Approved: claimed once, into a grant and its first refresh token.
    r.status = 'consumed'
    const scopes = r.grantedScopes
    const g = {
      deviceId: randomBytes(16).toString('base64url'),
      clientId: r.clientId,
      deviceName: r.deviceName,
      scopes,
      absoluteExpiresAt: scopes.includes('write:orders') ? t + TRADING_LIFETIME_MS : null,
      revoked: false,
      revokeReason: null,
    }
    grants.set(g.deviceId, g)
    return tokenReply(g, null, scopes)
  }

  function refresh(presented, clientId, scope) {
    if (presented.length > 128) return oauthError(400, 'invalid_request', SAY.refreshIncomplete)
    const rt = refreshTokens.get(digest(presented))
    if (!rt) return oauthError(400, 'invalid_grant', SAY.noLongerValid)
    const g = rt.grant
    const t = now()
    if (g.revoked || g.clientId !== clientId) {
      return oauthError(400, 'invalid_grant', SAY.noLongerValid)
    }
    if (g.absoluteExpiresAt !== null && t >= g.absoluteExpiresAt) {
      signOut(g, 'trading_period_ended')
      return oauthError(400, 'invalid_grant', SAY.tradingEnded)
    }
    let scopes = g.scopes
    if (scope?.trim()) {
      const asked = scope.split(' ').filter(Boolean)
      if (!asked.every((s) => g.scopes.includes(s))) {
        return oauthError(400, 'invalid_scope', SAY.narrowOnly)
      }
      scopes = sortScopes(asked)
    }
    if (rt.revokedAt === null) {
      if (rt.expiresAt <= t) return oauthError(400, 'invalid_grant', SAY.noLongerValid)
      rt.revokedAt = t
      rt.revokeReason = 'rotated'
      rt.usedAt = t
      g.scopes = scopes
      return tokenReply(g, rt, scopes)
    }
    // The retry grace (M-4): once, within 60 s, while the successor is unused.
    const next = rt.successor
    if (
      rt.revokeReason === 'rotated' &&
      t - rt.revokedAt < RETRY_GRACE_MS &&
      rt.graceUsedAt === null &&
      next &&
      next.usedAt === null &&
      next.revokedAt === null
    ) {
      rt.graceUsedAt = t
      next.revokedAt = t
      next.revokeReason = 'superseded'
      g.scopes = scopes
      return tokenReply(g, rt, scopes)
    }
    // Anything else is reuse: the whole device is signed out.
    signOut(g, 'reuse_detected')
    return oauthError(400, 'invalid_grant', SAY.noLongerValid)
  }

  // Each missing parameter is an incomplete request, read in the server's order: the grant
  // type, then the client, then the grant's own parameter.
  function token(req, form) {
    const grantType = form?.get('grant_type')
    if (grantType === DEVICE_CODE_GRANT) counters().polls++
    if (grantType === 'refresh_token') counters().refreshes++
    const refused = refusedUpFront(req, form)
    if (refused) return refused
    const incomplete = () => oauthError(400, 'invalid_request', SAY.incomplete)
    if (!grantType) return incomplete()
    if (grantType !== DEVICE_CODE_GRANT && grantType !== 'refresh_token') {
      return oauthError(400, 'unsupported_grant_type', SAY.badGrantType)
    }
    const clientId = form.get('client_id')
    if (!clientId) return incomplete()
    if (!Object.hasOwn(CLIENTS, clientId)) return oauthError(400, 'invalid_client', SAY.badClient)
    if (grantType === DEVICE_CODE_GRANT) {
      const deviceCode = form.get('device_code')
      return deviceCode ? poll(deviceCode, clientId) : incomplete()
    }
    const presented = form.get('refresh_token')
    return presented ? refresh(presented, clientId, form.get('scope')) : incomplete()
  }

  // --- POST /oauth/device/revoke (RFC 7009: always 200) ---------------------------

  // A refresh token signs its device out only with the grant's own client_id.
  function revoke(form) {
    counters().revokes++
    if (!form) return oauthError(400, 'invalid_request', SAY.unreadable)
    const presented = form.get('token')
    const rt =
      presented && presented.length <= 128 ? refreshTokens.get(digest(presented)) : undefined
    if (rt && rt.grant.clientId === (form.get('client_id') ?? '')) {
      signOut(rt.grant, 'device_signed_out')
    }
    return reply(200, {})
  }

  // --- Controls -------------------------------------------------------------------

  function target(v) {
    const open = pending()
    if (v === true || v.user_code === undefined) {
      if (!open.length) throw new ControlError('there is no pending sign-in request')
      return open.at(-1)
    }
    const code = normalizeUserCode(v.user_code)
    const r = open.find((x) => x.userCode.replace('-', '') === code)
    if (!r) throw new ControlError('no pending sign-in request has that user_code')
    return r
  }

  function approvedScopes(r, v) {
    if (v === true || !v.scopes) return undefined
    const extra = v.scopes.filter((s) => !r.scopesRequested.includes(s))
    if (extra.length) throw new ControlError(`deviceApprove: ${extra.join(', ')} was not requested`)
    if (v.scopes.includes(CHART_SCOPE) && !grantable(CHART_SCOPE)) {
      throw new ControlError('deviceApprove: read:charts is not grantable (chartSync is false)')
    }
    if (!v.scopes.every(grantable)) {
      throw new ControlError('deviceApprove: write:orders is not grantable (deviceWrite is false)')
    }
    return v.scopes
  }

  state.onCheck((p) => {
    // read:charts may be approved only while chart sync is on (after this patch).
    const chartSync = p.chartSync ?? state.current.chartSync
    if (p.deviceAutoApprove?.scopes?.includes(CHART_SCOPE) && !chartSync) {
      throw new ControlError('deviceAutoApprove: read:charts is not grantable (chartSync is false)')
    }
    if (p.deviceApprove !== undefined) approvedScopes(target(p.deviceApprove), p.deviceApprove)
    if (p.deviceDeny !== undefined) target(p.deviceDeny)
    const id = p.deviceRevoke?.device_id
    if (id !== undefined && !grants.has(id)) throw new ControlError(`no device has the id ${id}`)
  })

  state.onPatch((p) => {
    if (p.deviceApprove !== undefined) {
      const r = target(p.deviceApprove)
      approve(r, approvedScopes(r, p.deviceApprove))
    }
    if (p.deviceDeny !== undefined) target(p.deviceDeny).status = 'denied'
    if (p.deviceExpireCodes) for (const r of pending()) r.status = 'expired'
    if (p.deviceSlowDown) slowDownNext = true
    if (p.deviceRevoke !== undefined) {
      const id = p.deviceRevoke.device_id
      for (const g of id === undefined ? [...grants.values()] : [grants.get(id)]) {
        signOut(g, 'signed_out')
      }
    }
    if (p.deviceExpireAccess) {
      const past = nowS() - LEEWAY_S - 1
      for (const a of accessTokens.values()) a.exp = Math.min(a.exp, past)
    }
  })

  /**
   * An access token as the verifiers see it (`LEEWAY_S` past exp, PRD "Access token"): unknown
   * (never issued here: a junk or an MCP token), expired, revoked (the grant is signed out or
   * past its absolute lifetime) or ok. `access` is the live record ({grant, scopes, exp}).
   */
  function check(tokenText) {
    const access = typeof tokenText === 'string' ? accessTokens.get(digest(tokenText)) : undefined
    if (!access) return { kind: 'unknown' }
    if (nowS() > access.exp + LEEWAY_S) return { kind: 'expired', access }
    if (!grantLive(access.grant)) return { kind: 'revoked', access }
    return { kind: 'ok', access }
  }

  // PRD step 4 for the scopes a request holds, write:orders counting for nothing while
  // deviceWrite is false: null, or the 403.
  function scopeRefusal(need, held) {
    const granted = held.filter(grantable)
    if (need === 'not_for_devices') return apiError(403, 'insufficient_scope', SAY.unmapped)
    if (need === 'any') {
      return granted.length ? null : apiError(403, 'insufficient_scope', SAY.nothingGranted)
    }
    if (need === 'write:orders' && !grantable(need)) {
      return apiError(403, 'insufficient_scope', SAY.tradingOff, need)
    }
    return granted.includes(need)
      ? null
      : apiError(403, 'insufficient_scope', API_NEEDS[need], need)
  }

  /**
   * The /api/v1 gate's device path, steps 1-5 (PRD "The device path"), for a request that
   * carries a Bearer header and no API key. `route` is "<METHOD> <id>". Returns the refusal,
   * or null to go on to the key substitution. The scope is checked on the token's scopes, then
   * the grant must be live, then the scope again on what the grant still holds (a narrowing
   * refresh limits the older tokens too).
   */
  function gate(authorization, route) {
    return gateScope(
      authorization,
      Object.hasOwn(SCOPE_MAP, route) ? SCOPE_MAP[route] : 'not_for_devices',
    )
  }

  /** The same steps for a route that needs `need` (chart sync's, through session_or_device). */
  function gateScope(authorization, need) {
    const mode = state.current.deviceAuth
    if (mode !== 'on') {
      return apiError(401, 'invalid_token', mode === 'off' ? SAY.off : SAY.notReady)
    }
    const m = /^bearer(?: (.*))?$/i.exec(authorization ?? '')
    const tokenText = m?.[1]?.trim()
    if (!tokenText || !B64TOKEN.test(tokenText)) {
      return apiError(401, 'invalid_request', SAY.noSignIn)
    }
    if (state.current.deviceRefuseTokens) return apiError(401, 'invalid_token', SAY.notValid)
    const verdict = check(tokenText)
    if (verdict.kind === 'unknown') return apiError(401, 'invalid_token', SAY.notValid)
    if (verdict.kind === 'expired') return apiError(401, 'invalid_token', SAY.expiredApi)
    const { access } = verdict
    const refused = scopeRefusal(need, access.scopes)
    if (refused) return refused
    if (verdict.kind === 'revoked') return apiError(401, 'invalid_token', SAY.signedOut)
    return scopeRefusal(
      need,
      access.scopes.filter((s) => access.grant.scopes.includes(s)),
    )
  }

  return {
    now,
    check,
    gate,
    gateScope,
    /** Whether `pathname` is discovery or one of the device endpoints. */
    isPath: (pathname) => ROUTES.has(pathname),

    /**
     * The answer for a device path, or null when this server does not have the route: every
     * profile but 2.0.3.7, and the endpoints (not discovery) while deviceAuth is not 'on'.
     */
    route(req, pathname, text) {
      if (!state.version.deviceAuth) return null
      const get = req.method === 'GET' || req.method === 'HEAD'
      if (pathname === DISCOVERY_PATH) return get ? discovery(req) : METHOD_NOT_ALLOWED
      if (state.current.deviceAuth !== 'on') return null
      if (req.method !== 'POST') return METHOD_NOT_ALLOWED
      const form = formOf(req, text)
      if (pathname === DEVICE_PATHS.code) return code(req, form)
      if (pathname === DEVICE_PATHS.token) return token(req, form)
      return revoke(form)
    },

    /** `fn(grant)` runs when a grant is signed out, by any path; returns the unsubscribe. */
    onRevoke(fn) {
      revoked.add(fn)
      return () => revoked.delete(fn)
    },

    /** stats.device's lists: no token, no device code; user codes only here. */
    views() {
      return {
        pending: requests.map((r) => ({
          userCode: r.userCode,
          deviceName: r.deviceName,
          scopesRequested: [...r.scopesRequested],
          status: statusOf(r),
        })),
        grants: [...grants.values()].map((g) => ({
          deviceId: g.deviceId,
          deviceName: g.deviceName,
          scopes: [...g.scopes],
          revoked: g.revoked,
          revokeReason: g.revokeReason,
        })),
      }
    },

    reset() {
      requests = []
      grants = new Map()
      refreshTokens = new Map()
      accessTokens = new Map()
      slowDownNext = false
    },
  }
}
