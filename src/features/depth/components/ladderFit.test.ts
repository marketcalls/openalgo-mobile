// How large the depth ladder draws and how wide its columns are (review 2026-12-22): the figures
// aim at 13 sp times the OS font scale, the heads at 12 sp and give way first, down to 9 dp; the
// figures stop at 11 dp, and past that the Orders column goes; only then may the figures go under
// 11 dp, never under 9. A text's width is the widest SF or Roboto draws it from 9 to 13 pt, a
// bolder face included (test/helpers/ladderAdvances.ts).
import { figureWidth, headWidth } from '../../../../test/helpers/ladderAdvances'
import { type LadderFigures, type LadderFit, ladderFit, NO_FIGURES, widen } from './ladderFit'

/** The ladder on a phone `phone` dp wide: both hosts keep 16 dp gutters. */
const ladderOn = (phone: number) => phone - 32
/** A side's room for its columns: 12 dp between the sides and a 6 dp inset at each end of a level. */
const innerOf = (width: number) => (width - 12) / 2 - 12
/** The least space between two columns' texts. */
const MIN_GAP = 4
const FIGURE = 13
const HEAD = 12

const book = (price: string[], orders: string[], qty: string[]): LadderFigures => ({
  price,
  orders,
  qty,
})

const BOOKS: Record<string, LadderFigures> = {
  everyday: book(['1,423.90', '1,423.85'], ['7', '12'], ['1,250', '840']),
  // the finding of 2026-12-21: "12,500" read "12,"
  'the 12,500 level': book(['1,423.90', '1,423.85'], ['7', '12'], ['12,500', '1,250']),
  'an index future': book(['24,567.85', '24,567.80'], ['1,234', '56'], ['1,23,450', '75']),
  'the widest of each': book(
    ['99,999.95', '99,999.90'],
    ['9,999', '9,999'],
    ['1,25,00,000', '12,500'],
  ),
  "a penny stock's crore-deep level": book(
    ['7.45', '7.40'],
    ['9,999', '999'],
    ['1,25,00,000', '12,34,567'],
  ),
  'a broker that sends no orders': book(['99,999.95', '99,999.90'], [], ['1,25,00,000', '12,500']),
  // a book with only bids: the asks' figures are none
  'one side': book(['1,423.90', '1,423.85', '1,423.80'], ['7', '12', '3'], ['1,250', '840', '75']),
}

const HUGE = book(['9,99,99,99,999.95'], ['99,99,999'], ['99,99,99,99,999'])

/** The fit's columns, in order: price, orders (unless dropped) and quantity. */
const columnsOf = (fit: LadderFit) =>
  fit.showOrders ? [fit.price, fit.orders, fit.qty] : [fit.price, fit.qty]

/**
 * Every figure and head whole in its column at the size it is drawn, the heads over the levels'
 * columns, the sizes inside their bounds and, where the level can fit at all, its columns inside it
 * a gap apart.
 */
function expectWhole(fit: LadderFit, width: number, scale: number, figures: LadderFigures) {
  const figure = fit.figure * scale
  const head = fit.head * scale
  const whole = (column: string, texts: string[], room: number, w: (s: string) => number) => {
    for (const s of texts) expect([column, s, room, w(s) <= room]).toEqual([column, s, room, true])
  }
  whole('price', figures.price, fit.price, (s) => figureWidth(s, figure))
  if (fit.showOrders) whole('orders', figures.orders, fit.orders, (s) => figureWidth(s, figure))
  whole('qty', figures.qty, fit.qty, (s) => figureWidth(s, figure))
  whole('price head', ['Bid', 'Offer'], fit.priceHead, (w) => headWidth(w, head))
  if (fit.showOrders) whole('orders head', ['Orders'], fit.ordersHead, (w) => headWidth(w, head))
  whole('qty head', ['Qty'], fit.qty, (w) => headWidth(w, head))
  // the heads over the levels' columns: the orders head ends where the orders end
  expect(fit.priceHead + fit.ordersHead).toBe(fit.price + fit.orders)
  if (!fit.showOrders) expect([fit.orders, fit.ordersHead]).toEqual([0, 0])
  for (const w of [fit.price, fit.orders, fit.qty, fit.priceHead, fit.ordersHead]) {
    expect(Number.isFinite(w) && w >= 0).toBe(true)
  }
  // the sizes: never past the board's, never under 9 dp, and 11 dp while the orders show
  expect(fit.figure).toBeLessThanOrEqual(FIGURE)
  expect(fit.head).toBeLessThanOrEqual(HEAD)
  expect(figure).toBeGreaterThanOrEqual(9)
  expect(head).toBeGreaterThanOrEqual(9)
  if (fit.showOrders) expect(figure).toBeGreaterThanOrEqual(Math.min(11, FIGURE * scale))
  // a head over 9 dp is never larger beside its figures than the board draws it (12 over 13)
  if (head > 9.001) expect(fit.head * FIGURE).toBeLessThanOrEqual(fit.figure * HEAD + 1e-9)
  // the level fits its side, a gap between each two columns, unless nothing could
  const columns = columnsOf(fit)
  if (figure > 9.001 || head > 9.001) {
    expect(columns.reduce((a, b) => a + b, 0) + (columns.length - 1) * MIN_GAP).toBeLessThanOrEqual(
      innerOf(width),
    )
  }
}

