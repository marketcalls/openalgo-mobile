import { render, screen } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import { usePrefs } from '~/core/config/prefs'
import { ThemeProvider } from '~/ui/theme'
import { GttHead, gttHeadLook } from './GttHead'

// The GTT ticket head's look, pinned to the Paper board "GTT ticket / Live dark" and "/ Live light"
// (file "OpenAlgo Mobile v3", boards a6UO and a6UT; the head is layer a6UR.j, the light one a6UW.j).
// If the board changes, change this too.
async function headStyle(theme: 'dark' | 'light') {
  usePrefs.setState({ theme })
  await render(
    <ThemeProvider>
      <GttHead title="Create GTT" onClose={() => {}} />
    </ThemeProvider>,
  )
  const head = StyleSheet.flatten(screen.getByTestId('gtt-head').props.style)
  const title = StyleSheet.flatten(screen.getByTestId('gtt-title').props.style)
  const close = StyleSheet.flatten(screen.getByTestId('gtt-close').props.style)
  return { head, title, close }
}

describe('the v3 GTT ticket head look', () => {
  test('the look helper holds the board values for Live dark', () => {
    expect(gttHeadLook('dark')).toEqual({ line: '#1e1e1e', text: '#f3f3f3', text2: '#ababab' })
  })

  test('the look helper holds the board values for Live light', () => {
    expect(gttHeadLook('light')).toEqual({ line: '#e3e3e3', text: '#0f0f0f', text2: '#525252' })
  })

  test('Live dark', async () => {
    const { head, title, close } = await headStyle('dark')
    expect(head).toMatchObject({
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingLeft: 16,
      paddingRight: 4,
      borderBottomWidth: 1,
      borderBottomColor: '#1e1e1e',
    })
    expect(title).toMatchObject({ fontSize: 18, lineHeight: 28, color: '#f3f3f3' })
    expect(close).toMatchObject({ width: 44, height: 44 })
  })

  test('Live light', async () => {
    const { head, title, close } = await headStyle('light')
    expect(head).toMatchObject({
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingLeft: 16,
      paddingRight: 4,
      borderBottomWidth: 1,
      borderBottomColor: '#e3e3e3',
    })
    expect(title).toMatchObject({ fontSize: 18, lineHeight: 28, color: '#0f0f0f' })
    expect(close).toMatchObject({ width: 44, height: 44 })
  })
})
