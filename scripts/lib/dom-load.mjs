// Loads an exported DOM page in jsdom as the WebView does (design 7.7): the page's own html, its
// inline scripts with the host's injected object, then its one bundle. What the bytes that ship do
// at load is what the device gets, so a page that throws at load, or that runs without its CSP or
// its import.meta.env seed, fails here before any device sees it. A tool page is then told what
// native tells it once it has loaded (tool.init), on Android's WebView, whose localStorage is null,
// and must say it is ready. jsdom has no canvas and no layout, so what the prelude, the entry and
// the shell's first render do is checked, not the drawing.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { JSDOM, VirtualConsole } from 'jsdom'

const WWW = 'www.bundle'
const INLINE = /<script>([\s\S]*?)<\/script>/g

/** The tool each entry is opened on here: one of its own (src/features/tools/entries.tsx
 *  TOOL_ENTRY; scripts/check-dom-export.test.mjs keeps the two the same). */
export const TOOL_PAGE = {
  OptionToolsDom: 'maxpain',
  PortfolioToolsDom: 'portfolio-backtester',
  SectorRotationDom: 'sector-rotation',
  SeriesToolsDom: 'ivchart',
  StrategyBuilderDom: 'strategybuilder',
  StrategyPortfolioDom: 'strategybuilder-portfolio',
  VolSurfaceDom: 'volsurface',
}

/** The props the host gives a page: a tool page is opened on one of its entry's tools. */
export function initialProps(page) {
  if (page.marker === 'chartDom') return { scheme: 'dark' }
  return { scheme: 'dark', page: TOOL_PAGE[page.entry] ?? 'maxpain', reduceMotion: true }
}

/** What native seeds a tool page with (src/dom/bridge/protocol.ts ToolSeed). */
const TOOL_SEED = {
  broker: 'zerodha',
  capabilities: {
    broker_name: 'zerodha',
    broker_type: 'IN_stock',
    supported_exchanges: ['NSE', 'NFO', 'BSE', 'BFO', 'MCX'],
    leverage_config: false,
  },
}

/** What native's outbox hands a tool page once it says it loaded (ToolScreen's 'loaded'), in one
 *  batch: tool.init, then Vol Surface's Map | 3D (a phone's default, the map). */
export function nativePushes(pageId) {
  const pushes = [{ kind: 'push', topic: 'tool.init', payload: { page: pageId, seed: TOOL_SEED } }]
  if (pageId === 'volsurface') {
    pushes.push({ kind: 'push', topic: 'tool.surfaceMode', payload: 'map' })
  }
  return pushes
}

