// Remote MCP stubs (control `mcp`; design section 16): the routes OpenAlgo registers when
// MCP_HTTP_ENABLED is on (blueprints/mcp_oauth.py, blueprints/mcp_http.py), answered just well
// enough to prove the app never reaches them and that MCP and device tokens are not
// interchangeable. Every hit is counted in stats.device.mcpHits, served or not; with `mcp` off
// the routes answer as missing.
//
// /oauth/token issues an MCP-shaped pair: an access token with header typ JWT and aud
// <origin>/mcp (the MCP verifier's audience), and an opaque refresh token, kept by digest in
// this module's own store. The device verifier (deviceAuth.mjs) never knows them, and these
// routes never know a device token.
import { createHash, randomBytes } from 'node:crypto'
import { parseHost, requestIsTls } from './deviceAuth.mjs'
import { appVersionOf } from './profiles.mjs'
import { USER_ID } from './state.mjs'

export const MCP_PATHS = Object.freeze([
  '/mcp',
  '/.well-known/oauth-authorization-server',
  '/.well-known/oauth-protected-resource',
  '/oauth/authorize',
  '/oauth/token',
  '/oauth/revoke',
  '/oauth/register',
  '/oauth/jwks.json',
])
const MCP_SCOPES = ['read:market', 'read:account', 'write:orders']
const ACCESS_TTL_S = 900
const JSON_TYPE = 'application/json'
const HTML_PAGE =
  '<!doctype html><html><head><title>OpenAlgo</title></head><body>' +
  '<div id="root">Authorize an MCP client</div></body></html>'

const digest = (secret) => createHash('sha256').update(secret).digest('hex')
const b64json = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const reply = (status, obj, headers = {}) => ({
  status,
  contentType: JSON_TYPE,
  headers,
  body: JSON.stringify(obj),
})
const noStore = { 'Cache-Control': 'no-store' }

/**
 * Whether `pathname` is an MCP route: the eight, the path-suffixed protected-resource
 * metadata (RFC 9728 section 3.1) and anything under /mcp/.
 */
export function isMcpPath(pathname) {
  return (
    MCP_PATHS.includes(pathname) ||
    pathname.startsWith('/mcp/') ||
    pathname.startsWith('/.well-known/oauth-protected-resource/')
  )
}

