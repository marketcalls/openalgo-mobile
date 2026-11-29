// The chart sync controller (chart sync design 5, 6, 9, 10): when it syncs, what each answer
// leaves, the check before the reset, the reset behind the epoch, and what the page is told.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { DeviceAvailability, DeviceScope } from '~/core/auth/contract'
import type { ServerProfile } from '~/core/config/profile'
import { profileStorage } from '~/core/config/storage'
import type { XhrLike } from '~/core/http/conditional'
import { ApiError } from '~/core/http/errors'
import { clearLogs, getLogLines } from '~/core/log/logger'
import type { DomStorageMsg } from '~/dom/bridge/protocol'
import { readChartRecords } from '~/dom/gateway/chartStorage'
import { WIDGET_KEYS } from '../../../test/fixtures/chartKeys'
import fixture from '../../../test/fixtures/chartSync/state-reply.json'
import { memoryKV } from '../../../test/helpers/memoryKV'
import { FETCH_IDLE_MS, LONG_BACKGROUND_MS, OFFER_SNOOZE_MS, OPEN_WAIT_MS } from './contract'
import { createChartSyncController, NO_SCOPE_MESSAGE } from './controller'
import { DRAWINGS_PREFIX } from './project'
import { testFiles } from './testFiles'

const ORIGIN = 'https://algo.example.com'
const PID = 'p0123456789ab'
const T0 = Date.UTC(2026, 10, 29, 4, 0)
const S = 1000
const CS = {
  version: 1,
  state: `${ORIGIN}/chart-sync/api/state`,
  modules: `${ORIGIN}/chart-sync/api/modules/`,
  instrument: `${ORIGIN}/chart-sync/api/instrument`,
}
const ALL: DeviceScope[] = ['read:market', 'read:account', 'write:orders', 'read:charts']
const FIXTURES = path.join(__dirname, '../../../test/fixtures/chartSync/modules')
const VWAP = readFileSync(path.join(FIXTURES, 'vwap_bands.js'), 'utf8')
const RSI = readFileSync(path.join(FIXTURES, 'rsi_div.oscript'), 'utf8')
const VWAP_SHA = fixture.data.modules.indicators[0]?.sha256 as string
const RSI_SHA = fixture.data.modules.openscript[0]?.sha256 as string
const NIFTY = `${DRAWINGS_PREFIX}NSE_INDEX:NIFTY`
const PHONE_DRAWING = `${DRAWINGS_PREFIX}NSE:TCS`
/**
 * What a page is told while a status keeps the applied setup in the storage as it is (no_scope,
 * update_app, off on a device): the applied custom ids, so it still leaves out each study this
 * phone cannot run, and no module, no settings, no custom JavaScript.
 */
const HELD = {
  revision: 42,
  epoch: 1,
  settings: null,
  customIds: fixture.data.custom_ids,
  modules: { indicators: [], openscript: [] },
  customJs: false,
}
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T
/**
 * The fixture's manifest as OpenAlgo 2.0.3.7 sends it to a device (chart_sync_service
 * `device_manifest`): no custom JavaScript indicator, each moved to `skipped` as not_on_devices,
 * sorted by file.
 */
const DEVICE_MODULES = {
  indicators: [],
  openscript: clone(fixture.data.modules.openscript),
  skipped: [
    { file: 'oi_feed.js', reason: 'contains_credential', credential: 'api_key' },
    { file: 'vwap_bands.js', reason: 'not_on_devices' },
  ],
}
const msg = (m: Record<string, unknown>) => ({ v: 1, kind: 'storage', ...m }) as DomStorageMsg

type Reply = { status: number; body?: string; headers?: Record<string, string> } | 'hang' | 'error'

/** A page as nginx or a proxy writes one (dev/mock-server/rest.mjs RATE_LIMITED.nginx). */
const htmlPage = (status: number, title: string): Reply => ({
  status,
  body: `<html>\r\n<head><title>${title}</title></head>\r\n<body>\r\n<center><h1>${title}</h1></center>\r\n<hr><center>nginx</center>\r\n</body>\r\n</html>\r\n`,
  headers: { 'content-type': 'text/html' },
})

class Xhr implements XhrLike {
  readyState = 0
  status = 0
  responseText = ''
  responseType: '' | 'text' = ''
  withCredentials = true
  timeout = 0
  url = ''
  headers: Record<string, string> = {}
  aborted = false
  private res: Record<string, string> = {}
  onreadystatechange: (() => void) | null = null
  onprogress: ((e: { loaded?: number }) => void) | null = null
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  ontimeout: (() => void) | null = null
  onabort: (() => void) | null = null
  constructor(private server: FakeServer) {}
  open(_m: string, url: string) {
    this.url = url
  }
  setRequestHeader(k: string, v: string) {
    this.headers[k] = v
  }
  getResponseHeader(k: string) {
    return this.res[k.toLowerCase()] ?? null
  }
  send() {
    this.server.take(this)
  }
  abort() {
    this.aborted = true
    this.onabort?.()
  }
  answer(r: Exclude<Reply, 'hang' | 'error'>) {
    if (this.aborted) return
    this.status = r.status
    this.res = Object.fromEntries(
      Object.entries({ 'content-type': 'application/json', ...r.headers }).map(([k, v]) => [
        k.toLowerCase(),
        v,
      ]),
    )
    this.readyState = 2
    this.onreadystatechange?.()
    this.responseText = r.body ?? ''
    this.onprogress?.({ loaded: this.responseText.length })
    this.readyState = 4
    this.onload?.()
  }
}

/** OpenAlgo's chart sync routes as the server PRD writes them, in memory. */
class FakeServer {
  doc: Record<string, unknown> = clone(fixture.data)
  etag = '"cs1-00000000000000000000000000000001"'
  modules: Record<string, string> = { [VWAP_SHA]: VWAP, [RSI_SHA]: RSI }
  /** Replies for the next state reads, in order; then the default. */
  next: Reply[] = []
  requests: { url: string; headers: Record<string, string> }[] = []
  pending: Xhr[] = []
  private n = 1
  get stateReads() {
    return this.requests.filter((r) => r.url.startsWith(CS.state)).length
  }
  /** A save on the web: a new revision and a new ETag. */
  save(patch: (doc: typeof fixture.data) => void = () => {}) {
    const d = this.doc as typeof fixture.data
    patch(d)
    d.revision += 1
    this.n++
    this.etag = `"cs1-${String(this.n).padStart(32, '0')}"`
  }
  take(x: Xhr) {
    this.requests.push({ url: x.url, headers: { ...x.headers } })
    const reply = this.route(x)
    if (reply === 'hang') {
      this.pending.push(x)
      return
    }
    void Promise.resolve().then(() => (reply === 'error' ? x.onerror?.() : x.answer(reply)))
  }
  private route(x: Xhr): Reply {
    if (x.url.startsWith(`${CS.state}?`)) {
      const forced = this.next.shift()
      if (forced) return forced
      if (x.headers['If-None-Match'] === this.etag) {
        return { status: 304, headers: { etag: this.etag } }
      }
      return {
        status: 200,
        body: JSON.stringify({ status: 'success', data: this.doc }),
        headers: { etag: this.etag },
      }
    }
    if (x.url.startsWith(CS.modules)) {
      const text = this.modules[x.url.slice(CS.modules.length)]
      return text === undefined
        ? { status: 404, body: JSON.stringify({ status: 'error', message: 'changed' }) }
        : { status: 200, body: text, headers: { 'content-type': 'text/plain' } }
    }
    if (x.url.startsWith(`${CS.instrument}?`)) {
      return {
        status: 200,
        body: JSON.stringify({ status: 'success', symbol: 'INFY', contractFound: true }),
      }
    }
    return { status: 404, body: '<html></html>', headers: { 'content-type': 'text/html' } }
  }
}

