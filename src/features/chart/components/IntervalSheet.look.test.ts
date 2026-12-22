import { contrastRatio } from '~/ui/contrast'
import { tokens } from '~/ui/v3-tokens'
import { intervalRowInk, intervalSheetLook } from './IntervalSheet'

/**
 * What is behind the sheet's bare words: the board's overlay ground, and the shared BottomSheet's
 * own panel (src/ui/BottomSheet draws it on the palette's card colour), which is what the app shows.
 */
const grounds = (scheme: 'light' | 'dark') => [
  intervalSheetLook(scheme).overlay,
  tokens[scheme].card,
]

describe('the interval sheet stays readable', () => {
  test.each(['light', 'dark'] as const)(
    "Live %s: the names, the ranges' words, the captions and the codes reach 4.5:1 on the board's ground and on the shared sheet's",
    (scheme) => {
      const look = intervalSheetLook(scheme)
      const plain = intervalRowInk(look, false)
      for (const ground of grounds(scheme)) {
        for (const [role, ink] of [
          ['name', plain.name],
          ['range', look.text2],
          ['caption', look.text3],
          ['code', plain.code],
          ['add', look.text],
        ] as const) {
          expect([role, ground, contrastRatio(ink, ground) >= 4.5]).toEqual([role, ground, true])
        }
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: the chart's interval's name and code reach 4.5:1 on its accent soft tint",
    (scheme) => {
      const look = intervalSheetLook(scheme)
      const on = intervalRowInk(look, true)
      expect(on.tint).toBe(look.accentSoft)
      expect(contrastRatio(on.name, on.tint)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(on.code, on.tint)).toBeGreaterThanOrEqual(4.5)
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: the board's text 3 code would fall under 4.5:1 on the tint, so the code takes text 2 there",
    (scheme) => {
      const look = intervalSheetLook(scheme)
      expect(contrastRatio(look.text3, look.accentSoft)).toBeLessThan(4.5)
      expect(intervalRowInk(look, true).code).toBe(look.text2)
    },
  )

  test.each(['light', 'dark'] as const)(
    'Live %s: the tick, the remove cross and both stars reach 3:1 on a plain row and on the tint',
    (scheme) => {
      const look = intervalSheetLook(scheme)
      for (const ground of [...grounds(scheme), look.accentSoft]) {
        for (const [role, ink] of [
          ['tick', intervalRowInk(look, true).tick],
          ['remove', look.text2],
          ['star on', look.text],
          ['star off', look.text3],
        ] as const) {
          expect([role, ground, contrastRatio(ink, ground) >= 3]).toEqual([role, ground, true])
        }
      }
    },
  )
})

// The interval sheet's look, pinned to the Paper board "Chart / Live dark / Interval sheet" (a75H;
// sheet a75P) in file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3), with the ChartSheet
// component's light tones (CaF3) for Live light, which no board draws. If the board changes,
// change this too.
describe('the v3 interval sheet look', () => {
  test('Live dark', () => {
    expect(intervalSheetLook('dark')).toEqual({
      overlay: '#171717',
      line: '#1e1e1e',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      accent: '#f94ad3',
      accentSoft: '#401035',
    })
  })

  test('Live light', () => {
    expect(intervalSheetLook('light')).toEqual({
      overlay: '#ffffff',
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
      const look = intervalSheetLook(scheme)
      const roles: Record<string, string> = tokens.roles[scheme]
      for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: the board's rows: the name in the text colour and the code in text 3 on no tint; the chart's interval in the accent on the accent soft tint",
    (scheme) => {
      const look = intervalSheetLook(scheme)
      expect(intervalRowInk(look, false)).toEqual({
        tint: 'transparent',
        name: look.text,
        tick: look.accent,
        code: look.text3,
      })
      expect(intervalRowInk(look, true)).toEqual({
        tint: look.accentSoft,
        name: look.accent,
        tick: look.accent,
        code: look.text2,
      })
    },
  )
})
