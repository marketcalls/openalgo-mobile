// Plotly on a phone (ux-bar T11-04..06): touch-safe flags for every figure, and below 768 px the
// phone figure (fonts, margins, legends, a thinned strike axis that keeps the ATM label).
import { EN_IN, PHONE_MAX_WIDTH, phoneFigure, thinTicks } from './phoneFigure'

type Obj = Record<string, unknown>

/** Freezes a fixture all the way down, so a write to the page's own figure throws. */
function deepFreeze<T>(x: T): T {
  if (typeof x === 'object' && x !== null) {
    for (const v of Object.values(x)) deepFreeze(v)
    Object.freeze(x)
  }
  return x
}

/** OI Tracker's figure (OITracker.tsx:196-318): two index bar traces, the ATM line at an index. */
function oiTracker(strikes: number[], atm: number) {
  const x = strikes.map((_, i) => i)
  const text = strikes.map(String)
  const step = Math.max(1, Math.floor(strikes.length / 15))
  const atmIndex = strikes.indexOf(atm)
  return deepFreeze({
    data: [
      { x, y: x, type: 'bar', name: 'Call Options OI (lots)', text, textposition: 'none' },
      { x, y: x, type: 'bar', name: 'Put Options OI (lots)', text, textposition: 'none' },
    ],
    layout: {
      title: { text: 'NIFTY 02DEC26 - current', font: { color: '#e0e0e0', size: 14 } },
      barmode: 'group',
      bargap: 0.15,
      hovermode: 'x unified',
      hoverlabel: { bgcolor: '#1e293b', font: { color: '#e0e0e0', size: 12 } },
      showlegend: true,
      legend: { orientation: 'h', x: 0.5, xanchor: 'center', y: -0.15, font: { size: 11 } },
      margin: { l: 70, r: 30, t: 50, b: 80 },
      xaxis: {
        tickmode: 'array',
        tickvals: x.filter((i) => i % step === 0),
        ticktext: text.filter((_, i) => i % step === 0),
        title: { text: 'Strike Price', font: { size: 12 } },
        tickfont: { size: 10 },
        tickangle: -45,
      },
      yaxis: { title: { text: 'Open Interest', font: { size: 12 } }, tickfont: { size: 10 } },
      annotations: [
        { x: atmIndex, y: 1, yref: 'paper', text: `ATM Strike ${atm}`, font: { size: 12 } },
      ],
      shapes: [{ type: 'line', x0: atmIndex, x1: atmIndex, y0: 0, y1: 1, yref: 'paper' }],
    },
  })
}

const range = (from: number, n: number, step: number) =>
  Array.from({ length: n }, (_, i) => from + i * step)

