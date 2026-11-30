// Onboarding's steps (flow.ts) against the stock-server mock, with Node fetch and ws (device-only
// design 3, 8.2): device sign-in end to end on 2.0.3.7 and on 2.0.3.6 (the OpenAlgo candidate:
// discovery, not the version, is the gate, owner 2026-11-29), the update screen's servers without
// discovery, OpenAlgo Desktop without it (owner 2026-11-30), and a server whose device sign-in is
// switched off or not ready. No step holds an API key.
import { gate, productOf, VERSION_GATES } from '~/core/capabilities/gates'
import { probeServer } from '~/core/capabilities/probe'
import { MIN_SERVER_VERSION } from '~/core/config/constants'
import { atLeast } from '~/core/config/version'
import { keylessClient } from '~/core/http/clients'
import { desktopNotYetLines } from '~/features/onboarding/copy'
import { deviceFeedStep, saveOnboarding, serverRoute, serverStep } from '~/features/onboarding/flow'
import {
  CANDIDATE,
  compatKit,
  DESKTOP,
  FLOOR_PROFILES,
  PROFILE,
  signInDevice,
} from '../helpers/compatApp'
import { type MockServerProcess, startMockServerProcess } from '../helpers/mockServer'

const UUID = '0123abcd-4567-4890-a123-456789abcdef'
const DISCOVERY = '/.well-known/openalgo-device'
const wsUrlOf = (m: MockServerProcess) => {
  if (!m.wsUrl) throw new Error('the mock runs no WS proxy')
  return m.wsUrl
}
const step = (m: MockServerProcess) =>
  serverStep(m.origin, { fetch, allowDevHosts: true, now: Date.now, kit: compatKit() })

let mock: MockServerProcess | null = null
afterEach(async () => {
  await mock?.stop()
  mock = null
})

describe('device onboarding reaches live', () => {
  test(`${PROFILE}: the server step finds device sign-in; code, approval, check and feed test end live; the save holds the sign-in only`, async () => {
    mock = await startMockServerProcess({ PROFILE })
    const run = await signInDevice(mock)
    expect(run.server.caps.version).toBe(PROFILE)
    expect(run.server.device?.kind).toBe('on')
    expect(run.authorization.userCode).toMatch(
      /^[BCDFGHJKLMNPQRSTVWXZ]{4}-[BCDFGHJKLMNPQRSTVWXZ]{4}$/,
    )
    expect(run.poll).toMatchObject({ kind: 'approved' })
    expect(run.check).toEqual({ kind: 'ok', brokerSession: 'active', broker: 'zerodha' })

    const wsUrl = wsUrlOf(mock)
    const feed = await deviceFeedStep(wsUrl, run.tokens.accessToken, run.kit)
    expect(feed).toEqual({ mode: 'live', broker: 'zerodha' })
    expect((await mock.stats()).wsAuthAttempts).toBe(1)

    const profile = await saveOnboarding(
      {
        url: run.server.url,
        caps: run.server.caps,
        broker: run.check.broker,
        wsUrl,
        feedMode: feed.mode,
        httpWarningAcked: true,
        signIn: { tokens: run.tokens, endpoints: run.endpoints, deviceName: run.deviceName },
      },
      { kv: run.kv, secureKV: run.secureKV, uuid: () => UUID, now: run.now, kit: run.kit },
    )
    expect(profile).toMatchObject({ restOrigin: mock.origin, wsUrl, feedMode: 'live' })
    // the secure store holds the device's tokens and nothing else; no key anywhere
    expect([...run.secureKV.data.keys()]).toEqual([`oa.${profile.id}.device`])
    expect(run.kv.data.get(`oa.${profile.id}.hasDevice`)).toBe('1')
    const stored = [...run.kv.data, ...run.secureKV.data].flat().join('\n')
    expect(stored).not.toMatch(/apikey|api_key/i)
    // the check went over Bearer, and nothing reached the mock with a key
    const auth = (await mock.stats()).device.lastAuth
    expect(auth).toMatchObject({ funds: 'bearer', ping: 'bearer' })
    expect(Object.values(auth)).not.toContain('apikey')
  })
})

