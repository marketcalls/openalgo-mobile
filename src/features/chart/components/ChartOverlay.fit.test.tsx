// A long option symbol on the chart's overlay line shows whole, its strike and its CE or PE in
// view, on a 320, 360 and 411 dp phone at the OS font scale 1.0, 1.3 and 2.0 (review 2026-12-21:
// the symbol was cut at its tail, so BANKNIFTY30DEC2658000PE could lose its strike and its PE on
// the screen that places an order in one tap). The symbol shrinks to fit beside the exchange, never
// under 12 dp drawn; one that does not fit at 12 dp takes a second line. It is never cut.
// React Native 0.88 runs only the new architecture, whose layout parses minimumFontScale but never
// reads it (review 2026-12-22): a symbol left to adjustsFontSizeToFit could shrink to about 4 pt
// and never be cut. So the line reckons the symbol's size itself, and these tests read the size it
// passes. Its floor is in dp drawn alone (review 2026-12-22, LEGIBILITY-1): 0.7 of its 16 sp, 14.56
// dp at the OS font's 1.3, cut BANKNIFTY30DEC2552000CE in the middle on a 320 dp phone, which took
// its month out of view.
// RNTL lays nothing out, so a text's width is reckoned from its glyphs' advances: every glyph of
// the mono face is 0.602 em (Menlo, measured with CoreText 2026-12-21; Android's monospace, Droid
// Sans Mono, is 0.600 em by its metrics).
import { fireEvent, render, screen } from '@testing-library/react-native'
import { Dimensions, StyleSheet } from 'react-native'
import { ChartOverlay, overlaySymbolFit } from './ChartOverlay'

const MONO_EM = 0.602
/** The symbol's size (sp) and its line on the head row. */
const SIZE = 16
const LINE = 24
/** The least a symbol is drawn at, in dp: the exchange beside it is 12. */
const FLOOR = 12
/** Menlo's ascent and descent, in ems: a line under this would clip the glyphs. */
const MENLO_LINE_EM = 1.164

// the review's, a SENSEX weekly and the longest an NSE stock option's runs to (a ten-letter name
// and a five-figure strike)
const CASES = [
  ['NIFTY30DEC2626000CE', 'NFO'],
  ['BANKNIFTY30DEC2658000PE', 'NFO'],
  ['BANKNIFTY30DEC2552000CE', 'NFO'],
  ['FINNIFTY30DEC2524000CE', 'NFO'],
  ['SENSEX30DEC2685000CE', 'BFO'],
  ['ULTRACEMCO30DEC2612000CE', 'NFO'],
] as const
/** Longer than any symbol the line meets: it takes the floor and a second line. */
const EXTREME = ['ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789CE', 'NFO'] as const

type Style = {
  fontSize: number
  lineHeight?: number
  left?: number
  right?: number
  paddingLeft?: number
}
type Node = { props: Record<string, unknown>; parent: Node | null }
const styleOf = (n: Node) => StyleSheet.flatten(n.props.style as never) as unknown as Style
/** The OS font scale a text takes: the scale, bound by its own multiplier. */
const scaled = (n: Node, scale: number) =>
  Math.min(scale, (n.props.maxFontSizeMultiplier as number | undefined) ?? scale)
/** A mono text's width in dp, drawn at `size`. */
const monoWidth = (s: string, size: number) => s.length * MONO_EM * size

/** The window the line reads before it is laid out: `width` dp at the OS font scale `fontScale`. */
const mockWindow = (width: number, fontScale: number) =>
  jest.spyOn(Dimensions, 'get').mockImplementation(() => ({
    width,
    height: 740,
    scale: 3,
    fontScale,
  }))

afterEach(() => jest.restoreAllMocks())

const show = (symbol: string, exchange: string) =>
  render(
    <ChartOverlay
      inst={{ exchange, symbol }}
      priced={false}
      mode="unknown"
      oneTap={null}
      onBack={jest.fn()}
    />,
  )

const symbolNode = () => screen.getByTestId('chart-overlay-symbol') as unknown as Node

/** The head row's width on a `width` dp phone: the line less the page's 56 at the right and its 2 in. */
const headWidth = (width: number) => {
  const wrap = styleOf(screen.getByTestId('chart-overlay') as unknown as Node)
  return width - (wrap.left ?? 0) - (wrap.right ?? 0) - (wrap.paddingLeft ?? 0)
}

