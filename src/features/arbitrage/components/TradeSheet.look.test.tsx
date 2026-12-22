import { render, screen, within } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import { type EdgeInsets, SafeAreaInsetsContext } from 'react-native-safe-area-context'
import { usePrefs } from '~/core/config/prefs'
import { createTickStore } from '~/core/realtime/tickStore'
import { type Services, ServicesProvider } from '~/core/services/services'
import type { SpreadRow } from '~/market/arbitrage/spread'
import type { ArbPair } from '~/market/arbitrage/universe'
import { buttonOffLook } from '~/ui/Button'
import { contrastRatio } from '~/ui/contrast'
import { segmentedLook, segmentInk } from '~/ui/Segmented'
import { ThemeProvider, withAlpha } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import {
  actionInk,
  boxEdge,
  flashTint,
  quoteInk,
  sideInk,
  stepInk,
  TradeSheet,
  tradeSheetLook,
  wayInk,
} from './TradeSheet'

jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn(), push: jest.fn() }) }))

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

/** A control's edge or marker: 3:1 against what is beside it. */
const marks = (role: string, edge: string, ground: string) =>
  expect([role, ground, contrastRatio(edge, ground) >= 3]).toEqual([role, ground, true])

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
    "Live %s: a price type's and a product's words reach 4.5:1 chosen (the shared selected look, on the accent soft) and at rest (on the raised track); the chosen one's edge marks it at 3:1 against the track and its plate",
    (scheme) => {
      const look = tradeSheetLook(scheme)
      for (const on of [true, false]) {
        const ink = segmentInk(scheme, on)
        // a segment at rest is see-through: its word sits on the raised track
        const ground = ink.fill === 'transparent' ? look.raised : ink.fill
        readable(`segment ${on}`, ink.text, ground)
      }
      const chosen = segmentInk(scheme, true)
      marks('chosen segment edge on the track', chosen.edge, look.raised)
      marks('chosen segment edge on its plate', chosen.edge, chosen.fill)
    },
  )

  test.each(SCHEMES)(
    "Live %s: a way's words reach 4.5:1 chosen (on the surface) and at rest (on the raised track), Buy and Sell included",
    (scheme) => {
      const look = tradeSheetLook(scheme)
      for (const on of [true, false]) {
        const { plate, name } = wayInk(scheme, on)
        // a way at rest is see-through: its words sit on the raised track
        const ground = plate === 'transparent' ? look.raised : plate
        readable(`way ${on}`, name, ground)
        readable(`way's legs ${on}`, look.text2, ground)
        for (const side of SIDES) readable(`${side} ${on}`, sideInk(side, look), ground)
      }
    },
  )

  // review 2026-12-22: the chosen way was the faint lift alone (the surface inside the line,
  // 1.07 to 1.19:1 on the raised track); 0.5.1 marked it with a 2 dp border
  test.each(SCHEMES)(
    "Live %s: the chosen way's marker, its 2 dp edge, reaches 3:1 against the unchosen way and against its own plate",
    (scheme) => {
      const look = tradeSheetLook(scheme)
      const chosen = wayInk(scheme, true)
      const other = wayInk(scheme, false)
      // the unchosen way is bare: what shows of it is the raised track
      const unchosen = other.plate === 'transparent' ? look.raised : other.plate
      marks('chosen way edge against the unchosen', chosen.edge, unchosen)
      marks('chosen way edge against its plate', chosen.edge, chosen.plate)
      // the lift alone would not mark it
      expect(contrastRatio(chosen.plate, unchosen)).toBeLessThan(3)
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
    "Live %s: BUY's and SELL's tags, the nets and Review's word reach 4.5:1 on their plates; a held Review's word, the shared Button's disabled look, 3:1",
    (scheme) => {
      const look = tradeSheetLook(scheme)
      for (const side of SIDES) {
        const { plate, ink } = actionInk(side, look)
        readable(`${side} tag`, ink, plate)
      }
      readable('net', look.text, look.canvas)
      readable('at your prices', look.text2, look.canvas)
      // Review is the shared Button's primary: the on-ink word on the ink
      const c = tokens[scheme]
      readable('review true', c.primaryForeground, c.primary)
      // held, the Button's disabled look over the sheet (src/ui/Button holds its word at 3:1 at
      // least, as 0.5.1's half-faded Button did: 3.94:1 here in either look)
      const off = buttonOffLook(scheme)
      for (const ground of sheetGrounds(scheme)) {
        const fill = withAlpha(c.primary, off.fillAlpha)
        expect(['review false', ground, contrastRatio(off.label, fill, ground) >= 3]).toEqual([
          'review false',
          ground,
          true,
        ])
      }
    },
  )

  test.each(SCHEMES)(
    'Live %s: a dead step recedes through a quieter colour at full strength, not a fade',
    (scheme) => {
      const look = tradeSheetLook(scheme)
      expect(stepInk(false, look)).toBe(look.text3)
      // every colour is a solid #rrggbb: nothing here is drawn at part strength
      for (const hex of Object.values(look)) expect(hex).toMatch(/^#[0-9a-f]{6}$/)
    },
  )

  test('the old 40% dead step and the soft sell tag would fall under 4.5:1, and so would Sell on the accent soft', () => {
    const light = tradeSheetLook('light')
    const dark = tradeSheetLook('dark')
    const sheet = tokens.light.card
    // the old dead step: the text colour at 40% (2.65:1 in Live light, 3.50:1 in Live dark)
    expect(contrastRatio(blend(light.text, 0.4, sheet), sheet)).toBeLessThan(4.5)
    expect(contrastRatio(blend(dark.text, 0.4, tokens.dark.card), tokens.dark.card)).toBeLessThan(
      4.5,
    )
    // the soft sell tag in Live light, 4.23:1: the legs' tags take the solid form
    const r = tokens.roles.light
    expect(contrastRatio(r.sell, r.sellSoft)).toBeLessThan(4.5)
    // Sell on the shared selected look's accent soft in Live light, 4.24:1: the chosen way keeps
    // the surface under its words
    expect(contrastRatio(r.sell, segmentedLook('light').chosen.fill)).toBeLessThan(4.5)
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
    const shared = segmentedLook(scheme)
    // the chosen way: the shared selected look's accent edge and word at its weight, on the surface
    expect(wayInk(scheme, true)).toEqual({
      plate: look.surface,
      edge: shared.chosen.edge,
      name: shared.chosen.text,
      weight: shared.chosen.weight,
    })
    expect(wayInk(scheme, true)).toEqual({
      plate: look.surface,
      edge: look.accent,
      name: look.accent,
      weight: '600',
    })
    // the other bare on the track, as the shared look's other segments
    expect(wayInk(scheme, false)).toEqual({
      plate: 'transparent',
      edge: 'transparent',
      name: look.text2,
      weight: '500',
    })
    // a way or a segment never takes a trade colour
    for (const on of [true, false]) {
      for (const hex of [wayInk(scheme, on).plate, segmentInk(scheme, on).fill]) {
        expect([look.profit, look.loss, look.buy, look.sell]).not.toContain(hex)
      }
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
    // Review, the shared Button's primary: the on-ink word on the ink
    expect([tokens[scheme].primary, tokens[scheme].primaryForeground]).toEqual([
      look.ink,
      look.onInk,
    ])
    // profit green up, loss red down, at 18% under the figure
    expect(flashTint(look.profit)).toBe(`${look.profit}2e`)
    expect(flashTint(look.loss)).toBe(`${look.loss}2e`)
  })
})

// --- What the sheet draws: each part with its helper -------------------------------------------

const PAIR: ArbPair = {
  id: 'NFO:NIFTY:near-next',
  underlying: 'NIFTY',
  exchange: 'NFO',
  type: 'near-next',
  near: {
    symbol: 'NIFTY30DEC26FUT',
    exchange: 'NFO',
    expiry: '30-DEC-26',
    lotsize: 75,
    tick_size: 0.1,
  },
  far: {
    symbol: 'NIFTY27JAN27FUT',
    exchange: 'NFO',
    expiry: '27-JAN-27',
    lotsize: 75,
    tick_size: 0.1,
  },
}

/** Two-sided on both legs: the sheet prefills, nets and may review. */
const PRICED: SpreadRow = {
  pair: PAIR,
  near: { bid: 26010, ask: 26012.8 },
  far: { bid: 26180.1, ask: 26180.9 },
  nearMid: 26011.4,
  farMid: 26180.5,
  bestCredit: 167.3,
  direction: 'SHORT_SPREAD',
  spreadPct: 0.64,
  fresh: true,
  liquid: true,
  hasData: true,
}

const INSETS: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 }
// Mon 14 Dec 2026, 10:00 IST
const T0 = Date.UTC(2026, 11, 14, 4, 30)

