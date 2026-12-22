// The inks a strike row draws on each half's ground (review 2026-12-22): an in-the-money half is on
// the warm warning soft fill, where text 3 reads under 4.5:1 (Live light 4.41, Live dark 3.55), so a
// missing Greek and a flat change take text 2 there; out of the money they keep text 3.
import { render, screen, within } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import type { ChainPricing } from '~/market/options/live'
import type { ChainLeg } from '~/market/options/schemas'
import type { ChainView, LadderRow } from '../model'
import { StrikeRow, strikeRowLook } from './StrikeRow'

jest.mock('~/core/services/services', () => {
  const { createTickStore } = jest.requireActual('~/core/realtime/tickStore')
  const store = createTickStore((fn: () => void) => fn(), { evictAfterMs: 0 })
  return {
    ...jest.requireActual('~/core/services/services'),
    useServices: () => ({ store }),
  }
})

const STRIKE = 24550

/** A leg the server priced at its previous close (a flat day) and sent without Greeks. */
const flatLeg = (symbol: string): ChainLeg => ({
  symbol,
  label: '',
  ltp: 120.5,
  bid: 120.45,
  ask: 120.55,
  bid_qty: 75,
  ask_qty: 75,
  open: 120.5,
  high: 120.5,
  low: 120.5,
  prev_close: 120.5,
  volume: 1000,
  oi: 250_000,
  lotsize: 75,
  tick_size: 0.05,
  implied_volatility: undefined,
  delta: undefined,
  gamma: undefined,
  theta: undefined,
  vega: undefined,
})

/** The ATM strike's row with its call in the money and its put out of it. */
const row = (): LadderRow =>
  ({
    kind: 'row',
    row: { strike: STRIKE, ce: flatLeg('NIFTY02DEC2624550CE'), pe: flatLeg('NIFTY02DEC2624550PE') },
    atm: true,
    ceItm: true,
    peItm: false,
  }) as unknown as LadderRow

const draw = (view: ChainView) =>
  render(
    <StrikeRow
      item={row()}
      underlying="NIFTY"
      optionsExchange="NFO"
      view={view}
      greeks={['iv', 'delta']}
      pricing={null as ChainPricing | null}
      feeding={false}
      stale={false}
      maxOi={{ ce: 250_000, pe: 250_000 }}
      height={52}
      reduceMotion
      onLeg={jest.fn()}
    />,
  )

const inkOf = (half: string, words: string | RegExp) =>
  within(screen.getByTestId(half))
    .getAllByText(words)
    .map((n) => StyleSheet.flatten(n.props.style).color)

describe('a strike row on the warm in-the-money fill', () => {
  // the theme's look when no provider sets one
  const look = strikeRowLook('dark')

  test('a missing Greek is in text 2 in the money, text 3 out of it', async () => {
    await draw('greeks')
    expect(StyleSheet.flatten(screen.getByTestId('oc-ce-ATM').props.style).backgroundColor).toBe(
      look.warningSoft,
    )
    expect(StyleSheet.flatten(screen.getByTestId('oc-pe-ATM').props.style).backgroundColor).toBe(
      'transparent',
    )
    expect(inkOf('oc-ce-ATM', '–')).toEqual([look.text2, look.text2])
    expect(inkOf('oc-pe-ATM', '–')).toEqual([look.text3, look.text3])
  })

  test('a flat change is in text 2 in the money, text 3 out of it', async () => {
    await draw('price')
    expect(inkOf('oc-ce-ATM', '0.00%')).toEqual([look.text2])
    expect(inkOf('oc-pe-ATM', '0.00%')).toEqual([look.text3])
    // the LTP and the OI keep their inks on either half
    expect(StyleSheet.flatten(screen.getByTestId(`oc-ce-ltp-${STRIKE}`).props.style).color).toBe(
      look.text,
    )
    expect(StyleSheet.flatten(screen.getByTestId(`oc-ce-oi-${STRIKE}`).props.style).color).toBe(
      look.text2,
    )
  })
})
