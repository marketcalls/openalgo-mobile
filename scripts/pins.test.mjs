import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { OPENALGO_CHARTS, OPENALGO_SCRIPT } from './lib/pins.mjs'

const read = (file) => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'))
const pkg = read('package.json')
const lock = read('package-lock.json')

test('openalgo-charts is pinned exactly to the chart sync web version', () => {
  assert.equal(OPENALGO_CHARTS, '2.7.5')
  assert.equal(pkg.dependencies['openalgo-charts'], OPENALGO_CHARTS)
  assert.equal(lock.packages['node_modules/openalgo-charts'].version, OPENALGO_CHARTS)
  assert.equal(read('node_modules/openalgo-charts/package.json').version, OPENALGO_CHARTS)
})

test('openalgo-script is pinned exactly to the web compiler version, with no dependency of its own', () => {
  assert.equal(OPENALGO_SCRIPT, '0.9.0')
  assert.equal(pkg.dependencies['openalgo-script'], OPENALGO_SCRIPT)
  const locked = lock.packages['node_modules/openalgo-script']
  assert.equal(locked.version, OPENALGO_SCRIPT)
  assert.equal(locked.dependencies, undefined)
  // every peer is optional, so npm installs none of them (the editor's CodeMirror packages)
  for (const name of Object.keys(locked.peerDependencies ?? {})) {
    assert.equal(locked.peerDependenciesMeta?.[name]?.optional, true, name)
  }
  assert.equal(read('node_modules/openalgo-script/package.json').version, OPENALGO_SCRIPT)
})
