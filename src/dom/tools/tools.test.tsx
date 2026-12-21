// The tool DOM pages (design 7.7, 7.8): seven 'use dom' entries on one provider shell, those whose
// pages use no router or query hook on its bare option (no router, no query client; ruling 12a).
// The "dom" project runs the real web pages in jsdom over a fake bridge, as the WebView runs them
// over DomHost; only Plotly's drawing (`@/lib/Plot2D`, and the core Vol Surface's Plot3D draws
// with) and openalgo-charts' canvas are stubbed. The page is on jsdom's http
// origin, not file://, only because jsdom gives a file:// page no localStorage; every request
// resolves against DOM_ORIGIN either way (dom/web/request.ts).
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { TextDecoder, TextEncoder } from 'node:util'
import { act, createElement, type ReactElement, type ReactNode } from 'react'
import {
  type BrokerCapsJson,
  type DomEvent,
  type DomReply,
  type DomRequest,
  type DomToNative,
  type JSONValue,
  NATIVE_KEY,
  TOOL_TOPICS,
  type ToolDomProps,
  type ToolInit,
  type ToolIntent,
  type ToolPageId,
} from '~/dom/bridge/protocol'
import { tokens } from '~/ui/v3-tokens'
import type { PageSet } from './pages'

jest.mock('./tool.css', () => ({}))
jest.mock('./options.phone.css', () => ({}))
jest.mock('./portfolio.phone.css', () => ({}))
jest.mock('./rotation.phone.css', () => ({}))
jest.mock('./series.phone.css', () => ({}))
jest.mock('./volsurface.phone.css', () => ({}))
jest.mock('./strategy.phone.css', () => ({}))
jest.mock('./strategy-portfolio.phone.css', () => ({}))
// Plotly draws nothing in jsdom: the core is a recorder (what reaches it, under the entries'
// wrappers, is mockPlotly's), the 2D page's Plot a div with its style. Vol Surface's Plot3D is the
// real react-plotly component over this core; its surface and heatmap traces are not loaded.
const mockPlotly = {
  react: jest.fn(async (..._a: unknown[]) => undefined),
  newPlot: jest.fn(async (..._a: unknown[]) => undefined),
}
jest.mock('plotly.js/lib/core', () => ({
  react: (...a: unknown[]) => mockPlotly.react(...a),
  newPlot: (...a: unknown[]) => mockPlotly.newPlot(...a),
  register: jest.fn(),
  purge: jest.fn(),
  Plots: { resize: jest.fn() },
}))
jest.mock('plotly.js/lib/surface', () => ({}))
jest.mock('plotly.js/lib/heatmap', () => ({}))
jest.mock('@/lib/Plot2D', () => {
  const { createElement: h } = require('react') as typeof import('react')
  return {
    __esModule: true,
    default: (p: { style?: object; data?: unknown[] }) =>
      h('div', { 'data-testid': 'plot', 'data-traces': p.data?.length ?? 0, style: p.style }),
  }
})
// openalgo-charts needs a canvas; the report's line chart is a plain holder here.
jest.mock('@/components/portfolio/PortfolioLineChart', () => {
  const { createElement: h } = require('react') as typeof import('react')
  return { PortfolioLineChart: () => h('div', { role: 'application' }) }
})

// What every WebView has and jsdom does not: TextEncoder (react-router makes one as it loads), and
// ResizeObserver and scrollIntoView (Radix's popper and cmdk's list, once a picker opens).
Object.assign(globalThis, { TextEncoder, TextDecoder })
window.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver
Element.prototype.scrollIntoView ??= () => {}

// Before any frontend store loads: this WebView's web build last ran in analyzer mode, light, with
// a colour theme. The stores rehydrate from it as they load, as on the web (themeStore.ts:176-190).
localStorage.setItem(
  'openalgo-theme',
  JSON.stringify({ state: { mode: 'light', color: 'zinc', appMode: 'analyzer' }, version: 0 }),
)

type Entry = (p: ToolDomProps & { bridge: (m: JSONValue) => Promise<JSONValue> }) => ReactElement
const OptionToolsDom = require('./OptionToolsDom').default as Entry
const PortfolioToolsDom = require('./PortfolioToolsDom').default as Entry
const SectorRotationDom = require('./SectorRotationDom').default as Entry
const VolSurfaceDom = require('./VolSurfaceDom').default as Entry
const StrategyBuilderDom = require('./StrategyBuilderDom').default as Entry
const StrategyPortfolioDom = require('./StrategyPortfolioDom').default as Entry
const { adaptPlotly } = require('./plotlyTouch') as typeof import('./plotlyTouch')
const { TOOL_MARKER } = require('./marker') as typeof import('./marker')
const { useAuthStore } = require('@/stores/authStore') as {
  useAuthStore: { getState(): { apiKey: string | null; user: { broker: string | null } | null } }
}
const { useBrokerStore } = require('@/stores/brokerStore') as {
  useBrokerStore: { getState(): { capabilities: BrokerCapsJson | null; isLoaded: boolean } }
}
const { useThemeStore } = require('@/stores/themeStore') as {
  useThemeStore: { getState(): { mode: string; appMode: string } }
}

// The app has no @types/react-dom: the call this file makes, typed here.
const { createRoot } = require('react-dom/client') as {
  createRoot(container: Element): { render(node: ReactElement): void; unmount(): void }
}

const ACCEPTED: DomReply = { status: 202, body: null }
const ok = (body: JSONValue): DomReply => ({ status: 200, body })

/** A broker with BFO and no NFO: a page that rendered before the seed would ask for NFO. */
const CAPS: BrokerCapsJson = {
  broker_name: 'zerodha',
  broker_type: 'IN_stock',
  supported_exchanges: ['NSE', 'BSE', 'BFO', 'NSE_INDEX'],
  leverage_config: false,
}
const initFor = (page: ToolPageId, search?: string): ToolInit => ({
  page,
  seed: { broker: 'zerodha', capabilities: CAPS },
  ...(search === undefined ? {} : { search }),
})

const PAIN = [24000, 24100, 24200, 24300, 24400].map((strike, i) => ({
  strike,
  ce_pain: i,
  pe_pain: 4 - i,
  total_pain: 4,
  total_pain_cr: 4 + i,
}))
const MAX_PAIN = {
  status: 'success',
  underlying: 'SENSEX',
  spot_price: 24210.5,
  futures_price: null,
  atm_strike: 24200,
  max_pain_strike: 24200,
  lot_size: 20,
  pcr_oi: 1.1,
  pcr_volume: 0.9,
  expiry_date: '04DEC26',
  pain_data: PAIN,
}

/** The thin reply the T4 mock serves (dev/mock-server/tools.mjs toolReply). */
const THIN_BACKTEST = {
  status: 'success',
  meta: {
    symbols: ['NIFTYBEES', 'GOLDBEES'],
    target_weights: { NIFTYBEES: 60, GOLDBEES: 40 },
    rule: 'never',
    drift_band: 0,
    cost_bps: 0,
    slippage: 0,
    initial_capital: 100_000,
    sessions: 0,
    source: 'api',
    start: '2021-11-27',
    end: '2026-11-27',
    benchmark: 'NIFTY',
    risk_free_rate: 0,
    total_return_basis: 'price',
    data_warnings: {},
  },
  equity: [],
  benchmark_equity: [],
  metrics: {},
}
/**
 * The full BacktestResponse the mock serves (dev/mock-server/toolReports.mjs, T15-02): every tab of
 * the real report renders from it, so the shell's routing tests run the real page.
 */
const { backtestReport } = require('../../../dev/mock-server/toolReports.mjs') as {
  backtestReport(body: object): typeof THIN_BACKTEST
}
const BACKTEST = backtestReport({
  holdings: [
    { symbol: 'NIFTYBEES', exchange: 'NSE', weight: 60 },
    { symbol: 'GOLDBEES', exchange: 'NSE', weight: 40 },
  ],
  start_date: '2021-11-27',
  end_date: '2026-11-27',
  benchmark: 'NIFTY',
  source: 'api',
})

/** frontend api/sector-rotation.ts RotationOptions and RotationResult, one sector on the map. */
const ROTATION_OPTIONS = {
  benchmarks: [{ symbol: 'NIFTY', exchange: 'NSE_INDEX', label: 'Nifty 50' }],
  timeframes: ['daily', 'weekly'],
  exchanges: ['NSE', 'NSE_INDEX'],
  max_instruments: 40,
  sectors: [{ symbol: 'NIFTYIT', exchange: 'NSE_INDEX', label: 'IT' }],
  optional_sectors: [],
  max_tail: 20,
}
const ROTATION = {
  benchmark: 'NIFTY',
  benchmark_exchange: 'NSE_INDEX',
  benchmark_label: 'Nifty 50',
  timeframe: 'daily',
  source: 'api',
  as_of: '2026-11-26',
  max_tail: 20,
  instruments: [
    {
      symbol: 'NIFTYIT',
      exchange: 'NSE_INDEX',
      label: 'IT',
      quadrant: 'leading',
      rs_ratio: 101.2,
      rs_momentum: 100.6,
      bars_in_quadrant: 3,
      tail: [
        { date: '2026-11-24', rs_ratio: 100.4, rs_momentum: 99.8 },
        { date: '2026-11-25', rs_ratio: 100.8, rs_momentum: 100.2 },
        { date: '2026-11-26', rs_ratio: 101.2, rs_momentum: 100.6 },
      ],
    },
  ],
  unavailable: [],
}

type Answer = (m: DomToNative) => DomReply | Promise<DomReply> | undefined
const isReq = (m: DomToNative, path: string): m is DomRequest =>
  m.kind === 'request' && m.path === path

/** What native answers for these pages: the startup routes, the pickers, the tool routes. */
function standard(m: DomToNative): DomReply {
  if (m.kind !== 'request') return ACCEPTED
  switch (m.path) {
    case '/auth/csrf-token':
      return ok({ csrf_token: 'native' })
    case '/search/api/underlyings':
      return ok({ status: 'success', underlyings: ['SENSEX', 'BANKEX'] })
    case '/search/api/expiries':
      return ok({ status: 'success', expiries: ['04-DEC-26', '11-DEC-26'] })
    case '/oitracker/api/maxpain':
      return ok(MAX_PAIN)
    case '/api/v1/portfolio/benchmarks':
      return ok({ status: 'success', data: [{ symbol: 'NIFTY', exchange: 'NSE_INDEX' }] })
    case '/api/v1/portfolio/backtest':
      return ok(BACKTEST)
    default:
      return { status: 404, body: { status: 'error', message: 'Not found' } }
  }
}

type Win = typeof window & {
  ReactNativeWebView?: { postMessage: jest.Mock }
  _domRefProxy?: { deliver?: unknown }
  IS_REACT_ACT_ENVIRONMENT?: boolean
}
const win = window as Win

/** Runs `code` as expo's wrapper does with injectJavaScript: a script in the page. */
function inject(code: string) {
  const script = document.createElement('script')
  script.textContent = code
  document.body.append(script)
  script.remove()
}

async function waitFor(check: () => unknown, ms = 4000): Promise<void> {
  const until = Date.now() + ms
  while (!check()) {
    if (Date.now() > until) throw new Error('waitFor timed out')
    await act(() => new Promise((r) => setTimeout(r, 10)))
  }
}

const mounted: Array<() => Promise<void>> = []

async function mountTool(
  Dom: Entry,
  o: {
    page: ToolPageId
    answer?: Answer
    scheme?: 'dark' | 'light'
    reduceMotion?: boolean
    search?: string
  },
) {
  const sent: DomToNative[] = []
  const bridge = async (m: JSONValue): Promise<JSONValue> => {
    const msg = m as DomToNative
    sent.push(msg)
    return (await o.answer?.(msg)) ?? standard(msg)
  }
  const container = document.createElement('div')
  container.id = 'root'
  document.body.append(container)
  const root = createRoot(container)
  const render = (scheme: 'dark' | 'light', reduceMotion = o.reduceMotion ?? false) =>
    act(async () => {
      root.render(createElement(Dom, { scheme, page: o.page, reduceMotion, bridge }))
    })
  await render(o.scheme ?? 'dark')
  let gone = false
  const unmount = async () => {
    if (gone) return
    gone = true
    await act(async () => root.unmount())
    container.remove()
  }
  mounted.push(unmount)
  const events = () => sent.flatMap((m) => (m.kind === 'event' ? [m] : []))
  const intents = () => sent.flatMap((m) => (m.kind === 'intent' ? [m.intent] : []))
  const push = (topic: string, payload: JSONValue) =>
    act(async () =>
      inject(`window._domRefProxy.deliver(${JSON.stringify([{ kind: 'push', topic, payload }])})`),
    )
  return {
    sent,
    events,
    requests: (path: string) => sent.filter((m): m is DomRequest => isReq(m, path)),
    named: <N extends DomEvent['name']>(name: N) =>
      events().filter((e): e is Extract<DomEvent, { name: N }> => e.name === name),
    intents,
    push,
    init: () => push(TOOL_TOPICS.init, initFor(o.page, o.search)),
    rerender: render,
    unmount,
  }
}

const q = <E extends Element = HTMLElement>(sel: string) => document.querySelector<E>(sel)
const text = () => document.body.textContent ?? ''
/** Sets an input's value the way a keystroke does, so React's onChange runs. */
function type(input: HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  set?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}
const click = (el: Element | null) =>
  act(async () => {
    el?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  })
const button = (label: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label) ?? null

/** A violation as the WebView fires it at the document (SecurityPolicyViolationEvent). */
function violation(blockedURI: string, effectiveDirective = 'img-src') {
  const e = Object.assign(new Event('securitypolicyviolation', { bubbles: true }), {
    blockedURI,
    effectiveDirective,
  })
  document.dispatchEvent(e)
}

/** A root page that throws as it renders. */
function BrokenPage(): never {
  throw new Error(`boom ${'x'.repeat(300)}`)
}
/** Root pages that call the hooks only ToolShell's providers serve. */
function RouterHookPage() {
  ;(require('react-router') as typeof import('react-router')).useNavigate()
  return 'hooked'
}
/** A button that follows a link with react-router, as Strategy Builder and Portfolio do. */
function LinkButton({ to, label }: { to: string; label: string }) {
  const navigate = (require('react-router') as typeof import('react-router')).useNavigate()
  return createElement('button', { type: 'button', onClick: () => navigate(to) }, label)
}
/** A root page that reads its location and query, as Strategy Builder reads ?load=<id>. */
function SearchPage() {
  const router = require('react-router') as typeof import('react-router')
  const { pathname } = router.useLocation()
  const [params] = router.useSearchParams()
  return `${pathname} load=${params.get('load')}`
}
function QueryHookPage() {
  ;(require('@tanstack/react-query') as typeof import('@tanstack/react-query')).useQueryClient()
  return 'hooked'
}

/** The default shell, its router-only option and its bare option. */
const SHELLS = ['ToolShell', 'RouterToolShell', 'BareToolShell'] as const
const shellOf = (name: (typeof SHELLS)[number]) =>
  name === 'ToolShell'
    ? (require('./shell') as typeof import('./shell')).ToolShell
    : name === 'RouterToolShell'
      ? (require('./routerShell') as typeof import('./routerShell')).RouterToolShell
      : (require('./shellCore') as typeof import('./shellCore')).BareToolShell

/** A shell with one root page at /oitracker (or `pages`) and a recording host. */
async function mountShell(
  name: (typeof SHELLS)[number],
  Page: () => ReactNode,
  o: { pages?: PageSet; search?: string } = {},
) {
  const sent: DomEvent[] = []
  const intents: ToolIntent[] = []
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () =>
    root.render(
      createElement(shellOf(name), {
        page: 'oitracker',
        pages: o.pages ?? { oitracker: { '/oitracker': Page } },
        seed: initFor('oitracker').seed,
        scheme: 'dark',
        search: o.search,
        host: {
          send: (e: DomEvent) => sent.push(e),
          intent: (i: ToolIntent) => intents.push(i),
          onPush: () => () => {},
        },
      }),
    ),
  )
  let gone = false
  const unmount = async () => {
    if (gone) return
    gone = true
    await act(async () => root.unmount())
    container.remove()
  }
  mounted.push(unmount)
  return { sent, intents, container, unmount }
}

/**
 * The packages a 'use dom' entry's bundle can hold: every import, re-export and require that its
 * app and frontend sources reach (`./`, `~/`, `@/`), followed as Metro follows them. A type-only
 * import is erased, so it is not followed. Packages are not walked into.
 */
