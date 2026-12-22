// The tool header's title on one line and uncut beside Back, Vol Surface's Map | 3D and the mode's
// plate, on a 360 dp (and a 412 dp) phone at the OS font scale 1.0 and 1.3, LIVE or ANALYZE; and
// the plate, LIVE or ANALYZE, never cut (review 2026-12-22: at 360 dp and 1.3, 'Vol Surface'
// beside Map | 3D and ANALYZE was cut).
// RNTL lays nothing out, so the title's room is reckoned from the styles, across from the window,
// and a word's width from its glyphs' advances, measured 2026-12-22 with CoreText on macOS 26.6
// (the system font, SF, as NSFont.systemFont(ofSize:weight:), read with CTLineGetTypographicBounds
// at 14 to 23.4 pt: SF is widest at its smallest size here, 14) and from Roboto's and Noto Sans's
// TTFs through CoreText, the whole word in ems:
//
//                          SF 500  SF 600  SF 700  SF 800   Roboto 700   Noto Sans 700
//   Vol Surface             5.422   5.516   5.645   5.833        5.213           5.560
//   Portfolio Backtester    9.397   9.599   9.878  10.282        9.062          10.032
//   Portfolio Analyzer      8.411   8.596   8.850   9.220        8.123           8.968
//   Strategy Portfolio      8.339   8.522   8.773   9.139        7.989           8.866
//   Strategy Builder        7.650   7.810   8.031   8.351        7.238           8.093
//   Gamma Density           7.461   7.585   7.756   8.004        7.104           7.917
//   Sector Rotation         7.345   7.484   7.674   7.951        6.988           7.752
//   GEX Dashboard           7.439   7.547   7.695   7.911        6.968           7.612
//   SIP Backtester          6.926   7.065   7.255   7.531        6.667           7.232
//   Straddle Chart          6.912   7.046   7.231   7.500        6.497           7.202
//   Option Greeks           6.764   6.875   7.029   7.252        6.395           7.158
//   Strike Profile          6.065   6.204   6.395   6.672        5.873           6.461
//   OI Tracker              4.858   4.946   5.067   5.243        4.627           5.173
//   OI Range                4.287   4.348   4.431   4.553        4.078           4.574
//   Max Pain                4.240   4.310   4.406   4.547        4.167           4.549
//   IV Smile                3.820   3.897   4.001   4.154        3.746           4.019
//   Map                     2.043   2.072   2.111   2.168        1.973           2.174
//   3D                      1.355   1.372   1.395   1.428        1.224           1.304
//
// The title is 600, the picked Map | 3D word 600 and the other 500, and iOS's Bold Text draws them
// heavier, so each word is taken at the widest of its row. The mode's word is in the mono face,
// 0.602 em a glyph (src/ui/fitText's MONO_EM, Menlo's; Android's monospace is 0.600), and Android
// grows its letter spacing with the OS font, past the word's own bound.
import { fireEvent, render, screen, within } from '@testing-library/react-native'
import { Dimensions, StyleSheet } from 'react-native'
import { createStore } from 'zustand/vanilla'
import { usePrefs } from '~/core/config/prefs'
import { useConnection } from '~/core/services/connection'
import { type SurfaceMode, TOOL_PAGE_IDS } from '~/dom/bridge/protocol'
import { MONO_EM } from '~/ui/fitText'
import { ThemeProvider } from '~/ui/theme'
import type { ToolStatus } from '../hooks/useToolGateway'
import { toolOf } from '../model'
import { ToolHeader } from './ToolHeader'

const WORD_EMS: Readonly<Record<string, number>> = {
  'Vol Surface': 5.833,
  'Portfolio Backtester': 10.282,
  'Portfolio Analyzer': 9.22,
  'Strategy Portfolio': 9.139,
  'Strategy Builder': 8.351,
  'Gamma Density': 8.004,
  'Sector Rotation': 7.951,
  'GEX Dashboard': 7.911,
  'SIP Backtester': 7.531,
  'Straddle Chart': 7.5,
  'Option Greeks': 7.252,
  'Strike Profile': 6.672,
  'OI Tracker': 5.243,
  'OI Range': 4.574,
  'Max Pain': 4.549,
  'IV Smile': 4.154,
  Map: 2.174,
  '3D': 1.428,
}

