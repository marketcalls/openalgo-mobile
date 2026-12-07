// Vol Surface's figure on a phone (design 7.8; ux-bar V4, F12-07, G6): the page draws a Plotly 3D
// surface, which needs WebGL and takes every touch it starts. The fallback draws the same figure as
// a 2D strike × expiry heatmap instead (the "Map"), while 3D is switched off, the WebView has no
// WebGL, or the trader chose the map. Strikes, expiry labels, IV values, colours and hover are the
// page's own; the page's objects are never written. VolSurfaceDom decides when
// (drawsHeatmap). Below 768 px both figures are laid out here (phoneFigure leaves Vol Surface's
// alone): no text under 12 px, hover at 13, and the colorbar under the plot, full width.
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
const HOVER_FONT = 13
const SCENE_AXES = ['xaxis', 'yaxis', 'zaxis'] as const
/** How far a phone's 3D camera stands back from the page's: at 360 px the page's eye clips the
 *  outer strikes, expiries and both side titles; 1.6 times as far, all of them fit. */
const PHONE_EYE_SCALE = 1.6
/** What the 3D figure's mode bar keeps on a phone: the camera reset, which adaptPlotly shows. It
 *  returns to the camera the figure was first drawn with (Plotly keeps it as the scene's
 *  viewInitial), which on a phone is surfaceForPhone's stood-back one. resetCameraDefault3d would
 *  go to Plotly's own default eye instead, the close view that clips the labels at 360 px. */
const SCENE_BUTTONS = [['resetCameraLastSave3d']] as const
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

/** `font` with its size at least 12 px (Plotly sizes a font that has none from the layout's, 12). */
function atLeast(font: unknown): Obj {
  const f = isObj(font) ? font : {}
  const size = typeof f.size === 'number' ? f.size : MIN_FONT
  return { ...f, size: Math.max(size, MIN_FONT) }
}

/** A title (`{text, font}` or a string) with its font at least 12 px. */
function titleAtLeast(title: unknown): unknown {
  if (typeof title === 'string') return { text: title, font: { size: MIN_FONT } }
  return isObj(title) ? { ...title, font: atLeast(title.font) } : title
}

/** The colorbar on a phone, for either figure: under the plot, full width, its text ≥ 12 px. */
function phoneColorbar(colorbar: unknown): Obj {
  const cb = isObj(colorbar) ? colorbar : {}
  return {
    ...cb,
    ...PHONE_COLORBAR,
    tickfont: atLeast(cb.tickfont),
    ...(cb.title === undefined ? {} : { title: titleAtLeast(cb.title) }),
  }
}

/** The page's hover label with its text at 13 px (G6); none when the page has none. */
function phoneHover(layout: Obj): Obj {
  if (!isObj(layout.hoverlabel)) return {}
  const hl = layout.hoverlabel
  return { hoverlabel: { ...hl, font: { ...(isObj(hl.font) ? hl.font : {}), size: HOVER_FONT } } }
}

/** A scene axis as a 2D one: its title, ticks and their labels, and fonts. */
function axis2d(src: unknown, phone: boolean): Obj {
  const out = pick(isObj(src) ? src : {}, AXIS_KEYS)
  if (phone) out.tickfont = atLeast(out.tickfont)
  return out
}

/** The page's camera with its eye `PHONE_EYE_SCALE` times as far (centre and up kept). */
function phoneCamera(camera: unknown): unknown {
  if (!isObj(camera) || !isObj(camera.eye)) return camera
  const eye: Obj = { ...camera.eye }
  for (const k of ['x', 'y', 'z'] as const) {
    const v = eye[k]
    if (typeof v === 'number') eye[k] = Math.round(v * PHONE_EYE_SCALE * 1000) / 1000
  }
  return { ...camera, eye }
}

/**
 * The page's surface figure as a heatmap: the same x, y, z, customdata, colorscale, hovertemplate
 * and colorbar, unsmoothed; the scene's x and y axes as the plot's (titles, tick values and labels,
 * fonts); the scene dropped. Below 768 px (`width`) the colorbar goes under the plot, the strike
 * axis has 5 ticks and no title, no text is below 12 px and hover is 13 px (V4, G6); traces that
 * are not a surface pass as they are.
 */
