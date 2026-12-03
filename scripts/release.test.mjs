// The release helpers (scripts/lib/release.mjs), the release-check CLI and the android-build
// action's certificate check. The apksigner and aapt2 outputs are captured from build-tools
// 36.1.0 and 37.0.0 on the v0.1.0 release APK and on copies of it re-signed with two throwaway
// test certificates (CN=Test a, CN=Test b): 36 names a signer "Signer #1", 37 names it by its
// scheme ("V2 Signer:", "V3.0 Signer:", "V2 Signer #2:"). The App Bundle's (the Play build) are
// captured from JDK 17.0.18's keytool and jarsigner and bundletool 1.18.3 on a bundle bundletool
// built and jarsigner signed, as AGP signs one, with two more throwaway certificates.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { crc32 } from 'node:zlib'
import {
  APP_CONFIG_ENTRY,
  appDistribution,
  badging,
  bundleLibAlignment,
  bundleManifest,
  check16k,
  checkBundle,
  checkRelease,
  elf16kProblem,
  elfSegments,
  jarSignerSha,
  jarVerified,
  newestBuildTools,
  normalizeSha,
  PACKAGE,
  PLAY_MIN_TARGET_SDK,
  RELEASE_CERT_SHA256,
  releaseAabName,
  sha256File,
  sha256Line,
  signerSha,
} from './lib/release.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const scratch = mkdtempSync(join(tmpdir(), 'release-test-'))
after(() => rmSync(scratch, { recursive: true, force: true }))
let dirs = 0
const fresh = (name) => {
  const dir = join(scratch, `${name}-${++dirs}`)
  mkdirSync(dir, { recursive: true })
  return dir
}

const RELEASE_HEX = 'fbe50d99daaf519ca4d6686098a670891d3ece512e1344122730f3b80e106355'
const TEST_A = '32097d78c20ddff713acabcd7c134471f2952c79068b351ed559a2231e1cc4b7'
const TEST_B = 'f5c2c39da829d600a4d20a2eff082133bb24340fecb8770e152a7608aaf856b9'
const colons = (hex) => hex.toUpperCase().match(/../g).join(':')

// v0.1.0's APK, build-tools 36.1.0
const RELEASE_36 = `Signer #1 certificate DN: CN=OpenAlgo Mobile, O=OpenAlgo
Signer #1 certificate SHA-256 digest: ${RELEASE_HEX}
Signer #1 certificate SHA-1 digest: e94e4edce8f335c853b1e8d31c13229a189bd2d7
Signer #1 certificate MD5 digest: 1ac5ca47c0c14ef0f6b41f9277e4c2b6
`
// the same APK, build-tools 37.0.0
const RELEASE_37 = `V2 Signer: certificate DN: CN=OpenAlgo Mobile, O=OpenAlgo
V2 Signer: certificate SHA-256 digest: ${RELEASE_HEX}
V2 Signer: certificate SHA-1 digest: e94e4edce8f335c853b1e8d31c13229a189bd2d7
V2 Signer: certificate MD5 digest: 1ac5ca47c0c14ef0f6b41f9277e4c2b6
`
// re-signed with test certificate a (v1, v2 and v3), build-tools 37.0.0
const TEST_A_37 = `V3.0 Signer: certificate DN: CN=Test a
V3.0 Signer: certificate SHA-256 digest: ${TEST_A}
V3.0 Signer: certificate SHA-1 digest: f8da3f9ac966b89020b61ccae88db6747e6f9b16
V3.0 Signer: certificate MD5 digest: c8ab1b24c5c0f8998fb830d424b1e906
`
// re-signed with test certificates a and b, build-tools 36.1.0 and 37.0.0
const TWO_36 = `Signer #1 certificate DN: CN=Test a
Signer #1 certificate SHA-256 digest: ${TEST_A}
Signer #1 certificate SHA-1 digest: f8da3f9ac966b89020b61ccae88db6747e6f9b16
Signer #1 certificate MD5 digest: c8ab1b24c5c0f8998fb830d424b1e906
Signer #2 certificate DN: CN=Test b
Signer #2 certificate SHA-256 digest: ${TEST_B}
Signer #2 certificate SHA-1 digest: c51068ef1f857e55d8fd1208d689db2e2712ef4d
Signer #2 certificate MD5 digest: 5cd53d351c5ed263e202c5e79df1ec9e
`
const TWO_37 = `V2 Signer #1: certificate DN: CN=Test a
V2 Signer #1: certificate SHA-256 digest: ${TEST_A}
V2 Signer #1: certificate SHA-1 digest: f8da3f9ac966b89020b61ccae88db6747e6f9b16
V2 Signer #1: certificate MD5 digest: c8ab1b24c5c0f8998fb830d424b1e906
V2 Signer #2: certificate DN: CN=Test b
V2 Signer #2: certificate SHA-256 digest: ${TEST_B}
V2 Signer #2: certificate SHA-1 digest: c51068ef1f857e55d8fd1208d689db2e2712ef4d
V2 Signer #2: certificate MD5 digest: 5cd53d351c5ed263e202c5e79df1ec9e
`
// `aapt2 dump badging` on v0.1.0's APK (its first lines), and the same with 0.2.0's version
const BADGING_010 = `package: name='in.openalgo.mobile' versionCode='8' versionName='0.1.0' platformBuildVersionName='17' platformBuildVersionCode='37' compileSdkVersion='37' compileSdkVersionCodename='17'
minSdkVersion:'24'
targetSdkVersion:'36'
uses-permission: name='android.permission.INTERNET'
`
const BADGING_020 = BADGING_010.replace("versionCode='8'", "versionCode='212'").replace(
  "versionName='0.1.0'",
  "versionName='0.2.0'",
)

test('the release certificate and package are the ones v0.1.0 shipped with', () => {
  assert.equal(RELEASE_CERT_SHA256, colons(RELEASE_HEX))
  assert.equal(
    RELEASE_CERT_SHA256,
    'FB:E5:0D:99:DA:AF:51:9C:A4:D6:68:60:98:A6:70:89:1D:3E:CE:51:2E:13:44:12:27:30:F3:B8:0E:10:63:55',
  )
  assert.equal(PACKAGE, 'in.openalgo.mobile')
})

test('normalizeSha reads colon and bare forms in any case', () => {
  assert.equal(normalizeSha(RELEASE_HEX), RELEASE_CERT_SHA256)
  assert.equal(normalizeSha(RELEASE_HEX.toUpperCase()), RELEASE_CERT_SHA256)
  assert.equal(normalizeSha(RELEASE_CERT_SHA256), RELEASE_CERT_SHA256)
  assert.equal(normalizeSha(RELEASE_CERT_SHA256.toLowerCase()), RELEASE_CERT_SHA256)
  assert.equal(normalizeSha(` ${RELEASE_HEX}\n`), RELEASE_CERT_SHA256)
  for (const bad of ['', 'fb:e5', `${RELEASE_HEX}00`, RELEASE_HEX.replace('f', 'g'), undefined]) {
    assert.throws(() => normalizeSha(bad), /SHA-256/, String(bad))
  }
})

test('signerSha reads apksigner output and throws on two signers', () => {
  assert.equal(signerSha(RELEASE_36), RELEASE_CERT_SHA256)
  assert.equal(signerSha(RELEASE_37), RELEASE_CERT_SHA256)
  assert.equal(signerSha(TEST_A_37), colons(TEST_A))
  assert.throws(() => signerSha(TWO_36), /2 signers/)
  assert.throws(() => signerSha(TWO_37), /2 signers/)
  assert.throws(() => signerSha(''), /no signer/)
  assert.throws(() => signerSha('Verifies\nDOES NOT VERIFY\n'), /no signer/)
})

test('badging reads package, versionName 0.2.0 and versionCode', () => {
  assert.deepEqual(badging(BADGING_010), {
    packageName: 'in.openalgo.mobile',
    versionName: '0.1.0',
    versionCode: 8,
  })
  assert.deepEqual(badging(BADGING_020), {
    packageName: 'in.openalgo.mobile',
    versionName: '0.2.0',
    versionCode: 212,
  })
  assert.throws(() => badging("minSdkVersion:'24'\n"), /package/)
})

