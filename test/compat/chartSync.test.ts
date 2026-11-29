// Chart sync against the mock (chart sync design 13.2): PROFILE 2.0.3.7 with `chartSync` on and
// the shared example stored, on ephemeral ports, over Node's fetch (the platform's XMLHttpRequest
// stand-in, which adds gzip and decompresses as OkHttp does). A device signs in with a code
// through the existing onboarding; then the services container, as the app group mounts it,
// fetches the web's setup with the device token and resets the chart storage to it.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { DeviceScope } from '~/core/auth/contract'
import { LONG_BACKGROUND_MS } from '~/core/chartsync/contract'
import { DRAWINGS_PREFIX, STATE_KEY, TIMEFRAMES_KEY } from '~/core/chartsync/project'
import { testFiles } from '~/core/chartsync/testFiles'
import { createProfileRepo } from '~/core/config/profile'
import { clearLogs, getLogLines } from '~/core/log/logger'
import { useConnection } from '~/core/services/connection'
import {
  type AppDeps,
  createServices,
  disposeServices,
  type Services,
  useSession,
} from '~/core/services/services'
import type { DomStorageMsg } from '~/dom/bridge/protocol'
import { readChartRecords } from '~/dom/gateway/chartStorage'
import fixture from '../fixtures/chartSync/state-reply.json'
import { makeDeviceApp, NodeWebSocket } from '../helpers/compatApp'
import { type MockServerProcess, nodeXhr, startMockServerProcess } from '../helpers/mockServer'

const nodeFetch = globalThis.fetch
const STATE = '/chart-sync/api/state'
const VWAP_SHA = fixture.data.modules.indicators[0]?.sha256 as string
const RSI_SHA = fixture.data.modules.openscript[0]?.sha256 as string
const MODULES = path.join(__dirname, '../fixtures/chartSync/modules')
const NO_CHARTS: DeviceScope[] = ['read:market', 'read:account', 'write:orders']
const PHONE_DRAWING = `${DRAWINGS_PREFIX}NSE:TCS`
const msg = (m: Record<string, unknown>) => ({ v: 1, kind: 'storage', ...m }) as DomStorageMsg

/** Remote MCP's routes and OAuth outside device sign-in (device sign-in design 11). */
const isMcp = (p: string) =>
  (p.startsWith('/oauth/') && !p.startsWith('/oauth/device/')) ||
  p === '/mcp' ||
  p.startsWith('/mcp/') ||
  p.startsWith('/.well-known/oauth-')

let mock: MockServerProcess
let running: Services | null = null

/**
 * A device signed in with a code (the existing onboarding fakes), then the services container
 * with chart sync's platform, cold-started and unlocked as the app group mounts it.
 */
async function chartApp(o: { scopes?: DeviceScope[] } = {}) {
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
  running = s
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
  }
}

beforeEach(async () => {
  mock = await startMockServerProcess({ PROFILE: '2.0.3.7' })
  await mock.control({ chartSync: true, chartSyncDoc: 'fixture' })
  clearLogs()
  useConnection.getState().reset()
  useSession.setState({ status: 'loading', profileId: null })
})

afterEach(async () => {
  try {
    const stats = await mock.stats()
    // Nothing of this reached Remote MCP.
    expect(stats.device.mcpHits).toEqual({})
    expect(Object.keys(stats.requests).filter(isMcp)).toEqual([])
  } finally {
    if (running) disposeServices(running)
    running = null
    await mock.stop()
  }
})

test('the first open fetches the web setup with the token and writes its projection', async () => {
  const app = await chartApp()
  expect(app.profile.auth?.scopes).toContain('read:charts')
  expect(app.profile.auth?.endpoints.chartSync).toEqual({
    version: 1,
    state: `${mock.origin}${STATE}`,
    modules: `${mock.origin}/chart-sync/api/modules/`,
    instrument: `${mock.origin}/chart-sync/api/instrument`,
  })
  expect(app.s.chartSync.getState()).toMatchObject({
    status: { kind: 'synced', asOf: null },
    epoch: 1,
  })
  expect(await app.keys()).toEqual(
    [
      STATE_KEY,
      TIMEFRAMES_KEY,
      `${DRAWINGS_PREFIX}NSE_INDEX:NIFTY`,
      `${DRAWINGS_PREFIX}NSE:INFY`,
      `${DRAWINGS_PREFIX}NSE:M%26M`,
    ].sort(),
  )
  const stats = (await mock.stats()).chartSync
  expect(stats).toMatchObject({
    stateReads: 1,
    notModified: 0,
    lastQuery: { v: '1', budget: '1200000' },
    lastIfNoneMatch: null,
    lastAuth: { state: 'bearer', modules: 'bearer' },
  })
  // the transport asked for gzip and the reply came compressed
  expect(stats?.gzipReplies).toBe(1)
  // the OpenScript module, fetched once by hash and kept as served; a device is sent no custom
  // JavaScript indicator (the server's device manifest), and this phone never asks for one
  expect(stats?.moduleReads).toEqual({ [RSI_SHA]: 1 })
  const cached = (sha: string) =>
    app.files.data.get(`cache/chart-sync/${app.profile.id}/modules/${sha}`)
  expect(cached(VWAP_SHA)).toBeUndefined()
  expect(cached(RSI_SHA)).toBe(readFileSync(path.join(MODULES, 'rsi_div.oscript'), 'utf8'))
  // the server's not_on_devices is read as 'other' (the sheet words the page's custom_js_off)
  expect(app.s.chartSync.getState().report.skippedModules).toEqual([
    { file: 'oi_feed.js', reason: 'contains_credential', credential: 'api_key' },
    { file: 'vwap_bands.js', reason: 'other' },
  ])
  // the page is told the setup: OpenScript verified, no custom JS on this phone yet
  const setup = await app.s.chartSync.prepareChart({ exchange: 'NSE', symbol: 'INFY' })
  expect(setup).toMatchObject({
    revision: 1,
    epoch: 1,
    customJs: false,
    modules: { indicators: [], openscript: [{ sha256: RSI_SHA }] },
  })
  expect(await app.s.chartSync.readModule('openscript', RSI_SHA)).toBe(cached(RSI_SHA))
  // instrument facts through the token
  expect(
    await app.s.chartSync.instrumentFacts(
      { symbol: 'INFY', exchange: 'NSE' },
      new AbortController().signal,
    ),
  ).toMatchObject({ status: 'success', symbol: 'INFY', contractFound: true })
})

