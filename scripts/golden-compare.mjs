// The CI golden check (design 9.3): a regenerated test/golden/expected against the committed one.
// The same files, the same JSON shapes, keys, strings, booleans and nulls, and every number the
// same or within REL_TOL of it, zeros and their signs exact.
//   node scripts/golden-compare.mjs <committed-dir> <regenerated-dir>
//
// Why not byte equality: the goldens are committed from macOS (arm64) and regenerated on Linux
// (x86_64), with each platform's own opengreeks and numpy wheels on each platform's libm, so
// exp and log can differ in the last bit. Run 46091731232 regenerated 7 of the goldens' numbers
// differently, the worst a far out-of-the-money call's IV at 2.6e-13 relative (1692 ulps; its
// price is 2.7e-16), the others ≤ 5.7e-14, and every parity test passes on either set. Rounding
// what the harness writes is no cure: the parity tests compare many values exactly
// (withGreeksChain, the grid's bit-exact count) and fail on a rounded golden.
// REL_TOL sits 3.8x above that noise and far under every parity bound: IV_BOUND 1e-9 (absolute,
// IVs ≤ 5: ≥ 200x), DENSITY_BOUND 1e-9 (relative: 1000x), FLIP_BOUND 0.01, and the rounded
// Greeks (4 to 6 places), so nothing a parity test can see hides under it.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const REL_TOL = 1e-12

/** True when `a` and `b` are the same number, or both non-zero, finite, of one sign and within
 *  REL_TOL of the larger. */
export function sameNumber(a, b) {
  if (Object.is(a, b)) return true
  if (!Number.isFinite(a) || !Number.isFinite(b) || a === 0 || b === 0) return false
  if (Math.sign(a) !== Math.sign(b)) return false
  return Math.abs(a - b) <= REL_TOL * Math.max(Math.abs(a), Math.abs(b))
}

const kind = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v)

/** Walks `a` (committed) and `b` (regenerated): `problems` gets every difference, `within` every
 *  number that differs inside REL_TOL. */
export function compareJson(a, b, path, problems, within) {
  const ka = kind(a)
  const kb = kind(b)
  if (ka !== kb) {
    problems.push(`${path}: ${ka} became ${kb}`)
    return
  }
  if (ka === 'array') {
    if (a.length !== b.length) problems.push(`${path}: length ${a.length} became ${b.length}`)
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      compareJson(a[i], b[i], `${path}[${i}]`, problems, within)
    }
    return
  }
  if (ka === 'object') {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)])
    for (const k of [...keys].sort()) {
      if (!Object.hasOwn(b, k)) problems.push(`${path}.${k}: removed`)
      else if (!Object.hasOwn(a, k)) problems.push(`${path}.${k}: added`)
      else compareJson(a[k], b[k], `${path}.${k}`, problems, within)
    }
    return
  }
  if (ka === 'number') {
    if (Object.is(a, b)) return
    if (sameNumber(a, b)) {
      within.push({ path, a, b, rel: Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b)) })
    } else problems.push(`${path}: ${a} became ${b}`)
    return
  }
  if (a !== b) problems.push(`${path}: ${JSON.stringify(a)} became ${JSON.stringify(b)}`)
}

const jsonFiles = (dir) =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith('.json'))
        .sort()
    : []

/** Compares every golden file of the two directories. */
export function compareDirs(committed, regenerated) {
  const problems = []
  const within = []
  const ours = jsonFiles(committed)
  const theirs = jsonFiles(regenerated)
  for (const f of ours) if (!theirs.includes(f)) problems.push(`${f}: not regenerated`)
  for (const f of theirs) if (!ours.includes(f)) problems.push(`${f}: new, not committed`)
  for (const f of ours.filter((x) => theirs.includes(x))) {
    const a = JSON.parse(readFileSync(join(committed, f), 'utf8'))
    const b = JSON.parse(readFileSync(join(regenerated, f), 'utf8'))
    compareJson(a, b, f, problems, within)
  }
  return { problems, within }
}

function main(argv) {
  if (argv.length !== 2) {
    console.error('usage: golden-compare.mjs <committed-dir> <regenerated-dir>')
    return 2
  }
  const { problems, within } = compareDirs(resolve(argv[0]), resolve(argv[1]))
  for (const w of within) {
    console.log(
      `within ${REL_TOL}: ${w.path}: ${w.a} vs ${w.b} (relative ${w.rel.toExponential(2)})`,
    )
  }
  for (const p of problems) console.log(`FAIL ${p}`)
  if (problems.length > 0) {
    console.log(
      `FAILED: the committed goldens are not what the pinned server makes (npm run gen-golden)`,
    )
    return 1
  }
  console.log(`ok: ${within.length} number(s) differ, each within ${REL_TOL} relative`)
  return 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)))
}
