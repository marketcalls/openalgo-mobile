import { render, screen, userEvent, within } from '@testing-library/react-native'
import { Platform, StyleSheet } from 'react-native'
import {
  type AuthControl,
  AuthControlContext,
  type AuthState,
  type DeviceInfo,
} from '~/core/auth/contract'
import { usePrefs } from '~/core/config/prefs'
import type { ServerProfile } from '~/core/config/profile'
import { type Services, ServicesProvider } from '~/core/services/services'
import { contrastRatio } from '~/ui/contrast'
import { ThemeProvider } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import {
  devicesUrl,
  LOST_DEVICE_COPY,
  LostPhoneScreen,
  lostPhoneLook,
  ROW_MIN_HEIGHT,
  rowGround,
} from './LostPhoneScreen'

// the header is the account sub-screens' own (ScreenHeader.look.test.tsx pins it)
jest.mock('expo-router', () => ({ Stack: { Screen: () => null } }))
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }))
// The icon's tint and size come through to the host View, so the mark's colour can be read.
jest.mock('expo-symbols', () => {
  const { createElement } = require('react')
  const { View } = require('react-native')
  return {
    SymbolView: (p: { testID?: string; tintColor?: string; size?: number }) =>
      createElement(View, { testID: p.testID, tintColor: p.tintColor, size: p.size }),
  }
})

const SCHEMES = ['light', 'dark'] as const

// The boards set the address in Geist Mono, which the app does not bundle: the platform mono.
const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' })

const ORIGIN = 'https://algo.example.com'

const PROFILE = {
  id: 'p0123456789ab',
  restOrigin: ORIGIN,
  wsUrl: 'wss://algo.example.com/ws',
  feedMode: 'live',
  httpWarningAcked: false,
  serverVersion: '2.0.3.7',
  broker: 'zerodha',
  createdAt: 0,
  lastFeedRetryAt: null,
} as unknown as ServerProfile

// the screen reads only the saved profile from the container
const SERVICES = { profile: { get: () => PROFILE } } as unknown as Services

const PIXEL: DeviceInfo = {
  name: 'Pixel 8',
  scopes: ['write:orders', 'read:account', 'read:market'],
  signedInAt: Date.UTC(2026, 10, 24, 4, 0),
  deviceId: 'dev-0f3a9c',
}

const flat = (testID: string) =>
  StyleSheet.flatten(screen.getByTestId(testID, { includeHiddenElements: true }).props.style)

async function show(theme: 'light' | 'dark', state: Partial<AuthState> = {}) {
  usePrefs.setState({ theme })
  const snapshot = {
    device: PIXEL,
    availability: null,
    status: 'ok',
    viewOnly: false,
    ...state,
  } as AuthState
  const control = { subscribe: () => () => {}, getState: () => snapshot } as unknown as AuthControl
  await render(
    <ServicesProvider value={SERVICES}>
      <AuthControlContext.Provider value={control}>
        <ThemeProvider>
          <LostPhoneScreen />
        </ThemeProvider>
      </AuthControlContext.Provider>
    </ServicesProvider>,
  )
}

describe('lost phone stays readable', () => {
  test.each(SCHEMES)(
    'Live %s: every word reaches 4.5:1 on the body, and on a pressed row and the Copy plate too',
    (scheme) => {
      const look = lostPhoneLook(scheme)
      for (const ground of [look.surface, look.raised]) {
        // text 3 is the row's address (the boards a703 and a713), a word: 4.5:1 too
        for (const [role, hex] of [
          ['text', look.text],
          ['text2', look.text2],
          ['text3', look.text3],
        ] as const) {
          expect([role, ground, contrastRatio(hex, ground) >= 4.5]).toEqual([role, ground, true])
        }
        // the external-link mark (text 2 on the boards) is a glyph: 3:1 at the least
        expect(contrastRatio(look.text2, ground)).toBeGreaterThanOrEqual(3)
      }
    },
  )

  test.each(SCHEMES)(
    "Live %s: the row's words and mark, as drawn, against the row at rest and pressed",
    async (scheme) => {
      const look = lostPhoneLook(scheme)
      await show(scheme)
      const mark = screen.getByTestId('lost-open-devices-external', {
        includeHiddenElements: true,
      })
      for (const ground of [rowGround(look, false), rowGround(look, true)]) {
        for (const id of ['lost-open-devices-title', 'lost-open-devices-address']) {
          const ratio = contrastRatio(flat(id).color as string, ground)
          expect([id, ground, ratio >= 4.5]).toEqual([id, ground, true])
        }
        expect(contrastRatio(mark.props.tintColor, ground)).toBeGreaterThanOrEqual(3)
      }
    },
  )

  test.each(SCHEMES)(
    'Live %s: the row and Copy device name are 44 dp targets at the least',
    async (scheme) => {
      expect(ROW_MIN_HEIGHT).toBeGreaterThanOrEqual(44)
      await show(scheme)
      expect(flat('lost-open-devices').minHeight).toBeGreaterThanOrEqual(44)
      expect(flat('lost-copy-name').minHeight).toBeGreaterThanOrEqual(44)
    },
  )

  test.each(SCHEMES)('Live %s: no word fades', async (scheme) => {
    await show(scheme)
    for (const id of [
      'lost-intro',
      'lost-step-title',
      'lost-step-body',
      'lost-open-devices-title',
      'lost-open-devices-address',
      'lost-password',
      'lost-copy-name',
    ]) {
      expect([id, flat(id).opacity]).toEqual([id, undefined])
    }
  })
})

