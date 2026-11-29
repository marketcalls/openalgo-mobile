// The API key path on a server with device sign-in (design sections 11 and 18, track C): on
// PROFILE 2.0.3.7 with device sign-in on, and with Remote MCP's stubs off and on, an API key
// profile's onboarding, books, an analyzer order and the live feed behave exactly as on 2.0.3.5,
// request for request, and nothing reaches /oauth/*, /device or an MCP route (owner decision 11:
// "ensure existing remote mcp should not affect"). Onboarding runs without a device kit (no
// discovery, design 19.2); the services container reads device discovery once on cold start, on
// every profile (design 4.1 item 3, the offer of design 13), keyless and the same on 2.0.3.5.
// With chart sync on as well (chart sync design 13.2), the key path sends nothing to
// /chart-sync/*: an API key profile only learns from discovery that the server offers it.
import { WebSocket } from 'ws'
import { LONG_BACKGROUND_MS } from '~/core/chartsync/contract'
import { testFiles } from '~/core/chartsync/testFiles'
import type { WebSocketCtor } from '~/core/realtime/wsClient'
import { createServices, disposeServices } from '~/core/services/services'
import { feedStep, keyStep, saveOnboarding, serverStep } from '~/features/onboarding/flow'
import type { OrderSpec } from '~/market/orders/schemas'
import { until } from '../helpers/compatApp'
import { memoryKV } from '../helpers/memoryKV'
import {
  type MockServerProcess,
  type MockStats,
  nodeXhr,
  startMockServerProcess,
} from '../helpers/mockServer'
import { tradingHarness } from '../helpers/tradingHarness'

const KEY = 'ab'.repeat(32)
const UUID = '0123abcd-4567-4890-a123-456789abcdef'
const T0 = Date.UTC(2026, 10, 28, 4, 0)
// Node's fetch, taken at load (a tool page's runtime replaces the global one).
const nodeFetch = globalThis.fetch
const MARKET: OrderSpec = {
  exchange: 'NSE',
  symbol: 'RELIANCE',
  action: 'BUY',
  quantity: 10,
  pricetype: 'MARKET',
  product: 'MIS',
  price: 0,
  trigger_price: 0,
}

type Variant = { profile: string; controls: Record<string, unknown> }
const BASELINE: Variant = { profile: '2.0.3.5', controls: {} }
const DEVICE_SERVERS: [string, Variant][] = [
  [
    'device sign-in on, MCP off',
    { profile: '2.0.3.7', controls: { deviceAuth: 'on', mcp: false } },
  ],
  ['device sign-in on, MCP on', { profile: '2.0.3.7', controls: { deviceAuth: 'on', mcp: true } }],
]

/** Device discovery: the one device sign-in path an API key profile reads (design 4.1, 13). */
const DISCOVERY = '/.well-known/openalgo-device'

/**
 * Paths an API key profile must never reach: Remote MCP's, device sign-in's, and any discovery
 * document but the device one (design 11.1: never MCP's /.well-known/oauth-*).
 */
const isForeign = (path: string) =>
  path.startsWith('/oauth/') ||
  (path.startsWith('/.well-known/') && path !== DISCOVERY) ||
  path === '/mcp' ||
  path.startsWith('/mcp/') ||
  path === '/device'

type Run = {
  /** What the app saw, with the mock's address and version replaced. */
  outcome: unknown
  /** Requests per endpoint once onboarding is saved, and at the end. */
  onboardingRequests: Record<string, number>
  stats: MockStats
}

let mock: MockServerProcess | null = null
afterEach(async () => {
  await mock?.stop()
  mock = null
})

