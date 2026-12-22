// How large the depth ladder draws, how wide its columns are and how far apart (reviews
// 2026-12-22): the figures aim at 13 sp times the OS font scale, the heads at 12 sp and give way
// first, down to 9 dp; the figures stop at 11 dp in the board's spacing (12 dp between the sides, a
// level inset 6 dp at each end, its columns 6 apart). Past that the spacing narrows (8, 2 and 4)
// and the figures go as small as they must, never under 9 dp; a level that still does not fit lets
// its widest column's figures take a second line, never cut. The Orders column always shows, its
// head and every level's orders, as in 0.5.1. A text's width is the widest SF or Roboto draws it
// from 9 to 13 pt, a bolder face included (test/helpers/ladderAdvances.ts).
import { DIGIT_EM, figureWidth, headWidth, linesOf } from '../../../../test/helpers/ladderAdvances'
import { type LadderFigures, type LadderFit, ladderFit, NO_FIGURES, widen } from './ladderFit'

/** The ladder on a phone `phone` dp wide: both hosts keep 16 dp gutters. */
const ladderOn = (phone: number) => phone - 32
/** A side's room for its columns: the space between the sides and a level's inset at each end. */
const innerOf = (width: number, fit: LadderFit) => (width - fit.sideGap) / 2 - 2 * fit.pad
/** The least space between two columns' texts. */
const MIN_GAP = 4
const FIGURE = 13
const HEAD = 12
/** The board's spacing and the narrowest the ladder takes: between the sides, and each end's inset. */
const BOARD = { sideGap: 12, pad: 6 }
const TIGHT = { sideGap: 8, pad: 2 }

const book = (price: string[], orders: string[], qty: string[]): LadderFigures => ({
  price,
  orders,
  qty,
})

// Books a trader meets every day (review 2026-12-22: the NIFTY-future and IDEA-like books, and an
// option's 10-lakh level, lost their Orders column on a 360 dp phone at font scale 1.0)
const COMMON: Record<string, LadderFigures> = {
  everyday: book(['1,423.90', '1,423.85'], ['7', '12'], ['1,250', '840']),
  // the finding of 2026-12-21: "12,500" read "12,"
  'the 12,500 level': book(['1,423.90', '1,423.85'], ['7', '12'], ['12,500', '1,250']),
  'an index future': book(['24,567.85', '24,567.80'], ['1,234', '56'], ['1,23,450', '75']),
  'a bank index future, 10 lakh deep': book(['51,234.50'], ['1,234'], ['10,23,450']),
  "an option's 10-lakh level": book(['123.45', '123.40'], ['1,234', '845'], ['10,00,000', '75']),
  "a penny stock's 50-lakh level": book(['7.45', '7.40'], ['1,234', '999'], ['50,00,000', '75']),
  'a five-figure order count': book(['7.45'], ['12,345'], ['50,00,000']),
  'a six-figure price': book(['1,23,456.70', '1,23,450.00'], ['12', '3'], ['1,234', '5']),
}

// Crore-deep levels, and the widest of each column together
const DEEP: Record<string, LadderFigures> = {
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
}

const BOOKS: Record<string, LadderFigures> = {
  ...COMMON,
  ...DEEP,
  // a book with only bids: the asks' figures are none
  'one side': book(['1,423.90', '1,423.85', '1,423.80'], ['7', '12', '3'], ['1,250', '840', '75']),
}

const HUGE = book(['9,99,99,99,999.95'], ['99,99,999'], ['99,99,99,99,999'])

const COLUMNS = ['price', 'orders', 'qty'] as const

/**
 * Every head whole on one line over the levels' columns, the Orders column's among them; every
 * figure whole in its column, on one line unless its column wraps (then in as many lines as it
 * takes, each holding a glyph); the sizes and spacing inside their bounds and, where the level can
 * fit at all, its columns inside it a gap apart. Returns the most lines a figure takes.
 */
