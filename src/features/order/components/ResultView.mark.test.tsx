import { render, screen } from '@testing-library/react-native'
import { usePrefs } from '~/core/config/prefs'
import { ThemeProvider } from '~/ui/theme'
import { ResultView } from './ResultView'

// The app's symbol mock keeps only a testID; this one also keeps the glyph, its tint and its size,
// so the mark the card draws can be read.
jest.mock('expo-symbols', () => {
  const { createElement } = require('react')
  const { View } = require('react-native')
  return {
    SymbolView: (p: { testID?: string; name: unknown; tintColor?: string; size?: number }) =>
      createElement(View, { testID: p.testID, symbol: p.name, tint: p.tintColor, size: p.size }),
  }
})

// The board's mark is an outline ring (Lucide circle-check, stroke only, a6UM.ae), and the app's
// error mark is the outline exclamationmark.circle elsewhere: so the outline symbols on iOS.
// Android's Material names stay.
const TICK = { ios: 'checkmark.circle', android: 'check_circle' }
const ERROR = { ios: 'exclamationmark.circle', android: 'error' }
const LOOKS = {
  dark: { profit: '#3ddf7d', loss: '#ff5e5e' },
  light: { profit: '#007a34', loss: '#cd1622' },
} as const

async function placed(theme: 'dark' | 'light', placedStatus: string | null) {
  usePrefs.setState({ theme })
  await render(
    <ThemeProvider>
      <ResultView
        result={{ kind: 'placed', orderid: '250408000989443', analyze: false }}
        placedStatus={placedStatus}
        onDone={() => {}}
        onViewOrderbook={() => {}}
        onOpenActionCenter={() => {}}
      />
    </ThemeProvider>,
  )
  const mark = screen.getByTestId('order-result-mark', { includeHiddenElements: true })
  // the board's 20 dp mark, whichever it is
  expect(mark.props.size).toBe(20)
  return { symbol: mark.props.symbol, tint: mark.props.tint }
}

describe("the placed card's mark follows what became of the order", () => {
  test.each(['dark', 'light'] as const)(
    'Live %s: placed, and then complete, draws the profit tick',
    async (theme) => {
      expect(await placed(theme, null)).toEqual({ symbol: TICK, tint: LOOKS[theme].profit })
      expect(screen.getByText('Order placed')).toBeTruthy()
      expect(await placed(theme, 'complete')).toEqual({ symbol: TICK, tint: LOOKS[theme].profit })
      expect(screen.getByTestId('order-result-status').props.children).toBe('Status: complete')
    },
  )

  test.each(['dark', 'light'] as const)(
    'Live %s: rejected by the broker draws the error mark in loss, never the tick',
    async (theme) => {
      expect(await placed(theme, 'rejected')).toEqual({ symbol: ERROR, tint: LOOKS[theme].loss })
      // the words stay as they were
      expect(screen.getByText('Order placed')).toBeTruthy()
      expect(screen.getByTestId('order-result-status').props.children).toBe(
        'Rejected by the broker. See the order book for the reason.',
      )
    },
  )
})