test('sha256File is the lower-case hex of the bytes, and sha256Line is the .sha256 asset', async () => {
  const file = join(fresh('hash'), 'a.apk')
  const bytes = Buffer.from('not an apk, only bytes to hash\n')
  writeFileSync(file, bytes)
  const hex = createHash('sha256').update(bytes).digest('hex')
  assert.equal(await sha256File(file), hex)
  // v0.1.0's asset: 64 hex, two spaces, the file name, a newline (92 bytes)
  const asset = sha256Line(
    'cb348e29e76f4cd17fd8f966714896471a6e61bf389673fd4a49dc3f54e9aee0',
    'openalgo-mobile-0.1.0.apk',
  )
  assert.equal(
    asset,
    'cb348e29e76f4cd17fd8f966714896471a6e61bf389673fd4a49dc3f54e9aee0  openalgo-mobile-0.1.0.apk\n',
  )
  assert.equal(Buffer.byteLength(asset), 92)
})

test('newestBuildTools picks the highest version, numerically', () => {
  const sdk = fresh('sdk')
  for (const v of ['9.0.0', '36.0.0', '36.1.0', '37.0.0', '37.0.0-rc1']) {
    mkdirSync(join(sdk, 'build-tools', v), { recursive: true })
  }
  assert.equal(newestBuildTools(sdk), join(sdk, 'build-tools', '37.0.0'))
  assert.throws(() => newestBuildTools(fresh('empty-sdk')), /build-tools/)
  assert.throws(() => newestBuildTools(undefined), /ANDROID_HOME/)
})

test('checkRelease passes the release certificate, package, version and a higher code', () => {
  const r = checkRelease({
    certs: RELEASE_37,
    badging: BADGING_020,
    version: '0.2.0',
    minVersionCode: 8,
  })
  assert.equal(r.ok, true, r.lines.join('\n'))
  const text = r.lines.join('\n')
  assert.match(text, new RegExp(`ok +certificate ${RELEASE_CERT_SHA256}`))
  assert.match(text, /ok +package in\.openalgo\.mobile/)
  assert.match(text, /ok +versionName 0\.2\.0/)
  assert.match(text, /ok +versionCode 212 > 8/)
})

test('checkRelease fails, and names it, on each mismatch', () => {
  const base = { certs: RELEASE_36, badging: BADGING_020, version: '0.2.0', minVersionCode: 8 }
  for (const [change, line] of [
    [{ certs: TEST_A_37 }, /FAIL +certificate 32:09:7D.*expected FB:E5:0D/],
    [{ certs: TWO_37 }, /FAIL +certificate\b.*2 signers/],
    [{ certs: '' }, /FAIL +certificate\b.*no signer/],
    [{ badging: BADGING_020.replace(PACKAGE, 'in.openalgo.other') }, /FAIL +package/],
    [{ version: '0.2.1' }, /FAIL +versionName 0\.2\.0, expected 0\.2\.1/],
    [{ minVersionCode: 212 }, /FAIL +versionCode 212, expected more than 212/],
    [{ badging: 'nothing' }, /FAIL +badging/],
  ]) {
    const r = checkRelease({ ...base, ...change })
    assert.equal(r.ok, false, JSON.stringify(change))
    assert.match(r.lines.join('\n'), line)
  }
})

/** An Android SDK whose newest build-tools print the given apksigner and aapt2 outputs. */
function fakeSdk(certs, badge) {
  const sdk = fresh('fake-sdk')
  const tools = (v, c, b) => {
    const dir = join(sdk, 'build-tools', v)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'apksigner.out'), c)
    writeFileSync(join(dir, 'aapt2.out'), b)
    for (const name of ['apksigner', 'aapt2']) {
      writeFileSync(join(dir, name), `#!/bin/sh\ncat "$(dirname "$0")/${name}.out"\n`)
      chmodSync(join(dir, name), 0o755)
    }
  }
  // an older build-tools that would fail every check: the newest one must be the one used
  tools('36.0.0', TWO_36, BADGING_010)
  tools('37.0.0', certs, badge)
  return sdk
}

function releaseCheck(cwd, sdk, args) {
  return spawnSync(process.execPath, [join(root, 'scripts', 'release-check.mjs'), ...args], {
    cwd,
    env: { ...process.env, ANDROID_HOME: sdk },
    encoding: 'utf8',
  })
}

test('release-check writes the APK and its .sha256 to dist-release when every check passes', () => {
  const cwd = fresh('cli-ok')
  const bytes = Buffer.from('a release apk\n')
  writeFileSync(join(cwd, 'app-release.apk'), bytes)
  const hex = createHash('sha256').update(bytes).digest('hex')
  const r = releaseCheck(cwd, fakeSdk(RELEASE_37, BADGING_020), [
    'app-release.apk',
    '--version',
    '0.2.0',
    '--min-version-code',
    '8',
  ])
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, new RegExp(`ok +certificate ${RELEASE_CERT_SHA256}`))
  assert.match(r.stdout, /ok +versionCode 212 > 8/)
  assert.match(r.stdout, new RegExp(`SHA-256 ${hex}`))
  const apk = join(cwd, 'dist-release', 'openalgo-mobile-0.2.0.apk')
  assert.deepEqual(readFileSync(apk), bytes)
  assert.equal(readFileSync(`${apk}.sha256`, 'utf8'), `${hex}  openalgo-mobile-0.2.0.apk\n`)
})

test('release-check exits 1 and writes nothing on a mismatch', () => {
  for (const [certs, badge, args] of [
    [TEST_A_37, BADGING_020, ['--version', '0.2.0', '--min-version-code', '8']],
    [RELEASE_37, BADGING_010, ['--version', '0.2.0', '--min-version-code', '8']],
    [RELEASE_37, BADGING_020, ['--version', '0.2.0', '--min-version-code', '212']],
  ]) {
    const cwd = fresh('cli-fail')
    writeFileSync(join(cwd, 'app-release.apk'), 'bytes')
    const r = releaseCheck(cwd, fakeSdk(certs, badge), ['app-release.apk', ...args])
    assert.equal(r.status, 1, r.stdout + r.stderr)
    assert.match(r.stdout, /FAIL/)
    assert.equal(existsSync(join(cwd, 'dist-release')), false)
  }
})

test('release-check refuses missing or malformed arguments', () => {
  const cwd = fresh('cli-args')
  writeFileSync(join(cwd, 'app-release.apk'), 'bytes')
  const sdk = fakeSdk(RELEASE_37, BADGING_020)
  for (const args of [
    [],
    ['app-release.apk', '--version', '0.2.0'],
    ['app-release.apk', '--min-version-code', '8'],
    ['app-release.apk', '--version', '0.2.0', '--min-version-code', 'eight'],
    ['missing.apk', '--version', '0.2.0', '--min-version-code', '8'],
  ]) {
    const r = releaseCheck(cwd, sdk, args)
    assert.notEqual(r.status, 0, args.join(' '))
    assert.match(r.stderr, /usage|not found/, args.join(' '))
  }
})

// --- CI: the android-build action's "Verify signature and rename APK" step ---

const ACTION = join(root, '.github', 'actions', 'android-build', 'action.yml')
const STEP = 'Verify signature and rename APK'

/** A composite action step's text and its `run: |` script, dedented. */
function actionStep(yaml, name) {
  const start = yaml.indexOf(`    - name: ${name}\n`)
  assert.ok(start >= 0, `the action has a "${name}" step`)
  const rest = yaml.slice(start + 1)
  const end = rest.search(/\n {4}- name: /)
  const text = end < 0 ? rest : rest.slice(0, end + 1)
  const lines = text.split('\n')
  const at = lines.indexOf('      run: |')
  assert.ok(at >= 0, `"${name}" runs a script`)
  const body = []
  for (const line of lines.slice(at + 1)) {
    if (line !== '' && !line.startsWith('        ')) break
    body.push(line.slice(8))
  }
  return { text, run: body.join('\n') }
}

/**
 * Runs the step as GitHub's `shell: bash` does, in a workspace holding a built APK whose embedded
 * app config (assets/app.config) is `appConfig`.
 */
