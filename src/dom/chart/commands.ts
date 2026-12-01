// What native asks of the chart page (CHART_TOPICS.command) and what the page tells native back
// (the chartState event), for the floating bar (design 4). The widget's chrome is off, so the bar
// is the trader's way to its interval, ranges, chart type and panels; everything here goes through
// the widget's published API. A command never places anything: the page holds no key and no
// server address, and an order is native's alone.
import {
  type AsyncStorageLike,
  chartTypeChoices,
  chartTypeLabel,
  DEFAULT_RANGES,
  RAIL_PREFS_KEY,
  STORAGE_PREFIX,
  type Widget,
  type WidgetRestoreReport,
} from 'openalgo-charts/widget'
import {
  CHART_TYPE_ID,
  type ChartCommand,
  type ChartState,
  type ChartTypeChoice,
  INTERVAL_CODE,
} from '~/dom/bridge/protocol'
import { PERSIST } from './widgetOptions'

/** The bridge's caps on ready's facts (MAX_CHART_TYPES, MAX_CHART_TYPE_LABEL and MAX_FAVOURITES in
 *  dom/bridge/schemas.ts, native only): a ready over them would be refused whole. */
const MAX_CHART_TYPES = 32
const MAX_CHART_TYPE_LABEL = 40
const MAX_FAVOURITES = 128
/** The widget's name for its interval favourites (its TimeframePreferences' storage key). */
const TIMEFRAMES = 'timeframes'

const ignore = () => {}
const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x)

/** Runs one command on the widget. False when the widget refused it: an interval not in `offered`, a type it does not list, a panel it cannot open, a rail it would not restore. Never throws. */
export function runCommand(w: Widget, c: ChartCommand, offered: readonly string[]): boolean {
  if (w.isDestroyed) return false
  try {
    switch (c.cmd) {
      case 'interval':
        if (!offered.includes(c.code)) return false
        w.setInterval(c.code)
        return true
      case 'range':
        if (!DEFAULT_RANGES.some((r) => r.id === c.id)) return false
        // the range's interval is set before the promise; its placement follows the load
        w.setRange(c.id).catch(ignore)
        return true
      case 'chartType':
        if (!chartTypeChoices().includes(c.id)) return false
        w.setChartType(c.id)
        return true
      case 'open':
        switch (c.panel) {
          case 'indicators':
            return w.openIndicatorPicker()
          case 'settings':
            return w.openSettings()
          case 'objects':
            return w.openObjects()
          case 'dateNavigation':
            return w.openDateNavigation()
        }
        return false
      case 'symbol':
        w.setSymbol(c.inst.symbol, c.inst.exchange)
        return true
      case 'drawing': {
        // Draw (design 8.1): the rail through the widget's published restore. Off puts the armed
        // tool away first, so no tool is left armed behind a folded rail.
        if (!c.on) w.draw.setTool(null)
        return setRailFolded(w, !c.on)?.applied !== false
      }
    }
    return false
  } catch {
    return false
  }
}

/** Folds (true) or unfolds the rail with w.restoreState({ rail: { ...current prefs, collapsed } }) and nothing else; null when it already is. */
export function setRailFolded(w: Widget, folded: boolean): WidgetRestoreReport | null {
  // A state with only `rail` leaves the symbol, interval, chart type, studies, drawings and view
  // as they are, and loads nothing (chart.test.ts, RF 1). Being a restore, it also clears the
  // undo timeline and announces a layout { reason: 'restore' }.
  const prefs = w.getState().rail
  if (prefs === null || (prefs.collapsed === true) === folded) return null
  return w.restoreState({ rail: { ...prefs, collapsed: folded } })
}

/** Calls `cb` when a drawing is finished: a draw:add, and then no tool armed (on that add, or on the next draw:tool with tool null). */
export function onDrawingFinished(w: Widget, cb: () => void): () => void {
  let added = false
  let off = false
  // after the widget's own handlers of the event that finished it, outside the controller's call
  const finish = () => {
    added = false
    queueMicrotask(() => {
      if (!off && !w.isDestroyed) cb()
    })
  }
  const offs = [
    w.chart.on('draw:add', () => {
      if (w.draw.activeTool() === null) finish()
      else added = true
    }),
    // a tool kept armed (the rail's stay, a double-click's hold) keeps the drawing going
    w.chart.on('draw:tool', ({ tool }) => {
      if (added && tool === null) finish()
    }),
  ]
  return () => {
    off = true
    for (const o of offs) o()
  }
}

/** The rail preferences' `collapsed`, read from w.context.storage (RAIL_PREFS_KEY). */
export function railFolded(w: Widget): boolean {
  const prefs = w.context.storage.get(RAIL_PREFS_KEY)
  return isObj(prefs) && prefs.collapsed === true
}

/** What the bar shows of the page: the interval, the chart type, and whether the rail is out. */
export function readChartState(w: Widget): ChartState {
  return { interval: w.interval(), chartType: w.chartType(), drawing: !railFolded(w) }
}

/** chartTypeChoices() with chartTypeLabel(), in the widget's order. */
export function chartTypeList(): ChartTypeChoice[] {
  return chartTypeChoices()
    .map((id) => ({ id, label: chartTypeLabel(id) }))
    .filter(
      (t) =>
        CHART_TYPE_ID.test(t.id) && t.label.length > 0 && t.label.length <= MAX_CHART_TYPE_LABEL,
    )
    .slice(0, MAX_CHART_TYPES)
}

/** The `favorites` of the `oac-widget:chart:timeframes` record (version 1); null when there is none or it cannot be read. */
export async function savedFavourites(storage: AsyncStorageLike): Promise<string[] | null> {
  try {
    const raw = await storage.getItem?.(`${STORAGE_PREFIX}${PERSIST}:${TIMEFRAMES}`)
    if (typeof raw !== 'string') return null
    const record: unknown = JSON.parse(raw)
    if (!isObj(record) || record.version !== 1 || !Array.isArray(record.favorites)) return null
    // a code the bridge would refuse is left out, not the whole ready
    return record.favorites
      .filter((c): c is string => typeof c === 'string' && INTERVAL_CODE.test(c))
      .slice(0, MAX_FAVOURITES)
  } catch {
    return null
  }
}

const sameState = (a: ChartState, b: ChartState) =>
  a.interval === b.interval && a.chartType === b.chartType && a.drawing === b.drawing

/** Sends chartState when it differs from the last one sent. Listens to the widget's interval and layout events, and to clicks in w.root (bubble phase, reported in a microtask). */
export function createStateReporter(
  w: Widget,
  send: (s: ChartState) => void,
): { report(): void; dispose(): void } {
  let last: ChartState | null = null
  let disposed = false
  let queued = false

  const report = () => {
    if (disposed || w.isDestroyed) return
    const next = readChartState(w)
    if (last !== null && sameState(last, next)) return
    last = next
    send(next)
  }
  // The rail's own tab and collapse button change its fold with no event: a click anywhere in the
  // widget is read again once the widget's own handler has run.
  const onClick = () => {
    if (queued) return
    queued = true
    queueMicrotask(() => {
      queued = false
      report()
    })
  }
  const offs = [w.on('interval', report), w.on('layout', report)]
  w.root.addEventListener('click', onClick)

  return {
    report,
    dispose() {
      disposed = true
      for (const off of offs) off()
      w.root.removeEventListener('click', onClick)
    },
  }
}