type SetupOptions = {
  device?: boolean
  scopes?: DeviceScope[]
  chartSync?: typeof CS | null
  canSend?: boolean
  availability?: DeviceAvailability | null
  kv?: ReturnType<typeof memoryKV>
  files?: ReturnType<typeof testFiles>
  server?: FakeServer
  os?: string
  /** The wall clock at the start. */
  at?: number
}

const made: { dispose(): void }[] = []

function setup(o: SetupOptions = {}) {
  const kv = o.kv ?? memoryKV()
  const storage = profileStorage(kv, PID)
  const files = o.files ?? testFiles()
  const server = o.server ?? new FakeServer()
  const xhrs: Xhr[] = []
  let canSend = o.canSend ?? true
  let now = o.at ?? T0
  let mono = 0
  const device = o.device ?? true
  const profile: ServerProfile = {
    id: PID,
    restOrigin: ORIGIN,
    wsUrl: null,
    feedMode: 'polling',
    httpWarningAcked: true,
    serverVersion: '2.0.3.7',
    broker: 'zerodha',
    createdAt: T0,
    lastFeedRetryAt: null,
    ...(device
      ? {
          auth: {
            method: 'device' as const,
            deviceName: 'Pixel 8',
            deviceId: 'grant-1',
            scopes: o.scopes ?? ALL,
            endpoints: {
              origin: ORIGIN,
              authorization: `${ORIGIN}/oauth/device/code`,
              token: `${ORIGIN}/oauth/device/token`,
              revocation: `${ORIGIN}/oauth/device/revoke`,
              verification: `${ORIGIN}/device`,
              scopes: o.scopes ?? ALL,
              websocket: { url: null, reachableFromNetwork: true },
              ...(o.chartSync === undefined ? { chartSync: CS } : { chartSync: o.chartSync }),
            },
            signedInAt: T0,
          },
        }
      : {}),
  }
  const bearer = {
    token: jest.fn(async () => 'tok-1'),
    rejected: jest.fn(async () => 'tok-2'),
    accepted: jest.fn(),
  }
  const onBan = jest.fn()
  const c = createChartSyncController({
    profile: () => profile,
    availability: () => o.availability ?? null,
    storage,
    platform: {
      files,
      xhr: () => {
        const x = new Xhr(server)
        xhrs.push(x)
        return x
      },
      os: o.os ?? 'android',
    },
    bearer: device ? bearer : null,
    canSend: () => canSend,
    onBan,
    now: () => now,
    monotonicNow: () => mono,
  })
  made.push(c)
  const records = () => readChartRecords(storage)
  const keys = async () => {
    const r = await records()
    return [...r.drawings, ...r.prefs].map((x) => x.k).sort()
  }
  return {
    c,
    kv,
    storage,
    files,
    server,
    xhrs,
    bearer,
    onBan,
    records,
    keys,
    setCanSend(v: boolean) {
      canSend = v
      c.poke()
    },
    /** In the background for `ms` on the monotonic clock and `wall` on the wall clock, then back. */
    async away(ms: number, wall = ms) {
      c.appState('background')
      mono += ms
      now += wall
      c.appState('active')
      await c.idle()
    },
    tick(ms: number) {
      now += ms
    },
    /** A phone-side change through a page posted at `epoch`. */
    draw(epoch: number, key = PHONE_DRAWING) {
      return c.storageHandler(epoch)(msg({ op: 'set', key, value: '{"version":2,"drawings":[1]}' }))
    },
  }
}

async function cold(s: ReturnType<typeof setup>) {
  s.c.open('cold')
  await s.c.idle()
}

beforeEach(() => {
  jest.useFakeTimers({ now: T0 })
  clearLogs()
})
afterEach(() => {
  for (const c of made.splice(0)) c.dispose()
  jest.useRealTimers()
})

