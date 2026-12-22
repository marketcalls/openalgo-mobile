import { contrastRatio } from '~/ui/contrast'
import { tokens } from '~/ui/v3-tokens'
import { orderBookLook } from './OrderBookScreen'

describe('the order book screen stays readable', () => {
  test.each(['light', 'dark'] as const)(
    'Live %s: the header title and back button reach 4.5:1 on the header and the book',
    (scheme) => {
      const look = orderBookLook(scheme)
      for (const ground of [look.canvas, look.surface]) {
        expect(contrastRatio(look.text, ground)).toBeGreaterThanOrEqual(4.5)
      }
    },
  )

  // In Live light the neutral badge's raised fill (#f6f6f6) all but vanishes on the canvas
  // (#f5f5f5): its label must still read on the canvas itself.
  test.each(['light', 'dark'] as const)(
    "Live %s: a neutral badge's label reaches 4.5:1 on the header's canvas",
    (scheme) => {
      const look = orderBookLook(scheme)
      expect(contrastRatio(tokens[scheme].mutedForeground, look.canvas)).toBeGreaterThanOrEqual(4.5)
      expect(
        contrastRatio(tokens[scheme].mutedForeground, tokens[scheme].muted),
      ).toBeGreaterThanOrEqual(4.5)
    },
  )
})

// The order book screen's look, pinned to the Paper boards "Orders / Live dark" (a6ON; header
// a6OP, body a6OO.f) and "Orders / Live light" (a6OW; header a6P3, body a6OX.f) in file "OpenAlgo
// Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3). If the board changes, change this too.
describe('the v3 order book screen look', () => {
  test('Live dark', () => {
    expect(orderBookLook('dark')).toEqual({
      canvas: '#040404',
      surface: '#0a0a0a',
      line: '#1e1e1e',
      text: '#f3f3f3',
    })
  })

  test('Live light', () => {
    expect(orderBookLook('light')).toEqual({
      canvas: '#f5f5f5',
      surface: '#ffffff',
      line: '#e3e3e3',
      text: '#0f0f0f',
    })
  })

  test.each(['light', 'dark'] as const)(
    "Live %s: each colour is the v3 palette's role of the same name",
    (scheme) => {
      const look = orderBookLook(scheme)
      const roles: Record<string, string> = tokens.roles[scheme]
      for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
    },
  )
})
