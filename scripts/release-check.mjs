// Checks a release APK before it is published, then names it for the release:
//   node scripts/release-check.mjs <apk> --version 0.2.0 --min-version-code <the last release's>
// It runs apksigner and aapt2 from the newest $ANDROID_HOME/build-tools, requires the release
// certificate (one signer), the package, the versionName and a versionCode above the minimum,
// and only then writes dist-release/openalgo-mobile-<version>.apk and its .sha256, in v0.1.0's
// asset format. It prints each check and the SHA-256, and exits 1 on any mismatch.
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import {
  checkRelease,
  newestBuildTools,
  releaseApkName,
  sha256File,
  sha256Line,
} from './lib/release.mjs'

const USAGE = 'usage: node scripts/release-check.mjs <apk> --version <x.y.z> --min-version-code <n>'

function refuse(message) {
  console.error(message)
  console.error(USAGE)
  process.exit(2)
}

let parsed
try {
  parsed = parseArgs({
    allowPositionals: true,
    options: { version: { type: 'string' }, 'min-version-code': { type: 'string' } },
  })
} catch (e) {
  refuse(e.message)
}
const { positionals, values } = parsed
const [apk] = positionals
const version = values.version
const min = values['min-version-code']
if (positionals.length !== 1) refuse('give exactly one APK')
if (!version || !/^\d+\.\d+\.\d+$/.test(version)) refuse('--version must be x.y.z')
if (!min || !/^\d+$/.test(min)) refuse('--min-version-code must be a whole number')
if (!existsSync(apk)) refuse(`${apk}: not found`)

let tools
try {
  tools = newestBuildTools(process.env.ANDROID_HOME)
} catch (e) {
  refuse(`${e.message}: set ANDROID_HOME to the Android SDK`)
}
const run = (tool, args) => {
  try {
    return execFileSync(join(tools, tool), args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  } catch (e) {
    // apksigner exits non-zero when the APK does not verify; that is a failed check
    return `${e.stdout ?? ''}\n${e.stderr ?? ''}`
  }
}

console.log(`${apk} (build-tools ${tools})`)
const result = checkRelease({
  certs: run('apksigner', ['verify', '--print-certs', apk]),
  badging: run('aapt2', ['dump', 'badging', apk]),
  version,
  minVersionCode: Number(min),
})
for (const line of result.lines) console.log(line)
if (!result.ok) {
  console.log('not a release APK: nothing written')
  process.exit(1)
}

const name = releaseApkName(version)
const out = resolve('dist-release')
const dest = join(out, name)
mkdirSync(out, { recursive: true })
if (resolve(apk) !== dest) copyFileSync(apk, dest)
const hex = await sha256File(dest)
writeFileSync(`${dest}.sha256`, sha256Line(hex, name))
console.log(`SHA-256 ${hex}`)
console.log(`wrote ${join('dist-release', name)} and ${join('dist-release', `${name}.sha256`)}`)
