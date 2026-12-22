// The chart's floating bar (design 2.3, 8.8): what it shows at 360 dp and above, how BUY and SELL
// keep the 0.2.0 double-fire guard, and that nothing in it can place an order before the page is
// ready or for an instrument that takes no orders (RF 3).
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react-native'
import { Dimensions, StyleSheet } from 'react-native'
import { ChartBar, type ChartBarProps, chartBarLook } from './components/ChartBar'
import { ORDER_COOLDOWN_MS } from './model/bar'

// The icon's tint comes through to the host View, so a compact control's colour can be read.
jest.mock('expo-symbols', () => {
  const { createElement } = require('react')
  const { View } = require('react-native')
  return {
    SymbolView: (p: { testID?: string; tintColor?: string }) =>
      createElement(View, { testID: p.testID, tintColor: p.tintColor }),
  }
})

let onTrade: jest.Mock
let onIndicators: jest.Mock
const props = (o: Partial<ChartBarProps> = {}): ChartBarProps => ({
  symbol: 'RELIANCE',
  interval: '5m',
  ready: true,
  trade: true,
  onIndicators,
  onTrade,
  ...o,
})

/** The window the bar lays itself out for. */
function windowOf(width: number, fontScale: number) {
  jest
    .spyOn(Dimensions, 'get')
    .mockImplementation(() => ({ width, height: 740, scale: 3, fontScale }))
}

/** The bar's host views with an id, in render order. */
const ids = () =>
  screen
    .getByTestId('chart-bar')
    .queryAll((n) => typeof n.props.testID === 'string')
    .map((n) => n.props.testID as string)

beforeEach(() => {
  jest.useFakeTimers({ now: 1_000_000 })
  onTrade = jest.fn()
  onIndicators = jest.fn()
  windowOf(360, 1)
})
afterEach(async () => {
  await cleanup()
  jest.useRealTimers()
  jest.restoreAllMocks()
})

test('at 360 dp Indicators is an icon named Indicators; at 412 dp and font 1.0 it has its word; BUY and SELL always do', async () => {
  const words = () => {
    const indicators = screen.getByRole('button', { name: 'Indicators' })
    expect(indicators.props.testID).toBe('chart-bar-indicators')
    expect(within(screen.getByTestId('chart-bar-buy')).getByText('BUY')).toBeTruthy()
    expect(within(screen.getByTestId('chart-bar-sell')).getByText('SELL')).toBeTruthy()
    return within(indicators).queryByText('Indicators') !== null
  }
  for (const [width, fontScale, word] of [
    [360, 1, false],
    [399, 1, false],
    [412, 1.3, false],
    [412, 1, true],
    [800, 1, true],
  ] as const) {
    windowOf(width, fontScale)
    await render(<ChartBar {...props()} />)
    expect([width, fontScale, words()]).toEqual([width, fontScale, word])
    await cleanup()
  }
})

test('nothing in the bar scrolls sideways; a divider keeps BUY and SELL apart from Indicators', async () => {
  windowOf(360, 1.3)
  await render(<ChartBar {...props()} />)
  const bar = screen.getByTestId('chart-bar')
  expect(bar.queryAll((n) => n.type === 'RCTScrollView')).toEqual([])
  expect(ids().filter((id) => id !== 'chart-bar-symbol' && id !== 'chart-bar-interval')).toEqual([
    'chart-bar-indicators',
    'chart-bar-divider',
    'chart-bar-buy',
    'chart-bar-sell',
  ])
  // the symbol truncates to one line; the interval is the page's, a dash until it says
  expect(screen.getByTestId('chart-bar-symbol').props.numberOfLines).toBe(1)
  expect(screen.getByTestId('chart-bar-symbol')).toHaveTextContent('RELIANCE')
  expect(screen.getByTestId('chart-bar-interval')).toHaveTextContent('5m')
  await screen.rerender(<ChartBar {...props({ interval: null })} />)
  expect(screen.getByTestId('chart-bar-interval')).toHaveTextContent('—')
  // without their handlers the symbol and the interval are text, and Draw and More are left out
  expect(
    within(bar)
      .getAllByRole('button')
      .map((n) => n.props.testID),
  ).toEqual(['chart-bar-indicators', 'chart-bar-buy', 'chart-bar-sell'])
  // the OS font grows the bar's words only so far (ux-bar G9)
  for (const id of ['chart-bar-symbol', 'chart-bar-interval']) {
    expect(screen.getByTestId(id).props.maxFontSizeMultiplier).toBe(1.3)
  }
  expect(
    within(screen.getByTestId('chart-bar-buy')).getByText('BUY').props.maxFontSizeMultiplier,
  ).toBe(1.3)
})

