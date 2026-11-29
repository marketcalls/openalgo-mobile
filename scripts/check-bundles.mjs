// Bundle budgets: each platform bundle may grow at most `growth` over the committed baseline
// and may never pass its absolute limit. `--update` rewrites the baseline from a fresh export.
// A passing bundle names its room under the limit, so the growth across PRs is tracked against
// the limit too, and warns when that room is less than one PR may add.
// Tool DOM pages are held to a limit each (`limits.toolDomPages` by entry, else `limits.toolDom`).
// Once the baseline has pages (`baseline.toolDomPages`), each grows against its own; a page the
// baseline has not seen yet meets its limit only, until a milestone rebaseline adds it.
// The chart runtime files (chart sync design 11.3, www.bundle/chart-runtime/) are one line,
// `chartRuntime`: their bytes together against `limits.chartRuntime` (the controller's ruling:
// measured + 5% when it was set), each file reported with its own bytes.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { domPages } from './lib/dom-export.mjs'

const BASELINE = fileURLToPath(new URL('../bundle-baseline.json', import.meta.url))
const PLATFORMS = ['android', 'ios']

/** Sizes in bytes of the platform bundles listed in `<dir>/metadata.json`, and of the DOM pages. */
export function measure(dir) {
  const meta = JSON.parse(readFileSync(join(dir, 'metadata.json'), 'utf8'))
  const out = {}
  for (const p of PLATFORMS) {
    const file = meta.fileMetadata?.[p]?.bundle
    if (file) out[p] = statSync(join(dir, file)).size
  }
  // a DOM page's size is its JS: the largest page with that marker
  for (const page of domPages(dir)) {
    if (!page.marker) continue
    const js = page.scripts.reduce((n, s) => n + s.bytes, 0)
    out[page.marker] = Math.max(out[page.marker] ?? 0, js)
    if (page.marker === 'toolDom') {
      // each tool page is held to its own limit, by entry name (the html name when it has none)
      out.toolPages ??= {}
      out.toolPages[page.entry ?? page.name] = js
    }
  }
  const runtime = join(dir, 'www.bundle', 'chart-runtime')
  if (existsSync(runtime)) {
    // the files together are the budget line; each is reported too
    out.chartRuntimeFiles = Object.fromEntries(
      readdirSync(runtime)
        .sort()
        .map((name) => [name, statSync(join(runtime, name)).size]),
    )
    out.chartRuntime = Object.values(out.chartRuntimeFiles).reduce((n, b) => n + b, 0)
  }
  return out
}

/** `size` against `base` as a signed percentage, and whether it grew past one PR's `growth`. */
function growthOf(size, base, growth) {
  const pct = ((size / base - 1) * 100).toFixed(1)
  const text = `${pct.startsWith('-') ? '' : '+'}${pct}%`
  return { text, over: size > base + base * growth + 1e-9 }
}

/** ", N B under the limit", and a warning when one PR could use that room up. */
function roomOf(limit, size, base, growth) {
  let room = `, ${limit - size} B under the limit`
  const onePr = typeof base === 'number' ? Math.round(base * growth) : null
  if (onePr !== null && limit - size < onePr) {
    room += `, less than one ${Math.round(growth * 100)}% PR (${onePr} B)`
  }
  return room
}

/** Each tool page against its own limit, and against its own baseline when the baseline has pages. */
function comparePages(pages, cfg, limit, pageBase) {
  const lines = []
  let ok = true
  for (const [entry, bytes] of Object.entries(pages).sort()) {
    const own = cfg.limits.toolDomPages?.[entry] ?? limit
    const problems = []
    if (bytes > own) problems.push(`over the ${own} byte limit`)
    const base = pageBase?.[entry]
    let growth = ''
    if (typeof base === 'number') {
      const g = growthOf(bytes, base, cfg.growth)
      growth = ` (${g.text})`
      if (g.over) problems.push(`${entry} ${g.text} over the baseline ${base}`)
    } else if (pageBase) {
      growth = ' (no baseline)'
    }
    if (problems.length) ok = false
    lines.push(
      `${entry}: ${bytes}${growth} ${problems.length ? `FAIL, ${problems.join('; ')}` : `ok${roomOf(own, bytes, base, cfg.growth)}`}`,
    )
  }
  // a page the baseline measured and the export no longer has
  for (const entry of Object.keys(pageBase ?? {}).sort()) {
    if (entry in pages) continue
    ok = false
    lines.push(`${entry}: FAIL, baseline exists but nothing was built`)
  }
  return { ok, lines }
}

