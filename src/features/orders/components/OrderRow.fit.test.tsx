// A long option symbol shows whole in an order-book row and a trade row, on a 360 dp phone and on
// a 320 dp one, at the OS font scale 1.0 and 1.3 (review 2026-12-22: the rows drew the symbol in
// mono 14 on one line beside the exchange, ahead of the status pill or the time, cut at its tail;
// beside "Trigger pending" BANKNIFTY30DEC2658000PE lost its strike and its PE even at 1.0). The
// symbol shrinks to fit, never under 12 dp (the figures' own size under it); one that does not fit
// at 12 dp takes a second line. It is never cut, and the exchange stays beside it.
// RNTL lays nothing out, so a text's width is reckoned from its glyphs' advances: every glyph of
// the mono face is 0.602 em (Menlo, CoreText; Android's monospace is 0.600 em). The pill's word is
// in the sans face, which the row cannot reckon: the row takes its room from its laid-out name.
import { fireEvent, render, screen } from '@testing-library/react-native'
import { Dimensions, StyleSheet } from 'react-native'
import type { OrderRow as Order, TradeRow as Trade } from '~/market/books/schemas'
import { OrderRow } from './OrderRow'
import { TradeRow } from './TradeRow'

const MONO_EM = 0.602
const SIZE = 14
const LINE = 20
/** The least the symbol is drawn at, in dp. */
const FLOOR = 12
/** Menlo's ascent and descent, in ems: a line under this would clip the glyphs. */
const MENLO_LINE_EM = 1.164
/** The row's 16 dp at each side, and the 8 dp gap before the pill or the time. */
const ROW_INSET = 16
const GAP = 8

const SYMBOLS = [
  'BANKNIFTY30DEC2658000PE',
  'FINNIFTY30DEC2624150CE',
  'MIDCPNIFTY30DEC2613000PE',
  'CRUDEOILM19DEC2606500CE',
  'ULTRACEMCO30DEC2612000CE',
] as const
const STATUSES = ['open', 'complete', 'cancelled', 'trigger pending'] as const

type Style = { fontSize: number; lineHeight?: number; gap?: number }
type Node = { props: Record<string, unknown>; parent: Node | null; children: unknown[] }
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

const exchangeOf = (symbol: string) => (symbol.startsWith('CRUDE') ? 'MCX' : 'NFO')

const order = (symbol: string, status: string) =>
  ({
    orderid: '250408000989443',
    symbol,
    exchange: exchangeOf(symbol),
    action: 'SELL',
    product: 'NRML',
    pricetype: 'SL',
    quantity: 30,
    price: 120.5,
    trigger_price: 121,
    timestamp: '08-Apr-2025 13:58:03',
    status,
    placedAt: null,
  }) as unknown as Order

const trade = (symbol: string) =>
  ({
    orderid: '250408000989443',
    symbol,
    exchange: exchangeOf(symbol),
    action: 'BUY',
    product: 'NRML',
    quantity: 30,
    average_price: 120.5,
    trade_value: 3615,
    timestamp: '13:58:03',
  }) as unknown as Trade

const symbolNode = (symbol: string) => screen.getByText(symbol) as unknown as Node

/**
 * The status pill's width at `scale`: its 8 dp sides, 1 dp line, 6 dp dot and the 6 dp after it,
 * and its word in the sans face, taken wide (0.6 em a glyph).
 */
const pillWidth = (status: string, scale: number) =>
  2 * 8 + 2 + 6 + 6 + status.length * 0.6 * 12 * scale

/**
 * The room for the symbol in a name `nameWidth` wide: less the gap and the exchange after it, and
 * the gap that keeps the exchange 16 dp from the pill or the time, as before.
 */
const roomOf = (symbol: string, nameWidth: number, scale: number) => {
  const name = symbolNode(symbol).parent as Node
  const exchange = screen.getByText(exchangeOf(symbol)) as unknown as Node
  expect(exchange.parent).toBe(name)
  const gap = styleOf(name).gap ?? 0
  return (
    nameWidth -
    2 * gap -
    monoWidth(exchangeOf(symbol), styleOf(exchange).fontSize * scaled(exchange, scale))
  )
}

