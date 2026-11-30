// The release checks: the signing certificate every release APK must carry (v0.1.0's), the
// package, and readers for apksigner's and aapt2's output. scripts/release-check.mjs runs them
// on the APK a release ships, and the android-build action's verify step on every APK it signs
// with the release keystore.
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

/** SHA-256 of the release signing certificate, as v0.1.0's release notes print it. */
export const RELEASE_CERT_SHA256 =
  'FB:E5:0D:99:DA:AF:51:9C:A4:D6:68:60:98:A6:70:89:1D:3E:CE:51:2E:13:44:12:27:30:F3:B8:0E:10:63:55'
export const PACKAGE = 'in.openalgo.mobile'

/** Upper-case hex pairs joined by ':', from either form in any case; throws on anything else. */
export function normalizeSha(s) {
  const hex = String(s ?? '')
    .trim()
    .replaceAll(':', '')
    .toUpperCase()
  if (!/^[0-9A-F]{64}$/.test(hex)) throw new Error(`not a SHA-256: "${s}"`)
  return hex.match(/../g).join(':')
}

// build-tools 36: "Signer #1 certificate SHA-256 digest: <hex>"; 37 names the scheme instead:
// "V2 Signer: certificate ...", "V3.0 Signer: ...", "V2 Signer #2: ..." for a second signer.
const SIGNER_SHA = /^(?:V[\d.]+ )?Signer(?: #\d+)?:? certificate SHA-256 digest: (\S+)\s*$/gm

/** The one signer's certificate SHA-256 from `apksigner verify --print-certs`, normalized. */
export function signerSha(apksignerOutput) {
  const shas = new Set(
    [...String(apksignerOutput).matchAll(SIGNER_SHA)].map((m) => normalizeSha(m[1])),
  )
  if (shas.size === 0) throw new Error('no signer certificate in the apksigner output')
  if (shas.size > 1) throw new Error(`${shas.size} signers, expected exactly one`)
  return [...shas][0]
}

/** `{ packageName, versionName, versionCode }` from the `package:` line of `aapt2 dump badging`. */
export function badging(aapt2Output) {
  const line = String(aapt2Output)
    .split('\n')
    .find((l) => l.startsWith('package: '))
  if (!line) throw new Error('no package line in the aapt2 badging output')
  const attr = (name) => line.match(new RegExp(` ${name}='([^']*)'`))?.[1]
  const packageName = attr('name')
  const versionName = attr('versionName')
  const code = attr('versionCode')
  if (!packageName || !versionName || !/^\d+$/.test(code ?? '')) {
    throw new Error(`incomplete package line: ${line}`)
  }
  return { packageName, versionName, versionCode: Number(code) }
}

/** Lower-case hex SHA-256 of a file's bytes. */
export function sha256File(path) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    createReadStream(path)
      .on('error', reject)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => resolve(hash.digest('hex')))
  })
}

/** The `.sha256` asset's text, as v0.1.0's: `<hex>  <file name>` and a newline. */
export function sha256Line(hex, name) {
  return `${hex}  ${name}\n`
}

/** The release asset's file name. */
export function releaseApkName(version) {
  return `openalgo-mobile-${version}.apk`
}

/** The newest `<sdk>/build-tools/<x.y.z>` (release versions only, compared numerically). */
export function newestBuildTools(sdk) {
  if (!sdk) throw new Error('ANDROID_HOME is not set')
  const dir = join(sdk, 'build-tools')
  const versions = existsSync(dir) ? readdirSync(dir).filter((v) => /^\d+(\.\d+)*$/.test(v)) : []
  if (versions.length === 0) throw new Error(`no build-tools in ${dir}`)
  const parts = (v) => v.split('.').map(Number)
  const newest = versions.sort((a, b) => {
    const [x, y] = [parts(a), parts(b)]
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0)
    }
    return 0
  })
  return join(dir, newest.at(-1))
}

/**
 * The release checks on an APK's apksigner and aapt2 outputs: the release certificate (one
 * signer), the package, `versionName` equal to `version` and `versionCode` above
 * `minVersionCode` (the last release's, so the APK installs over it). One line per check.
 */
export function checkRelease({ certs, badging: badgingOutput, version, minVersionCode }) {
  const lines = []
  let ok = true
  const line = (pass, text) => {
    ok &&= pass
    lines.push(`${pass ? 'ok  ' : 'FAIL'}  ${text}`)
  }
  try {
    const sha = signerSha(certs)
    line(
      sha === RELEASE_CERT_SHA256,
      sha === RELEASE_CERT_SHA256
        ? `certificate ${sha}`
        : `certificate ${sha}, expected ${RELEASE_CERT_SHA256}`,
    )
  } catch (e) {
    line(false, `certificate: ${e.message}`)
  }
  let b
  try {
    b = badging(badgingOutput)
  } catch (e) {
    line(false, `badging: ${e.message}`)
    return { ok, lines }
  }
  line(
    b.packageName === PACKAGE,
    b.packageName === PACKAGE
      ? `package ${PACKAGE}`
      : `package ${b.packageName}, expected ${PACKAGE}`,
  )
  line(
    b.versionName === version,
    b.versionName === version
      ? `versionName ${version}`
      : `versionName ${b.versionName}, expected ${version}`,
  )
  line(
    b.versionCode > minVersionCode,
    b.versionCode > minVersionCode
      ? `versionCode ${b.versionCode} > ${minVersionCode}`
      : `versionCode ${b.versionCode}, expected more than ${minVersionCode}`,
  )
  return { ok, lines }
}