describe('when it syncs (design 5)', () => {
  test('a cold start fetches with the device token and applies: the web setup, epoch 1', async () => {
    const s = setup()
    await cold(s)
    expect(s.server.stateReads).toBe(1)
    const first = s.server.requests[0]
    expect(first?.url).toBe(`${CS.state}?v=1&budget=1200000`)
    expect(first?.headers.Authorization).toBe('Bearer tok-1')
    expect(first?.headers['If-None-Match']).toBeUndefined()
    expect(s.c.getState()).toEqual({
      status: { kind: 'synced', asOf: null },
      report: {
        drawingsLeftOnWeb: 0,
        skippedModules: [
          { file: 'oi_feed.js', reason: 'contains_credential', credential: 'api_key' },
        ],
      },
      epoch: 1,
    })
    expect(await s.keys()).toEqual(
      [
        WIDGET_KEYS.state,
        WIDGET_KEYS.timeframes,
        NIFTY,
        `${DRAWINGS_PREFIX}NSE:INFY`,
        `${DRAWINGS_PREFIX}NSE:M%26M`,
      ].sort(),
    )
    // the OpenScript module, fetched once by hash and kept under the cache root; custom JavaScript
    // is off on this phone, so an indicator a server lists is never fetched nor kept
    expect(s.server.requests.filter((r) => r.url.startsWith(CS.modules)).map((r) => r.url)).toEqual(
      [CS.modules + RSI_SHA],
    )
    expect(s.files.data.get(`cache/chart-sync/${PID}/modules/${RSI_SHA}`)).toBe(RSI)
    expect(s.files.data.has(`cache/chart-sync/${PID}/modules/${VWAP_SHA}`)).toBe(false)
  })

  test('the manifest OpenAlgo 2.0.3.7 sends a device: no indicator, vwap_bands skipped, chart sync on', async () => {
    const s = setup()
    s.server.doc.modules = DEVICE_MODULES
    // an indicator kept by an older build is deleted with the rest the manifest does not list
    s.files.data.set(`cache/chart-sync/${PID}/modules/${VWAP_SHA}`, VWAP)
    await cold(s)
    expect(s.server.requests.filter((r) => r.url.startsWith(CS.modules)).map((r) => r.url)).toEqual(
      [CS.modules + RSI_SHA],
    )
    expect(s.files.data.has(`cache/chart-sync/${PID}/modules/${VWAP_SHA}`)).toBe(false)
    // not_on_devices is a reason this build reads as 'other': the sheet then words the page's own
    // reason, custom_js_off, "not supported on this phone yet"
    expect(s.c.getState()).toMatchObject({
      status: { kind: 'synced', asOf: null },
      epoch: 1,
      report: {
        skippedModules: [
          { file: 'oi_feed.js', reason: 'contains_credential', credential: 'api_key' },
          { file: 'vwap_bands.js', reason: 'other' },
        ],
      },
    })
    expect((await s.c.prepareChart({ exchange: 'NSE', symbol: 'INFY' }))?.modules).toEqual({
      indicators: [],
      openscript: [{ sha256: RSI_SHA, file: 'rsi_div.oscript', id: 'openscript:rsi_div' }],
    })
    expect(await s.c.readModule('indicator', VWAP_SHA)).toBeNull()
  })

  test('back after 119 s: one conditional read (a 304), nothing applied; after 120 s: applied', async () => {
    const s = setup()
    await cold(s)
    expect((await s.draw(1)).status).toBe(204)
    await s.away(LONG_BACKGROUND_MS - S)
    expect(s.server.stateReads).toBe(2)
    expect(s.server.requests.at(-1)?.headers['If-None-Match']).toBe(s.server.etag)
    expect(s.c.getState().epoch).toBe(1)
    expect(await s.keys()).toContain(PHONE_DRAWING)
    await s.away(LONG_BACKGROUND_MS)
    expect(s.server.stateReads).toBe(3)
    expect(s.c.getState()).toMatchObject({ epoch: 2, status: { kind: 'synced', asOf: null } })
    // the phone's temporary drawing is gone: the next open put the web's setup back
    expect(await s.keys()).not.toContain(PHONE_DRAWING)
  })

  test('inactive is not a background', async () => {
    const s = setup()
    await cold(s)
    s.c.appState('inactive')
    s.c.appState('active')
    await s.c.idle()
    expect(s.server.stateReads).toBe(1)
  })

  test.each([
    // the monotonic clock may stand still while the phone sleeps (lock.ts)
    ['the phone slept: 10 min on the wall clock, none on the monotonic one', 0, 10 * 60 * S],
    ['120 s monotonic, the wall clock set back an hour', LONG_BACKGROUND_MS, -3600 * S],
    // a clock change costs at worst one extra reset, as it costs the lock one extra prompt
    ['10 s away, the wall clock set back an hour', 10 * S, -3600 * S],
    ['10 s away, the wall clock set a day ahead', 10 * S, 86_400 * S],
  ])('%s: a long open, the phone changes go', async (_name, mono, wall) => {
    const s = setup()
    await cold(s)
    await s.draw(1)
    await s.away(mono, wall)
    expect(s.server.stateReads).toBe(2)
    expect(s.c.getState()).toMatchObject({ epoch: 2, status: { kind: 'synced', asOf: null } })
    expect(await s.keys()).not.toContain(PHONE_DRAWING)
  })

  test('a new revision found 60 s later with a chart on screen: stored, not applied, changed', async () => {
    const s = setup()
    await cold(s)
    const release = s.c.chartMounted()
    s.server.save()
    await s.away(60 * S)
    expect(s.c.getState()).toMatchObject({ epoch: 1, status: { kind: 'changed' } })
    expect(
      JSON.parse(s.files.data.get(`document/chart-sync/${PID}/state.json`) ?? '{}'),
    ).toMatchObject({ revision: 43 })
    // another chart opened over it: still not applied
    const second = s.c.chartMounted()
    expect((await s.c.prepareChart({ exchange: 'NSE', symbol: 'INFY' }))?.revision).toBe(42)
    second()
    release()
    // the next chart opened with nothing else on screen applies it
    const third = s.c.chartMounted()
    const setupInit = await s.c.prepareChart({ exchange: 'NSE', symbol: 'INFY' })
    third()
    expect(setupInit).toMatchObject({ revision: 43, epoch: 2 })
    expect(s.c.getState().status).toEqual({ kind: 'synced', asOf: null })
  })

  test('a quick return never resets, even with no chart on screen', async () => {
    const s = setup()
    await cold(s)
    await s.draw(1)
    s.server.save()
    await s.away(10 * S)
    expect(s.c.getState()).toMatchObject({ epoch: 1, status: { kind: 'changed' } })
    expect(await s.keys()).toContain(PHONE_DRAWING)
    // the next long open applies it
    await s.away(LONG_BACKGROUND_MS)
    expect(s.c.getState()).toMatchObject({ epoch: 2, status: { kind: 'synced' } })
  })

  test('a long return with a chart on screen applies: the epoch moves and the screen posts its page again', async () => {
    const s = setup()
    await cold(s)
    const release = s.c.chartMounted()
    await s.draw(1)
    await s.away(LONG_BACKGROUND_MS)
    // every open puts the web's setup back (owner decisions 4 and 8): the chart on screen too, as
    // its page is keyed by the epoch (design 5.4)
    expect(s.c.getState()).toMatchObject({ epoch: 2, status: { kind: 'synced', asOf: null } })
    expect(await s.keys()).not.toContain(PHONE_DRAWING)
    expect((await s.draw(1)).status).toBe(403)
    expect((await s.c.prepareChart({ exchange: 'NSE', symbol: 'INFY' }))?.epoch).toBe(2)
    release()
  })

  test('a late answer after a long apply, a chart on screen: stored and changed, no second bump', async () => {
    const s = setup()
    await cold(s)
    const release = s.c.chartMounted()
    s.server.save()
    s.server.next.push('hang')
    s.c.open('long')
    await jest.advanceTimersByTimeAsync(OPEN_WAIT_MS)
    expect(s.c.getState().epoch).toBe(2)
    s.server.pending[0]?.answer({
      status: 200,
      body: JSON.stringify({ status: 'success', data: s.server.doc }),
      headers: { etag: s.server.etag },
    })
    await s.c.idle()
    expect(s.c.getState()).toMatchObject({ epoch: 2, status: { kind: 'changed' } })
    release()
    const fresh = s.c.chartMounted()
    expect(await s.c.prepareChart({ exchange: 'NSE', symbol: 'INFY' })).toMatchObject({
      revision: 43,
      epoch: 3,
    })
    fresh()
  })

  test('one sync at a time: an open during a sync joins it', async () => {
    const s = setup()
    s.server.next.push('hang')
    s.c.open('cold')
    s.c.open('cold')
    await jest.advanceTimersByTimeAsync(10)
    s.c.appState('background')
    s.c.appState('active')
    await jest.advanceTimersByTimeAsync(10)
    expect(s.server.stateReads).toBe(1)
    await jest.advanceTimersByTimeAsync(FETCH_IDLE_MS)
    await s.c.idle()
    expect(s.server.stateReads).toBe(1)
  })

  test('the apply waits for the unlock, and nothing goes out while not talking', async () => {
    const s = setup({ canSend: false })
    s.c.open('cold')
    await jest.advanceTimersByTimeAsync(OPEN_WAIT_MS * 2)
    expect(s.xhrs).toHaveLength(0)
    expect(s.c.getState()).toMatchObject({ epoch: 0, status: { kind: 'waiting' } })
    s.c.poke()
    await jest.advanceTimersByTimeAsync(10)
    expect(s.xhrs).toHaveLength(0)
    s.setCanSend(true)
    await s.c.idle()
    expect(s.server.stateReads).toBe(1)
    expect(s.c.getState().epoch).toBe(1)
  })

  test('the sign-in import: a fresh group on a phone with chart records keeps them in before-sync.json', async () => {
    const kv = memoryKV()
    const pre = setup({ kv, chartSync: null })
    // a 0.1.x phone's own chart
    await pre.c.storageHandler(0)(msg({ op: 'set', key: PHONE_DRAWING, value: 'mine' }))
    await pre.c.storageHandler(0)(msg({ op: 'set', key: WIDGET_KEYS.state, value: 'own state' }))
    const s = setup({ kv, files: pre.files })
    await cold(s)
    expect(await s.c.beforeSync()).toEqual({
      drawings: [{ k: PHONE_DRAWING, v: 'mine' }],
      prefs: [{ k: WIDGET_KEYS.state, v: 'own state' }],
    })
    // once: the next apply does not take another
    await s.draw(1)
    await s.away(LONG_BACKGROUND_MS)
    expect((await s.c.beforeSync())?.drawings).toEqual([{ k: PHONE_DRAWING, v: 'mine' }])
  })

  test("a sign-out that keeps content keeps before-sync.json: the next sign-in never files the web's setup as it", async () => {
    const kv = memoryKV()
    const pre = setup({ kv, chartSync: null })
    await pre.c.storageHandler(0)(msg({ op: 'set', key: PHONE_DRAWING, value: 'mine' }))
    const first = setup({ kv, files: pre.files })
    await cold(first)
    // sign-out with "keep my content": the chart's records (now the web's projection) stay
    await first.c.forget({ keepBeforeSync: true })
    expect(await first.keys()).toContain(NIFTY)
    const again = setup({ kv, files: pre.files })
    await cold(again)
    expect(await again.c.beforeSync()).toEqual({
      drawings: [{ k: PHONE_DRAWING, v: 'mine' }],
      prefs: [],
    })
    // a sign-out that deletes the content deletes it too
    await again.c.forget()
    expect([...pre.files.data.keys()]).toEqual([])
  })
})

