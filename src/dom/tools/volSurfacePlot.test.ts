/**
 * @jest-environment jsdom
 */
// Vol Surface's heatmap fallback (design 7.8; ux-bar V4): the page's 3D surface figure as a 2D
// strike × expiry heatmap when 3D is off or WebGL is not there, through a fake Plotly. Plotly
// itself (and WebGL) is never loaded here.
import { adaptPlotly, type PlotlyDraw } from './plotlyTouch'
import { installSurfaceFallback, surfaceAsHeatmap, VOL_SURFACE_3D } from './volSurfacePlot'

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

test('below 768 px the heatmap puts its colorbar under the plot, with 5 strike ticks and 12 px text (V4)', () => {
  const { data, layout } = surfaceAsHeatmap(SURFACE, LAYOUT, 360)
  expect(data[0]?.colorbar).toEqual({
    ...TRACE.colorbar,
    orientation: 'h',
    y: -0.2,
    len: 1,
    thickness: 10,
  })
  expect(layout.margin).toEqual({ l: 64, r: 8, t: 8, b: 76 })
  expect(layout.xaxis).toEqual({
    title: { text: 'Strike Price', font: titleFont },
    tickfont: { ...axisFont, size: 12 },
    nticks: 5,
  })
  expect((layout.yaxis as Obj).tickfont).toEqual({ ...axisFont, size: 12 })
  expect((layout.yaxis as Obj).ticktext).toBe(LAYOUT.scene.yaxis.ticktext)
  // the desktop figure is the brief's
  expect(surfaceAsHeatmap(SURFACE, LAYOUT, 768).layout.margin).toEqual({ l: 56, r: 8, t: 8, b: 40 })
})

test('without WebGL Plotly.react gets a heatmap; with it the surface; a webglcontextlost replots as a heatmap', () => {
  const { P, react, newPlot } = fakePlotly()
  let heat = false
  const replot = installSurfaceFallback(P, () => heat)
  const gd = { clientWidth: 900 }

  P.react(gd, { data: SURFACE, layout: LAYOUT, config: CONFIG, frames: [] })
  expect(figureOf(react).data).toBe(SURFACE)
  expect(figureOf(react).layout).toBe(LAYOUT)
  expect(figureOf(react).config.modeBarButtons).toEqual([['resetCameraDefault3d']])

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
    modeBarButtons: [['resetCameraDefault3d']],
  })
  // the page's figure is as it was
  expect(CONFIG).not.toHaveProperty('modeBarButtons')
  expect(LAYOUT).not.toHaveProperty('dragmode')
})

test('a phone keeps the 3D margins the page chose and lays the heatmap out itself (V4)', () => {
  const { P, react } = fakePlotly()
  adaptPlotly(P)
  let heat = true
  installSurfaceFallback(P, () => heat)
  document.documentElement.dataset.oaTool = 'volsurface'
  try {
    const phone = { clientWidth: 360 }
    P.react(phone, { data: SURFACE, layout: LAYOUT, config: CONFIG })
    expect(figureOf(react).layout.margin).toEqual({ l: 64, r: 8, t: 8, b: 76 })
    expect((figureOf(react).data[0]?.colorbar as Obj | undefined)?.orientation).toBe('h')
    heat = false
    P.react(phone, { data: SURFACE, layout: LAYOUT, config: CONFIG })
    expect(figureOf(react).layout.margin).toBe(LAYOUT.margin)
  } finally {
    delete document.documentElement.dataset.oaTool
  }
})
