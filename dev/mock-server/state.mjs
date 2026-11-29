import { readFileSync } from 'node:fs'
import { PROFILES } from './profiles.mjs'

/** OpenAlgo 2.0.3.7, the release with device sign-in (2.0.3.6, the candidate, has it too). */
export const DEFAULT_PROFILE = '2.0.3.7'
export const DEFAULT_API_KEY = 'ab'.repeat(32)
export const DEFAULT_BROKER = 'zerodha'
export const USER_ID = 'mock'
/** Device sign-in's grantable scopes in catalogue order, and the reserved ones (PRD "Scopes"). */
export const DEVICE_SCOPES = Object.freeze(['read:market', 'read:account', 'write:orders'])
export const RESERVED_SCOPES = Object.freeze(['read:charts', 'write:charts'])
/**
 * Chart sync's scope (chart sync app design 13.1): reserved until the `chartSync` control turns
 * it on, then grantable and in openalgo-mobile's defaults, as the server's deferred task D2 makes
 * it. Every scope a device can hold then, in catalogue order.
 */
export const CHART_SCOPE = 'read:charts'
export const ALL_DEVICE_SCOPES = Object.freeze([...DEVICE_SCOPES, CHART_SCOPE])

// The shared chart sync example (test/fixtures/chartSync): its two modules and the manifest's
// skipped list are the controls' defaults, so `{"chartSync": true, "chartSyncDoc": "fixture"}`
// serves exactly the document the app's tests read.
const FIXTURES = new URL('../../test/fixtures/chartSync/', import.meta.url)
const fixtureText = (name) => readFileSync(new URL(name, FIXTURES), 'utf8')
export const CHART_SYNC_FIXTURE = Object.freeze(JSON.parse(fixtureText('state-reply.json')).data)
const FIXTURE_MODULES = Object.freeze([
  { kind: 'indicator', file: 'vwap_bands.js', text: fixtureText('modules/vwap_bands.js') },
  { kind: 'openscript', file: 'rsi_div.oscript', text: fixtureText('modules/rsi_div.oscript') },
])
const FIXTURE_SKIPPED = Object.freeze(CHART_SYNC_FIXTURE.modules.skipped)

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
  // Device sign-in (design section 16): on the device profiles (2.0.3.6, 2.0.3.7) only; mcp on
  // any profile. On here so every flow signs in; a real OpenAlgo starts with device sign-in off
  // until an admin turns it on in OpenAlgo web's Admin → Device sign-in (owner 2026-11-29), which
  // `deviceAuth: 'off'` emulates (e2e/device-off.yaml, the compat suite's off-then-on case).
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
  // Chart sync (chartSync.mjs), on the 2.0.3.7 profile only and off by default.
  chartSync: false,
  chartSyncDoc: null,
  chartSyncModules: structuredClone(FIXTURE_MODULES),
  chartSyncSkipped: structuredClone(FIXTURE_SKIPPED),
  chartSyncVersion: null,
  chartSyncStall: null,
  chartSyncTrickle: null,
})

const oneOf = (values) => (v) => values.includes(v) || `must be one of ${JSON.stringify(values)}`
const isBool = (v) => typeof v === 'boolean' || 'must be a boolean'
const optionalBool = (v) => v === undefined || typeof v === 'boolean'
const intIn = (lo, hi) => (v) =>
  (Number.isInteger(v) && v >= lo && v <= hi) || `must be a whole number from ${lo} to ${hi}`
const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v)
const onlyKeys = (v, keys) => Object.keys(v).every((k) => keys.includes(k))
// read:charts is named here too; it is grantable only while `chartSync` is on (deviceAuth.mjs
// refuses an approval that names it otherwise).
const isScopes = (v) =>
  Array.isArray(v) && v.length > 0 && v.every((s) => ALL_DEVICE_SCOPES.includes(s))