/** Every title the header shows: the hosted tool pages'. */
const TITLES = TOOL_PAGE_IDS.map((id) => toolOf(id)?.title ?? id)
/** The widest of them. */
const LONGEST = 'Portfolio Backtester'

type Style = {
  width?: number
  minWidth?: number
  maxWidth?: number
  flex?: number
  flexShrink?: number
  flexDirection?: string
  gap?: number
  columnGap?: number
  padding?: number
  paddingHorizontal?: number
  paddingLeft?: number
  paddingRight?: number
  borderWidth?: number
  fontSize?: number
  letterSpacing?: number
}
type Node = {
  type: unknown
  props: Record<string, unknown>
  parent: Node | null
  children: (Node | string)[]
}

const node = (id: string) => screen.getByTestId(id) as unknown as Node
const styleOf = (n: Node) => (StyleSheet.flatten(n.props.style as never) ?? {}) as Style
const kids = (n: Node) => n.children.filter((c): c is Node => typeof c !== 'string')
/** What a box's insets and edge take across it. */
const across = (s: Style) =>
  (s.paddingLeft ?? s.paddingHorizontal ?? s.padding ?? 0) +
  (s.paddingRight ?? s.paddingHorizontal ?? s.padding ?? 0) +
  2 * (s.borderWidth ?? 0)
const words = (t: Node) => t.children.filter((c) => typeof c === 'string').join('')

/** The scale a text is drawn at: the OS font scale, bound by the text's own multiplier. */
const drawnScale = (t: Node, scale: number) => {
  const cap = t.props.maxFontSizeMultiplier as number | undefined
  return cap !== undefined && cap >= 1 ? Math.min(scale, cap) : scale
}

/** A sans word's width as drawn: its measured ems at its size, at the scale it is drawn. */
function sansWidth(t: Node, scale: number): number {
  const em = WORD_EMS[words(t)]
  if (em === undefined) throw new Error(`no measure for '${words(t)}'`)
  return em * (styleOf(t).fontSize as number) * drawnScale(t, scale)
}

/** A box that does not give way in its row: no flex, no shrink. */
function rigid(n: Node): boolean {
  const s = styleOf(n)
  return s.flex === undefined && (s.flexShrink ?? 0) === 0
}

/** A box as wide as what it holds: rigid, with no width or cap of its own. */
const asWide = (n: Node) =>
  rigid(n) && styleOf(n).width === undefined && styleOf(n).maxWidth === undefined

/**
 * The width the row leaves its title, reckoned across from the window: the row's own insets, the
 * gaps between its parts, Back's width, Map | 3D's (each segment as wide as its word or 44 dp)
 * and the plate's (its mono word, the spacing between its letters).
 */
function titleRoom(window: number, scale: number): number {
  const row = node('tool-header-row')
  const rs = styleOf(row)
  expect(rs.flexDirection).toBe('row')
  const parts = kids(row)
  let room = window - across(rs) - (rs.columnGap ?? rs.gap ?? 0) * (parts.length - 1)
  for (const part of parts) {
    const id = part.props.testID
    if (id === 'tool-title') continue
    // nothing but the title gives way: Back keeps its 44 dp, Map | 3D and the plate their words
    expect([id, id === 'tool-back' ? rigid(part) : asWide(part)]).toEqual([id, true])
    if (id === 'tool-back') room -= styleOf(part).width as number
    else if (id === 'tool-vs') {
      const ss = styleOf(part)
      expect(ss.flexDirection).toBe('row')
      const segs = kids(part)
      let w = across(ss) + (ss.columnGap ?? ss.gap ?? 0) * (segs.length - 1)
      for (const seg of segs) {
        expect([seg.props.testID, asWide(seg)]).toEqual([seg.props.testID, true])
        const label = within(seg as never).getByText(/./) as unknown as Node
        const gs = styleOf(seg)
        w += Math.max(gs.minWidth ?? 0, sansWidth(label, scale) + across(gs))
      }
      room -= w
    } else if (id === 'tool-mode-plate') {
      const label = node('tool-mode')
      const ls = styleOf(label)
      const n = [...words(label)].length
      // the word in full: never ellipsized, its size its own
      expect(label.props.numberOfLines).toBeUndefined()
      const glyphs = n * MONO_EM * (ls.fontSize as number) * drawnScale(label, scale)
      room -= glyphs + n * (ls.letterSpacing ?? 0) * scale + across(styleOf(part))
    } else throw new Error(`a part of the row not reckoned: ${String(id)}`)
  }
  return room
}