export function surfaceAsHeatmap(
  data: readonly Partial<PlotData>[],
  layout: Partial<Layout>,
  width: number = PHONE_MAX_WIDTH,
): { data: Partial<PlotData>[]; layout: Partial<Layout> } {
  const phone = width < PHONE_MAX_WIDTH
  const heatmaps = data.map((t) => {
    if (t.type !== 'surface') return t
    const colorbar = phone ? phoneColorbar(t.colorbar) : t.colorbar
    return { type: 'heatmap', ...pick(t, HEATMAP_KEYS), colorbar, zsmooth: false }
  })
  const { scene, ...rest } = layout
  const sceneAxes = isObj(scene) ? scene : {}
  const xaxis = axis2d(sceneAxes.xaxis, phone)
  // a value box names its strike in full, 25,400 (en-IN), as the ticks' 24k would not
  xaxis.hoverformat = ',.2~f'
  if (phone) {
    xaxis.nticks = PHONE_STRIKE_TICKS
    // the strikes say what the axis is (as phoneFigure has it), and below 768 px its title
    // would be drawn over the colorbar
    delete xaxis.title
  }
  return {
    data: heatmaps,
    layout: {
      ...rest,
      ...(phone ? phoneHover(layout) : {}),
      xaxis,
      yaxis: axis2d(sceneAxes.yaxis, phone),
      margin: phone ? PHONE_MARGIN : MARGIN,
    },
  }
}

/**
 * The page's 3D figure for a phone (below 768 px; G6): the same surface, scene shape and colours,
 * with the axes' ticks and titles at least 12 px and 5 strike ticks, hover at 13 px, the camera
 * stood back so every label fits 360 px (the one mode bar button, resetCameraLastSave3d, returns
 * there: it is the camera of the first draw), and the colorbar under the
 * plot as the map's (so a Map | 3D switch keeps it in place), with room for it under the scene.
 * The scene's rotation is left alone: no dragmode is set.
 */
export function surfaceForPhone(
  data: readonly Partial<PlotData>[],
  layout: Partial<Layout>,
): { data: Partial<PlotData>[]; layout: Partial<Layout> } {
  const surfaces = data.map((t) =>
    t.type === 'surface' ? { ...t, colorbar: phoneColorbar(t.colorbar) } : t,
  )
  const scene: Obj = isObj(layout.scene) ? { ...layout.scene } : {}
  for (const key of SCENE_AXES) {
    const axis = isObj(scene[key]) ? scene[key] : {}
    scene[key] = {
      ...axis,
      tickfont: atLeast(axis.tickfont),
      ...(axis.title === undefined ? {} : { title: titleAtLeast(axis.title) }),
      ...(key === 'xaxis' ? { nticks: PHONE_STRIKE_TICKS } : {}),
    }
  }
  if (scene.camera !== undefined) scene.camera = phoneCamera(scene.camera)
  const margin = isObj(layout.margin) ? layout.margin : {}
  const bottom = typeof margin.b === 'number' ? margin.b : 0
  return {
    data: surfaces,
    layout: {
      ...layout,
      ...phoneHover(layout),
      scene,
      margin: { ...margin, b: Math.max(bottom, PHONE_MARGIN.b) },
    },
  }
}

type Drawn = { data: unknown; layout: unknown; config: unknown; frames?: unknown }
type Draw = (gd: unknown, ...rest: unknown[]) => unknown

/**
 * Wraps P.react and P.newPlot (both of Plotly's call forms) so that, while `drawsHeatmap()` holds,
 * a figure with a surface is drawn as surfaceAsHeatmap's; otherwise the surface is drawn as the
 * page made it (as surfaceForPhone's below 768 px), with the camera reset as its one mode bar
 * button. The returned replot() draws the last figure again, on the same element, as
 * `drawsHeatmap()` now says (a lost WebGL context, the trader's switch).
 */
export function installSurfaceFallback(
  P: Pick<PlotlyDraw, 'react' | 'newPlot'>,
  drawsHeatmap: () => boolean,
): () => void {
  // One rewrite per source figure, so the same figure again gives Plotly the same objects.
  const heatmaps = new WeakMap<object, { layout: unknown; width: number; out: Drawn }>()
  const phones = new WeakMap<object, { layout: unknown; data: unknown; out: unknown }>()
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
    if (plotWidth(gd) >= PHONE_MAX_WIDTH) return { ...fig, config }
    // the phone's 3D figure, once per source figure: a camera the trader turned stays as it is
    let phone = phones.get(fig.data)
    if (phone === undefined || phone.layout !== fig.layout) {
      const out = surfaceForPhone(fig.data, isObj(fig.layout) ? fig.layout : {})
      phone = { layout: fig.layout, data: out.data, out: out.layout }
      phones.set(fig.data, phone)
    }
    return { ...fig, data: phone.data, layout: phone.out, config }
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