async function keyPath(v: Variant): Promise<Run> {
  const m = await startMockServerProcess({ PROFILE: v.profile })
  mock = m
  if (Object.keys(v.controls).length) await m.control(v.controls)
  const wsUrl = m.wsUrl
  if (!wsUrl) throw new Error('the mock runs no WS proxy')
  const now = () => T0
  const blank = (o: unknown) =>
    JSON.parse(
      JSON.stringify(o)
        .replaceAll(m.origin, '<origin>')
        .replaceAll(wsUrl, '<ws>')
        .replaceAll(v.profile, '<version>'),
    )

  // Onboarding with the key, as the screens run it.
  const server = await serverStep(m.origin, { fetch: nodeFetch, allowDevHosts: true, now })
  if (server.kind !== 'ok') throw new Error(`serverStep gave ${server.kind}`)
  const key = await keyStep(server.url, KEY, { fetch: nodeFetch })
  const feed = await feedStep(wsUrl, KEY, { WebSocketImpl: WebSocket })
  const kv = memoryKV()
  const secureKV = memoryKV()
  const profile = await saveOnboarding(
    {
      url: server.url,
      caps: server.caps,
      key: KEY,
      broker: key.kind === 'ok' ? key.broker : null,
      wsUrl,
      feedMode: feed.mode,
      httpWarningAcked: false,
    },
    { kv, secureKV, uuid: () => UUID, now },
  )
  const saved = {
    profile,
    stored: Object.fromEntries(kv.data),
    secure: [...secureKV.data.keys()],
    keySaved: secureKV.data.get(`oa.${profile.id}.apikey`) === KEY,
  }
  const onboardingRequests = (await m.stats()).requests

  // The services container: the books, an analyzer order, the live feed.
  const h = await tradingHarness(m)
  try {
    const before = {
      orders: (await h.orders.orderbook({ fresh: true })).orders.length,
      trades: (await h.orders.tradebook({ fresh: true })).rows.length,
      positions: (await h.orders.positionbook({ fresh: true })).rows.length,
      holdings: (await h.orders.holdings({ fresh: true })).rows.length,
    }
    await h.control({ analyzer: true })
    const placed = await h.submit('place', () => h.orders.place(MARKET), 'analyze')
    const reply =
      placed.kind === 'done' ? (placed.reply as { kind: string; analyze?: boolean }) : null
    const position = (await h.orders.positionbook({ fresh: true })).rows.find(
      (r) => r.symbol === 'RELIANCE',
    )
    const book = (await h.orders.orderbook({ fresh: true })).orders.map((o) => ({
      symbol: o.symbol,
      status: o.status,
      quantity: o.quantity,
    }))

    await until(() => h.app.realtime.status().state === 'live', 5000, 'the feed live')
    const release = h.app.realtime.acquire({ exchange: 'NSE', symbol: 'RELIANCE', mode: 2 })
    await until(() => h.app.store.get('NSE:RELIANCE')?.source === 'ws', 5000, 'a Quote tick')
    const live = {
      state: h.app.realtime.status().state,
      isLive: h.app.realtime.isLive('NSE', 'RELIANCE'),
      orderStream: h.app.caps.ws().orderStream,
    }
    release()

    return {
      outcome: blank({
        server: { kind: server.kind, url: server.url, caps: { ...server.caps, probedAt: 0 } },
        key,
        feed,
        saved,
        before,
        placed: { kind: placed.kind, reply: reply && { kind: reply.kind, analyze: reply.analyze } },
        position: position && { quantity: position.quantity, product: position.product },
        book,
        live,
      }),
      onboardingRequests,
      stats: await m.stats(),
    }
  } finally {
    h.dispose()
  }
}

/**
 * The run's requests per endpoint, less the one whose count is a race in the app itself: the
 * services' `learnBroker` (core/services/services.tsx) sends one `ping` when the broker session
 * turns active before the feed's auth reply has named the broker, so the services add 0 or 1
 * pings to onboarding's on any profile.
 */
function steady(requests: Record<string, number>, onboarding: Record<string, number>) {
  const { ping = 0, ...rest } = requests
  const added = ping - (onboarding.ping ?? 0)
  if (added !== 0 && added !== 1) throw new Error(`the services sent ${added} pings`)
  return rest
}

