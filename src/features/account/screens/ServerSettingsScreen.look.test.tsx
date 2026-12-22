import { act, fireEvent, render, screen, userEvent } from '@testing-library/react-native'
import { Alert, Dimensions, StyleSheet } from 'react-native'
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
import { COPY, serverStep } from '~/features/onboarding'
import { Button, buttonOffLook } from '~/ui/Button'
import { contrastRatio } from '~/ui/contrast'
import { ThemeProvider, withAlpha } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import {
  alertInk,
  FIELD_MIN_HEIGHT,
  MONO_FONT,
  SAVE_MIN_HEIGHT,
  ServerSettingsScreen,
  STATUS_KEY_WIDTH,
  saveInk,
  serverSettingsLook,
} from './ServerSettingsScreen'

// the header is the account sub-screens' own (ScreenHeader.look.test.tsx pins it)
jest.mock('expo-router', () => ({ Stack: { Screen: () => null } }))
// the screen reads the dev-host switch and the clock from the shell's deps
jest.mock('~/core/services/deps', () => ({
  defaultDeps: { allowDevHosts: false, now: () => 0 },
}))
// the server check, held open so Save can be seen while it runs
jest.mock('~/features/onboarding', () => ({
  ...jest.requireActual('~/features/onboarding'),
  serverStep: jest.fn(),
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
  StyleSheet.flatten(screen.getByTestId(testID, { includeHiddenElements: true }).props.style) ?? {}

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
  jest.mocked(serverStep).mockReset()
})

/** The children of `testID`'s parent, in order: its siblings and itself. */
const siblings = (testID: string) => {
  const parent = screen.getByTestId(testID, { includeHiddenElements: true }).parent
  return (parent?.children ?? []).filter((c) => typeof c !== 'string')
}

describe('server settings stay readable', () => {
  test.each(SCHEMES)(
    'Live %s: the values, headings, keys, the note, "Live feed works." and the errors reach 4.5:1 on the body',
    (scheme) => {
      const look = serverSettingsLook(scheme)
      // the keys and the "Using" note are text 3 (5.10:1 in Live light, 5.15:1 in Live dark)
      for (const [role, hex] of [
        ['text', look.text],
        ['text3', look.text3],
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
    "Live %s: a live Save's word reaches 4.5:1 on its plate; a disabled one is the app's disabled button, its word 3:1 at least over the body",
    (scheme) => {
      const look = serverSettingsLook(scheme)
      const on = saveInk(scheme, true)
      expect(contrastRatio(on.ink, on.plate, look.surface)).toBeGreaterThanOrEqual(4.5)
      // src/ui/Button holds a disabled label at 3:1 at least on every ground, as 0.5.1 did (an
      // inactive control has no WCAG text floor): 3.93:1 here in Live light, 3.92:1 in Live dark
      const off = saveInk(scheme, false)
      expect(contrastRatio(off.ink, off.plate, look.surface)).toBeGreaterThanOrEqual(3)
    },
  )

  test.each(SCHEMES)(
    "Live %s: a disabled Save recedes through the app's disabled button look, not a fade",
    (scheme) => {
      const look = serverSettingsLook(scheme)
      const off = buttonOffLook(scheme)
      expect(saveInk(scheme, false)).toEqual({
        plate: withAlpha(look.ink, off.fillAlpha),
        edge: 'transparent',
        ink: off.label,
      })
      expect(
        contrastRatio(off.label, withAlpha(look.ink, off.fillAlpha), look.surface),
      ).toBeLessThan(contrastRatio(look.onInk, look.ink))
    },
  )

  test("the board's half-strength Save would fall under 4.5:1 in Live light, under the app's disabled button too", () => {
    const light = serverSettingsLook('light')
    const half = contrastRatio(
      blend(light.onInk, 0.5, light.surface),
      blend(light.ink, 0.5, light.surface),
    )
    expect(half).toBeLessThan(4.5)
    const off = saveInk('light', false)
    expect(half).toBeLessThan(contrastRatio(off.ink, off.plate, light.surface))
  })

  test.each(SCHEMES)(
    "Live %s: a warning's words reach 4.5:1 on its soft ground, and its glyph 3:1",
    (scheme) => {
      const look = serverSettingsLook(scheme)
      const ink = alertInk(look)
      expect(contrastRatio(ink.text, ink.ground, look.surface)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(ink.icon, ink.ground, look.surface)).toBeGreaterThanOrEqual(3)
    },
  )

  test.each(SCHEMES)(
    'Live %s: "Live feed works." is the text colour on the body itself, 4.5:1 at least',
    async (scheme) => {
      const look = serverSettingsLook(scheme)
      testFeed.mockResolvedValueOnce({ ok: true, broker: 'zerodha', ping: true })
      await show(scheme)
      await userEvent.press(screen.getByTestId('feed-test'))
      await act(async () => {})
      // nothing is laid under the words: what is behind them is the body
      expect(flat('feed-live-box').backgroundColor).toBeUndefined()
      expect(flat('feed-live').backgroundColor).toBeUndefined()
      expect(contrastRatio(flat('feed-live').color, look.surface)).toBeGreaterThanOrEqual(4.5)
    },
  )

  test('each field and Save is a 44 dp target at the least', () => {
    expect(FIELD_MIN_HEIGHT).toBeGreaterThanOrEqual(44)
    expect(SAVE_MIN_HEIGHT).toBeGreaterThanOrEqual(44)
  })
})

// The screen's look: the boards "Server settings / Live dark" (a6ZL) and "Server settings / Live
// light" (a70R) of the Paper file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3), drawn by the
// AccountPage component (CaEY) at page "server" with Input (Ca1E) and Button (CaS), read
// 2026-12-22; the warnings the boards do not draw are InlineAlert (Ca14) in the warning tone. If the
// boards change, change this too.
describe('the v3 server settings look', () => {
  test('Live dark', () => {
    expect(serverSettingsLook('dark')).toEqual({
      surface: '#0a0a0a',
      raised: '#131313',
      line: '#1e1e1e',
      edge: '#636363',
      text: '#f3f3f3',
      text3: '#828282',
      ink: '#f3f3f3',
      onInk: '#0a0a0a',
      loss: '#ff5e5e',
      warning: '#f9c635',
      warningSoft: '#3a2c01',
    })
  })

  test('Live light', () => {
    expect(serverSettingsLook('light')).toEqual({
      surface: '#ffffff',
      raised: '#f6f6f6',
      line: '#e3e3e3',
      edge: '#808080',
      text: '#0f0f0f',
      text3: '#6e6e6e',
      ink: '#0f0f0f',
      onInk: '#fcfcfc',
      loss: '#cd1622',
      warning: '#976200',
      warningSoft: '#fbeec9',
    })
  })

  test.each(SCHEMES)("Live %s: each colour is the v3 palette's role of the same name", (scheme) => {
    const look = serverSettingsLook(scheme)
    const roles: Record<string, string> = tokens.roles[scheme]
    for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
  })

  test("Save: the on-ink word on the ink; disabled, the app's disabled button, text 3 on the ink at 12%", () => {
    expect(saveInk('dark', true)).toEqual({
      plate: '#f3f3f3',
      edge: 'transparent',
      ink: '#0a0a0a',
    })
    expect(saveInk('light', true)).toEqual({
      plate: '#0f0f0f',
      edge: 'transparent',
      ink: '#fcfcfc',
    })
    expect(saveInk('dark', false)).toEqual({
      plate: '#f3f3f31f',
      edge: 'transparent',
      ink: '#828282',
    })
    expect(saveInk('light', false)).toEqual({
      plate: '#0f0f0f1f',
      edge: 'transparent',
      ink: '#6e6e6e',
    })
  })

  test("a warning: the warning's soft ground inside its 40% edge, the glyph in the warning colour, the words in the text colour", () => {
    expect(alertInk(serverSettingsLook('dark'))).toEqual({
      ground: '#3a2c01',
      edge: '#f9c63566',
      icon: '#f9c635',
      text: '#f3f3f3',
    })
    expect(alertInk(serverSettingsLook('light'))).toEqual({
      ground: '#fbeec9',
      edge: '#97620066',
      icon: '#976200',
      text: '#0f0f0f',
    })
  })
})

describe('server settings draw the specs', () => {
  test.each(SCHEMES)(
    "Live %s: the body on the surface, 16 dp in and its parts 16 apart; the summary the board's panel",
    async (scheme) => {
      const look = serverSettingsLook(scheme)
      // at the OS font scale 1.0, the board's (ServerSettingsScreen.fit.test.tsx grows it)
      const dims = jest.spyOn(Dimensions, 'get').mockImplementation(() => ({
        width: 412,
        height: 915,
        scale: 3,
        fontScale: 1,
      }))
      try {
        await show(scheme)
      } finally {
        dims.mockRestore()
      }
      const page = screen.getByTestId('server-settings')
      expect(StyleSheet.flatten(page.props.style).backgroundColor).toBe(look.surface)
      expect(StyleSheet.flatten(page.props.contentContainerStyle)).toMatchObject({
        padding: 16,
        gap: 16,
      })
      // the panel: a 1 dp line, radius 6, 12 dp in, its rows 8 apart
      expect(flat('server-status')).toMatchObject({
        borderWidth: 1,
        borderRadius: 6,
        padding: 12,
        gap: 8,
        borderColor: look.line,
      })
      for (const id of ['server', 'feed', 'transport']) {
        const row = flat(`server-status-row-${id}`)
        expect([id, row]).toEqual([id, expect.objectContaining({ flexDirection: 'row', gap: 8 })])
        // no rule between the rows, and no row taller than its lines
        expect([id, row.borderBottomWidth, row.borderTopWidth, row.minHeight]).toEqual([
          id,
          undefined,
          undefined,
          undefined,
        ])
        // the key: 12 on a 20 dp line in text 3, in its 84 dp lane
        expect([id, flat(`server-status-${id}-label`)]).toEqual([
          id,
          expect.objectContaining({
            width: STATUS_KEY_WIDTH,
            flexShrink: 0,
            fontSize: 12,
            lineHeight: 20,
            color: look.text3,
          }),
        ])
        // the value: 14 on 20 in the text colour, 8 dp after the key, at the start, wrapping under
        // itself in the rest of the row
        const value = flat(`server-status-${id}`)
        expect([id, value]).toEqual([
          id,
          expect.objectContaining({
            flex: 1,
            minWidth: 0,
            fontSize: 14,
            lineHeight: 20,
            color: look.text,
          }),
        ])
        expect([id, value.textAlign]).toEqual([id, undefined])
        expect([id, screen.getByTestId(`server-status-${id}`).props.numberOfLines]).toEqual([
          id,
          undefined,
        ])
      }
      expect(STATUS_KEY_WIDTH).toBe(84)
    },
  )

  test.each(SCHEMES)(
    "Live %s: the page's headings over Input's mono address fields, 16 apart, 24 dp over each heading",
    async (scheme) => {
      const look = serverSettingsLook(scheme)
      await show(scheme)
      const body = StyleSheet.flatten(
        screen.getByTestId('server-settings').props.contentContainerStyle,
      )
      for (const [heading, field] of [
        ['server-url-label', 'server-url'],
        ['feed-url-label', 'feed-url'],
      ] as const) {
        // 18 (600) on a 28 dp line in the text colour, 8 dp of padding over it
        const h = flat(heading)
        expect([heading, h]).toEqual([
          heading,
          expect.objectContaining({
            fontSize: 18,
            lineHeight: 28,
            fontWeight: '600',
            paddingTop: 8,
            color: look.text,
          }),
        ])
        // the heading leads its block, so the body's gap and its padding sit over its line: 24
        const block = siblings(heading)
        expect(block[0]?.props.testID).toBe(heading)
        expect([heading, (body.gap ?? 0) + (h.paddingTop ?? 0)]).toEqual([heading, 24])
        // the field 16 under the heading
        expect(block[1]?.props.testID).toBe(field)
        const parent = screen.getByTestId(heading).parent
        expect([heading, StyleSheet.flatten(parent?.props.style).gap]).toEqual([heading, 16])
        // Input at size 44, mono: 11 dp in inside its 1 dp edge, the address mono 14 on 20
        expect([field, flat(field)]).toEqual([
          field,
          expect.objectContaining({
            minHeight: FIELD_MIN_HEIGHT,
            borderWidth: 1,
            borderRadius: 6,
            paddingHorizontal: 11,
            fontFamily: MONO_FONT,
            fontSize: 14,
            lineHeight: 20,
            backgroundColor: look.raised,
            borderColor: look.edge,
            color: look.text,
          }),
        ])
        expect(screen.getByTestId(field)).toHaveProp('placeholderTextColor', look.text3)
        // a field never fades: it has no opacity of its own
        expect(flat(field).opacity).toBeUndefined()
      }
      await fireEvent.changeText(
        screen.getByTestId('server-url'),
        'https://algo.example.com/dashboard',
      )
      // "Using {url}": 12 on a 16 dp line in text 3, 16 under the field
      expect(flat('server-using')).toMatchObject({
        fontSize: 12,
        lineHeight: 16,
        color: look.text3,
      })
      const block = siblings('server-using')
      const at = block.findIndex((n) => n.props.testID === 'server-using')
      expect(block[at - 1]?.props.testID).toBe('server-url')
    },
  )

  /** The shared Button's plate and word for `props`, in the `scheme` look. */
  async function sharedButton(
    scheme: 'light' | 'dark',
    props: { disabled?: boolean; loading?: boolean },
  ) {
    usePrefs.setState({ theme: scheme })
    await render(
      <ThemeProvider>
        <Button testID="shared" title="Save server address" onPress={() => {}} {...props} />
      </ThemeProvider>,
    )
    const plate = StyleSheet.flatten(screen.getByTestId('shared').props.style)
    const word = props.loading
      ? null
      : StyleSheet.flatten(screen.getByText('Save server address').props.style)
    // the spinner: the one part under the plate that carries a colour of its own
    type Host = { props: { color?: string }; children: (Host | string)[] }
    const colourIn = (n: Host): string | undefined =>
      n.props.color ??
      n.children
        .filter((c): c is Host => typeof c !== 'string')
        .map(colourIn)
        .find((c) => c !== undefined)
    const spinner = props.loading ? colourIn(screen.getByTestId('shared') as unknown as Host) : null
    return { plate, word, spinner }
  }

  test.each(SCHEMES)(
    "Live %s: Save is the app's primary Button: disabled until the address changes, then the ink, and loading while the check runs",
    async (scheme) => {
      const look = serverSettingsLook(scheme)
      const disabled = await sharedButton(scheme, { disabled: true })
      const live = await sharedButton(scheme, {})
      const loading = await sharedButton(scheme, { loading: true })
      await show(scheme)
      const off = saveInk(scheme, false)
      expect(screen.getByTestId('server-save')).toBeDisabled()
      expect(flat('server-save')).toMatchObject({
        minHeight: SAVE_MIN_HEIGHT,
        borderRadius: 6,
        borderWidth: 1,
        paddingHorizontal: 15,
        backgroundColor: off.plate,
        borderColor: off.edge,
      })
      // the disabled look is a quieter colour, never a fade
      expect(flat('server-save').opacity).toBeUndefined()
      expect(flat('server-save-label')).toMatchObject({
        fontSize: 14,
        lineHeight: 20,
        fontWeight: '500',
        color: off.ink,
      })
      expect(flat('server-save')).toEqual(disabled.plate)
      expect(flat('server-save-label')).toEqual(disabled.word)
      await fireEvent.changeText(screen.getByTestId('server-url'), 'https://algo2.example.com')
      const on = saveInk(scheme, true)
      expect(screen.getByTestId('server-save')).toBeEnabled()
      expect(flat('server-save')).toMatchObject({
        backgroundColor: on.plate,
        borderColor: on.edge,
      })
      expect(flat('server-save-label')).toMatchObject({ color: on.ink })
      expect(flat('server-save')).toEqual(live.plate)
      expect(flat('server-save-label')).toEqual(live.word)
      // the check under way: the app's loading button, its spinner on the ink at half strength
      jest.mocked(serverStep).mockReturnValue(new Promise(() => {}))
      const alert = jest.spyOn(Alert, 'alert').mockImplementation((_t, _b, buttons) => {
        buttons?.[1]?.onPress?.()
      })
      try {
        await userEvent.press(screen.getByTestId('server-save'))
        await act(async () => {})
        expect(serverStep).toHaveBeenCalledTimes(1)
        expect(screen.getByTestId('server-save')).toBeDisabled()
        expect(screen.getByTestId('server-save')).toHaveProp(
          'accessibilityState',
          expect.objectContaining({ busy: true, disabled: true }),
        )
        expect(flat('server-save')).toEqual(loading.plate)
        expect(flat('server-save')).toMatchObject({ backgroundColor: look.ink, opacity: 0.5 })
        expect(screen.getByTestId('server-save-spinner')).toHaveProp('color', loading.spinner)
        expect(loading.spinner).toBe(look.onInk)
        expect(screen.queryByTestId('server-save-label')).toBeNull()
      } finally {
        alert.mockRestore()
      }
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
      const ink = alertInk(look)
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

  test.each(SCHEMES)(
    'Live %s: a live feed test shows "Live feed works." as the body text, 16 under Test live feed',
    async (scheme) => {
      const look = serverSettingsLook(scheme)
      testFeed.mockResolvedValueOnce(LIVE)
      await show(scheme)
      await userEvent.press(screen.getByTestId('feed-test'))
      await act(async () => {})
      // 16 on a 24 dp line in the text colour, on the body: no ground, edge or glyph
      expect(flat('feed-live')).toMatchObject({ fontSize: 16, lineHeight: 24, color: look.text })
      const box = flat('feed-live-box')
      expect([box.backgroundColor, box.borderWidth, box.padding]).toEqual([
        undefined,
        undefined,
        undefined,
      ])
      expect(screen.queryByTestId('feed-live-box-icon', { includeHiddenElements: true })).toBeNull()
      expect(screen.getByTestId('feed-live')).toHaveTextContent(COPY.feedLive)
      // the block's next part after Test live feed's, 16 apart
      const block = siblings('feed-live-box')
      const at = block.findIndex((n) => n.props.testID === 'feed-live-box')
      const parent = screen.getByTestId('feed-live-box').parent
      expect(StyleSheet.flatten(parent?.props.style).gap).toBe(16)
      expect(block[at - 1]).toContainElement(screen.getByTestId('feed-test'))
    },
  )

  test.each(SCHEMES)(
    'Live %s: a feed test that times out shows the warning InlineAlert, 16 under Test live feed',
    async (scheme) => {
      const look = serverSettingsLook(scheme)
      const ink = alertInk(look)
      testFeed.mockResolvedValueOnce(TIMEOUT)
      await show(scheme)
      await userEvent.press(screen.getByTestId('feed-test'))
      await act(async () => {})
      expect(flat('feed-polling')).toMatchObject({
        padding: 12,
        borderRadius: 6,
        borderWidth: 1,
        backgroundColor: ink.ground,
        borderColor: ink.edge,
      })
      expect(flat('feed-polling-text')).toMatchObject({
        fontSize: 14,
        lineHeight: 20,
        color: ink.text,
      })
      const icon = screen.getByTestId('feed-polling-icon', { includeHiddenElements: true })
      expect(icon.props.tintColor).toBe(ink.icon)
      expect(screen.getByTestId('feed-polling-text')).toHaveTextContent(COPY.feedFailed)
      const block = siblings('feed-polling')
      const at = block.findIndex((n) => n.props.testID === 'feed-polling')
      expect(block[at - 1]).toContainElement(screen.getByTestId('feed-test'))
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
