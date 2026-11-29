// The setup check before the widget (chart sync design 11.4, 10.3; task M10): the journal, the
// state taken out and filtered, the restore and its retry, the settings once per epoch. The page
// as a whole, with a setup, is in chart.test.ts; this is each step against the shared example.
// every built-in, as the page has them (ChartDom imports the tiers)
import './tiers'
import { registerIndicator } from 'openalgo-charts'
import {
  type AsyncStorageLike,
  createWidget,
  type StorageLike,
  type Widget,
} from 'openalgo-charts/widget'
import type { ChartInit } from '~/dom/bridge/protocol'
import { WIDGET_KEYS } from '../../../test/fixtures/chartKeys'
import {
  applySettingsOnce,
  checkJournal,
  EPOCH_KEY,
  filterState,
  JOURNAL_KEY,
  NOTHING_REGISTERED,
  type Registration,
  readSettingsEpoch,
  restoreWithRetry,
  SETTINGS_EPOCH_KEY,
  STATE_KEY,
  startSetup,
  takeState,
} from './setup'
import { stubCanvas } from './testCanvas'
import { fixtureSetup, fixtureState } from './testSync'
import { widgetOptions } from './widgetOptions'

/** A synchronous Storage in memory: the page's localStorage, the journal's home. */
function memory(init: Record<string, string> = {}): StorageLike & { data: Map<string, string> } {
  const data = new Map(Object.entries(init))
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  }
}

/** Native's storage as the bridge gives it to the page (dom/web/storage.ts), over `store`. */
function nativeStore(store: Map<string, string>, journal: StorageLike | null = null) {
  const sets: Array<[string, string]> = []
  const storage: AsyncStorageLike = {
    journal,
    entries: async (prefix) => [...store].filter(([k]) => k.startsWith(prefix)),
    getItem: async (k) => store.get(k) ?? null,
    setItem: async (k, v) => {
      sets.push([k, v])
      store.set(k, v)
    },
    removeItem: async (k) => void store.delete(k),
  }
  return { storage, sets }
}

const ok = (...ids: string[]) => ({ ok: true as const, ids: new Set(ids) })

let restoreCanvas: () => void
beforeAll(() => {
  restoreCanvas = stubCanvas()
})
afterAll(() => restoreCanvas())

test("the keys are the widget's own and the design's", () => {
  expect(STATE_KEY).toBe(WIDGET_KEYS.state)
  expect(JOURNAL_KEY).toBe(WIDGET_KEYS.journal)
  expect(EPOCH_KEY).toBe('oa-chart:epoch')
  // outside the widget's `chart` namespace, so the widget never reads it
  expect(SETTINGS_EPOCH_KEY).toBe('oac-widget:oa-mobile:settings-epoch')
  expect(SETTINGS_EPOCH_KEY.startsWith('oac-widget:chart:')).toBe(false)
})

describe('the journal (design 10.3)', () => {
  test('another epoch removes the journal and records the epoch; the same epoch keeps it', () => {
    const ls = memory({ [JOURNAL_KEY]: '{"version":1,"entries":{}}', other: 'x' })
    expect(checkJournal(ls, 3)).toBe('cleared')
    expect(ls.data.has(JOURNAL_KEY)).toBe(false)
    expect(ls.data.get(EPOCH_KEY)).toBe('3')
    expect(ls.data.get('other')).toBe('x')
    ls.setItem(JOURNAL_KEY, '{"version":1,"entries":{"k":"v"}}')
    expect(checkJournal(ls, 3)).toBe('kept')
    expect(ls.data.get(JOURNAL_KEY)).toBe('{"version":1,"entries":{"k":"v"}}')
    // a lower epoch is a reset too: the profile's record went (sign-out, Clear data, a server
    // move), so its epochs restarted, and this key is the WebView's, shared by every profile
    expect(checkJournal(ls, 1)).toBe('cleared')
    expect(ls.data.has(JOURNAL_KEY)).toBe(false)
    expect(ls.data.get(EPOCH_KEY)).toBe('1')
    // an epoch the page cannot read is none it saw
    ls.setItem(EPOCH_KEY, 'x')
    ls.setItem(JOURNAL_KEY, 'j')
    expect(checkJournal(ls, 1)).toBe('cleared')
    expect(ls.data.get(EPOCH_KEY)).toBe('1')
  })

  test("epoch 0 (nothing applied yet) keeps the journal of the phone's own chart", () => {
    const ls = memory({ [JOURNAL_KEY]: 'j' })
    expect(checkJournal(ls, 0)).toBe('kept')
    expect(ls.data.get(JOURNAL_KEY)).toBe('j')
  })

  test('a page with no localStorage has no journal to clear; one that throws is the same', () => {
    expect(checkJournal(null, 5)).toBe('none')
    const throwing: StorageLike = {
      getItem: () => {
        throw new Error('SecurityError')
      },
      setItem: () => {},
      removeItem: () => {},
    }
    expect(checkJournal(throwing, 5)).toBe('none')
  })
})