describe('profiles and servers chart sync does not apply to', () => {
  test('an API key profile sends nothing, keeps no file, stays at epoch 0', async () => {
    const on: DeviceAvailability = {
      kind: 'on',
      endpoints: {
        origin: ORIGIN,
        authorization: '',
        token: '',
        revocation: '',
        verification: '',
        scopes: ALL,
        websocket: { url: null, reachableFromNetwork: true },
        chartSync: CS,
      },
    }
    const s = setup({ device: false, availability: on })
    await cold(s)
    await s.away(LONG_BACKGROUND_MS)
    expect(s.xhrs).toHaveLength(0)
    expect([...s.files.data.keys()]).toEqual([])
    expect(s.c.getState()).toEqual({
      status: { kind: 'offer' },
      report: { drawingsLeftOnWeb: 0, skippedModules: [] },
      epoch: 0,
    })
    expect(await s.c.prepareChart({ exchange: 'NSE', symbol: 'INFY' })).toBeNull()
    await expect(
      s.c.instrumentFacts({ symbol: 'INFY', exchange: 'NSE' }, new AbortController().signal),
    ).rejects.toMatchObject({ kind: 'Unsupported' })
    // its storage is today's, whatever epoch the page names
    expect((await s.draw(7)).status).toBe(204)
    await s.c.dismissOffer()
    expect(s.c.getState().status).toEqual({ kind: 'off' })
    const soon = setup({
      device: false,
      availability: on,
      kv: s.kv,
      at: T0 + LONG_BACKGROUND_MS + OFFER_SNOOZE_MS - 1,
    })
    await soon.c.idle()
    expect(soon.c.getState().status).toEqual({ kind: 'off' })
    const again = setup({
      device: false,
      availability: on,
      kv: s.kv,
      at: T0 + LONG_BACKGROUND_MS + OFFER_SNOOZE_MS,
    })
    await again.c.idle()
    expect(again.c.getState().status).toEqual({ kind: 'offer' })
    // a server that does not offer it: off
    const plain = setup({ device: false, availability: { kind: 'absent' } })
    await plain.c.idle()
    expect(plain.c.getState().status).toEqual({ kind: 'off' })
  })

  test('an older server (no chart_sync) sends nothing and is off', async () => {
    const s = setup({ chartSync: null })
    await cold(s)
    await s.away(LONG_BACKGROUND_MS)
    expect(s.xhrs).toHaveLength(0)
    expect(s.c.getState()).toMatchObject({ status: { kind: 'off' }, epoch: 0 })
    expect(await s.c.prepareChart({ exchange: 'NSE', symbol: 'INFY' })).toBeNull()
  })

  test('endpoints that no longer name this origin (a server move) are off', async () => {
    const s = setup({
      chartSync: { ...CS, state: 'https://old.example.com/chart-sync/api/state' },
    })
    await cold(s)
    expect(s.xhrs).toHaveLength(0)
    expect(s.c.getState().status).toEqual({ kind: 'off' })
  })

  test('a grant without read:charts sends nothing and says so', async () => {
    const s = setup({ scopes: ['read:market', 'read:account'] })
    await cold(s)
    expect(s.xhrs).toHaveLength(0)
    expect(s.c.getState().status).toEqual({ kind: 'no_scope', message: NO_SCOPE_MESSAGE })
    expect(await s.c.prepareChart({ exchange: 'NSE', symbol: 'INFY' })).toBeNull()
  })
})

