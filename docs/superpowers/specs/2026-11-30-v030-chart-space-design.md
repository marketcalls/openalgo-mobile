# OpenAlgo Mobile 0.3.0: the chart uses the screen — design

**Status:** draft for the owner's approval · **Date:** 2026-11-30 · **Release:** 0.3.0 · **Branch:** `phase1/v0.3.0` from `main` at the 0.2.0 merge (`c1963f7`)

## 1. Intent

The owner compared OpenAlgo Mobile 0.2.0 with the TradingView app (six screenshots, 2026-11-30, iPhone) and asked
for the chart to "use real estate well" like it, and for a 0.3.0 release (owner: "can you also add accordingly. and
release 0.3.0"). Scope chosen by the owner: **the chart and symbol search**; the watchlist keeps its Kite layout.

Today the chart screen stacks four bands over the plot: the app's `ChartHeader` (back, instrument, price, change,
mode, One-tap, depth), the widget's top bar, its drawing rail and its bottom bar (`src/dom/chart/widgetOptions.ts`:
`topbar: true`, `rail: true`, `bottombar: true`, `mobile: 'auto'`, which also mounts the widget's own mobile header).
TradingView shows only a thin price line over the chart and one floating bar.

## 2. Goals, non-goals, anti-goals

**Goals**
1. The plot fills the screen between the safe areas: no app header band, no widget top bar, bottom bar or status line.
2. A thin overlay line at the top left of the chart: back, the instrument, the last price, the day's change and its
   percentage, coloured up/down; the mode badge (Live/Analyze) and the One-tap marker as small chips at its end when
   they apply (their meaning and the rules behind them unchanged, design 7.10).
3. One floating bar at the bottom (a pill, over the chart, inside the bottom safe area):
   `[ symbol · interval ]  [ Draw ]  [ Indicators ]  [ BUY ] [ SELL ]  [ More ]`.
   - Symbol opens symbol search for this chart; interval opens the interval sheet (4).
   - Draw shows the widget's drawing tools; they hide again when Draw is pressed again or a drawing is finished.
   - Indicators opens the widget's own indicator picker (`widget.openIndicatorPicker()`).
   - BUY and SELL behave exactly as the chart's BUY/SELL do in 0.2.0 (the order ticket; one-tap rules, mode checks and
     every confirmation unchanged). They show only where 0.2.0 shows them (tradeable and priced).
   - More: chart type, chart settings (`openSettings()`), objects (`openObjects()`), market depth, the chart setup note
     (chart sync), and date navigation (`openDateNavigation()`).
