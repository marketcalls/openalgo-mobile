// Touch aids for the chart (0.5.0): two things a mouse has on OpenAlgo web that a finger had no
// way to do on the phone.
//
// - Latest: once the newest bar is off the right edge (a pan back in time), a round button at the
//   bottom right of the price pane brings it back, at the zoom the trader chose, with the default
//   view's pad after it. It hides again once the newest bar is in view.
// - Inspect: a tap on the price pane picks the bar under it: a thin line marks it, a card at the top
//   of the pane gives its time, open, high, low, close and volume, and the studies' legends read
//   that bar (the library's linked readout). A tap on the same bar, a new instrument or a new
//   interval lets it go. The card follows the bar through a pan or a zoom, and its values follow a
//   forming bar's ticks. The long press stays the price menu, and a drag stays a pan.
//
// openalgo-charts 2.7.5 has neither for touch: its crosshair follows a mouse (chart-input.ts) and
// a press on a touch screen pans. Both aids are DOM over the widget's plot, in the app's palette;
// nothing of them is saved with the chart.
import type { Bar } from 'openalgo-charts'
import type { Widget } from 'openalgo-charts/widget'
import { tokens } from '~/ui/v3-tokens'

type Scheme = 'dark' | 'light'

/** A tap: down and up within this long, and this close together. */
export const TAP_MS = 350
export const TAP_SLOP_PX = 8
/** The bars of space after the newest one in the default view (the widget's reset). */
export const LATEST_PAD = 4
const BUTTON_PX = 40
const MARGIN_PX = 10

type Range = { from: number; to: number }

/** Whether the newest of `count` bars is off the right edge of the visible range. */
export function newestHidden(view: Range | null, count: number): boolean {
  return view !== null && count > 0 && view.to < count - 1
}

/** The range that ends `LATEST_PAD` bars after the newest bar, as wide as `view`. */
export function latestRange(view: Range, count: number): Range {
  const span = view.to - view.from
  const to = count - 1 + LATEST_PAD
  return { from: to - span, to }
}

const price = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 4 })
const volume = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 2 })

/** A bar's time for the card: date and time for an intraday bar, the date alone for a day or more. */
export function barTime(time: number, interval: string, timezone: string): string {
  const intraday = /^\d+[smh]$/.test(interval)
  const opts: Intl.DateTimeFormatOptions = intraday
    ? { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }
    : { day: '2-digit', month: 'short', year: 'numeric' }
  try {
    return new Intl.DateTimeFormat('en-IN', { ...opts, timeZone: timezone }).format(time * 1000)
  } catch {
    // a zone this WebView does not know: India's, where the exchanges are
    return new Intl.DateTimeFormat('en-IN', { ...opts, timeZone: 'Asia/Kolkata' }).format(
      time * 1000,
    )
  }
}

/** The card's lines for a bar: its time, then O H L C, then the volume when there is one. */
export function readout(bar: Bar, when: string): string[] {
  const lines = [
    when,
    `O ${price.format(bar.open)}  H ${price.format(bar.high)}`,
    `L ${price.format(bar.low)}  C ${price.format(bar.close)}`,
  ]
  if (typeof bar.volume === 'number' && Number.isFinite(bar.volume) && bar.volume > 0) {
    lines.push(`Vol ${volume.format(bar.volume)}`)
  }
  return lines
}

/** The bar at `time` among `bars` (ascending by time), or undefined. */
function barAt(bars: readonly Bar[], time: number): Bar | undefined {
  let lo = 0
  let hi = bars.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const t = bars[mid]?.time as number
    if (t === time) return bars[mid]
    if (t < time) lo = mid + 1
    else hi = mid - 1
  }
  return undefined
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  style: Partial<CSSStyleDeclaration>,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  Object.assign(node.style, style)
  return node
}

// A chevron and a bar: "to the newest". Drawn, not a glyph, so it looks the same on every phone.
const LATEST_ICON =
  '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" ' +
  'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M5 5l5 5-5 5"/><path d="M15 5v10"/></svg>'