describe('the state, taken out (design 11.4 step 3)', () => {
  test("the widget's storage holds no state; the page reads native's", async () => {
    const store = new Map([
      [STATE_KEY, JSON.stringify(fixtureState())],
      [WIDGET_KEYS.drawings, '{"version":2,"drawings":[]}'],
    ])
    const { storage, sets } = nativeStore(store)
    const taken = await takeState(storage)
    expect(taken.state).toEqual(fixtureState())
    expect(await taken.storage.entries('oac-widget:chart:')).toEqual([
      [WIDGET_KEYS.drawings, '{"version":2,"drawings":[]}'],
    ])
    expect(await taken.storage.getItem?.(STATE_KEY)).toBeNull()
    expect(await taken.storage.getItem?.(WIDGET_KEYS.drawings)).toBe('{"version":2,"drawings":[]}')
    // writes go through, and `written` settles at the next state write that landed
    let landed = false
    const next = taken.written().then(() => {
      landed = true
    })
    await taken.storage.setItem(WIDGET_KEYS.drawings, 'd')
    await Promise.resolve()
    expect(landed).toBe(false)
    await taken.storage.setItem(STATE_KEY, '{"version":1}')
    await next
    expect(sets.map(([k]) => k)).toEqual([WIDGET_KEYS.drawings, STATE_KEY])
  })

  test('a state the journal still holds wins when it was written over what native holds, and leaves the journal', async () => {
    const native = JSON.stringify({ version: 1, interval: '5m', chart: { version: 2 } })
    const newer = JSON.stringify({ version: 1, interval: '15m', chart: { version: 2 } })
    const journal = memory({
      [JOURNAL_KEY]: JSON.stringify({
        version: 1,
        entries: { [STATE_KEY]: newer, [WIDGET_KEYS.drawings]: 'd' },
        was: { [STATE_KEY]: [native], [WIDGET_KEYS.drawings]: [null] },
      }),
    })
    const { storage } = nativeStore(new Map([[STATE_KEY, native]]), journal)
    const taken = await takeState(storage)
    expect(taken.state).toMatchObject({ interval: '15m' })
    // the widget replays the rest of the journal, never the state
    expect(JSON.parse(journal.data.get(JOURNAL_KEY) as string)).toEqual({
      version: 1,
      entries: { [WIDGET_KEYS.drawings]: 'd' },
      was: { [WIDGET_KEYS.drawings]: [null] },
    })
    expect(taken.storage.journal).toBe(journal)

    // native moved past it (another page landed a newer state): native's is the state
    const moved = memory({
      [JOURNAL_KEY]: JSON.stringify({
        version: 1,
        entries: { [STATE_KEY]: newer },
        was: { [STATE_KEY]: ['older'] },
      }),
    })
    const past = await takeState(nativeStore(new Map([[STATE_KEY, native]]), moved).storage)
    expect(past.state).toMatchObject({ interval: '5m' })
    expect(moved.data.has(JOURNAL_KEY)).toBe(false)
  })

  test('no state, or one that is not JSON, is nothing to restore', async () => {
    expect((await takeState(nativeStore(new Map()).storage)).state).toBeNull()
    expect((await takeState(nativeStore(new Map([[STATE_KEY, '{nope']])).storage)).state).toBeNull()
    const refused: AsyncStorageLike = {
      entries: async () => [],
      getItem: async () => {
        throw new Error('storage get refused (403)')
      },
      setItem: async () => {},
      removeItem: async () => {},
    }
    expect((await takeState(refused)).state).toBeNull()
  })
})

