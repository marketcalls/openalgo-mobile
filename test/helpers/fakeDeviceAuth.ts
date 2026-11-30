// An in-memory OpenAlgo with device sign-in (the PRD's wire contract, design section 3), for unit
// tests: discovery, /oauth/device/code|token|revoke with rotation, the 60 s retry grace and reuse
// detection, and the /api/v1 gate in front of scripted routes (a Bearer request gets the account's
// key substituted, as the real gate does). Tokens and codes are made at run time from random bytes:
// no literal token is committed (design 14).
import { randomBytes } from 'node:crypto'
import type { DeviceScope } from '~/core/auth/contract'
import type { RequestAuth } from '~/core/http/client'
import type { SocketAuth } from '~/core/realtime/wsClient'
import { type Route, type ScriptedRequest, scriptedFetch } from './fakeFetch'

const urlSafe = (bytes: number) => randomBytes(bytes).toString('base64url')
const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url')

/** A JWT-shaped access token (an `at+jwt` header, PRD claims, a random signature). */
export function fakeAccessToken(claims: Record<string, unknown> = {}): string {
  return `${b64({ alg: 'RS256', typ: 'at+jwt', kid: 'k1' })}.${b64({
    iss: 'urn:openalgo:device-auth',
    aud: 'urn:openalgo:api',
    jti: urlSafe(16),
    ...claims,
  })}.${urlSafe(32)}`
}
/** `oadr_` plus 43 url-safe characters, as the PRD's refresh tokens. */
export const fakeRefreshToken = (): string => `oadr_${urlSafe(32)}`
/** 43 url-safe characters (256 bits). */
export const fakeDeviceCode = (): string => urlSafe(32)

/**
 * A request auth source that always sends one token, for a test that builds a client directly
 * (device-only design 8.1). `bearer` is what every request must carry as `Authorization: Bearer`.
 */
export function fixedTokenAuth(
  token: string = fakeAccessToken(),
): RequestAuth & { bearer: string } {
  return {
    bearer: token,
    credential: async () => ({ kind: 'bearer', token }),
    rejected: async () => ({ kind: 'bearer', token }),
  }
}

/**
 * A socket credential that always answers one token, for a test that builds a feed directly:
 * `bearer` is what every authenticate frame must carry as `access_token`.
 */
export function fixedSocketAuth(
  token: string = fakeAccessToken(),
  reauthInMs = 3_600_000,
): SocketAuth & { bearer: string } {
  return {
    bearer: token,
    token: async () => ({ token, reauthInMs }),
    confirmRevocation: async () => 'ok',
  }
}

const ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ'
const userCode = () => {
  const b = randomBytes(8)
  const c = [...b].map((x) => ALPHABET[x % ALPHABET.length]).join('')
  return `${c.slice(0, 4)}-${c.slice(4)}`
}

// The PRD's scope map for the routes the app calls (deliberately its own copy, not the app's).
const WRITE = new Set([
  'placeorder',
  'placesmartorder',
  'modifyorder',
  'cancelorder',
  'cancelallorder',
  'closeposition',
  'basketorder',
  'splitorder',
  'optionsorder',
  'optionsmultiorder',
  'placegttorder',
  'modifygttorder',
  'cancelgttorder',
])
const ACCOUNT = new Set([
  'funds',
  'orderbook',
  'tradebook',
  'positionbook',
  'holdings',
  'orderstatus',
  'margin',
  'analyzer',
  'gttorderbook',
  'portfolio/holdings',
])
const NOT_FOR_DEVICES = new Set(['analyzer/toggle'])
const scopeFor = (id: string): DeviceScope | 'any' | 'deny' =>
  NOT_FOR_DEVICES.has(id)
    ? 'deny'
    : id === 'ping'
      ? 'any'
      : WRITE.has(id)
        ? 'write:orders'
        : ACCOUNT.has(id)
          ? 'read:account'
          : 'read:market'

type Access = { deviceId: string; scopes: DeviceScope[]; expiresAt: number }
type RefreshRow = {
  deviceId: string
  state: 'current' | 'rotated' | 'superseded'
  rotatedAt?: number
  graceUsed?: boolean
  successor?: string
}
type Grant = { deviceId: string; scopes: DeviceScope[]; revoked: boolean }
type Pending = {
  deviceCode: string
  userCode: string
  scopes: DeviceScope[]
  status: 'pending' | 'approved' | 'denied' | 'consumed'
  granted?: DeviceScope[]
}

