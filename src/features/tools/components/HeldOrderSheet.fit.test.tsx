// The held order's head is the one place its review shows the contract: the summary under it
// (orderTerms) names no symbol. Review 2026-12-22: the head 'SELL <symbol>' was first one line cut
// at its end, so on a 360 dp phone a long option lost its strike and CE or PE; then it shrank to
// 0.75 of the board's 18 (13.5 sp, 17.55 dp drawn at 1.3) and was cut in the middle past that, so
// on a 320 dp phone at 1.3 'SELL BANKNIFTY30DEC2552000CE' read 'SELL BANKNIFT…0DEC2552000CE' and
// the expiry day lost its 3. Now it is sized as the order ticket's symbol is (fitMonoWhole): the
// board's 18 where it fits, else as large as fits, never under 13 dp drawn, and a line that does
// not fit at 13 dp takes a second line. It is never cut. The whole sheet is in tools.test.tsx
// ('held order review', 'at ... dp and font scale ...').
// React Native 0.88 runs only the new architecture, whose layout never reads minimumFontScale, so
// the head reckons its size itself (src/ui/fitText.ts), and these tests read the size it passes.
// RNTL lays nothing out, so a line's width is reckoned from the mono face's advance: 0.602 em
// (Menlo regular and bold, CoreText; Android's monospace, Droid Sans Mono, is 0.600 em).
import { fireEvent, render, screen } from '@testing-library/react-native'
import { Dimensions, StyleSheet } from 'react-native'
import { usePrefs } from '~/core/config/prefs'
import type { Side } from '~/market/types'
import { ThemeProvider } from '~/ui/theme'
import { HeldHead } from './HeldOrderSheet'

const MONO_EM = 0.602
/** The board's head: mono 18 on a 28 line. */
const SIZE = 18
const LINE = 28
/** The least the head is drawn at, in dp, as the order ticket's symbol. */
const FLOOR = 13
/** Menlo's ascent and descent, in ems: a line under this would clip the glyphs. */
const MENLO_LINE_EM = 1.164
/** The shared Sheet's padding each side: the head has the sheet's whole width less it. */
const SHEET_PAD = 16
const META = 'NFO · NRML · from Max Pain'

// The review's own two, and the longest the head meets: a ten-letter underlying (an NSE index or
// stock) with a five-figure strike.
const SYMBOLS = [
  'BANKNIFTY30DEC2552000CE',
  'MIDCPNIFTY30DEC2512500PE',
  'ULTRACEMCO30DEC2612000CE',
  'FINNIFTY30DEC2624150CE',
  'CRUDEOILM19DEC2606500CE',
] as const
const SIDES: Side[] = ['BUY', 'SELL']
const CASES = SYMBOLS.flatMap((symbol) => SIDES.map((side) => [symbol, side] as const))
/**
 * Longer than any contract the head meets, too long at 13 dp even for a 411 dp phone: it takes the
 * floor and as many lines as it needs.
 */
const EXTREME = 'ABCDEFGHIJKLMNOPQRSTUVWXYZABCDEFGHIJ0123456789CE'

type Style = { fontSize: number; lineHeight?: number }
type Node = { props: Record<string, unknown> }
const styleOf = (id: string) =>
  StyleSheet.flatten((screen.getByTestId(id) as unknown as Node).props.style as never) as Style
/** A mono line's width in dp, drawn at `size` dp. */
const monoWidth = (s: string, size: number) => [...s].length * MONO_EM * size

function at(width: number, fontScale: number) {
  jest
    .spyOn(Dimensions, 'get')
    .mockImplementation(() => ({ width, height: 740, scale: 3, fontScale }))
}

async function draw(symbol: string, side: Side = 'SELL') {
  usePrefs.setState({ theme: 'dark' })
  await render(
    <ThemeProvider>
      <HeldHead side={side} symbol={symbol} meta={META} />
    </ThemeProvider>,
  )
}

/** Lays the head out at the width a `width` dp sheet gives it. */
const layOut = (width: number) =>
  fireEvent(screen.getByTestId('tool-held-head'), 'layout', {
    nativeEvent: { layout: { x: 0, y: 0, width: width - 2 * SHEET_PAD, height: 46 } },
  })

/**
 * The line is whole: never cut, the side and the symbol one size, shrunk no further than it must
 * and never under the floor, on one line in the board's 28 when it fits, else on more lines at
 * the floor, none clipping its glyphs. The words stay.
 */
function expectWhole(side: Side, symbol: string, room: number, scale: number, label: string) {
  const line = screen.getByTestId('tool-held-headline') as unknown as Node
  const s = styleOf('tool-held-headline')
  const drawn = s.fontSize * scale
  expect([label, line.props.numberOfLines]).toEqual([label, undefined])
  expect([label, line.props.ellipsizeMode]).toEqual([label, undefined])
  expect([label, line.props.adjustsFontSizeToFit]).toEqual([label, undefined])
  expect([label, line.props.minimumFontScale]).toEqual([label, undefined])
  expect([label, styleOf('tool-held-side')]).toMatchObject([
    label,
    { fontSize: s.fontSize, lineHeight: s.lineHeight },
  ])
  expect([label, s.fontSize <= SIZE]).toEqual([label, true])
  expect([label, drawn >= FLOOR - 1e-9]).toEqual([label, true])
  if (drawn > FLOOR + 1e-9) {
    // above the floor: all of it on one line, in the board's 28
    expect([label, monoWidth(`${side} ${symbol}`, drawn) <= room]).toEqual([label, true])
    expect([label, s.lineHeight]).toEqual([label, LINE])
  } else {
    // at the floor: on as many lines as it needs, none clipping its glyphs
    expect([label, (s.lineHeight ?? 0) >= s.fontSize * MENLO_LINE_EM]).toEqual([label, true])
  }
  expect(screen.getByTestId('tool-held-side').props.children).toBe(side)
  expect((line.props.children as unknown[])[1]).toBe(` ${symbol}`)
  return drawn
}

