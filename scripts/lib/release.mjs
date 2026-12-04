// The release checks: the signing certificate every release APK must carry (v0.1.0's), the
// package, and readers for apksigner's and aapt2's output. scripts/release-check.mjs runs them
// on the APK a release ships, and the android-build action's verify step on every APK it signs
// with the release keystore. The Google Play App Bundle's (owner 2026-12-03) read keytool,
// jarsigner and bundletool's output, the embedded app config and the native libraries' ELF
// headers: release-check runs them on an AAB too, and scripts/check-aab.mjs in CI, with the 16 KB
// page-size checks (scripts/lib/aab.mjs runs the tools).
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

/** The release AAB's file name, for the Play Console upload. */
export function releaseAabName(version) {
  return `openalgo-mobile-${version}.aab`
}

// --- The Google Play App Bundle ---

/**
 * Google Play's target API level for new apps and app updates from 31 August 2026: Android 16,
 * API level 36 (developer.android.com/google/play/requirements/target-sdk).
 */
export const PLAY_MIN_TARGET_SDK = 36

/** Where expo-constants puts the public app config (app.config.ts) in an APK and in an AAB. */
export const APP_CONFIG_ENTRY = { apk: 'assets/app.config', aab: 'base/assets/app.config' }

/** `extra.distribution` of an embedded app config ("github" or "play", app.config.ts). */
export function appDistribution(appConfigText) {
  let config
  try {
    config = JSON.parse(String(appConfigText))
  } catch {
    throw new Error('the app config is missing or is not JSON')
  }
  const d = config?.extra?.distribution
  if (typeof d !== 'string') throw new Error('no extra.distribution in the app config')
  return d
}

/**
 * The one signer's certificate SHA-256 from `keytool -printcert -jarfile` (an AAB is signed as a
 * jar), normalized. keytool exits 0 on an unsigned or broken jar too, so its text decides.
 */
export function jarSignerSha(keytoolOutput) {
  const text = String(keytoolOutput)
  const error = text.match(/^keytool error: (.*)$/m)
  if (error) throw new Error(error[1])
  const signers = text.split(/^Signer #\d+:$/m).slice(1)
  if (signers.length === 0) throw new Error('no signer certificate in the keytool output')
  if (signers.length > 1) throw new Error(`${signers.length} signers, expected exactly one`)
  // the signer's own certificate is the first of its chain
  const sha = signers[0].match(/^\s*SHA256: (\S+)\s*$/m)
  if (!sha) throw new Error("no SHA-256 for the signer's certificate in the keytool output")
  return normalizeSha(sha[1])
}

/**
 * True when `jarsigner -verify` verified every entry: "jar verified." and no unsigned entries
 * (it exits 0 on an unsigned jar and on one with entries added after signing). Throws otherwise.
 */
export function jarVerified(jarsignerOutput) {
  const text = String(jarsignerOutput)
  const error = text.match(/^jarsigner(?: error)?: (.*)$/m)
  if (error) throw new Error(error[1])
  if (!/^jar verified\.$/m.test(text)) throw new Error('jarsigner: the bundle is not verified')
  if (/unsigned entries/.test(text)) {
    throw new Error(
      'jarsigner: the bundle has unsigned entries, which have not been integrity-checked',
    )
  }
  return true
}

/** Package, versions and SDK levels from `bundletool dump manifest` (the base module's). */
export function bundleManifest(xml) {
  const text = String(xml)
  const tag = text.match(/<manifest\s[^>]*>/)?.[0]
  if (!tag) throw new Error('no <manifest> element in the bundletool output')
  const attr = (el, name) => el.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1]
  const sdk = text.match(/<uses-sdk\s[^>]*>/)?.[0] ?? ''
  const packageName = attr(tag, 'package')
  const versionName = attr(tag, 'android:versionName')
  const fields = {
    versionCode: attr(tag, 'android:versionCode'),
    minSdk: attr(sdk, 'android:minSdkVersion'),
    targetSdk: attr(sdk, 'android:targetSdkVersion'),
  }
  if (!packageName) throw new Error('no package in the manifest')
  if (!versionName) throw new Error('no versionName in the manifest')
  for (const [name, v] of Object.entries(fields)) {
    if (!/^\d+$/.test(v ?? '')) throw new Error(`no ${name} in the manifest`)
  }
  return {
    packageName,
    versionName,
    versionCode: Number(fields.versionCode),
    minSdk: Number(fields.minSdk),
    targetSdk: Number(fields.targetSdk),
  }
}

/** From `bundletool dump config`: are native libraries stored uncompressed, and how aligned. */
export function bundleLibAlignment(configJson) {
  let config
  try {
    config = JSON.parse(String(configJson))
  } catch {
    throw new Error('the bundle config is not JSON (bundletool dump config)')
  }
  const libs = config?.optimizations?.uncompressNativeLibraries ?? {}
  return { uncompressed: libs.enabled === true, alignment: libs.alignment ?? null }
}

