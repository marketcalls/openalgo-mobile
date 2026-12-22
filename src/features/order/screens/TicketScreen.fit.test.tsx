// A long option symbol in the order ticket's head shows whole, on a 360 dp phone and on a 320 dp
// one, at the OS font scale 1.0 and 1.3 (review 2026-12-22: the v3 head drew the symbol in the
// mono face at 18 on one line, cut at its tail, so BANKNIFTY30DEC2658000PE could lose its strike
// and its PE on the screen where the trader confirms the order). The symbol shrinks to fit beside
// the side, never under 13 dp; one that does not fit at 13 dp takes a second line. It is never cut.
// React Native 0.88 runs only the new architecture, whose layout never reads minimumFontScale, so
// the head reckons the size itself (src/ui/fitText.ts), and these tests read the size it passes.
// RNTL lays nothing out, so a text's width is reckoned from its glyphs' advances: every glyph of
// the mono face is 0.602 em (Menlo, measured with CoreText 2026-12-21; Android's monospace, Droid
// Sans Mono, is 0.600 em by its metrics).
import { fireEvent, render, screen } from '@testing-library/react-native'
import { Dimensions, StyleSheet } from 'react-native'
import type { Side } from '~/market/types'
import { OrderHead } from './TicketScreen'

const MONO_EM = 0.602
/** The symbol's size in the head, and its line. */
const SIZE = 18
const LINE = 28
/** The least the symbol is drawn at, in dp. */
const FLOOR = 13
/** Menlo's ascent and descent, in ems: a line under this would clip the glyphs. */
const MENLO_LINE_EM = 1.164

// The review's own, an MCX one, and the longest the head meets: a ten-letter underlying (an NSE
// index or stock) with a five-figure strike.
const SYMBOLS = [
  'BANKNIFTY30DEC2658000PE',
  'FINNIFTY30DEC2624150CE',
  'MIDCPNIFTY30DEC2613000PE',
  'CRUDEOILM19DEC2606500CE',
  'ULTRACEMCO30DEC2612000CE',
  'SENSEX30DEC2685000CE',
] as const
const SIDES: Side[] = ['BUY', 'SELL']
const CASES = SYMBOLS.flatMap((symbol) => SIDES.map((side) => [symbol, side] as const))
/** Longer than any symbol the head meets: it takes the floor and as many lines as it needs. */
const EXTREME = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789CE'

type Style = {
  fontSize: number
  lineHeight?: number
  width?: number
  gap?: number
  paddingLeft?: number
  paddingRight?: number
  paddingHorizontal?: number
}
type Node = { props: Record<string, unknown>; parent: Node | null }
const styleOf = (n: Node) => (StyleSheet.flatten(n.props.style as never) ?? {}) as Style
/** The OS font scale a text takes: the scale, bound by its own multiplier. */
const scaled = (n: Node, scale: number) =>
  Math.min(scale, (n.props.maxFontSizeMultiplier as number | undefined) || scale)
/** A mono text's width in dp, drawn at `size` dp. */
const monoWidth = (s: string, size: number) => [...s].length * MONO_EM * size

/** The window the head reads before it is laid out: `width` dp at the OS font scale `fontScale`. */
const mockWindow = (width: number, fontScale: number) =>
  jest.spyOn(Dimensions, 'get').mockImplementation(() => ({
    width,
    height: 740,
    scale: 3,
    fontScale,
  }))

afterEach(() => jest.restoreAllMocks())

const show = (symbol: string, side?: Side) =>
  render(<OrderHead side={side} exchange="NFO" symbol={symbol} onClose={jest.fn()} />)

const symbolNode = (symbol: string) => screen.getByText(symbol) as unknown as Node

/**
 * The line the side and the symbol share, on a `width` dp sheet (the form sheet spans the phone):
 * the head less its paddings, the gap before the close button and the button.
 */
