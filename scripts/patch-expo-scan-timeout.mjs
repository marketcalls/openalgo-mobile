// The iOS build's Expo module scan gets time to finish (0.5.1). expo-modules-autolinking 58.1.0
// runs the `ExpoModulesMacros scan-modules` binary with a fixed 5 s timeout while Xcode generates
// the modules provider; on a busy macOS runner the scan took longer, was killed, and the build failed
// with "Scanning for @ExpoModule classes didn't complete" (main run 47806030490, attempt 1, 7 Dec
// 2026). Neither package reads a setting for it, so this applies one exact-text edit to the pinned
// version's compiled scanner: 120 s instead of 5 s. A scan that really hangs still fails, later.
//
// It refuses to run, writing nothing, on another package or version or on text that is not
// exactly what the edit expects (found once). A copy patched already is left alone. It writes only
// the directory it is given: CI's iOS build runs it on its own checkout's node_modules before the
// prebuild; it is never a postinstall, and a worktree never runs it on its shared node_modules.
//
//   node scripts/patch-expo-scan-timeout.mjs node_modules/expo-modules-autolinking
import { readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const PACKAGE = 'expo-modules-autolinking'
export const PINNED = '58.1.0'
export const FILE = 'build/platforms/apple/moduleScanner.js'
export const SECONDS = 120
const FIND = `        output = await scanner.scanModules(roots, {
            timeout: 5000
        });
`
const REPLACE = `        output = await scanner.scanModules(roots, {
            // openalgo-mobile: the scan's timeout, 5 s as shipped (scripts/patch-expo-scan-timeout.mjs)
            timeout: ${SECONDS * 1000}
        });
`
export const MARKER = 'openalgo-mobile: the scan'

export class PatchRefused extends Error {
  constructor(message) {
    super(message)
    this.name = 'PatchRefused'
  }
}

/** Patches the package at `dir`: `{status: 'patched' | 'already'}`, or throws PatchRefused. */
export function patchScanTimeout(dir) {
  const root = realpathSync(resolve(dir))
  let pkg
  try {
    pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  } catch {
    throw new PatchRefused(`${root}: no package.json`)
  }
  if (pkg.name !== PACKAGE || pkg.version !== PINNED) {
    throw new PatchRefused(`${pkg.name}@${pkg.version}: this patch is for ${PACKAGE}@${PINNED}`)
  }
  const file = join(root, FILE)
  let text
  try {
    text = readFileSync(file, 'utf8')
  } catch {
    throw new PatchRefused(`${FILE}: not found in ${root}`)
  }
  if (text.includes(MARKER)) return { status: 'already' }
  const found = text.split(FIND).length - 1
  if (found !== 1) throw new PatchRefused(`${FILE}: the scan call found ${found} times, not once`)
  const tmp = `${file}.oa-tmp`
  writeFileSync(tmp, text.replace(FIND, REPLACE))
  renameSync(tmp, file)
  return { status: 'patched' }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2]
  if (!dir) {
    console.error('usage: node scripts/patch-expo-scan-timeout.mjs <expo-modules-autolinking dir>')
    process.exit(2)
  }
  try {
    const { status } = patchScanTimeout(dir)
    console.log(`${PACKAGE} scan timeout: ${status} (${SECONDS} s)`)
  } catch (e) {
    if (e instanceof PatchRefused) {
      console.error(`refused: ${e.message}`)
      process.exit(1)
    }
    throw e
  }
}
