// How large the depth ladder draws its figures and heads, how wide its columns are and how far
// apart, so every figure and head shows in full on the phone at the OS font scale (reviews
// 2026-12-21 and -22). The ladder always draws 0.5.1's columns, Bid or Offer, Orders and Qty, with
// every level's price, orders and quantity.
// - The figures aim at the board's 13 sp and the heads at its 12 sp, times the OS font scale.
// - The heads give way first, down to 9 dp; past that the figures shrink, down to 11 dp, in the
//   board's spacing: 12 dp between the sides, a level inset 6 dp at each end, its columns 6 apart.
// - If a level does not fit so, the spacing narrows (8 between the sides, 2 at each end, 4 between
//   columns) and the figures are drawn as large as fit there, down to 9 dp, never under.
// - If a level does not fit even then, its widest columns narrow until it does and their figures
//   take a second line, never cut (the way the tickets give a long symbol a second line past its
//   floor; 0.5.1's ladder wrapped too). That takes a rare, very wide level on a narrow phone: on
//   320 dp a crore-deep quantity, or a six-figure price or five-figure orders in a busy book; on
//   360 dp rarer still, such as a 12-crore quantity beside five-figure orders; on 411 dp none met
//   (Ladder.fit.test.tsx: DEEP and WIDE).
// - A head is never larger beside its figures than the board draws it (12 over 13).
// Both sides share one fit, so the columns line up across the ladder; the Ladder fits the widest
// figures it has seen for the instrument at its level count (widen), so a tick never narrows it; a wider figure can still widen a column.

/** The board's sizes (sp): the figures 13, the heads 12, tracked 0.06 em. */
export const FIGURE_SIZE = 13
export const HEAD_SIZE = 12
export const HEAD_TRACKING = 0.06
/** The least a head is drawn at (dp), whatever the font scale. */
const HEAD_FLOOR = 9
/** The least a figure is drawn at (dp) in the board's spacing, and the least at all. */
const FIGURE_FLOOR = 11
const FIGURE_LEAST = 9
/**
 * The space between the two sides, a level's inset at each end, and the least space between two of
 * its columns (dp): the board's (12, and its levels' 6 and 6), and the narrowest the ladder takes
 * where those leave its figures under 11 dp (0.5.1's 8 between the sides).
 */
type Spacing = { side: number; pad: number; gap: number }
const BOARD: Spacing = { side: 12, pad: 6, gap: 6 }
const TIGHT: Spacing = { side: 8, pad: 2, gap: 4 }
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

/** The ladder's columns, each level's and the heads'. */
type Column = 'price' | 'orders' | 'qty'

/** The ladder's type sizes (sp, before the OS font scale), spacing and columns' widths (dp). */
export type LadderFit = {
  figure: number
  head: number
  /** The space between the two sides, and a level's (and the heads') inset at each end. */
  sideGap: number
  pad: number
  /** A level's columns, spread across it with what is left between them. */
  price: number
  orders: number
  qty: number
  /** The heads' columns: the orders head ends where the orders end, reaching left if wider. */
  priceHead: number
  ordersHead: number
  /**
   * The columns narrower than their widest figure, as only a level too wide at 9 dp in the
   * narrowest spacing has: there a figure takes a second line rather than be cut.
   */
  wraps: Record<Column, boolean>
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
 * The sizes, spacing and columns that keep every figure and head of the book in full in a ladder
 * `width` dp wide at the OS font scale (see the top of this file).
 */
export function ladderFit(width: number, fontScale: number, figures: LadderFigures): LadderFit {
  const ems: Record<Column, number> = {
    price: widestEms(figures.price),
    orders: widestEms(figures.orders),
    qty: widestEms(figures.qty),
  }
  const dp = (e: number, s: Size) => Math.ceil(e * s.sp * fontScale)

  /**
   * A level's columns in `spacing` with its figures at `f` and its heads at `h`, no figure column
   * wider than `cap` dp (its figures wrap past it), and whether they fit the level.
   */
  const layout = (spacing: Spacing, f: Size, h: Size, cap = Number.POSITIVE_INFINITY) => {
    const need = { price: dp(ems.price, f), orders: dp(ems.orders, f), qty: dp(ems.qty, f) }
    const o = Math.min(need.orders, cap)
    const qty = Math.max(Math.min(need.qty, cap), dp(HEAD_EMS.Qty, h))
    const ordersHead = Math.max(o, dp(HEAD_EMS.Orders, h))
    // the price as wide as its widest figure, or as the heads over it and the orders need, so the
    // heads' columns add up to the levels' and the orders head ends where the orders end; the
    // levels and heads spread their columns, so what is left lies evenly between them
    const price = Math.max(
      Math.min(need.price, cap),
      dp(Math.max(HEAD_EMS.Bid, HEAD_EMS.Offer), h) + ordersHead - o,
    )
    const used = price + o + qty + 2 * spacing.gap
    const inner = (width - spacing.side) / 2 - 2 * spacing.pad
    return {
      price,
      orders: o,
      qty,
      priceHead: price + o - ordersHead,
      ordersHead,
      fits: used <= inner,
      wraps: { price: need.price > price, orders: need.orders > o, qty: need.qty > qty },
    }
  }

  const heads = sizes(HEAD_SIZE, HEAD_FLOOR, fontScale)
  const headLeast = heads[heads.length - 1] as Size
  /**
   * In `spacing`, the figures as large as fit, down to `floor` dp, with the heads at their floor;
   * then the heads as large as fit beside them.
   */
  const plan = (spacing: Spacing, floor: number) => {
    const figure = sizes(FIGURE_SIZE, floor, fontScale).find(
      (f) => layout(spacing, f, headLeast).fits,
    )
    if (!figure) return undefined
    const head =
      heads.find(
        (h) =>
          h.sp * FIGURE_SIZE <= figure.sp * HEAD_SIZE + 1e-9 && layout(spacing, figure, h).fits,
      ) ?? headLeast
    return { spacing, figure, head, cap: Number.POSITIVE_INFINITY }
  }
  /**
   * Nothing fits one line at 9 dp in the narrowest spacing: the widest figure columns narrow, a dp
   * at a time, until the level fits, never under a digit's width, so a figure there takes a second
   * line; every head keeps its own line.
   */
  const squeeze = () => {
    const least = sizes(FIGURE_SIZE, FIGURE_LEAST, fontScale)
    const figure = least[least.length - 1] as Size
    const digit = dp(DIGIT_EM, figure)
    let cap = Math.max(dp(ems.price, figure), dp(ems.orders, figure), dp(ems.qty, figure))
    while (cap > digit && !layout(TIGHT, figure, headLeast, cap).fits) cap -= 1
    return { spacing: TIGHT, figure, head: headLeast, cap }
  }
  const chosen = plan(BOARD, FIGURE_FLOOR) ?? plan(TIGHT, FIGURE_LEAST) ?? squeeze()
  const l = layout(chosen.spacing, chosen.figure, chosen.head, chosen.cap)
  return {
    figure: chosen.figure.sp,
    head: chosen.head.sp,
    sideGap: chosen.spacing.side,
    pad: chosen.spacing.pad,
    price: l.price,
    orders: l.orders,
    qty: l.qty,
    priceHead: l.priceHead,
    ordersHead: l.ordersHead,
    wraps: l.wraps,
  }
}
