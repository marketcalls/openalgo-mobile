import { act, render, screen, within } from '@testing-library/react-native'
import { Platform, StyleSheet } from 'react-native'
import { usePrefs } from '~/core/config/prefs'
import type { ServerProfile } from '~/core/config/profile'
import { useConnection } from '~/core/services/connection'
import { type Services, ServicesProvider } from '~/core/services/services'
import { contrastRatio } from '~/ui/contrast'
import type { IconName } from '~/ui/Icon'
import { segmentInk } from '~/ui/Segmented'
import { ThemeProvider } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import {
  ACCOUNT_COPY,
  AccountScreen,
  accountLook,
  CHOICE_MIN_HEIGHT,
  infoId,
  labelId,
  ROW_DETAIL_MIN_HEIGHT,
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
// The icon's tint, size and glyph come through to the host View, so the marks can be read.
jest.mock('expo-symbols', () => {
  const { createElement } = require('react')
  const { View } = require('react-native')
  return {
    SymbolView: (p: { testID?: string; tintColor?: string; size?: number; name?: unknown }) =>
      createElement(View, { testID: p.testID, tintColor: p.tintColor, size: p.size, name: p.name }),
  }
})

const SCHEMES = ['light', 'dark'] as const

// The platform's mono face, as the app's other mono words use it (Paper's Geist Mono is not bundled).
const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' })

// Each row's leading icon on the boards (MobileListRow's icon names, Lucide), as the platform's
// glyph: SF Symbols on iOS, Material Symbols on Android. The update check is not on the boards
// (they draw the Play build): its glyph says an app update.
const ROW_ICONS: [string, string, IconName][] = [
  ['link-server', 'server', { ios: 'server.rack', android: 'dns' }],
  ['row-app-lock', 'lock', { ios: 'lock', android: 'lock' }],
  ['row-update-check', '(not drawn)', { ios: 'arrow.down.app', android: 'system_update' }],
  ['link-one-tap', 'zap', { ios: 'bolt', android: 'bolt' }],
  ['link-diagnostics', 'activity', { ios: 'waveform.path.ecg', android: 'ecg' }],
  ['link-backup', 'archive', { ios: 'archivebox', android: 'archive' }],
  ['link-lost-phone', 'smartphone', { ios: 'iphone', android: 'smartphone' }],
  ['link-help', 'circle-question-mark', { ios: 'questionmark.circle', android: 'help' }],
  ['link-privacy', 'shield', { ios: 'shield', android: 'shield' }],
]

/** A host element's flattened style. */
const styleOf = (n: { props: { style?: unknown } } | null) =>
  StyleSheet.flatten(n?.props.style as never) ?? {}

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
        const ink = segmentInk(scheme, on)
        // a bare segment shows the track through it
        const plate = ink.fill === 'transparent' ? look.raised : ink.fill
        expect(contrastRatio(ink.text, plate)).toBeGreaterThanOrEqual(4.5)
      }
    },
  )

  test.each(SCHEMES)(
    "Live %s: the chosen segment's edge holds 3:1 on the track and on its own plate",
    (scheme) => {
      const look = accountLook(scheme)
      const chosen = segmentInk(scheme, true)
      // the track is the raised grey; the segment's own plate is the accent soft
      expect(contrastRatio(chosen.edge, look.raised)).toBeGreaterThanOrEqual(3)
      expect(contrastRatio(chosen.edge, chosen.fill)).toBeGreaterThanOrEqual(3)
    },
  )

  test.each(SCHEMES)(
    "Live %s: a row's icon holds 3:1 on the body and on a pressed row",
    (scheme) => {
      const look = accountLook(scheme)
      for (const ground of [look.surface, look.raised]) {
        expect(contrastRatio(look.text2, ground)).toBeGreaterThanOrEqual(3)
      }
    },
  )

  test("the title's band is the board's 56 dp at the least; every row and segment a 44 dp target", () => {
    expect(TITLE_MIN_HEIGHT).toBe(56)
    expect(ROW_MIN_HEIGHT).toBeGreaterThanOrEqual(44)
    expect(ROW_DETAIL_MIN_HEIGHT).toBeGreaterThanOrEqual(44)
    expect(CHOICE_MIN_HEIGHT).toBeGreaterThanOrEqual(44)
  })
})

