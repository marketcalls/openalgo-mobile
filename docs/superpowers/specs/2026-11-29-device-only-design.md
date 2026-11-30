# OpenAlgo Mobile: device sign-in only, OpenAlgo 2.0.3.7 or later — design

**Status:** design for the owner's binding decision of 29 Nov 2026; ready to build in three parallel tracks and one integration step · **Date:** 2026-11-29 · **Release:** 0.2.0 (the full launch)

**Owner decision:** `.superpowers/sdd/device-auth/decisions.md` item 13 ("there are NO existing 0.1.0 users"; "yes require 2.0.3.7 or higher to use the latest device sign in"); requirements `.superpowers/sdd/device-auth/device-only-brief.md`. **Server contract:** `openalgo-chartsync/docs/prd/device-auth.md` and `chart-sync.md` on `feat/chart-sync` at `ce9097b40` (read only). **Designs it changes:** `2026-11-28-device-signin-design.md` (cited "DS n") and `2026-11-23-openalgo-mobile-phase1-design.md` ("P1 n"). **Base:** `f8fa16a` (plan F, the owner's batch, device sign-in, chart sync). **Branch:** `phase1/v0.2.0-deviceonly`.

**As built, owner decisions of 29 Nov 2026 (evening; they answer section 11's questions 1–3):**
1. **Discovery is the gate, not the version.** "The app accepts a lower version whenever discovery says device sign-in is on": the candidate (`feat/chart-sync` at `ce9097b40`) names 2.0.3.6 and is signed in to. The probe refuses no OpenAlgo on its version (it returns caps for any; `versionSource: 'none'` for one older than the 2.0.3.0 marker), and `serverStep` reads discovery on every OpenAlgo: on → the code at any version; off or unusable → `/device-off`; none → `/update` with the version the server names, unless that version is 2.0.3.7 or later (a proxy dropping `/.well-known/`: `/device-off`'s `missing`). `MIN_SERVER_VERSION = '2.0.3.7'` stays as the release the update screen names ("Update OpenAlgo to 2.0.3.7 or later", "This server runs OpenAlgo X"); it refuses nothing. Account's caption for a server that names no version reads "OpenAlgo version unknown". The mock has a 2.0.3.6 profile (2.0.3.7's features, app-info 2.0.3.6). Section 3's table and 4.2's rows below are marked where this changes them.
2. **The real-server check** signs in as built (an interactive approval); it skips only a server without device sign-in, whatever its version.
3. **The turned-off screen gives in-app steps**, and device sign-in is now switched in OpenAlgo web's **Admin → Device sign-in** (`/admin/device-sign-in`, built on the server branch in parallel), off by default on fresh and upgraded installs, with no `.env` key left for it. `/device-off` is therefore the usual first run: turned off and off say an admin turns it on there, then Check again, no restart; `device-off-env` is gone and `device-off-admin` "Open Device sign-in admin" opens `{server}/admin/device-sign-in` in the browser (`openServerPage`). Not ready keeps its `API_KEY_PEPPER` advice. The banner and Setup help say the same (4.1, 4.2 below). The mock keeps device sign-in on so every flow signs in, and says a real server starts with it off.

**Fixed interfaces:** section 9 and the code committed with this design (`src/core/http/clients.ts`, `src/core/credentials/secureKV.ts`, `test/helpers/signedIn.ts`, `RealtimeDeps.onKeyInvalid` made optional). **Track briefs:** `2026-11-29-device-only-track-{A,B,C}.md`; the merge step is `2026-11-29-device-only-integration.md`.

---

## 1. Intent

0.2.0 is the first release anyone will install, so the app has one way in: **device sign-in** (DS 1–11). The API key path that DS 4–13 kept beside it goes, with every place that holds, sends, checks, backs up or explains a key, and every path that exists only for a 0.1.0 install.

What changes:
- **Floor.** OpenAlgo **2.0.3.7** (was 2.0.3.0). Below it: "Update OpenAlgo to 2.0.3.7 or later" in onboarding and Server settings. (As built: discovery is the gate, not the version; see the note above.)
- **Onboarding.** Server address → discovery → "Sign in with this device" → live feed → save. A 2.0.3.7+ server whose device sign-in is switched off gets the **"Device sign-in is turned off on this server"** screen (as built: with the button to OpenAlgo web's Admin → Device sign-in), never a key field (section 4).
- **Wire.** REST sends `Authorization: Bearer` only; no `apikey` in any body or query. The live feed authenticates with `access_token` only; the `api_key` frame is gone.
- **Account.** "This device" with its permissions and "Sign out of this device". No change key, no switch of method, no migration card, no LIVE/ANALYZE switch (a device never had it, DS 8.5).
- **Storage.** No API key in the secure store, no `hasKey` marker, nothing key-shaped in a backup; 0.1.0's watchlist and backup formats are no longer read.
- **Tests and tooling.** Every unit, compat and Maestro flow signs in with a device code on the mock (`deviceApprove`); the mock defaults to 2.0.3.7; CI's e2e runs 2.0.3.7 only.

What does not change: device sign-in itself (DS 4.3 validation, 5 onboarding, 7 tokens, 9 live feed, 10 revocation, 11 Remote MCP), "This device" and its sign-out, App Lock (P1 7.2), the broker-logged-out banner and its 60 s funds re-check (P1 7.1, 7.6; owner 2026-11-28), every order rule (P1 7.10, DS 8.4), chart sync, budgets (they shrink; no limit is raised).

## 2. Binding rules

| Rule | Source | Where |
|---|---|---|
| OpenAlgo ≥ 2.0.3.7, else "Update OpenAlgo to 2.0.3.7 or later" (as built, owner 29 Nov evening: any version whose discovery answers; "Update OpenAlgo…" for a server without it) | Owner 13 | 3, 4 |
| 2.0.3.7+ with device sign-in off: a clear "turned off" screen, never an API key fallback | Brief 1 | 3, 4 |
| Nothing a user can reach and no dead production code keeps the API key path | Brief 2, controller | 5, 7, 9.6 |
| No 0.1.0 migration offer or upgrade path | Owner 13, brief 3 | 6 |
| Tokens are secrets: secure store only, never in a WebView, bridge message, log or backup (DS 14) | Controller | 7, 8 |
| Single-flight refresh; revoked → the signed-out screen; order safety, App Lock, the broker banner and 60 s re-check unchanged; chart sync keeps working | Controller | 1, 8 |
| Tests, mock and e2e on device sign-in with the mock's approval control; CI e2e 2.0.3.7 only | Brief 4 | 8 |
| testIDs mirrored in `e2e/README.md` in the same commit; rulings 15 for flows; ux-bar G-rules at 360 dp and font 1.3 | fixwave-rules, rulings, ux-bar | 4, 8 |
| No package; never `/Users/openalgo/openmobile/openalgo` or ports 5000/8765; mocks on 5099/8799 or ephemeral | fixwave-rules | briefs |

## 3. What each server answer leads to

The probe is unchanged (P1 7.1) except its floor (`MIN_SERVER_VERSION = '2.0.3.7'`). Discovery (DS 4) is read after every probe that passed, and its answer now decides between signing in and explaining why not. "Version" is app-info's.

**As built (owner, 29 Nov evening):** the probe has no floor and no `too_old`; `serverStep` makes `too_old` itself, from discovery. The table's first row becomes: probe `ok` at any version, discovery `absent`, version below 2.0.3.7 or none → `/update` (with that version, or none) / the address's error lines. Its `ok, any version, on` row holds below 2.0.3.7 too (the 2.0.3.6 candidate), and so do the `off` and `unusable` rows (`/device-off`).

| Probe | Discovery (`GET /.well-known/openalgo-device`) | Onboarding goes to | Account → Server settings, new address |
|---|---|---|---|
| `too_old` (version < 2.0.3.7, or no app-info and no 2.0.3.0 marker) | not read | `/update` | the address's error lines: 4.2's sentence |
| `ok`, any version | `on` (DS 4.2–4.3) | `/device` | `auth.moveTo` as today |
| `ok`, version null (app-info silent) | `absent` | `/update` with no version: a server that names no version and has no discovery is older than 2.0.3.7 | the address's error lines, as `too_old` |
| `ok`, version known (so at least the floor) | `absent` (404/HTML: a proxy that drops `/.well-known/`, or a damaged install) | `/device-off`, variant `missing` | `server-no-device` |
| `ok` | `off: turned_off` (switched off in OpenAlgo web's Admin → Device sign-in, as every install starts) | `/device-off`, variant `turned_off` | `server-no-device` |
| `ok` | `off: server_not_ready` (`API_KEY_PEPPER` < 32 characters) | `/device-off`, variant `not_ready` | `server-no-device` |
| `ok` | `off: other` | `/device-off`, variant `off_other` | `server-no-device` |
| `ok` | `unusable: version / address_mismatch / scopes` (DS 4.2) | `/device-off`, the matching variant | `server-no-device` |
| `ok` | `unknown` (no reply, 5xx) | stays on `/server`: error line "Couldn't check whether this server offers device sign-in. Try again." (`server-continue` tries again) | unreachable, as today |
| `ok` | `unknown` with a ban | stays on `/server` with the ban copy; all traffic stops (P1 7.5) | as today |
| `banned`, `unreachable`, `not_openalgo`, `url_error` | — | as today | as today |

The rows are `serverStep`'s result (`{kind:'ok', url, caps, device}`, section 9.2) plus the routing in `useServerSubmit`; the same function runs for the signed-out screen's "Sign in again" and the turned-off screen's "Check again". The device screen's `gone` (the code endpoint vanished after discovery said on) runs the server step again instead of opening a key screen.

**A running app** (device profile) keeps DS 10.2's statuses, with new sentences and no key action: `turned_off` and `not_offered` show `banner-device-off` with "Try again" (`lifecycle.retrySignIn`); `refused` as today. A server downgraded below 2.0.3.7 surfaces as `not_offered` at the next refresh; nothing else changes (the re-probe already keeps its caps on `too_old`).

## 4. Copy: the turned-off screen and every changed sentence

### 4.1 `/device-off` (`device-off-screen`, header "Device sign-in")

Layout as the device screen (DS 5.2): 16 dp padding, dark first, every line wraps at 360 dp and font 1.3 (ux-bar G2, G4, G9, G13), one primary action ≥ 48 dp in view with no scroll for every variant.

| Variant | `device-off-reason` (heading) | `device-off-fix` | `device-off-env` (monospace, selectable) |
|---|---|---|---|
| `turned_off` | **Device sign-in is turned off on this server** | As built: "OpenAlgo Mobile signs in only with a code you approve on the OpenAlgo web. Device sign-in starts off: an admin turns it on in OpenAlgo web under Admin → Device sign-in. Then tap Check again. OpenAlgo needs no restart." | as built: none; `device-off-admin` "Open Device sign-in admin" |
| `not_ready` | Device sign-in is not ready on this server | "Its API_KEY_PEPPER is shorter than 32 characters. Change it only as OpenAlgo's upgrade/rotate_pepper.py describes, then restart OpenAlgo." | — |
| `off_other` | Device sign-in is off on this server | As built: "An admin can turn it on in OpenAlgo web under Admin → Device sign-in. Then tap Check again. OpenAlgo needs no restart." | as built: none; `device-off-admin` |
| `missing` | This server did not answer the device sign-in check | "It runs OpenAlgo {version}, but {host}/.well-known/openalgo-device did not answer. If nginx, Cloudflare or another proxy sits in front of OpenAlgo, let that path through to it." | — |
| `version` | This server's device sign-in is newer than this app | "Update OpenAlgo Mobile, then check again." | — |
| `address_mismatch` | This server's sign-in links point to another address | "They do not match {host}. Enter the address you open OpenAlgo with in a browser." | — |
| `scopes` | This server does not offer what the app needs | "Its device sign-in offers no Market data or Account permission, which the app needs to show prices and your books." | — |

As built, the last column is gone (no `.env` key exists for device sign-in): on `turned_off` and `off_other`, `device-off-admin` (secondary, above "Check again") opens `{server}/admin/device-sign-in` in the browser at the address being onboarded, and "Check again" with it on goes straight to the device code.

Below, for every variant: `device-off-check` **"Check again"** (primary: the server step at the same address, routed by section 3), `device-off-back` "Change address" (back to `/server`), `device-off-help` "Setup help" (link). No "Use an API key" anywhere.

### 4.2 Other sentences

| Where (owner track) | testID | Old | New |
|---|---|---|---|
| Update screen (B) | `update-floor` (new) | "This server needs OpenAlgo 2.0.3.0 or later." | **"Update OpenAlgo to 2.0.3.7 or later"** (`MIN_SERVER_VERSION`), then `update-version` (new) "This server runs OpenAlgo {v}." or "This server does not say which OpenAlgo it runs.", then the native and Docker steps as today |
| Server settings, too old (B) | — (the address's error lines) | "Update OpenAlgo: Native install: … Docker: …" | "Update OpenAlgo to 2.0.3.7 or later. This address runs OpenAlgo {v}." then the native and Docker steps |
| Server settings, no device sign-in (B) | `server-no-device` | "…or switch to an API key first." | "This address does not offer device sign-in (it is turned off there, or its OpenAlgo is older than 2.0.3.7). Use the address you signed in with." |
| Account version caption (B) | `account-version` | "unknown, 2.0.3.0 or later" | "unknown, 2.0.3.7 or later" (`MIN_SERVER_VERSION`); as built "version unknown" ("OpenAlgo version unknown"): no floor is claimed once discovery is the gate |
| http warning (B) | — (`COPY.httpWarning`, above `http-ack`) | "…your API key or sign-in included…" | "…your sign-in included…" |
| Device screen start refusal (B) | `device-error` | "…did not accept this app ({error}). Use your API key." | "This server's device sign-in did not accept this app ({error})." with `device-cancel` only (no retry: it cannot help) |
| Signed-out screen (B) | — | "Sign in again" + "Use an API key instead" | "Sign in again" only |
| Lost phone (B) | `lost-step-1` | device: Connected devices; key: regenerate the key | One step: "On the OpenAlgo web, open Connected devices and sign out '{name}'. It stops at once, live feed included. Your API key and other apps are not affected." plus `lost-password` (new) "No web access to hand? Changing your OpenAlgo password also signs out every device." |
| Sign out (B) | — | API key: "Only regenerating the key…" | Device copy only (DS 12.4) |
| Backup screen (B) | — | "…never contains your API key or server address." | "…never contains your sign-in or server address." |
| Setup help, "Device sign-in" item (B) | `help-device` | "…instead of the API key. The app offers it when the server does, and asks for the API key otherwise." | 1. "OpenAlgo Mobile signs in with a short code you approve on your OpenAlgo web. It needs OpenAlgo 2.0.3.7 or later and never holds your API key." 2. "Your OpenAlgo account needs an API key (the web's API Key page): signed-in devices use it on the server and never see it." 3. as built: "Device sign-in starts off on OpenAlgo. An admin turns it on in OpenAlgo web under Admin → Device sign-in; OpenAlgo needs no restart. Until then the app says it is turned off, with a button to that page." 4–5. Today's approval-page and Connected-devices lines |
| Running app banner (A) | `banner-device-off` | turned_off "…or use your API key."; not_offered "Use your API key." [Use API key] | turned_off (as built) "Device sign-in is turned off on this server. An admin turns it on in OpenAlgo web under Admin → Device sign-in; then tap Try again." [Try again]; not_offered "This server no longer offers device sign-in. Update OpenAlgo to 2.0.3.7 or later." [Try again]; refused unchanged |
| Lock overlay and the app group's start error (A) | `lock-forget`, `start-forget` | "Forget key and set up again" | "Forget the saved sign-in and set up again" |
| DOM page's mode toggle (A) | — | "Switch LIVE or ANALYZE in the app's Account screen, or on the OpenAlgo web." | "Switch LIVE or ANALYZE on the OpenAlgo web." |
| Discovery's address mismatch, wire (A) | — | "…or your API key." | "Use the address you open OpenAlgo with." |

Removed ids (B's sections of `e2e/README.md` unless noted; A owns Status and Lock): `key-input`, `key-show`, `key-error`, `key-continue`, `key-device-note`, `key-device-retry`, `key-save`, `device-use-key`, `device-switch-screen`, `device-switch-start`, `device-switch-unavailable`, `device-switch-check`, `signedout-use-key`, `link-key`, `link-use-key`, `link-device-signin`, `account-device-offer`, `account-device-offer-go`, `account-device-offer-dismiss`, `account-device-check`, `analyzer-toggle`, `analyzer-error`, `lost-step-2`; `banner-key` (A's Status section); `chart-setup-offer*` (integration, 9.6). New: `device-off-screen`, `device-off-reason`, `device-off-fix`, `device-off-env`, `device-off-check`, `device-off-back`, `device-off-help`, `update-floor`, `update-version`, `lost-password`.

## 5. Everything that carries the API key path today, and what replaces it

Found by `git grep -iE "apikey|api_key|api key|getKey|KeyVault|keyStep|hasKey|KeyInvalid|keyState|key_invalid|adoptApiKey|adoptDeviceSignIn|0\.1\.0"` at `f8fa16a`. Track in brackets; "integration" is section 9.6.

### 5.1 Core: credentials, HTTP, live feed, auth [A]

| Module | Today | Replacement |
|---|---|---|
| `core/credentials/keyStore.ts` | `oa.<pid>.apikey` + `oa.<pid>.hasKey` | Gone (integration deletes the file: old onboarding imports it in A's tree). `SecureKV` lives in `secureKV.ts` (design commit) |
| `core/credentials/vault.ts` | the key in memory between unlock and lock | Gone: the device session is what the lock opens (already so for device profiles) |
| `core/credentials/keyFormat.ts`, `clipboard.ts` | 64-hex check, paste detection, clipboard clearing | Gone at integration (old key screens import them in A's tree) |
| `core/credentials/status.ts` | `checkKey` (a `search`), the 30 s key/broker split, `keyState` | Broker status only: on a Bearer reply "Invalid openalgo apikey" is the broker's logout (DS 8.3, 15), recorded at once with no `search`. `checkKey` a stub until integration |
| `core/credentials/lock.ts`, `bindings.ts` | `vault: Pick<KeyVault>`, state `'no-key'`, `keyUnreadable()` | `credential: { unlock(): Promise<boolean>; lock(): void }`, state `'none'`, `unreadable()`; `SecureKV` from `secureKV.ts` |
| `core/http/client.ts` | `getKey` source; `apikey` added to every POST body and keyed GET query; `resolveAuth403` (search split); `KeyInvalid` | `auth?: RequestAuth` (Bearer) only; without it the client is keyless (`getPublic`, `probe`; `request`/`get` throw a programming error). The Bearer path as today, `withoutKey` included (section 7). The "Invalid openalgo apikey" 403 → `BrokerLoggedOut` and `onBrokerLoggedOut?()` |
| `core/http/endpoints.ts`, `api.ts` | `keyOnly` (`search`), `KEYED_GETS`/`withKey`, `analyzer/toggle` | `keyOnly` gone; `AUTHED_GETS`/`authed` (the header, never a query key); `analyzer/toggle` gone (no surface can call it: DS 8.5) |
| `core/http/errors.ts` | `KeyInvalid` and its copy; `SIGN_IN_COPY` with "use your API key"; `TOGGLE_NOT_FOR_DEVICES` | `KeyInvalid` and the toggle copy gone; `SIGN_IN_COPY` of 4.2 |
| `core/http/clients.ts` (design commit) | — | `keylessClient`, `tokenClient` (9.1), re-implemented over the bearer-only client |
| `core/realtime/wsClient.ts`, `protocol.ts`, `handshake.ts`, `types.ts` | `getKey`, `authMsg` (`{"action":"authenticate","api_key":…}`), `AUTHENTICATION_ERROR` → state `key_invalid` + `onKeyInvalid`, the polling retry with the key, `testLiveFeed(url, key: string)` | `auth: SocketAuth` required; `tokenAuthMsg` only; DS 9's token handling for every socket; `key_invalid`, `onKeyInvalid`, `authMsg` and the string overload gone |
| `core/auth/contract.ts` | `AuthMethod`, `AuthState.method`, `WireAuth` `apikey`, `adoptDeviceSignIn`, `adoptApiKey`, `revokeAtServer` `'not_needed'`, `AuthDiagnostics.method`, `scopes: … \| null` | Section 9.2 |
| `core/auth/control.ts` | key vault, key store, `wipeKey`, both adopts, API key branches | Device only |
| `core/auth/kit.ts` | clients built with `getKey: noKey` | `keylessClient`, `tokenClient` |
| `core/auth/{scopes,wire,session,tokenStore}.ts` | `analyzer/toggle: 'not_for_devices'`; wire's mismatch sentence "…or your API key"; comments on the switch to the key | Entry and `not_for_devices` gone; sentence of 4.2; comments |

### 5.2 Core: services, config, capabilities, logging [A]

| Module | Today | Replacement |
|---|---|---|
| `core/services/services.tsx` | `keyStore` + `keys` vault, `method` branch, `bootSession` reads `hasKey`, `forgetStoredKey` deletes the key, `KEY_INVALID` halt and `keyState` guards, `vault.replace` wiring, `banner-key`, `ShellNav` `/account/key`, "Use API key" banner action, `readDiscoveryAt` over a `getKey` client, `Services.vault` | Every profile has a device session; `bootSession` is ready only with a profile that has `auth` and the `hasDevice` marker; `forgetStoredSignIn`; `Lifecycle.forgetSignIn`; banners `banner-banned`, `banner-device-off`, `banner-polling`; `ShellNav` `/help` only; `keylessClient` for discovery elsewhere; no `vault` |
| `core/services/connection.ts` | `keyState` | Gone; `reachable` = not banned |
| `core/config/constants.ts` | `MIN_SERVER_VERSION = '2.0.3.0'`, `DEVICE_SIGN_IN_VERSION` | `'2.0.3.7'`; `DEVICE_SIGN_IN_VERSION` an alias until integration |
| `core/config/profile.ts` | `auth` absent = the API key "as on every 0.1.0 profile" | Absent = not signed in (between the profile save and `kit.save`, or a record this build cannot read). `ProfileAuth.method` stays until integration (chart sync reads it); as built, removed at the merge step (5.5) |
| `core/config/prefs.ts` | 0.1.0 comments; "a saved profile counts as acked" | Comments only (the rule itself is onboarding's, B) |
| `core/capabilities/probe.ts` | floor 2.0.3.0; marker comment | Floor from the constant; the marker still proves OpenAlgo when app-info is silent, and discovery's presence proves 2.0.3.7 (section 3, B's `serverStep`) |
| `core/log/logger.ts`, `.gitleaks.toml` | redact and catch API keys | Stay (section 7) |

### 5.3 DOM gateway, market, UI shell, backup format [A]

| Module | Today | Replacement |
|---|---|---|
| `dom/gateway/requests.ts` | status map `KeyInvalid: 403` | Gone |
| `dom/gateway/startupRoutes.ts` | `/api/websocket/apikey` placeholder; `/auth/analyzer-toggle` sentence | Placeholder stays (section 7); sentence of 4.2 |
| `dom/gateway/{toolRoutes,toolAllowlist}.ts`, `dom/routes/query.ts`, `features/tools/model.ts`, `market/orders/{basket,schemas}.ts`, `market/gtt/schemas.ts`, `market/strategies/schemas.ts`, `dom/tools/{seed,stores}.ts`, `dom/chart/feeds.ts` | "the HTTP client adds the real key" comments; the pages' `apikey` placeholder | Comments say "the sign-in"; placeholder handling stays (section 7) |
| `market/session.tsx` | `useBrokerBlocked` reads `keyState`; `ServerPage` `/apikey` | Neither |
| `features/chart/hooks/useOneTap.ts` | `keyState === 'invalid'` → `KeyInvalid` | Branch gone |
| `market/watchlists/model.ts` | `V1Schema`, `migrateV1` (0.1.0) | Gone: a stored v1 document reads as the defaults |
| `ui/LockOverlay.tsx`, `app/(app)/_layout.tsx`, `app/_layout.tsx` | `onForgetKey`, "Forget key…", `profile.auth?.method === 'device'`, `forgetStoredKey`, `lifecycle.forgetKey` | `onForget`, 4.2's label, `forgetStoredSignIn`, `forgetSignIn` |
| `features/backup/format.ts` | restores schema 1 (0.1.0's); leak error "…an API key or a sign-in" | Schema ≥ 2 only (a schema 1 file is `not_backup`); "A backup would have carried a sign-in."; the leak patterns stay |

### 5.4 Onboarding, Account, Backup screen [B]

| Module | Today | Replacement |
|---|---|---|
| `features/onboarding/flow.ts` | `keyStep`, `KeyStepResult`, `feedStep(url, key)`, `saveOnboarding`'s key branch, `serverStep` with `getKey: noKey`, optional `kit`, `minVersion` | Section 9.2 |
| `screens/KeyScreen.tsx`, `components/KeyField.tsx`, `app/(onboarding)/key.tsx` | the key step | Deleted |
| `screens/DeviceScreen.tsx`, `components/DeviceCodePanel.tsx` | `onUseKey`, `device-use-key`, `keyOnly`, `onGone` → key screen | Gone; `final` errors show Cancel only; `onGone` → the server step again |
| `screens/SignedOutScreen.tsx`, `FeedScreen.tsx`, `UpdateScreen.tsx`, `SetupHelpScreen.tsx`, `copy.ts`, `context.tsx`, `useServerSubmit.ts`, `index.ts`, `app/(onboarding)/{_layout,index}.tsx` | `signedout-use-key`; the feed test with a key and `wsHostDiffers` for a key; 2.0.3.0; key help; `KEY_ERRORS`, `keyErrorText`, `deviceNote`, `SWITCH_COPY`, `switchedToast`, `COPY.findKey/scanHint/brokerLoggedOut`; `Draft.key`, `deviceGone`; routing to `/key`; `device: false`; "a saved profile counts as acked" | Section 3 routing, section 4 copy, the new `DeviceOffScreen` and route `/device-off`; the disclosure shows exactly when `disclosureAck` is false |
| `features/account/screens/ChangeKeyScreen.tsx` + `app/(app)/account/key.tsx` | change key; device → key | Deleted |
| `screens/DeviceSignInScreen.tsx` (+ test) + `app/(app)/account/device-sign-in.tsx` | key → device | Deleted |
| `components/SignInGroup.tsx`, `signIn.ts` | "API key" method, `link-key`, `link-use-key`, `link-device-signin`, the migration card, `CheckAgain`, `OFFER_DISMISSED` | `account-signin-method` "This device", name, permissions, since, view-only; `device-sign-out` only |
| `screens/AccountScreen.tsx`, `api.ts` | the LIVE/ANALYZE switch for key profiles, `useToggleAnalyzer` | `analyzer-device` line always; the mode still read and badged |
| `screens/ServerSettingsScreen.tsx`, `LostPhoneScreen.tsx`, `SignOutScreen.tsx`, `signOut.ts`, `DiagnosticsScreen.tsx`, `diagnostics.ts` | `isDevice` branches, key copy, `vault.wipe()` fallback, "API key" diagnostics head and `method` | Device only (4.2); `signOut` keeps its signature; diagnostics "This device, {status}" and DS 12.1's rows |
| `features/backup/screens/BackupScreen.tsx` | "API key" sentence | 4.2 |

### 5.5 Chart sync [integration]

`core/chartsync/{contract,controller,store}.ts` (mode `apikey`, status `offer`, `dismissOffer`, `offerDismissedAt`, `profile().auth?.method` check), `features/chart/{hooks/useChartSetupNote.ts,components/ChartSetupNote.tsx,screens/ChartScreen.tsx}` (the offer line and its "Not now"), their tests, `chart-setup-offer*` ids, and `ProfileAuth.method` with it. Done at the merge step after the chart sync review now running on `phase1/v0.2.0` has landed there and been merged in, so the review's fixes and this removal never conflict (9.6).

**As built (merge step, after `phase1/v0.2.0` at `34ad57c` was merged in):** the controller's modes are `off`, `no_scope` and `sync`; a profile with no sign-in record is `off` (it sends nothing, and `endpoints()` reads `auth.endpoints.chartSync` with no method check). `ChartSyncDeps.availability` went with the offer (it fed only the offer), as did `OFFER_SNOOZE_MS`, the `offer` status, `ChartSync.dismissOffer` and the record's `offerDismissedAt`; the record schema is not strict, so a record an earlier build wrote with `offerDismissedAt` loads with its copy and epoch and the field dropped (`store.test.ts`). The line under the chart header is `ChartSetupNote({line, onSheet})`: a tap opens the sheet or does nothing, no line offers a sign-in or a "Not now" (`setupNote.test.tsx`, `screen.test.tsx`), and `ChartScreen` pushes no `/account/device-sign-in` (a route that no longer exists). `ProfileAuth` has no `method`; a stored record with `method: 'device'` still loads, the field dropped (`profile.test.ts`). `chart-setup-offer-dismiss` is out of `e2e/README.md`.

### 5.6 Mock, compat, e2e, CI, docs [C]

| Module | Today | Replacement |
|---|---|---|
| `dev/mock-server/{state,server,main}.mjs`, `profiles.mjs` | `DEFAULT_PROFILE = '2.0.3.5'`; profile table | `'2.0.3.7'`; older profiles kept for the floor-refusal tests only; the mock's API key (the account's key the gate substitutes) stays (section 7) |
| `dev/mock-server/*.test.mjs` | tests that rely on the 2.0.3.5 default | Name their profile or move to 2.0.3.7 |
| `test/helpers/compatApp.ts`, `mockServer.ts`, `tradingHarness.ts` | `KEY`, `WRONG_KEY`, `PROFILE_IDS` of four old profiles, `LEGACY_FLOOR`, `makeApp` seeding `oa.<pid>.apikey`, `makeFeed` with `getKey` | `makeApp` = today's `makeDeviceApp` (onboarding through `deviceApprove`); `makeFeed` with a device token (`auth`); `PROFILE = '2.0.3.7'`; `FLOOR_PROFILES` for refusal |
| `test/compat/*.test.ts` | key onboarding; `deviceServerKeyPath.test.ts`; "a wrong key is KeyInvalid"; feed `key_invalid` | Section 8; `deviceServerKeyPath.test.ts` deleted |
| `test/real/{env.ts,realServer.test.ts}`, `.env.test.example` | `OPENALGO_TEST_APIKEY` and `getKey` clients | Device sign-in with an interactive approval (owner question 2) |
| `e2e/onboarding-live.yaml` | the key step | The shared device sign-in subflow (8.4) |
| `e2e/onboarding-device.yaml`, `e2e/trading-device.yaml` | the device duplicates | Deleted (merged into `onboarding-live`, covered by `trading-analyzer`) |
| `e2e/onboarding-polling.yaml`, `device-account.yaml`, `device-signedout.yaml`, `chart-sync-device.yaml` | key input; switch to the key; `runFlow: onboarding-device` | 8.4 |
| `e2e/README.md` | key ids; 2.0.3.5 matrix prose | Flow table and CI prose (C); ids by owner (A Status, B screens) |
| `dev/preview/{preview.sh,serve.mjs}` | onboards with the key `ab` x32; the proxy rewrites `Host` to the mock's | Device sign-in: the mock on 2.0.3.7 with `deviceAutoApprove {afterPolls: 1}` set at start, the proxy passing the browser's `Host` so discovery's links are the alias host's (DS 4.3), the printed steps without a key |
| `scripts/e2e-ids.test.mjs`, `.github/workflows/ci.yml` | onboarding flow list; `PROFILE: ["2.0.3.5", "2.0.3.7"]` and its two blocks | One block for 2.0.3.7 |
| `README.md`, P1 design 17, DS header | 2.0.3.0 and the API key | 2.0.3.7, device sign-in only; P1 "17.7 Device sign-in only (added 2026-11-29)"; a dated note atop DS naming the sections this design supersedes (4.2's key rows, 5.1's key branch, 12.2, 12.3, 12.6's key steps, 13, 16's "defaults stay 2.0.3.5", 17's matrix, 19) |

## 6. Upgrade paths from 0.1.0 that go

| Path | Owner |
|---|---|
| Account's one-time card `account-device-offer` and its stored "Not now" (`deviceOfferDismissed`) | B |
| `(onboarding)/index.tsx`: "a saved profile counts as acked", so an update from 0.1.0 skips the disclosure | B |
| `ServerProfile.auth` absent meaning "the API key profile of 0.1.0" | A |
| `WatchlistsSchema`'s v1 document and `migrateV1` | A |
| Backup restore of schema 1 files (0.1.0 wrote schema 1; `33cf791` made it 2 after `v0.1.0`) | A |
| `prefs.ts` comments on 0.1.0's `confirmLiveWrites` and the acked rule | A |
| Chart sync's API-key offer | integration |

No stray secure-store item is cleaned up: there are no installs to clean.

## 7. What stays on purpose

After the integration, `git grep -niE "apikey|api_key|api key"` in production code finds only these, each kept for a reason the integration report repeats:

| What | Why |
|---|---|
| `dom/gateway/startupRoutes.ts` answers `/api/websocket/apikey` with the placeholder `NATIVE_KEY`; the gateway, `toolAllowlist.ts`, `toolRoutes.ts`, `requests.ts`, `features/tools/model.ts`, `market/orders/basket.ts`, `market/strategies/schemas.ts`, `dom/tools/{seed,stores}.ts`, `dom/chart/feeds.ts` drop the pages' `apikey` field | The pinned OpenAlgo web pages (never edited) ask for a key and send one; they get a placeholder, and no real key exists on the phone |
| `core/http/client.ts` `withoutKey` strips `apikey`/`api_key` from every body and query before a Bearer send | The server's gate takes the API key path whenever a key appears anywhere (PRD) and would ignore the token |
| `INVALID_KEY = 'Invalid openalgo apikey'` | The server's sentence that, on the device path, means the broker is logged out (03:00 IST) |
| Logger redaction of `apikey|api_key|api-key`; backup leak check refusing an `apikey` key; `.gitleaks.toml`; `scripts/check-bundle-keys.mjs`, `scripts/check-staged.mjs` | Defence: a server message, a page body or a developer's file may still carry one |
| The mock server's account key (`MOCK_API_KEY`, `rest.mjs`'s key check, the gate's substitution) and its tests | OpenAlgo keeps the API key for TradingView and scripts, and its gate runs the key path for a device call; the mock emulates the server, not the app |
| `scripts/record-fixtures.mjs`, the golden pipeline (`scripts/golden/**`, `scripts/lib/{test-env,golden-keys}.mjs`) and `OPENALGO_TEST_APIKEY` for them | Developer tools that call the REST API or drive the web frontend as any script does; never shipped, never the app's sign-in |
| `spike/**`, `docs/superpowers/plans/**`, earlier specs | History, not built |
| Copy that names the account's API key: the device screen's intro ("It never holds your API key"), Setup help line 2, Lost phone ("Your API key and other apps are not affected") | True and useful: the account still has a key; the phone never holds it |

## 8. Test strategy

### 8.1 Unit (`npx jest`)

- **Every suite that builds the real services container** seeds a signed-in device profile with `test/helpers/signedIn.ts` (9.1) instead of `oa.<pid>.apikey`/`hasKey`, and asserts what the server would see: `Authorization: Bearer <seed token>` (`bearerOf`) and no `apikey` in any body or query. A: `core/services/services.test.ts` (folded into the device cases where they overlap `services.device.test.ts`), `features/{orders,order,portfolio,gtt,tools,chart,arbitrage}/**`, `market/**`, `test/app/**`, `ui/LockOverlay.test.tsx`. B: `features/account/{account,signOut,diagnostics}.test.*`, `features/onboarding/**`, `features/backup/backup.test.tsx` if its copy is asserted.
- **Clients and sockets built directly** (`dom/gateway/*.test.ts`, `dom/web/*.test.ts`, `core/http/*.test.ts`, `core/realtime/*.test.ts`) use a fixed-token `RequestAuth`/`SocketAuth`; the API key cases are deleted, not converted.
- **New proofs.** A: for every `EndpointId` the request carries the header and no `apikey`/`api_key` in body or query, and a keyless client sends no credential; no socket ever sends a frame with `api_key` (every connect, reconnect, re-auth and polling retry); `bootSession` is `onboarding` for a profile without `auth` or without the marker; `MIN_SERVER_VERSION === '2.0.3.7'`; banners of 4.2; a v1 watchlist document and a schema 1 backup are not read. B: `serverStep` for every row of section 3 (scripted fetch); `/device-off` for every variant of 4.1 (RNTL: copy, `device-off-env` only where listed, Check again re-runs the step and routes, Change address, no key text anywhere on the screen); its 360 dp / font 1.3 layout (no clipping, the primary in view) as the device screen's test does; the update screen's `update-floor`; Account shows no key row and no LIVE/ANALYZE switch; Lost phone's one step.

### 8.2 Compat (`npm run test:compat`, the mock on ephemeral ports) [C]

`makeApp` signs in through the mock's device flow (`deviceInterval: 1`, `deviceApprove`), so **every compat suite runs over Bearer** on PROFILE 2.0.3.7: budgets, capabilities, chart, chartSync, gtt, onboarding, optionChainLive, realtime, tools, toolsF, trading, deviceSignIn. Each suite's `afterEach` (or one shared check) asserts `stats.device.lastAuth` never says `apikey`. `onboarding.test.ts` covers: device onboarding end to end; **floor refusal** on 1.0.0.41, 2.0.0.0, 2.0.1.6, 2.0.2.0 and 2.0.3.5 (`too_old`, written against `MIN_SERVER_VERSION` so it holds in C's tree too); `deviceAuth: 'off'` and `'not_ready'` on 2.0.3.7 (`device.kind === 'off'`, the right reason). Gone: `deviceServerKeyPath.test.ts`, budgets' "wrong key", realtime's `key_invalid`. `capabilities.test.ts` probes 2.0.3.7 only (the older profiles' gates are covered by `gates.test.ts`).

### 8.3 Mock (`npm run test:scripts`) [C]

The default profile is 2.0.3.7; a test that needs an older behaviour names its profile. The mock's key handling keeps its tests (section 7).

### 8.4 End to end (Maestro, CI only) [C]

- `onboarding-live.yaml` becomes **the shared device sign-in subflow**: `launchApp clearState` (rulings 15), disclosure, server address, http warning, `device-code` matching `[BCDFGHJKLMNPQRSTVWXZ]{4}-[BCDFGHJKLMNPQRSTVWXZ]{4}`, `device-qr` and `device-open` in view, `takeScreenshot: device-code`, `runScript scripts/mock.js` with `{"deviceApprove":true}` (the requested scopes: Market data, Account, Trading, and Charts when a flow turned `chartSync` on first), then `feed-test`, `feed-live`, `onboarding-save`, a price within 10 s, no `badge-polling`, no "View only". Every flow that runs it today keeps its `runFlow: onboarding-live.yaml` line unchanged.
- `onboarding-polling.yaml`: the same steps on the mock with `WS_PORT=off` (the feed test fails, polling saved).
- `device-signedout.yaml`, `chart-sync-device.yaml`: `runFlow: onboarding-live.yaml` (`chart-sync-device` posts its chart sync controls first, the only steps allowed before it); `device-account.yaml`: Account shows "This device", the name and "Permissions: Market data · Account · Trading", no `link-use-key`; `device-sign-out` → confirm → the server step.
- `device-off.yaml` (new): control `{"deviceAuth":"off"}` before its one `launchApp clearState` (rulings 15: only mock controls before the launch), then disclosure, server address, http warning; `device-off-screen` with `device-off-reason` "Device sign-in is turned off on this server", `device-off-env` and `device-off-check` in view with no scroll (`takeScreenshot: device-off`); no text "API key"; control `{"deviceAuth":"on"}`, `device-off-check` → `device-code` visible.
- `onboarding-device.yaml` and `trading-device.yaml` are deleted.
- CI: `PROFILE: ["2.0.3.7"]`, one block of flows (today's 2.0.3.5 list plus `device-signedout`, `device-account`, `device-off`, `chart-sync-device`), each from a reset mock, then the phone pass (360 dp, dark, font 1.3) as today plus `device-off` and `chart-sync-device`; `device-code-360-dark-1.3x.png` comes from `onboarding-live` in that pass and `device-off-360-dark-1.3x.png` from `device-off`. `scripts/e2e-ids.test.mjs` enforces the new shape (onboarding flows: `onboarding-live`, `onboarding-polling`; no flow names `onboarding-device`; the single 2.0.3.7 block; the phone pass).

### 8.5 The end check (integration)

The full local suite of fixwave-rules, the bundles (they must shrink), the grep of section 7 with every remaining hit explained, and CI's e2e once the owner allows a push.

## 9. Interfaces fixed for parallel work

### 9.1 Committed with this design (compile and pass on `f8fa16a`)

| File | What | Who uses it |
|---|---|---|
| `src/core/http/clients.ts` (+ test) | `keylessClient(origin, fetch): Pick<HttpClient,'getPublic'\|'probe'>`; `tokenClient(origin, fetch, token): Pick<HttpClient,'request'>` (never refreshes; 401 → `SignInUnavailable`; "Invalid openalgo apikey" → `BrokerLoggedOut`) | B (`serverStep`), C (`test/real`), A (kit, control, services) |
| `src/core/credentials/secureKV.ts` | `SecureKV` (re-exported from `keyStore.ts` until integration) | everyone importing `SecureKV` |
| `src/core/realtime/wsClient.ts` | `RealtimeDeps.onKeyInvalid` optional | C's `makeFeed` and `test/real` omit it |
| `test/helpers/signedIn.ts` (+ test) | `signedIn(profile, o)` → `{profile, kv, secure, accessToken, refreshToken, deviceId}`, `deviceEndpointsFor`, `ALL_SCOPES`, `bearerOf(req)` | A's and B's unit tests |

Only a design change edits them; a track that needs a change stops and reports.

### 9.2 The end state other tracks build against

- **Contract** (`core/auth/contract.ts`, A): `AuthMethod`, `AuthState.method` and `AuthDiagnostics.method` gone; `WireAuth = {kind:'bearer'; token}`; `AuthControl` = `getState`, `subscribe`, `refreshAvailability`, `revokeAtServer(): Promise<'revoked'|'unreachable'>`, `wipe`, `testFeed`, `moveTo`, `diagnostics`; `AuthDiagnostics.scopes: readonly DeviceScope[]`; `AuthState.device` stays `DeviceInfo | null` (null only before a sign-in record is read); `DeviceKit` unchanged.
- **Services** (A): no `vault`; `Lifecycle.forgetSignIn` (was `forgetKey`); `forgetStoredSignIn` (was `forgetStoredKey`); `bootSession` as 5.2; `ShellBanner.testID` without `banner-key`; `ConnectionState` without `keyState`; `FeedState` without `key_invalid`; `ApiErrorKind` without `KeyInvalid`; `MIN_SERVER_VERSION = '2.0.3.7'`.
- **Onboarding flow** (`features/onboarding/flow.ts`, B; C's `compatApp` calls it):
  - `serverStep(input, {fetch, allowDevHosts, now, kit})` → `{kind:'ok', url, caps, device: DeviceAvailability}` | `{kind:'url_error', reason}` | `{kind:'too_old', version}` | `{kind:'not_openalgo'}` | `{kind:'unreachable'}` | `{kind:'banned', form}`. `kit` required; no `minVersion`; version null with discovery `absent` is `too_old` with `version: null`.
  - `deviceFeedStep(wsUrl, accessToken, kit)` and `FeedStepResult` unchanged; `feedStep`, `keyStep`, `KeyStepResult` gone.
  - `saveOnboarding({url, caps, broker, wsUrl, feedMode, httpWarningAcked, signIn}, {kv, secureKV, uuid, now, kit})`: `signIn` and `kit` required; the profile and caps first, then `kit.save`.
  - `startDevicePoll` unchanged. `signOut(…)` and `applyServerUrl(…)` (`features/account`) keep their signatures (A's `test/app` uses them).
- **Routes:** `/device-off` new (B); `/key`, `/account/key`, `/account/device-sign-in` gone.

### 9.3 Each tree runs the others' old files

The three tracks remove different halves of one path at the same time, so each tree still holds the other tracks' files as they were at `f8fa16a`, and some of those use what the tree removed. The rule:

1. **Never edit, delete or "fix" a file another track owns** (9.5), even when it fails in your tree.
2. **Your own files must be clean:** `npx tsc --noEmit` lists no error in a file you own; `npx jest --ci <your paths>` passes; lint, boundaries (under `src/`) and the export and bundles pass.
3. **Foreign failures are expected only where a file uses what another track removes, or needs what another track adds** (section 4's ids, 9.2's signatures). Run the full suite once and list each failing file with the symbol, id or behaviour it is missing; every one must be explained so. Anything else is yours to fix.
4. A keeps, unchanged or as a stub, **only the modules old onboarding and Account files import as values**, so the app still bundles in A's tree: `core/credentials/keyFormat.ts`, `core/credentials/keyStore.ts` (`createKeyStore`), `core/credentials/clipboard.ts`, `checkKey` in `core/credentials/status.ts` (a stub that sends nothing), `DEVICE_SIGN_IN_VERSION` (`= MIN_SERVER_VERSION`). Each carries `// TRANSITIONAL (device-only design 9.3): deleted at the merge step.` and none is used by an A file.

### 9.4 What each track may assume

- **A** may assume B and C stop using every symbol 9.2 removes, and that nothing outside `src/features/onboarding/**` and `src/features/account/**` imports the transitional modules.
- **B** builds against today's core plus 9.1 (`signedIn`, `keylessClient`, `SecureKV` from `secureKV.ts`) and uses nothing 9.2 removes; `MIN_SERVER_VERSION` by name only (a test writes `` `Update OpenAlgo to ${MIN_SERVER_VERSION} or later` ``, never the number). B's tree keeps the 2.0.3.0 floor until the merge.
- **C** builds against today's app: device onboarding through 9.2's flow signatures, `tokenClient`, `RealtimeDeps.auth`, the mock's existing controls (`deviceApprove`, `deviceInterval`, `deviceAuth`, `deviceRevoke`, `chartSync`); version checks through `MIN_SERVER_VERSION`; testIDs that exist at `f8fa16a` or are in section 4's new list.

### 9.5 Tracks and file ownership

| Track | Owns |
|---|---|
| **A — Core: credentials, HTTP, live feed, services, floor, backup format** | `src/core/**` but `src/core/chartsync/**` (`clients.ts`'s and `secureKV.ts`'s exports are fixed by 9.1: A re-implements `clients.ts` without changing them); `src/dom/**`; `src/market/**`; `src/ui/**`; `src/app/_layout.tsx`, `src/app/(app)/_layout.tsx`, `src/app/(app)/(tabs)/**`; `src/features/chart/hooks/useOneTap.ts`; `src/features/tools/model.ts`; `src/features/backup/format.ts` (+ test); the unit tests of every file above and of `src/features/{orders,order,portfolio,gtt,tools,chart,arbitrage,depth,instrument,optionchain,search,watchlist}/**`; `test/app/**`; `test/helpers/{fakeDeviceAuth,fakeFetch,fakeSocket,memoryKV,chains,consoleLogs,cssContract,fakeChartSync,golden,routeDeps,toolGateway}.ts`; `test/fixtures/boundaries/**`; `.dependency-cruiser.cjs`; `e2e/README.md`'s Status and Lock sections |
| **B — Screens: onboarding, Account, help** | `src/features/onboarding/**`; `src/features/account/**`; `src/features/backup/screens/**`, `src/features/backup/backup.test.tsx`; `src/app/(onboarding)/**`; `src/app/(app)/account/**`, `src/app/(app)/help.tsx`; `e2e/README.md`'s Onboarding, Device sign-in and Account sections (the Backup screen's ids are in Account) |
| **C — Mock, compat, real check, e2e, CI, docs** | `dev/mock-server/**`; `dev/preview/**`; `test/compat/**`; `test/helpers/{compatApp,mockServer,tradingHarness,realBasket}.ts` (+ test); `test/real/**`; `.env.test.example`; `e2e/*.yaml`, `e2e/scripts/**`; `e2e/README.md` above "## Test IDs"; `scripts/e2e-ids.test.mjs`; `.github/workflows/ci.yml`; `README.md`; the P1 design's 17.7; the DS header note |

`e2e/README.md` is edited in three separate sections. No other file has two owners while the tracks run. After them, the merge step owns `src/core/chartsync/**`, `src/features/chart/**` (A has migrated its tests' seeds by then) and the transitional files' deletion.

### 9.6 Merge order and the merge step

Merge A, B and C into `phase1/v0.2.0-deviceonly` in any order (disjoint files; the README sections merge cleanly). Then the merge step (`2026-11-29-device-only-integration.md`): delete the transitional modules of 9.3 item 4 and their tests; merge the then-current `phase1/v0.2.0` when the controller says the chart sync review has landed there, then remove chart sync's API-key offer (5.5) with `ProfileAuth.method` and the `method: 'device'` line in `test/helpers/signedIn.ts`; run 8.5. Merging into `phase1/v0.2.0` and releasing need the owner's OK.

## 10. Budgets

Everything here removes code: the Hermes bundles shrink (the key screens, the change-key and switch screens, the key vault and store, the key format and clipboard helpers, the toggle; about 30–40 KB estimated), no DOM bundle changes except possibly the gateway's (smaller), and the chart DOM stays byte-identical. No limit in `bundle-baseline.json` changes; the merge step reports android, ios, chartDom and every tool DOM entry against their limits and against `f8fa16a`.

## 11. Calls, risks and questions

**Calls (the owner may overrule):**
1. **One "turned off" screen with variants** (4.1) rather than a screen per cause: every cause that keeps a 2.0.3.7+ server from signing a phone in gets its own heading and fix, and the same two actions.
2. **No app-info and no discovery is "too old"** (section 3): a server that names no version and lacks the 2.0.3.7 route cannot be told apart from an older one, and "Update OpenAlgo" is the right advice for both.
3. **The LIVE/ANALYZE switch goes from Account** (a signed-in device was never allowed it, DS 8.5); the mode is still read and badged.
4. **Lost phone gains the password note:** changing the OpenAlgo password signs out every device (PRD), the fallback when the web is not to hand.
5. **The chart sync offer is removed at the merge step**, not in a track, because the chart sync review is editing those files on `phase1/v0.2.0` now.
6. **Old mock profiles stay in the mock** (the floor-refusal tests use them) but no compat suite runs app features on them; the capability gates for pre-2.0.3.7 features stay in the app (they also cover servers whose endpoint lists differ, such as brokers without GTT) and their simplification is not part of this change.

**Risks:**
- Each track's tree holds the other tracks' old files, so the full suite is green only after the merge step (9.3). Mitigation: the exact failure rule and the ownership table; the merge step runs everything.
- The candidate server reports **2.0.3.6**: `feat/chart-sync`'s `utils/version.py` says `VERSION = "2.0.3.6"` at `ce9097b40`. With the floor read from app-info, the app refuses it until the server's version is 2.0.3.7 (question 1). (As built: accepted, since its discovery answers.)
- The real-server check needs a 2.0.3.7 server and an approval on the web for each run (question 2); the owner's test server logs out at 03:00 IST.
- A proxy that drops `/.well-known/` makes a 2.0.3.7 server look like `missing`; the screen says which path to let through.

**Questions for the owner:**
1. `feat/chart-sync` still says `VERSION = "2.0.3.6"`. Bump it to 2.0.3.7 on the server branch before the app's real-server checks (recommended; the app's floor stays a version check), or should the app accept a lower version when discovery says device sign-in is on? **Answered (owner, 29 Nov evening): accept it; discovery is the gate.**
2. The real-server check (`npm run real-server-check`) signs in with device sign-in too: it prints the code and the approval link and waits up to 10 minutes for you to approve on the web, keeps the tokens in memory only and signs the device out at the end. It cannot run until your test server is on 2.0.3.7. OK? **Answered: approved as built; it runs on any server whose discovery answers.**
3. The turned-off screen tells the user to edit `.env` and restart OpenAlgo (and, for a short pepper, to follow `upgrade/rotate_pepper.py`). Is that the advice you want in the app, or should it point to a docs page instead? **Answered: in-app steps; the switch is now OpenAlgo web's Admin → Device sign-in (no `.env`, no restart), with a button to it; the pepper advice stays.**
