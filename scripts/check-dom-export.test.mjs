import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { compare, measure } from './check-bundles.mjs'
import { RUNTIME_FILES } from './gen-chart-runtime.mjs'
import {
  CHART_RUNTIME,
  checkChartRuntime,
  checkDomExport,
  DOM_MARKERS,
  domPages,
  pageNeedles,
  preludeNeedles,
} from './lib/dom-export.mjs'
import { loadPage, loadProblems, nativePushes, TOOL_PAGE } from './lib/dom-load.mjs'

const NEEDLES = preludeNeedles()
/** What a page's JS holds when its prelude shipped: the policy, the env seed and the literal. */
const PRELUDE_JS = `var P="${NEEDLES.policy}",E={MODE:'production',VITE_API_URL:''},L='${NEEDLES.prelude}';`
/** The chart page's: its own policy (chart sync design 11.7). */
const CHART_PRELUDE_JS = PRELUDE_JS.replace(NEEDLES.policy, NEEDLES.chartPolicy)

const page = (scripts, styles = []) =>
  `<!DOCTYPE html><html><head>${styles.map((s) => `<link rel="stylesheet" href="${s}">`).join('')}<style>x{}</style></head><body><div id="root"></div><script>var polyfill=1</script>${scripts.map((s) => `<script src="${s}" defer></script>`).join('')}</body></html>`

/** An export dir whose www.bundle holds the given pages: {name, scripts:{file: js}, styles?}. */
function exportDir(pages, extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'dom-export-'))
  const www = join(dir, 'www.bundle')
  mkdirSync(www, { recursive: true })
  for (const p of pages) {
    for (const [file, js] of Object.entries(p.scripts)) writeFileSync(join(www, file), js)
    writeFileSync(join(www, `${p.name}.html`), page(Object.keys(p.scripts), p.styles))
  }
  for (const [file, text] of Object.entries(extra)) writeFileSync(join(www, file), text)
  return dir
}

const CHART_JS = `${CHART_PRELUDE_JS}document.title="${DOM_MARKERS.chartDom}";window.__loadBundleAsync=function(){}`

test('domPages finds each page, its one script and its marker', () => {
  const dir = exportDir([
    { name: 'a', scripts: { 'c.js': CHART_JS } },
    { name: 'b', scripts: { 't.js': `x="${DOM_MARKERS.toolDom}"` } },
    { name: 'c', scripts: { 'u.js': 'nothing' } },
  ])
  const pages = domPages(dir)
  assert.equal(pages.length, 3)
  const byMarker = Object.fromEntries(pages.map((p) => [p.marker, p]))
  assert.deepEqual(byMarker.chartDom.scripts, [{ file: 'c.js', bytes: CHART_JS.length }])
  assert.equal(byMarker.toolDom.scripts.length, 1)
  assert.equal(byMarker[null].scripts[0].file, 'u.js')
  assert.deepEqual(byMarker.chartDom.styles, [])
})

test('domPages is empty when the export holds no DOM pages', () => {
  assert.deepEqual(domPages(mkdtempSync(join(tmpdir(), 'dom-none-'))), [])
})

test('chartDom is the JS size of the chart page', () => {
  const dir = exportDir([
    { name: 'a', scripts: { 'c.js': CHART_JS } },
    { name: 'b', scripts: { 't.js': `x="${DOM_MARKERS.toolDom}"` } },
  ])
  writeFileSync(join(dir, 'metadata.json'), JSON.stringify({ fileMetadata: {} }))
  const m = measure(dir)
  assert.equal(m.chartDom, CHART_JS.length)
  assert.equal(m.toolDom, `x="${DOM_MARKERS.toolDom}"`.length)
})

