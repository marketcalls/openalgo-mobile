// A scanner row shows each leg's mid whole, its side's letter before it, wherever the row shows
// the mids: on a 411, 360 and 320 dp phone at the OS font scale 1.0, 1.3 and 2.0 (review
// 2026-12-22, on the 411 dp emulator at font 1.0: the MCX silver rows read "B 1,48,731.…" and
// "S 1,55,367.…", cut in a mids zone 95 dp wide). Where the row has the room, the mids keep their
// size and their zone grows into what the underlying does not need; where it has not, they
// shrink, never under 12 dp drawn. The underlying and its exchange and months stay whole beside
// them. Where the zones do not fit at all the row shows no mids (the trade sheet shows them), as
// it did before (ARB-L2).
// RNTL lays nothing out, so a text's width is reckoned from its glyphs' advances: every glyph of
// the mono face is 0.602 em (Menlo; Android's monospace, Droid Sans Mono, is 0.600), at the size
// Android draws it. React Native rounds a text's size up to whole pixels there
// (TextAttributeProps), and its width too (TextLayoutManager), so 12 sp on the emulator's 2.625
// density is drawn at 32 px, not 31.5: "B 1,48,731.00" is then 39 + 212 px, 95.6 dp. The phones
// are 1080 px wide.
import { render, screen } from '@testing-library/react-native'
import { Dimensions, StyleSheet } from 'react-native'
import { usePrefs } from '~/core/config/prefs'
import type { Direction, SpreadRow } from '~/market/arbitrage/spread'
import type { ArbPair } from '~/market/arbitrage/universe'
import { ThemeProvider } from '~/ui/theme'
import { midsFit, rowColumns, rowId, SpreadRowView } from './SpreadRow'

const MONO_EM = 0.602
/** The least a mid is drawn at, in dp: the board's 12 at the OS font's 1.0. */
const FLOOR = 12
/** The row's 16 dp at each side and the 8 dp between its zones; the mark and the 6 dp after it. */
const SIDE = 16
const GAP = 8
const MARK = 8 + 6
/** A phone 1080 px wide: its density. */
const densityOf = (width: number) => 1080 / width

type Node = {
  type: string
  props: Record<string, unknown>
  parent: Node | null
  children: unknown[]
}
type Style = { width?: number; fontSize?: number; lineHeight?: number }
const styleOf = (n: Node) => (StyleSheet.flatten(n.props.style as never) ?? {}) as Style
const kids = (n: Node) => n.children.filter((c): c is Node => typeof c === 'object' && c !== null)
const textOf = (n: Node | string): string =>
  typeof n === 'string' ? n : n.children.map((c) => textOf(c as Node | string)).join('')
/** The OS font scale a text takes: the scale, bound by its own multiplier. */
const scaled = (n: Node, scale: number) =>
  Math.min(scale, (n.props.maxFontSizeMultiplier as number | undefined) || scale)
/** A text's size as drawn, in dp, before Android rounds it. */
const drawn = (t: Node, scale: number) => (styleOf(t).fontSize ?? 0) * scaled(t, scale)
/** A one-line mono text's width as Android lays it out, in dp: its size and width in whole px. */
const monoWidth = (t: Node, scale: number, density: number) => {
  const px = Math.ceil(drawn(t, scale) * density - 1e-6)
  return Math.ceil([...textOf(t)].length * MONO_EM * px - 1e-6) / density
}

const pair = (underlying: string, exchange: 'NFO' | 'MCX', near: string, far: string): ArbPair => ({
  id: `${exchange}:${underlying}:near-next`,
  underlying,
  exchange,
  type: 'near-next',
  near: { symbol: `${underlying}${near}FUT`, exchange, expiry: near, lotsize: 1, tick_size: 1 },
  far: { symbol: `${underlying}${far}FUT`, exchange, expiry: far, lotsize: 1, tick_size: 1 },
})

type Case = [name: string, pair: ArbPair, near: number, far: number, dir: Direction | undefined]
const CASES: Case[] = [
  ['SILVERMIC', pair('SILVERMIC', 'MCX', '27-FEB-27', '30-JUN-27'), 148731, 155367, 'SHORT_SPREAD'],
  ['SILVER', pair('SILVER', 'MCX', '05-MAR-27', '05-JUL-27'), 147229.5, 153397, 'SHORT_SPREAD'],
  ['GOLD', pair('GOLD', 'MCX', '05-FEB-27', '03-APR-27'), 132456, 123797, 'LONG_SPREAD'],
  ['NATGASMINI', pair('NATGASMINI', 'MCX', '26-DEC-26', '24-FEB-27'), 324.1, 218.5, 'LONG_SPREAD'],
  ['NIFTY', pair('NIFTY', 'NFO', '30-DEC-26', '27-JAN-27'), 26012.4, 26180.5, 'SHORT_SPREAD'],
  // no side yet: the mids carry no letter
  ['ELECDMBL', pair('ELECDMBL', 'MCX', '29-DEC-26', '25-FEB-27'), 6066, 6381, undefined],
]

