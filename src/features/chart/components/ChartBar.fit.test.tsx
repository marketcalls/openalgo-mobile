// The chart bar's symbol shows whole where the bar has room for it, and past its least size is cut
// in the middle, never at its tail (seen on the Android emulator 2026-12-22, 411 dp at font 1.0:
// the bar drew "RELIANCE 5m" whole but "RELIAN… 15m" once the interval was 15 minutes, a plain
// eight-letter NSE symbol cut on an ordinary phone, since the symbol was 13 on one line with the
// default tail ellipsis). The bar now reckons the symbol's size itself, from the title's width and
// the interval beside it: 13 when it fits, else as large as fits, never under 11 dp drawn.
// React Native 0.88 runs only the new architecture, whose layout never reads minimumFontScale, so
// adjustsFontSizeToFit could not be given a floor (src/ui/fitText.ts).
// RNTL lays nothing out, so a text's width is reckoned from its glyphs' advances: every glyph of
// the mono face is 0.602 em (Menlo, measured with CoreText 2026-12-21; Android's monospace, Droid
// Sans Mono, is 0.600 em by its metrics). The title's width as laid out is this file's own reckoning
// of the bar (laidOutTitle), fired at the title as its layout.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react-native'
import { Dimensions, StyleSheet } from 'react-native'
import { intervalLabel } from '~/market/chart/intervalSheet'
import { barSymbolSize, barTitleWidth, ChartBar, type ChartBarProps } from './ChartBar'

const MONO_EM = 0.602
/** The symbol's size (sp), and the least it is drawn at (dp). */
const SIZE = 13
const FLOOR = 11
/**
 * Draw, Indicators and More as words, plates and all, as the Android emulator laid the bar out at
 * 411 dp and font 1.0 (2026-12-22, Roboto Medium 13): the title measured 94.5 dp there.
 */
const WORDS = 157.9

const RELIANCE = 'RELIANCE'
const INTERVALS = ['1m', '15m', '1H', '1D'] as const
const OPTIONS = ['BANKNIFTY30DEC2552000CE', 'NIFTY30DEC2526000CE'] as const

type Style = {
  fontSize: number
  paddingLeft?: number
  paddingRight?: number
  paddingHorizontal?: number
  borderWidth?: number
  gap?: number
}
type Node = { props: Record<string, unknown>; parent: Node | null }
const styleOf = (n: Node) => (StyleSheet.flatten(n.props.style as never) ?? {}) as Style
/** The OS font scale a text takes: the scale, bound by its own multiplier. */
const scaled = (n: Node, scale: number) =>
  Math.min(scale, (n.props.maxFontSizeMultiplier as number | undefined) || scale)
/** A mono text's width in dp, drawn at `size` dp. */
const monoWidth = (s: string, size: number) => [...s].length * MONO_EM * size

/** The window the bar reads: `width` dp at the OS font scale `fontScale`. */
const mockWindow = (width: number, fontScale: number) =>
  jest.spyOn(Dimensions, 'get').mockImplementation(() => ({
    width,
    height: 740,
    scale: 3,
    fontScale,
  }))

afterEach(() => jest.restoreAllMocks())

/** The bar as the chart page draws it: every handler, BUY and SELL once ready. */
const props = (o: Partial<ChartBarProps>): ChartBarProps => ({
  symbol: RELIANCE,
  interval: '5m',
  ready: true,
  trade: true,
  onSymbol: jest.fn(),
  onInterval: jest.fn(),
  onDraw: jest.fn(),
  onIndicators: jest.fn(),
  onTrade: jest.fn(),
  onMore: jest.fn(),
  ...o,
})

const symbolText = (symbol: string) =>
  within(screen.getByTestId('chart-bar-symbol')).getByText(symbol) as unknown as Node
/** The title: the symbol's target and the interval's, in the row the bar gives them. */
const titleNode = () => (screen.getByTestId('chart-bar-symbol') as unknown as Node).parent as Node

/**
 * The title's width as the bar lays it out on a `width` dp phone (the page's strip holds the bar 8
 * dp in): the bar less its insets, its 2 dp gaps and what else it shows. Compact, Draw, Indicators
 * and More are 40 wide; else their words take WORDS. BUY and SELL are 56 wide at least, the
 * divider 1 with 4 either side.
 */