function packagesReached(entryFile: string): Set<string> {
  const ts = require('typescript') as typeof import('typescript')
  const SRC = join(__dirname, '../..')
  const FRONTEND = join(__dirname, '../../../openalgo/frontend/src')
  const seen = new Set<string>()
  const packages = new Set<string>()
  // the frontend modules Metro resolves to the phone's stubs (metro.config.js), as jest maps them
  const ROOT = join(__dirname, '../../..')
  const stubs = new Map(
    Object.entries(
      (require('../../../jest.config.js') as { moduleNameMapper: Record<string, string> })
        .moduleNameMapper,
    )
      .filter(([, to]) => !to.includes('$'))
      .map(([re, to]) => [re.replace(/^\^|\$$/g, ''), to.replace('<rootDir>', ROOT)]),
  )
  const resolve = (from: string, spec: string): string => {
    const stub = stubs.get(spec)
    if (stub !== undefined) return stub
    const base = spec.startsWith('~/')
      ? join(SRC, spec.slice(2))
      : spec.startsWith('@/')
        ? join(FRONTEND, spec.slice(2))
        : join(dirname(from), spec)
    const file = ['', '.ts', '.tsx', '.js', '.jsx', '/index.ts', '/index.tsx', '/index.js']
      .map((ext) => base + ext)
      .find((f) => existsSync(f) && statSync(f).isFile())
    if (file === undefined) throw new Error(`${spec} (from ${from}) does not resolve`)
    return file
  }
  const specifiers = (file: string): string[] => {
    const src = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
    const out: string[] = []
    const walk = (node: import('typescript').Node) => {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        const c = node.importClause
        const named = c?.namedBindings
        const typeOnly =
          c !== undefined &&
          (c.isTypeOnly ||
            (c.name === undefined &&
              named !== undefined &&
              ts.isNamedImports(named) &&
              named.elements.length > 0 &&
              named.elements.every((e) => e.isTypeOnly)))
        if (!typeOnly) out.push(node.moduleSpecifier.text)
      } else if (
        ts.isExportDeclaration(node) &&
        !node.isTypeOnly &&
        node.moduleSpecifier !== undefined &&
        ts.isStringLiteral(node.moduleSpecifier)
      ) {
        out.push(node.moduleSpecifier.text)
      } else if (
        ts.isCallExpression(node) &&
        ((ts.isIdentifier(node.expression) && node.expression.text === 'require') ||
          node.expression.kind === ts.SyntaxKind.ImportKeyword)
      ) {
        const [arg] = node.arguments
        if (node.arguments.length === 1 && arg !== undefined && ts.isStringLiteral(arg))
          out.push(arg.text)
      }
      ts.forEachChild(node, walk)
    }
    walk(src)
    return out
  }
  const visit = (file: string) => {
    if (seen.has(file)) return
    seen.add(file)
    if (!/\.[jt]sx?$/.test(file)) return // a stylesheet or an asset
    for (const spec of specifiers(file)) {
      if (/^(\.|~\/|@\/)/.test(spec)) visit(resolve(file, spec))
      else
        packages.add(
          spec
            .split('/')
            .slice(0, spec.startsWith('@') ? 2 : 1)
            .join('/'),
        )
    }
  }
  visit(entryFile)
  return packages
}

beforeAll(() => {
  win.IS_REACT_ACT_ENVIRONMENT = true
})
beforeEach(() => {
  // The page runs inside the WebView: expo's hook takes its native path.
  win.ReactNativeWebView = { postMessage: jest.fn() }
  // An enforcing browser refuses the CSP probe's image with a violation.
  jest.spyOn(HTMLImageElement.prototype, 'src', 'set').mockImplementation((v: string) => {
    queueMicrotask(() => violation(v))
  })
  // A WebView that draws WebGL.
  jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({
    getExtension: () => ({ loseContext: () => {} }),
  })) as unknown as HTMLCanvasElement['getContext'])
  window.scrollTo = jest.fn() as unknown as typeof window.scrollTo
})
afterEach(async () => {
  for (const unmount of mounted.splice(0)) await unmount()
  jest.restoreAllMocks()
  delete win.ReactNativeWebView
  delete win._domRefProxy
})

test('the stores are seeded before the page renders: placeholder key, broker caps, dark mode', async () => {
  // The rehydrated analyzer theme put its class on <html> as the store loaded.
  expect(document.documentElement.classList.contains('analyzer')).toBe(true)
  let atFirst: object | null = null
  const page = await mountTool(OptionToolsDom, {
    page: 'maxpain',
    answer: (m) => {
      if (atFirst === null && isReq(m, '/search/api/underlyings')) {
        atFirst = {
          apiKey: useAuthStore.getState().apiKey,
          broker: useAuthStore.getState().user?.broker,
          caps: useBrokerStore.getState().capabilities,
          loaded: useBrokerStore.getState().isLoaded,
          theme: useThemeStore.getState(),
          html: [...document.documentElement.classList].sort(),
          dataTheme: document.documentElement.getAttribute('data-theme'),
          tool: document.documentElement.dataset.oaTool,
        }
      }
      return undefined
    },
  })
  expect(page.named('loaded')).toHaveLength(1)
  // nothing renders before tool.init
  expect(q('#oa-tool')).toBeNull()
  await page.init()
  await waitFor(() => page.requests('/oitracker/api/maxpain').length > 0)

  expect(atFirst).toEqual({
    apiKey: NATIVE_KEY,
    broker: 'zerodha',
    caps: CAPS,
    loaded: true,
    theme: expect.objectContaining({ mode: 'dark', appMode: 'live' }),
    html: ['dark'],
    dataTheme: null,
    tool: 'maxpain',
  })
  // Seeded before the first render: the page never asked for the fallback NFO.
  for (const r of page.requests('/search/api/underlyings'))
    expect(r.query).toEqual({ exchange: 'BFO' })
  expect(page.requests('/oitracker/api/maxpain')[0]?.body).toEqual({
    underlying: 'SENSEX',
    exchange: 'BFO',
    expiry_date: '04DEC26',
  })
  expect(document.title).toBe(TOOL_MARKER)
  expect(document.documentElement.dataset.oaEntry).toBe('oa-entry:src/dom/tools/OptionToolsDom.tsx')
})

test('the page renders at its route inside MemoryRouter; the results route renders after navigate', async () => {
  const page = await mountTool(PortfolioToolsDom, { page: 'portfolio-backtester' })
  await page.init()
  await waitFor(() => button('Analyze Portfolio'))

  const main = q('#oa-tool')
  expect(main?.tagName).toBe('MAIN')
  // T11-01: one full-width column with no gutter of its own (the page root carries the 16 px)
  expect(main?.className.split(' ')).toEqual(expect.arrayContaining(['w-full', 'min-w-0']))
  expect(main?.className).not.toMatch(/container|px-|py-/)
  const rootRoute = q('#oa-tool > [data-oa-route="root"]')
  expect(rootRoute?.children).toHaveLength(1)
  expect(main?.hasAttribute('data-oa-main')).toBe(true)
  expect(page.named('route').map((e) => e.path)).toEqual(['/portfolio-backtester'])

  await click(button('Analyze Portfolio'))
  await waitFor(() => text().includes('Backtest Report'))
  expect(page.requests('/api/v1/portfolio/backtest')).toHaveLength(1)
  expect(q('#oa-tool > [data-oa-route="extra"]')?.textContent).toContain('Backtest Report')
  expect(main?.hasAttribute('data-oa-main')).toBe(false)
  expect(page.named('route').map((e) => e.path)).toEqual([
    '/portfolio-backtester',
    '/portfolio-backtester/results',
  ])
})

test("each new route wakes the shell's helpers, as the report mounts after its builder", async () => {
  // the observer that marks the web's always-emerald Total Return as a loss lets go after 10 s
  // idle; a backtest that runs longer must still have its report marked (helpers.test.ts)
  const helpers = require('./helpers') as typeof import('./helpers')
  const real = helpers.installHelpers
  const wake = jest.fn()
  const spy = jest.spyOn(helpers, 'installHelpers').mockImplementation((w) => {
    const h = real(w)
    return {
      wake: () => {
        wake()
        h.wake()
      },
      dispose: h.dispose,
    }
  })
  try {
    const page = await mountTool(PortfolioToolsDom, { page: 'portfolio-backtester' })
    await page.init()
    await waitFor(() => button('Analyze Portfolio'))
    expect(spy).toHaveBeenCalledTimes(1)
    const before = wake.mock.calls.length
    await click(button('Analyze Portfolio'))
    await waitFor(() => text().includes('Backtest Report'))
    expect(wake.mock.calls.length).toBe(before + 1)
  } finally {
    spy.mockRestore()
  }
})

test('toolReady carries page, csp and webgl', async () => {
  const page = await mountTool(OptionToolsDom, { page: 'gex' })
  await page.init()
  await waitFor(() => page.named('toolReady').length > 0)
  expect(page.named('toolReady')).toEqual([
    { v: 1, kind: 'event', name: 'toolReady', info: { page: 'gex', csp: true, webgl: true } },
  ])
  // then the layout probe's first measure (ux-bar T11-03): jsdom lays nothing out, so 0
  await waitFor(() => page.named('layout').length > 0)
  expect(page.named('layout')).toEqual([{ v: 1, kind: 'event', name: 'layout', overflow: 0 }])
  // a second init changes nothing
  await page.init()
  await act(() => new Promise((r) => setTimeout(r, 50)))
  expect(page.named('toolReady')).toHaveLength(1)
  expect(q('#oa-tool')).not.toBeNull()
})

test('adaptPlotly turns off drag, zoom and the mode bar and keeps hover', () => {
  const react = jest.fn()
  const newPlot = jest.fn()
  const P = { react, newPlot }
  adaptPlotly(P)
  adaptPlotly(P) // once is enough: a second call wraps nothing again
  const gd = { clientWidth: 800 }
  const layout = Object.freeze({ hovermode: 'x unified', dragmode: 'zoom' })
  const config = Object.freeze({ displayModeBar: true, scrollZoom: true, displaylogo: false })
  const data = Object.freeze([Object.freeze({ type: 'bar', x: [0, 1], y: [1, 2] })])

  P.react(gd, { data, layout, config, frames: [] })
  P.newPlot(gd, data, layout, config)

  const [objGd, fig] = react.mock.calls[0] as [unknown, Record<string, Record<string, unknown>>]
  expect(objGd).toBe(gd)
  expect(fig.data).toBe(data)
  expect(fig.frames).toEqual([])
  for (const [l, c] of [
    [fig.layout, fig.config],
    [newPlot.mock.calls[0][2], newPlot.mock.calls[0][3]],
  ] as [Record<string, unknown>, Record<string, unknown>][]) {
    // and one ui revision, so a redraw keeps the trader's zoom (plotlyPinch.ts), and a band for
    // the zoom buttons over Plotly's default 100 px top margin
    expect(l).toEqual({
      hovermode: 'x unified',
      dragmode: false,
      uirevision: 'oa-phone',
      margin: { t: 140 },
    })
    expect(c).toEqual({
      displayModeBar: false,
      scrollZoom: false,
      doubleClick: false,
      showTips: false,
      responsive: true,
      displaylogo: false,
      locale: 'en-IN',
    })
  }
  expect(newPlot.mock.calls[0][1]).toBe(data)
  // the page's own objects are untouched, and the same layout gives the same copy
  expect(layout).toEqual({ hovermode: 'x unified', dragmode: 'zoom' })
  P.react(gd, { data, layout, config })
  expect(react.mock.calls[1][1].layout).toBe(fig.layout)
  expect(react.mock.calls[1][1].config).toBe(fig.config)
})

test('adaptPlotly keeps the mode bar only for a 3D scene whose page chose its buttons (T11-04, plan F V4)', () => {
  const react = jest.fn()
  const newPlot = jest.fn()
  const P = { react, newPlot }
  adaptPlotly(P)
  const gd = { clientWidth: 800 }
  // deep-frozen: a write to any of them would throw (the module is strict)
  const buttons = Object.freeze([Object.freeze(['resetCameraDefault3d', 'hoverClosest3d'])])
  const scene = Object.freeze({
    hovermode: 'closest',
    scene: Object.freeze({ dragmode: 'turntable' }),
  })
  const flat = Object.freeze({ hovermode: 'x unified' })
  const chosen = Object.freeze({ modeBarButtons: buttons, displaylogo: false, scrollZoom: true })
  const plain = Object.freeze({ displaylogo: false })
  const data = Object.freeze([Object.freeze({ type: 'surface', z: Object.freeze([1, 2]) })])
  const configOf = (call: number) => react.mock.calls[call][1].config as Record<string, unknown>

  P.react(gd, { data, layout: scene, config: chosen })
  P.newPlot(gd, data, scene, chosen)
  for (const c of [configOf(0), newPlot.mock.calls[0][3] as Record<string, unknown>]) {
    expect(c).toEqual({
      modeBarButtons: buttons,
      displaylogo: false,
      displayModeBar: true,
      scrollZoom: false,
      doubleClick: false,
      showTips: false,
      responsive: true,
      locale: 'en-IN',
    })
    expect(c.modeBarButtons).toBe(buttons)
  }
  // hover is kept, and the scene is the page's own: it keeps its rotation, as a false dragmode on
  // the layout would turn it off (plotly gl3d layout/defaults.js:112; plan F's Vol Surface)
  expect(react.mock.calls[0][1].layout).toEqual({ ...scene, uirevision: 'oa-phone' })
  expect(react.mock.calls[0][1].layout).not.toHaveProperty('dragmode')
  expect(react.mock.calls[0][1].layout.scene).toBe(scene.scene)

  // a scene with Plotly's default buttons, and chosen buttons on a 2D figure: no mode bar
  P.react(gd, { data, layout: scene, config: plain })
  expect(configOf(1).displayModeBar).toBe(false)
  P.react(gd, { data, layout: flat, config: Object.freeze({ modeBarButtons: buttons }) })
  expect(configOf(2).displayModeBar).toBe(false)
  P.newPlot(gd, data, flat, chosen)
  expect((newPlot.mock.calls[1][3] as Record<string, unknown>).displayModeBar).toBe(false)

  // one config object follows the layout it is drawn with, both ways
  const reused = Object.freeze({ modeBarButtons: buttons })
  P.react(gd, { data, layout: flat, config: reused })
  P.react(gd, { data, layout: scene, config: reused })
  P.react(gd, { data, layout: flat, config: reused })
  expect([3, 4, 5].map((n) => configOf(n).displayModeBar)).toEqual([false, true, false])

  // a 2D figure's drag is off
  expect(react.mock.calls[3][1].layout.dragmode).toBe(false)

  // the page's objects are as they were
  expect(scene).toEqual({ hovermode: 'closest', scene: { dragmode: 'turntable' } })
  expect(chosen).toEqual({ modeBarButtons: buttons, displaylogo: false, scrollZoom: true })
})

test('a CSP violation is reported once as an event; the probe is not', async () => {
  const page = await mountTool(OptionToolsDom, { page: 'ivsmile' })
  await page.init()
  await waitFor(() => page.named('toolReady').length > 0)
  expect(page.named('toolReady')[0]?.info.csp).toBe(true)
  // the probe's own refusal is not a violation
  expect(page.named('violation')).toEqual([])

  violation('https://cdn.example/x.js', 'script-src-elem')
  await act(() => new Promise((r) => setTimeout(r, 0)))
  expect(page.named('violation')).toEqual([
    { v: 1, kind: 'event', name: 'violation', directive: 'script-src-elem' },
  ])
  // never the blocked URL, and at most 20 in a page's life
  for (let i = 0; i < 30; i++) violation(`https://x.example/${i}`, 'connect-src')
  await act(() => new Promise((r) => setTimeout(r, 0)))
  expect(page.named('violation')).toHaveLength(20)
  expect(JSON.stringify(page.sent)).not.toContain('example')
})

const ENTRY_FILES = [
  'OptionToolsDom',
  'PortfolioToolsDom',
  'SectorRotationDom',
  'SeriesToolsDom',
  'VolSurfaceDom',
  'StrategyBuilderDom',
  'StrategyPortfolioDom',
]