const SCOPES_RULE = `a non-empty array of ${DEVICE_SCOPES.join(', ')} (and ${CHART_SCOPE} with chartSync)`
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
  // in any token (the server's switch that keeps Trading from every device).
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
  // Chart sync (chartSync.mjs; chart sync app design 13.1). true: read:charts is grantable and in
  // openalgo-mobile's defaults, discovery carries the chart_sync block, the three routes answer.
  chartSync: isBool,
  // The stored setup: 'fixture' (the shared example) or its parts; each set is a new revision of
  // the same store_id, null nothing saved (revision 0).
  chartSyncDoc: (v) =>
    v === null ||
    v === 'fixture' ||
    (isObject(v) &&
      onlyKeys(v, [
        'workspace',
        'workspace_context',
        'drawings',
        'drawings_changed',
        'preferences',
        'custom_ids',
        'writer',
      ]) &&
      (v.workspace === undefined ||
        v.workspace === null ||
        (isObject(v.workspace) && Array.isArray(v.workspace.panes))) &&
      (v.drawings === undefined || isObject(v.drawings)) &&
      (v.drawings_changed === undefined || isObject(v.drawings_changed)) &&
      (v.preferences === undefined || isObject(v.preferences)) &&
      (v.custom_ids === undefined || isObject(v.custom_ids)) &&
      (v.writer === undefined || v.writer === null || isObject(v.writer)) &&
      (v.workspace_context === undefined ||
        v.workspace_context === null ||
        typeof v.workspace_context === 'string')) ||
    "must be null, 'fixture' or {workspace?, workspace_context?, drawings?, drawings_changed?, preferences?, custom_ids?, writer?}",
  // The files in strategies/indicators and strategies/openscript, as the manifest lists them.
  chartSyncModules: (v) =>
    (Array.isArray(v) &&
      v.every(
        (m) =>
          isObject(m) &&
          onlyKeys(m, ['kind', 'file', 'text']) &&
          (m.kind === 'indicator' || m.kind === 'openscript') &&
          typeof m.file === 'string' &&
          /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(m.file) &&
          m.file.endsWith(m.kind === 'indicator' ? '.js' : '.oscript') &&
          typeof m.text === 'string',
      )) ||
    "must be an array of {kind: 'indicator' | 'openscript', file (a .js or .oscript name), text}",
  // The manifest's own skipped entries (the server's credential check, links), added to the ones
  // the mock's limits skip.
  chartSyncSkipped: (v) =>
    (Array.isArray(v) &&
      v.every(
        (m) =>
          isObject(m) &&
          onlyKeys(m, ['file', 'reason', 'credential']) &&
          typeof m.file === 'string' &&
          typeof m.reason === 'string' &&
          (m.credential === undefined || typeof m.credential === 'string'),
      )) ||
    'must be an array of {file, reason, credential?}',
  // A forced envelope `version` in the reply (only a broken server sends one).
  chartSyncVersion: (v) =>
    v === null || (Number.isInteger(v) && v >= 0) || 'must be null or a whole number',
  // The state reply stops after `afterBytes` for `ms`, then sends the rest.
  chartSyncStall: (v) =>
    v === null ||
    (isObject(v) &&
      onlyKeys(v, ['afterBytes', 'ms']) &&
      Number.isInteger(v.afterBytes) &&
      v.afterBytes >= 0 &&
      Number.isInteger(v.ms) &&
      v.ms >= 0) ||
    'must be null or {afterBytes, ms}',
  // The state reply is sent `bytesPerChunk` at a time, one chunk every `everyMs`.
  chartSyncTrickle: (v) =>
    v === null ||
    (isObject(v) &&
      onlyKeys(v, ['bytesPerChunk', 'everyMs']) &&
      Number.isInteger(v.bytesPerChunk) &&
      v.bytesPerChunk >= 1 &&
      Number.isInteger(v.everyMs) &&
      v.everyMs >= 0) ||
    'must be null or {bytesPerChunk (1 or more), everyMs}',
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
  // Chart sync: the server's copy replaced (a deleted or restored database): a new store_id, the
  // revision starting again.
  chartSyncReplace: (v) => v === true || 'must be true',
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
// stats.chartSync (chart sync app design 13.1): what the routes were asked, never a token.
// `lastAuth` is the credential each route last carried (bearer, apikey or none).
export const emptyChartSyncStats = () => ({
  stateReads: 0,
  notModified: 0,
  moduleReads: {},
  instrumentReads: 0,
  lastQuery: null,
  lastIfNoneMatch: null,
  lastAuth: {},
  gzipReplies: 0,
})
const emptyStats = () => ({
  requests: {},
  wsConnections: 0,
  wsAuthAttempts: 0,
  lastBody: {},
  device: emptyDeviceStats(),
  chartSync: emptyChartSyncStats(),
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
