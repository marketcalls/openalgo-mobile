/**
 * @jest-environment <rootDir>/test/helpers/jsdomNodeEnv.js
 */
// The eight plan F pages in jsdom over the real native gateway and the mock, as toolPages.test.tsx
// holds plan E's ten: the page's own requests go through the in-memory bridge to the router that
// useToolGateway builds (test/helpers/toolGateway.ts), which answers the session routes on the
// phone from /api/v1 and the phone's own Strategy Portfolio. jsdom stands in for the WebView
// (Plotly and the canvas are stubbed); the pages are loaded through typed require(), never a
// static import. The second half holds each page's phone stylesheet to its selector contract
// (ux-bar T15F-01, G19).
import { TextDecoder, TextEncoder } from 'node:util'
import { act, createElement, type ReactElement } from 'react'
import { useConnection } from '~/core/services/connection'
import {
  type DomReply,
  type DomToNative,
  type JSONValue,
  TOOL_TOPICS,
  type ToolDomProps,
  type ToolInit,
  type ToolPageId,
} from '~/dom/bridge/protocol'
import { CANCELLED_COPY } from '~/dom/gateway/heldWrites'
import { PassThroughSchema } from '~/dom/gateway/toolAllowlist'
import { createWsEmulation, MAX_TOOL_SYMBOLS } from '~/dom/gateway/wsEmulation'
import { brokerCaps } from '~/market/brokers/seed'
import { BasketReplySchema, basketBody, parseHeldBasket } from '~/market/orders/basket'
import { type App, apiCalls, makeApp, sleep, until } from '../helpers/compatApp'
import { cssText, type EntryName, matches, rulesFor } from '../helpers/cssContract'
import { type MockServerProcess, startMockServerProcess } from '../helpers/mockServer'
import { type ToolGateway, toolGateway } from '../helpers/toolGateway'

jest.mock('~/dom/tools/tool.css', () => ({}))
jest.mock('~/dom/tools/options.phone.css', () => ({}))
jest.mock('~/dom/tools/series.phone.css', () => ({}))
jest.mock('~/dom/tools/volsurface.phone.css', () => ({}))
jest.mock('~/dom/tools/strategy.phone.css', () => ({}))
jest.mock('~/dom/tools/strategy-portfolio.phone.css', () => ({}))
// openalgo-charts needs a canvas: the strategy chart's widget is a plain holder.
jest.mock('openalgo-charts/indicators', () => ({}))
// Plotly draws nothing in jsdom (the pages' 2D plot is jest.compat.config.js's stub).
jest.mock('plotly.js/lib/core', () => ({
  react: jest.fn(async () => undefined),
  newPlot: jest.fn(async () => undefined),
  register: jest.fn(),
  purge: jest.fn(),
  Plots: { resize: jest.fn() },
}))
jest.mock('plotly.js/lib/surface', () => ({}))
jest.mock('plotly.js/lib/heatmap', () => ({}))

Object.assign(globalThis, { TextEncoder, TextDecoder })
/** A 2D context stand-in: every method a no-op that returns one more such thing. */
function canvas2d(): Record<string, unknown> {
  const noop: unknown = new Proxy(() => noop, {
    get: (_t, k) => (k === 'width' ? 0 : typeof k === 'symbol' ? () => 0 : noop),
    apply: () => noop,
  })
  return new Proxy(
    { measureText: () => ({ width: 0 }), getExtension: () => ({ loseContext: () => {} }) },
    {
      get: (t, k) =>
        k in t
          ? (t as Record<string | symbol, unknown>)[k]
          : typeof k === 'symbol'
            ? undefined
            : noop,
      set: () => true,
    },
  )
}
window.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver
Element.prototype.scrollIntoView ??= () => {}