describe('the answers (design 6)', () => {
  test('200 stores the copy and its ETag; the next read sends If-None-Match; 304 keeps it', async () => {
    const s = setup()
    await cold(s)
    const stored = s.files.data.get(`document/chart-sync/${PID}/state.json`)
    expect(JSON.parse(stored ?? '{}')).toEqual(fixture.data)
    const rec = JSON.parse(s.kv.data.get(`oa.${PID}.chartSync`) ?? '{}')
    expect(rec).toMatchObject({
      etag: s.server.etag,
      storeId: '7f3a9c01b2d4e6f8',
      revision: 42,
      fetchedAt: T0,
      epoch: 1,
      applied: { etag: s.server.etag, revision: 42 },
    })
    s.tick(5 * S)
    await s.away(10 * S)
    expect(s.server.requests.at(-1)?.headers['If-None-Match']).toBe(s.server.etag)
    expect(JSON.parse(s.kv.data.get(`oa.${PID}.chartSync`) ?? '{}').fetchedAt).toBe(T0 + 15 * S)
    expect(s.files.data.get(`document/chart-sync/${PID}/state.json`)).toBe(stored)
  })

  test('a 200 with a field this build does not know is taken; one with the stored ETag is a 304', async () => {
    const s = setup()
    s.server.doc.added_later = { anything: true }
    await cold(s)
    expect(s.c.getState().status).toEqual({ kind: 'synced', asOf: null })
    const written = s.files.data.get(`document/chart-sync/${PID}/state.json`)
    // a platform cache answering with its own copy
    s.server.next.push({
      status: 200,
      body: JSON.stringify({ status: 'success', data: { ...s.server.doc, revision: 99 } }),
      headers: { etag: s.server.etag },
    })
    await s.away(LONG_BACKGROUND_MS)
    expect(s.files.data.get(`document/chart-sync/${PID}/state.json`)).toBe(written)
  })

  // 1550ac0: a 200 with no ETag names no version, so it is never taken for a 304, even over a copy
  // stored with no ETag either; and a copy with none is compared with the applied one by its store
  // and revision.
  const noEtag = (doc: unknown): Reply => ({
    status: 200,
    body: JSON.stringify({ status: 'success', data: doc }),
  })
  const stored = (s: ReturnType<typeof setup>) => ({
    copy: JSON.parse(s.files.data.get(`document/chart-sync/${PID}/state.json`) ?? '{}'),
    record: JSON.parse(s.kv.data.get(`oa.${PID}.chartSync`) ?? '{}'),
  })

  test('a 200 with no ETag over a copy stored with none is the new copy, applied at the long open', async () => {
    const s = setup()
    s.server.next.push(noEtag(s.server.doc))
    await cold(s)
    expect(stored(s).record).toMatchObject({ etag: null, applied: { etag: null, revision: 42 } })
    await s.draw(1)
    s.server.save()
    s.server.next.push(noEtag(s.server.doc))
    await s.away(LONG_BACKGROUND_MS)
    expect(stored(s).copy.revision).toBe(43)
    expect(stored(s).record).toMatchObject({
      etag: null,
      revision: 43,
      lastResult: 'ok',
      applied: { revision: 43 },
    })
    expect(s.c.getState()).toMatchObject({ epoch: 2, status: { kind: 'synced', asOf: null } })
    expect(await s.keys()).not.toContain(PHONE_DRAWING)
  })

  test('a 200 with no ETag over a stored ETag replaces the copy: it is no 304', async () => {
    const s = setup()
    await cold(s)
    expect(stored(s).record.etag).toBe(s.server.etag)
    s.server.save()
    s.server.next.push(noEtag(s.server.doc))
    await s.away(LONG_BACKGROUND_MS)
    expect(stored(s).copy.revision).toBe(43)
    expect(stored(s).record).toMatchObject({
      etag: null,
      lastResult: 'ok',
      applied: { revision: 43 },
    })
    expect(s.c.getState().epoch).toBe(2)
  })

  test('a quick return with a new revision and no ETag, a chart on screen: changed, then applied fresh', async () => {
    const s = setup()
    s.server.next.push(noEtag(s.server.doc))
    await cold(s)
    const release = s.c.chartMounted()
    s.server.save()
    s.server.next.push(noEtag(s.server.doc))
    await s.away(60 * S)
    expect(stored(s).copy.revision).toBe(43)
    expect(s.c.getState()).toMatchObject({ epoch: 1, status: { kind: 'changed' } })
    release()
    const fresh = s.c.chartMounted()
    const init = await s.c.prepareChart({ exchange: 'NSE', symbol: 'INFY' })
    fresh()
    expect(init).toMatchObject({ revision: 43, epoch: 2 })
    expect(s.c.getState().status).toEqual({ kind: 'synced', asOf: null })
  })

  test('a copy with no ETag newer than the applied one lends no drawing to the storage', async () => {
    const kv = memoryKV()
    const files = testFiles()
    const first = setup({ kv, files })
    first.server.next.push(noEtag(first.server.doc))
    await cold(first)
    const release = first.c.chartMounted()
    // the web saves three large drawings: the budget leaves NSE:TCS out of revision 43
    const big = (id: string) => ({
      version: 2,
      drawings: [
        { id, tool: 'text', points: [{ time: 1, price: 1 }], text: { value: 'x'.repeat(500_000) } },
      ],
    })
    first.server.save((d) => {
      const p0 = d.drawings.grid.p0 as Record<string, unknown>
      p0['NSE:TCS'] = big('t')
      p0['NSE:ITC'] = big('i')
      p0['NSE:SBIN'] = big('s')
      const changed = d.drawings_changed.grid.p0 as Record<string, string>
      changed['NSE:TCS'] = '2026-11-28T12:00:00Z'
      changed['NSE:ITC'] = '2026-11-28T12:01:00Z'
      changed['NSE:SBIN'] = '2026-11-28T12:02:00Z'
    })
    first.server.next.push(noEtag(first.server.doc))
    await first.away(60 * S)
    expect(stored(first).copy.revision).toBe(43)
    release()
    first.c.dispose()
    // the next run, still locked: the storage holds revision 42, which has no NSE:TCS
    const next = setup({ kv, files, canSend: false })
    await next.c.idle()
    expect((await next.c.prepareChart({ exchange: 'NSE', symbol: 'TCS' }))?.revision).toBe(42)
    expect(await next.keys()).not.toContain(`${DRAWINGS_PREFIX}NSE:TCS`)
  })

  test('403 insufficient_scope: no_scope with the server sentence, no request after, nothing reset', async () => {
    const s = setup()
    await cold(s)
    await s.draw(1)
    const sentence = 'This device was not allowed to read charts. (server)'
    s.server.next.push({
      status: 403,
      body: JSON.stringify({ status: 'error', message: sentence, error: 'insufficient_scope' }),
      headers: { 'www-authenticate': 'Bearer error="insufficient_scope", scope="read:charts"' },
    })
    await s.away(LONG_BACKGROUND_MS)
    expect(s.c.getState()).toMatchObject({
      status: { kind: 'no_scope', message: sentence },
      epoch: 1,
    })
    expect(await s.keys()).toContain(PHONE_DRAWING)
    await s.away(LONG_BACKGROUND_MS)
    expect(s.server.stateReads).toBe(2)
    // the storage still holds the web's setup: the page filters it by the applied custom ids
    expect(await s.c.prepareChart({ exchange: 'NSE', symbol: 'INFY' })).toEqual(HELD)
    expect(await s.c.readModule('openscript', RSI_SHA)).toBeNull()
  })

  test('15 s of silence is abandoned; the copy is applied at 3 s and stays, as fetched before', async () => {
    const s = setup()
    await cold(s)
    s.tick(60 * S)
    await s.draw(1)
    s.server.next.push('hang')
    s.c.appState('background')
    s.c.appState('active')
    // a quick return: forced long by the clock
    s.c.open('long')
    await jest.advanceTimersByTimeAsync(OPEN_WAIT_MS)
    // the long open joined the quick one; the apply came from the copy at 3 s
    expect(s.c.getState().epoch).toBe(2)
    expect(await s.keys()).not.toContain(PHONE_DRAWING)
    await jest.advanceTimersByTimeAsync(FETCH_IDLE_MS)
    await s.c.idle()
    expect(s.server.pending[0]?.aborted).toBe(true)
    expect(s.c.getState().status).toEqual({ kind: 'synced', asOf: T0 })
  })

  test('a late answer with a new revision is applied at once when no chart is on screen', async () => {
    const s = setup()
    await cold(s)
    s.server.save()
    s.server.next.push('hang')
    s.c.open('long')
    await jest.advanceTimersByTimeAsync(OPEN_WAIT_MS)
    expect(s.c.getState().epoch).toBe(2)
    const late = s.server.pending[0]
    late?.answer({
      status: 200,
      body: JSON.stringify({ status: 'success', data: s.server.doc }),
      headers: { etag: s.server.etag },
    })
    await s.c.idle()
    expect(s.c.getState()).toMatchObject({ epoch: 3, status: { kind: 'synced', asOf: null } })
  })

  test('an envelope version this build does not read: update_app, the copy kept, nothing reset', async () => {
    const s = setup()
    await cold(s)
    await s.draw(1)
    s.server.next.push({
      status: 200,
      body: JSON.stringify({ status: 'success', data: { ...s.server.doc, version: 2 } }),
      headers: { etag: '"cs1-v2"' },
    })
    await s.away(LONG_BACKGROUND_MS)
    expect(s.c.getState()).toMatchObject({ status: { kind: 'update_app' }, epoch: 1 })
    expect(await s.keys()).toContain(PHONE_DRAWING)
    expect(
      JSON.parse(s.files.data.get(`document/chart-sync/${PID}/state.json`) ?? '{}').version,
    ).toBe(1)
    expect(await s.c.prepareChart({ exchange: 'NSE', symbol: 'INFY' })).toEqual(HELD)
  })

  test('a refused envelope stays refused through a later failed read: nothing is reset', async () => {
    const s = setup()
    await cold(s)
    await s.draw(1)
    s.server.next.push({
      status: 200,
      body: JSON.stringify({ status: 'success', data: { ...s.server.doc, version: 2 } }),
      headers: { etag: '"cs1-v2"' },
    })
    await s.away(LONG_BACKGROUND_MS)
    s.server.next.push('error')
    await s.away(LONG_BACKGROUND_MS)
    expect(s.c.getState()).toMatchObject({ status: { kind: 'update_app' }, epoch: 1 })
    expect(await s.keys()).toContain(PHONE_DRAWING)
    // a readable answer ends it
    await s.away(LONG_BACKGROUND_MS)
    expect(s.c.getState()).toMatchObject({ status: { kind: 'synced', asOf: null }, epoch: 2 })
  })

  test.each([
    [
      '503 check_unavailable',
      { status: 503, body: '{"status":"error","reason":"check_unavailable"}' },
    ],
    ['429', { status: 429, body: '{"status":"error"}' }],
    ['a 500', { status: 500, body: '{"status":"error"}' }],
    ['no reply', 'error' as const],
    ['a body that is not the document', { status: 200, body: '{"status":"success","data":{}}' }],
    ['a body that is not JSON', { status: 200, body: '{"status":' }],
    // Pages, not chart sync gone: the status is read before the content type, as discovery does.
    ["the nginx 429 page of OpenAlgo's docker install", htmlPage(429, '429 Too Many Requests')],
    ["nginx's limit_req 503 page (its default status)", htmlPage(503, '503 Service Unavailable')],
    ['a proxy 502 page', htmlPage(502, '502 Bad Gateway')],
    ['a proxy 504 page', htmlPage(504, '504 Gateway Time-out')],
    ['a 403 page that is no ban and no scope refusal', htmlPage(403, '403 Forbidden')],
  ])('%s keeps the copy and resets to it: synced as of the last fetch', async (_name, reply) => {
    const s = setup()
    await cold(s)
    await s.draw(1)
    s.tick(60 * S)
    s.server.next.push(reply as Reply)
    await s.away(LONG_BACKGROUND_MS)
    expect(s.c.getState()).toMatchObject({ status: { kind: 'synced', asOf: T0 }, epoch: 2 })
    expect(await s.keys()).not.toContain(PHONE_DRAWING)
  })

  test('offline on a phone that never fetched: waiting, and the phone keeps its own chart', async () => {
    const s = setup()
    s.server.next.push('error')
    await cold(s)
    expect(s.c.getState()).toMatchObject({ status: { kind: 'waiting' }, epoch: 0 })
    expect(await s.c.prepareChart({ exchange: 'NSE', symbol: 'INFY' })).toBeNull()
  })

  test.each([
    ['a 404 page', htmlPage(404, '404 Not Found')],
    ['a JSON 404', { status: 404, body: '{"status":"error","message":"Not found"}' }],
    ["a 200 page (an older server's web app, or its login page)", htmlPage(200, 'OpenAlgo')],
  ])('%s: chart sync is gone from the server, off; nothing more is asked', async (_n, reply) => {
    const s = setup()
    s.server.next.push(reply)
    await cold(s)
    expect(s.c.getState().status).toEqual({ kind: 'off' })
    await s.away(LONG_BACKGROUND_MS)
    expect(s.server.stateReads).toBe(1)
    expect(await s.c.prepareChart({ exchange: 'NSE', symbol: 'INFY' })).toBeNull()
  })

  test('chart sync gone after an apply: off, and the page still filters the setup the storage holds', async () => {
    const s = setup()
    await cold(s)
    s.server.next.push({ status: 404, body: '{"status":"error","message":"Not found"}' })
    await s.away(LONG_BACKGROUND_MS)
    expect(s.c.getState()).toMatchObject({ status: { kind: 'off' }, epoch: 1 })
    expect(await s.c.prepareChart({ exchange: 'NSE', symbol: 'INFY' })).toEqual(HELD)
  })

  test('a ban goes to the services guard', async () => {
    const s = setup()
    s.server.next.push({
      status: 403,
      body: 'Access Denied: Your IP has been banned',
      headers: { 'content-type': 'text/plain' },
    })
    await cold(s)
    expect(s.onBan).toHaveBeenCalledWith(expect.objectContaining({ kind: 'IpBanned' }))
  })

  test('no request carries an API key; the token travels only as Authorization', async () => {
    const s = setup()
    await cold(s)
    await s.c.instrumentFacts({ symbol: 'M&M', exchange: 'NSE' }, new AbortController().signal)
    // the state, the OpenScript module and the facts
    expect(s.server.requests.length).toBeGreaterThanOrEqual(3)
    for (const r of s.server.requests) {
      expect(r.url).not.toMatch(/apikey|tok-1/i)
      expect(Object.keys(r.headers).map((h) => h.toLowerCase())).not.toContain('accept-encoding')
      const withToken = Object.entries(r.headers).filter(([, v]) => v.includes('tok-1'))
      expect(withToken).toEqual([['Authorization', 'Bearer tok-1']])
    }
    expect(s.server.requests.at(-1)?.url).toBe(`${CS.instrument}?symbol=M%26M&exchange=NSE`)
    const logs = getLogLines().join('\n')
    expect(logs).not.toContain('tok-1')
    expect(logs).not.toContain(ORIGIN)
  })
})