const lineWidth = (width: number) => {
  const head = styleOf(screen.getByTestId('ticket-head') as unknown as Node)
  const close = styleOf(screen.getByTestId('ticket-close') as unknown as Node)
  return (
    width -
    (head.paddingLeft ?? head.paddingHorizontal ?? 0) -
    (head.paddingRight ?? head.paddingHorizontal ?? 0) -
    (head.gap ?? 0) -
    (close.width ?? 0)
  )
}

/** The room for the symbol: its line less the side word and the gap after it. */
const roomOf = (symbol: string, width: number, scale: number, side?: Side) => {
  const line = symbolNode(symbol).parent as Node
  if (!side) return lineWidth(width)
  const word = screen.getByTestId('ticket-head-side') as unknown as Node
  expect(word.parent).toBe(line)
  return (
    lineWidth(width) -
    (styleOf(line).gap ?? 0) -
    monoWidth(side, styleOf(word).fontSize * scaled(word, scale))
  )
}

/** Lays the head's line out at the width a `width` dp sheet gives it. */
const layOut = (symbol: string, width: number) =>
  fireEvent(symbolNode(symbol).parent as never, 'layout', {
    nativeEvent: { layout: { x: 0, y: 0, width: lineWidth(width), height: LINE } },
  })

/**
 * The symbol is whole: never cut, shrunk no further than it must and never under the floor, on one
 * line at the head's own line height when it fits, else on more lines at the floor, which hold it.
 */
const expectWhole = (symbol: string, room: number, scale: number, label: string) => {
  const sym = symbolNode(symbol)
  const s = styleOf(sym)
  const drawn = s.fontSize * scaled(sym, scale)
  // never cut: no line limit, no ellipsis, and the size is the head's own (React Native's shrink
  // to fit has no floor on the new architecture)
  expect([label, sym.props.numberOfLines]).toEqual([label, undefined])
  expect([label, sym.props.ellipsizeMode]).toEqual([label, undefined])
  expect([label, sym.props.adjustsFontSizeToFit]).toEqual([label, undefined])
  expect([label, sym.props.minimumFontScale]).toEqual([label, undefined])
  expect([label, s.fontSize <= SIZE]).toEqual([label, true])
  expect([label, drawn >= FLOOR - 1e-9]).toEqual([label, true])
  if (drawn > FLOOR + 1e-9) {
    // above the floor: all of it on one line, in the head's 28
    expect([label, monoWidth(symbol, drawn) <= room]).toEqual([label, true])
    expect([label, s.lineHeight]).toEqual([label, LINE])
  } else {
    // at the floor: on as many lines as it needs, none clipping its glyphs
    expect([label, (s.lineHeight ?? 0) >= s.fontSize * MENLO_LINE_EM]).toEqual([label, true])
  }
  return drawn
}

