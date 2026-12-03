// Checks the Google Play App Bundle CI builds (the android-build action's "Verify and rename AAB"
// step), as the action checks its APK and more:
//   node scripts/check-aab.mjs <aab> --bundletool <jar> --version <x.y.z> --version-code <n>
//     --abis <a,b> (--expect-cert <sha256> | --debug-key)
// The certificate (jarsigner verifies every entry, keytool names exactly one signer, and it is
// --expect-cert; --debug-key shows a debug-key build's signer without comparing it), the package,
// the versionName, the versionCode, targetSdk at Play's floor, distribution play in the embedded
// app config, and 16 KB page sizes as Google's page-sizes guide checks them: the ELF alignment of
// every 64-bit library, the bundle's zip alignment, and zipalign -c -P 16 on every APK bundletool
// builds from it. It prints each check and exits 1 on any failure, 2 on bad arguments.
import { existsSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { bundleLibraries, readBundle, zipalignSplits } from './lib/aab.mjs'
import {
  check16k,
  checkBundle,
  newestBuildTools,
  normalizeSha,
  PLAY_MIN_TARGET_SDK,
} from './lib/release.mjs'

const USAGE =
  'usage: node scripts/check-aab.mjs <aab> --bundletool <jar> --version <x.y.z> --version-code <n> --abis <a,b> (--expect-cert <sha256> | --debug-key)'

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
      bundletool: { type: 'string' },
      version: { type: 'string' },
      'version-code': { type: 'string' },
      abis: { type: 'string' },
      'expect-cert': { type: 'string' },
      'debug-key': { type: 'boolean' },
    },
  })
} catch (e) {
  refuse(e.message)
}
const { positionals, values } = parsed
const [aab] = positionals
if (positionals.length !== 1) refuse('give exactly one AAB')
if (!existsSync(aab)) refuse(`${aab}: not found`)
if (!values.bundletool || !existsSync(values.bundletool)) {
  refuse(`--bundletool: ${values.bundletool ?? 'not given'}: not found`)
}
if (!values.version || !/^\d+\.\d+\.\d+$/.test(values.version)) refuse('--version must be x.y.z')
if (!/^[1-9]\d*$/.test(values['version-code'] ?? '')) {
  refuse('--version-code must be a positive whole number')
}
const abis = (values.abis ?? '').split(',').filter(Boolean)
if (abis.length === 0) refuse('--abis must name the ABIs built')
if ((values['expect-cert'] === undefined) === (values['debug-key'] !== true)) {
  refuse('give exactly one of --expect-cert and --debug-key')
}
let cert = null
if (values['expect-cert'] !== undefined) {
  try {
    cert = normalizeSha(values['expect-cert'])
  } catch (e) {
    refuse(`--expect-cert: ${e.message}`)
  }
}

let ok = true
const print = (result) => {
  ok &&= result.ok
  for (const line of result.lines) console.log(line)
}
try {
  const bundle = readBundle(aab, values.bundletool)
  print(
    checkBundle({
      ...bundle,
      version: values.version,
      versionCode: Number(values['version-code']),
      minTargetSdk: PLAY_MIN_TARGET_SDK,
      cert,
    }),
  )
  print(
    check16k({
      abis,
      libs: bundleLibraries(aab),
      config: bundle.config,
      zipalign: zipalignSplits(aab, values.bundletool, newestBuildTools(process.env.ANDROID_HOME)),
    }),
  )
} catch (e) {
  console.log(`FAIL  ${e.message}`)
  ok = false
}
process.exit(ok ? 0 : 1)