/** The title's drawn width, its size and the room it has. */
function titleFit(title: string, window: number, scale: number) {
  const text = within(screen.getByTestId('tool-title')).getByText(title) as unknown as Node
  expect(text.props.numberOfLines).toBe(1)
  const room = titleRoom(window, scale)
  const need = sansWidth(text, scale)
  const drawn = (styleOf(text).fontSize as number) * drawnScale(text, scale)
  return { room, need, drawn, size: styleOf(text).fontSize as number }
}

const status = () =>
  createStore<ToolStatus>(() => ({
    updating: 0,
    last: null,
    longSince: null,
    progress: null,
    capped: 0,
  }))

async function show(title: string, mode: 'live' | 'analyze', surface?: SurfaceMode) {
  usePrefs.setState({ theme: 'dark' })
  useConnection.getState().set({ analyzer: mode })
  await render(
    <ThemeProvider>
      <ToolHeader
        title={title}
        topInset={0}
        status={status()}
        onBack={() => {}}
        onTitle={() => {}}
        surface={surface === undefined ? undefined : { mode: surface, onChange: () => {} }}
      />
    </ThemeProvider>,
  )
}

afterEach(() => {
  useConnection.getState().reset()
})

test('every title the header shows is measured, and the longest is the widest', () => {
  for (const t of TITLES) expect([t, WORD_EMS[t] !== undefined]).toEqual([t, true])
  const widest = Math.max(...TITLES.map((t) => WORD_EMS[t] as number))
  expect(WORD_EMS[LONGEST]).toBe(widest)
})

describe.each([360, 412])('the title at %s dp', (width) => {
  describe.each([1, 1.3])('and font scale %s', (scale) => {
    beforeEach(() => {
      jest.spyOn(Dimensions, 'get').mockImplementation(() => ({
        width,
        height: 780,
        scale: 3,
        fontScale: scale,
      }))
    })
    afterEach(() => jest.restoreAllMocks())

    describe.each(['live', 'analyze'] as const)('beside %s', (mode) => {
      const label = mode === 'live' ? 'LIVE' : 'ANALYZE'

      test.each(['map', '3d'] as const)(
        "Vol Surface, %s picked: the title whole beside Map | 3D and the mode's plate",
        async (surface) => {
          await show('Vol Surface', mode, surface)
          expect(screen.getByTestId('tool-mode').props.children).toBe(label)
          expect(screen.getByTestId(`tool-vs-${surface}`).props.accessibilityState).toEqual({
            selected: true,
          })
          const fit = titleFit('Vol Surface', width, scale)
          expect([fit.need <= fit.room, Math.round(fit.need), Math.round(fit.room)]).toEqual([
            true,
            Math.round(fit.need),
            Math.round(fit.room),
          ])
          // at the OS's own size, the board's 18
          if (scale === 1) expect(fit.size).toBe(18)
        },
      )

      test.each(TITLES)('%s, without the switch: the title whole', async (title) => {
        await show(title, mode)
        expect(screen.queryByTestId('tool-vs')).toBeNull()
        const fit = titleFit(title, width, scale)
        expect([title, fit.need <= fit.room, Math.round(fit.need)]).toEqual([
          title,
          true,
          Math.round(fit.need),
        ])
        if (scale === 1) expect(fit.size).toBe(18)
      })

      test('once laid out, the title takes the room it is given, when that is less', async () => {
        await show('Vol Surface', mode, 'map')
        const room = titleRoom(width, scale)
        for (const laid of [room, room - 12]) {
          await fireEvent(screen.getByTestId('tool-title'), 'layout', {
            nativeEvent: { layout: { x: 0, y: 0, width: laid, height: 44 } },
          })
          const fit = titleFit('Vol Surface', width, scale)
          expect([laid, fit.need <= laid]).toEqual([laid, true])
        }
      })
    })
  })
})
