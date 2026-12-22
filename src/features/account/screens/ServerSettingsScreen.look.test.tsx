import { act, fireEvent, render, screen, userEvent } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import {
  type AuthControl,
  AuthControlContext,
  type DeviceKit,
  DeviceKitContext,
} from '~/core/auth/contract'
import { usePrefs } from '~/core/config/prefs'
import type { ServerProfile } from '~/core/config/profile'
import { useConnection } from '~/core/services/connection'
import { type Services, ServicesProvider } from '~/core/services/services'
import { COPY } from '~/features/onboarding'
import { contrastRatio } from '~/ui/contrast'
import { ThemeProvider, withAlpha } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import {
  alertInk,
  FIELD_MIN_HEIGHT,
  SAVE_MIN_HEIGHT,
  ServerSettingsScreen,
  STATUS_ROW_MIN_HEIGHT,
  saveInk,
  serverSettingsLook,
} from './ServerSettingsScreen'

// the header is the account sub-screens' own (ScreenHeader.look.test.tsx pins it)
jest.mock('expo-router', () => ({ Stack: { Screen: () => null } }))
// the screen reads the dev-host switch and the clock from the shell's deps
jest.mock('~/core/services/deps', () => ({
  defaultDeps: { allowDevHosts: false, now: () => 0 },
}))
// The icon's tint and size come through to the host View, so the glyphs' colours can be read.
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

// the screen reads the saved profile, and a feed test saves through it and restarts the feed
const SERVICES = {
  profile: { get: () => PROFILE, update: async () => {} },
  realtime: { stop: () => {}, start: () => {} },
} as unknown as Services

const testFeed = jest.fn()
const CONTROL = { testFeed } as unknown as AuthControl
const KIT = {} as unknown as DeviceKit

/** `top` at `alpha` laid over `under`, both #rrggbb: what a faded layer shows. */
const blend = (top: string, alpha: number, under: string) => {
  const at = (hex: string, i: number) => Number.parseInt(hex.slice(i, i + 2), 16)
  const mix = (i: number) =>
    Math.round(at(top, i) * alpha + at(under, i) * (1 - alpha))
      .toString(16)
      .padStart(2, '0')
  return `#${mix(1)}${mix(3)}${mix(5)}`
}

const flat = (testID: string) =>
  StyleSheet.flatten(screen.getByTestId(testID, { includeHiddenElements: true }).props.style)

async function show(theme: 'light' | 'dark') {
  usePrefs.setState({ theme })
  await render(
    <ServicesProvider value={SERVICES}>
      <DeviceKitContext.Provider value={KIT}>
        <AuthControlContext.Provider value={CONTROL}>
          <ThemeProvider>
            <ServerSettingsScreen />
          </ThemeProvider>
        </AuthControlContext.Provider>
      </DeviceKitContext.Provider>
    </ServicesProvider>,
  )
}

beforeEach(() => {
  useConnection.getState().reset()
  testFeed.mockReset()
})

describe('server settings stay readable', () => {
  test.each(SCHEMES)(
    'Live %s: the values, labels, keys, the note and the errors reach 4.5:1 on the body',
    (scheme) => {
      const look = serverSettingsLook(scheme)
      for (const [role, hex] of [
        ['text', look.text],
        ['text2', look.text2],
        ['loss', look.loss],
      ] as const) {
        expect([role, contrastRatio(hex, look.surface) >= 4.5]).toEqual([role, true])
      }
    },
  )

  test.each(SCHEMES)(
    'Live %s: an address and the placeholder reach 4.5:1 in the field',
    (scheme) => {
      const look = serverSettingsLook(scheme)
      expect(contrastRatio(look.text, look.raised)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(look.text3, look.raised)).toBeGreaterThanOrEqual(4.5)
      // the field's edge is seen against the body (3:1, a control's boundary)
      expect(contrastRatio(look.edge, look.surface)).toBeGreaterThanOrEqual(3)
    },
  )

  test.each(SCHEMES)(
    "Live %s: Save's word reaches 4.5:1 on its plate, enabled or not",
    (scheme) => {
      const look = serverSettingsLook(scheme)
      for (const enabled of [true, false]) {
        const { plate, ink } = saveInk(look, enabled)
        expect([enabled, contrastRatio(ink, plate) >= 4.5]).toEqual([enabled, true])
      }
    },
  )

  test.each(SCHEMES)(
    'Live %s: a disabled Save recedes through a quieter colour at full strength, not a fade',
    (scheme) => {
      const look = serverSettingsLook(scheme)
      expect(saveInk(look, false)).toEqual({
        plate: look.raised,
        edge: look.line,
        ink: look.text3,
      })
      expect(contrastRatio(look.text3, look.raised)).toBeLessThan(
        contrastRatio(look.onInk, look.ink),
      )
    },
  )

  test("the spec's half-strength Save would fall under 4.5:1 in Live light, and the app's dimmed Button under it in Live dark", () => {
    const light = serverSettingsLook('light')
    expect(
      contrastRatio(blend(light.onInk, 0.5, light.surface), blend(light.ink, 0.5, light.surface)),
    ).toBeLessThan(4.5)
    const dark = serverSettingsLook('dark')
    // src/ui/Button in dark: a quarter of the ink, the word in the muted text colour
    expect(
      contrastRatio(tokens.dark.mutedForeground, withAlpha(dark.ink, 0.25), dark.surface),
    ).toBeLessThan(4.5)
  })

  test.each(SCHEMES)(
    "Live %s: an alert's words reach 4.5:1 on its soft ground, and its glyph 3:1",
    (scheme) => {
      const look = serverSettingsLook(scheme)
      for (const tone of ['warning', 'profit'] as const) {
        const ink = alertInk(look, tone)
        expect([tone, contrastRatio(ink.text, ink.ground, look.surface) >= 4.5]).toEqual([
          tone,
          true,
        ])
        expect([tone, contrastRatio(ink.icon, ink.ground, look.surface) >= 3]).toEqual([tone, true])
      }
    },
  )

  test('each field and Save is a 44 dp target at the least', () => {
    expect(FIELD_MIN_HEIGHT).toBeGreaterThanOrEqual(44)
    expect(SAVE_MIN_HEIGHT).toBeGreaterThanOrEqual(44)
  })
})

