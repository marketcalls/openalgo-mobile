import { PROFILES } from './profiles.mjs'

export const DEFAULT_PROFILE = '2.0.3.5'
export const DEFAULT_API_KEY = 'ab'.repeat(32)
export const DEFAULT_BROKER = 'zerodha'
export const USER_ID = 'mock'
/** Device sign-in's grantable scopes in catalogue order, and the reserved ones (PRD "Scopes"). */
export const DEVICE_SCOPES = Object.freeze(['read:market', 'read:account', 'write:orders'])
export const RESERVED_SCOPES = Object.freeze(['read:charts', 'write:charts'])

const initial = (profile, broker) => ({
  profile,
  broker,
  brokerLoggedOut: false,
  semiAuto: false,
  analyzer: false,
  appInfo: true,
  swagger: true,
  banned: false,
  rateLimited: false,
  wsBrokerError: false,
  wsPingUnsupported: false,
  maxDepth: 5,
  ackEchoesDepth: false,
  silenceFeed: false,
  absentFields: [],
  failNext: null,
  delayNext: null,
  orderEvents: true,
  flatCloseError: false,
  splitFailFrom: null,
  marginUnsupported: false,
  timingsSkewMs: 0,
  thinToolReplies: false,
  basketFail: null,
  basketStall: false,
  // Device sign-in (design section 16): on the 2.0.3.7 profile only; mcp on any profile.
  deviceAuth: 'on',
  deviceWrite: true,
  deviceAccessTtlS: 900,
  deviceCodeTtlS: 600,
  deviceInterval: 5,
  deviceAutoApprove: null,
  deviceRefuseTokens: false,
  deviceRequireTls: false,
  deviceWsLoopback: false,
  deviceWsGraceMs: 30_000,
  mcp: false,
})

const oneOf = (values) => (v) => values.includes(v) || `must be one of ${JSON.stringify(values)}`
const isBool = (v) => typeof v === 'boolean' || 'must be a boolean'
const optionalBool = (v) => v === undefined || typeof v === 'boolean'
const intIn = (lo, hi) => (v) =>
  (Number.isInteger(v) && v >= lo && v <= hi) || `must be a whole number from ${lo} to ${hi}`
const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v)
const onlyKeys = (v, keys) => Object.keys(v).every((k) => keys.includes(k))
const isScopes = (v) =>
  Array.isArray(v) && v.length > 0 && v.every((s) => DEVICE_SCOPES.includes(s))
