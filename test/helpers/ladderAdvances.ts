// The widest the depth ladder's figures and heads can draw, for its fit tests (Ladder.fit.test.tsx
// and ladderFit.test.ts). RNTL lays nothing out, so a text's width is reckoned from its glyphs'
// advances, measured 2026-12-22 with CoreText on macOS 26 (the system font, SF, as
// NSFont.systemFont(ofSize:weight:) with tabular digits, read with CTLineGetTypographicBounds) and
// from Roboto's and Noto Sans's TTFs, in ems of the size drawn:
//
//   size (pt)              9       10      11      12      13      16.9
//   a digit    SF 400    0.648   0.642   0.636   0.630   0.624   0.606
//              SF 600    0.675   0.668   0.662   0.656   0.650   0.632
//              SF 700    0.690   0.683   0.677   0.671   0.666   0.647
//   , or .     SF 400    0.315   0.309   0.303   0.297   0.291   0.273
//              SF 600    0.348   0.341   0.335   0.329   0.323   0.305
//   Roboto, at any size: a digit 0.561 (Bold 0.574), a comma 0.196 (0.244), a point 0.263 (0.291);
//   Noto Sans: a digit 0.572 (Bold 0.572), a comma or a point 0.268 to 0.285.
//
// SF tracks wider as it gets smaller (its size-specific tracking: the 13 pt figures the ladder was
// first fitted with are its narrowest in 9 to 13 pt), and iOS's Bold Text draws a regular figure
// semibold and a medium head bold; Android's Roboto, bold or not, stays narrower than SF. So the
// widest a figure meets from 9 to 13 pt is SF Semibold at 9 pt, and the widest a head meets (caps
// at 500, tracked 0.06 em a letter) is SF Bold at 9 pt: BID 1.815, OFFER 3.390, ORDERS 4.331 and
// QTY 2.186 ems before the tracking (at 500, 1.747, 3.306, 4.216 and 2.123; at 500 and 12 pt, the
// board's own, 1.691, 3.214, 4.104 and 2.068).

/** A digit and a comma or a point: SF Semibold at 9 pt, the widest from 9 to 13 pt. */
export const DIGIT_EM = 0.6747
export const MARK_EM = 0.3476

/** A head's whole word, caps: SF Bold at 9 pt with the 0.06 em a letter of tracking. */
export const HEAD_EMS: Record<string, number> = {
  Bid: 1.815 + 3 * 0.06,
  Offer: 3.39 + 5 * 0.06,
  Orders: 4.331 + 6 * 0.06,
  Qty: 2.186 + 3 * 0.06,
}

/** A figure's width in dp drawn at `dp` (its size in sp times the OS font scale). */
export function figureWidth(s: string, dp: number): number {
  let ems = 0
  for (const ch of s) {
    if (/[0-9]/.test(ch)) ems += DIGIT_EM
    else if (ch === ',' || ch === '.') ems += MARK_EM
    else throw new Error(`no advance measured for "${ch}" in "${s}"`)
  }
  return ems * dp
}

/** A head's width in dp drawn at `dp`. */
export function headWidth(word: string, dp: number): number {
  const ems = HEAD_EMS[word]
  if (ems === undefined) throw new Error(`no advance measured for the head "${word}"`)
  return ems * dp
}

/**
 * The lines `s` takes drawn at `dp` in a column `room` dp wide, broken between any two glyphs: how
 * Android and iOS wrap a figure, which has no space to break at, too wide for its column.
 */
export function linesOf(s: string, dp: number, room: number): number {
  let lines = 1
  let used = 0
  for (const ch of s) {
    const w = figureWidth(ch, dp)
    if (used > 0 && used + w > room) {
      lines += 1
      used = 0
    }
    used += w
  }
  return lines
}
