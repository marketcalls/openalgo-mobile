// The Account tab fits a 360 dp phone at the OS font scale 1.0 and 1.3, on iOS and Android: each
// row's title keeps its longest word on one line beside the row's icon, value and trailing mark or
// switch; each Theme and Lock after word fits its segment; every other word wraps rather than
// being cut (no text is capped to a number of lines), and every lane holds its glyph.
// RNTL lays nothing out, so widths are reckoned from the rendered styles and the glyphs' advances:
// a sans glyph is reckoned at 0.66 em, more than any of these words averages in SF Pro at 600 or
// Roboto Bold (CoreText 2026-12-22: "On" is the widest at 0.651 em in SF Pro Semibold; "System"
// 0.556, "screenshots" 0.494, "Diagnostics" 0.475; Roboto Bold "System" 0.563, "On" 0.625).
import { act, render, screen } from '@testing-library/react-native'
import { Dimensions, Platform, StyleSheet } from 'react-native'
import { usePrefs } from '~/core/config/prefs'
import type { ServerProfile } from '~/core/config/profile'
import { useConnection } from '~/core/services/connection'
import { type Services, ServicesProvider } from '~/core/services/services'
import { iconBox } from '~/ui/Icon'
import { ThemeProvider } from '~/ui/theme'
import { AccountScreen, infoId } from './AccountScreen'

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }))
jest.mock('~/core/services/deps', () => ({
  defaultDeps: { lock: { available: async () => true } },
}))
jest.mock('../api', () => ({ useAnalyzer: () => 'analyze' }))
jest.mock('../update', () => ({ useStoredUpdate: () => ({ version: '99.0.0' }) }))
jest.mock('../components/SignInGroup', () => ({ SignInGroup: () => null }))
// The icon's size and box come through to the host View, so a lane can be checked against them.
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
// iOS's switch is 51 dp wide (UISwitch); Android's sits inside the 44 dp lane
const SWITCH_WIDTH = { ios: 51, android: 44 } as const

const PROFILE = {
  id: 'p0123456789ab',
  restOrigin: 'https://openalgo.a-long-subdomain.example.com',
  wsUrl: 'wss://openalgo.a-long-subdomain.example.com/ws',
  feedMode: 'poll',
  httpWarningAcked: false,
  serverVersion: '2.0.3.7',
  broker: 'zerodha',
  createdAt: 0,
  lastFeedRetryAt: null,
} as unknown as ServerProfile
const SERVICES = { profile: { get: () => PROFILE } } as unknown as Services

type Style = {
  fontSize?: number
  width?: number
  minWidth?: number
  gap?: number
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
/** A sans word's width in dp at `size`. */
const sansWidth = (s: string, size: number) => s.length * SANS_EM * size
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
      useConnection.getState().reset()
      useConnection.getState().set({ brokerSession: 'logged_out' })
      usePrefs.setState({ theme: 'dark', appLock: true, lockAfterMs: 300_000, updateCheck: true })
      await render(
        <ServicesProvider value={SERVICES}>
          <ThemeProvider>
            <AccountScreen />
          </ThemeProvider>
        </ServicesProvider>,
      )
      await act(async () => {})
    })
    afterEach(() => jest.restoreAllMocks())

    test('no word is cut: no text is capped to a number of lines', () => {
      for (const t of allTexts(node('account-screen'))) {
        expect([textOf(t), t.props.numberOfLines]).toEqual([textOf(t), undefined])
      }
    })

    test("each row's title keeps its longest word on one line beside its other parts", () => {
      const rows = [
        'link-server',
        'row-app-lock',
        'row-update-check',
        ...(os === 'android' ? ['row-hide-content'] : []),
        'link-one-tap',
        'link-diagnostics',
        'link-backup',
        'link-lost-phone',
        'link-help',
        'link-privacy',
      ]
      for (const id of rows) {
        const row = node(id)
        const rs = styleOf(row)
        const parts = kids(row)
        let fixed = 0
        let title: Node | undefined
        for (const p of parts) {
          const st = styleOf(p)
          if (p.type === 'Text' && p.props.testID === undefined) {
            title = p
            continue
          }
          if (p.type === 'Text') {
            // the row's value, One-tap trading's On or Off: either word
            const size = (st.fontSize ?? 0) * scale
            fixed += Math.max(sansWidth('Off', size), sansWidth('On', size))
            continue
          }
          const glyph = kids(p)[0]
          if (glyph?.props.size !== undefined) {
            // an icon lane holds the glyph's box, which grows with the OS font on Android
            const box = (iconBox(glyph.props.size as number, scale, os)?.width ??
              glyph.props.size) as number
            // a fixed lane must hold the box; a lane with a least width grows to it
            const lane = st.width ?? Math.max(st.minWidth ?? 0, box)
            expect([id, box <= lane]).toEqual([id, true])
            fixed += lane
            continue
          }
          if (st.minWidth === 44) {
            fixed += Math.max(44, SWITCH_WIDTH[os])
            continue
          }
          // the title column of a switch row: its first text is the title
          title = allTexts(p)[0]
        }
        expect([id, title !== undefined]).toEqual([id, true])
        const t = title as Node
        const column =
          WIDTH -
          (rs.paddingLeft ?? 0) -
          (rs.paddingRight ?? 0) -
          (parts.length - 1) * (rs.gap ?? 0) -
          fixed
        const word = longestWord(textOf(t))
        const size = (styleOf(t).fontSize ?? 0) * scale
        expect([id, word, sansWidth(word, size) <= column]).toEqual([id, word, true])
      }
    })

    test('each Theme and Lock after word fits its segment', () => {
      for (const [block, choices, words] of [
        ['theme', 'theme-choices', ['System', 'Dark', 'Light']],
        ['lock-after', 'lock-after-choices', ['1 min', '5 min', '15 min']],
      ] as const) {
        const bs = styleOf(node(infoId(block)))
        const track = node(choices)
        const ts = styleOf(track)
        const segments = kids(track)
        const each =
          (WIDTH - 2 * (bs.paddingHorizontal ?? 0) - 2 * (ts.paddingHorizontal ?? 0)) /
          segments.length
        for (const [i, segment] of segments.entries()) {
          const plate = kids(segment)[0] as Node
          const ps = styleOf(plate)
          const room = each - 2 * (ps.paddingHorizontal ?? 0) - 2 * (ps.borderWidth ?? 0)
          const label = allTexts(plate)[0] as Node
          expect(textOf(label)).toBe(words[i])
          const size = (styleOf(label).fontSize ?? 0) * scale
          expect([words[i], sansWidth(words[i] as string, size) <= room]).toEqual([words[i], true])
        }
      }
    })
  })
})
