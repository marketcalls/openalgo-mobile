// The ATM strike in full inside its mark on a 360 dp phone at the OS font scale 1.0 and 1.3
// (review 2026-12-21: the ATM row must stand out, so its strike cell takes a 1 dp accent edge,
// which the strike's figure must still clear). The strike column is 76 dp at any width; the row is
// rowHeight(scale) over its 1 dp rule.
// RNTL lays nothing out, so a text's width is reckoned from its glyphs' advances: every glyph of
// the mono face is 0.602 em (Menlo regular and bold, 1233 of 2048 units by the font's metrics;
// Android's monospace, Droid Sans Mono, is 1229 of 2048, 0.600 em).
import { render, screen } from '@testing-library/react-native'
import { Dimensions, StyleSheet } from 'react-native'
import type { ChainPricing } from '~/market/options/live'
import { fmtStrike } from '~/ui/format'
import type { LadderRow } from '../model'
import { MAX_SCALE, rowHeight, STRIKE_WIDTH, StrikeRow } from './StrikeRow'

jest.mock('~/core/services/services', () => {
  const { createTickStore } = jest.requireActual('~/core/realtime/tickStore')
  const store = createTickStore((fn: () => void) => fn(), { evictAfterMs: 0 })
  return {
    ...jest.requireActual('~/core/services/services'),
    useServices: () => ({ store }),
  }
})

const MONO_EM = 0.602
const WIDTH = 360

/** The ladder's index strikes: NIFTY (the screen's fixture), BANKNIFTY and SENSEX. */
const STRIKES = [24550, 59900, 85000]

type Style = {
  fontSize: number
  lineHeight: number
  width?: number
  borderWidth?: number
}

const atmRow = (strike: number): LadderRow =>
  ({
    kind: 'row',
    row: { strike, ce: null, pe: null },
    atm: true,
    ceItm: false,
    peItm: false,
  }) as unknown as LadderRow

describe.each([1, 1.3])('the ATM strike at 360 dp and font scale %s', (scale) => {
  beforeEach(() => {
    jest.spyOn(Dimensions, 'get').mockImplementation(() => ({
      width: WIDTH,
      height: 740,
      scale: 3,
      fontScale: scale,
    }))
  })
  afterEach(() => jest.restoreAllMocks())

  test.each(STRIKES)('%s is in full inside its marked cell', async (strike) => {
    const height = rowHeight(scale)
    await render(
      <StrikeRow
        item={atmRow(strike)}
        underlying="NIFTY"
        optionsExchange="NFO"
        view="price"
        greeks={['iv', 'delta']}
        pricing={null as ChainPricing | null}
        feeding={false}
        stale={false}
        maxOi={{ ce: 0, pe: 0 }}
        height={height}
        reduceMotion
        onLeg={jest.fn()}
      />,
    )
    const label = fmtStrike(strike)
    const text = screen.getByText(label)
    let cell = text.parent
    while (cell && cell.type !== 'View') cell = cell.parent
    if (!cell) throw new Error('no strike cell')
    const box = StyleSheet.flatten(cell.props.style) as unknown as Style
    const type = StyleSheet.flatten(text.props.style) as unknown as Style
    const edge = box.borderWidth ?? 0
    // the mark is drawn, inside the strike's column
    expect(edge).toBe(1)
    expect(box.width).toBe(STRIKE_WIDTH)
    // the figure clears the edge each side, at the size the OS font draws it
    const drawn = Math.min(scale, MAX_SCALE)
    const figure = label.length * MONO_EM * type.fontSize * drawn
    expect([label, figure <= STRIKE_WIDTH - 2 * edge]).toEqual([label, true])
    // and its line fits inside the edge above and below, over the row's 1 dp rule
    expect(type.lineHeight * drawn).toBeLessThanOrEqual(height - 1 - 2 * edge)
    // a wider strike shrinks rather than clips, as before the mark
    expect(text.props.numberOfLines).toBe(1)
    expect(text.props.adjustsFontSizeToFit).toBe(true)
  })
})
