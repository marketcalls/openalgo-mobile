// Plotly made touch-safe for the option tool pages (design 7.7 "Phone layout"; ux-bar T11-04..06).
// The pages draw through `@/lib/Plot2D`, whose react-plotly component calls `Plotly.react` on the
// core module; importing this module wraps both drawing calls of that same core. On a phone the
// trader scrolls the page with a vertical swipe that starts on a chart, and taps for a value: no
// drag, no zoom, no mode bar, hover kept. The page's figure objects are never written.
import { EN_IN, type Figure, phoneFigure, plotWidth } from './phoneFigure'
import { attachPinch, keepZoom, type Relayout, ZOOM_BAND } from './plotlyPinch'
import { attachStrikeLabels } from './strikeLabels'

type PlotFn = (gd: unknown, ...rest: unknown[]) => unknown
export type PlotlyDraw = {
  react: PlotFn
  newPlot: PlotFn
  relayout?: Relayout
  Fx?: { unhover(gd: HTMLElement): void }
}
type Obj = Record<string, unknown>

const TOUCH_CONFIG = {
  displayModeBar: false,
  scrollZoom: false,
  doubleClick: false,
  showTips: false,
  responsive: true,
} as const

/** Plotly's top margin when a layout gives none (plots/layout_attributes.js). */
const PLOTLY_TOP = 100

const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)

// One phone copy per source object, so a page that passes the same layout again is not laid out
// again, and a new one gives a new copy. keepZoom hands Plotly fresh axis objects over it each draw.
const layouts = new WeakMap<object, { width: number; tool: string; data: unknown; out: Obj }>()
const configs = new WeakMap<object, { scene: boolean; out: Obj }>()
const adapted = new WeakSet<object>()

/** The tool the page is (the seed's data-oa-tool), for phoneFigure's per-tool layouts. */
const toolNow = () => document.documentElement.dataset.oaTool ?? ''

function touchLayout(fig: Figure, width: number): Obj {
  const src = fig.layout
  const tool = toolNow()
  const hit = isObj(src) ? layouts.get(src) : undefined
  if (hit && hit.width === width && hit.tool === tool && hit.data === fig.data) return hit.out
  const phone = phoneFigure({ data: fig.data, layout: isObj(src) ? src : {} }, width, tool).layout
  // A 3D scene keeps its rotation: a false dragmode on the layout would be the scene's default
  // (plotly gl3d layout/defaults.js:112), so Plan F's Vol Surface could not turn.
  const scene = isObj(src) && isObj(src.scene)
  // the page's uirevision, or one for every figure: a new one drops the trader's zoom (keepZoom)
  const ui = {
    uirevision: isObj(src) && src.uirevision !== undefined ? src.uirevision : 'oa-phone',
  }
  // a 2D plot gets a band of its own over it for the zoom buttons, which never cover its data
  const margin = isObj((phone as Obj).margin) ? ((phone as Obj).margin as Obj) : {}
  const top = typeof margin.t === 'number' ? margin.t : PLOTLY_TOP
  const out: Obj = scene
    ? { ...(phone as Obj), ...ui }
    : { ...(phone as Obj), ...ui, dragmode: false, margin: { ...margin, t: top + ZOOM_BAND } }
  if (isObj(src)) layouts.set(src, { width, tool, data: fig.data, out })
  return out
}

function touchConfig(fig: Figure): Obj {
  const src = isObj(fig.config) ? fig.config : null
  // Plan F's Vol Surface: a 3D scene whose page chose its own buttons keeps them (V4).
  const scene = isObj(fig.layout) && isObj(fig.layout.scene)
  const hit = src ? configs.get(src) : undefined
  if (hit && hit.scene === scene) return hit.out
  const keepBar = scene && Array.isArray(src?.modeBarButtons)
  const out: Obj = {
    ...src,
    ...TOUCH_CONFIG,
    ...(keepBar ? { displayModeBar: true } : {}),
    locale: src?.locale ?? EN_IN.name,
  }
  if (src) configs.set(src, { scene, out })
  return out
}

/** Wraps P.react and P.newPlot, in both of Plotly's call forms, once per P. */
export function adaptPlotly(P: PlotlyDraw): void {
  if (adapted.has(P)) return
  adapted.add(P)
  for (const name of ['react', 'newPlot'] as const) {
    const draw = P[name]
    P[name] = function (this: unknown, gd: unknown, ...rest: unknown[]) {
      const width = plotWidth(gd)
      const [first] = rest
      // the trader's zoom survives the page's own redraws (plotlyPinch.ts keepZoom)
      const layoutFor = (fig: Figure) => {
        const out = touchLayout(fig, width)
        return gd instanceof HTMLElement ? keepZoom(gd, out) : out
      }
      // react-plotly's form (factory.js:89): (gd, {data, layout, config, frames})
      const drawn = isObj(first)
        ? draw.call(this, gd, {
            ...(first as Figure),
            layout: layoutFor(first as Figure),
            config: touchConfig(first as Figure),
          })
        : (() => {
            const [data, layout, config, ...more] = rest
            const fig = { data, layout, config }
            return draw.call(this, gd, data, layoutFor(fig), touchConfig(fig), ...more)
          })()
      // pinch, pan, double tap and the zoom buttons, once the first draw has laid the chart out
      const relayout = P.relayout
      if (relayout !== undefined && gd instanceof HTMLElement) {
        void Promise.resolve(drawn)
          .then(() => {
            attachPinch(gd, relayout.bind(P), (g) => P.Fx?.unhover(g))
            attachStrikeLabels(gd)
          })
          .catch(() => {})
      }
      return drawn
    }
  }
}

// The one Plotly core every Plot2D page draws with.
const core = require('plotly.js/lib/core') as PlotlyDraw & { register(m: unknown): void }
core.register(EN_IN)
adaptPlotly(core)
