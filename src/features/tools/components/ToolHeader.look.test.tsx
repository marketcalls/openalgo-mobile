import { render, screen } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import { createStore } from 'zustand/vanilla'
import { usePrefs } from '~/core/config/prefs'
import { useConnection } from '~/core/services/connection'
import type { SurfaceMode } from '~/dom/bridge/protocol'
import { toneColors } from '~/ui/Badge'
import { contrastRatio } from '~/ui/contrast'
import { segmentInk } from '~/ui/Segmented'
import { buildTheme, ThemeProvider } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import type { ToolStatus } from '../hooks/useToolGateway'
import {
  LINE_HEIGHT,
  lineInk,
  ROW_HEIGHT,
  SURFACE_SLOP,
  ToolHeader,
  toolHeaderLook,
  toolModePlate,
} from './ToolHeader'

const SCHEMES = ['light', 'dark'] as const
const AT = Date.UTC(2026, 11, 21, 4, 0, 5) // 09:30:05 IST

const status = (o: Partial<ToolStatus> = {}) =>
  createStore<ToolStatus>(() => ({
    updating: 0,
    last: { ok: true, at: AT },
    longSince: null,
    progress: null,
    capped: 0,
    ...o,
  }))

const flat = (testID: string) =>
  StyleSheet.flatten(screen.getByTestId(testID).props.style as never) as Record<string, unknown>

async function show(
  theme: 'light' | 'dark',
  o: { st?: Partial<ToolStatus>; analyzer?: 'live' | 'analyze'; surface?: SurfaceMode } = {},
) {
  usePrefs.setState({ theme })
  useConnection.getState().set({ analyzer: o.analyzer ?? 'live' })
  await render(
    <ThemeProvider>
      <ToolHeader
        title="Max Pain"
        topInset={24}
        status={status(o.st)}
        onBack={() => {}}
        onTitle={() => {}}
        surface={o.surface === undefined ? undefined : { mode: o.surface, onChange: () => {} }}
      />
    </ThemeProvider>,
  )
}

afterEach(() => {
  useConnection.getState().reset()
})