const rowOf = (p: ArbPair, near: number, far: number, direction: Direction | undefined) =>
  ({
    pair: p,
    nearMid: near,
    farMid: far,
    bestCredit: far - near,
    direction,
    spreadPct: 1.2,
    fresh: true,
    liquid: true,
    hasData: true,
  }) satisfies SpreadRow

async function show(width: number, scale: number, c: Case) {
  jest.spyOn(Dimensions, 'get').mockImplementation(() => ({
    width,
    height: 800,
    scale: densityOf(width),
    fontScale: scale,
  }))
  usePrefs.setState({ theme: 'dark' })
  const [, p, near, far, dir] = c
  await render(
    <ThemeProvider>
      <SpreadRowView
        row={rowOf(p, near, far, dir)}
        pending={false}
        columns={rowColumns(width, scale)}
        onPress={() => {}}
      />
    </ThemeProvider>,
  )
  return rowId(p)
}

afterEach(() => jest.restoreAllMocks())

describe.each([411, 360, 320])('a scanner row on a %s dp phone', (width) => {
  const density = densityOf(width)
  describe.each([1, 1.3, 2])('at font scale %s', (scale) => {
    test.each(CASES)('%s: each mid whole beside its letter, the underlying whole', async (...c) => {
      const id = await show(width, scale, c)
      const near = screen.queryByTestId(`arb-row-near-${id}`) as unknown as Node | null
      if (!rowColumns(width, scale).mids) {
        // the zones do not fit: no mids, as before (the trade sheet shows them)
        expect(near).toBeNull()
        expect(screen.queryByTestId(`arb-row-far-${id}`)).toBeNull()
        return
      }
      if (!near) throw new Error('no near mid')
      const zone = near.parent?.parent
      if (!zone) throw new Error('no mids zone')
      const zoneWidth = styleOf(zone).width ?? 0
      const sizes = new Set<number>()
      for (const which of ['near', 'far'] as const) {
        const value = screen.getByTestId(`arb-row-${which}-${id}`) as unknown as Node
        const line = value.parent
        if (!line) throw new Error('no mid line')
        const [letter] = kids(line).filter((k) => k !== value)
        const label = `${which} ${textOf(value)}`
        // never cut: the mid sets no line count to cut it at
        expect([label, value.props.numberOfLines]).toEqual([label, undefined])
        expect([label, drawn(value, scale) >= FLOOR - 1e-9]).toEqual([label, true])
        let need = monoWidth(value, scale, density)
        if (letter) {
          expect(styleOf(letter).fontSize).toBe(styleOf(value).fontSize)
          need += monoWidth(letter, scale, density)
        } else {
          expect(c[4]).toBeUndefined()
        }
        expect([label, need, need <= zoneWidth]).toEqual([label, need, true])
        sizes.add(styleOf(value).fontSize ?? 0)
      }
      // both mids at one size
      expect(sizes.size).toBe(1)

      // the underlying and its exchange and months, whole in what the mids and the spread leave
      const right = screen.getByTestId(`arb-row-pct-${id}`).parent as unknown as Node
      const left = width - 2 * SIDE - 2 * GAP - zoneWidth - (styleOf(right).width ?? 0)
      const name = screen.getByText(c[1].underlying) as unknown as Node
      const sub = screen.getByText(/ · /) as unknown as Node
      expect(['name', MARK + monoWidth(name, scale, density) <= left]).toEqual(['name', true])
      expect(['sub', monoWidth(sub, scale, density) <= left]).toEqual(['sub', true])
    })
  })
})

describe('midsFit', () => {
  const SILVER = ['B 1,48,731.00', 'S 1,55,367.00']
  test.each([1, 1.15])(
    'at 411 dp and font scale %s the row has the room: the mids keep the board’s 12 and the zone grows',
    (scale) => {
      const columns = rowColumns(411, scale)
      const fit = midsFit(SILVER, columns)
      expect(fit).toMatchObject({ size: 12, lineHeight: 18, oneLine: true })
      // wider than the zone's least, and the underlying keeps its own
      expect(fit.width).toBeGreaterThan(columns.mid)
      expect(fit.width).toBeLessThanOrEqual(columns.most)
    },
  )

  test('a mid no row can hold at 12 dp takes a second line rather than be cut', () => {
    const fit = midsFit(['B 1,23,45,67,890.00'], rowColumns(411, 1.3))
    expect(fit.size * 1.3).toBeCloseTo(12, 5)
    expect(fit.oneLine).toBe(false)
    // each line as tall for its size as the board's: never under Menlo's ascent and descent
    expect(fit.lineHeight).toBeGreaterThanOrEqual(fit.size * 1.164)
  })
})