// The tick store forgets a leg a minute after its reader goes: no real timer outlives a test. At
// the top level, so the testing library's own clean-up (which unmounts the sheet) runs first.
beforeEach(() => jest.useFakeTimers({ now: T0 }))
afterEach(() => jest.useRealTimers())

async function draw(scheme: 'light' | 'dark', row: SpreadRow | undefined) {
  usePrefs.setState({ theme: scheme })
  const services = {
    store: createTickStore((flush) => flush()),
    realtime: { acquire: () => () => {} },
    clock: { now: () => T0 },
    lock: { isLocked: () => false },
    auth: { getState: () => ({ viewOnly: false }), subscribe: () => () => {} },
  } as unknown as Services
  await render(
    <SafeAreaInsetsContext.Provider value={INSETS}>
      <ServicesProvider value={services}>
        <ThemeProvider>
          <TradeSheet pair={PAIR} row={row} feeding={false} reduceMotion onClose={() => {}} />
        </ThemeProvider>
      </ServicesProvider>
    </SafeAreaInsetsContext.Provider>,
  )
}

type Node = ReturnType<typeof screen.getByTestId>
const flat = (n: Node | null | undefined) =>
  (StyleSheet.flatten(n?.props.style) ?? {}) as Record<string, unknown>
/** The nearest element at or above `id` that is a control. */
function buttonOf(id: string): Node {
  let n: Node | null = screen.getByTestId(id)
  while (n && !['button', 'radio'].includes(n.props.accessibilityRole)) n = n.parent
  if (!n) throw new Error(`${id} is in no control`)
  return n
}
/** The plate a price type's or a product's segment draws inside its 44 dp target. */
const plateOf = (id: string) => screen.getByTestId(id).children[0] as Node
/** Every style under a node, its own included. */
function stylesUnder(n: Node): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = []
  const walk = (x: unknown) => {
    if (typeof x !== 'object' || x === null) return
    const node = x as Node
    out.push(flat(node))
    for (const c of node.children) walk(c)
  }
  walk(n)
  return out
}

