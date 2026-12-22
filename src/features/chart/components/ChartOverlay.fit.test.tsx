// A long option symbol on the chart's overlay line keeps its strike and its CE or PE on a 360 dp
// phone at the OS font scale 1.0 and 1.3 (review 2026-12-21: the symbol was cut at its tail, so
// BANKNIFTY30DEC2658000PE could lose its strike and its PE on the screen that places an order in
// one tap). The symbol shrinks to fit, and only past the least size it may take is it cut, in the
// middle, never at the tail.
// React Native 0.88 runs only the new architecture, whose layout parses minimumFontScale but never
// reads it (review 2026-12-22): a symbol left to adjustsFontSizeToFit could shrink to about 4 pt
// and never be cut. So the line reckons the symbol's size itself, and these tests read the size it
// passes.
// RNTL lays nothing out, so a text's width is reckoned from its glyphs' advances: every glyph of
// the mono face is 0.602 em (Menlo, measured with CoreText 2026-12-21; Android's monospace, Droid
// Sans Mono, is 0.600 em by its metrics).
import { fireEvent, render, screen } from '@testing-library/react-native'
import { Dimensions, StyleSheet } from 'react-native'
import { ChartOverlay, overlaySymbolSize } from './ChartOverlay'

const MONO_EM = 0.602
const WIDTH = 360
/** The least a symbol is drawn at, in dp: the exchange beside it is 12. */
const FLOOR = 12

// the review's two, a SENSEX weekly and the longest an NSE stock option's runs to (a ten-letter
// name and a five-figure strike)
const CASES = [
  ['NIFTY30DEC2626000CE', 'NFO'],
  ['BANKNIFTY30DEC2658000PE', 'NFO'],
  ['SENSEX30DEC2685000CE', 'BFO'],
  ['ULTRACEMCO30DEC2612000CE', 'NFO'],
] as const
/** Longer than any symbol the line meets: it takes the floor and is cut in the middle. */
const EXTREME = ['ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789CE', 'NFO'] as const

type Style = {
  fontSize: number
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

/** The head row's width on a `width` dp phone: the line less the page's 56 at the right and its 2 in. */
const headWidth = (width: number) => {
  const wrap = styleOf(screen.getByTestId('chart-overlay') as unknown as Node)
  return width - (wrap.left ?? 0) - (wrap.right ?? 0) - (wrap.paddingLeft ?? 0)
}

/** The room beside Back for the symbol: the head row less Back's column and the exchange after it. */
const roomOf = (width: number, scale: number, exchange: string) => {
  const sym = screen.getByTestId('chart-overlay-symbol') as unknown as Node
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

describe.each([1, 1.3])('the overlay line at 360 dp and font scale %s', (scale) => {
  test.each(CASES)(
    '%s on %s: shown whole, its strike and its side in view',
    async (symbol, exchange) => {
      mockWindow(WIDTH, scale)
      await show(symbol, exchange)
      const sym = screen.getByTestId('chart-overlay-symbol') as unknown as Node

      // one line; past its least size it is cut in the middle, never at the tail; the size is the
      // line's own (React Native's shrink to fit has no floor on the new architecture)
      expect(sym.props.numberOfLines).toBe(1)
      expect(sym.props.ellipsizeMode).toBe('middle')
      expect(sym.props.adjustsFontSizeToFit).toBeUndefined()
      expect(sym.props.minimumFontScale).toBeUndefined()

      // before the line is laid out it reckons from the window, after from its head row: the same
      // here, and either way the whole symbol fits at the size it is drawn at, which still reads
      const space = roomOf(WIDTH, scale, exchange)
      for (const phase of ['window', 'laid out']) {
        if (phase === 'laid out') {
          await fireEvent(screen.getByTestId('chart-overlay-head'), 'layout', {
            nativeEvent: { layout: { x: 0, y: 0, width: headWidth(WIDTH), height: 44 } },
          })
        }
        const drawn = styleOf(sym).fontSize * scaled(sym, scale)
        expect([phase, symbol, monoWidth(symbol, drawn) <= space]).toEqual([phase, symbol, true])
        expect(drawn).toBeGreaterThanOrEqual(FLOOR)
        expect(styleOf(sym).fontSize).toBe(
          overlaySymbolSize(symbol, exchange, headWidth(WIDTH), scale),
        )
      }
    },
  )

  test('a symbol longer than any it meets takes the floor and is cut in the middle', async () => {
    const [symbol, exchange] = EXTREME
    mockWindow(WIDTH, scale)
    await show(symbol, exchange)
    const sym = screen.getByTestId('chart-overlay-symbol') as unknown as Node
    const drawn = styleOf(sym).fontSize * scaled(sym, scale)
    // the floor: 12 dp at 1.0 (the exchange's own size), 0.7 of the symbol's 20.8 at 1.3
    expect(drawn).toBeCloseTo(scale === 1 ? 12 : 14.56, 6)
    expect(monoWidth(symbol, drawn)).toBeGreaterThan(roomOf(WIDTH, scale, exchange))
    expect(sym.props.numberOfLines).toBe(1)
    expect(sym.props.ellipsizeMode).toBe('middle')
  })

  test('the size follows the head row it is laid out in, not the window', async () => {
    const [symbol, exchange] = CASES[1]
    mockWindow(WIDTH, scale)
    await show(symbol, exchange)
    const sym = screen.getByTestId('chart-overlay-symbol') as unknown as Node
    // a landscape chart: all of it at the full size
    await fireEvent(screen.getByTestId('chart-overlay-head'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 700, height: 44 } },
    })
    expect(styleOf(sym).fontSize).toBe(16)
    // a narrow one: down to the floor
    await fireEvent(screen.getByTestId('chart-overlay-head'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 150, height: 44 } },
    })
    expect(styleOf(sym).fontSize * scaled(sym, scale)).toBeCloseTo(scale === 1 ? 12 : 14.56, 6)
  })
})