type Entry = (p: ToolDomProps & { bridge: (m: JSONValue) => Promise<JSONValue> }) => ReactElement
const ENTRIES = {
  OptionToolsDom: require('~/dom/tools/OptionToolsDom').default as Entry,
  SeriesToolsDom: require('~/dom/tools/SeriesToolsDom').default as Entry,
  VolSurfaceDom: require('~/dom/tools/VolSurfaceDom').default as Entry,
  StrategyBuilderDom: require('~/dom/tools/StrategyBuilderDom').default as Entry,
  StrategyPortfolioDom: require('~/dom/tools/StrategyPortfolioDom').default as Entry,
} satisfies Partial<Record<EntryName, Entry>>
/** The eight pages plan F adds; plan E's ten have toolPages.test.tsx. */
type FPage = Extract<
  ToolPageId,
  | 'strikeprofile'
  | 'volsurface'
  | 'ivchart'
  | 'oiprofile'
  | 'straddle'
  | 'straddlepnl'
  | 'strategybuilder'
  | 'strategybuilder-portfolio'
>
const ENTRY_OF: Record<FPage, keyof typeof ENTRIES> = {
  strikeprofile: 'OptionToolsDom',
  oiprofile: 'OptionToolsDom',
  ivchart: 'SeriesToolsDom',
  straddle: 'SeriesToolsDom',
  straddlepnl: 'SeriesToolsDom',
  volsurface: 'VolSurfaceDom',
  strategybuilder: 'StrategyBuilderDom',
  'strategybuilder-portfolio': 'StrategyPortfolioDom',
}
const { createRoot } = require('react-dom/client') as {
  createRoot(container: Element): { render(node: ReactElement): void; unmount(): void }
}

type Win = typeof window & {
  ReactNativeWebView?: { postMessage: jest.Mock }
  _domRefProxy?: unknown
  IS_REACT_ACT_ENVIRONMENT?: boolean
}
const win = window as Win
const ACCEPTED = { status: 202, body: null }
/** The page's quotes reads: the gateway passes the server's body through unchanged (toolRoutes). */
const QUOTES = /^\/api\/v1\/(multi)?quotes$/

let mock: MockServerProcess | null = null
let app: App | null = null
const cleanups: Array<() => Promise<void>> = []
beforeAll(() => {
  win.IS_REACT_ACT_ENVIRONMENT = true
})
beforeEach(() => {
  win.ReactNativeWebView = { postMessage: jest.fn() }
  jest.spyOn(HTMLImageElement.prototype, 'src', 'set').mockImplementation((v: string) => {
    queueMicrotask(() =>
      document.dispatchEvent(
        Object.assign(new Event('securitypolicyviolation', { bubbles: true }), {
          blockedURI: v,
          effectiveDirective: 'img-src',
        }),
      ),
    )
  })
  // A WebView that draws WebGL, and a 2D canvas that takes every call: openalgo-charts' widget
  // paints on mount.
  jest
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockImplementation((() => canvas2d()) as unknown as HTMLCanvasElement['getContext'])
  window.scrollTo = jest.fn() as unknown as typeof window.scrollTo
})
afterEach(async () => {
  for (const c of cleanups.splice(0)) await c()
  jest.restoreAllMocks()
  delete win.ReactNativeWebView
  delete win._domRefProxy
  gateways.clear()
  app?.dispose()
  app = null
  await mock?.stop()
  mock = null
})

/** The mock and the app on it, once per test; a test may mount several pages on them in turn. */
async function startApp() {
  if (mock !== null && app !== null) return { mock, app }
  mock = await startMockServerProcess({ PROFILE: '2.0.3.5' })
  app = await makeApp(mock)
  await until(() => useConnection.getState().brokerSession === 'active', 3000, 'broker checked')
  await sleep(300)
  return { mock, app }
}

/** One gateway per page and test, so a test can seed what its page then reads. */
const gateways = new Map<FPage, ToolGateway>()
async function gatewayFor(page: FPage) {
  const { app } = await startApp()
  let gw = gateways.get(page)
  if (!gw) {
    // the default holds what the app holds (REVIEWABLE_WRITES)
    gw = toolGateway(app, page)
    gateways.set(page, gw)
  }
  return gw
}

