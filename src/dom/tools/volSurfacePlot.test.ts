/**
 * @jest-environment jsdom
 */
// Vol Surface's heatmap fallback (design 7.8; ux-bar V4): the page's 3D surface figure as a 2D
// strike × expiry heatmap when 3D is off or WebGL is not there, through a fake Plotly. Plotly
// itself (and WebGL) is never loaded here.
import { adaptPlotly, type PlotlyDraw } from './plotlyTouch'
import {
  installSurfaceFallback,
  surfaceAsHeatmap,
  surfaceForPhone,
  VOL_SURFACE_3D,
} from './volSurfacePlot'

jest.mock('plotly.js/lib/core', () => ({
  react: jest.fn(),
  newPlot: jest.fn(),
  register: jest.fn(),
}))

type Obj = Record<string, unknown>

function deepFreeze<T>(x: T): T {
  if (typeof x === 'object' && x !== null && !Object.isFrozen(x)) {
    Object.freeze(x)
    for (const v of Object.values(x)) deepFreeze(v)
  }
  return x
}

/** The page's own figure (frontend pages/VolSurface.tsx:196-283), two expiries by three strikes. */
const EXPIRIES = ['04-DEC-26', '11-DEC-26']
const axisFont = { color: '#e0e0e0', size: 10 }
const titleFont = { color: '#e0e0e0', size: 12 }
const SURFACE = deepFreeze([
  {
    type: 'surface',
    x: [24000, 24100, 24200],
    y: [0, 1],
    z: [
      [14.2, 13.1, null],
      [15.0, 14.4, 13.9],
    ],
    customdata: [EXPIRIES.map(() => EXPIRIES[0]), EXPIRIES.map(() => EXPIRIES[1])],
    colorscale: 'Viridis',
    hovertemplate: 'Strike: %{x}<br>Expiry: %{customdata}<br>IV: %{z:.2f}%<extra></extra>',
    colorbar: {
      title: { text: 'IV %', font: titleFont },
      tickfont: { color: '#e0e0e0' },
      outlinewidth: 0,
      len: 0.6,
    },
    opacity: 0.95,
  },
])
const LAYOUT = deepFreeze({
  autosize: true,
  paper_bgcolor: 'rgba(0,0,0,0)',
  plot_bgcolor: 'rgba(0,0,0,0)',
  font: { color: '#e0e0e0', family: 'system-ui, sans-serif' },
  margin: { l: 0, r: 0, t: 0, b: 0 },
  scene: {
    aspectmode: 'manual',
    aspectratio: { x: 2, y: 1.2, z: 0.8 },
    xaxis: {
      title: { text: 'Strike Price', font: titleFont },
      tickfont: axisFont,
      gridcolor: 'rgba(255,255,255,0.1)',
    },
    yaxis: {
      title: { text: 'Expiry', font: titleFont },
      tickfont: axisFont,
      tickvals: [0, 1],
      ticktext: EXPIRIES,
      gridcolor: 'rgba(255,255,255,0.1)',
    },
    zaxis: { title: { text: 'Implied Volatility', font: titleFont }, tickfont: axisFont },
    camera: { eye: { x: 1.6, y: -1.6, z: 0.7 } },
  },
  hoverlabel: { bgcolor: '#1e293b', font: { color: '#e0e0e0', size: 12 } },
  showlegend: false,
})
const CONFIG = deepFreeze({
  displayModeBar: true,
  displaylogo: false,
  modeBarButtonsToRemove: ['pan2d', 'select2d', 'lasso2d', 'autoScale2d', 'toggleSpikelines'],
  responsive: true,
})

/** A fake Plotly that records what reaches it, as the core does under the page. */
function fakePlotly() {
  const react = jest.fn()
  const newPlot = jest.fn()
  return { P: { react, newPlot } as PlotlyDraw, react, newPlot }
}
/** What react-plotly's object form (factory.js:89) handed the drawing call `n`. */
const figureOf = (calls: jest.Mock, n = -1) =>
  calls.mock.calls.at(n)?.[1] as { data: Obj[]; layout: Obj; config: Obj; frames?: unknown }
