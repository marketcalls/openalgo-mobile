import { contrastRatio } from '~/ui/contrast'
import { tokens } from '~/ui/v3-tokens'
import { expiryPickerLook, pickRowInk } from './ExpiryPicker'

/**
 * What is behind the pickers' bare words: the component's overlay ground, and the shared
 * BottomSheet's own panel (src/ui/BottomSheet draws it on the palette's card colour), which is what
 * the app shows.
 */
const grounds = (scheme: 'light' | 'dark') => [
  expiryPickerLook(scheme).overlay,
  tokens[scheme].card,
]

describe('the expiry and strike count pickers stay readable', () => {
  test.each(['light', 'dark'] as const)(
    "Live %s: the title, the names and the details reach 4.5:1 on the component's ground and on the shared sheet's",
    (scheme) => {
      const look = expiryPickerLook(scheme)
      const plain = pickRowInk(look, false)
      for (const ground of grounds(scheme)) {
        for (const [role, ink] of [
          ['title', look.text],
          ['name', plain.name],
          ['detail', plain.detail],
        ] as const) {
          expect([role, ground, contrastRatio(ink, ground) >= 4.5]).toEqual([role, ground, true])
        }
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: the chosen row's name and detail reach 4.5:1 on its accent soft tint",
    (scheme) => {
      const look = expiryPickerLook(scheme)
      const on = pickRowInk(look, true)
      expect(on.tint).toBe(look.accentSoft)
      expect(contrastRatio(on.name, on.tint)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(on.detail, on.tint)).toBeGreaterThanOrEqual(4.5)
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: the component's text 3 detail would fall under 4.5:1 on the tint, so the detail takes text 2 there",
    (scheme) => {
      const look = expiryPickerLook(scheme)
      expect(contrastRatio(look.text3, look.accentSoft)).toBeLessThan(4.5)
      expect(pickRowInk(look, true).detail).toBe(look.text2)
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: the chosen row's tick reaches 3:1 on its tint",
    (scheme) => {
      const look = expiryPickerLook(scheme)
      const on = pickRowInk(look, true)
      expect(contrastRatio(on.tick, on.tint)).toBeGreaterThanOrEqual(3)
    },
  )
})

// The pickers' look. No board draws them: it is pinned to the closest component spec, the list
// rows of the ChartSheet component (CaF3) as the board "Chart / Live dark / Interval sheet" (a75H;
// sheet a75P) draws them, with the component's light tones for Live light, in file "OpenAlgo
// Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3). If a board for the pickers is drawn, or the component
// changes, change this too.
describe('the v3 expiry picker look', () => {
  test('Live dark', () => {
    expect(expiryPickerLook('dark')).toEqual({
      overlay: '#171717',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      accent: '#f94ad3',
      accentSoft: '#401035',
    })
  })

  test('Live light', () => {
    expect(expiryPickerLook('light')).toEqual({
      overlay: '#ffffff',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
      accent: '#c003a0',
      accentSoft: '#ffe6f7',
    })
  })

  test.each(['light', 'dark'] as const)(
    "Live %s: each colour is the v3 palette's role of the same name",
    (scheme) => {
      const look = expiryPickerLook(scheme)
      const roles: Record<string, string> = tokens.roles[scheme]
      for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: the component's rows: the name in the text colour and the detail in text 3 on no tint; the chosen row in the accent on the accent soft tint",
    (scheme) => {
      const look = expiryPickerLook(scheme)
      expect(pickRowInk(look, false)).toEqual({
        tint: 'transparent',
        name: look.text,
        tick: look.accent,
        detail: look.text3,
      })
      expect(pickRowInk(look, true)).toEqual({
        tint: look.accentSoft,
        name: look.accent,
        tick: look.accent,
        detail: look.text2,
      })
    },
  )
})
