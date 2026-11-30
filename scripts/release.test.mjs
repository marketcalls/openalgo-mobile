// The release helpers (scripts/lib/release.mjs), the release-check CLI and the android-build
// action's certificate check. The apksigner and aapt2 outputs are captured from build-tools
// 36.1.0 and 37.0.0 on the v0.1.0 release APK and on copies of it re-signed with two throwaway
// test certificates (CN=Test a, CN=Test b): 36 names a signer "Signer #1", 37 names it by its
// scheme ("V2 Signer:", "V3.0 Signer:", "V2 Signer #2:").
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
import {
  badging,
  checkRelease,
  newestBuildTools,
  normalizeSha,
  PACKAGE,
  RELEASE_CERT_SHA256,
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

/** Runs the step as GitHub's `shell: bash` does, in a workspace holding a built APK. */
function runVerify({ keystore, expect, certs }) {
  const ws = fresh('workspace')
  writeFileSync(join(ws, 'package.json'), JSON.stringify({ version: '0.2.0' }))
  cpSync(join(root, 'scripts', 'lib', 'release.mjs'), join(ws, 'scripts', 'lib', 'release.mjs'))
  const out = join(ws, 'android', 'app', 'build', 'outputs', 'apk', 'release')
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, 'app-release.apk'), 'apk bytes')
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
