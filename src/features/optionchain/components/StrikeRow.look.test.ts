import { contrastRatio } from '~/ui/contrast'
import { buildTheme } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import {
  ATM_EDGE,
  cellAlign,
  halfGround,
  legChangeInk,
  ltpInk,
  strikeMark,
  strikeRowLook,
} from './StrikeRow'

describe('the ladder stays readable', () => {
  test.each(['light', 'dark'] as const)(
    'Live %s: every figure reaches 4.5:1 on what is behind it',
    (scheme) => {
      const look = strikeRowLook(scheme)
      // a half's ground: the row's surface out of the money, the raised ground in it
      const grounds = [look.surface, halfGround(true, look)]
      // on either: the OI, the LTP (live and late), its change in each tone, a Greek, a missing
      // Greek; the strike sits on the surface
      const inks = [
        look.text2,
        ltpInk(false, look),
        ltpInk(true, look),
        legChangeInk(1, look),
        legChangeInk(-1, look),
        legChangeInk(0, look),
        look.text,
        look.text3,
      ]
      for (const ground of grounds) {
        for (const ink of inks) expect(contrastRatio(ink, ground)).toBeGreaterThanOrEqual(4.5)
      }
      // the theme's flash lies under the LTP alone, on either ground: the LTP keeps 4.5:1 on it,
      // live and late
      const { ui } = buildTheme(scheme)
      for (const ground of grounds) {
        for (const late of [false, true]) {
          expect(contrastRatio(ltpInk(late, look), ui.flash, ground)).toBeGreaterThanOrEqual(4.5)
        }
      }
      // the spot's price on its pill
      expect(contrastRatio(look.onFill, look.accent)).toBeGreaterThanOrEqual(4.5)
      // the ATM strike on its mark's fill
      const mark = strikeMark(true, look)
      if (!mark) throw new Error('the ATM strike has no mark')
      expect(contrastRatio(look.text, mark.backgroundColor)).toBeGreaterThanOrEqual(4.5)
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: the ATM row stands out by its strike's edge, 3:1 against every ground around it",
    (scheme) => {
      const look = strikeRowLook(scheme)
      const mark = strikeMark(true, look)
      if (!mark) throw new Error('the ATM strike has no mark')
      expect(mark.borderWidth).toBeGreaterThanOrEqual(1)
      // the strikes above and below on the surface, the rules between the rows, the halves beside
      // it on either ground, and the mark's own fill inside the edge
      for (const ground of [look.surface, look.grid, look.raised, mark.backgroundColor]) {
        expect(contrastRatio(mark.borderColor, ground)).toBeGreaterThanOrEqual(3)
      }
      // the other strikes carry no mark: the ATM's is the only one
      expect(strikeMark(false, look)).toBeNull()
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: the money keeps the board's raised ground, as no fill can reach 1.25:1 with text 3 at 4.5:1",
    (scheme) => {
      const look = strikeRowLook(scheme)
      // a flat change and a missing Greek, in text 3, sit on an in-the-money half: a fill lifted
      // 1.25:1 off the surface would leave text 3 under 4.5:1 on it, whatever its colour
      expect(contrastRatio(look.text3, look.surface) / 4.5).toBeLessThan(1.25)
      expect(halfGround(true, look)).toBe(look.raised)
    },
  )
})

describe('the ladder picks its tones and sides', () => {
  test.each(['light', 'dark'] as const)('Live %s', (scheme) => {
    const look = strikeRowLook(scheme)
    expect(halfGround(true, look)).toBe(look.raised)
    expect(halfGround(false, look)).toBe('transparent')
    expect(ltpInk(false, look)).toBe(look.text)
    expect(ltpInk(true, look)).toBe(look.text2)
    expect(legChangeInk(1, look)).toBe(look.profit)
    expect(legChangeInk(-1, look)).toBe(look.loss)
    expect(legChangeInk(0, look)).toBe(look.text3)
    // the ATM strike as the v3 OptionChainTable (Ca7M) marks it: accent soft inside a 1 accent edge
    expect(strikeMark(true, look)).toEqual({
      backgroundColor: look.accentSoft,
      borderColor: look.accent,
      borderWidth: ATM_EDGE,
    })
    expect(ATM_EDGE).toBe(1)
    expect(strikeMark(false, look)).toBeNull()
  })

  test('the outer figure at the screen edge, the inner one by the strike', () => {
    expect(cellAlign('ce', 'outer')).toBe('left')
    expect(cellAlign('ce', 'inner')).toBe('right')
    expect(cellAlign('pe', 'inner')).toBe('left')
    expect(cellAlign('pe', 'outer')).toBe('right')
  })
})

// The ladder's look, pinned to the Paper boards "Option chain / Live light" (a6Y8; ladder a6YB.H,
// rows a6YB.J, spot marker a6YB.N) and "Option chain / Live dark" (a6Y3; ladder a6Y6.H, rows a6Y6.J,
// spot marker a6Y6.N), and "Option chain / Live dark / Greeks" (a6YI; ladder a6YL.H), in file
// "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3); the ATM strike's mark (accent soft, accent
// edge) from the v3 OptionChainTable component (Ca7M) in "OpenAlgo v3 design system"
// (01M9ZQK67DPVAG0T5M81QT0ZKG). If the board changes, change this too.
describe('the v3 ladder look', () => {
  test('Live dark', () => {
    expect(strikeRowLook('dark')).toEqual({
      surface: '#0a0a0a',
      raised: '#131313',
      grid: '#141414',
      lineStrong: '#3d3d3d',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      profit: '#3ddf7d',
      loss: '#ff5e5e',
      accent: '#f94ad3',
      accentSoft: '#401035',
      onFill: '#0a0a0a',
    })
  })

  test('Live light', () => {
    expect(strikeRowLook('light')).toEqual({
      surface: '#ffffff',
      raised: '#f6f6f6',
      grid: '#f0f0f0',
      lineStrong: '#cacaca',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
      profit: '#007a34',
      loss: '#cd1622',
      accent: '#c003a0',
      accentSoft: '#ffe6f7',
      onFill: '#ffffff',
    })
  })

  test.each(['light', 'dark'] as const)(
    "Live %s: each colour is the v3 palette's role of the same name",
    (scheme) => {
      const look = strikeRowLook(scheme)
      const roles: Record<string, string> = tokens.roles[scheme]
      for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: the ladder's ground is the screen's",
    (scheme) => {
      // OptionChainScreen sets the palette's background under the ladder
      expect(strikeRowLook(scheme).surface).toBe(tokens[scheme].background)
    },
  )
})
