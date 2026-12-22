import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Every number field puts its cursor after its last character when it takes focus
 * (src/ui/cursorAtEnd.ts). The fields are right-aligned or centred and none selects its text on
 * focus (test/no-select-on-focus.test.ts), so on Android a tap left of the figure put the cursor
 * at the start and the digits typed went in front of the old figure: 100 typed over a ticket's
 * 1475.00 read 1001475.00, and e2e's modify to 101 read 1011001475.00. RNTL does not run
 * Android's EditText, so no screen test can see it; this keeps every number field on the helper.
 *
 * A number field is a TextInput with a number keyboard, or one that takes its props from a
 * wrapper (`{...rest}`, `{...p}`): the ticket, modify and GTT forms' V3Input.
 */
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name)
    if (e.isDirectory()) return sources(p)
    return /\.tsx$/.test(e.name) && !/\.test\.tsx$/.test(e.name) ? [p] : []
  })
}

const NUMBER_KEYBOARD = /keyboardType="(number-pad|decimal-pad|numeric|numbers-and-punctuation)"/
const SPREAD = /\{\.\.\.(rest|p|props)\}/
const ON_HELPER = /putCursorAtEnd|[cC]ursor\.onFocus/

/** Each `<TextInput ... />` element's own text, from its tag to the `/>` that closes it. */
function textInputs(source: string): string[] {
  const out: string[] = []
  for (const m of source.matchAll(/<TextInput\s/g)) {
    const end = source.indexOf('/>', m.index)
    out.push(source.slice(m.index, end === -1 ? undefined : end))
  }
  return out
}

test('every number field puts its cursor after its text when it takes focus', () => {
  const root = join(__dirname, '..', 'src')
  const numberFields: string[] = []
  const missing: string[] = []
  for (const p of sources(root)) {
    textInputs(readFileSync(p, 'utf8')).forEach((el, i) => {
      if (!NUMBER_KEYBOARD.test(el) && !SPREAD.test(el)) return
      const name = `${p.slice(root.length + 1)} #${i + 1}`
      numberFields.push(name)
      if (!ON_HELPER.test(el)) missing.push(name)
    })
  }
  // the ten fields that lost selectTextOnFocus in 0.6.0; a new number field shows up here and
  // must use the helper too
  expect(numberFields.length).toBeGreaterThanOrEqual(10)
  expect(missing).toEqual([])
})
