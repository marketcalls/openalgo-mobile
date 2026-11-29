# Track A — Sync core: fetch, ETag, local copy, module cache, projection, the reset, mock server and compat

**Design:** `2026-11-29-chart-sync-app-design.md` (read it fully; this track is sections 3–10, 13, 14.1, 15, 16). **Server contract:**
`/Users/openalgo/openmobile/openalgo-chartsync/docs/prd/chart-sync.md` at `6a531eda9` ("The document", "Device read API", "Modules
for devices", "Versioning and compatibility") and `chart-sync-mobile.md`; the server's reply logic as built is
`/Users/openalgo/openmobile/openalgo-chartsync-server-store/services/chart_sync_service.py` (`state_reply`, `_assemble`, `_etag`) and
`/Users/openalgo/openmobile/openalgo-chartsync-server-modules/services/chart_sync_modules.py` (`manifest`, `module_reply`) — read
only. **Contract:** `src/core/chartsync/contract.ts`, `src/core/auth/contract.ts` (`CHART_SYNC_PATHS`, `ChartSyncEndpoints`,
`DeviceEndpoints.chartSync`), `src/dom/bridge/protocol.ts` (`ChartSetupInit`), `test/fixtures/chartSync/`. **Parallel with:** B, C.
Nothing you write needs their code.

## Working rules

- Your own worktree and branch (the controller names them, e.g. `/Users/openalgo/openmobile/openalgo-mobile-chartsync-A` on
  `phase1/v0.2.0-chartsync-A`), created from the commit of this brief; symlinks and rules as in
  `/Users/openalgo/openmobile/openalgo-mobile/.superpowers/sdd/2026-11-26-m5-tools-part2/fixwave-rules.md` (`TMPDIR=<tree>/.tmp`
  for export; only violations under `src/` count in `npm run boundaries`). You stay on the shared `node_modules` (openalgo-charts
  2.7.3): nothing here depends on the library version (section 9's two numbers are equal in 2.7.3 and 2.7.5).
- Mocks on `PORT=5099 WS_PORT=8799 HOST=127.0.0.1` or ephemeral ports; never 5000/8765, never `/Users/openalgo/openmobile/openalgo`
  or an OpenAlgo worktree (read their docs and code only), never a real server. No package, no subagents, never push. Logical commits
  ending `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Secrets: no token in a committed file, a fixture, a snapshot, `lastBody`, a log line or an error message; tests build fake tokens at
  run time (DS 14). The native bundle never imports `openalgo-charts` or `openalgo-script` at run time.
- Edit the contract files only through a design change: stop and report.

## Requirements

1. **Discovery** (design 4.1): `parseDiscovery` (`src/core/auth/discovery.ts:67`) reads `chart_sync`; each URL passes
   `isOriginPath(url, origin, CHART_SYNC_PATHS.*)` and `version` is a positive integer, giving `endpoints.chartSync`, else `null`; a
   bad block never changes `availability.kind`. `DeviceEndpointsSchema` (`src/core/config/profile.ts:8`) gains `chartSync:
   ChartSyncEndpointsSchema.nullable().optional()`, so the block survives the profile and the availability cache.
2. **Library numbers** (design 9): `src/core/chartsync/libraryVersions.ts` (`CHART_STATE_VERSION = 2`, `LIBRARY_MAJOR = 2`), and a
   test that reads the installed `node_modules/openalgo-charts` (`package.json` and `dist/index.d.ts`) and fails when they differ.
3. **The fetch** (design 6): `src/core/http/conditional.ts`, a GET over an injected `XMLHttpRequest` factory for absolute URLs:
   Bearer from an injected `token()`/`rejected(token)`/`accepted(token)` (bound in services to `session.access('read')`,
   `session.rejected`, `session.accepted`), optional `If-None-Match`, `Accept`, `NGROK_HEADER`, `Cache-Control: no-store`, never
   `Accept-Encoding`, never `apikey`; the idle timeout (`FETCH_IDLE_MS`, reset by every progress event) and the total cap
   (`FETCH_TOTAL_MS`); a body cap; `credentials` omitted (`withCredentials` false); reads `etag` and `content-type`; classifies a ban
   with `banFormOf` (`src/core/http/client.ts:148`); returns `{status: 200, text, etag} | {status: 304, etag} | {status, json?, text}`
   or rejects with an `ApiError` (`Network` for no reply and the timeouts). Logs `chartsync.<route> <status> <ms>` only.
4. **Envelope check** (design 7.1): `src/core/chartsync/schemas.ts`, zod, passthrough at every level, never `.strict()`.
5. **Local copy** (design 7.2, 7.4): `src/core/chartsync/store.ts` over `src/core/chartsync/bindings.ts` (`expo-file-system`
   `File`/`Directory`/`Paths`, `expo-crypto` `digestStringAsync`), with an in-memory fake for tests; the document file written before
   the record; origin binding; `before-sync.json` once; `forget(pid)` deleting both folders and the record.
6. **Module cache** (design 7.3): `src/core/chartsync/modules.ts`: missing hashes fetched four at a time from `chartSync.modules +
   sha256`, verified on write and on every read, at most 256 KiB each and 4 MiB in all, unlisted hashes deleted after a good state
   read, `readModule(kind, sha)` serving only hashes the current setup lists for that kind; failures reported as
   `SkippedModule{reason: 'not_verified'}`.
7. **Projection** (design 8): `src/core/chartsync/project.ts`, pure, every rule of 8.1–8.5, keys rebuilt with the symbol in
   capitals; output `{prefs, drawings, report}` as `DomStoreRecord`s with full widget keys.
8. **The reset and the epoch gate** (design 10): in `src/dom/gateway/chartStorage.ts` (keep today's exports unchanged): an
   epoch-gated wrapper over `createChartStorageHandler` (every message of a stale page refused 403, nothing stored) and
   `resetChartStorage(storage, projected)` removing every `chartDrawings:` record and the `state` and `timeframes` preferences, then
   `writeChartRecords`; `keymap`, `rail`, templates and `oac-widget:oa-mobile:settings-epoch` stay. A bulk delete helper in
   `domStorage.ts` if needed.
9. **The controller** (design 5, 9, 12.4's statuses): `src/core/chartsync/controller.ts` implementing contract `ChartSync`: opens
   (`cold`, `long`, `quick` on the lock's monotonic clock), single flight, eligibility (device profile, `chartSync`, `read:charts`
   granted, not stopped by a 403, unlocked, talking), the per-open steps of 5.2 with the `OPEN_WAIT_MS` window, pending revisions on
   a quick return, the version check, the reset with the epoch bump first, `prepareChart(inst)` (waits, applies a pending revision
   with no other chart mounted, writes the opened instrument's record, builds `ChartSetupInit` with `customJs:
   CUSTOM_JS_PLATFORMS[Platform.OS]` and `modules.indicators` empty while that is false; null for `off`, `offer`, `no_scope`,
   `waiting`, `update_app`; revision 0 setup for `empty`), `chartMounted()`, `storageHandler(pageEpoch)`, `readModule`,
   `instrumentFacts` (GET `chartSync.instrument?symbol=&exchange=` through `conditional.ts`, no ETag, rejects `Unsupported` where
   chart sync does not apply), `dismissOffer()` (`offerDismissedAt`, 30 days), `beforeSync()`, the state snapshots with
   `ChartSyncReport`. API-key profiles: no request, no file, epoch 0, status `offer` or `off` from the availability reading.
10. **Wiring** (design 4.3, 4.4): `src/core/services/services.tsx` creates the controller with the session's token functions (device
    profiles), the profile, `storage`, the bindings, the clock and the lock's monotonic clock; `coldStart()` opens `cold`,
    `appState()` feeds background/active, `onUnlocked()` lets a waiting fetch start, dispose stops it; `Services.chartSync` is the
    controller. `src/app/(app)/_layout.tsx` provides `ChartSyncContext` with it (one wrapper, nothing else in that file).
11. **Sign-out** (design 7.4): `src/features/account/signOut.ts` calls the controller's file deletion (one call, with its test).
12. **Boundaries** (design 4.5, 15): `.dependency-cruiser.cjs`: `core/chartsync` joins `dom-content-no-secrets` and
    `dom-content-no-secrets-reachable`; a new rule: outside `src/dom/(chart|tools)/`, imports of `openalgo-charts`/`openalgo-script`
    are type-only. `scripts/boundaries.test.mjs` fixtures if the rule needs one.
13. **Mock server** (design 13.1): `dev/mock-server/chartSync.mjs` (+ `chartSync.test.mjs`) and the edits it needs in `state.mjs`
    (controls, `read:charts` grantable only with `chartSync`, so `deviceApprove`/`deviceAutoApprove` scopes may then name it,
    stats), `deviceAuth.mjs` (the discovery block and the default scopes
    with `chartSync`), `rest.mjs`/`server.mjs` (dispatch, `failNext`/`delayNext` on the paths), `profiles.mjs` (table comment). Every
    control, the guard order, `v`, the budget order, the ETag (`"cs1-"` + 32 hex over the server's inputs), weak `If-None-Match` and
    `*`, gzip at ≥ 1 KiB when asked, the headers, revision 0, the module and instrument routes, stall and trickle. Defaults leave every
    existing flow and test unchanged (`chartSync: false`).
14. **Compat** (design 13.2): `test/compat/chartSync.test.ts`; `test/compat/deviceServerKeyPath.test.ts` gains the no-request case;
    `test/helpers/mockServer.ts`'s stats type gains `chartSync`.

## Interfaces

- **Consumes:** the session (`access`, `rejected`, `accepted`, `src/core/auth/session.ts:415, 440, 509`), `parseDiscovery`/the
  availability cache, `ProfileStorage`, `createChartStorageHandler`/`writeChartRecords`/`readChartRecords`, `banFormOf`, the shared
  fixture.
- **Produces:** contract `ChartSync` (every method behaving as its doc comment says), `ChartSyncContext` provided in the app group,
  `Services.chartSync`, `DeviceEndpoints.chartSync`, the mock's controls/actions/stats named exactly as design 13.1 (track C's e2e
  flow and the merge step use `{"chartSync": true, "chartSyncDoc": "fixture"}` verbatim).

## Files you own

`src/core/chartsync/**` but `contract.ts` and `contract.test.tsx`; `src/core/http/conditional.ts` (+ test); `src/core/auth/discovery.ts`
(+ test); `src/core/config/profile.ts` (+ test); `src/core/services/services.tsx`, `deps.ts` (+ a new `services.chartsync.test.ts`);
`src/app/(app)/_layout.tsx` (the provider only); `src/dom/gateway/chartStorage.ts`, `domStorage.ts` (+ tests);
`src/features/account/signOut.ts` (+ its test); `.dependency-cruiser.cjs`, `scripts/boundaries.test.mjs`; `dev/mock-server/**`;
`test/compat/chartSync.test.ts`, `test/compat/deviceServerKeyPath.test.ts`; `test/helpers/mockServer.ts`. Touch nothing else (not
`src/features/chart/**`, `src/dom/chart/**`, `src/dom/gateway/chartRoutes.ts` or `wsEmulation.ts`, `package.json`).

## Tests that prove it

Every case of design 14.1, in: `src/core/auth/discovery.test.ts`; `src/core/config/profile.test.ts`; `src/core/http/conditional.test.ts`
(a fake XHR with progress events and fake timers: idle 15 s abandoned, a 40 s trickle kept, 60 s cap, headers, no `apikey`, no
`Accept-Encoding`, the 401 retry once, the ban, 304, a 200 with the stored ETag); `src/core/chartsync/{schemas,store,modules,project,controller}.test.ts`
(the fixture for projection; fake files and crypto; fake clock; "When", "Before the reset" and "Reset" cases);
`src/dom/gateway/chartStorage.test.ts` (the gate drops a stale page's write; the reset keeps `keymap`, `rail` and the settings
marker; `WIDGET_KEYS.timeframes`); `src/core/services/services.chartsync.test.ts` (cold start applies after the unlock; 119 s / 120 s;
API-key and older-server profiles send nothing; dispose stops); `dev/mock-server/chartSync.test.mjs` (`node --test`: every control, the
ETag changes with each input, 304, gzip, the guard order and sentences, stats with no token); `npm run -s test:compat -- chartSync
deviceServerKeyPath` green.

## Done

`npm run -s typecheck && npm run -s lint && npx jest --ci && npm run -s test:scripts && npm run -s boundaries && npm run -s test:compat
&& TMPDIR=$PWD/.tmp npm run -s export && npm run -s bundles` and `node scripts/check-dom-export.mjs dist-export` from your tree. Report
android and ios bytes against the 5 % rule (design 15: ≤ 70,000 B each over 6,666,030 / 6,561,541), chartDom byte-identical, every
tool DOM entry against its limit, and any server PRD point the mock does not emulate, with why.
