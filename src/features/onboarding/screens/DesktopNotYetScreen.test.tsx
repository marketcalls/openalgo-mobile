// The look of DesktopNotYetScreen against the Paper board "OpenAlgo Desktop / Live dark" (a74T) and
// "OpenAlgo Desktop / Live light" (a751) in "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3). The
// literal values were read with get_computed_styles and are pinned here per look: the body surface,
// the heading 18/28 semibold, the two paragraphs 16/24, the secondary buttons (raised fill, line
// border), the primary Check again (ink fill, on-ink label) and the Setup help link 14/20 medium.
import { fireEvent, render, screen } from '@testing-library/react-native'
import { buildTheme, useTheme } from '~/ui/theme'
import { DesktopNotYetScreen } from './DesktopNotYetScreen'

jest.mock('~/core/platform/haptics', () => ({ tapLight: jest.fn() }))

jest.mock('~/ui/theme', () => {
  const actual = jest.requireActual('~/ui/theme')
  return { ...actual, useTheme: jest.fn(() => actual.buildTheme('dark')) }
})

const mockPush = jest.fn()
jest.mock('expo-router', () => ({
  Redirect: () => null,
  useRouter: () => ({ replace: jest.fn(), push: mockPush, dismissTo: jest.fn() }),
}))

jest.mock('~/market/session', () => ({ openServerPage: jest.fn() }))

jest.mock('../context', () => ({
  useOnboarding: () => ({
    draft: {
      desktop: {
        url: 'http://192.168.1.20:5050',
        host: '192.168.1.20:5050',
        version: '1.0.11',
      },
    },
    update: jest.fn(),
  }),
}))

const mockSubmit = jest.fn()
jest.mock('../useServerSubmit', () => ({
  useServerSubmit: () => ({ busy: false, errors: [], setErrors: jest.fn(), submit: mockSubmit }),
}))

const mockedTheme = jest.mocked(useTheme)

// Board values per look, read from the Paper file's computed styles.
const BOARD = {
  light: {
    surface: '#ffffff',
    text: '#0f0f0f',
    raised: '#f6f6f6',
    line: '#e3e3e3',
    ink: '#0f0f0f',
    onInk: '#fcfcfc',
  },
  dark: {
    surface: '#0a0a0a',
    text: '#f3f3f3',
    raised: '#131313',
    line: '#1e1e1e',
    ink: '#f3f3f3',
    onInk: '#0a0a0a',
  },
} as const

describe.each(['light', 'dark'] as const)('DesktopNotYetScreen in the Live %s look', (scheme) => {
  const board = BOARD[scheme]

  beforeEach(() => {
    mockedTheme.mockReturnValue(buildTheme(scheme))
    mockPush.mockReset()
    mockSubmit.mockReset()
  })

  test('the screen is the look surface', async () => {
    await render(<DesktopNotYetScreen />)
    expect(screen.getByTestId('desktop-not-yet')).toHaveStyle({
      backgroundColor: board.surface,
    })
  })

  test('the heading is 18/28 semibold in the look text colour', async () => {
    await render(<DesktopNotYetScreen />)
    expect(screen.getByTestId('desktop-not-yet-reason')).toHaveStyle({
      color: board.text,
      fontSize: 18,
      lineHeight: 28,
      fontWeight: '600',
    })
  })

  test('the two paragraphs are 16/24 regular in the look text colour', async () => {
    await render(<DesktopNotYetScreen />)
    for (const id of ['desktop-not-yet-fix', 'desktop-not-yet-browser']) {
      expect(screen.getByTestId(id)).toHaveStyle({
        color: board.text,
        fontSize: 16,
        lineHeight: 24,
      })
    }
  })

  test('Open in browser is a raised secondary with a line border', async () => {
    await render(<DesktopNotYetScreen />)
    expect(screen.getByTestId('desktop-not-yet-open')).toHaveStyle({
      backgroundColor: board.raised,
      borderColor: board.line,
    })
  })

  test('Check again is the ink primary with its on-ink label', async () => {
    await render(<DesktopNotYetScreen />)
    expect(screen.getByTestId('desktop-not-yet-check')).toHaveStyle({
      backgroundColor: board.ink,
    })
    expect(screen.getByText('Check again')).toHaveStyle({
      color: board.onInk,
      fontSize: 14,
      lineHeight: 20,
      fontWeight: '500',
    })
  })

  test('Change address is a raised secondary with a line border', async () => {
    await render(<DesktopNotYetScreen />)
    expect(screen.getByTestId('desktop-not-yet-back')).toHaveStyle({
      backgroundColor: board.raised,
      borderColor: board.line,
    })
  })

  test('Setup help is a 14/20 medium underlined link in the look text colour', async () => {
    await render(<DesktopNotYetScreen />)
    expect(screen.getByText('Setup help')).toHaveStyle({
      color: board.text,
      fontSize: 14,
      lineHeight: 20,
      fontWeight: '500',
      textDecorationLine: 'underline',
    })
    fireEvent.press(screen.getByTestId('desktop-not-yet-help'))
    expect(mockPush).toHaveBeenCalledWith('/help')
  })
})
