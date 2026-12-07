import type { AuthDiagnostics } from '~/core/auth/contract'
import type { Capabilities } from '~/core/capabilities/gates'
import {
  buildDiagnostics,
  capabilityReport,
  istLogLine,
  problemsOf,
  serializeDiagnostics,
  summaryLine,
} from './diagnostics'

// a key-shaped value a server message or a log line may still carry (device-only design 7)
const KEY = 'ab'.repeat(32)

const caps = (version: string): Capabilities => ({
  host: 'https://algo.example.com',
  version,
  versionSource: 'app-info',
  endpoints: null,
  probed: {},
  fields: {},
  features: {},
  ws: { orderStream: null, ping: null, close1012: false, authDeadline: false },
  probedAt: 0,
})

describe('capabilityReport', () => {
  test('on 2.0.1.6 the order stream is on and option-chain Greeks need 2.0.2.0', () => {
    const rows = capabilityReport(caps('2.0.1.6'))
    const row = (f: string) => rows.find((r) => r.feature === f)
    expect(row('orderStream')?.on).toBe(true)
    expect(row('optionchainGreeks')).toMatchObject({ on: false })
    expect(row('optionchainGreeks')?.reason).toContain('needs 2.0.2.0')
  })
})

// UX review 2026-12-07: the log read in UTC on a phone in India
describe('istLogLine', () => {
  test("a line's leading UTC time (the logger's) reads in IST, to the millisecond", () => {
    expect(istLogLine('2026-12-07T05:25:28.363Z DEBUG [ws] ← auth_ok')).toBe(
      '2026-12-07 10:55:28.363 IST DEBUG [ws] ← auth_ok',
    )
  })

  test('past 18:30 UTC it is the next IST day', () => {
    expect(istLogLine('2026-12-07T20:00:00.000Z INFO [x] y')).toBe(
      '2026-12-08 01:30:00.000 IST INFO [x] y',
    )
  })

  test('a line of no leading time, or a time inside it, stays as it is', () => {
    expect(istLogLine('line 5')).toBe('line 5')
    expect(istLogLine('INFO at 2026-12-07T05:25:28.363Z')).toBe('INFO at 2026-12-07T05:25:28.363Z')
  })

  test('the report carries the log lines in IST, for the screen and the copy alike', () => {
    const r = buildDiagnostics({
      ...base(),
      logs: ['2026-12-07T05:25:28.363Z INFO [ws] state live'],
    })
    expect(r.logs).toEqual(['2026-12-07 10:55:28.363 IST INFO [ws] state live'])
  })
})

describe('GTT support', () => {
  test('the report carries its state and reason', () => {
    const r = buildDiagnostics({
      ...base(),
      gtt: {
        state: 'no',
        reason: 'GTT in the analyzer needs OpenAlgo 2.0.1.9',
        needs: '2.0.1.9',
        detect: false,
      },
    })
    expect(r.gtt).toEqual({ state: 'no', reason: 'GTT in the analyzer needs OpenAlgo 2.0.1.9' })
    expect(JSON.parse(serializeDiagnostics(r)).gtt).toEqual(r.gtt)
  })

  test('without it, the report says so', () => {
    expect(buildDiagnostics(base()).gtt).toBeNull()
  })
})

describe('serializeDiagnostics', () => {
  test('holds no 64-hex string and no apikey value, even when a log line or a field has one', () => {
    // defence only: the phone holds no key, but a server's message or a page body may name one
    const report = buildDiagnostics({
      appVersion: '0.2.0',
      server: {
        origin: 'https://algo.example.com',
        version: '2.0.1.6',
        broker: 'zerodha',
        feedMode: 'live',
        wsUrl: `wss://algo.example.com/ws?apikey=${KEY}`,
      },
      caps: caps('2.0.1.6'),
      feed: { state: 'live', lastCloseCode: null, failures: 0, everLive: true, broker: 'zerodha' },
      scheduler: {
        queued: { read: 0, history: 0, order: 0, smart: 0, control: 0 },
        inFlight: 0,
        started: 3,
        deduped: 1,
        rateLimited: 0,
        gated: [],
        paused: false,
        halted: false,
      },
      store: { ticksIn: 1, flushes: 1, keysPublished: 1, keys: 1 },
      signIn: DEVICE_SIGN_IN,
      logs: [`INFO [x] sent {"apikey":"${KEY}"} and ${KEY}`],
    })
    const text = serializeDiagnostics(report)
    expect(text).not.toMatch(/[0-9a-f]{64}/i)
    expect(text).not.toContain('apikey":"')
    expect(JSON.parse(text).appVersion).toBe('0.2.0')
  })

  test('keeps the last 200 log lines', () => {
    const logs = Array.from({ length: 250 }, (_, i) => `line ${i}`)
    const r = buildDiagnostics({ ...base(), logs })
    expect(r.logs).toHaveLength(200)
    expect(r.logs[199]).toBe('line 249')
  })
})