describe('the trade sheet draws each part with its helper', () => {
  test.each(SCHEMES)(
    "Live %s: the ways, the price type and the product take the shared selected look; the cells their raised plate; a live Review the Button's primary",
    async (scheme) => {
      const look = tradeSheetLook(scheme)
      await draw(scheme, PRICED)

      // the ways: SHORT chosen (the row's direction), on the raised track
      const short = screen.getByTestId('arb-dir-short')
      const on = wayInk(scheme, true)
      const off = wayInk(scheme, false)
      expect(flat(short.parent)).toMatchObject({ backgroundColor: look.raised })
      expect(flat(short)).toMatchObject({
        backgroundColor: on.plate,
        borderColor: on.edge,
        borderWidth: 2,
      })
      expect(flat(within(short).getByText('Short spread'))).toMatchObject({
        color: on.name,
        fontWeight: on.weight,
      })
      const long = screen.getByTestId('arb-dir-long')
      expect(flat(long)).toMatchObject({
        backgroundColor: off.plate,
        borderColor: off.edge,
        borderWidth: 2,
      })
      expect(flat(within(long).getByText('Long spread'))).toMatchObject({
        color: off.name,
        fontWeight: off.weight,
      })

      // the price type and the product: the shared Segmented look, chosen and not
      for (const [id, word, chosen] of [
        ['arb-limit', 'LIMIT', true],
        ['arb-market', 'MARKET', false],
        ['arb-nrml', 'NRML', true],
        ['arb-mis', 'MIS', false],
      ] as const) {
        const ink = segmentInk(scheme, chosen)
        expect(flat(screen.getByTestId(id).parent)).toMatchObject({ backgroundColor: look.raised })
        expect([id, flat(plateOf(id))]).toMatchObject([
          id,
          { backgroundColor: ink.fill, borderColor: ink.edge, borderWidth: 1 },
        ])
        expect([id, flat(within(screen.getByTestId(id)).getByText(word))]).toMatchObject([
          id,
          { color: ink.text, fontWeight: ink.weight },
        ])
      }

      // the bid and ask cells: the raised plate inside the line, the figure in the text colour
      for (const id of ['arb-near-bid', 'arb-near-ask', 'arb-far-bid', 'arb-far-ask']) {
        expect([id, flat(buttonOf(id))]).toMatchObject([
          id,
          { backgroundColor: look.raised, borderColor: look.line },
        ])
        expect([id, flat(screen.getByTestId(id)).color]).toEqual([id, quoteInk(true, look)])
      }

      // Review live: the shared Button's primary, the on-ink word on the ink
      const review = screen.getByTestId('arb-review')
      expect(review.props.accessibilityState).toEqual({ disabled: false, busy: false })
      expect(flat(review)).toMatchObject({
        backgroundColor: tokens[scheme].primary,
        minHeight: 48,
        borderRadius: 6,
      })
      expect(flat(within(review).getByText('Review spread'))).toMatchObject({
        color: tokens[scheme].primaryForeground,
        fontSize: 14,
        lineHeight: 20,
        fontWeight: '500',
      })
    },
  )

  test.each(SCHEMES)(
    "Live %s: with no prices, No bids and No offers in the warning colour on their cells, and Review held in the shared Button's disabled look, at full strength",
    async (scheme) => {
      const look = tradeSheetLook(scheme)
      await draw(scheme, undefined)
      for (const id of ['arb-near-bid', 'arb-far-bid']) {
        expect([id, flat(screen.getByTestId(id)).color]).toEqual([id, quoteInk(false, look)])
        expect([id, flat(buttonOf(id))]).toMatchObject([id, { backgroundColor: look.raised }])
      }
      const off = buttonOffLook(scheme)
      const review = screen.getByTestId('arb-review')
      expect(review.props.accessibilityState).toEqual({ disabled: true, busy: false })
      expect(flat(review)).toMatchObject({
        backgroundColor: withAlpha(tokens[scheme].primary, off.fillAlpha),
        borderColor: 'transparent',
      })
      expect(flat(within(review).getByText('Review spread')).color).toBe(off.label)
      // nothing on the sheet is faded
      const all = stylesUnder(screen.getByTestId('arb-trade-sheet-panel'))
      expect(all.length).toBeGreaterThan(60)
      for (const s of all) expect(s.opacity ?? 1).toBe(1)
    },
  )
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