const SCOPES_RULE = `a non-empty array of ${DEVICE_SCOPES.join(', ')}`
/** true, or an object with only `keys`, each passing its rule. */
const trueOr = (rules) => (v) => {
  if (v === true) return true
  const names = Object.keys(rules)
  const shape = `true or {${names.map((k) => `${k}?`).join(', ')}}`
  if (!isObject(v) || !onlyKeys(v, names)) return `must be ${shape}`
  for (const [k, rule] of Object.entries(rules)) {
    if (v[k] !== undefined && !rule(v[k])) return `must be ${shape} (${k} is not valid)`
  }
  return true
}
const isString = (v) => typeof v === 'string' && v.length > 0
const STORED = {
  profile: oneOf(Object.keys(PROFILES)),
  broker: (v) =>
    (typeof v === 'string' && /^[a-z][a-z0-9_]*$/.test(v)) || 'must be a broker id such as zerodha',
  brokerLoggedOut: isBool,
  semiAuto: isBool,
  analyzer: isBool,
  appInfo: isBool,
  swagger: isBool,
  banned: oneOf([false, 'text', 'json']),
  rateLimited: oneOf([false, 'restx', 'busy', 'nginx']),
  wsBrokerError: isBool,
  wsPingUnsupported: isBool,
  maxDepth: oneOf([5, 20, 30]),
  ackEchoesDepth: isBool,
  silenceFeed: isBool,
  absentFields: (v) =>
    (Array.isArray(v) && v.every((f) => typeof f === 'string')) || 'must be an array of names',
  // afterApply: the write is carried out, then answered with the failure.
  failNext: (v) =>
    v === null ||
    (typeof v?.path === 'string' && Number.isInteger(v.status) && optionalBool(v.afterApply)) ||
    'must be null or {path, status, body?, contentType?, afterApply?}',
  // The next request to `path` is answered `ms` late: before it is carried out, or after
  // with afterApply.
  delayNext: (v) =>
    v === null ||
    (typeof v?.path === 'string' &&
      Number.isInteger(v.ms) &&
      v.ms >= 0 &&
      optionalBool(v.afterApply)) ||
    'must be null or {path, ms, afterApply?}',
  orderEvents: isBool,
  flatCloseError: isBool,
  splitFailFrom: (v) =>
    v === null || (Number.isInteger(v) && v >= 1) || 'must be null or a child number from 1',
  marginUnsupported: isBool,
  // The server's time zone behind market/timings: 19_800_000 emulates a server on UTC.
  timingsSkewMs: (v) => Number.isInteger(v) || 'must be an integer',
  // The tool POSTs answer their thin replies (tools.mjs) instead of the full report fixtures.
  thinToolReplies: isBool,
  // basketorder: the leg on this symbol answers "Insufficient funds"; with basketStall the legs
  // are booked and the answer is a 502 after 2 s (the request outlives the proxy).
  basketFail: (v) => v === null || typeof v === 'string' || 'must be null or a symbol',
  basketStall: isBool,
  // 'off' unregisters the device endpoints (discovery says turned_off) and the gate and the feed
  // refuse tokens as turned off; 'not_ready' is the same with discovery's server_not_ready and
  // the server's "not ready" sentence (a short pepper, or a failed startup).
  deviceAuth: oneOf(['on', 'off', 'not_ready']),
  // false: write:orders is left out of discovery, refused when asked for or approved, and ignored
  // in any token (DEVICE_AUTH_WRITE_ENABLED=False).
  deviceWrite: isBool,
  deviceAccessTtlS: intIn(1, 900),
  deviceCodeTtlS: intIn(1, 600),
  deviceInterval: intIn(1, 60),
  // Approves every pending request on its Nth poll, with the requested scopes unless given.
  deviceAutoApprove: (v) =>
    v === null ||
    (isObject(v) &&
      onlyKeys(v, ['afterPolls', 'scopes']) &&
      Number.isInteger(v.afterPolls) &&
      v.afterPolls >= 1 &&
      (v.scopes === undefined || isScopes(v.scopes))) ||
    `must be null or {afterPolls (1 or more), scopes? (${SCOPES_RULE})}`,
  // The gate refuses every token, fresh or not.
  deviceRefuseTokens: isBool,
  // The code and token endpoints refuse a request that did not come over TLS.
  deviceRequireTls: isBool,
  // Discovery's websocket.reachable_from_network is false (WEBSOCKET_HOST on loopback).
  deviceWsLoopback: isBool,
  // The feed's 1 s sweep closes a device socket this long past its token's exp, with 4401.
  deviceWsGraceMs: intIn(0, 3_600_000),
  // Serve the Remote MCP stubs (mcp.mjs); their hits are counted either way.
  mcp: isBool,
}
// One-shot actions: the feed, the order engine or the GTT engine carries them out, and they are
// not stored.
const ACTIONS = {
  // 1006 drops the connection; ws refuses to send 1004-1006 or anything outside these ranges.
  closeSockets: (v) =>
    (Number.isInteger(v) &&
      ((v >= 1000 && v <= 1014 && v !== 1004 && v !== 1005) || (v >= 3000 && v <= 4999))) ||
    'must be a close code that can be sent, or 1006',
  emitOrderUpdate: (v) =>
    v === true || (typeof v === 'object' && v !== null) || 'must be an object',
  // The order engine fills every working order at its own price.
  fillWorking: (v) => v === true || 'must be true',
  // The GTT engine triggers every active GTT.
  fireGtts: (v) => v === true || 'must be true',
  // Device sign-in (deviceAuth.mjs carries them out; a request or grant they name must exist).
  // The newest pending request, or the one with this user_code, approved with the requested
  // scopes unless given (a subset of them).
  deviceApprove: trueOr({ user_code: isString, scopes: isScopes }),
  deviceDeny: trueOr({ user_code: isString }),
  deviceExpireCodes: (v) => v === true || 'must be true',
  // The next poll answers slow_down (and its request's interval grows by 5 s).
  deviceSlowDown: (v) => v === true || 'must be true',
  // Every live grant, or the one with this device_id: REST 401, refresh invalid_grant, 4403.
  deviceRevoke: trueOr({ device_id: isString }),
  deviceExpireAccess: (v) => v === true || 'must be true',
}

