// Vol Surface's figure on a phone (design 7.8; ux-bar V4, F12-07): the page draws a Plotly 3D
// surface, which needs WebGL and takes every touch it starts. The fallback draws the same figure as
// a 2D strike × expiry heatmap instead (the "Map"), while 3D is switched off, the WebView has no
// WebGL, or the trader chose the map. Strikes, expiry labels, IV values, colours and hover are the
// page's own; the page's objects are never written. VolSurfaceDom decides when
// (drawsHeatmap).
import { PHONE_MAX_WIDTH, plotWidth } from './phoneFigure'
import type { PlotlyDraw } from './plotlyTouch'

/** A Plotly trace and layout, as loose records (the app has no Plotly types). */
type PlotData = Record<string, unknown>
type Layout = Record<string, unknown>
type Obj = Record<string, unknown>

/** 'off' draws every surface as a heatmap, whatever the WebView can do (a build switch). */
export const VOL_SURFACE_3D: 'auto' | 'off' = 'auto'

const MARGIN = { l: 56, r: 8, t: 8, b: 40 } as const
/** Below 768 px: room for the expiry labels on the left and the colorbar under the plot. */
const PHONE_MARGIN = { l: 64, r: 8, t: 8, b: 76 } as const
const PHONE_COLORBAR = { orientation: 'h', y: -0.2, len: 1, thickness: 10 } as const
const PHONE_STRIKE_TICKS = 5
const MIN_FONT = 12
/** What the 3D figure's mode bar keeps on a phone: the camera reset, which adaptPlotly shows. */
const SCENE_BUTTONS = [['resetCameraDefault3d']] as const
const HEATMAP_KEYS = ['x', 'y', 'z', 'customdata', 'colorscale', 'hovertemplate'] as const
const AXIS_KEYS = ['title', 'tickvals', 'ticktext', 'tickfont'] as const

const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)
const isSurface = (data: unknown): data is readonly PlotData[] =>
  Array.isArray(data) && data.some((t) => isObj(t) && t.type === 'surface')

function pick(src: Obj, keys: readonly string[]): Obj {
  const out: Obj = {}
  for (const k of keys) if (src[k] !== undefined) out[k] = src[k]
  return out
}

/** A scene axis as a 2D one: its title, ticks and their labels, and fonts. */
function axis2d(src: unknown, phone: boolean): Obj {
  const out = pick(isObj(src) ? src : {}, AXIS_KEYS)
  if (phone) {
    const font = isObj(out.tickfont) ? out.tickfont : {}
    const size = typeof font.size === 'number' ? font.size : MIN_FONT
    out.tickfont = { ...font, size: Math.max(size, MIN_FONT) }
  }
  return out
}

/**
 * The page's surface figure as a heatmap: the same x, y, z, customdata, colorscale, hovertemplate
 * and colorbar, unsmoothed; the scene's x and y axes as the plot's (titles, tick values and labels,
 * fonts); the scene dropped. Below 768 px (`width`) the colorbar goes under the plot, the strike
 * axis has 5 ticks and no tick text is below 12 px (V4); traces that are not a surface pass as
 * they are.
 */
export function surfaceAsHeatmap(
  data: readonly Partial<PlotData>[],
  layout: Partial<Layout>,
  width: number = PHONE_MAX_WIDTH,
): { data: Partial<PlotData>[]; layout: Partial<Layout> } {
  const phone = width < PHONE_MAX_WIDTH
  const heatmaps = data.map((t) => {
    if (t.type !== 'surface') return t
    const colorbar = phone && isObj(t.colorbar) ? { ...t.colorbar, ...PHONE_COLORBAR } : t.colorbar
    return { type: 'heatmap', ...pick(t, HEATMAP_KEYS), colorbar, zsmooth: false }
  })
  const { scene, ...rest } = layout
  const sceneAxes = isObj(scene) ? scene : {}
  const xaxis = axis2d(sceneAxes.xaxis, phone)
  if (phone) xaxis.nticks = PHONE_STRIKE_TICKS
  return {
    data: heatmaps,
    layout: {
      ...rest,
      xaxis,
      yaxis: axis2d(sceneAxes.yaxis, phone),
      margin: phone ? PHONE_MARGIN : MARGIN,
    },
  }
}

type Drawn = { data: unknown; layout: unknown; config: unknown; frames?: unknown }
type Draw = (gd: unknown, ...rest: unknown[]) => unknown

/**
 * Wraps P.react and P.newPlot (both of Plotly's call forms) so that, while `drawsHeatmap()` holds,
 * a figure with a surface is drawn as surfaceAsHeatmap's; otherwise the surface is drawn as the
 * page made it, with the camera reset as its one mode bar button. The returned replot() draws the
 * last figure again, on the same element, as `drawsHeatmap()` now says (a lost WebGL context, the
 * trader's switch).
 */
export function installSurfaceFallback(
  P: Pick<PlotlyDraw, 'react' | 'newPlot'>,
  drawsHeatmap: () => boolean,
): () => void {
  // One rewrite per source figure, so the same figure again gives Plotly the same objects.
  const heatmaps = new WeakMap<object, { layout: unknown; width: number; out: Drawn }>()
  const scenes = new WeakMap<object, Obj>()
  let last: { gd: unknown; fig: Drawn } | null = null

  function rewrite(gd: unknown, fig: Drawn): Drawn {
    if (!isSurface(fig.data)) return fig
    if (drawsHeatmap()) {
      const width = plotWidth(gd)
      const hit = heatmaps.get(fig.data)
      if (hit && hit.layout === fig.layout && hit.width === width) return { ...hit.out }
      const map = surfaceAsHeatmap(fig.data, isObj(fig.layout) ? fig.layout : {}, width)
      // the heatmap keeps the page's config: its mode bar buttons are for the scene
      const config = isObj(fig.config) ? fig.config : {}
      const out = { ...fig, data: map.data, layout: map.layout, config }
      heatmaps.set(fig.data, { layout: fig.layout, width, out })
      return { ...out }
    }
    const src = isObj(fig.config) ? fig.config : {}
    let config = scenes.get(src)
    if (config === undefined) {
      config = { ...src, modeBarButtons: SCENE_BUTTONS.map((row) => [...row]) }
      scenes.set(src, config)
    }
    return { ...fig, config }
  }

  for (const name of ['react', 'newPlot'] as const) {
    const draw = P[name] as Draw
    P[name] = function (this: unknown, gd: unknown, ...rest: unknown[]) {
      const [first] = rest
      // react-plotly's form (factory.js:89): (gd, {data, layout, config, frames})
      if (isObj(first)) {
        const fig = first as Drawn
        last = { gd, fig }
        return draw.call(this, gd, rewrite(gd, fig))
      }
      const [data, layout, config, ...more] = rest
      last = { gd, fig: { data, layout, config } }
      const out = rewrite(gd, { data, layout, config })
      return draw.call(this, gd, out.data, out.layout, out.config, ...more)
    }
  }

  return () => {
    if (last !== null) void P.react(last.gd, last.fig)
  }
}