/** The page mounted over the gateway: its requests answered by native over the mock. */
async function mountOver(page: FPage, o: { search?: string } = {}) {
  const { mock, app } = await startApp()
  const gw = await gatewayFor(page)
  const paths: string[] = []
  const sent: DomToNative[] = []
  /** Each quotes read the page made, with the reply it got. */
  const quotes: Array<{ path: string; body: JSONValue | undefined; reply: DomReply }> = []
  // the page's sockets, emulated over the app's own feed as the gateway does (design 7.7)
  const emulation = createWsEmulation({
    realtime: app.realtime,
    store: app.store,
    polling: app.polling,
    orderEvents: app.orderEvents,
    feedMode: () => 'live',
    whenPolling: 'fail',
    active: () => true,
    maxSymbols: MAX_TOOL_SYMBOLS,
    // held until the test next waits, which is inside act, so the page's updates are in its scope
    post: (m) => inbox.push(m),
  })
  cleanups.push(async () => {
    emulation.closeAll()
    inbox.length = 0
  })
  const bridge = async (m: JSONValue): Promise<JSONValue> => {
    const msg = m as DomToNative
    sent.push(msg)
    if (msg.kind === 'socket') {
      emulation.handle(msg)
      return ACCEPTED as never
    }
    if (msg.kind !== 'request') return ACCEPTED as never
    paths.push(`${msg.method} ${msg.path}`)
    const reply = await gw.send(msg.method, msg.path, {
      ...(msg.query ? { query: msg.query } : {}),
      ...(msg.body !== undefined ? { body: msg.body } : {}),
    })
    // a copy, as the page gets it over the bridge (JSON), before the page can touch it
    if (QUOTES.test(msg.path)) {
      quotes.push({ path: msg.path, body: msg.body, reply: structuredClone(reply) })
    }
    return reply as never
  }
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const render = (reduceMotion: boolean) =>
    act(async () => {
      root.render(
        createElement(ENTRIES[ENTRY_OF[page]], { scheme: 'dark', page, reduceMotion, bridge }),
      )
    })
  await render(false)
  let gone = false
  const unmount = async () => {
    if (gone) return
    gone = true
    await act(async () => root.unmount())
    container.remove()
    delete win._domRefProxy
    document.documentElement.removeAttribute('data-oa-tool')
  }
  cleanups.push(unmount)
  const init: ToolInit = {
    page,
    seed: {
      broker: 'zerodha',
      capabilities: brokerCaps('zerodha', app.caps.get()?.version ?? null),
    },
    ...(o.search === undefined ? {} : { search: o.search }),
  }
  await act(async () => {
    const script = document.createElement('script')
    script.textContent = `window._domRefProxy.deliver(${JSON.stringify([
      { kind: 'push', topic: TOOL_TOPICS.init, payload: init },
    ])})`
    document.body.append(script)
    script.remove()
  })
  return { mock, app, gw, paths, sent, quotes, unmount, render }
}

/** What the emulated sockets posted to the page, to be delivered inside act. */
const inbox: unknown[] = []
function deliverInbox() {
  const proxy = win._domRefProxy as { deliver(x: unknown[]): void } | undefined
  if (proxy && inbox.length > 0) proxy.deliver(inbox.splice(0))
}
const wait = (ms: number) =>
  act(async () => {
    deliverInbox()
    await new Promise((r) => setTimeout(r, ms))
    deliverInbox()
  })

const text = () => document.body.textContent ?? ''
async function waitFor(check: () => unknown, what: string, ms = 10_000, each?: () => void) {
  const end = Date.now() + ms
  while (!check()) {
    each?.()
    if (Date.now() > end) throw new Error(`${what}: not within ${ms} ms\n${text().slice(0, 400)}`)
    await wait(25)
  }
}