// The screen's look: the boards "Lost phone / Live dark" (a703) and "Lost phone / Live light"
// (a713) of the Paper file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3), drawn by AccountPage
// (CaEY, page "lost-phone"), read 2026-12-22 (get_jsx and get_computed_styles, a706 and a716): the
// colours are the v3 palette's roles of the same names. If the boards change, change this too.
describe('the v3 lost phone look', () => {
  test('Live dark', () => {
    expect(lostPhoneLook('dark')).toEqual({
      surface: '#0a0a0a',
      raised: '#131313',
      line: '#1e1e1e',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
    })
  })

  test('Live light', () => {
    expect(lostPhoneLook('light')).toEqual({
      surface: '#ffffff',
      raised: '#f6f6f6',
      line: '#e3e3e3',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
    })
  })

  test.each(SCHEMES)("Live %s: each colour is the v3 palette's role of the same name", (scheme) => {
    const look = lostPhoneLook(scheme)
    const roles: Record<string, string> = tokens.roles[scheme]
    for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
  })

  test('the row: the surface at rest, the raised ground while pressed', () => {
    expect(rowGround(lostPhoneLook('dark'), false)).toBe('#0a0a0a')
    expect(rowGround(lostPhoneLook('dark'), true)).toBe('#131313')
    expect(rowGround(lostPhoneLook('light'), false)).toBe('#ffffff')
    expect(rowGround(lostPhoneLook('light'), true)).toBe('#f6f6f6')
  })
})

