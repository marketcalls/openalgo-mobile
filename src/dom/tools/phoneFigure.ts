// A web Plotly figure made readable on a phone (ux-bar T11-05): the web lays its charts out for a
// desktop card, with 10-11 px ticks, a 45° strike axis and wide margins. Below 768 px the layout is
// copied and adjusted; the page's own objects are never written. Data and shapes are kept, so an
// ATM or Max Pain line stays at its index and is always labelled.

export const PHONE_MAX_WIDTH = 768
/** The room one strike label takes on the axis, in px. */
const LABEL_PX = 56
const MARGIN = { l: 48, r: 8 } as const
const MIN_TOP = 30
const PHONE_BOTTOM = 64
const MIN_FONT = 12
const HOVER_FONT = 13
const TITLE_FONT = 13
/** Where a legend from above the plot goes: below it. */
const LEGEND_BELOW = -0.15
const AXIS = /^[xy]axis\d*$/

/** Plotly's en-IN locale: lakh and crore grouping for every `,` number format (hover text). */
export const EN_IN = {
  moduleType: 'locale',
  name: 'en-IN',
  dictionary: {},
  format: {
    decimal: '.',
    thousands: ',',
    // d3-format cycles this list from the right: 3 digits, then 2s (enough for 17 digits)
    grouping: [3, 2, 2, 2, 2, 2, 2, 2],
    currency: ['₹', ''],
  },
} as const

type Obj = Record<string, unknown>
export type Figure = { data?: unknown; layout?: unknown; config?: unknown; frames?: unknown }

const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x)
const objOf = (x: unknown): Obj => (isObj(x) ? x : {})
const num = (x: unknown): number | undefined => (typeof x === 'number' ? x : undefined)

/** `font` with its size at least `min` (Plotly's default size is 12). */
const atLeast = (font: unknown, min: number): Obj => {
  const f = objOf(font)
  return { ...f, size: Math.max(num(f.size) ?? MIN_FONT, min) }
}
const sized = (font: unknown, size: number): Obj => ({ ...objOf(font), size })

/** Strike labels for an index axis of `n` bars: at most `max`, evenly spaced on a grid through the
 *  first line's index, and every line's index among them. */
export function thinTicks(n: number, max: number, lines: number[]): number[] {
  if (n <= 0) return []
  const required = [...new Set(lines.filter((i) => Number.isInteger(i) && i >= 0 && i < n))].sort(
    (a, b) => a - b,
  )
  const room = Math.max(1, max)
  const step = Math.max(1, Math.ceil(n / room))
  const grid: number[] = []
  for (let i = (required[0] ?? 0) % step; i < n; i += step) {
    // a line's own label takes the place of the grid labels within half a step of it
    if (required.some((r) => r !== i && Math.abs(r - i) <= step / 2)) continue
    grid.push(i)
  }
  const out = new Set([...required, ...grid])
  // a second line can leave one label too many: drop grid labels from the far end
  const extra = [...grid].reverse()
  while (out.size > Math.max(room, required.length) && extra.length > 0) {
    out.delete(extra.shift() as number)
  }
  return [...out].sort((a, b) => a - b)
}

/** An index bar chart (OI Tracker, OI Range, Max Pain, GEX): x is 0..n-1 and `text` the strikes. */
function indexBars(data: unknown, xaxis: Obj): { n: number; labels: string[] } | null {
  if (xaxis.tickmode !== 'array' || !Array.isArray(data)) return null
  for (const t of data) {
    if (!isObj(t) || t.type !== 'bar' || !Array.isArray(t.x) || !Array.isArray(t.text)) continue
    const x = t.x as unknown[]
    if (x.length === 0 || t.text.length !== x.length || !x.every((v, i) => v === i)) continue
    return { n: x.length, labels: (t.text as unknown[]).map(String) }
  }
  return null
}

