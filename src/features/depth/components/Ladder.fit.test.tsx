// Every figure and head of the depth ladder in full on a 320, 360 and 412 dp phone at the OS font
// scale 1.0 and 1.3 (review 2026-12-21: the v3 board's fixed columns, price 72, orders 48 and
// quantity 56, take 188 dp a side where a 360 dp phone gives each side 158, so a right-aligned
// "12,500" read "12,"; review 2026-12-22: the fit then drew figures as small as 6.5 dp, reckoned
// them at SF's 13 pt advances with about 1% to spare, and resized the ladder as ticks came).
// The depth page and the instrument sheet both hold the ladder in 16 dp gutters. RNTL lays nothing
// out, so a text's width is reckoned from its glyphs' advances: the widest SF or Roboto draws it
// from 9 to 13 pt, a bolder face (iOS's Bold Text) included (test/helpers/ladderAdvances.ts).
import { fireEvent, render, screen } from '@testing-library/react-native'
import type { ReactElement } from 'react'
import { Dimensions, StyleSheet } from 'react-native'
import { fmtPrice, fmtQty } from '~/ui/format'
import { figureWidth, headWidth } from '../../../../test/helpers/ladderAdvances'
import type { LadderRow } from '../model'
import { Ladder } from './Ladder'

/** The least space between two columns' texts. */
const MIN_GAP = 4
/** The least a head or a figure is drawn at, in dp: smaller stops reading. */
const HEAD_FLOOR = 9
const FIGURE_LEAST = 9
/** The least a figure is drawn at while its level shows its orders. */
const FIGURE_FLOOR = 11

const level = (price: number, orders: number | undefined, quantity: number): LadderRow => ({
  price,
  quantity,
  ...(orders === undefined ? {} : { orders }),
  share: 1,
})

const CASES: [string, LadderRow[]][] = [
  // the review's widest of each, all on one level, with a 12,500 under it
  [
    'a 99,999.95 price, 9,999 orders and a 1,25,00,000 quantity',
    [level(99999.95, 9999, 12500000), level(99999.9, 9999, 12500)],
  ],
  // the finding's level
  ['a 12,500 quantity at 1,423.90', [level(1423.9, 7, 12500), level(1423.85, 12, 1250)]],
  // a penny stock's crore-deep level
  ['a 1,25,00,000 quantity at 7.45', [level(7.45, 9999, 12500000), level(7.4, 999, 1234567)]],
  // a broker that sends no orders
  ['no orders', [level(99999.95, undefined, 12500000), level(99999.9, undefined, 12500)]],
  // an everyday book, one order on its best bid
  ['an everyday book', [level(1423.9, 1, 1250), level(1423.85, 12, 840)]],
]

const mockWindow = (width: number, fontScale: number) =>
  jest.spyOn(Dimensions, 'get').mockImplementation(() => ({
    width,
    height: 740,
    scale: 3,
    fontScale,
  }))

const ladder = (
  bids: LadderRow[],
  asks: LadderRow[] = bids,
  instrument = 'NSE:RELIANCE',
  levels = 5,
): ReactElement => (
  <Ladder
    instrument={instrument}
    levels={levels}
    bids={bids}
    asks={asks}
    disabled={false}
    onLevel={jest.fn()}
  />
)

/** The ladder laid out `width` dp wide: the phone's inside the hosts' 16 dp gutters. */
const layOut = (width: number) =>
  fireEvent(screen.getByTestId('depth-ladder'), 'layout', {
    nativeEvent: { layout: { x: 0, y: 0, width, height: 300 } },
  })

type Style = { width: number; fontSize: number; letterSpacing?: number; lineHeight?: number }
type Host = {
  type: string
  props: { style: unknown; numberOfLines?: number; children?: unknown }
  children: (Host | string)[]
}
const styleOf = (n: { props: { style: unknown } }) =>
  StyleSheet.flatten(n.props.style as never) as unknown as Style
/** The texts a level or a head cell draws, in order: price, orders (unless dropped), quantity. */
const textsOf = (n: unknown) =>
  (n as Host).children.filter((c): c is Host => typeof c !== 'string' && c.type === 'Text')

/** What a level says to a screen reader: its orders too once the Orders column is dropped. */
const labelOf = (verb: string, row: LadderRow, ordersShown: boolean) => {
  const at = `${verb} at ${fmtPrice(row.price)}`
  if (ordersShown || row.orders === undefined) return at
  return `${at}, ${fmtQty(row.orders)} ${row.orders === 1 ? 'order' : 'orders'}`
}

/**
 * Each side's levels and heads, as drawn: every figure and head whole in its column on one line,
 * the columns inside the level a gap apart, the heads over them, the sizes inside their floors.
 */
