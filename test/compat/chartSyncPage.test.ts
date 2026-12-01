/**
 * @jest-environment <rootDir>/test/helpers/jsdomNodeEnv.js
 */
// Chart sync end to end (chart sync design 14.4, the merge step's brief items 2 and 3): the merged
// app against the 2.0.3.7 mock with the shared example, on ephemeral ports. A device signs in with
// a code; the services container fetches the web's setup with its token and resets the chart
// storage; prepareChart answers the page's ChartSetupInit; the chart screen's own gateway
// (useChartGateway, rendered here with the providers the app layout gives it) answers the page;
// and the chart page itself (ChartDom, in jsdom as src/dom/chart/chart.test.ts runs it) restores
// the web's studies and drawings, compiles the OpenScript study through the generated runtime file
// and reports what it left out, which the sheet words. A phone drawing then goes at the next long
// open. Last, nothing it recorded holds a token.
//
// The mock sends a device what OpenAlgo 2.0.3.7 does (its device_manifest): no custom JavaScript
// indicator, vwap_bands.js skipped as not_on_devices. So 14.4's case with the switch forced on
// (vwap_bands loading in the fake worker) has nothing to load against a real server and is not run
// here: the switch stays off on both platforms for 0.2.0 (chart-sync-decisions 10), and the worker
// loader keeps its own page tests (src/dom/chart/customModules.test.ts, chart.test.ts).
import { QueryClientProvider } from '@tanstack/react-query'
import { hasDrawingTool } from 'openalgo-charts/draw'
import type { Widget } from 'openalgo-charts/widget'
import { act, createElement, type ReactElement, type ReactNode } from 'react'
import { ChartSyncContext, LONG_BACKGROUND_MS } from '~/core/chartsync/contract'
import { DRAWINGS_PREFIX, STATE_KEY } from '~/core/chartsync/project'
import { clearLogs, getLogLines } from '~/core/log/logger'
import { istDate } from '~/core/realtime/marketHours'
import { useConnection } from '~/core/services/connection'
import { ServicesProvider, useSession } from '~/core/services/services'
import { createOutbox, type Outbox } from '~/dom/bridge/outbox'
import {
  CHART_NATIVE_PATHS,
  CHART_TOPICS,
  type ChartInit,
  type ChartReady,
  type ChartSetupInit,
  type DomReply,
  type DomToNative,
  type Inst,
  type JSONValue,
  type NativeToDom,
} from '~/dom/bridge/protocol'
import { parseDomToNative } from '~/dom/bridge/schemas'
import ChartDom from '~/dom/chart/ChartDom'
import { stubCanvas } from '~/dom/chart/testCanvas'
import { serveRuntime, withSubtle } from '~/dom/chart/testSync'
import * as glue from '~/dom/chart/trading/glue'
import * as chartOptions from '~/dom/chart/widgetOptions'
import { readChartRecords } from '~/dom/gateway/chartStorage'
import { buildBackup } from '~/features/backup/format'
import { type ChartPageSync, useChartGateway } from '~/features/chart/hooks/useChartGateway'
import { droppedRows } from '~/features/chart/hooks/useChartSetupNote'
import { chartIntervals } from '~/market/chart/intervals'
import { chartIntervalsQuery, sessionCalendarsQuery } from '~/market/chart/queries'
import { DEFAULT_WATCHLISTS } from '~/market/watchlists/model'
import fixture from '../fixtures/chartSync/state-reply.json'
import { type ChartSyncApp, makeChartSyncApp } from '../helpers/compatApp'
import { type MockServerProcess, startMockServerProcess } from '../helpers/mockServer'

const RSI_SHA = fixture.data.modules.openscript[0]?.sha256 as string

const IST_MS = 19_800_000
const DAY_MS = 86_400_000
/** The page's first history window: 500 five-minute bars back from the widget's `now`. */
const WINDOW_MS = 500 * 300_000
/** The last NSE weekday session's close (15:30 IST) of a session that opened by `now`. */
function lastClose(now: number): number {
  for (let d = 0; d < 8; d++) {
    const ist = new Date(now + IST_MS - d * DAY_MS)
    if (ist.getUTCDay() === 0 || ist.getUTCDay() === 6) continue
    const midnight = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - IST_MS
    if (midnight + 555 * 60_000 <= now) return midnight + 930 * 60_000
  }
  throw new Error('no weekday in a week')
}
/**
 * The widget's clock for its first history window. The mock serves bars only inside sessions, and
 * the OpenScript study runs, and asks for its instrument facts, only over bars: when the window
 * before now holds no NSE session (a weekend, Monday before the open) it ends at the last close
 * instead. Only the page's window moves; the app, its tokens and the mock keep the real clock.
 */
