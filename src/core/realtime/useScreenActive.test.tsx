// The screen is active while it is focused and the app is in the foreground: the chart page's
// visibility (chart.visible), the hidden chart's held requests and its polls follow it.
import { act, render, screen } from '@testing-library/react-native'
import { AppState, Text } from 'react-native'
import { useScreenActive } from './useScreenActive'

const mockFocus = { on: true }
jest.mock('expo-router', () => ({ useIsFocused: () => mockFocus.on }))

function Probe() {
  return <Text testID="active">{String(useScreenActive())}</Text>
}

test('active while focused and in the foreground; the background or another screen in front is not', async () => {
  let onChange: ((s: string) => void) | undefined
  const remove = jest.fn()
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((
    _t: string,
    h: (s: string) => void,
  ) => {
    onChange = h
    return { remove }
  }) as never)
  Object.defineProperty(AppState, 'currentState', { configurable: true, value: 'active' })
  const view = await render(<Probe />)
  const active = () => screen.getByTestId('active').props.children
  expect(active()).toBe('true')
  await act(async () => onChange?.('background'))
  expect(active()).toBe('false')
  await act(async () => onChange?.('active'))
  expect(active()).toBe('true')
  mockFocus.on = false
  await view.rerender(<Probe />)
  expect(active()).toBe('false')
  await view.unmount()
  expect(remove).toHaveBeenCalled()
})
