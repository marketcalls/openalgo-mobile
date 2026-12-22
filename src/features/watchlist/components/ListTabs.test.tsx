import { fireEvent, render, screen, within } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import * as themeModule from '~/ui/theme'
import { buildTheme } from '~/ui/theme'
import { ListTabs } from './ListTabs'

// The icon's tint comes through to the host View, so the manage control's colour can be read.
jest.mock('expo-symbols', () => {
  const { createElement } = require('react')
  const { View } = require('react-native')
  return {
    SymbolView: (p: { tintColor?: string }) =>
      createElement(View, { testID: 'symbol', tintColor: p.tintColor }),
  }
})

const lists = [
  { id: 'a', name: 'Watchlist 1' },
  { id: 'b', name: 'Banks' },
]

// The v3 board "Watchlist / Live light" and "Watchlist / Live dark": the list tabs and the
// manage control of WatchlistBar, literal colours pinned to the Paper file "OpenAlgo Mobile v3".
describe.each([
  ['light', { active: '#0f0f0f', inactive: '#525252', underline: '#c003a0', manage: '#525252' }],
  ['dark', { active: '#f3f3f3', inactive: '#ababab', underline: '#f94ad3', manage: '#ababab' }],
] as const)('ListTabs v3 board, %s look', (scheme, want) => {
  beforeEach(() => {
    jest.spyOn(themeModule, 'useTheme').mockImplementation(() => buildTheme(scheme))
  })
  afterEach(() => jest.restoreAllMocks())

  const props = {
    lists,
    activeId: 'a',
    onSelect: () => {},
    onMenu: () => {},
    onManage: () => {},
  }

  test('the selected name is text, drawn at 14 px medium on a 2 px accent underline', async () => {
    await render(<ListTabs {...props} />)
    const label = StyleSheet.flatten(screen.getByText('Watchlist 1').props.style)
    expect(label).toMatchObject({
      color: want.active,
      fontSize: 14,
      lineHeight: 20,
      fontWeight: '500',
    })
    const tab = StyleSheet.flatten(screen.getByTestId('wl-tab-a').props.style)
    expect(tab).toMatchObject({ borderBottomColor: want.underline, borderBottomWidth: 2 })
  })

  test('an unselected name is text 2 with a clear underline', async () => {
    await render(<ListTabs {...props} />)
    const label = StyleSheet.flatten(screen.getByText('Banks').props.style)
    expect(label.color).toBe(want.inactive)
    const tab = StyleSheet.flatten(screen.getByTestId('wl-tab-b').props.style)
    expect(tab.borderBottomColor).toBe('transparent')
  })

  test('the manage control is a 44 pt cell with its icon in text 2', async () => {
    await render(<ListTabs {...props} />)
    const manage = screen.getByTestId('wl-manage')
    expect(StyleSheet.flatten(manage.props.style)).toMatchObject({ width: 44 })
    expect(within(manage).getByTestId('symbol').props.tintColor).toBe(want.manage)
  })

  test('a press still selects, a long press still opens the menu, and manage still fires', async () => {
    const onSelect = jest.fn()
    const onMenu = jest.fn()
    const onManage = jest.fn()
    await render(<ListTabs {...props} onSelect={onSelect} onMenu={onMenu} onManage={onManage} />)
    await fireEvent.press(screen.getByTestId('wl-tab-b'))
    await fireEvent(screen.getByTestId('wl-tab-b'), 'longPress')
    await fireEvent.press(screen.getByTestId('wl-manage'))
    expect(onSelect).toHaveBeenCalledWith('b')
    expect(onMenu).toHaveBeenCalledWith('b')
    expect(onManage).toHaveBeenCalledTimes(1)
  })
})
