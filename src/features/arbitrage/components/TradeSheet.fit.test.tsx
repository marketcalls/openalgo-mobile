// Each leg of the trade sheet keeps its head ("SELL", "Near · 30 Dec") on one line and its
// contract whole, expiry included, on a 360 dp phone at the OS font scale 1.0 and 1.3 (review
// 2026-12-22: at 1.3 the mono bid and ask beside them squeezed the leg's left column to about
// 103 dp, cutting the contract's expiry and breaking "Near · 30 Dec" over three lines). Where the
// head or the contract would not fit beside the bid and ask, the bid and ask go under the head.
// RNTL lays nothing out, so a text's width is reckoned from its glyphs' advances, measured with
// CoreText 2026-12-22 at the size drawn: each leg's name in SF Pro at 500 (Roboto, the Android
// face, is narrower), and every glyph of the mono face 0.602 em (Menlo, "×" and "·" too;
// Android's monospace, Droid Sans Mono, is 0.600).
import { render, screen } from '@testing-library/react-native'
import { Dimensions, StyleSheet } from 'react-native'
import { type EdgeInsets, SafeAreaInsetsContext } from 'react-native-safe-area-context'
import { usePrefs } from '~/core/config/prefs'
import { createTickStore } from '~/core/realtime/tickStore'
import { type Services, ServicesProvider } from '~/core/services/services'
import type { SpreadRow } from '~/market/arbitrage/spread'
import type { ArbLeg, ArbPair } from '~/market/arbitrage/universe'
import { ThemeProvider } from '~/ui/theme'
import { TradeSheet } from './TradeSheet'

jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn(), push: jest.fn() }) }))

const WIDTH = 360
const MONO_EM = 0.602
/** Each leg's name in SF Pro medium, em by the size drawn (dp). */
const NAME_EMS: Record<string, Record<number, number>> = {
  'Near · 30 Dec': { 14: 6.4706, 18.2: 6.2589 },
  'Far · 27 Jan': { 14: 5.4457, 18.2: 5.2503 },
  'Near · 29 Dec': { 14: 6.452, 18.2: 6.2403 },
  'Far · 26 Jan': { 14: 5.5174, 18.2: 5.322 },
}

const leg = (symbol: string, expiry: string): ArbLeg => ({
  symbol,
  exchange: 'NFO',
  expiry,
  lotsize: 75,
  tick_size: 0.1,
})
const pair = (underlying: string, near: ArbLeg, far: ArbLeg): ArbPair => ({
  id: `NFO:${underlying}:near-next`,
  underlying,
  exchange: 'NFO',
  type: 'near-next',
  near,
  far,
})

/** A leg's book: its best bid and ask with their sizes. */
type Book = { bid: number; bidQty: number; ask: number; askQty: number }
type Case = { name: string; pair: ArbPair; near: Book; far: Book }

const CASES: Case[] = [
  {
    name: 'NIFTY, sizes to four digits ("Ask 26,012.80 × 1,500")',
    pair: pair('NIFTY', leg('NIFTY30DEC26FUT', '30-DEC-26'), leg('NIFTY27JAN27FUT', '27-JAN-27')),
    near: { bid: 26010, bidQty: 1500, ask: 26012.8, askQty: 1500 },
    far: { bid: 26180.1, bidQty: 975, ask: 26180.9, askQty: 2250 },
  },
  {
    name: 'NIFTYNXT50, the longest NFO contract, and a five-digit size',
    pair: pair(
      'NIFTYNXT50',
      leg('NIFTYNXT5029DEC26FUT', '29-DEC-26'),
      leg('NIFTYNXT5026JAN27FUT', '26-JAN-27'),
    ),
    near: { bid: 68410.5, bidQty: 12345, ask: 68412.25, askQty: 600 },
    far: { bid: 68890.1, bidQty: 450, ask: 68895.4, askQty: 25 },
  },
]

const INSETS: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 }
// Mon 14 Dec 2026, 10:00 IST
const T0 = Date.UTC(2026, 11, 14, 4, 30)

// the tick store forgets a quote a minute after its last reader goes: no real timer outlives a test
beforeEach(() => jest.useFakeTimers({ now: T0 }))
afterEach(() => jest.useRealTimers())

async function draw(c: Case) {
  usePrefs.setState({ theme: 'dark' })
  const store = createTickStore((flush) => flush())
  for (const [l, b] of [
    [c.pair.near, c.near],
    [c.pair.far, c.far],
  ] as const) {
    store.put(
      `${l.exchange}:${l.symbol}`,
      {
        ltp: b.bid,
        depth: {
          buy: [{ price: b.bid, quantity: b.bidQty }],
          sell: [{ price: b.ask, quantity: b.askQty }],
          levels: 1,
        },
      },
      'ws',
    )
  }
  const row: SpreadRow = {
    pair: c.pair,
    near: { bid: c.near.bid, ask: c.near.ask },
    far: { bid: c.far.bid, ask: c.far.ask },
    direction: 'SHORT_SPREAD',
    fresh: true,
    liquid: true,
    hasData: true,
  }
  const services = {
    store,
    realtime: { acquire: () => () => {} },
    clock: { now: () => T0 },
    lock: { isLocked: () => false },
    auth: { getState: () => ({ viewOnly: false }), subscribe: () => () => {} },
  } as unknown as Services
  await render(
    <SafeAreaInsetsContext.Provider value={INSETS}>
      <ServicesProvider value={services}>
        <ThemeProvider>
          <TradeSheet pair={c.pair} row={row} feeding={false} reduceMotion onClose={() => {}} />
        </ThemeProvider>
      </ServicesProvider>
    </SafeAreaInsetsContext.Provider>,
  )
}

