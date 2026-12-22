// The add interval sheet's unit words each on one line, each unit a 44 dp target, on a 320, 360
// and 412 dp phone at the OS font scale 1.0 and 1.3, with seconds and without (review 2026-12-22:
// six units in one row left each word 44 dp at 360 dp, so at 1.3 Month and Week broke mid-word;
// at 320 dp Month broke even at 1.0).
// RNTL lays nothing out, so a unit's width is reckoned from the styles, down from the window, and
// a word's from its glyphs' advances, measured 2026-12-22 with CoreText on macOS 26 (the system
// font, SF, as NSFont.systemFont(ofSize: 14, weight:), read with CTLineGetTypographicBounds) and
// from Roboto's and Noto Sans's TTFs, the whole word in ems at 14 pt:
//
//            SF 500  SF 600  SF 700  SF 800   Roboto 400  700   Noto Sans 400  700
//   Sec      1.771   1.796   1.831   1.882        1.646  1.677          1.593  1.664
//   Min      1.715   1.746   1.789   1.851        1.667  1.701          1.783  1.892
//   Hour     2.316   2.361   2.422   2.512        2.173  2.196          2.377  2.487
//   Day      1.811   1.841   1.882   1.942        1.673  1.688          1.801  1.902
//   Week     2.616   2.656   2.711   2.790        2.454  2.490          2.572  2.761
//   Month    3.019   3.072   3.144   3.250        2.873  2.899          3.109  3.302
//
// A unit's word is 500 and the chosen one's 600, and iOS's Bold Text draws both heavier, so SF is
// taken at its heaviest here; SF tracks tighter as it grows (Month at 600 is 2.992 em at 18.2 pt),
// so 14 pt is its widest at any scale from 1.0. Each word is bounded by the widest of the row.
import { render, screen, within } from '@testing-library/react-native'
import { Dimensions, StyleSheet } from 'react-native'
import { AddIntervalSheet } from './AddIntervalSheet'

const WORD_EMS: Readonly<Record<string, number>> = {
  Sec: 1.882,
  Min: 1.892,
  Hour: 2.512,
  Day: 1.942,
  Week: 2.79,
  Month: 3.302,
}

const UNITS = [
  ['seconds', 'Sec'],
  ['minutes', 'Min'],
  ['hours', 'Hour'],
  ['days', 'Day'],
  ['weeks', 'Week'],
  ['months', 'Month'],
] as const

type Style = {
  position?: string
  left?: number
  right?: number
  width?: number
  flex?: number
  flexDirection?: string
  alignItems?: string
  alignSelf?: string
  gap?: number
  columnGap?: number
  padding?: number
  paddingHorizontal?: number
  paddingLeft?: number
  paddingRight?: number
  paddingVertical?: number
  margin?: number
  marginHorizontal?: number
  marginLeft?: number
  marginRight?: number
  borderWidth?: number
  minHeight?: number
  fontSize?: number
  lineHeight?: number
}
type Node = {
  type: unknown
  props: Record<string, unknown>
  parent: Node | null
  children: (Node | string)[]
}

const styleOf = (n: Node) => (StyleSheet.flatten(n.props.style as never) ?? {}) as Style
const kids = (n: Node) => n.children.filter((c): c is Node => typeof c !== 'string')
const insetOf = (s: Style) =>
  (s.paddingLeft ?? s.paddingHorizontal ?? s.padding ?? 0) +
  (s.paddingRight ?? s.paddingHorizontal ?? s.padding ?? 0)
const marginOf = (s: Style) =>
  (s.marginLeft ?? s.marginHorizontal ?? s.margin ?? 0) +
  (s.marginRight ?? s.marginHorizontal ?? s.margin ?? 0)

/**
 * The width `n` is laid out at in a `window` dp window, reckoned down from the window: a row
 * shares its room among children that each take a flex and no width, by their flex; a column
 * stretches its children; an absolute child spans its parent less its left and right. Anything
 * else is not reckoned.
 */