function formOf(req, text) {
  const type = (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase()
  return type === 'application/x-www-form-urlencoded'
    ? new URLSearchParams(text)
    : new URLSearchParams()
}

export function createMcp({ state, now = Date.now }) {
  let access = new Map()
  let refresh = new Map()
  const nowS = () => Math.floor(now() / 1000)

  // MCP's base is MCP_PUBLIC_URL; the mock has none, so it is the address the request used.
  function baseOf(req) {
    const parsed = parseHost(req.headers.host)
    const host = parsed ? `${parsed[0]}${parsed[1] === null ? '' : `:${parsed[1]}`}` : 'localhost'
    return `${requestIsTls(req) ? 'https' : 'http'}://${host}`
  }

  function issue(base, clientId, scope) {
    const iat = nowS()
    const claims = {
      iss: base,
      aud: `${base}/mcp`,
      sub: USER_ID,
      client_id: clientId,
      scope,
      iat,
      exp: iat + ACCESS_TTL_S,
      jti: randomBytes(16).toString('base64url'),
    }
    const header = { alg: 'RS256', typ: 'JWT', kid: 'mock-mcp' }
    const jwt = `${b64json(header)}.${b64json(claims)}.${randomBytes(256).toString('base64url')}`
    const opaque = randomBytes(32).toString('base64url')
    access.set(digest(jwt), { exp: claims.exp, aud: claims.aud })
    refresh.set(digest(opaque), { clientId, scope, used: false })
    return reply(
      200,
      {
        access_token: jwt,
        token_type: 'Bearer',
        expires_in: ACCESS_TTL_S,
        refresh_token: opaque,
        scope,
      },
      noStore,
    )
  }

  const oauthError = (error, description) =>
    reply(400, { error, error_description: description }, noStore)

  function token(req, form) {
    const base = baseOf(req)
    const grantType = form.get('grant_type')
    const clientId = form.get('client_id') || 'mcp-client'
    if (grantType === 'authorization_code') {
      if (!form.get('code')) return oauthError('invalid_request', 'code is required')
      const asked = (form.get('scope') ?? '').split(' ').filter((s) => MCP_SCOPES.includes(s))
      return issue(base, clientId, (asked.length ? asked : MCP_SCOPES.slice(0, 2)).join(' '))
    }
    if (grantType === 'refresh_token') {
      const presented = form.get('refresh_token')
      const rt = presented ? refresh.get(digest(presented)) : undefined
      // A device refresh token (oadr_...) is not MCP's: unknown here.
      if (!rt || rt.used) return oauthError('invalid_grant', 'Unknown or used refresh token.')
      rt.used = true
      return issue(base, rt.clientId, rt.scope)
    }
    return oauthError('unsupported_grant_type', 'Unsupported grant type.')
  }

  // blueprints/mcp_http.py _unauthorized: RFC 6750 with the RFC 9728 pointer.
  function unauthorized(base, description) {
    const challenge =
      `Bearer realm="openalgo-mcp", error="invalid_token", error_description="${description}", ` +
      `resource_metadata="${base}/.well-known/oauth-protected-resource"`
    return reply(
      401,
      { error: 'invalid_token', error_description: description },
      { 'WWW-Authenticate': challenge },
    )
  }

  function mcpCall(req, text) {
    const base = baseOf(req)
    const m = /^bearer +(\S+)\s*$/i.exec(req.headers.authorization ?? '')
    if (!m) return unauthorized(base, 'Missing Bearer token.')
    // Only MCP's own tokens, for this audience: a device token (at+jwt, urn:openalgo:api) is
    // unknown here.
    const t = access.get(digest(m[1]))
    if (!t || t.aud !== `${base}/mcp` || nowS() > t.exp) return unauthorized(base, '')
    if (req.method !== 'POST') return reply(405, { error: 'method_not_allowed' })
    let body
    try {
      body = JSON.parse(text)
    } catch {
      body = null
    }
    const rpc = (result) => reply(200, { jsonrpc: '2.0', id: body?.id ?? null, result })
    if (body?.method === 'initialize') {
      return rpc({
        protocolVersion: '2025-06-18',
        serverInfo: { name: 'openalgo', version: appVersionOf(state.current.profile) },
        capabilities: { tools: { listChanged: false } },
      })
    }
    if (body?.method === 'ping') return rpc({})
    if (body?.method === 'tools/list') return rpc({ tools: [] })
    return reply(200, {
      jsonrpc: '2.0',
      id: body?.id ?? null,
      error: { code: -32601, message: `Method not found: ${body?.method}` },
    })
  }

  function metadata(base) {
    return {
      resource: `${base}/mcp`,
      authorization_servers: [base],
      bearer_methods_supported: ['header'],
      scopes_supported: MCP_SCOPES,
      resource_documentation: 'https://docs.openalgo.in/remote-mcp',
    }
  }

  return {
    isPath: isMcpPath,

    /** Counts a hit on an MCP route, whether the stubs are on or not. */
    count(pathname) {
      if (!isMcpPath(pathname)) return
      const hits = state.stats.device.mcpHits
      hits[pathname] = (hits[pathname] ?? 0) + 1
    },

    /** The stub's answer, or null while `mcp` is off (the routes are not registered). */
    route(req, pathname, text) {
      if (!state.current.mcp) return null
      const base = baseOf(req)
      if (pathname === '/mcp' || pathname.startsWith('/mcp/')) return mcpCall(req, text)
      if (pathname === '/.well-known/oauth-authorization-server') {
        return reply(200, {
          issuer: base,
          authorization_endpoint: `${base}/oauth/authorize`,
          token_endpoint: `${base}/oauth/token`,
          registration_endpoint: `${base}/oauth/register`,
          revocation_endpoint: `${base}/oauth/revoke`,
          jwks_uri: `${base}/oauth/jwks.json`,
          scopes_supported: MCP_SCOPES,
          response_types_supported: ['code'],
          grant_types_supported: ['authorization_code', 'refresh_token'],
          code_challenge_methods_supported: ['S256'],
          token_endpoint_auth_methods_supported: [
            'client_secret_basic',
            'client_secret_post',
            'none',
          ],
        })
      }
      if (pathname.startsWith('/.well-known/oauth-protected-resource')) {
        return reply(200, metadata(base))
      }
      if (pathname === '/oauth/jwks.json') {
        const n = randomBytes(256).toString('base64url')
        return reply(200, {
          keys: [{ kty: 'RSA', kid: 'mock-mcp', use: 'sig', alg: 'RS256', n, e: 'AQAB' }],
        })
      }
      if (pathname === '/oauth/authorize') {
        return { status: 200, contentType: 'text/html; charset=utf-8', body: HTML_PAGE }
      }
      if (req.method !== 'POST') return reply(405, { error: 'method_not_allowed' })
      if (pathname === '/oauth/register') {
        let body = {}
        try {
          body = JSON.parse(text)
        } catch {}
        return reply(
          201,
          {
            client_id: `mcp-${randomBytes(8).toString('hex')}`,
            client_name: typeof body?.client_name === 'string' ? body.client_name : 'MCP client',
            redirect_uris: Array.isArray(body?.redirect_uris) ? body.redirect_uris : [],
            token_endpoint_auth_method: 'none',
          },
          noStore,
        )
      }
      const form = formOf(req, text)
      if (pathname === '/oauth/token') return token(req, form)
      // /oauth/revoke, RFC 7009: always 200; only MCP's own refresh tokens are known here.
      const presented = form.get('token')
      const rt = presented ? refresh.get(digest(presented)) : undefined
      if (rt) rt.used = true
      return reply(200, {}, noStore)
    },

    reset() {
      access = new Map()
      refresh = new Map()
    },
  }
}
