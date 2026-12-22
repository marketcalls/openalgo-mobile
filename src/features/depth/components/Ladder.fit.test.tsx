// Every figure and head of the depth ladder in full on a 360 dp phone at the OS font scale 1.0 and
// 1.3 (review 2026-12-21: the v3 board's fixed columns, price 72, orders 48 and quantity 56, take
// 188 dp a side where a 360 dp phone gives each side 158, so a right-aligned "12,500" read "12,").
// The depth page and the instrument sheet both hold the ladder in 16 dp gutters: 328 dp wide.
// RNTL lays nothing out, so a text's width is reckoned from its glyphs' advances, measured
// 2026-12-21 (CoreText on macOS for SF, and Roboto from its TTF) at the wider of SF and Roboto:
// - a figure, in the system face's tabular digits at 400: a digit 0.624 em (SF Text at 13 sp;
//   Roboto 0.561), a comma or a point 0.291 em (SF; Roboto 0.196 and 0.263);
// - a head, 12 sp caps at 500 tracked 0.06 em: SF's whole word in ems (Roboto's is narrower).
import { fireEvent, render, screen } from '@testing-library/react-native'
import { Dimensions, StyleSheet } from 'react-native'
import { fmtPrice, fmtQty } from '~/ui/format'
import type { LadderRow } from '../model'
import { Ladder } from './Ladder'

const DIGIT_EM = 0.624
const MARK_EM = 0.291
const HEAD_EMS: Record<string, number> = {
  Bid: 1.871,
  Offer: 3.514,
  Orders: 4.464,
  Qty: 2.248,
}

/** A figure's width in dp at `size` sp and the OS font scale. */
const figureWidth = (s: string, size: number, scale: number) =>
  [...s].reduce((n, ch) => n + (/[0-9]/.test(ch) ? DIGIT_EM : MARK_EM), 0) * size * scale

const WIDTH = 360
/** The ladder in the hosts' 16 dp gutters. */
const LADDER = WIDTH - 32
/** The least space between two columns' texts. */
const MIN_GAP = 4
/** The least a head is drawn at, in dp: smaller caps stop reading. */
const HEAD_FLOOR = 9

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
]

const layOut = () =>
  fireEvent(screen.getByTestId('depth-ladder'), 'layout', {
    nativeEvent: { layout: { x: 0, y: 0, width: LADDER, height: 300 } },
  })

type Style = { width: number; fontSize: number; letterSpacing?: number }
type Host = {
  type: string
  props: { style: unknown }
  children: (Host | string)[]
}
const styleOf = (n: { props: { style: unknown } }) =>
  StyleSheet.flatten(n.props.style as never) as unknown as Style
/** The texts a level or a head cell draws, in order: price, orders, quantity. */
const textsOf = (n: unknown) =>
  (n as Host).children.filter((c): c is Host => typeof c !== 'string' && c.type === 'Text')

describe.each([1, 1.3])('the depth ladder at 360 dp and font scale %s', (scale) => {
  beforeEach(() => {
    jest.spyOn(Dimensions, 'get').mockImplementation(() => ({
      width: WIDTH,
      height: 740,
      scale: 3,
      fontScale: scale,
    }))
  })
  afterEach(() => jest.restoreAllMocks())

  test.each(CASES)('%s: every figure and head is in full in its column', async (_, rows) => {
    await render(<Ladder bids={rows} asks={rows} disabled={false} onLevel={jest.fn()} />)
    await layOut()
    const head = screen.getByTestId('depth-head')
    const sideGap = StyleSheet.flatten(head.props.style).gap as number
    const heads = (head as unknown as Host).children
    for (const [s, side] of (['bid', 'ask'] as const).entries()) {
      let columns: number[] = []
      rows.forEach((row, i) => {
        const cell = screen.getByTestId(`depth-${side}-${i}`)
        const pad = StyleSheet.flatten(cell.props.style).paddingHorizontal as number
        const inner = (LADDER - sideGap) / 2 - 2 * pad
        const texts = [
          fmtPrice(row.price),
          row.orders === undefined ? '' : fmtQty(row.orders),
          fmtQty(row.quantity),
        ]
        const drawn = textsOf(cell)
        expect(drawn.map((t) => (t.props as { children?: unknown }).children)).toEqual(texts)
        columns = texts.map((t, c) => {
          const st = styleOf(drawn[c] as Host)
          // the figure fits its column at the size it is drawn
          expect([t, st.width, figureWidth(t, st.fontSize, scale) <= st.width]).toEqual([
            t,
            st.width,
            true,
          ])
          return st.width
        })
        // and the columns fit the level, a gap apart
        expect(columns.reduce((a, b) => a + b, 0) + 2 * MIN_GAP).toBeLessThanOrEqual(inner)
      })
      // the heads: each in full, at least 9 dp, tracked as the board's caption, over the same
      // columns, so the orders and quantity heads end where their figures end
      const words = [s === 0 ? 'Bid' : 'Offer', 'Orders', 'Qty']
      const hs = textsOf(heads[s]).map(styleOf)
      expect(textsOf(heads[s]).map((t) => (t.props as { children?: unknown }).children)).toEqual(
        words,
      )
      words.forEach((w, c) => {
        const st = hs[c] as Style
        expect([w, (HEAD_EMS[w] as number) * st.fontSize * scale <= st.width]).toEqual([w, true])
        expect(st.fontSize * scale).toBeGreaterThanOrEqual(HEAD_FLOOR)
        expect(st.letterSpacing).toBeCloseTo(0.06 * st.fontSize, 5)
      })
      expect(hs.reduce((a, st) => a + st.width, 0)).toBe(columns.reduce((a, b) => a + b, 0))
      expect(hs[2]?.width).toBe(columns[2])
    }
  })
})

test("at 360 dp and font 1.0 an everyday book keeps the board's 13 sp figures and 12 sp heads", async () => {
  jest.spyOn(Dimensions, 'get').mockImplementation(() => ({
    width: WIDTH,
    height: 740,
    scale: 3,
    fontScale: 1,
  }))
  const rows = [level(1423.9, 7, 1250), level(1423.85, 12, 840)]
  await render(<Ladder bids={rows} asks={rows} disabled={false} onLevel={jest.fn()} />)
  await layOut()
  for (const side of ['bid', 'ask']) {
    for (const t of textsOf(screen.getByTestId(`depth-${side}-0`))) {
      expect(styleOf(t)).toMatchObject({ fontSize: 13, lineHeight: 20 })
    }
  }
  for (const cell of (screen.getByTestId('depth-head') as unknown as Host).children) {
    for (const t of textsOf(cell)) {
      expect(styleOf(t)).toMatchObject({
        fontSize: 12,
        lineHeight: 16,
        letterSpacing: 0.72,
      })
    }
  }
  jest.restoreAllMocks()
})