// The screen's look. The boards "Server settings / Live dark" (a6ZL) and "Server settings / Live
// light" (a70R) of the Paper file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3) could not be
// read (see ServerSettingsScreen.tsx): it is pinned to the components it follows, Field (Ca1O),
// Input (Ca1E), Button (CaS), InlineAlert (Ca14) and KeyValueList (Ca27), in their Live dark and
// Live light tones. If the boards differ, change this too.
describe('the v3 server settings look', () => {
  test('Live dark', () => {
    expect(serverSettingsLook('dark')).toEqual({
      surface: '#0a0a0a',
      raised: '#131313',
      line: '#1e1e1e',
      grid: '#141414',
      edge: '#636363',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      ink: '#f3f3f3',
      onInk: '#0a0a0a',
      loss: '#ff5e5e',
      profit: '#3ddf7d',
      profitSoft: '#0a371b',
      warning: '#f9c635',
      warningSoft: '#3a2c01',
    })
  })

  test('Live light', () => {
    expect(serverSettingsLook('light')).toEqual({
      surface: '#ffffff',
      raised: '#f6f6f6',
      line: '#e3e3e3',
      grid: '#f0f0f0',
      edge: '#808080',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
      ink: '#0f0f0f',
      onInk: '#fcfcfc',
      loss: '#cd1622',
      profit: '#007a34',
      profitSoft: '#dcf7e2',
      warning: '#976200',
      warningSoft: '#fbeec9',
    })
  })

  test.each(SCHEMES)("Live %s: each colour is the v3 palette's role of the same name", (scheme) => {
    const look = serverSettingsLook(scheme)
    const roles: Record<string, string> = tokens.roles[scheme]
    for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
  })

  test('Save: the on-ink word on the ink; disabled, text 3 on the raised plate inside the line', () => {
    expect(saveInk(serverSettingsLook('dark'), true)).toEqual({
      plate: '#f3f3f3',
      edge: 'transparent',
      ink: '#0a0a0a',
    })
    expect(saveInk(serverSettingsLook('light'), false)).toEqual({
      plate: '#f6f6f6',
      edge: '#e3e3e3',
      ink: '#6e6e6e',
    })
  })

  test("an alert: the tone's soft ground inside its 40% edge, the glyph in the tone, the words in the text colour", () => {
    expect(alertInk(serverSettingsLook('dark'), 'warning')).toEqual({
      ground: '#3a2c01',
      edge: '#f9c63566',
      icon: '#f9c635',
      text: '#f3f3f3',
    })
    expect(alertInk(serverSettingsLook('light'), 'warning')).toEqual({
      ground: '#fbeec9',
      edge: '#97620066',
      icon: '#976200',
      text: '#0f0f0f',
    })
    expect(alertInk(serverSettingsLook('dark'), 'profit')).toEqual({
      ground: '#0a371b',
      edge: '#3ddf7d66',
      icon: '#3ddf7d',
      text: '#f3f3f3',
    })
    expect(alertInk(serverSettingsLook('light'), 'profit')).toEqual({
      ground: '#dcf7e2',
      edge: '#007a3466',
      icon: '#007a34',
      text: '#0f0f0f',
    })
  })
})