function runVerify({ keystore, expect, certs, appConfig = appConfigFor('github') }) {
  const ws = fresh('workspace')
  writeFileSync(join(ws, 'package.json'), JSON.stringify({ version: '0.2.0' }))
  cpSync(join(root, 'scripts', 'lib', 'release.mjs'), join(ws, 'scripts', 'lib', 'release.mjs'))
  const out = join(ws, 'android', 'app', 'build', 'outputs', 'apk', 'release')
  mkdirSync(out, { recursive: true })
  const entries = { 'AndroidManifest.xml': 'binary manifest', 'classes.dex': 'dex' }
  if (appConfig !== null) entries['assets/app.config'] = appConfig
  writeFileSync(join(out, 'app-release.apk'), zip(entries))
  const summary = join(ws, 'summary.md')
  writeFileSync(summary, '')
  const { run } = actionStep(readFileSync(ACTION, 'utf8'), STEP)
  const r = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', run], {
    cwd: ws,
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      ANDROID_HOME: fakeSdk(certs, BADGING_020),
      KEYSTORE: keystore,
      EXPECT_CERT_SHA256: expect,
      GITHUB_STEP_SUMMARY: summary,
      BUILD_NUMBER: '212',
      GITHUB_SHA: 'abcdef0123456789',
    },
  })
  const dist = (suffix) => existsSync(join(ws, 'dist', `openalgo-0.2.0-b212-abcdef0-${suffix}.apk`))
  return { ...r, summary: readFileSync(summary, 'utf8'), dist }
}

test('the android-build action takes expect-cert-sha256 and hands it to the verify step', () => {
  const yaml = readFileSync(ACTION, 'utf8')
  const inputs = yaml.slice(yaml.indexOf('\ninputs:\n'), yaml.indexOf('\nruns:\n'))
  assert.match(inputs, /\n {2}expect-cert-sha256:\n {4}description: .+\n {4}required: false\n/)
  const { text } = actionStep(yaml, STEP)
  assert.match(text, /\n {8}KEYSTORE: \$\{\{ inputs\.has-keystore \}\}\n/)
  assert.match(text, /\n {8}EXPECT_CERT_SHA256: \$\{\{ inputs\.expect-cert-sha256 \}\}\n/)
})

test('with the release keystore, the release certificate passes and the summary shows it', () => {
  for (const [certs, expect] of [
    [RELEASE_37, RELEASE_CERT_SHA256],
    [RELEASE_36, RELEASE_HEX.toUpperCase()],
  ]) {
    const r = runVerify({ keystore: 'true', expect, certs })
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.ok(r.dist('release'), 'the release APK is in dist/')
    assert.match(r.summary, new RegExp(`Certificate SHA-256: \`${RELEASE_CERT_SHA256}\``))
    assert.match(r.summary, /Certificate check: matches `expect-cert-sha256`/)
  }
})

test('with the release keystore, another certificate, two signers or no expected one fails', () => {
  for (const [certs, expect, why] of [
    [TEST_A_37, RELEASE_CERT_SHA256, /expected FB:E5:0D/],
    [TWO_37, RELEASE_CERT_SHA256, /2 signers/],
    [TWO_36, RELEASE_CERT_SHA256, /2 signers/],
    [RELEASE_37, '', /expect-cert-sha256 is not set/],
  ]) {
    const r = runVerify({ keystore: 'true', expect, certs })
    assert.notEqual(r.status, 0, `${why}: ${r.stdout}${r.stderr}`)
    assert.match(r.stdout + r.stderr, why)
    assert.equal(r.dist('release'), false, 'no APK is renamed into dist/')
  }
})

test('without the keystore (debug key, the e2e builds) the step checks no certificate', () => {
  const r = runVerify({ keystore: 'false', expect: '', certs: RELEASE_36 })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.ok(r.dist('debugkey'))
  assert.match(r.summary, /signed with the debug key/)
  assert.doesNotMatch(r.summary, /Certificate check/)
})

test("the APK's embedded app config must say distribution github (the Play build is the AAB)", () => {
  for (const keystore of ['true', 'false']) {
    const ok = runVerify({ keystore, expect: RELEASE_CERT_SHA256, certs: RELEASE_37 })
    assert.equal(ok.status, 0, ok.stdout + ok.stderr)
    assert.match(ok.summary, /Distribution: `github` \(assets\/app\.config\)/)
  }
  for (const [appConfig, why] of [
    [appConfigFor('play'), /distribution play, expected github/],
    [
      JSON.stringify({ name: 'OpenAlgo', extra: { minServerVersion: '2.0.3.0' } }),
      /no extra\.distribution/,
    ],
    [null, /app config/],
  ]) {
    const r = runVerify({
      keystore: 'true',
      expect: RELEASE_CERT_SHA256,
      certs: RELEASE_37,
      appConfig,
    })
    assert.notEqual(r.status, 0, `${why}: ${r.stdout}${r.stderr}`)
    assert.match(r.stdout + r.stderr, why)
    assert.match(
      r.stdout + r.stderr,
      /::error::The APK's app config does not say distribution github/,
    )
    assert.equal(r.dist('release'), false, 'no APK is renamed into dist/')
  }
})

/** A workflow's job, from its key to the next job's. */
function job(yaml, name) {
  const start = yaml.indexOf(`\n  ${name}:\n`)
  assert.ok(start >= 0, `the workflow has a ${name} job`)
  const rest = yaml.slice(start + 1)
  const next = rest.slice(1).search(/\n {2}[a-z][a-z0-9-]*:\n/)
  return next < 0 ? rest : rest.slice(0, next + 1)
}

test("CI's android job expects RELEASE_CERT_SHA256", () => {
  const ci = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8')
  const android = job(ci, 'android')
  const m = android.match(/\n {10}expect-cert-sha256: "([^"]*)"\n/)
  assert.ok(m, 'the android job passes expect-cert-sha256')
  assert.equal(m[1], RELEASE_CERT_SHA256)
  assert.match(android, /has-keystore: \$\{\{ env\.HAS_KEYSTORE \}\}/)
})

// --- The Google Play App Bundle (owner 2026-12-03) ---

/** A zip of stored entries, as an APK, an AAB or a bundletool .apks set is read here. */
function zip(entries) {
  const locals = []
  const centrals = []
  let offset = 0
  for (const [name, data] of Object.entries(entries)) {
    const n = Buffer.from(name)
    const d = Buffer.from(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(33, 12) // 1 Jan 1980
    local.writeUInt32LE(crc32(d), 14)
    local.writeUInt32LE(d.length, 18)
    local.writeUInt32LE(d.length, 22)
    local.writeUInt16LE(n.length, 26)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(33, 14)
    central.writeUInt32LE(crc32(d), 16)
    central.writeUInt32LE(d.length, 20)
    central.writeUInt32LE(d.length, 24)
    central.writeUInt16LE(n.length, 28)
    central.writeUInt32LE(offset, 42)
    locals.push(local, n, d)
    centrals.push(central, n)
    offset += 30 + n.length + d.length
  }
  const cd = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(Object.keys(entries).length, 8)
  end.writeUInt16LE(Object.keys(entries).length, 10)
  end.writeUInt32LE(cd.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, cd, end])
}

/** The public app config expo-constants embeds (assets/app.config), for a distribution. */
function appConfigFor(distribution) {
  return JSON.stringify({
    name: 'OpenAlgo',
    slug: 'openalgo-mobile',
    version: '0.2.0',
    extra: { minServerVersion: '2.0.3.0', distribution },
  })
}

// keytool -printcert -jarfile, on the bundle signed by test certificate a, then by b over it
const AAB_A = '8db735150c744c710b3050d7457c6c95d872d51ff4b1040d62aeb13deb93bd7b'
const AAB_B = '2cd027d2833b0f4c6cf2ad7d37a1eac7889e9e12fede1010dc15e2f1f1007411'
const certBlock = (n, cn, sha1, sha256) => `Signer #${n}:

Certificate #1:
Owner: ${cn}
Issuer: ${cn}
Serial number: 32b5bdfc5c2c837b
Valid from: Thu Dec 03 14:01:40 IST 2026 until: Mon Apr 20 14:01:40 IST 2054
Certificate fingerprints:
\t SHA1: ${sha1}
\t SHA256: ${sha256}
Signature algorithm name: SHA256withRSA
Subject Public Key Algorithm: 2048-bit RSA key
Version: 3

Extensions: 

#1: ObjectId: 2.5.29.14 Criticality=false
SubjectKeyIdentifier [
KeyIdentifier [
0000: 20 03 A7 C4 43 9D FF D3   C0 12 F3 6E 04 B2 71 7D   ...C......n..q.
0010: D3 06 27 D6                                        ..'.
]
]

`
const KEYTOOL_A = certBlock(
  1,
  'CN=Test a',
  '68:92:0B:03:8D:75:8E:F6:30:99:19:25:F6:16:EE:23:26:47:28:08',
  colons(AAB_A),
)
const KEYTOOL_AB = `${certBlock(1, 'CN=Test b', '94:55:F4:DB:89:A9:B6:46:30:A1:81:BE:E0:C5:E1:2A:A2:D0:A8:74', colons(AAB_B))}\n${certBlock(2, 'CN=Test a', '68:92:0B:03:8D:75:8E:F6:30:99:19:25:F6:16:EE:23:26:47:28:08', colons(AAB_A))}`
// the same output for a bundle signed with the release key
const KEYTOOL_RELEASE = certBlock(
  1,
  'CN=OpenAlgo Mobile, O=OpenAlgo',
  'E9:4E:4E:DC:E8:F3:35:C8:53:B1:E8:D3:1C:13:22:9A:18:9B:D2:D7',
  RELEASE_CERT_SHA256,
)
const KEYTOOL_UNSIGNED = 'Not a signed jar file\n'
// keytool exits 0 here too
const KEYTOOL_TAMPERED =
  'keytool error: java.lang.SecurityException: SHA-256 digest error for base/assets/app.config\n'

