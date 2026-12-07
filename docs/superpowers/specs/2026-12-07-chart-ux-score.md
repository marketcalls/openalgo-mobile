# Chart UX score (0.5.0)

The owner, 7 December 2026: "my mobile chart experience is still pretty bad. if i open reliance
chart and then followed by goto watchlist and use infy chart then the latest data is not shown. it
is showing too many candles at the start", then "first rate the current experience out of 100 and
fix it to 85/100", then "release the next version 0.5.0 after all the fix".

Scored on an Android 15 emulator (Pixel 6 profile, 412 dp wide) signed in to demo.openalgo.in in
Analyze mode, view only, on 7 December 2026 between 10:00 and 10:40 IST with NSE open. Ten
criteria, ten points each. Each criterion names what a trader needs, how it was checked, and the
test that now holds it.

| # | Criterion | 0.4.0 | 0.5.0 | How it is checked | Held by |
|---|---|---|---|---|---|
| 1 | Opens on the latest candles, every time (open, another symbol, another interval) | 5 | 10 | RELIANCE, back, INFY; 5m, 15m and 1D; the newest candle at the right edge | chart.test.ts "with chart sync, the web's saved view…", "without chart sync, the phone's own saved view…" |
| 2 | A readable zoom when it opens (about 40 to 80 candles a screen) | 1 | 9 | 0.4.0: about 330 hairline candles on every interval (1.02 px a candle); 0.5.0: 8 px, about 45 | the same two tests: 8 px, under 60 bars in view |
| 3 | Fast to open | 9 | 9 | candles within about 1.5 s of the tap (release build) | none new |
| 4 | Live updates | 8 | 8 | the forming candle, the last-price line and the bar countdown move | liveCandles.test.ts (0.4.0) |
| 5 | Back to now after scrolling back | 3 | 9 | 0.4.0: fling back by hand; 0.5.0: the round button at the bottom right | chart.test.ts "the latest button shows…" |
| 6 | Reading a candle's values | 2 | 8 | 0.4.0: a tap did nothing and a long press opened the price menu; 0.5.0: a tap shows the card and the line | chart.test.ts "a tap picks the bar under it…" |
| 7 | Changing interval | 6 | 9 | the current interval ticked; the new interval opens on its latest candles | intervals.test.tsx; chart.test.ts (new interval) |
| 8 | Controls and layout | 7 | 7 | long symbols truncate in the bar by design (the full one is in the top line); the logo and the rail tab share the plot's bottom-left corner | none new |
| 9 | Orders and positions on the chart | 8 | 8 | position line with P&L and a close button | trading.test.ts (0.2.0) |
| 10 | Chart sync with OpenAlgo web | 6 | 9 | studies, settings and drawings sync; the web's view no longer moves the phone's | phoneView.test.ts |
| | **Total** | **55** | **86** | | |

## The cause of the owner's report (criteria 1, 2, 7, 10)

OpenAlgo web saves its view with its layout, and chart sync carried it to the phone
(`src/core/chartsync/project.ts` stateOf): `chart.viewport` (the visible bars as logical
positions), `chart.barSpacing`, and `chart.navigation`, which demo.openalgo.in held as
`{ defaultVisibleBars: 0, mousePan: 'both', panEnabled: true, zoomEnabled: true }` with no
`defaultBarSpacing`. The page restored it over the instrument it opened on (`restoreWithRetry`),
so the widget took it as its own instrument's and kept the positions and the spacing. Restoring a
count with no spacing deletes the widget's own default spacing (openalgo-charts 2.7.5,
chart-input.ts `_patchNavigation`), so every reset, a new interval included, fitted the whole
history at the minimum spacing. `src/dom/chart/phoneView.ts` leaves the view out of both ways a
state reaches the widget: chart sync's restore and its flat settings, and the widget's own read of
its saved state.

## What would move the score next

- **Controls and layout (7):** the logo and the drawing rail's tab in the plot's bottom-left
  corner, and a crosshair to drag across candles (criterion 6 to 10).
- **OpenAlgo web:** its own saved navigation lacks `defaultBarSpacing`, so its `/trading` may fit
  whole histories too after a reset; that is the web's to fix, upstream of the phone.
