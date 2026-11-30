# Chart sync — merge step (after tracks A, B and C)

**Not a parallel track.** Start only once the controller has merged B, then A, then C into `phase1/v0.2.0-chartsync` (design 16.4).
If `src/core/chartsync/controller.ts`, `src/dom/chart/setup.ts`, `public/chart-runtime/openscript-0.9.0.js` or
`src/features/chart/components/ChartSetupNote.tsx` is missing, stop and report.

**Design:** `2026-11-29-chart-sync-app-design.md` (sections 14.4, 14.5, 15, 16). Working rules as in the track briefs (fixwave rules,
mock ports 5099/8799 or ephemeral, never the owner's server or ports 5000/8765, never an OpenAlgo worktree, no package beyond track
B's two, no subagents, never push; commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`). The integration tree
has its own `node_modules` from the merged lock (`npm ci`), never the shared folder.

## Requirements

1. **The server check.** Compare `openalgo-chartsync/docs/prd/chart-sync.md` and `chart-sync-mobile.md` at the current `feat/chart-sync`
   commit with `6a531eda9`, and the built `state_reply`/`module_reply` (server-store and server-modules branches, or `feat/chart-sync`
   once merged) with the mock. A change to the wire contract is a design change: report it with the affected sections before coding
   around it.
2. **`test/compat/chartSyncPage.test.ts`**: design 14.4 against `startMockServerProcess({PROFILE: '2.0.3.7'})` with `{"chartSync": true,
   "chartSyncDoc": "fixture"}`, with the merged app code (the services container, the chart screen's gateway, the jsdom chart page).
3. **Secrets:** after the run, a scan of `getLogLines()`, of the bridge messages the test recorded and of a backup built after it finds
   no token, no `oadr_` string and no `Authorization` value; no chart sync request carried an `apikey`; `stats.device.mcpHits` is empty.
4. **Full local suite and budgets**: `npm run -s typecheck && npm run -s lint && npx jest --ci && npm run -s test:scripts && npm run -s
   boundaries && npm run -s test:compat && TMPDIR=$PWD/.tmp npm run -s export && npm run -s bundles` and `node scripts/check-dom-export.mjs
   dist-export`. Report chartDom (≤ 2,145,000), android and ios (≤ +70,000 B each, inside the 5 % rule), every tool DOM entry, and the
   two runtime files. A rebaseline of `bundle-baseline.json`, and a `chartRuntime` line (owner question 3), only with the owner's OK.
5. **Device test** (design 14.5; with the controller and the owner, after the owner's OK to push for CI's release builds): run the list
   on one Android phone and one iPhone against a scratch OpenAlgo 2.0.3.7, add a "Device test result" section to the design with what
   passed and failed per platform, and only then flip `CUSTOM_JS_PLATFORMS` for a platform that passed (a design-and-contract commit of
   its own). A platform that fails keeps it false: built-ins, OpenScript, settings and drawings still sync there.
6. **Phone pass review** (once CI has run the 2.0.3.7 e2e entry): the line and the sheet at 360 dp dark, font 1.3 (ux-bar G9, G13).

## Files you own

`test/compat/chartSyncPage.test.ts`, `test/helpers/compatApp.ts` (a helper only, if needed), the design's device-test section,
`CUSTOM_JS_PLATFORMS` (after item 5), and fixes the suite forces, each in its owning track's file with a note in the report.

## Done

Item 4 green; a report listing the 14.4 cases, the secrets scan, the bundle numbers, the server check of item 1 and, when it has run,
the device test result.