export type FakeDeviceOptions = {
  origin: string
  /** /api/v1 routes behind the gate (`'POST /api/v1/funds'`), and any other route the app calls. */
  routes?: Record<string, Route>
  /** The account's API key the gate substitutes; requests with a key go straight through. */
  apiKey?: string
  scopesSupported?: DeviceScope[]
  accessTtlS?: number
  now?: () => number
  wsUrl?: string | null
  /** Discovery's `product` (OpenAlgo Desktop names "desktop" there); none by default. */
  product?: string
}

export type FakeDeviceStats = {
  codeRequests: number
  polls: number
  refreshes: number
  revokes: number
  /** Per /api/v1 endpoint id, how the last request authenticated. */
  lastAuth: Record<string, 'apikey' | 'bearer' | 'none'>
  /** Requests to anything under /oauth/ but /oauth/device/, or to /mcp or MCP discovery. */
  mcpHits: string[]
}

export function fakeDeviceAuth(o: FakeDeviceOptions) {
  const now = o.now ?? (() => Date.now())
  const apiKey = o.apiKey ?? 'ab'.repeat(32)
  const ttl = () => control.accessTtlS
  const control = {
    /** 'off' answers discovery `turned_off`, 404s the endpoints and 401s every token. */
    deviceAuth: 'on' as 'on' | 'off' | 'absent',
    accessTtlS: o.accessTtlS ?? 900,
    /** The gate refuses every token, fresh or not. */
    refuseTokens: false,
    /** The next refresh is applied by the server, but its answer never arrives. */
    loseNextRefreshReply: false,
    /** Answers the next request to this path with the reply instead ('throw' drops it). */
    failNext: new Map<string, { status: number; body: unknown } | 'throw'>(),
  }
  const stats: FakeDeviceStats = {
    codeRequests: 0,
    polls: 0,
    refreshes: 0,
    revokes: 0,
    lastAuth: {},
    mcpHits: [],
  }
  const grants = new Map<string, Grant>()
  const access = new Map<string, Access>()
  const refreshRows = new Map<string, RefreshRow>()
  const pending: Pending[] = []
  const calls: ScriptedRequest[] = []
  const inner = scriptedFetch(o.routes ?? {})

  const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
    ({ status, body, headers: { 'cache-control': 'no-store', ...headers } }) as const
  const oauth = (error: string, status = 400, extra: Record<string, unknown> = {}) =>
    json(status, { error, ...extra })

  function issue(deviceId: string, scopes: DeviceScope[]) {
    const accessToken = fakeAccessToken({ did: deviceId, scope: scopes.join(' ') })
    const refreshToken = fakeRefreshToken()
    access.set(accessToken, { deviceId, scopes, expiresAt: now() + ttl() * 1000 })
    refreshRows.set(refreshToken, { deviceId, state: 'current' })
    return {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: ttl(),
      refresh_token: refreshToken,
      scope: scopes.join(' '),
      device_id: deviceId,
    }
  }

  function revokeGrant(deviceId: string) {
    const g = grants.get(deviceId)
    if (g) g.revoked = true
  }

  function discovery() {
    if (control.deviceAuth === 'absent') return json(404, { error: 'not found' })
    if (control.deviceAuth === 'off') {
      return json(200, { device_sign_in: false, device_auth_version: 1, reason: 'turned_off' })
    }
    const b = o.origin
    return json(200, {
      device_sign_in: true,
      device_auth_version: 1,
      openalgo_version: '2.0',
      device_authorization_endpoint: `${b}/oauth/device/code`,
      token_endpoint: `${b}/oauth/device/token`,
      revocation_endpoint: `${b}/oauth/device/revoke`,
      verification_uri: `${b}/device`,
      clients_supported: ['openalgo-mobile', 'openalgo-tv'],
      scopes_supported: o.scopesSupported ?? ['read:market', 'read:account', 'write:orders'],
      api_bearer: true,
      websocket: { url: o.wsUrl ?? null, auth_field: 'access_token', reachable_from_network: true },
      ...(o.product === undefined ? {} : { product: o.product }),
    })
  }

  function refreshGrant(token: string) {
    stats.refreshes++
    const row = refreshRows.get(token)
    if (!row) return oauth('invalid_grant')
    const g = grants.get(row.deviceId)
    if (!g || g.revoked) return oauth('invalid_grant')
    if (row.state === 'current') {
      row.state = 'rotated'
      row.rotatedAt = now()
      const body = issue(g.deviceId, g.scopes)
      row.successor = body.refresh_token
      return json(200, body)
    }
    // The retry grace (PRD M-4): once, within 60 s, while the successor is unused.
    const successor = row.successor ? refreshRows.get(row.successor) : undefined
    if (
      row.state === 'rotated' &&
      !row.graceUsed &&
      row.rotatedAt !== undefined &&
      now() - row.rotatedAt < 60_000 &&
      successor?.state === 'current'
    ) {
      row.graceUsed = true
      successor.state = 'superseded'
      const body = issue(g.deviceId, g.scopes)
      row.successor = body.refresh_token
      return json(200, body)
    }
    revokeGrant(g.deviceId)
    return oauth('invalid_grant')
  }

  function form(body: unknown): Record<string, string> {
    if (typeof body !== 'string') return {}
    return Object.fromEntries(
      body.split('&').map((p) => {
        const [k = '', v = ''] = p.split('=')
        return [decodeURIComponent(k), decodeURIComponent(v.replace(/\+/g, ' '))]
      }),
    )
  }

  function device(path: string, f: Record<string, string>) {
    if (control.deviceAuth !== 'on') return json(404, { error: 'not found' })
    if (path === '/oauth/device/code') {
      stats.codeRequests++
      const p: Pending = {
        deviceCode: fakeDeviceCode(),
        userCode: userCode(),
        scopes: (f.scope ?? '').split(' ').filter(Boolean) as DeviceScope[],
        status: 'pending',
      }
      pending.push(p)
      return json(200, {
        device_code: p.deviceCode,
        user_code: p.userCode,
        verification_uri: `${o.origin}/device`,
        verification_uri_complete: `${o.origin}/device?user_code=${p.userCode}`,
        expires_in: 600,
        interval: 5,
      })
    }
    if (path === '/oauth/device/token') {
      if (f.grant_type === 'refresh_token') return refreshGrant(f.refresh_token ?? '')
      stats.polls++
      const p = pending.find((x) => x.deviceCode === f.device_code)
      if (!p || p.status === 'consumed') return oauth('invalid_grant')
      if (p.status === 'pending') return oauth('authorization_pending')
      if (p.status === 'denied') return oauth('access_denied')
      p.status = 'consumed'
      const deviceId = `grant-${grants.size + 1}`
      const scopes = p.granted ?? p.scopes
      grants.set(deviceId, { deviceId, scopes, revoked: false })
      return json(200, issue(deviceId, scopes))
    }
    if (path === '/oauth/device/revoke') {
      stats.revokes++
      const row = refreshRows.get(f.token ?? '')
      if (row) revokeGrant(row.deviceId)
      return json(200, {})
    }
    return json(404, { error: 'not found' })
  }

  function gate(req: ScriptedRequest, id: string, init: RequestInit): Promise<Response> | Response {
    const body =
      typeof req.body === 'object' && req.body !== null
        ? (req.body as Record<string, unknown>)
        : null
    const keyed =
      (body !== null && 'apikey' in body) ||
      /[?&]apikey=/.test(req.url) ||
      'x-api-key' in req.headers
    const auth = req.headers.authorization
    if (keyed || !auth?.startsWith('Bearer ')) {
      stats.lastAuth[id] = keyed ? 'apikey' : 'none'
      return inner(req.url, init)
    }
    stats.lastAuth[id] = 'bearer'
    const refuse = (status: number, error: string, message: string) =>
      reply(
        json(
          status,
          { status: 'error', message, error },
          { 'www-authenticate': `Bearer realm="openalgo", error="${error}"` },
        ),
      )
    if (control.deviceAuth !== 'on') {
      return refuse(401, 'invalid_token', 'Device sign-in is turned off on this server.')
    }
    const token = auth.slice('Bearer '.length)
    const a = access.get(token)
    const g = a ? grants.get(a.deviceId) : undefined
    if (!a || !g) return refuse(401, 'invalid_token', 'Invalid token.')
    if (g.revoked)
      return refuse(401, 'invalid_token', 'This device was signed out. Sign in again from the app.')
    if (control.refuseTokens || now() > a.expiresAt + 30_000) {
      return refuse(401, 'invalid_token', 'Invalid token.')
    }
    const need = scopeFor(id)
    if (need === 'deny' || (need !== 'any' && !a.scopes.includes(need))) {
      return refuse(
        403,
        'insufficient_scope',
        need === 'write:orders'
          ? 'This device was not allowed to trade. Sign it out and sign it in again with Trading ticked.'
          : 'Signed-in devices cannot use this part of the API. Use your API key for it.',
      )
    }
    const { authorization: _, ...headers } = (init.headers ?? {}) as Record<string, string>
    if (req.method === 'GET') {
      const sep = req.url.includes('?') ? '&' : '?'
      return inner(`${req.url}${sep}apikey=${apiKey}`, { ...init, headers })
    }
    return inner(req.url, { ...init, headers, body: JSON.stringify({ ...body, apikey: apiKey }) })
  }

  function reply(r: { status: number; body: unknown; headers?: Record<string, string> }): Response {
    const text = typeof r.body === 'string' ? r.body : JSON.stringify(r.body)
    const headers = { 'content-type': 'application/json', ...r.headers }
    return {
      status: r.status,
      ok: r.status >= 200 && r.status < 300,
      headers: { get: (n: string) => headers[n.toLowerCase() as keyof typeof headers] ?? null },
      text: async () => text,
    } as unknown as Response
  }

  const fetch = (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const url = String(input)
    const headers = Object.fromEntries(
      Object.entries((init.headers ?? {}) as Record<string, string>).map(([k, v]) => [
        k.toLowerCase(),
        v,
      ]),
    )
    let body: unknown = init.body
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body)
      } catch {}
    }
    const req: ScriptedRequest = {
      method: (init.method ?? 'GET').toUpperCase(),
      url,
      headers,
      credentials: init.credentials,
      body,
    }
    calls.push(req)
    const path = url.replace(/^[a-z]+:\/\/[^/]+/i, '').split(/[?#]/)[0] ?? '/'
    if (/^\/(oauth\/(?!device\/)|mcp|\.well-known\/oauth-)/.test(path)) stats.mcpHits.push(path)
    const failing = control.failNext.get(path)
    if (failing !== undefined) {
      control.failNext.delete(path)
      if (failing === 'throw') return Promise.reject(new TypeError('Network request failed'))
      return Promise.resolve(reply(failing as { status: number; body: unknown }))
    }
    if (path === '/.well-known/openalgo-device') return Promise.resolve(reply(discovery()))
    if (path.startsWith('/oauth/device/')) {
      const f = form(init.body)
      const r = device(path, f)
      if (
        path === '/oauth/device/token' &&
        f.grant_type === 'refresh_token' &&
        control.loseNextRefreshReply
      ) {
        control.loseNextRefreshReply = false
        return Promise.reject(new TypeError('Network request failed'))
      }
      return Promise.resolve(reply(r))
    }
    if (path.startsWith('/api/v1/'))
      return Promise.resolve(gate(req, path.slice('/api/v1/'.length), init))
    return inner(url, init)
  }

  return {
    fetch: Object.assign(fetch as typeof globalThis.fetch, { calls }),
    /** The scripted /api/v1 and other routes, as the gate forwarded them (keys substituted). */
    forwarded: inner.calls,
    control,
    stats,
    /** A finished sign-in, as onboarding would have it: a token response for `scopes`. */
    signIn(scopes: DeviceScope[] = ['read:market', 'read:account', 'write:orders']) {
      const deviceId = `grant-${grants.size + 1}`
      grants.set(deviceId, { deviceId, scopes, revoked: false })
      return issue(deviceId, scopes)
    },
    /** Approves the newest pending request (with its scopes, unless given). */
    approve(scopes?: DeviceScope[]) {
      const p = pending.at(-1)
      if (!p) throw new Error('no pending request')
      p.status = 'approved'
      p.granted = scopes ?? p.scopes
    },
    deny() {
      const p = pending.at(-1)
      if (p) p.status = 'denied'
    },
    /** Signs every device out, as the web's Connected devices page does. */
    revokeAll() {
      for (const id of grants.keys()) revokeGrant(id)
    },
    /** Every access token lapses now. */
    expireAccess() {
      for (const a of access.values()) a.expiresAt = now() - 60_000
    },
    grants: () => [...grants.values()],
    /** True when any request carried `secret` anywhere. */
    sentAnywhere: (secret: string) => calls.some((c) => JSON.stringify(c).includes(secret)),
  }
}

export type FakeDeviceServer = ReturnType<typeof fakeDeviceAuth>