/** The page's one surface trace. */
const TRACE = SURFACE[0] as (typeof SURFACE)[number]

test('3D is the default; the fallback is a switch, not a build flag', () => {
  expect(VOL_SURFACE_3D).toBe('auto')
})

test('surfaceAsHeatmap keeps x, y, z, the expiry tick labels, colorscale and hover, and drops scene', () => {
  const { data, layout } = surfaceAsHeatmap(SURFACE, LAYOUT)
  const src = TRACE
  expect(data).toEqual([
    {
      type: 'heatmap',
      x: src.x,
      y: src.y,
      z: src.z,
      customdata: src.customdata,
      colorscale: 'Viridis',
      hovertemplate: src.hovertemplate,
      colorbar: src.colorbar,
      zsmooth: false,
    },
  ])
  // the page's arrays and colorbar, never copies of them
  expect(data[0]?.z).toBe(src.z)
  expect(data[0]?.colorbar).toBe(src.colorbar)
  expect(layout.scene).toBeUndefined()
  expect(layout.xaxis).toEqual({
    title: { text: 'Strike Price', font: titleFont },
    tickfont: axisFont,
    hoverformat: ',.2~f',
  })
  expect(layout.yaxis).toEqual({
    title: { text: 'Expiry', font: titleFont },
    tickfont: axisFont,
    tickvals: [0, 1],
    ticktext: EXPIRIES,
  })
  expect(layout.margin).toEqual({ l: 56, r: 8, t: 8, b: 40 })
  // the rest of the page's layout: its theme and hover
  for (const key of ['paper_bgcolor', 'plot_bgcolor', 'font', 'hoverlabel', 'showlegend'] as const)
    expect(layout[key]).toBe(LAYOUT[key])
})

/** The colorbar both phone figures draw: under the plot, full width, its text at least 12 px. */
const PHONE_BAR = {
  ...TRACE.colorbar,
  orientation: 'h',
  y: -0.2,
  len: 1,
  thickness: 10,
  // the page sets a colour only, which Plotly would size from the layout's font
  tickfont: { color: '#e0e0e0', size: 12 },
  title: { text: 'IV %', font: titleFont },
}

test('below 768 px the heatmap puts its colorbar under the plot, with 5 strike ticks and 12 px text (V4)', () => {
  const { data, layout } = surfaceAsHeatmap(SURFACE, LAYOUT, 360)
  expect(data[0]?.colorbar).toEqual(PHONE_BAR)
  // hover at 13 (G6)
  expect(layout.hoverlabel).toEqual({ bgcolor: '#1e293b', font: { color: '#e0e0e0', size: 13 } })
  expect(layout.margin).toEqual({ l: 64, r: 8, t: 8, b: 76 })
  // no strike title: the strikes say what the axis is, and the title would sit on the colorbar
  // a value box names the strike in full (25,400), not as the ticks' 25.4k (re-score)
  expect(layout.xaxis).toEqual({
    tickfont: { ...axisFont, size: 12 },
    nticks: 5,
    hoverformat: ',.2~f',
  })
  expect((layout.yaxis as Obj).tickfont).toEqual({ ...axisFont, size: 12 })
  expect((layout.yaxis as Obj).ticktext).toBe(LAYOUT.scene.yaxis.ticktext)
  // the desktop figure is the brief's
  expect(surfaceAsHeatmap(SURFACE, LAYOUT, 768).layout.margin).toEqual({ l: 56, r: 8, t: 8, b: 40 })
})