const expectWhole = (symbol: string, room: number, scale: number, label: string) => {
  const sym = symbolNode(symbol)
  const s = styleOf(sym)
  const drawn = s.fontSize * scaled(sym, scale)
  expect([label, sym.props.numberOfLines]).toEqual([label, undefined])
  expect([label, sym.props.ellipsizeMode]).toEqual([label, undefined])
  expect([label, s.fontSize <= SIZE]).toEqual([label, true])
  expect([label, drawn >= FLOOR - 1e-9]).toEqual([label, true])
  if (drawn > FLOOR + 1e-9) {
    expect([label, monoWidth(symbol, drawn) <= room]).toEqual([label, true])
    expect([label, s.lineHeight]).toEqual([label, LINE])
  } else {
    expect([label, (s.lineHeight ?? 0) >= s.fontSize * MENLO_LINE_EM]).toEqual([label, true])
  }
  return drawn
}

const layOut = (symbol: string, nameWidth: number) =>
  fireEvent(symbolNode(symbol).parent as never, 'layout', {
    nativeEvent: { layout: { x: 0, y: 0, width: nameWidth, height: LINE } },
  })

describe.each([360, 320])('an order-book row on a %s dp phone', (width) => {
  describe.each([1, 1.3])('at font scale %s', (scale) => {
    const cases = SYMBOLS.flatMap((symbol) => STATUSES.map((status) => [symbol, status] as const))
    test.each(cases)(
      '%s, %s: shown whole beside its exchange and status',
      async (symbol, status) => {
        mockWindow(width, scale)
        await render(
          <OrderRow
            row={order(symbol, status)}
            meta={undefined}
            expanded={false}
            onPress={jest.fn()}
          />,
        )
        // the name is what the row leaves beside the pill
        const nameWidth = width - 2 * ROW_INSET - GAP - pillWidth(status, scale)
        await layOut(symbol, nameWidth)
        expectWhole(symbol, roomOf(symbol, nameWidth, scale), scale, 'laid out')
      },
    )
  })
})

describe.each([360, 320])('a trade row on a %s dp phone', (width) => {
  describe.each([1, 1.3])('at font scale %s', (scale) => {
    test.each(SYMBOLS)('%s: shown whole beside its exchange and time', async (symbol) => {
      mockWindow(width, scale)
      await render(<TradeRow row={trade(symbol)} meta={undefined} />)
      // the time is mono too, so the window gives the row's name before it is laid out
      const time = screen.getByText('13:58:03') as unknown as Node
      const nameWidth =
        width -
        2 * ROW_INSET -
        GAP -
        monoWidth('13:58:03', styleOf(time).fontSize * scaled(time, scale))
      const room = roomOf(symbol, nameWidth, scale)
      expectWhole(symbol, room, scale, 'window')
      await layOut(symbol, nameWidth)
      expectWhole(symbol, room, scale, 'laid out')
    })
  })
})

// The sizes the rows reach, in sp and as drawn, on a name the width a 360 dp row leaves.
describe('the sizes the rows reach at 360 dp', () => {
  test.each([
    // status, font scale, symbol, sp, dp, lines
    ['open', 1, 'MIDCPNIFTY30DEC2613000PE', 14, 14, 1],
    ['complete', 1, 'BANKNIFTY30DEC2658000PE', 13.33, 13.33, 1],
    ['cancelled', 1, 'MIDCPNIFTY30DEC2613000PE', 12.29, 12.29, 1],
    ['trigger pending', 1, 'BANKNIFTY30DEC2658000PE', 12, 12, 2],
    ['open', 1.3, 'BANKNIFTY30DEC2658000PE', 10.98, 14.27, 1],
    ['complete', 1.3, 'FINNIFTY30DEC2624150CE', 9.37, 12.18, 1],
    ['trigger pending', 1.3, 'BANKNIFTY30DEC2658000PE', 9.23, 12, 2],
  ] as const)(
    '%s at %s: %s at %s sp, %s dp, %s line(s)',
    async (status, scale, symbol, sp, dp, lines) => {
      mockWindow(360, scale)
      await render(
        <OrderRow
          row={order(symbol, status)}
          meta={undefined}
          expanded={false}
          onPress={jest.fn()}
        />,
      )
      await layOut(symbol, 360 - 2 * ROW_INSET - GAP - pillWidth(status, scale))
      const s = styleOf(symbolNode(symbol))
      expect(s.fontSize).toBeCloseTo(sp, 1)
      expect(s.fontSize * scale).toBeCloseTo(dp, 1)
      expect(s.lineHeight === LINE ? 1 : 2).toBe(lines)
    },
  )
})