const q = <E extends Element = HTMLElement>(sel: string) => document.querySelector<E>(sel)
const qa = <E extends Element = HTMLElement>(sel: string, within: ParentNode = document) => [
  ...within.querySelectorAll<E>(sel),
]
const click = (el: Element | null | undefined) =>
  act(async () => {
    el?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  })
const button = (label: string) => qa('button').find((b) => b.textContent?.trim() === label) ?? null

/** Everything the mock saw that is not an /api/v1 endpoint: the app's own server probe only. */
const notApi = async (m: MockServerProcess) => {
  const { requests } = await m.stats()
  return Object.keys(requests).filter((k) => !(k in apiCalls(requests)))
}

test('Strike Profile renders its call and put walls from the on-device route', async () => {
  const { mock, paths } = await mountOver('strikeprofile')
  await waitFor(
    () => /C wall [\d,]{5,}/.test(text()) && /P wall [\d,]{5,}/.test(text()),
    'the walls',
    20_000,
  )
  expect(paths).toEqual(expect.arrayContaining(['POST /strikeprofile/api/profile-data']))
  // the walls are strikes of the mock's ladder
  expect(text()).toMatch(/C wall [\d,]{5,}/)
  expect(text()).toMatch(/P wall [\d,]{5,}/)
  expect(text()).toContain('4 of 4 expiries loaded')
  const seen = Object.keys(apiCalls((await mock.stats()).requests))
  expect(seen).toEqual(expect.arrayContaining(['optionchain', 'expiry']))
  // the on-device route read the chains; no session route went to the mock
  expect(await notApi(mock)).toEqual(['/auth/app-info', 'swagger.json'])
})

const STORED = {
  name: 'Short straddle',
  watchlist: 'mytrades',
  underlying: 'NIFTY',
  exchange: 'NFO',
  expiry: '01DEC26',
  legs: [
    {
      segment: 'OPTION',
      side: 'SELL',
      lots: 1,
      lotSize: 75,
      expiry: '01DEC26',
      strike: 24000,
      optionType: 'CE',
      price: 120,
      symbol: 'NIFTY01DEC2624000CE',
    },
  ],
}

/** A strategy whose only leg was closed at 80: its row is the rose one. */
const CLOSED = {
  ...STORED,
  name: 'Closed short call',
  legs: [{ ...STORED.legs[0], active: false, exitPrice: 80 }],
}

test('Strategy Portfolio lists a stored strategy; Open in builder posts the open intent to the builder entry', async () => {
  const gw = await gatewayFor('strategybuilder-portfolio')
  const saved = await gw.send('POST', '/api/strategy-portfolio', { body: STORED })
  expect(saved.status).toBe(200)
  const id = (saved.body as { item: { id: number } }).item.id
  const { mock, sent } = await mountOver('strategybuilder-portfolio')
  await waitFor(() => text().includes('Short straddle') && button('View'), 'the stored strategy')
  await click(button('View'))
  // another entry: native follows the open intent, and nothing moved in this entry
  const intents = sent.flatMap((m) => (m.kind === 'intent' ? [m.intent] : []))
  expect(intents).toEqual([{ type: 'open', path: '/strategybuilder', search: `load=${id}` }])
  expect(sent.filter((m) => m.kind === 'event' && m.name === 'toolRoute')).toEqual([])
  expect(text()).toContain('Short straddle')
  await settle(500)
  // the list is the phone's: not one request of it reached the mock
  expect(await notApi(mock)).toEqual(['/auth/app-info', 'swagger.json'])
  expect(Object.keys(apiCalls((await mock.stats()).requests))).not.toContain('strategy-portfolio')
})