test('a quick return sends one conditional read (a 304) and applies nothing', async () => {
  const app = await chartApp()
  await app.s.chartSync.storageHandler(1)(msg({ op: 'set', key: PHONE_DRAWING, value: '{}' }))
  await app.away(10_000)
  const stats = (await mock.stats()).chartSync
  expect(stats).toMatchObject({ stateReads: 2, notModified: 1 })
  expect(stats?.lastIfNoneMatch).toMatch(/^"cs1-[0-9a-f]{32}"$/)
  expect(stats?.moduleReads).toEqual({ [RSI_SHA]: 1 })
  expect(app.s.chartSync.getState().epoch).toBe(1)
  expect(await app.keys()).toContain(PHONE_DRAWING)
})

test('a new revision on a long return is applied, and the phone drawing goes', async () => {
  const app = await chartApp()
  await app.s.chartSync.storageHandler(1)(msg({ op: 'set', key: PHONE_DRAWING, value: '{}' }))
  await mock.control({ chartSyncDoc: 'fixture' })
  await app.away(LONG_BACKGROUND_MS)
  expect(app.s.chartSync.getState()).toMatchObject({
    status: { kind: 'synced', asOf: null },
    epoch: 2,
  })
  expect((await app.s.chartSync.prepareChart({ exchange: 'NSE', symbol: 'INFY' }))?.revision).toBe(
    2,
  )
  expect(await app.keys()).not.toContain(PHONE_DRAWING)
  // the old page's write-behind lands nowhere
  expect(
    (await app.s.chartSync.storageHandler(1)(msg({ op: 'set', key: PHONE_DRAWING, value: '{}' })))
      .status,
  ).toBe(403)
})

test('503 check_unavailable keeps the copy, and the open still resets to it', async () => {
  const app = await chartApp()
  await app.s.chartSync.storageHandler(1)(msg({ op: 'set', key: PHONE_DRAWING, value: '{}' }))
  await mock.control({
    failNext: {
      path: STATE,
      status: 503,
      body: {
        status: 'error',
        message:
          'Chart sync is paused: a saved key or token could not be read. Generate the API key again or log in to the broker again.',
        reason: 'check_unavailable',
      },
    },
  })
  await app.away(LONG_BACKGROUND_MS)
  const st = app.s.chartSync.getState()
  expect(st.status.kind).toBe('synced')
  expect(st.status.kind === 'synced' && st.status.asOf).toEqual(expect.any(Number))
  expect(st.epoch).toBe(2)
  expect(await app.keys()).not.toContain(PHONE_DRAWING)
  expect(await app.keys()).toContain(`${DRAWINGS_PREFIX}NSE_INDEX:NIFTY`)
})

test('a grant without Charts sends nothing to chart sync', async () => {
  const app = await chartApp({ scopes: NO_CHARTS })
  await app.away(LONG_BACKGROUND_MS)
  expect(app.net.made()).toBe(0)
  expect(app.s.chartSync.getState().status).toEqual({
    kind: 'no_scope',
    message:
      'This device was not allowed to read charts. Sign it out and sign it in again with Charts ticked.',
  })
  const stats = await mock.stats()
  expect(Object.keys(stats.requests).filter((p) => p.startsWith('/chart-sync/'))).toEqual([])
  expect(stats.chartSync?.stateReads).toBe(0)
})

test('no request carries an API key; no token in a log line, a stored file or the snapshot', async () => {
  const app = await chartApp()
  await app.away(LONG_BACKGROUND_MS)
  const stats = await mock.stats()
  const auths = Object.values(stats.chartSync?.lastAuth ?? {})
  expect(auths.length).toBeGreaterThan(0)
  expect(auths.every((a) => a === 'bearer')).toBe(true)
  for (const [p, n] of Object.entries(stats.requests)) {
    if (p.startsWith('/chart-sync/')) expect([p, n > 0]).toEqual([p, true])
  }
  const texts = {
    logs: getLogLines().join('\n'),
    files: [...app.files.data.values()].join('\n'),
    snapshot: JSON.stringify(stats),
  }
  for (const [where, text] of Object.entries(texts)) {
    // The snapshot lists a pending request's user code, by design (device sign-in design 16).
    const leaked = app
      .secrets()
      .filter((x) => !(where === 'snapshot' && x === app.userCode))
      .filter((x) => text.includes(x))
    expect({ where, leaked }).toEqual({ where, leaked: [] })
    expect(text).not.toMatch(/apikey=/i)
  }
})
