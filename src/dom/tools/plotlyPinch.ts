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
// this. Each chart is set up once, however often the page draws it.
//
// The zoom is kept here, not by Plotly (0.5.1): these gestures call the public Plotly.relayout,
// which Plotly never records for uirevision (only its own drag zoom, through _guiRelayout, is), so
// a page that drew a new layout (Strategy Builder's payoff, 8 times a second from live prices on
// 8 Dec 2026) took the zoom away. plotlyTouch.ts passes every draw through keepZoom, which puts the
// trader's x ranges back until a reset, a double tap or a new uirevision (another symbol or expiry
// on a page that names one).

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

type Obj = Record<string, unknown>
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)
const X_AXIS = /^xaxis\d*$/

/** The page's own last draw of a chart: its uirevision, and each x axis's range if it set one. */
const pages = new WeakMap<HTMLElement, { rev: unknown; axes: Record<string, unknown[] | null> }>()
/** The trader's zoom on a chart: each x axis's range, under the page's uirevision of the time. */
const zooms = new WeakMap<HTMLElement, { rev: unknown; ranges: Record<string, unknown[]> }>()

/**
 * The layout to draw for a page's own `layout` on `gd`: the trader's zoom put back on its x axes
 * (and the y axis autoranged, as a zoom does), until a reset or a new uirevision. Its axis objects
 * are always new: Plotly writes into the layout it draws (a relayout's range, an autorange's), and
 * those writes must never reach the page's next draw. `layout` itself is never written.
 */
export function keepZoom(gd: HTMLElement, layout: Obj): Obj {
  const out: Obj = { ...layout }
  const axes: Record<string, unknown[] | null> = {}
  for (const [key, value] of Object.entries(layout)) {
    if (!X_AXIS.test(key) && key !== 'yaxis') continue
    const ax = isObj(value) ? value : {}
    out[key] = { ...ax }
    if (!X_AXIS.test(key)) continue
    const own = ax.autorange !== true && Array.isArray(ax.range) && ax.range.length === 2
    axes[key] = own ? [...(ax.range as unknown[])] : null
  }
  const rev = layout.uirevision
  pages.set(gd, { rev, axes })
  const zoom = zooms.get(gd)
  if (zoom === undefined) return out
  if (zoom.rev !== rev) {
    zooms.delete(gd)
    return out
  }
  for (const [name, range] of Object.entries(zoom.ranges)) {
    out[name] = { ...(isObj(out[name]) ? out[name] : {}), range: [...range], autorange: false }
  }
  out.yaxis = { ...(isObj(out.yaxis) ? out.yaxis : {}), autorange: true }
  return out
}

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
    const kept: Record<string, unknown[]> = {}
    let whole = true
    for (const [name, ax] of xAxes(gd)) {
      const r = ranges.get(name)
      if (r === undefined) continue
      const raw = [ax.l2r(r[0]), ax.l2r(r[1])]
      update[`${name}.range`] = raw
      kept[name] = raw
      const f = full?.get(name)
      const eps = f === undefined ? 0 : (f[1] - f[0]) * 1e-9
      if (f === undefined || Math.abs(r[0] - f[0]) > eps || Math.abs(r[1] - f[1]) > eps)
        whole = false
    }
    // kept for the page's next draws (keepZoom); zoomed all the way out is no zoom
    if (whole) zooms.delete(gd)
    else zooms.set(gd, { rev: pages.get(gd)?.rev, ranges: kept })
    pending = update
    if (frame === 0) frame = requestAnimationFrame(flush)
  }
  const snapshot = () => {
    const now = new Map<string, Range>()
    for (const [name, ax] of xAxes(gd)) now.set(name, linear(ax))
    // the whole range is what the chart shows unzoomed (read again after a reset or a new view)
    if (full === null || !zooms.has(gd)) full = new Map(now)
    return now
  }
  /** The page's own view again: its x range if it set one, else Plotly's autorange, read afresh. */
  const reset = () => {
    const update: Record<string, unknown> = { 'yaxis.autorange': true }
    const own = pages.get(gd)?.axes ?? {}
    for (const [name] of xAxes(gd)) {
      const range = own[name]
      if (range) update[`${name}.range`] = [...range]
      else update[`${name}.autorange`] = true
    }
    zooms.delete(gd)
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
