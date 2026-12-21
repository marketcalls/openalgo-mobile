// The look of DeviceOffScreen against the Paper board "Device sign-in off / Live dark" (a6MO) and
// "Device sign-in off / Live light" (a6MW) in "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3).
// The literal values were read with get_computed_styles and are pinned here per look: the body
// surface, the heading 18/28 semibold, the paragraph 16/24, the secondary button (raised fill,
// line border), the primary Check again (ink fill, on-ink label) and the Setup help link 14/20.
import { fireEvent, render, screen } from '@testing-library/react-native'
import { buildTheme, useTheme } from '~/ui/theme'
import { DeviceOffScreen } from './DeviceOffScreen'

jest.mock('~/core/platform/haptics', () => ({ tapLight: jest.fn() }))

jest.mock('~/ui/theme', () => {
  const actual = jest.requireActual('~/ui/theme')
  return { ...actual, useTheme: jest.fn(() => actual.buildTheme('dark')) }
})

const mockReplace = jest.fn()
const mockPush = jest.fn()
jest.mock('expo-router', () => ({
  Redirect: () => null,
  useRouter: () => ({ replace: mockReplace, push: mockPush, dismissTo: jest.fn() }),
}))

jest.mock('~/market/session', () => ({ openServerPage: jest.fn() }))

jest.mock('../context', () => ({
  useOnboarding: () => ({
    draft: {
      server: {
        url: 'http://192.168.1.20:5000',
        host: '192.168.1.20:5000',
        caps: { host: 'http://192.168.1.20:5000', version: '2.0.3.6', product: 'web' },
        device: { kind: 'off', reason: 'turned_off' },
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

describe.each(['light', 'dark'] as const)('DeviceOffScreen in the Live %s look', (scheme) => {
  const board = BOARD[scheme]

  beforeEach(() => {
    mockedTheme.mockReturnValue(buildTheme(scheme))
    mockReplace.mockReset()
    mockPush.mockReset()
    mockSubmit.mockReset()
  })

  test('the screen is the look surface', async () => {
    await render(<DeviceOffScreen />)
    expect(screen.getByTestId('device-off-screen')).toHaveStyle({
      backgroundColor: board.surface,
    })
  })

  test('the heading is 18/28 semibold in the look text colour', async () => {
    await render(<DeviceOffScreen />)
    expect(screen.getByTestId('device-off-reason')).toHaveStyle({
      color: board.text,
      fontSize: 18,
      lineHeight: 28,
      fontWeight: '600',
    })
  })

  test('the explanation is 16/24 regular in the look text colour', async () => {
    await render(<DeviceOffScreen />)
    expect(screen.getByTestId('device-off-fix')).toHaveStyle({
      color: board.text,
      fontSize: 16,
      lineHeight: 24,
    })
  })

  test('Open Device sign-in admin is a raised secondary with a line border', async () => {
    await render(<DeviceOffScreen />)
    const admin = screen.getByTestId('device-off-admin')
    expect(admin).toHaveStyle({ backgroundColor: board.raised, borderColor: board.line })
    expect(screen.getByText('Open Device sign-in admin')).toHaveStyle({
      color: board.text,
      fontSize: 14,
      lineHeight: 20,
      fontWeight: '500',
    })
  })

  test('Check again is the ink primary with its on-ink label', async () => {
    await render(<DeviceOffScreen />)
    expect(screen.getByTestId('device-off-check')).toHaveStyle({ backgroundColor: board.ink })
    expect(screen.getByText('Check again')).toHaveStyle({
      color: board.onInk,
      fontSize: 14,
      lineHeight: 20,
      fontWeight: '500',
    })
  })

  test('Change address is a raised secondary with a line border', async () => {
    await render(<DeviceOffScreen />)
    expect(screen.getByTestId('device-off-back')).toHaveStyle({
      backgroundColor: board.raised,
      borderColor: board.line,
    })
  })

  test('Setup help is a 14/20 medium underlined link in the look text colour', async () => {
    await render(<DeviceOffScreen />)
    expect(screen.getByText('Setup help')).toHaveStyle({
      color: board.text,
      fontSize: 14,
      lineHeight: 20,
      fontWeight: '500',
      textDecorationLine: 'underline',
    })
    fireEvent.press(screen.getByTestId('device-off-help'))
    expect(mockPush).toHaveBeenCalledWith('/help')
  })
})