const PT_LOAD = 1
const PT_GNU_RELRO = 0x6474e552
/** A 16 KB page: Android 15+ devices may use it, and Play requires apps to support it. */
export const PAGE_16K = 0x4000
/** The ABIs Play's 16 KB rule covers: it is for 64-bit devices. */
export const ABIS_16K = ['arm64-v8a', 'x86_64']

/** The LOAD and GNU_RELRO program headers of a little-endian ELF shared library. */
export function elfSegments(bytes) {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (b.length < 52 || b.toString('latin1', 0, 4) !== '\x7fELF') throw new Error('not an ELF file')
  const bits = b[4] === 2 ? 64 : b[4] === 1 ? 32 : 0
  if (!bits) throw new Error(`not an ELF file (class ${b[4]})`)
  if (b[5] !== 1) throw new Error('not a little-endian ELF file')
  const wide = bits === 64
  const phoff = wide ? Number(b.readBigUInt64LE(0x20)) : b.readUInt32LE(0x1c)
  const phentsize = b.readUInt16LE(wide ? 0x36 : 0x2a)
  const phnum = b.readUInt16LE(wide ? 0x38 : 0x2c)
  if (phoff + phentsize * phnum > b.length) throw new Error('truncated ELF program headers')
  const word = (at) => (wide ? Number(b.readBigUInt64LE(at)) : b.readUInt32LE(at))
  const loads = []
  const relros = []
  for (let i = 0; i < phnum; i++) {
    const o = phoff + i * phentsize
    const type = b.readUInt32LE(o)
    const vaddr = word(o + (wide ? 0x10 : 0x08))
    const memsz = word(o + (wide ? 0x28 : 0x14))
    if (type === PT_LOAD) loads.push({ vaddr, memsz, align: word(o + (wide ? 0x30 : 0x1c)) })
    if (type === PT_GNU_RELRO) relros.push({ vaddr, memsz })
  }
  return { bits, loads, relros }
}

const hex = (n) => `0x${n.toString(16)}`

/**
 * Why a library's segments break Google's 16 KB rules (developer.android.com/guide/practices/
 * page-sizes), or null: every LOAD segment aligned to 2**14 or more, and a GNU_RELRO that ends on
 * a 16 KB page or ends its LOAD segment, so no writable data shares its last page.
 */
export function elf16kProblem({ loads, relros }) {
  if (loads.length === 0) return 'no LOAD segment'
  const low = loads.find((l) => l.align < PAGE_16K || (l.align & (l.align - 1)) !== 0)
  if (low) return `LOAD segment aligned to ${hex(low.align)}, below ${hex(PAGE_16K)}`
  for (const r of relros) {
    const end = r.vaddr + r.memsz
    if (end % PAGE_16K === 0) continue
    const load = loads.find((l) => l.vaddr <= r.vaddr && r.vaddr < l.vaddr + l.memsz)
    if (load && load.vaddr + load.memsz === end) continue
    return `GNU_RELRO ends at ${hex(end)}, inside a 16 KB page that writable data in its LOAD segment shares`
  }
  return null
}

/** Collects `ok`/`FAIL` lines, as release-check prints them. */
function checkLines() {
  const lines = []
  let ok = true
  const line = (pass, text) => {
    ok &&= pass
    lines.push(`${pass ? 'ok  ' : 'FAIL'}  ${text}`)
  }
  return { line, result: () => ({ ok, lines }) }
}

/**
 * The 16 KB page-size checks on an AAB (Play: apps targeting Android 15+ support 16 KB pages on
 * 64-bit devices), as Google's page-sizes guide checks them: the ABIs are `abis`; every 64-bit
 * library passes elf16kProblem (32-bit ones are listed, not checked); uncompressed libraries ask
 * for PAGE_ALIGNMENT_16K in the bundle config; and zipalign -c -P 16 passes every APK bundletool
 * builds from the bundle (`zipalign`: { apk, ok, output } each).
 */