/** The events a page sent the host (each `$$native_action`'s first argument). */
function events(posted) {
  const out = []
  for (const m of posted) {
    try {
      const e = JSON.parse(m)?.data?.args?.[0]
      if (e?.kind === 'event') out.push(e)
    } catch {
      // not JSON: the page's own message, not an event
    }
  }
  return out
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

/** Waits until `ok()` or `ms` have passed; whether it became true. */
async function until(ok, ms) {
  const end = Date.now() + ms
  while (!ok()) {
    if (Date.now() >= end) return false
    await wait(25)
  }
  return true
}

/** Loads `page` (a domPages() entry of `dir`) and reports, after `settleMs`: an exception its
 *  script threw while it evaluated, the CSP <meta> it installed, its import.meta.env, the prelude
 *  literal its entry wrote on <html>, and every message it posted to the host. A tool page that
 *  said it loaded is then delivered nativePushes() through its imperative handle, as native does,
 *  and `init` says whether that threw, what the page answered, and whether it said toolReady
 *  within `readyMs` (its CSP probe alone takes 1 s). */
export async function loadPage(dir, page, { settleMs = 1500, readyMs = 10000 } = {}) {
  const errors = []
  const vc = new VirtualConsole()
  vc.on('jsdomError', (e) => errors.push(String(e?.detail?.message ?? e?.message ?? e)))
  // the head and body without their scripts: those run below, in their order
  const html = page.html.replace(/<script\b[\s\S]*?<\/script>/g, '')
  const dom = new JSDOM(html, {
    runScripts: 'outside-only',
    url: `file:///android_asset/${WWW}/${page.name}`,
    virtualConsole: vc,
    pretendToBeVisual: true,
  })
  const w = dom.window
  const posted = []
  const injected = JSON.stringify({
    EXPO_DOM_HOST_OS: 'android',
    initialProps: { names: ['bridge'], props: initialProps(page) },
  })
  w.ReactNativeWebView = {
    postMessage: (m) => posted.push(String(m)),
    injectedObjectJson: () => injected,
  }
  // What every WebView has and jsdom does not: User Timing (Expo's inline polyfill binds it) and
  // the text codecs
  w.performance.measure ??= () => {}
  w.performance.clearMeasures ??= () => {}
  w.TextEncoder ??= TextEncoder
  w.TextDecoder ??= TextDecoder
  // What Android's WebView has and a browser does not: no DOM storage, so localStorage is null.
  // @expo/dom-webview never turns it on (DomWebView.kt), and a persisted store's first write
  // threw on every device, inside tool.init (CI run 46091731232).
  Object.defineProperty(w, 'localStorage', { configurable: true, get: () => null })
  // each <script> runs on its own, as in a browser: one that throws does not stop the next
  let thrown = null
  const run = (code) => {
    try {
      w.eval(code)
    } catch (e) {
      thrown ??= String(e?.message ?? e)
    }
  }
  for (const m of page.html.matchAll(INLINE)) run(m[1])
  for (const s of page.scripts) run(readFileSync(join(dir, WWW, s.file), 'utf8'))
  await wait(settleMs)
  const metas = [...w.document.head.querySelectorAll('meta')]
  const csp = metas.find((m) => m.httpEquiv === 'Content-Security-Policy')?.content ?? null
  const env = w.__ExpoImportMetaRegistry?.env ?? null
  const prelude = w.document.documentElement.dataset.oaPrelude ?? null
  const init = page.marker === 'toolDom' ? await toolInit(w, page, posted, readyMs) : null
  const result = { thrown, errors, csp, env, prelude, posted, init }
  w.close()
  return result
}

/** Tells a loaded tool page what native tells it, and waits for its toolReady. */
async function toolInit(w, page, posted, readyMs) {
  const id = TOOL_PAGE[page.entry] ?? null
  const init = { page: id, delivered: false, threw: null, refused: null, ready: false }
  // native waits for 'loaded' (a page that never says it is a problem of its own)
  if (id === null || !events(posted).some((e) => e.name === 'loaded')) return init
  const handle = w._domRefProxy
  if (typeof handle?.deliver !== 'function') {
    init.threw = 'no imperative handle with deliver'
    return init
  }
  init.delivered = true
  try {
    handle.deliver(nativePushes(id))
  } catch (e) {
    init.threw = String(e?.message ?? e)
  }
  const said = (pred) => events(posted).find(pred)
  const ready = (e) => e.name === 'toolReady'
  const refused = (e) => e.name === 'error' && e.load === true
  await until(() => Boolean(said(ready) || said(refused)), readyMs)
  init.ready = Boolean(said(ready))
  init.refused = said(refused)?.message ?? null
  return init
}

/** What makes a loaded page unfit to ship. */
export function loadProblems(name, r, needles) {
  const problems = []
  if (r.thrown !== null) problems.push(`${name}: threw while it loaded: ${r.thrown}`)
  if (r.csp !== needles.policy) {
    problems.push(`${name}: no release CSP <meta> after load (got ${JSON.stringify(r.csp)})`)
  }
  if (r.env === null || r.env.VITE_API_URL !== '') {
    problems.push(`${name}: import.meta.env is not seeded after load`)
  }
  if (r.prelude !== needles.prelude) {
    problems.push(`${name}: its entry never ran (no data-oa-prelude after load)`)
  }
  if (!r.posted.some((m) => m.includes('"loaded"'))) {
    problems.push(`${name}: never told the host it loaded`)
  }
  if (r.init) {
    if (r.init.page === null) {
      problems.push(`${name}: no tool to open its entry on (scripts/lib/dom-load.mjs TOOL_PAGE)`)
    }
    if (r.init.threw !== null) problems.push(`${name}: tool.init threw: ${r.init.threw}`)
    if (r.init.refused !== null) problems.push(`${name}: refused tool.init: ${r.init.refused}`)
    if (r.init.delivered && !r.init.ready) {
      problems.push(`${name}: never told the host it was ready after tool.init`)
    }
  }
  return problems
}
