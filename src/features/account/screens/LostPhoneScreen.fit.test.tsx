// Lost phone fits a 360 dp phone at the OS font scale 1.0 and 1.3, on iOS and Android: no text is
// capped to a number of lines or shrunk, so every word wraps rather than being cut; the Connected
// devices row's title keeps its longest word on one line beside the external-link mark (whose box
// grows with the OS font on Android); the row's text column may shrink below its words, so the
// address wraps in it, and the row grows with them (a least height, never a set one); each body
// text's longest word fits the body; Copy device name and Copied fit their plate on one line.
// RNTL lays nothing out, so widths are reckoned from the rendered styles and the glyphs' advances:
// a sans glyph at 0.66 em (as AccountScreen.fit.test.tsx reckons it), a mono glyph at 0.602 em
// (Menlo; Android's monospace is 0.600).
import { act, render, screen, userEvent } from '@testing-library/react-native'
import { Dimensions, Platform, StyleSheet } from 'react-native'
import {
  type AuthControl,
  AuthControlContext,
  type AuthState,
  type DeviceInfo,
} from '~/core/auth/contract'
import { usePrefs } from '~/core/config/prefs'
import type { ServerProfile } from '~/core/config/profile'
import { type Services, ServicesProvider } from '~/core/services/services'
import { iconBox } from '~/ui/Icon'
import { ThemeProvider } from '~/ui/theme'
import { devicesUrl, LOST_DEVICE_COPY, LostPhoneScreen } from './LostPhoneScreen'

jest.mock('expo-router', () => ({ Stack: { Screen: () => null } }))
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }))
// The icon's size and box come through to the host View, so its lane can be read.
jest.mock('expo-symbols', () => {
  const { createElement } = require('react')
  const { View } = require('react-native')
  return {
    SymbolView: (p: { testID?: string; size?: number; style?: unknown }) =>
      createElement(View, { testID: p.testID, size: p.size, style: p.style }),
  }
})

const WIDTH = 360
const SANS_EM = 0.66
const MONO_EM = 0.602

// the boards' address (a703 and a713)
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
const SERVICES = { profile: { get: () => PROFILE } } as unknown as Services

const PIXEL: DeviceInfo = {
  name: 'Pixel 8',
  scopes: ['write:orders', 'read:account', 'read:market'],
  signedInAt: Date.UTC(2026, 10, 24, 4, 0),
  deviceId: 'dev-0f3a9c',
}

type Style = {
  fontSize?: number
  fontFamily?: string
  width?: number
  height?: number
  maxHeight?: number
  minHeight?: number
  minWidth?: number
  flex?: number
  gap?: number
  padding?: number
  paddingLeft?: number
  paddingRight?: number
  paddingHorizontal?: number
  borderWidth?: number
}
type Node = {
  type: string
  props: Record<string, unknown>
  parent: Node | null
  children: (Node | string)[]
}
const styleOf = (n: Node) => (StyleSheet.flatten(n.props.style as never) ?? {}) as Style
const kids = (n: Node) => n.children.filter((c): c is Node => typeof c !== 'string')
const textOf = (n: Node | string): string =>
  typeof n === 'string' ? n : n.children.map(textOf).join('')
const allTexts = (n: Node): Node[] =>
  kids(n).flatMap((c) => (c.type === 'Text' ? [c] : allTexts(c)))
const node = (id: string) =>
  screen.getByTestId(id, { includeHiddenElements: true }) as unknown as Node
const sansWidth = (s: string, size: number) => s.length * SANS_EM * size
const monoWidth = (s: string, size: number) => s.length * MONO_EM * size
const longestWord = (s: string) =>
  s.split(/\s+/).reduce((a, b) => (b.length > a.length ? b : a), '')