describe('the API key path on a server with device sign-in', () => {
  let baseline: Run
  beforeAll(async () => {
    baseline = await keyPath(BASELINE)
    await mock?.stop()
    mock = null
  })

  test('the 2.0.3.5 run itself never reaches a device or an MCP route', () => {
    expect(Object.keys(baseline.stats.requests).filter(isForeign)).toEqual([])
    expect(baseline.stats.device.mcpHits).toEqual({})
    // Onboarding without a kit reads no discovery; the services' cold start reads it once.
    expect(baseline.onboardingRequests[DISCOVERY]).toBeUndefined()
    expect(baseline.stats.requests[DISCOVERY]).toBe(1)
  })

  test.each(DEVICE_SERVERS)('%s: as on 2.0.3.5, request for request', async (_name, v) => {
    const run = await keyPath(v)
    expect(run.outcome).toEqual(baseline.outcome)
    expect(run.onboardingRequests).toEqual(baseline.onboardingRequests)
    expect(steady(run.stats.requests, run.onboardingRequests)).toEqual(
      steady(baseline.stats.requests, baseline.onboardingRequests),
    )
    expect(run.stats.wsConnections).toBe(baseline.stats.wsConnections)
    expect(run.stats.wsAuthAttempts).toBe(baseline.stats.wsAuthAttempts)
    expect(run.stats.lastBody).toEqual(baseline.stats.lastBody)

    // Nothing reached Remote MCP or device sign-in; discovery only from the services' cold start,
    // once, as on 2.0.3.5 (the steady comparison above holds its count too).
    expect(Object.keys(run.stats.requests).filter(isForeign)).toEqual([])
    expect(run.onboardingRequests[DISCOVERY]).toBeUndefined()
    expect(run.stats.requests[DISCOVERY]).toBe(1)
    expect(run.stats.device.mcpHits).toEqual({})
    expect(run.stats.device).toMatchObject({
      codeRequests: 0,
      polls: 0,
      refreshes: 0,
      revokes: 0,
      pending: [],
      grants: [],
    })
    // Every /api/v1 call carried the key or nothing; none a Bearer.
    expect(Object.values(run.stats.device.lastAuth).filter((a) => a === 'bearer')).toEqual([])
    expect(run.stats.device.lastAuth).toEqual(baseline.stats.device.lastAuth)
  })
})

describe('the API key path with chart sync on', () => {
  test('nothing reaches /chart-sync/*: no request, no file, epoch 0, only the offer', async () => {
    const m = await startMockServerProcess({ PROFILE: '2.0.3.7' })
    mock = m
    await m.control({ chartSync: true, chartSyncDoc: 'fixture' })
    const now = () => Date.now()
    const server = await serverStep(m.origin, { fetch: nodeFetch, allowDevHosts: true, now })
    if (server.kind !== 'ok') throw new Error(`serverStep gave ${server.kind}`)
    const key = await keyStep(server.url, KEY, { fetch: nodeFetch })
    const kv = memoryKV()
    const secureKV = memoryKV()
    const profile = await saveOnboarding(
      {
        url: server.url,
        caps: server.caps,
        key: KEY,
        broker: key.kind === 'ok' ? key.broker : null,
        wsUrl: null,
        feedMode: 'polling',
        httpWarningAcked: false,
      },
      { kv, secureKV, uuid: () => UUID, now },
    )
    const net = nodeXhr()
    const files = testFiles()
    let mono = 0
    const s = createServices(profile, {
      fetch: nodeFetch,
      WebSocketImpl: WebSocket as unknown as WebSocketCtor,
      secureKV,
      kv,
      now,
      uuid: () => UUID,
      allowDevHosts: true,
      lock: {
        settings: () => ({ enabled: false, lockAfterMs: 300_000 }),
        authenticate: async () => true,
        available: async () => true,
        confirm: async () => 'ok',
        monotonicNow: () => mono,
      },
      chartSync: { files, xhr: net.xhr, os: 'android' },
    })
    try {
      await s.lifecycle.coldStart()
      await s.lock.unlock()
      await s.chartSync.idle()
      await s.lifecycle.appState('background')
      mono += LONG_BACKGROUND_MS
      await s.lifecycle.appState('active')
      await s.chartSync.idle()
      expect(await s.chartSync.prepareChart({ exchange: 'NSE', symbol: 'INFY' })).toBeNull()
      const stats = await m.stats()
      expect(Object.keys(stats.requests).filter((p) => p.startsWith('/chart-sync/'))).toEqual([])
      expect(stats.chartSync).toMatchObject({ stateReads: 0, moduleReads: {}, instrumentReads: 0 })
      expect(net.made()).toBe(0)
      expect([...files.data.keys()]).toEqual([])
      expect(Object.keys(stats.requests).filter(isForeign)).toEqual([])
      // the cold start's discovery reading says the server offers it: the line may say so
      expect(s.chartSync.getState()).toEqual({
        status: { kind: 'offer' },
        report: { drawingsLeftOnWeb: 0, skippedModules: [] },
        epoch: 0,
      })
    } finally {
      disposeServices(s)
    }
  })
})
