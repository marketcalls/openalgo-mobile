import { render, screen } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import { toneColors } from './Badge'
import { contrastRatio } from './contrast'
import { StatusBadges } from './StatusBadges'
import { buildTheme, useTheme } from './theme'
import { tokens } from './v3-tokens'

jest.mock('./theme', () => {
  const actual = jest.requireActual('./theme')
  return { ...actual, useTheme: jest.fn(() => actual.buildTheme('dark')) }
})

const mockedTheme = jest.mocked(useTheme)
const bgOf = (el: { props: { style?: unknown } }) =>
  (StyleSheet.flatten(el.props.style as never) as { backgroundColor?: string }).backgroundColor

describe.each(['dark', 'light'] as const)('View only badge (%s)', (scheme) => {
  beforeEach(() => mockedTheme.mockReturnValue(buildTheme(scheme)))

  test('drawn in the warning tone, after the broker badge and before the mode (design 8.5)', async () => {
    await render(
      <StatusBadges
        transport="http"
        feed="polling"
        brokerSession="logged_out"
        analyzer="live"
        viewOnly
      />,
    )
    const badge = screen.getByTestId('badge-view-only')
    expect(badge).toHaveTextContent('View only')
    // status, not BUY/SELL or the order-safety red (ux-bar G7)
    expect(bgOf(badge)).toBe(buildTheme(scheme).status.warning)
    const order = screen.getAllByTestId(/^(badge-|mode-badge)/).map((n) => n.props.testID)
    expect(order).toEqual([
      'badge-http',
      'badge-polling',
      'badge-broker',
      'badge-view-only',
      'mode-badge',
    ])
    // still one mode badge (G16)
    expect(screen.getAllByText('LIVE')).toHaveLength(1)
  })

  test('absent unless the sign-in is view only, and it stays with mode={false}', async () => {
    const { rerender } = await render(
      <StatusBadges transport="https" feed="live" brokerSession="active" analyzer="analyze" />,
    )
    expect(screen.queryByTestId('badge-view-only')).toBeNull()
    await rerender(
      <StatusBadges
        transport="https"
        feed="live"
        brokerSession="active"
        analyzer="analyze"
        viewOnly={false}
      />,
    )
    expect(screen.queryByTestId('badge-view-only')).toBeNull()
    await rerender(
      <StatusBadges
        transport="https"
        feed="live"
        brokerSession="active"
        analyzer="analyze"
        mode={false}
        viewOnly
      />,
    )
    expect(screen.getByTestId('badge-view-only')).toBeOnTheScreen()
    expect(screen.queryByTestId('mode-badge')).toBeNull()
  })
})

// ux-bar G9: a badge in a dense line (the chart's overlay) grows with the OS font only so far.
test('maxFontSizeMultiplier bounds every badge label; unset, a label grows as any text does', async () => {
  const all = (scale?: number) => (
    <StatusBadges
      transport="http"
      feed="polling"
      brokerSession="logged_out"
      analyzer="analyze"
      viewOnly
      maxFontSizeMultiplier={scale}
    />
  )
  const labels = () =>
    ['Not encrypted', 'Polling', 'Broker logged out', 'View only', 'ANALYZE'].map(
      (label) => screen.getByText(label).props.maxFontSizeMultiplier,
    )
  const { rerender } = await render(all(1.3))
  expect(labels()).toEqual([1.3, 1.3, 1.3, 1.3, 1.3])
  await rerender(all())
  expect(labels()).toEqual([undefined, undefined, undefined, undefined, undefined])
})

// LIVE is red on every screen: the chart's overlay line and the option chain's header draw it in
// these same colours (their look tests hold them to the Badge's danger tone). Review 2026-12-21:
// the white word on Live dark's red (#ff5e5e) read 2.99:1, so the word is the v3 on-fill colour,
// as on the v3 solid loss Tag and the destructive Button.
describe.each(['dark', 'light'] as const)('the LIVE badge (%s)', (scheme) => {
  beforeEach(() => mockedTheme.mockReturnValue(buildTheme(scheme)))

  test("drawn in the Badge's danger tone, the loss fill, its word on-fill at 4.5:1 or more", async () => {
    await render(
      <StatusBadges transport="https" feed="live" brokerSession="active" analyzer="live" />,
    )
    const danger = toneColors('danger', buildTheme(scheme))
    const roles = tokens.roles[scheme]
    expect(danger).toEqual({ bg: roles.loss, fg: roles.onFill })
    expect(bgOf(screen.getByTestId('mode-badge'))).toBe(danger.bg)
    expect(screen.getByText('LIVE')).toHaveStyle({ color: danger.fg })
    expect(contrastRatio(danger.fg, danger.bg)).toBeGreaterThanOrEqual(4.5)
  })
})
