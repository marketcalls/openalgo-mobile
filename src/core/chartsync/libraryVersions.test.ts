// The two library numbers native checks a setup against before it resets anything (chart sync
// design 9), pinned to the openalgo-charts the chart page bundles: a library bump that moves
// either fails here until the constants move with it.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { CHART_STATE_VERSION, LIBRARY_MAJOR } from './libraryVersions'

const LIBRARY = path.join(__dirname, '../../../node_modules/openalgo-charts')

test("LIBRARY_MAJOR is the installed openalgo-charts' major version", () => {
  const pkg = JSON.parse(readFileSync(path.join(LIBRARY, 'package.json'), 'utf8')) as {
    version: string
  }
  expect(LIBRARY_MAJOR).toBe(Number(pkg.version.split('.')[0]))
})

test("CHART_STATE_VERSION is the installed library's own (restoreState refuses a newer one)", () => {
  const types = readFileSync(path.join(LIBRARY, 'dist/index.d.ts'), 'utf8')
  const m = /declare const CHART_STATE_VERSION = (\d+);/.exec(types)
  expect(m).not.toBeNull()
  expect(CHART_STATE_VERSION).toBe(Number(m?.[1]))
})