describe('the tool header stays readable', () => {
  test.each(SCHEMES)('Live %s: every word reaches 4.5:1 on what is behind it', (scheme) => {
    const look = toolHeaderLook(scheme)
    // on the header's canvas: the title, the line in either tone
    for (const ink of [look.text, lineInk('muted', look), lineInk('warning', look)]) {
      expect([ink, contrastRatio(ink, look.canvas) >= 4.5]).toEqual([ink, true])
    }
    // the mode's word on its plate, LIVE and ANALYZE
    for (const mode of ['live', 'analyze'] as const) {
      const m = toolModePlate(mode, look)
      expect([mode, contrastRatio(m.ink, m.plate) >= 4.5]).toEqual([mode, true])
    }
    // Map | 3D: the picked word on its segment's accent soft, the other on the surface track
    const on = segmentInk(scheme, true)
    expect(contrastRatio(on.text, on.fill)).toBeGreaterThanOrEqual(4.5)
    const off = segmentInk(scheme, false)
    expect(off.fill).toBe('transparent')
    expect(contrastRatio(off.text, look.surface)).toBeGreaterThanOrEqual(4.5)
  })

  // Review 2026-12-22: the picked segment, a raised plate inside the line, read 1.08:1 (the plate)
  // and 1.28:1 (its edge) on the surface track in Live light, so Map and 3D barely differed. It
  // takes the app's shared selected look: its accent edge 3:1 on the track, and so beside the other
  // segment, bare on the track; its word 4.5:1 on its accent soft. The figures, so a change shows.
  test.each([
    ['light', 5.58, 4.76],
    ['dark', 6.55, 5.17],
  ] as const)(
    'Live %s: the picked Map | 3D segment stands out: its edge %s:1 on the track and beside the other, its word %s:1',
    async (scheme, edge, word) => {
      const look = toolHeaderLook(scheme)
      const on = segmentInk(scheme, true)
      const off = segmentInk(scheme, false)
      // the other segment is bare: the track is what the picked one's edge is seen against
      expect(off).toMatchObject({ fill: 'transparent', edge: 'transparent' })
      expect(contrastRatio(on.edge, look.surface)).toBeGreaterThanOrEqual(3)
      expect(contrastRatio(on.edge, look.surface)).toBeCloseTo(edge, 2)
      expect(contrastRatio(on.text, on.fill)).toBeCloseTo(word, 2)
      expect(contrastRatio(off.text, look.surface)).toBeGreaterThanOrEqual(4.5)
      // and the switch draws it so, on the surface track, whichever is picked
      for (const picked of ['map', '3d'] as const) {
        await show(scheme, { surface: picked })
        expect(flat('tool-vs').backgroundColor).toBe(look.surface)
        for (const [id, label, mode] of [
          ['tool-vs-map', 'Map', 'map'],
          ['tool-vs-3d', '3D', '3d'],
        ] as const) {
          const ink = segmentInk(scheme, mode === picked)
          expect([picked, id, flat(id)]).toMatchObject([
            picked,
            id,
            { backgroundColor: ink.fill, borderColor: ink.edge, borderWidth: 1 },
          ])
          expect([
            picked,
            label,
            StyleSheet.flatten(screen.getByText(label).props.style),
          ]).toMatchObject([picked, label, { color: ink.text, fontWeight: ink.weight }])
        }
      }
    },
  )

  // the figures, so a change to the danger tone shows here: 5.62:1 in Live light, 6.61:1 in Live
  // dark (the white word the danger tone had read 2.99:1 on the dark red)
  test.each([
    ['light', 5.62],
    ['dark', 6.61],
  ] as const)('Live %s: the LIVE word on its red plate reads %s:1', (scheme, ratio) => {
    const m = toolModePlate('live', toolHeaderLook(scheme))
    expect(contrastRatio(m.ink, m.plate)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(m.ink, m.plate)).toBeCloseTo(ratio, 2)
  })

  test.each(SCHEMES)('Live %s: nothing in the header is faded', async (scheme) => {
    await show(scheme, { analyzer: 'analyze', surface: 'map' })
    for (const id of [
      'tool-header',
      'tool-back',
      'tool-title',
      'tool-mode',
      'tool-mode-plate',
      'tool-header-row',
      'tool-subtitle',
      'tool-subtitle-text',
      'tool-vs',
      'tool-vs-map',
      'tool-vs-3d',
    ]) {
      expect([id, flat(id).opacity]).toEqual([id, undefined])
    }
  })

  test('every control is a 44 dp target at the least', async () => {
    await show('dark', { surface: '3d' })
    expect(flat('tool-back')).toMatchObject({ width: 44, height: 44 })
    expect(flat('tool-title').minHeight).toBeGreaterThanOrEqual(44)
    for (const id of ['tool-vs-map', 'tool-vs-3d']) {
      const seg = flat(id)
      const slop = screen.getByTestId(id).props.hitSlop
      expect(slop).toEqual(SURFACE_SLOP)
      expect((seg.minHeight as number) + slop.top + slop.bottom).toBeGreaterThanOrEqual(44)
      expect(seg.minWidth).toBeGreaterThanOrEqual(44)
    }
    // Review 2026-12-22: a slop counts only inside the segment's parent, and the switch was 36 dp
    // high, so each segment answered to 36. The switch itself is 44 high, each segment sits right
    // in it, and its own height and the slop the switch's inset holds make 44.
    const sw = flat('tool-vs')
    expect(sw.minHeight).toBeGreaterThanOrEqual(44)
    const top = (sw.paddingTop ?? sw.paddingVertical ?? sw.padding ?? 0) as number
    const bottom = (sw.paddingBottom ?? sw.paddingVertical ?? sw.padding ?? 0) as number
    for (const id of ['tool-vs-map', 'tool-vs-3d']) {
      const target = screen.getByTestId(id)
      expect([id, target.parent?.props.testID]).toEqual([id, 'tool-vs'])
      const seg = flat(id)
      const slop = target.props.hitSlop
      const reach =
        (seg.minHeight as number) + Math.min(slop.top, top) + Math.min(slop.bottom, bottom)
      expect([id, reach >= 44, reach <= (sw.minHeight as number)]).toEqual([id, true, true])
    }
    // the row holds a 44 dp target, the line a 12 sp line at 1.3
    expect(ROW_HEIGHT).toBeGreaterThanOrEqual(44)
    expect(LINE_HEIGHT).toBeGreaterThanOrEqual(16 * 1.3)
  })
})

