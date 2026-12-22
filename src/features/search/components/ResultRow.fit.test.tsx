// A search row keeps its exchange and the whole contract in view on a 360 dp phone at the OS font
// scale 1.0 and 1.3, in the watchlist's search and in add mode, where an open button sits beside
// the toggle (review 2026-12-21: the v3 title and the line under it were one line each in the
// wider mono face, so a contract's expiry was cut even at 1.0, and with a long company name at 1.3
// the NSE and BSE rows of a share read the same, so a user could add the wrong listing). Only the
// company name may be cut: the title and every other word wrap rather than cut.
// RNTL lays nothing out, so a text's width is reckoned from its glyphs' advances: every glyph of
// the mono face is 0.602 em (Menlo regular and bold, measured with CoreText 2026-12-21; Android's
// monospace, Droid Sans Mono, is 0.600 em by its metrics). The Quote only tag is sans at 500, 5.24
// em in SF (CoreText); it is bounded here by the mono advance, which is wider.
import { render, screen } from '@testing-library/react-native'
import { Dimensions, StyleSheet } from 'react-native'
import type { Instrument } from '~/core/http/schemas'
import { displayOf } from '../rank'
import { ResultRow } from './ResultRow'

const MONO_EM = 0.602
const WIDTH = 360

const share = (exchange: string, symbol: string, name: string) =>
  ({ symbol, exchange, name, instrumenttype: 'EQ' }) as unknown as Instrument
const option = (symbol: string, exchange: string, name: string, expiry: string, strike: number) =>
  ({ symbol, exchange, name, expiry, strike, instrumenttype: 'OPTIDX' }) as unknown as Instrument

const LONG_NAME = 'Housing Development Finance Corporation Limited'
const CASES: [string, Instrument][] = [
  // the review's share: its NSE and BSE rows must tell themselves apart
  ['an NSE share with a long name', share('NSE', 'HDFC', LONG_NAME)],
  ['the same share on BSE', share('BSE', 'HDFC', LONG_NAME)],
  // the review's contract, a SENSEX weekly and the longest an NSE stock option's runs to
  [
    'BANKNIFTY30DEC2658000PE',
    option('BANKNIFTY30DEC2658000PE', 'NFO', 'BANKNIFTY', '30-DEC-26', 58000),
  ],
  ['SENSEX30DEC2685000CE', option('SENSEX30DEC2685000CE', 'BFO', 'SENSEX', '30-DEC-26', 85000)],
  [
    'ULTRACEMCO30DEC2612000CE',
    option('ULTRACEMCO30DEC2612000CE', 'NFO', 'ULTRACEMCO', '30-DEC-26', 12000),
  ],
  // an index, whose Quote only tag takes space from the row, with a long name
  [
    'an index with a long name',
    share('NSE_INDEX', 'NIFTYMIDSML400', 'NIFTY MIDSMALLCAP 400 MOMENTUM QUALITY 100'),
  ],
]

type Style = {
  fontSize?: number
  lineHeight?: number
  width?: number
  gap?: number
  paddingLeft?: number
  paddingRight?: number
  paddingHorizontal?: number
  paddingVertical?: number
  borderWidth?: number
  flexShrink?: number
  flexDirection?: string
  minHeight?: number
}
type Node = {
  type: string
  props: Record<string, unknown>
  parent: Node | null
  children: (Node | string)[]
}
const styleOf = (n: Node) => (StyleSheet.flatten(n.props.style as never) ?? {}) as Style
const kids = (n: Node) => n.children.filter((c): c is Node => typeof c !== 'string')
const textOf = (n: Node | string): string =>
  typeof n === 'string' ? n : n.children.map(textOf).join('')
/** The host texts under a node, outermost only, in order. */
const textsUnder = (n: Node): Node[] =>
  kids(n).flatMap((c) => (c.type === 'Text' ? [c] : textsUnder(c)))
/** A mono text's width in dp on one line. */
const monoWidth = (s: string, size: number) => s.length * MONO_EM * size
/** The lines a mono text takes in `width`, broken at spaces, a word longer than a line by glyph. */
const linesOf = (s: string, size: number, width: number) => {
  const perLine = Math.floor(width / (MONO_EM * size))
  let lines = 1
  let used = 0
  for (const word of s.split(' ')) {
    let w = word.length
    if (used > 0 && used + 1 + w <= perLine) {
      used += 1 + w
      continue
    }
    if (used > 0) lines += 1
    while (w > perLine) {
      w -= perLine
      lines += 1
    }
    used = w
  }
  return lines
}