function expectWhole(fit: LadderFit, width: number, scale: number, figures: LadderFigures) {
  const figure = fit.figure * scale
  const head = fit.head * scale
  let most = 1
  for (const k of COLUMNS) {
    for (const s of figures[k]) {
      const oneLine = figureWidth(s, figure) <= fit[k]
      // a column that does not say it wraps holds each figure on one line
      if (!fit.wraps[k]) expect([k, s, fit[k], oneLine]).toEqual([k, s, fit[k], true])
      most = Math.max(most, linesOf(s, figure, fit[k]))
    }
    // a wrapping column still holds a glyph a line
    if (fit.wraps[k]) expect(fit[k]).toBeGreaterThanOrEqual(DIGIT_EM * figure)
  }
  const whole = (column: string, word: string, room: number) =>
    expect([column, word, room, headWidth(word, head) <= room]).toEqual([column, word, room, true])
  whole('price head', 'Bid', fit.priceHead)
  whole('price head', 'Offer', fit.priceHead)
  whole('orders head', 'Orders', fit.ordersHead)
  whole('qty head', 'Qty', fit.qty)
  // the heads over the levels' columns: the orders head ends where the orders end
  expect(fit.priceHead + fit.ordersHead).toBe(fit.price + fit.orders)
  for (const w of [fit.price, fit.orders, fit.qty, fit.priceHead, fit.ordersHead]) {
    expect(Number.isFinite(w) && w >= 0).toBe(true)
  }
  // the spacing: the board's, or the narrowest the ladder takes
  expect([BOARD, TIGHT]).toContainEqual({ sideGap: fit.sideGap, pad: fit.pad })
  // the sizes: never past the board's, never under 9 dp, and 11 dp in the board's spacing
  expect(fit.figure).toBeLessThanOrEqual(FIGURE)
  expect(fit.head).toBeLessThanOrEqual(HEAD)
  expect(figure).toBeGreaterThanOrEqual(9)
  expect(head).toBeGreaterThanOrEqual(9)
  if (fit.pad === BOARD.pad) expect(figure).toBeGreaterThanOrEqual(Math.min(11, FIGURE * scale))
  // a head over 9 dp is never larger beside its figures than the board draws it (12 over 13)
  if (head > 9.001) expect(fit.head * FIGURE).toBeLessThanOrEqual(fit.figure * HEAD + 1e-9)
  // the level fits its side, a gap between each two columns, unless nothing could
  if (width > 0) {
    expect(fit.price + fit.orders + fit.qty + 2 * MIN_GAP).toBeLessThanOrEqual(innerOf(width, fit))
  }
  return most
}

const noWraps = (fit: LadderFit) =>
  expect(fit.wraps).toEqual({ price: false, orders: false, qty: false })

