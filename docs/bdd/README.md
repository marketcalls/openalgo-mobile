# OpenAlgo Mobile: BDD specification

These Gherkin feature files describe OpenAlgo Mobile **0.6.0** as it ships (`main` at merge commit
`6d5749a`, 22 December 2026), one file per product area. They are the companion to the product
requirements in [`../PRD.md`](../PRD.md): every scenario carries the ID of the requirement it
illustrates, and a tag naming what verifies it.

The files are a specification, not an executable suite: the repository has no Cucumber runner.
Each scenario's tags point to the Maestro flow, Jest test or script test that holds the behaviour,
and the PRD requirement names the test cases inside those files.

## Layout

| File | What it covers |
|---|---|
| [`onboarding.feature`](onboarding.feature) | Before you start, the server address, http and https, discovery, the device code, approval, the feed test, the turned-off, Desktop, update and signed-out screens, setup help |
| [`connection.feature`](connection.feature) | The live feed, reconnects and the hand-off to polling, polling rates, header badges, banners, stale prices, the request scheduler |
| [`watchlist.feature`](watchlist.feature) | Lists kept on the phone, limits, rows and prices, sort, groups, remove with Undo, the index strip |
| [`search.feature`](search.feature) | One search per query, category tabs, ranking, the watchlist toggle, picks from a chart, recent searches |
| [`instrument-sheet.feature`](instrument-sheet.feature) | The sheet's header and actions, BUY and SELL, held lines, inline depth, quote details |
| [`chart.feature`](chart.feature) | The full-screen chart, the bottom bar, intervals, the phone's own view, history and live candles, More, bar replay, trading from the chart |
| [`chart-sync.feature`](chart-sync.feature) | The web's chart setup on the phone, when it syncs, the setup line and sheet, custom JavaScript, the before-sync copy |
| [`option-chain.feature`](option-chain.feature) | The native chain, strike counts, Greeks, refresh rates, a leg's order |
| [`market-depth.feature`](market-depth.feature) | The ladder, orders from a level, 5 or 20 levels |
| [`order-ticket.feature`](order-ticket.feature) | The ticket's edit and review steps, margin, splits, status unknown, the held sheet, baskets |
| [`order-safety.feature`](order-safety.feature) | The mode plate, the mode re-read, the LIVE surprise notice, the Live order notice, single sends, links, view only, one-tap off by default, Semi-Auto |
| [`gtt.feature`](gtt.feature) | Where GTT is offered, SINGLE and OCO, products, modify |
| [`orders.feature`](orders.feature) | Open, All orders, Trades and GTT, refresh, modify, cancel, cancel all |
| [`portfolio.feature`](portfolio.feature) | Positions, close one and close all, holdings, funds |
| [`tools.feature`](tools.feature) | The Tools tab, tool pages, what a page may reach, the simulation notice, held orders, chart zoom, polling |
| [`arbitrage.feature`](arbitrage.feature) | The spread scanner and trading a spread |
| [`account.feature`](account.feature) | This device, the broker, theme, app lock, hide content, one-tap settings, server settings, diagnostics, lost phone, sign out, the update check, Help & about and the privacy policy |
| [`backup.feature`](backup.feature) | What a backup holds, create, replace and add, refused files |
| [`security-and-quality.feature`](security-and-quality.feature) | Security and privacy, accessibility, performance, reliability, markets, the v3 look, distribution and release |

## Conventions

- **Structure.** Each file has a `Feature` with a short description, a `Background` where the
  scenarios share a starting state, then `Scenario` and `Scenario Outline` with `Examples`.
- **Words.** Text in double quotes is the app's own copy, word for word, from the source the PRD
  names. `{id}` in a route or copy stands for a value. Addresses use only `demo.openalgo.in`;
  other servers are described in words, such as a home-network address.
- **The trader** is the person using the phone. **The server** is their own OpenAlgo.

## Tags

| Tag | Where | Meaning |
|---|---|---|
| `@area:<name>` | On each `Feature` | The product area, the file's name |
| `@MOB-<AREA>-<NN>` | On each scenario | The PRD requirement the scenario illustrates; a scenario may carry more than one |
| `@e2e:<flow>.yaml` | On a scenario | A Maestro flow in `e2e/` covers it. CI's `e2e-android` job runs every flow on an Android emulator against the mock OpenAlgo 2.0.3.7 (`dev/mock-server/`), each after a device sign-in the mock approves (`e2e/README.md`) |
| `@unit:<path>` | On a scenario | A Jest test file covers it: `npm test`, or `npm run test:compat` for `test/compat/`, which runs the app's services against the mock server |
| `@script:<path>` | On a scenario | A Node test of a build or release script covers it (`npm run test:scripts`) |
| `@manual` | On a scenario | Nothing automated covers it (or only part of it): it is checked by hand on a device, or by reading CI's configuration |
| `@safety` | On `order-safety.feature` | Order safety: read these first |

