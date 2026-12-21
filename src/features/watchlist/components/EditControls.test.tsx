import { fireEvent, render, screen } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import * as themeModule from '~/ui/theme'
import { buildTheme } from '~/ui/theme'
import { EditControls } from './EditControls'

// The shared icon mock drops the tint; this file's icons carry it through to the host View.
jest.mock('expo-symbols', () => {
  const { createElement } = require('react')
  const { View } = require('react-native')
  return {
    SymbolView: (p: { testID?: string; tintColor?: string }) =>
      createElement(View, { testID: p.testID, tintColor: p.tintColor }),
  }
})

// The v3 board "Watchlist / Live light" and "Watchlist / Live dark / Edit" (Remove and Reorder
// in each row): literal colours, pinned to the Paper file "OpenAlgo Mobile v3".
describe.each([
  ['light', { reorder: '#6e6e6e', remove: '#cd1622' }],
  ['dark', { reorder: '#828282', remove: '#ff5e5e' }],
] as const)('EditControls v3 board, %s look', (scheme, want) => {
  beforeEach(() => {
    jest.spyOn(themeModule, 'useTheme').mockImplementation(() => buildTheme(scheme))
  })
  afterEach(() => jest.restoreAllMocks())

  const props = {
    id: 'NSE-TCS',
    symbol: 'TCS',
    first: false,
    last: false,
    onUp: () => {},
    onDown: () => {},
    onRemove: () => {},
    onRegroup: () => {},
  }

  test('the reorder controls draw in the muted text colour, the remove control in loss', async () => {
    await render(<EditControls {...props} />)
    for (const id of ['wl-up-NSE-TCS', 'wl-down-NSE-TCS', 'wl-regroup-NSE-TCS']) {
      expect(screen.getByTestId(`${id}-icon`).props.tintColor).toBe(want.reorder)
    }
    expect(screen.getByTestId('wl-remove-NSE-TCS-icon').props.tintColor).toBe(want.remove)
  })

  test('each control is a 44 pt square with no fill', async () => {
    await render(<EditControls {...props} />)
    const remove = screen.getByTestId('wl-remove-NSE-TCS')
    expect(StyleSheet.flatten(remove.props.style)).toMatchObject({ width: 44, height: 44 })
    expect(StyleSheet.flatten(remove.props.style).backgroundColor).toBeUndefined()
  })

  test('a press still fires its handler', async () => {
    const onRemove = jest.fn()
    await render(<EditControls {...props} onRemove={onRemove} />)
    fireEvent.press(screen.getByTestId('wl-remove-NSE-TCS'))
    expect(onRemove).toHaveBeenCalledTimes(1)
  })
})
