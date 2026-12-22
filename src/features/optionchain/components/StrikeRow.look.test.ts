import { contrastRatio } from '~/ui/contrast'
import { buildTheme } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import {
  ATM_EDGE,
  cellAlign,
  halfGround,
  legChangeInk,
  ltpFlash,
  ltpInk,
  quietInk,
  strikeMark,
  strikeRowLook,
} from './StrikeRow'

describe('the ladder stays readable', () => {
  test.each(['light', 'dark'] as const)(
    'Live %s: every figure reaches 4.5:1 on what is behind it',
    (scheme) => {
      const look = strikeRowLook(scheme)
      const { ui } = buildTheme(scheme)
      // a half's ground: the row's surface shows through out of the money, the warm fill in it
      expect(halfGround(false, look)).toBe('transparent')
      for (const itm of [false, true]) {
        const ground = itm ? halfGround(true, look) : look.surface
        // on either: the OI, the LTP (live and late), its change in each tone (a flat one in
        // text 3 out of the money, text 2 in it), a Greek, a missing Greek (text 3 or text 2 the
        // same way); the strike sits on the surface
        const inks = [
          look.text2,
          ltpInk(false, look),
          ltpInk(true, look),
          legChangeInk(1, look, itm),
          legChangeInk(-1, look, itm),
          legChangeInk(0, look, itm),
          look.text,
          quietInk(itm, look),
        ]
        for (const ink of inks) expect(contrastRatio(ink, ground)).toBeGreaterThanOrEqual(4.5)
        // the flash lies under the LTP alone, on either ground: the LTP keeps 4.5:1 on it, live
        // and late
        for (const late of [false, true]) {
          expect(
            contrastRatio(ltpInk(late, look), ltpFlash(ui.flash, late, itm, look), ground),
          ).toBeGreaterThanOrEqual(4.5)
        }
      }
      // out of the money a flat change and a missing Greek keep text 3 on the surface
      expect(contrastRatio(look.text3, look.surface)).toBeGreaterThanOrEqual(4.5)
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
      // it on either ground (the surface, the in-the-money warm fill), and the mark's own fill
      // inside the edge
      for (const ground of [
        look.surface,
        look.grid,
        halfGround(true, look),
        mark.backgroundColor,
      ]) {
        expect(contrastRatio(mark.borderColor, ground)).toBeGreaterThanOrEqual(3)
      }
      // the other strikes carry no mark: the ATM's is the only one
      expect(strikeMark(false, look)).toBeNull()
    },
  )

  // Review 2026-12-22: the money on the board's raised grey read 1.08:1 (light) and 1.07:1 (dark)
  // off the surface, so the in-the-money halves did not show (0.5.1's amber tint read 1.22:1 in
  // dark). It is now the warning soft role's warm fill; a flat change and a missing Greek take
  // text 2 on it, and a late LTP flashes at the light look's 8% there. The figures, pinned:
  test.each([
    // fill off the surface, then on the fill: text, text 2, profit, loss, the live LTP on its
    // flash, the late LTP on its flash; the ATM edge against the fill
    ['light', 1.1554, 16.59, 6.76, 4.74, 4.87, 14.1, 5.75, 4.83],
    ['dark', 1.4524, 12.28, 5.94, 7.82, 4.55, 8.12, 4.74, 4.51],
  ] as const)(
    'Live %s: the money is warm, %s:1 off the surface, and every figure on it reaches 4.5:1',
    (scheme, fill, text, text2, profit, loss, liveFlash, lateFlash, edge) => {
      const look = strikeRowLook(scheme)
      const { ui } = buildTheme(scheme)
      const money = halfGround(true, look)
      expect(money).toBe(look.warningSoft)
      // seen: at least 1.15:1 off the surface in light and 1.4:1 in dark
      expect(contrastRatio(money, look.surface)).toBeCloseTo(fill, 3)
      expect(contrastRatio(money, look.surface)).toBeGreaterThanOrEqual(
        scheme === 'dark' ? 1.4 : 1.15,
      )
      // with a hue, and a warm one: red over green over blue, never a grey
      const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(money.slice(i, i + 2), 16)) as [
        number,
        number,
        number,
      ]
      expect(r).toBeGreaterThan(g)
      expect(g).toBeGreaterThan(b)
      expect(r - b).toBeGreaterThanOrEqual(40)
      // every figure, change and Greek on it
      expect(contrastRatio(look.text, money)).toBeCloseTo(text, 2)
      expect(contrastRatio(look.text2, money)).toBeCloseTo(text2, 2)
      expect(contrastRatio(look.profit, money)).toBeCloseTo(profit, 2)
      expect(contrastRatio(look.loss, money)).toBeCloseTo(loss, 2)
      expect(
        contrastRatio(ltpInk(false, look), ltpFlash(ui.flash, false, true, look), money),
      ).toBeCloseTo(liveFlash, 2)
      expect(
        contrastRatio(ltpInk(true, look), ltpFlash(ui.flash, true, true, look), money),
      ).toBeCloseTo(lateFlash, 2)
      for (const ratio of [text, text2, profit, loss, liveFlash, lateFlash]) {
        expect(ratio).toBeGreaterThanOrEqual(4.5)
      }
      // the ATM strike's edge beside it
      expect(contrastRatio(look.accent, money)).toBeCloseTo(edge, 2)
      expect(edge).toBeGreaterThanOrEqual(3)
      // why text 2 there: text 3 falls under 4.5:1 on the warm fill (light 4.41, dark 3.55)
      expect(contrastRatio(look.text3, money)).toBeLessThan(4.5)
      expect(quietInk(true, look)).toBe(look.text2)
      // why the late LTP's own flash: on the theme's (14% in dark) text 2 reads 3.92:1 there
      if (scheme === 'dark') {
        expect(contrastRatio(look.text2, ui.flash, money)).toBeLessThan(4.5)
      }
    },
  )
})

