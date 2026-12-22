import { act, render, screen } from '@testing-library/react-native'
import { Platform, StyleSheet } from 'react-native'
import { usePrefs } from '~/core/config/prefs'
import type { ServerProfile } from '~/core/config/profile'
import { useConnection } from '~/core/services/connection'
import { type Services, ServicesProvider } from '~/core/services/services'
import { contrastRatio } from '~/ui/contrast'
import { ThemeProvider } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import {
  ACCOUNT_COPY,
  AccountScreen,
  accountLook,
  CHOICE_MIN_HEIGHT,
  choiceInk,
  labelId,
  ROW_MIN_HEIGHT,
  TITLE_MIN_HEIGHT,
} from './AccountScreen'

const mockPush = jest.fn()
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }))
// the lock's passcode check is the app shell's native binding
jest.mock('~/core/services/deps', () => ({
  defaultDeps: { lock: { available: async () => true } },
}))
// the mode read and the stored release are the screen's queries: account.test.tsx runs them
jest.mock('../api', () => ({ useAnalyzer: () => 'live' }))
const mockUpdate: { current: { version: string } | null } = { current: null }
jest.mock('../update', () => ({ useStoredUpdate: () => mockUpdate.current }))
// the Sign-in group pins its own look (SignInGroup.look.test.tsx)
jest.mock('../components/SignInGroup', () => ({ SignInGroup: () => null }))
// The icon's tint and size come through to the host View, so the marks' colours can be read.
jest.mock('expo-symbols', () => {
  const { createElement } = require('react')
  const { View } = require('react-native')
  return {
    SymbolView: (p: { testID?: string; tintColor?: string; size?: number }) =>
      createElement(View, { testID: p.testID, tintColor: p.tintColor, size: p.size }),
  }
})

const SCHEMES = ['light', 'dark'] as const

