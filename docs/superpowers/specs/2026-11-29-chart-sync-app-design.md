# OpenAlgo Mobile: chart sync (app side) — design

**Status:** binding app design for chart sync, ready to build in three parallel tracks · **Date:** 2026-11-29 · **Release:** 0.2.0 with OpenAlgo 2.0.3.7 (owner, 28 Nov: "include chart sync too")

**Source designs (binding):** the OpenAlgo worktree `openalgo-chartsync`, branch `feat/chart-sync` at `6a531eda9`:
`docs/prd/chart-sync-mobile.md` (the app half, called "the mobile PRD", its tasks M1–M13) and `docs/prd/chart-sync.md`
(the server and web design, called "the server PRD"). This document is the mobile PRD copied into this repository as
its design, as the mobile PRD asks ("the controller copies it into the openalgo-mobile repository as that repository's
design"), reconciled with the code on this branch's base. **Owner decisions:** `.superpowers/sdd/device-auth/chart-sync-decisions.md`
(items 1–8). **Extends:** `2026-11-28-device-signin-design.md` (cited "DS n") and `2026-11-23-openalgo-mobile-phase1-design.md`
(cited "P1 n"). **Base:** `a9f240e` on `phase1/v0.2.0` (device sign-in merged); **branch** `phase1/v0.2.0-chartsync`.

**As built after the device-only change (2026-11-29, `2026-11-29-device-only-design.md` 5.5, 9.6):** the app signs in with
device sign-in only (OpenAlgo 2.0.3.7+), so every signed-in profile is a device profile and no API-key profile exists. The
API-key offer this design describes (the `offer` status, `dismissOffer()`, `OFFER_SNOOZE_MS`, the record's
`offerDismissedAt`, the line's "Not now" `chart-setup-offer-dismiss` and its tap to `/account/device-sign-in`) was removed
at the device-only merge step, with the controller's `apikey` mode, its `availability` input and `ProfileAuth.method`. A
profile with no sign-in record (between onboarding's two saves; no app group runs on one) is `off`. A record an earlier
build wrote with `offerDismissedAt` still loads: the record schema drops a field it does not know. The rows and sentences
below that name an API-key profile are marked as removed.

**Fixed interfaces** (committed with this design, section 16): `src/core/chartsync/contract.ts`, the chart sync parts of
`src/dom/bridge/protocol.ts` and `src/dom/bridge/schemas.ts`, `CHART_SYNC_PATHS`/`ChartSyncEndpoints`/`DeviceEndpoints.chartSync`
in `src/core/auth/contract.ts`, and the shared example `test/fixtures/chartSync/`. **Track briefs:** `2026-11-29-chart-sync-track-{A,B,C}.md`
next to this file; the merge step is `2026-11-29-chart-sync-integration.md`.

Where this document and the mobile PRD differ, this document wins and says why (each difference is marked **Reconciled**).
Line numbers are at `a9f240e` unless another commit is named.

---

## 1. What the trader sees

- The phone's chart opens with the studies, chart type, chart settings, interval favourites and drawings set on
  OpenAlgo web `/trading`, with the trader's OpenScript studies available, and their JavaScript indicators where the
  phone runs them (section 11.6).
- A quiet line under the chart header says **"Chart setup comes from OpenAlgo web"**. Tapping it opens a sheet:
  "Studies, drawings and chart settings come from OpenAlgo web each time the app opens. Changes made here last until
  the app is opened again.", then what the phone left out and why.
- The trader may still add a study or draw a line. Right after such a change the line reads "Changes made here last
  until the app is opened again" for four seconds, then goes back.
- The next open puts the web's setup back. Nothing the phone does is ever written to the server (owner 2).
- Servers without chart sync keep today's chart exactly (owner, controller binding rule). (API-key profiles were in this
  rule until the device-only change removed them.)

## 2. Binding rules

| Rule | Source | Where |
|---|---|---|
| One way: OpenAlgo web is the single source of truth; nothing a device does is written back | Owner 2 | 5, 10 |
| The first sign-in imports it; every app open syncs again; no live push | Owner 3 | 5 |
| Phone changes are temporary; the chart says "Chart setup comes from OpenAlgo web" | Owner 4 | 10, 12.4 |
| Read with the device token, scope `read:charts`; never the API key | Owner 5, server PRD "Who can do what" | 4.2, 4.3, 6 |
| One server format (the library's portable formats in a versioned envelope); the phone maps it with library shapes | Owner 6, server PRD "The server format" | 3, 8 |
| The phone follows the web layout's first chart; one-tap is off while a custom JS indicator is loaded; "opens" = cold start or return after > 2 min in the background | Owner 8 (controller defaults announced) | 5.1, 8, 12.3 |
| Alerts never sync | Owner 8, server PRD non-goals | 3.3 |
| Custom JS runs only in a `blob:` worker, gated per platform by a release-build device test; a platform that fails ships without custom JS only | Mobile PRD "Loading custom indicators safely", owner 8 ("feature-detected") | 11.6 |
| The token never reaches the WebView, a bridge message, a log or a backup; custom code has no path to the key and no one-tap | Controller | 4.5, 11.6, 12.3 |
| Order safety unchanged (P1 7.10, DS 8.4) | Controller | 12.3 |
| Servers without chart sync keep today's behaviour (API-key profiles too, until the device-only change removed them) | Controller | 4.1, 11.1 |
| No new package unless the design proves it; chartDom ≤ 2,330,000 and grows only by what this design states; android/ios 7,000,000 with the 5 % rule | Controller, fixwave rules | 11.2, 15 |
| Never touch `/Users/openalgo/openmobile/openalgo`, ports 5000/8765 or the OpenAlgo worktrees (read their docs only); mocks on 5099/8799 or ephemeral ports | Controller, fixwave rules | 13, 14 |

## 3. What the app relies on from the server

Used exactly as the server PRD writes it ("Device read API", "Modules for devices", "The document"). The server is built
in parallel; the app is built against this contract and the mock (section 13).

### 3.1 Endpoints (the device's)

| Method | Path | Auth | Answer |
|---|---|---|---|
| GET | `/chart-sync/api/state?v=<n>&budget=<bytes>` | `Authorization: Bearer`, scope `read:charts` | 200 the document (below), `ETag "cs1-<32 hex>"`; 304 with the ETag and no body on `If-None-Match`; gzip when asked and ≥ 1 KiB; `Cache-Control: private, no-cache` |
| GET | `/chart-sync/api/modules/<64 lower hex>` | same | the file's bytes (`text/javascript` or `text/plain`), `immutable`, ETag `"<sha256>"`; JSON 404 for an unknown or edited hash |
| GET | `/chart-sync/api/instrument?symbol=&exchange=` | same, device only | `{status:"success", symbol, contractFound, instrument, today}` (`services/openscript_instrument_service.get_instrument_facts`) |

Refusals, all in the API's JSON shape: 403 `insufficient_scope` with `WWW-Authenticate … scope="read:charts"` and the
sentence "This device was not allowed to read charts. Sign it out and sign it in again with Charts ticked."; 401 from the
device-auth guard (bad or revoked token, device sign-in off); 503 `reason: "check_unavailable"` (the server could not read
its own credentials, so it serves nothing); 503 `unavailable` (tables missing); 429 "Too many chart setup requests. Try
again in a minute."; 400 when `v` is not a positive integer; 500. Rate limits per grant: state 60/min, modules 300/min,
instrument 120/min.

### 3.2 Discovery and scopes (server deferred task D2)

`/.well-known/openalgo-device` lists `read:charts` in `scopes_supported` (default ticked on the approval page), keeps
`write:charts` reserved, and adds:

```json
"chart_sync": { "version": 1,
  "state_endpoint": "https://<host>/chart-sync/api/state",
  "module_endpoint": "https://<host>/chart-sync/api/modules/",
  "instrument_endpoint": "https://<host>/chart-sync/api/instrument" }
```

built from the address the device used. A device approved without Charts must sign in again to get it (refresh never
widens).

### 3.3 The document (`data` of the 200), version 1

`format` `"openalgo.chart-setup"`; `version` (the negotiated envelope version, 1); `store_id` (16 hex, or null when nothing
was ever saved); `revision` (0 = nothing saved; then `workspace: null`, `drawings: {}`, `preferences: {}`); `saved_at`
(ISO UTC or null); `writer` (`{library, openalgo}` or null); `workspace_context` (`grid`, `ws:<16 hex>`, `draft`, or null);
`workspace` (a library `WorkspacePayload`: `layout`, `activePaneId`, `sync`, `panes[]` with `id`, `symbol`, `exchange`,
`interval`, `chartType`, `chart` (a view-stripped `ChartState`, `version` 1 or 2, no `drawings`, no `alerts`), flat
`settings`, `volume`, `magnet`, `stay`, `comparisons`, `comparisonMode`); `drawings[context][paneId][instrumentKey]`
(library `DrawingsDocument`, `version` 2 or 3; only the panes on screen, of the on-screen context and `grid`, within the
budget; an empty document records a cleared instrument); `drawings_changed` (same tree, ISO times); `drawings_omitted`
(count the budget left out); `preferences.timeframes` (the library's timeframe document); `custom_ids` (id → `.js` file
that registered it on the web, including ids that replace built-ins); `modules` (`indicators[{file, sha256, bytes}]`,
`openscript[{file, id: "openscript:<stem>", sha256, bytes}]`, `skipped[{file, reason: too_large|too_many|outside_folder|contains_credential, credential?}]`).

Readers ignore fields they do not know; a field may be added within version 1. The app asks `?v=1` (the highest it reads)
and the server never answers a version the app did not ask for. `test/fixtures/chartSync/state-reply.json` is the example
all three tracks share (section 13.3); the server's own fixtures are `openalgo test/fixtures/chart_sync/` (PUT bodies) and
its `versions.json` (`envelope [1]`, `chart_state [1, 2]`, `drawings [2, 3]`, `library 2.7.5`).

The server guarantees what the app does not re-check: no credential and no private field name reaches the document or a
module (server PRD "Secrets never reach the store", "A module never carries a credential"); a module whose bytes hold one
is listed in `skipped` and never served.

**What a device gets, as built on `feat/chart-sync` (2.0.3.7; found by the final review):** no custom JavaScript indicator.
`chart_sync_service.device_manifest` sends a device `indicators: []` and moves each listed indicator to `skipped` as
`{file, reason: "not_on_devices"}`, beside the listing's own skips, sorted by file, with the ETag's module digest taken over
that view; the module route answers an indicator's hash with a JSON 404 `{status: "error", message, reason:
"not_on_devices"}` (`blueprints/chart_sync.py` `_device_module`). The app reads `not_on_devices` as `other` **on purpose**:
the sheet then words the page's own reason, `custom_js_off`, "not supported on this phone yet". A module's 404 never turns
chart sync off (only the state route's does). With `CUSTOM_JS_PLATFORMS` off the app never fetches nor keeps an indicator's
bytes, whatever a server lists. The mock (13.1) applies the same transform on its device routes; the shared example keeps
the listing, with `vwap_bands.js` in `indicators`.

## 4. Reconciled with the device sign-in code on the base

The mobile PRD depends on "the app's device sign-in client (token store, Bearer, single-flight refresh, discovery)". That
client is merged (`b981e62`). Chart sync adds no sign-in code of its own and uses it as follows.

### 4.1 Discovery: `chart_sync` (**Reconciled**: the PRD names no module)

- `src/core/auth/discovery.ts` `parseDiscovery` (`:67`) builds `DeviceEndpoints` (`:110`). It gains the `chart_sync` block:
  each of `state_endpoint`, `module_endpoint`, `instrument_endpoint` must pass `isOriginPath(url, origin, CHART_SYNC_PATHS.*)`
  (the same origin-and-exact-path rule as DS 4.3, so no chart sync request can reach Remote MCP or any other route), and
  `version` must be a positive integer. Then `endpoints.chartSync = {version, state, modules, instrument}`; otherwise
  `chartSync: null`. **A bad `chart_sync` block never changes `availability.kind`**: device sign-in stays `on`, chart sync is
  off for that server (mobile PRD "anything else is ignored and chart sync is off for that server").
- `CHART_SYNC_PATHS` and `ChartSyncEndpoints` are in `src/core/auth/contract.ts` beside `DEVICE_PATHS`; `DeviceEndpoints.chartSync`
  is optional, so every existing literal compiles.
- **Storage:** `DeviceEndpointsSchema` (`src/core/config/profile.ts:8-16`) is a plain `z.object`, which strips unknown keys:
  without `chartSync: ChartSyncEndpointsSchema.nullable().optional()` there, the block is lost on the next profile load and
  the next availability-cache read (`discovery.ts:184`, which stores `DeviceEndpointsSchema` too). Track A adds it.
- **When it is read:** exactly DS 4.1's triggers; chart sync adds none. At a device sign-in the reading is fresh, so a
  2.0.3.7 server's block arrives with the sign-in. (As designed, an API-key profile's reading told it a server offers
  chart sync, the `offer` state; removed with the API key, see the as-built note above.)

### 4.2 Scopes

- `DEVICE_SCOPES` already ends with `read:charts` (`src/core/auth/contract.ts:49`) and DS 4.3 already requests it whenever
  `scopes_supported` holds it (DS 20 call 8). No change.
- The grant's scopes are `profile.auth.scopes` / `AuthState.device.scopes`. **A device whose grant lacks `read:charts` sends
  no chart sync request** and shows `no_scope` with the server's sentence (3.1) written by the app; a 403 `insufficient_scope`
  from the server (a grant narrowed on the web) shows the server's own sentence and stops chart sync requests until the next
  cold start.
- `src/core/auth/scopes.ts` `ENDPOINT_SCOPE` is a `Record<EndpointId, …>` over `/api/v1` ids. Chart sync's routes are not
  `EndpointId`s (they are not `/api/v1` and do not go through the endpoint table), so it is unchanged.

### 4.3 The token (**Reconciled**: M3 named `client.ts`; the request is a sibling, `src/core/http/conditional.ts`)

- The access token comes from the running group's device session (`src/core/auth/session.ts`): `access('read')` (`:415`)
  for each request, `rejected(token)` (`:440`) once after a 401 `error: invalid_token` (it refreshes single-flight or hands
  back a newer token), `accepted(token)` (`:509`) on any other answer. Chart sync never refreshes, never stores a token, and
  never decides a sign-out: an `invalid_grant` is the session's (DS 10.1).
- `createHttpClient` (`src/core/http/client.ts`) cannot carry these reads: it builds paths from `ENDPOINTS`, reads only
  `content-type` and `date` (`:196` onwards), has no ETag, 304 or idle timeout, and its `getPublic` is keyless. The new
  `conditional.ts` is a separate, small GET for absolute URLs that discovery validated (section 6). It shares the client's
  rules: `credentials: 'omit'`, the ngrok header, `banFormOf` (`client.ts:148`) for the two ban replies, a log line of
  `chartsync.<route> <status> <ms>` only.
- **No API key, anywhere:** no `apikey` query or header, `Authorization: Bearer` only. A test asserts both for every chart
  sync request (mobile PRD tests "Fetch").
- **The lock:** tokens are in memory only between unlock and lock (DS 7.2), so a fetch starts only after `onUnlocked`
  (`src/core/services/services.tsx:557`) and only while `talking()` (`:322`): no request while banned, while a sign-in status
  stops traffic, or while locked. A refresh in flight at the lock is the session's business.

### 4.4 Where an open happens (**Reconciled**: PRD cites `services.tsx:422-454`, now `:667`/`:689`)

- `lifecycle.coldStart()` (`services.tsx:667`) runs on every app group mount (`src/app/(app)/_layout.tsx:300`): a cold start,
  the first group after onboarding (the sign-in import, owner 3), and the restart after a server move (DS 12.5); as designed
  also after `adoptDeviceSignIn`/`adoptApiKey` (DS 12.2, 12.3), which the device-only change removed. All are opens.
- `lifecycle.appState(next)` (`:689`) sees each `background`/`active` change; the background time decides between a quick
  return and a long one (5.1).
- `onUnlocked()` (`:557`) is when a token can be had; the open's fetch waits for it.

### 4.5 Secrets and the WebView

- `.dependency-cruiser.cjs` `dom-content-no-secrets` (`:76`) already forbids `src/dom/(chart|tools|web)` from reaching
  `core/(auth|http|credentials|services|config|realtime)` and `dom/gateway`; `core/chartsync` joins that list (track A).
- No bridge type carries a token, an ETag or an endpoint URL. The page names modules only by hash and file name, and asks
  native for bytes on its placeholder origin (11.5, 12.2). The document holds no credential (3.3), the ETag and `store_id`
  are not secret.
- The logger's redaction (DS 14) already covers `Bearer …` and JWT shapes. The document, module texts and request URLs
  are never logged (a URL carries no secret, but the line format is `id status ms` everywhere).
- Backups: the chart records stay `USER_CONTENT` (`src/core/config/storage.ts:14-19`); chart sync's own files are not in the
  backup file, and module bytes live in the cache directory (7.3), which neither iOS nor Android backs up.

### 4.6 Where the code lives (**Reconciled**: the PRD's `src/features/chartsync/` is `src/core/chartsync/`)

`services.tsx` creates the controller (it owns the open hooks), and `core-no-features` (`.dependency-cruiser.cjs:62`) forbids
`core` from importing `features`. So the sync core is `src/core/chartsync/` (contract, schemas, store, modules, project,
controller, bindings). The host's hook for the line is `src/features/chart/hooks/useChartSetupNote.ts`. The chart page stays
in `src/dom/chart/`. `core/chartsync` is not in `core-logic-pure`'s list, but it takes `expo-file-system` and `expo-crypto`
only through its `bindings.ts` (as `core/credentials` does), so its logic is tested with fakes.

## 5. When it syncs

### 5.1 Opens

| Event | Kind | Fetch | Apply |
|---|---|---|---|
| App group mounts (cold start, after onboarding, after a sign-in switch or server move) | `cold` | once unlocked and talking | yes (5.2) |
| `active` after ≥ `LONG_BACKGROUND_MS` (120,000 ms) in `background` on either clock, or the wall clock went back | `long` | yes | yes |
| `active` after < 120,000 ms on both clocks | `quick` | yes (conditional: usually a 304) | no (5.3) |
| `inactive` (iOS), a lock without a background | — | no | no |

The background time is measured from the `background` event to the next `active` on both the wall clock and the lock's
monotonic clock (`LockDeps.monotonicNow`), and the open is `long` when either reads 120,000 ms or more, or the wall clock
went back, as the lock reads them (`src/core/credentials/lock.ts`, `handleAppState`). The monotonic clock alone is not
enough: it may stand still while the phone sleeps, so a phone left with its screen off for many minutes would come back
`quick` and keep its temporary changes. A wall clock set while away can then at worst make one `quick` return `long`: one
extra reset to the web's setup, never a lost one. At most one sync runs at a time: an open during a sync is merged into it
(a `long` or `cold` merged into a running `quick` makes it apply when it ends).

### 5.2 A `cold` or `long` open

1. **Fetch** the state (section 6) if this profile is eligible: a device profile, `endpoints.chartSync` present, the grant
   holds `read:charts`, not stopped by a 403 this run.
2. **Modules** (7.3): for each manifest hash not in the cache, fetch it (four at a time), verify, keep; delete cached hashes
   the manifest no longer lists.
3. **Apply** when the fetch settled, or `OPEN_WAIT_MS` (3,000 ms) after it started, whichever is first: the version check
   (section 9), then the reset (section 10) to the best local copy (the new one, or the last one). Applying needs no network:
   an offline phone still discards its temporary changes from its last copy (mobile PRD).
4. A fetch that settles after the apply with a new revision: if no chart is mounted, apply again at once (nothing is on
   screen); if a chart is mounted, store it and set `changed` (5.3).

An ineligible device profile applies nothing. (As designed, an API-key profile did nothing at all: no request, no file,
epoch 0. As built after the device-only change there is none; a profile with no sign-in record sends nothing and is `off`.)

### 5.3 A `quick` return

It fetches (and fetches modules) but never resets by itself, so a quick glance away never resets a drawing in progress. A
new revision found then is stored as **pending**: while a chart is mounted the line reads "Chart setup changed on OpenAlgo
web. Reopen the chart to see it."; the next `prepareChart` with no other chart mounted applies it (the trader opening a
chart fresh), as does the next `cold`/`long` open.

### 5.4 The chart on screen

- The chart screen calls `prepareChart(inst)` before `chart.init` (contract): it waits at most `OPEN_WAIT_MS` for an open's
  apply in progress, applies a pending revision when no other chart is mounted, writes the opened instrument's drawings if
  the projection's budget had left them out (8.5), and returns the page's `ChartSetupInit`. The screen already waits up to
  `SOURCE_WAIT_MS = 3_000` for its sources before posting `chart.init` (`src/features/chart/screens/ChartScreen.tsx:70, 325-347`);
  the setup is one more source in that same window.
- The screen holds `chartMounted()` while its page is mounted.
- **The one remount:** a chart mounted at a `cold` or `long` open (a deep link, a restored route, a chart left on screen
  while the app was away two minutes or more) sees the epoch bump of that open's apply, and its page is remounted once
  (DomHost keyed by epoch, 12.1) over the web's setup, so the phone's changes go at every open (owner decisions 4 and 8).
  A later answer of the same open, or a quick return, never bumps it under a mounted chart: it is stored as pending
  (5.3). (Final review fix wave: the first build deferred a `long` open's apply while a chart was mounted, which left the
  phone's changes in place under "Chart setup comes from OpenAlgo web".)

### 5.5 What each result leaves (the line's state, contract `ChartSyncStatus`)

| Situation | Chart | Status |
|---|---|---|
| Device, fetched (200 or 304) | the web's setup | `synced {asOf: null}` |
| Device, offline / timeout / 5xx / 503 `check_unavailable` / 429, with a local copy | the local copy, reset | `synced {asOf: <fetchedAt of the copy>}` |
| Device, offline, never fetched | the phone's own chart, as today | `waiting` |
| Revision 0 (nothing saved on the web) | the phone's own chart; the trader's modules load | `empty` |
| New revision on a quick return, chart mounted | as it is | `changed` |
| New `store_id` | the new setup, applied as any new revision | `synced` |
| Grant without `read:charts`, or 403 `insufficient_scope` | the phone's own chart | `no_scope {message}` |
| 401 | as device sign-in handles it | unchanged (`synced` with `asOf`, or `waiting`) |
| ~~API key, the server's reading offers chart sync, not dismissed in 30 days~~ (removed: no API-key profile exists) | — | ~~`offer`~~ |
| Older server, no discovery, no or refused `chart_sync` | the phone's own chart | `off` |
| An envelope `version` other than 1, a pane's `chart.version` > 2, `writer.library` major > 2 | the current setup, not reset | `update_app` |

While the phone shows its own chart (`waiting`, `empty`, `no_scope`, `off`) its changes persist as today: there is
no web setup to go back to.

## 6. The fetch (`src/core/http/conditional.ts`)

```
GET <chartSync.state>?v=1&budget=1200000
Authorization: Bearer <session.access('read')>
If-None-Match: <stored ETag>            (when there is one for this store and origin)
Accept: application/json
ngrok-skip-browser-warning: 1           (NGROK_HEADER, as every client request)
Cache-Control: no-store
```

- **Transport:** `XMLHttpRequest` (React Native's), because the idle timeout needs progress events and RN's `fetch` has no
  readable body stream. A `progress` event (or any `readyState` advance) resets the idle timer; **abandoned after
  `FETCH_IDLE_MS` (15,000) with no byte, and after `FETCH_TOTAL_MS` (60,000) in all** (mobile PRD; tested with a fake XHR: a
  server that stops for 15 s is abandoned, one that trickles for 40 s is not).
- **Compression:** never set `Accept-Encoding` by hand. OkHttp (Android) adds `gzip` and decompresses only when it added the
  header itself; NSURLSession (iOS) always does. The mock checks gzip is served when asked (13.1); a unit test checks the
  app's request carries no `Accept-Encoding`.
- **Caches:** `Cache-Control: no-store` keeps the reply out of OkHttp's and NSURLCache's stores (the server's `private,
  no-cache` would let NSURLCache keep it and answer a revalidation itself). Because a platform cache could still turn a 304
  into a 200 from its own store, **a 200 whose ETag equals the stored one is treated as a 304** (no write, no apply change).
- **Body cap:** a decompressed body over 4 MiB is refused (the budget is 1.2 MB of drawings plus a workspace of at most
  512 KiB and preferences of at most 64 KiB).

| Answer | Then |
|---|---|
| 200 JSON, envelope valid (7.1), `version` 1 | write the document file, then the record (ETag, `store_id`, revision, `saved_at`, `fetchedAt`); modules (7.3) |
| 200 with the stored ETag | as 304 |
| 200, `version` ≠ 1 or `format` wrong | keep the copy; `update_app` (only a broken server sends one) |
| 200, not JSON / shape refused / over 4 MiB | keep the copy; as a failure (`asOf`) |
| 304 | keep the copy; `fetchedAt` = now |
| 401 `error: invalid_token` | `session.rejected(token)`, then the same request once more; a second 401 is a failure |
| 401 otherwise | a failure; the session decides about sign-out on its own requests |
| 403 `insufficient_scope` | `no_scope` with the server's `message`; no more chart sync requests this run |
| 403 ban (either form) | `IpBanned` to the services guard (all traffic stops, P1 7.5) |
| 404, or a 200 HTML page | chart sync is gone on this server: `off` until the next discovery reading says otherwise |
| 429, 5xx, 503 `check_unavailable` or `unavailable`, no reply, idle or total timeout | keep the copy; a failure (`asOf`), tried again at the next open |
| An HTML page at any other status (nginx's 429, or its `limit_req` 503 on OpenAlgo's docker install; a proxy's 502 or 504) | keep the copy; a failure (`asOf`), never `off`: the status is read before the content type, as discovery does (`src/core/auth/discovery.ts`) |

Module downloads use the same transport (`GET <chartSync.modules><sha256>`, Bearer, idle and total timeouts, at most
`MODULE_MAX_BYTES` 262,144 bytes) and the same 401/403/ban rules; a 404 ("This indicator changed on OpenAlgo") skips that
hash until the next fetch of the state.

## 7. The local copy and the module cache

### 7.1 The envelope check (`src/core/chartsync/schemas.ts`)

zod, **shape only, never `.strict()`**: unknown keys pass through at every level (mobile PRD M4; server PRD "Additive within a
version"). Checked: `format`, `version`, `store_id` (16 hex or null), `revision` (integer ≥ 0), `saved_at` and `writer` (or
null), `workspace_context` (or null), `workspace` (null or an object with `panes` an array of at most 16 objects with string
`id`, `symbol`, `exchange`, `interval`, `chartType` and object `chart`; the chart internals are the library's to read in the
page), `drawings` and `drawings_changed` (objects of objects of objects), `drawings_omitted`, `preferences`, `custom_ids`
(at most 512 string→string), `modules` (items as 3.3, hashes `^[0-9a-f]{64}$`, at most 64 per kind, `id` `openscript:<stem>`).
A refused shape keeps the last copy.

### 7.2 The document

- `<Paths.document>/chart-sync/<pid>/state.json`: the `data` object as text (a setup can pass the roughly 2 MB per value
  Android's AsyncStorage holds, so it is a file, `expo-file-system` `File`, as `features/backup/io.ts` and
  `features/tools/files.ts` already use).
- The record, ProfileStorage name `chartSync` (KV, not `USER_CONTENT`): `{v: 1, origin, etag, storeId, revision, savedAt,
  fetchedAt, applied: {etag, revision, at} | null, epoch, beforeSyncTaken, lastResult}` (as built, `offerDismissedAt` is
  gone with the offer; the schema drops it from a record an earlier build wrote). The file is written
  first and the record last, so a crash leaves the old record over a file that is at least as new; a record whose `origin` is
  not the profile's `restOrigin` (a server move) is discarded with the files.
- "Clear data" (keep user content) drops the record: the next open fetches without an ETag and overwrites the file.

### 7.3 Modules

- `<Paths.cache>/chart-sync/<pid>/modules/<sha256>`: the text. The cache directory is not backed up on iOS and is left out of
  Android's auto-backup (and `allowBackup` is false anyway), which keeps the trader's sources out of cloud backups; a file the
  system clears is fetched again by hash.
- **Verified on write and on read:** `expo-crypto` `digestStringAsync(SHA256, text)` must equal the name it was asked by, before
  it is written and every time `readModule` serves it; a mismatch is deleted and reported `not_verified`. At most
  `MODULE_MAX_BYTES` each and `MODULES_MAX_BYTES` (4 MiB) in all; `MODULE_FETCHES_AT_ONCE` (4) downloads at once; hashes the
  manifest no longer lists are deleted after each successful state read.
- `readModule(kind, sha)` serves only a hash the current setup lists for that kind (an indicator hash is never served as a
  script and the reverse), never touches the network, and is the only way bytes reach the page (12.2).

### 7.4 Deletion and the copy from before sync

- Sign-out (`src/features/account/signOut.ts:24-41`) deletes `chart-sync/<pid>/` under both directories and the record
  (track A adds one call); so does a record whose origin is not the profile's. **Except `before-sync.json`, which goes with
  the user's content:** a sign-out that keeps content, and a server move, keep the chart's records (by then the web's
  projection) and so keep it; "delete my content" deletes it. (Final review fix wave: the first build deleted it at every
  sign-out, and the next sign-in's first apply then filed the web's setup as the phone's own.)
- **The first apply on a phone that already has chart records** (from 0.1.x or an API-key past) copies them to
  `<Paths.document>/chart-sync/<pid>/before-sync.json` (`{drawings, prefs}` as `readChartRecords` gives them) once
  (`beforeSyncTaken`), and never over an existing file. The Backup screen offers it as "Chart setup from before OpenAlgo web
  sync" (12.5); nothing else reads it.

## 8. Projection (`src/core/chartsync/project.ts`, pure)

The document and the phone's current rail preferences in; widget records and a report out. No library code runs here
(the native bundle never imports `openalgo-charts` at run time, section 15): the shapes are the library's
`restorePane` (`openalgo-charts@2.7.5 src/widget/layouts-target.ts:84-97`) and `instrumentDrawingsKey`, mirrored and pinned
by tests against the shared fixture.

### 8.1 The setup pane and the context

- **The setup pane** is `workspace.panes[0]`, the first chart of the web's layout (owner 8, server PRD open point 6), whatever
  `activePaneId` says.
- **The context** is `workspace_context` (`grid`, `ws:…`, `draft`). For an instrument, a pane's drawings are its entry in that
  context, or, when that context has none for the instrument, its entry in `grid`.

### 8.2 State (`oac-widget:chart:state`)

`{version: 1, symbol, exchange, interval, chartType, chart, rail}` from the setup pane: `chart` is the pane's `chart` with
`drawings` and `alerts` absent, `theme` is the phone's current one (the app keeps its palette), `rail` is the phone's current
`state.rail` with the pane's `magnet` and `stay` on top. `volume`, `comparisons`, `comparisonMode`, `layout`, `sync` are not used.
The pane's flat `settings` do not go into the state: they travel in `ChartSetupInit.settings` (11.4).

### 8.3 Drawings (`oac-widget:chart:drawings:<EX>:<SYM>`)

The key is rebuilt from the decoded exchange and symbol, the symbol in capitals, as the widget keys it
(`openalgo-charts@2.7.5 src/widget/widget.ts:767`): `NSE:M%26M` becomes `oac-widget:chart:drawings:NSE:M&M`. For each
instrument:

- every drawing of the setup pane's entry;
- from the other panes, only drawings on the price pane (`paneIndex` 0) not fixed to the screen (`space` ≠ `'viewport'`);
- an exact duplicate (same id, same content) is dropped; the same id with different content gets `-p<N>` (`N` the pane's
  index in `panes`);
- `groups` only from the setup pane, members limited to drawings kept, a group left empty dropped;
- the document's `version` is the highest of its sources; an instrument whose result is empty gets no record.

### 8.4 Interval favourites (`oac-widget:chart:timeframes`)

`preferences.timeframes` as it is (the same library format on both sides). Absent: no record (the widget's defaults).

### 8.5 Budget

Records are written newest `drawings_changed` first (the latest of an instrument's sources) until `PROJECTION_MAX_BYTES`
(1,200,000, UTF-8 of key and value) or `PROJECTION_MAX_RECORDS` (1,800), leaving room under the store's 1,500,000 and 2,000
(`src/dom/gateway/domStorage.ts:14-16`) for the session's own changes; a record over `PROJECTION_MAX_ENTRY_BYTES`
(1,000,000, `src/dom/bridge/schemas.ts:20`) is never written. The report counts what the budget left out, which joins the
server's `drawings_omitted` in `ChartSyncReport.drawingsLeftOnWeb`. `prepareChart(inst)` writes the opened instrument's record
when the budget left it out, evicting the written record with the oldest `drawings_changed`.

## 9. Before the reset: can this build read it

Native checks the local copy before anything is reset (mobile PRD; server PRD "Versioning"):

- the envelope `version` is 1 (checked at the fetch, again here for a copy written by an older build);
- each pane's `chart.version` ≤ `CHART_STATE_VERSION` of the bundled library (2 in 2.7.3 and 2.7.5; `restoreState` refuses a
  newer one, `src/core/chart-state.ts:260-262`);
- the major of `writer.library` ≤ the bundled library's major (2).

When any is newer, nothing is reset: the phone keeps its current chart setup (the last it could read, or its own) and the
status is `update_app`. A drawings document of a later version is not a reason to stop (the library reads it leniently,
`src/draw/migrate.ts:36-40`). The two numbers are `src/core/chartsync/libraryVersions.ts` constants, pinned by a test to the
installed `openalgo-charts` (they are equal in 2.7.3 and 2.7.5, so track A's test passes on either side of track B's bump).

## 10. Resetting the chart's storage

The phone owns its rail pins and last tools (`rail` inside the state, the `rail` key) and its shortcuts (`keymap`), and its
own templates. Everything else of the chart that the web's document describes is replaced at each apply.

### 10.1 The epoch

A per-profile integer in the `chartSync` record, 0 on a profile that never applied. **An apply bumps it first**, then:

1. removes every `chartDrawings:` record and the `oac-widget:chart:state` and `oac-widget:chart:timeframes` preferences
   (`src/dom/gateway/chartStorage.ts:13-28`);
2. writes the projected records with `writeChartRecords` (`:51-63`);
3. records `applied`.

A page posted before the bump can never land a write on the new setup (10.2), and a page posted after it waits in
`prepareChart` until step 3.

### 10.2 The storage gate

`ChartSync.storageHandler(pageEpoch)` (contract) is the chart page's storage handler: today's `createChartStorageHandler`
(one per profile, so its per-name write queues stay shared) wrapped so that **every message of a page whose `pageEpoch` is no
longer current is refused** (403, nothing stored): the write-behind of a page being replaced, flushed on `pagehide`, is
dropped. On a profile without chart sync it is today's handler and ignores the epoch. `useChartGateway`
(`src/features/chart/hooks/useChartGateway.ts:94`) takes it from the contract instead of building its own.

### 10.3 The page's journal and its settings marker

- `chart.init.setup.epoch` carries the epoch. Before it builds its storage, the page compares it with the epoch it last saw,
  kept beside the journal in its own `localStorage` as `oa-chart:epoch`; on any other one it removes `oac-widget-journal:chart`
  and records the new epoch, so a phone drawing still journaled from before the reset is never merged back over the web's
  setup. A lower epoch counts: sign-out, "Clear data" and a server move delete the record (7.2, 7.4), so epochs restart at 1,
  and `oa-chart:epoch` is the WebView's, shared by every profile. Within one epoch the journal works as today. (Where the page has no real `localStorage`, Android's in-memory
  stand-in, `safeLocalStorage()` returns null and there is no journal to clear, `src/dom/web/storage.ts:57-67`.)
- **Reconciled** (the PRD kept "settings applied this epoch" in the page's `localStorage`, which Android does not keep): the
  page records the epoch whose settings it applied in the bridged native storage, key `oac-widget:oa-mobile:settings-epoch`
  (outside the widget's `chart` namespace, so the widget never reads it; filed by `chartStoreName` as a preference). The reset
  leaves it. Settings are applied when `setup.settings` is not null and the marker is another epoch than `setup.epoch`. A
  marker above it counts: the marker is a `chartPrefs` key (USER_CONTENT), so sign-out and "Clear data" that keep content, and
  a server move, keep it while they delete the record and its epochs restart at 1, as for the journal above.

## 11. The chart page (`src/dom/chart/`, track B)

### 11.1 Without a setup

`chart.init.setup` absent or null (a server without chart sync, a device without Charts, `waiting`, and
any status before a first apply): the page builds exactly as today (`ChartDom.tsx:152-176`), byte for byte in behaviour, and
`ready` carries no `dropped` and no `customJs`.

**While the storage holds an applied setup** that the status does not let the page use (a 403 `insufficient_scope`,
`update_app`, chart sync gone from the server on a device, revision 0 after an apply), `prepareChart` still answers it, held:
the applied `customIds`, no module, `settings: null`, `customJs: false` (revision 0 adds its own manifest's OpenScript). So the
page still filters the web's stored studies (11.4) instead of handing the widget custom, OpenScript or unknown ids it would
refuse the whole layout over, or run a custom `ema` as the built-in. (Final review fix wave: the first build answered null
there.)

### 11.2 openalgo-charts 2.7.5 and openalgo-script 0.9.0 (task M1; the packages the design proves necessary)

- `openalgo-charts` 2.7.3 → **2.7.5**, the web's version (server `versions.json` `library: 2.7.5`), so both sides parse the same
  documents. Measured delta of the dist files: core +456 B, widget +6,042 B, indicators +3,049 B; the widget's lazy chunk names
  are unchanged (`src/dom/chart/eagerChunks.ts` keeps its list; `scripts/eager-chunks.test.mjs` proves it). `scripts/lib/pins.mjs`
  and `scripts/pins.test.mjs` move to 2.7.5; the tool pages run on it too and their suites must pass unchanged.
- **`openalgo-script` 0.9.0** (exact pin), new: the only implementation of the language, needed to compile the trader's
  OpenScript sources on the phone as the web does (`frontend/src/lib/trading/openscriptStudies.ts:113-129`). It is used as types
  in `src/dom/chart` and as the input of the generated runtime file (11.3); the native bundle never imports it. `metro.config.js`'s
  `FRONTEND_STUBS` for the tool pages stay (Strategy Builder keeps its stub).
- No other package: no `patch-package` (12.6 uses a repo script), no bundler (11.3 uses Metro, installed with Expo).
- **Worktree rule:** the bump changes `node_modules`, which the sibling trees share by symlink. Track B replaces its tree's
  `node_modules` symlink with its own `npm ci` from the new lock, never installs into the shared folder, and the merge step
  does the same in the integration tree.

### 11.3 Code the chart page loads only when the setup needs it (`public/chart-runtime/`)

**Reconciled** (the PRD bundled `openalgo-script` statically in the chart page): openalgo-script's `core` and
`adapters/charts` minify to about 580 KB, and the chart page may grow only about 103 KB before the 5 % rule
(`bundle-baseline.json` chartDom 2,091,588 → 2,196,167; today 2,092,664) and 237 KB before its 2,330,000 limit. So two
generated classic scripts ship beside the DOM pages, and the chart page loads them from its own origin (`script-src 'self'`)
only when the setup lists an OpenScript study or an indicator module:

- `public/chart-runtime/openscript-0.9.0.js`: `globalThis.OpenAlgoScriptRuntime = {lex, parseTokens, check, emit, sourceFile,
  DiagnosticBag, renderDiagnostics, descriptorFor}` (core plus `adapters/charts`), built with Metro's API from
  `scripts/chart-runtime/openscript-entry.js`, minified;
- `public/chart-runtime/indicator-worker-2.7.5.js`: `globalThis.OpenAlgoChartWorker = "<source>"`, a string holding the worker's
  code: the library's own `openalgo-charts.standalone.js` and `openalgo-charts.indicators.standalone.js` (each wrapped to run with
  `this` = the worker global) and the message loop `scripts/chart-runtime/worker-loop.js`.

Expo copies `public/` into `www.bundle/` beside the DOM pages for native builds (`expo/node_modules/@expo/cli/build/src/export/embed/exportEmbedAsync.js:281-282`);
`scripts/export.mjs` does the same for the local export so `check-dom-export` and the preview see them as a phone does. The page
resolves `chart-runtime/<file>` against its own bundle script's URL (a Metro dev server serves `public/` at the root).
`scripts/gen-chart-runtime.mjs` writes both, deterministically; they are committed and `--check` runs in CI's checks job (like
`gen:frontend:check`). Sizes are reported per file by `npm run bundles` (section 15).

### 11.4 Checking the setup before the widget (`src/dom/chart/setup.ts`, task M10)

The widget refuses a whole layout over one unknown study, or one whose inputs do not match the registered descriptor
(`openalgo-charts src/widget/widget-persist.ts:179-183, 194-219`, `src/model/indicator-dependencies.ts:126-141`), then toasts and
stops saving over it. So, when `setup` is present:

1. **Journal:** the epoch check of 10.3, before the storage is built.
2. **Register** the trader's code after the built-ins: OpenScript (11.5), then custom modules (11.6), each failure a dropped
   reason, none stopping the others.
3. **Filter** `state` read through the bridged storage: remove each study whose id is a key of `customIds` unless this page
   loaded that file's module — `custom_js_off` for every one while `customJs` is false; while it is true, `module_failed` when
   the file's module failed and `module_not_loaded` (with `file`) when the setup lists no module for that file — without this an
   overridden `ema` would compute the built-in EMA with the custom module's settings; then each remaining study whose
   `indicatorId` is not registered (`unknown_study`); an unknown chart type becomes `candlestick`.
4. **Build** without the state: take `state` out of storage, `createWidget` as today (it opens on the tapped instrument with
   its defaults and shows no toast), then `widget.restoreState(filtered)` with `symbol` and `exchange` set to the instrument
   the widget opened on and `interval` kept. It returns `{applied, reason}` instead of toasting. On a refusal, restore again
   without the study the report names (or, when it names none, without each remaining custom or OpenScript study in turn), at
   most once per study (`settings_mismatch`); the widget then saves what it applied as usual.
5. **Settings:** when `setup.settings` is not null and the marker (10.3) is another epoch than `setup.epoch` (a higher one is
   an older record's), `applyChartSettings(settings)`
   (it writes only keys it knows, `src/model/chart-settings.ts:869-874`), then the marker. So a pane the web built from stored
   preferences (`chart` holds only `version`, `grid`, `indicators`) still opens with the web's chart settings, and within an
   epoch the trader's temporary changes stay.
6. **Report** in `ready` (`ChartReady.dropped`, `ChartReady.customJs`): the sheet's list, nothing else.

`ChartDom.tsx` `withoutDownloads` sets `URL.createObjectURL` to `undefined` (`:103-107`) so the widget reports "This runtime
cannot save files"; the page keeps private copies of `createObjectURL`/`revokeObjectURL` taken before that, for 11.6 only.

### 11.5 OpenScript studies (`src/dom/chart/openscript.ts`, task M8)

- For each `setup.modules.openscript` entry the page asks native for the source (`GET /native/chart-script/<sha256>`), loads the
  runtime once (11.3), compiles as the web does (`lex`, `parseTokens`, `check`, `emit`) and registers `openscript:<stem>` with
  `descriptorFor`, category "OpenScript", hosted per chart, strategies with simulated orders only — a port of the web's
  `openscriptStudies.ts:579-673` (ported, not imported: `frontend-runtime-in-dom-tools` keeps the frontend out of `dom/chart`).
  A compile error drops that study: `script_newer` when the program's language version is newer than 0.9.0's, otherwise
  `script_error`.
- Instrument facts: `GET /native/chart-instrument?symbol=&exchange=`, which native forwards with the token (12.2), cached per
  instrument for the page's life, answering synchronously from the cache as the web's `instrumentFacts.ts` does.
- `openalgo-script` interprets programs and has no `eval`; OpenScript needs no policy change and does not mark the page.

### 11.6 Custom JavaScript indicators in a worker (`src/dom/chart/customModules.ts`, task M9)

**A custom module's code never runs in the chart page's realm** (mobile PRD, second review finding 3).

- **Gate:** only when `setup.customJs` is true (contract `CUSTOM_JS_PLATFORMS`, off on both platforms until the release-build
  device test passes there, section 14.5) and the runtime probe below passes. Otherwise every study from `customIds` is dropped
  `custom_js_off` ("not supported on this phone yet") and built-ins, OpenScript studies, settings and drawings still sync.
- **The worker:** one dedicated `Worker` per module from a `blob:` URL made from `OpenAlgoChartWorker` (11.3); a `blob:` worker
  inherits the page's policy, so `connect-src 'none'` and `script-src 'self' blob:` hold inside it; it has no DOM, frames,
  navigation, `RTCPeerConnection`, page storage or bridge. The module's bytes come from native (`GET /native/chart-module/<sha256>`,
  which marks the page, 12.3), are re-hashed with `crypto.subtle` where the page has it, become a `text/javascript` blob, and
  the worker imports that blob and calls its default export with the web's `api` (`{...core, ...indicators}`) and a
  `registerIndicator` that posts each descriptor's declarative parts (id, name, category, placement, inputs, plots, levels,
  panes) to the page, checked as the web checks them (`frontend/src/lib/trading/customIndicators.ts:118-161, 216-243, 365-418`).
  Blob URLs are revoked once imported.
- **The probe** (`ChartReady.customJs`), the runtime form of the PRD's M2 gate, run in the first worker before any module:
  `document`, `window`, `RTCPeerConnection`, `RTCDataChannel` undefined; `fetch` of a `data:` and of a `blob:` URL rejected and
  an `XMLHttpRequest` to `data:` failing (each succeeds without the policy, so a failure proves `connect-src 'none'` holds);
  `import('data:text/javascript,0')` rejected (`script-src` holds). Any other result is `policy_not_inherited`; a worker that
  cannot start is `no_worker`; a runtime that does not load is `runtime_failed`; then custom JS is off for that page.
- **Studies:** each declared indicator is registered in the page as an asynchronous study with the library's contract for
  values computed outside the bars' calculation (`createTier2Indicator`, `openalgo-charts/indicators`, `src/indicators/external.ts`):
  a calculation posts the bars and settings to the worker and resolves with the values the worker computed; a newer request
  or the study's removal cancels an older one; **2 s per request**. The page treats everything the worker posts as data, checks
  it against the descriptor (plot keys, lengths equal to the bars, finite numbers or null) and never evaluates it. The worker
  posts a number that is not finite as `null`, a gap, as the web draws it (the library's helpers, `sma`, `rsi`, `stdev`...,
  give `NaN` for the bars before their window fills); a string, an object or a wrong length is refused.
- **Failures** (each a dropped reason, none stopping the others): no default-exported function, never called
  `registerIndicator`, a descriptor error (`module_failed` with the detail); a module that needs the DOM, the chart object, a
  drawing or render hook, or a timer-driven fetch (`not_allowed`); a calculation that throws or runs past 2 s (`module_failed`).
- At most 64 modules and 4 MiB per page (the server's limits); workers are terminated when the page goes.

### 11.7 The chart policy and the prelude (tasks M9, M9a page side)

- `src/dom/web/csp.ts` exports `DOM_CSP_CHART`, the chart page alone's policy:

```
default-src 'none'; script-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:;
font-src 'self' data:; connect-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none';
worker-src blob:; form-action 'none'; base-uri 'none'
```

  No `'unsafe-eval'`, no `data:` in `script-src`, no network origin. Its dev form adds `'unsafe-eval'` and `connect-src 'self'` as
  `DOM_CSP_DEV` does. Every tool page keeps `DOM_CSP` byte for byte.
- The prelude takes the page's policy from the page that imports it: `ChartDom.tsx` imports a chart prelude
  (`src/dom/web/preludeChart.ts`, the same three steps as `prelude.ts:18-23` with `DOM_CSP_CHART`), the tool pages keep
  `prelude.ts`. `scripts/check-dom-export.mjs` checks each exported page holds its own policy literal.
- Both preludes remove `RTCPeerConnection`, `webkitRTCPeerConnection` and `RTCDataChannel` from the window as non-configurable,
  non-writable `undefined` properties before any other module (defence in depth; `frame-src 'none'` stays).

## 12. The chart host (track C)

### 12.1 Posting the setup

`ChartScreen` (`src/features/chart/screens/ChartScreen.tsx`) gets `useChartSync()` (null: today's behaviour), calls
`prepareChart(inst)` as one more source inside its `SOURCE_WAIT_MS` window, posts `chart.init` with `setup`, holds
`chartMounted()` while its page is mounted, keys `DomHost` by `page.n` and the epoch (`:434-442`), and starts a new page
when the state's epoch changes while mounted (the one remount of 5.4). The storage handler is `storageHandler(pageEpoch)`.

### 12.2 Bridge routes (task M7; `src/dom/gateway/chartRoutes.ts`)

Three `GET` routes beside history and search (`:48-60`), on the chart's request router (its cap of 8 in flight,
`src/dom/gateway/requests.ts`; the page asks for at most 4 of its files at once, scripts and modules together,
`FILES_AT_ONCE` in `src/dom/chart/nativeFile.ts`), matched by anchored `match` patterns, none forwarded as the page sent it:

| Path (`CHART_NATIVE_PATHS`) | Answer |
|---|---|
| `/native/chart-module/<64 hex>` | `readModule('indicator', sha)` as a JSON string body; 404 JSON when null. **Marks the page custom code** (12.3) before it answers. Never the network |
| `/native/chart-script/<64 hex>` | `readModule('openscript', sha)`; does not mark |
| `/native/chart-instrument` (`symbol` 1–64, `exchange` an app exchange) | `instrumentFacts(q, signal)`: the token in the header, no key; the reply bounded (64 KiB) and passed through; errors by `fromApiError` (never a 401 to a page) |

The routes exist only on a page whose setup is not null.

### 12.3 Guards while custom code is on the page (task M11)

- **Native decides, from what it serves.** A page is marked "custom code" before `chart.init` is posted whenever its
  `setup.modules.indicators` is not empty, and on any `/native/chart-module/` request; the mark lives on the screen's page object
  and goes with the page. Nothing the page sends (its `ready` included) sets or clears it.
- While marked: a `trade` intent opens the ticket even with one-tap on (`useChartIntents.ts:147-152`), so the chart's buy and
  sell buttons still work, through the ticket, where the trader sees the quantity; a link from the page is refused with the
  toast "Links are off while your own indicators are on this chart." (DomHost's link handling, `src/dom/bridge/DomHost.tsx:155`);
  `cancel` and `close` keep their fresh-book checks and native confirmations. Without a mark both behave as today, and
  `src/features/chart/intents.test.tsx` passes unchanged.
- **Order frames for the instrument on screen** (task M7b): the chart host's socket emulation passes an `order_update` frame to
  the page only when its symbol and exchange are the instrument of the chart's current history request
  (`src/dom/gateway/wsEmulation.ts:424-434`, created in `useChartGateway.ts:68`). Other hosts of the emulation are unchanged.

### 12.4 The line and its sheet (task M12)

`src/features/chart/components/ChartSetupNote.tsx` under the header, from `useChartSetupNote()` (`src/features/chart/hooks/`,
over `useChartSyncState()` and the page's `ready`). ux-bar globals: 360 dp, font scale 1.3, 44 dp targets, muted caption tone,
one line with ellipsis, the sheet scrolls.

| Status | Line (`chart-setup-note`) | Tap |
|---|---|---|
| `synced {asOf: null}` | "Chart setup comes from OpenAlgo web" | the sheet |
| `synced {asOf}` | "Chart setup comes from OpenAlgo web, as fetched on 28 Nov at 4:42 pm" (IST, the app's date format) | the sheet |
| `waiting` | "Chart setup from OpenAlgo web will appear when OpenAlgo can be reached" | the sheet |
| `empty` | "Open the chart on OpenAlgo web once to bring its setup here" | the sheet |
| `changed` | "Chart setup changed on OpenAlgo web. Reopen the chart to see it." | the sheet |
| `no_scope` | the server's sentence, else "This device was not allowed to read charts. Sign it out and sign it in again with Charts ticked." | — |
| `update_app` | "Update the app to use your chart setup from OpenAlgo web" | — |
| ~~`offer`~~ | removed with the API key (as built, device-only design 5.5): no line offers a sign-in, and no line has a "Not now" | — |
| `off` | nothing | — |

- **The hint:** after a storage write from a page that has reported `ready` to its state or drawings keys (seen by the host's
  wrapper of `storageHandler`), a `synced`/`changed` line reads "Changes made here last until the app is opened again" for 4 s.
- **The sheet** (`chart-setup-sheet`): the explanation of section 1; "Not available on this phone:" and one row per dropped study
  (`chart-setup-dropped`): `unknown_study` "{id} (needs a newer app)", `module_failed` "{id} (the indicator could not be loaded)",
  `module_not_loaded` "{id} (comes from your indicator {file}, which this phone does not run)", `custom_js_off` "{id} (not
  supported on this phone yet)", `not_allowed` "{id} (uses something this phone does not allow)", `settings_mismatch` "{id}
  (its settings do not match this phone's version)", `script_newer` "{id} (needs a newer app)", `script_error` "{id} (could not be
  compiled)"; a dropped study whose file the server skipped shows the server's reason instead: `contains_credential` "{id} (holds
  one of your saved keys or tokens, so OpenAlgo did not send it)", `too_large` "(too large to send to devices)", `too_many`
  "(more indicators than OpenAlgo sends to devices)", `outside_folder` "(not in OpenAlgo's indicator folder)", `not_verified`
  "(did not arrive intact; it is fetched again next time)"; and `chart-setup-left` "Drawings on {n} instruments stayed on
  OpenAlgo web." when `drawingsLeftOnWeb` > 0.

### 12.5 Backup

The Backup screen (`src/features/backup/screens/BackupScreen.tsx`) offers `beforeSync()`'s copy as "Chart setup from before
OpenAlgo web sync" (a file the share sheet saves, as the backup itself), and on a profile whose status is `synced`/`changed`
says under the restore: "Chart drawings restored here are replaced by OpenAlgo web's at the next open." The backup format is
unchanged.

### 12.6 The navigation lock (task M9a, defence in depth)

`@expo/dom-webview` lets page code navigate the WebView anywhere with the bridge attached (mobile PRD "The page can leave its
bundle today"). `scripts/patch-dom-webview.mjs` applies exact-text edits to the pinned version's native sources (Android: a
`shouldOverrideUrlLoading` that cancels any URL but the bundle's, no injection on other URLs, bridge calls dropped off the bundle;
iOS: `decidePolicyFor` cancelling every other navigation of any frame, `createWebViewWith` nil, messages dropped unless from the
main frame on the bundle's URL). It refuses to run when the package version or the expected text differs. **It is run by CI's
Android and iOS jobs before the native build** (and `spike.yml`), never by `postinstall` and never against the shared
`node_modules` of a worktree; its test applies it to a copy under `TMPDIR` and reads the result. No new package. Its native
behaviour is proved only on device (14.5); a CI build failure reverts it without touching the rest.

## 13. The mock server and the shared example (track A)

### 13.1 `dev/mock-server/chartSync.mjs`

On profile **2.0.3.7** only, behind a control so every existing flow and test is unchanged:

| Control | Default | Meaning |
|---|---|---|
| `chartSync` | `false` | `true`: `read:charts` leaves `RESERVED_SCOPES` (`dev/mock-server/state.mjs:8-9`) and is grantable and in `openalgo-mobile`'s defaults; discovery adds the `chart_sync` block built from the request's `Host` (`deviceAuth.mjs:360-397`); the three routes answer |
| `chartSyncDoc` | `null` | the stored setup: `'fixture'` (the shared example) or `{workspace, workspace_context, drawings, preferences, custom_ids, writer}`; each set is a new revision, the same `store_id` |
| `chartSyncReplace` | — | action: a new `store_id`, revision restarts |
| `chartSyncModules` | the fixture's two (read from `test/fixtures/chartSync/modules/`) | `[{kind: 'indicator' \| 'openscript', file, text}]`; `chartSyncSkipped` the manifest's `skipped` (default the fixture's) |
| `chartSyncVersion` | `null` | a forced envelope `version` (the broken-server test) |
| `chartSyncStall` | `null` | `{afterBytes, ms}` stop sending mid-body; `chartSyncTrickle {bytesPerChunk, everyMs}` (the idle-timeout tests) |

The routes follow 3.1: the guard order of the server (Bearer required on the device path, a token of a revoked grant 401
`invalid_token`, no `read:charts` 403 `insufficient_scope` with `WWW-Authenticate`), `v` negotiation, the budget order of the
server PRD (`GET state` "The view"), the content-addressed ETag `"cs1-<32 hex>"`, weak `If-None-Match` with `*`, gzip at ≥ 1 KiB
when asked, `Cache-Control`/`Vary` headers, revision 0 with `store_id: null`; the device manifest of 3.3 (every indicator `not_on_devices`, the digest over that view)
and modules by exact hash, OpenScript only, an indicator's hash the JSON 404 `not_on_devices`, 404 JSON otherwise;
instrument facts from the mock's instruments. With `chartSync` on, `deviceApprove`'s and `deviceAutoApprove`'s `scopes` accept `read:charts` (and a list without it gives the no-Charts grant). `failNext`/`delayNext` work on these paths. **Stats** `stats.chartSync = {stateReads,
notModified, moduleReads: {<sha>: n}, instrumentReads, lastQuery: {v, budget}, lastIfNoneMatch, lastAuth: {state, modules,
instrument}, gzipReplies}`; never a token.

### 13.2 Compat

- `test/compat/chartSync.test.ts` (ephemeral ports, `PROFILE 2.0.3.7`, `chartSync: true`, the fixture): a device sign-in through
  the existing fakes, then an open fetches 200 and writes the projected records into chart storage; the next open is a 304 with
  `If-None-Match`; modules fetched once and verified; a quick return sends one conditional read and applies nothing; a new
  revision on a long return applies; 503 `check_unavailable` keeps the copy; a grant without Charts sends nothing; no request
  carries an `apikey`; `stats.device.mcpHits` all zero.
- `test/compat/deviceServerKeyPath.test.ts` gains: with `chartSync: true`, the key path sends nothing to `/chart-sync/*`.

### 13.3 The shared example (`test/fixtures/chartSync/`, committed with this design)

`state-reply.json` (one GET reply widened from the server PRD's example to cover every projection rule) and the two modules it
names, with real hashes; `README.md` says what each case covers. Track A's projection and mock, and track B's page tests, all
read it; a track that finds the library refuses a part fixes it in its own commit and says so.

## 14. Tests

Jest 30; the `dom` project in jsdom for the chart page, as `src/dom/chart/chart.test.ts` does. Every case of the mobile PRD's
"Tests" section is kept and assigned:

### 14.1 Track A
- **Discovery:** a valid block gives `chartSync`; another origin, another path, a query, a downgrade or a non-integer `version`
  gives `null` with `availability.kind` still `on`; the block survives a profile save and load and the availability cache.
- **Fetch:** `?v=1&budget=1200000`; 200 stores the copy and the ETag; a 200 with an unknown field is accepted; the next request
  sends `If-None-Match`; 304 keeps the copy; a 200 with the stored ETag is a 304; 403 `insufficient_scope` gives `no_scope`
  with the server's sentence; 15 s of silence is abandoned and keeps the copy, a 40 s trickle is not; 60 s in all is the cap; an
  unknown `version` gives `update_app`; 503 `check_unavailable` keeps the copy; a discovery endpoint on another origin turns
  chart sync off; no request carries `apikey`; the token only as `Authorization`; no `Accept-Encoding` set by the app; a 401
  `invalid_token` retries once through `rejected`; a ban halts.
- **Modules:** a hash mismatch is discarded; a cached file changed on disk is refused on read; hashes not in the manifest are
  deleted; four downloads at a time; per-profile folders under the cache directory; sign-out deletes them; an indicator hash is
  never served as a script.
- **Projection:** every rule of section 8 against the fixture (setup pane `p0`; the state's shape with the phone's theme and rail
  pins; no `drawings`/`alerts` in the state's chart; context entry then `grid`; other panes' study-pane and screen-fixed drawings
  left out; the exact duplicate dropped; the clash suffixed `-p1`; the group filtered; `NSE:M%26M` → `NSE:M&M`; the emptied
  `NSE:SBIN` writes nothing; budget order by `drawings_changed`; the 1,000,000-byte entry skipped; the opened instrument always
  written).
- **When:** cold start applies; foreground after 119 s fetches but does not apply when unchanged; after 120 s applies; a new revision
  after 60 s with a chart mounted is stored, not applied, status `changed`, then applies at the next `prepareChart` with nothing
  else mounted; one sync at a time; the sign-in import (a fresh group) applies; a profile with no sign-in record (as designed,
  an API-key profile) and an older server send nothing; the apply waits for the unlock and never runs while not talking.
- **Before the reset:** a pane `chart.version` 3, or `writer.library` 3.0.0, resets nothing and gives `update_app`; a drawings
  document of version 4 does not stop the reset.
- **Reset:** the epoch drops a stale page's messages (a write after the bump is not stored); the reset removes drawings, state and
  timeframes and keeps `keymap`, `rail` and the settings marker; `before-sync.json` is written once.

### 14.2 Track B
- **Chart page:** an unregistered study is removed before the restore and reported; a study whose id is in `customIds` is
  removed unless its module loaded, so a custom `ema` with no module never runs as the built-in; an unknown chart type becomes
  candlestick; a study the descriptor refuses is dropped and the restore retried without it, with no widget toast; the settings
  are applied once per epoch with `applyChartSettings` and an unknown key is ignored (a marker above the epoch, after the
  record restarted, applies them again); the widget then restores the remaining
  studies and the drawings of `NSE:INFY` (extending the persistence round-trip at `chart.test.ts:879-941`, which still fails on
  any unexpected key); a newer epoch removes `oac-widget-journal:chart` before the storage is built and a journaled drawing from
  before the reset does not reappear (a lower epoch, after the record restarted, the same); the same epoch keeps the journal;
  without a setup the page is today's.
- **OpenScript:** the fixture's `rsi_div.oscript` compiles and registers `openscript:rsi_div`; a compile error is reported; facts
  are asked once per instrument.
- **Worker loader** (jsdom has no Worker: a fake worker that runs the loop in a separate `vm` context with no `document`): a module
  blob registers an asynchronous study whose values come from the worker; refused and reported each, without stopping the others:
  no default export, a throw, never registering, touching the DOM, a calculation past 2 s; values of the wrong length or not
  numbers are refused by the page (and one not finite that reaches it), while a helper's warm-up `NaN` draws as a gap; the
  probe's every failing case gives its `customJs` value; `customJs: false` loads nothing.
- **Policy and prelude:** the chart policy string exactly; every tool page's unchanged; the export check finds each; the prelude
  leaves `RTCPeerConnection`, `webkitRTCPeerConnection` and `RTCDataChannel` undefined and not redefinable.
- **M1:** the existing chart and tool suites pass on 2.7.5; the registry count is 2.7.5's built-ins; the export check passes;
  `gen-chart-runtime --check` is clean.

### 14.3 Track C
- **Guards:** with an indicator module in the setup, the page is marked before `chart.init` is posted; a `/native/chart-module/`
  request marks it too; a `trade` intent before `ready` and one after both open the ticket although one-tap is on; a link is
  refused with its toast; a `ready` claiming nothing does not clear the mark; with no module listed or requested, both behave as
  today.
- **Routes:** a hash that is not 64 hex, an unlisted hash and a script hash on the module path are refused; the module route never
  calls the network and marks the page; the facts route sends the token and no key; the routes are absent without a setup.
- **Order frames:** with the chart's history on `NSE:INFY`, an update for `NSE:INFY` reaches the page and one for `NSE:SBIN` does
  not; after the chart moves to `NSE:SBIN`, the reverse.
- **Line and sheet:** each status renders its sentence; the hint shows after a change and returns; no line offers a sign-in or a
  "Not now" (as built: the offer, which hid for 30 days when dismissed, is gone); the sheet lists dropped studies with their
  sentences and the instruments left on the web; 360 dp at font 1.3 with no clipping.
- **Screen:** `prepareChart` is awaited within `SOURCE_WAIT_MS`; `chartMounted` is held and released; an epoch change while mounted
  remounts once; without a provider the screen is today's.
- **Navigation lock:** the patch applies to the pinned version (a test reads the patched copies for the override and the
  delegate) and refuses another version.

### 14.4 The merge step (`2026-11-29-chart-sync-integration.md`)

`test/compat/chartSyncPage.test.ts`: the merged app against the mock with the fixture: an open fetches and applies; the jsdom chart
page posted with the setup restores `rsi` and the fixture's drawings, compiles the OpenScript study through the generated runtime
file, and with the switch off drops `ema`, `vwap_bands` and `oi_feed` as `custom_js_off` (the sheet shows `oi_feed` with the
server's `contains_credential`); with the switch forced on in the test (the fake worker of 14.2), `vwap_bands` loads and `ema` is
`module_not_loaded` (`my_ema.js`, which the server does not list); a phone drawing is gone after the next long open. Then the full
local suite, the bundles (section 15) and the 360 dp screenshots.

As built (final review fix wave, `test/compat/chartSyncPage.test.ts`): the mock sends the device manifest of 3.3, so the
sheet's `vwap_bands` row is the page's `custom_js_off` (its server reason `not_on_devices` read as `other`); the page is
answered by the chart screen's own gateway (`useChartGateway` under the app layout's providers); the long open runs with the
chart mounted; and the leak scan of the brief's item 3 closes it. The switch-forced-on case is not run: a 2.0.3.7 server sends
a device no custom JavaScript indicator, and the switch stays off on both platforms for 0.2.0 (the worker loader keeps its page
tests of 14.2).

### 14.5 Device test (task M13, the PRD's M2 gate; controller and owner)

Release builds from CI (`spike.yml`) on one Android phone and one iPhone, against a scratch OpenAlgo 2.0.3.7 from
`feat/chart-sync` (never the owner's running server, never ports 5000/8765 of this machine): a phone and a browser side by side. A
diagnostics build with `CUSTOM_JS_PLATFORMS` on: `ready.customJs` is `ok`; module code in the worker calling `fetch`,
`XMLHttpRequest`, `WebSocket`, `EventSource`, `importScripts`/`import()` of a remote URL and `new Worker` of a remote URL is blocked;
`RTCPeerConnection`, `RTCDataChannel`, `document`, `window` are undefined in the worker; the fixture's indicator draws through the
asynchronous study; with the navigation lock, `location.href`/`assign`/`replace`, `window.open`, a `target=_top` link, a meta refresh
and a form from page code are cancelled and the page stays on its bundle, and a remote page posting `$$native_action` reaches no
handler; an OpenScript study draws; an app open after a web change shows it; a phone drawing is gone after the next open. **The
result is recorded in this design** (a section "Device test result" added by the merge step) and only then does the merge step flip
`CUSTOM_JS_PLATFORMS` for a platform that passed; a platform that fails ships without custom JS only.

### 14.6 e2e (track C; CI only)

`e2e/chart-sync-device.yaml` on the `PROFILE 2.0.3.7` matrix entry: a mock script before onboarding sets `{"chartSync": true,
"chartSyncDoc": "fixture"}` (rulings 15: no `launchApp` before the onboarding flow), then `onboarding-device` with Charts approved,
a watchlist instrument's chart, `chart-ready`, `chart-setup-note` with "Chart setup comes from OpenAlgo web", the tap shows
`chart-setup-sheet`; taps on the live chart set `waitToSettleTimeoutMs: 500`. Every new id is in `e2e/README.md` in the same commit.

## 15. Budgets

| Bundle | Today (`a9f240e`, measured) | Limit / 5 % cap | Chart sync may add |
|---|---|---|---|
| chartDom | 2,092,664 | 2,330,000 / 2,196,167 | **≤ 52,336 B → ≤ 2,145,000** (2.7.5 ≈ 9.5 KB; setup, OpenScript host, worker loader ≈ 40 KB) |
| android (Hermes) | 6,666,030 | 7,000,000 / 6,787,078 | ≤ 70,000 B (core/chartsync, conditional GET, the note and sheet, routes) |
| ios (Hermes) | 6,561,541 | 7,000,000 / 6,682,636 | ≤ 70,000 B |
| tool DOM pages | as measured | their limits | 0 (the 2.7.5 delta only where a page uses the library) |
| `public/chart-runtime/` (`chartRuntime`) | 1,576,465 (at `f8fa16a`: worker 869,004 + OpenScript 707,461) | **1,655,288** (measured + 5 %, the controller's ruling; the files together) | `openscript-0.9.0.js` ≈ 0.7 MB, `indicator-worker-2.7.5.js` ≈ 0.87 MB; loaded only when the setup needs them |

Measured on the contract commit (this design's first): android 6,667,010 (+980 B), ios 6,562,599 (+1,058 B), chartDom
2,092,664 (byte-identical), every tool page unchanged; that growth counts inside the 70,000 B.

The native bundle never imports `openalgo-charts` or `openalgo-script` at run time (track A adds a dependency-cruiser rule:
outside `src/dom/(chart|tools)`, imports of either are type-only). Over a figure, shrink the work; never raise a limit.

## 16. Interfaces fixed for parallel work

### 16.1 Committed with this design

| File | What it fixes |
|---|---|
| `src/core/chartsync/contract.ts` | constants (`CHART_SYNC_VERSION`, budget, timeouts, module limits, projection limits, `CUSTOM_JS_PLATFORMS`; as designed also `OFFER_SNOOZE_MS`, removed with the offer), `ChartSyncStatus`, `SkippedModule`, `ChartSyncReport`, `ChartSyncState`, `ChartRecordsCopy`, the `ChartSync` interface, `ChartSyncContext`, `useChartSync()` and `useChartSyncState()` (null without a provider) |
| `src/core/auth/contract.ts` | `CHART_SYNC_PATHS`, `ChartSyncEndpoints`, `DeviceEndpoints.chartSync?` |
| `src/dom/bridge/protocol.ts` | `ChartSetupInit`, `ChartModuleRef`, `ChartScriptRef`, `ChartInit.setup?`, `CHART_NATIVE_PATHS`, `DROPPED_REASONS`/`DroppedStudy`, `CUSTOM_JS_PROBES`/`CustomJsProbe`, `ChartReady.dropped?`/`customJs?` |
| `src/dom/bridge/schemas.ts` | the `ready` event accepts `dropped` (≤ 256, each `{id ≤ 128, reason, file? ≤ 128, detail? ≤ 200}`) and `customJs`, strictly |
| `test/fixtures/chartKeys.ts` | `timeframes` and `journal` widget keys |
| `test/fixtures/chartSync/` | the shared example |

Only a design change edits these; a track that needs one stops and reports.

### 16.2 Who produces and who consumes

| Interface | Produced by | Consumed by |
|---|---|---|
| `ChartSync` (all methods) and `ChartSyncContext` provided in `src/app/(app)/_layout.tsx` | A | C |
| `ChartSetupInit` in `chart.init` | A builds it (`prepareChart`); C posts it | B |
| `ChartReady.dropped` / `customJs` | B | C (the sheet, a log line `chart open … customjs <probe>`) |
| `CHART_NATIVE_PATHS` routes | C (over A's `readModule`, `instrumentFacts`) | B |
| `storageHandler(pageEpoch)` and the epoch gate | A | C (the gateway), B (sees refusals as today's refused storage) |
| The settings marker key `oac-widget:oa-mobile:settings-epoch` | B writes it | A's reset leaves it |
| `public/chart-runtime/*` | B | B (the page); the merge step's compat test |
| `CUSTOM_JS_PLATFORMS` | the contract (both false) | A puts it in `setup.customJs`; the merge step flips it after 14.5 |
| `test/fixtures/chartSync/` | this commit | A, B, merge step |

### 16.3 File ownership

| Track | Owns (creates or edits) |
|---|---|
| **A — Sync core and mock** | `src/core/chartsync/**` but `contract.ts` and its test; `src/core/http/conditional.ts` (+ test); `src/core/auth/discovery.ts` (+ test); `src/core/config/profile.ts` (+ test); `src/core/services/services.tsx`, `deps.ts` (+ `services.chartsync.test.ts`); `src/app/(app)/_layout.tsx` (the provider only); `src/dom/gateway/chartStorage.ts`, `domStorage.ts` (+ tests); `src/features/account/signOut.ts` (one call + test); `.dependency-cruiser.cjs` (the two rules of 4.5 and 15), `scripts/boundaries.test.mjs`; `dev/mock-server/**`; `test/compat/chartSync.test.ts`, `test/compat/deviceServerKeyPath.test.ts`; `test/helpers/mockServer.ts` (stats type) |
| **B — Chart page** | `package.json`, `package-lock.json`; `scripts/lib/pins.mjs`, `scripts/pins.test.mjs`, `scripts/eager-chunks.test.mjs`; `src/dom/chart/**`; `src/dom/web/csp.ts`, `prelude.ts`, new `preludeChart.ts`, `src/dom/web/web.test.ts`; `scripts/check-dom-export.mjs` (+ test), `scripts/lib/dom-export.mjs` if needed, `scripts/export.mjs` (+ test), `scripts/check-bundles.mjs` (the runtime files' report line, + test); `scripts/gen-chart-runtime.mjs` (+ test), `scripts/chart-runtime/**`, `public/chart-runtime/**`; `jest.config.js` (the `dom` project's transform for `openalgo-script`); `test/fixtures/chartKeys.ts` (comment only); `.github/workflows/ci.yml` — the checks job's `gen-chart-runtime --check` step only |
| **C — Chart host, guards and the line** | `src/dom/gateway/chartRoutes.ts`, `wsEmulation.ts` (+ tests); `src/dom/bridge/DomHost.tsx` (link policy) (+ `domHost.test.tsx`); `src/dom/bridge/schemas.ts` past the contract; `src/features/chart/**`; `src/features/backup/screens/BackupScreen.tsx` (+ test); `test/helpers/fakeChartSync.ts`; `scripts/patch-dom-webview.mjs` (+ test); `.github/workflows/ci.yml` (native jobs' patch step, the e2e entry) and `spike.yml`; `e2e/chart-sync-device.yaml`, `e2e/README.md`, `scripts/e2e-ids.test.mjs` if needed; `README.md` (a chart sync section) |

No file has two owners (`ci.yml`: B one step in the checks job, C the native and e2e jobs, separate hunks). The merge step owns
`bundle-baseline.json` (a rebaseline only with the owner's OK), the design's device-test section and the `CUSTOM_JS_PLATFORMS` flip.

### 16.4 Merge order

A, B and C build at the same time from the contract commit. Merge **B first** (its package bump gives the integration tree its own
`node_modules` from the new lock, so A and C are merged and tested on 2.7.5), then A, then C, then the merge step. No track needs
another's code to compile: C's screen and gateway take `useChartSync()` (null until A's provider is merged: today's behaviour), B's
page reads `setup` (null until C posts it: today's path).

## 17. The PRD's tasks, by track

| Mobile PRD task | Track | Note |
|---|---|---|
| M1 openalgo-charts 2.7.5, openalgo-script 0.9.0 | B | 11.2 |
| M2 worker and navigation spike (gate) | B (the probe, 11.6) + merge step / owner (14.5) | Agents cannot build or run release builds; the probe makes the gate a reading on device |
| M3 conditional reads with the device token | A | `conditional.ts`, 4.3, 6 |
| M4 local copy and module cache | A | 7 |
| M5 projection | A | 8 |
| M6 when it syncs, and the reset | A (controller, services, epoch, reset) + C (the screen's wait and remount) | 5, 10, 12.1 |
| M7 bridge and gateway | contract (types, ready schema) + C (routes) | 12.2 |
| M7b order frames | C | 12.3 |
| M8 OpenScript on the chart page | B | 11.5, runtime per 11.3 |
| M9a navigation lock | B (prelude) + C (native patch) | 11.7, 12.6 |
| M9 custom indicators in a worker | B | 11.6 |
| M10 check the setup before the widget | B | 11.4 |
| M11 guards | C | 12.3 |
| M12 the line and its sheet | C | 12.4 |
| M13 device test and documents | merge step / owner (device), C (README, e2e) | 14.5, 14.6 |

## 18. Calls, risks and questions

**Calls (the owner may overrule):**
1. **OpenScript and the worker runtime load from `public/chart-runtime/`**, not the chart page's bundle: the bundle cannot hold
   openalgo-script within the 5 % rule (11.3). They load only when the setup lists one.
2. **The sync core is in `src/core/chartsync/`**, not `features/` (4.6).
3. **A bad `chart_sync` block turns chart sync off and leaves device sign-in on** (4.1).
4. **The settings marker lives in native storage**, so Android applies the web's settings once per epoch too (10.3).
5. **A quick return never resets**, even with no chart on screen: a new revision found then is applied at the next chart open or
   the next long open (5.3).
6. **The navigation lock is a repo script run by CI**, not `patch-package` and not `postinstall` (12.6).
7. **The mock's chart sync is behind a control** on 2.0.3.7, so the device sign-in suite and e2e flows see no new scope.

**Risks:**
- The server is built in parallel; the mock follows the server PRD at `6a531eda9` and its server-store branch (`state_reply`,
  `chart_sync_service.py`). A later server change is a design change here; the merge step checks the PRD's commit again.
- A `blob:` worker might not inherit the policy on a release WebView, or the library's standalone build might not run in a worker:
  the probe and the device test decide per platform, and the fallback is built-ins, OpenScript, settings and drawings.
- `public/` must reach `www.bundle/` in the release builds (Expo's embed export does so today); the device test confirms the runtime
  files load from a release build.
- The 2.7.5 bump also moves the tool pages' library; their suites must pass unchanged, or track B stops and reports.
- Native code (the navigation lock) is compiled only in CI; the controller pushes only with the owner's OK.

**Questions for the owner** (repeated in this run's structured reply):
1. Custom JavaScript indicators in 0.2.0: built behind the worker loader, the runtime probe and a per-platform switch that the
   release-build device test turns on. Ship each platform that passes with them, or ship 0.2.0 without them everywhere (the
   server PRD's recommendation) and turn them on in 0.2.1?
2. The two package changes: `openalgo-charts` 2.7.3 → 2.7.5 (web parity; ≈ 9.5 KB in the chart page) and the new `openalgo-script`
   0.9.0 (the only way to compile OpenScript on the phone). OK to add?
3. The chart runtime files (≈ 0.6 MB OpenScript, ≈ 0.85 MB indicator worker) ship beside the DOM pages, outside every measured
   bundle. Add a `chartRuntime` budget line at merge (measured + 5 %)?
4. The API-key profile's "Sign in with a code to use your chart setup from OpenAlgo web" on the chart line (as designed), or only in
   Settings/Account? (Settled by the device-only change: no API-key profile exists, and the offer is removed.)
5. The navigation lock patches `@expo/dom-webview`'s native code, which only CI compiles and only the device test proves. Keep it in
   0.2.0 as defence in depth (dropped if CI cannot build it), or move it after 0.2.0?
6. Keep "one-tap opens the ticket and links are refused while a custom indicator is on the chart" even with the worker (the server
   PRD's open point 2)? The design keeps it.
