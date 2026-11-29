// The navigation lock (chart sync design 12.6, 14.3): the patch applies to a copy of the pinned
// @expo/dom-webview under TMPDIR, never to the shared node_modules, and the patched sources hold
// the override and the delegate; another version, changed text or a path outside the package is
// refused, and nothing is written then.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { ANDROID, IOS, MARKER, PINNED, patchDomWebView } from './patch-dom-webview.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const script = join(root, 'scripts', 'patch-dom-webview.mjs')
/** The installed package: read only, as every worktree shares it. */
const installed = realpathSync(join(root, 'node_modules', '@expo', 'dom-webview'))
const scratch = mkdtempSync(join(tmpdir(), 'patch-dom-webview-'))
after(() => rmSync(scratch, { recursive: true, force: true }))

let copies = 0
/** A copy of the installed package's package.json and the two native sources, under TMPDIR. */
function copy() {
  const dir = join(scratch, `pkg-${++copies}`)
  for (const rel of ['package.json', ANDROID, IOS]) {
    cpSync(join(installed, rel), join(dir, rel), { recursive: true })
  }
  return dir
}
const read = (dir, rel) => readFileSync(join(dir, rel), 'utf8')

test('the installed package is the pinned version, and the patch leaves it as it is', () => {
  assert.equal(JSON.parse(read(installed, 'package.json')).version, PINNED)
  const before = [read(installed, ANDROID), read(installed, IOS)]
  const dir = copy()
  assert.equal(patchDomWebView(dir).status, 'patched')
  assert.deepEqual([read(installed, ANDROID), read(installed, IOS)], before)
  assert.ok(!before.some((t) => t.includes(MARKER)), 'the shared node_modules is never patched')
})

