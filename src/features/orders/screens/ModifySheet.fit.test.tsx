// A long option symbol in the modify sheet's head shows whole, on a 360 dp phone and on a 320 dp
// one, at the OS font scale 1.0 and 1.3: the head takes the order ticket's (the side and the symbol
// in mono 18 on one line), which cut a long symbol at its tail at 1.3, hiding the strike and the CE
// or PE of the order being changed (review 2026-12-22). The symbol shrinks to fit beside the side,
// never under 13 dp; one that does not fit at 13 dp takes a second line. It is never cut.
// RNTL lays nothing out, so a text's width is reckoned from its glyphs' advances: every glyph of
// the mono face is 0.602 em (Menlo, CoreText; Android's monospace is 0.600 em).
import { fireEvent, render, screen } from '@testing-library/react-native'
import { Dimensions, StyleSheet } from 'react-native'
import type { OrderRow } from '~/market/books/schemas'
import type { Side } from '~/market/types'
import { ModifyHead } from './ModifySheet'

const MONO_EM = 0.602
const SIZE = 18
const LINE = 28
/** The least the symbol is drawn at, in dp. */
const FLOOR = 13
/** Menlo's ascent and descent, in ems: a line under this would clip the glyphs. */
const MENLO_LINE_EM = 1.164

const SYMBOLS = [
  'BANKNIFTY30DEC2658000PE',
  'FINNIFTY30DEC2624150CE',
  'MIDCPNIFTY30DEC2613000PE',
  'CRUDEOILM19DEC2606500CE',
  'ULTRACEMCO30DEC2612000CE',
] as const
const CASES = SYMBOLS.flatMap((symbol) =>
  (['BUY', 'SELL'] as const).map((side) => [symbol, side] as const),
)

type Style = {
  fontSize: number
  lineHeight?: number
  gap?: number
  paddingLeft?: number
  paddingRight?: number
  paddingHorizontal?: number
}
type Node = { props: Record<string, unknown>; parent: Node | null }
const styleOf = (n: Node) => (StyleSheet.flatten(n.props.style as never) ?? {}) as Style
const scaled = (n: Node, scale: number) =>
  Math.min(scale, (n.props.maxFontSizeMultiplier as number | undefined) || scale)
const monoWidth = (s: string, size: number) => [...s].length * MONO_EM * size

const mockWindow = (width: number, fontScale: number) =>
  jest.spyOn(Dimensions, 'get').mockImplementation(() => ({
    width,
    height: 740,
    scale: 3,
    fontScale,
  }))

afterEach(() => jest.restoreAllMocks())

const row = (symbol: string, action: Side) =>
  ({
    orderid: '250408000989443',
    symbol,
    exchange: symbol.startsWith('CRUDE') ? 'MCX' : 'NFO',
    action,
    product: 'NRML',
    pricetype: 'LIMIT',
    quantity: 30,
    price: 120.5,
    trigger_price: 0,
    timestamp: '08-Apr-2025 13:58:03',
    status: 'open',
    placedAt: null,
  }) as unknown as OrderRow

const symbolNode = (symbol: string) => screen.getByText(symbol) as unknown as Node

/** The line the side and the symbol share on a `width` dp sheet: the head less its paddings. */
const lineWidth = (width: number) => {
  const head = styleOf(screen.getByTestId('modify-head') as unknown as Node)
  return (
    width -
    (head.paddingLeft ?? head.paddingHorizontal ?? 0) -
    (head.paddingRight ?? head.paddingHorizontal ?? 0)
  )
}

const roomOf = (symbol: string, width: number, scale: number) => {
  const line = symbolNode(symbol).parent as Node
  const word = screen.getByTestId('modify-head-side') as unknown as Node
  expect(word.parent).toBe(line)
  const side = String(word.props.children)
  return (
    lineWidth(width) -
    (styleOf(line).gap ?? 0) -
    monoWidth(side, styleOf(word).fontSize * scaled(word, scale))
  )
}

const expectWhole = (symbol: string, room: number, scale: number, label: string) => {
  const sym = symbolNode(symbol)
  const s = styleOf(sym)
  const drawn = s.fontSize * scaled(sym, scale)
  expect([label, sym.props.numberOfLines]).toEqual([label, undefined])
  expect([label, sym.props.ellipsizeMode]).toEqual([label, undefined])
  expect([label, sym.props.adjustsFontSizeToFit]).toEqual([label, undefined])
  expect([label, s.fontSize <= SIZE]).toEqual([label, true])
  expect([label, drawn >= FLOOR - 1e-9]).toEqual([label, true])
  if (drawn > FLOOR + 1e-9) {
    expect([label, monoWidth(symbol, drawn) <= room]).toEqual([label, true])
    expect([label, s.lineHeight]).toEqual([label, LINE])
  } else {
    expect([label, (s.lineHeight ?? 0) >= s.fontSize * MENLO_LINE_EM]).toEqual([label, true])
  }
}

describe.each([360, 320])('the modify head on a %s dp phone', (width) => {
  describe.each([1, 1.3])('at font scale %s', (scale) => {
    test.each(CASES)(
      '%s, %s: shown whole, its strike and its side in view',
      async (symbol, side) => {
        mockWindow(width, scale)
        await render(<ModifyHead row={row(symbol, side)} />)
        const room = roomOf(symbol, width, scale)
        expectWhole(symbol, room, scale, 'window')
        await fireEvent(symbolNode(symbol).parent as never, 'layout', {
          nativeEvent: { layout: { x: 0, y: 0, width: lineWidth(width), height: LINE } },
        })
        expectWhole(symbol, room, scale, 'laid out')
      },
    )
  })
})

// The sizes the head reaches beside SELL, in sp and as drawn: it has no close button, so at 1.0 a
// 24-letter symbol keeps its 18 even on a 320 dp phone.
describe('the sizes the modify head reaches beside SELL', () => {
  test.each([
    [360, 1, 'MIDCPNIFTY30DEC2613000PE', 18, 18],
    [360, 1.3, 'BANKNIFTY30DEC2658000PE', 13.91, 18.09],
    [360, 1.3, 'MIDCPNIFTY30DEC2613000PE', 13.33, 17.33],
    [320, 1, 'MIDCPNIFTY30DEC2613000PE', 15.55, 15.55],
    [320, 1.3, 'BANKNIFTY30DEC2658000PE', 11.76, 15.28],
    [320, 1.3, 'MIDCPNIFTY30DEC2613000PE', 11.27, 14.65],
  ] as const)('%s dp at %s: %s at %s sp, %s dp', async (width, scale, symbol, sp, dp) => {
    mockWindow(width, scale)
    await render(<ModifyHead row={row(symbol, 'SELL')} />)
    await fireEvent(symbolNode(symbol).parent as never, 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: lineWidth(width), height: LINE } },
    })
    const s = styleOf(symbolNode(symbol))
    expect(s.fontSize).toBeCloseTo(sp, 1)
    expect(s.fontSize * scale).toBeCloseTo(dp, 1)
  })
})
