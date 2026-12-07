// The interval sheet and the phone's stars (0.3.0 design 8.6).
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native'
import { IntervalSheet } from './components/IntervalSheet'
import { useIntervalStars } from './hooks/useIntervalStars'

const OFFERED = ['1m', '5m', '15m', '1h', 'D', 'W', 'M']

function sheet(o: { current?: string | null; favourites?: string[] } = {}) {
  const calls = {
    onRange: jest.fn(),
    onInterval: jest.fn(),
    onStar: jest.fn(),
    onClose: jest.fn(),
  }
  const ui = (
    <IntervalSheet
      intervals={OFFERED}
      current={o.current === undefined ? '15m' : o.current}
      favourites={o.favourites ?? ['5m', '1h']}
      {...calls}
    />
  )
  return { ui, calls }
}

test('the sheet: the ranges, Favourites, then the groups; the current interval marked', async () => {
  const { ui } = sheet()
  await render(ui)
  expect(screen.getByTestId('interval-sheet')).toBeTruthy()
  for (const id of ['1D', '5D', '1M', '3M', '6M', 'YTD', '1Y', '5Y', 'ALL']) {
    expect(screen.getByTestId(`interval-range-${id}`)).toBeTruthy()
  }
  expect(screen.getByTestId('interval-fav-5MIN')).toBeTruthy()
  expect(screen.getByTestId('interval-row-15MIN').props.accessibilityState.selected).toBe(true)
  expect(screen.getByTestId('interval-row-5MIN').props.accessibilityState.selected).toBe(false)
  // and seen (0.5.0): one tick, on the current interval's row; 15m is not a favourite here
  expect(screen.getAllByTestId('interval-row-current')).toHaveLength(1)
  expect(screen.queryByTestId('interval-fav-current')).toBeNull()
})

test('the current interval is ticked in Favourites too, and nothing is ticked before the chart says its interval', async () => {
  const { ui } = sheet({ current: '5m' })
  const r = await render(ui)
  expect(screen.getAllByTestId('interval-fav-current')).toHaveLength(1)
  expect(screen.getAllByTestId('interval-row-current')).toHaveLength(1)
  await r.rerender(sheet({ current: null }).ui)
  expect(screen.queryByTestId('interval-fav-current')).toBeNull()
  expect(screen.queryByTestId('interval-row-current')).toBeNull()
})

test('a range or an interval is picked once and the sheet closes', async () => {
  const { ui, calls } = sheet()
  await render(ui)
  await fireEvent.press(screen.getByTestId('interval-range-5D'))
  expect(calls.onRange).toHaveBeenCalledTimes(1)
  expect(calls.onRange).toHaveBeenCalledWith('5D')
  expect(calls.onClose).toHaveBeenCalledTimes(1)
  await fireEvent.press(screen.getByTestId('interval-row-1H'))
  expect(calls.onInterval).toHaveBeenCalledWith('1h')
  expect(calls.onClose).toHaveBeenCalledTimes(2)
})

test('a star adds or removes a favourite', async () => {
  const { ui, calls } = sheet({ favourites: ['5m'] })
  await render(ui)
  const star = screen.getByTestId('interval-star-1H')
  expect(star.props.accessibilityState.checked).toBe(false)
  await fireEvent.press(star)
  expect(calls.onStar).toHaveBeenCalledWith('1h', true)
  await fireEvent.press(screen.getByTestId('interval-star-5MIN'))
  expect(calls.onStar).toHaveBeenCalledWith('5m', false)
  expect(calls.onClose).not.toHaveBeenCalled()
})

test('stars last for one profile and chart-storage epoch only (RF 5)', async () => {
  const a = await renderHook(({ p, e }: { p: string; e: number }) => useIntervalStars(p, e), {
    initialProps: { p: 'p1', e: 0 },
  })
  await act(async () => a.result.current.star('1h', true))
  expect(a.result.current.stars.get('1h')).toBe(true)
  await a.rerender({ p: 'p1', e: 1 })
  expect(a.result.current.stars.size).toBe(0)
  await a.rerender({ p: 'p2', e: 0 })
  expect(a.result.current.stars.size).toBe(0)
  await a.rerender({ p: 'p1', e: 0 })
  expect(a.result.current.stars.get('1h')).toBe(true)
})
