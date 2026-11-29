import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createContext, runInContext } from 'node:vm'
import {
  APP_ROOT,
  differences,
  generate,
  PAGE_GLOBALS,
  RUNTIME_DIR,
  RUNTIME_FILES,
  workerFile,
  workerSource,
} from './gen-chart-runtime.mjs'
import { OPENALGO_CHARTS, OPENALGO_SCRIPT } from './lib/pins.mjs'

/** A value from another vm context, as this realm's plain data. */
const own = (x) => JSON.parse(JSON.stringify(x))
const committed = (name) => readFileSync(join(APP_ROOT, RUNTIME_DIR, name), 'utf8')

test('the files are named for the pinned packages, as the chart page asks for them', () => {
  assert.deepEqual(RUNTIME_FILES, {
    openscript: `openscript-${OPENALGO_SCRIPT}.js`,
    worker: `indicator-worker-${OPENALGO_CHARTS}.js`,
  })
  // src/dom/chart/runtime.ts RUNTIME_FILES: the same two, under chart-runtime/
  const page = readFileSync(join(APP_ROOT, 'src/dom/chart/runtime.ts'), 'utf8')
  for (const name of Object.values(RUNTIME_FILES)) {
    assert.match(page, new RegExp(`'chart-runtime/${name.replaceAll('.', '\\.')}'`), name)
  }
})

test('--check is clean: the committed files are what two fresh builds give, byte for byte', async () => {
  const one = await generate()
  const two = await generate()
  assert.deepEqual(Object.keys(one).sort(), Object.values(RUNTIME_FILES).sort())
  for (const name of Object.keys(one)) {
    assert.equal(one[name], two[name], `${name} is byte-stable`)
    assert.equal(one[name], committed(name), `${name} is committed as built`)
  }
  assert.deepEqual(differences(join(APP_ROOT, RUNTIME_DIR), one), [])
  // the build names no path of this machine (another tree must build the same bytes)
  for (const text of Object.values(one)) assert.equal(text.includes(APP_ROOT), false)
})

test('differences names a changed, a missing and an extra file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'chart-runtime-'))
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'a.js'), 'old')
  writeFileSync(join(dir, 'stale.js'), 'x')
  assert.deepEqual(differences(dir, { 'a.js': 'new', 'b.js': 'b' }), [
    'a.js differs',
    'b.js is missing',
    'stale.js is not generated',
  ])
})

test("the OpenScript runtime sets one global, compiles the fixture's study and leaves the page's module system alone", () => {
  const pageRequire = () => 'the page'
  const ctx = createContext({ __r: pageRequire })
  ctx.globalThis = ctx
  runInContext(committed(RUNTIME_FILES.openscript), ctx)
  const R = ctx.OpenAlgoScriptRuntime
  assert.equal(R.VERSION, OPENALGO_SCRIPT)
  assert.deepEqual([...R.LANGUAGE_VERSIONS], [1])
  assert.equal(Object.isFrozen(R), true)
  // Metro's own globals are put back as the page had them, its prefixed one removed
  assert.equal(ctx.__r, pageRequire)
  assert.deepEqual(PAGE_GLOBALS, ['__r', '__c', '__registerSegment'])
  assert.deepEqual(
    Object.keys(ctx).filter((k) => !['globalThis', 'OpenAlgoScriptRuntime'].includes(k)),
    ['__r'],
  )
  const text = readFileSync(
    join(APP_ROOT, 'test/fixtures/chartSync/modules/rsi_div.oscript'),
    'utf8',
  )
  const src = R.sourceFile('rsi_div.oscript', text)
  const bag = new R.DiagnosticBag()
  const checked = R.check(src, R.parseTokens(src, R.lex(src, bag), bag), bag)
  const { program } = R.emit(src, checked, bag, {})
  assert.deepEqual(own(program.openscript), { format: '1.1', language: 1 })
  const d = R.descriptorFor(program, { id: 'openscript:rsi_div', category: 'OpenScript' })
  assert.equal(d.id, 'openscript:rsi_div')
  assert.equal(d.placement, 'pane')
})

test("the worker's source runs where there is no document: the library's classic builds and the loop", () => {
  const source = workerSource()
  assert.equal(workerFile(source).includes(JSON.stringify(source)), true)
  const ctx = createContext(evalWorkerFile(committed(RUNTIME_FILES.worker)))
  assert.equal(typeof ctx.OpenAlgoChartWorker, 'string')
  assert.equal(ctx.OpenAlgoChartWorker, source)

  // a worker's global: no document, no window, no peer connection
  const posted = []
  const worker = createContext({ postMessage: (m) => posted.push(m), setTimeout, clearTimeout })
  worker.self = worker
  runInContext(
    source.replace('(url) => import(url)', '(url) => Promise.reject(new Error(url))'),
    worker,
  )
  assert.equal(worker.OpenAlgoCharts.VERSION, OPENALGO_CHARTS)
  assert.equal(typeof worker.OpenAlgoCharts.indicators.sma, 'function')
  assert.equal(worker.__oaRuntimeError, undefined)
  assert.deepEqual(own(posted), [{ t: 'hello', runtime: true }])
  // the loop's names stay in its block, out of the global the trader's module shares
  for (const name of ['post', 'descriptors', 'deny', 'importModule']) {
    assert.equal(name in worker, false, name)
  }

  // a classic build that throws leaves the hello to say so
  const broken = createContext({ postMessage: (m) => posted.push(m), setTimeout, clearTimeout })
  broken.self = broken
  runInContext(
    source.replace('var OpenAlgoCharts=', 'throw new Error("no core");var OpenAlgoCharts='),
    broken,
  )
  assert.equal(broken.__oaRuntimeError, 'no core')
  assert.deepEqual(own(posted.at(-1)), { t: 'hello', runtime: false })
})

/** The worker file's one global, read in a context of its own. */
function evalWorkerFile(text) {
  const ctx = createContext({})
  ctx.globalThis = ctx
  runInContext(text, ctx)
  return { OpenAlgoChartWorker: ctx.OpenAlgoChartWorker }
}