function expectWhole(ladderWidth: number, scale: number, sides: [LadderRow[], LadderRow[]]) {
  const head = screen.getByTestId('depth-head')
  const sideGap = StyleSheet.flatten(head.props.style).gap as number
  const heads = (head as unknown as Host).children
  const ordersShown = textsOf(heads[0]).some((t) => t.props.children === 'Orders')
  for (const [s, side] of (['bid', 'ask'] as const).entries()) {
    const rows = sides[s] as LadderRow[]
    let columns: number[] = []
    let figure = 0
    rows.forEach((row, i) => {
      const cell = screen.getByTestId(`depth-${side}-${i}`)
      const pad = StyleSheet.flatten(cell.props.style).paddingHorizontal as number
      const inner = (ladderWidth - sideGap) / 2 - 2 * pad
      // the Orders column, while it shows, draws a level's orders (or nothing, if the broker sends none)
      const texts = ordersShown
        ? [
            fmtPrice(row.price),
            row.orders === undefined ? '' : fmtQty(row.orders),
            fmtQty(row.quantity),
          ]
        : [fmtPrice(row.price), fmtQty(row.quantity)]
      const drawn = textsOf(cell)
      expect(drawn.map((t) => t.props.children)).toEqual(texts)
      expect(cell.props.accessibilityLabel).toBe(
        labelOf(side === 'bid' ? 'Sell' : 'Buy', row, ordersShown),
      )
      columns = texts.map((t, c) => {
        const text = drawn[c] as Host
        const st = styleOf(text)
        figure = st.fontSize * scale
        // the figure fits its column at the size it is drawn, on one line
        expect([t, st.width, figureWidth(t, figure) <= st.width]).toEqual([t, st.width, true])
        expect([t, text.props.numberOfLines]).toEqual([t, 1])
        return st.width
      })
      // and the columns fit the level, a gap apart
      expect(
        columns.reduce((a, b) => a + b, 0) + (columns.length - 1) * MIN_GAP,
      ).toBeLessThanOrEqual(inner)
      // never under 9 dp, and 11 dp while the orders show
      expect(figure).toBeGreaterThanOrEqual(ordersShown ? FIGURE_FLOOR : FIGURE_LEAST)
    })
    // the heads: each in full, at least 9 dp, tracked as the board's caption, over the same
    // columns, so the orders and quantity heads end where their figures end
    const words = ordersShown
      ? [s === 0 ? 'Bid' : 'Offer', 'Orders', 'Qty']
      : [s === 0 ? 'Bid' : 'Offer', 'Qty']
    const hs = textsOf(heads[s]).map(styleOf)
    expect(textsOf(heads[s]).map((t) => t.props.children)).toEqual(words)
    words.forEach((w, c) => {
      const st = hs[c] as Style
      expect([w, headWidth(w, st.fontSize * scale) <= st.width]).toEqual([w, true])
      expect(st.fontSize * scale).toBeGreaterThanOrEqual(HEAD_FLOOR)
      expect(st.letterSpacing).toBeCloseTo(0.06 * st.fontSize, 5)
      expect([w, (textsOf(heads[s])[c] as Host).props.numberOfLines]).toEqual([w, 1])
    })
    if (rows.length > 0) {
      expect(hs.reduce((a, st) => a + st.width, 0)).toBe(columns.reduce((a, b) => a + b, 0))
      expect(hs[hs.length - 1]?.width).toBe(columns[columns.length - 1])
    }
  }
}

describe.each([
  [320, 1],
  [320, 1.3],
  [360, 1],
  [360, 1.3],
  [412, 1],
  [412, 1.3],
])('the depth ladder at %s dp and font scale %s', (phone, scale) => {
  const LADDER = phone - 32
  beforeEach(() => mockWindow(phone, scale))
  afterEach(() => jest.restoreAllMocks())

  test.each(CASES)('%s: every figure and head is in full in its column', async (_, rows) => {
    await render(ladder(rows))
    await layOut(LADDER)
    expectWhole(LADDER, scale, [rows, rows])
  })

  test('one side of the book: the bids alone set the columns', async () => {
    const rows = [level(24567.85, 1234, 123450), level(24567.8, 56, 75)]
    await render(ladder(rows, []))
    await layOut(LADDER)
    expectWhole(LADDER, scale, [rows, []])
    expect(screen.queryByTestId('depth-ask-0')).toBeNull()
  })

  // 2026-12-22 review: these figures were drawn at 9.4 dp (360 dp, 1.3) and 6.5 to 9.25 at 320
  test('the widest of each drops the Orders column, its head and figures, and keeps the orders in each label', async () => {
    const rows = (CASES[0] as [string, LadderRow[]])[1]
    await render(ladder(rows))
    await layOut(LADDER)
    expect(screen.getByTestId('depth-head')).not.toHaveTextContent(/Orders/)
    expect(screen.getByTestId('depth-bid-0').props.accessibilityLabel).toBe(
      'Sell at 99,999.95, 9,999 orders',
    )
    expect(screen.getByTestId('depth-ask-1').props.accessibilityLabel).toBe(
      'Buy at 99,999.90, 9,999 orders',
    )
    const figure = styleOf(textsOf(screen.getByTestId('depth-bid-0'))[0] as Host).fontSize * scale
    expect(figure).toBeGreaterThanOrEqual(phone === 320 ? FIGURE_LEAST : FIGURE_FLOOR)
  })
})