test('with every handler: symbol, interval, Draw, Indicators, BUY, SELL and More, in that order', async () => {
  const onSymbol = jest.fn()
  const onInterval = jest.fn()
  const onDraw = jest.fn()
  const onMore = jest.fn()
  await render(
    <ChartBar
      {...props({ onSymbol, onInterval, onDraw, onMore, drawing: true, interval: '15m' })}
    />,
  )
  expect(
    within(screen.getByTestId('chart-bar'))
      .getAllByRole('button')
      .map((n) => n.props.testID),
  ).toEqual([
    'chart-bar-symbol',
    'chart-bar-interval',
    'chart-bar-draw',
    'chart-bar-indicators',
    'chart-bar-buy',
    'chart-bar-sell',
    'chart-bar-more',
  ])
  // compact at 360 dp: Draw and More are icons with their names
  expect(screen.getByRole('button', { name: 'Draw' }).props.accessibilityState).toMatchObject({
    selected: true,
  })
  expect(screen.getByRole('button', { name: 'More' })).toBeTruthy()
  for (const [id, fn] of [
    ['chart-bar-symbol', onSymbol],
    ['chart-bar-interval', onInterval],
    ['chart-bar-draw', onDraw],
    ['chart-bar-more', onMore],
  ] as const) {
    await fireEvent.press(screen.getByTestId(id))
    expect([id, fn.mock.calls.length]).toEqual([id, 1])
  }
  expect(onTrade).not.toHaveBeenCalled()
})

test('Draw: an icon named Draw when compact; selected only as the page says', async () => {
  const onDraw = jest.fn()
  const draw = () => screen.getByRole('button', { name: 'Draw' })
  await render(<ChartBar {...props({ onDraw })} />)
  // 360 dp: its icon, with its name
  expect(draw().props.testID).toBe('chart-bar-draw')
  expect(within(draw()).queryByText('Draw')).toBeNull()
  for (const [drawing, selected] of [
    [undefined, false],
    [false, false],
    [true, true],
    [false, false],
  ] as const) {
    await screen.rerender(<ChartBar {...props({ onDraw, drawing })} />)
    expect([drawing, draw().props.accessibilityState]).toEqual([
      drawing,
      { disabled: false, selected },
    ])
  }
  // a press asks; it selects nothing until the page says so
  await fireEvent.press(draw())
  expect(onDraw).toHaveBeenCalledTimes(1)
  expect(draw().props.accessibilityState.selected).toBe(false)
  // nothing is asked of a page still building
  await screen.rerender(<ChartBar {...props({ onDraw, ready: false })} />)
  expect(draw().props.accessibilityState).toMatchObject({ disabled: true })
  await fireEvent.press(draw())
  expect(onDraw).toHaveBeenCalledTimes(1)
  await cleanup()
  // 412 dp at font 1.0: its word
  windowOf(412, 1)
  await render(<ChartBar {...props({ onDraw, drawing: true })} />)
  expect(within(draw()).getByText('Draw')).toBeTruthy()
  expect(draw().props.accessibilityState.selected).toBe(true)
  expect(onTrade).not.toHaveBeenCalled()
})

test("every control's target is 44 dp at least with its slop, however small its plate shows (ux-bar G4)", async () => {
  const onSymbol = jest.fn()
  const onInterval = jest.fn()
  const onDraw = jest.fn()
  const onMore = jest.fn()
  for (const [width, fontScale] of [
    [360, 1],
    [412, 1],
    [360, 1.3],
  ] as const) {
    windowOf(width, fontScale)
    await render(<ChartBar {...props({ onSymbol, onInterval, onDraw, onMore })} />)
    const buttons = within(screen.getByTestId('chart-bar')).getAllByRole('button')
    expect(buttons).toHaveLength(7)
    for (const b of buttons) {
      const s = StyleSheet.flatten(b.props.style)
      const slop = b.props.hitSlop
      expect([b.props.testID, s.minHeight + slop.top + slop.bottom >= 44]).toEqual([
        b.props.testID,
        true,
      ])
    }
    for (const id of ['chart-bar-draw', 'chart-bar-indicators', 'chart-bar-more']) {
      const s = StyleSheet.flatten(screen.getByTestId(id).props.style)
      const slop = screen.getByTestId(id).props.hitSlop
      expect([id, s.minWidth + slop.left + slop.right >= 44]).toEqual([id, true])
    }
    // BUY and SELL keep their 56 dp width, the fill covering it
    for (const id of ['chart-bar-buy', 'chart-bar-sell']) {
      expect(StyleSheet.flatten(screen.getByTestId(id).props.style).minWidth).toBe(56)
    }
    await cleanup()
  }
})

test('two taps less than 120 ms apart are one trade; a third after 120 ms is another (RF 3)', async () => {
  await render(<ChartBar {...props()} />)
  const tap = (id: string) => fireEvent.press(screen.getByTestId(id))
  await tap('chart-bar-buy')
  await act(async () => {
    jest.advanceTimersByTime(ORDER_COOLDOWN_MS - 1)
  })
  // the other side inside the guard is the same tap too, as on the page's panel in 0.2.0
  await tap('chart-bar-sell')
  await tap('chart-bar-buy')
  expect(onTrade.mock.calls).toEqual([['BUY']])
  await act(async () => {
    jest.advanceTimersByTime(1)
  })
  await tap('chart-bar-sell')
  expect(onTrade.mock.calls).toEqual([['BUY'], ['SELL']])
  // Indicators is not a trade and has no guard of its own
  await tap('chart-bar-indicators')
  await tap('chart-bar-indicators')
  expect(onIndicators).toHaveBeenCalledTimes(2)
  expect(onTrade).toHaveBeenCalledTimes(2)
})

