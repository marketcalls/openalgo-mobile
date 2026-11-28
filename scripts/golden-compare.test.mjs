import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { compareDirs, compareJson, REL_TOL, sameNumber } from './golden-compare.mjs'

const EXPECTED = fileURLToPath(new URL('../test/golden/expected', import.meta.url))

const diff = (a, b) => {
  const problems = []
  const within = []
  compareJson(a, b, '$', problems, within)
  return { problems, within }
}

test('the Linux regeneration of run 46091731232 matches the macOS goldens within REL_TOL', () => {
  // the seven numbers that run regenerated differently, as Linux wrote them
  const linux = [
    ['black76.json', ['grid', 388, 'iv'], 0.08911987083835472],
    ['black76.json', ['grid', 468, 'price'], 0.0009833485853609214],
    ['black76.json', ['grid', 468, 'delta'], -0.0029358264701717348],
    ['black76.json', ['grid', 608, 'delta'], -0.0029358264701717348],
    ['black76.json', ['grid', 748, 'price'], 0.5113412643876813],
    ['black76.json', ['grid', 748, 'delta'], -0.0029358264701717348],
    [
      'mock-sensex.json',
      ['routes', 'calculate_gamma_density', 'body', 'chain', 30, 'density_expiry'],
      224.1207983234446,
    ],
  ]
  for (const [file, at, value] of linux) {
    const committed = JSON.parse(readFileSync(join(EXPECTED, file), 'utf8'))
    const regenerated = structuredClone(committed)
    let node = regenerated
    for (const k of at.slice(0, -1)) node = node[k]
    assert.notEqual(node[at.at(-1)], value, `${file} ${at.join('.')} is the macOS value`)
    node[at.at(-1)] = value
    const { problems, within } = diff(committed, regenerated)
    assert.deepEqual(problems, [], `${file} ${at.join('.')}`)
    assert.equal(within.length, 1)
  }
})

test('a real change still fails: a number past REL_TOL, a type, a key, a string, a sign of zero', () => {
  assert.equal(sameNumber(1, 1 + 1e-13), true)
  assert.equal(sameNumber(1, 1 + 3 * REL_TOL), false)
  assert.equal(sameNumber(0.08, 0.08 + 1e-9), false, 'an IV moved by IV_BOUND fails')
  assert.equal(sameNumber(0, Number.MIN_VALUE), false)
  assert.equal(sameNumber(0, -0), false)
  assert.equal(sameNumber(1e-300, -1e-300), false)
  assert.deepEqual(diff({ a: 1 }, { a: '1' }).problems, ['$.a: number became string'])
  assert.deepEqual(diff({ a: 1 }, { a: 1, b: 2 }).problems, ['$.b: added'])
  assert.deepEqual(diff({ a: 'x' }, { a: 'y' }).problems, ['$.a: "x" became "y"'])
  assert.deepEqual(diff([1, 2], [1]).problems, ['$: length 2 became 1'])
  assert.deepEqual(diff({ a: null }, { a: 0 }).problems, ['$.a: null became number'])
})

test('compareDirs: a file missing or new is a problem', () => {
  const a = mkdtempSync(join(tmpdir(), 'golden-a-'))
  const b = mkdtempSync(join(tmpdir(), 'golden-b-'))
  try {
    writeFileSync(join(a, 'x.json'), '{"v": 1.0}')
    writeFileSync(join(b, 'x.json'), '{"v": 1.0000000000001}')
    writeFileSync(join(a, 'gone.json'), '{}')
    writeFileSync(join(b, 'new.json'), '{}')
    const { problems, within } = compareDirs(a, b)
    assert.deepEqual(problems, ['gone.json: not regenerated', 'new.json: new, not committed'])
    assert.equal(within.length, 1)
  } finally {
    rmSync(a, { recursive: true, force: true })
    rmSync(b, { recursive: true, force: true })
  }
})

test('CI keeps the committed goldens, regenerates, then compares the two with this script', () => {
  const ci = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8')
  const job = ci.slice(ci.indexOf('\n  golden:\n'), ci.indexOf('\n  android:\n'))
  const at = (s) => {
    const i = job.indexOf(s)
    assert.ok(i >= 0, `the golden job has ${s}`)
    return i
  }
  const keep = at('cp -R test/golden/expected "$RUNNER_TEMP/golden-committed"')
  const regen = at('run: node scripts/gen-golden.mjs --server openalgo-server')
  const compare = at(
    'node scripts/golden-compare.mjs "$RUNNER_TEMP/golden-committed" test/golden/expected',
  )
  assert.ok(
    keep < regen && regen < compare && compare < at('- name: Upload the regenerated goldens'),
  )
  // no byte-for-byte check is left to fail on the platform's last bits
  assert.doesNotMatch(job, /git diff --exit-code/)
})
