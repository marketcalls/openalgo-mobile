import { render } from '@testing-library/react-native'
import { usePrefs } from '~/core/config/prefs'
import { statusBarStyle, ThemedStatusBar } from './ThemedStatusBar'
import { ThemeProvider } from './theme'

const mockSeen: string[] = []
jest.mock('expo-status-bar', () => ({
  StatusBar: ({ style }: { style: string }) => {
    mockSeen.push(style)
    return null
  },
}))

beforeEach(() => {
  mockSeen.length = 0
})

test('dark icons on the light theme and light icons on the dark one (UI audit: white on white)', () => {
  expect(statusBarStyle('light')).toBe('dark')
  expect(statusBarStyle('dark')).toBe('light')
})

test("the status bar follows the app's own theme setting, not only the phone's", async () => {
  usePrefs.setState({ theme: 'light' })
  await render(
    <ThemeProvider>
      <ThemedStatusBar />
    </ThemeProvider>,
  )
  expect(mockSeen.at(-1)).toBe('dark')
  usePrefs.setState({ theme: 'dark' })
  await render(
    <ThemeProvider>
      <ThemedStatusBar />
    </ThemeProvider>,
  )
  expect(mockSeen.at(-1)).toBe('light')
})
