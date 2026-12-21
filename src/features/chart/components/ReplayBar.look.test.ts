import { render, screen } from '@testing-library/react-native'
import { createElement } from 'react'
import { StyleSheet } from 'react-native'
import type { ChartReplayState } from '~/dom/bridge/protocol'
import { tokens } from '~/ui/v3-tokens'
import { ReplayBar, replayActionLook, replayBarLook } from './ReplayBar'

// WCAG relative luminance and contrast ratio, for the text and icons the replay bar draws.
const channel = (hex: string, i: number) => {
  const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}
const lum = (hex: string) =>
  0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5)
const contrast = (a: string, b: string) => {
  const x = lum(a)
  const y = lum(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

const KINDS = ['outline', 'secondary'] as const

describe('the replay bar stays readable', () => {
  test.each(['light', 'dark'] as const)(
    'Live %s: the clock, the prompt, the count, the rest of the hint and the ghost icons reach 4.5:1 on the card',
    (scheme) => {
      const look = replayBarLook(scheme)
      for (const [role, ink] of [
        ['text', look.text],
        ['text2', look.text2],
      ] as const) {
        expect([role, contrast(ink, look.overlay) >= 4.5]).toEqual([role, true])
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: Cancel's, Jump to date's and First candle's words reach 4.5:1 on what is behind them",
    (scheme) => {
      const look = replayBarLook(scheme)
      for (const kind of KINDS) {
        const { plate, ink } = replayActionLook(look, kind)
        const ground = plate === 'transparent' ? look.overlay : plate
        expect([kind, contrast(ink, ground) >= 4.5]).toEqual([kind, true])
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    'Live %s: the speed reaches 4.5:1 on its plate, its chevron 3:1',
    (scheme) => {
      const look = replayBarLook(scheme)
      expect(contrast(look.text, look.raised)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(look.text3, look.raised)).toBeGreaterThanOrEqual(3)
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: play's and pause's icon reaches 4.5:1 on its plate, and the plate shows on the card",
    (scheme) => {
      const look = replayBarLook(scheme)
      expect(contrast(look.onInk, look.ink)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(look.ink, look.overlay)).toBeGreaterThanOrEqual(3)
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: the scrub's fill shows on the card and on its track",
    (scheme) => {
      const look = replayBarLook(scheme)
      expect(contrast(look.accent, look.overlay)).toBeGreaterThanOrEqual(3)
      expect(contrast(look.accent, look.lineStrong)).toBeGreaterThanOrEqual(3)
    },
  )
})

// The replay bar's look. No board draws it: it is pinned to the floating bar of the Paper boards
// "Chart / Live light" (a6TR; bar a6TT.J) and "Chart / Live dark" (a6TJ; bar a6TQ.J) and the
// WorkspaceReplayBar's pane variant (Ca3P; boards "Components / Chart pane, confirm and replay /
// Live light", aKN, and "/ Live dark", aKM) in file "OpenAlgo Mobile v3"
// (01MAAQHKM6HBVERCW4HKKQRZE3). If the boards change, change this too.
describe('the v3 replay bar look', () => {
  test('Live dark', () => {
    expect(replayBarLook('dark')).toEqual({
      overlay: '#171717',
      line: '#1e1e1e',
      lineStrong: '#3d3d3d',
      edge: '#636363',
      surface: '#0a0a0a',
      raised: '#131313',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      accent: '#f94ad3',
      ink: '#f3f3f3',
      onInk: '#0a0a0a',
      shadow: '0px 8px 24px #00000080',
    })
  })

  test('Live light', () => {
    expect(replayBarLook('light')).toEqual({
      overlay: '#ffffff',
      line: '#e3e3e3',
      lineStrong: '#cacaca',
      edge: '#808080',
      surface: '#ffffff',
      raised: '#f6f6f6',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
      accent: '#c003a0',
      ink: '#0f0f0f',
      onInk: '#fcfcfc',
      shadow: '0px 8px 24px #0f0f0f1f',
    })
  })

  test.each(['light', 'dark'] as const)(
    "Live %s: each colour is the v3 palette's role of the same name",
    (scheme) => {
      const { shadow: _shadow, ...colours } = replayBarLook(scheme)
      const roles: Record<string, string> = tokens.roles[scheme]
      for (const [role, hex] of Object.entries(colours)) expect(hex).toBe(roles[role])
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: Cancel is the spec's outline Button, the other actions its secondary",
    (scheme) => {
      const look = replayBarLook(scheme)
      expect(replayActionLook(look, 'outline')).toEqual({
        plate: 'transparent',
        border: look.edge,
        ink: look.text,
      })
      expect(replayActionLook(look, 'secondary')).toEqual({
        plate: look.raised,
        border: look.line,
        ink: look.text,
      })
    },
  )
})

const utc = (iso: string) => Date.parse(iso) / 1000
const T = utc('2026-12-07T04:45:00Z')
const state = (o: Partial<ChartReplayState> = {}): ChartReplayState => ({
  phase: 'active',
  index: 12,
  total: 202,
  playing: false,
  speed: 1,
  time: T,
  from: utc('2026-10-01T03:45:00Z'),
  to: T,
  ...o,
})
const ops = { onOp: jest.fn(), onSeek: jest.fn(), onSpeed: jest.fn(), onJump: jest.fn() }
const styleOf = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style)

describe('the replay bar keeps its targets', () => {
  test('running: the icons 44 by 44, play 52 by 52, the speed 36 high, the scrub row 28 high', async () => {
    await render(createElement(ReplayBar, { state: state(), ...ops }))
    for (const id of ['replay-jump', 'replay-back', 'replay-step', 'replay-exit']) {
      expect([id, styleOf(id).width, styleOf(id).height]).toEqual([id, 44, 44])
    }
    expect([styleOf('replay-play').width, styleOf('replay-play').height]).toEqual([52, 52])
    expect(styleOf('replay-speed').height).toBe(36)
    expect(styleOf('replay-scrub').height).toBe(28)
  })

  test('picking: Cancel, Jump to date and First candle at least 44 high, sharing the row', async () => {
    await render(
      createElement(ReplayBar, {
        state: state({ phase: 'picking', index: -1, time: null }),
        ...ops,
      }),
    )
    for (const id of ['replay-cancel', 'replay-jump-start', 'replay-first']) {
      expect([id, styleOf(id).minHeight, styleOf(id).flex]).toEqual([id, 44, 1])
    }
  })

  test('the card in Live dark: the chart bar card on the overlay ground, play on the ink plate', async () => {
    await render(createElement(ReplayBar, { state: state(), ...ops }))
    const look = replayBarLook('dark')
    expect(styleOf('replay-bar')).toMatchObject({
      backgroundColor: look.overlay,
      borderColor: look.line,
      borderWidth: 1,
      borderRadius: 8,
      boxShadow: look.shadow,
    })
    expect(styleOf('replay-play')).toMatchObject({ backgroundColor: look.ink, borderRadius: 6 })
    expect(styleOf('replay-speed')).toMatchObject({
      backgroundColor: look.raised,
      borderColor: look.edge,
      borderRadius: 6,
    })
  })
})
