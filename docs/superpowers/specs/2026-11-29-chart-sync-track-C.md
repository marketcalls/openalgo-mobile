# Track C — Chart host: posting the setup, bridge routes, guards, order frames, the line and its sheet, backup, the navigation lock, e2e and docs

**Design:** `2026-11-29-chart-sync-app-design.md` (read it fully; this track is sections 5.4, 12, 14.3, 14.6, 15, 16). **Source
design:** `/Users/openalgo/openmobile/openalgo-chartsync/docs/prd/chart-sync-mobile.md` at `6a531eda9` ("What the trader sees", "What
the code can and cannot reach", "Defence in depth", "States"). **Contract:** `src/core/chartsync/contract.ts` (`ChartSync`,
`useChartSync`, `useChartSyncState`, `ChartSyncStatus`, `ChartSyncReport`), `src/dom/bridge/protocol.ts` (`ChartSetupInit`,
`ChartInit.setup`, `CHART_NATIVE_PATHS`, `DroppedStudy`, `ChartReady`), `src/dom/bridge/schemas.ts` (the `ready` fields).
**Parallel with:** A, B. Nothing you write needs their code: `useChartSync()` answers null until track A's provider is merged (then
the screen must behave exactly as today), and you test against a fake `ChartSync` of your own (`test/helpers/fakeChartSync.ts`).

## Working rules

- Your own worktree and branch (e.g. `/Users/openalgo/openmobile/openalgo-mobile-chartsync-C` on `phase1/v0.2.0-chartsync-C`) from
  the commit of this brief; rules as in `/Users/openalgo/openmobile/openalgo-mobile/.superpowers/sdd/2026-11-26-m5-tools-part2/fixwave-rules.md`
  (shared `node_modules`; `TMPDIR=<tree>/.tmp`; only violations under `src/` count in `npm run boundaries`). Project rules:
  `rulings.md` and `ux-bar.md` in the main repo's `.superpowers/sdd/2026-11-26-m5-tools-part2/` (global bar: 360 dp, font scale 1.3,
  44 dp targets, dark first).
- **Order safety unchanged** (P1 7.10, DS 8.4): no duplicate, late, unreviewed, retried or coalesced send; the guards only send a
  one-tap trade to the ticket instead. testID changes update `e2e/README.md` and the flows in the same commit; flows follow rulings
  15 (no `launchApp` before the onboarding flow; taps and scrolls on live-ticking screens set `waitToSettleTimeoutMs: 500`;
  `scripts/e2e-ids.test.mjs` enforces both).
- No package, no subagents, never push, no native builds or prebuild (CI builds; Maestro runs only in CI). Never touch
  `/Users/openalgo/openmobile/openalgo`, an OpenAlgo worktree or ports 5000/8765. Logical commits ending `Co-Authored-By: Claude Opus
  5.5 <noreply@anthropic.com>`. Edit the contract files only through a design change: stop and report (further `schemas.ts` changes
  past the contract are yours).
- No token, ETag or endpoint URL in a bridge message, a log line or a page reply; nothing native decides rests on what the page reports.

## Requirements

1. **The screen** (design 5.4, 12.1; task M6's host part): `ChartScreen.tsx` takes `useChartSync()`; with one, `prepareChart(inst)` is
   one more source inside `SOURCE_WAIT_MS` (`:70, 325-347`) and its result goes in `chart.init` as `setup`; `chartMounted()` is held
   while the page is mounted; `DomHost` is keyed by `page.n` and the page's epoch (`:434-442`) and an epoch change while mounted starts
   a new page once; the gateway's storage is `storageHandler(pageEpoch)` (in `useChartGateway.ts:94`), wrapped to see the page's
   state and drawings writes after `ready` (the hint). With none, all of this is today's code path.
2. **Routes** (design 12.2; task M7): `createChartRoutes` (`src/dom/gateway/chartRoutes.ts`) takes the `ChartSync` (or null) and the
   page's mark; three anchored `GET` routes on `CHART_NATIVE_PATHS`, present only with a setup: module (marks first, `readModule('indicator')`,
   404 JSON on null), script (`readModule('openscript')`), instrument (`symbol` 1–64, `exchange` in `ALL_EXCHANGES`, `instrumentFacts`,
   the reply bounded to 64 KiB, errors through `fromApiError`).
3. **Guards** (design 12.3; task M11): a per-page `customCode` mark on the screen's page object, set before `chart.init` when
   `setup.modules.indicators` is not empty and by the module route; while set, `useChartIntents`'s `trade` (`:147-152`) opens the ticket
   even with one-tap on, and a page link is refused with the toast "Links are off while your own indicators are on this chart."
   (a `linkPolicy` prop on `DomHost`, `src/dom/bridge/DomHost.tsx:155`); nothing the page sends clears it.
4. **Order frames** (design 12.3; task M7b): `createWsEmulation` takes an optional `orderFilter: () => Inst | null`; the chart host
   passes the instrument of the chart's current history request (recorded by the history route) and an `order_update` frame reaches the
   page only for it; every other host is unchanged.
