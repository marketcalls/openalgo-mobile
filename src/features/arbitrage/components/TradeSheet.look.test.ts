import { contrastRatio } from '~/ui/contrast'
import { withAlpha } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import {
  actionInk,
  boxEdge,
  flashTint,
  quoteInk,
  reviewInk,
  segmentInk,
  sideInk,
  stepInk,
  tradeSheetLook,
} from './TradeSheet'

const SCHEMES = ['light', 'dark'] as const
const SIDES = ['BUY', 'SELL'] as const

/**
 * What is behind the sheet's bare words: the spec's overlay ground, and the shared BottomSheet's
 * own panel (src/ui/BottomSheet draws it on the palette's card colour), which is what the app shows.
 */
const sheetGrounds = (scheme: 'light' | 'dark') => [
  tradeSheetLook(scheme).overlay,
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

const readable = (role: string, ink: string, ground: string, base?: string) =>
  expect([role, ground, contrastRatio(ink, ground, base) >= 4.5]).toEqual([role, ground, true])

describe('the trade sheet stays readable', () => {
  test.each(SCHEMES)(
    "Live %s: every bare word reaches 4.5:1 on the spec's ground and on the shared sheet's",
    (scheme) => {
      const look = tradeSheetLook(scheme)
      for (const ground of sheetGrounds(scheme)) {
        for (const [role, ink] of [
          ['title', look.text],
          ['exchange and months', look.text3],
          ['expiry note', look.text2],
          ['Lots', look.text],
          ["a leg's name", look.text],
          ["a leg's contract", look.text2],
          ["a leg's quantity", look.text3],
          ['refusal', look.loss],
          ['Use live prices', look.text],
        ] as const) {
          readable(role, ink, ground)
        }
      }
    },
  )

  test.each(SCHEMES)(
    "Live %s: a segment's words reach 4.5:1 chosen (on the surface) and at rest (on the raised track), Buy and Sell included",
    (scheme) => {
      const look = tradeSheetLook(scheme)
      for (const on of [true, false]) {
        const { plate, ink } = segmentInk(look, on)
        // a segment at rest is see-through: its words sit on the raised track
        const ground = plate === 'transparent' ? look.raised : plate
        readable(`segment ${on}`, ink, ground)
        readable(`way's legs ${on}`, look.text2, ground)
        for (const side of SIDES) readable(`${side} ${on}`, sideInk(side, look), ground)
      }
    },
  )

  test.each(SCHEMES)(
    "Live %s: what is typed, the placeholders and the steps reach 4.5:1 on the boxes' raised fill; their edges 3:1",
    (scheme) => {
      const look = tradeSheetLook(scheme)
      readable('typed', look.text, look.raised)
      readable('placeholder', look.text3, look.raised)
      readable('live step', stepInk(true, look), look.raised)
      readable('dead step', stepInk(false, look), look.raised)
      for (const focused of [false, true]) {
        for (const ground of [look.raised, look.surface]) {
          expect(contrastRatio(boxEdge(focused, look), ground)).toBeGreaterThanOrEqual(3)
        }
      }
    },
  )

  test.each(SCHEMES)(
    'Live %s: a bid or ask reaches 4.5:1 on its cell, and under either flash; No bids and No offers on the cell',
    (scheme) => {
      const look = tradeSheetLook(scheme)
      readable('priced', quoteInk(true, look), look.raised)
      readable('empty side', quoteInk(false, look), look.raised)
      // the flash's tint is laid over the cell's raised plate; its figure keeps its colour (G20)
      for (const move of [look.profit, look.loss]) {
        readable(`flash ${move}`, quoteInk(true, look), flashTint(move), look.raised)
      }
    },
  )

  test.each(SCHEMES)(
    "Live %s: BUY's and SELL's tags, the nets and Review's word reach 4.5:1 on their plates",
    (scheme) => {
      const look = tradeSheetLook(scheme)
      for (const side of SIDES) {
        const { plate, ink } = actionInk(side, look)
        readable(`${side} tag`, ink, plate)
      }
      readable('net', look.text, look.canvas)
      readable('at your prices', look.text2, look.canvas)
      for (const enabled of [true, false]) {
        const { plate, ink } = reviewInk(enabled, look)
        readable(`review ${enabled}`, ink, plate)
      }
    },
  )

  test.each(SCHEMES)(
    'Live %s: a held Review and a dead step recede through a quieter colour at full strength, not a fade',
    (scheme) => {
      const look = tradeSheetLook(scheme)
      expect(reviewInk(false, look)).toEqual({
        plate: look.raised,
        edge: look.line,
        ink: look.text3,
      })
      expect(stepInk(false, look)).toBe(look.text3)
      // every colour is a solid #rrggbb: nothing here is drawn at part strength
      for (const hex of Object.values(look)) expect(hex).toMatch(/^#[0-9a-f]{6}$/)
    },
  )

  test("the Button's half-strength Review, the old 40% dead step and the soft sell tag would fall under 4.5:1", () => {
    const light = tradeSheetLook('light')
    const sheet = tokens.light.card
    // the whole button at half strength over the sheet: 3.56:1
    expect(
      contrastRatio(blend(light.onInk, 0.5, sheet), blend(light.ink, 0.5, sheet)),
    ).toBeLessThan(4.5)
    // src/ui/Button in dark: a quarter of the fill, the word in the muted text colour: 2.52:1
    const dark = tradeSheetLook('dark')
    expect(
      contrastRatio(tokens.dark.mutedForeground, withAlpha(dark.ink, 0.25), tokens.dark.card),
    ).toBeLessThan(4.5)
    // the old dead step: the text colour at 40% (2.65:1 in Live light, 3.50:1 in Live dark)
    expect(contrastRatio(blend(light.text, 0.4, sheet), sheet)).toBeLessThan(4.5)
    expect(contrastRatio(blend(dark.text, 0.4, tokens.dark.card), tokens.dark.card)).toBeLessThan(
      4.5,
    )
    // the soft sell tag in Live light, 4.23:1: the legs' tags take the solid form
    const r = tokens.roles.light
    expect(contrastRatio(r.sell, r.sellSoft)).toBeLessThan(4.5)
  })

  test('the old No bids, in the on-warning colour, was the sheet ground itself', () => {
    for (const scheme of SCHEMES) {
      expect(contrastRatio(tokens.status[scheme].onWarning, tokens[scheme].card)).toBeLessThan(1.1)
    }
  })
})

describe('the trade sheet picks its tones and sides', () => {
  test.each(SCHEMES)('Live %s', (scheme) => {
    const look = tradeSheetLook(scheme)
    expect(segmentInk(look, true)).toEqual({ plate: look.surface, edge: look.line, ink: look.text })
    expect(segmentInk(look, false)).toEqual({
      plate: 'transparent',
      edge: 'transparent',
      ink: look.text2,
    })
    // a segment never takes a trade colour
    for (const on of [true, false]) {
      const { plate } = segmentInk(look, on)
      expect([look.profit, look.loss, look.buy, look.sell]).not.toContain(plate)
    }
    // buy blue, sell orange
    expect(sideInk('BUY', look)).toBe(look.buy)
    expect(sideInk('SELL', look)).toBe(look.sell)
    expect(actionInk('BUY', look)).toEqual({
      plate: look.buy,
      edge: 'transparent',
      ink: look.onFill,
    })
    expect(actionInk('SELL', look)).toEqual({
      plate: look.sell,
      edge: 'transparent',
      ink: look.onFill,
    })
    expect(quoteInk(true, look)).toBe(look.text)
    expect(quoteInk(false, look)).toBe(look.warning)
    expect(stepInk(true, look)).toBe(look.text)
    expect(boxEdge(false, look)).toBe(look.edge)
    expect(boxEdge(true, look)).toBe(look.accent)
    expect(reviewInk(true, look)).toEqual({
      plate: look.ink,
      edge: 'transparent',
      ink: look.onInk,
    })
    // profit green up, loss red down, at 18% under the figure
    expect(flashTint(look.profit)).toBe(`${look.profit}2e`)
    expect(flashTint(look.loss)).toBe(`${look.loss}2e`)
  })
})

// The trade sheet's look, pinned to the closest spec (no board draws the sheet): the component
// OrderTicket (CaEO) on the Paper boards "Order ticket / Live light" (a6U4; ticket a6U7.f, edit
// a6U7.u, product Segmented a6U7.w, price Input a6U7.E.f, margin a6U7.J) and "Order ticket / Live
// dark" (a6TZ; the same layers under a6U2), with MobileSheet (CaE6), Segmented (Ca1I), Input
// (Ca1E), Field (Ca1O), Tag (CaT), Button (CaS) and LegQuote (Ca73), in file "OpenAlgo Mobile v3"
// (01MAAQHKM6HBVERCW4HKKQRZE3). If the spec changes, change this too.
describe('the v3 trade sheet look', () => {
  test('Live dark', () => {
    expect(tradeSheetLook('dark')).toEqual({
      overlay: '#171717',
      surface: '#0a0a0a',
      canvas: '#040404',
      raised: '#131313',
      line: '#1e1e1e',
      edge: '#636363',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      accent: '#f94ad3',
      ink: '#f3f3f3',
      onInk: '#0a0a0a',
      profit: '#3ddf7d',
      loss: '#ff5e5e',
      buy: '#5ea1ff',
      sell: '#fe973b',
      onFill: '#0a0a0a',
      warning: '#f9c635',
    })
  })

  test('Live light', () => {
    expect(tradeSheetLook('light')).toEqual({
      overlay: '#ffffff',
      surface: '#ffffff',
      canvas: '#f5f5f5',
      raised: '#f6f6f6',
      line: '#e3e3e3',
      edge: '#808080',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
      accent: '#c003a0',
      ink: '#0f0f0f',
      onInk: '#fcfcfc',
      profit: '#007a34',
      loss: '#cd1622',
      buy: '#1957d2',
      sell: '#c14900',
      onFill: '#ffffff',
      warning: '#976200',
    })
  })

  test.each(SCHEMES)("Live %s: each colour is the v3 palette's role of the same name", (scheme) => {
    const look = tradeSheetLook(scheme)
    const roles: Record<string, string> = tokens.roles[scheme]
    for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
  })

  test.each(SCHEMES)(
    "Live %s: the sheet's ground, its trade colours and its warning are the app's own",
    (scheme) => {
      const look = tradeSheetLook(scheme)
      // the shared BottomSheet draws the palette's card colour
      expect(look.surface).toBe(tokens[scheme].card)
      const trade = tokens.trade[scheme]
      expect([look.buy, look.sell, look.onFill]).toEqual([trade.buy, trade.sell, trade.onBuy])
      expect(look.onFill).toBe(trade.onSell)
      expect([look.profit, look.loss]).toEqual([trade.profit, trade.loss])
      expect(look.warning).toBe(tokens.status[scheme].warning)
    },
  )
})