describe('before the reset: can this build read it (design 9)', () => {
  test.each([
    [
      "a pane's chart.version 3",
      (d: typeof fixture.data) =>
        ((d.workspace.panes[1] as { chart: { version: number } }).chart.version = 3),
    ],
    ['writer.library 3.0.0', (d: typeof fixture.data) => (d.writer.library = '3.0.0')],
  ])('%s resets nothing: update_app, the current setup kept', async (_name, patch) => {
    const s = setup()
    await cold(s)
    await s.draw(1)
    s.server.save(patch)
    await s.away(LONG_BACKGROUND_MS)
    expect(s.c.getState()).toMatchObject({ status: { kind: 'update_app' }, epoch: 1 })
    expect(await s.keys()).toContain(PHONE_DRAWING)
    expect(await s.c.prepareChart({ exchange: 'NSE', symbol: 'INFY' })).toEqual(HELD)
  })

  test('a drawings document of version 4 does not stop the reset', async () => {
    const s = setup()
    s.server.save((d) => {
      ;(d.drawings.grid.p0['NSE:INFY'] as { version: number }).version = 4
    })
    await cold(s)
    expect(s.c.getState()).toMatchObject({ status: { kind: 'synced' }, epoch: 1 })
    const r = await s.records()
    const infy = r.drawings.find((x) => x.k === `${DRAWINGS_PREFIX}NSE:INFY`)
    expect(JSON.parse(infy?.v ?? '{}').version).toBe(4)
  })

  test('revision 0 (nothing saved on the web): empty, the phone keeps its chart, modules load', async () => {
    const s = setup()
    s.server.doc = {
      ...clone(fixture.data),
      store_id: null,
      revision: 0,
      saved_at: null,
      writer: null,
      workspace_context: null,
      workspace: null,
      drawings: {},
      drawings_changed: {},
      preferences: {},
      custom_ids: {},
    }
    await s.draw(0)
    await cold(s)
    expect(s.c.getState()).toMatchObject({ status: { kind: 'empty' }, epoch: 0 })
    expect(await s.keys()).toEqual([PHONE_DRAWING])
    expect(await s.c.prepareChart({ exchange: 'NSE', symbol: 'INFY' })).toEqual({
      revision: 0,
      epoch: 0,
      settings: null,
      customIds: {},
      modules: {
        indicators: [],
        openscript: [{ sha256: RSI_SHA, file: 'rsi_div.oscript', id: 'openscript:rsi_div' }],
      },
      customJs: false,
    })
  })

  test("revision 0 after an apply (the server's store was reset): empty, the applied custom ids kept", async () => {
    const s = setup()
    await cold(s)
    s.server.doc = {
      ...clone(fixture.data),
      store_id: null,
      revision: 0,
      saved_at: null,
      writer: null,
      workspace_context: null,
      workspace: null,
      drawings: {},
      drawings_changed: {},
      preferences: {},
      custom_ids: {},
    }
    s.server.etag = '"cs1-ffffffffffffffffffffffffffffffff"'
    await s.away(LONG_BACKGROUND_MS)
    expect(s.c.getState()).toMatchObject({ status: { kind: 'empty' }, epoch: 1 })
    // the storage holds revision 42's studies: the page leaves out its custom ones
    expect(await s.c.prepareChart({ exchange: 'NSE', symbol: 'INFY' })).toEqual({
      revision: 0,
      epoch: 1,
      settings: null,
      customIds: fixture.data.custom_ids,
      modules: {
        indicators: [],
        openscript: [{ sha256: RSI_SHA, file: 'rsi_div.oscript', id: 'openscript:rsi_div' }],
      },
      customJs: false,
    })
  })
})