/** The vertical lines drawn at an x-axis index (the ATM and Max Pain strikes). */
function lineIndexes(shapes: unknown): number[] {
  if (!Array.isArray(shapes)) return []
  return shapes.flatMap((s) => {
    if (!isObj(s) || s.type !== 'line' || s.x0 !== s.x1 || (s.xref ?? 'x') !== 'x') return []
    return typeof s.x0 === 'number' ? [s.x0] : []
  })
}

function phoneAxis(key: string, axis: unknown): Obj {
  const { title, ...rest } = objOf(axis)
  const out: Obj = {
    ...rest,
    tickfont: atLeast(rest.tickfont, MIN_FONT),
    exponentformat: 'none',
    tickangle: 0,
    automargin: true,
  }
  // The strikes say what the x axis is; a y title carries its unit and stays.
  if (key.startsWith('y') && title !== undefined) {
    out.title =
      isObj(title) && isObj(title.font) ? { ...title, font: atLeast(title.font, MIN_FONT) } : title
  }
  return out
}

/** A plot's width: its element's (`gd` or its id), or the window's before it is laid out. */
export function plotWidth(gd: unknown): number {
  const el = typeof gd === 'string' ? document.getElementById(gd) : gd
  const w =
    typeof el === 'object' && el !== null ? (el as { clientWidth?: unknown }).clientWidth : 0
  return typeof w === 'number' && w > 0 ? w : window.innerWidth
}

/** Tools whose figures are laid out for the phone before they get here: Vol Surface's heatmap and
 *  3D scene are volSurfacePlot.ts's (ux-bar V4, G6), which knows the scene's axes and colorbar. */
const OWN_LAYOUT = new Set(['volsurface'])

/** OI Profile's three columns at 360 px (ux-bar F11-05): candles, OI and its day change. Each
 *  column is about 120 px (candles) or 65 px (OI) wide, so the candles get two short date labels
 *  and each OI column two short numbers: 0, where PE meets CE, and one CE-side mark ("1.5M"). */
const OI_PROFILE = {
  margin: { l: 48, r: 6, t: 12, b: 40 },
  domains: { xaxis: [0, 0.46], xaxis2: [0.49, 0.735], xaxis3: [0.755, 1] },
  titles: { xaxis2: 'OI', xaxis3: 'Day chg' },
  nticks: 2,
  tickformat: '~s',
} as const
/** The page's candle label (OIProfile.tsx formatCandleTime): "23-Nov 09:15". */
const CANDLE_LABEL = /^(\S+) (\d{1,2}:\d{2})$/
/** The round marks an OI column's CE side may carry, per power of ten. */
const MARKS = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8] as const

/**
 * Two labels for the candles' time axis, short enough for its width: where the second and the last
 * day start ("24 Nov", "27 Nov"; two days: both starts), or, within one day, two times a quarter
 * from each end. Null when the categories are not the page's "date time" labels.
 */
export function candleTicks(
  times: readonly unknown[],
): { tickvals: string[]; ticktext: string[] } | null {
  const parts = times.map((t) => (typeof t === 'string' ? CANDLE_LABEL.exec(t) : null))
  if (parts.length < 2 || parts.some((m) => m === null)) return null
  const day = (i: number) => (parts[i] as RegExpExecArray)[1] as string
  const starts = parts.flatMap((_, i) => (i === 0 || day(i) !== day(i - 1) ? [i] : []))
  const last = times.length - 1
  const picks =
    starts.length > 2
      ? [starts[1] as number, starts.at(-1) as number]
      : starts.length === 2
        ? starts
        : [Math.round(last / 4), Math.round((3 * last) / 4)]
  const label = (i: number) =>
    starts.length > 1 ? day(i).replace('-', ' ') : ((parts[i] as RegExpExecArray)[2] as string)
  return { tickvals: picks.map((i) => times[i] as string), ticktext: picks.map(label) }
}