// The numeric-string ruling (plan F final review): the gateway never turns a quote's strings into
// numbers, the page gets the server's body as it came (toolRoutes.ts), and the server's adapters
// send numbers, as the mock now does. So no shim converts here: what the page drew, it drew from
// the reply the server sent.
test("Strategy Portfolio's multiquotes reach the page as the server sent them, its prices numbers", async () => {
  const gw = await gatewayFor('strategybuilder-portfolio')
  await gw.send('POST', '/api/strategy-portfolio', { body: STORED })
  const { app } = await startApp()
  // What the server answered each pass-through quotes read: a deep copy taken before the gateway
  // gets the object, so a change it made in place would show.
  const served: unknown[] = []
  const call = app.api.call.bind(app.api)
  jest.spyOn(app.api, 'call').mockImplementation((async (...args: Parameters<typeof call>) => {
    const r = await call(...args)
    if ((args[0] === 'multiquotes' || args[0] === 'quotes') && args[2] === PassThroughSchema) {
      served.push(structuredClone(r))
    }
    return r
  }) as typeof app.api.call)
  const { quotes } = await mountOver('strategybuilder-portfolio')
  await waitFor(
    () => quotes.some((x) => x.path === '/api/v1/multiquotes') && text().includes('Short straddle'),
    'the snapshot',
    20_000,
  )
  await settle(800)
  expect(quotes.length).toBeGreaterThan(0)
  // each reply is the server's body, unchanged
  expect(quotes.map((x) => x.reply)).toEqual(served.map((body) => ({ status: 200, body })))
  // the server's numbers: the page's PriceCell calls toFixed on them
  const snapshot = quotes.find((x) => x.path === '/api/v1/multiquotes')?.reply.body as {
    results: Array<{ data?: Record<string, unknown> }>
  }
  expect(snapshot.results.length).toBeGreaterThan(0)
  for (const r of snapshot.results) expect(typeof r.data?.ltp).toBe('number')
  // and the page drew its row, not an error in its place
  expect(text()).toContain('Short straddle')
  expect(text()).not.toMatch(/Something went wrong|is not a function/)
})

// The whole held path against the mock (design 7.10, plan F RF 2): the real page's Execute, the
// gateway's hold, the review's confirm (HeldBasketSheet: begin, then one send), and the server's
// reply back to the page, which toasts its own success line.
test('Strategy Builder: Execute is held, the confirmed review sends it once, and the page shows the reply', async () => {
  const { mock, app, unmount } = await mountOver('strategybuilder')
  await waitFor(() => READY.strategybuilder.test(text()), 'the builder', 30_000)
  await addSpread()
  await click(button('Execute'))
  await waitFor(() => button('Execute (2)'), 'the execute dialog')
  await settle()
  const { held } = await gatewayFor('strategybuilder')
  const baskets = async () => apiCalls((await mock.stats()).requests).basketorder ?? 0
  const before = await baskets()
  await click(button('Execute (2)'))
  await waitFor(() => held.getState().current?.endpoint === 'basketorder', 'the held basket')
  const write = held.getState().current
  if (!write) throw new Error('no held basket')
  // nothing goes while the basket waits for its review
  await settle(300)
  expect(await baskets()).toBe(before)
  const spec = parseHeldBasket(write.body)
  if (!spec) throw new Error('the held basket did not parse')
  // Bull Call Spread: buy the lower call, sell the higher
  expect(spec.legs.map((l) => l.action)).toEqual(['BUY', 'SELL'])
  expect(held.begin(write.id)).toBe(true)
  const reply = await app.api.call('basketorder', basketBody(spec), BasketReplySchema)
  expect(reply.kind).toBe('basket')
  if (reply.kind !== 'basket') return
  await act(async () => held.settle(write.id, { status: 200, body: reply.raw }))
  // the page's own line for the server's reply (ExecuteBasketDialog)
  await waitFor(() => text().includes('Basket placed: 2/2 orders'), 'the page reply')
  expect(await baskets()).toBe(before + 1)
  expect(held.getState()).toEqual({ current: null, waiting: 0 })
  await unmount()
}, 120_000)

