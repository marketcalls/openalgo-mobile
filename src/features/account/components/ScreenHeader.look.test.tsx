import { render } from '@testing-library/react-native'
import { usePrefs } from '~/core/config/prefs'
import { contrastRatio } from '~/ui/contrast'
import { ThemeProvider } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import { SCREEN_TITLE, ScreenHeader, screenHeaderLook } from './ScreenHeader'

/** Each render's `<Stack.Screen options>`: what the header sets on the stack's native header. */
const mockHeader = jest.fn()
jest.mock('expo-router', () => ({
  Stack: {
    Screen: ({ options }: { options: unknown }) => {
      mockHeader(options)
      return null
    },
  },
}))

const SCHEMES = ['light', 'dark'] as const

describe('the account sub-screen header stays readable', () => {
  test.each(SCHEMES)('Live %s: the title and Back reach 4.5:1 on the header', (scheme) => {
    const look = screenHeaderLook(scheme)
    expect(contrastRatio(look.text, look.canvas)).toBeGreaterThanOrEqual(4.5)
  })
})

// The header's look, pinned to the MobileHeader component (CaE1, size "screen", back) of the Paper
// file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3), boards "Server settings", "Sign out",
// "Lost phone", "One-tap trading" and "Diagnostics" (Live dark and Live light, page "PaO Account"),
// as the file's registry describes it, with the Foundations colour tokens (see ScreenHeader.tsx).
// If the board changes, change this too.
describe('the v3 account sub-screen header look', () => {
  test('Live dark', () => {
    expect(screenHeaderLook('dark')).toEqual({ canvas: '#040404', text: '#f3f3f3' })
  })

  test('Live light', () => {
    expect(screenHeaderLook('light')).toEqual({ canvas: '#f5f5f5', text: '#0f0f0f' })
  })

  test.each(SCHEMES)("Live %s: each colour is the v3 palette's role of the same name", (scheme) => {
    const look = screenHeaderLook(scheme)
    const roles: Record<string, string> = tokens.roles[scheme]
    for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
  })

  test("the title is the board's pushed-screen title: 18, semibold", () => {
    expect(SCREEN_TITLE).toEqual({ fontSize: 18, fontWeight: '600' })
  })
})

describe('the account sub-screen header draws the board', () => {
  test.each(SCHEMES)(
    'Live %s: the shown header keeps its title, on the canvas, its title and Back in the text colour',
    async (scheme) => {
      const look = screenHeaderLook(scheme)
      usePrefs.setState({ theme: scheme })
      mockHeader.mockClear()
      await render(
        <ThemeProvider>
          <ScreenHeader title="Diagnostics" />
        </ThemeProvider>,
      )
      expect(mockHeader).toHaveBeenLastCalledWith({
        headerShown: true,
        title: 'Diagnostics',
        headerStyle: { backgroundColor: look.canvas },
        headerTintColor: look.text,
        headerTitleStyle: { fontSize: 18, fontWeight: '600', color: look.text },
        headerShadowVisible: false,
      })
    },
  )
})