test('SeriesToolsDom imports no plotly module; no entry exports anything but its default', () => {
  for (const name of ENTRY_FILES) {
    const src = readFileSync(join(__dirname, `${name}.tsx`), 'utf8')
    expect(src.startsWith("'use dom'")).toBe(true)
    const exports = src.split('\n').filter((l) => /^\s*export\b/.test(l))
    expect(exports).toEqual([`export default function ${name}(p: ToolDomProps & DomEntryProps) {`])
    // its own marker for the preview manifest (ux-bar T11-20)
    expect(src).toContain(`'oa-entry:src/dom/tools/${name}.tsx'`)
    // the prelude by a name it uses (prelude.ts: tree shaking drops a bare import), then the
    // stylesheets, then the shell's runtime
    const imports = src.split('\n').filter((l) => /^import\b/.test(l))
    expect(imports[0]).toBe("import { PRELUDE } from '~/dom/web/prelude'")
    expect(imports[1]).toBe("import './tool.css'")
    expect(src).toContain('prelude={PRELUDE}')
  }
  // Plotly's touch adaptation only where a page draws Plotly (ux-bar conflict 8, F11-03)
  const source = (n: string) => readFileSync(join(__dirname, `${n}.tsx`), 'utf8')
  const plotly = (n: string) => source(n).includes('./plotlyTouch')
  expect(ENTRY_FILES.filter(plotly)).toEqual([
    'OptionToolsDom',
    'VolSurfaceDom',
    'StrategyBuilderDom',
  ])
  // and first: before the fallback wraps it (Vol Surface) and before the shell (the builder)
  const lineOf = (n: string, text: string) =>
    source(n)
      .split('\n')
      .findIndex((l) => l.includes(text))
  expect(lineOf('VolSurfaceDom', "import './plotlyTouch'")).toBeLessThan(
    lineOf('VolSurfaceDom', "from './volSurfacePlot'"),
  )
  expect(lineOf('StrategyBuilderDom', "import './plotlyTouch'")).toBeLessThan(
    lineOf('StrategyBuilderDom', "from './routerShell'"),
  )
  // the series pages draw with openalgo-charts alone: nothing of Plotly is in their bundle
  const series = packagesReached(join(__dirname, 'SeriesToolsDom.tsx'))
  expect(series.has('openalgo-charts')).toBe(true)
  expect([...series].filter((p) => /plotly/.test(p))).toEqual([])
})

describe('the shell (ux-bar T11)', () => {
  test('a height-only resize keeps --oa-vh; a width change measures it again (T11-07)', async () => {
    const size = (w: number, h: number) => {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: w })
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: h })
    }
    size(360, 780)
    const page = await mountTool(OptionToolsDom, { page: 'oitracker' })
    await page.init()
    const vh = () => document.documentElement.style.getPropertyValue('--oa-vh')
    expect(vh()).toBe('7.8px')
    // the keyboard opens: the WebView loses height, not width
    size(360, 420)
    await act(async () => window.dispatchEvent(new Event('resize')))
    expect(vh()).toBe('7.8px')
    size(780, 360)
    await act(async () => window.dispatchEvent(new Event('resize')))
    expect(vh()).toBe('3.6px')
  })

  test('seeding clears analyzer, sandbox and data-theme; a scheme change re-seeds without a remount (T11-14)', async () => {
    document.documentElement.classList.add('analyzer', 'sandbox')
    document.documentElement.setAttribute('data-theme', 'zinc')
    const page = await mountTool(OptionToolsDom, { page: 'maxpain', scheme: 'light' })
    await page.init()
    await waitFor(() => text().includes('Max Pain: 24,200'))
    const html = document.documentElement
    expect([...html.classList]).toEqual([])
    expect(html.hasAttribute('data-theme')).toBe(false)
    expect(useThemeStore.getState()).toEqual(
      expect.objectContaining({ mode: 'light', appMode: 'live' }),
    )

    const pageRoot = q('[data-oa-route="root"] > *')
    const calls = page.sent.length
    await page.rerender('dark')
    expect([...html.classList]).toEqual(['dark'])
    expect(useThemeStore.getState().mode).toBe('dark')
    // the same page, with its state: no remount, no request
    expect(q('[data-oa-route="root"] > *')).toBe(pageRoot)
    expect(text()).toContain('Max Pain: 24,200')
    await act(() => new Promise((r) => setTimeout(r, 50)))
    expect(page.sent.slice(calls).filter((m) => m.kind === 'request')).toEqual([])
    await page.rerender('light')
    expect(html.classList.contains('dark')).toBe(false)
  })

  test('reduced motion marks <html> (T11-18)', async () => {
    const page = await mountTool(OptionToolsDom, { page: 'oirange', reduceMotion: true })
    await page.init()
    expect(document.documentElement.hasAttribute('data-reduce-motion')).toBe(true)
    await page.rerender('dark', false)
    expect(document.documentElement.hasAttribute('data-reduce-motion')).toBe(false)
  })

  test('keep-alive: the report opens at the top, back returns to the builder with its edit and scroll (T11-15)', async () => {
    const page = await mountTool(PortfolioToolsDom, { page: 'portfolio-backtester' })
    await page.init()
    await waitFor(() => button('Analyze Portfolio'))

    // edit a holding's weight, then scroll the builder
    const weight = q<HTMLInputElement>('#oa-tool input[type="number"]')
    await act(async () => type(weight as HTMLInputElement, '75'))
    expect(weight?.value).toBe('75')
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 640 })
    await act(async () => window.dispatchEvent(new Event('scroll')))

    await click(button('Analyze Portfolio'))
    await waitFor(() => text().includes('Backtest Report'))
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0)
    const builder = q('[data-oa-route="root"]')
    expect(builder?.hidden).toBe(true)
    // the builder stayed mounted, with the edit
    expect(builder?.contains(weight as Node)).toBe(true)

    Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 })
    await page.push('tool.back', null)
    await waitFor(() => !q('[data-oa-route="extra"]'))
    expect(page.named('back')).toEqual([{ v: 1, kind: 'event', name: 'back', handled: true }])
    expect(builder?.hidden).toBe(false)
    expect(q<HTMLInputElement>('#oa-tool input[type="number"]')).toBe(weight)
    expect(weight?.value).toBe('75')
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 640)

    // on the builder with nothing open, back is native's
    await page.push('tool.back', null)
    expect(page.named('back').at(-1)).toEqual({ v: 1, kind: 'event', name: 'back', handled: false })
    // top scrolls the page up
    await page.push('tool.top', null)
    expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0)
  })

  test('back closes an open picker first (T11-15)', async () => {
    const page = await mountTool(OptionToolsDom, { page: 'maxpain' })
    await page.init()
    await waitFor(() => text().includes('Max Pain: 24,200'))
    const trigger = q('[data-slot="popover-trigger"]')
    await click(trigger)
    await waitFor(() => q('[data-slot="popover-content"][data-state="open"]'))
    await page.push('tool.back', null)
    await waitFor(() => !q('[data-slot="popover-content"][data-state="open"]'))
    expect(page.named('back')).toEqual([{ v: 1, kind: 'event', name: 'back', handled: true }])
  })

  test('a report the reply cannot fill shows the fallback, posts pageError and keeps the builder (T11-15)', async () => {
    // React reports the error the boundary caught; the page goes on.
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {})
    const page = await mountTool(PortfolioToolsDom, {
      page: 'portfolio-backtester',
      answer: (m) => (isReq(m, '/api/v1/portfolio/backtest') ? ok(THIN_BACKTEST) : undefined),
    })
    await page.init()
    await waitFor(() => button('Analyze Portfolio'))
    await click(button('Analyze Portfolio'))
    await waitFor(() => text().includes("This report couldn't be shown."))
    expect(text()).toContain("The server's reply is missing parts this app reads.")
    expect(page.named('pageError')).toHaveLength(1)
    expect(page.named('pageError')[0]?.message.length).toBeLessThanOrEqual(200)
    expect(logged).toHaveBeenCalled()

    await click(button('Back to builder'))
    await waitFor(() => !q('[data-oa-route="extra"]'))
    expect(q('[data-oa-route="root"]')?.hidden).toBe(false)
    expect(button('Analyze Portfolio')).not.toBeNull()
  })

  test('the SIP report without its headline shows the fallback too (T11-15)', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
    const page = await mountTool(PortfolioToolsDom, {
      page: 'sip-backtester',
      answer: (m) => {
        if (isReq(m, '/api/v1/sip/frequencies'))
          return ok({ status: 'success', data: ['monthly', 'weekly'] })
        if (isReq(m, '/api/v1/sip/backtest'))
          return ok({
            status: 'success',
            request: { symbol: 'NIFTYBEES', exchange: 'NSE', amount: 10_000 },
            yearly: [],
            curves: { value: [], invested: [] },
            installments: [],
            frequency_comparison: [],
            warnings: [],
          })
        return undefined
      },
    })
    await page.init()
    await waitFor(() => button('Run SIP Backtest'))
    await click(button('Run SIP Backtest'))
    await waitFor(() => text().includes("This report couldn't be shown."))
    expect(page.named('pageError')).toHaveLength(1)
    expect(q('[data-oa-route="root"]')).not.toBeNull()
  })

  test.each(SHELLS)(
    'a root page that throws offers Reload tool, which asks native to load again (%s)',
    async (name) => {
      jest.spyOn(console, 'error').mockImplementation(() => {})
      const { sent, container } = await mountShell(name, BrokenPage)
      expect(container.textContent).toContain("This report couldn't be shown.")
      const pageError = sent.find((e) => e.name === 'pageError') as { message: string }
      expect(pageError.message).toHaveLength(200)
      await click(button('Reload tool'))
      expect(sent.filter((e) => e.name === 'reload')).toHaveLength(1)
    },
  )
})

describe('the bare shell (ruling 12a): the six option pages with no MemoryRouter and no QueryClientProvider', () => {
  /** The server's own replies to each page's route for SENSEX on BFO (T5's mock-sensex golden). */
  const GOLDEN = JSON.parse(
    readFileSync(join(__dirname, '../../../test/golden/expected/mock-sensex.json'), 'utf8'),
  ) as { routes: Record<string, { status: number; body: JSONValue }> }
  const OPTION_PAGES: { page: ToolPageId; title: string; route: string; golden: string }[] = [
    {
      page: 'oitracker',
      title: 'OI Tracker',
      route: '/oitracker/api/oi-data',
      golden: 'get_oi_data',
    },
    { page: 'oirange', title: 'OI Range', route: '/oitracker/api/oi-data', golden: 'get_oi_data' },
    {
      page: 'maxpain',
      title: 'Max Pain',
      route: '/oitracker/api/maxpain',
      golden: 'calculate_max_pain',
    },
    {
      page: 'ivsmile',
      title: 'IV Smile',
      route: '/ivsmile/api/iv-smile-data',
      golden: 'get_iv_smile_data',
    },
    { page: 'gex', title: 'GEX Dashboard', route: '/gex/api/gex-data', golden: 'get_gex_data' },
    {
      page: 'gammadensity',
      title: 'Gamma Density',
      route: '/gammadensity/api/gamma-data',
      golden: 'calculate_gamma_density',
    },
  ]

  test.each(OPTION_PAGES)(
    '$page renders at its root, seeded and themed, draws the reply, and the layout probe reports',
    async ({ page: id, title, route, golden }) => {
      const reply = GOLDEN.routes[golden] as DomReply
      expect(reply.status).toBe(200)
      const page = await mountTool(OptionToolsDom, {
        page: id,
        answer: (m) => (isReq(m, route) ? reply : undefined),
      })
      await page.init()
      await waitFor(() => q('[data-testid="plot"]'))

      // the page, at its root path, kept alive in the shell's main
      expect(q('#oa-tool')?.hasAttribute('data-oa-main')).toBe(true)
      expect(q('#oa-tool > [data-oa-route="root"] h1')?.textContent).toBe(title)
      expect(q('[data-oa-route="extra"]')).toBeNull()
      expect(page.named('route').map((e) => e.path)).toEqual([`/${id}`])
      // the stores the page reads: the placeholder key, the broker's exchanges, dark and live
      expect(useAuthStore.getState().apiKey).toBe(NATIVE_KEY)
      expect(useBrokerStore.getState()).toEqual(
        expect.objectContaining({ capabilities: CAPS, isLoaded: true }),
      )
      expect(useThemeStore.getState()).toEqual(
        expect.objectContaining({ mode: 'dark', appMode: 'live' }),
      )
      expect([...document.documentElement.classList]).toEqual(['dark'])
      expect(document.documentElement.dataset.oaTool).toBe(id)
      // it works: the picks reach its route once, and the reply becomes its chart's traces
      expect(page.requests(route).map((r) => r.body)).toEqual([
        expect.objectContaining({ underlying: 'SENSEX', exchange: 'BFO', expiry_date: '04DEC26' }),
      ])
      for (const plot of Array.from(document.querySelectorAll('[data-testid="plot"]')))
        expect(Number(plot.getAttribute('data-traces'))).toBeGreaterThan(0)
      // ready, then the layout probe's first measure (jsdom lays nothing out, so 0)
      await waitFor(() => page.named('layout').length > 0)
      expect(page.named('toolReady').map((e) => e.info)).toEqual([
        { page: id, csp: true, webgl: true },
      ])
      expect(page.named('layout')).toEqual([{ v: 1, kind: 'event', name: 'layout', overflow: 0 }])
      expect(page.named('error')).toEqual([])
    },
  )

  test.each(OPTION_PAGES)(
    "$page's error reply is the alert store's toast",
    async ({ page: id, title, route }) => {
      const message = `${title}: the chain is not ready`
      const page = await mountTool(OptionToolsDom, {
        page: id,
        answer: (m) => (isReq(m, route) ? ok({ status: 'error', message }) : undefined),
      })
      await page.init()
      const toast = () =>
        [...document.querySelectorAll('[data-sonner-toast]')].find((t) =>
          t.textContent?.includes(message),
        )
      await waitFor(toast)
      expect(toast()?.getAttribute('data-type')).toBe('error')
      // where the seeded alert store puts it: top centre
      const toaster = toast()?.closest('[data-sonner-toaster]')
      expect(toaster?.getAttribute('data-y-position')).toBe('top')
      expect(toaster?.getAttribute('data-x-position')).toBe('center')
      // the page is still there
      expect(q('#oa-tool [data-oa-route="root"] h1')?.textContent).toBe(title)
      expect(page.named('pageError')).toEqual([])
    },
  )

  test.each([
    [
      'a router hook',
      'useNavigate() may be used only in the context of a <Router> component',
      ['ToolShell', 'RouterToolShell'],
    ],
    ['a query hook', 'No QueryClient set, use QueryClientProvider to set one', ['ToolShell']],
  ] as const)(
    'a page that calls %s renders on the shells that provide it; on the others it gets the fallback',
    async (what, thrown, provides) => {
      jest.spyOn(console, 'error').mockImplementation(() => {})
      const Hooked = what === 'a router hook' ? RouterHookPage : QueryHookPage
      for (const name of SHELLS) {
        const shell = await mountShell(name, Hooked)
        const errors = shell.sent.filter((e) => e.name === 'pageError') as { message: string }[]
        if ((provides as readonly string[]).includes(name)) {
          expect({ name, text: shell.container.textContent, errors }).toEqual({
            name,
            text: 'hooked',
            errors: [],
          })
        } else {
          expect({ name, text: shell.container.textContent }).toEqual({
            name,
            text: expect.stringContaining("This report couldn't be shown."),
          })
          expect(errors[0]?.message).toContain(thrown)
        }
        await shell.unmount()
      }
    },
  )

  test.each(['ToolShell', 'RouterToolShell'] as const)(
    "%s opens its router at the tool's path with init's query",
    async (name) => {
      const shell = await mountShell(name, SearchPage, { search: 'load=3' })
      expect(shell.container.textContent).toBe('/oitracker load=3')
    },
  )

  test("the bare entries' bundles reach neither react-router nor @tanstack; the router-only ones only react-router; the others both", () => {
    const reached = (entry: string) => packagesReached(join(__dirname, `${entry}.tsx`))
    const providers = (pkgs: Set<string>) =>
      [...pkgs].filter((p) => p === 'react-router' || p.startsWith('@tanstack/')).sort()
    const option = reached('OptionToolsDom')
    // the walk does reach the pages' own packages
    for (const pkg of ['sonner', 'lucide-react', 'axios', 'zustand', 'plotly.js'])
      expect({ pkg, reached: option.has(pkg) }).toEqual({ pkg, reached: true })
    // plan F: every entry whose pages use no router or query hook is bare (ruling 12)
    for (const entry of ['OptionToolsDom', 'SeriesToolsDom', 'VolSurfaceDom'])
      expect({ entry, providers: providers(reached(entry)) }).toEqual({ entry, providers: [] })
    // the strategy pages navigate with react-router and call no query hook (Task 11 fix round 1)
    for (const entry of ['StrategyBuilderDom', 'StrategyPortfolioDom'])
      expect({ entry, providers: providers(reached(entry)) }).toEqual({
        entry,
        providers: ['react-router'],
      })
    for (const entry of ['PortfolioToolsDom', 'SectorRotationDom'])
      expect(providers(reached(entry))).toEqual(['@tanstack/react-query', 'react-router'])
    // Strategy Builder's closure reaches the two stubs, never openalgo-script (preflight
    // conflict 2)
    expect(reached('StrategyBuilderDom').has('openalgo-script')).toBe(false)
  })
})

