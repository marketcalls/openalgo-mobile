// A long option symbol on the chart's overlay line keeps its strike and its CE or PE on a 360 dp
// phone at the OS font scale 1.0 and 1.3 (review 2026-12-21: the symbol was cut at its tail, so
// BANKNIFTY30DEC2658000PE could lose its strike and its PE on the screen that places an order in
// one tap). The symbol shrinks to fit, and only past the least size it may take is it cut, in the
// middle, never at the tail.
// RNTL lays nothing out, so a text's width is reckoned from its glyphs' advances: every glyph of
// the mono face is 0.602 em (Menlo, measured with CoreText 2026-12-21; Android's monospace, Droid
// Sans Mono, is 0.600 em by its metrics).
import { render, screen } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import { ChartOverlay } from './ChartOverlay'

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

describe.each([1, 1.3])('the overlay line at 360 dp and font scale %s', (scale) => {
  test.each(CASES)(
    '%s on %s: shown whole, its strike and its side in view',
    async (symbol, exchange) => {
      await render(
        <ChartOverlay
          inst={{ exchange, symbol }}
          priced={false}
          mode="unknown"
          oneTap={null}
          onBack={jest.fn()}
        />,
      )
      const sym = screen.getByTestId('chart-overlay-symbol') as unknown as Node
      const exch = screen.getByText(exchange) as unknown as Node
      const head = sym.parent as Node
      expect(exch.parent).toBe(head)

      // one line; past its least size it is cut in the middle, never at the tail, and down to it it
      // shrinks to fit
      expect(sym.props.numberOfLines).toBe(1)
      expect(sym.props.ellipsizeMode).toBe('middle')
      expect(sym.props.adjustsFontSizeToFit).toBe(true)
      const least = sym.props.minimumFontScale as number

      // the space beside Back: the line's width, less Back's column and the exchange after it
      const wrap = styleOf(screen.getByTestId('chart-overlay') as unknown as Node)
      const ex = styleOf(exch)
      const space =
        WIDTH -
        (wrap.left ?? 0) -
        (wrap.right ?? 0) -
        (wrap.paddingLeft ?? 0) -
        (styleOf(head).paddingLeft ?? 0) -
        (ex.paddingLeft ?? 0) -
        monoWidth(exchange, ex.fontSize * scaled(exch, scale))

      // at the least size it may take, the whole symbol fits: nothing of it is cut
      const size = styleOf(sym).fontSize * scaled(sym, scale)
      const fit = Math.min(1, space / monoWidth(symbol, size))
      expect([symbol, least <= fit]).toEqual([symbol, true])
      // and the size it shrinks to still reads
      expect(size * fit).toBeGreaterThanOrEqual(FLOOR)
    },
  )
})