describe('the ladder picks its tones and sides', () => {
  test.each(['light', 'dark'] as const)('Live %s', (scheme) => {
    const look = strikeRowLook(scheme)
    const { ui } = buildTheme(scheme)
    expect(halfGround(true, look)).toBe(look.warningSoft)
    expect(halfGround(false, look)).toBe('transparent')
    expect(ltpInk(false, look)).toBe(look.text)
    expect(ltpInk(true, look)).toBe(look.text2)
    expect(legChangeInk(1, look, false)).toBe(look.profit)
    expect(legChangeInk(-1, look, false)).toBe(look.loss)
    expect(legChangeInk(0, look, false)).toBe(look.text3)
    // in the money: green and red as anywhere, a flat change in text 2 on the warm fill
    expect(legChangeInk(1, look, true)).toBe(look.profit)
    expect(legChangeInk(-1, look, true)).toBe(look.loss)
    expect(legChangeInk(0, look, true)).toBe(look.text2)
    // a missing Greek: text 3 out of the money, text 2 in it
    expect(quietInk(false, look)).toBe(look.text3)
    expect(quietInk(true, look)).toBe(look.text2)
    // the theme's flash under the LTP, but under a late one in the money the text colour at 8%
    // (the theme's own flash in light)
    expect(ltpFlash(ui.flash, false, false, look)).toBe(ui.flash)
    expect(ltpFlash(ui.flash, true, false, look)).toBe(ui.flash)
    expect(ltpFlash(ui.flash, false, true, look)).toBe(ui.flash)
    expect(ltpFlash(ui.flash, true, true, look)).toBe(`${look.text}14`)
    if (scheme === 'light') expect(ltpFlash(ui.flash, true, true, look)).toBe(ui.flash)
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
      warningSoft: '#3a2c01',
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
      warningSoft: '#fbeec9',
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
