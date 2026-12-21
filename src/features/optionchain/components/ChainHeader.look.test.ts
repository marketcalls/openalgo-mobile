import { contrastRatio } from '~/ui/contrast'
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
    expect(modePlate('live', look)).toEqual({
      plate: look.ink,
      edge: look.ink,
      edgeStyle: 'solid',
      ink: look.onInk,
    })
    expect(modePlate('analyze', look)).toEqual({
      plate: look.accentSoft,
      edge: look.accent,
      edgeStyle: 'dashed',
      ink: look.accent,
    })
  })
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
      ink: '#f3f3f3',
      onInk: '#0a0a0a',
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
      ink: '#0f0f0f',
      onInk: '#fcfcfc',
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
