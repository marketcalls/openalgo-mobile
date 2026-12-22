// How large the depth ladder draws its figures and heads, and how wide its columns are, so every
// figure and head shows in full on the phone at the OS font scale (reviews 2026-12-21 and -22).
// - The figures aim at the board's 13 sp and the heads at its 12 sp, times the OS font scale.
// - The heads give way first, down to 9 dp; past that the figures shrink, down to 11 dp.
// - If a level does not fit with its heads at 9 dp and its figures at 11 dp, the Orders column
//   goes (its head and both sides' orders: each level's label says them instead), and the ladder
//   is fitted again; only then may the figures go under 11 dp, and never under 9.
// - A head is never larger beside its figures than the board draws it (12 over 13).
// Both sides share one fit, so the columns line up across the ladder; the Ladder fits the widest
// figures it has seen for the instrument at its level count (widen), so a tick never resizes it.

/** The board's sizes (sp): the figures 13, the heads 12, tracked 0.06 em. */
export const FIGURE_SIZE = 13
export const HEAD_SIZE = 12
export const HEAD_TRACKING = 0.06
/** The least a head is drawn at (dp), whatever the font scale. */
const HEAD_FLOOR = 9
/** The least a figure is drawn at (dp) while its level shows its orders, and the least at all. */
const FIGURE_FLOOR = 11
const FIGURE_LEAST = 9
/**
 * The space between the two sides (the board's 12), a level's inset at each end, and the least
 * space between two of its columns: Ladder.tsx draws with these.
 */
export const SIDE_GAP = 12
export const CELL_PAD = 6
const COLUMN_GAP = 6
/** The sizes tried, in dp: the board's, then each quarter dp under it. */
const STEP = 0.25

// A text's width in ems of its size: over the widest the ladder can meet from 9 to 13 pt (measured
// 2026-12-22 with CoreText and from the TTFs; test/helpers/ladderAdvances.ts holds the measures).
// SF tracks wider as it gets smaller, and iOS's Bold Text draws a regular figure semibold and a
// medium head bold: a tabular digit is 0.675 em in SF Semibold at 9 pt (0.624 in SF at 13 pt, 0.574
// in Roboto Bold), a comma or a point 0.348 (0.291 in SF at 13 pt, at most 0.291 in Roboto Bold).
// A head's whole word, caps with its 0.06 em a letter, is SF Bold's at 9 pt (BID 1.995, OFFER
// 3.690, ORDERS 4.691, QTY 2.366; SF at 500 and 12 pt, the board's, 1.871, 3.514, 4.464, 2.248).
const DIGIT_EM = 0.68
const MARK_EM = 0.35
const HEAD_EMS = { Bid: 2.02, Offer: 3.72, Orders: 4.72, Qty: 2.39 } as const

const figureEms = (s: string) => {
  let n = 0
  for (const ch of s) n += ch === ',' || ch === '.' ? MARK_EM : DIGIT_EM
  return n
}
const widestEms = (texts: string[]) => Math.max(0, ...texts.map(figureEms))

/** The texts each column shows: price, orders and quantity, from both sides of the book. */
export type LadderFigures = { price: string[]; orders: string[]; qty: string[] }

export const NO_FIGURES: LadderFigures = { price: [], orders: [], qty: [] }

/** The widest text of `texts`, the first of equals; undefined for none. */
function widestOf(texts: string[]): string | undefined {
  let best: string | undefined
  for (const t of texts) if (best === undefined || figureEms(t) > figureEms(best)) best = t
  return best
}

/**
 * The widest figure of each column in `seen` or `figures`: `seen` itself when no column grew, so a
 * tick that brings nothing wider changes nothing.
 */
export function widen(seen: LadderFigures, figures: LadderFigures): LadderFigures {
  let grew = false
  const column = (k: keyof LadderFigures) => {
    const was = widestOf(seen[k])
    const now = widestOf(figures[k])
    if (now === undefined || (was !== undefined && figureEms(now) <= figureEms(was))) {
      return was === undefined ? [] : [was]
    }
    grew = true
    return [now]
  }
  const next = { price: column('price'), orders: column('orders'), qty: column('qty') }
  return grew ? next : seen
}

