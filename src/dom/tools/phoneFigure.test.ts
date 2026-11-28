// Plotly on a phone (ux-bar T11-04..06): touch-safe flags for every figure, and below 768 px the
// phone figure (fonts, margins, legends, a thinned strike axis that keeps the ATM label).
import {
  candleTicks,
  EN_IN,
  PHONE_MAX_WIDTH,
  phoneFigure,
  roundMark,
  thinTicks,
} from './phoneFigure'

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
  test("OI Tracker's 47 bars at 336 px: at most 6 strike labels, the ATM strike among them", () => {
    const fig = oiTracker(range(23_000, 47, 50), 24_150)
    const out = phoneFigure(fig, 336).layout as Obj
    const xaxis = out.xaxis as Obj
    const vals = xaxis.tickvals as number[]
    expect(vals.length).toBeLessThanOrEqual(6)
    expect(vals.length).toBeGreaterThanOrEqual(4)
    expect(vals).toContain(23)
    expect(xaxis.ticktext).toEqual(vals.map((i) => String(23_000 + i * 50)))
    expect(xaxis.ticktext).toContain('24150')
    // the index axis stays: the line and its label keep their x
    expect(xaxis.tickmode).toBe('array')
    expect(out.shapes).toEqual(fig.layout.shapes)
    expect((out.annotations as Obj[])[0]?.x).toBe(23)
    // evenly spaced, in order
    const gaps = vals.slice(1).map((v, i) => v - (vals[i] as number))
    expect(new Set(gaps).size).toBe(1)
    expect(out.bargap).toBe(0.08)
    expect(out.bargroupgap).toBe(0)
  })

  test('a chain whose strikes are 1 to 47 keeps its index axis and the ATM label too', () => {
    const fig = oiTracker(range(1, 47, 1), 9)
    const xaxis = phoneFigure(fig, 336).layout.xaxis as Obj
    expect(xaxis.tickvals).toContain(8)
    expect(xaxis.ticktext).toContain('9')
    expect((xaxis.ticktext as string[]).length).toBeLessThanOrEqual(6)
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
      expect(ax.automargin).toBe(true)
    }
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

describe('OI Profile below 768 px (ux-bar F11-05)', () => {
  /** OI Profile's figure (OIProfile.tsx:264-468): candles, then CE/PE OI and their day change on
   *  two more x axes sharing the strike axis, an ATM line across the paper. */
  // three sessions of 20 candles, labelled as the page labels them (formatCandleTime: "dd-Mon HH:MM")
  const times = Array.from(
    { length: 60 },
    (_, i) =>
      `${25 + Math.floor(i / 20)}-Nov ${String(9 + ((i % 20) >> 2)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`,
  )
  const strikes = [24300, 24400, 24500, 24600, 24700]
  const font = (size: number) => ({ color: '#e0e0e0', size })
  const fig = deepFreeze({
    data: [
      {
        x: times,
        open: [1],
        high: [1],
        low: [1],
        close: [1],
        type: 'candlestick',
        xaxis: 'x',
        yaxis: 'y',
      },
      {
        y: strikes,
        x: [1, 2, 3, 2, 1],
        type: 'bar',
        orientation: 'h',
        marker: { color: '#22c55e' },
        xaxis: 'x2',
        yaxis: 'y',
      },
      {
        y: strikes,
        x: [-1, -2, -3, -2, -1],
        type: 'bar',
        orientation: 'h',
        marker: { color: '#ef4444' },
        xaxis: 'x2',
        yaxis: 'y',
      },
      { y: strikes, x: [1, 0, -1, 0, 1], type: 'bar', orientation: 'h', xaxis: 'x3', yaxis: 'y' },
    ],
    layout: {
      title: { text: 'NIFTY 02DEC26 - Futures with OI Profile', font: font(14) },
      barmode: 'overlay',
      showlegend: false,
      margin: { l: 60, r: 30, t: 50, b: 60 },
      xaxis: {
        domain: [0, 0.48],
        type: 'category',
        tickmode: 'array',
        tickvals: times.filter((_, i) => i % 6 === 0),
        tickfont: font(9),
        title: { text: 'Time', font: font(11) },
        rangeslider: { visible: false },
      },
      xaxis2: {
        domain: [0.5, 0.74],
        anchor: 'y',
        tickfont: font(9),
        title: { text: 'CE <-> PE OI', font: font(11) },
      },
      xaxis3: {
        domain: [0.76, 1],
        anchor: 'y',
        tickfont: font(9),
        title: { text: 'CE <-> PE Change (D)', font: font(11) },
      },
      yaxis: { title: { text: 'Price / Strike', font: font(11) }, tickfont: font(10) },
      shapes: [
        {
          type: 'line',
          x0: 0,
          x1: 1,
          xref: 'paper',
          y0: 24500,
          y1: 24500,
          line: { color: '#f59e0b', dash: 'dash' },
        },
      ],
      annotations: [
        { x: 0, xref: 'paper', y: 24500, text: 'ATM 24500', showarrow: false, font: font(11) },
      ],
    },
  })

  test('three columns fit 360 px: no title, tight margins, two short date ticks, two short OI ticks per column, short column titles (F11-05)', () => {
    const out = phoneFigure(fig, 360, 'oiprofile').layout as Obj
    const axis = (k: string) => out[k] as Obj
    expect(out.title).toEqual({ text: '' })
    expect(out.margin).toEqual({ l: 48, r: 6, t: 12, b: 40 })
    expect(axis('xaxis').domain).toEqual([0, 0.46])
    expect(axis('xaxis2').domain).toEqual([0.49, 0.735])
    expect(axis('xaxis3').domain).toEqual([0.755, 1])
    // the second and the last session's first candle, named by their day: three 78 px
    // "25-Nov 09:15" labels once shared the candles' 109 px
    expect(axis('xaxis').tickvals).toEqual(['26-Nov 09:00', '27-Nov 09:00'])
    expect(axis('xaxis').ticktext).toEqual(['26 Nov', '27 Nov'])
    expect(axis('xaxis').tickangle).toBe(0)
    expect((axis('xaxis2').title as Obj).text).toBe('OI')
    expect((axis('xaxis3').title as Obj).text).toBe('Day chg')
    // 0, where PE meets CE, and one round CE-side mark, in SI ("1M", not "1,000,000"): the
    // "−1,000,000 0 1,000,000" labels of two columns once ran into each other and the dates
    expect(axis('xaxis2')).toMatchObject({ tickmode: 'array', tickvals: [0, 3], tickformat: '~s' })
    expect(axis('xaxis3')).toMatchObject({ tickmode: 'array', tickvals: [0, 1], tickformat: '~s' })
    expect((axis('xaxis2').title as Obj).font).toEqual(font(12))
    expect(axis('yaxis').title).toBeUndefined()
    // ticks at 12 px; data, colours and the ATM line as the page drew them
    expect(axis('xaxis2').tickfont).toEqual(font(12))
    expect(out.shapes).toBe(fig.layout.shapes)
    expect(phoneFigure(fig, 360, 'oiprofile').data).toBe(fig.data)
  })

  test('at 1024 px, and for any other tool, the figure is not OI Profile shaped', () => {
    expect(phoneFigure(fig, 1024, 'oiprofile')).toBe(fig)
    const other = phoneFigure(fig, 360, 'gex').layout as Obj
    expect((other.margin as Obj).r).toBe(8)
    expect((other.xaxis as Obj).domain).toEqual([0, 0.48])
  })

  test("Vol Surface's figures are its own on a phone (ux-bar V4)", () => {
    expect(phoneFigure(fig, 360, 'volsurface')).toBe(fig)
  })

  test("a column with no CE side keeps two automatic SI ticks; labels that are not the page's keep the first, middle and last", () => {
    const [candles, ...bars] = fig.data
    const odd = {
      ...fig,
      data: [
        { ...candles, x: fig.layout.xaxis.tickvals.map((_, i) => `bar ${i}`) },
        ...bars.map((b) => ({ ...b, x: (b.x as number[]).map((v) => -Math.abs(v)) })),
      ],
    }
    const out = phoneFigure(odd, 360, 'oiprofile').layout as Obj
    const ticks = fig.layout.xaxis.tickvals
    expect((out.xaxis as Obj).tickvals).toEqual([
      ticks[0],
      ticks[Math.floor((ticks.length - 1) / 2)],
      ticks.at(-1),
    ])
    expect(out.xaxis2).toMatchObject({ nticks: 2, tickformat: '~s' })
    expect(out.xaxis2).not.toHaveProperty('tickvals')
  })
})

describe('candleTicks and roundMark (OI Profile on a phone)', () => {
  const session = (day: string, n: number) =>
    Array.from(
      { length: n },
      (_, i) =>
        `${day} ${String(9 + (i >> 2)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`,
    )

  test('several sessions: where the second and the last start, by day; two: both starts; one: two times', () => {
    const five = ['23-Nov', '24-Nov', '25-Nov', '26-Nov', '27-Nov'].flatMap((d) => session(d, 8))
    expect(candleTicks(five)).toEqual({
      tickvals: ['24-Nov 09:00', '27-Nov 09:00'],
      ticktext: ['24 Nov', '27 Nov'],
    })
    expect(candleTicks([...session('26-Nov', 8), ...session('27-Nov', 8)])).toEqual({
      tickvals: ['26-Nov 09:00', '27-Nov 09:00'],
      ticktext: ['26 Nov', '27 Nov'],
    })
    // one session of 9 candles: a quarter from each end
    expect(candleTicks(session('27-Nov', 9))).toEqual({
      tickvals: ['27-Nov 09:30', '27-Nov 10:30'],
      ticktext: ['09:30', '10:30'],
    })
    expect(candleTicks(['27-Nov 09:15'])).toBeNull()
    expect(candleTicks(['27-Nov 09:15', 1700000000])).toBeNull()
  })

  test('roundMark: the largest 1, 1.5, 2, 2.5, 3, 4, 5, 6 or 8 times a power of ten at or under the value', () => {
    expect(roundMark(1_451_385)).toBe(1_000_000)
    expect(roundMark(1_900_000)).toBe(1_500_000)
    expect(roundMark(2_000_000)).toBe(2_000_000)
    expect(roundMark(97_000)).toBe(80_000)
    expect(roundMark(3)).toBe(3)
    expect(roundMark(0)).toBeNull()
    expect(roundMark(-5)).toBeNull()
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