/** The largest round mark at or under `max` (1, 1.5, 2, 2.5, 3, 4, 5, 6 or 8 times a power of ten). */
export function roundMark(max: number): number | null {
  if (!(max > 0) || !Number.isFinite(max)) return null
  const pow = 10 ** Math.floor(Math.log10(max))
  const m = [...MARKS].reverse().find((k) => k * pow <= max * (1 + 1e-9)) ?? 1
  return m * pow
}

/** The largest value the traces on x axis `ref` ("x2") reach on their positive side. */
function maxOn(data: unknown, ref: string): number {
  if (!Array.isArray(data)) return 0
  let max = 0
  for (const t of data) {
    if (!isObj(t) || t.xaxis !== ref || !Array.isArray(t.x)) continue
    for (const v of t.x) if (typeof v === 'number' && v > max) max = v
  }
  return max
}

/** The OI Profile phone layout over the generic one: no title, tight margins, the candles' time
 *  axis cut to two short labels, each OI column marked at 0 and one round CE-side value in SI
 *  ("1.5M"), short column titles, no strike title. */
function oiProfileLayout(layout: Obj, src: Obj, data: unknown): void {
  layout.title = { text: '' }
  layout.margin = { ...OI_PROFILE.margin }
  const x = objOf(layout.xaxis)
  const ticks = Array.isArray(x.tickvals) ? x.tickvals : null
  const candles = Array.isArray(data)
    ? data.find((t) => isObj(t) && t.type === 'candlestick' && Array.isArray(t.x))
    : undefined
  const short = isObj(candles) ? candleTicks(candles.x as unknown[]) : null
  layout.xaxis = {
    ...x,
    domain: [...OI_PROFILE.domains.xaxis],
    tickangle: 0,
    ...(short
      ? short
      : ticks && ticks.length > 3
        ? { tickvals: [ticks[0], ticks[Math.floor((ticks.length - 1) / 2)], ticks.at(-1)] }
        : {}),
  }
  for (const key of ['xaxis2', 'xaxis3'] as const) {
    const pageTitle = objOf(objOf(src[key]).title)
    const mark = roundMark(maxOn(data, key.replace('axis', '')))
    layout[key] = {
      ...objOf(layout[key]),
      domain: [...OI_PROFILE.domains[key]],
      title: { text: OI_PROFILE.titles[key], font: atLeast(pageTitle.font, MIN_FONT) },
      tickformat: OI_PROFILE.tickformat,
      ...(mark === null
        ? { nticks: OI_PROFILE.nticks }
        : { tickmode: 'array', tickvals: [0, mark] }),
    }
  }
  const { title: _strike, ...yaxis } = objOf(layout.yaxis)
  layout.yaxis = yaxis
}

/** A payoff σ caption (PayoffChart.tsx: "-2σ" … "+2σ" on the spot label's row). */
const SIGMA = /^[-+][12]σ$/
/** The room a 12 px σ caption takes on its row, with a gap, in px. */
const SIGMA_PX = 28

/**
 * Strategy Builder's payoff on a phone (ux-bar F11-03): the σ captions leave the spot label's row
 * for one of their own, on the plot's top edge, so the spot value is never printed through; where
 * the plot is too narrow for two neighbouring captions, the ±1σ one gives way to the ±2σ (its dotted
 * boundary is still drawn, as the page does near the spot). The bands, margins and legend stay the
 * page's.
 */