describe('phoneFigure', () => {
  test("OI Tracker's 47 bars: every strike is a tick, so a value box names any bar's strike", () => {
    const fig = oiTracker(range(23_000, 47, 50), 24_150)
    const out = phoneFigure(fig, 336).layout as Obj
    const xaxis = out.xaxis as Obj
    // Plotly's hover label for x is the tick text at x (axes.js tickText): with a thinned list a
    // bar between labels read "19", its index (re-score, 7 Dec 2026). strikeLabels.ts thins the
    // labels on screen instead.
    expect(xaxis.tickvals).toEqual(range(0, 47, 1))
    expect(xaxis.ticktext).toEqual(range(23_000, 47, 50).map(String))
    // nothing measures every label: Plotly's per-label overflow check measures them all again after
    // each one, and automargin each label's group, which over GEX's 81 strikes on two charts
    // took a first draw 6.6 s and timed out CI's e2e (run 47806030490)
    expect(xaxis.automargin).toBe(false)
    expect(xaxis.ticklabeloverflow).toBe('allow')
    // the index axis stays: the line and its label keep their x
    expect(xaxis.tickmode).toBe('array')
    expect(out.shapes).toEqual(fig.layout.shapes)
    expect((out.annotations as Obj[])[0]?.x).toBe(23)
    expect(out.bargap).toBe(0.08)
    expect(out.bargroupgap).toBe(0)
  })

  test('a chain whose strikes are 1 to 47 keeps its index axis, each index with its strike', () => {
    const fig = oiTracker(range(1, 47, 1), 9)
    const xaxis = phoneFigure(fig, 336).layout.xaxis as Obj
    expect(xaxis.tickvals).toEqual(range(0, 47, 1))
    expect((xaxis.ticktext as string[])[8]).toBe('9')
  })

  test('fonts, margins, axes and the title for a phone', () => {
    const fig = oiTracker(range(23_000, 47, 50), 24_150)
    const out = phoneFigure(fig, 360).layout as Obj
    const xaxis = out.xaxis as Obj
    const yaxis = out.yaxis as Obj
    // the x title goes (the strikes say what they are); the y title carries the unit
    expect(xaxis.title).toBeUndefined()
    expect(yaxis.title).toEqual({ text: 'Open Interest', font: { size: 12 } })
    for (const ax of [xaxis, yaxis]) {
      expect((ax.tickfont as Obj).size).toBe(12)
      expect(ax.tickangle).toBe(0)
      expect(ax.exponentformat).toBe('none')
    }
    // the strike axis's one row of labels fits the bottom margin; the y axis's grow the left
    expect(xaxis.automargin).toBe(false)
    expect(yaxis.automargin).toBe(true)
    expect((out.margin as Obj).b).toBeGreaterThanOrEqual(64)
    expect(((out.legend as Obj).font as Obj).size).toBe(12)
    expect(((out.hoverlabel as Obj).font as Obj).size).toBe(13)
    expect((out.hoverlabel as Obj).bgcolor).toBe('#1e293b')
    expect((out.annotations as Obj[])[0]?.font).toEqual({ size: 12 })
    expect(out.title).toEqual({
      text: 'NIFTY 02DEC26 - current',
      font: { color: '#e0e0e0', size: 13 },
      x: 0,
      xanchor: 'left',
      xref: 'paper',
    })
    // its legend already sits below the plot: it keeps its own bottom margin and legend y
    expect(out.margin).toEqual({ l: 48, r: 8, t: 50, b: 80 })
    expect((out.legend as Obj).y).toBe(-0.15)
    expect(out.hovermode).toBe('x unified')
  })

  test("IV Smile's numeric strike axis keeps its ticks", () => {
    const fig = deepFreeze({
      data: [{ x: [24000, 24100], y: [12, 13], type: 'scatter', name: 'Call IV' }],
      layout: {
        xaxis: { title: { text: 'Strike Price' }, tickfont: { size: 10 }, tickangle: -45 },
        legend: { y: -0.15 },
      },
    })
    const xaxis = phoneFigure(fig, 360).layout.xaxis as Obj
    expect(xaxis.tickmode).toBeUndefined()
    expect(xaxis.tickvals).toBeUndefined()
    expect(xaxis.range).toBeUndefined()
    expect(xaxis.tickangle).toBe(0)
  })

  test("Gamma Density's legend above the plot moves below it", () => {
    const fig = deepFreeze({
      data: [
        { x: [1, 2], y: [1, 2], type: 'scatter', name: 'Convexity' },
        { x: [1, 2], y: [2, 1], type: 'bar', name: 'Density' },
      ],
      layout: {
        legend: { orientation: 'h', x: 0.5, y: 1.08, font: { size: 11 } },
        margin: { l: 50, r: 20, t: 30, b: 40 },
        xaxis: { range: [1, 2], title: { text: 'Strike / Price' } },
        yaxis: { range: [0, 1.08] },
        hovermode: 'x unified',
      },
    })
    const out = phoneFigure(fig, 360).layout as Obj
    const legend = out.legend as Obj
    expect(legend.y).toBeLessThan(0)
    expect(legend.yanchor).toBe('top')
    expect(out.margin).toEqual({ l: 48, r: 8, t: 30, b: 64 })
    expect((out.xaxis as Obj).range).toEqual([1, 2])
  })

  test('a payoff-shaped figure keeps the bottom margin and legend y it derived from its height', () => {
    const fig = deepFreeze({
      data: [{ x: [1, 2], y: [1, -1], type: 'scatter', name: 'Payoff' }],
      layout: { legend: { y: -0.32 }, margin: { l: 60, r: 20, t: 20, b: 132 } },
    })
    const out = phoneFigure(fig, 360).layout as Obj
    expect((out.margin as Obj).b).toBe(132)
    expect((out.legend as Obj).y).toBe(-0.32)
    expect((out.margin as Obj).t).toBe(30)
  })

  test('one visible trace hides its legend; bars with no hovermode hover by x (MP-2)', () => {
    const fig = deepFreeze({
      data: [
        { x: [0, 1], y: [3, 4], type: 'bar', name: 'Max Pain', text: ['1', '2'] },
        { x: [0, 1], y: [1, 1], type: 'bar', visible: false },
      ],
      layout: { showlegend: true, legend: { y: -0.15 } },
    })
    const out = phoneFigure(fig, 360).layout as Obj
    expect(out.showlegend).toBe(false)
    expect(out.hovermode).toBe('x')
  })

  test('at 800 px the figure is the page own, and no input is written', () => {
    const fig = oiTracker(range(23_000, 47, 50), 24_150)
    expect(PHONE_MAX_WIDTH).toBe(768)
    expect(phoneFigure(fig, 800)).toBe(fig)
    expect(() => phoneFigure(fig, 360)).not.toThrow()
    expect(fig.layout.xaxis.tickangle).toBe(-45)
  })

  test("Vol Surface's figures are its own on a phone (ux-bar V4)", () => {
    const fig = oiTracker(range(23_000, 47, 50), 24_150)
    expect(phoneFigure(fig, 360, 'volsurface')).toBe(fig)
  })
})