describe('the gate is discovery, not the version (owner 2026-11-29)', () => {
  test('the update screen still names 2.0.3.7, the mock serves it by default, and every profile without discovery is older', () => {
    expect([MIN_SERVER_VERSION, PROFILE]).toEqual(['2.0.3.7', '2.0.3.7'])
    for (const p of FLOOR_PROFILES) expect([p, atLeast(p, MIN_SERVER_VERSION)]).toEqual([p, false])
  })

  // 1.0.0.41 has no app-info, so it names no version; every other profile names its own.
  test.each([...FLOOR_PROFILES, CANDIDATE, PROFILE])(
    '%s: ok where discovery answers, too_old (for /update) where there is none',
    async (p) => {
      mock = await startMockServerProcess({ PROFILE: p })
      const server = await step(mock)
      expect(server.kind).toBe(p === PROFILE || p === CANDIDATE ? 'ok' : 'too_old')
      const stats = await mock.stats()
      // discovery decides, so it is read once on every OpenAlgo
      expect(stats.requests[DISCOVERY]).toBe(1)
      if (server.kind === 'too_old') expect(server.version).toBe(p === '1.0.0.41' ? null : p)
      if (server.kind === 'ok') expect(server.device.kind).toBe('on')
      expect(stats.device.codeRequests).toBe(0)
      expect(Object.values(stats.device.lastAuth)).not.toContain('bearer')
    },
  )

  test(`${CANDIDATE} (below ${MIN_SERVER_VERSION}) with device sign-in on signs in end to end: code, approval, check, feed and save`, async () => {
    mock = await startMockServerProcess({ PROFILE: CANDIDATE })
    const run = await signInDevice(mock)
    expect(run.server.caps.version).toBe(CANDIDATE)
    expect(run.server.device.kind).toBe('on')
    expect(run.poll).toMatchObject({ kind: 'approved' })
    expect(run.check).toEqual({ kind: 'ok', brokerSession: 'active', broker: 'zerodha' })
    const wsUrl = wsUrlOf(mock)
    const feed = await deviceFeedStep(wsUrl, run.tokens.accessToken, run.kit)
    expect(feed).toEqual({ mode: 'live', broker: 'zerodha' })
    const profile = await saveOnboarding(
      {
        url: run.server.url,
        caps: run.server.caps,
        broker: run.check.broker,
        wsUrl,
        feedMode: feed.mode,
        httpWarningAcked: true,
        signIn: { tokens: run.tokens, endpoints: run.endpoints, deviceName: run.deviceName },
      },
      { kv: run.kv, secureKV: run.secureKV, uuid: () => UUID, now: run.now, kit: run.kit },
    )
    expect(profile).toMatchObject({ serverVersion: CANDIDATE, feedMode: 'live' })
    expect(run.kv.data.get(`oa.${profile.id}.hasDevice`)).toBe('1')
    expect((await mock.stats()).device.lastAuth).toMatchObject({ funds: 'bearer' })
  })

  test(`${CANDIDATE} with device sign-in switched off: ok with off (for /device-off), no code asked`, async () => {
    mock = await startMockServerProcess({ PROFILE: CANDIDATE })
    await mock.control({ deviceAuth: 'off' })
    const server = await step(mock)
    if (server.kind !== 'ok') throw new Error(`serverStep gave ${server.kind}`)
    expect(server.caps.version).toBe(CANDIDATE)
    expect(server.device).toEqual({ kind: 'off', reason: 'turned_off' })
    expect((await mock.stats()).device.codeRequests).toBe(0)
  })

  test('2.0.2.0 without app-info or swagger.json is too_old, version unknown', async () => {
    mock = await startMockServerProcess({ PROFILE: '2.0.2.0' })
    await mock.control({ appInfo: false, swagger: false })
    expect(await step(mock)).toEqual({ kind: 'too_old', version: null })
  })
})

describe(`${PROFILE} with device sign-in unavailable`, () => {
  test.each([
    ['off', 'turned_off'],
    ['not_ready', 'server_not_ready'],
  ] as const)(
    "deviceAuth '%s': the server step is ok, discovery says off (%s), and no code is asked",
    async (control, reason) => {
      mock = await startMockServerProcess({ PROFILE })
      await mock.control({ deviceAuth: control })
      const server = await step(mock)
      if (server.kind !== 'ok') throw new Error(`serverStep gave ${server.kind}`)
      expect(server.caps.version).toBe(PROFILE)
      expect(server.device).toEqual({ kind: 'off', reason })
      const stats = await mock.stats()
      expect(stats.requests[DISCOVERY]).toBe(1)
      expect(stats.device.codeRequests).toBe(0)
    },
  )
})

