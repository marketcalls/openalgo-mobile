// The custom JavaScript switch (chart sync design 11.6, contract CUSTOM_JS_PLATFORMS): off on both
// platforms until the device test; here forced on for Android only, as the merge step would flip
// it, so the setup offers the verified indicator there and serves its bytes, and nowhere else.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { ServerProfile } from '~/core/config/profile'
import { profileStorage } from '~/core/config/storage'
import type { XhrLike } from '~/core/http/conditional'
import fixture from '../../../test/fixtures/chartSync/state-reply.json'
import { memoryKV } from '../../../test/helpers/memoryKV'
import { createChartSyncController } from './controller'
import { testFiles } from './testFiles'

jest.mock('./contract', () => ({
  ...jest.requireActual('./contract'),
  CUSTOM_JS_PLATFORMS: Object.freeze({ android: true, ios: false }),
}))

const ORIGIN = 'https://algo.example.com'
const FIXTURES = path.join(__dirname, '../../../test/fixtures/chartSync/modules')
const TEXT: Record<string, string> = {
  [fixture.data.modules.indicators[0]?.sha256 as string]: readFileSync(
    path.join(FIXTURES, 'vwap_bands.js'),
    'utf8',
  ),
  [fixture.data.modules.openscript[0]?.sha256 as string]: readFileSync(
    path.join(FIXTURES, 'rsi_div.oscript'),
    'utf8',
  ),
}
const VWAP_SHA = fixture.data.modules.indicators[0]?.sha256 as string

/** Module replies other than the bytes, by hash: a status and a JSON body. */
const refusals: Record<string, { status: number; body: unknown }> = {}
const stateReads: string[] = []
afterEach(() => {
  for (const k of Object.keys(refusals)) delete refusals[k]
  stateReads.length = 0
})

/** An XHR that answers the state read with the fixture and a module with its bytes. */
function xhr(): XhrLike {
  const x = {
    readyState: 0,
    status: 0,
    responseText: '',
    responseType: '' as const,
    withCredentials: false,
    timeout: 0,
    url: '',
    onreadystatechange: null,
    onprogress: null,
    onload: null as (() => void) | null,
    onerror: null,
    ontimeout: null,
    onabort: null,
    open(_m: string, url: string) {
      x.url = url
    },
    setRequestHeader() {},
    getResponseHeader: (k: string) => (k.toLowerCase() === 'etag' ? '"cs1-1"' : 'application/json'),
    abort() {},
    send() {
      const sha = x.url.split('/modules/')[1]
      const refused = sha === undefined ? undefined : refusals[sha]
      if (sha === undefined) stateReads.push(x.url)
      x.status = refused?.status ?? 200
      x.responseText = refused
        ? JSON.stringify(refused.body)
        : sha
          ? (TEXT[sha] ?? '')
          : JSON.stringify({ status: 'success', data: fixture.data })
      x.readyState = 4
      void Promise.resolve().then(() => x.onload?.())
    },
  }
  return x
}

function controller(os: string) {
  const cs = {
    version: 1,
    state: `${ORIGIN}/chart-sync/api/state`,
    modules: `${ORIGIN}/chart-sync/api/modules/`,
    instrument: `${ORIGIN}/chart-sync/api/instrument`,
  }
  const profile = {
    id: 'p1',
    restOrigin: ORIGIN,
    auth: {
      method: 'device',
      scopes: ['read:market', 'read:account', 'read:charts'],
      endpoints: { chartSync: cs },
    },
  } as unknown as ServerProfile
  return createChartSyncController({
    profile: () => profile,
    availability: () => null,
    storage: profileStorage(memoryKV(), 'p1'),
    platform: { files: testFiles(), xhr, os },
    bearer: { token: async () => 't', rejected: async () => 't', accepted: () => {} },
    canSend: () => true,
    onBan: () => {},
    now: () => 0,
    monotonicNow: () => 0,
  })
}

test('on a platform the switch turns on, the verified indicator is offered and its bytes served', async () => {
  const c = controller('android')
  c.open('cold')
  await c.idle()
  const setup = await c.prepareChart({ exchange: 'NSE', symbol: 'INFY' })
  expect(setup?.customJs).toBe(true)
  expect(setup?.modules.indicators).toEqual([{ sha256: VWAP_SHA, file: 'vwap_bands.js' }])
  expect(await c.readModule('indicator', VWAP_SHA)).toBe(TEXT[VWAP_SHA])
  // still never as a script
  expect(await c.readModule('openscript', VWAP_SHA)).toBeNull()
  c.dispose()
})

test("a module route's 404 not_on_devices for a listed indicator: not offered, and chart sync stays on", async () => {
  refusals[VWAP_SHA] = {
    status: 404,
    body: {
      status: 'error',
      message:
        'Custom JavaScript indicators are not sent to devices yet. They run on the OpenAlgo web.',
      reason: 'not_on_devices',
    },
  }
  const c = controller('android')
  c.open('cold')
  await c.idle()
  expect(c.getState().status).toEqual({ kind: 'synced', asOf: null })
  expect(c.getState().report.skippedModules).toContainEqual({
    file: 'vwap_bands.js',
    reason: 'not_verified',
  })
  const setup = await c.prepareChart({ exchange: 'NSE', symbol: 'INFY' })
  expect(setup?.modules.indicators).toEqual([])
  expect(await c.readModule('indicator', VWAP_SHA)).toBeNull()
  // a module's 404 is not chart sync gone (only the state route's is): the next open reads again
  c.open('long')
  await c.idle()
  expect(stateReads).toHaveLength(2)
  expect(c.getState().status.kind).toBe('synced')
  c.dispose()
})

test('on the other platform it stays off: no indicator offered, none served', async () => {
  const c = controller('ios')
  c.open('cold')
  await c.idle()
  const setup = await c.prepareChart({ exchange: 'NSE', symbol: 'INFY' })
  expect(setup?.customJs).toBe(false)
  expect(setup?.modules.indicators).toEqual([])
  expect(await c.readModule('indicator', VWAP_SHA)).toBeNull()
  c.dispose()
})