describe.each([360, 320])('the ticket head on a %s dp phone', (width) => {
  describe.each([1, 1.3])('at font scale %s', (scale) => {
    test.each(CASES)(
      '%s, %s: shown whole, its strike and its side in view',
      async (symbol, side) => {
        mockWindow(width, scale)
        await show(symbol, side)
        const room = roomOf(symbol, width, scale, side)
        // before the head is laid out it reckons from the window, after from its line: the same here
        expectWhole(symbol, room, scale, 'window')
        await layOut(symbol, width)
        expectWhole(symbol, room, scale, 'laid out')
      },
    )

    test('a symbol longer than any the head meets takes the floor and more lines, never cut', async () => {
      mockWindow(width, scale)
      await show(EXTREME, 'SELL')
      await layOut(EXTREME, width)
      const drawn = expectWhole(EXTREME, roomOf(EXTREME, width, scale, 'SELL'), scale, 'extreme')
      expect(drawn).toBeCloseTo(FLOOR, 6)
    })

    test('a symbol that fits keeps its 18 on its one line', async () => {
      mockWindow(width, scale)
      await show('RELIANCE', 'BUY')
      await layOut('RELIANCE', width)
      const s = styleOf(symbolNode('RELIANCE'))
      expect([s.fontSize, s.lineHeight]).toEqual([SIZE, LINE])
    })

    test('a ticket that cannot trade names no side: the symbol takes the whole line', async () => {
      mockWindow(width, scale)
      await show('MIDCPNIFTY30DEC2613000PE')
      await layOut('MIDCPNIFTY30DEC2613000PE', width)
      expect(screen.queryByTestId('ticket-head-side')).toBeNull()
      expectWhole(
        'MIDCPNIFTY30DEC2613000PE',
        roomOf('MIDCPNIFTY30DEC2613000PE', width, scale),
        scale,
        'no side',
      )
    })
  })

  test('the size follows the line it is laid out in, not the window', async () => {
    mockWindow(width, 1)
    const symbol = 'BANKNIFTY30DEC2658000PE'
    await show(symbol, 'SELL')
    const line = symbolNode(symbol).parent as never
    // a tablet's wide sheet: all of it at 18
    await fireEvent(line, 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 600, height: LINE } },
    })
    expect(styleOf(symbolNode(symbol)).fontSize).toBe(SIZE)
    // a narrow one: down to the floor, and more lines
    await fireEvent(line, 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 150, height: LINE } },
    })
    expect(styleOf(symbolNode(symbol)).fontSize).toBeCloseTo(FLOOR, 6)
    expect(symbolNode(symbol).props.numberOfLines).toBeUndefined()
  })
})

// The sizes the head reaches, the side SELL (the longer word, so the least room): in sp as the
// style takes them, and in dp as drawn. The figures are the estimate's (0.602 em a glyph, 3% and
// 2 dp spare); "2" marks a symbol at the floor that takes a second line.
describe('the sizes the head reaches beside SELL', () => {
  test.each([
    // width, font scale, symbol, sp, dp, lines
    [360, 1, 'BANKNIFTY30DEC2658000PE', 16.22, 16.22, 1],
    [360, 1, 'FINNIFTY30DEC2624150CE', 16.96, 16.96, 1],
    [360, 1, 'MIDCPNIFTY30DEC2613000PE', 15.55, 15.55, 1],
    [360, 1, 'CRUDEOILM19DEC2606500CE', 16.22, 16.22, 1],
    [360, 1.3, 'BANKNIFTY30DEC2658000PE', 11.76, 15.28, 1],
    [360, 1.3, 'FINNIFTY30DEC2624150CE', 12.29, 15.98, 1],
    [360, 1.3, 'MIDCPNIFTY30DEC2613000PE', 11.27, 14.65, 1],
    [360, 1.3, 'CRUDEOILM19DEC2606500CE', 11.76, 15.28, 1],
    [320, 1, 'BANKNIFTY30DEC2658000PE', 13.42, 13.42, 1],
    [320, 1, 'FINNIFTY30DEC2624150CE', 14.03, 14.03, 1],
    [320, 1, 'MIDCPNIFTY30DEC2613000PE', 13, 13, 2],
    [320, 1, 'CRUDEOILM19DEC2606500CE', 13.42, 13.42, 1],
    [320, 1.3, 'BANKNIFTY30DEC2658000PE', 10, 13, 2],
    [320, 1.3, 'FINNIFTY30DEC2624150CE', 10.04, 13.05, 1],
    [320, 1.3, 'MIDCPNIFTY30DEC2613000PE', 10, 13, 2],
    [320, 1.3, 'CRUDEOILM19DEC2606500CE', 10, 13, 2],
  ] as const)(
    '%s dp at %s: %s at %s sp, %s dp, %s line(s)',
    async (width, scale, symbol, sp, dp, lines) => {
      mockWindow(width, scale)
      await show(symbol, 'SELL')
      await layOut(symbol, width)
      const s = styleOf(symbolNode(symbol))
      expect(s.fontSize).toBeCloseTo(sp, 1)
      expect(s.fontSize * scale).toBeCloseTo(dp, 1)
      expect(s.lineHeight === LINE ? 1 : 2).toBe(lines)
    },
  )
})
