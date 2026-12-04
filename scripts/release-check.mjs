// Checks a release APK, or the Google Play App Bundle, before it is published, then names it:
//   node scripts/release-check.mjs <apk> --version 0.2.0 --min-version-code <the last release's>
//   node scripts/release-check.mjs <aab> --version 0.4.0 --min-version-code <Play's last>
//     --bundletool <bundletool-all jar>
// An APK: it runs apksigner and aapt2 from the newest $ANDROID_HOME/build-tools, requires the
// release certificate (one signer), the package, the versionName and a versionCode above the
// minimum, and only then writes dist-release/openalgo-mobile-<version>.apk and its .sha256, in
// v0.1.0's asset format. An AAB (owner 2026-12-03): keytool and jarsigner from $JAVA_HOME/bin (or
// the PATH) and bundletool read it, and it requires the same, Play's targetSdk floor and
// distribution play in its embedded app config, then writes openalgo-mobile-<version>.aab and its
// .sha256. It prints each check and the SHA-256, and exits 1 on any mismatch.
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { readBundle } from './lib/aab.mjs'
import {
  checkBundle,
  checkRelease,
  newestBuildTools,
  PLAY_MIN_TARGET_SDK,
  releaseAabName,
  releaseApkName,
  sha256File,
  sha256Line,
} from './lib/release.mjs'

const USAGE =
  'usage: node scripts/release-check.mjs <apk> --version <x.y.z> --min-version-code <n>\n' +
  '       node scripts/release-check.mjs <aab> --version <x.y.z> --min-version-code <n> --bundletool <jar>'

function refuse(message) {
  console.error(message)
  console.error(USAGE)
  process.exit(2)
}

let parsed
try {
  parsed = parseArgs({
    allowPositionals: true,
    options: {
      version: { type: 'string' },
      'min-version-code': { type: 'string' },
      bundletool: { type: 'string' },
    },
  })
} catch (e) {
  refuse(e.message)
}
const { positionals, values } = parsed
const [file] = positionals
const version = values.version
const min = values['min-version-code']
if (positionals.length !== 1) refuse('give exactly one APK or AAB')
// an .aab is the Play bundle; anything else is read as an APK, as before
const aab = file.endsWith('.aab')
if (!version || !/^\d+\.\d+\.\d+$/.test(version)) refuse('--version must be x.y.z')
if (!min || !/^\d+$/.test(min)) refuse('--min-version-code must be a whole number')
if (!existsSync(file)) refuse(`${file}: not found`)
if (aab && !values.bundletool) refuse('an .aab needs --bundletool <bundletool-all jar>')
if (aab && !existsSync(values.bundletool)) refuse(`${values.bundletool}: not found`)
if (!aab && values.bundletool !== undefined) refuse('--bundletool is for an .aab')

let result
if (aab) {
  console.log(`${file} (bundletool ${values.bundletool})`)
  let bundle
  try {
    bundle = readBundle(file, values.bundletool)
  } catch (e) {
    console.log(`FAIL  ${e.message}`)
    console.log('not a release AAB: nothing written')
    process.exit(1)
  }
  result = checkBundle({
    ...bundle,
    version,
    minVersionCode: Number(min),
    minTargetSdk: PLAY_MIN_TARGET_SDK,
  })
} else {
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
  console.log(`${file} (build-tools ${tools})`)
  result = checkRelease({
    certs: run('apksigner', ['verify', '--print-certs', file]),
    badging: run('aapt2', ['dump', 'badging', file]),
    version,
    minVersionCode: Number(min),
  })
}
for (const line of result.lines) console.log(line)
if (!result.ok) {
  console.log(`not a release ${aab ? 'AAB' : 'APK'}: nothing written`)
  process.exit(1)
}

const name = aab ? releaseAabName(version) : releaseApkName(version)
const out = resolve('dist-release')
const dest = join(out, name)
mkdirSync(out, { recursive: true })
if (resolve(file) !== dest) copyFileSync(file, dest)
const hex = await sha256File(dest)
writeFileSync(`${dest}.sha256`, sha256Line(hex, name))
console.log(`SHA-256 ${hex}`)
console.log(`wrote ${join('dist-release', name)} and ${join('dist-release', `${name}.sha256`)}`)