/** Lays the head row out at the width a `width` dp phone gives it. */
const layOut = (width: number) =>
  fireEvent(screen.getByTestId('chart-overlay-head'), 'layout', {
    nativeEvent: { layout: { x: 0, y: 0, width: headWidth(width), height: 44 } },
  })

/** The room beside Back for the symbol: the head row less Back's column and the exchange after it. */
const roomOf = (width: number, scale: number, exchange: string) => {
  const sym = symbolNode()
  const exch = screen.getByText(exchange) as unknown as Node
  const head = sym.parent as Node
  expect(exch.parent).toBe(head)
  const ex = styleOf(exch)
  return (
    headWidth(width) -
    (styleOf(head).paddingLeft ?? 0) -
    (ex.paddingLeft ?? 0) -
    monoWidth(exchange, ex.fontSize * scaled(exch, scale))
  )
}

/**
 * The symbol is whole: never cut, shrunk no further than it must and never under the floor, on one
 * line at the row's own line height when it fits, else on more lines at the floor, which hold it.
 * Returns the size it is drawn at, in dp, and whether it is on one line.
 */
const expectWhole = (symbol: string, room: number, scale: number, label: string) => {
  const sym = symbolNode()
  const s = styleOf(sym)
  const drawn = s.fontSize * scaled(sym, scale)
  // never cut: no line limit, no ellipsis, and the size is the line's own (React Native's shrink
  // to fit has no floor on the new architecture)
  expect([label, sym.props.numberOfLines]).toEqual([label, undefined])
  expect([label, sym.props.ellipsizeMode]).toEqual([label, undefined])
  expect([label, sym.props.adjustsFontSizeToFit]).toEqual([label, undefined])
  expect([label, sym.props.minimumFontScale]).toEqual([label, undefined])
  expect([label, s.fontSize <= SIZE]).toEqual([label, true])
  expect([label, drawn >= FLOOR - 1e-9]).toEqual([label, true])
  const oneLine = s.lineHeight === LINE
  if (oneLine) {
    // on one line, in the row's 24: all of it fits beside the exchange at the size it is drawn at
    expect([label, monoWidth(symbol, drawn) <= room]).toEqual([label, true])
  } else {
    // at the floor, on as many lines as it needs, none clipping its glyphs
    expect([label, drawn]).toEqual([label, expect.closeTo(FLOOR, 6)])
    expect([label, (s.lineHeight ?? 0) >= s.fontSize * MENLO_LINE_EM]).toEqual([label, true])
  }
  return { drawn, oneLine }
}

describe.each([320, 360, 411])('the overlay line on a %s dp phone', (width) => {
  describe.each([1, 1.3, 2])('at font scale %s', (scale) => {
    test.each(CASES)(
      '%s on %s: shown whole, its strike and its side in view',
      async (symbol, exchange) => {
        mockWindow(width, scale)
        await show(symbol, exchange)
        const room = roomOf(width, scale, exchange)
        // before the line is laid out it reckons from the window, after from its head row: the same
        // here, and either way the whole symbol shows at a size that still reads
        const before = expectWhole(symbol, room, scale, 'window')
        await layOut(width)
        const after = expectWhole(symbol, room, scale, 'laid out')
        expect(after).toEqual(before)
        expect(styleOf(symbolNode()).fontSize).toBe(
          overlaySymbolFit(symbol, exchange, headWidth(width), scale).size,
        )
      },
    )

    test('a symbol longer than any it meets takes the floor and a second line, never cut', async () => {
      const [symbol, exchange] = EXTREME
      mockWindow(width, scale)
      await show(symbol, exchange)
      await layOut(width)
      const { drawn, oneLine } = expectWhole(symbol, roomOf(width, scale, exchange), scale, 'x')
      expect(drawn).toBeCloseTo(FLOOR, 6)
      expect(oneLine).toBe(false)
    })
  })
})

// LEGIBILITY-1's own: at 320 dp and the OS font's 1.3 the review's two index options were cut in
// the middle at 14.56 dp, losing DEC. At 12 dp drawn they fit on one line.
test.each(['BANKNIFTY30DEC2552000CE', 'FINNIFTY30DEC2524000CE'])(
  '%s on a 320 dp phone at font scale 1.3: whole on one line',
  async (symbol) => {
    mockWindow(320, 1.3)
    await show(symbol, 'NFO')
    await layOut(320)
    const { drawn, oneLine } = expectWhole(symbol, roomOf(320, 1.3, 'NFO'), 1.3, symbol)
    expect(oneLine).toBe(true)
    expect(drawn).toBeGreaterThanOrEqual(FLOOR)
  },
)