test('below 768 px the 3D figure keeps its scene and colours, with 12 px axis text, 5 strike ticks, 13 px hover, the camera stood back and the colorbar under the plot (G6)', () => {
  const { data, layout } = surfaceForPhone(SURFACE, LAYOUT)
  // the surface as the page made it, but for its colorbar, which is the map's
  const [trace] = data
  expect(trace).toEqual({ ...TRACE, colorbar: PHONE_BAR })
  expect(trace?.z).toBe(TRACE.z)
  expect(trace?.customdata).toBe(TRACE.customdata)
  const scene = layout.scene as Obj
  const { xaxis, yaxis, zaxis } = LAYOUT.scene
  expect(scene.xaxis).toEqual({ ...xaxis, tickfont: { ...axisFont, size: 12 }, nticks: 5 })
  expect(scene.yaxis).toEqual({ ...yaxis, tickfont: { ...axisFont, size: 12 } })
  expect((scene.yaxis as Obj).ticktext).toBe(yaxis.ticktext)
  expect(scene.zaxis).toEqual({ ...zaxis, tickfont: { ...axisFont, size: 12 } })
  // the scene's shape and rotation stay the page's (no dragmode is added); the camera looks the
  // same way from 1.6 times as far, so every label fits 360 px (the one button, last save, returns
  // there: that is the camera of the first draw; Plotly's "default" would be its own close eye)
  for (const key of ['aspectmode', 'aspectratio'] as const)
    expect(scene[key]).toBe(LAYOUT.scene[key])
  expect(scene.camera).toEqual({ eye: { x: 2.56, y: -2.56, z: 1.12 } })
  expect(LAYOUT.scene.camera.eye).toEqual({ x: 1.6, y: -1.6, z: 0.7 })
  expect(scene).not.toHaveProperty('dragmode')
  expect(layout).not.toHaveProperty('dragmode')
  // room under the scene for the colorbar; the page's sides and top
  expect(layout.margin).toEqual({ l: 0, r: 0, t: 0, b: 76 })
  expect(layout.hoverlabel).toEqual({ bgcolor: '#1e293b', font: { color: '#e0e0e0', size: 13 } })
  for (const key of ['paper_bgcolor', 'plot_bgcolor', 'font', 'showlegend'] as const)
    expect(layout[key]).toBe(LAYOUT[key])
  // a page with no camera of its own keeps Plotly's default
  const { camera: _camera, ...noCamera } = LAYOUT.scene
  expect(surfaceForPhone(SURFACE, { ...LAYOUT, scene: noCamera }).layout.scene).not.toHaveProperty(
    'camera',
  )
  // nothing in the figure is below 12 px
  const sizes: number[] = []
  const walk = (x: unknown, key = '') => {
    if (typeof x === 'number' && key === 'size') sizes.push(x)
    else if (typeof x === 'object' && x !== null) for (const [k, v] of Object.entries(x)) walk(v, k)
  }
  walk({ data, layout })
  expect(sizes.length).toBeGreaterThan(5)
  expect(Math.min(...sizes)).toBeGreaterThanOrEqual(12)
})

test('without WebGL Plotly.react gets a heatmap; with it the surface; a webglcontextlost replots as a heatmap', () => {
  const { P, react, newPlot } = fakePlotly()
  let heat = false
  const replot = installSurfaceFallback(P, () => heat)
  const gd = { clientWidth: 900 }

  P.react(gd, { data: SURFACE, layout: LAYOUT, config: CONFIG, frames: [] })
  expect(figureOf(react).data).toBe(SURFACE)
  expect(figureOf(react).layout).toBe(LAYOUT)
  expect(figureOf(react).config.modeBarButtons).toEqual([['resetCameraLastSave3d']])

  // the context is lost: the same figure again, drawn as a heatmap on the same element
  heat = true
  replot()
  expect(react).toHaveBeenCalledTimes(2)
  expect(react.mock.calls[1]?.[0]).toBe(gd)
  expect(figureOf(react).data[0]?.type).toBe('heatmap')
  expect(figureOf(react).layout.scene).toBeUndefined()
  expect(figureOf(react).config.modeBarButtons).toBeUndefined()
  expect(figureOf(react).frames).toEqual([])

  // Plotly's positional form, and a figure with no surface, which passes as it is
  P.newPlot(gd, SURFACE, LAYOUT, CONFIG)
  expect((newPlot.mock.calls[0]?.[1] as Obj[] | undefined)?.[0]?.type).toBe('heatmap')
  const bars = deepFreeze([{ type: 'bar', x: [1], y: [2] }])
  P.react(gd, { data: bars, layout: LAYOUT, config: CONFIG })
  expect(figureOf(react).data).toBe(bars)
  expect(figureOf(react).layout).toBe(LAYOUT)
  expect(figureOf(react).config).toBe(CONFIG)

  // the same figure again gives Plotly the same objects (its diff then sees nothing new)
  P.react(gd, { data: SURFACE, layout: LAYOUT, config: CONFIG })
  const first = figureOf(react)
  P.react(gd, { data: SURFACE, layout: LAYOUT, config: CONFIG })
  expect(figureOf(react).layout).toBe(first.layout)
  expect(figureOf(react).data).toBe(first.data)

  // with nothing drawn yet, replot draws nothing
  const fresh = fakePlotly()
  installSurfaceFallback(fresh.P, () => true)()
  expect(fresh.react).not.toHaveBeenCalled()
})