describe('thinTicks', () => {
  test('evenly spaced on a grid through the first line, never more than the room', () => {
    expect(thinTicks(47, 5, [23])).toEqual([3, 13, 23, 33, 43])
    expect(thinTicks(47, 5, [])).toEqual([0, 10, 20, 30, 40])
    expect(thinTicks(3, 5, [])).toEqual([0, 1, 2])
    expect(thinTicks(0, 5, [])).toEqual([])
  })

  test('a second line takes the place of the grid labels beside it', () => {
    const t = thinTicks(47, 5, [23, 28])
    expect(t).toContain(23)
    expect(t).toContain(28)
    expect(t.length).toBeLessThanOrEqual(5)
    expect(t).toEqual([...t].sort((a, b) => a - b))
  })
})

describe('en-IN', () => {
  test('groups in lakhs and crores, as an Indian trader reads OI', () => {
    const { formatLocale } = require('d3-format') as {
      formatLocale(f: object): { format(spec: string): (n: number) => string }
    }
    const f = formatLocale(EN_IN.format).format(',')
    expect(f(123456)).toBe('1,23,456')
    expect(f(123456789)).toBe('12,34,56,789')
    expect(f(999)).toBe('999')
    expect(EN_IN).toEqual(expect.objectContaining({ moduleType: 'locale', name: 'en-IN' }))
  })
})

test("Strategy Builder's payoff keeps the bands it derived from its 440 px height (F11-03)", () => {
  // PayoffChart.tsx:330-390 at its default height: t 80, b 52 + 30, the legend under the axis band
  const fig = deepFreeze({
    data: [
      { x: [1, 2], y: [1, -1], type: 'scatter', name: 'At Expiry' },
      { x: [1, 2], y: [0, 0], type: 'scatter', name: 'T+0' },
    ],
    layout: {
      title: { text: 'Short Straddle', font: { size: 14 }, y: 0.98, yanchor: 'top' },
      margin: { l: 70, r: 30, t: 80, b: 82 },
      showlegend: true,
      legend: {
        orientation: 'h',
        x: 0.5,
        xanchor: 'center',
        y: -52 / (440 - 80 - 82),
        yanchor: 'top',
        font: { size: 11 },
      },
      xaxis: { title: { text: 'Underlying Price', font: { size: 12 } }, tickfont: { size: 10 } },
      yaxis: { title: { text: 'Profit / Loss', font: { size: 12 } }, tickfont: { size: 10 } },
    },
  })
  const out = phoneFigure(fig, 360, 'strategybuilder').layout as Obj
  expect(out.margin).toEqual({ l: 48, r: 8, t: 80, b: 82 })
  expect((out.legend as Obj).y).toBe(fig.layout.legend.y)
  expect(((out.legend as Obj).font as Obj).size).toBe(12)
  expect(((out.xaxis as Obj).tickfont as Obj).size).toBe(12)
})

