import { contrastRatio } from '~/ui/contrast'
import { withAlpha } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import { factInk, legSheetLook, ltpChangeInk, stepInk, tradeInk } from './LegSheet'

/**
 * What is behind the sheet's bare words: the board's overlay ground, and the shared BottomSheet's
 * own panel (src/ui/BottomSheet draws it on the palette's card colour), which is what the app shows.
 */
const grounds = (scheme: 'light' | 'dark') => [legSheetLook(scheme).overlay, tokens[scheme].card]

/** `top` at `alpha` laid over `under`, both #rrggbb: what a faded layer shows. */
const blend = (top: string, alpha: number, under: string) => {
  const at = (hex: string, i: number) => Number.parseInt(hex.slice(i, i + 2), 16)
  const mix = (i: number) =>
    Math.round(at(top, i) * alpha + at(under, i) * (1 - alpha))
      .toString(16)
      .padStart(2, '0')
  return `#${mix(1)}${mix(3)}${mix(5)}`
}

const SIDES = ['BUY', 'SELL'] as const

describe('the leg sheet stays readable', () => {
  test.each(['light', 'dark'] as const)(
    "Live %s: every bare word and figure reaches 4.5:1 on the board's ground and on the shared sheet's",
    (scheme) => {
      const look = legSheetLook(scheme)
      for (const ground of grounds(scheme)) {
        for (const [role, ink] of [
          ['contract', look.text],
          ['expiry line', look.text3],
          ['LTP', look.text],
          ['change up', ltpChangeInk(1, look)],
          ['change down', ltpChangeInk(-1, look)],
          ['change flat', ltpChangeInk(0, look)],
          ['lots', look.text],
          ['live step', stepInk(true, look)],
          ['dead step', stepInk(false, look)],
          ['caption', look.text2],
          ['chart and depth', look.text2],
          ['fact label', look.text3],
          ['fact value', factInk(false, look)],
          ['missing fact', factInk(true, look)],
        ] as const) {
          expect([role, ground, contrastRatio(ink, ground) >= 4.5]).toEqual([role, ground, true])
        }
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: BUY's and SELL's words reach 4.5:1 on their plates, enabled or not",
    (scheme) => {
      const look = legSheetLook(scheme)
      for (const side of SIDES) {
        for (const enabled of [true, false]) {
          const { plate, ink } = tradeInk(side, enabled, look)
          expect([side, enabled, contrastRatio(ink, plate) >= 4.5]).toEqual([side, enabled, true])
        }
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    'Live %s: a disabled BUY or SELL and a dead step recede through a quieter colour at full strength, not a fade',
    (scheme) => {
      const look = legSheetLook(scheme)
      for (const side of SIDES) {
        expect(tradeInk(side, false, look)).toEqual({
          plate: look.raised,
          edge: look.line,
          ink: look.text3,
        })
      }
      expect(stepInk(false, look)).toBe(look.text3)
      // every ink is a solid #rrggbb: nothing here is drawn at part strength
      for (const ink of [look.text3, look.raised, look.line]) expect(ink).toMatch(/^#[0-9a-f]{6}$/)
    },
  )

  test("the board's half-strength BUY and SELL would fall under 4.5:1 in Live light, and the app's dimmed Button under it in Live dark", () => {
    const light = legSheetLook('light')
    const sheet = tokens.light.card
    for (const fill of [light.buy, light.sell]) {
      // the whole button at half strength over the sheet
      expect(contrastRatio(blend(light.onFill, 0.5, sheet), blend(fill, 0.5, sheet))).toBeLessThan(
        4.5,
      )
    }
    const dark = legSheetLook('dark')
    // src/ui/Button in dark: a quarter of the fill, the word in the muted text colour
    for (const fill of [dark.buy, dark.sell]) {
      expect(
        contrastRatio(tokens.dark.mutedForeground, withAlpha(fill, 0.25), tokens.dark.card),
      ).toBeLessThan(4.5)
    }
  })

  test('the old dead step, the text colour faded to 40%, fell under 4.5:1 in Live light', () => {
    const light = legSheetLook('light')
    const sheet = tokens.light.card
    expect(contrastRatio(blend(light.text, 0.4, sheet), sheet)).toBeLessThan(4.5)
  })
})

describe('the leg sheet picks its tones and sides', () => {
  test.each(['light', 'dark'] as const)('Live %s', (scheme) => {
    const look = legSheetLook(scheme)
    expect(ltpChangeInk(1, look)).toBe(look.profit)
    expect(ltpChangeInk(-1, look)).toBe(look.loss)
    expect(ltpChangeInk(0, look)).toBe(look.text3)
    expect(stepInk(true, look)).toBe(look.text)
    expect(factInk(false, look)).toBe(look.text)
    expect(factInk(true, look)).toBe(look.text3)
    // BUY blue, SELL orange, each its word in the on-fill colour
    expect(tradeInk('BUY', true, look)).toEqual({
      plate: look.buy,
      edge: 'transparent',
      ink: look.onFill,
    })
    expect(tradeInk('SELL', true, look)).toEqual({
      plate: look.sell,
      edge: 'transparent',
      ink: look.onFill,
    })
  })
})

// The leg sheet's look, pinned to the Paper board "Option chain / Live dark / Leg sheet" (a6YD;
// sheet a6YG.W), drawn by the component OptionChainBody (CaEU) with the Button (CaS), and to the
// same components' light tones for Live light (no board draws the sheet in Live light), in file
// "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3). If the board changes, change this too.
describe('the v3 leg sheet look', () => {
  test('Live dark', () => {
    expect(legSheetLook('dark')).toEqual({
      overlay: '#171717',
      surface: '#0a0a0a',
      raised: '#131313',
      line: '#1e1e1e',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      profit: '#3ddf7d',
      loss: '#ff5e5e',
      buy: '#5ea1ff',
      sell: '#fe973b',
      onFill: '#0a0a0a',
    })
  })

  test('Live light', () => {
    expect(legSheetLook('light')).toEqual({
      overlay: '#ffffff',
      surface: '#ffffff',
      raised: '#f6f6f6',
      line: '#e3e3e3',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
      profit: '#007a34',
      loss: '#cd1622',
      buy: '#1957d2',
      sell: '#c14900',
      onFill: '#ffffff',
    })
  })

  test.each(['light', 'dark'] as const)(
    "Live %s: each colour is the v3 palette's role of the same name",
    (scheme) => {
      const look = legSheetLook(scheme)
      const roles: Record<string, string> = tokens.roles[scheme]
      for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: the sheet's ground, its fills and its tones are the app's own",
    (scheme) => {
      const look = legSheetLook(scheme)
      // the shared BottomSheet draws the palette's card colour
      expect(look.surface).toBe(tokens[scheme].card)
      // BUY and SELL keep the trade palette the rest of the app reads
      const trade = tokens.trade[scheme]
      expect([look.buy, look.sell, look.onFill]).toEqual([trade.buy, trade.sell, trade.onBuy])
      expect([look.profit, look.loss]).toEqual([trade.profit, trade.loss])
    },
  )
})
