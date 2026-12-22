import { contrastRatio } from '~/ui/contrast'
import { tokens } from '~/ui/v3-tokens'
import { exchangeChipInk, underlyingPickerLook, underlyingRowInk } from './UnderlyingPicker'

/**
 * What is behind the picker's bare words: the components' overlay ground, and the shared
 * BottomSheet's own panel (src/ui/BottomSheet draws it on the palette's card colour), which is what
 * the app shows.
 */
const grounds = (scheme: 'light' | 'dark') => [
  underlyingPickerLook(scheme).overlay,
  tokens[scheme].card,
]

describe('the underlying picker stays readable', () => {
  test.each(['light', 'dark'] as const)(
    "Live %s: the names, a chip's word at rest and the no-match line reach 4.5:1 on the component's ground and on the shared sheet's",
    (scheme) => {
      const look = underlyingPickerLook(scheme)
      const rest = exchangeChipInk(look, false)
      const plain = underlyingRowInk(look, false)
      for (const ground of grounds(scheme)) {
        for (const [role, ink] of [
          ['name', plain.name],
          ['chip at rest', rest.ink],
          ['no match', look.text2],
        ] as const) {
          // a chip at rest and a row at rest are see-through: their words sit on the sheet
          expect([role, ground, contrastRatio(ink, ground) >= 4.5]).toEqual([role, ground, true])
        }
      }
      expect(rest.plate).toBe('transparent')
      expect(plain.tint).toBe('transparent')
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: the typed query and the placeholder reach 4.5:1 on the field's raised fill; the glyph 3:1",
    (scheme) => {
      const look = underlyingPickerLook(scheme)
      expect(contrastRatio(look.text, look.raised)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(look.text3, look.raised)).toBeGreaterThanOrEqual(4.5)
      // the search glyph is the placeholder's colour on the same fill
      expect(contrastRatio(look.text3, look.raised)).toBeGreaterThanOrEqual(3)
      // the field's edge marks the box on the sheet the app draws (3:1, a control's boundary);
      // on the component's dark overlay ground it would be 2.98:1, which the app never shows
      expect(contrastRatio(look.edge, tokens[scheme].card)).toBeGreaterThanOrEqual(3)
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: a picked chip's word and the current row's name reach 4.5:1 on the accent soft tint; the tick 3:1",
    (scheme) => {
      const look = underlyingPickerLook(scheme)
      const picked = exchangeChipInk(look, true)
      expect(picked.plate).toBe(look.accentSoft)
      expect(contrastRatio(picked.ink, picked.plate)).toBeGreaterThanOrEqual(4.5)
      const on = underlyingRowInk(look, true)
      expect(on.tint).toBe(look.accentSoft)
      expect(contrastRatio(on.name, on.tint)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(on.tick, on.tint)).toBeGreaterThanOrEqual(3)
    },
  )
})

// The picker's look. No board draws it: it is pinned to the closest component specs, the search
// field of the SearchBody component (CaEQ, with Input Ca1E) as the boards "Search / Live light"
// (a6VI; field a6VL.n) and "Search / Live dark" (a6VD) draw it, the chips of the OptionChainBody
// component (CaEU) on the boards "Option chain / Live light" (a6Y8) and "Option chain / Live dark"
// (a6Y3), and the list rows of the ChartSheet component (CaF3) as the board "Chart / Live dark /
// Interval sheet" (a75H; sheet a75P) draws them, each with its light tones for Live light, in file
// "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3). If a board for the picker is drawn, or a
// component changes, change this too.
describe('the v3 underlying picker look', () => {
  test('Live dark', () => {
    expect(underlyingPickerLook('dark')).toEqual({
      overlay: '#171717',
      raised: '#131313',
      edge: '#636363',
      line: '#1e1e1e',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      accent: '#f94ad3',
      accentSoft: '#401035',
    })
  })

  test('Live light', () => {
    expect(underlyingPickerLook('light')).toEqual({
      overlay: '#ffffff',
      raised: '#f6f6f6',
      edge: '#808080',
      line: '#e3e3e3',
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
      const look = underlyingPickerLook(scheme)
      const roles: Record<string, string> = tokens.roles[scheme]
      for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
    },
  )

  test.each(['light', 'dark'] as const)(
    'Live %s: the chips: text 2 inside the line at rest, the accent on the accent soft plate when picked; the rows: the text colour on no tint, the current one in the accent on the accent soft tint',
    (scheme) => {
      const look = underlyingPickerLook(scheme)
      expect(exchangeChipInk(look, false)).toEqual({
        plate: 'transparent',
        edge: look.line,
        ink: look.text2,
      })
      expect(exchangeChipInk(look, true)).toEqual({
        plate: look.accentSoft,
        edge: look.accent,
        ink: look.accent,
      })
      expect(underlyingRowInk(look, false)).toEqual({
        tint: 'transparent',
        name: look.text,
        tick: look.accent,
      })
      expect(underlyingRowInk(look, true)).toEqual({
        tint: look.accentSoft,
        name: look.accent,
        tick: look.accent,
      })
    },
  )
})
