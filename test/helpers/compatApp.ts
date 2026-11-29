// Builds the app's layers over the mock server with Node's fetch and `ws`, for the compat suite.
import { WebSocket } from 'ws'
import type {
  DeviceAuthorization,
  DeviceKit,
  DeviceScope,
  SignInCheck,
  TokenSet,
} from '~/core/auth/contract'
import { createDeviceKit } from '~/core/auth/kit'
import type { Capabilities } from '~/core/capabilities/gates'
import { createCapabilityStore } from '~/core/capabilities/store'
import type { MemoryFiles } from '~/core/chartsync/memoryFiles'
import { testFiles } from '~/core/chartsync/testFiles'
import { createProfileRepo, type ServerProfile } from '~/core/config/profile'
import { profileStorage } from '~/core/config/storage'
import { createTickStore } from '~/core/realtime/tickStore'
import {
  createRealtime,
  type RealtimeConfig,
  type RealtimeDeps,
  type WebSocketCtor,
} from '~/core/realtime/wsClient'
import {
  type AppDeps,
  bootSession,
  createServices,
  disposeServices,
  type Services,
} from '~/core/services/services'
import { readChartRecords } from '~/dom/gateway/chartStorage'
import { type PollOutcome, startDevicePoll } from '~/features/onboarding/devicePoll'
import {
  deviceFeedStep,
  type FeedStepResult,
  type ServerStepResult,
  saveOnboarding,
  serverStep,
} from '~/features/onboarding/flow'
import { memoryKV } from './memoryKV'
import { type MockServerProcess, nodeXhr } from './mockServer'

// Node's fetch, taken when this module loads: a tool page's runtime replaces the global one with
// its bridged fetch (dom/web/prelude), and the app's own traffic must not go through it.
const nodeFetch = globalThis.fetch
export const KEY = 'ab'.repeat(32)
export const WRONG_KEY = 'cd'.repeat(32)
export const PROFILE_IDS = ['2.0.0.0', '2.0.1.6', '2.0.2.0', '2.0.3.5'] as const
/**
 * The app needs 2.0.3.0 (owner, 2026-11-28) and says "Update OpenAlgo" below it. The suite still
 * reads the older mock profiles' caps with this floor, so their harmless gates stay under test.
 */
export const LEGACY_FLOOR = '2.0.0.0'
const PID = 'p0123456789ab'

/** `ws`'s WebSocket, typed as the client's constructor. */
export const NodeWebSocket = WebSocket as unknown as WebSocketCtor

