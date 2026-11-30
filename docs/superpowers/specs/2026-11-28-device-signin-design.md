# OpenAlgo Mobile: device sign-in (app side) — design

> **2026-11-29: device sign-in only.** The owner decided that 0.2.0 needs OpenAlgo 2.0.3.7 or later and signs in with device sign-in only (`.superpowers/sdd/device-auth/decisions.md` item 13: there are no 0.1.0 users). `2026-11-29-device-only-design.md` supersedes what this design kept for the API key: 4.2's key rows ("Use an API key instead" beside `on`, and the key screen for `off`, `absent`, `unusable` and `unknown`: now the update screen, "Device sign-in is turned off on this server" or the server step's own retry, device-only design 3), 5.1's key branch, 12.2 (API key → this device), 12.3 (this device → API key), 12.6's key steps, 13 (migration from 0.1.0), 16's "the defaults stay 2.0.3.5" (the mock defaults to 2.0.3.7), 17's matrix (CI's e2e runs 2.0.3.7 only, every flow signing in with a code; `onboarding-device` became `onboarding-live`, and `trading-device` is gone) and 19's interfaces (`adoptApiKey`, `AuthMethod`, the key's `WireAuth`). Everything else here stands.

**Status:** design for the owner's binding decision of 28 Nov 2026; ready to build in four parallel tracks · **Date:** 2026-11-28 · **Release:** 0.2.0 (owner, 28 Nov evening: "i want everything to be part of 0.2.0"; this supersedes decisions.md item 8's "0.3.0")

**Server contract:** `openalgo-deviceauth/docs/prd/device-auth.md` at `c17a4c263` (branch `feat/device-auth`, called "the PRD" below; the server is built in parallel). **Owner decisions:** `.superpowers/sdd/device-auth/decisions.md` items 1–11. **App design it extends:** `2026-11-23-openalgo-mobile-phase1-design.md` (its sections are cited "P1 7.x"; bare numbers are this document's). **Branch:** `phase1/v0.2.0-signin` from `9266a48`.

**Fixed interfaces:** `src/core/auth/contract.ts` (committed with this design) and section 19. **Track briefs:** `2026-11-28-device-signin-track-{A,B,C,D}.md` next to this file; the merge step is `2026-11-28-device-signin-integration.md`.

---

## 1. Intent

Today the app signs in with the server's 64-hex API key, which has full trading power, cannot be limited per device and is cut off only by regenerating it (which breaks every other client). 0.2.0 adds **device sign-in**: the phone shows a short code and a QR, the trader approves it on the OpenAlgo web, and the phone gets a 15-minute access token and a 30-day rotating refresh token, limited to what the trader ticked and revocable from the web's Connected devices page. The same tokens work on `/api/v1/*` and the WebSocket proxy.

What changes in the app:
- **Detection.** A keyless `GET /.well-known/openalgo-device` decides; a server without it keeps the API key path (section 4).
- **Onboarding.** The server step is unchanged. A capable server leads to "Sign in with this device": the code large, a QR, one tap to the approval page at the address the phone used, polling (section 5).
- **REST.** A device profile sends `Authorization: Bearer <access>` and no `apikey` anywhere (section 8). **Live feed:** `{"action":"authenticate","access_token":…}`, re-authenticated before expiry and on every reconnect (section 9).
- **Tokens** live only in the secure store and memory, refresh silently and single-flight, and a revoked or expired grant goes to a clear "This device was signed out" screen, never a retry loop (sections 7 and 10).
- **Account** shows "This device" with its permissions and "Sign out of this device"; the API key path stays and either way can be switched to the other (section 12).

What does not change: order safety and every order guard (P1 7.10), the app lock (P1 7.2), the broker-logged-out banner and its 60 s funds re-check (P1 7.1, 7.6), the DOM gateway's rule that no secret reaches a WebView (P1 7.7), budgets (P1 17.6), and **Remote MCP** (section 11, owner decision 11).

## 2. Binding rules this design follows

| Rule | Source | Where |
|---|---|---|
| RFC 8628 device code on the phone too: code + QR, one tap opens `verification_uri_complete` | Owner 1 | 5 |
| REST and the WebSocket both take the token; LAN `http://<ip>:5000` + `ws://<ip>:8765` (ports editable) and `https://domain` + `wss://domain/ws` | Owner 2, 3 | 8, 9 |
| Every link the phone shows is the address the phone used, never `127.0.0.1` | Owner 3 | 4.3 |
| No authenticator code for Trading; approval needs the web session and an explicit tick | Owner 9 | 5.5 |
| No alerts; the web's Connected devices list is where devices are removed | Owner 9 | 12 |
| The API key path stays for servers without device sign-in; minimum server 2.0.3.0 | Owner 5, 6 | 4, 13 |
| **Remote MCP is not affected: routes, discovery, tokens, keys, scopes, limits, TOTP rule unchanged; MCP and device tokens not interchangeable; regression tests** | Owner 11 (and the request that started this run: "ensure existing remote mcp should not affect") | 11 |
| Tokens are secrets like the API key: secure store only (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`), never in a WebView, a bridge message, a log, a crash report, a fixture, a golden or a backup | Controller | 7, 14 |
| One refresh in flight (single-flight); revoked or expired goes to the signed-out screen, never a retry loop | Controller, PRD "Rotation" | 7, 10 |
| Order safety, App Lock, the broker banner and the 60 s re-check unchanged | Controller | 8.4, 15 |
| No new package unless proven necessary; budgets unchanged; e2e README ids mirrored; ux-bar global rules at 360 dp and font 1.3 | fixwave-rules.md, ux-bar.md | 17, 19 |
| Never touch `/Users/openalgo/openmobile/openalgo` or ports 5000/8765; mocks on 5099/8799 or ephemeral ports | fixwave-rules.md | 16, 18 |

No package is added. The QR encoder is vendored (MIT, about 350 lines, section 5.3); `expo-web-browser` and `expo-device` are already dependencies (unused until now), so the native module set and the Android permission list are unchanged.

## 3. What the app relies on from the server

From the PRD, used exactly as written ("What the mobile app needs from the server", items 1–11):

| Server piece | App use |
|---|---|
| `GET /.well-known/openalgo-device` (always registered; `/.well-known/*` is in the 404 tracker's safe list since 2026-03-26, so probing an older 2.0.3.x server never counts toward an IP ban) | Detection, endpoints, the live-feed hint |
| `POST /oauth/device/code` (`client_id`, `scope`, `device_name`, form-encoded) | Start; `user_code` `XXXX-XXXX`, `expires_in` 600, `interval` 5 |
| `POST /oauth/device/token`, device-code grant | Poll: `authorization_pending`, `slow_down` (+5 s, new `interval` returned), `access_denied`, `expired_token`, `invalid_grant` |
| `POST /oauth/device/token`, refresh grant | Silent refresh; rotation; one 60 s retry grace; reuse revokes the grant; `invalid_grant` means signed out |
| `POST /oauth/device/revoke` (always 200) | "Sign out of this device", switching to the API key |
| `Authorization: Bearer` on `/api/v1` with no `apikey` anywhere; the gate substitutes the account's key server-side; `401 invalid_token`, `403 insufficient_scope` with the API's `{status,message,error}` body | Every REST call of a device profile |
| WS `authenticate` with `access_token`; reply `auth_method:"device"`, `scopes`, `expires_at`; re-authenticate on the open socket (`reauthenticated:true`); close 4401 (lapsed), 4403 (signed out), 1012 (broker credentials changed) | The live feed |
| Access 900 s, refresh 30 days rolling, Trading grants end 90 days after approval | Refresh timing; the signed-out screen's reasons |
| The 03:00 IST logout never signs a device out; after it a device call answers exactly as the API-key call | Section 15 |

Version: OpenAlgo is 2.0.3.6 today; device sign-in ships in the next release (2.0.3.7 per the chart-sync decisions). The app never decides by version string: discovery decides (PRD: "The app decides by `device_sign_in` and `device_auth_version`").

## 4. Capability detection

### 4.1 The read

`readDiscovery(origin)`: `GET <origin>/.well-known/openalgo-device` through the HTTP client's keyless `getPublic` (ngrok header, no auth header, `credentials: 'omit'`, 15 s). It never carries the key or a token.

When it is read:
1. **Onboarding's server step**, after the version probe succeeds (one request).
2. **Account → Server settings**, when a new address is saved (inside `auth.moveTo`, 12.5).
3. **Cold start**, when the stored reading is missing, older than 24 h or for another origin.
4. **Re-probe** (the existing 24 h / version change / 1012 triggers, P1 7.1).
5. **A refresh that finds the token endpoint gone** (404 or HTML): one read decides between "turned off" and "not offered" (section 10).
6. "Try again" on the sign-in banner, and Account's "Check again".

The last reading is stored per profile (`oa.<pid>.deviceAvailability`, non-secret: `{at, origin, availability}`), never across origins. Discovery's limit is 30 a minute per address; the app's worst case is a handful a day.

### 4.2 Outcomes

| Server answer | `DeviceAvailability` | Onboarding | A device profile (a reading never changes the status by itself: only a refused refresh does, and the reading then names the cause, 10.2) |
|---|---|---|---|
| 200 JSON, `device_sign_in: true`, valid (4.3) | `on` | "Sign in with this device" first, "Use an API key instead" below | Endpoints updated if they changed and still pass 4.3 |
| 200 JSON, `device_sign_in: false`, `reason: turned_off` | `off: turned_off` | Key screen, with note `key-device-note` "Device sign-in is turned off on this server. Use your API key, or turn it on on the server and restart." (superseded: the device-only design removes the key screen, and the switch is now OpenAlgo web's Admin → Device sign-in, owner 2026-11-29) | Explains a refused refresh as `turned_off` (banner, tokens kept) |
| … `reason: server_not_ready` | `off: server_not_ready` | Key screen, note "Device sign-in is not ready on this server (its API_KEY_PEPPER is too short). Use your API key." | As above: `turned_off` |
| 404, HTML (any status), not JSON, or JSON without a boolean `device_sign_in` | `absent` | Key screen, note "Update OpenAlgo to 2.0.3.7 or later to sign in with a code instead of the API key." (owner, 29 Nov: the help names 2.0.3.7 too) | Explains a refused refresh as `not_offered` (a downgrade: PRD "a downgrade leaves devices unable to sign in and the app falls back to the API key") |
| `device_auth_version` ≠ 1, `api_bearer` not true, or `openalgo-mobile` missing from `clients_supported` | `unusable: version` | Key screen, note "This server's device sign-in is newer than this app. Update the app, or use your API key." | As above: `not_offered` |
| A URL not on the profile's origin or not on its fixed path (4.3) | `unusable: address_mismatch` | Key screen, note "This server's sign-in links do not match the address you entered ({host}). Use the address you open OpenAlgo with, or your API key." | As above: `not_offered`; the stored endpoints are kept |
| `scopes_supported` lacks `read:market` or `read:account` | `unusable: scopes` | Key screen, note "This server does not offer Market data and Account to devices. Use your API key." | As above: `not_offered` |
| No reply, 5xx, a ban | `unknown` | Key screen with `key-device-retry` "Couldn't check for device sign-in. Try again" (a ban shows the ban copy, and `guard` stops all traffic, P1 7.5) | No change; the next trigger reads again |

### 4.3 Validation (the address the phone used, and nothing that reaches MCP)

The PRD builds every URL from the `Host` the device sent, so on a correct server they all equal the profile's origin. The app checks that, which also makes it impossible for a token to reach any other route:

- `device_authorization_endpoint`, `token_endpoint`, `revocation_endpoint` and `verification_uri` each parse with the app's URL rules (`core/config/urlRules`), have no user info, query or fragment, and have **the profile's scheme, host and port** (default ports folded) and **exactly** the paths in `DEVICE_PATHS`: `/oauth/device/code`, `/oauth/device/token`, `/oauth/device/revoke`, `/device`. A server that answered `/oauth/token` (Remote MCP's) is `unusable: address_mismatch`.
- `verification_uri_complete` (in the code response) must be `verification_uri` plus a `user_code` query whose value normalizes to the shown code.
- Scheme downgrade is a mismatch: a profile on `https://demo.openalgo.in` refuses `http://demo.openalgo.in/...` (a proxy that does not send `X-Forwarded-Proto` from a trusted peer would cause it; the note says to use the address OpenAlgo is opened with).
- `scopes` = `scopes_supported ∩ DEVICE_SCOPES`, in `DEVICE_SCOPES` order (`read:market`, `read:account`, `write:orders`, `read:charts`). `read:charts` is requested only once the server advertises it (it is reserved today; chart sync will use it), and `write:charts` is never requested (chart sync is one way).
- `websocket.url` is kept only when it passes `checkWsUrl` (wss for public hosts, ws only on home-network hosts); `reachable_from_network` defaults to true.

The app never rebuilds these URLs itself (PRD item 2); it refuses a reading that fails the check. The same check runs on a re-read for an existing device profile.

## 5. Onboarding

### 5.1 Flow

```
Disclosure (new installs) → Server address (unchanged: URL rules, http warning, version probe)
   │ then discovery (4.1)
   ├─ on ─────────► Sign in with this device ──approved──► Live feed (as today) ──► Save ──► app
   │                   │  "Use an API key instead"            ▲
   │                   ▼                                       │
   └─ otherwise ──► API key (as today, plus 4.2's note) ───────┘
```

Routes (expo-router, `(onboarding)` group): `/server`, `/update`, `/device` (new), `/key`, `/feed`, `/help`, `/signed-out` (new). The onboarding index shows `/signed-out` first when core left a signed-out notice (section 10).

### 5.2 The "Sign in with this device" screen (`/device`, `device-screen`)

On entering, the screen asks for a code at once (one `POST /oauth/device/code`); leaving it abandons the request, which the server expires in 10 minutes (there is no cancel in RFC 8628). Request: `client_id=openalgo-mobile`, `scope` = the endpoints' scopes joined by spaces, `device_name` = `kit.deviceName()` (expo-device's model name reduced to ASCII letters, digits, space and `-_.()'`, at most 40, else "OpenAlgo Mobile"; the server applies the same rule, so Account shows the name the web lists).

Layout at 360 dp, font scale 1.3, dark first (ux-bar G2, G4, G5, G9, G10, G13, G20), top to bottom:

| Element | testID | Copy / rule |
|---|---|---|
| Intro | `device-intro` | "Approve this phone on your OpenAlgo web. It never holds your API key, and you can sign it out there at any time." |
| Permissions line | `device-scopes` | "It asks for Market data, Account and Trading. Trading stays off unless you tick it on the approval page." Without `write:orders` in the endpoints: "This server lets devices watch only (Market data and Account): this phone will not trade." |
| Code caption | — | "Your code" (muted, 12 sp+) |
| **The code** | `device-code` | `BDKF-QRTW`, monospace, 34 sp, weight 700, `maxFontSizeMultiplier` 1.3 (fits 360 dp at 1.3: about 260 dp), `c.foreground`, `selectable`, accessibility label spells it letter by letter |
| Hint | — | "Check that the OpenAlgo page shows the same code." |
| **Open approval page** | `device-open` | The one primary action, full width, ≥ 48 dp. `kit.openApproval(verification_uri_complete)`: a Custom Tab on Android, SFSafariViewController on iOS (expo-web-browser), falling back to the system browser; **never a WebView** (PRD: an in-app WebView could read the OpenAlgo password and session) |
| QR | `device-qr` | `verification_uri_complete`, ECC M, dark modules on white with a 4-module quiet zone in both themes, 200 dp square; caption "Or scan this with a phone or tablet signed in to OpenAlgo." Not drawn (caption only) if the URL needs more than QR version 10 |
| Address line | `device-link` | "Or open {verification_uri without scheme} on any browser signed in to OpenAlgo, and type the code." |
| Status | `device-status` | "Waiting for approval…" and `device-expiry` "Code expires in 9:12" (tabular, IST-free countdown); "Can't reach the server. Still trying…" while polls fail |
| Cancel | `device-cancel` | Secondary text button "Cancel": stops polling at once and returns to the server step |
| API key | `device-use-key` | Link "Use an API key instead" → `/key` |

The code is shown even though the link carries it: on a different network the approval page hides the code and makes the trader type it (PRD rule 3), so the phone must always show it. The QR serves the TV-style case of approving from another signed-in device.

### 5.3 QR without a package

`src/ui/qr/encode.ts`: a byte-mode QR encoder (versions 1–10, ECC M, the eight masks with the standard penalty), vendored from Project Nayuki's QR Code generator (MIT; the notice is kept in the file header) and trimmed to what the app needs. `src/ui/QrCode.tsx` draws it with plain Views: one row View per module row, each dark run one absolutely positioned View (about 300 Views at version 4), so no SVG or canvas module is needed. A typical link (`http://192.168.1.20:5000/device?user_code=BDKF-QRTW`, 52 bytes) is version 4 (33 × 33). Tests: known-answer matrices committed as JSON (generated once with an independent encoder by a script under `scripts/`, which is kept), plus structural checks (finder patterns, format bits, quiet zone).

### 5.4 Polling (`features/onboarding/devicePoll.ts`)

```
interval = max(1, authz.intervalS)              // 5 s from the server
deadline = authz.receivedAt + authz.expiresInS * 1000
loop:
  wait until lastPoll + interval                 // a foreground return polls at once if due
  if aborted: stop, send nothing
  if now >= deadline: → expired
  r = kit.poll(endpoints, deviceCode)
  pending      → continue
  slow_down    → interval = min(60, max(interval + 5, r.intervalS))
  approved     → tokens (5.5)
  denied       → denied
  expired      → expired              (expired_token, or invalid_grant on the device code)
  refused/gone → error
  failed:
    Network, Server → status "Can't reach the server. Still trying…", continue (same interval)
    RateLimited    → interval = min(60, interval * 2), continue
    IpBanned       → stop with the ban copy (core halts all traffic)
```

- One poll in flight at a time; the loop never polls sooner than `interval` after the previous poll was sent (so `slow_down` stays rare). At most 12 polls a minute against the server's 20.
- It runs while the app is in the background as far as the OS lets JS run; on returning to `active` it polls at once if a poll is due. The device code is never stored: a process death means a new code.
- **Cancel** (`device-cancel`, header back, Android back) aborts the loop and the in-flight request; nothing is sent after it. **Retry**: "Get a new code" (`device-restart`) after expiry, "Start again" (`device-retry`) after a denial or an error, each a fresh `POST /oauth/device/code`.

### 5.5 After approval

1. **Required permissions.** The granted `scope` must hold `read:market` and `read:account`. If not (`device-scopes-missing`): "This phone needs Market data and Account to work, and the approval left out {Account}." with "Sign in again" (`device-signin-again`: `kit.revoke` the unwanted grant, then a new code) and "Use an API key instead". Such a sign-in is never saved.
2. **No Trading** (`write:orders` unticked): accepted, view-only (section 8.5); the feed screen and Account say "View only: Trading was not ticked. To trade here, sign out of this device and sign in again with Trading ticked." (`device-viewonly-note`).
3. **Broker check**: `kit.check(origin, tokens)` runs `funds` and `ping` with the new token, as `keyStep` does for a key, so a logged-out broker shows the same "Your sign-in works; log in to your broker on the OpenAlgo web to see live data."
4. **Live feed** (`/feed`, unchanged screen): the address defaults to discovery's `websocket.url` when it passed 4.3 (it carries the server's real `WEBSOCKET_PORT`), else `deriveWsUrl`. `reachable_from_network: false` shows `feed-ws-hint` before the test: "The server's live feed only listens on that computer. Set WEBSOCKET_HOST to 0.0.0.0 in .env and restart OpenAlgo." The test uses `kit.testFeed(url, {kind:'bearer', token})`. A live-feed host that differs from the REST host still needs confirmation, worded "Your sign-in will be sent there" for a device.
5. **Save** (`saveOnboarding`): the profile and its caps first (as today), then `kit.save(pid, signIn)`: the tokens to the secure store, the profile's sign-in record, and the marker `oa.<pid>.hasDevice` last, so boot sees a finished sign-in or none.

The tokens live in the onboarding draft (React state) only until saved, like the key today; never in a store, a URL or a log.

## 6. What the user sees, for every error

| Where | Cause | What the user sees | Tokens |
|---|---|---|---|
| Server step | Discovery outcomes | Table 4.2 | — |
| Device screen, start | 429 `temporarily_unavailable` | `device-error` "Too many sign-in requests are waiting. Try again in a few minutes." Try again disabled for `Retry-After` | — |
| | 400 `invalid_request` (plain HTTP from the internet, PRD M-7) | The server's sentence ("Use this server's https address to sign in.") + "Use an API key instead" | — |
| | 400 `invalid_scope` / `invalid_client` | "This server's device sign-in did not accept this app ({error}). Use your API key." | — |
| | 404 / HTML (gone since discovery) | Back to the key screen with "This server no longer offers device sign-in." | — |
| | No reply / 5xx | "Can't reach the server. Check your connection and try again." + `device-retry` | — |
| | Ban | The ban copy (P1 7.5); all traffic stops | — |
| Polling | Pending | "Waiting for approval…" + countdown | — |
| | No reply / 5xx | "Can't reach the server. Still trying…" (keeps polling until expiry) | — |
| | `access_denied` | `device-denied` "Sign-in was denied on the OpenAlgo web." + "Start again" | — |
| | `expired_token` / `invalid_grant` / deadline | `device-expired` "The code expired before it was approved." + `device-restart` "Get a new code" | — |
| | Other OAuth error | "Sign-in failed: {message}." + "Start again" | — |
| After approval | Market data or Account unticked | 5.5 item 1 | Revoked, not saved |
| | Trading unticked | 5.5 item 2 (view only) | Kept |
| Running app | Access token near expiry | Nothing: silent refresh | Rotated |
| | REST 401 `invalid_token` on a read | Nothing: one refresh, the read is sent once more | Rotated |
| | REST 401 `invalid_token` on an order | "Not sent: this phone was renewing its sign-in. Review and send again." The order was refused by the gate before any service ran; it is never resent (8.4) | Rotated |
| | Refresh `invalid_grant` (signed out on the web, password changed, 30 days unused, the 90-day Trading limit, a reused token) | The signed-out screen (10.1) | Wiped |
| | Refresh no reply / 5xx | The request's usual Network or Server copy; the refresh is tried again on the next request (5 s, doubling to 60 s), and after a no-reply up to four times within the server's 60 s grace (7.4) | Kept |
| | Refresh 429 | The usual "The server is busy" copy | Kept |
| | Refresh endpoint gone, discovery off | `banner-device-off` "Device sign-in is turned off on this server. Turn it on in OpenAlgo, or use your API key." [Try again] | Kept (the server keeps grants while off) |
| | Refresh endpoint gone, discovery absent | `banner-device-off` "This server no longer offers device sign-in. Use your API key." [Use API key] → `/account/key` | Kept until the user switches |
| | Two fresh tokens refused in a row (a misconfigured server) | `banner-device-off` "OpenAlgo is refusing this phone's sign-in. Try again, or sign in again." [Try again]; requests fail fast, no refresh loop | Kept |
| | 403 `insufficient_scope` | The server's sentence, e.g. "This device was not allowed to trade. Sign it out and sign it in again with Trading ticked." | Kept |
| | Order on a view-only device | "This phone was signed in without Trading. To trade here, sign out of this device and sign in again with Trading ticked." Nothing is sent | Kept |
| | 403 "Create your API key on the API Key page…" (no key on the account) | The server's sentence wherever the failed call is shown | Kept |
| | Broker logged out (03:00 IST) | Exactly as today: `banner-broker`, stale styling, the 60 s funds re-check | Kept |
| Live feed | `AUTHENTICATION_ERROR` | Nothing at first: one refresh and one reconnect; a second refusal hands the feed to polling (`banner-polling`) with `wsAuthRefused` in diagnostics | Kept |
| | Close 4401 | Nothing: refresh if needed, reconnect | Rotated |
| | Close 4403 | Confirmed by one refresh; `invalid_grant` → the signed-out screen | Wiped |
| | `BROKER_ERROR`, 1012 | Exactly as today | Kept |
| Account | Revoke unreachable on sign-out | `signout-revoke-failed` (12.4) | Wiped locally |
| | New server address another server | `server-not-this` (12.5) | Kept |

## 7. Tokens

### 7.1 Where they live

| Item | Store | Contents |
|---|---|---|
| `oa.<pid>.device` | expo-secure-store, `WHEN_UNLOCKED_THIS_DEVICE_ONLY` (Keychain this-device-only; Android Keystore-backed) — the API key's binding (`core/credentials/bindings.ts`) | JSON `{v:1, refresh, access, accessExpiresInS, accessReceivedAt}`; one item, so a rotation is stored atomically. Under 2,048 bytes for a 1,200-character access token (tested); if a larger token ever pushes it over, only the refresh token is stored and the access token stays in memory |
| `oa.<pid>.hasDevice` | KV (AsyncStorage) | `'1'`: boot knows a sign-in exists without reading the secure store before the unlock (as `hasKey` does today) |
| profile `auth` | KV (`oa.profiles.v1`) | `{method:'device', deviceName, deviceId, scopes, endpoints, signedInAt}`; absent means the API key (every 0.1.0 profile). Not secret |
| `oa.<pid>.deviceAvailability` | KV | The last discovery reading (4.1). Not secret |
| `oa.signedOutNotice` | KV | `{reason, deviceName, at}` for the signed-out screen. Not secret |

The device code exists only in memory during onboarding. The user code is shown but never logged or stored.

### 7.2 Memory and the app lock

The device session replaces the key vault's role for a device profile and follows it exactly (P1 7.2): the tokens are read into memory when the app unlocks and dropped when it locks; while locked no request or socket runs (the scheduler pauses, the feed stops), so no refresh can start. A refresh already in flight when the app locks still stores its result (or the rotation would be lost) and then drops it from memory. The App Lock itself is unchanged. If the secure store cannot read the tokens twice in a row, the lock overlay's existing way out reads "Forget the saved sign-in and set up again" (`lock-forget`).

### 7.3 Lifetime and clock skew

- The app never decodes the JWT. It times the access token from `expires_in` and the moment it arrived: `validFor = expiresIn·1000 − (now − receivedAt)`, on the wall clock (which keeps counting through sleep). A wall clock set back (`now < receivedAt`) counts as expired; set forward, it only refreshes early. Whatever the clock, a server 401 is the authority (8.3).
- **Refresh point:** when less than 20 % of the lifetime is left (180 s of 900, the PRD's "about 80 percent").
- **Orders** need at least 60 s left before they are sent; otherwise the refresh runs first (8.4).
- **The live feed** gets a token with at least 5 minutes left at connect and re-authenticates at the refresh point (9).
- The server checks `exp` with 30 s leeway and sweeps sockets 30 s past it, so a token used at its refresh point is always good.

### 7.4 The refresh (single-flight)

`POST token_endpoint`, form `grant_type=refresh_token&refresh_token=…&client_id=openalgo-mobile` (no `scope`: the grant keeps its scopes; a narrower answer is accepted and updates the view-only state).

- **One in flight.** Every caller (REST, the feed, re-auth, a 401) awaits the same promise; a caller holding an older token than the current one gets the current one without a refresh. Two refreshes of one token would look like a replay and revoke the grant (PRD).
- **Store first.** On 200 the new pair is written to the secure store before the new access token is used. If the write fails, the pair stays in memory, the write is tried again at the next refresh, and a warning is logged (no token in it).
- **Outside the scheduler.** A refresh never queues behind the request that needs it (P1 7.5's scheduler would deadlock); it does not use the shared `/api/v1` buckets.
- **Answers:**

| Answer | Then |
|---|---|
| 200 | New pair stored, in use; failure counters reset |
| 400 `invalid_grant` | **Signed out** (10.1). Never retried |
| 400 `invalid_request`, `invalid_client`, `invalid_scope`, `unsupported_grant_type` | Status `refused` (banner), tokens kept; the banner shows the server's sentence when it sent one (for example PRD M-7's "Use this server's https address to sign in.") |
| 404 or HTML | Discovery decides: off → `turned_off`; absent or unusable → `not_offered`; on → `refused` |
| 429 | Transient: next try after `Retry-After` (at least 5 s) |
| 5xx with a JSON body | Transient: next try on demand, 5 s doubling to 60 s |
| No reply, or a 5xx proxy page (nginx 502/504, Cloudflare 52x) | The server may have rotated without our hearing. Automatic retries at +2, +5, +10 and +20 s (37 s in all, inside the server's 60 s retry grace, which answers once), then on demand only. A retry after the grace with a token that was in fact rotated is reuse, and the server signs the device out: the signed-out screen says why in general terms |

Nothing here loops: `invalid_grant` ends it, the statuses stop refreshes until the user acts or the app returns to the foreground, and the transient cases are bounded and demand-driven.

### 7.5 Rotation across restarts

If the app dies between the server's rotation and the secure-store write, the next start presents the old refresh token: within 60 s the grace answers once; later the server treats it as reuse and signs the device out. That window is a few milliseconds per 12-minute rotation; it is accepted and stated in the risks (section 20).

## 8. REST

### 8.1 The client change (`core/http/client.ts`)

`createHttpClient` takes either `getKey` (today's, kept so every existing caller compiles) or `auth`, a request auth source that answers per request with `{kind:'apikey', key}` or `{kind:'bearer', token}`. For a bearer request:

- `POST`: headers gain `Authorization: Bearer <token>`; the JSON body has no `apikey` (and any top-level `apikey` or `api_key` a caller passed is removed, because the server's gate takes the API-key path whenever a key appears anywhere and would then ignore the token).
- `GET` (`instruments`, `portfolio/benchmarks`): the header, and no `apikey` query parameter; the key-in-URL exposure of P1 7.2 disappears for device profiles. `Cache-Control: no-store` stays.
- Keyless calls stay keyless and carry no header: `getPublic` (app-info, swagger.json, discovery), `probe` (`POST {}`), `sip/frequencies`, `sectorrotation/options`.
- Logs still carry only `id status ms`; the header is never logged (the logger also redacts `Bearer …`, section 14).

### 8.2 Every endpoint the app calls

Scopes from the PRD's map; "Bearer" means a device profile sends the header and no key.

| Endpoints | Method | API key profile | Device profile | Scope |
|---|---|---|---|---|
| `funds`, `orderbook`, `tradebook`, `positionbook`, `holdings`, `orderstatus`, `margin`, `analyzer`, `gttorderbook`, `portfolio/holdings` | POST | key in body | Bearer | `read:account` |
| `placeorder`, `placesmartorder`, `modifyorder`, `cancelorder`, `cancelallorder`, `closeposition`, `basketorder`, `splitorder`, `optionsorder`, `optionsmultiorder`, `placegttorder`, `modifygttorder`, `cancelgttorder` | POST | key in body | Bearer; refused unsent without `write:orders` | `write:orders` |
| `search`, `symbol`, `expiry`, `quotes`, `multiquotes`, `depth`, `history`, `intervals`, `market/timings`, `market/holidays`, `optionchain`, `multioptiongreeks`, `portfolio/backtest`, `portfolio/tearsheet`, `sip/backtest`, `sectorrotation` | POST | key in body | Bearer | `read:market` |
| `instruments`, `portfolio/benchmarks` | GET | `?apikey=` | Bearer, no query key | `read:market` |
| `sip/frequencies`, `sectorrotation/options` | GET | keyless | keyless | — |
| `ping` | POST | key in body | Bearer | any granted |
| `analyzer/toggle` | POST | key in body | **refused unsent**: the PRD files it "not for devices" (it switches every surface of the install) | — |
| `/auth/app-info`, `/api/v1/swagger.json`, `POST /api/v1/<id> {}` probes, `/.well-known/openalgo-device` | GET/POST | keyless | keyless | — |
| `/oauth/device/code`, `/oauth/device/token`, `/oauth/device/revoke` | POST form | — | no header; the codes and tokens in the form body | — |
| Opened in the browser: `verification_uri_complete`, `/login`, `/action-center`, `/apikey` | — | — | — | — |

`core/auth/scopes.ts` holds this as `ENDPOINT_SCOPE: Record<EndpointId, DeviceScope | 'any' | 'not_for_devices' | 'none'>` (a `Record`, so a new endpoint id fails the typecheck until it is mapped), and a test pins it to this table. The DOM gateway needs no change for this: every page body already loses its `apikey` placeholder before the client sees it (`pageBody`, `lookupRoute`, the routes' schemas), and the client adds the right credential.

### 8.3 Classification additions (bearer requests only)

| Reply | Kind | Notes |
|---|---|---|
| 401 with `error: invalid_token` | — | `auth.rejected(token)`: refresh single-flight (or take the newer token), then a read is sent once more; an order is not (8.4). Two fresh tokens (< 60 s old) refused in a row → status `refused`, requests fail fast |
| 401 `invalid_request` | `Server` | A malformed header: a bug, not retried |
| 403 with an `error` field (`insufficient_scope`) | `NotPermitted` | The server's sentence |
| 403 `Invalid openalgo apikey` | `BrokerLoggedOut` directly | The gate substituted the account's own current key, so this can only mean the broker session is gone; no `search` split (which needs `read:market` and could itself be refused) |
| Anything else | As today | 429, ban, Semi-Auto, Unknown-field self-heal, 5xx, MaybePlaced: unchanged |

New `ApiErrorKind`s, each with fixed copy in `errors.ts` (and a status in the DOM gateway's map, never 401, which would send a page to `/login`):

| Kind | Copy |
|---|---|
| `SignedOut` | "This device was signed out. Sign in again." |
| `SignInUnavailable` (`signIn`: `turned_off` / `not_offered` / `refused`) | Section 6's three banner sentences |
| `NotPermitted` | The server's sentence, else "This phone was signed in without Trading. To trade here, sign out of this device and sign in again with Trading ticked." (trading) or "On a signed-in device, switch LIVE and ANALYZE on the OpenAlgo web." (the toggle) |
| `AuthRetry` | "Not sent: this phone was renewing its sign-in. Review and send again." |

`KeyInvalid` never arises on a device profile, so the "Enter key" banner never shows there.

### 8.4 Orders (unchanged safety)

Every rule of P1 7.10 holds: one send per tap, never retried, MaybePlaced reconciled, review first, mode re-read. The device path adds only refusals that provably sent nothing, each surfacing in the order shells as `refused` (`market/orders/outcome.ts` `settle`: anything but a `Server` error from the write's own endpoint, a `MaybePlaced`, or a send that threw):

1. **View only:** no `write:orders` → `NotPermitted` before any request.
2. **Pre-send refresh** (less than 60 s left): its failure is the refresh's own error (`SignedOut`, `SignInUnavailable`, `Network`, `RateLimited`, or `Server` with endpoint `device-sign-in`, never the order's endpoint), so it is never mistaken for a maybe-placed order. Every failure before the send is an `ApiError`, never a bare throw (which the shells would treat as maybe-sent).
3. **401 `invalid_token` reply:** the gate refused the request before the endpoint ran (PRD "the hook runs before an endpoint's own `@limiter.limit`"), so nothing reached the broker: `AuthRetry`; a refresh starts for the next attempt; the user reviews and sends again.
4. Track A adds a test per case through `useConfirmedWrite`/`settle` (refused, no reconcile, one request at most).

### 8.5 View-only devices and the mode switch

A device without `write:orders` keeps every screen; any order write answers `NotPermitted` with the sentence above, and the tabs header shows `badge-view-only` "View only" (warning tone, ux-bar G7). Account replaces the LIVE/ANALYZE switch on every device profile with `analyzer-device` "On a signed-in device, switch LIVE and ANALYZE on the OpenAlgo web." (the mode is still read and badged: `analyzer` is `read:account`). The DOM gateway's `/auth/analyzer-toggle` answer becomes "Switch LIVE or ANALYZE in the app's Account screen, or on the OpenAlgo web."

## 9. Live feed

- **Connect:** the client gets its credential before creating the socket (a token with at least 5 minutes left; a refresh, if needed, happens first), so the server's 15 s authenticate deadline never includes a refresh. Frame: `{"action":"authenticate","access_token":"<jwt>"}` (`protocol.ts` `tokenAuthMsg`; logged only as `→ authenticate`). The API-key frame is unchanged.
- **Re-auth before expiry:** on `auth_ok` the client arms a timer at the token's refresh point; it then takes a fresh token and sends `authenticate` on the open socket, expecting `{"type":"auth","status":"success","reauthenticated":true}` (parsed as `reauth_ok`) within 10 s; subscriptions are untouched. No reply in 10 s → the socket is released and reopened.
- **Every reconnect** (backoff, 1012, the background drop and resume, a polling retry) authenticates with a token fresh enough by the same rule.
- **`AUTHENTICATION_ERROR`:** the socket is released; one forced refresh (unless a newer token already exists) and one immediate reconnect. A second refusal with a fresh token hands the feed to polling (`state: polling`, `banner-polling`, diagnostics `wsAuthRefused`); the normal 10-minute polling retry tries again with a fresh token. REST decides about sign-out, never the socket alone.
- **4401** (lapsed): reconnect at once with a token that has at least 5 minutes left; repeated 4401s fall back to the existing backoff.
- **4403** (signed out): the feed stops and the session confirms with one refresh: `invalid_grant` → signed out (10.1); a success (a spurious code) reconnects once, and a second 4403 within 60 s hands the feed to polling.
- **`NOT_PERMITTED`** on `subscribe_orders` → `orderStream: false` (book polling); on `subscribe` → the symbols are polled (as `onRequestError` today). With both read scopes required (5.5) this does not occur in practice.
- **`BROKER_ERROR`, 1012, ping, the silence watchdog, the 500-symbol budget:** unchanged.
- **The feed test** (`testLiveFeed`) takes a `WireAuth` or, as today, a key string.

## 10. Revocation and sign-in status

### 10.1 Signed out (authoritative only)

Only two signals sign a device out, and both are confirmed by the server's token endpoint: a refresh answered `invalid_grant`, and a 4403 close whose confirming refresh is answered `invalid_grant`. A REST 401 always goes through a refresh first. Then core:
1. stops the feed and halts the scheduler (queued requests fail with `SignedOut`);
2. deletes the tokens and the `hasDevice` marker (no revoke: the server already ended it);
3. writes `oa.signedOutNotice` `{reason:'revoked', deviceName, at}`;
4. sets the session to `onboarding`: the app group unmounts and disposes its services (the query cache, ticks and socket go, as at sign-out); watchlists, drawings and strategies stay.

The onboarding index then shows **`/signed-out`** (`signedout-screen`):
- Title "This device was signed out".
- `signedout-reason`: "OpenAlgo no longer accepts this phone's sign-in ('Pixel 8'). It was signed out on the OpenAlgo web, the OpenAlgo password was changed, it went unused for 30 days, or its Trading approval reached its 90 days."
- "Your watchlists and chart drawings are still on this phone."
- `signedout-signin` "Sign in again" (primary: the saved address's server step runs, then the device screen) and `signedout-use-key` "Use an API key instead" (→ `/key` for the saved address). Either clears the notice.

### 10.2 Statuses that keep the tokens

`turned_off`, `not_offered`, `refused` (section 6) keep the tokens, show `banner-device-off` with the matching sentence, make requests fail fast with `SignInUnavailable` (no traffic storm, no refresh loop) and stop the feed. "Try again" re-reads discovery and, if it is on again, refreshes once; a return to the foreground does the same once. "Use an API key" goes to `/account/key`, which in device mode switches the profile (12.3).

## 11. Remote MCP stays untouched

The owner's decision 11 and the request that started this run ("ensure existing remote mcp should not affect") bind the app as well as the server. On the app side:

1. **Detection is independent of MCP.** The app reads only `/.well-known/openalgo-device`. It never reads `/.well-known/oauth-authorization-server` or `/.well-known/oauth-protected-resource*`, so `MCP_HTTP_ENABLED` on or off changes nothing in the app (a server with MCP on and device sign-in off takes the API key path; MCP off and device sign-in on takes the device path).
2. **Device sign-in reaches only its own routes.** Discovery is accepted only when its endpoints are the profile's origin plus exactly `/oauth/device/code|token|revoke` and `/device` (4.3). So the app can never call, or send a token or code to, `/oauth/authorize`, `/oauth/token`, `/oauth/revoke`, `/oauth/register`, `/oauth/jwks.json` or `/mcp`.
3. **No client registration.** The app is the fixed first-party client `openalgo-mobile`; it never calls Dynamic Client Registration, so it never adds a row to MCP's `oauth_clients`.
4. **Tokens go to `/api/v1/*` and the live feed only**, on the profile's origin and the tested feed URL. The app never presents an MCP token, and never sends a device token to `/mcp`.
5. **Sign-out ends only this device's grant** (`/oauth/device/revoke`). The web's "Sign out all devices — also replace the signing key" (which ends MCP access tokens early) stays web-only; the app offers no such action, and the lost-phone help points to removing this one device.
6. **Pages never reach MCP either**: the DOM gateway denies `/oauth/*`, `/mcp*` and `/.well-known/*` for every page (deny by default today; a test names them).
7. **Tests** (each track and the merge step, section 18): a static check that no `src/` file names an MCP route or MCP discovery; discovery validation refusing MCP's paths; the mock's MCP stubs counting zero app requests through onboarding, refresh, revocation, sign-out and the feed, with MCP on and off; an MCP-shaped token refused on the mock's `/api/v1` and live feed, and a device token refused on its `/mcp`.

## 12. Account

### 12.1 The "Sign-in" group (`account-signin`)

| Profile | Shows | Actions |
|---|---|---|
| Device | `account-signin-method` "This device"; `account-device-name` "'Pixel 8'"; `account-device-scopes` "Permissions: Market data · Account · Trading"; `account-device-since` "Signed in 28 Nov 2026"; when view-only `account-device-viewonly` (8.5 sentence) | `device-sign-out` "Sign out of this device" (→ `/account/sign-out`); `link-use-key` "Use an API key instead" (→ `/account/key`) |
| API key | `account-signin-method` "API key" | `link-key` "Change API key" (as today); when discovery is `on`: `link-device-signin` "Sign in with this device instead" (→ `/account/device-sign-in`) |

The LIVE/ANALYZE group follows 8.5. Diagnostics (`diag-signin`) adds the method, status, scopes, the access token's remaining seconds, the last refresh's age and the failure count (`AuthControl.diagnostics()`), never a token, a code or the device id.

### 12.2 API key → this device (`/account/device-sign-in`, `device-switch-screen`)

An explanation first: "This phone will stop holding your API key. TradingView, scripts and your other apps keep using the key." When the server lets devices only watch: "Trading is turned off for devices on this server: after switching, this phone can't place orders." Then `device-switch-start` runs the same code panel as onboarding (5.2–5.5, with the same ids). On approval: `auth.adoptDeviceSignIn` stores the tokens, **deletes the API key and its marker from the phone**, then resolves, and the app group restarts on the next tick (as a server change does; the app lock may ask again). The outcome is a toast, which survives the restart: "This phone now signs in as 'Pixel 8'. Its API key is gone from the phone."

### 12.3 This device → API key (`/account/key` in device mode)

The change-key screen titled "Use an API key", intro "This phone will use your API key instead of its device sign-in, and 'Pixel 8' will be signed out on OpenAlgo." The key is checked with `keyStep` (unchanged), then `auth.adoptApiKey(key)` stores the key, revokes the grant (best effort, 5 s), deletes the tokens and resolves; the app group restarts on the next tick. The outcome is a toast: "This phone now uses your API key. 'Pixel 8' was signed out on OpenAlgo.", or when the revoke could not be sent: "…could not reach OpenAlgo to sign 'Pixel 8' out: remove it on the web's Connected devices page."

### 12.4 Sign out

API key profile: unchanged (P1 7.2). Device profile: the screen says "Signs this phone out on OpenAlgo too: it leaves Connected devices, and its live feed stops." and `SIGN_OUT_COPY.notRevoked` is not shown. Confirm runs `auth.revokeAtServer()` (5 s), then the usual local sign-out (`auth.wipe()`, storage, symbol master, dispose, onboarding). If the revoke was unreachable, `signout-revoke-failed` "Could not reach OpenAlgo to sign this phone out there. It will be signed out on this phone only; remove 'Pixel 8' on the OpenAlgo web's Connected devices page." with `signout-anyway` "Sign out on this phone". The backup-first offer stays.

### 12.5 Server address change

`serverStep` as today, then `auth.moveTo(url)`: on a device profile it makes sure the access token has at least a minute left (refreshing at the current address if needed), reads discovery at the new address (4.3) and sends one `ping` there with the access token. 'ok' (200, or the service's broker-logged-out 403) keeps the new endpoints for the restart; `not_this_server` → `server-not-this` "This address is a different OpenAlgo server, or it does not know this phone. Check the address."; `no_device_sign_in` → `server-no-device` "This address does not offer device sign-in. Use the address you signed in with, or switch to an API key first."; unreachable as today. Only the access token (15 minutes, scope-limited) goes to an unproven address; the refresh token is never sent to a new address before it proved to be the same server (tokens are host-independent on one server: `iss` and `aud` are constants, so LAN and domain addresses of one install both work). The live-feed test uses `auth.testFeed(url)` on both paths.

### 12.6 Lost phone

Device profile, one step: "On the OpenAlgo web, open Connected devices and sign out 'Pixel 8'. It stops at once, live feed included. Your API key and other apps are not affected." API key profile: today's two steps, plus "Device sign-in avoids this: a phone signed in with a code can be signed out on its own."

## 13. Migration from 0.1.0

- A 0.1.0 profile has no `auth`: it is an API key profile, and everything keeps working unchanged (the key, the marker, the vault, onboarding's prefill).
- The first cold start (or re-probe) reads discovery (4.1). When it is `on`, Account shows a one-time card **`account-device-offer`**: "Sign in without the API key — This server can approve this phone with a code instead. The phone then stops holding your API key, and you can sign it out from the OpenAlgo web at any time." [`account-device-offer-go` "Sign in with this device"] [`account-device-offer-dismiss` "Not now"], dismissal kept per profile. When the last reading is `unknown`, Account offers `account-device-check` "Check again" (`refreshAvailability()`). Nothing else nags.
- Nothing migrates automatically: switching is the user's choice (12.2).
- A server downgraded under a device profile becomes `not_offered` (10.2) and the user switches to the key.

## 14. Backup, restore and other places secrets must never go

- **The backup file** stays user content only (watchlists, strategies, chart records). Its leak check (`features/backup/format.ts`) also refuses `access_token`, `refresh_token`, `device_code` keys, `oadr_…` strings and JWT-shaped strings (`eyJ….eyJ….…`). It never holds the sign-in method, the device id, the server address or the profile id. **Restore** never changes the sign-in.
- **OS backups:** the secure store is this-device-only and Android has `allowBackup: false`, so tokens never leave the phone. An iPhone restored from iCloud brings back the profile and the `hasDevice` marker without the tokens: the unlock finds none, drops the marker and opens onboarding with the address filled in (today's key behaviour); the old grant stays on the web list until removed.
- **Logs and diagnostics:** the redacting logger adds the keys `access_token`, `refresh_token`, `device_code`, `user_code`, `authorization`, `token`, and the patterns `Bearer <…>`, `oadr_<…>`, JWT-shaped strings and `user_code=` query values. Request and token bodies are never logged.
- **WebViews and the bridge:** the DOM never receives a token, a code or a sign-in URL: no bridge message type carries one, `/api/websocket/apikey` keeps answering the placeholder, and dependency-cruiser forbids `src/dom/(chart|tools|web)` from importing `core/auth` (as it does `core/credentials`).
- **Fixtures, goldens, tests:** no real token is committed; tests build fake tokens at run time (a literal `oadr_` + 43 characters would trip the new gitleaks rule, added to `.gitleaks.toml`). The mock's snapshot never holds a token or a device code.

## 15. The 03:00 IST daily logout

Unchanged by construction: the server's gate runs the API-key code path for a device call, so after 03:00 a device sees the same `403 Invalid openalgo apikey` (classified `BrokerLoggedOut` at once, 8.3), the WebSocket's 1012 then `BROKER_ERROR`, the same `banner-broker`, the same stale styling, polling paused, and the funds call every 60 s that flips it back after the broker login. Refresh keeps working across 03:00, and nothing in the app signs a device out for it.

## 16. Mock server additions (`dev/mock-server`)

A new profile **`2.0.3.7`** (= 2.0.3.5 + `deviceAuth`); every older profile answers discovery and `/oauth/device/*` as a missing route. The mock follows the PRD's wire contract (bodies, statuses, error codes, headers `Cache-Control: no-store` and `WWW-Authenticate`).

- **Discovery** built from the request's `Host` (`http://<host>`), with `ws://<hostname>:<wsPort>` (null when the WS proxy is off) and `reachable_from_network` from a control.
- **`/oauth/device/code|token|revoke`**: form bodies; the user-code alphabet `BCDFGHJKLMNPQRSTVWXZ` shown `XXXX-XXXX`; device codes and refresh tokens (`oadr_` + 43) from `crypto.randomBytes`; JWT-shaped access tokens (`at+jwt` header, PRD claims, a random signature) checked by lookup; pending caps (3 per address, 20 in all) with 429 `Retry-After: 60`; `slow_down` when polled sooner than the interval (+5 s, at most 60); rotation with the 60 s grace answered once and reuse revoking the grant.
- **The REST gate** before every `/api/v1` route, as the PRD's: no Bearer, or any `apikey` in the body, the query or `X-API-KEY` → today's path; otherwise off → 401 "Device sign-in is turned off on this server."; malformed → 401 `invalid_request`; unknown, expired or revoked → 401 `invalid_token` ("This device was signed out. Sign in again from the app." when revoked); the PRD scope map for every route the mock serves (unmapped → 403 "Signed-in devices cannot use this part of the API. Use your API key for it."; `analyzer/toggle` not for devices); then the API key substituted into the body (POST) or query (GET) and today's handler runs, so the broker controls behave identically.
- **The live feed**: `authenticate` with `access_token`; the success reply with `auth_method`, `scopes`, `expires_at`; the PRD's `AUTHENTICATION_ERROR` sentences; three failures close the socket; re-auth on the open socket (same grant) answers `reauthenticated: true`; a method switch is refused; the scope per action (`NOT_PERMITTED`); a sweep every second closes sockets past `exp` plus a grace with 4401; revocation closes 4403 at once; the API-key path unchanged.
- **Remote MCP stubs** (control `mcp`): `/mcp`, `/.well-known/oauth-authorization-server`, `/.well-known/oauth-protected-resource`, `/oauth/authorize`, `/oauth/token`, `/oauth/revoke`, `/oauth/register`, `/oauth/jwks.json`. Every hit is counted (on or off); `/mcp` refuses device tokens; the API and the feed refuse an MCP-shaped token (`aud …/mcp`, `typ JWT`).
- **Controls** (`POST /__mock/control`; `/__mock/reset` restores them):

| Stored | Default | Meaning |
|---|---|---|
| `deviceAuth` | `'on'` | `'off'` (discovery `turned_off`, endpoints 404, API 401 "turned off"), `'not_ready'` |
| `deviceWrite` | `true` | false: `write:orders` left out of discovery and refused at approval |
| `deviceAccessTtlS` | 900 | 1–900: short tokens for refresh tests |
| `deviceCodeTtlS`, `deviceInterval` | 600, 5 | Faster flows in tests |
| `deviceAutoApprove` | null | `{afterPolls, scopes?}`: approves a pending request on its Nth poll |
| `deviceRefuseTokens` | false | The gate refuses every token, fresh or not (the `refused` status test) |
| `deviceRequireTls` | false | Code and token endpoints answer 400 `invalid_request` "Use this server's https address to sign in." |
| `deviceWsLoopback` | false | Discovery says `reachable_from_network: false` |
| `deviceWsGraceMs` | 30000 | The sweep's grace past `exp` |
| `mcp` | false | Serve the MCP stubs |

| Action | Effect |
|---|---|
| `deviceApprove: true \| {user_code?, scopes?}` | Approve the newest (or named) pending request, with the requested scopes unless given |
| `deviceDeny: true \| {user_code?}` | Deny it |
| `deviceExpireCodes: true` | Expire every pending request |
| `deviceSlowDown: true` | The next poll answers `slow_down` |
| `deviceRevoke: true \| {device_id}` | Revoke grants: REST 401, refresh `invalid_grant`, live sockets closed 4403 |
| `deviceExpireAccess: true` | Every access token expires now |

The existing `failNext` and `delayNext` work on `/oauth/device/*` paths too (a lost refresh response is `delayNext {afterApply: true}` longer than the client's timeout). **Stats** (`GET /__mock/control`): `stats.device = {codeRequests, polls, refreshes, revokes, pending: [{userCode, deviceName, scopesRequested, status}], grants: [{deviceId, deviceName, scopes, revoked, revokeReason}], lastAuth: {<endpoint>: 'apikey'|'bearer'|'none'}, mcpHits: {<path>: n}}`. No token or device code ever appears in a snapshot, a log line or `lastBody`.

`npm run mock` gains env `PROFILE=2.0.3.7`; the defaults stay 2.0.3.5 so every existing flow and test is unchanged.

## 17. End-to-end flows

All run in CI only, for a new `PROFILE` **2.0.3.7** matrix entry that runs just these (the 2.0.3.5 entry is unchanged; onboarding-live and the other flows never see device sign-in):

| Flow | Owner | Mock | Checks |
|---|---|---|---|
| `onboarding-device.yaml` | B | `PORT=5000 WS_PORT=8765` | Launches with `clearState` (rulings 15); disclosure, server address, http warning, then `device-screen` with `device-code` matching `[BCDFGHJKLMNPQRSTVWXZ]{4}-[BCDFGHJKLMNPQRSTVWXZ]{4}`, `device-qr` and `device-open` visible with no scroll; `takeScreenshot: device-code`; `scripts/mock.js` `{"deviceApprove":{"scopes":["read:market","read:account","write:orders"]}}`; `feed-test` → `feed-live` → `onboarding-save`; a watchlist price within 10 s; `badge-polling` and `badge-view-only` not visible |
| `device-signedout.yaml` | B | same | After `onboarding-device`, `{"deviceRevoke":true}`: `signedout-screen` within 20 s with `signedout-reason`; `signedout-signin` → `device-code` again |
| `trading-device.yaml` | B | same, control `analyzer` before onboarding | A LIMIT buy from the instrument sheet reviewed as ANALYZE and placed, then cancelled, all over Bearer |
| `device-account.yaml` | D | same | Account shows `account-device-name` and `account-device-scopes` "Permissions: Market data · Account · Trading"; `link-use-key` → key entry → `key-save` → the `toast` "This phone now uses your API key…"; after the restart, Account's `account-signin-method` reads "API key" and `link-device-signin` shows |

The phone pass (360 dp, dark, font 1.3) adds `onboarding-device` (screenshot `device-code-360-dark-1.3x.png`: the code, the QR and "Open approval page" in view with no scroll). `scripts/e2e-ids.test.mjs` treats `onboarding-device.yaml` as an onboarding flow for the launch rule. Every new id is in `e2e/README.md` in the same commit as its `testID`.

## 18. Test plan

| Layer | Track | Tests |
|---|---|---|
| Contract | (this commit) | `src/core/auth/contract.test.tsx`: labels cover the scopes; `DEVICE_PATHS` holds no MCP route; the seams throw without providers; `useAuthState` follows snapshots |
| Discovery | A | Every row of 4.2; 4.3's origin, path, scheme-downgrade, query, version, client, scope and websocket rules; MCP paths refused; the 24 h cache per origin |
| Wire | A | Form encoding and headers (no `Authorization`, no key) of code, poll, refresh, revoke; every OAuth error mapped; 404/HTML → `gone`; ban, 5xx, timeout; no body in any log line |
| Session | A | Single-flight (50 concurrent requests on an expired token → one refresh); refresh at 80 %; order margin 60 s; clock back → refresh; clock forward → early refresh; store-before-use, and a failed store keeps memory; lock mid-refresh stores and drops; every refresh answer of 7.4 (including the four no-reply retries inside 60 s and none after `invalid_grant`); two fresh rejections → `refused`, no further refresh; signed-out steps 1–4 of 10.1 |
| HTTP | A | For a bearer profile, every endpoint of 8.2: header present, no `apikey` in body or query, keyless calls unchanged; 8.3's rows; a read retried once after 401; an order never (`AuthRetry`), view-only and the toggle refused with no request; pre-send refresh failures are not MaybePlaced (through `settle`); API key profiles byte-identical to today |
| WS | A | Token auth frame; credential fetched before the socket; re-auth timer, `reauth_ok`, its 10 s timeout; `AUTHENTICATION_ERROR` once → refresh + reconnect, twice → polling; 4401, 4403 (confirmed and spurious), 1012 with a fresh token; API-key sockets unchanged |
| Services | A | Boot with `hasDevice`; unlock reads tokens; `forgetKey` forgets both; banners per status; `adoptDeviceSignIn` deletes the key; `adoptApiKey` revokes and deletes tokens; `moveTo`; availability read on cold start when stale |
| Secrets | A | Logger redaction of every pattern of 14; backup leak check; a static test that `src/` names no MCP route; dependency-cruiser's DOM rule |
| Onboarding | B | `serverStep` with each availability; the device screen's every state of 6 (RNTL, fake kit); the poll loop (fake timers: interval, slow_down growth and cap, expiry deadline, network errors keep polling, 429 doubling, ban stops, abort sends nothing, foreground poll-if-due); 5.5's scopes, view-only, broker check, feed default and hint, save order (profile, caps, then `kit.save`); the signed-out screen and its notice; QR known answers; 360 dp / font 1.3 layout of `device-screen` (no clipping, primary in view) |
| Account | D | Both sign-in groups; the offer card and its dismissal; 12.2–12.6 through a fake `AuthControl`; diagnostics without secrets; `badge-view-only`; the toggle replaced on device profiles |
| Mock | C | `node --test`: the PRD contract endpoint by endpoint, every control and action, the REST gate's precedence (an `apikey` beside a Bearer takes the key path), the scope map, the feed's token auth, re-auth, sweep and 4403, the MCP stubs and token separation, no token in snapshots |
| Compat, key path | C | On 2.0.3.7 with device sign-in on: onboarding with the key, books, an analyzer order and the live feed work exactly as on 2.0.3.5; zero requests to `/oauth/*`, `/.well-known/openalgo-device` and the MCP stubs (the base app does not know device sign-in) |
| Compat, device path | Merge step | Section 18.1 |
| e2e | B, D | Section 17 |

### 18.1 The merge step's compat suite (`test/compat/deviceSignIn.test.ts`)

Against the mock (ephemeral ports, `PROFILE 2.0.3.7`), with the merged app code: onboarding end to end (discovery, code, `deviceApprove`, poll, check, feed test, save, boot ready); every endpoint the app calls over Bearer (`stats.device.lastAuth`, no `apikey` in `lastBody`); refresh with `deviceAccessTtlS: 2` under 20 concurrent reads → one refresh per expiry; a lost refresh response (`delayNext afterApply`) recovered through the grace; `deviceRevoke` → signed out (REST path and 4403 path); `deviceExpireAccess` → 4401 → reconnect; re-auth before expiry; `brokerLoggedOut` → `BrokerLoggedOut` with no `search`, the 60 s funds re-check, no sign-out; `deviceAuth: 'off'` → `turned_off`, tokens kept, back on → resumes; `deviceRefuseTokens` → `refused` with at most two refreshes; view-only → zero order requests; with `mcp` on and off, `stats.device.mcpHits` all zero after every case; a backup and the log lines after the run hold no token, code or user code.

## 19. Interfaces fixed for parallel work

### 19.1 `src/core/auth/contract.ts` (committed with this design)

Types: `DeviceScope`, `AuthMethod`, `DeviceEndpoints`, `DeviceAvailability`, `DeviceAuthorization`, `StartResult`, `TokenSet`, `PollResult`, `SignInCheck`, `WireAuth`, `DeviceSignIn`, `DeviceInfo`, `SignInStatus`, `AuthState`, `SignedOutReason`, `SignedOutNotice`, `AuthDiagnostics`, `AuthControl`, `DeviceKit`. Constants: `DEVICE_CLIENT_ID`, `DEVICE_AUTH_VERSION`, `DISCOVERY_PATH`, `DEVICE_PATHS`, `DEVICE_SCOPES`, `REQUIRED_SCOPES`, `SCOPE_LABELS`, `DEVICE_NAME_MAX`. Seams: `DeviceKitContext` + `useDeviceKit()` (the root layout provides the kit, so onboarding and Account can use it), `AuthControlContext` + `useAuthControl()` + `useAuthState()` (AppShell provides the running group's control). Only a design change edits this file; a track that needs a change stops and reports.

### 19.2 What track A must keep compatible (so B and D compile on both sides of the merge)

- `createHttpClient` still accepts `getKey` (onboarding's `keyStep` uses it); `auth` is a new alternative.
- `testLiveFeed(url, key: string, …)` still accepts a string; a `WireAuth` is new.
- `Services.vault` keeps the `KeyVault` API (`ChangeKeyScreen` and `ServerSettingsScreen` use it on API key profiles); `Services.auth: AuthControl` is new.
- `ServerProfile.auth` is **optional** in the TypeScript type (absent = API key), so `saveOnboarding`'s profile literal compiles unchanged.
- `serverStep`, `keyStep`, `feedStep`, `saveOnboarding` stay B's; A changes none of their signatures.
- Route strings B and D use: `/device`, `/signed-out`, `/account/device-sign-in` (new, B), `/account/key`, `/account/sign-out`, `/account/server` (existing).

### 19.3 What B and D may assume at run time

`useDeviceKit()` inside both route groups, `useAuthControl()`/`useAuthState()` inside the app group; `AuthControl` methods behave as their doc comments say; `adoptDeviceSignIn` and `adoptApiKey` resolve and then restart the app group on the next tick, so the caller tells the outcome with a `toast` (global, held while the app is locked) and renders nothing after it; the signed-out path leaves the app group itself.

### 19.4 Tracks and file ownership

| Track | Owns (creates or edits) |
|---|---|
| **A — Core sign-in, REST and live feed** | `src/core/auth/**` but `contract.ts`; `src/core/http/{client,errors,endpoints}.ts`; `src/core/realtime/{wsClient,handshake,protocol}.ts`; `src/core/credentials/**`; `src/core/config/profile.ts`; `src/core/services/{services.tsx,deps.ts,connection.ts}`; `src/core/log/logger.ts`; `src/dom/gateway/{requests,startupRoutes}.ts`; `src/features/backup/format.ts`; `src/ui/LockOverlay.tsx`; `src/app/_layout.tsx`; `src/app/(app)/_layout.tsx`; `src/market/orders/**` only where 8.4's tests need it; `.dependency-cruiser.cjs`; `.gitleaks.toml`; `scripts/no-mcp-routes.test.mjs`; `test/helpers/fakeDeviceAuth.ts`; the tests beside each; `e2e/README.md`'s Status bullets only (`banner-device-off`) |
| **B — Sign-in screens, QR and device e2e** | `src/features/onboarding/**`; `src/app/(onboarding)/**`; `src/ui/qr/**`, `src/ui/QrCode.tsx`; `src/features/account/screens/DeviceSignInScreen.tsx` and `src/app/(app)/account/device-sign-in.tsx`; `e2e/onboarding-device.yaml`, `e2e/device-signedout.yaml`, `e2e/trading-device.yaml`; `e2e/README.md` (Onboarding, a new "Device sign-in" section, the flow table rows of section 17 including D's); `scripts/e2e-ids.test.mjs`; `scripts/gen-qr-vectors.mjs`; `.github/workflows/ci.yml` (the e2e job's 2.0.3.7 entry) |
| **C — Mock server and key-path compat** | `dev/mock-server/**`; `test/compat/deviceServerKeyPath.test.ts`; `test/helpers/mockServer.ts` (a profile option, if needed) |
| **D — Account for both sign-in methods** | `src/features/account/**` but `DeviceSignInScreen.tsx`; `src/ui/StatusBadges.tsx`; `src/app/(app)/(tabs)/_layout.tsx`; `e2e/device-account.yaml`; `e2e/README.md`'s Account bullets only |

No file has two owners. `e2e/README.md` is edited by A, B and D in separate sections (Status, Onboarding/Device sign-in/flow table, Account), which merge without conflict.

### 19.5 Merge order and the merge step

A, B, C and D build at the same time from this commit. Merge A first (B and D rely on its behaviour at run time, not to compile), then C, B and D in any order. Then the merge step (`2026-11-28-device-signin-integration.md`): the compat suite of 18.1, the full local suite and bundles, a review of the 360 dp screenshots. **In flight elsewhere:** the minimum-server change to 2.0.3.0 sits uncommitted on `phase1/v0.2.0` (main tree) and touches `features/onboarding/flow.ts`, `features/account/screens/AccountScreen.tsx`, their tests, `test/helpers/compatApp.ts` and `test/compat/onboarding.test.ts`; both changes are additive, and the merge step reconciles them.

### 19.6 Budgets

Hermes grows by an estimated 60–80 KB (core about 30 KB, screens about 25 KB, the QR encoder about 10 KB), well inside the 5 % rule on 6,463,884 B. No DOM bundle changes: no DOM content imports anything new, and the chart DOM stays byte-identical (ux-bar G18). The merge step measures both.

## 20. Calls I made, risks and questions

**Calls (the owner may overrule):**
1. **Market data and Account are required**; a sign-in without either is revoked and not saved, because no tab works without them. Trading is optional: without it the phone is view-only (8.5).
2. **One code request on entering the device screen** (no extra "Get a code" tap); an abandoned request expires on the server in 10 minutes.
3. **The approval page opens in a Custom Tab / SFSafariViewController** (expo-web-browser), not the default browser app: the user comes straight back to the polling screen, and the app still cannot read the page. On iOS this tab does not share Safari's cookies, so the trader signs in to OpenAlgo there; the approval needs a fresh password anyway (PRD rule 1).
4. **The app checks discovery's URLs** (same origin, fixed paths, no downgrade) instead of trusting them blindly, which also guarantees section 11.
5. **Switching to device sign-in deletes the API key from the phone**: that is the point of the feature.
6. **The API key stays offered** on capable servers ("Use an API key instead"), as decided.
7. **QR without a package**: a vendored MIT encoder drawn with Views.
8. **`read:charts` is requested automatically** once a server advertises it, so chart sync needs no second sign-in where the server enables it in the same release.

**Risks:**
- A refresh whose response is lost and whose retries all miss the 60 s grace, or a process death in the milliseconds between the server's rotation and the secure-store write, signs the device out (reuse detection). Mitigated by store-first and the four retries; the signed-out screen explains in general terms.
- The server is being built at the same time: the mock follows the PRD at `c17a4c263`; a later PRD change is a design change here. The merge step checks the PRD's commit again.
- A device signed in before the server makes `read:charts` grantable must sign in again to get it (refresh cannot widen): chart sync's design must say so.
- iOS may suspend polling while the trader is in Safari; polling resumes at once on return, within the code's 10 minutes.

**Questions for the owner** are in the structured reply of this run and repeated here:
1. View-only phones (Trading not ticked) — keep them usable for watching, as designed, or refuse such a sign-in like one without Market data/Account?
2. The migration offer for 0.1.0 users is a one-time card on Account only. Also show it once on the Watchlist?
3. Which OpenAlgo version ships device sign-in (2.0.3.7?), so the help and the key screen can name it ("Update OpenAlgo to 2.0.3.7 or later to sign in with a code")?

**Owner answers (adopted at the merge into `phase1/v0.2.0`, 29 Nov):** 1. keep view-only phones usable for watching; 2. the migration offer stays a one-time card on Account only; 3. OpenAlgo 2.0.3.7 ships device sign-in: Setup help and the key screen of a server without it name that release (`DEVICE_SIGN_IN_VERSION`, copy only; discovery still decides).