test('the heatmap figure has dragmode false and scrollZoom false; the 3D figure has scrollZoom false and no scene.dragmode', () => {
  // the order VolSurfaceDom gives them: plotlyTouch first, so the fallback wraps adaptPlotly
  const { P, react } = fakePlotly()
  adaptPlotly(P)
  let heat = true
  installSurfaceFallback(P, () => heat)
  const gd = { clientWidth: 900 }

  P.react(gd, { data: SURFACE, layout: LAYOUT, config: CONFIG })
  const map = figureOf(react)
  expect(map.data[0]?.type).toBe('heatmap')
  expect(map.layout.dragmode).toBe(false)
  expect(map.config).toMatchObject({ scrollZoom: false, displayModeBar: false, doubleClick: false })

  heat = false
  P.react(gd, { data: SURFACE, layout: LAYOUT, config: CONFIG })
  const surface = figureOf(react)
  expect(surface.data).toBe(SURFACE)
  // rotation stays the scene's own: no dragmode on the layout (a false one would be the scene's
  // default, plotly gl3d layout/defaults.js:112) and none on the scene
  expect(surface.layout.dragmode).toBeUndefined()
  expect((surface.layout.scene as Obj).dragmode).toBeUndefined()
  expect(surface.layout.scene).toBe(LAYOUT.scene)
  // one mode bar button, reset camera, through adaptPlotly's scene exception (V4)
  expect(surface.config).toMatchObject({
    scrollZoom: false,
    displayModeBar: true,
    modeBarButtons: [['resetCameraLastSave3d']],
  })
  // the page's figure is as it was
  expect(CONFIG).not.toHaveProperty('modeBarButtons')
  expect(LAYOUT).not.toHaveProperty('dragmode')
})