const PROFILE = {
  id: 'p0123456789ab',
  restOrigin: 'https://algo.example.com',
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

const flat = (testID: string) =>
  StyleSheet.flatten(screen.getByTestId(testID, { includeHiddenElements: true }).props.style)

async function show(theme: 'light' | 'dark') {
  usePrefs.setState({ theme, appLock: true, lockAfterMs: 300_000, updateCheck: true })
  await render(
    <ServicesProvider value={SERVICES}>
      <ThemeProvider>
        <AccountScreen />
      </ThemeProvider>
    </ServicesProvider>,
  )
  // the lock's availability settles after the first render
  await act(async () => {})
}

beforeEach(() => {
  useConnection.getState().reset()
  mockUpdate.current = { version: '99.0.0' }
})
afterEach(() => {
  // Android's row replaces Platform.OS for its test
  jest.restoreAllMocks()
})

describe('the Account tab stays readable', () => {
  test.each(SCHEMES)('Live %s: the title reaches 4.5:1 on its band', (scheme) => {
    const look = accountLook(scheme)
    expect(contrastRatio(look.text, look.canvas)).toBeGreaterThanOrEqual(4.5)
  })

  test.each(SCHEMES)(
    'Live %s: every word reaches 4.5:1 on the body, and on a pressed row too',
    (scheme) => {
      const look = accountLook(scheme)
      for (const ground of [look.surface, look.raised]) {
        for (const [role, hex] of [
          ['text', look.text],
          ['text2', look.text2],
          ['text3', look.text3],
        ] as const) {
          expect([role, ground, contrastRatio(hex, ground) >= 4.5]).toEqual([role, ground, true])
        }
      }
    },
  )

  test.each(SCHEMES)(
    "Live %s: a segment's word reaches 4.5:1 on its plate, chosen or not",
    (scheme) => {
      const look = accountLook(scheme)
      for (const on of [true, false]) {
        const ink = choiceInk(look, on)
        // a bare segment shows the track through it
        const plate = ink.plate === 'transparent' ? look.raised : ink.plate
        expect(contrastRatio(ink.ink, plate)).toBeGreaterThanOrEqual(4.5)
      }
    },
  )

  test("the title's band is the board's 56 dp at the least; every row and segment a 44 dp target", () => {
    expect(TITLE_MIN_HEIGHT).toBe(56)
    expect(ROW_MIN_HEIGHT).toBeGreaterThanOrEqual(44)
    expect(CHOICE_MIN_HEIGHT).toBeGreaterThanOrEqual(44)
  })
})

// The tab's look, pinned to the components MobileHeader (CaE1), MobileSection (CaE8),
// MobileListRow (CaE7), Segmented (Ca1I), Field (Ca1O), ToolsBody (CaEM), ActionSheetBody (CaEK)
// and SetupHelpBody (CaF2) of the Paper file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3),
// each look's roles of these names: the boards "Account / Live dark" (a6SV) and "Account / Live
// light" (a6T1) could not be read (see AccountScreen.tsx). If the boards differ, change this too.
describe('the v3 Account look', () => {
  test('Live dark', () => {
    expect(accountLook('dark')).toEqual({
      canvas: '#040404',
      surface: '#0a0a0a',
      raised: '#131313',
      line: '#1e1e1e',
      grid: '#141414',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
    })
  })

  test('Live light', () => {
    expect(accountLook('light')).toEqual({
      canvas: '#f5f5f5',
      surface: '#ffffff',
      raised: '#f6f6f6',
      line: '#e3e3e3',
      grid: '#f0f0f0',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
    })
  })

  test.each(SCHEMES)("Live %s: each colour is the v3 palette's role of the same name", (scheme) => {
    const look = accountLook(scheme)
    const roles: Record<string, string> = tokens.roles[scheme]
    for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
  })

  test.each(SCHEMES)(
    'Live %s: a chosen segment lifts onto the surface inside the line; the others are bare',
    (scheme) => {
      const look = accountLook(scheme)
      expect(choiceInk(look, true)).toEqual({
        plate: look.surface,
        edge: look.line,
        ink: look.text,
      })
      expect(choiceInk(look, false)).toEqual({
        plate: 'transparent',
        edge: 'transparent',
        ink: look.text2,
      })
    },
  )
})

describe('the Account tab draws the spec', () => {
  test.each(SCHEMES)(
    'Live %s: the title on the header band, the body on the surface',
    async (scheme) => {
      const look = accountLook(scheme)
      await show(scheme)
      const page = screen.getByTestId('account-screen')
      expect(StyleSheet.flatten(page.props.style).backgroundColor).toBe(look.surface)
      expect(StyleSheet.flatten(page.props.contentContainerStyle)).toMatchObject({
        paddingBottom: 24,
      })
      expect(flat('account-title-band')).toMatchObject({
        minHeight: TITLE_MIN_HEIGHT,
        paddingHorizontal: 16,
        backgroundColor: look.canvas,
        borderBottomWidth: 1,
        borderBottomColor: look.line,
      })
      expect(flat('account-title')).toMatchObject({
        fontSize: 24,
        lineHeight: 32,
        fontWeight: '600',
        letterSpacing: -0.48,
        color: look.text,
      })
      expect(screen.getByTestId('account-title')).toHaveProp('accessibilityRole', 'header')
    },
  )

  test.each(SCHEMES)(
    "Live %s: each group's micro label, its lines, and its notes",
    async (scheme) => {
      const look = accountLook(scheme)
      await show(scheme)
      for (const key of ['server', 'mode', 'broker', 'settings', 'about']) {
        expect(flat(labelId(key))).toMatchObject({
          fontSize: 12,
          lineHeight: 16,
          fontWeight: '500',
          letterSpacing: 0.72,
          textTransform: 'uppercase',
          color: look.text3,
        })
      }
      for (const id of ['account-url', 'analyzer-mode', 'broker-status', 'app-name']) {
        expect([id, flat(id)]).toEqual([
          id,
          expect.objectContaining({
            fontSize: 16,
            lineHeight: 24,
            fontWeight: '500',
            color: look.text,
          }),
        ])
      }
      for (const id of [
        'account-version',
        'account-broker',
        'account-feed',
        'analyzer-device',
        'update-caption',
        'app-version',
      ]) {
        expect([id, flat(id)]).toEqual([
          id,
          expect.objectContaining({ fontSize: 12, lineHeight: 16, color: look.text2 }),
        ])
      }
      expect(flat('account-update')).toMatchObject({
        fontSize: 16,
        lineHeight: 24,
        color: look.text,
      })
      for (const id of ['theme-label', 'lock-after-label']) {
        expect(flat(id)).toMatchObject({
          fontSize: 14,
          lineHeight: 20,
          fontWeight: '500',
          color: look.text,
        })
      }
      await act(async () => useConnection.getState().set({ semiAutoSeen: true }))
      expect(flat('analyzer-semi-auto')).toMatchObject({
        fontSize: 14,
        lineHeight: 20,
        color: look.text2,
      })
    },
  )

  test.each(SCHEMES)(
    'Live %s: the links are full-bleed rows between the rules, ruled off from each other',
    async (scheme) => {
      const look = accountLook(scheme)
      await show(scheme)
      for (const id of ['account-server-rows', 'account-links']) {
        expect(flat(id)).toMatchObject({
          marginHorizontal: -16,
          borderTopWidth: 1,
          borderBottomWidth: 1,
          borderTopColor: look.line,
          borderBottomColor: look.line,
        })
      }
      const links = [
        'link-one-tap',
        'link-diagnostics',
        'link-backup',
        'link-lost-phone',
        'link-help',
        'link-privacy',
      ]
      for (const [i, id] of links.entries()) {
        const last = i === links.length - 1
        expect([id, flat(id)]).toEqual([
          id,
          expect.objectContaining({
            minHeight: ROW_MIN_HEIGHT,
            paddingLeft: 16,
            paddingRight: 12,
            backgroundColor: look.surface,
            borderBottomColor: look.grid,
            borderBottomWidth: last ? 0 : 1,
          }),
        ])
      }
      expect(flat('link-server')).toMatchObject({ borderBottomWidth: 0 })
      expect(flat('link-one-tap-state')).toMatchObject({
        fontSize: 14,
        lineHeight: 20,
        color: look.text2,
      })
      const marks = [
        'link-server-chevron',
        ...links.map((id) => `${id}-${id === 'link-privacy' ? 'external' : 'chevron'}`),
      ]
      for (const id of marks) {
        const mark = screen.getByTestId(id, { includeHiddenElements: true })
        expect([id, mark.props.tintColor]).toEqual([id, look.text3])
      }
    },
  )

  test.each(SCHEMES)(
    'Live %s: the switches sit in rows, and Theme and Lock after are Segmented controls',
    async (scheme) => {
      const look = accountLook(scheme)
      await show(scheme)
      for (const id of ['row-app-lock', 'row-update-check']) {
        expect([id, flat(id)]).toEqual([
          id,
          expect.objectContaining({
            minHeight: ROW_MIN_HEIGHT,
            marginHorizontal: -16,
            paddingLeft: 16,
            paddingRight: 12,
          }),
        ])
      }
      for (const id of ['theme-choices', 'lock-after-choices']) {
        expect(flat(id)).toMatchObject({
          paddingHorizontal: 2,
          borderRadius: 6,
          backgroundColor: look.raised,
        })
      }
      // the theme follows the look; 5 min is the chosen lock
      const chosen = [`theme-${scheme}`, 'lock-after-300000']
      for (const id of [
        'theme-system',
        'theme-dark',
        'theme-light',
        'lock-after-60000',
        'lock-after-300000',
        'lock-after-900000',
      ]) {
        const ink = choiceInk(look, chosen.includes(id))
        expect([id, flat(id)]).toEqual([
          id,
          expect.objectContaining({ minHeight: CHOICE_MIN_HEIGHT, paddingVertical: 2 }),
        ])
        expect([id, flat(`${id}-plate`)]).toEqual([
          id,
          expect.objectContaining({
            borderRadius: 4,
            borderWidth: 1,
            backgroundColor: ink.plate,
            borderColor: ink.edge,
          }),
        ])
      }
    },
  )

  test('on Android the hide-content switch is the same row', async () => {
    jest.replaceProperty(Platform, 'OS', 'android')
    await show('light')
    expect(flat('row-hide-content')).toMatchObject({
      minHeight: ROW_MIN_HEIGHT,
      marginHorizontal: -16,
      paddingLeft: 16,
      paddingRight: 12,
    })
    expect(screen.getByTestId('row-hide-content')).toHaveTextContent(ACCOUNT_COPY.hideContent)
  })

  test('the words stay as they were, and the labels in their own case', async () => {
    await show('dark')
    const words = (id: string) => screen.getByTestId(id).props.children
    expect(words('account-title')).toBe('Account')
    expect(words(labelId('server'))).toBe('Server')
    expect(words(labelId('mode'))).toBe('Trading mode')
    expect(words(labelId('broker'))).toBe('Broker')
    expect(words(labelId('settings'))).toBe('Settings')
    expect(words(labelId('about'))).toBe('About')
    expect(words('account-url')).toBe('https://algo.example.com')
    expect(words('account-version')).toBe('OpenAlgo 2.0.3.7')
    expect(words('account-broker')).toBe('Broker: zerodha')
    expect(words('account-feed')).toBe('Live feed')
    expect(words('analyzer-mode')).toBe('LIVE')
    expect(words('broker-status')).toBe('Not checked yet')
    expect(words('theme-label')).toBe('Theme')
    expect(words('lock-after-label')).toBe('Lock after')
    expect(words('update-caption')).toBe(ACCOUNT_COPY.updateCaption)
    expect(words('account-update')).toBe('Version 99.0.0 is available')
    expect(screen.getByTestId('row-app-lock')).toHaveTextContent('App lock')
    expect(screen.getByTestId('row-update-check')).toHaveTextContent(ACCOUNT_COPY.updateCheck)
    expect(screen.getByTestId('theme-choices')).toHaveTextContent('SystemDarkLight')
    expect(screen.getByTestId('lock-after-choices')).toHaveTextContent('1 min5 min15 min')
    expect(screen.getByTestId('link-server')).toHaveTextContent('Server settings')
    expect(screen.getByTestId('account-links')).toHaveTextContent(
      'One-tap tradingOffDiagnosticsBack up and restoreLost phoneHelp & aboutPrivacy policy',
    )
  })
})