describe('lost phone draws the specs', () => {
  test.each(SCHEMES)(
    'Live %s: the body on the surface, 16 dp in, its blocks 16 apart',
    async (scheme) => {
      const look = lostPhoneLook(scheme)
      await show(scheme)
      const page = screen.getByTestId('lost-phone')
      expect(StyleSheet.flatten(page.props.style).backgroundColor).toBe(look.surface)
      expect(StyleSheet.flatten(page.props.contentContainerStyle)).toMatchObject({
        padding: 16,
        gap: 16,
      })
    },
  )

  test.each(SCHEMES)(
    "Live %s: the lead-in and the password note are a sheet body's note in text 2",
    async (scheme) => {
      const look = lostPhoneLook(scheme)
      await show(scheme)
      for (const id of ['lost-intro', 'lost-password']) {
        expect([id, flat(id)]).toEqual([
          id,
          expect.objectContaining({ fontSize: 14, lineHeight: 20, color: look.text2 }),
        ])
      }
    },
  )

  test.each(SCHEMES)(
    "Live %s: the step: its 18 (600) heading 8 dp down, 16 over the kit's paragraph",
    async (scheme) => {
      const look = lostPhoneLook(scheme)
      await show(scheme)
      // On the boards the heading (in its frame, 8 dp down) and the paragraph are each the body's
      // children, so the body's gap parts them. lost-step-1 holds both (e2e/README.md names it), so
      // it parts them by the body's own gap and adds nothing around them.
      const body = StyleSheet.flatten(screen.getByTestId('lost-phone').props.contentContainerStyle)
      const step = flat('lost-step-1')
      expect(step).toMatchObject({ gap: 16 })
      expect(step.gap).toBe(body.gap)
      for (const edge of [
        'padding',
        'paddingTop',
        'paddingBottom',
        'margin',
        'marginTop',
      ] as const) {
        expect([edge, step[edge]]).toEqual([edge, undefined])
      }
      expect(flat('lost-step-title')).toMatchObject({
        fontSize: 18,
        lineHeight: 28,
        fontWeight: '600',
        color: look.text,
        paddingTop: 8,
      })
      expect(flat('lost-step-body')).toMatchObject({
        fontSize: 16,
        lineHeight: 24,
        color: look.text,
      })
    },
  )

  test.each(SCHEMES)(
    'Live %s: Open Connected devices is a MobileListRow between the section rules, full bleed',
    async (scheme) => {
      const look = lostPhoneLook(scheme)
      await show(scheme)
      // the boards' row: at least 60 dp, 16 dp in on both sides
      expect(ROW_MIN_HEIGHT).toBe(60)
      // Pressable's style is a function of its pressed state; the host gets the unpressed one
      const row = flat('lost-open-devices')
      expect(row).toMatchObject({
        minHeight: ROW_MIN_HEIGHT,
        marginHorizontal: -16,
        paddingLeft: 16,
        paddingRight: 16,
        gap: 12,
        borderTopWidth: 1,
        borderBottomWidth: 1,
        borderTopColor: look.line,
        borderBottomColor: look.line,
        backgroundColor: look.surface,
      })
      // it grows with its words: a least height, never a set one
      expect([row.height, row.maxHeight]).toEqual([undefined, undefined])
      // the boards centre the 42 dp of words in the 60: 8 dp over and under, inside the rules, so
      // 8 dp of padding draws the boards' row at 1.0 and keeps the words off the rules when grown
      const words = 24 + 2 + 16
      expect(row.paddingVertical).toBe(8)
      expect(words + 2 * 8 + 2 * 1).toBe(ROW_MIN_HEIGHT)
      expect(flat('lost-open-devices-title')).toMatchObject({
        fontSize: 16,
        lineHeight: 24,
        fontWeight: '500',
        color: look.text,
      })
      // the address: the mono face, 12 on a 16 dp line, in text 3
      expect(flat('lost-open-devices-address')).toMatchObject({
        fontFamily: MONO,
        fontSize: 12,
        lineHeight: 16,
        color: look.text3,
      })
      // the external-link mark in text 2
      const mark = screen.getByTestId('lost-open-devices-external', {
        includeHiddenElements: true,
      })
      expect([mark.props.tintColor, mark.props.size]).toEqual([look.text2, 18])
    },
  )

  test.each(SCHEMES)(
    "Live %s: Copy device name is the kit's secondary Button: the raised plate inside the line",
    async (scheme) => {
      const look = lostPhoneLook(scheme)
      await show(scheme)
      expect(flat('lost-copy-name')).toMatchObject({
        borderRadius: 6,
        borderWidth: 1,
        backgroundColor: look.raised,
        borderColor: look.line,
      })
      const word = within(screen.getByTestId('lost-copy-name')).getByText(LOST_DEVICE_COPY.copy)
      expect(StyleSheet.flatten(word.props.style)).toMatchObject({
        fontSize: 14,
        lineHeight: 20,
        fontWeight: '500',
        color: look.text,
      })
      await userEvent.press(screen.getByTestId('lost-copy-name'))
      // "Copied" keeps the same word colour on the same plate
      const done = within(screen.getByTestId('lost-copy-name')).getByText(LOST_DEVICE_COPY.copied)
      expect(StyleSheet.flatten(done.props.style)).toMatchObject({ color: look.text })
    },
  )

  test('the words stay as they were', async () => {
    await show('dark')
    const words = (id: string) => screen.getByTestId(id).props.children
    expect(words('lost-intro')).toBe(
      'Signing out on this app needs the phone. Without it, end its sign-in on the OpenAlgo web.',
    )
    expect(words('lost-step-title')).toBe('Sign it out on the OpenAlgo web')
    expect(words('lost-step-body')).toBe(
      "On the OpenAlgo web, open Connected devices and sign out 'Pixel 8'. It stops at once, live feed included. Your API key and other apps are not affected.",
    )
    expect(words('lost-open-devices-title')).toBe('Open Connected devices')
    expect(words('lost-open-devices-address')).toBe(devicesUrl(ORIGIN))
    expect(words('lost-open-devices-address')).toBe('https://algo.example.com/devices')
    expect(words('lost-password')).toBe(
      'No web access to hand? Changing your OpenAlgo password also signs out every device.',
    )
    expect(screen.getByTestId('lost-copy-name')).toHaveTextContent('Copy device name')
    const open = screen.getByTestId('lost-open-devices')
    expect(open).toHaveProp('accessibilityRole', 'link')
    expect(open).toHaveProp('accessibilityHint', 'Opens in the browser')
  })

  test('before the sign-in record is read: "this phone", and no Copy device name', async () => {
    await show('light', { device: null })
    expect(screen.getByTestId('lost-step-body')).toHaveTextContent("sign out 'this phone'", {
      exact: false,
    })
    expect(screen.queryByTestId('lost-copy-name')).toBeNull()
  })
})