describe.each([1, 1.3])('a search row at 360 dp and font scale %s', (scale) => {
  beforeEach(() => {
    jest.spyOn(Dimensions, 'get').mockImplementation(() => ({
      width: WIDTH,
      height: 740,
      scale: 3,
      fontScale: scale,
    }))
  })
  afterEach(() => jest.restoreAllMocks())

  describe.each([
    ['in the watchlist search', false],
    ['in add mode', true],
  ])('%s', (_, addMode) => {
    test.each(CASES)('%s: the exchange and the whole contract read in full', async (_, row) => {
      await render(
        <ResultRow
          row={row}
          inList={false}
          full={false}
          listName="Main"
          onPress={jest.fn()}
          onToggle={jest.fn()}
          onOpen={addMode ? jest.fn() : undefined}
        />,
      )
      const id = `${row.exchange}-${row.symbol}`
      const shown = displayOf(row)
      const rowNode = screen.getByTestId(`search-row-${id}`) as unknown as Node
      const rs = styleOf(rowNode)
      // the board's height rule stands
      expect(rs.minHeight).toBe(60)

      // the right block: the Quote only tag, the open button in add mode, the toggle
      const right = (screen.getByTestId(`search-toggle-${id}`) as unknown as Node).parent as Node
      const parts = kids(right)
      const rightWidth =
        parts.reduce((sum, p) => {
          const st = styleOf(p)
          if (st.width !== undefined) return sum + st.width
          // the tag: its label, its padding and its edge
          const label = textsUnder(p)[0] as Node
          const size = (styleOf(label).fontSize as number) * scale
          return (
            sum +
            monoWidth(textOf(label), size) +
            2 * (st.paddingHorizontal ?? 0) +
            2 * (st.borderWidth ?? 0)
          )
        }, 0) +
        (parts.length - 1) * (styleOf(right).gap ?? 0)
      // the title and the line under it share what is left of the row
      const main =
        WIDTH - (rs.paddingLeft ?? 0) - (rs.paddingRight ?? 0) - (rs.gap ?? 0) - rightWidth
      expect(main).toBeGreaterThan(0)

      const mainTexts = textsUnder(kids(rowNode)[0] as Node)
      // every word is there, in order: the title, then the line under it
      expect(mainTexts.map(textOf).join('')).toBe(shown.title + shown.subtitle)

      // the company name, when the line under the title leads with it (a contract shows none)
      const trimmed = row.name?.trim() ?? ''
      const name = shown.subtitle.startsWith(`${trimmed} · `) ? trimmed : ''
      // it is a text of its own, apart from the exchange
      expect(mainTexts.some((t) => textOf(t) === name)).toBe(name !== '')
      let oneLine = true
      for (const t of mainTexts) {
        const s = textOf(t)
        const st = styleOf(t)
        const size = (st.fontSize as number) * scale
        const cap = t.props.numberOfLines as number | undefined
        if (s === name) {
          // the company name is the one text that may be cut, and it gives way first
          expect(st.flexShrink).toBe(1)
          continue
        }
        // everything else is never cut: as many lines as it takes
        expect([s, cap === undefined || cap >= linesOf(s, size, main)]).toEqual([s, true])
        if (linesOf(s, size, main) > 1) oneLine = false
        const line = t.parent as Node
        if (styleOf(line).flexDirection === 'row') {
          // beside the name, it keeps its width and fits the column on one line
          expect([s, st.flexShrink ?? 0]).toEqual([s, 0])
          expect([s, monoWidth(s, size) <= main]).toEqual([s, true])
        }
      }
      // the exchange is drawn apart from the name, so the NSE and BSE rows never read the same
      const exchange = mainTexts.find((t) => textOf(t).includes(row.exchange))
      expect(exchange).toBeDefined()
      if (name !== '') expect(textOf(exchange as Node).includes(name)).toBe(false)

      // a row whose texts each take one line stays the board's 60 high, its padding included
      if (oneLine) {
        const column = kids(rowNode)[0] as Node
        const lines = kids(column).map((n) => {
          const t = n.type === 'Text' ? n : (textsUnder(n)[0] as Node)
          return (styleOf(t).lineHeight ?? 0) * scale
        })
        const content =
          lines.reduce((a, b) => a + b, 0) + (lines.length - 1) * (styleOf(column).gap ?? 0)
        expect(content + 2 * (rs.paddingVertical ?? 0)).toBeLessThanOrEqual(60)
      }
    })
  })
})