describe.each([
  [320, 1],
  [320, 1.3],
  [320, 2],
  [360, 1],
  [360, 1.3],
  [360, 2],
  [411, 1],
  [411, 1.3],
  [411, 2],
])('ladderFit on a %s dp phone at font scale %s', (phone, scale) => {
  const width = ladderOn(phone)
  test.each(Object.entries(BOOKS))(
    '%s: every figure and head whole, the Orders column too, the sizes in bounds',
    (_, b) => {
      expectWhole(ladderFit(width, scale, b), width, scale, b)
    },
  )

  test.each(Object.entries(COMMON))(
    '%s: the Orders column shows and every figure fits one line',
    (_, b) => {
      const fit = ladderFit(width, scale, b)
      noWraps(fit)
      expect(fit.ordersHead).toBeGreaterThanOrEqual(headWidth('Orders', fit.head * scale))
      for (const s of b.orders)
        expect(figureWidth(s, fit.figure * scale)).toBeLessThanOrEqual(fit.orders)
    },
  )

  // one extreme: a crore-deep level on a 320 dp phone does not fit one line even at 9 dp in the
  // narrowest spacing, so its quantity takes a second line rather than lose a digit or a column
  // (other rare wide levels do too: Ladder.fit.test.tsx's WIDE)
  test.each(Object.entries(DEEP))(
    '%s: one line from 360 dp; at 320 dp two lines at most, never cut',
    (_, b) => {
      const fit = ladderFit(width, scale, b)
      const most = expectWhole(fit, width, scale, b)
      if (phone >= 360) noWraps(fit)
      else {
        expect(fit.figure * scale).toBeLessThan(9.01)
        expect(most).toBeLessThanOrEqual(2)
      }
    },
  )

  test('huge figures: 9 dp and never smaller, the Orders column kept, each figure whole', () => {
    const fit = ladderFit(width, scale, HUGE)
    expect(fit.figure * scale).toBeGreaterThanOrEqual(9)
    expect(fit.figure * scale).toBeLessThan(9.01)
    expect(fit.orders).toBeGreaterThan(0)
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
    [0, 2],
    [-40, 1],
    [-40, 1.3],
  ])('a %s dp ladder at font scale %s: the floors, the Orders column, finite columns', (w, s) => {
    const fit = ladderFit(w, s, BOOKS.everyday as LadderFigures)
    expect(fit.figure * s).toBeGreaterThanOrEqual(9)
    expect(fit.figure * s).toBeLessThan(9.01)
    expect(fit.head * s).toBeGreaterThanOrEqual(9)
    expect(fit.head * s).toBeLessThan(9.01)
    expect(fit.ordersHead).toBeGreaterThan(0)
    expectWhole(fit, w, s, BOOKS.everyday as LadderFigures)
  })

  test("an empty book: the board's 13 and 12 sp where the heads fit, else smaller heads", () => {
    expect(ladderFit(ladderOn(360), 1, NO_FIGURES)).toMatchObject({
      figure: FIGURE,
      head: HEAD,
      ...BOARD,
    })
    const small = ladderFit(ladderOn(320), 1, NO_FIGURES)
    expect(small).toMatchObject({ figure: FIGURE, ...BOARD })
    expect(small.head).toBeLessThan(HEAD)
    for (const [phone, s] of [
      [320, 1],
      [320, 1.3],
      [320, 2],
      [411, 1.3],
    ] as const) {
      expectWhole(ladderFit(ladderOn(phone), s, NO_FIGURES), ladderOn(phone), s, NO_FIGURES)
    }
  })

  // 2026-12-22 review: the first pass counted the QTY head at 12 sp, so the figures shrank to
  // make room for a head that could itself have given way
  test('the heads give way first: figures that fit beside 9 dp heads stay at 13 sp', () => {
    const b = book(['99,999.95'], ['9,999'], ['5'])
    const fit = ladderFit(ladderOn(360), 1, b)
    expect(fit).toMatchObject({ figure: FIGURE, ...BOARD })
    expect(fit.head).toBeLessThan(HEAD)
    expect(fit.head).toBeGreaterThanOrEqual(9)
    expectWhole(fit, ladderOn(360), 1, b)
  })

  test("the board's spacing holds while the figures can keep 11 dp in it", () => {
    for (const s of [1, 1.3, 2]) {
      const fit = ladderFit(ladderOn(411), s, BOOKS['an index future'] as LadderFigures)
      expect([s, fit.sideGap, fit.pad, fit.figure * s >= 11]).toEqual([s, 12, 6, true])
    }
  })

  // 2026-12-22 review: the Orders column went whenever a level did not fit with its figures at
  // 11 dp, so an index future's book lost it on a 360 dp phone at font scale 1.0
  test('past 11 dp the spacing narrows before the figures go under 11 dp, and the Orders column stays', () => {
    for (const s of [1, 1.3, 2]) {
      const fit = ladderFit(ladderOn(360), s, BOOKS['an index future'] as LadderFigures)
      expect([s, fit.sideGap, fit.pad, fit.figure * s >= 11]).toEqual([s, 8, 2, true])
      expect(fit.orders).toBeGreaterThanOrEqual(figureWidth('1,234', fit.figure * s))
      noWraps(fit)
    }
  })

  test('only in the narrowest spacing may figures go under 11 dp, and never under 9', () => {
    for (const s of [1, 1.3, 2]) {
      const fit = ladderFit(ladderOn(320), s, BOOKS['an index future'] as LadderFigures)
      expect(fit).toMatchObject(TIGHT)
      expect(fit.figure * s).toBeLessThan(11)
      expect(fit.figure * s).toBeGreaterThanOrEqual(9)
      noWraps(fit)
    }
  })

  test('a column that must wrap is the widest; the others keep one line', () => {
    const fit = ladderFit(
      ladderOn(320),
      1,
      DEEP["a penny stock's crore-deep level"] as LadderFigures,
    )
    expect(fit.wraps).toEqual({ price: false, orders: false, qty: true })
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
