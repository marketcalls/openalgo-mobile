// The chart bar's symbol shows whole where the bar has room for it, and past its least size is cut
// in the middle, never at its tail (seen on the Android emulator 2026-12-22, 411 dp at font 1.0:
// the bar drew "RELIANCE 5m" whole but "RELIAN… 15m" once the interval was 15 minutes, a plain
// eight-letter NSE symbol cut on an ordinary phone, since the symbol was 13 on one line with the
// default tail ellipsis). The bar now reckons the symbol's size itself, from the title's width and
// the interval beside it: 13 when it fits, else as large as fits, never under 11 dp drawn.
// React Native 0.88 runs only the new architecture, whose layout never reads minimumFontScale, so
// adjustsFontSizeToFit could not be given a floor (src/ui/fitText.ts).
// Past the floor an option is cut by the bar, keeping its CE or PE and its strike whole (review
// 2026-12-22: Android's middle ellipsis splits evenly, so it kept neither the strike nor, at 360 dp
// and font 1.3, the C or P: "BA…E", a call that read as its put beside the one-tap BUY and SELL).
// Any other symbol's text stays whole, for the platform's middle ellipsis. Either way the symbol is
// named whole.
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
/** Each option's strike and type: what its cut keeps. */
const TAILS: Record<string, readonly [strike: string, type: string]> = {
  BANKNIFTY30DEC2552000CE: ['52000', 'CE'],
  BANKNIFTY30DEC2552000PE: ['52000', 'PE'],
  NIFTY30DEC2526000CE: ['26000', 'CE'],
}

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

/** The symbol's text: the one text in its target, whatever it shows. */
const symbolText = () =>
  within(screen.getByTestId('chart-bar-symbol')).getByText(/[\s\S]/) as unknown as Node
/** What the symbol's text holds, as drawn before any ellipsis of the platform's. */
const shownOf = (n: Node) => String(n.props.children)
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
 * middle; whole whenever it fits at the floor; named whole. An option past the floor is cut by the
 * bar, to what fits the room at the floor, keeping its CE or PE, and its strike whole or none of
 * it; anything else holds its whole text for the platform's middle ellipsis. Returns the size it is
 * drawn at, in dp, whether it shows whole, and what its text holds.
 */
const expectFit = (symbol: string, room: number, scale: number, label: string) => {
  const sym = symbolText()
  const s = styleOf(sym)
  const shown = shownOf(sym)
  const drawn = s.fontSize * scaled(sym, scale)
  expect([label, sym.props.numberOfLines]).toEqual([label, 1])
  expect([label, sym.props.ellipsizeMode]).toEqual([label, 'middle'])
  expect([label, sym.props.adjustsFontSizeToFit]).toEqual([label, undefined])
  expect([label, sym.props.minimumFontScale]).toEqual([label, undefined])
  expect([label, sym.props.accessibilityLabel]).toEqual([label, symbol])
  expect([label, s.fontSize <= SIZE]).toEqual([label, true])
  expect([label, drawn >= FLOOR - 1e-9]).toEqual([label, true])
  const whole = shown === symbol && monoWidth(symbol, drawn) <= room
  if (monoWidth(symbol, FLOOR) <= room) {
    // room for all of it at the floor: all of it shows
    expect([label, whole]).toEqual([label, true])
  } else {
    // no room at the floor: at the floor, the most of it in view, cut in the middle
    expect([label, drawn]).toEqual([label, expect.closeTo(FLOOR, 6)])
  }
  const tail = TAILS[symbol]
  if (tail === undefined) {
    // not an option: the whole text, which the platform's middle ellipsis cuts where it must
    expect([label, shown]).toEqual([label, symbol])
  } else if (shown !== symbol) {
    // an option cut by the bar: it fits its room at the floor, its CE or PE last, and its strike
    // whole or none of it
    const [strike, type] = tail
    if (shown === '…') {
      // an ellipsis alone only where the bar has room for no more than a glyph or two of it
      expect([label, room < monoWidth(`${type}…`, FLOOR)]).toEqual([label, true])
    } else {
      expect([label, shown, monoWidth(shown, FLOOR) <= room]).toEqual([label, shown, true])
      expect([label, shown, shown.endsWith(type)]).toEqual([label, shown, true])
      const kept =
        shown.endsWith(`${strike}${type}`) || shown === type || shown.endsWith(`…${type}`)
      expect([label, shown, kept]).toEqual([label, shown, true])
    }
  }
  return { drawn, whole, shown }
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
        expect(styleOf(symbolText()).fontSize).toBe(
          barSymbolSize(RELIANCE, label, laidOutTitle(width, scale), scale),
        )
        // an ordinary 411 dp phone shows an eight-letter NSE symbol whole beside any of these
        if (width === 411) expect([before.whole, after.whole]).toEqual([true, true])
      },
    )

    test.each(OPTIONS)(
      '%s: at the floor and cut in the middle, keeping its CE or PE; named whole',
      async (symbol) => {
        mockWindow(width, scale)
        await render(<ChartBar {...props({ symbol, interval: '15m' })} />)
        const before = expectFit(symbol, roomOf(width, scale, '15m'), scale, 'window')
        expect(before.whole).toBe(false)
        await layOut(width, scale)
        const { drawn, whole, shown } = expectFit(
          symbol,
          roomOf(width, scale, '15m'),
          scale,
          symbol,
        )
        expect(drawn).toBeCloseTo(FLOOR, 6)
        expect(whole).toBe(false)
        // the name stays whole: only the drawing is cut
        expect(screen.getByRole('button', { name: symbol })).toBeTruthy()
        // its put twin keeps its PE where the call keeps its CE: the two never look the same
        // wherever any of them shows (a 320 dp phone has room for an ellipsis at most)
        const put = symbol.replace(/CE$/, 'PE')
        if (TAILS[put] !== undefined) {
          await screen.rerender(<ChartBar {...props({ symbol: put, interval: '15m' })} />)
          await layOut(width, scale)
          const twin = expectFit(put, roomOf(width, scale, '15m'), scale, put)
          expect(twin.shown).toBe(shown.replace(/CE$/, 'PE'))
          if (width > 320) expect(twin.shown).not.toBe(shown)
        }
      },
    )
  })
})