describe('the phone stylesheets in the page (ux-bar T11)', () => {
  /** The stylesheets as a touch phone `width` px wide applies them. jsdom applies `screen` media
   *  only, so each query is decided here: widths against `width`, a touch screen (no hover, a
   *  coarse pointer) and no reduced motion; a query that holds becomes `screen`, one that does
   *  not `print`. */
  function phoneCssAt(width: number, ...files: string[]) {
    const holds = (query: string) =>
      query.split(/\s+and\s+/).every((feature) => {
        const range = /^\((min|max)-width: ([\d.]+)px\)$/.exec(feature)
        if (range) return range[1] === 'min' ? width >= Number(range[2]) : width <= Number(range[2])
        if (feature === '(hover: none)' || feature === '(pointer: coarse)') return true
        if (feature === '(prefers-reduced-motion: reduce)') return false
        throw new Error(`phoneCssAt has no answer for ${feature}`)
      })
    const css = files
      .map((f) => readFileSync(join(__dirname, f), 'utf8'))
      .join('\n')
      .replace(
        /@media ([^{]+?)\s*\{/g,
        (_, query: string) => `@media ${holds(query.trim()) ? 'screen' : 'print'} {`,
      )
    const style = document.createElement('style')
    style.textContent = css
    document.head.append(style)
    return () => style.remove()
  }
  /** The narrowest phone the bar names. */
  const phoneCss = (...files: string[]) => phoneCssAt(360, ...files)
  let removeCss: () => void = () => {}
  afterEach(() => removeCss())

  test("the main route hides the page's h1 and blurb, which the native header carries (T11-08)", async () => {
    removeCss = phoneCss('phone.css', 'options.phone.css')
    const page = await mountTool(OptionToolsDom, { page: 'maxpain' })
    await page.init()
    await waitFor(() => text().includes('Max Pain: 24,200'))
    const h1 = q('#oa-tool h1')
    expect(h1?.textContent).toBe('Max Pain')
    expect(getComputedStyle(h1 as Element).display).toBe('none')
    const badge = [...document.querySelectorAll('[data-slot="badge"]')].find(
      (b) => b.textContent === 'Max Pain: 24,200',
    )
    expect(getComputedStyle(badge as Element).display).not.toBe('none')
    // MP-1: the hero number leads the stat grid
    expect(getComputedStyle(badge as Element).order).toBe('-1')
  })

  test('a results route keeps its h1 (T11-08)', async () => {
    removeCss = phoneCss('phone.css', 'portfolio.phone.css')
    const page = await mountTool(PortfolioToolsDom, { page: 'portfolio-backtester' })
    await page.init()
    await waitFor(() => button('Analyze Portfolio'))
    expect(getComputedStyle(q('#oa-tool h1') as Element).display).toBe('none')
    await click(button('Analyze Portfolio'))
    await waitFor(() => text().includes('Backtest Report'))
    const h1 = q('[data-oa-route="extra"] h1')
    expect(h1?.textContent).toBe('Backtest Report')
    expect(getComputedStyle(h1 as Element).display).not.toBe('none')
  })

  test("the builder's error card stays in view at the bottom on a 429 (E-PB-2)", async () => {
    removeCss = phoneCss('phone.css', 'portfolio.phone.css')
    const page = await mountTool(PortfolioToolsDom, {
      page: 'portfolio-backtester',
      answer: (m) =>
        isReq(m, '/api/v1/portfolio/backtest')
          ? {
              status: 429,
              body: { status: 'error', message: 'Too many requests. Try again in a minute.' },
            }
          : undefined,
    })
    await page.init()
    await waitFor(() => button('Analyze Portfolio'))
    await click(button('Analyze Portfolio'))
    await waitFor(() => text().includes('Too many requests'))
    const card = q('[data-oa-route="root"] > * > [data-slot="card"]:last-child')
    expect(card?.textContent).toContain('Too many requests')
    expect(getComputedStyle(card as Element).position).toBe('sticky')
    expect(getComputedStyle(card as Element).bottom).toBe('8px')
  })

  test("the SIP builder's error box stays in view at the bottom on a 400 (E-SB-1)", async () => {
    removeCss = phoneCss('phone.css', 'portfolio.phone.css')
    const page = await mountTool(PortfolioToolsDom, {
      page: 'sip-backtester',
      answer: (m) =>
        isReq(m, '/api/v1/sip/backtest')
          ? { status: 400, body: { status: 'error', message: 'amount must be at least 100' } }
          : undefined,
    })
    await page.init()
    await waitFor(() => button('Run SIP Backtest'))
    await click(button('Run SIP Backtest'))
    await waitFor(() => text().includes('amount must be at least 100'))
    const box = q('[data-oa-route="root"] > * > :last-child')
    expect(box?.textContent).toBe('amount must be at least 100')
    expect(getComputedStyle(box as Element).position).toBe('sticky')
  })

  /** The last phone rule that sets `property` on `el`, as the cascade of unlayered rules picks
   *  it (jsdom's getComputedStyle lets an inline style win over !important, and drops SVG's
   *  `r`). A query phoneCssAt decided does not hold is not in the cascade. */
  function phoneRule(el: Element, property: string) {
    const rules: CSSStyleRule[] = []
    const walk = (list: CSSRuleList) => {
      for (const r of Array.from(list)) {
        if ('selectorText' in r) rules.push(r as CSSStyleRule)
        else if ('cssRules' in r && (r as CSSMediaRule).media?.mediaText !== 'print')
          walk((r as CSSMediaRule).cssRules)
      }
    }
    for (const sheet of Array.from(document.styleSheets)) walk(sheet.cssRules)
    // a selector the formatter broke over lines is matched as one line (nwsapi misreads some)
    const hit = rules.filter(
      (r) => r.style.getPropertyValue(property) && el.matches(r.selectorText.replace(/\s+/g, ' ')),
    )
    const rule = hit.at(-1)
    return (
      rule && {
        value: rule.style.getPropertyValue(property),
        priority: rule.style.getPropertyPriority(property),
      }
    )
  }

  test('the straddle readout sits top left when shown, as two columns, beating its inline place (ST2)', () => {
    removeCss = phoneCss('phone.css', 'series.phone.css')
    const main = document.createElement('main')
    main.id = 'oa-tool'
    document.body.append(main)
    try {
      // as the page leaves it after a crosshair move (StraddleChart.tsx:334-353)
      main.innerHTML = `<div data-testid="straddle-tooltip" class="pointer-events-none absolute hidden" style="display: block; left: 212px; top: 140px">${'<div class="flex justify-between gap-4"><span>a</span><span>1</span></div>'.repeat(6)}</div>`
      const tip = main.firstElementChild as HTMLElement
      expect(phoneRule(tip, 'left')).toEqual({ value: '6px', priority: 'important' })
      expect(phoneRule(tip, 'top')).toEqual({ value: '6px', priority: 'important' })
      // shown: two columns of three (jsdom's cascade does not weigh !important against an inline
      // style, so the rule is read from the CSSOM, as the other inline overrides here are)
      expect(phoneRule(tip, 'display')).toEqual({ value: 'grid', priority: 'important' })
      expect(phoneRule(tip, 'grid-template-columns')?.value).toBe('repeat(2, minmax(0, 1fr))')
      expect(phoneRule(tip, 'font-size')?.value).toBe('12px')
      // hidden again, no rule shows it
      tip.style.display = ''
      expect(phoneRule(tip, 'display')).toBeUndefined()
    } finally {
      main.remove()
    }
  })

  /** A saved two-leg Short Straddle (an expired contract: the page streams nothing for it). */
  const STRADDLE = {
    id: 3,
    watchlist: 'mytrades',
    name: 'Short Straddle',
    underlying: 'NIFTY',
    exchange: 'NFO',
    expiry: '27NOV25',
    legs: (['CE', 'PE'] as const).map((optionType) => ({
      segment: 'OPTION',
      side: 'SELL',
      lots: 1,
      lotSize: 75,
      expiry: '27NOV25',
      strike: 24500,
      optionType,
      price: 120,
      symbol: `NIFTY27NOV2524500${optionType}`,
    })),
    notes: null,
    created_at: '2026-11-20 10:00:00',
    updated_at: '2026-11-20 10:00:00',
  }
  /** The builder at 360 with STRADDLE loaded through ?load=3, as the portfolio's View opens it. */
  async function builderWithLegs() {
    removeCss = phoneCss('phone.css', 'strategy.phone.css')
    const page = await mountTool(StrategyBuilderDom, {
      page: 'strategybuilder',
      search: 'load=3',
      answer: (m) =>
        isReq(m, '/api/strategy-portfolio/3')
          ? ok({ status: 'success', item: STRADDLE })
          : undefined,
    })
    await page.init()
    await waitFor(
      () => document.querySelectorAll('#oa-tool li.group').length === 2 && button('Execute'),
    )
    return page
  }
  /** The stylesheets' rules for a pseudo-element of `el` (jsdom matches no pseudo-element). */
  function pseudoRules(el: Element, pseudo: string) {
    const out: CSSStyleRule[] = []
    const walk = (list: CSSRuleList) => {
      for (const r of Array.from(list)) {
        if ('selectorText' in r) {
          const rule = r as CSSStyleRule
          const base = rule.selectorText.endsWith(pseudo)
            ? rule.selectorText.slice(0, -pseudo.length)
            : null
          if (base && el.matches(base)) out.push(rule)
        } else if ('cssRules' in r && (r as CSSMediaRule).media?.mediaText !== 'print')
          walk((r as CSSMediaRule).cssRules)
      }
    }
    for (const sheet of Array.from(document.styleSheets)) walk(sheet.cssRules)
    return out
  }

  test("the builder's Futures price reads as a price, in the foreground, not green (SB-10, G7)", async () => {
    await builderWithLegs()
    const cells = [...document.querySelectorAll('[data-testid="symbol-metrics"] > *')]
    const value = (label: string) =>
      cells.find((c) => c.firstElementChild?.textContent === label)?.children[1] as Element
    // the page tones Futures as a profit (MetricCell tone="profit"): green with no up move in it
    expect(value('Futures').classList.contains('text-emerald-600')).toBe(true)
    expect(phoneRule(value('Futures'), 'color')).toEqual({
      value: 'var(--foreground)',
      priority: '',
    })
    // the other metrics keep the page's own colours (ATM IV's amber is not a direction)
    expect(phoneRule(value('Spot'), 'color')).toBeUndefined()
    expect(phoneRule(value('ATM IV'), 'color')).toBeUndefined()
  })

  test('the Positions actions stay at the bottom in thumb reach: Execute wide at 48 px, Save beside it (SB-11, G13)', async () => {
    await builderWithLegs()
    const execute = button('Execute') as HTMLElement
    const save = button('Update Strategy') as HTMLElement
    const row = execute.parentElement as HTMLElement
    expect(save.parentElement).toBe(row)
    const css = getComputedStyle(row)
    expect([css.position, css.bottom]).toEqual(['sticky', '0px'])
    // opaque over the legs it covers, above them
    expect(phoneRule(row, 'background')?.value).toBe('var(--card)')
    expect(Number(css.zIndex)).toBeGreaterThan(0)
    // the panel clips its corners without becoming the row's scroller (overflow hidden would
    // hold the row inside it, so it would never stick to the screen; G1)
    const panel = row.parentElement as HTMLElement
    expect(panel.classList.contains('overflow-hidden')).toBe(true)
    expect(getComputedStyle(panel).overflow).toBe('clip')
    for (let el = panel.parentElement; el && el !== document.body; el = el.parentElement)
      expect([el.tagName, getComputedStyle(el).overflow]).not.toEqual([el.tagName, 'hidden'])
    // Execute is the primary, the wide one; Save is the outline beside it, no wider than it needs
    expect(execute.dataset.variant).toBe('default')
    expect(save.dataset.variant).toBe('outline')
    expect(getComputedStyle(execute).minHeight).toBe('48px')
    expect(getComputedStyle(save).minHeight).toBe('48px')
    expect(getComputedStyle(execute).flexGrow).toBe('1')
    expect(getComputedStyle(save).flexGrow).not.toBe('1')
  })

  test("What-If sliders take a thumb, both Resets are 40 px with a 44 px hit, the payoff table's numbers sit right (SB-13)", async () => {
    await builderWithLegs()
    const sliders = [...document.querySelectorAll<HTMLInputElement>('#oa-tool input[type="range"]')]
    expect(sliders.map((s) => s.getAttribute('aria-label'))).toHaveLength(3)
    for (const slider of sliders) {
      const css = getComputedStyle(slider)
      expect(css.height).toBe('2rem')
      // the native thumb cannot be sized: the slider draws its own
      expect(phoneRule(slider, 'appearance')?.value).toBe('none')
      const [thumb] = pseudoRules(slider, '::-webkit-slider-thumb')
      expect(thumb?.style.getPropertyValue('width')).toBe('1.5rem')
      expect(thumb?.style.getPropertyValue('height')).toBe('1.5rem')
      // in the slider's own colour (its accent class), ringed so it shows on either theme
      expect(thumb?.style.getPropertyValue('background')).toBe('var(--oa-thumb)')
      expect(thumb?.style.getPropertyValue('border')).toMatch(/var\(--background\)/)
      const accent = [...slider.classList].find((c) => c.startsWith('accent-'))
      expect(phoneRule(slider, '--oa-thumb')?.value).toBe(`var(--color-${accent?.slice(7)})`)
      const [track] = pseudoRules(slider, '::-webkit-slider-runnable-track')
      expect(track?.style.getPropertyValue('height')).toBe('0.5rem')
    }
    // the IV slider's centre tick sits on the track, the middle of the 2rem slider
    const tick = sliders.map((s) => s.nextElementSibling).find((e) => e?.tagName === 'SPAN')
    expect(tick && phoneRule(tick, 'top')?.value).toBe('1rem')

    const resets = [...document.querySelectorAll('#oa-tool button')].filter(
      (b) => b.textContent?.trim() === 'Reset',
    )
    expect(resets).toHaveLength(2) // the legs' and the What-If's
    for (const reset of resets) {
      expect(getComputedStyle(reset).minHeight).toBe('40px')
      const [slop] = pseudoRules(reset, '::after')
      expect(slop?.style.getPropertyValue('inset')).toBe('-2px 0')
      expect(getComputedStyle(reset).position).toBe('relative')
    }

    // the payoff table (PayoffChart.tsx:539-581) renders once a chain gives a spot: its markup here
    const main = document.createElement('main')
    main.id = 'oa-tool'
    main.innerHTML =
      '<div id="radix-:r1:-content-payoff" role="tabpanel"><table class="w-full table-fixed border-collapse text-left"><thead><tr><th scope="col">Underlying</th><th scope="col">At expiry</th></tr></thead><tbody><tr><th scope="row">₹24,500.00</th><td>₹18,000.00</td></tr></tbody></table></div>'
    document.body.append(main)
    try {
      // the figures sit right; a row's underlying, on its own line above them, reads from the left
      for (const cell of main.querySelectorAll('th, td'))
        expect(getComputedStyle(cell).textAlign).toBe(
          cell === cell.parentElement?.firstElementChild ? 'left' : 'right',
        )
    } finally {
      main.remove()
    }
  })

  test("Strategy Builder keeps a trader's numbers whole at 360 dp and font 1.3: the payoff table, the scenario line and the expiry picker (UI audit)", () => {
    // builder-payoff-swipe-360-dark-1.3x broke -₹1,47,513.28 over three lines in a fixed
    // three-column table, the default pass left T+0's "-" at a line's end and "₹13.00" on the
    // next, and tools-strategy-builder-360-dark-1.3x cut the expiry to "01DEC2" and NFO's O
    removeCss = phoneCss('phone.css', 'strategy.phone.css')
    const main = document.createElement('main')
    main.id = 'oa-tool'
    // PayoffChart.tsx:482-581 and SymbolHeader.tsx:125-190, as rendered
    main.innerHTML =
      '<div data-testid="symbol-selectors" class="grid"><button aria-label="Derivative exchange">NFO</button><button aria-label="Underlying">NIFTY</button><button aria-label="Expiry">01DEC26</button></div>' +
      '<div id="radix-:r1:-content-payoff" role="tabpanel"><output>Scenario spot <strong>₹23,957.15</strong>. At Expiry <strong>₹5,310.50</strong> and T+0 <strong>-₹13.00</strong>.</output>' +
      '<table class="w-full table-fixed border-collapse text-left"><thead><tr><th scope="col">Underlying</th><th scope="col">At Expiry</th><th scope="col">T+0</th></tr></thead><tbody><tr><th scope="row">₹21,606.61</th><td>-₹1,47,513.28</td><td>-₹1,47,682.92</td></tr></tbody></table></div>'
    document.body.append(main)
    try {
      // each row: the underlying on its own line, then At Expiry and T+0 side by side, unbroken
      const table = main.querySelector('table') as Element
      for (const part of [table, ...table.querySelectorAll('thead, tbody')])
        expect(phoneRule(part, 'display')?.value).toBe('block')
      for (const row of table.querySelectorAll('tr')) {
        expect(phoneRule(row, 'display')?.value).toBe('grid')
        expect(phoneRule(row, 'grid-template-columns')?.value).toBe('repeat(2, minmax(0, 1fr))')
        expect(phoneRule(row.children[0] as Element, 'grid-column')?.value).toBe('1 / -1')
        expect(phoneRule(row.children[0] as Element, 'text-align')?.value).toBe('left')
      }
      for (const cell of table.querySelectorAll('th, td'))
        expect(phoneRule(cell, 'white-space')?.value).toBe('nowrap')
      for (const figure of main.querySelectorAll('output strong'))
        expect(phoneRule(figure, 'white-space')?.value).toBe('nowrap')
      // the pickers: exchange and underlying on one row, the expiry its own row below
      const pickers = main.querySelector('[data-testid="symbol-selectors"]') as Element
      expect(phoneRule(pickers, 'grid-template-columns')?.value).toBe('auto minmax(0, 1fr)')
      const expiry = pickers.children[2] as Element
      expect(phoneRule(expiry, 'grid-column')?.value).toBe('1 / -1')
      expect(phoneRule(expiry, 'border-left-width')?.value).toBe('0')
      expect(phoneRule(expiry, 'border-top')?.value).toBe('1px solid var(--border)')
    } finally {
      main.remove()
    }
  })

  test("GEX's table pins Net GEX at its right edge, so the scroller never cuts it mid-number (UI audit)", () => {
    // tools-gex-table-360-dark-1.3x: at font 1.3 the four columns overflow the scroller, which
    // cut -11294.46 to "-1129" and the head to "Net", a figure that reads whole and is wrong
    removeCss = phoneCss('phone.css', 'options.phone.css')
    document.documentElement.dataset.oaTool = 'gex'
    const main = document.createElement('main')
    main.id = 'oa-tool'
    // GEXDashboard.tsx:736-780, as rendered
    main.innerHTML =
      '<div class="overflow-x-auto max-h-[500px] overflow-y-auto"><table class="w-full text-sm"><thead><tr><th>Strike</th><th>Call GEX</th><th>Put GEX</th><th>Net GEX</th></tr></thead><tbody><tr><td>23750</td><td>11403.56</td><td>22698.02</td><td>-11294.46</td></tr></tbody></table></div>'
    document.body.append(main)
    try {
      for (const net of main.querySelectorAll('tr > :last-child')) {
        expect(phoneRule(net, 'position')?.value).toBe('sticky')
        expect(phoneRule(net, 'right')?.value).toBe('0')
        expect(phoneRule(net, 'background')?.value).toBe('var(--background)')
        // the edge the middle columns slide under shows
        expect(phoneRule(net, 'box-shadow')?.value).toBe('-1px 0 0 var(--border)')
      }
      expect(
        phoneRule(main.querySelector('thead th:last-child') as Element, 'z-index')?.value,
      ).toBe('2')
    } finally {
      main.remove()
      delete document.documentElement.dataset.oaTool
    }
  })

  test("Vol Surface's plot leaves the page room to scroll, against its inline 700 px (V1)", () => {
    const plotIn = (tool: string, files: string[]) => {
      removeCss = phoneCss('phone.css', ...files)
      document.documentElement.dataset.oaTool = tool
      const main = document.createElement('main')
      main.id = 'oa-tool'
      main.innerHTML =
        '<div data-slot="card-content"><div style="width: 100%; height: 700px"></div></div>'
      document.body.append(main)
      const plot = main.querySelector('[style]') as HTMLElement
      const rule = phoneRule(plot, 'height')
      main.remove()
      removeCss()
      return rule
    }
    expect(plotIn('volsurface', ['volsurface.phone.css'])).toEqual({
      value: 'clamp(300px, calc(var(--oa-vh, 7.8px) * 55), 520px)',
      priority: 'important',
    })
    removeCss = () => {}
  })

  test('Plot heights come from --oa-plot-h, which the keyboard never changes (T11-07)', async () => {
    removeCss = phoneCss('phone.css', 'options.phone.css')
    const page = await mountTool(OptionToolsDom, { page: 'maxpain' })
    await page.init()
    await waitFor(() => q('[data-testid="plot"]'))
    const plot = q('[data-testid="plot"]') as HTMLElement
    // the page's own inline height, which only !important beats
    expect(plot.style.height).toBe('500px')
    expect(phoneRule(plot, 'height')).toEqual({ value: 'var(--oa-plot-h)', priority: 'important' })
    expect(getComputedStyle(document.documentElement).getPropertyValue('--oa-plot-h')).toMatch(
      /^clamp\(300px, calc\(var\(--oa-vh, 7\.8px\) \* 58\), 480px\)$/,
    )
  })

  test("GEX's two charts take the shorter --oa-plot-h2 (T11-07)", async () => {
    removeCss = phoneCss('phone.css', 'options.phone.css')
    const page = await mountTool(OptionToolsDom, {
      page: 'gex',
      answer: (m) =>
        isReq(m, '/gex/api/gex-data')
          ? ok({
              status: 'success',
              underlying: 'SENSEX',
              spot_price: 24210.5,
              futures_price: null,
              atm_strike: 24200,
              lot_size: 20,
              pcr_oi: 1.1,
              expiry_date: '04DEC26',
              chain: PAIN.map(({ strike }) => ({
                strike,
                ce_oi: 10,
                pe_oi: 12,
                ce_gex: 1,
                pe_gex: -1,
                net_gex: 0.5,
              })),
              total_ce_gex: 5,
              total_pe_gex: -5,
              total_net_gex: 2.5,
            })
          : undefined,
    })
    await page.init()
    await waitFor(() => document.querySelectorAll('[data-testid="plot"]').length === 2)
    for (const plot of Array.from(document.querySelectorAll('[data-testid="plot"]'))) {
      expect((plot as HTMLElement).style.height).toBe('450px')
      expect(phoneRule(plot, 'height')).toEqual({
        value: 'var(--oa-plot-h2)',
        priority: 'important',
      })
    }
  })

  test('the rotation map: head labels 64 at 360, 56 from 401 to 767, the rest the same across (E-ROT-1)', async () => {
    const page = await mountTool(SectorRotationDom, {
      page: 'sector-rotation',
      answer: (m) =>
        isReq(m, '/api/v1/sectorrotation/options')
          ? ok({ status: 'success', data: ROTATION_OPTIONS })
          : isReq(m, '/api/v1/sectorrotation')
            ? ok({ status: 'success', data: ROTATION })
            : undefined,
    })
    await page.init()
    await waitFor(() => q('svg[aria-label="Sector rotation map"] text.fill-foreground'))
    const map = q('svg[aria-label="Sector rotation map"]') as Element
    const label = map.querySelector('text.fill-foreground') as Element
    expect(label.textContent).toBe('IT')
    const quadrant = map.querySelector('g[letter-spacing] > text') as Element
    const axis = map.querySelector('text.fill-muted-foreground') as Element
    const head = map.querySelector('circle.stroke-background') as Element
    const tailDot = map.querySelector('g > circle:not(.stroke-background)') as Element
    const trail = map.querySelector('polyline') as Element
    const at = (width: number) => {
      removeCss()
      removeCss = phoneCssAt(width, 'phone.css', 'rotation.phone.css')
      return {
        label: phoneRule(label, 'font-size')?.value,
        quadrant: phoneRule(quadrant, 'font-size')?.value,
        axis: phoneRule(axis, 'font-size')?.value,
        head: phoneRule(head, 'r')?.value,
        tail: phoneRule(tailDot, 'r')?.value,
        trail: phoneRule(trail, 'stroke-width')?.value,
        rendered: getComputedStyle(label).fontSize,
      }
    }
    const marks = { quadrant: '60px', axis: '52px', head: '30px', tail: '11px', trail: '6' }
    for (const width of [320, 360, 400]) {
      expect({ width, ...at(width) }).toEqual({ width, label: '64px', rendered: '64px', ...marks })
    }
    for (const width of [401, 412, 767]) {
      expect({ width, ...at(width) }).toEqual({ width, label: '56px', rendered: '56px', ...marks })
    }
    // a tablet draws the web's own sizes
    expect(at(800)).toEqual({
      label: undefined,
      quadrant: undefined,
      axis: undefined,
      head: undefined,
      tail: undefined,
      trail: undefined,
      rendered: expect.not.stringMatching(/^(56|64)px$/),
    })
  })

  test("the EOY chart's year labels take their bars' slots and thin out at 9 or more years, the latest always shown (E-PR-3)", async () => {
    removeCss = phoneCss('phone.css', 'portfolio.phone.css')
    const { EoyChart } = require('@/components/portfolio/EoyChart') as {
      EoyChart: (p: {
        rows: { year: string; portfolio: number; benchmark: number }[]
      }) => ReactElement
    }
    /** The year labels a report of `years` years shows. Each count is a fresh chart: nwsapi
     *  keeps a parent's child positions after children are added, which a browser does not. */
    const shown = async (years: number) => {
      const rows = Array.from({ length: years }, (_, i) => ({
        year: String(2001 + i),
        portfolio: i % 3 === 0 ? -0.05 : 0.12,
        benchmark: 0.1,
      }))
      const main = document.createElement('main')
      main.id = 'oa-tool'
      document.body.append(main)
      const root = createRoot(main)
      try {
        await act(async () => root.render(createElement(EoyChart, { rows })))
        const labels = Array.from(main.querySelectorAll('.flex.pl-12 > span'))
        expect(labels.map((l) => l.textContent)).toEqual(rows.map((r) => r.year))
        // Every label, shown or hidden, is exactly 1/n of the strip, as its bars are in the SVG:
        // flex-1 with no automatic minimum, which would hold a slot at its year's width (about
        // 30 px at 12 px) and push the strip off the card from 9 years at 360 px. A year wider
        // than its slot centres on it. jsdom does no layout, so the browser measurement is in
        // the T11 report (fix round 2); this checks the rules that give it.
        for (const l of labels) {
          expect({
            year: l.textContent,
            minWidth: phoneRule(l, 'min-width')?.value,
            display: getComputedStyle(l).display,
            justify: getComputedStyle(l).justifyContent,
          }).toEqual({ year: l.textContent, minWidth: '0', display: 'flex', justify: 'center' })
          expect(l.className.split(' ')).toContain('flex-1')
        }
        const hidden = labels.filter((l) => getComputedStyle(l).visibility === 'hidden')
        // a hidden label keeps its slot under its bars
        for (const l of hidden) expect(getComputedStyle(l).display).not.toBe('none')
        return labels.filter((l) => !hidden.includes(l)).map((l) => l.textContent)
      } finally {
        await act(async () => root.unmount())
        main.remove()
      }
    }
    expect(await shown(8)).toEqual(['2001', '2002', '2003', '2004', '2005', '2006', '2007', '2008'])
    expect(await shown(9)).toEqual(['2001', '2003', '2005', '2007', '2009'])
    expect(await shown(10)).toEqual(['2002', '2004', '2006', '2008', '2010'])
    expect(await shown(16)).toEqual([
      '2002',
      '2004',
      '2006',
      '2008',
      '2010',
      '2012',
      '2014',
      '2016',
    ])
    expect(await shown(17)).toEqual(['2001', '2005', '2009', '2013', '2017'])
    expect(await shown(26)).toEqual(['2002', '2006', '2010', '2014', '2018', '2022', '2026'])
  })

  /** `html` as tool `tool` renders it in the page (inside #oa-tool), and `portal` as it portals
   *  to <body>; both removed after `check`. jsdom has no layout: these read the cascade, and the
   *  final review's Chrome measurements at 360 and 412 px are in the fix report. */
  function asPhone(
    tool: string,
    files: string[],
    html: string,
    check: (main: HTMLElement, portal: HTMLElement) => void,
    portalHtml = '',
  ) {
    removeCss = phoneCss('phone.css', ...files)
    document.documentElement.dataset.oaTool = tool
    const main = document.createElement('main')
    main.id = 'oa-tool'
    main.innerHTML = html
    const portal = document.createElement('div')
    portal.innerHTML = portalHtml
    document.body.append(main, portal)
    try {
      check(main, portal)
    } finally {
      main.remove()
      portal.remove()
      delete document.documentElement.dataset.oaTool
    }
  }

  test('a crosshair readout never breaks a number: each value keeps its width, its label gives way; only the backtester wraps its mono text (ST2)', () => {
    // StraddleChart.tsx:308-333, shown after a crosshair move
    const row = (label: string, value: string) =>
      `<div class="flex justify-between gap-4"><span class="text-muted-foreground">${label}</span><span>${value}</span></div>`
    asPhone(
      'straddle',
      ['series.phone.css'],
      `<div data-testid="straddle-tooltip" class="pointer-events-none absolute z-10 hidden whitespace-nowrap rounded-md border px-3 py-2 font-mono text-xs" style="display: block; left: 212px; top: 140px">${row('Synthetic Fut', '24,194.05')}${row('Spot Price', '23,750.00')}</div>`,
      (main) => {
        const tip = main.firstElementChild as Element
        // phone.css's backtester rule (overflow-wrap: anywhere on .font-mono) broke "24,194.05"
        // as "24,194." over "05" on every tool page
        expect(phoneRule(tip, 'overflow-wrap')).toBeUndefined()
        // the page's sans with #oa-tool's tabular figures: a pair fits a 141 px column
        expect(phoneRule(tip, 'font-family')?.value).toBe('inherit')
        for (const pair of tip.children) {
          const [label, value] = pair.children as unknown as [Element, Element]
          expect(getComputedStyle(value).whiteSpace).toBe('nowrap')
          expect(getComputedStyle(value).flexShrink).toBe('0')
          expect(getComputedStyle(label).whiteSpace).toBe('nowrap')
          expect(getComputedStyle(label).textOverflow).toBe('ellipsis')
          expect(getComputedStyle(label).minWidth).toBe('0')
        }
      },
    )
    asPhone('portfolio-backtester', [], '<span class="font-mono">x</span>', (main) => {
      expect(phoneRule(main.firstElementChild as Element, 'overflow-wrap')?.value).toBe('anywhere')
    })
  })

  test("Option Greeks' CE and PE cells take the full width, the symbol ellipsizing before the IV (I3, G1)", () => {
    // IVChart.tsx:519-544
    const leg = (side: string, dot: string) =>
      `<div class="flex items-center gap-1.5"><span class="inline-block h-2.5 w-2.5 rounded-full ${dot}"></span><span class="text-muted-foreground">${side}: </span><span class="font-medium">NIFTY01DEC2624000${side}</span><span class="font-medium ml-1">23.25%</span></div>`
    asPhone(
      'ivchart',
      ['series.phone.css'],
      `<div data-slot="card-content"><div class="flex flex-wrap items-center gap-x-6 gap-y-1 mb-4 text-sm"><div><span class="text-muted-foreground">ATM Strike: </span><span class="font-medium">24000</span></div><div><span class="text-muted-foreground">LTP: </span><span class="font-medium">24010.75</span></div>${leg('CE', 'bg-green-500')}${leg('PE', 'bg-red-500')}</div></div>`,
      (main) => {
        const [atm, ltp, ce, pe] = [...(main.querySelector('.gap-x-6') as Element).children]
        for (const cell of [atm, ltp])
          expect(phoneRule(cell as Element, 'grid-column')).toBeUndefined()
        for (const cell of [ce, pe] as Element[]) {
          expect(phoneRule(cell, 'grid-column')?.value).toBe('1 / -1')
          const [dot, side, symbol, iv] = cell.children as unknown as Element[]
          for (const keep of [dot, side, iv] as Element[])
            expect(getComputedStyle(keep).flexShrink).toBe('0')
          const css = getComputedStyle(symbol as Element)
          expect([css.flexShrink, css.minWidth, css.textOverflow]).toEqual(['1', '0', 'ellipsis'])
        }
      },
    )
  })

  test("the builder's metrics keep their Spot | Futures, IV | DTE | Lot grid; only the template library is a sideways row (SB-2, SB-10)", () => {
    // SymbolHeader.tsx:252-255 shares the library's grid words (TemplateGrid.tsx:159)
    asPhone(
      'strategybuilder',
      ['strategy.phone.css'],
      '<div data-testid="symbol-metrics" class="grid grid-cols-2 divide-x divide-y overflow-hidden rounded-b-xl sm:grid-cols-3 sm:divide-y-0 lg:grid-cols-5"><div><span>Spot</span></div><div><span>Futures</span></div><div><span>ATM IV</span></div></div><div class="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6"><button><h4>Short Straddle</h4></button></div>',
      (main) => {
        const [metrics, library] = [...main.children] as Element[]
        expect(phoneRule(metrics as Element, 'display')).toBeUndefined()
        expect(phoneRule(metrics as Element, 'overflow-x')).toBeUndefined()
        expect(phoneRule(metrics as Element, 'grid-template-columns')?.value).toBe(
          'repeat(6, minmax(0, 1fr))',
        )
        expect(phoneRule((metrics as Element).children[2] as Element, 'flex')).toBeUndefined()
        expect(phoneRule(library as Element, 'display')?.value).toBe('flex')
        expect(phoneRule((library as Element).firstElementChild as Element, 'flex')?.value).toBe(
          '0 0 9.5rem',
        )
      },
    )
  })

  test("the builder's P&L legs give the contract the row's width: side and lots by their own cells, Avg under them, LTP under the P&L (SB-5)", () => {
    // PnLTab.tsx:268-322: an open leg (its exit a muted dash) and a closed one
    const leg = (exit: string, closed: string) =>
      `<tr class="${closed}"><td class="text-center"><span>S</span></td><td class="text-right">1</td><td class="min-w-0"><span class="flex min-w-0 items-center gap-2 truncate"><span>24000CE</span><span>01DEC26</span></span></td><td>₹110.05</td><td>₹110.10</td><td>${exit}</td><td>-₹3.25</td></tr>`
    asPhone(
      'strategybuilder',
      ['strategy.phone.css'],
      `<div id="radix-:r1:-content-pnl"><table><tbody>${leg('<span class="text-muted-foreground">—</span>', '')}${leg('<span class="font-semibold">₹90.00</span>', 'bg-rose-500/5')}</tbody></table></div>`,
      (main) => {
        const [open, closed] = [...main.querySelectorAll('tr')] as Element[]
        expect(phoneRule(open as Element, 'grid-template-columns')?.value).toBe(
          '2.25rem auto minmax(0, 1fr) auto auto',
        )
        expect(phoneRule(open as Element, 'grid-template-areas')?.value.split(/\s*\n\s*/)).toEqual([
          '"side lots leg leg pnl"',
          '"avg avg avg ltp exit"',
        ])
        const cells = (tr: Element) => [...tr.children] as Element[]
        // an open leg's LTP takes the exit's place too, at the right edge
        expect(phoneRule(cells(open as Element)[4] as Element, 'grid-column')?.value).toBe('4 / -1')
        expect(getComputedStyle(cells(open as Element)[5] as Element).display).toBe('none')
        // a closed leg shows its exit there instead
        expect(phoneRule(cells(closed as Element)[4] as Element, 'grid-column')).toBeUndefined()
        expect(getComputedStyle(cells(closed as Element)[5] as Element).display).not.toBe('none')
        // the strike, expiry and a Closed tag wrap as words rather than clip
        expect(
          getComputedStyle(cells(open as Element)[2]?.firstElementChild as Element).flexWrap,
        ).toBe('wrap')
      },
    )
  })

  test('the builder\'s P&L head reads as freshness: "Live P&L" in its own case, a neutral Streaming pill and dot (G7, G16)', () => {
    // PnLTab.tsx:188-201
    asPhone(
      'strategybuilder',
      ['strategy.phone.css'],
      '<div id="radix-:r1:-content-pnl"><div class="flex items-center justify-between gap-2 border-b px-4 py-2.5"><div class="flex items-center gap-2"><span class="text-[10px] font-semibold uppercase">Live P&amp;L</span><span class="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400"><span class="relative flex h-1.5 w-1.5"><span class="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75"></span><span class="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500"></span></span>Streaming</span></div></div></div>',
      (main) => {
        const [label, pill] = [...(main.querySelector('.border-b > .flex') as Element).children]
        expect(getComputedStyle(label as Element).textTransform).toBe('none')
        expect(getComputedStyle(pill as Element).textTransform).toBe('none')
        expect(phoneRule(pill as Element, 'background')?.value).toBe('var(--muted)')
        expect(phoneRule(pill as Element, 'color')?.value).toBe('var(--muted-foreground)')
        for (const dot of (pill as Element).querySelectorAll('.rounded-full'))
          expect(phoneRule(dot, 'background')?.value).toBe('var(--foreground)')
      },
    )
  })

  test("Edit Leg's Delete leads the footer, Close between it and Modify; the template dialog's Add Strategy is a full-width 48 px primary, its pickers 44 px (SB-9, G13, G7, G4)", () => {
    // EditLegDialog.tsx:441-466 and TemplateDialog.tsx:181-352, portalled to <body>
    asPhone(
      'strategybuilder',
      ['strategy.phone.css'],
      '',
      (_, portal) => {
        const edit = portal.querySelector('[data-edit]') as Element
        const box = edit.querySelector('.ml-auto') as Element
        expect(getComputedStyle(box).display).toBe('contents')
        const del = edit.querySelector('[aria-label="Delete position"]') as Element
        expect(getComputedStyle(del).order).toBe('-1')
        expect(getComputedStyle(del).width).toBe('44px')
        const template = portal.querySelector('[data-template]') as Element
        const footer = template.querySelector('[data-slot="dialog-footer"]') as Element
        expect(getComputedStyle(footer).flexWrap).toBe('wrap')
        const add = footer.lastElementChild as Element
        expect(add.textContent).toBe('Add Strategy')
        expect(phoneRule(add, 'flex')?.value).toBe('1 0 100%')
        expect(getComputedStyle(add).minHeight).toBe('48px')
        // the primary's colour, not the page's emerald (BUY's green)
        expect(phoneRule(add, 'background')?.value).toBe('var(--primary)')
        expect(phoneRule(add, 'color')?.value).toBe('var(--primary-foreground)')
        for (const control of template.querySelectorAll(
          '[data-slot="select-trigger"], [data-stepper]',
        ))
          expect(getComputedStyle(control).minHeight).toBe('44px')
      },
      '<div data-slot="dialog-content" data-edit><div data-slot="dialog-footer" class="flex-row items-center justify-between gap-2"><button data-slot="button">Close</button><div class="ml-auto flex items-center gap-2"><button data-slot="button">Modify</button><button data-slot="button" aria-label="Delete position" class="h-9 w-9"></button></div></div></div>' +
        '<div data-slot="dialog-content" data-template><div class="flex items-center gap-2"><button data-slot="select-trigger" aria-label="Strike for sell call leg 1" class="h-8 w-[120px]"></button></div><button data-slot="select-trigger" aria-label="Strategy expiry" class="h-9"></button><div data-stepper class="flex h-9 items-center overflow-hidden rounded-md border"><button aria-label="Decrease strategy lots"></button><input><button aria-label="Increase strategy lots"></button></div><div data-slot="dialog-footer" class="flex-row justify-end gap-2"><button data-slot="button">Cancel</button><button data-slot="button" class="bg-emerald-700 text-white">Add Strategy</button></div></div>',
    )
  })

  test('a press on a button selects no text, in the page or in a dialog it portals (T11-18)', () => {
    asPhone(
      'strategybuilder',
      ['strategy.phone.css'],
      '<button data-slot="button">Execute</button>',
      (main, portal) => {
        expect(phoneRule(main.querySelector('button') as Element, 'user-select')?.value).toBe(
          'none',
        )
        for (const button of portal.querySelectorAll('button'))
          expect(phoneRule(button, 'user-select')?.value).toBe('none')
      },
      '<div data-slot="dialog-content"><div data-slot="dialog-footer"><button data-slot="button">Cancel</button><button data-slot="button">Execute (2)</button></div></div><div data-slot="alert-dialog-content"><button>Delete</button></div><div data-radix-popper-content-wrapper><div data-slot="popover-content"><button>Apply</button></div></div>',
    )
  })

  test("Execute Basket's count and Cancel | Execute stay at the sheet's foot while the legs scroll under them (SB-7)", () => {
    // ExecuteBasketDialog.tsx: DialogFooter after the legs table. At 360 dp and font 1.3 the
    // footer was below the sheet's fold and Execute (2) was not on screen (CI run 46287343383).
    asPhone(
      'strategybuilder',
      ['strategy.phone.css'],
      '',
      (_, portal) => {
        const basket = portal.querySelector('[data-basket]') as Element
        const footer = basket.querySelector('[data-slot="dialog-footer"]') as Element
        const css = getComputedStyle(footer)
        expect([css.position, css.bottom]).toEqual(['sticky', '0px'])
        // opaque over the legs it covers, above them, edge to edge across the sheet's padding
        expect(phoneRule(footer, 'background')?.value).toBe('var(--background)')
        expect(Number(css.zIndex)).toBeGreaterThan(0)
        expect(phoneRule(footer, 'margin-inline')?.value).toBe('-24px')
        // the sheet's bottom padding moves into the footer, so it sits on the sheet's edge
        expect(getComputedStyle(basket).paddingBottom).toBe('0px')
        expect(phoneRule(footer, 'padding-bottom')?.value).toBe(
          'calc(16px + env(safe-area-inset-bottom))',
        )
        // other dialogs keep their footer in the flow
        const template = portal.querySelector('[data-template]') as Element
        const plain = template.querySelector('[data-slot="dialog-footer"]') as Element
        expect(getComputedStyle(plain).position).not.toBe('sticky')
      },
      '<div data-slot="dialog-content" data-basket><div class="overflow-hidden rounded-lg border"><div class="max-h-[40vh] overflow-y-auto"><div class="grid grid-cols-[32px_1fr_72px_104px] items-center gap-2"><div></div><div></div><input data-slot="input"><input data-slot="input"></div></div></div><div data-slot="dialog-footer" class="flex-row items-center justify-between sm:justify-between"><div class="text-xs text-muted-foreground">2 of 2 legs selected</div><div class="flex items-center gap-2"><button data-slot="button">Cancel</button><button data-slot="button">Execute (2)</button></div></div></div>' +
        '<div data-slot="dialog-content" data-template><div data-slot="dialog-footer" class="flex-row justify-end gap-2"><button data-slot="button">Cancel</button><button data-slot="button">Add Strategy</button></div></div>',
    )
  })

  test('no text in a dialog, alert dialog or popover is under 12 px either (G6)', () => {
    asPhone(
      'strategybuilder',
      ['strategy.phone.css'],
      '',
      (_, portal) => {
        for (const small of portal.querySelectorAll('span'))
          expect(getComputedStyle(small).fontSize).toBe('12px')
      },
      '<div data-slot="dialog-content"><span class="text-[9px]">CE</span><span class="text-[10px]">Lot size: 65</span><span class="text-[11px]">Expiry</span></div><div data-slot="alert-dialog-content"><span class="text-[11px]">x</span></div><div data-radix-popper-content-wrapper><div data-slot="popover-content"><span class="text-[10px]">y</span></div></div>',
    )
  })

  test("a saved strategy's row shows its name and P&L on one line, its update line, then Delete far from View (SP-1, G13)", () => {
    // StrategyPortfolio.tsx:441-452 (the head) and 587-690 (a row)
    asPhone(
      'strategybuilder-portfolio',
      ['strategy-portfolio.phone.css'],
      '<div class="flex items-start gap-3"><button data-slot="button">Back</button><div><div class="flex items-center gap-2"><h1>Strategy Portfolio</h1></div><p data-head>Saved strategies across your two watchlists.</p></div></div>' +
        '<ul><li><div role="button" aria-expanded="false" class="flex flex-wrap items-start gap-3 p-4"><svg></svg><div class="flex min-w-0 flex-1 flex-col gap-1"><div class="flex items-center gap-2"><span class="truncate text-base font-semibold">NIFTY Short Straddle weekly</span><span class="rounded bg-muted px-2 py-0.5 text-[10px]">NIFTY</span><span class="text-[11px] text-muted-foreground">NFO</span></div><p class="text-[11px] text-muted-foreground">Updated 28 Nov 2026, 03:59 pm · 2 legs · 2 short</p></div><div class="flex items-center gap-3 pr-1"><span class="rounded px-2 py-0.5 text-[10px] bg-emerald-500/15">open</span><span class="min-w-[80px] text-right">-₹20</span></div><div class="flex items-center gap-2"><button data-slot="button" class="h-8 text-xs">View</button><button data-slot="button" aria-label="Delete" class="h-8 w-8"></button></div></div></li></ul>',
      (main) => {
        // the head's subtitle goes; the row's update line, which shares its class words, stays
        expect(getComputedStyle(main.querySelector('[data-head]') as Element).display).toBe('none')
        const row = main.querySelector('[role="button"]') as Element
        const info = row.querySelector('.flex-1') as Element
        const meta = info.querySelector('p') as Element
        expect(getComputedStyle(meta).display).toBe('inline')
        expect(getComputedStyle(meta).fontSize).toBe('12px')
        expect(phoneRule(info, 'grid-column')?.value).toBe('1 / 4')
        const name = info.querySelector('.truncate') as Element
        expect([getComputedStyle(name).display, getComputedStyle(name).fontSize]).toEqual([
          'block',
          '15px',
        ])
        // the P&L on the name's line, at the right
        const pnl = row.querySelector(':scope > .gap-3 > :last-child') as Element
        expect([phoneRule(pnl, 'grid-row')?.value, phoneRule(pnl, 'grid-column')?.value]).toEqual([
          '1',
          '4',
        ])
        // Delete at the far left of the second line, View at the right end
        const view = row.querySelector(':scope > .gap-2 > :first-child') as Element
        const del = row.querySelector('[aria-label="Delete"]') as Element
        expect(getComputedStyle(row.querySelector(':scope > .gap-2') as Element).display).toBe(
          'contents',
        )
        expect(phoneRule(del, 'grid-column')?.value).toBe('1')
        expect(phoneRule(view, 'grid-column')?.value).toBe('3 / -1')
        expect(phoneRule(view, 'justify-self')?.value).toBe('end')
      },
    )
  })

  test('the head shares one gutter: Back without an inset, the tab list holding both 44 px tabs (SP-4a)', () => {
    // StrategyPortfolio.tsx:441-452 (Back) and 489-504 (the tabs); ui/tabs.tsx gives the list h-9
    asPhone(
      'strategybuilder-portfolio',
      ['strategy-portfolio.phone.css'],
      '<div class="flex items-start gap-3"><button data-slot="button" class="has-[>svg]:px-2.5 mt-1">Back</button><div></div></div>' +
        '<div data-slot="tabs"><div data-slot="tabs-list" class="bg-muted inline-flex h-9 w-fit items-center rounded-lg p-[3px] grid w-full max-w-md grid-cols-2"><button data-slot="tabs-trigger" data-state="active" class="inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-2">MyTrades<span class="ml-1 rounded-full text-[10px]">1</span></button><button data-slot="tabs-trigger" data-state="inactive" class="inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-2">Simulation<span class="ml-1 rounded-full text-[10px]">0</span></button></div></div>',
      (main) => {
        const back = main.querySelector('.gap-3 > [data-slot="button"]') as Element
        expect(phoneRule(back, 'padding-left')?.value).toBe('0')
        expect(getComputedStyle(back).minHeight).toBe('44px')
        const list = main.querySelector('[data-slot="tabs-list"]') as Element
        expect(phoneRule(list, 'height')?.value).toBe('auto')
        expect(phoneRule(list, 'min-height')?.value).toBe('50px')
        expect(phoneRule(list, 'align-items')?.value).toBe('stretch')
        for (const tab of main.querySelectorAll('[data-slot="tabs-trigger"]')) {
          expect(phoneRule(tab, 'height')?.value).toBe('auto')
          expect(getComputedStyle(tab).minHeight).toBe('44px')
        }
      },
    )
  })

  test("an open strategy's legs show the whole contract: its CE or PE never clips behind the state (SP-2)", () => {
    // StrategyPortfolio.tsx:714-793
    asPhone(
      'strategybuilder-portfolio',
      ['strategy-portfolio.phone.css'],
      '<ul><li><div class="border-t"><table><tbody><tr><td><div class="flex flex-col"><span>NIFTY01DEC2624000CE</span><span class="text-[10px]">01DEC26</span></div></td><td><span>SELL</span></td><td>65<span class="text-[10px]">(1×65)</span></td><td>₹110.55</td><td><span>₹110.35</span></td><td>—</td><td>+₹13</td><td><span>Open</span></td></tr></tbody></table></div></li></ul>',
      (main) => {
        const tr = main.querySelector('tr') as Element
        expect(phoneRule(tr, 'grid-template-columns')?.value).toBe('auto minmax(0, 1fr) auto')
        expect(phoneRule(tr, 'grid-template-areas')?.value.split(/\s*\n\s*/)).toEqual([
          '"side leg pnl"',
          '"side leg state"',
          '"qty entry now"',
        ])
        const cells = [...tr.children] as Element[]
        // the contract wraps, never clips, if it is ever wider than its column
        const symbol = cells[0]?.querySelector('span') as Element
        expect(getComputedStyle(symbol).overflowWrap).toBe('anywhere')
        expect(phoneRule(cells[0] as Element, 'overflow')).toBeUndefined()
        // the LTP and exit reach over the entry's column, so the P&L's is no wider than it needs
        for (const now of [cells[4], cells[5]] as Element[])
          expect(phoneRule(now, 'grid-column')?.value).toBe('2 / -1')
        expect(phoneRule(cells[3] as Element, 'justify-self')?.value).toBe('start')
      },
    )
  })
})

describe('plan F: the entries, cross-tool links and Vol Surface (T11)', () => {
  /** The server's own replies to the part F routes for SENSEX on BFO (the T4 mock golden). */
  const GOLDEN_F = (
    JSON.parse(
      readFileSync(join(__dirname, '../../../test/golden/expected/mock-sensex.json'), 'utf8'),
    ) as { routesF: Record<string, { status: number; body: JSONValue }> }
  ).routesF
  const goldenF = (name: string) => GOLDEN_F[name] as DomReply

  /** A page that follows a link with react-router, as Strategy Builder and Portfolio do. */
  const linkTo =
    (to: string, label = 'Go') =>
    () =>
      createElement(LinkButton, { to, label })

  test("the shell's link and query checks are the bridge schema's, without zod", () => {
    const { OPEN_PATH, TOOL_SEARCH } = require('./pages') as typeof import('./pages')
    // schemas.ts is native only, so its source is read, never imported
    const schemas = readFileSync(join(__dirname, '../bridge/schemas.ts'), 'utf8')
    expect(schemas).toContain(`export const OPEN_PATH = ${OPEN_PATH}\n`)
    expect(schemas).toContain(`export const TOOL_SEARCH = ${TOOL_SEARCH}\n`)
  })

  test('a link to /optionchain posts one open intent', async () => {
    const shell = await mountShell('ToolShell', linkTo('/optionchain'))
    await click(button('Go'))
    expect(shell.intents).toEqual([{ type: 'open', path: '/optionchain', search: '' }])
    // the page stays as it was, and its route never left the tool
    expect(shell.container.textContent).toBe('Go')
    expect(q('[data-oa-route="root"]')?.hasAttribute('hidden')).toBe(false)
    expect(shell.sent.filter((e) => e.name === 'route').map((e) => e)).toEqual([
      { v: 1, kind: 'event', name: 'route', path: '/oitracker' },
    ])
    // a second tap is a second link
    await click(button('Go'))
    expect(shell.intents).toHaveLength(2)
    expect(shell.sent.filter((e) => e.name === 'toolRoute')).toEqual([])
  })

  test.each([
    ['the web root', '/'],
    ['a path with a query native cannot read', '/strategybuilder?load=a%20b'],
    ['a path past 64 characters', `/${'a'.repeat(64)}`],
    ['an upper-case path', '/OptionChain'],
  ])('a link to %s opens nothing, and the page stays', async (_what, to) => {
    const shell = await mountShell('ToolShell', linkTo(to))
    await click(button('Go'))
    expect(shell.intents).toEqual([])
    expect(shell.container.textContent).toBe('Go')
    expect(q('[data-oa-route="root"]')?.hasAttribute('hidden')).toBe(false)
  })

  test('a link to another page of the same entry shows it and posts toolRoute', async () => {
    const shell = await mountShell('ToolShell', linkTo('/oirange', 'To OI Range'), {
      pages: {
        oitracker: { '/oitracker': linkTo('/oirange', 'To OI Range') },
        oirange: { '/oirange': linkTo('/oitracker', 'To OI Tracker') },
      },
    })
    expect(document.documentElement.dataset.oaTool).toBe('oitracker')
    await click(button('To OI Range'))
    expect(shell.sent.filter((e) => e.name === 'toolRoute')).toEqual([
      { v: 1, kind: 'event', name: 'toolRoute', page: 'oirange' },
    ])
    expect(shell.container.textContent).toBe('To OI Tracker')
    expect(document.documentElement.dataset.oaTool).toBe('oirange')
    expect(
      shell.sent.filter((e) => e.name === 'route').map((e) => (e as { path: string }).path),
    ).toEqual(['/oitracker', '/oirange'])
    expect(shell.intents).toEqual([])
    // and back
    await click(button('To OI Tracker'))
    expect(shell.sent.filter((e) => e.name === 'toolRoute').at(-1)).toEqual({
      v: 1,
      kind: 'event',
      name: 'toolRoute',
      page: 'oitracker',
    })
    expect(document.documentElement.dataset.oaTool).toBe('oitracker')
  })

  test("Strategy Portfolio's Open in builder posts one open intent (the builder is another entry)", async () => {
    const entry = {
      id: 3,
      watchlist: 'mytrades',
      name: 'Short Straddle',
      underlying: 'NIFTY',
      exchange: 'NFO',
      expiry: '27NOV25',
      // an expired contract: the page streams nothing for it
      legs: [
        {
          segment: 'OPTION',
          side: 'SELL',
          lots: 1,
          lotSize: 75,
          expiry: '27NOV25',
          strike: 24500,
          optionType: 'CE',
          price: 120,
          symbol: 'NIFTY27NOV2524500CE',
        },
      ],
      notes: null,
      created_at: '2026-11-20 10:00:00',
      updated_at: '2026-11-20 10:00:00',
    }
    const page = await mountTool(StrategyPortfolioDom, {
      page: 'strategybuilder-portfolio',
      answer: (m) =>
        isReq(m, '/api/strategy-portfolio')
          ? ok({ status: 'success', items: m.query?.watchlist === 'mytrades' ? [entry] : [] })
          : undefined,
    })
    await page.init()
    await waitFor(() => text().includes('Short Straddle') && button('View'))
    expect(page.named('route').map((e) => e.path)).toEqual(['/strategybuilder/portfolio'])
    await click(button('View'))
    expect(page.intents()).toEqual([{ type: 'open', path: '/strategybuilder', search: 'load=3' }])
    // the list is still there; nothing in the entry moved
    expect(text()).toContain('Short Straddle')
    expect(page.named('route').map((e) => e.path)).toEqual(['/strategybuilder/portfolio'])
    expect(page.named('toolRoute')).toEqual([])
  })

  test("native's tool.refresh mounts Strategy Portfolio again: its list is read anew, with the builder's latest save", async () => {
    const entry = (id: number, name: string, lots: number) => ({
      id,
      watchlist: 'mytrades',
      name,
      underlying: 'NIFTY',
      exchange: 'NFO',
      expiry: '27NOV25',
      legs: [
        {
          segment: 'OPTION',
          side: 'SELL',
          lots,
          lotSize: 75,
          expiry: '27NOV25',
          strike: 24500,
          optionType: 'CE',
          price: 120,
          symbol: 'NIFTY27NOV2524500CE',
        },
      ],
      notes: null,
      created_at: '2026-11-20 10:00:00',
      updated_at: '2026-11-20 10:00:00',
    })
    let saved = [entry(3, 'Short Straddle', 1)]
    const page = await mountTool(StrategyPortfolioDom, {
      page: 'strategybuilder-portfolio',
      answer: (m) =>
        isReq(m, '/api/strategy-portfolio')
          ? ok({ status: 'success', items: m.query?.watchlist === 'mytrades' ? saved : [] })
          : undefined,
    })
    await page.init()
    await waitFor(() => text().includes('Short Straddle'))
    const reads = page.requests('/api/strategy-portfolio').length
    // the builder over it saves a new strategy and updates this one
    saved = [entry(4, 'Iron Condor', 1), entry(3, 'Short Straddle', 2)]
    expect(text()).not.toContain('Iron Condor')
    await page.push('tool.refresh', null)
    await waitFor(() => text().includes('Iron Condor'))
    expect(page.requests('/api/strategy-portfolio').length).toBeGreaterThan(reads)
    // the page loaded again on its own, in place: no reload, no route change, no error
    expect(page.named('route').map((e) => e.path)).toEqual(['/strategybuilder/portfolio'])
    expect(page.named('error')).toEqual([])
    expect(page.named('pageError')).toEqual([])
  })

  test("search 'load=3' reaches the builder's useSearchParams", async () => {
    const page = await mountTool(StrategyBuilderDom, { page: 'strategybuilder', search: 'load=3' })
    await page.init()
    await waitFor(() => page.requests('/api/strategy-portfolio/3').length > 0)
    expect(page.requests('/api/strategy-portfolio/3')).toEqual([
      expect.objectContaining({ method: 'GET', path: '/api/strategy-portfolio/3' }),
    ])
    expect(page.named('error')).toEqual([])
  })

  test('a tool.init whose search native could not have sent is refused', async () => {
    const page = await mountTool(StrategyBuilderDom, { page: 'strategybuilder' })
    await page.push(TOOL_TOPICS.init, { ...initFor('strategybuilder'), search: 'load=3#x' })
    expect(page.named('error')).toEqual([expect.objectContaining({ name: 'error', load: true })])
    expect(q('#oa-tool')).toBeNull()
  })

  /** Vol Surface with the golden surface loaded: what reached Plotly, the last call first. */
  async function loadSurface(o: { webgl?: boolean } = {}) {
    if (o.webgl === false) {
      jest
        .spyOn(HTMLCanvasElement.prototype, 'getContext')
        .mockImplementation((() => null) as unknown as HTMLCanvasElement['getContext'])
    }
    mockPlotly.react.mockClear()
    const reply = goldenF('get_vol_surface_data')
    expect(reply.status).toBe(200)
    const page = await mountTool(VolSurfaceDom, {
      page: 'volsurface',
      answer: (m) => (isReq(m, '/volsurface/api/surface-data') ? reply : undefined),
    })
    await page.init()
    // the entry presses Load Surface itself (owner request, 28 Nov)
    await waitFor(() => mockPlotly.react.mock.calls.length > 0)
    const drawn = () => {
      const fig = mockPlotly.react.mock.calls.at(-1)?.[1] as {
        data: ({ type: string } & Record<string, unknown>)[]
        layout: Record<string, unknown>
        config: Record<string, unknown>
      }
      return { type: fig.data[0]?.type, trace: fig.data[0], layout: fig.layout, config: fig.config }
    }
    return { page, drawn }
  }

  test('without WebGL Plotly.react gets a heatmap; with it the surface; a webglcontextlost replots as a heatmap', async () => {
    const gl = await loadSurface()
    expect(gl.drawn().type).toBe('surface')
    // rotation is the scene's: no false dragmode on the layout; one mode bar button (V4)
    expect(gl.drawn().layout.dragmode).toBeUndefined()
    expect(gl.drawn().config).toMatchObject({
      scrollZoom: false,
      displayModeBar: true,
      modeBarButtons: [['resetCameraLastSave3d']],
    })
    await waitFor(() => gl.page.named('toolReady').length > 0)
    expect(gl.page.named('toolReady')[0]?.info).toEqual({
      page: 'volsurface',
      csp: true,
      webgl: true,
      surface: '3d',
    })
    // the WebView lets the context go: the same figure again, as the map
    const calls = mockPlotly.react.mock.calls.length
    const canvas = document.createElement('canvas')
    q('.js-plotly-plot, [class~="js-plotly-plot"]')?.append(canvas) ?? document.body.append(canvas)
    await act(async () => {
      canvas.dispatchEvent(new Event('webglcontextlost'))
    })
    expect(mockPlotly.react.mock.calls.length).toBe(calls + 1)
    expect(gl.drawn().type).toBe('heatmap')
    expect(gl.drawn().layout.dragmode).toBe(false)
    expect(gl.drawn().layout.scene).toBeUndefined()
    expect(gl.drawn().config).toMatchObject({ scrollZoom: false, displayModeBar: false })
    await gl.page.unmount()

    const none = await loadSurface({ webgl: false })
    expect(none.drawn().type).toBe('heatmap')
    await waitFor(() => none.page.named('toolReady').length > 0)
    expect(none.page.named('toolReady')[0]?.info).toMatchObject({
      webgl: false,
      surface: 'heatmap',
    })
  })

  test("native's Map | 3D choice redraws the figure (ux-bar F12-07)", async () => {
    const { page, drawn } = await loadSurface()
    expect(drawn().type).toBe('surface')
    await page.push('tool.surfaceMode', 'map')
    expect(drawn().type).toBe('heatmap')
    const calls = mockPlotly.react.mock.calls.length
    // the same choice again, or one that is not a mode, draws nothing
    await page.push('tool.surfaceMode', 'map')
    await page.push('tool.surfaceMode', 'heatmap')
    expect(mockPlotly.react.mock.calls.length).toBe(calls)
    await page.push('tool.surfaceMode', '3d')
    expect(drawn().type).toBe('surface')
  })

  test('below 768 px Vol Surface opens as the map until native says otherwise (ruling 11)', async () => {
    const width = window.innerWidth
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 360 })
    try {
      const { page, drawn } = await loadSurface()
      expect(drawn().type).toBe('heatmap')
      expect((drawn().layout.margin as Record<string, number>).b).toBe(76)
      await page.push('tool.surfaceMode', '3d')
      expect(drawn().type).toBe('surface')
      // the page's 3D figure, readable at 360 (G6): its 10 px scene ticks at 12, the colorbar under
      // the scene, full width, as the map has it; hover at 13; rotation still the scene's
      type Obj = Record<string, unknown>
      const scene = drawn().layout.scene as Record<string, Obj>
      for (const axis of ['xaxis', 'yaxis', 'zaxis'])
        expect((scene[axis]?.tickfont as Obj | undefined)?.size).toBe(12)
      expect(drawn().trace?.colorbar).toMatchObject({
        orientation: 'h',
        len: 1,
        tickfont: { size: 12 },
        title: { text: 'IV %', font: { size: 12 } },
      })
      expect((drawn().layout.hoverlabel as Record<string, Obj>).font?.size).toBe(13)
      expect(drawn().layout.dragmode).toBeUndefined()
      expect(scene.dragmode).toBeUndefined()
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: width })
    }
  })

  describe('Vol Surface draws on open, without a press (owner request, 28 Nov)', () => {
    const SURFACE = '/volsurface/api/surface-data'
    const EXPIRIES = '/search/api/expiries'
    /** Each underlying's own expiries, so a request shows whose it carries. */
    const EXPIRIES_OF: Record<string, string[]> = {
      SENSEX: ['04-DEC-26', '11-DEC-26'],
      BANKEX: ['05-DEC-26', '12-DEC-26'],
    }
    /** The page over the test bridge, its surface route answered by `reply` (the golden). */
    async function openSurface(
      reply: (m: DomRequest) => DomReply | Promise<DomReply> = () =>
        goldenF('get_vol_surface_data'),
      underlyings?: () => Promise<DomReply>,
    ) {
      mockPlotly.react.mockClear()
      const page = await mountTool(VolSurfaceDom, {
        page: 'volsurface',
        answer: (m) => {
          // one guard narrows the other's branch to never: the query read goes through the request
          const req = m as DomRequest
          if (isReq(m, SURFACE)) return reply(req)
          if (underlyings && isReq(req, '/search/api/underlyings')) return underlyings()
          if (!isReq(req, EXPIRIES)) return undefined
          return ok({ status: 'success', expiries: EXPIRIES_OF[req.query?.underlying ?? ''] ?? [] })
        },
      })
      await page.init()
      return page
    }
    /** What a surface request asked for. */
    const asked = (r: DomRequest | undefined) => {
      const b = r?.body as { underlying?: string; expiry_dates?: string[] } | undefined
      return { underlying: b?.underlying, expiry_dates: b?.expiry_dates }
    }
    /**
     * The rest of the test on React's own scheduler, as the WebView runs it: under act() the page's
     * commit and its effects flush in one synchronous pass, which hides what the entry sees between
     * them (review of ab3038a). Events go straight to the DOM; waits are plain timers.
     */
    function realScheduling() {
      win.IS_REACT_ACT_ENVIRONMENT = false
      const restore = () => {
        win.IS_REACT_ACT_ENVIRONMENT = true
      }
      const tap = (el: Element | null) => {
        if (!el) throw new Error('nothing to tap')
        el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
      }
      const until = async (check: () => unknown, ms = 4000) => {
        const end = Date.now() + ms
        while (!check()) {
          if (Date.now() > end) throw new Error('until timed out')
          await new Promise((r) => setTimeout(r, 5))
        }
      }
      const pause = (ms = 300) => new Promise((r) => setTimeout(r, ms))
      const pick = async (u: string) => {
        tap(q('#oa-tool [data-slot="popover-trigger"]'))
        await until(() => q(`[cmdk-item][data-value="${u}"]`))
        tap(q(`[cmdk-item][data-value="${u}"]`))
      }
      return { restore, tap, until, pause, pick }
    }
    /** Lets the page and the entry run a while: a press that is not due would come within it. */
    const settle = () => act(() => new Promise((r) => setTimeout(r, 300)))
    const pickUnderlying = async (u: string) => {
      await click(q('#oa-tool [data-slot="popover-trigger"]'))
      await waitFor(() => q(`[cmdk-item][data-value="${u}"]`))
      await click(q(`[cmdk-item][data-value="${u}"]`))
    }

    test('open: one surface request and the figure, with no press; an expiry toggled or another strike count asks for none', async () => {
      const page = await openSurface()
      await waitFor(() => mockPlotly.react.mock.calls.length > 0)
      await settle()
      expect(page.requests(SURFACE)).toHaveLength(1)
      expect(page.requests(SURFACE)[0]?.body).toMatchObject({
        underlying: 'SENSEX',
        expiry_dates: ['04DEC26', '11DEC26'],
      })
      expect(q('#oa-tool [data-slot="badge"]')).not.toBeNull()
      // an expiry off and on again: the trader's Load Surface would draw them, the entry does not
      for (let i = 0; i < 2; i++) {
        await click(
          [...document.querySelectorAll('#oa-tool button')].find(
            (b) => b.textContent === '11-DEC-26',
          ) ?? null,
        )
        await settle()
      }
      expect(page.requests(SURFACE)).toHaveLength(1)
      // another strike count: the page keeps its surface, the entry presses nothing
      const strikes = document.querySelectorAll('#oa-tool [data-slot="select-trigger"]')[1] ?? null
      expect(strikes?.textContent).toBe('40 Strikes')
      await act(async () => {
        strikes?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      })
      await waitFor(() =>
        [...document.querySelectorAll('[data-slot="select-item"]')].find(
          (i) => i.textContent === '20 Strikes',
        ),
      )
      await click(
        [...document.querySelectorAll('[data-slot="select-item"]')].find(
          (i) => i.textContent === '20 Strikes',
        ) ?? null,
      )
      await waitFor(() => strikes?.textContent === '20 Strikes')
      await settle()
      expect(page.requests(SURFACE)).toHaveLength(1)
      // the trader's own press still loads, with the new count
      await click(button('Load Surface'))
      await waitFor(() => page.requests(SURFACE).length === 2)
      expect(page.requests(SURFACE)[1]?.body).toMatchObject({ strike_count: 20 })
    })

    test('another underlying: exactly one more surface request, for it', async () => {
      const page = await openSurface()
      await waitFor(() => q('#oa-tool [data-slot="badge"]'))
      await pickUnderlying('BANKEX')
      await waitFor(() => page.requests(SURFACE).length === 2)
      await settle()
      expect(page.requests(SURFACE)).toHaveLength(2)
      expect(page.requests(SURFACE)[1]?.body).toMatchObject({ underlying: 'BANKEX' })
      await waitFor(() => q('#oa-tool [data-slot="badge"]'))
    })

    test('a failed load is not tried again: the button waits for the trader', async () => {
      const page = await openSurface(() => ({
        status: 500,
        body: { status: 'error', message: 'Failed to compute the surface' },
      }))
      await waitFor(() => page.requests(SURFACE).length === 1)
      await waitFor(() => button('Load Surface')?.disabled === false)
      await settle()
      await settle()
      expect(page.requests(SURFACE)).toHaveLength(1)
      expect(q('#oa-tool [data-slot="badge"]')).toBeNull()
      // the trader taps it: that one goes
      await click(button('Load Surface'))
      await waitFor(() => page.requests(SURFACE).length === 2)
    })

    test("a failed load, then another underlying: the one request that follows carries that underlying's own expiries", async () => {
      // the page's underlying list comes late and has no SENSEX, so the page moves to BANKEX by
      // itself after SENSEX's load failed, a render outside any event. (jsdom commits the page's
      // clearing of the expiries before the entry looks; the WebView's order, the new name first,
      // is replayed in volSurfaceAutoLoad.test.ts.)
      let list: (r: DomReply) => void = () => {}
      const late = new Promise<DomReply>((r) => {
        list = r
      })
      const page = await openSurface(
        (m) =>
          (m.body as { underlying?: string }).underlying === 'SENSEX'
            ? { status: 500, body: { status: 'error', message: 'Failed to compute the surface' } }
            : goldenF('get_vol_surface_data'),
        () => late,
      )
      await waitFor(() => page.requests(SURFACE).length === 1)
      await waitFor(() => button('Load Surface')?.disabled === false)
      const real = realScheduling()
      try {
        // SENSEX's expiries are still selected and the button pressable when BANKEX shows
        list(ok({ status: 'success', underlyings: ['BANKEX'] }))
        await real.until(() => page.requests(SURFACE).length === 2)
        await real.pause()
        expect(page.requests(SURFACE).map(asked)).toEqual([
          { underlying: 'SENSEX', expiry_dates: ['04DEC26', '11DEC26'] },
          { underlying: 'BANKEX', expiry_dates: ['05DEC26', '12DEC26'] },
        ])
        await real.until(() => q('#oa-tool [data-slot="badge"]'))
      } finally {
        real.restore()
      }
    })

    test('another underlying while the first load runs: one more request, for it, once that load ends', async () => {
      let release: () => void = () => {}
      const held = new Promise<void>((r) => {
        release = r
      })
      const page = await openSurface(async (m) => {
        if ((m.body as { underlying?: string }).underlying === 'SENSEX') await held
        return goldenF('get_vol_surface_data')
      })
      await waitFor(() => page.requests(SURFACE).length === 1)
      expect(button('Loading...')).not.toBeNull()
      const real = realScheduling()
      try {
        await real.pick('BANKEX')
        await real.until(
          () => q('#oa-tool [data-slot="popover-trigger"]')?.textContent === 'BANKEX',
        )
        await real.pause()
        // nothing more while SENSEX's load is still out
        expect(page.requests(SURFACE)).toHaveLength(1)
        release()
        await real.until(() => page.requests(SURFACE).length === 2)
        await real.pause()
        expect(page.requests(SURFACE).map(asked)).toEqual([
          { underlying: 'SENSEX', expiry_dates: ['04DEC26', '11DEC26'] },
          { underlying: 'BANKEX', expiry_dates: ['05DEC26', '12DEC26'] },
        ])
        await real.until(() => button('Load Surface')?.disabled === false)
      } finally {
        real.restore()
      }
    })

    test('nothing is pressed while the WebView is hidden; the press comes when it is shown', async () => {
      const state = jest.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
      const page = await openSurface()
      await waitFor(() => button('Load Surface')?.disabled === false)
      await settle()
      expect(page.requests(SURFACE)).toHaveLength(0)
      state.mockReturnValue('visible')
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'))
      })
      await waitFor(() => page.requests(SURFACE).length === 1)
      await settle()
      expect(page.requests(SURFACE)).toHaveLength(1)
    })
  })

  test("a tap on a titled cell shows its tip; a tap elsewhere or native's back closes it (F11-06)", async () => {
    const reply = goldenF('get_strike_profile')
    const page = await mountTool(OptionToolsDom, {
      page: 'strikeprofile',
      answer: (m) => (isReq(m, '/strikeprofile/api/profile-data') ? reply : undefined),
    })
    await page.init()
    await waitFor(() => q('#oa-tool tbody td[title]'))
    // the ATM row's first priced cell: its strike's call and put GEX, with their OI
    const atm = [...document.querySelectorAll('#oa-tool tbody tr')].find((r) =>
      r.querySelector('th')?.className.split(' ').includes('font-bold'),
    )
    const cell = atm?.querySelector('td[title]') as HTMLElement
    await click(cell)
    const tip = () => document.querySelectorAll('[data-oa-tip]')
    expect(tip()).toHaveLength(1)
    expect(tip()[0]?.getAttribute('role')).toBe('status')
    for (const part of ['Call GEX', 'Put GEX', 'OI']) expect(tip()[0]?.textContent).toContain(part)
    expect(tip()[0]?.textContent).toBe(cell.getAttribute('title'))
    expect(cell.hasAttribute('data-oa-tip-cell')).toBe(true)
    // the page's own markup is untouched
    expect(cell.getAttribute('title')).toContain('Call GEX')

    // a tap elsewhere closes it
    await act(async () => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    })
    expect(tip()).toHaveLength(0)
    expect(cell.hasAttribute('data-oa-tip-cell')).toBe(false)

    // native's back closes it before anything else, and says so
    await click(cell)
    expect(tip()).toHaveLength(1)
    await page.push('tool.back', null)
    expect(tip()).toHaveLength(0)
    expect(page.named('back').at(-1)).toEqual({ v: 1, kind: 'event', name: 'back', handled: true })
    // and the same cell opens it again; a second tap on it closes it
    await click(cell)
    expect(tip()).toHaveLength(1)
    await click(cell)
    expect(tip()).toHaveLength(0)
  })
})