describe('the filter (design 11.4 step 3)', () => {
  const studies = (s: { state: Record<string, unknown> | null }) =>
    (
      ((s.state?.chart ?? {}) as { indicators?: Array<{ indicatorId: string }> }).indicators ?? []
    ).map((i) => i.indicatorId)

  test('with custom JavaScript off, every study from custom_ids goes, the built-in rsi stays', () => {
    const setup = fixtureSetup()
    const r = filterState(fixtureState(), setup, NOTHING_REGISTERED)
    expect(studies(r)).toEqual(['rsi'])
    expect(r.dropped).toEqual([
      { id: 'ema', reason: 'custom_js_off', file: 'my_ema.js' },
      // not registered: no source compiled on this page
      { id: 'openscript:rsi_div', reason: 'unknown_study', file: 'rsi_div.oscript' },
      { id: 'vwap_bands', reason: 'custom_js_off', file: 'vwap_bands.js' },
      { id: 'oi_feed', reason: 'custom_js_off', file: 'oi_feed.js' },
    ])
    // so an overridden ema never computes as the built-in, which is registered
    expect(studies(r)).not.toContain('ema')
    // the app keeps its palette: the state's theme is not restored
    expect(r.state?.theme).toBeUndefined()
    expect(r.state?.chartType).toBe('candlestick')
  })

  test('with custom JavaScript on, a module that loaded keeps its study; the rest say why', () => {
    const setup = fixtureSetup({ customJs: true })
    const reg: Registration = {
      customJs: 'ok',
      modules: new Map([['vwap_bands.js', ok('vwap_bands')]]),
      scripts: new Map([
        ['openscript:rsi_div', { ok: false, reason: 'script_error', detail: 'OS1012 at line 7' }],
      ]),
    }
    registerIndicator({
      id: 'vwap_bands',
      name: 'VWAP Bands',
      placement: 'onchart',
      inputs: [],
      plots: [{ key: 'upper', type: 'line' }],
      calc: (bars: unknown[]) => ({ upper: bars.map(() => null) }),
    } as never)
    const r = filterState(fixtureState(), setup, reg)
    expect(studies(r)).toEqual(['rsi', 'vwap_bands'])
    expect(r.dropped).toEqual([
      // the server lists no my_ema.js: an ema it registered on the web is not run as the built-in
      { id: 'ema', reason: 'module_not_loaded', file: 'my_ema.js' },
      {
        id: 'openscript:rsi_div',
        reason: 'script_error',
        file: 'rsi_div.oscript',
        detail: 'OS1012 at line 7',
      },
      // the server skipped oi_feed.js (contains_credential): no module for it on this page
      { id: 'oi_feed', reason: 'module_not_loaded', file: 'oi_feed.js' },
    ])

    const failed = filterState(fixtureState(), setup, {
      ...reg,
      modules: new Map([
        ['vwap_bands.js', { ok: false, reason: 'not_allowed', detail: 'document is not defined' }],
      ]),
    })
    expect(failed.dropped).toContainEqual({
      id: 'vwap_bands',
      reason: 'not_allowed',
      file: 'vwap_bands.js',
      detail: 'document is not defined',
    })
    const other = filterState(fixtureState(), setup, {
      ...reg,
      modules: new Map([['vwap_bands.js', ok('bands2')]]),
    })
    expect(other.dropped).toContainEqual({
      id: 'vwap_bands',
      reason: 'module_failed',
      file: 'vwap_bands.js',
      detail: 'vwap_bands.js did not register vwap_bands',
    })
    // a probe that failed is custom JavaScript off for the page
    const probe = filterState(fixtureState(), setup, { ...reg, customJs: 'policy_not_inherited' })
    expect(probe.dropped.filter((d) => d.reason === 'custom_js_off').map((d) => d.id)).toEqual([
      'ema',
      'vwap_bands',
      'oi_feed',
    ])
  })

  test('an unregistered study is removed and reported once; an unknown chart type becomes candlestick', () => {
    const state = fixtureState() as { chart: { indicators: unknown[] }; chartType: string }
    state.chart.indicators = [
      { instanceId: 'a', indicatorId: 'supertrend-x', settings: {} },
      { instanceId: 'b', indicatorId: 'supertrend-x', settings: {} },
      { instanceId: 'c', indicatorId: 'sma', settings: { length: 9 } },
      'not a study',
    ]
    state.chartType = 'hyper-candle'
    const r = filterState(state, fixtureSetup(), NOTHING_REGISTERED)
    expect(r.dropped).toEqual([{ id: 'supertrend-x', reason: 'unknown_study' }])
    expect(studies(r)).toEqual(['sma'])
    expect(r.state?.chartType).toBe('candlestick')
    expect(
      filterState({ ...state, chartType: 'heikin-ashi' }, fixtureSetup(), NOTHING_REGISTERED).state
        ?.chartType,
    ).toBe('heikin-ashi')
    // ids and details are cut to the bridge's limits
    const long = filterState(
      { ...state, chart: { indicators: [{ indicatorId: 'x'.repeat(300) }] } },
      fixtureSetup(),
      NOTHING_REGISTERED,
    )
    expect(long.dropped[0]?.id).toHaveLength(128)
    expect(filterState(null, fixtureSetup(), NOTHING_REGISTERED)).toEqual({
      state: null,
      dropped: [],
    })
  })
})