Every scenario carries at least one `@MOB-` tag and at least one of `@e2e`, `@unit`, `@script` or
`@manual`. Every path in a tag exists at `6d5749a`.

## Order safety in one table

| Write | What the trader sees before anything is sent |
|---|---|
| A new order, a GTT, a basket, an order a tool page asks for | A review screen with the LIVE or ANALYZE plate |
| Modify an order | The modify sheet's confirm, with the plate |
| Cancel, Cancel all, Cancel a GTT, Close a position, Close all | A native confirm titled "LIVE · ..." or "ANALYZE · ..." |
| A chart BUY or SELL with one-tap trading on | No review: one MARKET order. One-tap trading is **off** until the trader turns it on, and turning it on asks first |

Before every write the app reads the server's mode again and sends nothing if it differs from what
the trader confirmed; every write is sent once and never retried; the plate always shows the
server's mode, which the phone never switches.

## Coverage

Counts are of scenarios carrying each tag; a scenario can carry several kinds.

| Feature file | Requirements | Scenarios | `@e2e` | `@unit` | `@script` | `@manual` | Covering tests |
|---|---|---|---|---|---|---|---|
| [`onboarding.feature`](onboarding.feature) | 16 | 17 | 8 | 17 | 0 | 0 | `e2e/desktop-not-yet.yaml`<br>`e2e/device-off.yaml`<br>`e2e/device-signedout.yaml`<br>`e2e/onboarding-live.yaml`<br>`e2e/onboarding-polling.yaml`<br>`src/core/config/product.test.ts`<br>`src/core/config/urlRules.test.ts`<br>`src/core/services/services.device.test.ts`<br>`src/features/onboarding/components/DeviceCodePanel.look.test.tsx`<br>`src/features/onboarding/copy.test.ts`<br>`src/features/onboarding/devicePoll.test.ts`<br>`src/features/onboarding/flow.test.ts`<br>`src/features/onboarding/screens/screens.test.tsx`<br>`test/compat/deviceSignIn.test.ts`<br>`test/compat/onboarding.test.ts` |
| [`connection.feature`](connection.feature) | 8 | 11 | 1 | 11 | 0 | 0 | `e2e/onboarding-polling.yaml`<br>`src/core/http/scheduler.test.ts`<br>`src/core/realtime/polling.test.ts`<br>`src/core/realtime/wsClient.test.ts`<br>`src/core/services/services.test.ts`<br>`src/features/optionchain/optionchain.test.tsx`<br>`src/features/portfolio/portfolio.test.tsx`<br>`src/features/watchlist/watchlist.test.tsx`<br>`src/market/components/components.test.tsx`<br>`src/ui/StatusBadges.test.tsx`<br>`test/compat/budgets.test.ts`<br>`test/compat/deviceSignIn.test.ts` |
| [`watchlist.feature`](watchlist.feature) | 8 | 10 | 5 | 10 | 0 | 1 | `e2e/watchlist-kite.yaml`<br>`src/features/watchlist/components/ListTabs.test.tsx`<br>`src/features/watchlist/indexStrip.test.tsx`<br>`src/features/watchlist/watchlist.test.tsx`<br>`src/market/watchlists/model.test.ts` |
| [`search.feature`](search.feature) | 5 | 7 | 3 | 7 | 0 | 0 | `e2e/search-categories.yaml`<br>`src/features/chart/screen.test.tsx`<br>`src/features/search/categories.test.ts`<br>`src/features/search/rank.test.ts`<br>`src/features/search/search.test.tsx` |
| [`instrument-sheet.feature`](instrument-sheet.feature) | 6 | 7 | 3 | 7 | 0 | 0 | `e2e/trading-analyzer.yaml`<br>`e2e/watchlist-kite.yaml`<br>`src/features/instrument/components/QuoteDetails.look.test.tsx`<br>`src/features/instrument/instrument.test.tsx` |
| [`chart.feature`](chart.feature) | 10 | 16 | 6 | 16 | 0 | 0 | `e2e/chart-analyzer.yaml`<br>`e2e/chart-controls.yaml`<br>`src/dom/chart/chart.test.ts`<br>`src/dom/chart/customIntervals.test.ts`<br>`src/dom/chart/liveCandles.test.ts`<br>`src/dom/chart/lookback.test.ts`<br>`src/dom/chart/phoneView.test.ts`<br>`src/features/chart/bar.test.tsx`<br>`src/features/chart/intents.test.tsx`<br>`src/features/chart/intervals.test.tsx`<br>`src/features/chart/more.test.tsx`<br>`src/features/chart/replay.test.tsx`<br>`src/features/chart/screen.test.tsx`<br>`src/market/chart/priceActions.test.ts`<br>`test/compat/chart.test.ts` |
| [`chart-sync.feature`](chart-sync.feature) | 6 | 9 | 1 | 9 | 0 | 0 | `e2e/chart-sync-device.yaml`<br>`src/core/chartsync/controller.customjs.test.ts`<br>`src/core/chartsync/controller.test.ts`<br>`src/dom/chart/chart.test.ts`<br>`src/features/backup/backup.test.tsx`<br>`src/features/chart/intents.test.tsx`<br>`src/features/chart/setupNote.test.tsx` |
| [`option-chain.feature`](option-chain.feature) | 6 | 6 | 2 | 6 | 0 | 0 | `e2e/optionchain-analyzer.yaml`<br>`src/features/optionchain/optionchain.test.tsx`<br>`test/compat/optionChainLive.test.ts` |
| [`market-depth.feature`](market-depth.feature) | 3 | 6 | 2 | 6 | 0 | 0 | `e2e/depth-levels.yaml`<br>`e2e/trading-analyzer.yaml`<br>`src/features/depth/components/ladderFit.test.ts`<br>`src/features/depth/depth.test.tsx` |
| [`order-ticket.feature`](order-ticket.feature) | 9 | 12 | 3 | 12 | 0 | 0 | `e2e/tools-strategy-basket.yaml`<br>`e2e/trading-analyzer.yaml`<br>`src/features/order/basket.test.tsx`<br>`src/features/order/ticket.test.tsx`<br>`src/market/orders/ticket.test.ts`<br>`test/compat/trading.test.ts` |
| [`order-safety.feature`](order-safety.feature) | 12 | 18 | 3 | 18 | 0 | 0 | `e2e/gtt-analyzer.yaml`<br>`e2e/trading-semiauto.yaml`<br>`src/core/config/prefs.test.ts`<br>`src/features/account/account.test.tsx`<br>`src/features/chart/bar.test.tsx`<br>`src/features/chart/intents.test.tsx`<br>`src/features/gtt/gtt.test.tsx`<br>`src/features/order/ticket.test.tsx`<br>`src/features/orders/orders.test.tsx`<br>`src/features/portfolio/portfolio.test.tsx`<br>`src/market/components/components.test.tsx`<br>`src/market/linkGuard.test.ts`<br>`src/market/orders/confirmWrite.test.ts`<br>`src/market/orders/guard.test.tsx`<br>`src/market/orders/liveRisk.test.ts`<br>`src/market/orders/oneTap.test.ts`<br>`src/market/orders/submit.test.ts`<br>`src/ui/StatusBadges.test.tsx`<br>`test/app/nativeIntent.test.tsx`<br>`test/compat/deviceSignIn.test.ts` |
| [`gtt.feature`](gtt.feature) | 3 | 6 | 1 | 6 | 0 | 0 | `e2e/gtt-analyzer.yaml`<br>`src/features/gtt/gtt.test.tsx`<br>`src/features/instrument/instrument.test.tsx`<br>`src/market/gtt/support.test.ts`<br>`src/market/gtt/ticket.test.ts` |
| [`orders.feature`](orders.feature) | 3 | 8 | 2 | 8 | 0 | 0 | `e2e/gtt-analyzer.yaml`<br>`e2e/trading-analyzer.yaml`<br>`src/features/orders/orders.test.tsx`<br>`src/market/books/queries.test.tsx` |
| [`portfolio.feature`](portfolio.feature) | 5 | 7 | 2 | 7 | 0 | 0 | `e2e/trading-analyzer.yaml`<br>`src/features/portfolio/portfolio.test.tsx` |
| [`tools.feature`](tools.feature) | 9 | 14 | 3 | 13 | 0 | 0 | `e2e/tools-maxpain.yaml`<br>`e2e/tools-polling.yaml`<br>`e2e/tools-strategy-basket.yaml`<br>`src/dom/gateway/heldWrites.test.ts`<br>`src/dom/gateway/tools.test.ts`<br>`src/dom/tools/plotlyPinch.test.ts`<br>`src/dom/tools/volSurfacePlot.test.ts`<br>`src/dom/tools/zoomKeep.test.ts`<br>`src/features/tools/tools.test.tsx` |
| [`arbitrage.feature`](arbitrage.feature) | 4 | 5 | 1 | 5 | 0 | 0 | `e2e/arbitrage-analyzer.yaml`<br>`src/features/arbitrage/arbitrage.test.tsx` |
| [`account.feature`](account.feature) | 14 | 16 | 3 | 16 | 0 | 0 | `e2e/account-onetap.yaml`<br>`e2e/device-account.yaml`<br>`src/core/credentials/lock.test.ts`<br>`src/core/platform/privacy.test.ts`<br>`src/core/update/check.test.ts`<br>`src/features/account/account.test.tsx`<br>`src/features/account/diagnostics.test.ts`<br>`src/features/account/screens/AccountScreen.look.test.tsx`<br>`src/ui/LockOverlay.test.tsx`<br>`src/ui/ui.test.tsx`<br>`test/compat/deviceSignIn.test.ts` |
| [`backup.feature`](backup.feature) | 3 | 7 | 0 | 7 | 0 | 0 | `src/features/backup/backup.test.tsx`<br>`src/features/backup/format.test.ts` |
| [`security-and-quality.feature`](security-and-quality.feature) | 32 | 33 | 3 | 26 | 4 | 7 | `e2e/chart-sync-device.yaml`<br>`e2e/desktop-not-yet.yaml`<br>`e2e/device-account.yaml`<br>`e2e/device-off.yaml`<br>`e2e/onboarding-live.yaml`<br>`e2e/trading-analyzer.yaml`<br>`src/core/auth/discovery.test.ts`<br>`src/core/auth/tokenStore.test.ts`<br>`src/core/config/urlRules.test.ts`<br>`src/core/credentials/lock.test.ts`<br>`src/core/log/logger.test.ts`<br>`src/core/platform/distribution.test.ts`<br>`src/core/platform/privacy.test.ts`<br>`src/core/realtime/marketHours.test.ts`<br>`src/core/realtime/polling.test.ts`<br>`src/core/update/check.test.ts`<br>`src/dom/chart/chart.test.ts`<br>`src/dom/gateway/tools.test.ts`<br>`src/features/account/account.test.tsx`<br>`src/features/account/screens/AccountScreen.look.test.tsx`<br>`src/features/arbitrage/arbitrage.test.tsx`<br>`src/features/chart/bar.test.tsx`<br>`src/features/chart/components/ChartBar.fit.test.tsx`<br>`src/features/chart/components/ChartBar.look.test.ts`<br>`src/features/chart/screen.test.tsx`<br>`src/features/onboarding/screens/screens.test.tsx`<br>`src/features/optionchain/optionchain.test.tsx`<br>`src/features/tools/tools.test.tsx`<br>`src/features/watchlist/watchlist.test.tsx`<br>`src/market/orders/submit.test.ts`<br>`src/ui/LockOverlay.test.tsx`<br>`src/ui/StatusBadges.test.tsx`<br>`src/ui/cursorAtEnd.test.tsx`<br>`test/app.config.test.ts`<br>`test/compat/budgets.test.ts`<br>`test/compat/deviceSignIn.test.ts`<br>`test/compat/trading.test.ts`<br>`test/no-select-on-focus.test.ts`<br>`test/number-fields-cursor.test.ts`<br>`scripts/bundle-limits.test.mjs`<br>`scripts/check-bundle-keys.test.mjs`<br>`scripts/check-bundles.test.mjs`<br>`scripts/patch-dom-webview.test.mjs`<br>`scripts/release.test.mjs` |
| **Total** | | **215** | **52** | **207** | **4** | **8** | |

The 21 Maestro flows in `e2e/` are each named by at least one scenario.

## Keeping this current

When a behaviour changes, change the scenario, the PRD requirement with the same ID, and the tags
together. A quick check that every tagged path exists:

```sh
grep -ohE '@(unit|script):[^ ]+' docs/bdd/*.feature | sed -E 's/^@[a-z]+://' | sort -u | while read -r p; do [ -e "$p" ] || echo "missing $p"; done
grep -ohE '@e2e:[^ ]+' docs/bdd/*.feature | sed 's/^@e2e:/e2e\//' | sort -u | while read -r p; do [ -e "$p" ] || echo "missing $p"; done
```