/** The ladder's type sizes (sp, before the OS font scale) and its columns' widths (dp). */
export type LadderFit = {
  figure: number
  head: number
  /** False once a level cannot fit its orders: no Orders head, no orders figures. */
  showOrders: boolean
  /** A level's columns, spread across it with what is left between them (orders 0 if dropped). */
  price: number
  orders: number
  qty: number
  /** The heads' columns: the orders head ends where the orders end, reaching left if wider. */
  priceHead: number
  ordersHead: number
}

/** A size to try: in sp, as the style takes it, and in dp, as it is drawn. */
type Size = { sp: number; dp: number }

/**
 * The sizes to try for a text the board draws at `sp`, largest first: the board's times the font
 * scale, then each quarter dp under it, then `floor` dp (or the board's, if smaller). A size in dp
 * is the same at any font scale, so a ladder the phone's width holds back draws as large at 1.3
 * as at 1.0. The floor's sp is rounded up, so it draws at no less than the floor.
 */
function sizes(sp: number, floor: number, fontScale: number): Size[] {
  const board = sp * fontScale
  const out: Size[] = [{ sp, dp: board }]
  const least = Math.min(board, floor)
  let dp = Math.floor(board / STEP) * STEP
  if (dp >= board) dp -= STEP
  for (; dp > least; dp -= STEP) out.push({ sp: dp / fontScale, dp })
  if (least < board) {
    const s = Math.ceil((least / fontScale) * 1e4) / 1e4
    out.push({ sp: s, dp: s * fontScale })
  }
  return out
}

/**
 * The sizes and columns that keep every figure and head of the book in full in a ladder `width` dp
 * wide at the OS font scale (see the top of this file).
 */
export function ladderFit(width: number, fontScale: number, figures: LadderFigures): LadderFit {
  const inner = (width - SIDE_GAP) / 2 - 2 * CELL_PAD
  const P = widestEms(figures.price)
  const O = widestEms(figures.orders)
  const Q = widestEms(figures.qty)
  const dp = (ems: number, s: Size) => Math.ceil(ems * s.sp * fontScale)

  const layout = (orders: boolean, f: Size, h: Size) => {
    const o = orders ? dp(O, f) : 0
    const qty = Math.max(dp(Q, f), dp(HEAD_EMS.Qty, h))
    const ordersHead = orders ? Math.max(o, dp(HEAD_EMS.Orders, h)) : 0
    // the price as wide as its widest figure, or as the heads over it and the orders need, so the
    // heads' columns add up to the levels' and the orders head ends where the orders end; the
    // levels and heads spread their columns, so what is left lies evenly between them
    const price = Math.max(dp(P, f), dp(Math.max(HEAD_EMS.Bid, HEAD_EMS.Offer), h) + ordersHead - o)
    const used = price + o + qty + (orders ? 2 : 1) * COLUMN_GAP
    return { price, orders: o, qty, priceHead: price + o - ordersHead, ordersHead, used }
  }
  const fits = (orders: boolean, f: Size, h: Size) => layout(orders, f, h).used <= inner

  const heads = sizes(HEAD_SIZE, HEAD_FLOOR, fontScale)
  const headLeast = heads[heads.length - 1] as Size
  /** The figures as large as fit with the heads at their floor, then the heads as large as fit. */
  const plan = (orders: boolean, floor: number) => {
    const figure = sizes(FIGURE_SIZE, floor, fontScale).find((f) => fits(orders, f, headLeast))
    if (!figure) return undefined
    const head =
      heads.find(
        (h) => h.sp * FIGURE_SIZE <= figure.sp * HEAD_SIZE + 1e-9 && fits(orders, figure, h),
      ) ?? headLeast
    return { orders, figure, head }
  }
  const least = sizes(FIGURE_SIZE, FIGURE_LEAST, fontScale)
  // nothing fits even so: the least sizes, each figure still whole in its column
  const chosen = plan(true, FIGURE_FLOOR) ??
    plan(false, FIGURE_LEAST) ?? {
      orders: false,
      figure: least[least.length - 1] as Size,
      head: headLeast,
    }
  const l = layout(chosen.orders, chosen.figure, chosen.head)
  return {
    figure: chosen.figure.sp,
    head: chosen.head.sp,
    showOrders: chosen.orders,
    price: l.price,
    orders: l.orders,
    qty: l.qty,
    priceHead: l.priceHead,
    ordersHead: l.ordersHead,
  }
}