describe.each(['ios', 'android'] as const)('on %s', (os) => {
  describe.each([1, 1.3])('at 360 dp and font scale %s', (scale) => {
    beforeEach(async () => {
      jest.replaceProperty(Platform, 'OS', os)
      jest.spyOn(Dimensions, 'get').mockImplementation(() => ({
        width: WIDTH,
        height: 740,
        scale: 3,
        fontScale: scale,
      }))
      usePrefs.setState({ theme: 'dark' })
      const snapshot = {
        device: PIXEL,
        availability: null,
        status: 'ok',
        viewOnly: false,
      } as AuthState
      const control = {
        subscribe: () => () => {},
        getState: () => snapshot,
      } as unknown as AuthControl
      await render(
        <ServicesProvider value={SERVICES}>
          <AuthControlContext.Provider value={control}>
            <ThemeProvider>
              <LostPhoneScreen />
            </ThemeProvider>
          </AuthControlContext.Provider>
        </ServicesProvider>,
      )
      await act(async () => {})
    })
    afterEach(() => jest.restoreAllMocks())

    test('no word is cut: no text is capped to a number of lines or shrunk to fit', () => {
      const texts = allTexts(node('lost-phone'))
      expect(texts.length).toBeGreaterThanOrEqual(7)
      for (const t of texts) {
        expect([textOf(t), t.props.numberOfLines, t.props.adjustsFontSizeToFit]).toEqual([
          textOf(t),
          undefined,
          undefined,
        ])
      }
    })

    test("the row's title keeps its longest word on one line beside the external-link mark", () => {
      const row = node('lost-open-devices')
      const rs = styleOf(row)
      const [column, mark] = kids(row) as [Node, Node]
      expect(mark.props.testID).toBe('lost-open-devices-external')
      // the mark's box grows with the OS font on Android
      const lane = (iconBox(18, scale, os)?.width ?? 18) as number
      expect(styleOf(mark).width ?? 18).toBe(lane)
      // the row is full bleed: the body's 16 dp and the row's -16 cancel
      const room = WIDTH - (rs.paddingLeft ?? 0) - (rs.paddingRight ?? 0) - (rs.gap ?? 0) - lane
      const title = node('lost-open-devices-title')
      const word = longestWord(textOf(title))
      const size = (styleOf(title).fontSize ?? 0) * scale
      expect([word, sansWidth(word, size) <= room]).toEqual([word, true])
      // the text column takes the room and may shrink below its words, so they wrap in it
      expect(styleOf(column)).toMatchObject({ flex: 1, minWidth: 0 })
    })

    test('the address wraps in the row, which grows with it: a least height, never a set one', () => {
      const row = node('lost-open-devices')
      const rs = styleOf(row)
      expect([rs.height, rs.maxHeight, (rs.minHeight ?? 0) >= 44]).toEqual([
        undefined,
        undefined,
        true,
      ])
      const address = node('lost-open-devices-address')
      expect(textOf(address)).toBe(devicesUrl(ORIGIN))
      // the boards' address sits on one line at 1.0 (231 dp of 298 on iOS); at 1.3 (300.5 dp)
      // it wraps, as any longer address does, and is never cut
      const lane = (iconBox(18, scale, os)?.width ?? 18) as number
      const room = WIDTH - (rs.paddingLeft ?? 0) - (rs.paddingRight ?? 0) - (rs.gap ?? 0) - lane
      const size = (styleOf(address).fontSize ?? 0) * scale
      if (scale === 1) expect(monoWidth(textOf(address), size)).toBeLessThanOrEqual(room)
      expect(address.props.numberOfLines).toBeUndefined()
    })

    test("each body text's longest word fits the body", () => {
      const body = StyleSheet.flatten(
        node('lost-phone').props.contentContainerStyle as never,
      ) as Style
      const room = WIDTH - 2 * (body.padding ?? 0)
      for (const id of ['lost-intro', 'lost-step-title', 'lost-step-body', 'lost-password']) {
        const t = node(id)
        const word = longestWord(textOf(t))
        const size = (styleOf(t).fontSize ?? 0) * scale
        expect([id, word, sansWidth(word, size) <= room]).toEqual([id, word, true])
      }
    })

    test('Copy device name, and Copied, fit their plate on one line', async () => {
      const body = StyleSheet.flatten(
        node('lost-phone').props.contentContainerStyle as never,
      ) as Style
      const plate = styleOf(node('lost-copy-name'))
      const room =
        WIDTH -
        2 * (body.padding ?? 0) -
        2 * (plate.paddingHorizontal ?? 0) -
        2 * (plate.borderWidth ?? 0)
      for (const word of [LOST_DEVICE_COPY.copy, LOST_DEVICE_COPY.copied]) {
        if (word === LOST_DEVICE_COPY.copied) await userEvent.press(node('lost-copy-name') as never)
        const label = allTexts(node('lost-copy-name'))[0] as Node
        expect(textOf(label)).toBe(word)
        const size = (styleOf(label).fontSize ?? 0) * scale
        expect([word, sansWidth(word, size) <= room]).toEqual([word, true])
      }
    })
  })
})
