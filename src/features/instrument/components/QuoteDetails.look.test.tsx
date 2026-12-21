import { render, screen } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import { usePrefs } from '~/core/config/prefs'
import { createTickStore } from '~/core/realtime/tickStore'
import { TickStoreContext } from '~/core/realtime/useQuote'
import { useScreenActive } from '~/core/realtime/useScreenActive'
import { ThemeProvider } from '~/ui/theme'
import { QuoteDetails, quoteLook } from './QuoteDetails'

jest.mock('~/core/realtime/useScreenActive', () => ({ useScreenActive: jest.fn() }))

// The quote details' look, pinned to the Paper board "Instrument sheet / Live dark / Full height"
// (file "OpenAlgo Mobile v3", board a6WM, the quote details layer a6WO.bd and its cells a6WO.be).
// The light look has no full-height board, so its values are the same roles in the light tokens.
// If the board changes, change this too.
async function renderDetails(theme: 'dark' | 'light') {
  ;(useScreenActive as jest.Mock).mockReturnValue(true)
  usePrefs.setState({ theme })
  const store = createTickStore()
  store.seed(
    'NSE:RELIANCE',
    { ltp: 1543.25, open: 1530, high: 1548.9, low: 1521.1, close: 1526.4 },
    Date.now(),
  )
  await render(
    <ThemeProvider>
      <TickStoreContext.Provider value={store}>
        <QuoteDetails exchange="NSE" symbol="RELIANCE" />
      </TickStoreContext.Provider>
    </ThemeProvider>,
  )
  const grid = StyleSheet.flatten(screen.getByTestId('inst-quote-details').props.style)
  const figure = StyleSheet.flatten(screen.getByTestId('inst-q-open').props.style)
  return { grid, figure }
}

describe('the v3 quote details look', () => {
  test('the look helper holds the board values for Live dark', () => {
    expect(quoteLook('dark')).toEqual({ line: '#1e1e1e', label: '#828282', value: '#f3f3f3' })
  })

  test('the look helper holds the values for Live light', () => {
    expect(quoteLook('light')).toEqual({ line: '#e3e3e3', label: '#6e6e6e', value: '#0f0f0f' })
  })

  test('Live dark: a hairline above, three figures to a row', async () => {
    const { grid, figure } = await renderDetails('dark')
    expect(grid).toMatchObject({
      flexDirection: 'row',
      flexWrap: 'wrap',
      rowGap: 12,
      paddingTop: 12,
      borderTopWidth: 1,
      borderTopColor: '#1e1e1e',
    })
    expect(figure).toMatchObject({ fontSize: 14, lineHeight: 20, color: '#f3f3f3' })
  })

  test('Live light: the same layout in the light roles', async () => {
    const { grid, figure } = await renderDetails('light')
    expect(grid).toMatchObject({ borderTopWidth: 1, borderTopColor: '#e3e3e3', paddingTop: 12 })
    expect(figure).toMatchObject({ fontSize: 14, lineHeight: 20, color: '#0f0f0f' })
  })
})
