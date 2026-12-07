// Pinch to zoom the tool pages' Plotly charts (0.5.0), without giving up the page's scroll. The owner
// (7 Dec 2026): "im not able to pinch and zoom these charts across app wide" (the GEX dashboard).
//
// plotlyTouch.ts turns Plotly's own drag and zoom off so that a vertical swipe on a chart scrolls the
// page (ux-bar T11-04); Plotly has no pinch of its own. This adds the phone's gestures on top:
// - two fingers pinch the x axis around the point between them, and move it with them;
// - one finger dragged sideways pans a zoomed chart (a vertical drag stays the page's scroll: the
//   chart is `touch-action: pan-y`, so the browser scrolls and hands the sideways move to us);
// - a double tap gives the chart its whole range back;
// - and, for a trader who does not know the gestures, three small buttons over the plot's top
//   right, in a band of their own that plotlyTouch.ts adds to the layout so they never cover data:
//   zoom in, zoom out and reset ("all the charts i should be able to zoom in, zoom out and reset").
// A zoom never goes wider than the chart's whole range, nor narrower than a fiftieth of it. The
// y axis autoranges on each change. A 3D scene (Vol Surface) keeps its own rotation and gets none of
// this. Each chart is set up once, however often the page draws it; plotlyTouch.ts gives every
// figure a uirevision, so a page's own redraw (a refresh, a new expiry's data) keeps the zoom.

type Range = [number, number]

/** The x axis range that keeps the value under `from` (the fingers' first midpoint, in px from
 *  the plot's left) under `to` (their midpoint now), `scale` times narrower than `start`. */
export function pinchRange(
  start: Range,
  scale: number,
  from: number,
  to: number,
  length: number,
  full: Range,
): Range {
  const [a, b] = start
  const span0 = b - a
  const fullSpan = full[1] - full[0]
  const span = Math.min(fullSpan, Math.max(fullSpan / 50, span0 / Math.max(scale, 1e-6)))
  // all of it: exactly the whole range, with no rounding left at either end
  if (span >= fullSpan * (1 - 1e-9)) return [full[0], full[1]]
  const value = a + (from / length) * span0
  const lo = value - (to / length) * span
  return clamp([lo, lo + span], full)
}

/** `start` moved by `dx` px of a `length` px plot, kept inside `full`. */
export function panRange(start: Range, dx: number, length: number, full: Range): Range {
  const shift = (-dx / length) * (start[1] - start[0])
  return clamp([start[0] + shift, start[1] + shift], full)
}

/** A range slid back inside `full` (never wider than it). */
function clamp(r: Range, full: Range): Range {
  const span = Math.min(r[1] - r[0], full[1] - full[0])
  if (r[0] < full[0]) return [full[0], full[0] + span]
  if (r[1] > full[1]) return [full[1] - span, full[1]]
  return r
}

/** What the gestures need of a Plotly graph div (its full layout's x axes, after a draw). */
type Axis = {
  range: unknown[]
  _length: number
  _offset: number
  r2l(v: unknown): number
  l2r(v: number): unknown
}
type Graph = HTMLElement & {
  _fullLayout?: Record<string, unknown> & {
    scene?: unknown
    _size?: { l: number; t: number; w: number; h: number }
  }
  on?: (event: string, fn: () => void) => void
}
export type Relayout = (gd: HTMLElement, update: Record<string, unknown>) => unknown

/** How much one press of zoom in or out narrows or widens the view. */
export const ZOOM_STEP = 1.5
/** The band plotlyTouch.ts adds over every 2D plot, in px, where the zoom buttons sit. */
export const ZOOM_BAND = 40
/** The buttons' distance from the chart's top edge, in px. */
const BAR_TOP = 2
const DOUBLE_TAP_MS = 300
const TAP_SLOP_PX = 16
const PAN_PX = 8

const xAxes = (gd: Graph): Array<[string, Axis]> =>
  Object.entries(gd._fullLayout ?? {}).filter(
    (e): e is [string, Axis] =>
      /^xaxis\d*$/.test(e[0]) && typeof (e[1] as Axis)?.r2l === 'function',
  )