const laidOutTitle = (width: number, scale: number, trade = true) => {
  const bar = styleOf(screen.getByTestId('chart-bar') as unknown as Node)
  const s = Math.min(scale, 1.3)
  const compact = width < 400 || scale > 1
  const controls = compact ? 3 * 40 : WORDS
  const side = (word: string) => Math.max(56, 20 + monoWidth(word, 13 * s))
  const sides = trade ? 9 + side('BUY') + side('SELL') : 0
  const parts = 3 + (trade ? 3 : 0)
  return (
    width -
    2 * 8 -
    2 * ((bar.paddingHorizontal ?? 0) + (bar.borderWidth ?? 0)) -
    controls -
    sides -
    (bar.gap ?? 0) * parts
  )
}

/** Lays the title out at the width a `width` dp phone gives it. */
const layOut = (width: number, scale: number, trade = true) =>
  fireEvent(titleNode() as never, 'layout', {
    nativeEvent: { layout: { x: 0, y: 0, width: laidOutTitle(width, scale, trade), height: 44 } },
  })

/** The room for the symbol: the title less the 6 before it and the interval's target after it. */
const roomOf = (width: number, scale: number, label: string) => {
  const title = titleNode()
  const iv = within(screen.getByTestId('chart-bar-interval')).getByText(label) as unknown as Node
  const part = screen.getByTestId('chart-bar-interval') as unknown as Node
  const p = styleOf(part)
  return (
    laidOutTitle(width, scale) -
    (styleOf(title).paddingLeft ?? 0) -
    (p.paddingLeft ?? 0) -
    (p.paddingRight ?? 0) -
    monoWidth(label, styleOf(iv).fontSize * scaled(iv, scale))
  )
}

/**
 * The symbol on one line, sized by the bar (never under the floor nor over 13), cut only in the
 * middle; whole whenever it fits at the floor. Returns the size it is drawn at, in dp, and whether
 * it shows whole.
 */
const expectFit = (symbol: string, room: number, scale: number, label: string) => {
  const sym = symbolText(symbol)
  const s = styleOf(sym)
  const drawn = s.fontSize * scaled(sym, scale)
  expect([label, sym.props.numberOfLines]).toEqual([label, 1])
  expect([label, sym.props.ellipsizeMode]).toEqual([label, 'middle'])
  expect([label, sym.props.adjustsFontSizeToFit]).toEqual([label, undefined])
  expect([label, sym.props.minimumFontScale]).toEqual([label, undefined])
  expect([label, s.fontSize <= SIZE]).toEqual([label, true])
  expect([label, drawn >= FLOOR - 1e-9]).toEqual([label, true])
  const whole = monoWidth(symbol, drawn) <= room
  if (monoWidth(symbol, FLOOR) <= room) {
    // room for all of it at the floor: all of it shows
    expect([label, whole]).toEqual([label, true])
  } else {
    // no room at the floor: at the floor, the most of it in view, cut in the middle
    expect([label, drawn]).toEqual([label, expect.closeTo(FLOOR, 6)])
  }
  return { drawn, whole }
}

describe.each([320, 360, 411])('the chart bar on a %s dp phone', (width) => {
  describe.each([1, 1.3, 2])('at font scale %s', (scale) => {
    test.each(INTERVALS)(
      `${RELIANCE} with the interval %s: whole where it fits at 11 dp, else cut in the middle`,
      async (code) => {
        const label = intervalLabel(code)
        mockWindow(width, scale)
        await render(<ChartBar {...props({ interval: code })} />)
        // the words are the symbol's and the interval's, whatever the size
        expect(screen.getByRole('button', { name: RELIANCE })).toBeTruthy()
        expect(screen.getByTestId('chart-bar-interval')).toHaveTextContent(label)
        const room = roomOf(width, scale, label)
        // before the bar is laid out it reckons the title from the window, after from the title
        const before = expectFit(RELIANCE, room, scale, 'window')
        await layOut(width, scale)
        const after = expectFit(RELIANCE, room, scale, 'laid out')
        expect(styleOf(symbolText(RELIANCE)).fontSize).toBe(
          barSymbolSize(RELIANCE, label, laidOutTitle(width, scale), scale),
        )
        // an ordinary 411 dp phone shows an eight-letter NSE symbol whole beside any of these
        if (width === 411) expect([before.whole, after.whole]).toEqual([true, true])
      },
    )

    test.each(OPTIONS)(
      '%s: at the floor and cut in the middle, never at its tail; its words kept',
      async (symbol) => {
        mockWindow(width, scale)
        await render(<ChartBar {...props({ symbol, interval: '15m' })} />)
        await layOut(width, scale)
        const { drawn, whole } = expectFit(symbol, roomOf(width, scale, '15m'), scale, symbol)
        expect(drawn).toBeCloseTo(FLOOR, 6)
        expect(whole).toBe(false)
        // the text and the name stay whole: only the drawing is cut
        expect(screen.getByRole('button', { name: symbol })).toBeTruthy()
      },
    )
  })
})