export class ControlError extends Error {}

function check(patch) {
  if (typeof patch !== 'object' || patch === null || Array.isArray(patch)) {
    throw new ControlError('the patch must be a JSON object')
  }
  for (const [k, v] of Object.entries(patch)) {
    const rule = STORED[k] ?? ACTIONS[k]
    if (!rule) throw new ControlError(`unknown control ${k}`)
    const ok = rule(v)
    if (ok !== true) throw new ControlError(`${k} ${ok}`)
  }
}

/** The key that stats and failNext use for a path: the endpoint id under /api/v1. */
export function pathKey(pathname) {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  return p.startsWith('/api/v1/') ? p.slice('/api/v1/'.length) : p
}

// stats.device's counters; the server's snapshot adds `pending` and `grants` (deviceAuth.mjs).
// `lastAuth` is the credential each /api/v1 endpoint last carried, never the credential itself.
const emptyDeviceStats = () => ({
  codeRequests: 0,
  polls: 0,
  refreshes: 0,
  revokes: 0,
  lastAuth: {},
  mcpHits: {},
})
const emptyStats = () => ({
  requests: {},
  wsConnections: 0,
  wsAuthAttempts: 0,
  lastBody: {},
  device: emptyDeviceStats(),
})

export function createState({ profile = DEFAULT_PROFILE, broker = DEFAULT_BROKER } = {}) {
  if (!PROFILES[profile]) throw new ControlError(`unknown profile ${profile}`)
  const ok = STORED.broker(broker)
  if (ok !== true) throw new ControlError(`broker ${ok}`)
  let current = initial(profile, broker)
  let stats = emptyStats()
  const listeners = new Set()
  const checks = new Set()
  const take = (control, pathname) => {
    const c = current[control]
    if (!c || pathKey(c.path) !== pathKey(pathname)) return null
    current = { ...current, [control]: null }
    return c
  }

  return {
    get current() {
      return current
    },
    /** The behaviour flags of the active profile. */
    get version() {
      return PROFILES[current.profile]
    },
    get stats() {
      return stats
    },
    snapshot() {
      return { ...structuredClone(current), stats: structuredClone(stats) }
    },
    /**
     * Validates and merges a control patch, then tells the listeners. Throws ControlError, from
     * the field rules or from a check (onCheck), before anything is merged.
     */
    patch(p) {
      check(p)
      for (const fn of checks) fn(p)
      const prev = current
      const next = { ...current }
      for (const k of Object.keys(p)) if (k in STORED) next[k] = p[k]
      current = next
      for (const fn of listeners) fn(p, prev)
    },
    onPatch(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    /** `fn(patch)` runs before a valid patch is merged and may refuse it with a ControlError. */
    onCheck(fn) {
      checks.add(fn)
      return () => checks.delete(fn)
    },
    countRequest(pathname) {
      const key = pathKey(pathname)
      stats.requests[key] = (stats.requests[key] ?? 0) + 1
    },
    /** Keeps the request body that reached `pathname`, without the key, for the stats. */
    noteBody(pathname, body) {
      const { apikey: _, ...rest } = body
      stats.lastBody[pathKey(pathname)] = rest
    },
    /** The pending failNext for this path, cleared as it is taken. */
    takeFailure(pathname) {
      return take('failNext', pathname)
    },
    /** The pending delayNext for this path, cleared as it is taken. */
    takeDelay(pathname) {
      return take('delayNext', pathname)
    },
    reset() {
      current = initial(profile, broker)
      stats = emptyStats()
    },
  }
}