export function check16k({ abis, libs, config, zipalign }) {
  const { line, result } = checkLines()
  const byAbi = new Map()
  for (const l of libs) {
    const abi = l.path.split('/').at(-2)
    byAbi.set(abi, [...(byAbi.get(abi) ?? []), l])
  }
  const found = [...byAbi.keys()].sort()
  const want = [...abis].sort()
  line(
    found.join() === want.join(),
    found.join() === want.join()
      ? `ABIs ${found.join(', ')}`
      : `ABIs ${found.join(', ') || 'none'}, expected ${want.join(', ')}`,
  )
  const wide = found.filter((a) => ABIS_16K.includes(a))
  if (wide.length === 0) line(false, '16 KB ELF alignment: no 64-bit libraries')
  for (const abi of found) {
    const list = byAbi.get(abi)
    const n = `${list.length} ${list.length === 1 ? 'library' : 'libraries'}`
    if (!ABIS_16K.includes(abi)) {
      line(true, `${abi}: ${n}, not checked (Play's 16 KB rule is for 64-bit devices)`)
      continue
    }
    const problems = list.flatMap((l) => {
      try {
        const why = elf16kProblem(elfSegments(l.bytes))
        return why ? [`${l.path}: ${why}`] : []
      } catch (e) {
        return [`${l.path}: ${e.message}`]
      }
    })
    if (problems.length === 0) line(true, `16 KB ELF alignment: ${abi}, ${n}`)
    for (const p of problems) line(false, `16 KB ELF alignment: ${p}`)
  }
  try {
    const { uncompressed, alignment } = bundleLibAlignment(config)
    if (!uncompressed) line(true, 'native libraries compressed: no zip alignment needed')
    else if (alignment === 'PAGE_ALIGNMENT_16K') {
      line(true, 'zip alignment PAGE_ALIGNMENT_16K (uncompressed native libraries)')
    } else line(false, `zip alignment ${alignment ?? 'unset'}, expected PAGE_ALIGNMENT_16K`)
  } catch (e) {
    line(false, `zip alignment: ${e.message}`)
  }
  if (zipalign.length === 0) line(false, 'zipalign -c -P 16: bundletool built no APKs')
  const failed = zipalign.filter((z) => !z.ok)
  if (zipalign.length > 0 && failed.length === 0) {
    line(true, `zipalign -c -P 16: ${zipalign.length} APKs bundletool built from the bundle`)
  }
  for (const z of failed) {
    const bad = String(z.output)
      .split('\n')
      .filter((l) => /\(BAD/.test(l))
      .map((l) => l.trim().replace(/^\d+\s+/, ''))
    line(false, `zipalign -c -P 16: ${z.apk}: ${bad.join('; ') || 'verification failed'}`)
  }
  return result()
}

/**
 * The release checks on an AAB, from keytool's and jarsigner's (`certs`, `verify`), bundletool's
 * manifest and the embedded app config: the certificate (`cert`, the release one by default; null
 * shows the signer of a debug-key build without comparing it), the package, `versionName` equal to
 * `version`, `versionCode` above `minVersionCode` (release-check) or equal to `versionCode` (CI),
 * targetSdk at least `minTargetSdk` when given, and distribution play.
 */
export function checkBundle({
  certs,
  verify,
  manifest,
  appConfig,
  version,
  minVersionCode,
  versionCode,
  minTargetSdk,
  cert = RELEASE_CERT_SHA256,
}) {
  const { line, result } = checkLines()
  try {
    jarVerified(verify)
    const sha = jarSignerSha(certs)
    if (cert === null) line(true, `certificate ${sha} (not compared: debug key)`)
    else
      line(
        sha === cert,
        sha === cert ? `certificate ${sha}` : `certificate ${sha}, expected ${cert}`,
      )
  } catch (e) {
    line(false, `certificate: ${e.message}`)
  }
  let m
  try {
    m = bundleManifest(manifest)
  } catch (e) {
    line(false, `manifest: ${e.message}`)
    return result()
  }
  line(
    m.packageName === PACKAGE,
    m.packageName === PACKAGE
      ? `package ${PACKAGE}`
      : `package ${m.packageName}, expected ${PACKAGE}`,
  )
  line(
    m.versionName === version,
    m.versionName === version
      ? `versionName ${version}`
      : `versionName ${m.versionName}, expected ${version}`,
  )
  if (versionCode !== undefined) {
    line(
      m.versionCode === versionCode,
      m.versionCode === versionCode
        ? `versionCode ${versionCode}`
        : `versionCode ${m.versionCode}, expected ${versionCode}`,
    )
  } else {
    line(
      m.versionCode > minVersionCode,
      m.versionCode > minVersionCode
        ? `versionCode ${m.versionCode} > ${minVersionCode}`
        : `versionCode ${m.versionCode}, expected more than ${minVersionCode}`,
    )
  }
  if (minTargetSdk !== undefined) {
    line(
      m.targetSdk >= minTargetSdk,
      m.targetSdk >= minTargetSdk
        ? `targetSdk ${m.targetSdk} (Play needs ${minTargetSdk} or more)`
        : `targetSdk ${m.targetSdk}, Play needs ${minTargetSdk} or more`,
    )
  }
  try {
    const d = appDistribution(appConfig)
    line(d === 'play', d === 'play' ? 'distribution play' : `distribution ${d}, expected play`)
  } catch (e) {
    line(false, `distribution: ${e.message}`)
  }
  return result()
}
