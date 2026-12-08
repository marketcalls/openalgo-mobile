// The iOS build's Expo module scan timeout (patch-expo-scan-timeout.mjs): the patch applies to a
// copy of the pinned expo-modules-autolinking under TMPDIR, never to the shared node_modules; the
// patched scanner waits 120 s, and another version or changed text is refused with nothing written.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { FILE, MARKER, PatchRefused, PINNED, patchScanTimeout } from './patch-expo-scan-timeout.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const script = join(root, 'scripts', 'patch-expo-scan-timeout.mjs')
/** The installed package: read only, as every worktree shares it. */
const installed = realpathSync(join(root, 'node_modules', 'expo-modules-autolinking'))
const scratch = mkdtempSync(join(tmpdir(), 'patch-expo-scan-'))
after(() => rmSync(scratch, { recursive: true, force: true }))

let copies = 0
function copy() {
  const dir = join(scratch, `pkg-${++copies}`)
  // the whole compiled build: the scanner module requires its neighbours
  for (const rel of ['package.json', 'build']) {
    cpSync(join(installed, rel), join(dir, rel), { recursive: true })
  }
  return dir
}
const read = (dir) => readFileSync(join(dir, FILE), 'utf8')

test('the installed package is the pinned version, and the patch leaves it as it is', () => {
  assert.equal(JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8')).version, PINNED)
  const before = read(installed)
  assert.equal(patchScanTimeout(copy()).status, 'patched')
  assert.equal(read(installed), before)
  assert.ok(!before.includes(MARKER), 'the shared node_modules is never patched')
})

test('the patched scanner gives the scan 120 s, and a second run changes nothing', async () => {
  const dir = copy()
  patchScanTimeout(dir)
  const once = read(dir)
  assert.equal(patchScanTimeout(dir).status, 'already')
  assert.equal(read(dir), once)
  // the compiled module itself, run: the timeout it passes the scanner
  const req = createRequire(join(dir, FILE))
  const mod = req(join(dir, FILE))
  let seen
  const scanner = {
    scanModules: async (_roots, options) => {
      seen = options
      return { schemaVersion: 1, modules: [], warnings: [], stats: {} }
    },
  }
  await mod.scanExpoModulesAsync(scanner, { a: '/x' })
  assert.deepEqual(seen, { timeout: 120000 })
})

test('another version or changed text is refused, and nothing is written', () => {
  const other = copy()
  const pkg = JSON.parse(readFileSync(join(other, 'package.json'), 'utf8'))
  writeFileSync(join(other, 'package.json'), JSON.stringify({ ...pkg, version: '58.2.0' }))
  const before = read(other)
  assert.throws(() => patchScanTimeout(other), PatchRefused)
  assert.equal(read(other), before)

  const changed = copy()
  writeFileSync(join(changed, FILE), read(changed).replace('timeout: 5000', 'timeout: 6000'))
  const text = read(changed)
  assert.throws(() => patchScanTimeout(changed), /found 0 times/)
  assert.equal(read(changed), text)
})

test('the command line: patched, then already; a refusal exits 1', () => {
  const dir = copy()
  const run = (d) => spawnSync(process.execPath, [script, d], { encoding: 'utf8' })
  assert.match(run(dir).stdout, /patched \(120 s\)/)
  assert.match(run(dir).stdout, /already/)
  const bad = run(scratch)
  assert.equal(bad.status, 1)
})