describe('OpenAlgo Desktop without device sign-in (owner 2026-11-30)', () => {
  test(`${DESKTOP}: desktop_not_yet at the address, for /desktop-not-yet, never too_old; no code asked`, async () => {
    mock = await startMockServerProcess({ PROFILE: DESKTOP })
    const server = await step(mock)
    expect(server).toEqual({ kind: 'desktop_not_yet', url: mock.origin, version: '1.0.11' })
    expect(serverRoute(server)).toBe('/desktop-not-yet')
    // discovery decides, read once; nothing signed in
    const stats = await mock.stats()
    expect(stats.requests[DISCOVERY]).toBe(1)
    expect(stats.device.codeRequests).toBe(0)
    expect(Object.values(stats.device.lastAuth)).not.toContain('bearer')
    // what the screen says there: the mock's own address (its port), never web's floor
    if (server.kind !== 'desktop_not_yet') throw new Error(server.kind)
    const lines = desktopNotYetLines(server.url, server.version).join('\n')
    expect(lines).toContain(`open ${mock.origin} in this phone's browser`)
    expect(lines).not.toContain(MIN_SERVER_VERSION)
    expect(lines).not.toMatch(/install\/update\.sh|docker pull/)
  })

  test(`${DESKTOP}: its caps are Desktop's, every feature on by Desktop's table`, async () => {
    mock = await startMockServerProcess({ PROFILE: DESKTOP })
    const out = await probeServer({
      http: keylessClient(mock.origin, fetch),
      host: mock.origin,
      now: 0,
    })
    if (out.kind !== 'ok') throw new Error(out.kind)
    expect(out.caps).toMatchObject({ version: '1.0.11', product: 'desktop' })
    expect(productOf(out.caps)).toBe('desktop')
    expect(out.caps.ws).toMatchObject({ close1012: true, authDeadline: true })
    for (const f of Object.keys(VERSION_GATES) as (keyof typeof VERSION_GATES)[]) {
      expect([f, gate(out.caps, f).on]).toEqual([f, true])
    }
  })
})

describe('the first run on a server that starts with device sign-in off (owner 2026-11-29)', () => {
  test.each([PROFILE, CANDIDATE])(
    '%s: off, then an admin turns it on (no restart), and Check again (the same server step) signs in',
    async (p) => {
      mock = await startMockServerProcess({ PROFILE: p })
      await mock.control({ deviceAuth: 'off' })
      const off = await step(mock)
      if (off.kind !== 'ok') throw new Error(`serverStep gave ${off.kind}`)
      expect(off.device).toEqual({ kind: 'off', reason: 'turned_off' })
      await mock.control({ deviceAuth: 'on' })
      const run = await signInDevice(mock)
      expect(run.server.device.kind).toBe('on')
      expect(run.poll).toMatchObject({ kind: 'approved' })
      expect(run.check).toMatchObject({ kind: 'ok' })
      expect((await mock.stats()).device.codeRequests).toBe(1)
    },
  )
})

describe('no live feed', () => {
  test(`${PROFILE}: WS_PORT=off falls back to polling after 3 handshakes with the token`, async () => {
    mock = await startMockServerProcess({ PROFILE, WS_PORT: 'off' })
    expect(mock.wsUrl).toBeNull()
    const run = await signInDevice(mock)
    // discovery names no feed when the WS proxy is off
    expect(run.endpoints.websocket.url).toBeNull()
    // The REST port answers a WebSocket upgrade with a 404, as a proxy with no /ws route does.
    const wsUrl = `${mock.origin.replace('http:', 'ws:')}/ws`
    const feed = await deviceFeedStep(wsUrl, run.tokens.accessToken, run.kit)
    expect(feed.mode).toBe('polling')
    expect((await mock.stats()).requests['/ws']).toBe(3)
  })
})

describe('the broker logged out', () => {
  // A BROKER_ERROR on authenticate proves the socket reaches OpenAlgo: the feed is saved live,
  // and goes live once the user logs in to the broker (Task 19 follow-up ruling).
  test(`${PROFILE}: the check says logged_out, the feed test is live with broker_logged_out, saved live`, async () => {
    mock = await startMockServerProcess({ PROFILE })
    await mock.control({ brokerLoggedOut: true })
    const run = await signInDevice(mock)
    expect(run.check).toEqual({ kind: 'ok', brokerSession: 'logged_out', broker: null })

    const wsUrl = wsUrlOf(mock)
    const feed = await deviceFeedStep(wsUrl, run.tokens.accessToken, run.kit)
    expect(feed).toEqual({ mode: 'live', broker: null, reason: 'broker_logged_out' })
    // One handshake: a broker error is not retried.
    expect((await mock.stats()).wsAuthAttempts).toBe(1)

    const profile = await saveOnboarding(
      {
        url: run.server.url,
        caps: run.server.caps,
        broker: null,
        wsUrl,
        feedMode: feed.mode,
        httpWarningAcked: false,
        signIn: { tokens: run.tokens, endpoints: run.endpoints, deviceName: run.deviceName },
      },
      { kv: run.kv, secureKV: run.secureKV, uuid: () => UUID, now: run.now, kit: run.kit },
    )
    expect(profile).toMatchObject({ restOrigin: mock.origin, wsUrl, feedMode: 'live' })
    const { profiles } = JSON.parse(run.kv.data.get('oa.profiles.v1') ?? '{}')
    expect(profiles[0]).toMatchObject({ feedMode: 'live', lastFeedRetryAt: null })
    expect(run.secureKV.data.has(`oa.${profile.id}.device`)).toBe(true)
  })
})
