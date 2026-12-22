import { fireEvent, render, screen } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import * as themeModule from '~/ui/theme'
import { buildTheme } from '~/ui/theme'
import { ManageListsSheet, MoveToGroupSheet, SortSheet } from './ListSheets'

// The icon's tint comes through to the host View, so the check mark's colour can be read.
jest.mock('expo-symbols', () => {
  const { createElement } = require('react')
  const { View } = require('react-native')
  return {
    SymbolView: (p: { testID?: string; tintColor?: string }) =>
      createElement(View, { testID: p.testID, tintColor: p.tintColor }),
  }
})

// The watchlist's sheets take the v3 row and footer spec (MobileListRow, MobileSheet footer).
// The Paper file "OpenAlgo Mobile v3" has no board for these sheets; the values are the ones
// that spec gives, pinned to literal colours for Live light and Live dark.
describe.each([
  ['light', { grid: '#f0f0f0', line: '#e3e3e3', text: '#0f0f0f' }],
  ['dark', { grid: '#141414', line: '#1e1e1e', text: '#f3f3f3' }],
] as const)('watchlist sheets v3 spec, %s look', (scheme, want) => {
  beforeEach(() => {
    jest.spyOn(themeModule, 'useTheme').mockImplementation(() => buildTheme(scheme))
  })
  afterEach(() => jest.restoreAllMocks())

  test('a sort choice is a 52 pt row with a grid hairline and a 16 px medium label', async () => {
    await render(<SortSheet sort="added" onPick={() => {}} onClose={() => {}} />)
    const row = StyleSheet.flatten(screen.getByTestId('wl-sort-AZ').props.style)
    expect(row).toMatchObject({ minHeight: 52, borderBottomColor: want.grid })
    const label = StyleSheet.flatten(screen.getByText('A–Z').props.style)
    expect(label).toMatchObject({ fontSize: 16, lineHeight: 24, fontWeight: '500' })
  })

  test('the checked choice carries a text-coloured check mark', async () => {
    await render(<SortSheet sort="added" onPick={() => {}} onClose={() => {}} />)
    expect(screen.getByTestId('wl-sort-ADDED-check').props.tintColor).toBe(want.text)
  })

  test('move-to-group choices use the same grid hairline', async () => {
    await render(
      <MoveToGroupSheet
        symbol="TCS"
        groups={[{ id: 'g1', name: 'Banks' }]}
        current={undefined}
        onPick={() => {}}
        onClose={() => {}}
      />,
    )
    const row = StyleSheet.flatten(screen.getByTestId('wl-move-0').props.style)
    expect(row.borderBottomColor).toBe(want.grid)
  })

  test('the manage rows are 52 pt with a grid hairline, none under the last list', async () => {
    await render(
      <ManageListsSheet
        lists={[
          { id: 'a', name: 'Watchlist 1' },
          { id: 'b', name: 'Banks' },
        ]}
        naming={null}
        onMove={() => {}}
        onRename={() => {}}
        onDelete={() => {}}
        onNew={() => {}}
        onName={() => {}}
        onNameCancel={() => {}}
        onClose={() => {}}
      />,
    )
    const first = StyleSheet.flatten(screen.getByTestId('wl-list-0').props.style)
    expect(first).toMatchObject({ minHeight: 52, borderBottomColor: want.grid })
    const last = StyleSheet.flatten(screen.getByTestId('wl-list-1').props.style)
    expect(last.borderBottomWidth).toBe(0)
  })

  test('the footer of the manage sheet has a line above it and its two buttons 8 apart', async () => {
    await render(
      <ManageListsSheet
        lists={[{ id: 'a', name: 'Watchlist 1' }]}
        naming={null}
        onMove={() => {}}
        onRename={() => {}}
        onDelete={() => {}}
        onNew={() => {}}
        onName={() => {}}
        onNameCancel={() => {}}
        onClose={() => {}}
      />,
    )
    const footer = StyleSheet.flatten(screen.getByTestId('wl-new').parent?.parent?.props.style)
    expect(footer).toMatchObject({ gap: 8, paddingTop: 12, borderTopColor: want.line })
  })

  test('a press on a choice still picks it', async () => {
    const onPick = jest.fn()
    await render(<SortSheet sort="added" onPick={onPick} onClose={() => {}} />)
    fireEvent.press(screen.getByTestId('wl-sort-AZ'))
    expect(onPick).toHaveBeenCalledWith('az')
  })
})
