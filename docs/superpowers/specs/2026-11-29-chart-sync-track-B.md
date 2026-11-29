# Track B — Chart page: the 2.7.5 bump, the chart policy, the setup check, OpenScript, custom indicators in a worker

**Design:** `2026-11-29-chart-sync-app-design.md` (read it fully; this track is sections 10.3, 11, 14.2, 15, 16, and the probe of
14.5). **Source design:** `/Users/openalgo/openmobile/openalgo-chartsync/docs/prd/chart-sync-mobile.md` at `6a531eda9` ("Studies the
phone cannot run", "OpenScript studies on the phone", "Loading custom indicators safely"). **Web code to port (read only):**
`/Users/openalgo/openmobile/openalgo-chartsync/frontend/src/lib/trading/openscriptStudies.ts`, `instrumentFacts.ts`,
`customIndicators.ts`; the library's `restoreState`, `applyChartSettings`, `createTier2Indicator` (`src/indicators/external.ts`) in
`node_modules/openalgo-charts` 2.7.5. **Contract:** `src/dom/bridge/protocol.ts` (`ChartSetupInit`, `ChartInit.setup`,
`CHART_NATIVE_PATHS`, `DroppedStudy`, `CustomJsProbe`, `ChartReady`), `test/fixtures/chartKeys.ts`, `test/fixtures/chartSync/`.
**Parallel with:** A, C. Nothing you write needs their code: you test the page with pushes and fake native replies, as
`src/dom/chart/chart.test.ts` does.

## Working rules

- Your own worktree and branch (e.g. `/Users/openalgo/openmobile/openalgo-mobile-chartsync-B` on `phase1/v0.2.0-chartsync-B`) from
  the commit of this brief; rules as in `/Users/openalgo/openmobile/openalgo-mobile/.superpowers/sdd/2026-11-26-m5-tools-part2/fixwave-rules.md`
  (`TMPDIR=<tree>/.tmp`; preview ports 5097/5099/8799 may be busy: wait and retry, never kill another process; or serve your
  export on a free port; Chrome DevTools MCP: your own page, closed when done).
- **Your own `node_modules`** (design 11.2): the bump must never reach the shared folder the sibling trees use. Remove your tree's
  `node_modules` symlink and run `npm ci` in your tree after the lock change (keep the `openalgo` and `.cache` symlinks). If `npm ci`
  cannot run, stop and report; never `npm install` into `/Users/openalgo/openmobile/openalgo-mobile/node_modules`.
- The two package changes are the only ones this design allows: `openalgo-charts` 2.7.5 and `openalgo-script` 0.9.0, exact pins.
- Never edit a web page source under `openalgo/`; never touch `/Users/openalgo/openmobile/openalgo` or an OpenAlgo worktree. No
  subagents, never push, no native builds. Logical commits ending `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- The page never holds a token, an endpoint URL or the key (`__native__` only), never fetches, and never runs a custom module's code
  in its own realm. Edit the contract files only through a design change: stop and report.
- **chartDom ≤ 2,145,000 B** (design 15). Measure after each step; over it, shrink the step.

## Requirements

1. **M1** (design 11.2): `package.json`/`package-lock.json` (`openalgo-charts` 2.7.5, `openalgo-script` 0.9.0), `scripts/lib/pins.mjs`
   and `scripts/pins.test.mjs`, `eagerChunks.ts`'s comment and `scripts/eager-chunks.test.mjs` (the chunk names are unchanged; prove
   it), `test/fixtures/chartKeys.ts`'s version comment, `jest.config.js` (the `dom` project transforms `openalgo-script`'s ESM).
   First commit: the bump alone with the full suite green (chart, tool pages and compat unchanged) and the chartDom delta reported.
2. **The chart runtime** (design 11.3): `scripts/gen-chart-runtime.mjs` (`--check` mode; deterministic; no package: Metro's API, which
   Expo installs, for `openalgo-script`, and the library's own `*.standalone.js` files wrapped for the worker) writing
   `public/chart-runtime/openscript-0.9.0.js` (`globalThis.OpenAlgoScriptRuntime`) and `public/chart-runtime/indicator-worker-2.7.5.js`
   (`globalThis.OpenAlgoChartWorker`, the worker's source as a string: the two standalone builds and `scripts/chart-runtime/worker-loop.js`);
   committed. `scripts/export.mjs` copies `public/chart-runtime/` into `dist-export/www.bundle/` as Expo's embed export does
   (`exportEmbedAsync.js:281-282`); `scripts/check-dom-export.mjs` checks the files are there and loads them in jsdom; `npm run
   bundles` prints each file's bytes (a report line, no limit: owner question 3). `.github/workflows/ci.yml`: one step in the checks
   job, `node scripts/gen-chart-runtime.mjs --check` (nothing else in that file).
3. **The chart policy and preludes** (design 11.7): `DOM_CSP_CHART` (and its dev form) in `src/dom/web/csp.ts`; `src/dom/web/preludeChart.ts`
   installing it, imported by `ChartDom.tsx` in place of `prelude.ts`; both preludes remove `RTCPeerConnection`,
   `webkitRTCPeerConnection`, `RTCDataChannel` as non-configurable, non-writable `undefined`; the export check finds each page's own
   policy literal and the tool pages' `DOM_CSP` unchanged.
4. **The setup check** (design 10.3, 11.4; task M10): `src/dom/chart/setup.ts` and its use in `ChartDom.tsx`'s `build`: the journal
   epoch (`oa-chart:epoch`, removing `oac-widget-journal:chart` on a newer epoch, before `createBridgedStorage`); registration;
   filtering in the order of 11.4 step 3; `state` taken out, `createWidget`, `widget.restoreState` with the retry without a refused
   study; `applyChartSettings` once per epoch with the marker `oac-widget:oa-mobile:settings-epoch` in the bridged storage; the
   report in `ready`. Without a setup, `build` is today's.
5. **OpenScript** (design 11.5; task M8): `src/dom/chart/openscript.ts`: sources by `GET CHART_NATIVE_PATHS.script + sha256`, the
   runtime loaded once by a `<script>` of `chart-runtime/openscript-0.9.0.js` resolved against the page's own bundle URL (root path
   under `__DEV__`), compile and register `openscript:<stem>` as the web does (ported), facts by `GET CHART_NATIVE_PATHS.instrument`
   cached per instrument, `script_newer`/`script_error`.
6. **Custom indicators** (design 11.6; task M9): `src/dom/chart/customModules.ts` and `scripts/chart-runtime/worker-loop.js`: only when
   `setup.customJs`; private `createObjectURL`/`revokeObjectURL` taken before `withoutDownloads`; the probe first (its five results
   as `ready.customJs`); one worker per module from `blob:`; bytes by `GET CHART_NATIVE_PATHS.module + sha256`, re-hashed with
   `crypto.subtle` where present; the web's descriptor checks; each indicator registered with `createTier2Indicator`; 2 s per
   calculation, newer requests cancelling older; values checked as data; every failure a dropped reason; workers terminated with
   the page. Whether a module worker or a classic one carries the helpers is your call: say which and why.
7. **Ready** (design 11.4 step 6): `ChartReady.dropped` and `ChartReady.customJs` only with a setup.

## Interfaces

- **Consumes:** `chart.init` with `setup` (posted by track C, built by track A: test it with pushes); native's answers on
  `CHART_NATIVE_PATHS` (JSON string bodies; 404 JSON when refused) and on storage (a 403 refusal for a stale page, as today's refused
  storage); the shared fixture (its `p0` state, settings and the two modules).
- **Produces:** the page behaviour of 11; `ready.dropped`/`ready.customJs`; the settings marker key (track A's reset leaves it);
  `public/chart-runtime/*` and the generator.

## Files you own

`package.json`, `package-lock.json`; `scripts/lib/pins.mjs`, `scripts/pins.test.mjs`, `scripts/eager-chunks.test.mjs`;
`src/dom/chart/**`; `src/dom/web/csp.ts`, `src/dom/web/prelude.ts`, `src/dom/web/preludeChart.ts`, `src/dom/web/web.test.ts`;
`scripts/check-dom-export.mjs` (+ test), `scripts/lib/dom-export.mjs` if needed, `scripts/export.mjs` (+ test), `scripts/check-bundles.mjs`
(the report line, + test); `scripts/gen-chart-runtime.mjs` (+ test), `scripts/chart-runtime/**`, `public/chart-runtime/**`;
`jest.config.js`; `test/fixtures/chartKeys.ts` (the comment); the checks-job step in `.github/workflows/ci.yml`. Touch nothing else
(not `src/dom/bridge/**`, `src/dom/gateway/**`, `src/features/**`, `src/core/**`, `bundle-baseline.json`).

## Tests that prove it

Every case of design 14.2, in `src/dom/chart/chart.test.ts` (the persistence round-trip at `:879` extended: it still fails on any
unexpected key) and new `src/dom/chart/{setup,openscript,customModules}.test.ts`: jsdom, the fixture's state as native's storage
reply, `chart.init` with a `ChartSetupInit` built from the fixture; OpenScript through the real `openalgo-script` (import it in the
test, or evaluate the generated runtime file in the jsdom window); the worker through a fake `Worker` that runs `worker-loop.js` in
a `vm` context with no `document`, `window` or peer connection and with `fetch`/`XMLHttpRequest`/`import()` failing as the policy
makes them (and a second fake where they succeed, for `policy_not_inherited`). `src/dom/web/web.test.ts`: the chart policy string
exactly, every tool page's unchanged, the WebRTC removal not redefinable. `node --test` for the generator (`--check` clean, byte
stable across two runs) and the export check.

## Done

`npm run -s typecheck && npm run -s lint && npx jest --ci && npm run -s test:scripts && npm run -s boundaries && npm run -s test:compat
&& TMPDIR=$PWD/.tmp npm run -s export && npm run -s bundles` and `node scripts/check-dom-export.mjs dist-export` from your tree. Report
chartDom (≤ 2,145,000, and the M1 delta alone), android/ios unchanged, every tool DOM entry against its limit, the two runtime files'
bytes, and the worker form you chose. Open the exported chart page in Chrome at 360 and 412 px with a fixture setup (your own page,
closed when done) and report that it opens with the fixture's studies and drawings and no widget toast.