describe.each([
  [320, 1],
  [320, 1.3],
  [360, 1],
  [360, 1.3],
  [412, 1],
  [412, 1.3],
])('ladderFit on a %s dp phone at font scale %s', (phone, scale) => {
  const width = ladderOn(phone)
  test.each(Object.entries(BOOKS))(
    '%s: every figure and head whole, the sizes in bounds',
    (_, b) => {
      expectWhole(ladderFit(width, scale, b), width, scale, b)
    },
  )

  test('an everyday book keeps its Orders column', () => {
    expect(ladderFit(width, scale, BOOKS.everyday as LadderFigures).showOrders).toBe(true)
  })

  // 2026-12-22 review: these figures shrank to 9.4 dp at 360 dp and 1.3, and 6.5 at 320 dp
  test('the widest of each drops its Orders column rather than draw its figures small', () => {
    const fit = ladderFit(width, scale, BOOKS['the widest of each'] as LadderFigures)
    expect(fit.showOrders).toBe(false)
    expect(fit.figure * scale).toBeGreaterThanOrEqual(phone === 320 ? 9.75 : 11)
  })

  test('huge figures: 9 dp and never smaller, no Orders column, each figure still whole', () => {
    const fit = ladderFit(width, scale, HUGE)
    expect(fit.showOrders).toBe(false)
    expect(fit.figure * scale).toBeGreaterThanOrEqual(9)
    expect(fit.figure * scale).toBeLessThan(9.01)
    expectWhole(fit, width, scale, HUGE)
  })

  test('the figures at 13 sp times the font scale where the book allows', () => {
    const fit = ladderFit(width, scale, book(['7.45'], ['1'], ['5']))
    expect(fit.figure).toBe(FIGURE)
  })
})

describe('ladderFit at the edges', () => {
  test.each([
    [0, 1],
    [0, 1.3],
    [-40, 1],
    [-40, 1.3],
  ])('a %s dp ladder at font scale %s: the floors, no Orders column, finite columns', (w, s) => {
    const fit = ladderFit(w, s, BOOKS.everyday as LadderFigures)
    expect(fit.showOrders).toBe(false)
    expect(fit.figure * s).toBeGreaterThanOrEqual(9)
    expect(fit.figure * s).toBeLessThan(9.01)
    expect(fit.head * s).toBeGreaterThanOrEqual(9)
    expect(fit.head * s).toBeLessThan(9.01)
    expectWhole(fit, w, s, BOOKS.everyday as LadderFigures)
  })

  test("an empty book: the board's 13 and 12 sp where the heads fit, else smaller heads", () => {
    expect(ladderFit(ladderOn(360), 1, NO_FIGURES)).toMatchObject({
      figure: FIGURE,
      head: HEAD,
      showOrders: true,
    })
    const small = ladderFit(ladderOn(320), 1, NO_FIGURES)
    expect(small).toMatchObject({ figure: FIGURE, showOrders: true })
    expect(small.head).toBeLessThan(HEAD)
    for (const [phone, s] of [
      [320, 1],
      [320, 1.3],
      [412, 1.3],
    ] as const) {
      expectWhole(ladderFit(ladderOn(phone), s, NO_FIGURES), ladderOn(phone), s, NO_FIGURES)
    }
  })

  // 2026-12-22 review: the first pass counted the QTY head at 12 sp, so the figures shrank to
  // make room for a head that could itself have given way
  test('the heads give way first: figures that fit beside 9 dp heads stay at 13 sp', () => {
    const b = book(['99,999.95'], ['9,999'], ['5'])
    const fit = ladderFit(ladderOn(360), 1, b)
    expect(fit.figure).toBe(FIGURE)
    expect(fit.showOrders).toBe(true)
    expect(fit.head).toBeLessThan(HEAD)
    expect(fit.head).toBeGreaterThanOrEqual(9)
    expectWhole(fit, ladderOn(360), 1, b)
  })

  test('the 11 dp floor: figures that would need less beside the orders keep 11 dp without them', () => {
    for (const s of [1, 1.3]) {
      const fit = ladderFit(ladderOn(360), s, BOOKS['the widest of each'] as LadderFigures)
      expect([s, fit.showOrders, fit.figure * s >= 11]).toEqual([s, false, true])
    }
  })

  test('only once the Orders column is gone may figures go under 11 dp, and never under 9', () => {
    for (const s of [1, 1.3]) {
      const fit = ladderFit(ladderOn(320), s, BOOKS['the widest of each'] as LadderFigures)
      expect(fit.showOrders).toBe(false)
      expect(fit.figure * s).toBeLessThan(11)
      expect(fit.figure * s).toBeGreaterThanOrEqual(9)
    }
  })

  test('at font scale 1.3 a deep book draws larger than at 1.0 where the phone has room', () => {
    const b = BOOKS['an index future'] as LadderFigures
    const at = (s: number) => ladderFit(ladderOn(412), s, b).figure * s
    expect(at(1.3)).toBeGreaterThanOrEqual(at(1))
    const wide = ladderFit(ladderOn(600), 1.3, b)
    expect(wide.figure).toBe(FIGURE)
  })
})

describe('widen: the widest figures seen', () => {
  const seen = book(['24,567.85'], ['1,234'], ['1,23,450'])

  test('a narrower tick leaves them as they were: the same object', () => {
    expect(widen(seen, book(['24,567.80', '7.45'], ['5'], ['75']))).toBe(seen)
    expect(widen(seen, NO_FIGURES)).toBe(seen)
  })

  test('a wider figure widens its own column only', () => {
    const next = widen(seen, book(['24,567.80'], ['12,345'], ['75']))
    expect(next).not.toBe(seen)
    expect(next).toEqual(book(['24,567.85'], ['12,345'], ['1,23,450']))
  })

  test('from none, the widest of each column', () => {
    expect(widen(NO_FIGURES, BOOKS['the 12,500 level'] as LadderFigures)).toEqual(
      book(['1,423.90'], ['12'], ['12,500']),
    )
  })
})
