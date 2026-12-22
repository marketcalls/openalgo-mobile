// A one-line text's size, reckoned in JS. React Native 0.88 runs only the new architecture, whose
// layout parses minimumFontScale but never reads it: a text with adjustsFontSizeToFit shrinks as
// far as it must (to about 4 pt) and is never ellipsized (review 2026-12-22). So a text that must
// stay on one line takes its size from here, from the width it has and an estimate of its glyphs
// that errs wide, with its floor applied here too; past the floor, the text's own numberOfLines
// and ellipsizeMode cut it, or, where what the cut keeps matters, its owner cuts it to the glyphs
// monoGlyphs counts. A text that must show whole, as the symbol an order is confirmed by,
// takes its size from fitMonoWhole instead and sets no numberOfLines: past the floor it takes a
// second line, never cut.
// Only the mono face is estimated: the texts sized here are drawn in it, where every glyph has the
// same advance.

/**
 * A glyph of the mono face, in ems: Menlo's (iOS) 0.602, measured with CoreText 2026-12-21;
 * Android's monospace, Droid Sans Mono, is 0.600 by its metrics. The rupee sign, which Menlo lacks,
 * falls back to a narrower glyph (0.520 em, 0.553 bold), so 0.602 bounds every glyph.
 */
export const MONO_EM = 0.602
/** What the estimate keeps spare: 3% of the text's width, and 2 dp for the layout's rounding. */
const SPARE_RATIO = 0.03
const SPARE_DP = 2

/** The glyphs of `text`: code points, not UTF-16 units. */
const glyphs = (text: string) => [...text].length

/** The most a one-line mono `text` drawn at `dp` takes, in dp, its spare included. */
export function monoWidth(text: string, dp: number): number {
  return glyphs(text) * MONO_EM * (1 + SPARE_RATIO) * dp + SPARE_DP
}

/**
 * The most glyphs of the mono face that fit `room` dp drawn at `dp`, by monoWidth's estimate (so
 * they surely fit); none in a room too small for one. A text that must be cut to its room is cut
 * to this many glyphs by its owner, as the chart bar cuts an option symbol.
 */
export function monoGlyphs(room: number, dp: number): number {
  // a text sized to fill its room (fitMonoSize) counts whole despite the division's rounding
  const n = Math.floor((room - SPARE_DP) / (MONO_EM * (1 + SPARE_RATIO) * dp) + 1e-6)
  return Math.max(0, n)
}

/**
 * The scale a text is drawn at: the OS font scale, bound by the text's maxFontSizeMultiplier when
 * it has one (0, or none, is React Native's "no bound").
 */
export function drawnScale(fontScale: number, maxMultiplier?: number): number {
  return maxMultiplier !== undefined && maxMultiplier >= 1
    ? Math.min(fontScale, maxMultiplier)
    : fontScale
}

/**
 * The size, in sp as the style takes it, that a one-line mono `text` takes to fit `room` dp when
 * drawn at `scale` (see drawnScale): `base` when it fits, else as large as fits, never under
 * `floor` (nor over `base`).
 */
export function fitMonoSize(p: {
  text: string
  room: number
  base: number
  floor: number
  scale: number
}): number {
  const n = glyphs(p.text)
  const fits = n === 0 ? p.base : (p.room - SPARE_DP) / (n * MONO_EM * (1 + SPARE_RATIO) * p.scale)
  return Math.max(Math.min(p.base, fits), Math.min(p.floor, p.base))
}

/**
 * A mono text that must show whole: its size as fitMonoSize reckons it, whether by the estimate it
 * fits one line there, and its line height. On one line it keeps `line`, its line height at
 * `base`, so the line it sits in does not move as it shrinks; one that does not fit (it is at its
 * floor) takes more lines, each as tall for its size as `line` is for `base`. Such a text sets no
 * numberOfLines.
 */
export function fitMonoWhole(p: Parameters<typeof fitMonoSize>[0] & { line: number }): {
  size: number
  lineHeight: number
  oneLine: boolean
} {
  const size = fitMonoSize(p)
  // the size that fills the room is reckoned from it, so a hair's rounding is let through
  const oneLine = monoWidth(p.text, size * p.scale) <= p.room + 1e-6
  return { size, oneLine, lineHeight: oneLine ? p.line : Math.round((size * p.line) / p.base) }
}