test('on a tablet an option symbol shows whole at 13', async () => {
  const symbol = OPTIONS[0]
  mockWindow(800, 1)
  await render(<ChartBar {...props({ symbol, interval: '15m' })} />)
  await layOut(800, 1)
  const { drawn, whole } = expectFit(symbol, roomOf(800, 1, '15m'), 1, 'tablet')
  expect([drawn, whole]).toEqual([SIZE, true])
})

test('the size follows the title as the bar now lays it out, not as it did before BUY and SELL came in', async () => {
  mockWindow(411, 1)
  // a page still building: no BUY or SELL, so the title is wide and the symbol takes its 13
  await render(<ChartBar {...props({ interval: '15m', ready: false })} />)
  await layOut(411, 1, false)
  expect(styleOf(symbolText(RELIANCE)).fontSize).toBe(SIZE)
  // ready: BUY and SELL narrow the title; until it is laid out again the window's reckoning holds,
  // not the wide title's
  await screen.rerender(<ChartBar {...props({ interval: '15m' })} />)
  const shown = { draw: true, more: true, trade: true }
  expect(styleOf(symbolText(RELIANCE)).fontSize).toBe(
    barSymbolSize(RELIANCE, '15m', barTitleWidth(411, 1, shown), 1),
  )
  expect(styleOf(symbolText(RELIANCE)).fontSize).toBeLessThan(SIZE)
  await layOut(411, 1)
  expect(styleOf(symbolText(RELIANCE)).fontSize).toBe(
    barSymbolSize(RELIANCE, '15m', laidOutTitle(411, 1), 1),
  )
})

describe('barTitleWidth before the bar is laid out', () => {
  test('never wider than the title the bar lays out, so the symbol is never drawn too large for it', async () => {
    for (const width of [320, 360, 384, 393, 411, 800]) {
      for (const scale of [0.85, 1, 1.3, 2]) {
        mockWindow(width, scale)
        await render(<ChartBar {...props({})} />)
        const shown = { draw: true, more: true, trade: true }
        // the words' widths were measured at 1.0; at 0.85 they shrink with the font
        const laid =
          laidOutTitle(width, scale) + (width >= 400 && scale < 1 ? WORDS * (1 - scale) : 0)
        expect([width, scale, barTitleWidth(width, scale, shown) <= laid]).toEqual([
          width,
          scale,
          true,
        ])
        await cleanup()
        jest.restoreAllMocks()
      }
    }
  })
})

// The size the bar reckons, in sp (the style's), in the title it lays out: 94.5 dp on a 411 dp
// phone at font 1.0 (Draw, Indicators and More as words), 81 dp on a 360 dp one and 127.3 dp on a
// 411 dp one at 1.3 (as icons); the figures from the estimate (0.602 em a glyph, 3% and 2 dp spare).
describe('barSymbolSize', () => {
  test.each([
    // symbol, interval, title, font scale, size in sp
    [RELIANCE, '1m', 94.5, 1, 12.02],
    [RELIANCE, '15m', 94.5, 1, 11],
    [RELIANCE, '1h', 94.5, 1, 12.02],
    [RELIANCE, 'D', 94.5, 1, 13],
    [RELIANCE, '15m', 81, 1, 11],
    [RELIANCE, '15m', 127.3, 1.3, 12.14],
    [OPTIONS[0], '15m', 94.5, 1, 11],
    [OPTIONS[0], '15m', 81, 1.3, 8.46],
    // the bar's words grow only to 1.3: at 2.0 the symbol is drawn as at 1.3
    [RELIANCE, '15m', 127.3, 2, 12.14],
  ] as const)('%s beside %s in %s dp at %s: %s sp', (symbol, interval, title, scale, sp) => {
    expect(barSymbolSize(symbol, interval, title, scale)).toBeCloseTo(sp, 1)
  })
})