test('OI Profile renders on the first answer and shows the note as a toast', async () => {
  const gw = await gatewayFor('oiprofile')
  // the route answers the whole page: its early answer, whose note says what has not loaded
  const real = gw.send.bind(gw)
  const note =
    'Previous-day OI is still loading: the change shows for 3 of 40 contracts. Tap Refresh when the bar above says it has loaded.'
  jest.spyOn(gw, 'send').mockImplementation(async (method, path, x) => {
    const r = await real(method, path, x)
    if (path !== '/oiprofile/api/profile-data' || r.status !== 200) return r
    return { ...r, body: { ...(r.body as object), message: note } }
  })
  const { paths } = await mountOver('oiprofile')
  await waitFor(
    () => /OI Profile|Open Interest/i.test(text()) && q('[data-sonner-toast]'),
    'the toast',
    30_000,
  )
  expect(paths).toEqual(expect.arrayContaining(['POST /oiprofile/api/profile-data']))
  const toast = q('[data-sonner-toast]')
  expect(toast?.getAttribute('data-type')).toBe('warning')
  expect(toast?.textContent).toContain('Previous-day OI is still loading')
  // the page itself is drawn, the toast not in its place
  expect(qa('[data-slot="card"]').length).toBeGreaterThan(0)
})

// ---------------------------------------------------------------------------------------------
// T15F-01: the selector contract. Each entry's stylesheets are injected, the page rendered over the
// gateway in each named state, and every rule tagged `@pages <id>` (G19) must match at least one
// element on that page in one of its states. Rules tagged `none` render in no state.
// ---------------------------------------------------------------------------------------------

type Rule = ReturnType<typeof rulesFor>[number]
function contractFor(page: FPage) {
  const rules = rulesFor(ENTRY_OF[page], page)
  const hit = new Set<Rule>()
  return {
    rules,
    scan() {
      for (const r of rules) {
        if (!hit.has(r) && r.selectors.some((s) => matches(document, s))) hit.add(r)
      }
    },
    unmatched: () =>
      rules.filter((r) => !hit.has(r)).map((r) => `${r.file}: ${r.selectors.join(' | ')}`),
  }
}
function injectCss(entry: keyof typeof ENTRIES) {
  const style = document.createElement('style')
  style.dataset.contract = entry
  style.textContent = cssText(entry)
  document.head.append(style)
  cleanups.push(async () => style.remove())
}

const press = (el: Element | null | undefined) =>
  act(async () => {
    el?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))
  })
const key = (el: Element | Document | null | undefined, k: string) =>
  act(async () => {
    el?.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
  })
const closeLayer = () => key(document, 'Escape')
const settle = (ms = 400) => wait(ms)
const tile = (name: string) =>
  qa('h4')
    .find((h) => h.textContent === name)
    ?.closest('button') ?? null

/**
 * A button pressed until `done`: a page's first presses can come before its pickers are set (an
 * effect fills them after the lists arrive), and a press with nothing chosen does nothing.
 */
async function pressUntil(label: string, done: () => unknown, what: string, ms = 90_000) {
  const end = Date.now() + ms
  while (!done()) {
    if (Date.now() > end) throw new Error(`${what}: not within ${ms} ms\n${text().slice(0, 400)}`)
    const b = button(label)
    if (b && !b.hasAttribute('disabled')) await click(b)
    await waitFor(done, what, 4_000).catch(() => {})
  }
}

/** What each page shows once its first data is in. */
const READY: Record<FPage, RegExp> = {
  strikeprofile: /C wall [\d,]{5,}/,
  oiprofile: /Candles/,
  ivchart: /ATM Strike/,
  straddle: /Synthetic Fut/,
  straddlepnl: /Simulate/,
  volsurface: /Load Surface/,
  strategybuilder: /Lot Size\d+/,
  'strategybuilder-portfolio': /Short straddle/,
}