describe('the restore and the settings (design 11.4 steps 4 and 5)', () => {
  const INIT: ChartInit = {
    inst: { exchange: 'NSE', symbol: 'INFY' },
    intervals: ['1m', '5m', '15m', 'D'],
    calendars: {},
    meta: null,
    ltp: null,
    polling: false,
  }
  const widgets: Widget[] = []
  afterEach(() => {
    for (const w of widgets.splice(0)) w.destroy()
    document.body.innerHTML = ''
  })
  function open(storage: AsyncStorageLike | null = null) {
    const container = document.createElement('div')
    document.body.append(container)
    const o = widgetOptions(INIT, {
      scheme: 'dark',
      feed: { getBars: async () => [] },
      storage: storage ?? nativeStore(new Map()).storage,
      saved: '5m',
    })
    const w = createWidget(container, o)
    widgets.push(w)
    return w
  }
  const toasts = () => document.querySelectorAll('.oac-toast').length

  // an OpenScript id with a session input: a study the descriptor refuses for a bad session
  registerIndicator({
    id: 'openscript:sessions',
    name: 'Sessions',
    placement: 'onchart',
    inputs: [{ key: 'session', type: 'session', label: 'Session', default: '0915-1530' }],
    plots: [{ key: 'v', type: 'line' }],
    calc: (bars: unknown[]) => ({ v: bars.map(() => null) }),
  } as never)

  test('the filtered state lands on the instrument and interval the widget opened on, with no toast', async () => {
    const w = open()
    await w.ready
    const r = filterState(fixtureState(), fixtureSetup(), NOTHING_REGISTERED)
    const out = restoreWithRetry(w, r.state as Record<string, unknown>, () => false)
    expect(out).toEqual({ applied: true, dropped: [] })
    // the tapped instrument, not the web pane's NIFTY; the web's interval is offered, so kept
    expect([w.symbol(), w.exchange(), w.interval()]).toEqual(['INFY', 'NSE', '5m'])
    expect(w.chart.getState().indicators?.map((i) => i.indicatorId)).toEqual(['rsi'])
    expect(toasts()).toBe(0)
  })

  test('a study the descriptor refuses is dropped and the restore tried again without it', async () => {
    const w = open()
    await w.ready
    const state = filterState(fixtureState(), fixtureSetup(), NOTHING_REGISTERED).state as {
      chart: { indicators: unknown[] }
    }
    state.chart.indicators.push({
      instanceId: 'bad',
      indicatorId: 'openscript:sessions',
      paneIndex: 0,
      settings: { session: 'not a session' },
    })
    expect(w.restoreState(state).applied).toBe(false)
    const out = restoreWithRetry(w, state as Record<string, unknown>, (id) =>
      id.startsWith('openscript:'),
    )
    expect(out.applied).toBe(true)
    expect(out.dropped).toEqual([
      {
        id: 'openscript:sessions',
        reason: 'settings_mismatch',
        detail: expect.stringMatching(/^Invalid study input "session"/),
      },
    ])
    expect(w.chart.getState().indicators?.map((i) => i.indicatorId)).toEqual(['rsi'])
    expect(toasts()).toBe(0)
    // a refusal that names no study the retry may drop leaves the widget as it opened
    const none = restoreWithRetry(w, state as Record<string, unknown>, () => false)
    expect(none.applied).toBe(false)
  })

  test('the settings apply once per epoch, an unknown key ignored, the marker after the state landed', async () => {
    const store = new Map<string, string>()
    const { storage, sets } = nativeStore(store)
    const taken = await takeState(storage)
    const w = open(taken.storage)
    await w.ready
    const setup = {
      ...fixtureSetup({ epoch: 4 }),
      settings: {
        'canvas.grid.vertLines': false,
        'canvas.grid.spacing': 80,
        'not.a.key': 1,
        odd: [1],
      },
    }
    expect(await readSettingsEpoch(storage)).toBe(0)
    expect(
      restoreWithRetry(
        w,
        filterState(fixtureState(), setup, NOTHING_REGISTERED).state as Record<string, unknown>,
        () => false,
      ).applied,
    ).toBe(true)
    expect(applySettingsOnce(w, setup, 0, storage, taken.written)).toBe(true)
    expect(w.chart.gridOptions()).toMatchObject({ vertLines: false, spacing: 80 })
    // the marker goes once the state the restore scheduled (holding the settings) has landed
    expect(store.has(SETTINGS_EPOCH_KEY)).toBe(false)
    const deadline = Date.now() + 3000
    while (!store.has(SETTINGS_EPOCH_KEY) && Date.now() < deadline)
      await new Promise((r) => setTimeout(r, 20))
    expect(store.get(SETTINGS_EPOCH_KEY)).toBe('4')
    const keys = sets.map(([k]) => k)
    expect(keys.indexOf(STATE_KEY)).toBeLessThan(keys.indexOf(SETTINGS_EPOCH_KEY))
    expect(JSON.stringify(JSON.parse(store.get(STATE_KEY) as string).chart)).toContain(
      '"spacing":80',
    )
    expect(await readSettingsEpoch(storage)).toBe(4)
    // within the epoch the trader's change stays: nothing is applied again
    w.chart.setGridOptions({ vertLines: true })
    expect(applySettingsOnce(w, setup, 4, storage, taken.written)).toBe(false)
    expect(w.chart.gridOptions().vertLines).toBe(true)
    // no settings, nothing to apply
    expect(applySettingsOnce(w, { ...setup, settings: null }, 0, storage, taken.written)).toBe(
      false,
    )
  })

  // The marker is a chartPrefs key (USER_CONTENT): sign-out that keeps content, Clear data that
  // keeps it and a server move keep the marker but delete the profile's chartSync record (design
  // 7.2, 7.4), so its epochs restart at 1. A marker above the epoch is from that older record.
  test('a marker above the epoch (the record went, its epochs restarted) applies the settings again', async () => {
    const store = new Map([[SETTINGS_EPOCH_KEY, '7']])
    const { storage } = nativeStore(store)
    const taken = await takeState(storage)
    const w = open(taken.storage)
    await w.ready
    const setup = { ...fixtureSetup({ epoch: 1 }), settings: { 'canvas.grid.vertLines': false } }
    expect(await readSettingsEpoch(storage)).toBe(7)
    restoreWithRetry(
      w,
      filterState(fixtureState(), setup, NOTHING_REGISTERED).state as Record<string, unknown>,
      () => false,
    )
    w.chart.setGridOptions({ vertLines: true })
    expect(applySettingsOnce(w, setup, 7, storage, taken.written)).toBe(true)
    expect(w.chart.gridOptions().vertLines).toBe(false)
    const deadline = Date.now() + 3000
    while (store.get(SETTINGS_EPOCH_KEY) !== '1' && Date.now() < deadline)
      await new Promise((r) => setTimeout(r, 20))
    // the marker now names the restarted epoch, so within it the trader's changes stay
    expect(store.get(SETTINGS_EPOCH_KEY)).toBe('1')
    w.chart.setGridOptions({ vertLines: true })
    expect(applySettingsOnce(w, setup, 1, storage, taken.written)).toBe(false)
    expect(w.chart.gridOptions().vertLines).toBe(true)
  })

  test('startSetup registers first, then takes and filters the state; finish restores and reports', async () => {
    const order: string[] = []
    const store = new Map([[STATE_KEY, JSON.stringify(fixtureState())]])
    const { storage } = nativeStore(store)
    const run = await startSetup({
      setup: fixtureSetup(),
      bridged: storage,
      register: async () => {
        order.push('register')
        return NOTHING_REGISTERED
      },
    })
    expect(order).toEqual(['register'])
    expect(run.interval).toBe('5m')
    const w = open(run.storage)
    await run.finish(w)
    expect(w.chart.getState().indicators?.map((i) => i.indicatorId)).toEqual(['rsi'])
    expect(run.report()).toEqual({
      customJs: 'off',
      dropped: [
        { id: 'ema', reason: 'custom_js_off', file: 'my_ema.js' },
        { id: 'openscript:rsi_div', reason: 'unknown_study', file: 'rsi_div.oscript' },
        { id: 'vwap_bands', reason: 'custom_js_off', file: 'vwap_bands.js' },
        { id: 'oi_feed', reason: 'custom_js_off', file: 'oi_feed.js' },
      ],
    })
    // a registration that fails outright is nothing registered, never a failed page
    const failed = await startSetup({
      setup: fixtureSetup(),
      bridged: storage,
      register: () => Promise.reject(new Error('no')),
    })
    expect(failed.report().customJs).toBe('off')
  })
})