describe('the tool header draws the board', () => {
  test.each(SCHEMES)('Live %s: the header, its row and its line', async (scheme) => {
    const look = toolHeaderLook(scheme)
    await show(scheme)
    expect(flat('tool-header')).toMatchObject({
      paddingTop: 24,
      backgroundColor: look.canvas,
      borderBottomWidth: 1,
      borderBottomColor: look.line,
    })
    const row = flat('tool-header-row')
    expect(row).toMatchObject({ height: 52, gap: 4, paddingRight: 8 })
    expect(row.paddingLeft).toBeUndefined()
    expect(StyleSheet.flatten(screen.getByText('Max Pain').props.style)).toMatchObject({
      fontSize: 18,
      lineHeight: 28,
      fontWeight: '600',
      color: look.text,
    })
    expect(flat('tool-subtitle')).toMatchObject({ height: 24, paddingHorizontal: 16 })
    expect(screen.getByTestId('tool-subtitle-text').props.children).toBe('Updated 09:30:05')
    expect(flat('tool-subtitle-text')).toMatchObject({
      fontSize: 12,
      lineHeight: 16,
      color: look.text2,
    })
    expect(flat('tool-subtitle-text').fontFamily).toBeDefined()
  })

  test.each(SCHEMES)(
    'Live %s: LIVE red (the loss fill, its word on-fill), ANALYZE on the accent soft',
    async (scheme) => {
      const look = toolHeaderLook(scheme)
      await show(scheme)
      expect(screen.getByTestId('tool-mode').props.children).toBe('LIVE')
      expect(flat('tool-mode')).toMatchObject({
        fontSize: 12,
        lineHeight: 16,
        fontWeight: '500',
        letterSpacing: 0.72,
        color: look.onFill,
      })
      expect(flat('tool-mode-plate')).toMatchObject({
        minHeight: 20,
        paddingHorizontal: 6,
        borderRadius: 4,
        borderWidth: 1,
        backgroundColor: look.loss,
        borderColor: look.loss,
        borderStyle: 'solid',
      })
      expect(toolModePlate('analyze', look)).toEqual({
        plate: look.accentSoft,
        edge: look.accent,
        edgeStyle: 'dashed',
        ink: look.accent,
      })
    },
  )

  // Review 2026-12-21: the redesign drew LIVE black (or white) here, on the screens that place held
  // orders and baskets, where every other screen draws it red. LIVE is the danger tone of the app's
  // Badge, the one StatusBadges' LIVE (and the review's ModeBadge, which this header drew at
  // v0.5.1) is drawn in: the plate on the screen, not only the look, and its word at 4.5:1.
  test.each(SCHEMES)(
    "Live %s: LIVE is drawn in exactly StatusBadges' LIVE colours, the Badge's danger tone",
    async (scheme) => {
      const danger = toneColors('danger', buildTheme(scheme))
      expect(toolModePlate('live', toolHeaderLook(scheme))).toMatchObject({
        plate: danger.bg,
        edge: danger.bg,
        ink: danger.fg,
      })
      await show(scheme)
      expect(screen.getByTestId('tool-mode').props.children).toBe('LIVE')
      expect(flat('tool-mode').color).toBe(danger.fg)
      expect(flat('tool-mode-plate')).toMatchObject({
        backgroundColor: danger.bg,
        borderColor: danger.bg,
      })
      expect(contrastRatio(danger.fg, danger.bg)).toBeGreaterThanOrEqual(4.5)
    },
  )

  test.each(SCHEMES)('Live %s: a failure in the warning colour', async (scheme) => {
    const look = toolHeaderLook(scheme)
    await show(scheme, { st: { last: { ok: false, at: AT, message: 'No data' } } })
    expect(screen.getByTestId('tool-subtitle-text').props.children).toBe(
      "Couldn't update · 09:30:05 · No data. Tap Refresh to retry.",
    )
    expect(flat('tool-subtitle-text').color).toBe(look.warning)
  })

  test.each(SCHEMES)("Live %s: a load's progress in the accent", async (scheme) => {
    const look = toolHeaderLook(scheme)
    await show(scheme, { st: { progress: { label: 'Price history', done: 5, total: 9 } } })
    expect(flat('tool-progress')).toMatchObject({
      position: 'absolute',
      left: 0,
      bottom: 0,
      height: 2,
      width: '56%',
      backgroundColor: look.accent,
    })
  })

  test.each(SCHEMES)('Live %s: Map | 3D as the Segmented on the canvas', async (scheme) => {
    const look = toolHeaderLook(scheme)
    await show(scheme, { surface: 'map' })
    expect(flat('tool-vs')).toMatchObject({
      minHeight: 44,
      padding: 2,
      borderRadius: 6,
      backgroundColor: look.surface,
    })
    expect(flat('tool-vs-map')).toMatchObject({
      paddingHorizontal: 11,
      borderRadius: 4,
      borderWidth: 1,
      backgroundColor: look.accentSoft,
      borderColor: look.accent,
    })
    expect(flat('tool-vs-3d')).toMatchObject({
      backgroundColor: 'transparent',
      borderColor: 'transparent',
    })
    expect(StyleSheet.flatten(screen.getByText('Map').props.style)).toMatchObject({
      fontSize: 14,
      lineHeight: 20,
      fontWeight: '600',
      color: look.accent,
    })
    expect(StyleSheet.flatten(screen.getByText('3D').props.style)).toMatchObject({
      fontWeight: '500',
      color: look.text2,
    })
  })

  // Review 2026-12-22: at 360 dp and the OS font's 1.3, 'Vol Surface' beside Map | 3D and ANALYZE
  // was cut. The title grows with the OS font to 1.3, as the line does; the mode's word and the
  // Map | 3D words, beside it in the row, to 1.15 (ToolHeader.fit.test.tsx holds the fit).
  test('the title grows with the OS font to 1.3; the mode and the Map | 3D words to 1.15', async () => {
    await show('dark', { analyzer: 'analyze', surface: 'map' })
    const title = screen.getByText('Max Pain')
    expect([title.props.maxFontSizeMultiplier, title.props.numberOfLines]).toEqual([1.3, 1])
    expect(screen.getByTestId('tool-subtitle-text').props.maxFontSizeMultiplier).toBe(1.3)
    for (const words of [
      screen.getByTestId('tool-mode'),
      screen.getByText('Map'),
      screen.getByText('3D'),
    ]) {
      expect(words.props.maxFontSizeMultiplier).toBe(1.15)
    }
  })
})

