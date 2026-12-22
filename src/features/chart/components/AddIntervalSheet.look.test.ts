import { contrastRatio } from '~/ui/contrast'
import { segmentInk } from '~/ui/Segmented'
import { withAlpha } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import { addInk, addIntervalSheetLook, countEdge, previewInk } from './AddIntervalSheet'

/**
 * What is behind the sheet's bare words: the spec's overlay ground, and the shared BottomSheet's
 * own panel (src/ui/BottomSheet draws it on the palette's card colour), which is what the app shows.
 */
const grounds = (scheme: 'light' | 'dark') => [
  addIntervalSheetLook(scheme).overlay,
  tokens[scheme].card,
]

/** `top` at `alpha` laid over `under`, both #rrggbb: what a faded layer shows. */
const blend = (top: string, alpha: number, under: string) => {
  const at = (hex: string, i: number) => Number.parseInt(hex.slice(i, i + 2), 16)
  const mix = (i: number) =>
    Math.round(at(top, i) * alpha + at(under, i) * (1 - alpha))
      .toString(16)
      .padStart(2, '0')
  return `#${mix(1)}${mix(3)}${mix(5)}`
}

describe('the add interval sheet stays readable', () => {
  test.each(['light', 'dark'] as const)(
    "Live %s: the title, the fields' labels and the line under the units reach 4.5:1 on the spec's ground and on the shared sheet's",
    (scheme) => {
      const look = addIntervalSheetLook(scheme)
      for (const ground of grounds(scheme)) {
        for (const [role, ink] of [
          ['title', look.text],
          ['label', look.text3],
          ['preview', look.text2],
        ] as const) {
          expect([role, ground, contrastRatio(ink, ground) >= 4.5]).toEqual([role, ground, true])
        }
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: a refusal on the line under the units, in the loss red, reaches 4.5:1 on the spec's ground and on the shared sheet's",
    (scheme) => {
      const look = addIntervalSheetLook(scheme)
      for (const ground of grounds(scheme)) {
        expect([ground, contrastRatio(previewInk(look, true), ground) >= 4.5]).toEqual([
          ground,
          true,
        ])
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    'Live %s: the number and its placeholder reach 4.5:1 in their raised box',
    (scheme) => {
      const look = addIntervalSheetLook(scheme)
      expect(contrastRatio(look.text, look.raised)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(look.text3, look.raised)).toBeGreaterThanOrEqual(4.5)
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: each unit's word reaches 4.5:1 on what is behind it, chosen or not",
    (scheme) => {
      const look = addIntervalSheetLook(scheme)
      for (const on of [false, true]) {
        const { fill, text } = segmentInk(scheme, on)
        // a bare unit shows the raised track behind its word
        const ground = fill === 'transparent' ? look.raised : fill
        expect([on, contrastRatio(text, ground) >= 4.5]).toEqual([on, true])
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: the chosen unit's edge reaches 3:1 on the raised track, so beside the bare units (WCAG 1.4.11)",
    (scheme) => {
      const look = addIntervalSheetLook(scheme)
      expect(contrastRatio(segmentInk(scheme, true).edge, look.raised)).toBeGreaterThanOrEqual(3)
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: Add's word reaches 4.5:1 on its plate, enabled or not",
    (scheme) => {
      const look = addIntervalSheetLook(scheme)
      for (const enabled of [true, false]) {
        const { plate, ink } = addInk(look, enabled)
        expect([enabled, contrastRatio(ink, plate) >= 4.5]).toEqual([enabled, true])
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    'Live %s: a disabled Add recedes through a quieter colour at full strength, not a fade',
    (scheme) => {
      const look = addIntervalSheetLook(scheme)
      expect(addInk(look, false)).toEqual({ plate: look.raised, edge: look.line, ink: look.text3 })
      expect(contrastRatio(look.text3, look.raised)).toBeLessThan(
        contrastRatio(look.onInk, look.ink),
      )
    },
  )

  test("the board's half-strength Add would fall under 4.5:1 in Live light, and the app's dimmed Button under it in Live dark", () => {
    const light = addIntervalSheetLook('light')
    const sheet = tokens.light.card
    // the whole button at half strength over the sheet
    expect(
      contrastRatio(blend(light.onInk, 0.5, sheet), blend(light.ink, 0.5, sheet)),
    ).toBeLessThan(4.5)
    const dark = addIntervalSheetLook('dark')
    // src/ui/Button in dark: a quarter of the ink, the word in the muted text colour
    expect(
      contrastRatio(tokens.dark.mutedForeground, withAlpha(dark.ink, 0.25), tokens.dark.card),
    ).toBeLessThan(4.5)
  })
})

// The add interval sheet's look. No board draws it: it is pinned to the components it follows in
// the Paper file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3): CustomIntervalDialog (Ca4J),
// MobileSheet (CaE6), Field (Ca1O), Input (Ca1E), Segmented (Ca1I) and Button (CaS), in their Live
// dark and Live light tones. If those change, change this too.
describe('the v3 add interval sheet look', () => {
  test('Live dark', () => {
    expect(addIntervalSheetLook('dark')).toEqual({
      overlay: '#171717',
      surface: '#0a0a0a',
      raised: '#131313',
      line: '#1e1e1e',
      edge: '#636363',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      accent: '#f94ad3',
      ink: '#f3f3f3',
      onInk: '#0a0a0a',
      loss: '#ff5e5e',
    })
  })

  test('Live light', () => {
    expect(addIntervalSheetLook('light')).toEqual({
      overlay: '#ffffff',
      surface: '#ffffff',
      raised: '#f6f6f6',
      line: '#e3e3e3',
      edge: '#808080',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
      accent: '#c003a0',
      ink: '#0f0f0f',
      onInk: '#fcfcfc',
      loss: '#cd1622',
    })
  })

  test.each(['light', 'dark'] as const)(
    "Live %s: each colour is the v3 palette's role of the same name",
    (scheme) => {
      const look = addIntervalSheetLook(scheme)
      const roles: Record<string, string> = tokens.roles[scheme]
      for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
    },
  )

  test.each(['light', 'dark'] as const)(
    'Live %s: the units take the shared segmented look: the chosen one accent soft inside the accent, its word the accent at 600, the others bare in text 2',
    (scheme) => {
      const look = addIntervalSheetLook(scheme)
      const r = tokens.roles[scheme]
      expect(segmentInk(scheme, true)).toEqual({
        fill: r.accentSoft,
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
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: Add is the primary button, the on-ink word on the ink; the number's edge takes the accent while it has focus",
    (scheme) => {
      const look = addIntervalSheetLook(scheme)
      expect(addInk(look, true)).toEqual({
        plate: look.ink,
        edge: 'transparent',
        ink: look.onInk,
      })
      expect(countEdge(look, false)).toBe(look.edge)
      expect(countEdge(look, true)).toBe(look.accent)
    },
  )

  test.each(['light', 'dark'] as const)(
    'Live %s: the line under the units is a refusal in the loss red, as at 0.5.1, and the interval the number makes in text 2',
    (scheme) => {
      const look = addIntervalSheetLook(scheme)
      expect(previewInk(look, true)).toBe(look.loss)
      expect(previewInk(look, true)).toBe(tokens.roles[scheme].loss)
      expect(previewInk(look, false)).toBe(look.text2)
    },
  )
})