const pageNow = () => {
  const now = Date.now()
  const close = lastClose(now)
  return close >= now - WINDOW_MS ? now : close
}
const INFY: Inst = { exchange: 'NSE', symbol: 'INFY' }
const INFY_DRAWINGS = `${DRAWINGS_PREFIX}NSE:INFY`
const ACCEPTED: DomReply = { status: 202, body: null }
const REFUSED: DomReply = { status: 400, body: { status: 'error', message: 'Refused by the app' } }

/** Remote MCP's routes and OAuth outside device sign-in (device sign-in design 11). */
const isMcp = (p: string) =>
  (p.startsWith('/oauth/') && !p.startsWith('/oauth/device/')) ||
  p === '/mcp' ||
  p.startsWith('/mcp/') ||
  p.startsWith('/.well-known/oauth-')

// The app has no @types/react-dom: the call this file makes, typed here.
const { createRoot } = require('react-dom/client') as {
  createRoot(container: Element): { render(node: ReactElement): void; unmount(): void }
}

type Win = typeof window & {
  ReactNativeWebView?: { postMessage: jest.Mock }
  _domRefProxy?: { deliver?: (batch: NativeToDom[]) => void }
  IS_REACT_ACT_ENVIRONMENT?: boolean
}
const win = window as Win

/** Everything that crossed the bridge, both ways, for the leak scan (brief item 3). */
const crossed: unknown[] = []
const cleanups: Array<() => void | Promise<void>> = []
let mock: MockServerProcess
let app: ChartSyncApp | null = null
let restoreCanvas: () => void
let restoreSubtle: () => void

beforeAll(() => {
  win.IS_REACT_ACT_ENVIRONMENT = true
  restoreCanvas = stubCanvas()
  restoreSubtle = withSubtle()
})
afterAll(() => {
  restoreCanvas()
  restoreSubtle()
})

beforeEach(async () => {
  mock = await startMockServerProcess({ PROFILE: '2.0.3.7' })
  await mock.control({ chartSync: true, chartSyncDoc: 'fixture' })
  clearLogs()
  crossed.length = 0
  useConnection.getState().reset()
  useSession.setState({ status: 'loading', profileId: null })
  // the page runs inside the WebView: expo's hook takes its native path and registers the handle
  win.ReactNativeWebView = { postMessage: jest.fn() }
  // an enforcing WebView refuses the CSP probe's image with a violation
  jest.spyOn(HTMLImageElement.prototype, 'src', 'set').mockImplementation(() => {
    queueMicrotask(() =>
      document.dispatchEvent(new Event('securitypolicyviolation', { bubbles: true })),
    )
  })
  localStorage.clear()
})

afterEach(async () => {
  try {
    for (const c of cleanups.splice(0).reverse()) await c()
    const stats = await mock.stats()
    // Nothing of this reached Remote MCP.
    expect(stats.device.mcpHits).toEqual({})
    expect(Object.keys(stats.requests).filter(isMcp)).toEqual([])
  } finally {
    jest.restoreAllMocks()
    delete win.ReactNativeWebView
    delete win._domRefProxy
    app?.dispose()
    app = null
    await mock.stop()
  }
})

async function waitFor(check: () => unknown, ms = 10_000, what = 'the page'): Promise<void> {
  const until = Date.now() + ms
  while (!check()) {
    if (Date.now() > until) throw new Error(`waitFor timed out: ${what}`)
    await act(() => new Promise((r) => setTimeout(r, 20)))
  }
}

/** A React root in this window, unmounted when the test ends. */
async function mount(node: ReactElement): Promise<() => Promise<void>> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => root.render(node))
  let gone = false
  const unmount = async () => {
    if (gone) return
    gone = true
    await act(async () => root.unmount())
    container.remove()
  }
  cleanups.push(unmount)
  return unmount
}

type Gateway = ReturnType<typeof useChartGateway>
/** ServicesProvider, its children given as createElement's third argument. */
const ServicesRoot = ServicesProvider as (p: {
  value: ChartSyncApp['s']
  children?: ReactNode
}) => ReactNode