// jarsigner -verify: signed, unsigned, an entry added after signing, an entry changed (exit 1)
const JARSIGNER_OK = `
jar verified.

Warning: 
This jar contains entries whose certificate chain is invalid. Reason: PKIX path building failed: sun.security.provider.certpath.SunCertPathBuilderException: unable to find valid certification path to requested target
This jar contains entries whose signer certificate is self-signed.
This jar contains signatures that do not include a timestamp. Without a timestamp, users may not be able to validate this jar after any of the signer certificates expire (as early as 2054-04-20).

Re-run with the -verbose and -certs options for more details.
`
const JARSIGNER_UNSIGNED = '\nno manifest.\n\njar is unsigned.\n'
const JARSIGNER_ADDED = JARSIGNER_OK.replace(
  'Warning: \n',
  'Warning: \nThis jar contains unsigned entries which have not been integrity-checked. \n',
)
const JARSIGNER_TAMPERED =
  'jarsigner: java.lang.SecurityException: SHA-256 digest error for base/assets/app.config\n'

// bundletool dump manifest --bundle=...
const MANIFEST_020 = `<manifest xmlns:android="http://schemas.android.com/apk/res/android" android:compileSdkVersion="36" android:compileSdkVersionCodename="16" android:versionCode="212" android:versionName="0.2.0" package="in.openalgo.mobile" platformBuildVersionCode="36" platformBuildVersionName="16">
    
  <uses-sdk android:minSdkVersion="24" android:targetSdkVersion="36"/>
    
  <application android:extractNativeLibs="false" android:hasCode="false" android:label="OpenAlgo"/>
  
</manifest>
`
// bundletool dump config --bundle=..., with 16 KB, 4 KB and no native library alignment
const CONFIG_16K = `{
  "bundletool": {
    "version": "1.18.3"
  },
  "optimizations": {
    "uncompressNativeLibraries": {
      "enabled": true,
      "alignment": "PAGE_ALIGNMENT_16K"
    }
  }
}
`
const CONFIG_4K = CONFIG_16K.replace('PAGE_ALIGNMENT_16K', 'PAGE_ALIGNMENT_4K')
const CONFIG_NONE = `{
  "bundletool": {
    "version": "1.18.3"
  }
}
`

const PT_LOAD = 1
const PT_GNU_RELRO = 0x6474e552
/** An ELF shared library's header and program headers, each [type, vaddr, memsz, align]. */
function elf(bits, phdrs) {
  const eh = bits === 64 ? 64 : 52
  const ph = bits === 64 ? 56 : 32
  const b = Buffer.alloc(eh + ph * phdrs.length)
  b.write('\x7fELF', 0, 'latin1')
  b[4] = bits === 64 ? 2 : 1
  b[5] = 1 // little-endian
  b[6] = 1
  b.writeUInt16LE(3, 16) // ET_DYN
  if (bits === 64) {
    b.writeBigUInt64LE(BigInt(eh), 0x20)
    b.writeUInt16LE(ph, 0x36)
    b.writeUInt16LE(phdrs.length, 0x38)
  } else {
    b.writeUInt32LE(eh, 0x1c)
    b.writeUInt16LE(ph, 0x2a)
    b.writeUInt16LE(phdrs.length, 0x2c)
  }
  phdrs.forEach(([type, vaddr, memsz, align], i) => {
    const o = eh + i * ph
    b.writeUInt32LE(type, o)
    if (bits === 64) {
      b.writeBigUInt64LE(BigInt(vaddr), o + 0x10)
      b.writeBigUInt64LE(BigInt(memsz), o + 0x28)
      b.writeBigUInt64LE(BigInt(align), o + 0x30)
    } else {
      b.writeUInt32LE(vaddr, o + 8)
      b.writeUInt32LE(memsz, o + 0x14)
      b.writeUInt32LE(align, o + 0x1c)
    }
  })
  return b
}
// llvm-readelf -Wl on NDK r27.1's libc++_shared.so: arm64-v8a at 16 KB, armeabi-v7a at 4 KB
const LIBCXX_ARM64 = elf(64, [
  [PT_LOAD, 0x0, 0x09aca8, 0x4000],
  [PT_LOAD, 0x09ecb0, 0x096640, 0x4000],
  [PT_LOAD, 0x1392f0, 0x009d10, 0x4000],
  [PT_LOAD, 0x146e40, 0x007d10, 0x4000],
  [PT_GNU_RELRO, 0x1392f0, 0x009d10, 0x1],
])
const LIBCXX_ARMV7 = elf(32, [
  [PT_LOAD, 0x0, 0x6961d, 0x1000],
  [PT_LOAD, 0x6a620, 0x664c0, 0x1000],
  [PT_LOAD, 0xd1ae0, 0x05520, 0x1000],
  [PT_LOAD, 0xd7988, 0x05931, 0x1000],
  [PT_GNU_RELRO, 0xd1ae0, 0x05520, 0x1],
])
// Google's RELRO examples (developer.android.com/guide/practices/page-sizes): 1 is not
// compliant, 2 ends on a 16 KB page, 3 has no RELRO, 4 fills its LOAD segment
const RELRO_EX1 = elf(64, [
  [PT_LOAD, 0x0, 0x0cfaf0, 0x4000],
  [PT_LOAD, 0xdfaf0, 0x04510, 0x4000],
  [PT_GNU_RELRO, 0xdfaf0, 0x01510, 0x1],
])
const RELRO_EX2 = elf(64, [
  [PT_LOAD, 0x0, 0x0cfaf0, 0x4000],
  [PT_LOAD, 0xdfaf0, 0x03510, 0x4000],
  [PT_GNU_RELRO, 0xdfaf0, 0x00510, 0x1],
])
const RELRO_EX3 = elf(64, [
  [PT_LOAD, 0x0, 0x000680, 0x4000],
  [PT_LOAD, 0x4680, 0x0001d8, 0x4000],
])
const RELRO_EX4 = elf(64, [
  [PT_LOAD, 0x0, 0x000680, 0x4000],
  [PT_LOAD, 0x4680, 0x000980, 0x4000],
  [PT_GNU_RELRO, 0x4680, 0x000980, 0x1],
])
const LOAD_4K = elf(64, [
  [PT_LOAD, 0x0, 0x1000, 0x1000],
  [PT_LOAD, 0x2000, 0x0500, 0x1000],
])

test('the app config entries and Play floor', () => {
  assert.deepEqual(APP_CONFIG_ENTRY, { apk: 'assets/app.config', aab: 'base/assets/app.config' })
  // developer.android.com/google/play/requirements/target-sdk: from 31 Aug 2026 new apps and
  // updates target Android 16 (API level 36) or higher
  assert.equal(PLAY_MIN_TARGET_SDK, 36)
  assert.equal(releaseAabName('0.4.0'), 'openalgo-mobile-0.4.0.aab')
})

test('appDistribution reads extra.distribution from the embedded app config', () => {
  assert.equal(appDistribution(appConfigFor('play')), 'play')
  assert.equal(appDistribution(appConfigFor('github')), 'github')
  assert.throws(() => appDistribution(JSON.stringify({ extra: {} })), /no extra\.distribution/)
  assert.throws(() => appDistribution(JSON.stringify({ name: 'x' })), /no extra\.distribution/)
  assert.throws(() => appDistribution(''), /app config/)
  assert.throws(() => appDistribution('caution: filename not matched'), /app config/)
})