test('two scripts, a __common chunk or a web chunk path fails the export check', () => {
  const two = exportDir([{ name: 'a', scripts: { 'c.js': CHART_JS, 'd.js': 'y' } }])
  assert.match(checkDomExport(two).join('\n'), /2 scripts/)

  const none = exportDir([{ name: 'a', scripts: {} }])
  assert.match(checkDomExport(none).join('\n'), /0 scripts/)

  const common = exportDir([{ name: 'a', scripts: { 'c.js': CHART_JS } }], {
    '__common-abc.js': 'z',
  })
  assert.match(checkDomExport(common).join('\n'), /__common/)

  const web = exportDir([
    { name: 'a', scripts: { 'c.js': `${CHART_JS};n("/_expo/static/js/web/chunk-1.js")` } },
  ])
  assert.match(checkDomExport(web).join('\n'), /_expo\/static\/js\/web\//)
})

test('a correct page, whose JS holds __loadBundleAsync, passes', () => {
  const dir = exportDir([{ name: 'a', scripts: { 'c.js': CHART_JS } }])
  assert.deepEqual(checkDomExport(dir), [])
})

test('the needles are the app source: the whole release policy and the prelude literal', () => {
  assert.match(NEEDLES.policy, /^default-src 'none'; script-src 'self'; .*connect-src 'none'; /)
  assert.match(NEEDLES.policy, /worker-src 'none'; form-action 'none'; base-uri 'none'$/)
  assert.equal(NEEDLES.prelude, 'oa-prelude:csp+env')
  // the chart page's own policy (src/dom/web/csp.ts DOM_CSP_CHART), whole
  assert.equal(
    NEEDLES.chartPolicy,
    "default-src 'none'; script-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
      "font-src 'self' data:; connect-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; " +
      "worker-src blob:; form-action 'none'; base-uri 'none'",
  )
  // a page is held to its own: the chart's on the chart page, DOM_CSP on every tool page
  assert.equal(pageNeedles({ marker: 'chartDom' }, NEEDLES).policy, NEEDLES.chartPolicy)
  assert.equal(pageNeedles({ marker: 'toolDom' }, NEEDLES).policy, NEEDLES.policy)
  assert.equal(pageNeedles({ marker: null }, NEEDLES).policy, NEEDLES.policy)
})

test("each page must hold its own policy: the chart page the chart's, a tool page DOM_CSP", () => {
  const tool = (js) => `${js}document.title="${DOM_MARKERS.toolDom}";`
  // the chart page with the tool pages' policy, a tool page with the chart's
  const swapped = exportDir([
    { name: 'a', scripts: { 'c.js': CHART_JS.replace(NEEDLES.chartPolicy, NEEDLES.policy) } },
    { name: 'b', scripts: { 't.js': tool(CHART_PRELUDE_JS) } },
  ])
  assert.deepEqual(checkDomExport(swapped), [
    'a.html: its JS holds no release Content-Security-Policy (DOM_CSP_CHART)',
    'b.html: its JS holds no release Content-Security-Policy (DOM_CSP)',
  ])
  const right = exportDir([
    { name: 'a', scripts: { 'c.js': CHART_JS } },
    { name: 'b', scripts: { 't.js': tool(PRELUDE_JS) } },
  ])
  assert.deepEqual(checkDomExport(right), [])
})

test('a page whose JS lacks the policy, the env seed or the prelude fails the export check', () => {
  // the tree-shaken export at ecb4f00: the prelude gone from every page
  const title = `document.title="${DOM_MARKERS.toolDom}";`
  const cases = [
    [title, /no release Content-Security-Policy[\s\S]*no import\.meta\.env seed[\s\S]*no prelude/],
    [
      PRELUDE_JS.replace(NEEDLES.policy, "default-src 'none'"),
      /no release Content-Security-Policy/,
    ],
    [PRELUDE_JS.replace("VITE_API_URL:''", "VITE_API_URL:'x'"), /no import\.meta\.env seed/],
    [PRELUDE_JS.replace(NEEDLES.prelude, 'oa-prelude:x'), /no prelude/],
  ]
  for (const [js, want] of cases) {
    const dir = exportDir([{ name: 'a', scripts: { 't.js': `${js}${title}` } }])
    assert.match(checkDomExport(dir).join('\n'), want)
  }
  // a double-quoted seed is the same seed
  const dq = exportDir([
    { name: 'a', scripts: { 't.js': PRELUDE_JS.replace("VITE_API_URL:''", 'VITE_API_URL:""') } },
  ])
  assert.deepEqual(checkDomExport(dq), [])
})

/** A page that does at load what the prelude and an entry do, less what `drop` names. */
const LOADING_JS = (drop = []) =>
  [
    drop.includes('throw')
      ? 'throw new Error("Cannot read properties of undefined (reading \'VITE_API_URL\')")'
      : '',
    drop.includes('env')
      ? ''
      : "globalThis.__ExpoImportMetaRegistry={url:location.href,env:{VITE_API_URL:''}}",
    drop.includes('csp')
      ? ''
      : `var m=document.createElement('meta');m.httpEquiv='Content-Security-Policy';m.content="${NEEDLES.policy}";document.head.prepend(m)`,
    drop.includes('entry')
      ? ''
      : `setTimeout(function(){document.documentElement.dataset.oaPrelude='${NEEDLES.prelude}';window.ReactNativeWebView.postMessage(JSON.stringify({type:'$$native_action',data:{args:[{v:1,kind:'event',name:'loaded'}]}}))},10)`,
  ].join(';\n')

test('a page loaded in jsdom passes with its CSP, its env and its entry run', async () => {
  const dir = exportDir([{ name: 'a', scripts: { 'c.js': LOADING_JS() } }])
  const [p] = domPages(dir)
  const r = await loadPage(dir, p, { settleMs: 100 })
  assert.deepEqual(loadProblems(p.name, r, NEEDLES), [])
  assert.equal(r.csp, NEEDLES.policy)
})

test('a page that throws at load, or loads without its CSP, env or entry, fails', async () => {
  const cases = [
    [
      'throw',
      /threw while it loaded: Cannot read properties of undefined \(reading 'VITE_API_URL'\)/,
    ],
    ['csp', /no release CSP <meta> after load/],
    ['env', /import\.meta\.env is not seeded/],
    ['entry', /its entry never ran[\s\S]*never told the host it loaded/],
  ]
  for (const [drop, want] of cases) {
    const dir = exportDir([{ name: 'a', scripts: { 'c.js': LOADING_JS([drop]) } }])
    const [p] = domPages(dir)
    const r = await loadPage(dir, p, { settleMs: 100 })
    assert.match(loadProblems(p.name, r, NEEDLES).join('\n'), want)
  }
})

test("a chart page loaded in jsdom must install the chart's policy, a tool page DOM_CSP", async () => {
  const chart = `${LOADING_JS().replace(NEEDLES.policy, NEEDLES.chartPolicy)};document.title="${DOM_MARKERS.chartDom}"`
  const dir = exportDir([{ name: 'a', scripts: { 'c.js': chart } }])
  const [p] = domPages(dir)
  const r = await loadPage(dir, p, { settleMs: 100 })
  assert.equal(r.csp, NEEDLES.chartPolicy)
  assert.deepEqual(loadProblems(p.name, r, pageNeedles(p, NEEDLES)), [])
  // held to the tool pages' policy, it would fail
  assert.match(loadProblems(p.name, r, NEEDLES).join('\n'), /no release CSP <meta> after load/)
})

/** An export whose www.bundle/chart-runtime holds the committed runtime files, less `drop`. */
function withRuntime(drop = [], edit = {}) {
  const dir = exportDir([{ name: 'a', scripts: { 'c.js': CHART_JS } }])
  const to = join(dir, 'www.bundle', CHART_RUNTIME)
  mkdirSync(to, { recursive: true })
  for (const name of Object.values(RUNTIME_FILES)) {
    if (drop.includes(name)) continue
    const text = readFileSync(new URL(`../public/chart-runtime/${name}`, import.meta.url), 'utf8')
    writeFileSync(join(to, name), edit[name]?.(text) ?? text)
  }
  return dir
}

test('the chart runtime files are in the export, as committed, and each loads in jsdom', async () => {
  const ok = await checkChartRuntime(withRuntime())
  assert.deepEqual(ok.problems, [])
  assert.deepEqual(
    ok.files.map((f) => f.name),
    [RUNTIME_FILES.openscript, RUNTIME_FILES.worker],
  )
  for (const f of ok.files) assert.ok(f.bytes > 100_000, f.name)
  // the compiler compiled a study, and the worker's source names its loop
  assert.deepEqual(ok.loaded, { openscript: 'openscript:check', worker: true })

  const missing = await checkChartRuntime(withRuntime([RUNTIME_FILES.worker]))
  assert.deepEqual(missing.problems, [
    `${CHART_RUNTIME}/${RUNTIME_FILES.worker} is not in the export`,
  ])

  const stale = await checkChartRuntime(
    withRuntime([], { [RUNTIME_FILES.openscript]: (t) => `${t}\n;` }),
  )
  assert.match(
    stale.problems.join('\n'),
    /openscript-0\.9\.0\.js differs from public\/chart-runtime/,
  )

  const broken = await checkChartRuntime(
    withRuntime([], {
      [RUNTIME_FILES.openscript]: () => 'globalThis.OpenAlgoScriptRuntime={}',
      [RUNTIME_FILES.worker]: () => 'throw new Error("no")',
    }),
    { committed: false },
  )
  assert.deepEqual(broken.problems, [
    `${CHART_RUNTIME}/${RUNTIME_FILES.openscript}: OpenAlgoScriptRuntime did not compile a study (R.sourceFile is not a function)`,
    `${CHART_RUNTIME}/${RUNTIME_FILES.worker}: threw while it loaded: no`,
  ])
})

/** A tool page of `entry` that loads, then on tool.init runs `onInit` and says it is ready; it
 *  posts the topics of each batch it is delivered (`oa-test:batch`). */
const TOOL_PAGE_JS = (entry, onInit = '') =>
  `${LOADING_JS()};document.title="${DOM_MARKERS.toolDom}";var e="oa-entry:src/dom/tools/${entry}.tsx";
window._domRefProxy={deliver:function(batch){
  window.ReactNativeWebView.postMessage(JSON.stringify({type:'oa-test:batch',topics:batch.map(function(m){return m.topic})}));
  batch.forEach(function(m){
  if(m.kind!=='push'||m.topic!=='tool.init')return;
  ${onInit};
  window.ReactNativeWebView.postMessage(JSON.stringify({type:'$$native_action',data:{args:[{v:1,kind:'event',name:'toolReady',info:{page:m.payload.page}}]}}))
})}}`

const toolPage = async (entry, onInit) => {
  const dir = exportDir([{ name: 'a', scripts: { 't.js': TOOL_PAGE_JS(entry, onInit) } }])
  const [p] = domPages(dir)
  assert.equal(p.marker, 'toolDom')
  assert.equal(p.entry, entry)
  const r = await loadPage(dir, p, { settleMs: 100, readyMs: 500 })
  return { r, found: loadProblems(p.name, r, NEEDLES) }
}

test('every tool entry the app opens is told tool.init for one of its own tools', () => {
  // src/features/tools/entries.tsx: `<tool id>: <Entry>,` for every tool page
  const source = readFileSync(new URL('../src/features/tools/entries.tsx', import.meta.url), 'utf8')
  const table = source.slice(source.indexOf('TOOL_ENTRY'))
  const tools = {}
  for (const m of table.matchAll(/^\s*'?([a-z0-9-]+)'?: ([A-Za-z]+Dom),$/gm)) {
    tools[m[2]] = [...(tools[m[2]] ?? []), m[1]]
  }
  assert.equal(Object.values(tools).flat().length, 16, 'the 16 tool pages of TOOL_ENTRY')
  assert.deepEqual(Object.keys(TOOL_PAGE).sort(), Object.keys(tools).sort())
  for (const [entry, id] of Object.entries(TOOL_PAGE)) {
    assert.ok(tools[entry].includes(id), `${entry} hosts ${id}`)
  }
  // ToolScreen's 'loaded': tool.init, and Vol Surface's mode with it
  assert.deepEqual(
    nativePushes('volsurface').map((m) => m.topic),
    ['tool.init', 'tool.surfaceMode'],
  )
  assert.deepEqual(
    nativePushes('ivchart').map((m) => [m.topic, m.payload.page]),
    [['tool.init', 'ivchart']],
  )
})

test('a tool page is told tool.init with localStorage null, as on Android, and must get ready', async () => {
  for (const entry of Object.keys(TOOL_PAGE)) {
    const { r, found } = await toolPage(
      entry,
      "if(window.localStorage!==null)throw new Error('ls')",
    )
    assert.deepEqual(found, [], entry)
    assert.equal(r.init.page, TOOL_PAGE[entry])
    assert.equal(r.init.ready, true)
    const batches = r.posted.filter((m) => m.includes('oa-test:batch'))
    assert.deepEqual(
      batches.map((m) => JSON.parse(m).topics),
      [nativePushes(TOOL_PAGE[entry]).map((m) => m.topic)],
      `${entry}: one batch, as native's outbox sends it`,
    )
  }

  // a store persisted to localStorage, as the web frontend's are (CI run 46091731232)
  const { found } = await toolPage('SeriesToolsDom', "window.localStorage.setItem('k','v')")
  assert.deepEqual(found, [
    "a.html: tool.init threw: Cannot read properties of null (reading 'setItem')",
    'a.html: never told the host it was ready after tool.init',
  ])
})

test('a tool page that refuses tool.init, or whose entry has no tool here, fails', async () => {
  const refuse =
    "window.ReactNativeWebView.postMessage(JSON.stringify({type:'$$native_action',data:{args:[{v:1,kind:'event',name:'error',message:'not this page',load:true}]}}));return"
  const { found } = await toolPage('VolSurfaceDom', refuse)
  assert.deepEqual(found, [
    'a.html: refused tool.init: not this page',
    'a.html: never told the host it was ready after tool.init',
  ])
  const { found: unknown } = await toolPage('NewToolsDom')
  assert.deepEqual(unknown, [
    'a.html: no tool to open its entry on (scripts/lib/dom-load.mjs TOOL_PAGE)',
  ])
})

test('a chartDom over 2,330,000 fails the budget', () => {
  const cfg = {
    growth: 0.05,
    limits: { android: 6000000, ios: 6000000, chartDom: 2330000, toolDom: 1900000 },
    baseline: { android: null, ios: null, chartDom: null, toolDom: null },
  }
  const r = compare({ android: 1, ios: 1, chartDom: 2330001 }, cfg)
  assert.equal(r.ok, false)
  assert.match(r.lines.join('\n'), /chartDom: 2330001 FAIL, over the 2330000 byte limit/)
  assert.equal(compare({ android: 1, ios: 1, chartDom: 2330000 }, cfg).ok, true)
})

const TOOL = (entry, pad = 0) =>
  `document.title="${DOM_MARKERS.toolDom}";x="oa-entry:src/dom/tools/${entry}.tsx";${'a'.repeat(pad)}`

test('three toolDom pages are found by their marker and toolDom is the largest', () => {
  const dir = exportDir([
    { name: 'a', scripts: { 'c.js': CHART_JS } },
    { name: 'b', scripts: { 'o.js': TOOL('OptionToolsDom', 300) } },
    { name: 'c', scripts: { 'p.js': TOOL('PortfolioToolsDom', 200) } },
    { name: 'd', scripts: { 's.js': TOOL('SectorRotationDom', 100) } },
  ])
  writeFileSync(join(dir, 'metadata.json'), JSON.stringify({ fileMetadata: {} }))
  const tools = domPages(dir).filter((p) => p.marker === 'toolDom')
  assert.deepEqual(tools.map((p) => p.entry).sort(), [
    'OptionToolsDom',
    'PortfolioToolsDom',
    'SectorRotationDom',
  ])
  const m = measure(dir)
  assert.equal(m.toolDom, TOOL('OptionToolsDom', 300).length)
  assert.equal(m.toolPages.PortfolioToolsDom, TOOL('PortfolioToolsDom', 200).length)
  assert.equal(Object.keys(m.toolPages).length, 3)
})

test('a toolDom page over 1,900,000 fails even when the others pass', () => {
  const cfg = {
    growth: 0.05,
    limits: { android: 7000000, ios: 7000000, chartDom: 2330000, toolDom: 1900000 },
    baseline: { android: null, ios: null, chartDom: null, toolDom: null },
  }
  const ok = { android: 1, ios: 1, chartDom: 1 }
  const r = compare(
    {
      ...ok,
      toolDom: 1900001,
      toolPages: { OptionToolsDom: 1000, PortfolioToolsDom: 1900001, SectorRotationDom: 5 },
    },
    cfg,
  )
  assert.equal(r.ok, false)
  assert.match(r.lines.join('\n'), /PortfolioToolsDom: 1900001 FAIL, over the 1900000 byte limit/)
})

test('a page over 1,900,000 passes under its own limit and fails over it', () => {
  const cfg = {
    growth: 0.05,
    limits: {
      android: 7000000,
      ios: 7000000,
      chartDom: 2330000,
      toolDom: 1900000,
      toolDomPages: { OptionToolsDom: 2200000 },
    },
    baseline: { android: null, ios: null, chartDom: null, toolDom: null },
  }
  const ok = { android: 1, ios: 1, chartDom: 1 }
  const pass = compare(
    { ...ok, toolDom: 2100000, toolPages: { OptionToolsDom: 2100000, SectorRotationDom: 9 } },
    cfg,
  )
  assert.equal(pass.ok, true)
  assert.match(pass.lines.join('\n'), /OptionToolsDom: 2100000 ok, 100000 B under the limit/)
  const fail = compare({ ...ok, toolDom: 2200001, toolPages: { OptionToolsDom: 2200001 } }, cfg)
  assert.equal(fail.ok, false)
  assert.match(fail.lines.join('\n'), /OptionToolsDom: 2200001 FAIL, over the 2200000 byte limit/)
  // another entry keeps 1,900,000
  assert.equal(compare({ ...ok, toolDom: 1900001, toolPages: { GexDom: 1900001 } }, cfg).ok, false)
})

test('toolDom growth over the baseline still fails', () => {
  const cfg = {
    growth: 0.05,
    limits: { android: 7000000, ios: 7000000, chartDom: 2330000, toolDom: 1900000 },
    baseline: { android: null, ios: null, chartDom: null, toolDom: 1000000 },
  }
  const r = compare(
    { android: 1, ios: 1, chartDom: 1, toolDom: 1060000, toolPages: { A: 1060000 } },
    cfg,
  )
  assert.equal(r.ok, false)
  assert.match(r.lines.join('\n'), /toolDom \+6\.0% over the baseline/)
})

// Part F (plan F T14): seven tool entries ship; each is found by its marker and held to its own limit.
const ENTRIES = [
  'OptionToolsDom',
  'PortfolioToolsDom',
  'SectorRotationDom',
  'SeriesToolsDom',
  'StrategyBuilderDom',
  'StrategyPortfolioDom',
  'VolSurfaceDom',
]

test('seven toolDom pages are found by their marker, and each is checked against its own limit (1,900,000 unless it has a row)', () => {
  const dir = exportDir(
    ENTRIES.map((e, i) => ({ name: `t${i}`, scripts: { [`t${i}.js`]: TOOL(e, i) } })),
  )
  writeFileSync(join(dir, 'metadata.json'), JSON.stringify({ fileMetadata: {} }))
  const m = measure(dir)
  assert.deepEqual(Object.keys(m.toolPages).sort(), ENTRIES)
  const cfg = JSON.parse(readFileSync(new URL('../bundle-baseline.json', import.meta.url), 'utf8'))
  const ok = { android: 1, ios: 1, chartDom: 1 }
  const limitOf = (e) => cfg.limits.toolDomPages[e] ?? cfg.limits.toolDom
  assert.equal(limitOf('StrategyPortfolioDom'), 1900000)
  assert.equal(limitOf('PortfolioToolsDom'), 1900000)
  assert.equal(limitOf('SeriesToolsDom'), 2200000)
  // the tool pages alone: a baseline for parts this fake export does not build (chartRuntime,
  // added by the 0.2.0 rebaseline) would read as "baseline exists but nothing was built"
  const cfgNoBase = {
    ...cfg,
    baseline: { ...cfg.baseline, toolDomPages: null, toolDom: null, chartRuntime: null },
  }
  for (const e of ENTRIES) {
    const at = (n) => compare({ ...ok, toolDom: n, toolPages: { [e]: n } }, cfgNoBase)
    assert.equal(at(limitOf(e)).ok, true, `${e} at its limit`)
    const over = at(limitOf(e) + 1)
    assert.equal(over.ok, false, `${e} over its limit`)
    assert.match(
      over.lines.join('\n'),
      new RegExp(`${e}: ${limitOf(e) + 1} FAIL, over the ${limitOf(e)} byte limit`),
    )
  }
})
