// A long option symbol shows whole on the GTT ticket and in the GTT book, on a 360 dp phone and
// on a 320 dp one, at the OS font scale 1.0 and 1.3 (review 2026-12-22: both drew it on one line,
// cut at its tail, so a 24-letter option symbol could lose its strike and its CE or PE).
// - The ticket's contract: the symbol in the mono face, as the board sets it and as the order
//   ticket's head draws it, at 18; it shrinks to fit, never under 13 dp, and one that does not fit
//   at 13 dp takes a second line. It is never cut.
// - The GTT book's row: the symbol in the sans face, which the mono estimate cannot size, takes a
//   second line rather than be cut.
// RNTL lays nothing out, so a text's width is reckoned from its glyphs' advances: every glyph of
// the mono face is 0.602 em (Menlo, CoreText; Android's monospace is 0.600 em).
import { fireEvent, render, screen } from '@testing-library/react-native'
import { Dimensions, Platform, StyleSheet } from 'react-native'
import type { GttRow as Row } from '~/market/gtt/schemas'
import { GttRow } from '../components/GttRow'
import { ContractTitle } from './GttTicketScreen'

const MONO_EM = 0.602
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })
const SIZE = 18
const LINE = 28
/** The least the symbol is drawn at, in dp. */
const FLOOR = 13
/** The sheet's 16 dp at each side of the contract (its own and the refusal's section). */
const INSET = 16

const SYMBOLS = [
  'BANKNIFTY30DEC2658000PE',
  'FINNIFTY30DEC2624150CE',
  'MIDCPNIFTY30DEC2613000PE',
  'CRUDEOILM19DEC2606500CE',
  'ULTRACEMCO30DEC2612000CE',
] as const

type Style = { fontSize: number; fontFamily?: string; lineHeight?: number }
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

const symbolNode = (symbol: string) => screen.getByText(symbol) as unknown as Node

describe.each([360, 320])('the GTT ticket contract on a %s dp phone', (width) => {
  describe.each([1, 1.3])('at font scale %s', (scale) => {
    test.each(SYMBOLS)('%s: shown whole in the mono face', async (symbol) => {
      mockWindow(width, scale)
      await render(<ContractTitle exchange="NFO" symbol={symbol} name="NIFTY" />)
      const room = width - 2 * INSET
      for (const phase of ['window', 'laid out']) {
        if (phase === 'laid out') {
          await fireEvent(symbolNode(symbol).parent as never, 'layout', {
            nativeEvent: { layout: { x: 0, y: 0, width: room, height: 46 } },
          })
        }
        const sym = symbolNode(symbol)
        const s = styleOf(sym)
        const drawn = s.fontSize * scaled(sym, scale)
        expect([phase, s.fontFamily]).toEqual([phase, MONO_FONT])
        expect([phase, sym.props.numberOfLines]).toEqual([phase, undefined])
        expect([phase, sym.props.ellipsizeMode]).toEqual([phase, undefined])
        expect([phase, s.fontSize <= SIZE]).toEqual([phase, true])
        expect([phase, drawn >= FLOOR - 1e-9]).toEqual([phase, true])
        // the contract has the whole line: every one of these fits on it above the floor
        expect([phase, monoWidth(symbol, drawn) <= room]).toEqual([phase, true])
        expect([phase, s.lineHeight]).toEqual([phase, LINE])
      }
    })
  })

  test('a symbol longer than any it meets takes the floor and more lines, never cut', async () => {
    mockWindow(width, 1.3)
    const symbol = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789ABCDEFGHIJCE'
    await render(<ContractTitle exchange="NFO" symbol={symbol} />)
    const sym = symbolNode(symbol)
    expect(styleOf(sym).fontSize * 1.3).toBeCloseTo(FLOOR, 6)
    expect(sym.props.numberOfLines).toBeUndefined()
  })
})

// The sizes the contract reaches, in sp and as drawn: at 1.0 every one keeps its 18.
describe('the sizes the GTT contract reaches', () => {
  test.each([
    [360, 1, 'MIDCPNIFTY30DEC2613000PE', 18, 18],
    [360, 1.3, 'BANKNIFTY30DEC2658000PE', 17.58, 22.86],
    [360, 1.3, 'MIDCPNIFTY30DEC2613000PE', 16.85, 21.91],
    [320, 1, 'MIDCPNIFTY30DEC2613000PE', 18, 18],
    [320, 1.3, 'BANKNIFTY30DEC2658000PE', 15.43, 20.05],
    [320, 1.3, 'MIDCPNIFTY30DEC2613000PE', 14.78, 19.22],
  ] as const)('%s dp at %s: %s at %s sp, %s dp', async (width, scale, symbol, sp, dp) => {
    mockWindow(width, scale)
    await render(<ContractTitle exchange="NFO" symbol={symbol} />)
    const s = styleOf(symbolNode(symbol))
    expect(s.fontSize).toBeCloseTo(sp, 1)
    expect(s.fontSize * scale).toBeCloseTo(dp, 1)
  })
})

describe('the GTT book row', () => {
  const gtt = (symbol: string): Row => ({
    triggerId: '1001',
    type: 'OCO',
    status: 'triggered',
    symbol,
    exchange: 'NFO',
    triggers: [95, 140],
    legs: [
      { action: 'SELL', quantity: 30, price: 94, pricetype: 'LIMIT', product: 'NRML' },
      { action: 'SELL', quantity: 30, price: 141, pricetype: 'LIMIT', product: 'NRML' },
    ],
    createdAt: '2026-12-22 09:30:00',
    expiresAt: '2027-12-22 09:30:00',
  })

  test.each(SYMBOLS)('%s takes a second line rather than be cut', async (symbol) => {
    await render(
      <GttRow
        row={gtt(symbol)}
        meta={{ tick: 0.05, lots: true, lotsize: 30 }}
        expanded={false}
        onPress={jest.fn()}
      />,
    )
    const sym = symbolNode(symbol)
    expect(sym.props.numberOfLines).toBeUndefined()
    expect(sym.props.ellipsizeMode).toBeUndefined()
  })
})
