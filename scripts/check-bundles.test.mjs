import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { compare, measure, rebaseline } from './check-bundles.mjs'

const limits = { android: 4340000, ios: 4340000, chartDom: 2330000, toolDom: 1900000 }
const cfg = (baseline, extra = {}) => ({ growth: 0.05, limits, baseline, ...extra })
const base = { android: 1000, ios: 1000, chartDom: null, toolDom: null }

test('1050 against a baseline of 1000 passes', () => {
  const r = compare({ android: 1050, ios: 1000 }, cfg(base))
  assert.equal(r.ok, true)
})

test('1051 fails and names the growth', () => {
  const r = compare({ android: 1051, ios: 1000 }, cfg(base))
  assert.equal(r.ok, false)
  assert.match(r.lines.join('\n'), /android \+5\.1%/)
})

test('over the absolute limit fails', () => {
  const r = compare({ android: 4340001, ios: 1000 }, cfg({ ...base, android: 4340000 }))
  assert.equal(r.ok, false)
  assert.match(r.lines.join('\n'), /android/)
})

test('a missing platform fails', () => {
  const r = compare({ android: 1000 }, cfg(base))
  assert.equal(r.ok, false)
  assert.match(r.lines.join('\n'), /ios/)
})

test('a null baseline is skipped', () => {
  const r = compare({ android: 1000, ios: 1000 }, cfg(base))
  assert.equal(r.ok, true)
  assert.match(r.lines.join('\n'), /chartDom: not built \(skipped\)/)
  assert.match(r.lines.join('\n'), /toolDom: not built \(skipped\)/)
})

test('a passing bundle names its room under the limit, and warns when one PR could use it up', () => {
  const hermes = { ...limits, android: 6000000, ios: 6000000 }
  const sizes = { android: 5720691, ios: 5620055 }
  const r = compare(sizes, cfg({ ...base, ...sizes }, { limits: hermes }))
  assert.equal(r.ok, true)
  const [android, ios] = r.lines
  // 279,309 B is less than the 286,035 B one 5% PR may add: the limit trips before the rule
  assert.equal(
    android,
    'android: 5720691 (+0.0%) ok, 279309 B under the limit, less than one 5% PR (286035 B)',
  )
  assert.equal(ios, 'ios: 5620055 (+0.0%) ok, 379945 B under the limit')
})

test('measure reads bundle sizes from metadata.json', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bundles-'))
  mkdirSync(join(dir, '_expo/static/js/android'), { recursive: true })
  mkdirSync(join(dir, '_expo/static/js/ios'), { recursive: true })
  writeFileSync(join(dir, '_expo/static/js/android/a.hbc'), 'x'.repeat(10))
  writeFileSync(join(dir, '_expo/static/js/ios/i.hbc'), 'y'.repeat(20))
  writeFileSync(
    join(dir, 'metadata.json'),
    JSON.stringify({
      fileMetadata: {
        android: { bundle: '_expo/static/js/android/a.hbc' },
        ios: { bundle: '_expo/static/js/ios/i.hbc' },
      },
    }),
  )
  assert.deepEqual(measure(dir), { android: 10, ios: 20 })
})

// Chart sync design 11.3, 15: the chart runtime files are reported, each with its bytes, under no
// limit yet (owner question 3), and never fail the check.
test('the chart runtime files are measured and reported, with no limit', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bundles-rt-'))
  mkdirSync(join(dir, '_expo/static/js/android'), { recursive: true })
  mkdirSync(join(dir, 'www.bundle/chart-runtime'), { recursive: true })
  writeFileSync(join(dir, '_expo/static/js/android/a.hbc'), 'x'.repeat(10))
  writeFileSync(join(dir, 'www.bundle/chart-runtime/openscript-0.9.0.js'), 's'.repeat(707))
  writeFileSync(join(dir, 'www.bundle/chart-runtime/indicator-worker-2.7.5.js'), 'w'.repeat(868))
  writeFileSync(
    join(dir, 'metadata.json'),
    JSON.stringify({ fileMetadata: { android: { bundle: '_expo/static/js/android/a.hbc' } } }),
  )
  const m = measure(dir)
  assert.deepEqual(m.chartRuntime, {
    'indicator-worker-2.7.5.js': 868,
    'openscript-0.9.0.js': 707,
  })
  const r = compare({ ...m, ios: 1000, android: 1000 }, cfg(base))
  assert.equal(r.ok, true)
  assert.deepEqual(
    r.lines.filter((l) => l.startsWith('chart-runtime/')),
    [
      'chart-runtime/indicator-worker-2.7.5.js: 868 B (reported, no limit)',
      'chart-runtime/openscript-0.9.0.js: 707 B (reported, no limit)',
    ],
  )
  // an export without them reports nothing of them
  assert.equal(
    compare({ android: 1000, ios: 1000 }, cfg(base)).lines.some((l) => l.includes('chart-runtime')),
    false,
  )
})