describe('the reset behind the epoch (design 10)', () => {
  test('a page posted before the bump can never land a write on the new setup', async () => {
    const s = setup()
    await cold(s)
    const old = s.c.storageHandler(1)
    await s.away(LONG_BACKGROUND_MS)
    expect(s.c.getState().epoch).toBe(2)
    expect(await old(msg({ op: 'set', key: PHONE_DRAWING, value: 'stale' }))).toEqual({
      status: 403,
      body: null,
    })
    expect(await s.keys()).not.toContain(PHONE_DRAWING)
    expect((await s.draw(2)).status).toBe(204)
  })

  test('a chart opened while the reset runs waits for its end: the web state, never the phone', async () => {
    const base = memoryKV()
    const stateName = `oa.${PID}.chartPrefs:${WIDGET_KEYS.state}`
    let slow = true
    // the reset's delete of the phone's state takes 4 s (a slow phone's storage)
    const kv = {
      ...base,
      async del(key: string) {
        if (slow && key === stateName) {
          slow = false
          await new Promise((r) => setTimeout(r, 4 * S))
        }
        await base.del(key)
      },
    }
    const s = setup({ kv })
    const phone = JSON.stringify({ phone: true })
    await s.c.storageHandler(0)(msg({ op: 'set', key: WIDGET_KEYS.state, value: phone }))
    s.c.open('cold')
    let answered = false
    const prepared = s.c.prepareChart({ exchange: 'NSE', symbol: 'INFY' }).then((r) => {
      answered = true
      return r
    })
    await jest.advanceTimersByTimeAsync(OPEN_WAIT_MS + 2)
    // the bump is out, the reset is not done: a page posted now waits until step 3
    expect(s.c.getState().epoch).toBe(1)
    expect(answered).toBe(false)
    const read = s.c.storageHandler(1)(msg({ op: 'get', key: WIDGET_KEYS.state }))
    await jest.advanceTimersByTimeAsync(4 * S)
    await s.c.idle()
    const init = await prepared
    expect(init).toMatchObject({ revision: 42, epoch: 1 })
    const r = await read
    expect(r.status).toBe(200)
    expect(JSON.parse(r.body as string)).toMatchObject({ exchange: 'NSE_INDEX', symbol: 'NIFTY' })
  })

  test('after a sign-out the next epoch is above the settings marker the page left', async () => {
    const kv = memoryKV()
    const first = setup({ kv })
    await cold(first)
    // pages applied the web's settings up to epoch 5 (the record said 5 then)
    const marker = 'oac-widget:oa-mobile:settings-epoch'
    await first.c.storageHandler(1)(msg({ op: 'set', key: marker, value: '5' }))
    // sign-out: the record and the files go, the chart's records (user content) stay
    await first.c.forget()
    expect(kv.data.has(`oa.${PID}.chartSync`)).toBe(false)
    const again = setup({ kv })
    await cold(again)
    expect(again.c.getState().epoch).toBe(6)
    expect((await again.c.prepareChart({ exchange: 'NSE', symbol: 'INFY' }))?.epoch).toBe(6)
    // a marker that is not a small whole number is not a seed
    await again.c.storageHandler(6)(msg({ op: 'set', key: marker, value: '1e300' }))
    await again.c.forget()
    const third = setup({ kv })
    await cold(third)
    expect(third.c.getState().epoch).toBe(1)
  })

  test("the phone's rail pins stay in the state, under the web pane's magnet and stay", async () => {
    const s = setup()
    await s.c.storageHandler(0)(
      msg({
        op: 'set',
        key: 'oac-widget:chart:rail',
        value: JSON.stringify({ favorites: ['ray'], magnet: 'off', stay: true, last: {} }),
      }),
    )
    await cold(s)
    const state = (await s.records()).prefs.find((r) => r.k === WIDGET_KEYS.state)
    expect(JSON.parse(state?.v ?? '{}').rail).toEqual({
      favorites: ['ray'],
      magnet: 'weak',
      stay: false,
      last: {},
    })
    expect(await s.keys()).toContain('oac-widget:chart:rail')
  })
})

