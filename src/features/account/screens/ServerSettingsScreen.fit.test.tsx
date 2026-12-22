// Server settings fit a 360 dp phone at the OS font scale 1.0 and 1.3, on iOS and Android: each
// summary key keeps its word on one line in its lane, which grows with the OS font (84 dp at 1.0,
// the board's); each value's words fit the rest of the row beside it, and a long value (the host)
// wraps under itself; the headings, Save and Test live feed keep their words on one line; and no
// text is capped to a number of lines, so every other word wraps rather than being cut.
// RNTL lays nothing out, so widths are reckoned from the rendered styles and the glyphs' advances:
// a sans glyph is reckoned at 0.66 em, more than any of these words averages in SF Pro or Roboto
// (as AccountScreen.fit.test.tsx reckons them).
import { act, render, screen, userEvent } from '@testing-library/react-native'
import { Dimensions, Platform, StyleSheet } from 'react-native'
import {
  type AuthControl,
  AuthControlContext,
  type DeviceKit,
  DeviceKitContext,
} from '~/core/auth/contract'
import { usePrefs } from '~/core/config/prefs'
import type { ServerProfile } from '~/core/config/profile'
import type { FeedState } from '~/core/realtime/types'
import { useConnection } from '~/core/services/connection'
import { type Services, ServicesProvider } from '~/core/services/services'
import { ThemeProvider } from '~/ui/theme'
import { ServerSettingsScreen, STATUS_KEY_WIDTH, statusKeyWidth } from './ServerSettingsScreen'

jest.mock('expo-router', () => ({ Stack: { Screen: () => null } }))
jest.mock('~/core/services/deps', () => ({
  defaultDeps: { allowDevHosts: false, now: () => 0 },
}))

const WIDTH = 360
const SANS_EM = 0.66

const PROFILE = {
  id: 'p0123456789ab',
  restOrigin: 'https://openalgo.a-long-subdomain.example.com',
  wsUrl: 'wss://openalgo.a-long-subdomain.example.com/ws',
  feedMode: 'live',
  httpWarningAcked: false,
  serverVersion: '2.0.3.7',
  broker: 'zerodha',
  createdAt: 0,
  lastFeedRetryAt: null,
} as unknown as ServerProfile
const SERVICES = {
  profile: { get: () => PROFILE, update: async () => {} },
  realtime: { stop: () => {}, start: () => {} },
} as unknown as Services
const testFeed = jest.fn()
const CONTROL = { testFeed } as unknown as AuthControl
const KIT = {} as unknown as DeviceKit

const FEEDS: FeedState[] = [
  'idle',
  'connecting',
  'authenticating',
  'live',
  'reconnecting',
  'polling',
  'broker_logged_out',
  'stopped',
]

type Style = {
  fontSize?: number
  width?: number
  gap?: number
  padding?: number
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
/** A sans word's width in dp at `size`. */
const sansWidth = (s: string, size: number) => s.length * SANS_EM * size
const words = (s: string) => s.split(/\s+/).filter(Boolean)
const longestWord = (s: string) => words(s).reduce((a, b) => (b.length > a.length ? b : a), '')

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
      useConnection.getState().reset()
      testFeed.mockReset()
      usePrefs.setState({ theme: 'dark' })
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
      await act(async () => {})
    })
    afterEach(() => jest.restoreAllMocks())

    /** The body's inner width: the screen less the body's padding at each side. */
    const bodyWidth = () => {
      const body = StyleSheet.flatten(
        screen.getByTestId('server-settings').props.contentContainerStyle,
      ) as Style
      return WIDTH - 2 * (body.padding ?? 0)
    }

    test('no word is cut: no text is capped to a number of lines', async () => {
      testFeed.mockResolvedValueOnce({ ok: true, broker: 'zerodha', ping: true })
      await userEvent.press(screen.getByTestId('feed-test'))
      await act(async () => {})
      expect(screen.getByTestId('feed-live')).toBeOnTheScreen()
      for (const t of allTexts(node('server-settings'))) {
        expect([textOf(t), t.props.numberOfLines]).toEqual([textOf(t), undefined])
      }
    })

    test('each summary key keeps its word on one line in its lane, which grows with the OS font', () => {
      expect(statusKeyWidth(1)).toBe(STATUS_KEY_WIDTH)
      for (const id of ['server', 'feed', 'transport']) {
        const key = node(`server-status-${id}-label`)
        const lane = styleOf(key).width ?? 0
        expect([id, lane]).toEqual([id, statusKeyWidth(scale)])
        expect([id, lane >= STATUS_KEY_WIDTH]).toEqual([id, true])
        const word = longestWord(textOf(key))
        const size = (styleOf(key).fontSize ?? 0) * scale
        expect([id, word, sansWidth(word, size) <= lane]).toEqual([id, word, true])
      }
    })

    test("each value's words fit beside its key; the host wraps under itself", async () => {
      const panel = styleOf(node('server-status'))
      const inner = bodyWidth() - 2 * ((panel.borderWidth ?? 0) + (panel.padding ?? 0))
      const room = (id: string) => {
        const row = styleOf(node(`server-status-row-${id}`))
        const key = styleOf(node(`server-status-${id}-label`))
        return inner - (key.width ?? 0) - (row.gap ?? 0)
      }
      const fits = (id: string, ws: string[]) => {
        const value = node(`server-status-${id}`)
        const size = (styleOf(value).fontSize ?? 0) * scale
        for (const w of ws) {
          expect([id, w, sansWidth(w, size) <= room(id)]).toEqual([id, w, true])
        }
      }
      // the server: its version's words; the host is one long word, which wraps under itself
      const [host, ...rest] = words(textOf(node('server-status-server')))
      expect(host).toBe('openalgo.a-long-subdomain.example.com')
      fits('server', rest)
      for (const feed of FEEDS) {
        await act(async () => useConnection.getState().set({ feed }))
        fits('feed', words(textOf(node('server-status-feed'))))
      }
      for (const transport of ['https', 'http'] as const) {
        await act(async () => useConnection.getState().set({ transport }))
        fits('transport', words(textOf(node('server-status-transport'))))
      }
    })

    test('the headings, Save and Test live feed keep their words on one line', () => {
      for (const id of ['server-url-label', 'feed-url-label']) {
        const t = node(id)
        const size = (styleOf(t).fontSize ?? 0) * scale
        expect([id, sansWidth(textOf(t), size) <= bodyWidth()]).toEqual([id, true])
      }
      for (const [id, label] of [
        ['server-save', 'Save server address'],
        ['feed-test', 'Test live feed'],
      ] as const) {
        const plate = node(id)
        const ps = styleOf(plate)
        const t = allTexts(plate)[0] as Node
        expect(textOf(t)).toBe(label)
        const room = bodyWidth() - 2 * ((ps.paddingHorizontal ?? 0) + (ps.borderWidth ?? 0))
        const size = (styleOf(t).fontSize ?? 0) * scale
        expect([id, sansWidth(label, size) <= room]).toEqual([id, true])
      }
    })
  })
})
