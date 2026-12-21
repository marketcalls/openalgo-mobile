// The look of DeviceScreen against the Paper board "Sign in / Live light" (a6LJ) and
// "Sign in / Live dark" (a6LE), and the approved state's "Broker logged out" (a6OI, dark) in
// "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3). The literal values were read with
// get_computed_styles and are pinned here per look. The code panel itself is stubbed: its own
// look is not this screen's.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { buildTheme, useTheme } from '~/ui/theme'
import { DeviceScreen } from './DeviceScreen'

jest.mock('~/core/platform/haptics', () => ({ tapLight: jest.fn() }))

jest.mock('~/ui/theme', () => {
  const actual = jest.requireActual('~/ui/theme')
  return { ...actual, useTheme: jest.fn(() => actual.buildTheme('dark')) }
})

const mockReplace = jest.fn()
jest.mock('expo-router', () => ({
  Redirect: () => null,
  useRouter: () => ({ replace: mockReplace, dismissTo: jest.fn() }),
}))

const mockCheck = jest.fn()
jest.mock('~/core/auth/contract', () => ({
  useDeviceKit: () => ({
    check: mockCheck,
    revoke: jest.fn(() => Promise.resolve()),
  }),
}))

jest.mock('../context', () => ({
  useOnboarding: () => ({
    draft: {
      server: {
        url: 'http://192.168.1.20:5000',
        host: '192.168.1.20:5000',
        device: { kind: 'on', endpoints: { origin: 'http://192.168.1.20:5000' } },
      },
    },
    update: jest.fn(),
  }),
}))

jest.mock('../useServerSubmit', () => ({
  useServerSubmit: () => ({ busy: false, errors: [], setErrors: jest.fn(), submit: jest.fn() }),
}))

// The stub approves at once, so the screen's own after-approval states are what is drawn.
jest.mock('../components/DeviceCodePanel', () => {
  const { Pressable, Text } = jest.requireActual('react-native')
  return {
    DeviceCodePanel: ({ onApproved }: { onApproved: (s: unknown) => void }) => (
      <Pressable testID="stub-approve" onPress={() => onApproved({ tokens: {}, endpoints: {} })}>
        <Text>stub</Text>
      </Pressable>
    ),
  }
})

const mockedTheme = jest.mocked(useTheme)

// Board values per look: the screen surface, the destructive red (the error line), and the
// primary ink button with its label (the Continue after a broker check).
const BOARD = {
  light: {
    surface: '#ffffff',
    loss: '#cd1622',
    ink: '#0f0f0f',
    onInk: '#fcfcfc',
  },
  dark: {
    surface: '#0a0a0a',
    loss: '#ff5e5e',
    ink: '#f3f3f3',
    onInk: '#0a0a0a',
  },
} as const

describe.each(['light', 'dark'] as const)('DeviceScreen in the Live %s look', (scheme) => {
  const board = BOARD[scheme]

  beforeEach(() => {
    mockedTheme.mockReturnValue(buildTheme(scheme))
    mockCheck.mockReset()
    mockReplace.mockReset()
  })

  test('the screen is the look surface', async () => {
    await render(<DeviceScreen />)
    expect(screen.getByTestId('device-screen')).toHaveStyle({ backgroundColor: board.surface })
  })

  test('a broker that is logged out shows the ink Continue with its on-ink label', async () => {
    mockCheck.mockResolvedValue({ kind: 'ok', broker: 'zerodha', brokerSession: 'logged_out' })
    await render(<DeviceScreen />)
    await act(async () => fireEvent.press(screen.getByTestId('stub-approve')))
    const cont = await screen.findByTestId('device-continue')
    expect(cont).toHaveStyle({ backgroundColor: board.ink })
    expect(screen.getByText('Continue')).toHaveStyle({
      color: board.onInk,
      fontSize: 14,
      lineHeight: 20,
      fontWeight: '500',
    })
  })

  test('a failed check shows the error line in the look destructive red', async () => {
    mockCheck.mockResolvedValue({ kind: 'error', error: new Error('nope') })
    await render(<DeviceScreen />)
    await act(async () => fireEvent.press(screen.getByTestId('stub-approve')))
    await waitFor(() => expect(screen.getByTestId('device-error')).toBeOnTheScreen())
    expect(screen.getByTestId('device-error')).toHaveStyle({ color: board.loss })
  })
})