describe('what the page is told', () => {
  test('the applied setup: settings, custom ids, verified OpenScript; no custom JS on this phone', async () => {
    const s = setup()
    await cold(s)
    expect(await s.c.prepareChart({ exchange: 'NSE', symbol: 'INFY' })).toEqual({
      revision: 42,
      epoch: 1,
      settings: { 'canvas.grid.vertLines': false },
      customIds: fixture.data.custom_ids,
      modules: {
        indicators: [],
        openscript: [{ sha256: RSI_SHA, file: 'rsi_div.oscript', id: 'openscript:rsi_div' }],
      },
      customJs: false,
    })
    // a module whose bytes changed on disk is not offered
    s.files.data.set(`cache/chart-sync/${PID}/modules/${RSI_SHA}`, 'tampered')
    expect(
      (await s.c.prepareChart({ exchange: 'NSE', symbol: 'INFY' }))?.modules.openscript,
    ).toEqual([])
  })

  test('prepareChart waits at most OPEN_WAIT_MS for an open in progress', async () => {
    const s = setup()
    s.server.next.push('hang')
    s.c.open('cold')
    let answered = false
    const p = s.c.prepareChart({ exchange: 'NSE', symbol: 'INFY' }).then((r) => {
      answered = true
      return r
    })
    await jest.advanceTimersByTimeAsync(OPEN_WAIT_MS - 1)
    expect(answered).toBe(false)
    await jest.advanceTimersByTimeAsync(1)
    expect(await p).toBeNull()
  })

  test('readModule serves only a hash the setup lists for that kind, and only intact', async () => {
    const s = setup()
    await cold(s)
    expect(await s.c.readModule('openscript', RSI_SHA)).toBe(RSI)
    // custom JS is off on this phone: an indicator is never served
    expect(await s.c.readModule('indicator', VWAP_SHA)).toBeNull()
    // an indicator hash is never a script
    expect(await s.c.readModule('openscript', VWAP_SHA)).toBeNull()
    expect(await s.c.readModule('openscript', 'f'.repeat(64))).toBeNull()
    s.files.data.set(`cache/chart-sync/${PID}/modules/${RSI_SHA}`, 'tampered')
    expect(await s.c.readModule('openscript', RSI_SHA)).toBeNull()
    expect(s.server.requests.filter((r) => r.url.startsWith(CS.modules))).toHaveLength(1)
  })

  test('the opened instrument is written when the budget left it out', async () => {
    const s = setup()
    const big = (id: string) => ({
      version: 2,
      drawings: [
        { id, tool: 'text', points: [{ time: 1, price: 1 }], text: { value: 'x'.repeat(500_000) } },
      ],
    })
    s.server.save((d) => {
      const p0 = d.drawings.grid.p0 as Record<string, unknown>
      p0['NSE:TCS'] = big('t')
      p0['NSE:ITC'] = big('i')
      p0['NSE:SBIN'] = big('s')
      const changed = d.drawings_changed.grid.p0 as Record<string, string>
      changed['NSE:TCS'] = '2026-11-28T12:00:00Z'
      changed['NSE:ITC'] = '2026-11-28T12:01:00Z'
      changed['NSE:SBIN'] = '2026-11-28T12:02:00Z'
    })
    await cold(s)
    expect(await s.keys()).not.toContain(`${DRAWINGS_PREFIX}NSE:TCS`)
    expect(s.c.getState().report.drawingsLeftOnWeb).toBeGreaterThan(0)
    await s.c.prepareChart({ exchange: 'NSE', symbol: 'TCS' })
    const keys = await s.keys()
    expect(keys).toContain(`${DRAWINGS_PREFIX}NSE:TCS`)
    // the oldest written went to make room
    expect(keys).not.toContain(`${DRAWINGS_PREFIX}NSE:M%26M`)
  })

  test('instrument facts: GET with the token, the body as it came; a refusal is an ApiError', async () => {
    const s = setup()
    await cold(s)
    const body = await s.c.instrumentFacts(
      { symbol: 'INFY', exchange: 'NSE' },
      new AbortController().signal,
    )
    expect(body).toEqual({ status: 'success', symbol: 'INFY', contractFound: true })
    const t = setup({ canSend: false })
    await expect(
      t.c.instrumentFacts({ symbol: 'INFY', exchange: 'NSE' }, new AbortController().signal),
    ).rejects.toBeInstanceOf(ApiError)
  })
})

describe('sign-out and dispose', () => {
  test('forget deletes both folders and the record, and nothing is written after', async () => {
    const s = setup()
    await cold(s)
    expect([...s.files.data.keys()].length).toBeGreaterThan(0)
    await s.c.forget()
    expect([...s.files.data.keys()]).toEqual([])
    expect(s.kv.data.has(`oa.${PID}.chartSync`)).toBe(false)
    s.c.open('long')
    await s.c.idle()
    expect([...s.files.data.keys()]).toEqual([])
  })

  test('dispose stops an open waiting for the unlock: nothing is ever sent', async () => {
    const s = setup({ canSend: false })
    s.c.open('cold')
    s.c.dispose()
    s.setCanSend(true)
    await s.c.idle()
    expect(s.xhrs).toHaveLength(0)
  })
})