/** What this phone's control reports; built without `method`, which the report never carries. */
const REPORTED: Omit<AuthDiagnostics, 'method'> = {
  status: 'refused',
  scopes: ['read:market', 'read:account', 'write:orders'],
  accessValidForS: 742,
  lastRefreshAgoS: 158,
  refreshFailures: 2,
}
const DEVICE_SIGN_IN = REPORTED as AuthDiagnostics

/** Token-shaped fakes, built at run time so no committed file holds one (design 14). */
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
const JWT = `${b64({ alg: 'RS256', typ: 'at+jwt' })}.${b64({ sub: 'u', aud: 'openalgo-api' })}.${'s'.repeat(43)}`
const REFRESH = `oadr_${'Q7'.repeat(21)}x`
const USER_CODE = 'BDKF-QRTW'

describe('the sign-in section (device sign-in design 12.1)', () => {
  test('carries the status, scopes, token age and failures', () => {
    const r = buildDiagnostics({ ...base(), signIn: DEVICE_SIGN_IN })
    expect(r.signIn).toEqual(REPORTED)
    expect(JSON.parse(serializeDiagnostics(r)).signIn).toEqual(REPORTED)
  })

  test('copies only its own fields: no method, no id and no token, whatever the control holds', () => {
    const leaky = {
      ...DEVICE_SIGN_IN,
      method: 'device',
      deviceId: 'dev-0f3a9c',
      accessToken: JWT,
    } as AuthDiagnostics
    const r = buildDiagnostics({ ...base(), signIn: leaky })
    expect(Object.keys(r.signIn).sort()).toEqual([
      'accessValidForS',
      'lastRefreshAgoS',
      'refreshFailures',
      'scopes',
      'status',
    ])
    const text = serializeDiagnostics(r)
    expect(text).not.toContain('dev-0f3a9c')
    expect(text).not.toContain(JWT)
    expect(JSON.parse(text).signIn).not.toHaveProperty('method')
  })
})

describe('no token in the copied report (design 14)', () => {
  test('a JWT-shaped token, a refresh token, a Bearer header and a user code are masked', () => {
    expect(JWT).toMatch(/^eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+$/)
    expect(REFRESH).toMatch(/^oadr_[A-Za-z0-9_-]{43}$/)
    const r = buildDiagnostics({
      ...base(),
      signIn: DEVICE_SIGN_IN,
      logs: [
        `INFO [http] Authorization: Bearer ${JWT}`,
        `WARN [auth] body {"access_token":"${JWT}","refresh_token":"${REFRESH}","token_type":"Bearer"}`,
        `INFO [auth] opened /device?user_code=${USER_CODE}`,
        `INFO [auth] code ${USER_CODE} and ${REFRESH} and ${JWT}`,
        'INFO [ws] → authenticate',
      ],
    })
    const text = serializeDiagnostics(r)
    expect(text).not.toContain(JWT)
    expect(text).not.toMatch(/eyJ[\w-]*\.eyJ/)
    expect(text).not.toContain(REFRESH)
    expect(text).not.toMatch(/oadr_[A-Za-z0-9_-]{8}/)
    expect(text).not.toContain(USER_CODE)
    expect(text).not.toMatch(/Bearer [A-Za-z0-9]/)
    // the lines themselves stay, so the report still says what happened
    const logs = JSON.parse(text).logs as string[]
    expect(logs).toHaveLength(5)
    expect(logs[4]).toBe('INFO [ws] → authenticate')
    // the screen shows the report's lines: they are masked there too
    expect(r.logs.join('\n')).not.toContain(JWT)
    expect(r.logs.join('\n')).not.toContain(REFRESH)
  })
})