describe("Strategy Builder's payoff annotations on a phone (F11-03)", () => {
  /** PayoffChart.tsx:264-305: the spot label and the σ captions share the row at y 1.06. */
  const spotLabel = {
    x: 23974.5,
    y: 1.06,
    xref: 'x',
    yref: 'paper',
    text: '<b>23974.50</b>',
    showarrow: false,
    yanchor: 'bottom',
    font: { size: 12, color: '#f59e0b' },
  }
  const caption = (x: number, text: string) => ({
    x,
    y: 1.06,
    xref: 'x',
    yref: 'paper',
    text,
    showarrow: false,
    yanchor: 'bottom',
    font: { size: 11, color: '#94a3b8' },
  })
  const watermark = { x: 1, y: 0, xref: 'paper', yref: 'paper', text: 'openalgo.in', yshift: -36 }
  const figure = (lo: number, hi: number, captions: Obj[]) =>
    deepFreeze({
      data: [{ x: [lo, hi], y: [1, -1], type: 'scatter', name: 'At Expiry' }],
      layout: { margin: { t: 80, b: 82 }, annotations: [spotLabel, ...captions, watermark] },
    })
  const annotations = (fig: { layout: unknown }) =>
    (phoneFigure(fig as Parameters<typeof phoneFigure>[0], 360, 'strategybuilder').layout as Obj)
      .annotations as Obj[]

  test("the σ captions get a row of their own on the plot's top edge, so the spot value is never printed through", () => {
    // the measured case: spot [182-245], -2σ [178-201] and +2σ [226-251] all at y 1.06
    const fig = figure(22_000, 26_000, [caption(23_602, '-2σ'), caption(24_347, '+2σ')])
    const out = annotations(fig)
    const spot = out.find((a) => a.text === spotLabel.text)
    expect(spot).toMatchObject({ y: 1.06, yanchor: 'bottom' })
    const sigmas = out.filter((a) => /σ/.test(String(a.text)))
    expect(sigmas.map((a) => [a.text, a.y, a.yanchor])).toEqual([
      ['-2σ', 1, 'bottom'],
      ['+2σ', 1, 'bottom'],
    ])
    // 12 px, at their own strikes; the watermark as it was (but for its font)
    expect(sigmas.map((a) => (a.font as Obj).size)).toEqual([12, 12])
    expect(sigmas.map((a) => a.x)).toEqual([23_602, 24_347])
    expect(out.at(-1)).toMatchObject({ text: 'openalgo.in', y: 0, yshift: -36 })
  })

  test('where a ±1σ caption would print into the ±2σ beside it, the ±1σ one gives way', () => {
    // 4000 points over 304 px: 1σ of 250 points is 19 px, less than a caption
    const tight = figure(22_000, 26_000, [
      caption(23_474, '-2σ'),
      caption(23_724, '-1σ'),
      caption(24_224, '+1σ'),
      caption(24_474, '+2σ'),
    ])
    expect(annotations(tight).map((a) => a.text)).toEqual([
      '<b>23974.50</b>',
      '-2σ',
      '+2σ',
      'openalgo.in',
    ])
    // 1σ of 600 points is 46 px: all four fit
    const wide = figure(22_000, 26_000, [
      caption(22_774, '-2σ'),
      caption(23_374, '-1σ'),
      caption(24_574, '+1σ'),
      caption(25_174, '+2σ'),
    ])
    expect(annotations(wide).map((a) => a.text)).toEqual([
      '<b>23974.50</b>',
      '-2σ',
      '-1σ',
      '+1σ',
      '+2σ',
      'openalgo.in',
    ])
  })

  test("768 px and up, and any other tool, keep the page's row", () => {
    const fig = figure(22_000, 26_000, [caption(23_602, '-2σ')])
    expect(phoneFigure(fig, 1024, 'strategybuilder')).toBe(fig)
    const other = (phoneFigure(fig, 360, 'gex').layout as Obj).annotations as Obj[]
    expect(other.find((a) => a.text === '-2σ')).toMatchObject({ y: 1.06 })
  })
})
