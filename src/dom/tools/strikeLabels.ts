// The strike axis of an index bar chart, readable on a phone (0.5.0 re-score). phoneFigure.ts gives
// Plotly every bar's strike as a tick, so that a value box names the strike of any bar; drawn, 47
// strike labels would print through each other. After each draw this shows a readable few of them,
// with their grid lines: at most one label per LABEL_PX of axis, evenly spaced on a grid through the
// first line's strike (ATM or Max Pain), every line's strike among them (thinTicks). The grid's step
// follows the strikes in view, so a pinch to a few strikes labels each of them, and a pan keeps the
// same strikes labelled. Labels are hidden with `visibility`, so Plotly's layout of them stays, and
// a shown label the plot's edge would cut is hidden too.
import { LABEL_PX, lineIndexes, thinTicks } from './phoneFigure'

type Datum = { __data__?: { x?: unknown } }
type Graph = HTMLElement & {
  _fullLayout?: { xaxis?: { tickmode?: unknown; tickvals?: unknown; _length?: number } }
  layout?: { shapes?: unknown }
  on?: (event: string, fn: () => void) => void
}

const indexOf = (el: Element): number => Number((el as Element & Datum).__data__?.x)

/** The strikes of an x axis whose ticks are every index 0..n-1 (phoneFigure's index bars), or 0. */
function strikeCount(gd: Graph): number {
  const ax = gd._fullLayout?.xaxis
  const vals = ax?.tickvals
  if (ax?.tickmode !== 'array' || !Array.isArray(vals) || vals.length === 0) return 0
  return vals.every((v, i) => v === i) ? vals.length : 0
}

/** Shows a readable few of the drawn strike labels and grid lines; any other chart is left alone. */
export function thinStrikeLabels(gd: Graph): void {
  const n = strikeCount(gd)
  const length = gd._fullLayout?.xaxis?._length ?? 0
  if (n === 0 || length <= 0) return
  const ticks = [...gd.querySelectorAll('g.xtick')]
  const grid = [...gd.querySelectorAll('path.xgrid')]
  const drawn = ticks.map(indexOf).filter(Number.isFinite)
  if (drawn.length === 0) return
  const inView = Math.max(...drawn) - Math.min(...drawn) + 1
  const room = Math.max(1, Math.floor(length / LABEL_PX))
  // the whole axis at the step the strikes in view need: a pan keeps the same strikes labelled
  const max = Math.max(1, Math.floor((n * room) / inView))
  const keep = new Set(thinTicks(n, max, lineIndexes(gd.layout?.shapes)))
  const shownTexts: SVGTextElement[] = []
  for (const g of ticks) {
    const text = g.querySelector('text')
    if (!text) continue
    const kept = keep.has(indexOf(g))
    text.style.visibility = kept ? '' : 'hidden'
    if (kept) shownTexts.push(text)
  }
  // Plotly's own check is off (phoneFigure.ts): a shown label cut by the plot's edge goes, as
  // Plotly's 'hide past div' would hide it, measuring only the few shown
  const edge = gd.getBoundingClientRect()
  for (const text of shownTexts) {
    const box = text.getBoundingClientRect()
    if (box.width > 0 && (box.left < edge.left || box.right > edge.right)) {
      text.style.visibility = 'hidden'
    }
  }
  for (const path of grid) {
    ;(path as SVGElement).style.visibility = keep.has(indexOf(path)) ? '' : 'hidden'
  }
}

const set = new WeakSet<HTMLElement>()

/** Thins `gd`'s strike labels now and after every draw and zoom; again on the same chart does nothing. */
export function attachStrikeLabels(gd: Graph): void {
  if (set.has(gd)) return
  set.add(gd)
  const run = () => thinStrikeLabels(gd)
  run()
  gd.on?.('plotly_afterplot', run)
  gd.on?.('plotly_relayout', run)
}