/** Compare measured sizes to the config; `lines` is the human-readable report. */
export function compare(measured, cfg) {
  const lines = []
  let ok = true
  for (const [name, limit] of Object.entries(cfg.limits)) {
    if (typeof limit !== 'number') continue // toolDomPages: per-entry limits, used below
    const size = measured[name]
    const base = cfg.baseline[name]
    const isPlatform = PLATFORMS.includes(name)
    if (size === undefined) {
      if (isPlatform) {
        ok = false
        lines.push(`${name}: FAIL, no bundle in the export`)
      } else if (base === null || base === undefined) {
        lines.push(`${name}: not built (skipped)`)
      } else {
        ok = false
        lines.push(`${name}: FAIL, baseline exists but nothing was built`)
      }
      continue
    }
    const problems = []
    // tool pages are held to a limit each (toolDomPages by entry name, else the toolDom limit);
    // the toolDom line then tracks growth of the largest page, unless the baseline has pages,
    // which then grow each against its own
    const pages = name === 'toolDom' ? measured.toolPages : undefined
    const pageBase =
      pages && cfg.baseline.toolDomPages && typeof cfg.baseline.toolDomPages === 'object'
        ? cfg.baseline.toolDomPages
        : null
    if (pages) {
      const r = comparePages(pages, cfg, limit, pageBase)
      if (!r.ok) ok = false
      lines.push(...r.lines)
    } else if (size > limit) {
      problems.push(`over the ${limit} byte limit`)
    }
    if (pageBase) {
      lines.push(`${name}: ${size} (the largest page), growth checked per page`)
      continue
    }
    let growth = ''
    if (typeof base === 'number') {
      const g = growthOf(size, base, cfg.growth)
      growth = ` (${g.text})`
      if (g.over) problems.push(`${name} ${g.text} over the baseline ${base}`)
    }
    if (problems.length) ok = false
    const room = !problems.length && !pages ? roomOf(limit, size, base, cfg.growth) : ''
    lines.push(
      `${name}: ${size}${growth} ${problems.length ? `FAIL, ${problems.join('; ')}` : 'ok'}${room}`,
    )
  }
  for (const [name, bytes] of Object.entries(measured.chartRuntimeFiles ?? {})) {
    lines.push(`chart-runtime/${name}: ${bytes} B`)
  }
  return { ok, lines }
}

/** The config with its baseline taken from a fresh export: every limited bundle, and each tool
 *  page (null when no tool page was built). The limits are never changed here. */
export function rebaseline(cfg, measured) {
  const baseline = { ...cfg.baseline }
  for (const name of Object.keys(cfg.limits)) {
    if (name !== 'toolDomPages') baseline[name] = measured[name] ?? null
  }
  baseline.toolDomPages = measured.toolPages
    ? Object.fromEntries(Object.entries(measured.toolPages).sort(([a], [b]) => (a < b ? -1 : 1)))
    : null
  return { ...cfg, baseline }
}

function main(argv) {
  const dir = argv.find((a) => !a.startsWith('--'))
  if (!dir) {
    console.error('usage: check-bundles.mjs <export-dir> [--update]')
    return 2
  }
  const cfg = JSON.parse(readFileSync(BASELINE, 'utf8'))
  const measured = measure(resolve(dir))
  const next = argv.includes('--update') ? rebaseline(cfg, measured) : cfg
  if (next !== cfg) {
    writeFileSync(BASELINE, `${JSON.stringify(next, null, 2)}\n`)
    console.log(`baseline updated: ${JSON.stringify(next.baseline)}`)
  }
  const { ok, lines } = compare(measured, next)
  for (const l of lines) console.log(l)
  console.log(ok ? 'ok' : 'FAILED')
  return ok ? 0 : 1
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)))
}