describe('server settings draw the specs', () => {
  test.each(SCHEMES)(
    'Live %s: the body on the surface, the summary a key-value list in its panel',
    async (scheme) => {
      const look = serverSettingsLook(scheme)
      await show(scheme)
      const page = screen.getByTestId('server-settings')
      expect(StyleSheet.flatten(page.props.style).backgroundColor).toBe(look.surface)
      expect(StyleSheet.flatten(page.props.contentContainerStyle)).toMatchObject({
        padding: 16,
        gap: 24,
      })
      expect(flat('server-status')).toMatchObject({
        borderWidth: 1,
        borderRadius: 8,
        paddingHorizontal: 12,
        borderColor: look.line,
      })
      const ids = ['server', 'feed', 'transport']
      for (const [i, id] of ids.entries()) {
        expect([id, flat(`server-status-row-${id}`)]).toEqual([
          id,
          expect.objectContaining({
            minHeight: STATUS_ROW_MIN_HEIGHT,
            borderBottomColor: look.grid,
            borderBottomWidth: i < ids.length - 1 ? 1 : 0,
          }),
        ])
        expect([id, flat(`server-status-${id}-label`)]).toEqual([
          id,
          expect.objectContaining({ fontSize: 14, lineHeight: 20, color: look.text2 }),
        ])
        expect([id, flat(`server-status-${id}`)]).toEqual([
          id,
          expect.objectContaining({
            fontSize: 14,
            lineHeight: 20,
            color: look.text,
            textAlign: 'right',
          }),
        ])
      }
    },
  )

  test.each(SCHEMES)(
    "Live %s: Field's calm labels over the onboarding boards' address fields",
    async (scheme) => {
      const look = serverSettingsLook(scheme)
      await show(scheme)
      for (const id of ['server-url-label', 'feed-url-label']) {
        expect([id, flat(id)]).toEqual([
          id,
          expect.objectContaining({
            fontSize: 14,
            lineHeight: 20,
            fontWeight: '500',
            color: look.text,
          }),
        ])
      }
      for (const id of ['server-url', 'feed-url']) {
        expect([id, flat(id)]).toEqual([
          id,
          expect.objectContaining({
            minHeight: FIELD_MIN_HEIGHT,
            borderWidth: 1,
            borderRadius: 6,
            paddingHorizontal: 12,
            fontSize: 16,
            lineHeight: 24,
            backgroundColor: look.raised,
            borderColor: look.edge,
            color: look.text,
          }),
        ])
        expect(screen.getByTestId(id)).toHaveProp('placeholderTextColor', look.text3)
        // a field never fades: it has no opacity of its own
        expect(flat(id).opacity).toBeUndefined()
      }
      await fireEvent.changeText(
        screen.getByTestId('server-url'),
        'https://algo.example.com/dashboard',
      )
      expect(flat('server-using')).toMatchObject({
        fontSize: 12,
        lineHeight: 16,
        color: look.text2,
      })
    },
  )

  test.each(SCHEMES)(
    'Live %s: Save is the raised plate until the address changes, then the ink',
    async (scheme) => {
      const look = serverSettingsLook(scheme)
      await show(scheme)
      const off = saveInk(look, false)
      expect(screen.getByTestId('server-save')).toBeDisabled()
      expect(flat('server-save')).toMatchObject({
        minHeight: SAVE_MIN_HEIGHT,
        borderRadius: 6,
        borderWidth: 1,
        paddingHorizontal: 15,
        backgroundColor: off.plate,
        borderColor: off.edge,
      })
      expect(flat('server-save').opacity).toBeUndefined()
      expect(flat('server-save-label')).toMatchObject({
        fontSize: 14,
        lineHeight: 20,
        fontWeight: '500',
        color: off.ink,
      })
      await fireEvent.changeText(screen.getByTestId('server-url'), 'https://algo2.example.com')
      const on = saveInk(look, true)
      expect(screen.getByTestId('server-save')).toBeEnabled()
      expect(flat('server-save')).toMatchObject({
        backgroundColor: on.plate,
        borderColor: on.edge,
      })
      expect(flat('server-save-label')).toMatchObject({ color: on.ink })
      // Test live feed is the kit's secondary Button, a 44 dp target at the least
      expect(flat('feed-test').minHeight).toBeGreaterThanOrEqual(44)
      expect(flat('feed-test')).toMatchObject({
        backgroundColor: look.raised,
        borderColor: look.line,
      })
    },
  )

  test.each(SCHEMES)('Live %s: an error line is 14 on 20 in the loss colour', async (scheme) => {
    const look = serverSettingsLook(scheme)
    await show(scheme)
    await fireEvent.changeText(screen.getByTestId('server-url'), 'not an address')
    await userEvent.press(screen.getByTestId('server-save'))
    const [line] = screen.getAllByTestId('server-error')
    expect(StyleSheet.flatten(line?.props.style)).toMatchObject({
      fontSize: 14,
      lineHeight: 20,
      color: look.loss,
    })
  })

  test.each(SCHEMES)(
    'Live %s: the http warning and the other-host confirm are warning InlineAlerts',
    async (scheme) => {
      const look = serverSettingsLook(scheme)
      const ink = alertInk(look, 'warning')
      await show(scheme)
      await fireEvent.changeText(screen.getByTestId('server-url'), 'http://192.168.1.20:5000')
      await userEvent.press(screen.getByTestId('server-save'))
      await fireEvent.changeText(screen.getByTestId('feed-url'), 'wss://feed.example.net/ws')
      await userEvent.press(screen.getByTestId('feed-test'))
      for (const id of ['http-warning', 'feed-host-warning']) {
        expect([id, flat(id)]).toEqual([
          id,
          expect.objectContaining({
            padding: 12,
            borderRadius: 6,
            borderWidth: 1,
            backgroundColor: ink.ground,
            borderColor: ink.edge,
          }),
        ])
        expect([id, flat(`${id}-text`)]).toEqual([
          id,
          expect.objectContaining({ fontSize: 14, lineHeight: 20, color: ink.text }),
        ])
        const icon = screen.getByTestId(`${id}-icon`, { includeHiddenElements: true })
        expect([id, icon.props.tintColor, icon.props.size]).toEqual([id, ink.icon, 16])
      }
      expect(screen.getByTestId('http-warning-text')).toHaveTextContent(COPY.httpWarning)
    },
  )

  const LIVE = { ok: true, broker: 'zerodha', ping: true } as const
  const TIMEOUT = { ok: false, reason: 'timeout' } as const
  test.each([
    ['light', LIVE, 'feed-live-box', 'feed-live', 'profit'],
    ['dark', LIVE, 'feed-live-box', 'feed-live', 'profit'],
    ['light', TIMEOUT, 'feed-polling', 'feed-polling-text', 'warning'],
    ['dark', TIMEOUT, 'feed-polling', 'feed-polling-text', 'warning'],
  ] as const)(
    'Live %s: a feed test that answers %o shows %s',
    async (scheme, answer, box, text, tone) => {
      const look = serverSettingsLook(scheme)
      const ink = alertInk(look, tone)
      testFeed.mockResolvedValueOnce(answer)
      await show(scheme)
      await userEvent.press(screen.getByTestId('feed-test'))
      await act(async () => {})
      expect(flat(box)).toMatchObject({
        padding: 12,
        borderRadius: 6,
        borderWidth: 1,
        backgroundColor: ink.ground,
        borderColor: ink.edge,
      })
      expect(flat(text)).toMatchObject({ fontSize: 14, lineHeight: 20, color: ink.text })
      const icon = screen.getByTestId(`${box}-icon`, { includeHiddenElements: true })
      expect(icon.props.tintColor).toBe(ink.icon)
      expect(screen.getByTestId(text)).toHaveTextContent(
        tone === 'profit' ? COPY.feedLive : COPY.feedFailed,
      )
    },
  )

  test('the words stay as they were', async () => {
    useConnection.getState().set({ feed: 'live', transport: 'https' })
    await show('dark')
    const words = (id: string) => screen.getByTestId(id).props.children
    expect(words('server-url-label')).toBe('Server address')
    expect(words('feed-url-label')).toBe('Live feed')
    expect(words('server-save-label')).toBe('Save server address')
    expect(words('server-status-server-label')).toBe('Server')
    expect(words('server-status-feed-label')).toBe('Live feed')
    expect(words('server-status-transport-label')).toBe('Connection')
    expect(words('server-status-server')).toBe('algo.example.com · OpenAlgo 2.0.3.7')
    expect(words('server-status-feed')).toBe('Streaming')
    expect(words('server-status-transport')).toBe('Encrypted (https)')
    expect(screen.getByTestId('server-url')).toHaveProp('accessibilityLabel', 'Server address')
    expect(screen.getByTestId('server-url')).toHaveProp('placeholder', 'https://algo.example.com')
    expect(screen.getByTestId('feed-url')).toHaveProp('accessibilityLabel', 'Live feed address')
    expect(screen.getByTestId('feed-url')).toHaveProp('placeholder', 'wss://algo.example.com/ws')
    expect(screen.getByTestId('feed-test')).toHaveTextContent('Test live feed')
  })
})