test('jarSignerSha reads the one signer from keytool and throws on none or two', () => {
  assert.equal(jarSignerSha(KEYTOOL_A), colons(AAB_A))
  assert.equal(jarSignerSha(KEYTOOL_RELEASE), RELEASE_CERT_SHA256)
  assert.throws(() => jarSignerSha(KEYTOOL_AB), /2 signers/)
  assert.throws(() => jarSignerSha(KEYTOOL_UNSIGNED), /no signer/)
  assert.throws(() => jarSignerSha(KEYTOOL_TAMPERED), /digest error/)
  assert.throws(() => jarSignerSha(''), /no signer/)
})

test('jarVerified passes a verified jar only: unsigned, partly signed or changed fail', () => {
  assert.equal(jarVerified(JARSIGNER_OK), true)
  assert.throws(() => jarVerified(JARSIGNER_UNSIGNED), /not verified/)
  assert.throws(() => jarVerified(JARSIGNER_ADDED), /unsigned entries/)
  assert.throws(() => jarVerified(JARSIGNER_TAMPERED), /digest error/)
  assert.throws(() => jarVerified(''), /not verified/)
})

test('bundleManifest reads package, versions and SDKs from bundletool dump manifest', () => {
  assert.deepEqual(bundleManifest(MANIFEST_020), {
    packageName: 'in.openalgo.mobile',
    versionName: '0.2.0',
    versionCode: 212,
    minSdk: 24,
    targetSdk: 36,
  })
  assert.throws(() => bundleManifest(''), /manifest/)
  assert.throws(
    () => bundleManifest(MANIFEST_020.replace(/ android:versionCode="212"/, '')),
    /versionCode/,
  )
  assert.throws(
    () => bundleManifest(MANIFEST_020.replace(/ android:targetSdkVersion="36"/, '')),
    /targetSdk/,
  )
})

test('bundleLibAlignment reads the uncompressed native library alignment', () => {
  assert.deepEqual(bundleLibAlignment(CONFIG_16K), {
    uncompressed: true,
    alignment: 'PAGE_ALIGNMENT_16K',
  })
  assert.deepEqual(bundleLibAlignment(CONFIG_4K), {
    uncompressed: true,
    alignment: 'PAGE_ALIGNMENT_4K',
  })
  assert.deepEqual(bundleLibAlignment(CONFIG_NONE), { uncompressed: false, alignment: null })
  assert.throws(() => bundleLibAlignment('[BT:1.18.3] Error: not a bundle'), /bundle config/)
})

test('elfSegments reads LOAD and GNU_RELRO from 64- and 32-bit libraries', () => {
  assert.deepEqual(elfSegments(LIBCXX_ARM64), {
    bits: 64,
    loads: [
      { vaddr: 0x0, memsz: 0x09aca8, align: 0x4000 },
      { vaddr: 0x09ecb0, memsz: 0x096640, align: 0x4000 },
      { vaddr: 0x1392f0, memsz: 0x009d10, align: 0x4000 },
      { vaddr: 0x146e40, memsz: 0x007d10, align: 0x4000 },
    ],
    relros: [{ vaddr: 0x1392f0, memsz: 0x009d10 }],
  })
  const v7 = elfSegments(LIBCXX_ARMV7)
  assert.equal(v7.bits, 32)
  assert.deepEqual(
    v7.loads.map((l) => l.align),
    [0x1000, 0x1000, 0x1000, 0x1000],
  )
  assert.throws(() => elfSegments(Buffer.from('not an elf file at all, only bytes')), /not an ELF/)
  const big = Buffer.from(LIBCXX_ARM64)
  big[5] = 2
  assert.throws(() => elfSegments(big), /little-endian/)
  assert.throws(() => elfSegments(LIBCXX_ARM64.subarray(0, 100)), /truncated/)
})

test("elf16kProblem: Google's LOAD and RELRO rules", () => {
  for (const ok of [LIBCXX_ARM64, RELRO_EX2, RELRO_EX3, RELRO_EX4]) {
    assert.equal(elf16kProblem(elfSegments(ok)), null)
  }
  assert.match(elf16kProblem(elfSegments(LOAD_4K)), /LOAD segment aligned to 0x1000, below 0x4000/)
  assert.match(elf16kProblem(elfSegments(LIBCXX_ARMV7)), /0x1000/)
  assert.match(
    elf16kProblem(elfSegments(RELRO_EX1)),
    /GNU_RELRO ends at 0xe1000, inside a 16 KB page that writable data in its LOAD segment shares/,
  )
  assert.match(elf16kProblem(elfSegments(elf(64, []))), /no LOAD segment/)
})

const LIBS = [
  { path: 'base/lib/arm64-v8a/libc++_shared.so', bytes: LIBCXX_ARM64 },
  { path: 'base/lib/arm64-v8a/libhermes.so', bytes: RELRO_EX4 },
  { path: 'base/lib/armeabi-v7a/libc++_shared.so', bytes: LIBCXX_ARMV7 },
  { path: 'base/lib/armeabi-v7a/libhermes.so', bytes: LIBCXX_ARMV7 },
]
const SPLITS_OK = [
  { apk: 'splits/base-arm64_v8a.apk', ok: true, output: 'Verification successful\n' },
  { apk: 'splits/base-armeabi_v7a.apk', ok: true, output: 'Verification successful\n' },
  { apk: 'splits/base-master.apk', ok: true, output: 'Verification successful\n' },
]

