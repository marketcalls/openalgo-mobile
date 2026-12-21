import { toneColors } from '~/ui/Badge'
import { contrastRatio } from '~/ui/contrast'
import { buildTheme } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import { chainHeaderLook, changeInk, chipColours, modePlate } from './ChainHeader'

describe('the chain header stays readable', () => {
  test.each(['light', 'dark'] as const)(
    'Live %s: every word reaches 4.5:1 on what is behind it',
    (scheme) => {
      const look = chainHeaderLook(scheme)
      // on the header's canvas: back, the underlying and its arrow, the price, the change in each
      // tone, the heads, the polling note and a chip's word at rest
      for (const ink of [look.text, look.text2, look.text3, look.profit, look.loss]) {
        expect(contrastRatio(ink, look.canvas)).toBeGreaterThanOrEqual(4.5)
      }
      // a chip at rest is see-through: its word sits on the canvas
      const rest = chipColours(false, look)
      expect(contrastRatio(rest.ink, look.canvas)).toBeGreaterThanOrEqual(4.5)
      // a picked chip's word on its soft plate
      const picked = chipColours(true, look)
      expect(contrastRatio(picked.ink, picked.plate)).toBeGreaterThanOrEqual(4.5)
      // the mode's word on its plate, LIVE and ANALYZE
      for (const mode of ['live', 'analyze'] as const) {
        const m = modePlate(mode, look)
        expect(contrastRatio(m.ink, m.plate)).toBeGreaterThanOrEqual(4.5)
      }
    },
  )

  // the figures, so a change to the danger tone shows here: 5.62:1 in Live light, 6.61:1 in Live
  // dark (the white word the danger tone had read 2.99:1 on the dark red)
  test.each([
    ['light', 5.62],
    ['dark', 6.61],
  ] as const)('Live %s: the LIVE word on its red plate reads %s:1', (scheme, ratio) => {
    const m = modePlate('live', chainHeaderLook(scheme))
    expect(contrastRatio(m.ink, m.plate)).toBeCloseTo(ratio, 2)
  })
})

describe('the chain header picks its tones', () => {
  test.each(['light', 'dark'] as const)('Live %s', (scheme) => {
    const look = chainHeaderLook(scheme)
    expect(changeInk(1, look)).toBe(look.profit)
    expect(changeInk(-1, look)).toBe(look.loss)
    expect(changeInk(0, look)).toBe(look.text3)
    expect(chipColours(false, look)).toEqual({
      plate: 'transparent',
      edge: look.line,
      ink: look.text2,
    })
    expect(chipColours(true, look)).toEqual({
      plate: look.accentSoft,
      edge: look.accent,
      ink: look.accent,
    })
    // LIVE red: the loss fill, its word on-fill
    expect(modePlate('live', look)).toEqual({
      plate: look.loss,
      edge: look.loss,
      edgeStyle: 'solid',
      ink: look.onFill,
    })
    expect(modePlate('analyze', look)).toEqual({
      plate: look.accentSoft,
      edge: look.accent,
      edgeStyle: 'dashed',
      ink: look.accent,
    })
  })

  // Review 2026-12-21: the redesign drew LIVE black (or white) here, on a screen that places an
  // order in one tap, where every other screen draws it red. LIVE is the danger tone of the app's
  // Badge, the one StatusBadges' LIVE (and the leg sheet's, and the review's ModeBadge) is drawn in.
  test.each(['light', 'dark'] as const)(
    "Live %s: LIVE is drawn in exactly StatusBadges' LIVE colours, the Badge's danger tone",
    (scheme) => {
      const danger = toneColors('danger', buildTheme(scheme))
      expect(modePlate('live', chainHeaderLook(scheme))).toMatchObject({
        plate: danger.bg,
        edge: danger.bg,
        ink: danger.fg,
      })
    },
  )
})

// The chain header's look, pinned to the Paper boards "Option chain / Live light" (a6Y8; header
// a6YB.p) and "Option chain / Live dark" (a6Y3; header a6Y6.p), the Greeks board (a6YI; picker
// a6YL.C), with the ModePlate component's tones (CaU), in file "OpenAlgo Mobile v3"
// (01MAAQHKM6HBVERCW4HKKQRZE3). If the board changes, change this too.
describe('the v3 chain header look', () => {
  test('Live dark', () => {
    expect(chainHeaderLook('dark')).toEqual({
      canvas: '#040404',
      line: '#1e1e1e',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      accent: '#f94ad3',
      accentSoft: '#401035',
      onFill: '#0a0a0a',
      profit: '#3ddf7d',
      loss: '#ff5e5e',
    })
  })

  test('Live light', () => {
    expect(chainHeaderLook('light')).toEqual({
      canvas: '#f5f5f5',
      line: '#e3e3e3',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
      accent: '#c003a0',
      accentSoft: '#ffe6f7',
      onFill: '#ffffff',
      profit: '#007a34',
      loss: '#cd1622',
    })
  })

  test.each(['light', 'dark'] as const)(
    "Live %s: each colour is the v3 palette's role of the same name",
    (scheme) => {
      const look = chainHeaderLook(scheme)
      const roles: Record<string, string> = tokens.roles[scheme]
      for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
    },
  )
})