test("an everyday book keeps the board's 13 sp figures at 360 and 412 dp and font 1.0; its heads give way first", async () => {
  const rows = [level(1423.9, 7, 1250), level(1423.85, 12, 840)]
  for (const phone of [360, 412]) {
    mockWindow(phone, 1)
    const view = await render(ladder(rows))
    await layOut(phone - 32)
    for (const side of ['bid', 'ask']) {
      for (const t of textsOf(screen.getByTestId(`depth-${side}-0`))) {
        expect(styleOf(t)).toMatchObject({ fontSize: 13, lineHeight: 20 })
      }
    }
    for (const cell of (screen.getByTestId('depth-head') as unknown as Host).children) {
      for (const t of textsOf(cell)) {
        const st = styleOf(t)
        if (phone === 412) {
          // the board's 12 sp heads where they fit
          expect(st).toMatchObject({ fontSize: 12, lineHeight: 16, letterSpacing: 0.72 })
        } else {
          // at 360 dp "OFFER" and "ORDERS" need more room than the figures under them, so the
          // heads give way and the figures keep 13 sp
          expect(st.fontSize).toBeLessThan(12)
          expect(st.fontSize).toBeGreaterThanOrEqual(HEAD_FLOOR)
          expect(st.lineHeight).toBe(16)
          expect(st.letterSpacing).toBeCloseTo(0.06 * st.fontSize, 5)
        }
      }
    }
    await view.unmount()
    jest.restoreAllMocks()
  }
})

// 2026-12-22 review: the ladder resized whenever the widest figure gained or lost a digit, so its
// columns jumped as ticks came. The fit now holds the widest figures seen for the instrument at its
// level count: a tick may widen a column but never narrows one.
describe('the ladder holds still as the book moves', () => {
  const PHONE = 360
  const SCALE = 1.3
  const BIG = (CASES[0] as [string, LadderRow[]])[1]
  const SMALL = [level(1423.9, 7, 1250), level(1423.85, 12, 840)]
  beforeEach(() => mockWindow(PHONE, SCALE))
  afterEach(() => jest.restoreAllMocks())

  /** Each head's and the first bid's texts: what they say, their size and their width. */
  const drawn = () =>
    [
      ...(screen.getByTestId('depth-head') as unknown as Host).children.flatMap(textsOf),
      ...textsOf(screen.getByTestId('depth-bid-0')),
    ].map((t) => {
      const st = styleOf(t)
      return { fontSize: st.fontSize, width: st.width }
    })

  /** What a book draws on its own, on a fresh ladder. */
  const fresh = async (rows: LadderRow[]) => {
    const view = await render(ladder(rows))
    await layOut(PHONE - 32)
    const out = drawn()
    await view.unmount()
    return out
  }

  test('a smaller tick after a big one leaves every size and column as it was', async () => {
    const small = await fresh(SMALL)
    const view = await render(ladder(BIG))
    await layOut(PHONE - 32)
    const big = drawn()
    expect(big).not.toEqual(small)
    await view.rerender(ladder(SMALL))
    expect(drawn()).toEqual(big)
    await view.rerender(ladder([level(1423.9, 7, 1260), level(1423.85, 12, 845)]))
    expect(drawn()).toEqual(big)
    await view.rerender(ladder(BIG))
    expect(drawn()).toEqual(big)
    // and the smaller book's own texts, whole in the big book's columns
    await view.rerender(ladder(SMALL))
    expectWhole(PHONE - 32, SCALE, [SMALL, SMALL])
  })

  test('another instrument starts afresh', async () => {
    const small = await fresh(SMALL)
    const view = await render(ladder(BIG))
    await layOut(PHONE - 32)
    await view.rerender(ladder(SMALL, SMALL, 'NSE:INFY'))
    expect(drawn()).toEqual(small)
  })

  test('another level count starts afresh', async () => {
    const small = await fresh(SMALL)
    const view = await render(ladder(BIG))
    await layOut(PHONE - 32)
    await view.rerender(ladder(SMALL, SMALL, 'NSE:RELIANCE', 20))
    expect(drawn()).toEqual(small)
  })
})