function base() {
  return {
    signIn: DEVICE_SIGN_IN,
    appVersion: '0.2.0',
    server: { origin: 'o', version: null, broker: null, feedMode: 'polling' as const, wsUrl: null },
    caps: null,
    feed: {
      state: 'idle' as const,
      lastCloseCode: null,
      failures: 0,
      everLive: false,
      broker: null,
    },
    scheduler: {
      queued: { read: 0, history: 0, order: 0, smart: 0, control: 0 },
      inFlight: 0,
      started: 0,
      deduped: 0,
      rateLimited: 0,
      gated: [],
      paused: false,
      halted: false,
    },
    store: { ticksIn: 0, flushes: 0, keysPublished: 0, keys: 0 },
    logs: [],
  }
}

// UX re-score 2026-12-07: the screen opened on gate names (json404, close1012) with no verdict
describe('the summary line', () => {
  /** A phone that is well: signed in, the live feed live, the server known. */
  const well = () => ({
    ...base(),
    signIn: { ...DEVICE_SIGN_IN, status: 'ok' as const, refreshFailures: 0 },
    server: { ...base().server, version: '2.0.4.0', feedMode: 'live' as const },
    caps: caps('2.0.4.0'),
    feed: { ...base().feed, state: 'live' as const, everLive: true },
  })

  test('a phone that is well: "All checks OK"', () => {
    expect(problemsOf(well())).toEqual([])
    expect(summaryLine(problemsOf(well()))).toBe('All checks OK')
    // a feature the server is too old for is not a problem
    expect(problemsOf({ ...well(), caps: caps('2.0.0.0') })).toEqual([])
  })

  test('each problem in plain words, counted, never a gate name or a code', () => {
    const sick = {
      ...well(),
      signIn: { ...DEVICE_SIGN_IN, status: 'refused' as const, refreshFailures: 2 },
      feed: { ...well().feed, state: 'reconnecting' as const, failures: 3, lastCloseCode: 1012 },
    }
    expect(problemsOf(sick)).toEqual([
      "the server refused this phone's sign-in",
      'the sign-in could not be renewed',
      'the live feed is reconnecting',
    ])
    const line = summaryLine(problemsOf(sick))
    expect(line).toBe(
      "3 problems: the server refused this phone's sign-in; the sign-in could not be renewed; the live feed is reconnecting",
    )
    expect(line).not.toMatch(/1012|json404|close1012|authRefused|halted/)
    expect(summaryLine(['the broker is logged out'])).toBe('1 problem: the broker is logged out')
  })

  test('the feed is judged by what the profile asks for: polling by choice is no problem', () => {
    const polling = { ...well(), feed: { ...well().feed, state: 'polling' as const } }
    expect(problemsOf(polling)).toEqual(['the live feed is down, so prices are polled'])
    expect(problemsOf({ ...polling, feed: { ...polling.feed, authRefused: true } })).toEqual([
      "the live feed refused this phone's sign-in, so prices are polled",
    ])
    expect(problemsOf({ ...polling, server: { ...polling.server, feedMode: 'polling' } })).toEqual(
      [],
    )
    // a logged-out broker is a problem either way
    expect(
      problemsOf({
        ...polling,
        server: { ...polling.server, feedMode: 'polling' },
        feed: { ...polling.feed, state: 'broker_logged_out' },
      }),
    ).toEqual(['the broker is logged out'])
  })

  test('requests held back and an unknown server are named too; the copy carries the problems first', () => {
    const r = {
      ...well(),
      server: { ...well().server, version: null },
      caps: null,
      scheduler: { ...base().scheduler, halted: true, gated: ['funds' as const] },
    }
    expect(problemsOf(r)).toEqual([
      'requests to the server are stopped',
      'the server is asking the app to slow down',
      "the server's version is not known",
      "the server's features are not checked yet",
    ])
    const copied = JSON.parse(serializeDiagnostics(buildDiagnostics(r)))
    expect(copied.problems).toEqual(problemsOf(r))
  })
})
