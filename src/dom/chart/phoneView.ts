// The phone's own view (0.5.0): a chart opens on its latest bars at the phone's bar spacing,
// whatever a saved state says about the view.
//
// A widget state carries its view with its layout: the visible bars as logical positions
// (`chart.viewport`), the bar spacing (`chart.barSpacing`), and the navigation defaults that a
// reset returns to (`chart.navigation.defaultVisibleBars` and `defaultBarSpacing`). None of them
// fits a phone chart opening now:
// - the positions are bar indexes into the series that saved them: the web's, or this instrument's
//   on an earlier day, with another length, so they can land on old bars;
// - the spacing is the desktop's, or an earlier pinch's;
// - OpenAlgo web saves its navigation as { defaultVisibleBars: 0 } with no defaultBarSpacing, and
//   restoring a count without a spacing deletes the widget's own (openalgo-charts 2.7.5,
//   chart-input.ts _patchNavigation): every reset, a new interval included, then fits the whole
//   history at the minimum spacing, about 330 hairline candles on a phone.
// So both ways a state reaches the widget leave the view out: chart sync's restore (setup.ts) and
// the widget's own read of its state (`phoneViewStorage`). The rest of the state (studies,
// chart type, settings, drawings) is kept as it was. Pan and zoom switches stay.
import { type AsyncStorageLike, STATE_KEY, STORAGE_PREFIX } from 'openalgo-charts/widget'
import { PERSIST } from './widgetOptions'

/** The widget's saved state: `oac-widget:chart:state` (setup.ts STATE_KEY). */
const SAVED_STATE = `${STORAGE_PREFIX}${PERSIST}:${STATE_KEY}`

/** The navigation keys that set the default view; the others (pan, zoom, mouse pan) stay. */
const VIEW_NAVIGATION = ['defaultVisibleBars', 'defaultBarSpacing'] as const

/** A setup pane's flat settings that set the default view (chart-settings.ts navigation.*). */
export const VIEW_SETTINGS: ReadonlySet<string> = new Set(
  VIEW_NAVIGATION.map((k) => `navigation.${k}`),
)

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** A widget state with its view left out: no positions, no spacing, no navigation defaults. */
export function withoutSavedView<T>(state: T): T {
  if (!isObj(state) || !isObj(state.chart)) return state
  const { viewport: _v, barSpacing: _b, ...chart } = state.chart
  if (isObj(chart.navigation)) {
    const navigation = { ...chart.navigation }
    for (const k of VIEW_NAVIGATION) delete navigation[k]
    chart.navigation = navigation
  }
  return { ...state, chart } as T
}

/** The saved state's text without its view; text that is not JSON as it is, for the widget to
 *  report as it would. */
function viewless(text: string): string {
  try {
    return JSON.stringify(withoutSavedView(JSON.parse(text)))
  } catch {
    return text
  }
}

/**
 * The widget's storage, its saved state read without its view; everything else as it is. The
 * widget loads its namespace once through `entries` (openalgo-charts widget-storage.ts), and
 * `getItem` is the page's own read (savedInterval): both are covered. Writes pass through.
 */
export function phoneViewStorage(storage: AsyncStorageLike): AsyncStorageLike {
  return {
    ...storage,
    async entries(prefix) {
      const all = await storage.entries(prefix)
      return all.map(([key, value]) =>
        key === SAVED_STATE && typeof value === 'string'
          ? ([key, viewless(value)] as const)
          : [key, value],
      )
    },
    async getItem(key) {
      const raw = (await storage.getItem?.(key)) ?? null
      return key === SAVED_STATE && typeof raw === 'string' ? viewless(raw) : raw
    },
  }
}