/** An option page's pickers: popovers and selects each opened and closed in turn. */
/** The crosshair readout as the page leaves it after a move (inline display, left and top). */
function showTooltip(id: string) {
  const tip = q(`[data-testid="${id}"]`)
  if (!tip) throw new Error(`the page has no ${id}`)
  tip.style.cssText = 'display: block; left: 212px; top: 140px'
  // its rows, which the page writes into it on a move
  tip.innerHTML =
    '<div class="flex justify-between gap-4"><span>Spot</span><span>24000</span></div>'.repeat(6)
}

async function openLayers(scan: () => void) {
  for (const trigger of qa('[data-slot="popover-trigger"]')) {
    await click(trigger)
    await settle()
    scan()
    await closeLayer()
    await settle()
  }
  for (const trigger of qa('[data-slot="select-trigger"]').slice(0, 3)) {
    await key(trigger, 'Enter')
    await settle()
    scan()
    await closeLayer()
    await settle()
  }
}

/** The builder's first template, through its dialog: two legs in the page. */
async function addSpread(scan: () => void = () => {}) {
  await click(tile('Bull Call Spread'))
  await waitFor(() => q('[data-slot="dialog-content"]'), 'the template dialog')
  await settle(1500)
  scan()
  await click(button('Add Strategy'))
  await waitFor(() => q('li.group'), 'the legs', 30_000)
  await settle(1500)
}

/** One page, its states in turn, the contract scanned in each. */
const STATES: Record<FPage, (scan: () => void) => Promise<void>> = {
  strikeprofile: async (scan) => {
    await openLayers(scan)
  },
  oiprofile: async (scan) => {
    await waitFor(
      () => !text().includes('Loading OI Profile data'),
      'the first answer',
      40_000,
      scan,
    )
    scan()
    await openLayers(scan)
  },
  ivchart: async (scan) => {
    await openLayers(scan)
  },
  straddle: async (scan) => {
    await waitFor(() => text().includes('Straddle Price'), 'the straddle', 40_000, scan)
    await settle(800)
    scan()
    // the crosshair readout shown
    showTooltip('straddle-tooltip')
    scan()
    await openLayers(scan)
  },
  straddlepnl: async (scan) => {
    scan()
    await pressUntil('Simulate', () => q('table'), 'the simulation')
    await settle(500)
    scan()
    // the crosshair readout shown
    showTooltip('straddle-pnl-tooltip')
    scan()
    await openLayers(scan)
  },
  volsurface: async (scan) => {
    await pressUntil('Load Surface', () => q('#oa-tool [data-slot="badge"]'), 'the surface', 60_000)
    await settle(500)
    scan()
    for (const label of ['Map', '3D']) {
      await click(button(label))
      await settle()
      scan()
    }
    await openLayers(scan)
  },
  strategybuilder: async (scan) => {
    scan()
    await addSpread(scan)
    scan()
    // the edit dialog of a leg, with its delete
    await click(q('[aria-label="Edit position"]'))
    await waitFor(() => q('[data-slot="dialog-content"]'), 'the edit dialog')
    await settle()
    scan()
    await closeLayer()
    await settle()
    // the execute dialog: its rows, then a confirm that native holds and the trader declines
    await click(button('Execute'))
    await waitFor(() => button('Execute (2)'), 'the execute dialog')
    await settle()
    scan()
    // a price of 0 is outside the tick range: the row says so (an alert)
    const price = q<HTMLInputElement>('input[aria-label^="Limit price for"]') as HTMLInputElement
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    await act(async () => {
      set?.call(price, '0')
      price.dispatchEvent(new Event('input', { bubbles: true }))
      price.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    })
    await settle()
    scan()
    expect(q('[role="alert"]')?.textContent).toMatch(/price is outside the supported tick range/)
    await act(async () => {
      set?.call(price, '120')
      price.dispatchEvent(new Event('input', { bubbles: true }))
      price.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    })
    await settle()
    // the basket goes to native, which holds it for review; the trader says no (T15F-02)
    const held = (await gatewayFor('strategybuilder')).held
    await click(button('Execute (2)'))
    await waitFor(() => held.getState().current?.endpoint === 'basketorder', 'the held basket')
    await act(async () => held.cancelAll())
    await waitFor(() => q('[data-sonner-toast]'), 'the cancel toast')
    scan()
    // the page's own sentence is the one the phone gave: no HTTP status text
    expect(q('[data-sonner-toast]')?.textContent).toContain(CANCELLED_COPY)
    expect(document.body.textContent).not.toMatch(/status code/i)
    await closeLayer()
    await settle()
    for (const tab of ['Payoff', 'Greeks', 'P&L', 'Strategy Chart', 'Multi Strike OI']) {
      const t = qa('[data-slot="tabs-trigger"]').find((b) => b.textContent?.trim() === tab)
      await press(t)
      await settle(1500)
      scan()
      // the P&L table's rows are seven cells, which the phone stylesheet's nth-child guards read
      if (tab === 'P&L') {
        const rows = qa('[id$="-content-pnl"] tbody tr')
        expect(rows.length).toBeGreaterThan(0)
        expect(rows.map((r) => r.children.length)).toEqual(rows.map(() => 7))
      }
    }
  },
  'strategybuilder-portfolio': async (scan) => {
    scan()
    // the live pill, once the emulated socket is subscribed
    await waitFor(() => text().includes('Live'), 'the stream', 20_000, scan)
    for (const row of qa('li [role="button"][aria-expanded]')) {
      await click(row)
      await settle()
      scan()
    }
    expect(qa('li table')).toHaveLength(3)
    // a leg is eight cells, which the phone stylesheet's nth-child guards read
    const legs = qa('li > .border-t > table tbody tr')
    expect(legs.map((r) => r.children.length)).toEqual(legs.map(() => 8))
  },
}

