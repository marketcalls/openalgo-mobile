// Reads an Android App Bundle with the tools that understand one, for scripts/release-check.mjs
// and scripts/check-aab.mjs: the JDK's keytool and jarsigner (an AAB is signed as a jar),
// bundletool (its manifest, its config, and the split APKs Play would serve), unzip, and the
// newest build-tools' zipalign. scripts/lib/release.mjs checks what they print.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { APP_CONFIG_ENTRY } from './release.mjs'

/** A JDK tool: $JAVA_HOME/bin/<name> when JAVA_HOME is set, else <name> from the PATH. */
export function jdkTool(name, env = process.env) {
  return env.JAVA_HOME ? join(env.JAVA_HOME, 'bin', name) : name
}

/** Runs a tool to the end: its exit status and both streams. Throws only when it cannot start. */
function run(file, args, encoding = 'utf8') {
  const r = spawnSync(file, args, { encoding, maxBuffer: 1 << 30 })
  if (r.error) throw new Error(`${file}: ${r.error.message}`)
  return r
}

/** bundletool's stdout; a failed bundletool command throws with what it said. */
function bundletool(jar, args) {
  const r = run(jdkTool('java'), ['-jar', jar, ...args])
  if (r.status !== 0) {
    throw new Error(`bundletool ${args[0]} ${args[1] ?? ''} exited ${r.status}: ${r.stderr.trim()}`)
  }
  return r.stdout
}

/**
 * JVM options that make keytool and jarsigner print English whatever the machine's locale:
 * scripts/lib/release.mjs reads their English text ("Signer #1:", "jar verified.").
 */
export const JDK_ENGLISH = ['-J-Duser.language=en', '-J-Duser.country=US']

/**
 * What the release checks read from an AAB: keytool's and jarsigner's output (`certs`, `verify`),
 * bundletool's manifest and config, and the embedded app config ('' when it is missing).
 */
export function readBundle(aab, jar) {
  const both = (r) => `${r.stdout}${r.stderr}`
  const appConfig = run('unzip', ['-p', aab, APP_CONFIG_ENTRY.aab])
  return {
    certs: both(run(jdkTool('keytool'), [...JDK_ENGLISH, '-printcert', '-jarfile', aab])),
    verify: both(run(jdkTool('jarsigner'), [...JDK_ENGLISH, '-verify', aab])),
    manifest: bundletool(jar, ['dump', 'manifest', `--bundle=${aab}`]),
    config: bundletool(jar, ['dump', 'config', `--bundle=${aab}`]),
    appConfig: appConfig.status === 0 ? appConfig.stdout : '',
  }
}

/** Every native library in the bundle's modules: { path, bytes }, path as in the zip. */
export function bundleLibraries(aab) {
  const list = run('unzip', ['-Z1', aab])
  if (list.status !== 0) throw new Error(`unzip -Z1 ${aab} exited ${list.status}: ${list.stderr}`)
  return list.stdout
    .split('\n')
    .filter((name) => /^[^/]+\/lib\/[^/]+\/[^/]+\.so$/.test(name))
    .map((path) => {
      const r = run('unzip', ['-p', aab, path], 'buffer')
      if (r.status !== 0) throw new Error(`unzip -p ${path} exited ${r.status}`)
      return { path, bytes: r.stdout }
    })
}

/**
 * The split APKs bundletool builds from the bundle (as Play would, unsigned here), each checked
 * with `zipalign -c -P 16 -v 4`, the command Google's page-sizes guide gives: { apk, ok, output }.
 */
export function zipalignSplits(aab, jar, buildTools) {
  const dir = mkdtempSync(join(tmpdir(), 'aab-splits-'))
  try {
    const apks = join(dir, 'app.apks')
    bundletool(jar, ['build-apks', `--bundle=${aab}`, `--output=${apks}`])
    const out = join(dir, 'apks')
    const unzip = run('unzip', ['-q', apks, '-d', out])
    if (unzip.status !== 0) throw new Error(`unzip ${apks} exited ${unzip.status}: ${unzip.stderr}`)
    const files = (d) =>
      readdirSync(d, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? files(join(d, e.name)) : e.name.endsWith('.apk') ? [join(d, e.name)] : [],
      )
    return files(out)
      .sort()
      .map((apk) => {
        const z = run(join(buildTools, 'zipalign'), ['-c', '-P', '16', '-v', '4', apk])
        const output = `${z.stdout}${z.stderr}`
        return {
          apk: relative(out, apk),
          ok: z.status === 0 && /^Verification successful$/m.test(output),
          output,
        }
      })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