test('until the page is ready, Indicators is disabled and BUY and SELL are absent', async () => {
  await render(<ChartBar {...props({ ready: false })} />)
  const indicators = screen.getByTestId('chart-bar-indicators')
  expect(indicators.props.accessibilityState).toMatchObject({ disabled: true })
  await fireEvent.press(indicators)
  expect(onIndicators).not.toHaveBeenCalled()
  for (const id of ['chart-bar-buy', 'chart-bar-sell', 'chart-bar-divider']) {
    expect(screen.queryByTestId(id)).toBeNull()
  }
  // a tradeable instrument is not enough: the page must be ready, and the screen must say trade
  await screen.rerender(<ChartBar {...props({ ready: true, trade: false })} />)
  expect(screen.queryByTestId('chart-bar-buy')).toBeNull()
  expect(screen.getByTestId('chart-bar-indicators').props.accessibilityState).toMatchObject({
    disabled: false,
  })
  await screen.rerender(<ChartBar {...props({ ready: true, trade: true })} />)
  expect(screen.getByTestId('chart-bar-buy')).toBeTruthy()
  await fireEvent.press(screen.getByTestId('chart-bar-indicators'))
  expect(onIndicators).toHaveBeenCalledTimes(1)
})

/** A control's plate colour: the view its word or icon sits on. */
const plateOf = (name: string) => {
  const plate = screen.getByRole('button', { name }).children[0]
  if (typeof plate !== 'object') throw new Error(`${name} has no plate`)
  return StyleSheet.flatten(plate.props.style).backgroundColor
}

test("until the page is ready, Draw's and Indicators' words are the edge grey at 400 on the raised plate; then text 2 at 500 on none", async () => {
  // 412 dp at font 1.0: the words show (the app's default look is Live dark)
  windowOf(412, 1)
  const look = chartBarLook('dark')
  const word = (name: string) =>
    StyleSheet.flatten(within(screen.getByRole('button', { name })).getByText(name).props.style)
  await render(<ChartBar {...props({ ready: false, onDraw: jest.fn() })} />)
  for (const name of ['Draw', 'Indicators']) {
    expect([name, word(name)]).toMatchObject([name, { color: look.edge, fontWeight: '400' }])
    expect([name, plateOf(name)]).toEqual([name, look.raised])
  }
  await screen.rerender(<ChartBar {...props({ ready: true, onDraw: jest.fn() })} />)
  for (const name of ['Draw', 'Indicators']) {
    expect([name, word(name)]).toMatchObject([name, { color: look.text2, fontWeight: '500' }])
    expect([name, plateOf(name)]).toEqual([name, 'transparent'])
  }
})

test("until the page is ready, Draw's and Indicators' icons are the edge grey on the raised plate; then text 2 on none", async () => {
  // 360 dp: the icons show, each with its name
  const tint = (name: string) =>
    screen
      .getByRole('button', { name })
      .queryAll((n) => typeof n.props.tintColor === 'string')
      .map((n) => n.props.tintColor)
  const look = chartBarLook('dark')
  await render(<ChartBar {...props({ ready: false, onDraw: jest.fn() })} />)
  for (const name of ['Draw', 'Indicators']) {
    expect([name, tint(name)]).toEqual([name, [look.edge]])
    expect([name, plateOf(name)]).toEqual([name, look.raised])
  }
  await screen.rerender(<ChartBar {...props({ ready: true, onDraw: jest.fn() })} />)
  for (const name of ['Draw', 'Indicators']) {
    expect([name, tint(name)]).toEqual([name, [look.text2]])
    expect([name, plateOf(name)]).toEqual([name, 'transparent'])
  }
})

test('with the tools out while the page rebuilds, Draw looks disabled and a screen reader still hears it selected', async () => {
  windowOf(412, 1)
  const look = chartBarLook('dark')
  const draw = () => screen.getByRole('button', { name: 'Draw' })
  await render(<ChartBar {...props({ ready: false, drawing: true, onDraw: jest.fn() })} />)
  expect(draw().props.accessibilityState).toEqual({ disabled: true, selected: true })
  expect(StyleSheet.flatten(within(draw()).getByText('Draw').props.style).color).toBe(look.edge)
  expect(plateOf('Draw')).toBe(look.raised)
  // ready: the accent on its plate again
  await screen.rerender(<ChartBar {...props({ ready: true, drawing: true, onDraw: jest.fn() })} />)
  expect(draw().props.accessibilityState).toEqual({ disabled: false, selected: true })
  expect(StyleSheet.flatten(within(draw()).getByText('Draw').props.style).color).toBe(look.accent)
  expect(plateOf('Draw')).toBe(look.accentSoft)
})