afterEach(() => jest.restoreAllMocks())

describe.each([411, 360, 320])("the held order's head on a %s dp phone", (width) => {
  const room = width - 2 * SHEET_PAD

  describe.each([1, 1.3, 2])('at font scale %s', (scale) => {
    test.each(CASES)('%s, %s: shown whole, never cut', async (symbol, side) => {
      at(width, scale)
      await draw(symbol, side)
      // before the head is laid out it reckons from the window, after from its own width: the
      // same here
      expectWhole(side, symbol, room, scale, 'window')
      await layOut(width)
      expectWhole(side, symbol, room, scale, 'laid out')
    })

    test('a contract longer than any the head meets takes the floor and more lines, never cut', async () => {
      at(width, scale)
      await draw(EXTREME)
      await layOut(width)
      expect(expectWhole('SELL', EXTREME, room, scale, 'extreme')).toBeCloseTo(FLOOR, 6)
    })

    test('a line that fits keeps the board’s 18 on 28', async () => {
      at(width, scale)
      await draw('SBIN', 'BUY')
      await layOut(width)
      expect(styleOf('tool-held-headline')).toMatchObject({ fontSize: SIZE, lineHeight: LINE })
      expect(styleOf('tool-held-side')).toMatchObject({ fontSize: SIZE, lineHeight: LINE })
    })
  })
})

describe("the held order's head", () => {
  // the review's case: 'SELL BANKNIFTY30DEC2552000CE' was held at 13.5 sp, 17.55 dp drawn, about
  // 296 dp of the 288 the head has, and cut in the middle
  test('on a 320 dp phone at 1.3, the review’s line reads whole on one line, under 17.55 dp', async () => {
    at(320, 1.3)
    const symbol = 'BANKNIFTY30DEC2552000CE'
    await draw(symbol)
    await layOut(320)
    const drawn = expectWhole('SELL', symbol, 288, 1.3, 'review')
    expect(drawn).toBeLessThan(17.55)
    expect(styleOf('tool-held-headline').lineHeight).toBe(LINE)
  })

  test('the size follows the width the head is laid out in, not the window', async () => {
    at(360, 1)
    const symbol = 'BANKNIFTY30DEC2658000PE'
    await draw(symbol)
    // before layout: the sheet's width, the window less its 16 dp padding each side
    expect(styleOf('tool-held-headline').fontSize).toBe(SIZE)
    // a narrower head: smaller, still on one line
    await fireEvent(screen.getByTestId('tool-held-head'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 250, height: 46 } },
    })
    const size = styleOf('tool-held-headline').fontSize
    expect(styleOf('tool-held-side').fontSize).toBe(size)
    expect(size).toBeLessThan(SIZE)
    expect(size).toBeGreaterThan(FLOOR)
    expect(monoWidth(`SELL ${symbol}`, size)).toBeLessThanOrEqual(250)
    // a narrow one: down to the floor, and more lines
    await fireEvent(screen.getByTestId('tool-held-head'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 150, height: 46 } },
    })
    expect(styleOf('tool-held-headline').fontSize).toBeCloseTo(FLOOR, 6)
    expect(screen.getByTestId('tool-held-headline').props.numberOfLines).toBeUndefined()
  })
})

// The sizes the head reaches, the side SELL: in sp as the style takes them, and in dp as drawn.
// The figures are the estimate's (0.602 em a glyph, 3% and 2 dp spare).
describe('the sizes the head reaches', () => {
  test.each([
    // width, font scale, symbol, sp, dp
    [360, 1, 'BANKNIFTY30DEC2552000CE', 18, 18],
    [360, 1.3, 'BANKNIFTY30DEC2552000CE', 14.44, 18.78],
    [360, 2, 'MIDCPNIFTY30DEC2512500PE', 9.06, 18.13],
    [320, 1, 'MIDCPNIFTY30DEC2512500PE', 15.91, 15.91],
    [320, 1.3, 'BANKNIFTY30DEC2552000CE', 12.67, 16.47],
    [320, 1.3, 'MIDCPNIFTY30DEC2512500PE', 12.23, 15.91],
    [320, 2, 'BANKNIFTY30DEC2552000CE', 8.24, 16.47],
    [411, 2, 'ULTRACEMCO30DEC2612000CE', 10.48, 20.97],
  ] as const)('%s dp at %s: %s at %s sp, %s dp, one line', async (width, scale, symbol, sp, dp) => {
    at(width, scale)
    await draw(symbol)
    await layOut(width)
    const s = styleOf('tool-held-headline')
    expect(s.fontSize).toBeCloseTo(sp, 1)
    expect(s.fontSize * scale).toBeCloseTo(dp, 1)
    expect(s.lineHeight).toBe(LINE)
  })
})