// Plan F (rulings 7, 12 and 14; design 17.6): tool pages with limits of their own, and growth per
// page. The M4 baseline knew three pages; a page it has not seen is held to its limit only, until
// a milestone rebaseline (--update) gives it a baseline.
const pageLimits = {
  android: 7000000,
  ios: 7000000,
  chartDom: 2330000,
  toolDom: 1900000,
  toolDomPages: { Plotly: 2200000, Builder: 4347344 },
}
const pageCfg = (pages) => ({
  growth: 0.05,
  limits: pageLimits,
  baseline: { android: null, ios: null, chartDom: null, toolDom: 1000, toolDomPages: pages },
})
const built = (toolPages) => ({
  android: 1,
  ios: 1,
  chartDom: 1,
  toolDom: Math.max(...Object.values(toolPages)),
  toolPages,
})

test('with page baselines each tool page grows at most 5% over its own, and a new page only meets its limit', () => {
  const r = compare(built({ Plotly: 1050, Builder: 4140328 }), pageCfg({ Plotly: 1000 }))
  assert.equal(r.ok, true)
  const lines = r.lines.join('\n')
  assert.match(lines, /^Plotly: 1050 \(\+5\.0%\) ok, 2198950 B under the limit$/m)
  assert.match(lines, /^Builder: 4140328 \(no baseline\) ok, 207016 B under the limit$/m)
  // the largest page is far past the old largest, which is no longer a growth line
  assert.match(lines, /^toolDom: 4140328 \(the largest page\), growth checked per page$/m)
  const over = compare(built({ Plotly: 1051 }), pageCfg({ Plotly: 1000 }))
  assert.equal(over.ok, false)
  assert.match(
    over.lines.join('\n'),
    /^Plotly: 1051 \(\+5\.1%\) FAIL, Plotly \+5\.1% over the baseline 1000$/m,
  )
})

test('a page over its own limit fails with or without a baseline, and both reasons are named', () => {
  const r = compare(built({ Builder: 4347345 }), pageCfg({}))
  assert.equal(r.ok, false)
  assert.match(
    r.lines.join('\n'),
    /^Builder: 4347345 \(no baseline\) FAIL, over the 4347344 byte limit$/m,
  )
  const both = compare(built({ Plotly: 2200001 }), pageCfg({ Plotly: 1000 }))
  assert.match(
    both.lines.join('\n'),
    /^Plotly: 2200001 \(\+219900\.1%\) FAIL, over the 2200000 byte limit; Plotly \+219900\.1% over the baseline 1000$/m,
  )
})

test('a page room under its limit smaller than one PR is named; a page the baseline has but the export lacks fails', () => {
  const tight = {
    ...pageCfg({ Plotly: 1000 }),
    limits: { ...pageLimits, toolDomPages: { Plotly: 1060 } },
  }
  const r = compare(built({ Plotly: 1020 }), tight)
  assert.equal(r.ok, true)
  assert.match(
    r.lines.join('\n'),
    /^Plotly: 1020 \(\+2\.0%\) ok, 40 B under the limit, less than one 5% PR \(50 B\)$/m,
  )
  const gone = compare(built({ Builder: 10 }), pageCfg({ Plotly: 1000 }))
  assert.equal(gone.ok, false)
  assert.match(gone.lines.join('\n'), /^Plotly: FAIL, baseline exists but nothing was built$/m)
})

test('rebaseline takes every bundle and every tool page from the export, and keeps the limits', () => {
  const cfg = pageCfg({ Plotly: 1000 })
  const next = rebaseline(cfg, { ...built({ Plotly: 1200, Builder: 9 }), android: 5, ios: 6 })
  assert.deepEqual(next.baseline, {
    android: 5,
    ios: 6,
    chartDom: 1,
    toolDom: 1200,
    toolDomPages: { Builder: 9, Plotly: 1200 },
  })
  assert.deepEqual(next.limits, cfg.limits)
  assert.equal(next.growth, 0.05)
  // the config it was given is as it was
  assert.deepEqual(cfg.baseline.toolDomPages, { Plotly: 1000 })
  // nothing built: no page baselines, so growth falls back to the largest page's
  assert.equal(rebaseline(cfg, { android: 1, ios: 1 }).baseline.toolDomPages, null)
})
