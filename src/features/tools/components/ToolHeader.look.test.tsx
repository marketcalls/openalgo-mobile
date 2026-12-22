import { render, screen } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import { createStore } from 'zustand/vanilla'
import { usePrefs } from '~/core/config/prefs'
import { useConnection } from '~/core/services/connection'
import type { SurfaceMode } from '~/dom/bridge/protocol'
import { toneColors } from '~/ui/Badge'
import { contrastRatio } from '~/ui/contrast'
import { buildTheme, ThemeProvider } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import type { ToolStatus } from '../hooks/useToolGateway'
import {
  LINE_HEIGHT,
  lineInk,
  ROW_HEIGHT,
  SURFACE_SLOP,
  SurfaceSwitch,
  surfaceSegment,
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
        accessory={
          o.surface === undefined ? null : <SurfaceSwitch mode={o.surface} onChange={() => {}} />
        }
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
    // Map | 3D: the picked word on its raised segment, the other on the surface track
    const on = surfaceSegment(true, look)
    expect(contrastRatio(on.ink, on.plate)).toBeGreaterThanOrEqual(4.5)
    const off = surfaceSegment(false, look)
    expect(off.plate).toBe('transparent')
    expect(contrastRatio(off.ink, look.surface)).toBeGreaterThanOrEqual(4.5)
  })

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
      minHeight: 36,
      padding: 2,
      borderRadius: 6,
      backgroundColor: look.surface,
    })
    expect(flat('tool-vs-map')).toMatchObject({
      paddingHorizontal: 11,
      borderRadius: 4,
      borderWidth: 1,
      backgroundColor: look.raised,
      borderColor: look.line,
    })
    expect(flat('tool-vs-3d')).toMatchObject({
      backgroundColor: 'transparent',
      borderColor: 'transparent',
    })
    expect(StyleSheet.flatten(screen.getByText('Map').props.style)).toMatchObject({
      fontSize: 14,
      lineHeight: 20,
      fontWeight: '500',
      color: look.text,
    })
    expect(StyleSheet.flatten(screen.getByText('3D').props.style).color).toBe(look.text2)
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
      raised: '#131313',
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
      raised: '#f6f6f6',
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
    expect(surfaceSegment(true, look)).toEqual({
      plate: look.raised,
      edge: look.line,
      ink: look.text,
    })
    expect(surfaceSegment(false, look)).toEqual({
      plate: 'transparent',
      edge: 'transparent',
      ink: look.text2,
    })
  })
})
