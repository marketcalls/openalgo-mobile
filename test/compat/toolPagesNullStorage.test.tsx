/**
 * @jest-environment <rootDir>/test/helpers/jsdomNodeEnv.js
 */
// Plan F's pages on Android's WebView, whose localStorage is null (@expo/dom-webview never turns
// DOM storage on): a persisted store's first write threw inside tool.init on every device (CI run
// 46091731232, ruling 15a). toolPagesF.test.tsx runs the pages with jsdom's working storage, so it
// cannot see that; scripts/check-dom-export.mjs does on the exported bundles, one tool per entry.
// Here localStorage is null before any entry module loads, as on the device, and each plan F page
// (Strike Profile and Straddle included, which the export check does not open) is told tool.init
// as native tells it and must say toolReady with no error. Its requests are left unanswered: what
// is checked is the prelude's stand-in, the stores' seeding and the shell's first render.
// OI Profile and Straddle PnL are left out: the owner removes both from 0.2.0.
import { TextDecoder, TextEncoder } from 'node:util'
import { act, createElement, type ReactElement } from 'react'
import {
  type DomToNative,
  type JSONValue,
  TOOL_TOPICS,
  type ToolDomProps,
  type ToolInit,
  type ToolPageId,
} from '~/dom/bridge/protocol'
import { isMemoryStorage } from '~/dom/web/memoryStorage'
import { brokerCaps } from '~/market/brokers/seed'

jest.mock('~/dom/tools/tool.css', () => ({}))
jest.mock('~/dom/tools/options.phone.css', () => ({}))
jest.mock('~/dom/tools/series.phone.css', () => ({}))
jest.mock('~/dom/tools/volsurface.phone.css', () => ({}))
jest.mock('~/dom/tools/strategy.phone.css', () => ({}))
jest.mock('~/dom/tools/strategy-portfolio.phone.css', () => ({}))
jest.mock('openalgo-charts/indicators', () => ({}))
jest.mock('plotly.js/lib/core', () => ({
  react: jest.fn(async () => undefined),
  newPlot: jest.fn(async () => undefined),
  register: jest.fn(),
  purge: jest.fn(),
  Plots: { resize: jest.fn() },
}))
jest.mock('plotly.js/lib/surface', () => ({}))
jest.mock('plotly.js/lib/heatmap', () => ({}))

// What Android's WebView has, before any entry (and so its prelude) evaluates.
Object.defineProperty(window, 'localStorage', { configurable: true, get: () => null })

Object.assign(globalThis, { TextEncoder, TextDecoder })
window.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver
Element.prototype.scrollIntoView ??= () => {}

type Entry = (p: ToolDomProps & { bridge: (m: JSONValue) => Promise<JSONValue> }) => ReactElement
// required after the line above, never imported (an import would load before it)
const ENTRY_OF = {
  strikeprofile: require('~/dom/tools/OptionToolsDom').default as Entry,
  volsurface: require('~/dom/tools/VolSurfaceDom').default as Entry,
  ivchart: require('~/dom/tools/SeriesToolsDom').default as Entry,
  straddle: require('~/dom/tools/SeriesToolsDom').default as Entry,
  strategybuilder: require('~/dom/tools/StrategyBuilderDom').default as Entry,
  'strategybuilder-portfolio': require('~/dom/tools/StrategyPortfolioDom').default as Entry,
} satisfies Partial<Record<ToolPageId, Entry>>
type Page = keyof typeof ENTRY_OF
const { createRoot } = require('react-dom/client') as {
  createRoot(container: Element): { render(node: ReactElement): void; unmount(): void }
}

type Win = typeof window & {
  ReactNativeWebView?: { postMessage: jest.Mock }
  _domRefProxy?: { deliver(x: unknown[]): void }
  IS_REACT_ACT_ENVIRONMENT?: boolean
}
const win = window as Win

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

beforeAll(() => {
  win.IS_REACT_ACT_ENVIRONMENT = true
})
beforeEach(() => {
  win.ReactNativeWebView = { postMessage: jest.fn() }
  // the CSP probe's blocked image reports its violation, as the WebView's policy does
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
  jest
    .spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockImplementation((() => canvas2d()) as unknown as HTMLCanvasElement['getContext'])
  window.scrollTo = jest.fn() as unknown as typeof window.scrollTo
})
afterEach(() => {
  jest.restoreAllMocks()
  delete win.ReactNativeWebView
  delete win._domRefProxy
  document.documentElement.removeAttribute('data-oa-tool')
})

const wait = (ms: number) => act(async () => new Promise((r) => setTimeout(r, ms)))

test('the prelude put its in-memory stand-in where Android has no localStorage', () => {
  expect(isMemoryStorage(window.localStorage)).toBe(true)
})

test.each(Object.keys(ENTRY_OF) as Page[])(
  '%s: with localStorage null, tool.init gets toolReady and no error',
  async (page) => {
    const events: Array<Extract<DomToNative, { kind: 'event' }>> = []
    const uncaught: string[] = []
    const onError = (e: ErrorEvent) => uncaught.push(String(e.error?.message ?? e.message))
    window.addEventListener('error', onError)
    // the page's requests wait; its events are kept
    const bridge = async (m: JSONValue): Promise<JSONValue> => {
      const msg = m as DomToNative
      if (msg.kind === 'event') events.push(msg)
      if (msg.kind === 'request') return new Promise<JSONValue>(() => {})
      return { status: 202, body: null } as never
    }
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => {
      root.render(
        createElement(ENTRY_OF[page], { scheme: 'dark', page, reduceMotion: true, bridge }),
      )
    })
    await wait(50)
    expect(events.map((e) => e.name)).toContain('loaded')
    const init: ToolInit = {
      page,
      seed: { broker: 'zerodha', capabilities: brokerCaps('zerodha', '2.0.3.5') },
    }
    const pushes: unknown[] = [{ kind: 'push', topic: TOOL_TOPICS.init, payload: init }]
    if (page === 'volsurface')
      pushes.push({ kind: 'push', topic: 'tool.surfaceMode', payload: 'map' })
    await act(async () => win._domRefProxy?.deliver(pushes))
    const end = Date.now() + 10_000
    while (!events.some((e) => e.name === 'toolReady') && Date.now() < end) await wait(50)
    await wait(300)
    expect(events.filter((e) => e.name === 'toolReady').map((e) => e.info.page)).toEqual([page])
    expect(events.filter((e) => e.name === 'error')).toEqual([])
    expect(uncaught).toEqual([])
    // the stores wrote to the stand-in, never to a null storage
    expect(isMemoryStorage(window.localStorage)).toBe(true)
    window.removeEventListener('error', onError)
    await act(async () => root.unmount())
    container.remove()
  },
  60_000,
)