test('check16k passes 16 KB libraries on 64-bit ABIs, the 16 KB bundle config and aligned splits', () => {
  const r = check16k({
    abis: ['arm64-v8a', 'armeabi-v7a'],
    libs: LIBS,
    config: CONFIG_16K,
    zipalign: SPLITS_OK,
  })
  assert.equal(r.ok, true, r.lines.join('\n'))
  const text = r.lines.join('\n')
  assert.match(text, /ok +ABIs arm64-v8a, armeabi-v7a/)
  assert.match(text, /ok +16 KB ELF alignment: arm64-v8a, 2 libraries/)
  assert.match(
    text,
    /ok +armeabi-v7a: 2 libraries, not checked \(Play's 16 KB rule is for 64-bit devices\)/,
  )
  assert.match(text, /ok +zip alignment PAGE_ALIGNMENT_16K \(uncompressed native libraries\)/)
  assert.match(text, /ok +zipalign -c -P 16: 3 APKs bundletool built from the bundle/)
})

test('check16k fails, and names it, on each 16 KB problem', () => {
  const base = {
    abis: ['arm64-v8a', 'armeabi-v7a'],
    libs: LIBS,
    config: CONFIG_16K,
    zipalign: SPLITS_OK,
  }
  const bad = { path: 'base/lib/arm64-v8a/libold.so', bytes: LOAD_4K }
  for (const [change, line] of [
    [
      { libs: [...LIBS, bad] },
      /FAIL +16 KB ELF alignment: base\/lib\/arm64-v8a\/libold\.so: LOAD segment aligned to 0x1000/,
    ],
    [
      { libs: [...LIBS, { path: 'base/lib/arm64-v8a/librelro.so', bytes: RELRO_EX1 }] },
      /FAIL +16 KB ELF alignment: base\/lib\/arm64-v8a\/librelro\.so: GNU_RELRO ends at 0xe1000/,
    ],
    [
      { libs: [...LIBS, { path: 'base/lib/arm64-v8a/libjunk.so', bytes: Buffer.from('junk') }] },
      /FAIL +16 KB ELF alignment: base\/lib\/arm64-v8a\/libjunk\.so: not an ELF/,
    ],
    [
      { abis: ['arm64-v8a', 'armeabi-v7a', 'x86_64'] },
      /FAIL +ABIs arm64-v8a, armeabi-v7a, expected arm64-v8a, armeabi-v7a, x86_64/,
    ],
    [
      { abis: ['armeabi-v7a'], libs: LIBS.slice(2) },
      /FAIL +16 KB ELF alignment: no 64-bit libraries/,
    ],
    [{ config: CONFIG_4K }, /FAIL +zip alignment PAGE_ALIGNMENT_4K, expected PAGE_ALIGNMENT_16K/],
    [{ config: 'not json' }, /FAIL +zip alignment: .*bundle config/],
    [
      {
        zipalign: [
          ...SPLITS_OK,
          {
            apk: 'splits/base-x86_64.apk',
            ok: false,
            output: '    4096 lib/x86_64/libc++_shared.so (BAD - 4096)\nVerification FAILED\n',
          },
        ],
      },
      /FAIL +zipalign -c -P 16: splits\/base-x86_64\.apk: lib\/x86_64\/libc\+\+_shared\.so \(BAD - 4096\)/,
    ],
    [{ zipalign: [] }, /FAIL +zipalign -c -P 16: bundletool built no APKs/],
  ]) {
    const r = check16k({ ...base, ...change })
    assert.equal(r.ok, false, JSON.stringify(Object.keys(change)))
    assert.match(r.lines.join('\n'), line)
  }
  // compressed native libraries need no zip alignment (Google's AGP 8.5-and-lower fallback)
  const compressed = check16k({ ...base, config: CONFIG_NONE })
  assert.equal(compressed.ok, true, compressed.lines.join('\n'))
  assert.match(
    compressed.lines.join('\n'),
    /ok +native libraries compressed: no zip alignment needed/,
  )
})

const BUNDLE_OK = {
  certs: KEYTOOL_RELEASE,
  verify: JARSIGNER_OK,
  manifest: MANIFEST_020,
  appConfig: appConfigFor('play'),
  version: '0.2.0',
}

test('checkBundle: the release certificate, package, versions, targetSdk and distribution play', () => {
  const r = checkBundle({ ...BUNDLE_OK, minVersionCode: 8, minTargetSdk: PLAY_MIN_TARGET_SDK })
  assert.equal(r.ok, true, r.lines.join('\n'))
  const text = r.lines.join('\n')
  assert.match(text, new RegExp(`ok +certificate ${RELEASE_CERT_SHA256}`))
  assert.match(text, /ok +package in\.openalgo\.mobile/)
  assert.match(text, /ok +versionName 0\.2\.0/)
  assert.match(text, /ok +versionCode 212 > 8/)
  assert.match(text, /ok +targetSdk 36 \(Play needs 36 or more\)/)
  assert.match(text, /ok +distribution play/)
  // an exact versionCode (CI: the run's BUILD_NUMBER), and a debug-key build whose signer is shown
  const exact = checkBundle({ ...BUNDLE_OK, versionCode: 212, cert: null, certs: KEYTOOL_A })
  assert.equal(exact.ok, true, exact.lines.join('\n'))
  assert.match(exact.lines.join('\n'), /ok +versionCode 212\n/)
  assert.match(
    exact.lines.join('\n'),
    new RegExp(`ok +certificate ${colons(AAB_A)} \\(not compared: debug key\\)`),
  )
})

test('checkBundle fails, and names it, on each mismatch', () => {
  const base = { ...BUNDLE_OK, minVersionCode: 8, minTargetSdk: PLAY_MIN_TARGET_SDK }
  for (const [change, line] of [
    [{ certs: KEYTOOL_A }, /FAIL +certificate 8D:B7:35.*expected FB:E5:0D/],
    [{ certs: KEYTOOL_AB }, /FAIL +certificate\b.*2 signers/],
    [{ certs: KEYTOOL_UNSIGNED, verify: JARSIGNER_UNSIGNED }, /FAIL +certificate\b.*not verified/],
    [{ verify: JARSIGNER_ADDED }, /FAIL +certificate\b.*unsigned entries/],
    [{ certs: KEYTOOL_TAMPERED, verify: JARSIGNER_TAMPERED }, /FAIL +certificate\b.*digest error/],
    [
      { manifest: MANIFEST_020.replace(PACKAGE, 'in.openalgo.other') },
      /FAIL +package in\.openalgo\.other/,
    ],
    [{ version: '0.2.1' }, /FAIL +versionName 0\.2\.0, expected 0\.2\.1/],
    [{ minVersionCode: 212 }, /FAIL +versionCode 212, expected more than 212/],
    [{ minVersionCode: undefined, versionCode: 213 }, /FAIL +versionCode 212, expected 213/],
    [
      { manifest: MANIFEST_020.replace('targetSdkVersion="36"', 'targetSdkVersion="35"') },
      /FAIL +targetSdk 35, Play needs 36 or more/,
    ],
    [{ appConfig: appConfigFor('github') }, /FAIL +distribution github, expected play/],
    [{ appConfig: '' }, /FAIL +distribution: .*app config/],
    [{ manifest: 'nothing' }, /FAIL +manifest/],
  ]) {
    const r = checkBundle({ ...base, ...change })
    assert.equal(r.ok, false, JSON.stringify(change).slice(0, 80))
    assert.match(r.lines.join('\n'), line)
  }
})

/** An AAB as bundletool lays one out, with its app config and native libraries. */
function aabBytes({ appConfig = appConfigFor('play'), libs = LIBS } = {}) {
  const entries = {
    'BundleConfig.pb': 'config',
    'base/manifest/AndroidManifest.xml': 'proto manifest',
    'base/resources.pb': 'resources',
  }
  if (appConfig !== null) entries['base/assets/app.config'] = appConfig
  for (const l of libs) entries[l.path] = l.bytes
  return zip(entries)
}

/**
 * A JDK whose keytool, jarsigner and java (running bundletool) print the given outputs; java
 * logs its arguments to java.log, and build-apks writes a set of three split APKs.
 */
function fakeJdk({
  certs = KEYTOOL_RELEASE,
  verify = JARSIGNER_OK,
  verifyStatus = 0,
  manifest = MANIFEST_020,
  config = CONFIG_16K,
} = {}) {
  const home = fresh('fake-jdk')
  const bin = join(home, 'bin')
  mkdirSync(bin, { recursive: true })
  writeFileSync(join(bin, 'keytool.out'), certs)
  writeFileSync(join(bin, 'jarsigner.out'), verify)
  writeFileSync(join(bin, 'manifest.out'), manifest)
  writeFileSync(join(bin, 'config.out'), config)
  writeFileSync(
    join(bin, 'splits.apks'),
    zip({
      'toc.pb': 'toc',
      'splits/base-master.apk': 'master',
      'splits/base-arm64_v8a.apk': 'arm64',
      'splits/base-armeabi_v7a.apk': 'armv7',
    }),
  )
  const script = (name, body) => {
    writeFileSync(join(bin, name), `#!/bin/sh\nd="$(dirname "$0")"\n${body}\n`)
    chmodSync(join(bin, name), 0o755)
  }
  script('keytool', 'echo "$*" >> "$d/keytool.log"\ncat "$d/keytool.out"')
  script(
    'jarsigner',
    `echo "$*" >> "$d/jarsigner.log"\ncat "$d/jarsigner.out"\nexit ${verifyStatus}`,
  )
  script(
    'java',
    [
      'echo "$*" >> "$d/java.log"',
      'shift 2',
      'case "$1 $2" in',
      '  "dump manifest") cat "$d/manifest.out" ;;',
      '  "dump config") cat "$d/config.out" ;;',
      '  build-apks*) for a in "$@"; do case "$a" in --output=*) cp "$d/splits.apks" "$(echo "$a" | sed "s/^--output=//")" ;; esac; done ;;',
      '  *) echo "unexpected bundletool call: $*" >&2; exit 2 ;;',
      'esac',
    ].join('\n'),
  )
  return home
}

/** An Android SDK whose newest zipalign passes every APK but those named in `bad`. */
function fakeZipalignSdk(bad = []) {
  const sdk = fresh('fake-sdk-zipalign')
  const dir = join(sdk, 'build-tools', '37.0.0')
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    join(dir, 'zipalign'),
    `#!/bin/sh
for a in "$@"; do apk="$a"; done
case " ${bad.join(' ')} " in
  *" $(basename "$apk") "*) echo "    4096 lib/arm64-v8a/libc++_shared.so (BAD - 4096)"; echo "Verification FAILED"; exit 1 ;;
esac
echo "Verification successful"
`,
  )
  chmodSync(join(dir, 'zipalign'), 0o755)
  return sdk
}

function releaseCheckAab(cwd, jdk, args) {
  return spawnSync(process.execPath, [join(root, 'scripts', 'release-check.mjs'), ...args], {
    cwd,
    env: { ...process.env, JAVA_HOME: jdk, ANDROID_HOME: fresh('no-sdk') },
    encoding: 'utf8',
  })
}