// The size the line reckons, in sp (the style's), for a head row 302 dp wide (a 360 dp phone): the
// figures measured with the estimate (0.602 em a glyph, 3% and 2 dp spare).
describe('overlaySymbolSize at 360 dp', () => {
  const HEAD = 302
  test.each([
    // symbol, exchange, font scale, size in sp, drawn in dp
    ['RELIANCE', 'NSE', 1, 16, 16],
    ['NIFTY30DEC2626000CE', 'NFO', 1, 16, 16],
    ['BANKNIFTY30DEC2658000PE', 'NFO', 1, 15.54, 15.54],
    ['ULTRACEMCO30DEC2612000CE', 'NFO', 1, 14.9, 14.9],
    [EXTREME[0], 'NFO', 1, 12, 12],
    ['RELIANCE', 'NSE', 1.3, 16, 20.8],
    ['NIFTY30DEC2626000CE', 'NFO', 1.3, 14.04, 18.25],
    ['BANKNIFTY30DEC2658000PE', 'NFO', 1.3, 11.6, 15.07],
    ['ULTRACEMCO30DEC2612000CE', 'NFO', 1.3, 11.2, 14.56],
    [EXTREME[0], 'NFO', 1.3, 11.2, 14.56],
    // the line's words grow only to 1.3: at 2.0 the symbol is drawn as at 1.3
    ['BANKNIFTY30DEC2658000PE', 'NFO', 2, 11.6, 15.07],
  ] as const)('%s on %s at %s: %s sp, %s dp', (symbol, exchange, scale, sp, dp) => {
    const size = overlaySymbolSize(symbol, exchange, HEAD, scale)
    expect(size).toBeCloseTo(sp, 1)
    expect(size * Math.min(scale, 1.3)).toBeCloseTo(dp, 1)
  })

  test('never under the floor, never over 16, at 320, 360 and 412 dp', () => {
    for (const width of [320, 360, 412]) {
      for (const scale of [0.85, 1, 1.3, 2]) {
        const s = Math.min(scale, 1.3)
        for (const [symbol, exchange] of [...CASES, EXTREME]) {
          const size = overlaySymbolSize(symbol, exchange, width - 58, scale)
          expect(size).toBeLessThanOrEqual(16)
          expect(size * s).toBeGreaterThanOrEqual(Math.max(12, 16 * 0.7 * s) - 1e-9)
        }
      }
    }
  })
})
