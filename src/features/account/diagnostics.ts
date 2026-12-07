// The diagnostics report (design 7.2): what the app knows about the server and itself, for the
// screen and for "Copy diagnostics". Pure: the app version is an input, and the output is
// redacted, so it never holds a device's token or code (device sign-in design 14), nor a key a
// server message or a log line may carry.
import type { AuthDiagnostics, DeviceScope } from '~/core/auth/contract'
import { type Capabilities, type FeatureId, gate, VERSION_GATES } from '~/core/capabilities/gates'
import type { ServerProduct } from '~/core/config/product'
import type { SchedulerStats } from '~/core/http/scheduler'
import { redact } from '~/core/log/logger'
import type { FeedStatus } from '~/core/realtime/wsClient'
import type { GttSupport } from '~/market/gtt/support'

export type CapabilityRow = { feature: string; on: boolean; reason: string }

const FEATURES: readonly FeatureId[] = [
  ...(Object.keys(VERSION_GATES) as (keyof typeof VERSION_GATES)[]),
  'historySource',
]

/** Every feature gate with its state and why. */
export function capabilityReport(c: Capabilities): CapabilityRow[] {
  return FEATURES.map((feature) => {
    const g = gate(c, feature)
    return { feature, on: g.on, reason: g.reason }
  })
}

export type DiagnosticsInput = {
  appVersion: string
  server: {
    origin: string
    version: string | null
    /** OpenAlgo web or OpenAlgo Desktop (owner 2026-11-30); none is web. */
    product?: ServerProduct
    broker: string | null
    feedMode: 'live' | 'polling'
    wsUrl: string | null
  }
  caps: Capabilities | null
  /** GTT support for the server's broker in the badge's mode. */
  gtt?: GttSupport
  feed: FeedStatus
  scheduler: SchedulerStats
  store: { ticksIn: number; flushes: number; keysPublished: number; keys: number }
  /** `AuthControl.diagnostics()`: never a token, a code or the device id. */
  signIn: AuthDiagnostics
  logs: string[]
}

export const DIAGNOSTIC_LOG_LINES = 200

/** Names whose value is a sign-in secret wherever they appear (design 14). */
const TOKEN_KEY = /^(access_token|refresh_token|device_code|user_code|authorization|token)$/i
const USER_CODE_CHARS = '[BCDFGHJKLMNPQRSTVWXZ]'
/**
 * Token shapes, masked in every string of the report: a Bearer header, a refresh token
 * (`oadr_…`), a JWT-shaped access token, a user code (`BDKF-QRTW`), and a secret-named value in a
 * query or in JSON written into a log line. The logger masks them too; the report, which leaves
 * the phone, does not rely on it.
 */
const TOKEN_PATTERNS: readonly [RegExp, string][] = [
  [/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]'],
  [/\boadr_[A-Za-z0-9_-]+/g, '[redacted-token]'],
  [/\beyJ[A-Za-z0-9_-]*\.eyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]*/g, '[redacted-token]'],
  [new RegExp(`\\b${USER_CODE_CHARS}{4}-${USER_CODE_CHARS}{4}\\b`, 'g'), '[redacted-code]'],
  [/\b((?:access_token|refresh_token|device_code|user_code|token)=)[^&\s"]+/gi, '$1[redacted]'],
  [/("(?:access_token|refresh_token|device_code|user_code|token)"\s*:\s*")[^"]*/gi, '$1[redacted]'],
]

export const scrubTokens = (s: string): string =>
  TOKEN_PATTERNS.reduce((out, [re, to]) => out.replace(re, to), s)

/** The logger's leading time: `new Date().toISOString()`, in UTC. */
const LEADING_UTC = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z)(?=\s|$)/
const IST_OFFSET_MS = 330 * 60_000

/**
 * A log line's leading UTC time in IST, the clock a trader in India reads (UX review
 * 2026-12-07): `2026-12-07T05:25:28.363Z` becomes `2026-12-07 10:55:28.363 IST`. A line that
 * does not start with one stays as it is.
 */
