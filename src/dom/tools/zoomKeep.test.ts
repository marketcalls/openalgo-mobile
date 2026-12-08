// A trader's zoom survives the page's own redraws (0.5.1): Strategy Builder's payoff draws a new
// layout of its own on every price tick (xaxis.autorange, its uirevision), about 8 times a second
// on 8 Dec 2026, and its zoom was gone within 0.6 s. plotlyTouch.ts's draws keep it (plotlyPinch.ts).

import { ZOOM_STEP } from './plotlyPinch'
import { adaptPlotly } from './plotlyTouch'

jest.mock('plotly.js/lib/core', () => ({
  react: jest.fn(),
  newPlot: jest.fn(),
  register: jest.fn(),
}))

type Obj = Record<string, unknown>
type Axis = { range: unknown[]; _length: number; _offset: number }

/** Plotly as far as these draws reach it: an x axis whose data run 0..100 over 200 px, a draw
 *  that takes the layout it is given (the input objects Plotly writes, as it does), and relayout
 *  writing into the drawn layout as Plotly's does. */
function miniPlotly() {
  const drawn: Obj[] = []
  const relayouts: Obj[] = []
  const xaxis: Axis & Obj = {
    range: [0, 100],
    _length: 200,
    _offset: 0,
    r2l: (v: unknown) => Number(v),
    l2r: (v: number) => v,
  }
  const show = (ax: unknown) => {
    const a = (ax ?? {}) as Obj
    xaxis.range = a.autorange !== true && Array.isArray(a.range) ? [...a.range] : [0, 100]
  }
  const draw = (gd: HTMLElement & Obj, fig: { layout: Obj }) => {
    drawn.push(fig.layout)
    gd.layout = fig.layout
    gd._fullLayout = { xaxis, _size: { l: 0, t: 0, w: 200, h: 100 } }
    show(fig.layout.xaxis)
    return Promise.resolve(gd)
  }
  const relayout = (gd: HTMLElement & Obj, u: Obj) => {
    relayouts.push(u)
    const layout = gd.layout as Obj
    const x = (layout.xaxis ?? {}) as Obj
    if (u['xaxis.range'] !== undefined)
      Object.assign(x, { range: u['xaxis.range'], autorange: false })
    if (u['xaxis.autorange'] !== undefined) x.autorange = u['xaxis.autorange']
    layout.xaxis = x
    show(x)
    return Promise.resolve()
  }
  const P = { react: draw, newPlot: draw, relayout } as never
  adaptPlotly(P)
  return { P: P as { react(gd: unknown, fig: unknown): Promise<unknown> }, drawn, relayouts, xaxis }
}

const settle = () => new Promise((r) => setTimeout(r, 0))
const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)))
const press = (gd: HTMLElement, label: string) =>
  (gd.querySelector(`.oa-zoom button[aria-label="${label}"]`) as HTMLButtonElement).click()
const span = 100 / ZOOM_STEP
const ZOOMED = [50 - span / 2, 50 + span / 2]

function page() {
  const gd = document.createElement('div')
  document.body.append(gd)
  return gd
}

afterEach(() => {
  document.body.innerHTML = ''
})

test("the payoff's redraw on every tick, a new layout each time, keeps the trader's zoom", async () => {
  const { P, drawn, xaxis } = miniPlotly()
  const gd = page()
  const payoff = () => ({ xaxis: { autorange: true }, uirevision: 'NFO:NIFTY:08DEC26' })
  await P.react(gd, { data: [], layout: payoff() })
  await settle()
  press(gd, 'Zoom in')
  await frame()
  expect(xaxis.range).toEqual(ZOOMED)
  // a tick: the page draws again with a new layout of its own
  await P.react(gd, { data: [], layout: payoff() })
  expect((drawn.at(-1) as { xaxis: Obj }).xaxis).toMatchObject({ range: ZOOMED, autorange: false })
  expect(xaxis.range).toEqual(ZOOMED)
})

test('a page that passes the same layout again keeps the zoom too (GEX, Max Pain)', async () => {
  const { P, xaxis } = miniPlotly()
  const gd = page()
  const gex = { xaxis: { tickmode: 'array' } }
  await P.react(gd, { data: [], layout: gex })
  await settle()
  press(gd, 'Zoom in')
  await frame()
  await P.react(gd, { data: [], layout: gex })
  expect(xaxis.range).toEqual(ZOOMED)
})

test("reset gives the page's own view back, and its next redraw keeps it", async () => {
  const { P, relayouts, xaxis } = miniPlotly()
  const gd = page()
  // a page with an x range of its own, and one that autoranges
  const own = () => ({ xaxis: { range: [10, 90] } })
  await P.react(gd, { data: [], layout: own() })
  await settle()
  press(gd, 'Zoom in')
  await frame()
  press(gd, 'Reset zoom')
  await frame()
  expect(relayouts.at(-1)).toEqual({ 'yaxis.autorange': true, 'xaxis.range': [10, 90] })
  await P.react(gd, { data: [], layout: own() })
  expect(xaxis.range).toEqual([10, 90])

  const gd2 = page()
  const auto = () => ({ xaxis: { autorange: true } })
  await P.react(gd2, { data: [], layout: auto() })
  await settle()
  press(gd2, 'Zoom in')
  await frame()
  press(gd2, 'Reset zoom')
  await frame()
  expect(relayouts.at(-1)).toEqual({ 'yaxis.autorange': true, 'xaxis.autorange': true })
  await P.react(gd2, { data: [], layout: auto() })
  expect(xaxis.range).toEqual([0, 100])
})

test('another symbol or expiry (a new uirevision) opens on the page own view', async () => {
  const { P, xaxis } = miniPlotly()
  const gd = page()
  await P.react(gd, {
    data: [],
    layout: { xaxis: { autorange: true }, uirevision: 'NIFTY:08DEC26' },
  })
  await settle()
  press(gd, 'Zoom in')
  await frame()
  await P.react(gd, {
    data: [],
    layout: { xaxis: { autorange: true }, uirevision: 'NIFTY:15DEC26' },
  })
  expect(xaxis.range).toEqual([0, 100])
  // and a later redraw of the new one does not bring the old zoom back
  await P.react(gd, {
    data: [],
    layout: { xaxis: { autorange: true }, uirevision: 'NIFTY:15DEC26' },
  })
  expect(xaxis.range).toEqual([0, 100])
})

test("Plotly's writes into a drawn layout never reach the page's next draw", async () => {
  const { P, drawn } = miniPlotly()
  const gd = page()
  const gex = { xaxis: { tickmode: 'array' } }
  await P.react(gd, { data: [], layout: gex })
  await settle()
  press(gd, 'Zoom in')
  await frame()
  press(gd, 'Reset zoom')
  await frame()
  await P.react(gd, { data: [], layout: gex })
  // the zoom relayout wrote a range into the drawn layout; the page's own has none
  expect((drawn.at(-1) as { xaxis: Obj }).xaxis.range).toBeUndefined()
  expect(gex.xaxis).toEqual({ tickmode: 'array' })
})