// The tool header's look, pinned to the Paper boards "Hosted tool / Live light" (a6Z3; ToolFrame
// a6Z6) and "Hosted tool / Live dark" (a6YX; ToolFrame a6Z0) in file "OpenAlgo Mobile v3"
// (01MAAQHKM6HBVERCW4HKKQRZE3), with the ToolFrame component's tones (CaEW), the ModePlate's (CaU)
// and the Segmented's on the canvas ground (Ca1I). If the board changes, change this too.
describe('the v3 tool header look', () => {
  test('Live dark', () => {
    expect(toolHeaderLook('dark')).toEqual({
      canvas: '#040404',
      surface: '#0a0a0a',
      line: '#1e1e1e',
      text: '#f3f3f3',
      text2: '#ababab',
      accent: '#f94ad3',
      accentSoft: '#401035',
      loss: '#ff5e5e',
      onFill: '#0a0a0a',
      warning: '#f9c635',
    })
  })

  test('Live light', () => {
    expect(toolHeaderLook('light')).toEqual({
      canvas: '#f5f5f5',
      surface: '#ffffff',
      line: '#e3e3e3',
      text: '#0f0f0f',
      text2: '#525252',
      accent: '#c003a0',
      accentSoft: '#ffe6f7',
      loss: '#cd1622',
      onFill: '#ffffff',
      warning: '#976200',
    })
  })

  test.each(SCHEMES)("Live %s: each colour is the v3 palette's role of the same name", (scheme) => {
    const look = toolHeaderLook(scheme)
    const roles: Record<string, string> = tokens.roles[scheme]
    for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
  })

  test.each(SCHEMES)('Live %s: the line, the plate and the segments take their roles', (scheme) => {
    const look = toolHeaderLook(scheme)
    expect(lineInk('muted', look)).toBe(look.text2)
    expect(lineInk('warning', look)).toBe(look.warning)
    // LIVE red: the loss fill, its word on-fill
    expect(toolModePlate('live', look)).toEqual({
      plate: look.loss,
      edge: look.loss,
      edgeStyle: 'solid',
      ink: look.onFill,
    })
    // Map | 3D: the app's shared selected look (src/ui/Segmented), in the header's own roles
    expect(segmentInk(scheme, true)).toEqual({
      fill: look.accentSoft,
      edge: look.accent,
      text: look.accent,
      weight: '600',
    })
    expect(segmentInk(scheme, false)).toEqual({
      fill: 'transparent',
      edge: 'transparent',
      text: look.text2,
      weight: '500',
    })
  })
})