test("a phone gets both figures laid out for it, the same objects for the same figure; 768 px and up the page's own (V4, G6)", () => {
  const { P, react, newPlot } = fakePlotly()
  adaptPlotly(P)
  let heat = true
  installSurfaceFallback(P, () => heat)
  document.documentElement.dataset.oaTool = 'volsurface'
  try {
    const phone = { clientWidth: 360 }
    P.react(phone, { data: SURFACE, layout: LAYOUT, config: CONFIG })
    // the heatmap's own 8 px top, and the zoom buttons' band over it (plotlyTouch.ts)
    expect(figureOf(react).layout.margin).toEqual({ l: 64, r: 8, t: 48, b: 76 })
    expect((figureOf(react).data[0]?.colorbar as Obj | undefined)?.orientation).toBe('h')
    heat = false
    P.react(phone, { data: SURFACE, layout: LAYOUT, config: CONFIG })
    const surface = figureOf(react)
    expect(surface.data[0]?.type).toBe('surface')
    expect(surface.data[0]?.colorbar).toEqual(PHONE_BAR)
    expect(surface.layout.margin).toEqual({ l: 0, r: 0, t: 0, b: 76 })
    expect(((surface.layout.scene as Obj).xaxis as Obj).tickfont).toEqual({ ...axisFont, size: 12 })
    // still the 3D touch settings: rotation, one mode bar button, no scroll zoom
    expect(surface.layout.dragmode).toBeUndefined()
    expect((surface.layout.scene as Obj).dragmode).toBeUndefined()
    expect(surface.config).toMatchObject({
      scrollZoom: false,
      displayModeBar: true,
      modeBarButtons: [['resetCameraLastSave3d']],
    })
    // the same figure again: the same objects, so Plotly's diff sees nothing new (and a camera
    // the trader turned stays where it is)
    P.react(phone, { data: SURFACE, layout: LAYOUT, config: CONFIG })
    expect(figureOf(react).layout).toBe(surface.layout)
    expect(figureOf(react).data).toBe(surface.data)
    // Plotly's positional form gets the same
    P.newPlot(phone, SURFACE, LAYOUT, CONFIG)
    const [, data, layout] = newPlot.mock.calls.at(-1) as [unknown, Obj[], Obj]
    expect(data[0]?.colorbar).toEqual(PHONE_BAR)
    expect(layout.margin).toEqual({ l: 0, r: 0, t: 0, b: 76 })
    // a tablet draws the page's own figure
    const tablet = { clientWidth: 800 }
    P.react(tablet, { data: SURFACE, layout: LAYOUT, config: CONFIG })
    expect(figureOf(react).data).toBe(SURFACE)
    expect(figureOf(react).layout.scene).toBe(LAYOUT.scene)
  } finally {
    delete document.documentElement.dataset.oaTool
  }
})

test("the 3D mode bar's one button returns the camera to the phone's stood-back view, not Plotly's close default (V4)", () => {
  // Plotly's own handler (plotly.js 3.3.1 components/modebar/buttons.js), clicked as the mode bar
  // clicks it, on a scene whose first draw had the phone camera (gl3d/index.js keeps that camera as
  // the scene's viewInitial) and which the trader has since turned
  const buttons = require('plotly.js/src/components/modebar/buttons') as Record<
    string,
    { attr: string; click(gd: unknown, ev: unknown): void }
  >
  const Registry = require('plotly.js/src/registry') as {
    call(name: string, ...a: unknown[]): void
  }
  const relayout = jest.spyOn(Registry, 'call').mockImplementation(() => undefined)
  try {
    const drawn = (surfaceForPhone(SURFACE, LAYOUT).layout.scene as Obj).camera as {
      eye: Obj
    }
    const viewInitial = {
      up: { x: 0, y: 0, z: 1 },
      eye: drawn.eye,
      center: { x: 0, y: 0, z: 0 },
      aspectratio: { x: 1, y: 1, z: 0.6 },
      aspectmode: 'manual',
    }
    const gd = {
      _fullLayout: { _subplots: { gl3d: ['scene'] }, scene: { _scene: { viewInitial } } },
    }
    const [name] = installSurfaceFallbackButtons()[0] ?? []
    expect(name).toBe('resetCameraLastSave3d')
    const button = buttons[name as string]
    button?.click(gd, { currentTarget: { getAttribute: () => button.attr } })
    expect(relayout).toHaveBeenCalledWith(
      '_guiRelayout',
      gd,
      expect.objectContaining({ 'scene.camera.eye': { x: 2.56, y: -2.56, z: 1.12 } }),
    )
  } finally {
    relayout.mockRestore()
  }
})

/** The mode bar buttons the fallback gives a 3D figure on a phone. */
function installSurfaceFallbackButtons(): unknown[][] {
  const react = jest.fn()
  const P = { react, newPlot: jest.fn() }
  installSurfaceFallback(P, () => false)
  P.react({ clientWidth: 360 }, { data: SURFACE, layout: LAYOUT, config: {} })
  const call = react.mock.calls[0] as [unknown, { config: { modeBarButtons: unknown[][] } }]
  return call[1].config.modeBarButtons
}
