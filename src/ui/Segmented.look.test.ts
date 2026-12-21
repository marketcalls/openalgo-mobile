import { contrastRatio } from './contrast'
import { segmentedLook, segmentInk } from './Segmented'
import { tokens } from './v3-tokens'

// The one look of a chosen segment, shared by every segmented choice in the app: the ticket's
// product and type, the modify sheet's type, the GTT ticket's type, the custom interval's unit,
// the depth's levels, and the kit's Segmented itself. The v3 rule for a selected choice (the
// registry's flagged decision "Selected chips: accent-soft fill, accent border and text"), at 600.
// Pinned on purpose: a token change must show up as a failing test, not pass silently.
describe('the shared segmented look', () => {
  test('Live light', () => {
    expect(segmentedLook('light')).toEqual({
      chosen: { fill: '#ffe6f7', edge: '#c003a0', text: '#c003a0', weight: '600' },
      other: { fill: 'transparent', edge: 'transparent', text: '#525252', weight: '500' },
    })
  })

  test('Live dark', () => {
    expect(segmentedLook('dark')).toEqual({
      chosen: { fill: '#401035', edge: '#f94ad3', text: '#f94ad3', weight: '600' },
      other: { fill: 'transparent', edge: 'transparent', text: '#ababab', weight: '500' },
    })
  })

  test.each(['light', 'dark'] as const)(
    "Live %s: the chosen segment is the palette's accent soft inside the accent, its word the accent; the others bare in text 2",
    (scheme) => {
      const r = tokens.roles[scheme]
      expect(segmentedLook(scheme)).toEqual({
        chosen: { fill: r.accentSoft, edge: r.accent, text: r.accent, weight: '600' },
        other: { fill: 'transparent', edge: 'transparent', text: r.text2, weight: '500' },
      })
      expect(segmentInk(scheme, true)).toEqual(segmentedLook(scheme).chosen)
      expect(segmentInk(scheme, false)).toEqual(segmentedLook(scheme).other)
    },
  )
})

/**
 * Every track a segmented choice sits on: the raised grey (the ticket, Live light's sheets, the
 * custom interval's unit, Live light's depth levels, the kit on a surface) and the surface (Live
 * dark's sheets and depth levels, the kit on the canvas or in a dark overlay).
 */
const TRACKS = (scheme: 'light' | 'dark') => {
  const r = tokens.roles[scheme]
  return [r.raised, r.surface]
}

describe('the chosen segment is unmistakable', () => {
  test.each(['light', 'dark'] as const)(
    'Live %s: the chosen word reaches 4.5:1 on its fill, and each other word 4.5:1 on the track behind it',
    (scheme) => {
      const { chosen, other } = segmentedLook(scheme)
      expect(contrastRatio(chosen.text, chosen.fill)).toBeGreaterThanOrEqual(4.5)
      for (const track of TRACKS(scheme)) {
        // a bare segment shows the track behind its word
        expect([track, contrastRatio(other.text, track) >= 4.5]).toEqual([track, true])
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    'Live %s: the chosen edge reaches 3:1 on every track, so on the bare segments beside it (WCAG 1.4.11)',
    (scheme) => {
      const { chosen, other } = segmentedLook(scheme)
      expect(other.fill).toBe('transparent')
      expect(other.edge).toBe('transparent')
      for (const track of TRACKS(scheme)) {
        expect([track, contrastRatio(chosen.edge, track) >= 3]).toEqual([track, true])
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    'Live %s: the chosen word is heavier than the others',
    (scheme) => {
      const { chosen, other } = segmentedLook(scheme)
      expect(Number(chosen.weight)).toBeGreaterThan(Number(other.weight))
    },
  )

  test("the board's lift alone does not mark the choice: a lighter segment inside a line reads under 3:1 on its track", () => {
    const l = tokens.roles.light
    const d = tokens.roles.dark
    // Live light: white inside the line on the raised track
    expect(contrastRatio(l.surface, l.raised)).toBeLessThan(3)
    expect(contrastRatio(l.line, l.raised)).toBeLessThan(3)
    // Live dark: pressed inside the strong line on the surface, or the surface on the raised
    expect(contrastRatio(d.pressed, d.surface)).toBeLessThan(3)
    expect(contrastRatio(d.lineStrong, d.surface)).toBeLessThan(3)
    expect(contrastRatio(d.surface, d.raised)).toBeLessThan(3)
  })
})