function widthOf(n: Node, window: number): number {
  const s = styleOf(n)
  if (typeof s.width === 'number') return s.width
  const p = n.parent
  if (p === null) return window
  const ps = styleOf(p)
  const outer = widthOf(p, window) - 2 * (ps.borderWidth ?? 0)
  if (s.position === 'absolute') {
    if (typeof s.left !== 'number' || typeof s.right !== 'number') {
      throw new Error('an absolute node without its left and right')
    }
    return outer - s.left - s.right
  }
  const inner = outer - insetOf(ps)
  if (ps.flexDirection === 'row') {
    const sibs = kids(p).filter((c) => styleOf(c).position !== 'absolute')
    let flexes = 0
    for (const c of sibs) {
      const cs = styleOf(c)
      if (!((cs.flex ?? 0) > 0) || cs.width !== undefined || marginOf(cs) !== 0) {
        throw new Error('a row whose children do not share it by their flex')
      }
      flexes += cs.flex as number
    }
    const room = inner - (ps.columnGap ?? ps.gap ?? 0) * (sibs.length - 1)
    return (room * (s.flex as number)) / flexes
  }
  if ((ps.alignItems ?? 'stretch') !== 'stretch' && s.alignSelf !== 'stretch') {
    throw new Error('a column that does not stretch its children')
  }
  return inner - marginOf(s)
}

/** The scale a text is drawn at: the OS font scale, bound by the text's own multiplier. */
const drawnScale = (t: Node, scale: number) => {
  const cap = t.props.maxFontSizeMultiplier as number | undefined
  return cap !== undefined && cap >= 1 ? Math.min(scale, cap) : scale
}

describe.each([320, 360, 412])('the unit words at %s dp', (width) => {
  describe.each([1, 1.3])('and font scale %s', (scale) => {
    beforeEach(() => {
      jest.spyOn(Dimensions, 'get').mockImplementation(() => ({
        width,
        height: 740,
        scale: 3,
        fontScale: scale,
      }))
    })
    afterEach(() => jest.restoreAllMocks())

    test.each([
      ['with seconds', true],
      ['without seconds', false],
    ])(
      '%s: each word on one line, each unit a 44 dp target, the units an even grid',
      async (_, seconds) => {
        await render(<AddIntervalSheet seconds={seconds} onAdd={jest.fn()} onClose={jest.fn()} />)
        const shown = UNITS.filter(([u]) => seconds || u !== 'seconds')
        // every unit is there, in order, under its own word, all in the one group named Unit
        const radios = screen.getAllByRole('radio') as unknown as Node[]
        expect(radios.map((n) => n.props.testID)).toEqual(shown.map(([u]) => u))
        const groupOf = (n: Node) => {
          let g = n.parent
          while (g !== null && g.props.accessibilityRole !== 'radiogroup') g = g.parent
          return g
        }
        const group = groupOf(radios[0] as Node)
        expect(group?.props.accessibilityLabel).toBe('Unit')
        for (const r of radios) expect(groupOf(r)).toBe(group)

        const widths: number[] = []
        const rows = new Set<Node>()
        for (const [u, word] of shown) {
          const target = screen.getByTestId(u) as unknown as Node
          const text = within(screen.getByTestId(u)).getByText(word) as unknown as Node
          const plate = text.parent as Node
          expect(plate.parent).toBe(target)
          rows.add(target.parent as Node)

          // the target: at least 44 dp each way
          const ts = styleOf(target)
          const targetWidth = widthOf(target, width)
          widths.push(targetWidth)
          expect([u, targetWidth >= 44]).toEqual([u, true])
          expect([u, (ts.minHeight ?? 0) >= 44]).toEqual([u, true])

          // the word: on one line inside its plate's edge and inset, at the size the OS draws it
          const ps = styleOf(plate)
          const room = widthOf(plate, width) - 2 * (ps.borderWidth ?? 0) - insetOf(ps)
          const st = styleOf(text)
          const drawn = (st.fontSize as number) * drawnScale(text, scale)
          const need = (WORD_EMS[word] as number) * drawn
          expect([word, Math.round(need * 10) / 10, need <= room]).toEqual([
            word,
            Math.round(need * 10) / 10,
            true,
          ])
          // and its line inside the plate, within the target's height
          const line = (st.lineHeight as number) * drawnScale(text, scale)
          expect(
            line + 2 * (ps.borderWidth ?? 0) + 2 * (ts.paddingVertical ?? 0),
          ).toBeLessThanOrEqual(ts.minHeight as number)
        }
        // one width for every unit, so the rows line up
        expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(1e-9)
        // never fewer than three to a row on these phones: two rows at most
        expect(rows.size).toBeLessThanOrEqual(2)
        // a wide phone at the OS's own size keeps every unit on one row
        if (width === 412 && scale === 1) expect(rows.size).toBe(1)
      },
    )
  })
})
