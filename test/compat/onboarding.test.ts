// Onboarding's steps (flow.ts) against the stock-server mock, with Node fetch and ws.
import { WebSocket } from 'ws'
import { MIN_SERVER_VERSION } from '~/core/config/constants'
import { atLeast } from '~/core/config/version'
import { feedStep, keyStep, saveOnboarding, serverStep } from '~/features/onboarding/flow'
import { LEGACY_FLOOR } from '../helpers/compatApp'
import { memoryKV } from '../helpers/memoryKV'
import { type MockServerProcess, startMockServerProcess } from '../helpers/mockServer'

const KEY = 'ab'.repeat(32)
const UUID = '0123abcd-4567-4890-a123-456789abcdef'
const T0 = Date.UTC(2026, 10, 24, 4, 0)
const PROFILES = ['2.0.0.0', '2.0.1.6', '2.0.2.0', '2.0.3.5']
/** The profiles below the app's minimum, which the app sends to "Update OpenAlgo". */
const OLDER = PROFILES.filter((p) => !atLeast(p, MIN_SERVER_VERSION))
/** The app's own floor for a supported profile; the compat floor for an older one. */
const floorFor = (p: string) => (OLDER.includes(p) ? LEGACY_FLOOR : undefined)
const wsUrlOf = (m: MockServerProcess) => {
  if (!m.wsUrl) throw new Error('the mock runs no WS proxy')
  return m.wsUrl
}

let mock: MockServerProcess | null = null
afterEach(async () => {
  await mock?.stop()
  mock = null
})

describe('onboarding reaches live', () => {
  test.each(PROFILES)('%s: server, key and feed steps end live', async (p) => {
    mock = await startMockServerProcess({ PROFILE: p })
    const now = () => T0

    const minVersion = floorFor(p)
    const server = await serverStep(mock.origin, { fetch, allowDevHosts: true, now, minVersion })
    if (server.kind !== 'ok') throw new Error(`serverStep gave ${server.kind}`)
    expect(server.caps.version).toBe(p)

    const key = await keyStep(server.url, KEY, { fetch })
    expect(key).toMatchObject({ kind: 'ok', key: KEY, brokerSession: 'active', broker: 'zerodha' })

    const feed = await feedStep(wsUrlOf(mock), KEY, { WebSocketImpl: WebSocket })
    expect(feed).toEqual({ mode: 'live', broker: 'zerodha' })
    expect((await mock.stats()).wsAuthAttempts).toBe(1)
  })
})

describe('a server below the minimum', () => {
  test('owner 2026-11-28: the older profiles are below it, 2.0.3.5 is not', () => {
    expect(MIN_SERVER_VERSION).toBe('2.0.3.0')
    expect(OLDER).toEqual(['2.0.0.0', '2.0.1.6', '2.0.2.0'])
  })

  test.each(OLDER)('owner 2026-11-28: %s is too_old, with its version', async (p) => {
    mock = await startMockServerProcess({ PROFILE: p })
    const server = await serverStep(mock.origin, { fetch, allowDevHosts: true, now: () => T0 })
    expect(server).toEqual({ kind: 'too_old', version: p })
  })

  test('1.0.0.41 is too_old', async () => {
    mock = await startMockServerProcess({ PROFILE: '1.0.0.41' })
    const server = await serverStep(mock.origin, { fetch, allowDevHosts: true, now: () => T0 })
    expect(server.kind).toBe('too_old')
  })
})

describe('no live feed', () => {
  test.each(PROFILES)('%s: WS_PORT=off falls back to polling after 3 handshakes', async (p) => {
    mock = await startMockServerProcess({ PROFILE: p, WS_PORT: 'off' })
    expect(mock.wsUrl).toBeNull()
    // The REST port answers a WebSocket upgrade with a 404, as a proxy with no /ws route does.
    const wsUrl = `${mock.origin.replace('http:', 'ws:')}/ws`

    const feed = await feedStep(wsUrl, KEY, { WebSocketImpl: WebSocket })
    expect(feed.mode).toBe('polling')
    expect((await mock.stats()).requests['/ws']).toBe(3)
  })
})

describe('the broker logged out', () => {
  // A BROKER_ERROR on authenticate proves the socket reaches OpenAlgo: the feed is saved live,
  // and goes live once the user logs in to the broker (Task 19 follow-up ruling).
  test.each(PROFILES)('%s: the feed test is live with broker_logged_out, saved live', async (p) => {
    mock = await startMockServerProcess({ PROFILE: p })
    await mock.control({ brokerLoggedOut: true })
    const wsUrl = mock.wsUrl
    if (!wsUrl) throw new Error('the mock runs no WS proxy')
    const now = () => T0

    const minVersion = floorFor(p)
    const server = await serverStep(mock.origin, { fetch, allowDevHosts: true, now, minVersion })
    if (server.kind !== 'ok') throw new Error(`serverStep gave ${server.kind}`)
    const key = await keyStep(server.url, KEY, { fetch })
    expect(key).toEqual({ kind: 'ok', key: KEY, brokerSession: 'logged_out', broker: null })

    const feed = await feedStep(wsUrl, KEY, { WebSocketImpl: WebSocket })
    expect(feed).toEqual({ mode: 'live', broker: null, reason: 'broker_logged_out' })
    // One handshake: a broker error is not retried.
    expect((await mock.stats()).wsAuthAttempts).toBe(1)

    const kv = memoryKV()
    const secureKV = memoryKV()
    const profile = await saveOnboarding(
      {
        url: server.url,
        caps: server.caps,
        key: KEY,
        broker: null,
        wsUrl,
        feedMode: feed.mode,
        httpWarningAcked: false,
      },
      { kv, secureKV, uuid: () => UUID, now },
    )
    expect(profile).toMatchObject({ restOrigin: mock.origin, wsUrl, feedMode: 'live' })
    const { profiles } = JSON.parse(kv.data.get('oa.profiles.v1') ?? '{}')
    expect(profiles[0]).toMatchObject({ feedMode: 'live', lastFeedRetryAt: null })
    expect(secureKV.data.get(`oa.${profile.id}.apikey`)).toBe(KEY)
  })
})