5. **The line and its sheet** (design 12.4; task M12): `src/features/chart/components/ChartSetupNote.tsx` and `ChartSetupSheet.tsx`,
   `src/features/chart/hooks/useChartSetupNote.ts`, placed under `ChartHeader`; every status's sentence and tap; the offer's "Not now";
   the 4 s hint; the sheet's explanation, dropped rows with their sentences (the server's skip reason first when the study's file is
   skipped), instruments left on the web; the log line `chart open … customjs <probe>` from `ready.customJs`. testIDs
   `chart-setup-note`, `chart-setup-offer-dismiss`, `chart-setup-sheet`, `chart-setup-sheet-close`, `chart-setup-dropped`,
   `chart-setup-left`.
6. **Backup** (design 12.5): the Backup screen offers `beforeSync()`'s copy as "Chart setup from before OpenAlgo web sync" and adds the
   restore note on a `synced`/`changed` profile; the backup format is unchanged.
7. **The navigation lock** (design 12.6; task M9a native part): `scripts/patch-dom-webview.mjs` (+ `scripts/patch-dom-webview.test.mjs`),
   exact-text edits to the pinned `@expo/dom-webview` version's `DomWebView.kt` and `DomWebView.swift`, refusing another version or
   changed text, writing only the directory it is given; `.github/workflows/ci.yml` (the Android and iOS jobs, before the native build)
   and `spike.yml` run it. Never `postinstall`, never against the shared `node_modules` (your test patches a copy under `TMPDIR`).
8. **e2e and docs** (design 14.6; task M13's documents): `e2e/chart-sync-device.yaml` and its row in the flow table, the new ids in
   `e2e/README.md`, the 2.0.3.7 matrix entry runs it (`ci.yml`); a "Chart sync" section in `README.md` (what syncs, one way, when, the
   line, OpenAlgo 2.0.3.7 and Charts ticked, what custom JS needs); a release-notes paragraph in your report for the controller.

## Interfaces

- **Consumes:** contract `ChartSync` (A implements it; you fake it), `ChartSetupInit` (A builds it, you post it), `ready.dropped` and
  `ready.customJs` (B sends them), the page's requests on `CHART_NATIVE_PATHS` (B sends them), the mock's controls named in design
  13.1 (for the e2e flow: `{"chartSync": true, "chartSyncDoc": "fixture"}` and the device approval with Charts,
  `{"deviceApprove":{"scopes":["read:market","read:account","write:orders","read:charts"]}}`).
- **Produces:** the posted setup, the routes, the guards, the order-frame filter, the line, the sheet, the backup copy, the patch script
  and CI steps, the flow and the docs.

## Files you own

`src/dom/gateway/chartRoutes.ts`, `src/dom/gateway/wsEmulation.ts` (+ tests); `src/dom/bridge/DomHost.tsx` (+ `domHost.test.tsx`),
`src/dom/bridge/schemas.ts` past the contract (+ test); `src/features/chart/**` (screen, hooks, components, `screen.test.tsx`,
`intents.test.tsx`); `src/features/backup/screens/BackupScreen.tsx` (+ test); `test/helpers/fakeChartSync.ts`;
`scripts/patch-dom-webview.mjs` (+ test); `.github/workflows/ci.yml` (native jobs and the e2e entry; track B adds one checks-job
step, a separate hunk) and `.github/workflows/spike.yml`; `e2e/chart-sync-device.yaml`, `e2e/README.md`, `scripts/e2e-ids.test.mjs` if
needed; `README.md`. Touch nothing else (not `src/core/**`, `src/dom/chart/**`, `src/dom/web/**`, `src/dom/gateway/chartStorage.ts`,
`dev/mock-server/**`, `package.json`).

## Tests that prove it

Every case of design 14.3: `src/features/chart/intents.test.tsx` passes unchanged without a mark and gains the marked cases (a
`trade` before and after `ready` opens the ticket with one-tap on; `cancel`/`close` unchanged); `src/features/chart/screen.test.tsx`
(with the fake: `prepareChart` awaited within the window and its result in `chart.init`; `chartMounted` held and released; an epoch
change remounts once; without a provider, `chart.init` has no `setup` and the storage handler is today's); `src/dom/gateway/chartRoutes`
tests (bad and unlisted hashes refused, the module route marks and never calls the network, the script route does not mark, facts
with the token and no key, no routes without a setup); `src/dom/gateway/wsEmulation.test.ts` (the order-frame cases; other hosts
unchanged); `src/dom/bridge/domHost.test.tsx` (a refused link and its toast); RNTL tests of the note and the sheet at 360 dp and font
1.3 (each status, the hint, the 30-day offer, the dropped rows); the patch script's `node --test`; `scripts/e2e-ids.test.mjs`.

## Done

`npm run -s typecheck && npm run -s lint && npx jest --ci && npm run -s test:scripts && npm run -s boundaries && npm run -s test:compat
&& TMPDIR=$PWD/.tmp npm run -s export && npm run -s bundles` and `node scripts/check-dom-export.mjs dist-export` from your tree. Report
android and ios against design 15 (≤ 70,000 B each, shared with track A: report yours), chartDom byte-identical, every tool DOM entry
against its limit, and the screenshots of the line and the sheet at 360 dp dark, font 1.3 (from RNTL layout or the web preview).