// The tab's look, pinned to the boards "Account / Live dark" (a6SV) and "Account / Live light"
// (a6T1) of the Paper file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3), drawn by
// AccountBody (CaEL) from MobileSection (CaE8) and MobileListRow (CaE7), with the title band of
// MobileHeader (CaE1), each look's roles of these names. If the boards differ, change this too.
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
    "Live %s: a chosen segment takes the app's one selected look (accent soft, accent edge and word, 600); the others are bare",
    (scheme) => {
      const roles = tokens.roles[scheme]
      expect(segmentInk(scheme, true)).toEqual({
        fill: roles.accentSoft,
        edge: roles.accent,
        text: roles.accent,
        weight: '600',
      })
      expect(segmentInk(scheme, false)).toEqual({
        fill: 'transparent',
        edge: 'transparent',
        text: roles.text2,
        weight: '500',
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
      // the boards' faces: the address in mono at 400, the broker's state at 400, the mode and
      // the app's name at 600, each 16 on a 24 dp line in the text colour
      expect(flat('account-url')).toMatchObject({
        fontFamily: MONO,
        fontSize: 16,
        lineHeight: 24,
        fontWeight: '400',
        color: look.text,
      })
      for (const [id, weight] of [
        ['broker-status', '400'],
        ['analyzer-mode', '600'],
        ['app-name', '600'],
      ] as const) {
        expect([id, flat(id)]).toEqual([
          id,
          expect.objectContaining({
            fontSize: 16,
            lineHeight: 24,
            fontWeight: weight,
            color: look.text,
          }),
        ])
        expect([id, flat(id).fontFamily]).toEqual([id, undefined])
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
      // the Theme and Lock after names are the blocks' body lines, 6 dp over their segments
      for (const id of ['theme-label', 'lock-after-label']) {
        expect(flat(id)).toMatchObject({
          fontSize: 16,
          lineHeight: 24,
          fontWeight: '400',
          color: look.text,
        })
      }
      for (const id of ['theme-choices', 'lock-after-choices']) {
        expect(flat(id)).toMatchObject({ marginTop: 6 })
      }
      // the Semi-Auto note is the mode block's caption
      await act(async () => useConnection.getState().set({ semiAutoSeen: true }))
      expect(flat('analyzer-semi-auto')).toMatchObject({
        fontSize: 12,
        lineHeight: 16,
        color: look.text2,
      })
      expect(screen.getByTestId(infoId('mode'))).toContainElement(
        screen.getByTestId('analyzer-semi-auto'),
      )
    },
  )

  test.each(SCHEMES)(
    "Live %s: each section's lines sit in a full-bleed block inside its ruled rows",
    async (scheme) => {
      const look = accountLook(scheme)
      await show(scheme)
      // every section's rows: full bleed between 1 dp rules in the line colour
      for (const id of [
        'account-server-rows',
        'account-mode-rows',
        'account-broker-rows',
        'account-settings-rows',
        'account-links',
        'account-about-rows',
      ]) {
        expect([id, flat(id)]).toEqual([
          id,
          expect.objectContaining({
            marginHorizontal: -16,
            borderTopWidth: 1,
            borderBottomWidth: 1,
            borderTopColor: look.line,
            borderBottomColor: look.line,
          }),
        ])
      }
      const blocks: [string, string, string[]][] = [
        [
          'server',
          'account-server-rows',
          ['account-url', 'account-version', 'account-broker', 'account-feed'],
        ],
        ['mode', 'account-mode-rows', ['analyzer-mode', 'analyzer-device']],
        ['broker', 'account-broker-rows', ['broker-status']],
        ['theme', 'account-settings-rows', ['theme-label', 'theme-choices']],
        ['lock-after', 'account-settings-rows', ['lock-after-label', 'lock-after-choices']],
      ]
      for (const [key, rows, lines] of blocks) {
        const block = screen.getByTestId(infoId(key))
        expect(screen.getByTestId(rows)).toContainElement(block)
        for (const id of lines) expect(block).toContainElement(screen.getByTestId(id))
        // 16 at the sides, 14 above and below, the lines 4 apart, a grid rule beneath
        expect([key, flat(infoId(key))]).toEqual([
          key,
          expect.objectContaining({
            paddingHorizontal: 16,
            paddingVertical: 14,
            gap: 4,
            backgroundColor: look.surface,
            borderBottomWidth: 1,
            borderBottomColor: look.grid,
          }),
        ])
      }
      // the server's block heads its rows, over Server settings
      const serverRows = screen.getByTestId('account-server-rows')
      expect(serverRows.children[0]).toBe(screen.getByTestId(infoId('server')))
      // About is the board's About row: the mark and the lines 12 apart, the lines 2 apart, no rule
      const about = screen.getByTestId(infoId('about'))
      expect(screen.getByTestId('account-about-rows')).toContainElement(about)
      expect(flat(infoId('about'))).toMatchObject({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 16,
        paddingVertical: 14,
        backgroundColor: look.surface,
      })
      expect(flat(infoId('about')).borderBottomWidth ?? 0).toBe(0)
      expect(styleOf(screen.getByTestId('app-name').parent)).toMatchObject({ gap: 2 })
      expect(about).toContainElement(screen.getByTestId('app-version'))
    },
  )

  test('a logged-out broker: the login button 8 dp under the state, in the block', async () => {
    await show('dark')
    await act(async () => useConnection.getState().set({ brokerSession: 'logged_out' }))
    const button = screen.getByTestId('broker-login')
    expect(screen.getByTestId(infoId('broker'))).toContainElement(button)
    expect(styleOf(button.parent)).toMatchObject({ paddingTop: 8 })
  })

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
        // MobileListRow's trailing mark: 16 dp, centred in a 24 dp lane
        expect([id, mark.props.size]).toEqual([id, 16])
        expect([id, styleOf(mark.parent)]).toEqual([
          id,
          expect.objectContaining({ minWidth: 24, alignItems: 'center', justifyContent: 'center' }),
        ])
      }
    },
  )

  test.each(SCHEMES)(
    'Live %s: every row leads with its 20 dp icon in a 24 dp lane, 12 dp before the title, in text 2',
    async (scheme) => {
      const look = accountLook(scheme)
      await show(scheme)
      for (const [row, board, name] of ROW_ICONS) {
        const icon = screen.getByTestId(`icon-${row}`, { includeHiddenElements: true })
        const lane = icon.parent
        expect([row, board, icon.props.size, icon.props.tintColor, icon.props.name]).toEqual([
          row,
          board,
          20,
          look.text2,
          name,
        ])
        expect([row, styleOf(lane)]).toEqual([
          row,
          expect.objectContaining({ minWidth: 24, alignItems: 'center', justifyContent: 'center' }),
        ])
        // the lane is the row's first part, 12 dp before its title (the row's gap)
        const host = screen.getByTestId(row)
        expect([row, host.children[0]]).toEqual([row, lane])
        expect([row, styleOf(host).gap]).toEqual([row, 12])
      }
    },
  )

  test('on Android the hide-content row leads with its icon too', async () => {
    jest.replaceProperty(Platform, 'OS', 'android')
    await show('dark')
    const icon = screen.getByTestId('icon-row-hide-content', { includeHiddenElements: true })
    expect(icon.props).toMatchObject({
      size: 20,
      tintColor: accountLook('dark').text2,
      name: { ios: 'eye.slash', android: 'visibility_off' },
    })
    expect(screen.getByTestId('row-hide-content').children[0]).toBe(icon.parent)
    expect(styleOf(icon.parent)).toMatchObject({ minWidth: 24 })
  })

  test.each(SCHEMES)(
    'Live %s: the switches sit in rows, and Theme and Lock after are Segmented controls',
    async (scheme) => {
      const look = accountLook(scheme)
      await show(scheme)
      // full bleed inside the Settings section's ruled rows (which carry the -16), as MobileListRow:
      // 16 in at the left, 12 at the right, 8 above and below; a row with a line under its title
      // (the update check's caption) is MobileListRow's 60 dp row with a detail
      const settings = screen.getByTestId('account-settings-rows')
      for (const [id, minHeight] of [
        ['row-app-lock', ROW_MIN_HEIGHT],
        ['row-update-check', ROW_DETAIL_MIN_HEIGHT],
      ] as const) {
        expect(settings).toContainElement(screen.getByTestId(id))
        expect([id, flat(id)]).toEqual([
          id,
          expect.objectContaining({
            minHeight,
            paddingLeft: 16,
            paddingRight: 12,
            paddingVertical: 8,
            backgroundColor: look.surface,
          }),
        ])
        expect([id, flat(id).marginHorizontal ?? 0]).toEqual([id, 0])
      }
      // ruled off from the next by the grid colour; the section's last row has no rule of its own
      expect(flat('row-app-lock')).toMatchObject({
        borderBottomWidth: 1,
        borderBottomColor: look.grid,
      })
      expect(flat('row-update-check')).toMatchObject({ borderBottomWidth: 0 })
      // the update check's caption and a stored update are its lines under the title
      for (const id of ['update-caption', 'account-update']) {
        expect(screen.getByTestId('row-update-check')).toContainElement(screen.getByTestId(id))
      }
      expect(styleOf(screen.getByTestId('update-caption').parent)).toMatchObject({
        flex: 1,
        minWidth: 0,
        gap: 2,
      })
      // the switch in its 44 dp lane
      expect(styleOf(screen.getByTestId('pref-app-lock').parent)).toMatchObject({
        minWidth: 44,
        minHeight: 44,
      })
      for (const id of ['theme-choices', 'lock-after-choices']) {
        expect(flat(id)).toMatchObject({
          paddingHorizontal: 2,
          borderRadius: 6,
          backgroundColor: look.raised,
        })
      }
      // the theme follows the look; 5 min is the chosen lock
      const chosen = [`theme-${scheme}`, 'lock-after-300000']
      const words: Record<string, string> = {
        'theme-system': 'System',
        'theme-dark': 'Dark',
        'theme-light': 'Light',
        'lock-after-60000': '1 min',
        'lock-after-300000': '5 min',
        'lock-after-900000': '15 min',
      }
      for (const [id, word] of Object.entries(words)) {
        const ink = segmentInk(scheme, chosen.includes(id))
        expect([id, flat(id)]).toEqual([
          id,
          expect.objectContaining({ minHeight: CHOICE_MIN_HEIGHT, paddingVertical: 2 }),
        ])
        expect([id, flat(`${id}-plate`)]).toEqual([
          id,
          expect.objectContaining({
            borderRadius: 4,
            borderWidth: 1,
            backgroundColor: ink.fill,
            borderColor: ink.edge,
          }),
        ])
        const label = within(screen.getByTestId(`${id}-plate`)).getByText(word)
        expect([id, StyleSheet.flatten(label.props.style)]).toEqual([
          id,
          expect.objectContaining({
            fontSize: 14,
            lineHeight: 20,
            color: ink.text,
            fontWeight: ink.weight,
          }),
        ])
      }
    },
  )

  test('on Android the hide-content switch is the same row, the section’s last', async () => {
    jest.replaceProperty(Platform, 'OS', 'android')
    await show('light')
    const look = accountLook('light')
    expect(screen.getByTestId('account-settings-rows')).toContainElement(
      screen.getByTestId('row-hide-content'),
    )
    expect(flat('row-hide-content')).toMatchObject({
      minHeight: ROW_MIN_HEIGHT,
      paddingLeft: 16,
      paddingRight: 12,
      paddingVertical: 8,
      borderBottomWidth: 0,
    })
    expect(flat('row-hide-content').marginHorizontal ?? 0).toBe(0)
    // the update check is ruled off from it
    expect(flat('row-update-check')).toMatchObject({
      borderBottomWidth: 1,
      borderBottomColor: look.grid,
    })
    expect(screen.getByTestId('row-hide-content')).toHaveTextContent(ACCOUNT_COPY.hideContent)
  })

  test('a phone without a passcode says so under the App lock row, as its line', async () => {
    jest.requireMock('~/core/services/deps').defaultDeps.lock.available = async () => false
    try {
      await show('dark')
      const line = screen.getByTestId('app-lock-unavailable')
      expect(screen.getByTestId('row-app-lock')).toContainElement(line)
      expect(StyleSheet.flatten(line.props.style)).toMatchObject({
        fontSize: 12,
        lineHeight: 16,
        color: accountLook('dark').text2,
      })
      expect(line).toHaveTextContent(ACCOUNT_COPY.noPasscode)
      expect(flat('row-app-lock')).toMatchObject({ minHeight: ROW_DETAIL_MIN_HEIGHT })
    } finally {
      jest.requireMock('~/core/services/deps').defaultDeps.lock.available = async () => true
    }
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
    // the row's title, then its lines: the caption and the stored update
    expect(screen.getByTestId('row-update-check')).toHaveTextContent(
      `${ACCOUNT_COPY.updateCheck}${ACCOUNT_COPY.updateCaption}Version 99.0.0 is available`,
    )
    expect(screen.getByTestId('theme-choices')).toHaveTextContent('SystemDarkLight')
    expect(screen.getByTestId('lock-after-choices')).toHaveTextContent('1 min5 min15 min')
    expect(screen.getByTestId('link-server')).toHaveTextContent('Server settings')
    expect(screen.getByTestId('account-links')).toHaveTextContent(
      'One-tap tradingOffDiagnosticsBack up and restoreLost phoneHelp & aboutPrivacy policy',
    )
  })
})
