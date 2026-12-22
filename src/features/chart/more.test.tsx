// The More sheet (0.3.0 design 2.3, 8.7): the page's chart types, the widget's panels, market
// depth where the instrument has one, and the chart setup line. A pick closes the sheet first and
// then acts, so a dialog the widget opens inside the WebView never opens under the sheet.
import { fireEvent, render, screen } from '@testing-library/react-native'
import type { ChartTypeChoice } from '~/dom/bridge/protocol'
import { ChartMoreSheet } from './components/ChartMoreSheet'
import type { SetupLine } from './hooks/useChartSetupNote'

const TYPES: ChartTypeChoice[] = [
  { id: 'candlestick', label: 'Candles' },
  { id: 'heikin-ashi', label: 'Heikin Ashi' },
  { id: 'line', label: 'Line' },
]

function sheet(
  o: { chartType?: string | null; depth?: boolean; setupLine?: SetupLine | null } = {},
) {
  const calls = {
    onChartType: jest.fn(),
    onPanel: jest.fn(),
    onDepth: jest.fn(),
    onSetupLine: jest.fn(),
    onClose: jest.fn(),
  }
  const ui = (
    <ChartMoreSheet
      chartTypes={TYPES}
      chartType={o.chartType === undefined ? 'heikin-ashi' : o.chartType}
      depth={o.depth ?? false}
      setupLine={o.setupLine ?? null}
      {...calls}
    />
  )
  return { ui, calls }
}

test("the chart types in the page's order, the current one selected; a pick calls back once", async () => {
  const { ui, calls } = sheet()
  const log: string[] = []
  calls.onClose.mockImplementation(() => log.push('close'))
  calls.onChartType.mockImplementation(() => log.push('type'))
  await render(ui)
  expect(screen.getByTestId('chart-more-sheet')).toBeTruthy()
  const ids = screen
    .getByTestId('chart-more-sheet')
    .queryAll(
      (n) => typeof n.props.testID === 'string' && n.props.testID.startsWith('chart-more-type-'),
    )
    .map((n) => n.props.testID)
  expect(ids).toEqual([
    'chart-more-type-CANDLESTICK',
    'chart-more-type-HEIKIN-ASHI',
    'chart-more-type-LINE',
  ])
  const selected = (id: string) => screen.getByTestId(id).props.accessibilityState.selected
  expect(selected('chart-more-type-HEIKIN-ASHI')).toBe(true)
  expect(selected('chart-more-type-LINE')).toBe(false)
  await fireEvent.press(screen.getByTestId('chart-more-type-LINE'))
  expect(calls.onChartType).toHaveBeenCalledTimes(1)
  expect(calls.onChartType).toHaveBeenCalledWith('line')
  expect(calls.onClose).toHaveBeenCalledTimes(1)
  expect(log).toEqual(['close', 'type'])
})

test('Settings, Objects and Go to date always; Market depth only when asked; the setup row only with a line', async () => {
  const a = sheet()
  await render(a.ui)
  for (const id of ['chart-more-settings', 'chart-more-objects', 'chart-more-goto']) {
    expect(screen.getByTestId(id)).toBeTruthy()
  }
  expect(screen.queryByTestId('chart-more-depth')).toBeNull()
  expect(screen.queryByTestId('chart-setup-note')).toBeNull()
  await fireEvent.press(screen.getByTestId('chart-more-settings'))
  await fireEvent.press(screen.getByTestId('chart-more-objects'))
  await fireEvent.press(screen.getByTestId('chart-more-goto'))
  expect(a.calls.onPanel.mock.calls).toEqual([['settings'], ['objects'], ['dateNavigation']])
  expect(a.calls.onClose).toHaveBeenCalledTimes(3)
  await screen.unmount()

  const b = sheet({
    depth: true,
    setupLine: { text: 'Chart setup comes from OpenAlgo web', tap: 'sheet' },
  })
  await render(b.ui)
  expect(screen.getByTestId('chart-more-depth')).toBeTruthy()
  expect(screen.getByTestId('chart-setup-note')).toBeTruthy()
  await fireEvent.press(screen.getByTestId('chart-more-depth'))
  expect(b.calls.onDepth).toHaveBeenCalledTimes(1)
  await fireEvent.press(screen.getByTestId('chart-setup-note'))
  expect(b.calls.onSetupLine).toHaveBeenCalledTimes(1)
  expect(b.calls.onClose).toHaveBeenCalledTimes(2)
})

// The e2e flow chart-controls takes the sheet to full height before it scrolls to a type: at its
// first snap the list starts at the screen's middle, where a centred row sits under the header
// (runs 51007278260, 51034928349). The sheet opens at that first snap, its handle a button.
test('the sheet opens at its first snap and its handle takes it to full height', async () => {
  const { ui, calls } = sheet()
  await render(ui)
  const handle = () => screen.getByTestId('chart-more-sheet-handle')
  expect(handle()).toHaveAccessibleName('Expand')
  await fireEvent.press(handle())
  expect(handle()).toHaveAccessibleName('Collapse')
  expect(calls.onClose).not.toHaveBeenCalled()
  expect(screen.getByTestId('chart-more-type-HEIKIN-ASHI')).toBeOnTheScreen()
})