function payoffLayout(layout: Obj, data: unknown, width: number): void {
  if (!Array.isArray(layout.annotations)) return
  const isSigma = (a: unknown): a is Obj =>
    isObj(a) && typeof a.text === 'string' && SIGMA.test(a.text) && typeof a.x === 'number'
  const xs = (Array.isArray(data) ? data : []).flatMap((t) =>
    isObj(t) && Array.isArray(t.x) ? t.x.filter((v): v is number => typeof v === 'number') : [],
  )
  const lo = Math.min(...xs)
  const hi = Math.max(...xs)
  const room = width - MARGIN.l - MARGIN.r
  const px = (x: number) => (hi > lo ? ((x - lo) / (hi - lo)) * room : 0)
  const dropped = new Set<unknown>()
  if (hi > lo) {
    const kept: number[] = []
    const outerFirst = layout.annotations
      .filter(isSigma)
      .sort((a, b) => Number(String(b.text).includes('2')) - Number(String(a.text).includes('2')))
    for (const a of outerFirst) {
      const at = px(a.x as number)
      if (kept.some((k) => Math.abs(k - at) < SIGMA_PX)) dropped.add(a)
      else kept.push(at)
    }
  }
  layout.annotations = layout.annotations
    .filter((a) => !dropped.has(a))
    .map((a) => (isSigma(a) ? { ...a, y: 1, yanchor: 'bottom' } : a))
}

/**
 * The figure for a plot `width` px wide: the page's own at 768 px and up, else a phone copy.
 * `tool` is the page's tool id (data-oa-tool), for the tools with a phone layout of their own.
 */
export function phoneFigure<F extends Figure>(fig: F, width: number, tool = ''): F {
  if (width >= PHONE_MAX_WIDTH || OWN_LAYOUT.has(tool)) return fig
  const src = objOf(fig.layout)
  const layout: Obj = { ...src }

  for (const key of Object.keys(src)) {
    if (AXIS.test(key)) layout[key] = phoneAxis(key, src[key])
  }

  const legend = isObj(src.legend) ? src.legend : null
  const legendBelow = (num(legend?.y) ?? 0) < 0
  if (legend) {
    const moved = (num(legend.y) ?? 0) > 1
    layout.legend = {
      ...legend,
      font: atLeast(legend.font, MIN_FONT),
      ...(moved ? { y: LEGEND_BELOW, yanchor: 'top' } : {}),
    }
  }

  const margin = objOf(src.margin)
  layout.margin = {
    ...margin,
    ...MARGIN,
    t: Math.max(num(margin.t) ?? MIN_TOP, MIN_TOP),
    // a legend already below the plot sized its own bottom margin (plan F's payoff from its height)
    ...(legendBelow ? {} : { b: PHONE_BOTTOM }),
  }

  if (Array.isArray(src.annotations)) {
    layout.annotations = src.annotations.map((a) =>
      isObj(a) ? { ...a, font: atLeast(a.font, MIN_FONT) } : a,
    )
  }
  if (src.hoverlabel !== undefined) {
    const hl = objOf(src.hoverlabel)
    layout.hoverlabel = { ...hl, font: sized(hl.font, HOVER_FONT) }
  }
  if (src.title !== undefined) {
    const t = typeof src.title === 'string' ? { text: src.title } : objOf(src.title)
    layout.title = { ...t, font: sized(t.font, TITLE_FONT), x: 0, xanchor: 'left', xref: 'paper' }
  }

  const xaxis = isObj(layout.xaxis) ? layout.xaxis : null
  const bars = xaxis ? indexBars(fig.data, xaxis) : null
  if (xaxis && bars) {
    const plotWidth = width - MARGIN.l - MARGIN.r
    const ticks = thinTicks(bars.n, Math.floor(plotWidth / LABEL_PX), lineIndexes(src.shapes))
    layout.xaxis = { ...xaxis, tickvals: ticks, ticktext: ticks.map((i) => bars.labels[i]) }
    layout.bargap = 0.08
    layout.bargroupgap = 0
  }

  const traces = Array.isArray(fig.data) ? fig.data.filter(isObj) : []
  const visible = traces.filter((t) => t.visible !== false && t.visible !== 'legendonly')
  if (visible.length === 1) layout.showlegend = false
  if (src.hovermode === undefined && traces.some((t) => t.type === 'bar')) layout.hovermode = 'x'

  if (tool === 'oiprofile') oiProfileLayout(layout, src, fig.data)
  if (tool === 'strategybuilder') payoffLayout(layout, fig.data, width)

  return { ...fig, layout } as F
}