/** Polls `cond` every 25 ms until it holds; rejects after `ms`. */
export async function until(cond: () => boolean, ms: number, what: string): Promise<void> {
  const end = Date.now() + ms
  while (!cond()) {
    if (Date.now() > end) throw new Error(`${what}: not within ${ms} ms`)
    await new Promise((r) => setTimeout(r, 25))
  }
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** The caps a real probe of the mock gives, at the compat floor. */
export async function probeCaps(mock: MockServerProcess): Promise<Capabilities> {
  const r = await serverStep(mock.origin, {
    fetch: nodeFetch,
    allowDevHosts: true,
    now: Date.now,
    minVersion: LEGACY_FLOOR,
  })
  if (r.kind !== 'ok') throw new Error(`serverStep gave ${r.kind}`)
  return r.caps
}

/** The requests that went to /api/v1 endpoints: not the public GETs (app-info, swagger.json). */
export const apiCalls = (requests: Record<string, number>): Record<string, number> =>
  Object.fromEntries(
    Object.entries(requests).filter(([k]) => !k.startsWith('/') && k !== 'swagger.json'),
  )

export type FeedOptions = {
  key?: string
  wsUrl?: string | null
  WebSocketImpl?: WebSocketCtor
  config?: Partial<RealtimeConfig>
  isExchangeOpen?: () => boolean
}

/** The live feed on its own: a real tick store and capability store, spy callbacks. */
export async function makeFeed(mock: MockServerProcess, o: FeedOptions = {}) {
  const caps = createCapabilityStore(profileStorage(memoryKV(), PID))
  await caps.save(await probeCaps(mock))
  const store = createTickStore((flush) => void setTimeout(flush, 16))
  const spies = {
    onBrokerError: jest.fn(async () => 'unknown' as const),
    onKeyInvalid: jest.fn(),
    on1012: jest.fn(),
    onSilence: jest.fn(),
    onOrderUpdate: jest.fn(),
    onResync: jest.fn(),
    onPollingRetry: jest.fn(),
  }
  const wsUrl = o.wsUrl === undefined ? mock.wsUrl : o.wsUrl
  const deps: RealtimeDeps = {
    url: () => wsUrl,
    feedMode: () => 'live',
    getKey: () => o.key ?? KEY,
    WebSocketImpl: o.WebSocketImpl ?? NodeWebSocket,
    lastFeedRetryAt: () => null,
    store,
    caps,
    isExchangeOpen: o.isExchangeOpen ?? (() => true),
    ...spies,
    ...(o.config ? { config: o.config } : {}),
  }
  const realtime = createRealtime(deps)
  return { realtime, store, caps, ...spies }
}

export type App = Services & { dispose(): void; fetchCalls(): number }

export type AppOptions = {
  key?: string
  /** Null runs the profile in polling mode. */
  wsUrl?: string | null
  now?: () => number
}

/** The services container over the mock, unlocked: cold start, key in memory, feed started. */
export async function makeApp(mock: MockServerProcess, o: AppOptions = {}): Promise<App> {
  const caps = await probeCaps(mock)
  const wsUrl = o.wsUrl === undefined ? mock.wsUrl : o.wsUrl
  const profile: ServerProfile = {
    id: PID,
    restOrigin: mock.origin,
    wsUrl,
    feedMode: wsUrl ? 'live' : 'polling',
    httpWarningAcked: false,
    serverVersion: caps.version,
    broker: null,
    createdAt: Date.now(),
    lastFeedRetryAt: null,
  }
  const kv = memoryKV({
    'oa.profiles.v1': JSON.stringify({ activeId: PID, profiles: [profile] }),
    [`oa.${PID}.hasKey`]: '1',
    [`oa.${PID}.caps`]: JSON.stringify(caps),
  })
  const secureKV = memoryKV({ [`oa.${PID}.apikey`]: o.key ?? KEY })
  let fetches = 0
  const deps: AppDeps = {
    fetch: (input, init) => {
      fetches++
      return nodeFetch(input, init)
    },
    WebSocketImpl: NodeWebSocket,
    secureKV,
    kv,
    now: o.now ?? (() => Date.now()),
    uuid: () => '00000000-0000-4000-8000-000000000000',
    allowDevHosts: true,
    lock: {
      settings: () => ({ enabled: false, lockAfterMs: 300_000 }),
      authenticate: async () => true,
      available: async () => true,
      confirm: async () => 'ok',
    },
  }
  const s = createServices(profile, deps)
  await s.lifecycle.coldStart()
  await s.lock.unlock()
  return Object.assign(s, { dispose: () => disposeServices(s), fetchCalls: () => fetches })
}

export type DeviceAppOptions = {
  /** What the approval on the web grants; all three by default. */
  scopes?: DeviceScope[]
  /** Null skips the feed test: the profile runs in polling mode. */
  wsUrl?: null
}

/** What onboarding saw on the way. The codes are kept only so the suite can look for leaks. */
export type DeviceOnboarding = {
  server: Extract<ServerStepResult, { kind: 'ok' }>
  authorization: DeviceAuthorization
  poll: PollOutcome
  check: SignInCheck
  feed: FeedStepResult | null
}

export type DeviceApp = App & {
  kv: ReturnType<typeof memoryKV>
  secureKV: ReturnType<typeof memoryKV>
  kit: DeviceKit
  onboarding: DeviceOnboarding
  /** Every token the secure store was given during the run, and the device and user codes. */
  secrets(): string[]
}

const setTimer = (fn: () => void, ms: number) => {
  const h = setTimeout(fn, ms)
  return () => clearTimeout(h)
}

/**
 * Onboarding with device sign-in as the screens run it (device sign-in design 5, 18.1), over
 * Node's fetch and `ws`: the server step with discovery, a code, the approval on the "web"
 * (`deviceApprove`), the poll, the broker check, the feed test with the access token, the save
 * through the kit and boot. Then the services container on the saved profile, cold-started and
 * unlocked, as the app group mounts it. The mock polls every second for this.
 */
export async function makeDeviceApp(
  mock: MockServerProcess,
  o: DeviceAppOptions = {},
): Promise<DeviceApp> {
  const kv = memoryKV()
  const secureKV = memoryKV()
  const seen = new Set<string>()
  const store = secureKV.set
  secureKV.set = async (key, value) => {
    try {
      const v = JSON.parse(value) as Record<string, unknown>
      for (const t of [v.refresh, v.access]) if (typeof t === 'string') seen.add(t)
    } catch {}
    return store(key, value)
  }
  let fetches = 0
  const fetch: typeof globalThis.fetch = (input, init) => {
    fetches++
    return nodeFetch(input, init)
  }
  const now = () => Date.now()
  const kit = createDeviceKit({
    fetch,
    secureKV,
    kv,
    now,
    WebSocketImpl: NodeWebSocket,
    allowDevHosts: true,
    openBrowser: async () => {},
    openURL: async () => {},
    modelName: () => 'Pixel 8',
  })
  await mock.control({ deviceInterval: 1 })

  const server = await serverStep(mock.origin, { fetch, allowDevHosts: true, now, kit })
  if (server.kind !== 'ok' || server.device?.kind !== 'on') {
    throw new Error(
      `no device sign-in at the mock: ${server.kind} ${server.kind === 'ok' ? server.device?.kind : ''}`,
    )
  }
  const endpoints = server.device.endpoints
  const deviceName = kit.deviceName()
  const started = await kit.start(endpoints, { deviceName, scopes: endpoints.scopes })
  if (started.kind !== 'ok') throw new Error(`the code request gave ${started.kind}`)
  const authorization = started.authorization
  seen.add(authorization.deviceCode)
  seen.add(authorization.userCode)
  await mock.control({ deviceApprove: o.scopes ? { scopes: o.scopes } : true })
  const poll = await startDevicePoll({
    authorization,
    poll: (code) => kit.poll(endpoints, code),
    now,
    setTimer,
    signal: new AbortController().signal,
  }).done
  if (poll.kind !== 'approved') throw new Error(`the poll gave ${poll.kind}`)
  const tokens: TokenSet = poll.tokens
  seen.add(tokens.accessToken)
  seen.add(tokens.refreshToken)
  const check = await kit.check(server.url, tokens)
  if (check.kind !== 'ok') throw new Error('the sign-in check failed')
  const wsUrl = o.wsUrl === null ? null : (endpoints.websocket.url ?? mock.wsUrl)
  const feed = wsUrl ? await deviceFeedStep(wsUrl, tokens.accessToken, kit) : null
  const saved = await saveOnboarding(
    {
      url: server.url,
      caps: server.caps,
      broker: check.broker ?? (feed?.mode === 'live' ? feed.broker : null),
      wsUrl,
      feedMode: feed?.mode ?? 'polling',
      httpWarningAcked: true,
      signIn: { tokens, endpoints, deviceName },
    },
    { kv, secureKV, uuid: () => '00000000-0000-4000-8000-000000000000', now, kit },
  )
  await bootSession({ kv, secureKV })
  const profile = await createProfileRepo(kv).load()
  if (!profile || profile.id !== saved.id) throw new Error('the profile was not saved')

  const deps: AppDeps = {
    fetch,
    WebSocketImpl: NodeWebSocket,
    secureKV,
    kv,
    now,
    uuid: () => '00000000-0000-4000-8000-000000000000',
    allowDevHosts: true,
    lock: {
      settings: () => ({ enabled: false, lockAfterMs: 300_000 }),
      authenticate: async () => true,
      available: async () => true,
      confirm: async () => 'ok',
    },
  }
  const s = createServices(profile, deps)
  await s.lifecycle.coldStart()
  await s.lock.unlock()
  return Object.assign(s, {
    dispose: () => disposeServices(s),
    fetchCalls: () => fetches,
    kv,
    secureKV,
    kit,
    onboarding: { server, authorization, poll, check, feed },
    secrets: () => [...seen],
  })
}

export type ChartSyncApp = {
  s: Services
  files: MemoryFiles
  net: ReturnType<typeof nodeXhr>
  profile: ServerProfile
  /** Every token and code onboarding saw, for the leak scans. */
  secrets(): string[]
  userCode: string
  /** In the background for `ms` on the lock's clock, then back, and the open it makes done. */
  away(ms: number): Promise<void>
  /** The chart storage's keys, sorted. */
  keys(): Promise<string[]>
  dispose(): void
}

/**
 * A device signed in with a code (makeDeviceApp), then the services container with chart sync's
 * platform (in-memory files, XMLHttpRequest over Node's fetch, Android), cold-started and
 * unlocked as the app group mounts it, its first open done (chart sync design 13.2, 14.4).
 */
export async function makeChartSyncApp(
  mock: MockServerProcess,
  o: { scopes?: DeviceScope[] } = {},
): Promise<ChartSyncApp> {
  const onboarded = await makeDeviceApp(mock, {
    wsUrl: null,
    ...(o.scopes ? { scopes: o.scopes } : {}),
  })
  // Onboarding's own container has no chart sync platform: the app group's is built next.
  onboarded.dispose()
  const profile = await createProfileRepo(onboarded.kv).load()
  if (!profile) throw new Error('no profile')
  const files = testFiles()
  const net = nodeXhr()
  let mono = 0
  const deps: AppDeps = {
    fetch: nodeFetch,
    WebSocketImpl: NodeWebSocket,
    secureKV: onboarded.secureKV,
    kv: onboarded.kv,
    now: () => Date.now(),
    uuid: () => '00000000-0000-4000-8000-000000000000',
    allowDevHosts: true,
    lock: {
      settings: () => ({ enabled: false, lockAfterMs: 300_000 }),
      authenticate: async () => true,
      available: async () => true,
      confirm: async () => 'ok',
      monotonicNow: () => mono,
    },
    chartSync: { files, xhr: net.xhr, os: 'android' },
  }
  const s = createServices(profile, deps)
  await s.lifecycle.coldStart()
  await s.lock.unlock()
  await s.chartSync.idle()
  return {
    s,
    files,
    net,
    profile,
    secrets: onboarded.secrets,
    userCode: onboarded.onboarding.authorization.userCode,
    async away(ms: number) {
      await s.lifecycle.appState('background')
      mono += ms
      await s.lifecycle.appState('active')
      await s.chartSync.idle()
    },
    keys: async () => {
      const r = await readChartRecords(s.storage)
      return [...r.drawings, ...r.prefs].map((x) => x.k).sort()
    },
    dispose: () => disposeServices(s),
  }
}