const linear = (ax: Axis): Range => [ax.r2l(ax.range[0]), ax.r2l(ax.range[1])]

const set = new WeakSet<HTMLElement>()

/** Sets a drawn chart up for pinch, pan and double tap; again on the same chart does nothing. */
export function attachPinch(
  gd: Graph,
  relayout: Relayout,
  /** Plotly's Fx.unhover: a zoom, a pan or a reset leaves no value box behind. */
  unhover: (gd: HTMLElement) => void = () => {},
): void {
  if (set.has(gd)) return
  set.add(gd)
  gd.style.touchAction = 'pan-y'

  /** Each x axis's whole range, read the first time a gesture starts on an unzoomed chart. */
  let full: Map<string, Range> | null = null
  let start: Map<string, Range> | null = null
  let pinch: { d: number; mid: number } | null = null
  let pan: { x: number; y: number; on: boolean } | null = null
  let frame = 0
  let pending: Record<string, unknown> | null = null
  let lastTap = { at: 0, x: 0, y: 0 }

  const usable = () => gd._fullLayout !== undefined && gd._fullLayout.scene === undefined
  const left = () => gd.getBoundingClientRect().left
  const flush = () => {
    frame = 0
    if (pending === null) return
    const update = pending
    pending = null
    try {
      unhover(gd)
    } catch {
      // a chart without hover has no box to take away
    }
    void Promise.resolve(relayout(gd, update)).catch(() => {})
  }
  const apply = (ranges: Map<string, Range>) => {
    const update: Record<string, unknown> = { 'yaxis.autorange': true }
    for (const [name, ax] of xAxes(gd)) {
      const r = ranges.get(name)
      if (r !== undefined) update[`${name}.range`] = [ax.l2r(r[0]), ax.l2r(r[1])]
    }
    pending = update
    if (frame === 0) frame = requestAnimationFrame(flush)
  }
  const snapshot = () => {
    const now = new Map<string, Range>()
    for (const [name, ax] of xAxes(gd)) now.set(name, linear(ax))
    // the whole range is what the chart shows before its first zoom
    if (full === null) full = new Map(now)
    return now
  }
  /** The whole range again: Plotly's own autorange, read afresh, as the data may have grown. */
  const reset = () => {
    const update: Record<string, unknown> = { 'yaxis.autorange': true }
    for (const [name] of xAxes(gd)) update[`${name}.autorange`] = true
    full = null
    pending = update
    if (frame === 0) frame = requestAnimationFrame(flush)
  }
  /** A button's zoom, around the plot's middle. */
  const zoomBy = (scale: number) => {
    if (!usable()) return
    const now = snapshot()
    const ranges = new Map<string, Range>()
    for (const [name, ax] of xAxes(gd)) {
      const s = now.get(name)
      const f = full?.get(name)
      if (s === undefined || f === undefined) continue
      const mid = ax._length / 2
      ranges.set(name, pinchRange(s, scale, mid, mid, ax._length, f))
    }
    apply(ranges)
  }
  const zoomed = () =>
    full !== null &&
    xAxes(gd).some(([name, ax]) => {
      const f = full?.get(name)
      const r = linear(ax)
      return f !== undefined && r[1] - r[0] < (f[1] - f[0]) * 0.999
    })

  const onStart = (e: TouchEvent) => {
    if (!usable()) return
    if (e.touches.length === 2) {
      const [p, q] = [e.touches[0], e.touches[1]] as [Touch, Touch]
      start = snapshot()
      pinch = { d: Math.abs(p.clientX - q.clientX) || 1, mid: (p.clientX + q.clientX) / 2 }
      pan = null
      return
    }
    if (e.touches.length === 1) {
      const t = e.touches[0] as Touch
      start = snapshot()
      pan = { x: t.clientX, y: t.clientY, on: false }
    }
  }
  const onMove = (e: TouchEvent) => {
    if (!usable() || start === null) return
    const ranges = new Map<string, Range>()
    if (pinch !== null && e.touches.length === 2) {
      // two fingers are always the chart's: the page never zooms itself
      e.preventDefault()
      const [p, q] = [e.touches[0], e.touches[1]] as [Touch, Touch]
      const d = Math.abs(p.clientX - q.clientX) || 1
      const mid = (p.clientX + q.clientX) / 2
      for (const [name, ax] of xAxes(gd)) {
        const s = start.get(name)
        const f = full?.get(name)
        if (s === undefined || f === undefined) continue
        const from = pinch.mid - left() - ax._offset
        const to = mid - left() - ax._offset
        ranges.set(name, pinchRange(s, d / pinch.d, from, to, ax._length, f))
      }
      apply(ranges)
      return
    }
    if (pan !== null && e.touches.length === 1) {
      const t = e.touches[0] as Touch
      const dx = t.clientX - pan.x
      const dy = t.clientY - pan.y
      // a sideways drag on a zoomed chart pans it; anything else is the page's or Plotly's hover
      if (!pan.on && Math.abs(dx) > PAN_PX && Math.abs(dx) > Math.abs(dy) && zoomed()) pan.on = true
      if (!pan.on) return
      e.preventDefault()
      for (const [name, ax] of xAxes(gd)) {
        const s = start.get(name)
        const f = full?.get(name)
        if (s !== undefined && f !== undefined) ranges.set(name, panRange(s, dx, ax._length, f))
      }
      apply(ranges)
    }
  }
  const onEnd = (e: TouchEvent) => {
    const wasPan = pan?.on === true
    const t = e.changedTouches[0]
    if (e.touches.length === 0) {
      pinch = null
      pan = null
      start = null
    }
    if (!usable() || t === undefined || wasPan) return
    const now = Date.now()
    const near = Math.hypot(t.clientX - lastTap.x, t.clientY - lastTap.y) < TAP_SLOP_PX
    if (now - lastTap.at < DOUBLE_TAP_MS && near) {
      // a double tap: the whole range again
      lastTap = { at: 0, x: 0, y: 0 }
      reset()
      return
    }
    lastTap = { at: now, x: t.clientX, y: t.clientY }
  }
  // the buttons: in the band over the plot, at its right edge, placed again after each draw
  const bar = document.createElement('div')
  bar.className = 'oa-zoom'
  bar.setAttribute('role', 'toolbar')
  bar.setAttribute('aria-label', 'Chart zoom')
  const button = (label: string, path: string, act: () => void) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.setAttribute('aria-label', label)
    b.innerHTML = `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`
    // the press is the button's alone: no hover, no pan, no double tap under it
    b.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true })
    b.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      act()
    })
    bar.append(b)
  }
  button('Zoom in', '<path d="M8 3v10M3 8h10"/>', () => zoomBy(ZOOM_STEP))
  button('Zoom out', '<path d="M3 8h10"/>', () => zoomBy(1 / ZOOM_STEP))
  button('Reset zoom', '<path d="M3.5 8a4.5 4.5 0 1 0 1.4-3.3"/><path d="M3 2.5v3h3"/>', reset)
  if (getComputedStyle(gd).position === 'static') gd.style.position = 'relative'
  gd.append(bar)
  const place = () => {
    const size = gd._fullLayout?._size
    bar.style.display = usable() && size !== undefined ? 'flex' : 'none'
    if (size === undefined) return
    bar.style.top = `${BAR_TOP}px`
    bar.style.left = `${Math.round(size.l + size.w)}px`
  }
  place()
  gd.on?.('plotly_afterplot', place)

  gd.addEventListener('touchstart', onStart, { passive: true, capture: true })
  gd.addEventListener('touchmove', onMove, { passive: false, capture: true })
  gd.addEventListener('touchend', onEnd, { passive: true, capture: true })
  gd.addEventListener('touchcancel', onEnd, { passive: true, capture: true })
}
