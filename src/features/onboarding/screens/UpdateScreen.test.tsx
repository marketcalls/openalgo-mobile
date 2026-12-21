// The look of UpdateScreen against the Paper board "Update OpenAlgo / Live light" (a6NU) and
// "Update OpenAlgo / Live dark" (a6NA) in "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3). The
// literal values were read with get_computed_styles and are pinned here per look.
import { render, screen } from '@testing-library/react-native'
import { buildTheme, useTheme } from '~/ui/theme'
import { COPY } from '../copy'
import { UpdateScreen } from './UpdateScreen'

jest.mock('~/core/platform/haptics', () => ({ tapLight: jest.fn() }))

jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn() }) }))

jest.mock('../context', () => ({
  useOnboarding: () => ({ draft: { tooOldVersion: '2.0.2.9' } }),
}))

jest.mock('~/ui/theme', () => {
  const actual = jest.requireActual('~/ui/theme')
  return { ...actual, useTheme: jest.fn(() => actual.buildTheme('dark')) }
})

const mockedTheme = jest.mocked(useTheme)

// Board values per look: screen surface, heading and paragraph text, the secondary button's
// raised fill, hairline border and label colour.
const BOARD = {
  light: {
    surface: '#ffffff',
    text: '#0f0f0f',
    raised: '#f6f6f6',
    line: '#e3e3e3',
  },
  dark: {
    surface: '#0a0a0a',
    text: '#f3f3f3',
    raised: '#131313',
    line: '#1e1e1e',
  },
} as const

describe.each(['light', 'dark'] as const)('UpdateScreen in the Live %s look', (scheme) => {
  const board = BOARD[scheme]

  beforeEach(() => mockedTheme.mockReturnValue(buildTheme(scheme)))

  test('the body sits on the board surface', async () => {
    await render(<UpdateScreen />)
    expect(screen.getByTestId('update-screen')).toHaveStyle({
      backgroundColor: board.surface,
    })
  })

  test('the heading is 18 px on 28 px, weight 600, in the board text colour', async () => {
    await render(<UpdateScreen />)
    expect(screen.getByTestId('update-floor')).toHaveStyle({
      fontSize: 18,
      lineHeight: 28,
      fontWeight: '600',
      color: board.text,
    })
  })

  test('the paragraphs are 16 px on 24 px in the board text colour', async () => {
    await render(<UpdateScreen />)
    for (const line of [COPY.tooOldNative, COPY.tooOldDocker]) {
      expect(screen.getByText(line)).toHaveStyle({
        fontSize: 16,
        lineHeight: 24,
        color: board.text,
      })
    }
    expect(screen.getByTestId('update-version')).toHaveStyle({
      fontSize: 16,
      lineHeight: 24,
      color: board.text,
    })
  })

  test('the secondary button is raised with the board hairline and label colour', async () => {
    await render(<UpdateScreen />)
    expect(screen.getByTestId('update-back')).toHaveStyle({
      backgroundColor: board.raised,
      borderColor: board.line,
      borderWidth: 1,
      borderRadius: 6,
    })
    expect(screen.getByText('Back')).toHaveStyle({
      fontSize: 14,
      lineHeight: 20,
      fontWeight: '500',
      color: board.text,
    })
  })
})