test('release-check writes the AAB and its .sha256 to dist-release when every check passes', () => {
  const cwd = fresh('cli-aab-ok')
  const bytes = aabBytes()
  writeFileSync(join(cwd, 'app-release.aab'), bytes)
  writeFileSync(join(cwd, 'bundletool.jar'), 'jar')
  const hex = createHash('sha256').update(bytes).digest('hex')
  const jdk = fakeJdk()
  const r = releaseCheckAab(cwd, jdk, [
    'app-release.aab',
    '--version',
    '0.2.0',
    '--min-version-code',
    '8',
    '--bundletool',
    'bundletool.jar',
  ])
  assert.equal(r.status, 0, r.stdout + r.stderr)
  for (const line of [
    new RegExp(`ok +certificate ${RELEASE_CERT_SHA256}`),
    /ok +package in\.openalgo\.mobile/,
    /ok +versionName 0\.2\.0/,
    /ok +versionCode 212 > 8/,
    /ok +targetSdk 36/,
    /ok +distribution play/,
  ]) {
    assert.match(r.stdout, line)
  }
  assert.match(r.stdout, new RegExp(`SHA-256 ${hex}`))
  const aab = join(cwd, 'dist-release', 'openalgo-mobile-0.2.0.aab')
  assert.deepEqual(readFileSync(aab), bytes)
  assert.equal(readFileSync(`${aab}.sha256`, 'utf8'), `${hex}  openalgo-mobile-0.2.0.aab\n`)
  // bundletool ran from the jar given, on this bundle
  const log = readFileSync(join(jdk, 'bin', 'java.log'), 'utf8')
  assert.match(log, /^-jar bundletool\.jar dump manifest --bundle=app-release\.aab$/m)
  // keytool and jarsigner print English in any locale: their text is what the checks read
  assert.equal(
    readFileSync(join(jdk, 'bin', 'keytool.log'), 'utf8'),
    '-J-Duser.language=en -J-Duser.country=US -printcert -jarfile app-release.aab\n',
  )
  assert.equal(
    readFileSync(join(jdk, 'bin', 'jarsigner.log'), 'utf8'),
    '-J-Duser.language=en -J-Duser.country=US -verify app-release.aab\n',
  )
})

test('release-check exits 1 and writes nothing when the AAB fails a check', () => {
  for (const [jdk, appConfig, min, line] of [
    [{ certs: KEYTOOL_A }, 'play', '8', /FAIL +certificate/],
    [{ certs: KEYTOOL_AB }, 'play', '8', /FAIL +certificate\b.*2 signers/],
    [{ verify: JARSIGNER_ADDED }, 'play', '8', /FAIL +certificate\b.*unsigned entries/],
    [
      { verify: JARSIGNER_TAMPERED, verifyStatus: 1 },
      'play',
      '8',
      /FAIL +certificate\b.*digest error/,
    ],
    [{}, 'github', '8', /FAIL +distribution github, expected play/],
    [{}, null, '8', /FAIL +distribution/],
    [{}, 'play', '212', /FAIL +versionCode 212, expected more than 212/],
    [
      { manifest: MANIFEST_020.replace('0.2.0', '0.1.9') },
      'play',
      '8',
      /FAIL +versionName 0\.1\.9/,
    ],
  ]) {
    const cwd = fresh('cli-aab-fail')
    writeFileSync(
      join(cwd, 'app-release.aab'),
      aabBytes({ appConfig: appConfig === null ? null : appConfigFor(appConfig) }),
    )
    writeFileSync(join(cwd, 'bundletool.jar'), 'jar')
    const r = releaseCheckAab(cwd, fakeJdk(jdk), [
      'app-release.aab',
      '--version',
      '0.2.0',
      '--min-version-code',
      min,
      '--bundletool',
      'bundletool.jar',
    ])
    assert.equal(r.status, 1, r.stdout + r.stderr)
    assert.match(r.stdout, line)
    assert.equal(existsSync(join(cwd, 'dist-release')), false)
  }
})

test('release-check refuses an AAB without bundletool, and bundletool with an APK', () => {
  const cwd = fresh('cli-aab-args')
  writeFileSync(join(cwd, 'app-release.aab'), aabBytes())
  writeFileSync(join(cwd, 'app-release.apk'), 'bytes')
  writeFileSync(join(cwd, 'bundletool.jar'), 'jar')
  const v = ['--version', '0.2.0', '--min-version-code', '8']
  for (const [args, why] of [
    [['app-release.aab', ...v], /--bundletool/],
    [['app-release.aab', ...v, '--bundletool', 'missing.jar'], /missing\.jar: not found/],
    [['app-release.apk', ...v, '--bundletool', 'bundletool.jar'], /--bundletool is for an \.aab/],
  ]) {
    const r = releaseCheckAab(cwd, fakeJdk(), args)
    assert.equal(r.status, 2, `${args.join(' ')}: ${r.stdout}${r.stderr}`)
    assert.match(r.stderr, why)
    assert.match(r.stderr, /usage/)
  }
})

// --- CI: the android-build action builds, verifies and uploads the AAB (input aab) ---

const AAB_STEP = 'Verify and rename AAB'

/** Runs the AAB verify step as GitHub's `shell: bash` does, after a build that made `aab`. */
function runVerifyAab({
  keystore = 'true',
  expect = RELEASE_CERT_SHA256,
  abis = 'arm64-v8a,armeabi-v7a',
  jdk = {},
  aab = {},
  bad = [],
} = {}) {
  const ws = fresh('workspace-aab')
  writeFileSync(join(ws, 'package.json'), JSON.stringify({ version: '0.2.0' }))
  for (const f of ['check-aab.mjs', 'lib/release.mjs', 'lib/aab.mjs']) {
    cpSync(join(root, 'scripts', f), join(ws, 'scripts', f))
  }
  const out = join(ws, 'android', 'app', 'build', 'outputs', 'bundle', 'release')
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, 'app-release.aab'), aabBytes(aab))
  const temp = fresh('runner-temp')
  writeFileSync(join(temp, 'bundletool.jar'), 'jar')
  const summary = join(ws, 'summary.md')
  writeFileSync(summary, '')
  const java = fakeJdk(jdk)
  const { run } = actionStep(readFileSync(ACTION, 'utf8'), AAB_STEP)
  const r = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', run], {
    cwd: ws,
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      JAVA_HOME: java,
      ANDROID_HOME: fakeZipalignSdk(bad),
      RUNNER_TEMP: temp,
      KEYSTORE: keystore,
      EXPECT_CERT_SHA256: expect,
      ABIS: abis,
      GITHUB_STEP_SUMMARY: summary,
      BUILD_NUMBER: '212',
      GITHUB_SHA: 'abcdef0123456789',
    },
  })
  const name = (suffix) => join(ws, 'dist', `openalgo-0.2.0-b212-abcdef0-${suffix}.aab`)
  return {
    ...r,
    summary: readFileSync(summary, 'utf8'),
    dist: (suffix) => existsSync(name(suffix)),
    javaLog: () => readFileSync(join(java, 'bin', 'java.log'), 'utf8'),
  }
}