4. **The interval sheet** (a bottom sheet, as TradingView's): a row of date ranges `1D 5D 1M 3M 6M YTD 1Y 5Y All`
   (`widget.setRange(id)`), then **Favourites** (starred intervals: the web's interval favourites from chart sync
   when synced, otherwise the app's defaults), then the server's intervals grouped as Seconds, Minutes, Hours, Days,
   Weeks, Months (`/api/v1/intervals`, as today). A star on any interval adds or removes it from Favourites; as with
   every chart change on the phone, a starred change lasts until the app opens again (chart sync design, owner 2).
5. The price scale keeps the last-price label and shows the time left in the current bar under it (the library's
   `barCountdown`).
6. Indicator panes stay under the main pane, as the widget lays them out.
7. **Symbol search** gains category tabs, `All | Stocks | Futures | Options | Indices | Commodities | Currency`, filtering
   the server's results by exchange and instrument type, and each row gains a toggle at its right edge: a tick when the
   instrument is in the current watchlist, a plus when not; pressing it adds or removes it there and then. Pressing the
   row itself does what it does in 0.2.0.
8. Works at 360 dp wide, dark and light, font scale 1.0 and 1.3, portrait and landscape (the owner's UX bar for 0.2.0).

**Non-goals (0.3.0)**
- The watchlist layout (stays Kite-style), the full UI audit, alerts, news, community or broker lists.
- New order features. Order placement, one-tap, modes and their confirmations are not changed, only placed.

**Anti-goals** (it fails even if it works, if...)
- ...a control that can place an order is easier to hit by accident than in 0.2.0 (BUY and SELL keep the 0.2.0 ticket
  and confirmations; the floating bar keeps them apart from Draw and Indicators).
- ...the mode (Live/Analyze) or One-tap state is no longer visible on the chart while it applies.
- ...a gesture on the chart (pan, pinch, drawing) is captured by the floating bar or the overlay line.

## 3. Approaches

| Approach | Trade-off |
|---|---|
| **A. Native chrome, the widget's pickers reused (picked)** | Widget chrome off; the app draws the overlay line, the floating bar and the interval sheet, and calls the widget's own `setInterval`, `setRange`, `setChartType`, `openIndicatorPicker`, `openSettings`, `openObjects`, `openDateNavigation`. Closest to TradingView, keeps orders native, reuses what the library already does well, and shares the page commands with OpenAlgo TV's Milestone 2. |
| B. The widget's own mobile controls only | Least work, but the layout follows the library and TradingView-like changes would need an openalgo-charts release first. |
| C. Chrome built in the chart page (HTML) | Feels part of the chart, but BUY and SELL would sit in the WebView, against the rule that the page places nothing. |

The owner hands over the how (2026-11-30: "i go by your recommendations"); A is Claude's call.

## 4. How it works

- **Page options** (`widgetOptions.ts`): `topbar: false`, `bottombar: false`, `statusline: false`, `mobile: 'never'`
  (no widget mobile header or bar; the widget's dialogs and pickers still work), `rail: true` folded by default,
  `barCountdown: true`. The legend line inside the chart stays (it names the studies).
- **Bridge:** new chart commands from native to the page — `setInterval`, `setRange`, `setChartType`, `openIndicators`,
  `openSettings`, `openObjects`, `openDateNavigation`, `drawing(on: boolean)` — and an event when the widget's
  interval, range, chart type or rail fold changes, so the floating bar stays true. Each is a typed push in
  `src/dom/bridge/protocol.ts` with schema checks, like today's chart pushes. The page still holds no key, no server
  address and no socket, and still places nothing.
- **Drawing:** `drawing(true)` unfolds the widget's rail (or opens its mobile drawing sheet if the rail cannot be
  shown under `mobile: 'never'`; the builder decides from the library's API and says why); `drawing(false)` folds it.
- **Native:** `ChartHeader` becomes the overlay line (absolute, top-left, `pointerEvents="box-none"` so gestures reach
  the chart outside its buttons); a new `ChartBar` is the floating bar; a new `IntervalSheet` uses the app's existing
  bottom sheet. BUY/SELL call the same handlers 0.2.0's chart uses.
- **Search:** `SearchScreen` gains the tabs (a pure `categoryOf(result)` from exchange and instrument type, tested) and
  the row toggle (the watchlist store's existing add/remove for the current list).

## 5. Testing and release

- Unit tests for the options, the commands and events (both sides), `categoryOf`, the interval grouping and favourites,
  the overlay line's chips, and the bar's visibility rules (BUY/SELL only when 0.2.0 shows them).
- Maestro: the chart flows move to the new controls (`chart-bar-interval`, `interval-sheet`, `chart-bar-draw`,
  `chart-bar-indicators`, `chart-bar-buy`, `chart-bar-sell`, `chart-bar-more`), at default size and 360 dp dark 1.3;
  the search flow uses a category tab and the toggle. Every assertion holds at any market hour and any scroll landing.
- Release 0.3.0 by the written process: version 0.3.0 and the next version code, release notes
  `docs/releases/v0.3.0.md`, bundle rebaseline if the bundle grows, candidate CI, PR with its CI, merge commit, `main`'s
  CI, release check, tag, GitHub release with the APK and its SHA-256, verification, docs (openalgo-docs Mobile App).

## 6. Left to the builder

- The exact pill styling, chip sizes and the overlay line's text sizes, held to the owner's UX bar.
- Whether the floating bar hides after a few seconds without touch in landscape (Claude's call: no; it stays).
- The drawing-tools mechanism under `mobile: 'never'` (section 4).

## 7. Owner decisions (2026-11-30)

1. Use the screen like the TradingView app (screenshots); release 0.3.0.
2. Scope: the chart and symbol search; the watchlist keeps its Kite layout.
