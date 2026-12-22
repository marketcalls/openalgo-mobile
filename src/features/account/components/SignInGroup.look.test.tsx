import { render, screen } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import {
  type AuthControl,
  AuthControlContext,
  type AuthState,
  type DeviceInfo,
} from '~/core/auth/contract'
import { usePrefs } from '~/core/config/prefs'
import { contrastRatio } from '~/ui/contrast'
import { ThemeProvider } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import { SIGN_IN_COPY } from '../signIn'
import { SIGN_OUT_MIN_HEIGHT, SignInGroup, signInGroupLook } from './SignInGroup'

const mockPush = jest.fn()
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }))

const SCHEMES = ['light', 'dark'] as const

const PIXEL: DeviceInfo = {
  name: 'Pixel 8',
  scopes: ['write:orders', 'read:account', 'read:market'],
  signedInAt: Date.UTC(2026, 10, 24, 4, 0),
  deviceId: 'dev-0f3a9c',
}

async function show(theme: 'light' | 'dark', state: Partial<AuthState> = {}) {
  usePrefs.setState({ theme })
  const snapshot = {
    device: PIXEL,
    availability: null,
    status: 'ok',
    viewOnly: true,
    ...state,
  } as AuthState
  const control = { subscribe: () => () => {}, getState: () => snapshot } as unknown as AuthControl
  await render(
    <AuthControlContext.Provider value={control}>
      <ThemeProvider>
        <SignInGroup />
      </ThemeProvider>
    </AuthControlContext.Provider>,
  )
  const flat = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style)
  return {
    group: flat('account-signin'),
    label: flat('account-signin-label'),
    method: flat('account-signin-method'),
    name: flat('account-device-name'),
    scopes: flat('account-device-scopes'),
    since: flat('account-device-since'),
    viewOnly: flat('account-device-viewonly'),
    // Pressable's style is a function of its pressed state; the host gets the unpressed one
    row: flat('device-sign-out'),
    rowTitle: StyleSheet.flatten(screen.getByText(SIGN_IN_COPY.signOutDevice).props.style),
  }
}

describe('the sign-in group stays readable', () => {
  test.each(SCHEMES)(
    'Live %s: every word reaches 4.5:1 on the body, and the sign-out title on a pressed row too',
    (scheme) => {
      const look = signInGroupLook(scheme)
      for (const [role, hex] of [
        ['text', look.text],
        ['text2', look.text2],
        ['text3', look.text3],
        ['loss', look.loss],
      ] as const) {
        expect([role, contrastRatio(hex, look.surface) >= 4.5]).toEqual([role, true])
      }
      // a pressed sign-out row takes the raised ground
      expect(contrastRatio(look.loss, look.raised)).toBeGreaterThanOrEqual(4.5)
    },
  )

  test('the sign-out row is a 44 dp target or more', () => {
    expect(SIGN_OUT_MIN_HEIGHT).toBeGreaterThanOrEqual(44)
  })
})

// The group's look, pinned to the components MobileSection (CaE8), MobileListRow (CaE7),
// SetupHelpBody (CaF2) and ToolsBody (CaEM) of the Paper file "OpenAlgo Mobile v3"
// (01MAAQHKM6HBVERCW4HKKQRZE3), each look's roles of these names: the boards "Account / Live dark"
// (a6SV) and "Account / Live light" (a6T1) could not be read (see SignInGroup.tsx). If the boards
// differ, change this too.
describe('the v3 sign-in group look', () => {
  test('Live dark', () => {
    expect(signInGroupLook('dark')).toEqual({
      surface: '#0a0a0a',
      raised: '#131313',
      line: '#1e1e1e',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      loss: '#ff5e5e',
    })
  })

  test('Live light', () => {
    expect(signInGroupLook('light')).toEqual({
      surface: '#ffffff',
      raised: '#f6f6f6',
      line: '#e3e3e3',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
      loss: '#cd1622',
    })
  })

  test.each(SCHEMES)("Live %s: each colour is the v3 palette's role of the same name", (scheme) => {
    const look = signInGroupLook(scheme)
    const roles: Record<string, string> = tokens.roles[scheme]
    for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
  })
})

describe('the sign-in group draws the spec', () => {
  test.each(SCHEMES)(
    'Live %s: the micro label, the lines, and the red row between 1 dp rules',
    async (scheme) => {
      const look = signInGroupLook(scheme)
      const s = await show(scheme)
      expect(s.group).toMatchObject({ gap: 20 })
      expect(s.label).toMatchObject({
        fontSize: 12,
        lineHeight: 16,
        fontWeight: '500',
        letterSpacing: 0.72,
        textTransform: 'uppercase',
        color: look.text3,
      })
      expect(s.method).toMatchObject({
        fontSize: 16,
        lineHeight: 24,
        fontWeight: '500',
        color: look.text,
      })
      for (const line of [s.name, s.viewOnly]) {
        expect(line).toMatchObject({ fontSize: 16, lineHeight: 24, color: look.text })
      }
      for (const line of [s.scopes, s.since]) {
        expect(line).toMatchObject({ fontSize: 12, lineHeight: 16, color: look.text2 })
      }
      expect(s.row).toMatchObject({
        minHeight: SIGN_OUT_MIN_HEIGHT,
        marginHorizontal: -16,
        paddingLeft: 16,
        paddingRight: 12,
        backgroundColor: look.surface,
        borderTopWidth: 1,
        borderBottomWidth: 1,
        borderTopColor: look.line,
        borderBottomColor: look.line,
      })
      expect(s.rowTitle).toMatchObject({
        fontSize: 16,
        lineHeight: 24,
        fontWeight: '500',
        color: look.loss,
      })
    },
  )

  test('the words stay as they were, and the label is "Sign-in" in its own case', async () => {
    await show('dark')
    expect(screen.getByTestId('account-signin')).toHaveTextContent(/^Sign-in/)
    expect(screen.getByTestId('account-signin-label').props.children).toBe('Sign-in')
    expect(screen.getByTestId('account-signin-method').props.children).toBe('This device')
    expect(screen.getByTestId('account-device-name').props.children).toBe("'Pixel 8'")
    expect(screen.getByTestId('account-device-scopes').props.children).toBe(
      'Permissions: Market data · Account · Trading',
    )
    expect(screen.getByTestId('account-device-since').props.children).toBe('Signed in 24 Nov 2026')
    expect(screen.getByTestId('account-device-viewonly').props.children).toBe(SIGN_IN_COPY.viewOnly)
    expect(screen.getByTestId('device-sign-out')).toHaveTextContent('Sign out of this device')
  })
})