test('the AAB verify step passes a release bundle, renames it and writes its summary', () => {
  const r = runVerifyAab()
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.ok(r.dist('release'), 'the AAB is in dist/ with the APK naming')
  assert.match(r.summary, /### Android App Bundle \(release, Google Play\)/)
  for (const line of [
    new RegExp(`ok +certificate ${RELEASE_CERT_SHA256}`),
    /ok +package in\.openalgo\.mobile/,
    /ok +versionName 0\.2\.0/,
    /ok +versionCode 212\n/,
    /ok +targetSdk 36 \(Play needs 36 or more\)/,
    /ok +distribution play/,
    /ok +ABIs arm64-v8a, armeabi-v7a/,
    /ok +16 KB ELF alignment: arm64-v8a, 2 libraries/,
    /ok +zip alignment PAGE_ALIGNMENT_16K/,
    /ok +zipalign -c -P 16: 3 APKs/,
  ]) {
    assert.match(r.summary, line)
  }
  // bundletool read this bundle and built its split APKs from it
  const aab = 'android/app/build/outputs/bundle/release/app-release.aab'
  assert.match(r.javaLog(), new RegExp(`dump config --bundle=${aab}`))
  assert.match(r.javaLog(), new RegExp(`build-apks --bundle=${aab} --output=`))
})

test('the AAB verify step fails, writes its checks to the summary and renames nothing, on each problem', () => {
  for (const [opts, line] of [
    [{ jdk: { certs: KEYTOOL_A } }, /FAIL +certificate 8D:B7:35/],
    [{ jdk: { certs: KEYTOOL_AB } }, /FAIL +certificate\b.*2 signers/],
    [{ jdk: { verify: JARSIGNER_ADDED } }, /FAIL +certificate\b.*unsigned entries/],
    [{ aab: { appConfig: appConfigFor('github') } }, /FAIL +distribution github, expected play/],
    [
      { jdk: { manifest: MANIFEST_020.replace('versionCode="212"', 'versionCode="211"') } },
      /FAIL +versionCode 211, expected 212/,
    ],
    [
      { jdk: { manifest: MANIFEST_020.replace('targetSdkVersion="36"', 'targetSdkVersion="35"') } },
      /FAIL +targetSdk 35/,
    ],
    [{ abis: 'arm64-v8a,armeabi-v7a,x86_64' }, /FAIL +ABIs arm64-v8a, armeabi-v7a, expected/],
    [
      { aab: { libs: [...LIBS, { path: 'base/lib/arm64-v8a/libold.so', bytes: LOAD_4K }] } },
      /FAIL +16 KB ELF alignment: base\/lib\/arm64-v8a\/libold\.so/,
    ],
    [{ jdk: { config: CONFIG_4K } }, /FAIL +zip alignment PAGE_ALIGNMENT_4K/],
    [
      { bad: ['base-arm64_v8a.apk'] },
      /FAIL +zipalign -c -P 16: splits\/base-arm64_v8a\.apk: lib\/arm64-v8a\/libc\+\+_shared\.so \(BAD - 4096\)/,
    ],
  ]) {
    const r = runVerifyAab(opts)
    assert.notEqual(r.status, 0, `${line}: ${r.stdout}${r.stderr}`)
    assert.match(r.stdout + r.stderr, line)
    assert.match(r.stdout + r.stderr, /::error::The AAB failed its checks/)
    assert.match(r.summary, line)
    assert.equal(r.dist('release'), false, 'no AAB is renamed into dist/')
  }
})

test('the AAB verify step needs expect-cert-sha256 with the keystore, and compares none without it', () => {
  const none = runVerifyAab({ expect: '' })
  assert.notEqual(none.status, 0)
  assert.match(none.stdout + none.stderr, /expect-cert-sha256 is not set/)
  // a fork's pull request: the debug key, its signer shown and not compared
  const debug = runVerifyAab({ keystore: 'false', expect: '', jdk: { certs: KEYTOOL_A } })
  assert.equal(debug.status, 0, debug.stdout + debug.stderr)
  assert.ok(debug.dist('debugkey'))
  assert.match(debug.summary, /### Android App Bundle \(debugkey, Google Play\)/)
  assert.match(debug.summary, /signed with the debug key: Play would refuse it/)
  assert.match(
    debug.summary,
    new RegExp(`certificate ${colons(AAB_A)} \\(not compared: debug key\\)`),
  )
})

test('check-aab refuses missing or malformed arguments', () => {
  const cwd = fresh('check-aab-args')
  writeFileSync(join(cwd, 'app.aab'), aabBytes())
  writeFileSync(join(cwd, 'bt.jar'), 'jar')
  const ok = [
    '--bundletool',
    'bt.jar',
    '--version',
    '0.2.0',
    '--version-code',
    '212',
    '--abis',
    'arm64-v8a',
  ]
  for (const args of [
    [],
    ['app.aab', ...ok],
    ['app.aab', ...ok, '--expect-cert', RELEASE_CERT_SHA256, '--debug-key'],
    ['app.aab', ...ok.slice(2), '--debug-key'],
    ['app.aab', ...ok.map((a) => (a === '212' ? '21x' : a)), '--debug-key'],
    ['app.aab', ...ok, '--expect-cert', 'fb:e5'],
    ['missing.aab', ...ok, '--debug-key'],
  ]) {
    const r = spawnSync(process.execPath, [join(root, 'scripts', 'check-aab.mjs'), ...args], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, JAVA_HOME: fakeJdk(), ANDROID_HOME: fakeZipalignSdk() },
    })
    assert.equal(r.status, 2, `${args.join(' ')}: ${r.stdout}${r.stderr}`)
    assert.match(r.stderr, /usage/)
  }
})

/** The `run: |` script of a step, by name, dedented (`actionStep` reads the verify steps). */
const stepRun = (name) => actionStep(readFileSync(ACTION, 'utf8'), name)

test('the action takes aab (default "false") and builds the Play AAB in the keystore step, after the APK', () => {
  const yaml = readFileSync(ACTION, 'utf8')
  const inputs = yaml.slice(yaml.indexOf('\ninputs:\n'), yaml.indexOf('\nruns:\n'))
  assert.match(
    inputs,
    /\n {2}aab:\n {4}description: .+\n {4}required: false\n {4}default: "false"(\n|$)/,
  )
  const build = stepRun('Build release APK and AAB')
  assert.match(build.text, /\n {8}AAB: \$\{\{ inputs\.aab \}\}\n/)
  const run = build.run
  // the keystore lives in this step only, deleted however it ends, never in GITHUB_ENV
  assert.match(run, /trap 'rm -f "\$RUNNER_TEMP\/release\.jks"' EXIT/)
  assert.doesNotMatch(yaml, /\$\{?GITHUB_ENV/)
  const apk = run.indexOf(
    'OPENALGO_DISTRIBUTION=github ./gradlew assembleRelease -PreactNativeArchitectures="$ABIS" --no-daemon',
  )
  const aab = run.indexOf(
    'OPENALGO_DISTRIBUTION=play ./gradlew bundleRelease -PreactNativeArchitectures="$ABIS" --no-daemon --no-configuration-cache',
  )
  assert.ok(apk > run.indexOf('trap '), 'the APK builds after the keystore is decoded')
  assert.ok(aab > apk, 'the AAB builds after the APK, in a second Gradle run')
  assert.match(run.slice(apk), /if \[ "\$AAB" = "true" \]; then\n/)
})

test('bundletool is pinned by version and SHA-256, and the AAB is uploaded as android-aab', () => {
  const download = stepRun('Download bundletool')
  assert.match(download.text, /\n {6}if: inputs\.aab == 'true'\n/)
  assert.match(download.text, /\n {8}BUNDLETOOL_VERSION: 1\.18\.3\n/)
  assert.match(
    download.text,
    /\n {8}BUNDLETOOL_SHA256: a099cfa1543f55593bc2ed16a70a7c67fe54b1747bb7301f37fdfd6d91028e29\n/,
  )
  assert.match(download.run, /sha256sum -c -/)
  assert.match(download.run, /"\$RUNNER_TEMP\/bundletool\.jar"/)
  const verify = stepRun(AAB_STEP)
  assert.match(verify.text, /\n {6}if: inputs\.aab == 'true'\n/)
  for (const env of [
    /\n {8}KEYSTORE: \$\{\{ inputs\.has-keystore \}\}\n/,
    /\n {8}EXPECT_CERT_SHA256: \$\{\{ inputs\.expect-cert-sha256 \}\}\n/,
    /\n {8}ABIS: \$\{\{ inputs\.abis \}\}\n/,
  ]) {
    assert.match(verify.text, env)
  }
  const yaml = readFileSync(ACTION, 'utf8')
  const upload = yaml.slice(yaml.indexOf('    - name: Upload AAB\n'))
  assert.match(upload, /\n {6}if: inputs\.aab == 'true'\n/)
  assert.match(
    upload,
    /\n {8}name: android-aab\n {8}path: dist\/\*\.aab\n {8}if-no-files-found: error\n/,
  )
  // the APK upload takes the APK only
  assert.match(yaml, /\n {8}name: \$\{\{ inputs\.artifact \}\}\n {8}path: dist\/\*\.apk\n/)
})

test("CI's android job builds the AAB; the e2e builds do not", () => {
  const ci = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8')
  assert.match(job(ci, 'android'), /\n {10}aab: "true"\n/)
  assert.doesNotMatch(job(ci, 'e2e-android'), /\baab:/)
})