type Style = {
  flexDirection?: string
  gap?: number
  padding?: number
  paddingRight?: number
  paddingHorizontal?: number
  borderWidth?: number
  fontSize?: number
  fontFamily?: string
}
type Node = { type: string; props: Record<string, unknown>; children: (Node | string)[] }
const styleOf = (n: Node) => (StyleSheet.flatten(n.props.style as never) ?? {}) as Style
const kids = (n: Node) => n.children.filter((c): c is Node => typeof c !== 'string')
const textOf = (n: Node | string): string =>
  typeof n === 'string' ? n : n.children.map(textOf).join('')
/** The one host text under a node. */
const wordOf = (n: Node): Node => {
  if (n.type === 'Text') return n
  const [only] = kids(n).map(wordOf)
  if (!only) throw new Error('no text')
  return only
}
/** A text's size drawn at `scale`, in dp: its own multiplier bounds the OS font scale. */
const drawn = (t: Node, scale: number) =>
  (styleOf(t).fontSize ?? 0) *
  Math.min(scale, (t.props.maxFontSizeMultiplier as number | undefined) ?? scale)
/** A mono text's width at `scale`, in dp. */
const mono = (t: Node, scale: number) => {
  expect(styleOf(t).fontFamily).toBeTruthy()
  return textOf(t).length * MONO_EM * drawn(t, scale)
}
/** A leg's name's width at `scale`, in dp, from its measured em. */
const nameWidth = (t: Node, scale: number) => {
  const size = drawn(t, scale)
  const em = NAME_EMS[textOf(t)]?.[Math.round(size * 10) / 10]
  if (em === undefined) throw new Error(`no measure for "${textOf(t)}" at ${size}`)
  return em * size
}

describe.each([1, 1.3])('the trade sheet’s legs at 360 dp and font scale %s', (scale) => {
  beforeEach(() => {
    jest.spyOn(Dimensions, 'get').mockImplementation(() => ({
      width: WIDTH,
      height: 740,
      scale: 3,
      fontScale: scale,
    }))
  })
  afterEach(() => jest.restoreAllMocks())

  test.each(CASES.map((c) => [c.name, c] as const))(
    '%s: each leg’s head stays on one line and its contract whole',
    async (_, c) => {
      await draw(c)
      const layouts: string[] = []
      for (const which of ['near', 'far'] as const) {
        const legNode = screen.getByTestId(`arb-${which}-leg`) as unknown as Node
        const form = screen.getByTestId(`arb-${which}-leg`).parent as unknown as Node
        const width = WIDTH - 2 * (styleOf(form).padding ?? 0)
        const [top] = kids(legNode)
        if (!top) throw new Error('no leg top')
        const [left, right] = kids(top)
        if (!left || !right) throw new Error('no leg columns')
        const beside = styleOf(top).flexDirection === 'row'
        layouts.push(beside ? 'beside' : 'under')

        // the room the head and the contract have: the leg's width, less the bid and ask column
        // and the gap before it when they sit beside them
        let room = width
        if (beside) {
          let column = 0
          for (const part of kids(right)) {
            const box = styleOf(part)
            const text = wordOf(part)
            const sides =
              part === text
                ? (box.paddingRight ?? 0)
                : 2 * (box.paddingHorizontal ?? 0) + 2 * (box.borderWidth ?? 0)
            column = Math.max(column, sides + mono(text, scale))
          }
          room -= (styleOf(top).gap ?? 0) + column
        }

        // the head: the side's tag, the gap, the leg's name, on one line
        const [head, symbol] = kids(left)
        if (!head || !symbol) throw new Error('no head or contract')
        const [tag, name] = kids(head)
        if (!tag || !name) throw new Error('no tag or name')
        const t = styleOf(tag)
        const tagWidth =
          2 * (t.paddingHorizontal ?? 0) + 2 * (t.borderWidth ?? 0) + mono(wordOf(tag), scale)
        const headWidth = tagWidth + (styleOf(head).gap ?? 0) + nameWidth(name, scale)
        expect([which, textOf(name), headWidth <= room]).toEqual([which, textOf(name), true])

        // the contract, whole: its expiry is never cut
        const leg = c.pair[which]
        expect(textOf(symbol)).toBe(leg.symbol)
        expect([which, leg.symbol, mono(symbol, scale) <= room]).toEqual([which, leg.symbol, true])

        // the bid and the ask stay two 44 dp cells, each its own control
        const cells = kids(right).filter((p) => p.props.accessibilityRole === 'button')
        expect(cells).toHaveLength(2)
        for (const cell of cells) {
          expect(StyleSheet.flatten(cell.props.style as never)).toMatchObject({ minHeight: 44 })
        }
      }
      // the two legs are laid out alike
      expect(new Set(layouts).size).toBe(1)
    },
  )
})

test('at 360 dp the bid and ask sit beside the head where it all fits (font 1.0, four-digit sizes), and go under it where it does not (font 1.3)', async () => {
  const spy = jest.spyOn(Dimensions, 'get')
  const top = () =>
    styleOf(kids(screen.getByTestId('arb-near-leg') as unknown as Node)[0] as Node).flexDirection
  const [nifty] = CASES
  if (!nifty) throw new Error('no case')
  spy.mockImplementation(() => ({ width: WIDTH, height: 740, scale: 3, fontScale: 1 }))
  await draw(nifty)
  expect(top()).toBe('row')
  await screen.unmount()
  spy.mockImplementation(() => ({ width: WIDTH, height: 740, scale: 3, fontScale: 1.3 }))
  await draw(nifty)
  expect(top()).toBe('column')
  spy.mockRestore()
})
