import fs from 'node:fs'
import path from 'node:path'
import Constants from 'expo-constants'
import { distribution, hasUpdateCheck, readDistribution } from './distribution'

const root = path.resolve(__dirname, '../../..')

/** Runs `fn` with this app config's `extra` (a build embeds app.config.ts; jest has none). */
function withExtra<T>(extra: unknown, fn: () => T): T {
  const config = Constants.expoConfig as unknown as Record<string, unknown>
  const had = 'extra' in config
  const saved = config.extra
  config.extra = extra
  try {
    return fn()
  } finally {
    if (had) config.extra = saved
    else delete config.extra
  }
}

test('readDistribution: "play" is the Play build, anything else the GitHub build', () => {
  expect(readDistribution({ distribution: 'play' })).toBe('play')
  expect(readDistribution({ distribution: 'github', minServerVersion: '2.0.3.0' })).toBe('github')
  // a config from before the flag (0.3.0 and earlier) is the GitHub APK
  for (const extra of [undefined, null, {}, { minServerVersion: '2.0.3.0' }, 'play', 7]) {
    expect(readDistribution(extra)).toBe('github')
  }
  for (const value of ['PLAY', ' play', 'store', true, 1]) {
    expect(readDistribution({ distribution: value })).toBe('github')
  }
})

test.each([
  [{ minServerVersion: '2.0.3.0', distribution: 'github' }, 'github', true],
  [{ minServerVersion: '2.0.3.0', distribution: 'play' }, 'play', false],
  [undefined, 'github', true],
] as const)('the embedded extra %p: %p, update check %p', (extra, want, check) => {
  withExtra(extra, () => {
    expect(distribution()).toBe(want)
    expect(hasUpdateCheck()).toBe(check)
  })
})

// The audit behind the Play build (owner 2026-12-03): GitHub's release API and the releases page
// are named in one file, whose check only the GitHub build calls (features/account/update.tsx),
// and no user-facing text tells anyone to download or install an APK.
describe('src: GitHub releases and APK wording', () => {
  const files = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const at = path.join(dir, e.name)
      if (e.isDirectory()) return files(at)
      return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [at] : []
    })
  const sources = files(path.join(root, 'src')).map((f) => ({
    file: path.relative(root, f),
    // code only: a line comment, a block comment's line or a JSX comment is not shown to anyone
    code: fs
      .readFileSync(f, 'utf8')
      .split('\n')
      .filter((l) => !/^\s*(\/\/|\/?\*|\{\/\*)/.test(l))
      .join('\n'),
  }))

  test('api.github.com and the releases page appear in core/update/check.ts only', () => {
    const hits = sources.filter((s) => /api\.github\.com|openalgo-mobile\/releases/.test(s.code))
    expect(hits.map((s) => s.file)).toEqual(['src/core/update/check.ts'])
  })

  test('the update check is started from features/account/update.tsx only, behind the gate', () => {
    const callers = sources.filter((s) => /\bcheckForUpdate\(/.test(s.code))
    expect(callers.map((s) => s.file).sort()).toEqual([
      'src/core/update/check.ts',
      'src/features/account/update.tsx',
    ])
    const update = sources.find((s) => s.file === 'src/features/account/update.tsx')
    expect(update?.code).toMatch(/hasUpdateCheck\(\)/)
  })

  test('no text mentions an APK, sideloading or unknown sources', () => {
    const hits = sources.filter((s) => /\bapks?\b|sideload|unknown sources/i.test(s.code))
    expect(hits.map((s) => s.file)).toEqual([])
  })

  test('the text "GitHub" is on the update setting only, which the Play build leaves out', () => {
    // (the lower-case "github" is the distribution's value and the API's host and media type)
    const hits = sources.filter((s) => /GitHub/.test(s.code))
    expect(hits.map((s) => s.file)).toEqual(['src/features/account/screens/AccountScreen.tsx'])
    const account = sources.find((s) => s.file === 'src/features/account/screens/AccountScreen.tsx')
    expect(account?.code.match(/.*GitHub.*/g)).toEqual([
      "    'Once a day the app asks GitHub for the latest release. Nothing about you or your server is sent.',",
    ])
  })
})
