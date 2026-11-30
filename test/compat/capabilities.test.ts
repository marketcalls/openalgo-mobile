// What the app learns about OpenAlgo 2.0.3.7, the one release it runs on (device-only design 8.2):
// from app-info, swagger.json, the keyless probes, discovery and the live feed. The older
// profiles' gates are the unit tests' (src/core/capabilities/gates.test.ts).
import { type FeatureId, gate } from '~/core/capabilities/gates'
import { serverStep } from '~/features/onboarding/flow'
import { apiCalls, compatKit, makeFeed, PROFILE, until } from '../helpers/compatApp'
import { type MockServerProcess, startMockServerProcess } from '../helpers/mockServer'

const T0 = Date.UTC(2026, 10, 24, 4, 0)
const step = (m: MockServerProcess) =>
  serverStep(m.origin, { fetch, allowDevHosts: true, now: () => T0, kit: compatKit() })

let mock: MockServerProcess | null = null
afterEach(async () => {
  await mock?.stop()
  mock = null
})

describe('capabilities', () => {
  test(`${PROFILE}: every gate is on once the feed is connected`, async () => {
    mock = await startMockServerProcess({ PROFILE })
    const feed = await makeFeed(mock)
    feed.realtime.start()
    // The feed's answer to subscribe_orders settles the order stream (S11).
    await until(() => feed.caps.ws().orderStream !== null, 5000, 'orderStream known')
    feed.realtime.stop()

    const c = feed.caps.get()
    if (!c) throw new Error('no caps')
    expect(c.version).toBe(PROFILE)
    const on = (f: FeatureId) => gate(c, f).on
    expect({
      orderStream: on('orderStream'),
      close1012: c.ws.close1012,
      optionchainGreeks: on('optionchainGreeks'),
      portfolioTools: on('portfolioTools'),
      sectorRotation: on('sectorRotation'),
    }).toEqual({
      orderStream: true,
      close1012: true,
      optionchainGreeks: true,
      portfolioTools: true,
      sectorRotation: true,
    })
  })
})

describe('version detection fallbacks', () => {
  test(`${PROFILE} without app-info is found through swagger.json; discovery says device sign-in is on`, async () => {
    mock = await startMockServerProcess({ PROFILE })
    await mock.control({ appInfo: false })
    const r = await step(mock)
    if (r.kind !== 'ok') throw new Error(`serverStep gave ${r.kind}`)
    expect(r.caps).toMatchObject({ version: null, versionSource: 'marker' })
    expect(r.caps.endpoints).toContain('sectorrotation')
    expect(r.device?.kind).toBe('on')
    // swagger answered, so nothing was probed
    expect(apiCalls((await mock.stats()).requests)).toEqual({})
  })

  test(`${PROFILE} without app-info or swagger.json is found through the probe`, async () => {
    mock = await startMockServerProcess({ PROFILE })
    await mock.control({ appInfo: false, swagger: false })
    const r = await step(mock)
    if (r.kind !== 'ok') throw new Error(`serverStep gave ${r.kind}`)
    expect(r.caps).toMatchObject({ version: null, versionSource: 'marker', endpoints: null })
    expect(r.caps.probed).toMatchObject({
      sectorrotation: true,
      'portfolio/backtest': true,
      'sip/backtest': true,
    })
    expect(gate(r.caps, 'portfolioTools').on).toBe(true)
    expect(gate(r.caps, 'sectorRotation').on).toBe(true)
    expect(r.device?.kind).toBe('on')
    const calls = apiCalls((await mock.stats()).requests)
    // the marker's probe is its own tool probe: sectorrotation is asked once
    expect(calls.sectorrotation).toBe(1)
    const probes = Object.values(calls).reduce((a, b) => a + b, 0)
    expect(probes).toBeGreaterThan(0)
    expect(probes).toBeLessThanOrEqual(10)
  })
})