// The longest an NSE stock option's symbol runs to (24 letters) on a 320 dp phone: on one line at
// the OS font's 1.0; at 1.3 the estimate, which errs wide, puts it on a second line at 12 dp (a
// device draws its 24 glyphs in about 176 of the 180 dp the row leaves it), never cut.
test.each([
  [1, true],
  [1.3, false],
] as const)(
  'ULTRACEMCO30DEC2612000CE on a 320 dp phone at font scale %s: one line %s',
  async (scale, one) => {
    const [symbol, exchange] = CASES[5]
    mockWindow(320, scale)
    await show(symbol, exchange)
    await layOut(320)
    const { drawn, oneLine } = expectWhole(symbol, roomOf(320, scale, exchange), scale, symbol)
    expect(oneLine).toBe(one)
    if (!one) expect(drawn).toBeCloseTo(FLOOR, 6)
  },
)

describe.each([1, 1.3])('the overlay line at font scale %s', (scale) => {
  test('the size follows the head row it is laid out in, not the window', async () => {
    const [symbol, exchange] = CASES[1]
    mockWindow(360, scale)
    await show(symbol, exchange)
    const sym = symbolNode()
    // a landscape chart: all of it at the full size
    await fireEvent(screen.getByTestId('chart-overlay-head'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 700, height: 44 } },
    })
    expect(styleOf(sym).fontSize).toBe(16)
    expect(styleOf(sym).lineHeight).toBe(LINE)
    // a narrow one: down to the floor, 12 dp drawn at either scale, and a second line
    await fireEvent(screen.getByTestId('chart-overlay-head'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 150, height: 44 } },
    })
    expect(styleOf(sym).fontSize * scaled(sym, scale)).toBeCloseTo(FLOOR, 6)
    expect(styleOf(sym).lineHeight).not.toBe(LINE)
  })
})

// The size the line reckons, in sp (the style's), for a head row 302 dp wide (a 360 dp phone): the
// figures measured with the estimate (0.602 em a glyph, 3% and 2 dp spare).
describe('overlaySymbolFit at 360 dp', () => {
  const HEAD = 302
  test.each([
    // symbol, exchange, font scale, size in sp, drawn in dp, on one line
    ['RELIANCE', 'NSE', 1, 16, 16, true],
    ['NIFTY30DEC2626000CE', 'NFO', 1, 16, 16, true],
    ['BANKNIFTY30DEC2658000PE', 'NFO', 1, 15.54, 15.54, true],
    ['ULTRACEMCO30DEC2612000CE', 'NFO', 1, 14.9, 14.9, true],
    [EXTREME[0], 'NFO', 1, 12, 12, false],
    ['RELIANCE', 'NSE', 1.3, 16, 20.8, true],
    ['NIFTY30DEC2626000CE', 'NFO', 1.3, 14.04, 18.25, true],
    ['BANKNIFTY30DEC2658000PE', 'NFO', 1.3, 11.6, 15.07, true],
    ['ULTRACEMCO30DEC2612000CE', 'NFO', 1.3, 11.11, 14.45, true],
    [EXTREME[0], 'NFO', 1.3, 9.23, 12, false],
    // the line's words grow only to 1.3: at 2.0 the symbol is drawn as at 1.3
    ['BANKNIFTY30DEC2658000PE', 'NFO', 2, 11.6, 15.07, true],
  ] as const)(
    '%s on %s at %s: %s sp, %s dp, one line %s',
    (symbol, exchange, scale, sp, dp, one) => {
      const fit = overlaySymbolFit(symbol, exchange, HEAD, scale)
      expect(fit.size).toBeCloseTo(sp, 1)
      expect(fit.size * Math.min(scale, 1.3)).toBeCloseTo(dp, 1)
      expect(fit.oneLine).toBe(one)
      expect(fit.lineHeight).toBe(one ? LINE : Math.round((fit.size * LINE) / SIZE))
    },
  )

  test('never under 12 dp drawn, never over 16, at 320, 360 and 412 dp', () => {
    for (const width of [320, 360, 412]) {
      for (const scale of [0.85, 1, 1.3, 2]) {
        const s = Math.min(scale, 1.3)
        for (const [symbol, exchange] of [...CASES, EXTREME]) {
          const { size } = overlaySymbolFit(symbol, exchange, width - 58, scale)
          expect(size).toBeLessThanOrEqual(16)
          expect(size * s).toBeGreaterThanOrEqual(FLOOR - 1e-9)
        }
      }
    }
  })
})