test('on a tablet an option symbol shows whole at 13', async () => {
  const symbol = OPTIONS[0]
  mockWindow(800, 1)
  await render(<ChartBar {...props({ symbol, interval: '15m' })} />)
  await layOut(800, 1)
  const { drawn, whole, shown } = expectFit(symbol, roomOf(800, 1, '15m'), 1, 'tablet')
  expect([drawn, whole, shown]).toEqual([SIZE, true, symbol])
})

// What the bar draws of an option once laid out, by this file's reckoning of the bar: its strike
// whole and its CE or PE wherever they fit with an ellipsis, the strike and the type alone where
// only they fit, else its type after as much of its start as fits.
describe('what the bar draws of BANKNIFTY30DEC2552000CE and its put', () => {
  test.each([
    // width, font scale, interval, what shows
    [411, 1, '1m', '…52000CE'],
    [411, 1, '15m', '52000CE'],
    [411, 1, '1H', '…52000CE'],
    [411, 1, '1D', 'B…52000CE'],
    [411, 1.3, '15m', 'BAN…52000CE'],
    [411, 2, '15m', 'BAN…52000CE'],
    [393, 1, '15m', 'BA…52000CE'],
    [384, 1, '15m', 'B…52000CE'],
    [384, 1.3, '15m', '52000CE'],
    [360, 1, '1m', 'BAN…CE'],
    [360, 1, '15m', 'BA…CE'],
    [360, 1, '1D', '52000CE'],
    [360, 1.3, '15m', 'B…CE'],
    [360, 2, '15m', 'B…CE'],
    // no room for a glyph of it, as at v0.5.1
    [320, 1, '15m', '…'],
  ] as const)('%s dp at %s beside %s: %s', async (width, scale, code, shown) => {
    mockWindow(width, scale)
    for (const [symbol, drawn] of [
      ['BANKNIFTY30DEC2552000CE', shown],
      ['BANKNIFTY30DEC2552000PE', shown.replace(/CE$/, 'PE')],
    ] as const) {
      await render(<ChartBar {...props({ symbol, interval: code })} />)
      await layOut(width, scale)
      expect([symbol, shownOf(symbolText())]).toEqual([symbol, drawn])
      expectFit(symbol, roomOf(width, scale, intervalLabel(code)), scale, symbol)
      expect(screen.getByRole('button', { name: symbol })).toBeTruthy()
      await cleanup()
    }
  })
})

test('as text, without its handler, the symbol is named whole too', async () => {
  const symbol = OPTIONS[0]
  mockWindow(360, 1.3)
  await render(<ChartBar {...props({ symbol, interval: '15m', onSymbol: undefined })} />)
  const text = screen.getByTestId('chart-bar-symbol')
  // the title holds the symbol's part, which holds the text
  const title = ((text as unknown as Node).parent as Node).parent as Node
  await fireEvent(title as never, 'layout', {
    nativeEvent: { layout: { x: 0, y: 0, width: laidOutTitle(360, 1.3), height: 44 } },
  })
  expect(text.props.accessibilityLabel).toBe(symbol)
  expect(String(text.props.children)).toBe('B…CE')
  expect(screen.getByLabelText(symbol)).toBe(text)
})

test('the size follows the title as the bar now lays it out, not as it did before BUY and SELL came in', async () => {
  mockWindow(411, 1)
  // a page still building: no BUY or SELL, so the title is wide and the symbol takes its 13
  await render(<ChartBar {...props({ interval: '15m', ready: false })} />)
  await layOut(411, 1, false)
  expect(styleOf(symbolText()).fontSize).toBe(SIZE)
  // ready: BUY and SELL narrow the title; until it is laid out again the window's reckoning holds,
  // not the wide title's
  await screen.rerender(<ChartBar {...props({ interval: '15m' })} />)
  const shown = { draw: true, more: true, trade: true }
  expect(styleOf(symbolText()).fontSize).toBe(
    barSymbolSize(RELIANCE, '15m', barTitleWidth(411, 1, shown), 1),
  )
  expect(styleOf(symbolText()).fontSize).toBeLessThan(SIZE)
  await layOut(411, 1)
  expect(styleOf(symbolText()).fontSize).toBe(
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
