import { render, screen } from '@testing-library/react-native'
import { Dimensions, StyleSheet } from 'react-native'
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

// On a 360 dp phone at the OS font scale 1.3 (review 2026-12-21: the board's 126 dp cells take two
// to a row there). RNTL lays nothing out, so a text's width is reckoned from its glyphs' advances,
// measured 2026-12-21 (CoreText on macOS for SF, Roboto from its TTF) at the wider of the two: a
// figure in the system face's tabular digits, a digit 0.624 em (SF Text; Roboto 0.561) and a comma
// or a point 0.291 em; a label, 12 sp caps at 500 tracked 0.06 em, SF's whole word in ems.
describe('the quote details at 360 dp and font scale 1.3', () => {
  const SCALE = 1.3
  /** The instrument sheet's body inside its 16 dp gutters. */
  const BODY = 360 - 32
  const LABEL_EMS: Record<string, number> = {
    Open: 3.023,
    High: 2.792,
    Low: 2.464,
    'Prev close': 6.797,
    Volume: 4.599,
    OI: 1.183,
    'Avg price': 5.798,
    'Last qty': 5.388,
    'Last trade': 6.787,
    'Lower circuit': 8.691,
    'Upper circuit': 8.451,
  }
  const figureWidth = (s: string, size: number) =>
    [...s].reduce((n, ch) => n + (/[0-9]/.test(ch) ? 0.624 : 0.291), 0) * size * SCALE
  afterEach(() => jest.restoreAllMocks())

  test('each figure and its label keep one line in their cell, two cells a row', async () => {
    jest
      .spyOn(Dimensions, 'get')
      .mockImplementation(() => ({ width: 360, height: 740, scale: 3, fontScale: SCALE }))
    ;(useScreenActive as jest.Mock).mockReturnValue(true)
    usePrefs.setState({ theme: 'dark' })
    const store = createTickStore()
    store.seed(
      'NFO:IDEA26DECFUT',
      {
        ltp: 99999.95,
        open: 99999.95,
        high: 99999.95,
        low: 99999.95,
        close: 99999.95,
        volume: 1234567890,
        avgPrice: 99999.95,
        lastQty: 12500000,
        ltt: Date.UTC(2026, 11, 21, 9, 59, 59),
        oi: 1234567890,
        lowerCircuit: 89999.95,
        upperCircuit: 109999.95,
      },
      Date.now(),
    )
    await render(
      <ThemeProvider>
        <TickStoreContext.Provider value={store}>
          <QuoteDetails exchange="NFO" symbol="IDEA26DECFUT" />
        </TickStoreContext.Provider>
      </ThemeProvider>,
    )
    const ids = ['open', 'high', 'low', 'close', 'volume', 'avg', 'ltq', 'ltt', 'oi', 'lc', 'uc']
    for (const id of ids) {
      const value = screen.getByTestId(`inst-q-${id}`)
      const text = String(value.props.children)
      const cell = value.parent as unknown as {
        props: { style: unknown }
        children: { props: { children: unknown } }[]
      }
      const width = StyleSheet.flatten(cell.props.style as never).width as number
      const label = String(cell.children[0]?.props.children)
      const fontSize = StyleSheet.flatten(value.props.style).fontSize as number
      expect([
        id,
        text,
        figureWidth(text, fontSize) <= width,
        (LABEL_EMS[label] as number) * 12 * SCALE <= width,
      ]).toEqual([id, text, true, true])
      expect(2 * width).toBeLessThanOrEqual(BODY)
    }
  })
})

// At the largest OS font sizes (review 2026-12-22): Android's largest is 2.0, iOS's accessibility
// sizes reach 3.571 (AX5). A cell grows 120 dp a scale, so at 3.0 it asked for 360 dp on a 360 dp
// phone whose sheet body is 328 wide and its text ran off the right edge. Each cell is held to the
// grid, and its label and figure, with no line limit, wrap inside it. RNTL lays nothing out, so a
// percentage cap is read against the grid, which has no side padding and spans the sheet's body.
describe.each([2, 3, 3.571])('the quote details at 360 dp and font scale %s', (scale) => {
  /** The instrument sheet's body inside its 16 dp gutters. */
  const BODY = 360 - 32
  afterEach(() => jest.restoreAllMocks())
  /** The width a cell takes in a grid `grid` dp wide: its width, held to its max width. */
  const laidWidth = (st: Record<string, unknown>, grid: number) => {
    const max =
      st.maxWidth === '100%' ? grid : typeof st.maxWidth === 'number' ? st.maxWidth : Infinity
    return Math.min(st.width as number, max)
  }

  test('each cell keeps inside the sheet, its label and figure wrapping in it', async () => {
    jest
      .spyOn(Dimensions, 'get')
      .mockImplementation(() => ({ width: 360, height: 740, scale: 3, fontScale: scale }))
    ;(useScreenActive as jest.Mock).mockReturnValue(true)
    usePrefs.setState({ theme: 'dark' })
    const store = createTickStore()
    store.seed(
      'NFO:IDEA26DECFUT',
      {
        ltp: 99999.95,
        open: 99999.95,
        high: 99999.95,
        low: 99999.95,
        close: 99999.95,
        volume: 1234567890,
        avgPrice: 99999.95,
        lastQty: 12500000,
        ltt: Date.UTC(2026, 11, 21, 9, 59, 59),
        oi: 1234567890,
        lowerCircuit: 89999.95,
        upperCircuit: 109999.95,
      },
      Date.now(),
    )
    await render(
      <ThemeProvider>
        <TickStoreContext.Provider value={store}>
          <QuoteDetails exchange="NFO" symbol="IDEA26DECFUT" />
        </TickStoreContext.Provider>
      </ThemeProvider>,
    )
    const grid = StyleSheet.flatten(screen.getByTestId('inst-quote-details').props.style)
    for (const side of ['padding', 'paddingHorizontal', 'paddingLeft', 'paddingRight'] as const) {
      expect([side, grid[side] ?? 0]).toEqual([side, 0])
    }
    const ids = ['open', 'high', 'low', 'close', 'volume', 'avg', 'ltq', 'ltt', 'oi', 'lc', 'uc']
    for (const id of ids) {
      const value = screen.getByTestId(`inst-q-${id}`)
      const cell = value.parent as unknown as {
        props: { style: unknown }
        children: { props: { numberOfLines?: number } }[]
      }
      const st = StyleSheet.flatten(cell.props.style as never) as Record<string, unknown>
      expect([id, laidWidth(st, BODY) <= BODY, st.height]).toEqual([id, true, undefined])
      expect([id, value.props.numberOfLines, cell.children[0]?.props.numberOfLines]).toEqual([
        id,
        undefined,
        undefined,
      ])
    }
  })
})
