// The look of SignedOutScreen against the Paper board "Signed out / Live dark" (a6N4) and
// "Signed out / Live light" (a6NO) in "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3).
// The literal values were read with get_computed_styles and are pinned here per look: the screen
// surface, the heading 18/28 semibold, the paragraph 16/24 in text, the muted line 14/20 in text 2,
// and the primary "Sign in again" button (ink fill, on-ink label 14/20 medium).
import { render, screen } from '@testing-library/react-native'
import { buildTheme, useTheme } from '~/ui/theme'
import { SIGNED_OUT_COPY, signedOutReason } from '../copy'
import { SignedOutScreen } from './SignedOutScreen'

jest.mock('~/ui/theme', () => {
  const actual = jest.requireActual('~/ui/theme')
  return { ...actual, useTheme: jest.fn(() => actual.buildTheme('dark')) }
})

jest.mock('~/core/platform/haptics', () => ({ tapLight: jest.fn() }))

jest.mock('expo-router', () => ({
  Redirect: () => null,
  useRouter: () => ({ replace: jest.fn(), push: jest.fn(), dismissTo: jest.fn() }),
}))

jest.mock('~/core/auth/contract', () => ({
  useDeviceKit: () => ({ clearSignedOutNotice: jest.fn(async () => {}) }),
}))

jest.mock('~/core/config/urlRules', () => ({
  classifyHost: () => 'home',
  normalizeServerUrl: () => ({ ok: true, host: '192.168.1.20:5000' }),
}))

jest.mock('../context', () => ({
  useOnboarding: () => ({
    deps: { allowDevHosts: false },
    draft: {
      signedOut: { deviceName: 'Pixel 8' },
      existing: { restOrigin: 'http://192.168.1.20:5000' },
    },
    update: jest.fn(),
  }),
}))

jest.mock('../useServerSubmit', () => ({
  useServerSubmit: () => ({ busy: false, errors: [], setErrors: jest.fn(), submit: jest.fn() }),
}))

const mockedTheme = jest.mocked(useTheme)

// Board values per look, read from the Paper file's computed styles.
const BOARD = {
  light: {
    surface: '#ffffff',
    text: '#0f0f0f',
    text2: '#525252',
    ink: '#0f0f0f',
    onInk: '#fcfcfc',
  },
  dark: {
    surface: '#0a0a0a',
    text: '#f3f3f3',
    text2: '#ababab',
    ink: '#f3f3f3',
    onInk: '#0a0a0a',
  },
} as const

describe.each(['light', 'dark'] as const)('SignedOutScreen in the Live %s look', (scheme) => {
  const board = BOARD[scheme]

  beforeEach(() => {
    mockedTheme.mockReturnValue(buildTheme(scheme))
  })

  test('the screen is the look surface', async () => {
    await render(<SignedOutScreen />)
    expect(screen.getByTestId('signedout-screen')).toHaveStyle({
      backgroundColor: board.surface,
    })
  })

  test('the heading is 18/28 semibold in the look text', async () => {
    await render(<SignedOutScreen />)
    expect(screen.getByText(SIGNED_OUT_COPY.title)).toHaveStyle({
      fontSize: 18,
      lineHeight: 28,
      fontWeight: '600',
      color: board.text,
    })
  })

  test('the reason paragraph is 16/24 in the look text', async () => {
    await render(<SignedOutScreen />)
    expect(screen.getByTestId('signedout-reason')).toHaveTextContent(signedOutReason('Pixel 8'))
    expect(screen.getByTestId('signedout-reason')).toHaveStyle({
      fontSize: 16,
      lineHeight: 24,
      color: board.text,
    })
  })

  test('the kept line is 14/20 in text 2', async () => {
    await render(<SignedOutScreen />)
    expect(screen.getByText(SIGNED_OUT_COPY.kept)).toHaveStyle({
      fontSize: 14,
      lineHeight: 20,
      color: board.text2,
    })
  })

  test('the Sign in again button is the ink fill with the on-ink label 14/20 medium', async () => {
    await render(<SignedOutScreen />)
    expect(screen.getByTestId('signedout-signin')).toHaveStyle({
      backgroundColor: board.ink,
      borderRadius: 6,
    })
    expect(screen.getByText('Sign in again')).toHaveStyle({
      fontSize: 14,
      lineHeight: 20,
      fontWeight: '500',
      color: board.onInk,
    })
  })
})