describe('polling mode (plan F RF 6)', () => {
  // The web's own MarketDataManager, which Strategy Builder and its portfolio stream through, on
  // the page's shims (dom/web/network.ts) over a bridge that answers as the tool gateway does
  // under polling: its emulation closes the socket as it opens (whenPolling 'fail').
  type Globals = Record<string, unknown>
  const w = window as unknown as Globals
  const NAMES = ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'open']
  let saved: Array<[string, PropertyDescriptor | undefined]> = []
  beforeEach(() => {
    saved = NAMES.map((k) => [k, Object.getOwnPropertyDescriptor(window, k)])
  })
  afterEach(() => {
    for (const [k, d] of saved) {
      if (d) Object.defineProperty(window, k, d)
      else delete w[k]
    }
    delete (navigator as unknown as Globals).sendBeacon
  })
  const flush = () => new Promise<void>((r) => setTimeout(r, 0))

  test('polling mode: the real MarketDataManager in jsdom gets three errors and a clean close, and sends its first multiquotes within 6 s (RF 6)', async () => {
    const { createDomClient } = require('~/dom/web/client') as typeof import('~/dom/web/client')
    const { installNetworkShims } =
      require('~/dom/web/network') as typeof import('~/dom/web/network')
    const { DOM_WS_URL } =
      require('~/dom/bridge/protocol') as typeof import('~/dom/bridge/protocol')
    const { MarketDataManager } =
      require('@/lib/MarketDataManager') as typeof import('@/lib/MarketDataManager')
    const ACCEPTED: DomReply = { status: 202, body: null }
    const events: string[] = []
    const polls: { at: number; body: JSONValue | undefined }[] = []
    const messages: DomToNative[] = []
    let client: ReturnType<typeof createDomClient> | null = null
    const answer = (m: DomToNative): DomReply => {
      if (m.kind === 'socket' && m.op === 'open') {
        const sid = m.sid
        setTimeout(() => client?.deliver([{ kind: 'socket', sid, event: 'close' }]), 0)
        return ACCEPTED
      }
      if (m.kind !== 'request') return ACCEPTED
      switch (m.path) {
        case '/auth/csrf-token':
          return { status: 200, body: { csrf_token: 'native' } }
        case '/api/websocket/config':
          return { status: 200, body: { status: 'success', websocket_url: DOM_WS_URL } }
        case '/api/websocket/apikey':
          return { status: 200, body: { status: 'success', api_key: NATIVE_KEY } }
        case '/api/v1/multiquotes':
          polls.push({ at: Date.now(), body: m.body })
          return {
            status: 200,
            body: {
              status: 'success',
              results: [{ symbol: 'NIFTY', exchange: 'NSE_INDEX', data: { ltp: 24010.5 } }],
            },
          }
        default:
          return { status: 404, body: { status: 'error', message: 'none' } }
      }
    }
    client = createDomClient(async (m) => {
      messages.push(m as DomToNative)
      return answer(m as DomToNative)
    })
    installNetworkShims(window, client)
    // the socket the manager makes, watched from the outside
    const Bridged = window.WebSocket
    w.WebSocket = class extends Bridged {
      constructor(url: string | URL) {
        super(url)
        this.addEventListener('error', () => events.push('error'))
        this.addEventListener('close', (e) => events.push(`close ${e.code} ${e.wasClean}`))
      }
    }
    MarketDataManager.resetInstance()
    const m = MarketDataManager.getInstance()
    const ticks: unknown[] = []
    try {
      m.subscribe('NIFTY', 'NSE_INDEX', 'LTP', (d) => ticks.push(d))
      const start = Date.now()
      await m.connect()
      for (let i = 0; i < 600 && polls.length === 0; i++) await flush()
      expect(events).toEqual(['error', 'error', 'error', 'close 1000 true'])
      expect(m.getState().isFallbackMode).toBe(true)
      expect(polls).toHaveLength(1)
      expect((polls[0]?.at ?? Number.POSITIVE_INFINITY) - start).toBeLessThan(6_000)
      // the page's own placeholder key, which the gateway drops (the HTTP client adds the real one)
      expect(polls[0]?.body).toEqual({
        apikey: NATIVE_KEY,
        symbols: [{ symbol: 'NIFTY', exchange: 'NSE_INDEX' }],
      })
      await flush()
      expect(ticks).toEqual([
        expect.objectContaining({ data: expect.objectContaining({ ltp: 24010.5 }) }),
      ])
      // one socket, never opened again: the fallback stands
      expect(messages.filter((x) => x.kind === 'socket')).toHaveLength(1)
    } finally {
      MarketDataManager.resetInstance()
    }
  })
})

test("a view-only seed marks the page, with the warning tone's colours, and a trading seed clears it (re-score)", () => {
  // required here: imported at the top, the web stores would load before the first test's
  // rehydrated theme is in place
  const { seedStores } = require('./seed') as typeof import('./seed')
  const html = document.documentElement
  seedStores({ broker: 'zerodha', capabilities: CAPS, viewOnly: true }, 'light', 'strategybuilder')
  expect(html.hasAttribute('data-oa-view-only')).toBe(true)
  expect(html.style.getPropertyValue('--oa-warning')).toBe(tokens.status.light.warning)
  expect(html.style.getPropertyValue('--oa-on-warning')).toBe(tokens.status.light.onWarning)
  seedStores({ broker: 'zerodha', capabilities: CAPS, viewOnly: false }, 'dark', 'strategybuilder')
  expect(html.hasAttribute('data-oa-view-only')).toBe(false)
  expect(html.style.getPropertyValue('--oa-warning')).toBe(tokens.status.dark.warning)
  // a native build before 0.5.0 sends no flag: a page that trades
  seedStores({ broker: 'zerodha', capabilities: CAPS }, 'dark', 'strategybuilder')
  expect(html.hasAttribute('data-oa-view-only')).toBe(false)
})
