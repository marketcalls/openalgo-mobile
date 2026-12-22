import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * On Android, a TextInput with `selectTextOnFocus` that is empty when it takes focus loses the
 * first character typed into it: the keypad's 1, 2, 0, 0 came out as 200 in the GTT trigger price,
 * and a fast typist kept only the last digit. RNTL does not run Android's EditText, so no screen
 * test can see it; this keeps the prop out of the app.
 */
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name)
    if (e.isDirectory()) return sources(p)
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [p] : []
  })
}

test('no text field selects its text on focus (Android drops the first digit typed into an empty one)', () => {
  const root = join(__dirname, '..', 'src')
  const found = sources(root)
    .filter((p) => /\bselectTextOnFocus\b/.test(readFileSync(p, 'utf8')))
    .map((p) => p.slice(root.length + 1))
  expect(found).toEqual([])
})