/** The chart screen's gateway for one page, as the screen holds it: its outbox and sync part. */
function GatewayHost(p: {
  outbox: Outbox
  page: ChartPageSync
  events: Array<{ name: string }>
  onSetupWrite: () => void
  take: (g: Gateway) => void
}): ReactNode {
  const g = useChartGateway({
    outbox: p.outbox,
    page: p.page,
    polling: true,
    active: true,
    onIntent: () => {},
    onEvent: (e) => p.events.push(e),
    // as the screen's: a write is the trader's only once the page has said ready (ruling V-R10)
    pageReady: () => p.events.some((e) => e.name === 'ready'),
    onSetupWrite: p.onSetupWrite,
  })
  p.take(g)
  return null
}

/**
 * One chart page as the screen hosts it (ChartScreen, design 12.1): its sync part posted under the
 * epoch now, the gateway's handlers behind a bridge that parses each message as DomHost does, the
 * outbox attached at the page's `loaded`, then `prepareChart` and `chart.init` with the setup.
 */
async function openChart(a: ChartSyncApp, inst: Inst = INFY) {
  const s = a.s
  const page: ChartPageSync = {
    epoch: s.chartSync.getState().epoch,
    setup: null,
    customCode: false,
  }
  const outbox = createOutbox({ schedule: (fn) => setTimeout(fn, 0) })
  const events: Array<{ name: string; info?: unknown }> = []
  const sent: DomToNative[] = []
  let setupWrites = 0
  let gateway: Gateway | null = null
  // the providers the app layout gives the screen: its services, their query client, chart sync
  const host = createElement(GatewayHost, {
    outbox,
    page,
    events,
    onSetupWrite: () => {
      setupWrites++
    },
    take: (g) => {
      gateway = g
    },
  })
  const withSync = createElement(ChartSyncContext.Provider, { value: s.chartSync }, host)
  const withQueries = createElement(QueryClientProvider, { client: s.queryClient }, withSync)
  const unmountGateway = await mount(createElement(ServicesRoot, { value: s }, withQueries))
  const handlers = () => (gateway as Gateway | null)?.handlers
  const bridge = async (raw: JSONValue): Promise<JSONValue> => {
    crossed.push(raw)
    const parsed = parseDomToNative(raw)
    const h = handlers()
    if (!parsed.success || !h) return REFUSED as never
    const m = parsed.data
    sent.push(m)
    let reply: DomReply = ACCEPTED
    if (m.kind === 'request' && h.request) reply = await h.request(m, new AbortController().signal)
    else if (m.kind === 'storage' && h.storage) reply = await h.storage(m)
    else if (m.kind === 'socket') h.socket?.(m)
    else if (m.kind === 'intent') h.intent?.(m)
    else if (m.kind === 'event') {
      if (m.name === 'loaded') {
        outbox.attach((batch) => {
          const deliver = win._domRefProxy?.deliver
          if (typeof deliver !== 'function') return false
          const copy = JSON.parse(JSON.stringify(batch)) as NativeToDom[]
          crossed.push(copy)
          deliver(copy)
          return true
        })
      }
      h.event?.(m)
    }
    crossed.push(reply)
    return reply as never
  }
  // the screen holds chartMounted while its page is mounted
  const release = s.chartSync.chartMounted()
  const unmountPage = await mount(createElement(ChartDom, { scheme: 'dark', bridge }))
  await waitFor(() => events.some((e) => e.name === 'loaded'), 10_000, 'loaded')

  // the screen's sources: the interval list, the calendars, and the setup, always waited for
  const pid = s.profile.get().id
  const polling = true
  const intervals = chartIntervals(
    await s.queryClient.fetchQuery(chartIntervalsQuery(s.api, pid)),
    polling,
  )
  const calendars = await s.queryClient.fetchQuery(
    sessionCalendarsQuery(s.api, pid, istDate(Date.now())),
  )
  const setup = await s.chartSync.prepareChart({ ...inst })
  page.setup = setup
  if (setup && setup.modules.indicators.length > 0) page.customCode = true
  const init: ChartInit = {
    inst,
    intervals: [...intervals],
    calendars: { ...calendars.calendars },
    meta: null,
    ltp: null,
    polling,
    setup,
  }
  outbox.post({ kind: 'push', topic: CHART_TOPICS.init, payload: init as unknown as JSONValue })
  const ready = () =>
    events.find((e) => e.name === 'ready') as { name: 'ready'; info: ChartReady } | undefined
  await waitFor(ready, 20_000, 'ready')
  return {
    page,
    setup: setup as ChartSetupInit,
    sent,
    ready: () => (ready() as { info: ChartReady }).info,
    errors: () => events.filter((e) => e.name === 'error'),
    setupWrites: () => setupWrites,
    async close() {
      release()
      await unmountPage()
      await unmountGateway()
      outbox.detach()
    },
  }
}