export function istLogLine(line: string): string {
  const m = LEADING_UTC.exec(line)
  if (!m?.[1]) return line
  const ms = Date.parse(m[1])
  if (Number.isNaN(ms)) return line
  const iso = new Date(ms + IST_OFFSET_MS).toISOString()
  return `${iso.slice(0, 10)} ${iso.slice(11, 23)} IST${line.slice(m[1].length)}`
}

/** The sign-in's part of the report (device sign-in design 12.1): this device's state only. */
export type SignInReport = {
  status: AuthDiagnostics['status']
  scopes: DeviceScope[]
  accessValidForS: number | null
  lastRefreshAgoS: number | null
  refreshFailures: number
}

/** Only these five fields, so nothing else a control holds can ride along. */
const signInOf = (d: AuthDiagnostics): SignInReport => ({
  status: d.status,
  scopes: [...(d.scopes ?? [])],
  accessValidForS: d.accessValidForS,
  lastRefreshAgoS: d.lastRefreshAgoS,
  refreshFailures: d.refreshFailures,
})

const SIGN_IN_PROBLEM: Record<Exclude<SignInReport['status'], 'ok'>, string> = {
  turned_off: 'device sign-in is turned off on the server',
  not_offered: 'the server no longer offers device sign-in',
  refused: "the server refused this phone's sign-in",
}

/** What is wrong with the live feed the profile asks for, in plain words, or null. */
function feedProblem(feed: FeedStatus, feedMode: 'live' | 'polling'): string | null {
  if (feed.state === 'broker_logged_out') return 'the broker is logged out'
  // a phone set to polling asks for no live feed
  if (feedMode === 'polling') return null
  switch (feed.state) {
    case 'live':
      return null
    case 'connecting':
    case 'authenticating':
      return 'the live feed is still connecting'
    case 'reconnecting':
      return 'the live feed is reconnecting'
    case 'polling':
      return feed.authRefused
        ? "the live feed refused this phone's sign-in, so prices are polled"
        : 'the live feed is down, so prices are polled'
    default:
      return 'the live feed is off'
  }
}

/**
 * What is wrong now, each in plain words, for the screen's first line (UX re-score 2026-12-07):
 * the sign-in, the live feed, the requests and what the app knows of the server. A feature the
 * server is too old for is not a fault: the capability list says so.
 */
export function problemsOf(i: DiagnosticsInput): string[] {
  const out: string[] = []
  if (i.signIn.status !== 'ok') out.push(SIGN_IN_PROBLEM[i.signIn.status])
  if (i.signIn.refreshFailures > 0) out.push('the sign-in could not be renewed')
  const feed = feedProblem(i.feed, i.server.feedMode)
  if (feed) out.push(feed)
  if (i.scheduler.halted) out.push('requests to the server are stopped')
  if (i.scheduler.gated.length > 0) out.push('the server is asking the app to slow down')
  if (!i.server.version) out.push("the server's version is not known")
  if (!i.caps) out.push("the server's features are not checked yet")
  return out
}

/** "All checks OK", or "2 problems: the broker is logged out; the live feed is reconnecting". */
export function summaryLine(problems: readonly string[]): string {
  if (problems.length === 0) return 'All checks OK'
  const n = problems.length
  return `${n} ${n === 1 ? 'problem' : 'problems'}: ${problems.join('; ')}`
}

export function buildDiagnostics(i: DiagnosticsInput) {
  return {
    appVersion: i.appVersion,
    // first in the copy as on the screen
    problems: problemsOf(i),
    server: i.server,
    capabilities: i.caps ? capabilityReport(i.caps) : [],
    gtt: i.gtt ? { state: i.gtt.state, reason: i.gtt.reason } : null,
    feed: i.feed,
    scheduler: i.scheduler,
    store: i.store,
    signIn: signInOf(i.signIn),
    // the screen and the copy show these lines as they are: scrubbed, their times in IST
    logs: i.logs.slice(-DIAGNOSTIC_LOG_LINES).map((line) => istLogLine(scrubTokens(line))),
  }
}

export type DiagnosticsReport = ReturnType<typeof buildDiagnostics>

export const serializeDiagnostics = (r: DiagnosticsReport): string =>
  JSON.stringify(
    redact(r),
    (k, v: unknown) =>
      TOKEN_KEY.test(k) ? '[redacted]' : typeof v === 'string' ? scrubTokens(v) : v,
    2,
  )