test.each(Object.keys(ENTRY_OF) as FPage[])(
  '%s: every rule tagged for it matches an element in some state (T15F-01)',
  async (page) => {
    const c = contractFor(page)
    expect(c.rules.length).toBeGreaterThan(0)
    if (page === 'strategybuilder-portfolio') {
      const gw = await gatewayFor(page)
      await gw.send('POST', '/api/strategy-portfolio', { body: STORED })
      await gw.send('POST', '/api/strategy-portfolio', { body: CLOSED })
      await gw.send('POST', '/api/strategy-portfolio', { body: { ...STORED, name: 'Third' } })
    }
    const { unmount, render } = await mountOver(page)
    injectCss(ENTRY_OF[page])
    await waitFor(() => READY[page].test(text()), `${page} ready`, 30_000, c.scan)
    c.scan()
    await STATES[page](c.scan)
    // the phone asks for reduced motion
    await render(true)
    c.scan()
    expect(c.unmatched().map((u) => u.replace(/\s+/g, ' '))).toEqual([])
    await unmount()
  },
  180_000,
)

test("Strategy Builder's Save dialog shows the phone's sentence for a refused save (T15F-02)", async () => {
  const { unmount } = await mountOver('strategybuilder')
  await waitFor(() => READY.strategybuilder.test(text()), 'the builder', 30_000)
  await addSpread()
  await click(button('Save Strategy'))
  await waitFor(() => q('[data-slot="dialog-content"] input'), 'the save dialog')
  const input = q<HTMLInputElement>('[data-slot="dialog-content"] input') as HTMLInputElement
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  await act(async () => {
    set?.call(input, 'x'.repeat(121))
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await click(button('Save'))
  // the 400 body's sentence, as the blueprint words it, and the dialog stays for another name
  await waitFor(() => text().includes('name too long (max 120 chars)'), 'the refusal')
  expect(q('[data-slot="dialog-content"]')).not.toBeNull()
  await unmount()
}, 120_000)
