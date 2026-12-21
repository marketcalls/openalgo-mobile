import { render, screen } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import { usePrefs } from '~/core/config/prefs'
import { ThemeProvider } from '~/ui/theme'
import { GttReview } from './GttReview'

// The GTT review's layout, pinned to the Paper board "GTT ticket / Live dark / Review" (a6V3) in
// file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3): the "Review GTT" title sits on a 28 px line
// and the summary box keeps the board's canvas, hairline and 12 px padding. If the board changes,
// change this too.
async function reviewStyle(theme: 'dark' | 'light') {
  usePrefs.setState({ theme })
  await render(
    <ThemeProvider>
      <GttReview
        summary="GTT OCO · SELL 250 RELIANCE"
        side="SELL"
        modify={false}
        mode={null}
        bookPending={false}
        onRetryRead={() => {}}
        otherOut={false}
        earlier={null}
        sending={false}
        blocked={false}
        onConfirm={() => {}}
        onBack={() => {}}
      />
    </ThemeProvider>,
  )
  const summary = StyleSheet.flatten(screen.getByTestId('gtt-summary').parent?.props.style)
  const heading = StyleSheet.flatten(screen.getByText('Review GTT').props.style)
  return { summary, heading }
}

describe('the v3 GTT review layout look', () => {
  test('Live dark', async () => {
    const { summary, heading } = await reviewStyle('dark')
    expect(summary).toMatchObject({
      backgroundColor: '#040404',
      borderColor: '#1e1e1e',
      borderRadius: 6,
      padding: 12,
    })
    expect(heading).toMatchObject({ fontSize: 18, lineHeight: 28, fontWeight: '600' })
  })

  test('Live light', async () => {
    const { summary, heading } = await reviewStyle('light')
    expect(summary).toMatchObject({
      backgroundColor: '#f5f5f5',
      borderColor: '#e3e3e3',
      borderRadius: 6,
      padding: 12,
    })
    expect(heading).toMatchObject({ fontSize: 18, lineHeight: 28, fontWeight: '600' })
  })
})