export type TouchAids = {
  /** The page's scheme changed: the aids take the app's palette for it. */
  setScheme(scheme: Scheme): void
  /** The inspected bar, if any, as the widget's time; for tests and the page's own reads. */
  inspected(): number | null
  /** Lets the inspected bar go (bar replay takes the chart over). */
  clear(): void
  dispose(): void
}

export function attachTouchAids(
  w: Widget,
  o: {
    scheme: Scheme
    /** Native's overlay line covers the plot's top this far (chart.init's legendTop), in px. */
    top?: number
    /** A drawing tool or a line drag owns the plot's taps meanwhile. */
    blocked(): boolean
    now?: () => number
  },
): TouchAids {
  const chart = w.chart
  const plot = w.root.querySelector<HTMLElement>('.oac-chart') ?? w.root
  const now = o.now ?? (() => Date.now())
  let scheme = o.scheme
  let picked: number | null = null
  let disposed = false

  // Over the plot: the plot's own box is the frame the chart's coordinates are in.
  const layer = el('div', { position: 'absolute', inset: '0', pointerEvents: 'none', zIndex: '5' })
  const marker = el('div', {
    position: 'absolute',
    width: '0',
    borderLeft: '1px dashed',
    display: 'none',
  })
  const card = el('div', {
    position: 'absolute',
    display: 'none',
    padding: '6px 8px',
    borderRadius: '8px',
    borderStyle: 'solid',
    borderWidth: '1px',
    font: '500 12px/1.35 system-ui, -apple-system, Roboto, sans-serif',
    fontVariantNumeric: 'tabular-nums',
    whiteSpace: 'pre',
    boxShadow: '0 2px 8px rgba(0,0,0,0.18)',
  })
  card.setAttribute('role', 'status')
  const button = el('button', {
    position: 'absolute',
    display: 'none',
    width: `${BUTTON_PX}px`,
    height: `${BUTTON_PX}px`,
    padding: '0',
    borderRadius: '50%',
    borderStyle: 'solid',
    borderWidth: '1px',
    alignItems: 'center',
    justifyContent: 'center',
    pointerEvents: 'auto',
    boxShadow: '0 2px 8px rgba(0,0,0,0.18)',
    cursor: 'pointer',
  })
  button.type = 'button'
  button.setAttribute('aria-label', 'Go to the latest bars')
  button.innerHTML = LATEST_ICON
  layer.append(marker, card, button)
  if (getComputedStyle(plot).position === 'static') plot.style.position = 'relative'
  plot.append(layer)

  function paint() {
    const surface = tokens[scheme]
    for (const node of [card, button]) {
      node.style.background = surface.card
      node.style.color = surface.cardForeground
      node.style.borderColor = surface.border
    }
    marker.style.borderLeftColor = surface.mutedForeground
  }

  const pane = () => chart.primaryPaneIndex()

  function placeButton() {
    const rect = chart.plotRect(pane())
    const view = chart.getVisibleLogicalRange()
    if (rect === null || !newestHidden(view, chart.primaryBars().length)) {
      button.style.display = 'none'
      return
    }
    button.style.left = `${rect.left + rect.width - BUTTON_PX - MARGIN_PX}px`
    button.style.top = `${rect.top + rect.height - BUTTON_PX - MARGIN_PX}px`
    button.style.display = 'flex'
  }

  function placeReadout() {
    const rect = chart.plotRect(pane())
    const index = picked === null ? undefined : chart.dataLayer.timeToIndex(picked)
    const bar = picked === null ? undefined : barAt(chart.primaryBars(), picked)
    if (rect === null || index === undefined || bar === undefined) {
      marker.style.display = 'none'
      card.style.display = 'none'
      return
    }
    const x = rect.left + chart.timeScale.indexToX(index)
    if (x < rect.left || x > rect.left + rect.width) {
      // panned out of view: the pick stays, out of sight, until it is back or let go
      marker.style.display = 'none'
      card.style.display = 'none'
      return
    }
    marker.style.left = `${Math.round(x)}px`
    marker.style.top = `${rect.top}px`
    marker.style.height = `${rect.height}px`
    marker.style.display = 'block'
    card.textContent = readout(bar, barTime(bar.time, w.interval(), chart.timezone())).join('\n')
    card.style.display = 'block'
    // the side of the line with more room, at the top of the pane
    const width = card.offsetWidth
    const left = x - rect.left > rect.width / 2 ? x - width - 8 : x + 8
    card.style.left = `${Math.max(rect.left + 4, Math.min(left, rect.left + rect.width - width - 4))}px`
    // under native's overlay line, where the studies' legend starts
    card.style.top = `${Math.max(rect.top, o.top ?? 0) + 4}px`
  }

  function pick(time: number | null) {
    picked = time
    // the studies' legends read the picked bar, as under a mouse
    chart.setLinkedCrosshairIndex(
      time === null ? null : (chart.dataLayer.timeToIndex(time) ?? null),
    )
    placeReadout()
  }

  function goLatest() {
    const view = chart.getVisibleLogicalRange()
    const count = chart.primaryBars().length
    if (view === null || count === 0) return
    chart.setVisibleLogicalRange(latestRange(view, count))
    placeButton()
  }
  const onButton = (e: Event) => {
    e.preventDefault()
    e.stopPropagation()
    goLatest()
  }
  // the button takes its own touch: the chart under it neither pans nor sees a tap
  const swallow = (e: Event) => e.stopPropagation()
  button.addEventListener('click', onButton)
  button.addEventListener('pointerdown', swallow)

  // A tap on the price pane: down and up close together and soon, one finger.
  let down: { id: number; x: number; y: number; at: number } | null = null
  const onDown = (e: PointerEvent) => {
    down = e.isPrimary ? { id: e.pointerId, x: e.clientX, y: e.clientY, at: now() } : null
  }
  const onUp = (e: PointerEvent) => {
    const d = down
    down = null
    if (d === null || d.id !== e.pointerId || disposed) return
    // the button's own tap
    if (e.target instanceof Node && button.contains(e.target)) return
    if (now() - d.at > TAP_MS || Math.hypot(e.clientX - d.x, e.clientY - d.y) > TAP_SLOP_PX) return
    if (o.blocked()) return
    const rect = chart.plotRect(pane())
    if (rect === null) return
    const box = plot.getBoundingClientRect()
    const x = e.clientX - box.left - rect.left
    const y = e.clientY - box.top - rect.top
    if (x < 0 || x > rect.width || y < 0 || y > rect.height) return
    const index = Math.round(chart.timeScale.xToIndex(x))
    const time = chart.dataLayer.indexToTime(index)
    if (time === undefined || barAt(chart.primaryBars(), time) === undefined) return
    pick(time === picked ? null : time)
  }
  const onCancel = () => {
    down = null
  }
  plot.addEventListener('pointerdown', onDown, true)
  plot.addEventListener('pointerup', onUp, true)
  plot.addEventListener('pointercancel', onCancel, true)

  const follow = () => {
    placeButton()
    placeReadout()
  }
  const offs = [
    chart.on('pan', follow),
    chart.on('zoom', follow),
    chart.on('resize', follow),
    chart.on('data:update', follow),
    // a new instrument or interval is a new series: the pick is not on it
    w.on('symbol', () => pick(null)),
    w.on('interval', () => pick(null)),
    w.on('data', follow),
  ]

  paint()
  follow()

  return {
    setScheme(next) {
      scheme = next
      paint()
    },
    inspected: () => picked,
    clear: () => pick(null),
    dispose() {
      disposed = true
      for (const off of offs) off()
      plot.removeEventListener('pointerdown', onDown, true)
      plot.removeEventListener('pointerup', onUp, true)
      plot.removeEventListener('pointercancel', onCancel, true)
      button.removeEventListener('click', onButton)
      button.removeEventListener('pointerdown', swallow)
      layer.remove()
    },
  }
}