/** Polls `read` (with the page's timers running) until it gives `want`; then checks it. */
async function eventually<T>(read: () => Promise<T>, want: T, ms = 10_000): Promise<void> {
  const end = Date.now() + ms
  let got = await read()
  while (JSON.stringify(got) !== JSON.stringify(want) && Date.now() < end) {
    await act(() => new Promise((r) => setTimeout(r, 50)))
    got = await read()
  }
  expect(got).toEqual(want)
}

const drawingIds = async (a: ChartSyncApp) => {
  const r = await readChartRecords(a.s.storage)
  const v = r.drawings.find((x) => x.k === INFY_DRAWINGS)?.v
  return v ? (JSON.parse(v) as { drawings: Array<{ id: string }> }).drawings.map((d) => d.id) : []
}

test("the web's setup on the chart page: rsi, the OpenScript study, the drawings; custom code left out and worded; a phone drawing gone at the next open", async () => {
  const built = jest.spyOn(glue, 'attachTrading')
  const options = chartOptions.widgetOptions
  jest
    .spyOn(chartOptions, 'widgetOptions')
    .mockImplementation((init, o) => ({ ...options(init, o), now: pageNow }))
  const asked = serveRuntime()
  app = await makeChartSyncApp(mock)
  const a = app
  // an open fetched the web's setup with the token and reset the chart storage to it
  expect(a.s.chartSync.getState()).toMatchObject({
    status: { kind: 'synced', asOf: null },
    epoch: 1,
  })
  expect(await a.keys()).toContain(STATE_KEY)

  const first = await openChart(a)
  // prepareChart's setup: the applied revision, OpenScript verified, no custom JavaScript
  expect(first.setup).toMatchObject({
    revision: 1,
    epoch: 1,
    customIds: fixture.data.custom_ids,
    modules: {
      indicators: [],
      openscript: [{ sha256: RSI_SHA, file: 'rsi_div.oscript', id: 'openscript:rsi_div' }],
    },
    customJs: false,
  })
  expect(first.page.customCode).toBe(false)
  const w = built.mock.calls[0]?.[0] as Widget
  // the tapped instrument at the web pane's interval, with the studies this phone runs
  expect([w.symbol(), w.exchange(), w.interval()]).toEqual(['INFY', 'NSE', '5m'])
  expect(w.chart.getState().indicators?.map((i) => i.indicatorId)).toEqual([
    'rsi',
    'openscript:rsi_div',
  ])
  // the OpenScript study compiled through the generated runtime file
  expect(asked.some((src) => src.endsWith('/chart-runtime/openscript-0.9.0.js'))).toBe(true)
  // NSE:INFY's drawings, each with a tool the widget draws
  await waitFor(() => w.draw.drawings().length > 0, 10_000, 'drawings')
  expect(w.draw.drawings().map((d) => [d.id, d.tool, hasDrawingTool(d.tool)])).toEqual([
    ['dshared', 'horizontal-line', true],
    ['dshared-p1', 'horizontal-line', true],
    ['d7', 'trend-line', true],
  ])
  // the setup pane's settings, once this epoch
  expect(w.chart.gridOptions().vertLines).toBe(false)
  // what the page left out: every study a custom module registered, custom JavaScript being off
  const ready = first.ready()
  expect(ready.customJs).toBe('off')
  expect(ready.dropped).toEqual([
    { id: 'ema', reason: 'custom_js_off', file: 'my_ema.js' },
    { id: 'vwap_bands', reason: 'custom_js_off', file: 'vwap_bands.js' },
    { id: 'oi_feed', reason: 'custom_js_off', file: 'oi_feed.js' },
  ])
  // the sheet: the server's reason for oi_feed; not_on_devices (read as other) keeps the page's
  const report = a.s.chartSync.getState().report
  expect(report.skippedModules).toEqual([
    { file: 'oi_feed.js', reason: 'contains_credential', credential: 'api_key' },
    { file: 'vwap_bands.js', reason: 'other' },
  ])
  expect(
    droppedRows(
      { dropped: ready.dropped ?? [], customIds: first.setup.customIds },
      report.skippedModules,
    ).map((r) => r.text),
  ).toEqual([
    'ema (not supported on this phone yet)',
    'vwap_bands (not supported on this phone yet)',
    'oi_feed (holds one of your saved keys or tokens, so OpenAlgo did not send it)',
  ])
  // what the page asked native for: the script by hash and the facts on screen, never a module
  const nativeAsks = first.sent.flatMap((m) =>
    m.kind === 'request' && m.path.startsWith('/native/') ? [m.path] : [],
  )
  expect(nativeAsks).toEqual([
    `${CHART_NATIVE_PATHS.script}${RSI_SHA}`,
    CHART_NATIVE_PATHS.instrument,
  ])
  const stats = (await mock.stats()).chartSync
  expect(stats?.moduleReads).toEqual({ [RSI_SHA]: 1 })
  expect(stats?.instrumentReads).toBe(1)
  expect(stats?.lastAuth).toEqual({ state: 'bearer', modules: 'bearer', instrument: 'bearer' })
  // the page wrote back the web's state, filtered: the studies it runs
  const studies = async () => {
    const v = (await readChartRecords(a.s.storage)).prefs.find((r) => r.k === STATE_KEY)?.v
    const st = JSON.parse(v ?? '{}') as { chart?: { indicators?: { indicatorId: string }[] } }
    return (st.chart?.indicators ?? []).map((i) => i.indicatorId)
  }
  await eventually(studies, ['rsi', 'openscript:rsi_div'])

  // what the page wrote while it built itself (the setup, its opening fold) is not a phone change
  expect(first.setupWrites()).toBe(0)
  // a phone drawing: through the page, the gateway and the epoch's storage
  const at = Math.floor(Date.now() / 300_000) * 300 - 600
  const line = w.draw.add({
    tool: 'horizontal-line',
    points: [{ time: at, price: 1510 }],
    style: { color: '#000000' },
    paneIndex: 0,
  })
  await eventually(async () => (await drawingIds(a)).includes(line.id), true)
  expect(first.setupWrites()).toBeGreaterThan(0)

  // the next long open puts the web's setup back, the chart on screen too: the epoch moves (the
  // screen then posts its page again), the drawing goes, and the old page's writes land nowhere
  await a.away(LONG_BACKGROUND_MS)
  expect(a.s.chartSync.getState()).toMatchObject({
    status: { kind: 'synced', asOf: null },
    epoch: 2,
  })
  expect(await drawingIds(a)).toEqual(['dshared', 'dshared-p1', 'd7'])
  const stale = await a.s.chartSync.storageHandler(first.page.epoch)({
    v: 1,
    kind: 'storage',
    op: 'set',
    key: INFY_DRAWINGS,
    value: '{"version":2,"drawings":[]}',
  })
  expect(stale.status).toBe(403)
  await first.close()

  // the page the screen posts again, under the new epoch: the web's drawings, not the phone's
  localStorage.clear()
  const second = await openChart(a)
  expect(second.page.epoch).toBe(2)
  expect(second.setup.epoch).toBe(2)
  const w2 = built.mock.calls.at(-1)?.[0] as Widget
  await waitFor(() => w2.draw.drawings().length > 0, 10_000, 'drawings again')
  expect(w2.draw.drawings().map((d) => d.id)).toEqual(['dshared', 'dshared-p1', 'd7'])
  expect(second.errors()).toEqual([])
  await second.close()

  // the secrets (brief item 3): no token, no refresh token's oadr_, no Authorization value in the
  // log, in anything that crossed the bridge, or in a backup built now
  const backup = buildBackup({
    watchlists: DEFAULT_WATCHLISTS,
    chart: await readChartRecords(a.s.storage),
    now: Date.now(),
    appVersion: 'test',
  })
  const texts = {
    logs: getLogLines().join('\n'),
    bridge: JSON.stringify(crossed),
    backup,
  }
  for (const [where, text] of Object.entries(texts)) {
    const leaked = a.secrets().filter((x) => text.includes(x))
    expect({ where, leaked }).toEqual({ where, leaked: [] })
    expect({ where, oadr: text.includes('oadr_') }).toEqual({ where, oadr: false })
    expect({ where, bearer: /Bearer\s/i.test(text) }).toEqual({ where, bearer: false })
    expect(text).not.toMatch(/apikey=/i)
  }
  const after = await mock.stats()
  const auths = Object.values(after.chartSync?.lastAuth ?? {})
  expect(auths.length).toBe(3)
  expect(auths.every((x) => x === 'bearer')).toBe(true)
})