test('Android: navigations off the bundle are cancelled, scripts go only to the bundle, the bridge drops calls off it', () => {
  const dir = copy()
  patchDomWebView(dir)
  const kt = read(dir, ANDROID)
  assert.ok(kt.includes(MARKER))
  assert.match(kt, /import android\.webkit\.WebResourceRequest\n/)
  // the override: anything but the bundle's own URL is cancelled
  assert.match(
    kt,
    /override fun shouldOverrideUrlLoading\(view: WebView\?, request: WebResourceRequest\?\): Boolean \{\n\s+return !this@DomWebView\.isBundleUrl\(request\?\.url\?\.toString\(\)\)/,
  )
  // the bundle is the source the host gave, its fragment aside
  assert.match(kt, /private fun isBundleUrl\(url: String\?\): Boolean \{/)
  assert.match(kt, /url\.substringBefore\('#'\) == bundle\.substringBefore\('#'\)/)
  // onPageStarted notes where the page is and injects nothing anywhere else
  assert.match(
    kt,
    /super\.onPageStarted\(view, url, favicon\)\n\s+this@DomWebView\.onBundle = this@DomWebView\.isBundleUrl\(url\)\n\s+if \(!this@DomWebView\.onBundle\) return\n/,
  )
  assert.match(
    kt,
    /super\.onPageFinished\(view, url\)\n\s+if \(!this@DomWebView\.isBundleUrl\(url\)\) return\n/,
  )
  // both bridge entries drop what a page off the bundle sends
  assert.match(
    kt,
    /fun dispatchMessageEvent\(message: String\) \{\n\s+webView\.post \{\n\s+if \(!onBundle \|\| !isBundleUrl\(webView\.url\)\) return@post\n/,
  )
  assert.match(kt, /if \(!useExpoModulesBridge \|\| !onBundle\) \{/)
  assert.match(kt, /@Volatile private var onBundle = false/)
  // nothing else of the file moved: the original text is all still there
  const original = read(installed, ANDROID)
  assert.ok(kt.length > original.length)
  assert.ok(kt.includes('override fun onRenderProcessGone('))
})

test("iOS: every other navigation of any frame is cancelled, no new windows, messages only from the bundle's main frame", () => {
  const dir = copy()
  patchDomWebView(dir)
  const swift = read(dir, IOS)
  assert.ok(swift.includes(MARKER))
  assert.match(
    swift,
    /func webView\(\n\s+_ webView: WKWebView,\n\s+decidePolicyFor navigationAction: WKNavigationAction,\n\s+decisionHandler: @escaping \(WKNavigationActionPolicy\) -> Void\n\s+\) \{\n\s+decisionHandler\(isBundle\(navigationAction\.request\.url\) \? \.allow : \.cancel\)/,
  )
  assert.match(
    swift,
    /createWebViewWith configuration: WKWebViewConfiguration,\n\s+for navigationAction: WKNavigationAction,\n\s+windowFeatures: WKWindowFeatures\n\s+\) -> WKWebView\? \{\n\s+return nil/,
  )
  // the bundle is the URL the view loaded
  assert.match(swift, /private func load\(request: URLRequest\) \{\n\s+bundleURL = request\.url\n/)
  assert.match(swift, /private var bundleURL: URL\?/)
  assert.match(
    swift,
    /if message\.name == Self\.POST_MESSAGE_HANDLER_NAME \{\n\s+guard message\.frameInfo\.isMainFrame, isBundle\(message\.frameInfo\.request\.url\) else \{ return \}/,
  )
  assert.match(
    swift,
    /!useExpoModulesBridge \|\| !frame\.isMainFrame \|\| !isBundle\(frame\.request\.url\)/,
  )
})

test('a copy patched already is left as it is; the command line says so', () => {
  const dir = copy()
  patchDomWebView(dir)
  const once = [read(dir, ANDROID), read(dir, IOS)]
  assert.equal(patchDomWebView(dir).status, 'already')
  assert.deepEqual([read(dir, ANDROID), read(dir, IOS)], once)
  const r = spawnSync(process.execPath, [script, dir], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /already/)
})

test('the command line patches the directory it is given and names the files', () => {
  const dir = copy()
  const r = spawnSync(process.execPath, [script, dir], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /DomWebView\.kt/)
  assert.match(r.stdout, /DomWebView\.swift/)
  assert.ok(read(dir, ANDROID).includes(MARKER))
  // no directory: the usage, and nothing done
  const none = spawnSync(process.execPath, [script], { encoding: 'utf8' })
  assert.notEqual(none.status, 0)
  assert.match(none.stderr, /usage/i)
})

test('another version is refused, and nothing is written', () => {
  const dir = copy()
  const pkg = JSON.parse(read(dir, 'package.json'))
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ ...pkg, version: '58.0.3' }))
  const before = [read(dir, ANDROID), read(dir, IOS)]
  assert.throws(() => patchDomWebView(dir), /58\.0\.3.*58\.0\.2|58\.0\.2.*58\.0\.3/)
  assert.deepEqual([read(dir, ANDROID), read(dir, IOS)], before)
  const r = spawnSync(process.execPath, [script, dir], { encoding: 'utf8' })
  assert.notEqual(r.status, 0)
  // not the package at all
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ ...pkg, name: 'other' }))
  assert.throws(() => patchDomWebView(dir), /@expo\/dom-webview/)
})

test('changed text is refused, all or nothing: the other file is not written either', () => {
  const dir = copy()
  const swift = read(dir, IOS)
  // a release that reworded one line the patch edits
  writeFileSync(
    join(dir, IOS),
    swift.replace(
      '  private func load(request: URLRequest) {',
      '  func load(request: URLRequest) {',
    ),
  )
  const kt = read(dir, ANDROID)
  assert.throws(() => patchDomWebView(dir), /DomWebView\.swift/)
  assert.equal(read(dir, ANDROID), kt)
  assert.ok(!read(dir, IOS).includes(MARKER))
  // a line the patch edits found twice is changed text too
  const twice = copy()
  const text = read(twice, ANDROID)
  writeFileSync(join(twice, ANDROID), `${text}\nimport android.webkit.RenderProcessGoneDetail\n`)
  assert.throws(() => patchDomWebView(twice), /DomWebView\.kt/)
})

test('a source that leaves the package directory (a symlink) is refused', () => {
  const dir = copy()
  const outside = join(scratch, `outside-${copies}.swift`)
  writeFileSync(outside, read(dir, IOS))
  rmSync(join(dir, IOS))
  symlinkSync(outside, join(dir, IOS))
  assert.throws(() => patchDomWebView(dir), /outside/)
  assert.ok(!readFileSync(outside, 'utf8').includes(MARKER))
})

/** A workflow's job, from its key to the next job's. */
function job(yaml, name) {
  const start = yaml.indexOf(`\n  ${name}:\n`)
  assert.ok(start >= 0, `the workflow has a ${name} job`)
  const rest = yaml.slice(start + 1)
  const next = rest.slice(1).search(/\n {2}[a-z][a-z0-9-]*:\n/)
  return next < 0 ? rest : rest.slice(0, next + 1)
}

test("CI's native jobs patch their own install before the native build; the checks job and npm do not", () => {
  const ci = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8')
  const run = 'run: node scripts/patch-dom-webview.mjs node_modules/@expo/dom-webview'
  for (const [name, build] of [
    ['android', 'uses: ./.github/actions/android-build'],
    ['ios-simulator', 'uses: ./.github/actions/ios-build'],
    ['ios-device', 'uses: ./.github/actions/ios-build'],
    ['e2e-android', 'uses: ./.github/actions/android-build'],
  ]) {
    const text = job(ci, name)
    const install = text.indexOf('run: npm ci')
    const patch = text.indexOf(run)
    assert.ok(install >= 0 && patch > install, `${name}: after npm ci`)
    assert.ok(text.indexOf(build) > patch, `${name}: before the native build`)
    assert.equal(text.split(run).length, 2, `${name}: once`)
  }
  assert.ok(
    !job(ci, 'checks').includes('patch-dom-webview'),
    'the checks job builds nothing native',
  )

  const spike = readFileSync(join(root, '.github', 'workflows', 'spike.yml'), 'utf8')
  const spikeRun =
    'run: node openalgo-mobile/scripts/patch-dom-webview.mjs "$APP_DIR/node_modules/@expo/dom-webview"'
  for (const name of ['android', 'ios']) {
    const text = job(spike, name)
    const patch = text.indexOf(spikeRun)
    assert.ok(patch > text.indexOf('run: npm ci'), `spike ${name}: after npm ci`)
    assert.ok(text.indexOf('npx expo prebuild') > patch, `spike ${name}: before the prebuild`)
  }

  // never a postinstall: a worktree's npm never patches the node_modules the trees share
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  for (const [k, v] of Object.entries(pkg.scripts ?? {})) {
    assert.ok(!String(v).includes('patch-dom-webview'), `package.json scripts.${k}`)
  }
  assert.equal(pkg.scripts?.postinstall, undefined)
})
