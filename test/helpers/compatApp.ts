// Builds the app's layers over the mock server with Node's fetch and `ws`, for the compat suite.
// Every app signs in as the phone does, with a code the mock approves (device-only design 8.2): no
// suite holds an API key, and every request and socket authenticates with the device's token.
import { WebSocket } from 'ws'
import {
  DEVICE_CLIENT_ID,
  DEVICE_PATHS,
  type DeviceAuthorization,
  type DeviceEndpoints,
  type DeviceKit,
  type DeviceScope,
  type SignInCheck,
  type TokenSet,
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
/** OpenAlgo 2.0.3.7, the release with device sign-in: every suite runs on it. */
export const PROFILE = '2.0.3.7'
/**
 * The mock's profiles without discovery, for the update screen's tests only (onboarding.test.ts):
 * the app sends each to "Update OpenAlgo to 2.0.3.7 or later" and runs no feature on them.
 */
export const FLOOR_PROFILES = ['1.0.0.41', '2.0.0.0', '2.0.1.6', '2.0.2.0', '2.0.3.5'] as const
/**
 * The OpenAlgo candidate (openalgo-chartsync feat/chart-sync at ce9097b40): it names 2.0.3.6 and
 * has device sign-in, so the app signs in there (owner 2026-11-29: discovery is the gate).
 */
export const CANDIDATE = '2.0.3.6'
/**
 * OpenAlgo Desktop 1.0.11 (owner 2026-11-30): app-info in web's shape naming 1.0.11, no product
 * field, no device sign-in discovery. The app sends it to /desktop-not-yet, never to /update.
 */
export const DESKTOP = 'desktop-1.0.11'
const PID = 'p0123456789ab'
const UUID = '00000000-0000-4000-8000-000000000000'
const FORM = { 'Content-Type': 'application/x-www-form-urlencoded' }

/**
 * `ws`'s WebSocket, typed as the client's constructor. A suite that renders a page runs in jsdom,
 * where `ws` resolves to its browser stub (no WebSocket): jsdom's own, built on `ws`, connects
 * there, so onboarding's feed test and the feed are real in every suite.
 */
export const NodeWebSocket = (WebSocket ?? globalThis.WebSocket) as unknown as WebSocketCtor

/** Polls `cond` every 25 ms until it holds; rejects after `ms`. */
export async function until(cond: () => boolean, ms: number, what: string): Promise<void> {
  const end = Date.now() + ms
  while (!cond()) {
    if (Date.now() > end) throw new Error(`${what}: not within ${ms} ms`)
    await new Promise((r) => setTimeout(r, 25))
  }
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/**
 * The device kit as the root layout builds it, over Node's `fetch` and `ws`; by default on its own
 * in-memory stores and the wall clock, for a server step that only reads discovery.
 */
export function compatKit(
  d: {
    fetch?: typeof globalThis.fetch
    kv?: ReturnType<typeof memoryKV>
    secureKV?: ReturnType<typeof memoryKV>
    now?: () => number
  } = {},
): DeviceKit {
  return createDeviceKit({
    fetch: d.fetch ?? nodeFetch,
    kv: d.kv ?? memoryKV(),
    secureKV: d.secureKV ?? memoryKV(),
    now: d.now ?? Date.now,
    WebSocketImpl: NodeWebSocket,
    allowDevHosts: true,
    openBrowser: async () => {},
    openURL: async () => {},
    modelName: () => 'Pixel 8',
  })
}

/** The caps a real server step on the mock gives (keyless; discovery read, nothing signed in). */
async function probeCaps(mock: MockServerProcess): Promise<Capabilities> {
  const kit = compatKit()
  const r = await serverStep(mock.origin, {
    fetch: nodeFetch,
    allowDevHosts: true,
    now: Date.now,
    kit,
  })
  if (r.kind !== 'ok') throw new Error(`serverStep gave ${r.kind}`)
  return r.caps
}

/** The requests that went to /api/v1 endpoints: not the public GETs (app-info, swagger.json). */
export const apiCalls = (requests: Record<string, number>): Record<string, number> =>
  Object.fromEntries(
    Object.entries(requests).filter(([k]) => !k.startsWith('/') && k !== 'swagger.json'),
  )

/** A device's tokens, in memory only. */
export type DeviceGrant = { accessToken: string; refreshToken: string; expiresInS: number }

/**
 * A device signed in through the mock's HTTP device flow, as any client does it (PRD "Device
 * flow"): a code, the approval on the "web" (`deviceApprove`, with `scopes` or the requested
 * ones), one poll. For a piece that takes a token without the kit, such as the live feed alone.
 */
export async function deviceGrant(
  mock: MockServerProcess,
  o: { scopes?: DeviceScope[] } = {},
): Promise<DeviceGrant> {
  const post = (path: string, fields: Record<string, string>) =>
    nodeFetch(`${mock.origin}${path}`, {
      method: 'POST',
      headers: FORM,
      body: new URLSearchParams({ client_id: DEVICE_CLIENT_ID, ...fields }).toString(),
    })
  const code = await post(DEVICE_PATHS.authorization, { device_name: 'Compat' })
  if (code.status !== 200) throw new Error(`the code request gave ${code.status}`)
  const { device_code } = (await code.json()) as { device_code: string }
  await mock.control({ deviceApprove: o.scopes ? { scopes: o.scopes } : true })
  const r = await post(DEVICE_PATHS.token, {
    grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
    device_code,
  })
  if (r.status !== 200) throw new Error(`the poll gave ${r.status}`)
  const t = (await r.json()) as { access_token: string; refresh_token: string; expires_in: number }
  return { accessToken: t.access_token, refreshToken: t.refresh_token, expiresInS: t.expires_in }
}

export type FeedOptions = {
  /** The token the socket authenticates with; a fresh grant's (deviceGrant) by default. */
  token?: string
  wsUrl?: string | null
  WebSocketImpl?: WebSocketCtor
  config?: Partial<RealtimeConfig>
  isExchangeOpen?: () => boolean
}

/** The live feed on its own, over a device token: a real tick store and capability store, spies. */
export async function makeFeed(mock: MockServerProcess, o: FeedOptions = {}) {
  const caps = createCapabilityStore(profileStorage(memoryKV(), PID))
  await caps.save(await probeCaps(mock))
  const store = createTickStore((flush) => void setTimeout(flush, 16))
  const grant = o.token ? null : await deviceGrant(mock)
  const token = o.token ?? (grant as DeviceGrant).accessToken
  // Re-authenticates at 80 % of the lifetime, as the session's schedule does; a suite's run is
  // far shorter.
  const reauthInMs = (grant?.expiresInS ?? 900) * 800
  const auth: NonNullable<RealtimeDeps['auth']> = {
    token: jest.fn(async () => ({ token, reauthInMs })),
    confirmRevocation: jest.fn(async () => 'ok' as const),
  }
  const spies = {
    onBrokerError: jest.fn(async () => 'unknown' as const),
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
    auth,
    WebSocketImpl: o.WebSocketImpl ?? NodeWebSocket,
    lastFeedRetryAt: () => null,
    store,
    caps,
    isExchangeOpen: o.isExchangeOpen ?? (() => true),
    ...spies,
    ...(o.config ? { config: o.config } : {}),
  }
  const realtime = createRealtime(deps)
  return { realtime, store, caps, auth, ...spies }
}

export type App = Services & { dispose(): void; fetchCalls(): number }

export type AppOptions = {
  /** What the approval on the web grants; the scopes the app requests by default. */
  scopes?: DeviceScope[]
  /** Null skips the feed test: the profile runs in polling mode. */
  wsUrl?: null
  /** The app's clock, onboarding's included, so the tokens' ages read true on it. */
  now?: () => number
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

/** A device signed in on the mock, before anything is saved: the onboarding steps up to the check. */
export type DeviceSignInRun = {
  kv: ReturnType<typeof memoryKV>
  secureKV: ReturnType<typeof memoryKV>
  kit: DeviceKit
  fetch: typeof globalThis.fetch
  now: () => number
  server: Extract<ServerStepResult, { kind: 'ok' }>
  endpoints: DeviceEndpoints
  deviceName: string
  authorization: DeviceAuthorization
  poll: PollOutcome
  tokens: TokenSet
  check: Extract<SignInCheck, { kind: 'ok' }>
  /** Every token the secure store was given, and the device and user codes. */
  seen: Set<string>
  fetchCalls(): number
}

const setTimer = (fn: () => void, ms: number) => {
  const h = setTimeout(fn, ms)
  return () => clearTimeout(h)
}

/**
 * Onboarding's device sign-in as the screens run it (device sign-in design 5, 18.1), over Node's
 * fetch: the server step with discovery, a code, the approval on the "web" (`deviceApprove`), the
 * poll (the mock polls every second for this) and the broker check with the new token.
 */
export async function signInDevice(
  mock: MockServerProcess,
  o: Pick<AppOptions, 'scopes' | 'now'> = {},
): Promise<DeviceSignInRun> {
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
  const now = o.now ?? (() => Date.now())
  const kit = compatKit({ fetch, kv, secureKV, now })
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
  return {
    kv,
    secureKV,
    kit,
    fetch,
    now,
    server,
    endpoints,
    deviceName,
    authorization,
    poll,
    tokens,
    check,
    seen,
    fetchCalls: () => fetches,
  }
}

/** The name the device suites (deviceSignIn, chartSync) know it by. */
export const makeDeviceApp = makeApp

/**
 * The services container over the mock, as a phone has it after onboarding (device sign-in
 * design 5.5): signed in with a code (signInDevice), the feed tested with the access token unless
 * `wsUrl` is null, the save through the kit and boot; then the container on the saved profile,
 * cold-started and unlocked as the app group mounts it.
 */
export async function makeApp(mock: MockServerProcess, o: AppOptions = {}): Promise<DeviceApp> {
  const run = await signInDevice(mock, o)
  const { kv, secureKV, kit, fetch, now, server, endpoints, deviceName, tokens, check, seen } = run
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
    { kv, secureKV, uuid: () => UUID, now, kit },
  )
  await bootSession({ kv, secureKV })
  const profile: ServerProfile | null = await createProfileRepo(kv).load()
  if (!profile || profile.id !== saved.id) throw new Error('the profile was not saved')

  const deps: AppDeps = {
    fetch,
    WebSocketImpl: NodeWebSocket,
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
    },
  }
  const s = createServices(profile, deps)
  await s.lifecycle.coldStart()
  await s.lock.unlock()
  return Object.assign(s, {
    dispose: () => disposeServices(s),
    fetchCalls: run.fetchCalls,
    kv,
    secureKV,
    kit,
    onboarding: { server, authorization: run.authorization, poll: run.poll, check, feed },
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
