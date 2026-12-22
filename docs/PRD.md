# OpenAlgo Mobile: Product Requirements Document

| | |
|---|---|
| Product | OpenAlgo Mobile, the Android phone app for a self-hosted OpenAlgo server |
| Version described | **0.6.0**, as it ships: `main` at merge commit `6d5749a` (22 December 2026) |
| Package | `in.openalgo.mobile`, launcher label "OpenAlgo" |
| Licence | AGPL-3.0 (`LICENSE`) |
| Companion | The BDD specification in `docs/bdd/`, one Gherkin feature file per product area |

This document describes the app exactly as 0.6.0 ships. Every requirement is traced to the code
that implements it and the tests that cover it. Where a design document in
`docs/superpowers/specs/` says something different from the code, the code is described and the
difference is noted only where it matters (section 10).

## How to read this document

- **Requirement IDs** take the form `MOB-<AREA>-<NN>`, for example `MOB-WL-01` for the first
  watchlist requirement. Non-functional requirements are `MOB-NFR-<KIND>-<NN>` and distribution
  requirements `MOB-DIST-<NN>`. The BDD scenarios carry the same IDs as tags.
- **Statement** says what is true of the app. **Acceptance** lists what a tester checks.
- **Sources** are the files that implement it (paths from the repository root).
- **Tests** name what verifies it: `e2e/<flow>.yaml` is a Maestro flow that CI runs on an Android
  emulator against the mock OpenAlgo server (`e2e/README.md`); a `*.test.ts(x)` path is a Jest
  test (`npm test`, or `npm run test:compat` for `test/compat/`, which runs the app's services
  against the mock server); a `scripts/*.test.mjs` path is a Node test of a build or release
  script (`npm run test:scripts`); **manual** means nothing automated covers it.
- Quoted text in double quotes is the app's own copy, word for word, from the source named.
- Units: dp is Android's density-independent pixel; "font scale 1.3" is the system font size
  setting.

## Contents

1. Summary and positioning
2. Problem, goals and non-goals
3. Users and personas
4. Platform, server contract and compatibility
5. Functional requirements
6. Non-functional requirements
7. Distribution and release
8. Known limits, out of scope and future work
9. Glossary and version history
10. Spec differences and open questions
11. Traceability summary

---

## 1. Summary and positioning

OpenAlgo is a full, self-hosted trading ecosystem: a trader runs their own OpenAlgo server, which
connects to the trader's own broker account and serves a web interface, a REST API under
`/api/v1` and a WebSocket market data feed. **OpenAlgo Mobile is the phone app for that server.**
It talks only to the trader's own server; it is not a broker, holds no broker credentials, and
never asks for, holds or sends the OpenAlgo API key.

On the phone the trader gets:

- **Watchlists** kept on the phone, with live prices, groups, sorting and an index strip.
- **Search** over the server's symbol master, with category tabs.
- An **instrument sheet** for any symbol: BUY and SELL, chart, option chain, GTT, inline market
  depth and quote details.
- A **full-screen chart** (the `openalgo-charts` widget) with standard indicators, drawings,
  custom intervals, bar replay, order and position lines and **chart sync** with OpenAlgo web.
- A native **option chain** with Greeks, and **market depth** with 5 or 20 levels where the broker
  serves them.
- An **order ticket with a review step** before every order, **GTT** (single and OCO) where the
  broker supports it, the **order book**, **trades**, **positions**, **holdings** and **funds**.
- **18 tools** in a Tools tab: Option Chain and Arbitrage as native screens, and 16 of OpenAlgo
  web's own tool pages hosted in a WebView, whose figures the phone computes from `/api/v1` data.
- **Account** pages: server settings, the device's sign-in, theme, app lock, hiding content in
  screenshots and recent apps (an Android switch, off by default), one-tap chart trading (off by
  default), lost phone, sign out, diagnostics, the update check,
  backup and restore, help and the privacy policy.

It signs in with **OpenAlgo device sign-in only**: the phone shows a short code, the trader
approves it on their OpenAlgo web, and the phone receives its own revocable device tokens. It
shows the server's **LIVE or ANALYZE** mode on every screen that can place an order and never
switches it.

Sources: `README.md`, `CLAUDE.md`, `src/features/onboarding/copy.ts` (`DISCLOSURE_LINES`),
`docs/releases/v0.6.0.md`.

---

## 2. Problem, goals and non-goals

### 2.1 Problem

OpenAlgo users trade from their own server, reached over a home network or the internet. Before
this app the phone options were the OpenAlgo web pages in a mobile browser, or an earlier Flutter
app (kept on the `backup/flutter-main-2026-11-23` branch) that stored the API key in plain text,
polled every price over HTTP, had no chart and no CI
(`docs/superpowers/specs/2026-11-23-openalgo-mobile-phase1-design.md`, section 1). Traders need
a phone client that:

- works with the OpenAlgo servers they already run, without changing them beyond turning device
  sign-in on;
- never exposes a long-lived credential on the phone;
- makes it hard to send an order by mistake, in the wrong mode, or twice;
- shows live prices, charts and option analytics as the web does, computed the same way.

### 2.2 Goals (as met by 0.6.0)

| # | Goal | Where it is met |
|---|---|---|
| G1 | Work with an unmodified OpenAlgo server through `/api/v1` and its WebSocket feed | Sections 4.2 to 4.8 |
| G2 | Sign in without the API key: device sign-in, revocable per device from the web | `MOB-ON-05` to `MOB-ON-09`, section 4.3 |
| G3 | Guard the device tokens: secure storage only, behind an app lock, never in web content, logs, crash data or backups | `MOB-NFR-SEC-01` to `MOB-NFR-SEC-04` |
| G4 | Order safety: a review before an order, the server's mode re-read before each write, one send per tap, no automatic retry | `MOB-SAFE-01` to `MOB-SAFE-13` |
| G5 | Parity with the web for charting, option tools and order types, with the same calculations | `MOB-CH`, `MOB-TL`, `MOB-OT` |
| G6 | Fall back to polling where the live feed cannot be reached, at rates that respect the server's shared limits | `MOB-CN-02`, `MOB-CN-03`, `MOB-NFR-PERF-04` |
| G7 | Readable and usable on small phones and large font sizes | `MOB-NFR-A11Y-01` to `MOB-NFR-A11Y-06` |
| G8 | Built, checked and released automatically by CI | Section 7 |

### 2.3 Non-goals for 0.6.0

These are deliberate, and the app says so where a trader would look for them (section 8):

- **Any change to the OpenAlgo server** beyond what the server already offers (device sign-in,
  chart sync). The app never writes chart setup or anything else back to the web.
- **Switching LIVE and ANALYZE** from the phone: a signed-in device reads and shows the mode; the
  switch is on the OpenAlgo web (`src/features/account/signIn.ts`, `SIGN_IN_COPY.analyzerDevice`).
- **Action Center approvals**: no `/api/v1` route lists or approves Semi-Auto orders, so the app
  links to the web Action Center.
- **Watchlist sync** with the web, and **strategies saved on the web** in Strategy Portfolio.
- **Custom JavaScript chart indicators** (listed as "not supported on this phone yet").
- **Push notifications**, over-the-air JavaScript updates, offline trading, landscape layout.
- **OI Profile and Straddle PnL** tool pages (their first loads were too slow on a phone).
- **An iPhone distribution**: CI builds iOS, but no iPhone build is distributed.
- **Global (non-Indian) markets**: the server refuses non-Indian exchanges today (section 6.5).

### 2.4 Anti-goals

From the phase 1 design (section 2), still held: the app must not need a server change other than
the ones the server offers; a credential must not reach web content, a log, a crash report, a
backup or a URL; an order must not be sent twice by an automatic retry; the app's traffic must not
get the trader's IP banned or starve their running strategies of the server's rate limit; a web
page inside the app must not make arbitrary network calls or call native code beyond a fixed,
typed set of functions; and docs must not claim more than is true.

---

## 3. Users and personas

| Persona | Who | What they need from the app | Key requirements |
|---|---|---|---|
| **Home-PC trader** | Runs OpenAlgo on a PC at home (native or Docker) and uses the phone on the same Wi-Fi | Clear setup help (the two `.env` lines), http on the home network with an honest "Not encrypted" warning, a live feed on port 8765 | `MOB-ON-02` to `MOB-ON-04`, `MOB-ON-14`, section 4.7 |
| **VPS trader** | Runs OpenAlgo on a server with a domain, nginx and TLS | https, `wss://<domain>/ws`, the proxy letting `/.well-known/openalgo-device` and `/oauth/device/` through | `MOB-ON-05`, `MOB-ON-10` (the "missing" variant) |
| **Tunnel user** | Reaches a home server through a tunnel that carries only the web port | A working app in polling mode, with prices every few seconds | `MOB-CN-02`, `MOB-CN-03` |
| **Options trader** | Trades index and stock options and futures | Option chain with Greeks, the 16 analytics pages, Strategy Builder baskets, Arbitrage spreads, lots and freeze-quantity splits | `MOB-OC`, `MOB-TL`, `MOB-AR`, `MOB-OT-04` |
| **Chart trader** | Trades from the chart | A full-screen chart that opens on the latest candles, the web's chart setup, order lines, a price menu, and optional one-tap trading | `MOB-CH`, `MOB-CS`, `MOB-SAFE-09` |
| **Portfolio investor** | Holds delivery positions and checks them on the go | Holdings with day P&L, funds, Portfolio and SIP backtesters, Portfolio Analyzer, Sector Rotation | `MOB-PF`, `MOB-TL-01`, `MOB-TL-04` |
| **Watcher** | Signs the phone in without Trading, to watch only | A phone that shows everything and disables every order control with the reason | `MOB-SAFE-10` |
| **Server admin** | Owns the OpenAlgo server, may be the same person | Device sign-in off until they turn it on, Connected devices to sign a phone out, OpenAlgo Desktop recognised | `MOB-ON-10`, `MOB-ON-11`, `MOB-AC-10` |
| **New ANALYZE user** | Learning in OpenAlgo's sandbox (Analyze) mode | Every review showing ANALYZE, a sandbox mark on results, no live risk notice | `MOB-SAFE-01`, `MOB-SAFE-03`, `MOB-SAFE-04` |

---

## 4. Platform, server contract and compatibility

### 4.1 Platform and stack

| Item | 0.6.0 |
|---|---|
| Distributed platform | Android phones: the GitHub APK and the Google Play build (section 7) |
| Orientation | Portrait only (`app.config.ts`, `orientation: 'portrait'`) |
| Framework | React Native 0.88.1, React 19.3, Expo SDK 58 (`expo` ~58.1.1), Expo Router, Hermes, the React Compiler |
| Chart | `openalgo-charts` 2.7.5 in an Expo DOM component (a WebView) |
| Tool pages | OpenAlgo web's frontend source at the commit in `openalgo.ref`, in DOM components; Plotly 3.3.1 for their charts |
| Data and state | TanStack Query 5, zustand 5, `expo-sqlite` for the symbol master |
| Secrets | `expo-secure-store` (Android Keystore) |
| App lock | `expo-local-authentication` (biometrics with the device passcode) |
| Screen capture | `expo-screen-capture` |
| iOS | CI builds a simulator app and an unsigned IPA; no iPhone build is distributed |

Sources: `package.json`, `app.config.ts`, `README.md`.

### 4.2 Supported servers

**Discovery is the gate, not the version** (owner decision of 29 November 2026,
`src/features/onboarding/flow.ts` `serverStep`). The app accepts any OpenAlgo whose device sign-in
discovery (`GET /.well-known/openalgo-device`) says device sign-in is on, whatever version it
names. OpenAlgo **2.0.3.7** is the first release with device sign-in, so it is the version the
app names when it asks for an update (`MIN_SERVER_VERSION`, `src/core/config/constants.ts`).
**2.0.3.8 is recommended**: the release notes say it closes a sign-in gap over HTTPS and shows
device sign-in events on OpenAlgo web's Diagnostics.

What each server answer leads to (`serverStep` and `serverRoute` in
`src/features/onboarding/flow.ts`, `deviceOffVariant` in `src/features/onboarding/copy.ts`):

| What the server answers | Where the app goes |
|---|---|
| The address fails the URL rules (section 4.7) | Stays on the server step with the reason; nothing is sent |
| No reply, or not OpenAlgo, or an IP ban at the probe | Stays on the server step with the reason |
| Discovery says device sign-in is on | The device code screen (`/device`) |
| Discovery says off (`turned_off`, `server_not_ready`, other) | `/device-off`, "Device sign-in is turned off on this server" or its kin |
| Discovery is unusable: a newer `device_auth_version`, no Market data or Account scope, or URLs at another origin | `/device-off`, naming which |
| No discovery, and the server is OpenAlgo Desktop | `/desktop-not-yet` (section 4.6) |
| No discovery, and OpenAlgo web names 2.0.3.7 or later | `/device-off`, "This server did not answer the device sign-in check" (a proxy dropping the path) |
| No discovery, and OpenAlgo web names an older version, or none | `/update`, "Update OpenAlgo to 2.0.3.7 or later", with the native and Docker update steps |
| Discovery gave no usable answer (no reply, a 5xx, a 429) | Stays on the server step: "Couldn't check whether this server offers device sign-in. Try again." |

**Server prerequisites** (release notes, Setup): device sign-in turned on in OpenAlgo web under
**Admin → Device sign-in** (off on every install, no restart needed); an API key on the OpenAlgo
account (signed-in devices use it on the server and never see it); a server the phone can reach.

### 4.3 Device sign-in (the only way in)

The app implements the OAuth 2.0 device authorization grant (RFC 8628) against the server's own
endpoints. Contract: `src/core/auth/contract.ts`; discovery: `src/core/auth/discovery.ts`; wire:
`src/core/auth/wire.ts`; session: `src/core/auth/session.ts`; storage:
`src/core/auth/tokenStore.ts`.

**Discovery** is one keyless GET at the address the trader entered. A document counts only when
`device_sign_in` is a boolean, `device_auth_version` is 1, `api_bearer` is true, any
`clients_supported` list includes `openalgo-mobile`, and each URL is the profile's own origin plus
exactly its fixed path:

| Endpoint | Path |
|---|---|
| Device authorization | `/oauth/device/code` |
| Token | `/oauth/device/token` |
| Revocation | `/oauth/device/revoke` |
| Verification (the approval page) | `/device` |
| Chart sync (optional block) | `/chart-sync/api/state`, `/chart-sync/api/modules/`, `/chart-sync/api/instrument` |

A scheme downgrade, user info, a query or another host makes the document `address_mismatch`. The
app never rebuilds these URLs, so a token or a code can reach no other route
(`isOriginPath`, `src/core/auth/discovery.ts`).

**Scopes.** The app asks for every scope in this list that discovery's `scopes_supported` offers
(`DEVICE_SCOPES`, passed whole to the code request in
`src/features/onboarding/components/DeviceCodePanel.tsx`). The approval page on the web lets the
trader tick each one; Trading stays off unless ticked.

| Scope | Approval page label | Needed | Without it |
|---|---|---|---|
| `read:market` | Market data | Required | The sign-in is revoked and never saved |
| `read:account` | Account | Required | The sign-in is revoked and never saved |
| `write:orders` | Trading | Optional | The phone is **view only**: every order control is disabled with the reason (`MOB-SAFE-10`) |
| `read:charts` | Charts | Optional | No chart sync; the phone keeps its own chart setup (`MOB-CS-01`) |

**The code.** `XXXX-XXXX` from the letters `BCDFGHJKLMNPQRSTVWXZ`, shown on one line in a
monospaced face, with a QR code of the approval page, an "Open approval page" button, the
approval page's address to type, and a countdown ("Code expires in 9:12").

**Polling for approval** (`src/features/onboarding/devicePoll.ts`): one poll in flight, at the
server's interval (at least 1 s); `slow_down` adds 5 s and a 429 doubles it, each capped at 60 s;
the code's lifetime ends the loop as expired; a ban stops it; Cancel stops it at once.

**After approval**: the app refuses (and revokes) an approval without Market data or Account; it
checks the broker with the new token; it tests the live feed with the access token; then it saves
the profile, and the tokens last (`saveOnboarding`, `src/features/onboarding/flow.ts`).

**Device name**: the phone's model, in ASCII letters, digits, space and `-_.()'`, at most 40
characters, else "OpenAlgo Mobile" (`src/core/auth/deviceName.ts`).

**Tokens** live only in the secure store (Android Keystore through `expo-secure-store`), in memory
only while the app is unlocked, and are renewed by the app: a refresh at 80 percent of the access
token's lifetime, one refresh at a time however many requests wait, the new pair stored before it
is used (`src/core/auth/session.ts`). An order needs at least 60 s left on its token; the live
feed gets at least 5 minutes.

**Ending a sign-in**: Account → "Sign out of this device" revokes at the server, then signs out
here; the web's Connected devices page signs any device out at once, live feed included; changing
the OpenAlgo password signs out every device. The signed-out screen gives the reasons the server
can have: signed out on the web, the password changed, unused for 30 days, or the Trading approval
reaching its 90 days (`signedOutReason`, `src/features/onboarding/copy.ts`; the lifetimes are the
server's).

### 4.4 The API the app uses

Every request carries `Authorization: Bearer` with the device's access token and none carries an
API key (`test/compat/deviceSignIn.test.ts`, "every endpoint the app calls goes over Bearer and
carries no apikey"). Before a request goes, the app checks the granted scopes and refuses unsent
what the device was not given (`refusalFor`, `src/core/auth/scopes.ts`).

| Scope | `/api/v1` endpoints |
|---|---|
| `read:account` | `funds`, `orderbook`, `tradebook`, `positionbook`, `holdings`, `orderstatus`, `margin`, `analyzer`, `gttorderbook`, `portfolio/holdings` |
| `write:orders` | `placeorder`, `placesmartorder`, `modifyorder`, `cancelorder`, `cancelallorder`, `closeposition`, `basketorder`, `splitorder`, `optionsorder`, `optionsmultiorder`, `placegttorder`, `modifygttorder`, `cancelgttorder` |
| `read:market` | `search`, `symbol`, `expiry`, `quotes`, `multiquotes`, `depth`, `history`, `intervals`, `market/timings`, `market/holidays`, `optionchain`, `multioptiongreeks`, `portfolio/backtest`, `portfolio/tearsheet`, `sip/backtest`, `sectorrotation`, `instruments`, `portfolio/benchmarks` |
| None (keyless) | `sip/frequencies`, `sectorrotation/options` |
| Any granted scope | `ping` |

The server is also probed keylessly at onboarding and on re-probe (`/auth/app-info`, the
`swagger.json` endpoint list and small probes) to learn its version, product and endpoints
(`src/core/capabilities/probe.ts`). The live feed is the server's WebSocket, authenticated with
the access token (section 4.8). Chart sync reads its three routes with the device token
(`MOB-CS`).

### 4.5 LIVE and ANALYZE

OpenAlgo has a server-wide mode: **LIVE**, where orders go to the broker, and **ANALYZE**
(OpenAlgo's sandbox), where they are simulated.

- The app reads `/api/v1/analyzer` on every foreground (stale after 5 s) and shows the mode on the
  **mode plate**: the header badge on every tab (`mode-badge`), the chart's overlay chip, the
  option chain header, each tool header, Arbitrage's header and every order review. LIVE is drawn
  in the danger tone (red), ANALYZE in the accent colour; before the first reading the badge shows
  a neutral placeholder (`src/ui/StatusBadges.tsx`, `src/features/account/api.ts`).
- A signed-in device **never switches the mode**. Account says "On a signed-in device, switch
  LIVE and ANALYZE on the OpenAlgo web." (`analyzer-device`).
- Every order write reads the mode again and sends only if it matches the mode the trader
  reviewed (`MOB-SAFE-02`). A reply that shows the server was LIVE after an ANALYZE review raises
  a danger notice (`MOB-SAFE-03`).
- **Semi-Auto**: when the account uses Semi-Auto orders, a placed order is queued for approval in
  the web Action Center. The app says "Queued for approval in the web Action Center", shows the
  standing banner "Orders need approval in the web Action Center" and offers "Open Action Center"
  in the browser (`src/market/components/SessionBanners.tsx`, `MOB-SAFE-12`).

### 4.6 OpenAlgo Desktop

OpenAlgo Desktop (the Rust/Tauri engine) mirrors web's `/api/v1` and WebSocket and answers
`/auth/app-info` the same way, but numbers its releases 1.0.x. The app tells it apart
(`src/core/config/product.ts`): discovery's `product` field when it names one, else app-info's,
else a three-part version with major 1 (for example 1.0.11) is Desktop; any other product string
is web.

- **Desktop 1.0.x has no device sign-in yet**, so it cannot be signed in to. With no discovery the
  app opens `/desktop-not-yet`: "OpenAlgo Desktop does not offer device sign-in yet", the Desktop
  version, that sign-in comes in an OpenAlgo Desktop update, "Until then, open {address} in this
  phone's browser for the full OpenAlgo screens.", with **Open in browser**, **Check again**,
  **Change address** and **Setup help**. It never shows web's update screen or 2.0.3.7.
- A Desktop whose discovery says off goes to `/device-off` with Desktop's own fixes, and its admin
  button opens Desktop's `/admin` page ("Open OpenAlgo Desktop admin").
- **Desktop feature table**: every version-gated feature has its own Desktop floor, all 1.0.0 in
  0.6.0, to be checked when Desktop ships device sign-in: `DESKTOP_VERSION_GATES`
  (`src/core/capabilities/gates.ts`), `DESKTOP_GTT_GATES` (`src/market/gtt/support.ts`) and the
  exchange floors (`src/market/instruments/exchanges.ts`). A Desktop version is always named as
  Desktop's ("Needs OpenAlgo Desktop 1.0.0"), never as a bare web version.
- **The backtesters on Desktop**: the 0.6.0 release notes say Desktop does not have the Portfolio
  and SIP Backtesters. The app does not assume it: Portfolio Backtester, SIP Backtester and
  Portfolio Analyzer open only where the server is seen to serve both `portfolio/backtest` and
  `sip/backtest` (its `swagger.json` list, else keyless probes), and only when nothing shows
  either way does the Desktop floor of 1.0.0 apply (section 4.9). A Desktop that is seen to lack
  either endpoint would show the three tiles as "Needs OpenAlgo Desktop 1.0.0", the tap saying
  what is missing; one that serves no `swagger.json` and whose probes settle nothing would open
  them (`src/features/tools/tools.test.tsx`, "the Tools tab on OpenAlgo Desktop"). No Desktop can
  sign in at 0.6.0, so neither case can show yet.

### 4.7 Addresses, http and https

The server address rules are in `src/core/config/urlRules.ts`; the copy in
`src/features/onboarding/copy.ts`.

| Host class | Hosts | Scheme allowed | When the scheme is left out |
|---|---|---|---|
| Home | `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16`, `100.64.0.0/10`, names ending `.local` | http or https | http, port 5000 |
| Dev | `localhost`, `127.0.0.0/8` | Refused in a release build: "localhost is this phone, not your PC. Use your PC's network address, ..." | |
| Public | Everything else | https only: "This address needs https. http is allowed only on your home network." | https |

- The address is trimmed and lowercased; a path, query or fragment is dropped and the app says so
  ("Using {url}"); a default port (443 for https, 80 for http) is dropped; user info is refused.
- **http needs a one-time warning**: "Not encrypted: anyone on the same Wi-Fi can capture what the
  app sends, your sign-in included. Use this only on a network you trust." with "I understand",
  before anything is sent. The header then carries a "Not encrypted" badge.
- **The live feed address** is discovery's `websocket.url` when it passes the same rules
  (ws or wss), else derived: an https origin gives `wss://<host>/ws`, an http origin
  `ws://<host>:8765` (`deriveWsUrl`). `ws://` to a public host is refused. A feed on a different
  host than the REST address needs a confirm before the token goes there ("The live feed is on
  {host}, not {host}. Your sign-in will be sent there. Continue?").
- **Tunnels** (ngrok, cloudflared quick tunnels, Dev Tunnels) carry only the web port, so the app
  runs in polling mode. A named cloudflared tunnel can carry the feed with an ingress rule for
  `^/ws` that the Setup help shows.
- Android allows cleartext in the manifest (`usesCleartextTraffic`), and the rule above is
  enforced in app code (`test/app.config.test.ts`, "Android: no backup, cleartext allowed (the URL
  rule is enforced in app code)").

### 4.8 Live feed and polling fallback

**The live feed** (`src/core/realtime/wsClient.ts`): the socket authenticates with the access
token (never logged), resends every subscription after `auth_ok`, then subscribes to order
updates; a ping goes every 25 s and no frame within 10 s of it reconnects; no `auth_ok` within
15 s counts as a failure. Order updates are deduplicated. A closed socket reconnects after 1, 2,
4, 8 and 16 s, then every 30 s; a server restart's close 1012 reconnects at once.

**Hand-off to polling**: after 10 consecutive failures the feed state becomes polling and REST
fills prices. A feed that was live in this session never hands off (it waits out the outage); a
socket that fails while the phone is offline is not counted; while REST gets no reply either, the
reconnects do not hand off. In polling mode the app retries the live feed on its own every 10
minutes in the foreground. A profile saved in polling mode at onboarding counts its failed test as
a retry.

**Polling rates** (`POLL_RATES`, `src/core/realtime/polling.ts`; "home" is a home or dev host,
"tunnel" any other):

| What | Home | Tunnel |
|---|---|---|
| Quotes, depth, the chart's last price | 2 s | 5 s |
| Option chain | 5 s | 10 s |
| Arbitrage's visible rows | 5 s | 5 s |
| Positions | 5 s | 5 s |
| Funds | 60 s | 60 s |
| Order book, an order working / idle | 5 s / 30 s | 5 s / 30 s |

Quotes and depth slow down five times while every polled symbol's market is closed. Polls merge
across screens into one deduplicated `multiquotes` call per tick, in batches of 100, and skip what
the live feed carries. No screen polls while hidden. The app holds at most 500 symbols on the live
feed (`src/core/realtime/subscriptions.ts`), and a tool page at most 120
(`MAX_TOOL_SYMBOLS`, `src/dom/gateway/wsEmulation.ts`).

### 4.9 Capability gates

Version numbers trail main-branch builds, so **what the server is seen to do beats its version**
(`src/core/capabilities/gates.ts`): a field the server refused, a `swagger.json` endpoint list or
a probe result decides first; the version table applies only when nothing was seen.

| Feature | First OpenAlgo web version |
|---|---|
| Live feed auth deadline | 2.0.0.5 |
| Order update stream | 2.0.1.6 |
| Portfolio Backtester, SIP Backtester, Portfolio Analyzer | 2.0.1.8 |
| Option chain Greeks from the server | 2.0.2.0 |
| JSON 404 for a missing route | 2.0.2.1 |
| Sector Rotation | 2.0.3.0 |
| Absent tick fields left out | 2.0.3.3 |
| Feed close 1012 on restart | 2.0.3.5 |
| GTT endpoints / GTT in the sandbox / GTT book with status | 2.0.0.8 / 2.0.1.9 / 2.0.2.4 (`src/market/gtt/support.ts`) |
| CRYPTO exchange / NCO, MCX_INDEX and GLOBAL_INDEX | 2.0.0.1 / 2.0.1.0 (`src/market/instruments/exchanges.ts`) |

Each off gate names the version that adds the feature ("Needs OpenAlgo 2.0.1.8") unless the
server is already known to be at least that version, in which case it says what is missing
instead. Diagnostics lists the whole report (`MOB-AC-09`).

Tests for section 4: `src/features/onboarding/flow.test.ts`, `src/core/auth/discovery.test.ts`,
`src/core/auth/scopes.test.ts`, `src/core/config/urlRules.test.ts`,
`src/core/config/product.test.ts`, `src/core/capabilities/gates.test.ts`,
`src/core/realtime/wsClient.test.ts`, `src/core/realtime/polling.test.ts`,
`test/compat/deviceSignIn.test.ts`, `test/compat/onboarding.test.ts`,
`test/compat/capabilities.test.ts`, `e2e/onboarding-live.yaml`, `e2e/onboarding-polling.yaml`,
`e2e/device-off.yaml`, `e2e/desktop-not-yet.yaml`.

---

## 5. Functional requirements

Each area lists its requirements in the order a trader meets them. The BDD feature file for the
area is named after each area heading.

### 5.1 Onboarding and sign-in (`MOB-ON`)

Feature file: `docs/bdd/onboarding.feature`. Routes: `src/app/(onboarding)/` (`index`, `server`,
`device`, `feed`, `device-off`, `desktop-not-yet`, `update`, `signed-out`, `help`).

#### MOB-ON-01 Before you start

**Statement.** On a first launch, before the server step, the app shows "Before you start" with
three lines, word for word: "OpenAlgo Mobile works with your own OpenAlgo server. You need one
running to use the app."; "Orders go from your OpenAlgo server to your own broker account. The app
is not a broker."; "Nothing in the app is investment advice. Trading in securities and derivatives
can lose you money." The trader taps "I understand".

**Acceptance.**
- Shown exactly while the acknowledgement is not stored; once acknowledged it is not shown again
  and the app opens at the server step.
- A saved profile does not skip it.
- The same three lines stay reachable in Help & about (`help-disclosure`).

**Sources.** `src/features/onboarding/screens/DisclosureScreen.tsx`,
`src/features/onboarding/copy.ts` (`DISCLOSURE_TITLE`, `DISCLOSURE_LINES`, `DISCLOSURE_ACK`),
`src/core/config/prefs.ts` (`disclosureAck`).

**Tests.** `e2e/onboarding-live.yaml`; `src/features/onboarding/screens/screens.test.tsx`
("disclosure (before the server step)"); `src/core/config/prefs.test.ts`;
`src/features/onboarding/screens/DisclosureScreen.test.tsx`.

#### MOB-ON-02 Server address

**Statement.** The server step takes the address the trader opens OpenAlgo with in a browser,
normalises it and refuses an address the rules in section 4.7 do not allow, saying why and sending
nothing.

**Acceptance.**
- Lowercased and trimmed; a lone trailing slash is dropped silently; a path, query or fragment is
  dropped and the app shows "Using {url}".
- Without a scheme, a home or `.local` host gets `http://` and port 5000, any other host `https://`.
- Refusals, word for word: an empty field "Enter your OpenAlgo server's address."; user info
  "Leave the user name and password out of the address."; a public http address "This address
  needs https. http is allowed only on your home network."; `localhost` in a release build
  "localhost is this phone, not your PC. ...".
- A refused address sends no request.

**Sources.** `src/core/config/urlRules.ts`, `src/features/onboarding/screens/ServerScreen.tsx`,
`src/features/onboarding/components/UrlField.tsx`, `src/features/onboarding/copy.ts`
(`URL_ERRORS`), `src/features/onboarding/useServerSubmit.ts`.

**Tests.** `src/core/config/urlRules.test.ts`; `src/features/onboarding/flow.test.ts` ("a URL the
rule refuses sends nothing"); `src/features/onboarding/screens/screens.test.tsx` ("a refused URL
says why and sends nothing", "a stripped URL shows ...").

#### MOB-ON-03 The http warning

**Statement.** An http address on the home network needs the one-time "Not encrypted" warning
acknowledged before anything is sent; https needs none.

**Acceptance.**
- The warning text is `COPY.httpWarning` with "I understand" (`http-ack`).
- The acknowledgement is stored with the profile: a saved profile that acknowledged it is
  prefilled and not asked again.
- An https address goes on with no warning.

**Sources.** `src/features/onboarding/screens/ServerScreen.tsx`,
`src/features/onboarding/copy.ts` (`COPY.httpWarning`), `src/core/config/profile.ts`
(`httpWarningAcked`).

**Tests.** `e2e/onboarding-live.yaml` (taps `http-ack`); `e2e/device-off.yaml`;
`src/features/onboarding/screens/screens.test.tsx` ("LAN http needs the ack before anything is
sent ...", "https needs no ack", "the ack is one-time ...").

#### MOB-ON-04 A server that cannot be reached

**Statement.** When the probe fails the server step says why, and on a home address it shows the
`.env` fix.

**Acceptance.**
- No reply: "Can't reach this server. Check the address and that OpenAlgo is running."
- On a home host it adds: "If OpenAlgo runs on this PC with a stock .env, it listens only on
  127.0.0.1. In .env set FLASK_HOST_IP='0.0.0.0' and WEBSOCKET_HOST='0.0.0.0', then restart
  OpenAlgo." (and, on iOS, the Local Network line). A public host shows no `.env` lines.
- Something other than OpenAlgo answering: "This doesn't look like an OpenAlgo server".
- An IP ban shows the ban copy and goes nowhere.

**Sources.** `src/features/onboarding/copy.ts` (`serverErrorLines`, `COPY`),
`src/core/capabilities/probe.ts`.

**Tests.** `src/features/onboarding/screens/screens.test.tsx` ("a failure on a home host shows the
.env lines ...", "a failure on a public host shows no .env lines", "something else answering is
not_openalgo"); `src/features/onboarding/flow.test.ts`.

#### MOB-ON-05 Discovery decides where onboarding goes

**Statement.** After a probe that passed, the app reads the server's device sign-in discovery
(one keyless GET) and goes where section 4.2's table says. Discovery, not the version, decides.

**Acceptance.**
- On: the device code screen.
- Off or unusable: `/device-off` with the variant (`MOB-ON-10`).
- Absent: Desktop to `/desktop-not-yet`; web at 2.0.3.7 or later to `/device-off` (missing); web
  below 2.0.3.7 or naming no version to `/update`.
- No usable answer: the server step stays, with "Couldn't check whether this server offers device
  sign-in. Try again."; Continue asks again.
- A 2.0.3.6 server with device sign-in on is signed in to; a 2.0.3.5 server without discovery goes
  to `/update` naming its version.
- Discovery's URLs must be the entered origin plus their exact paths (section 4.3), else the
  "links point to another address" variant.

**Sources.** `src/features/onboarding/flow.ts` (`serverStep`, `serverRoute`),
`src/core/auth/discovery.ts` (`parseDiscovery`, `isOriginPath`), `src/core/auth/contract.ts`.

**Tests.** `src/features/onboarding/flow.test.ts` ("serverStep (device-only design 3)");
`src/core/auth/discovery.test.ts`; `src/features/onboarding/screens/screens.test.tsx` ("owner
2026-11-29: discovery is the gate, not the version"); `test/compat/onboarding.test.ts`;
`e2e/onboarding-live.yaml`, `e2e/device-off.yaml`, `e2e/desktop-not-yet.yaml`.

#### MOB-ON-06 Sign in with this device

**Statement.** The device screen asks the server for one code and shows it with everything the
trader needs to approve it on the web.

**Acceptance.**
- The intro: "Approve this phone on your OpenAlgo web. It never holds your API key, and you can
  sign it out there at any time."
- The scopes line names what is asked for, in order, and "Trading stays off unless you tick it on
  the approval page."; a server that offers devices no Trading says "This server lets devices
  watch only (Market data and Account): this phone will not trade."
- The code (`device-code`) matches `[BCDFGHJKLMNPQRSTVWXZ]{4}-[BCDFGHJKLMNPQRSTVWXZ]{4}` on one
  line in a monospaced face, its font scale capped at 1.3, with "Check that the OpenAlgo page
  shows the same code."
- "Open approval page" (`device-open`) opens the approval page; a QR code (`device-qr`) encodes
  it; `device-link` gives the address to type; all three are in view without scrolling, also at
  360 dp, dark, font scale 1.3.
- A status line ("Waiting for approval…") and a countdown ("Code expires in {m:ss}") that ticks each
  second; Cancel stops polling at once and returns to the server step.

**Sources.** `src/features/onboarding/screens/DeviceScreen.tsx`,
`src/features/onboarding/components/DeviceCodePanel.tsx`, `src/ui/QrCode.tsx`,
`src/features/onboarding/copy.ts` (`DEVICE_COPY`, `deviceScopesLine`, `expiresInText`).

**Tests.** `e2e/onboarding-live.yaml` (code pattern, QR and Open in view, screenshot
`device-code`); `src/features/onboarding/screens/screens.test.tsx` ("device sign-in");
`src/features/onboarding/components/DeviceCodePanel.look.test.tsx`; `src/ui/QrCode.test.tsx`;
`src/ui/qr/encode.test.ts`.

#### MOB-ON-07 Waiting for approval, and when it fails

**Statement.** While the code waits, the app polls the token endpoint as RFC 8628 says and handles
every answer without looping or re-sending.

**Acceptance.**
- One poll in flight; the server's interval, at least 1 s; `slow_down` adds 5 s and a 429 doubles
  it, each capped at 60 s; a poll back in the foreground that is due goes at once.
- No answer: "Can't reach the server. Still trying…" and polling goes on.
- Denied: "Sign-in was denied on the OpenAlgo web." with "Start again". Expired: "The code expired
  before it was approved." with "Get a new code".
- Another OAuth error: "Sign-in failed: {reason}." A ban stops the loop with the ban copy and no
  retry.
- Asking for the code: a 429 says "Too many sign-in requests are waiting. Try again in a few
  minutes." with Try again disabled for the Retry-After; plain HTTP from the internet shows the
  server's own sentence; a code endpoint that has gone since discovery runs the server step again
  ("Checking the server again…"), and if discovery still says on, says "This server no longer
  offers device sign-in." without a loop.

**Sources.** `src/features/onboarding/devicePoll.ts`, `src/core/auth/wire.ts`,
`src/features/onboarding/copy.ts` (`startErrorText`, `pollFailedText`).

**Tests.** `src/features/onboarding/devicePoll.test.ts`;
`src/features/onboarding/screens/screens.test.tsx` ("asking for the code", "denied: ...",
"expired: ...", "a ban while polling stops ..."); `src/core/auth/wire.test.ts`.

#### MOB-ON-08 Checking the approval

**Statement.** Once approved, the app checks what was granted and that the sign-in works before it
keeps anything.

**Acceptance.**
- An approval without Market data or Account is revoked at once and never saved: "This phone needs
  Market data and Account to work, and the approval left out {labels}."
- "Approved. Checking the sign-in…": the broker check runs with the new token. A failed check says
  why with Try again and Cancel (Cancel revokes the approval). A logged-out broker says "Your
  sign-in works; log in to your broker on the OpenAlgo web to see live data." and Continue goes on.
- Without Trading the sign-in is accepted and the feed step says "View only: Trading was not
  ticked. To trade here, sign out of this device and sign in again with Trading ticked."
- Leaving while the check runs, or going back to another server, revokes the unsaved sign-in; a
  sign-in another origin issued is refused before anything is written.
- No step of onboarding touches a Remote MCP route.

**Sources.** `src/features/onboarding/components/DeviceCodePanel.tsx`,
`src/features/onboarding/context.tsx`, `src/features/onboarding/flow.ts` (`saveOnboarding`),
`src/core/auth/kit.ts`.

**Tests.** `src/features/onboarding/screens/screens.test.tsx` ("an approval without Account is
revoked at once and never saved", "without Trading: accepted ...", "leaving while the sign-in is
checked revokes it ...", "a whole device onboarding never touches a Remote MCP route");
`test/compat/deviceSignIn.test.ts` ("onboarding end to end ..."); `e2e/onboarding-live.yaml` (no
"View only" badge after a full approval).

#### MOB-ON-09 The live feed test and saving the profile

**Statement.** The feed step tests the live feed with the new access token, then saves the profile
in live or polling mode.

**Acceptance.**
- The feed address is discovery's, else derived (section 4.7); a feed host other than the REST
  host asks first, and Cancel sends nothing; `ws://` to a public host is refused.
- When discovery says the feed listens only on the server's own computer, the hint "The server's
  live feed only listens on that computer. Set WEBSOCKET_HOST to 0.0.0.0 in .env and restart
  OpenAlgo." shows before the test.
- Test runs up to three handshakes. Live: "Live feed works." Failed: "Live feed unavailable: prices
  refresh every few seconds", Setup help is offered, and the profile saves in polling mode (the
  header then shows the "Polling" badge).
- A broker error from the feed (the broker logged out) saves in live mode.
- Editing the feed address after a test asks for a new test.
- Save stores the profile and its capabilities first and the tokens last, then the watchlist opens
  and shows a price within 10 s on the live feed.

**Sources.** `src/features/onboarding/screens/FeedScreen.tsx`,
`src/features/onboarding/flow.ts` (`deviceFeedStep`, `saveOnboarding`),
`src/core/realtime/handshake.ts`.

**Tests.** `e2e/onboarding-live.yaml` (`feed-test`, `feed-live`, `onboarding-save`, a price within
10 s, no `badge-polling`); `e2e/onboarding-polling.yaml` (the test fails, saves in polling mode,
`badge-polling`, the price updates); `src/features/onboarding/screens/screens.test.tsx` ("feed
(design 7.1 step 4 ...)"); `src/core/realtime/handshake.test.ts`;
`src/features/onboarding/screens/FeedScreen.test.tsx`.

#### MOB-ON-10 Device sign-in turned off

**Statement.** A server whose discovery answered but cannot sign this phone in opens `/device-off`
(header "Device sign-in"), which says why and what to change. There is no API key way in.

**Acceptance.**

| Variant | Heading (`device-off-reason`) | Admin button |
|---|---|---|
| `turned_off` | "Device sign-in is turned off on this server" | Yes: "Open Device sign-in admin" opens `{server}/admin/device-sign-in` in the browser |
| `not_ready` | "Device sign-in is not ready on this server" (an `API_KEY_PEPPER` shorter than 32 characters; change it only as `upgrade/rotate_pepper.py` describes) | No |
| `off_other` | "Device sign-in is off on this server" | Yes |
| `missing` | "This server did not answer the device sign-in check" (names the version and the address; let `/.well-known/openalgo-device` through a proxy) | No |
| `version` | "This server's device sign-in is newer than this app" ("Update OpenAlgo Mobile, then check again.") | No |
| `address_mismatch` | "This server's sign-in links point to another address" | No |
| `scopes` | "This server does not offer what the app needs" | No |

- The turned-off fix says device sign-in starts off, an admin turns it on in OpenAlgo web under
  Admin → Device sign-in, then Check again, and OpenAlgo needs no restart.
- "Check again" runs the server step at the same address and opens the device screen once it is
  on; "Change address" and "Setup help" are offered.
- The reason, the fix and Check again are in view without scrolling at 360 dp, dark, font scale
  1.3; no "API key" text anywhere.
- On OpenAlgo Desktop the fixes name Desktop's Admin page, and the button is "Open OpenAlgo Desktop
  admin" (`{server}/admin`).

**Sources.** `src/features/onboarding/screens/DeviceOffScreen.tsx`,
`src/features/onboarding/copy.ts` (`deviceOffVariant`, `deviceOffText`, `deviceOffAdmin`,
`DEVICE_OFF_COPY`).

**Tests.** `e2e/device-off.yaml` (turned off, then on with no restart: Check again shows the code);
`src/features/onboarding/screens/screens.test.tsx` ("/device-off (device-only design 4.1)");
`src/features/onboarding/copy.test.ts`; `src/features/onboarding/screens/DeviceOffScreen.test.tsx`.

#### MOB-ON-11 OpenAlgo Desktop not yet

**Statement.** An OpenAlgo Desktop with no device sign-in discovery opens `/desktop-not-yet`
(header "OpenAlgo Desktop"), never the update screen.

**Acceptance.**
- `desktop-not-yet-reason`: "OpenAlgo Desktop does not offer device sign-in yet".
- The fix names the Desktop version ("This server runs OpenAlgo Desktop 1.0.11.") and says device
  sign-in is coming in an OpenAlgo Desktop update.
- `desktop-not-yet-browser`: "Until then, open {address} in this phone's browser for the full
  OpenAlgo screens.", with the address as typed; "Open in browser" opens it.
- "Check again" goes to the device screen once Desktop offers device sign-in, or to `/device-off`
  while it is off; "Change address" and "Setup help" are there.
- No `update-floor`, no 2.0.3.7 and no "API key" anywhere; everything is in view at 360 dp, dark,
  font scale 1.3.

**Sources.** `src/features/onboarding/screens/DesktopNotYetScreen.tsx`,
`src/features/onboarding/copy.ts` (`DESKTOP_COPY`, `desktopNotYetFix`, `desktopBrowserLine`),
`src/core/config/product.ts`.

**Tests.** `e2e/desktop-not-yet.yaml` (the mock's `desktop-1.0.11` profile);
`src/features/onboarding/screens/screens.test.tsx` ("/desktop-not-yet ...");
`src/core/config/product.test.ts`; `src/features/onboarding/screens/DesktopNotYetScreen.test.tsx`.

#### MOB-ON-12 Update OpenAlgo

**Statement.** An OpenAlgo web with no device sign-in discovery that names no version of 2.0.3.7
or later opens `/update`.

**Acceptance.**
- `update-floor`: "Update OpenAlgo to 2.0.3.7 or later".
- `update-version`: "This server runs OpenAlgo {version}." or "This server does not say which
  OpenAlgo it runs."
- The steps: "Native install: run install/update.sh, then restart OpenAlgo." and "Docker: docker
  pull marketcalls/openalgo:latest, then recreate the container."; Back returns.
- OpenAlgo Desktop never comes here.

**Sources.** `src/features/onboarding/screens/UpdateScreen.tsx`,
`src/features/onboarding/copy.ts` (`COPY.updateFloor`, `updateVersionText`).

**Tests.** `src/features/onboarding/screens/screens.test.tsx` ("below the floor with no discovery:
/update says ..."); `src/features/onboarding/flow.test.ts`; `test/compat/onboarding.test.ts`;
`src/features/onboarding/screens/UpdateScreen.test.tsx`.

#### MOB-ON-13 Signed out by the server

**Statement.** When OpenAlgo no longer accepts this phone's sign-in, the app opens the signed-out
screen before anything else, with one action.

**Acceptance.**
- Title "This device was signed out"; the reason "OpenAlgo no longer accepts this phone's sign-in
  ('{device name}'). It was signed out on the OpenAlgo web, the OpenAlgo password was changed, it
  went unused for 30 days, or its Trading approval reached its 90 days."
- "Your watchlists and chart drawings are still on this phone."
- "Sign in again" opens the saved address's server step, then the device screen (or `/device-off`
  when the server no longer signs devices in).
- A revoke on the web reaches the phone within 20 s on the live feed (a 4403 close confirmed by one
  refresh) or at the next refresh over REST; the tokens are deleted.

**Sources.** `src/features/onboarding/screens/SignedOutScreen.tsx`,
`src/features/onboarding/copy.ts` (`SIGNED_OUT_COPY`, `signedOutReason`),
`src/core/auth/control.ts`, `src/core/realtime/wsClient.ts` (4403).

**Tests.** `e2e/device-signedout.yaml` (control `deviceRevoke`: `signedout-screen` within 20 s,
then `signedout-signin` shows a code); `src/features/onboarding/screens/screens.test.tsx` ("signed
out (design 10.1)"); `src/core/services/services.device.test.ts`; `test/compat/deviceSignIn.test.ts`
("deviceRevoke, the REST path ...", "deviceRevoke, the 4403 path ...").

#### MOB-ON-14 Setup help

**Statement.** Setup help explains, in the trader's terms, how each kind of OpenAlgo install is
reached and how device sign-in is set up. It opens from the feed step, the polling banner and Help
& about.

**Acceptance.**
- The deployment matrix: VPS installers (works as is), Docker on a home PC (works, with a Not
  encrypted badge), Docker via `install/docker-run.sh` (feed off until `WEBSOCKET_HOST='0.0.0.0'`),
  a native install with an unchanged `.env` (not reachable), tunnels (polling mode), OpenAlgo
  Desktop (recognised; sign-in comes with a Desktop release).
- The two `.env` lines, the docker-run line, the cloudflared ingress rule for `^/ws` and the tunnel
  note.
- A "Device sign-in" item: OpenAlgo 2.0.3.7, the account's API key the phone never holds, Admin →
  Device sign-in, the approval page and Connected devices.

**Sources.** `src/features/onboarding/screens/SetupHelpScreen.tsx`,
`src/features/onboarding/copy.ts` (`HELP`), `src/app/(onboarding)/help.tsx`, `src/app/(app)/help.tsx`.

**Tests.** `src/features/onboarding/screens/screens.test.tsx` ("setup help");
`src/features/onboarding/screens/SetupHelpScreen.test.tsx`.

### 5.2 Connection, live data and status (`MOB-CN`)

Feature file: `docs/bdd/connection.feature`.

#### MOB-CN-01 The live feed

**Statement.** While signed in and unlocked, the app keeps one WebSocket to the server's feed for
prices, depth and order updates, as section 4.8 describes.

**Acceptance.**
- Authenticates with the access token, which is never logged; a renewed token is sent on an open
  socket before expiry, and a 4401 close reconnects with a renewed token.
- Resends every subscription after `auth_ok`, then subscribes to order updates; an `INVALID_ACTION`
  answer turns the order stream off for good.
- At most 500 symbols across the app; screens hold only what is visible.
- Locking the app stops the feed; unlocking checks the broker, restarts the feed and resyncs the
  books.

**Sources.** `src/core/realtime/wsClient.ts`, `src/core/realtime/subscriptions.ts`,
`src/core/realtime/protocol.ts`, `src/core/services/services.tsx`.

**Tests.** `src/core/realtime/wsClient.test.ts` (B3 to B6); `src/core/realtime/wsClient.device.test.ts`;
`src/core/realtime/subscriptions.test.ts`; `src/core/services/services.test.ts` ("locking stops the
feed ..."); `test/compat/realtime.test.ts`; `test/compat/deviceSignIn.test.ts` ("deviceExpireAccess
...", "re-auth before expiry ...").

#### MOB-CN-02 Reconnects and the hand-off to polling

**Statement.** A dropped feed reconnects with backoff and hands off to polling only when the feed
itself is out of reach.

**Acceptance.**
- Backoff 1, 2, 4, 8, 16 s, then 30 s; close 1012 reconnects at once.
- After 10 consecutive failures the state is polling, and the profile records it.
- A feed live earlier in the session never hands off; failures while the phone is offline are not
  counted, and the network coming back reconnects at once; while REST gets no reply either, the
  reconnects go on.
- In polling mode, in the foreground, the app retries the live feed every 10 minutes, and not in
  the background.

**Sources.** `src/core/realtime/wsClient.ts` (`REALTIME_DEFAULTS`), `src/core/services/services.tsx`.

**Tests.** `src/core/realtime/wsClient.test.ts` (B7, B8); `src/core/services/services.test.ts`
("the handoff to polling reads polling at once and is stored (ruling 7)", "a server that REST
cannot reach either keeps the feed reconnecting, not polling").

#### MOB-CN-03 Polling

**Statement.** Where the live feed does not carry a symbol, REST polls fill the prices at the
rates of section 4.8, merged across screens.

**Acceptance.**
- One deduplicated call per tick for overlapping screens, batches of 100; symbols the feed carries
  are skipped (all live: no calls).
- 2 s at home and 5 s on a tunnel, five times slower while every polled market is closed (a
  CRYPTO symbol does not keep NSE polling fast).
- No calls for a hidden screen or a background app; a failing call does not stop the loop.
- A live watchlist makes one `multiquotes` call in 10 s; home-rate polling at most 6 in 10 s.
- In polling mode the price still updates on the watchlist and on a tool page.

**Sources.** `src/core/realtime/polling.ts`, `src/core/realtime/marketHours.ts`.

**Tests.** `src/core/realtime/polling.test.ts` (B1 to B6, health); `test/compat/budgets.test.ts`;
`e2e/onboarding-polling.yaml`; `e2e/tools-polling.yaml`.

#### MOB-CN-04 The status badges

**Statement.** The tabs header carries badges that say how the app is connected, and the mode
plate.

**Acceptance.**
- "Not encrypted" on an http profile; "Polling" in polling mode; "Broker logged out" while the
  broker session is logged out; "View only" (warning tone, after the broker badge and before the
  mode) for a device without Trading; then the mode plate, LIVE in the danger tone or ANALYZE in
  the accent, a neutral placeholder before the first reading.
- Each badge label's font scale is bounded.
- After a full approval on the live feed there is no Polling and no View only badge.

**Sources.** `src/ui/StatusBadges.tsx`, `src/ui/Badge.tsx`, `src/app/(app)/(tabs)/_layout.tsx`.

**Tests.** `src/ui/StatusBadges.test.tsx`; `src/features/account/account.test.tsx` ("view only
(design 8.5)"); `e2e/onboarding-live.yaml`; `e2e/onboarding-polling.yaml`; `e2e/gtt-analyzer.yaml`
(the header badge reads ANALYZE).

#### MOB-CN-05 The banners

**Statement.** Above the tab content the app shows the banners the connection calls for, most
serious first. None can be dismissed.

**Acceptance.**
- An IP ban: the ban copy with "Try again"; the scheduler halts and the feed stops meanwhile.
- The device's sign-in turned off, no longer offered or refused on the server (`banner-device-off`):
  the reason with "Try again"; the tokens are kept and requests fail fast meanwhile.
- Polling: "Live feed unavailable: prices refresh every few seconds" with "Setup help".
- A logged-out broker: its own banner with "Log in to your broker" (opens `{origin}/login`) and
  "Check again"; the app re-checks the broker every 60 s and the banner goes by itself once it is
  logged in.
- Semi-Auto once seen: "Orders need approval in the web Action Center", which opens the web Action
  Center.
- A healthy connection shows no banner.

**Sources.** `src/core/services/services.tsx` (`shellBanners`, `POLLING_BANNER`,
`BROKER_RECHECK_MS`), `src/market/components/SessionBanners.tsx`, `src/ui/Banner.tsx`.

**Tests.** `src/core/services/services.test.ts` ("polling mode shows the polling banner ...", "a
healthy connection shows no banner", "IpBanned halts the scheduler and stops realtime ...");
`src/market/components/components.test.tsx` ("BrokerBanner", "SemiAutoBanner");
`src/features/orders/orders.test.tsx` ("owner 2026-11-28: the broker banner goes by itself ...").

#### MOB-CN-06 Stale prices

**Statement.** Prices that are no longer fresh are dimmed, and screens that read a book say when it
was last updated.

**Acceptance.**
- A stale feed dims a watchlist row; prices that polling keeps fresh while the socket reconnects
  are not dimmed.
- A logged-out broker dims prices, and nothing polls prices while it is logged out; logging in lifts
  it.
- The stale note says when the data was last updated, in IST.

**Sources.** `src/core/realtime/staleness.ts`, `src/market/components/StaleNote.tsx`,
`src/core/services/services.tsx`.

**Tests.** `src/core/realtime/staleness.test.ts`; `src/core/services/services.test.ts` ("design
7.1: a logged-out broker dims prices ...", "while the socket reconnects, prices that polling keeps
fresh are not dimmed"); `src/features/watchlist/watchlist.test.tsx` ("a stale feed dims the row");
`src/market/components/components.test.tsx` ("StaleNote").

#### MOB-CN-07 The request scheduler

**Statement.** One scheduler per server keeps the app near 5 requests a second, so the trader's
shared rate limits stay with their strategies. It never retries anything itself.

**Acceptance.**
- A read bucket of 5 a second shared by reads and history; history limited in flight; priority
  lanes for orders.
- A 429 closes a gate on that endpoint (a back-off from 2 s); an order or smart order on a gated
  endpoint is refused at once (RateLimited) and nothing is sent; a read waits for the gate.
- Either form of IP ban is IpBanned and halts the scheduler and the feed: nothing more is sent
  until the trader taps "Try again" (the compat test watches 10 s of silence); a logged-out broker
  is BrokerLoggedOut, and the sign-in stays.
- The HTTP client sends the token only in the Authorization header, never in a URL, logs only the
  endpoint id, status and time, and gives an order timeout as MaybePlaced with exactly one send.

**Sources.** `src/core/http/scheduler.ts`, `src/core/http/client.ts`, `src/core/http/errors.ts`.

**Tests.** `src/core/http/scheduler.test.ts` (B1 to B8); `src/core/http/client.test.ts`;
`test/compat/budgets.test.ts`.

### 5.3 Watchlist (`MOB-WL`)

Feature file: `docs/bdd/watchlist.feature`. Route: `src/app/(app)/(tabs)/index.tsx`. Screen:
`src/features/watchlist/screens/WatchlistScreen.tsx`. Model: `src/market/watchlists/model.ts`.

#### MOB-WL-01 Lists kept on the phone

**Statement.** Watchlists are kept on the phone, per server profile, and a first load seeds one
list named "Watchlist" with RELIANCE, TCS, INFY, HDFCBANK, ICICIBANK, SBIN (NSE) and NIFTY
(NSE_INDEX).

**Acceptance.**
- At most 50 lists, 250 symbols a list, 20 groups a list, names of 1 to 30 characters; past a
  limit the app says so ("You can keep up to 50 watchlists.", "You can keep up to 20 groups.",
  "Use 1 to 30 characters for the name.").
- A saved list loads back and is never replaced by the defaults; the seed waits for the saved
  lists.
- A failed save says "Could not save your lists. Try again." and keeps the row.
- Watchlists on OpenAlgo web are not read (section 8).

**Sources.** `src/market/watchlists/model.ts` (`DEFAULT_WATCHLISTS`, `WATCHLIST_LIMITS`),
`src/market/watchlists/store.ts`, `src/features/watchlist/screens/WatchlistScreen.tsx`
(`WATCHLIST_COPY`).

**Tests.** `src/features/watchlist/watchlist.test.tsx` ("watchlist storage", "waits for the saved
lists ..."); `src/market/watchlists/model.test.ts`; `src/market/watchlists/store.test.ts`;
`e2e/watchlist-kite.yaml` (`wl-count` reads 7/250).

#### MOB-WL-02 List tabs and the list menu

**Statement.** The lists are tabs over the rows; the active tab is underlined; a long press on a
tab renames or deletes it; the manage sheet reorders, renames and deletes lists.

**Acceptance.**
- `wl-new` asks for a name (prefilled); the new list appears, becomes active and starts empty; at
  50 lists it says so instead; cancelling changes nothing.
- A delete confirms with the list's name and symbol count ("Delete {name} and its {n}
  symbols?"); the last list cannot be deleted ("Keep at least one watchlist.").
- A tab press shows that list and seeds its symbols.

**Sources.** `src/features/watchlist/components/ListTabs.tsx`,
`src/features/watchlist/components/ListSheets.tsx`.

**Tests.** `src/features/watchlist/watchlist.test.tsx` ("wl-new asks for a name, prefilled ...",
"a long press deletes a list after confirming ...", "the manage sheet renames and deletes a list
..."); `src/features/watchlist/components/ListTabs.test.tsx`.

#### MOB-WL-03 Rows and prices

**Statement.** Each row shows the symbol, its exchange (INDICES for an index), the last price in
the colour of the day's change, and the change; a press opens the instrument sheet. Rows have no
BUY or SELL of their own.

**Acceptance.**
- A row shows "--" until its first price, then the seeded price, then later ticks.
- A price change flashes for 400 ms; with reduced motion there is no flash.
- A held marker shows the quantity held or short (whole or fractional, never -0) from holdings
  and positions.
- A stale feed dims the row.
- A focus reads one `multiquotes`, holdings and positions, then nothing more on the live feed; a
  refocus within 60 s reads only `multiquotes`.
- A symbol the server refuses (an expired contract) is marked "Expired or unknown" and not seeded
  again until a new IST day, or until the broker session turns active again.

**Sources.** `src/features/watchlist/components/WatchRow.tsx`, `src/features/watchlist/api.ts`
(`useSeedQuotes`), `src/features/watchlist/rows.ts`.

**Tests.** `src/features/watchlist/watchlist.test.tsx` ("WatchRow", "a focus reads one
multiquotes, holdings and positionbook ...", "RF 1: a list of only NIFTY25NOV25FUT gets a seed
400, then no more multiquotes"); `src/features/watchlist/rows.test.ts`; `e2e/watchlist-kite.yaml`
(the held marker).

#### MOB-WL-04 Sort

**Statement.** A list sorts as added, A to Z, % change, LTP or exchange; the choice is saved with
the list.

**Acceptance.**
- `wl-sort` then `wl-sort-AZ` orders by symbol and saves it.
- A % change or LTP sort is a snapshot: a tick that would reorder waits for the next focus, so
  rows do not jump under a finger.
- A stored sort that is not one of the five loads as "As added".

**Sources.** `src/market/watchlists/model.ts` (`WATCH_SORTS`),
`src/features/watchlist/components/ListSheets.tsx` (`SORT_LABELS`, `SortSheet`).

**Tests.** `src/features/watchlist/watchlist.test.tsx` ("wl-sort then wl-sort-AZ ...", "a %
change sort is a snapshot ..."); `src/features/watchlist/components/ListSheets.test.tsx`;
`e2e/watchlist-kite.yaml`.

#### MOB-WL-05 Groups and edit mode

**Statement.** A list can hold named groups (headings inside the list). Edit mode moves rows and
groups up and down and moves a row into a group.

**Acceptance.**
- Edit mode says how it works ("Use the arrows to reorder. Groups are headings inside {list}."),
  draws icons, and drops the price column so the symbol keeps its width.
- A new group (`wl-new-group`) appears; `wl-regroup` then a group puts the row under it.
- Groups show after the ungrouped rows; deleting a group keeps its symbols; a group menu renames
  it.

**Sources.** `src/features/watchlist/components/EditControls.tsx`,
`src/features/watchlist/components/GroupHeader.tsx`, `src/market/watchlists/model.ts`.

**Tests.** `src/features/watchlist/watchlist.test.tsx` ("in edit mode, wl-new-group named Banks
...", "a stored list with groups shows them ..."); `src/features/watchlist/components/EditControls.test.tsx`;
`e2e/watchlist-kite.yaml` (groups).

#### MOB-WL-06 Remove with Undo

**Statement.** A row is removed by a left swipe past a threshold or by the remove action, at
once, with an Undo that puts it back where it was.

**Acceptance.**
- The toast says "Removed {symbol} from {list}"; Undo restores the row in its place and group.
- A short swipe does nothing; a symbol added again meanwhile is not doubled by Undo.

**Sources.** `src/features/watchlist/components/WatchRow.tsx`,
`src/features/watchlist/screens/WatchlistScreen.tsx`.

**Tests.** `src/features/watchlist/watchlist.test.tsx` ("a left swipe past the threshold removes,
with Undo; a short one does nothing", "the remove action removes at once and saves ...").

#### MOB-WL-07 The index strip

**Statement.** Above the lists an index strip shows index chips with price and change, NIFTY and
SENSEX by default, from NIFTY, BANKNIFTY, SENSEX and INDIAVIX. It collapses to a one-line ticker
and expands to show funds.

**Acceptance.**
- Adding INDIAVIX persists and shows its chip; the last chip cannot be removed; a bad saved value
  gives the default.
- `index-toggle` collapses it and saves that; a tap on the ticker opens it again; it is open by
  default.
- Funds load only after expanding, and not while the broker is logged out.
- At font scale 1.3 the cards share the row and wrap, never cut off.

**Sources.** `src/features/watchlist/indexStrip.ts` (`INDEX_CHOICES`, `DEFAULT_INDEX_STRIP`),
`src/features/watchlist/components/IndexStrip.tsx`.

**Tests.** `src/features/watchlist/indexStrip.test.tsx`; `e2e/watchlist-kite.yaml` (the index
toggle).

#### MOB-WL-08 Search and add

**Statement.** The "Search & add" bar opens search to add to the active list and shows the list's
count against its limit.

**Acceptance.**
- `wl-search-add` opens search in add mode; `wl-count` reads 7/250 for the defaults.
- An empty list says "This watchlist is empty".

**Sources.** `src/features/watchlist/components/SearchAddBar.tsx`.

**Tests.** `src/features/watchlist/watchlist.test.tsx` ("wl-search-add opens search to add to the
active list", "wl-count reads 7/250 ..."); `e2e/watchlist-kite.yaml`.

### 5.4 Search (`MOB-SR`)

Feature file: `docs/bdd/search.feature`. Route: `src/app/(app)/search.tsx`. Screen:
`src/features/search/screens/SearchScreen.tsx`.

#### MOB-SR-01 One server search

**Statement.** Search sends one `/api/v1/search` per settled query and never filters by exchange
on the server.

**Acceptance.**
- The query is trimmed, spaces collapsed, upper-cased and cut to 40 characters.
- Typing waits 300 ms: "r", "re", "rel" inside 300 ms send one search for REL; one letter sends
  none.
- No rows says so; an error offers a retry.

**Sources.** `src/features/search/api.ts` (`MIN_QUERY` 2, `MAX_QUERY` 40, `DEBOUNCE_MS` 300,
`normalizeQuery`).

**Tests.** `src/features/search/search.test.tsx` ("normalizeQuery", "typing r, re, rel inside
300 ms sends one search for REL; one letter sends none", "no rows says so; an error offers a
retry").

#### MOB-SR-02 Category tabs and ranking

**Statement.** One answer is filtered on the phone into tabs: All, Stocks, Futures, Options,
Indices, Commodity and Currency, and ranked before it is shown.

**Acceptance.**
- A tab shows only its rows; a row can be in two tabs (an MCX future is in Futures and
  Commodity); MCX_INDEX and CRYPTO rows are in All only.
- The phone keeps the server's first 500 rows and shows at most 100 a tab; a tab with none of the
  results says so (`search-tab-empty`).
- Ranking: the closest match first, NSE before BSE, the nearest expiry first; options nearest the
  money first when the underlying's price is known.
- Rows show the exchange, and a "Quote only" badge for an index.

**Sources.** `src/features/search/categories.ts` (`SEARCH_CATEGORIES`, `CATEGORY_LABEL`),
`src/features/search/rank.ts`, `src/features/search/api.ts` (`MAX_FETCHED` 500, `MAX_RESULTS`
100).

**Tests.** `src/features/search/categories.test.ts`; `src/features/search/rank.test.ts`;
`src/features/search/search.test.tsx` ("tabs filter one search ...", "100 rows per tab ...", "the
answer is ranked before it is shown ..."); `e2e/search-categories.yaml` (the Futures tab).

#### MOB-SR-03 The watchlist toggle on each row

**Statement.** Each result row has a plus or a tick that adds the symbol to, or removes it from,
the watchlist shown last.

**Acceptance.**
- A full list disables the plus and says "This list is full"; a tick still removes.
- Add mode adds the symbol with a tick and a toast; a second tap says "Already in this list".
- Add mode names the list as it was when the row was tapped.

**Sources.** `src/features/search/components/ResultRow.tsx`,
`src/features/search/screens/SearchScreen.tsx`.

**Tests.** `src/features/search/search.test.tsx` ("the toggle adds to and removes from the current
list ...", "a full current list disables the plus ..."); `e2e/search-categories.yaml` (the
toggle).

#### MOB-SR-04 What a pick does

**Statement.** In browse mode a pick opens the instrument sheet; in pick mode (from a chart's
symbol button) a pick changes that chart in place.

**Acceptance.**
- Pick mode sends the row to the chart that asked and closes; a pick nobody waits for opens the
  instrument sheet; a pick after the chart has closed goes nowhere.
- Search results warm the instrument cache.

**Sources.** `src/features/search/screens/SearchScreen.tsx`, `src/features/chart/screens/ChartScreen.tsx`.

**Tests.** `src/features/search/search.test.tsx` ("pick mode: a row goes to the chart that asked
...", "browse mode replaces the route with the instrument sheet"); `src/features/chart/screen.test.tsx`
("the symbol button opens search for this chart ..."); `e2e/search-categories.yaml`.

#### MOB-SR-05 Recent searches

**Statement.** Before a query, search shows the last ten rows opened, newest first, never twice,
with Clear.

**Acceptance.**
- A row opened from the results is remembered; a toggle that adds is remembered, one that
  removes is not; Clear forgets them.

**Sources.** `src/features/search/screens/SearchScreen.tsx`, `src/features/search/recents.ts`.

**Tests.** `src/features/search/search.test.tsx` ("recent searches").

### 5.5 Instrument sheet (`MOB-IS`)

Feature file: `docs/bdd/instrument-sheet.feature`. Route: `src/app/(app)/instrument/`. Screen:
`src/features/instrument/screens/InstrumentSheet.tsx`.

#### MOB-IS-01 Header and actions

**Statement.** A draggable sheet shows the symbol, exchange, last price and change, the mode
plate and View only where it applies, a watchlist toggle, and one row of actions: Chart, Option
chain where the instrument has options, Create GTT where the server serves GTT for the broker in
this mode (`MOB-GT-01`), and Depth.

**Acceptance.**
- The actions sit on one row, never wrapped, each an equal share.
- `inst-watch` adds to the active list, then removes ("Added {symbol} to {list}", "Removed
  {symbol} from {list}").
- An index shows INDICES for its exchange and has no BUY, SELL, Depth or GTT; NIFTY's option chain
  opens its own; INDIAVIX has no option chain; an NSE stock that lists no options has none.
- An expired or unknown contract shows "Expired or unknown" and nothing else.
- A malformed link says so, in a sheet that closes.

**Sources.** `src/features/instrument/screens/InstrumentSheet.tsx`,
`src/features/instrument/components/SheetHeader.tsx`.

**Tests.** `src/features/instrument/instrument.test.tsx` ("the header", "indices", "the actions",
"unchanged"); `e2e/watchlist-kite.yaml` (the sheet's BUY and quote details).

#### MOB-IS-02 BUY and SELL

**Statement.** BUY and SELL are pinned in the sheet's footer and replace the sheet with the order
ticket on that side.

**Acceptance.**
- A view-only phone disables BUY, SELL and Create GTT, with the reason over them.
- A logged-out broker disables BUY and SELL.

**Sources.** `src/features/instrument/screens/InstrumentSheet.tsx`, `src/market/tradeAccess.ts`.

**Tests.** `src/features/instrument/instrument.test.tsx` ("trading", "BUY and SELL are disabled
while the broker is logged out"); `e2e/watchlist-kite.yaml`.

#### MOB-IS-03 What the account holds

**Statement.** The sheet says what is held: "You hold {qty} @ {avg}" and "Position {qty}
{product} @ {avg}", each with its P&L at the live price in the colour of its sign.

**Acceptance.** Nothing held shows no line; without an average the line ends at the quantity (or
the product).

**Sources.** `src/features/instrument/components/HeldLine.tsx`.

**Tests.** `src/features/instrument/instrument.test.tsx` ("the account").

#### MOB-IS-04 Inline depth and quote details

**Statement.** The sheet shows the market depth ladder inline (tap a bid for a SELL LIMIT ticket
at its price, an ask for a BUY LIMIT), and at full height the quote details.

**Acceptance.**
- At half height the sheet grows to keep three levels in view; where three quarters of the
  screen cannot, depth waits for full height.
- Quote details: Open, High, Low, Prev close; for a traded instrument Volume, Avg price, Last qty
  and Last trade; OI for contracts in lots; Lower and Upper circuit. A figure the quote does not
  carry is left out. An index shows its day without volume.
- Android: Depth opens the depth page over the sheet; iOS: Depth replaces the sheet.

**Sources.** `src/features/instrument/components/QuoteDetails.tsx`,
`src/features/depth/components/DepthPanel.tsx`.

**Tests.** `src/features/instrument/instrument.test.tsx` ("depth", "at half height", "(RF 5) the
sheet without a drag"); `src/features/instrument/components/QuoteDetails.look.test.tsx`.

### 5.6 Chart (`MOB-CH`)

Feature file: `docs/bdd/chart.feature`. Route: `src/app/(app)/chart/`. Screen:
`src/features/chart/screens/ChartScreen.tsx`; the page: `src/dom/chart/`.

#### MOB-CH-01 A full-screen chart

**Statement.** The chart is the `openalgo-charts` widget in a DOM component, filling the screen
between the status bar and the navigation bar, with a thin overlay line and one bottom bar.

**Acceptance.**
- The overlay: Back, the symbol, its price and change, the exchange; the mode plate once known;
  a One-tap chip with its product while one-tap is on. Only Back takes a touch on the overlay.
- A skeleton until ready; after 20 s, or on an error, its message with Reload; a WebView the
  system killed shows Reload, and Reload mounts a new page.
- An unknown instrument shows "Expired or unknown" and mounts no page.
- Polling mode shows a note.

**Sources.** `src/features/chart/screens/ChartScreen.tsx`,
`src/features/chart/components/ChartOverlay.tsx`, `src/features/chart/components/ChartNotices.tsx`,
`src/dom/chart/ChartDom.tsx`.

**Tests.** `src/features/chart/screen.test.tsx` ("loading", "notices and modes");
`src/features/chart/components/ChartOverlay.fit.test.tsx`; `e2e/chart-analyzer.yaml` (the
ANALYZE badge).

#### MOB-CH-02 The bottom bar

**Statement.** The bar holds the symbol and interval, Draw, Indicators, BUY, SELL and More, in
that order, and nothing in it scrolls sideways.

**Acceptance.**
- At 360 dp Indicators is an icon named Indicators; at 412 dp and font 1.0 it has its word; BUY
  and SELL always have their words.
- Until the page is ready, Indicators is disabled and BUY and SELL are absent.
- The symbol opens search for this chart (`MOB-SR-04`); the symbol is a button only on a ready
  page.
- Draw shows and hides the drawing tools and is selected only once the page says so; Indicators
  opens the picker (113 built-in indicators).
- An index or an expired contract has no BUY or SELL.

**Sources.** `src/features/chart/components/ChartBar.tsx`, `src/dom/chart/tiers.ts`.

**Tests.** `src/features/chart/bar.test.tsx`; `src/features/chart/components/ChartBar.fit.test.tsx`;
`src/dom/chart/chart.test.ts` ("all 113 built-in indicators register, each with defaults");
`e2e/chart-controls.yaml` (the bar's 7 controls, Draw, Indicators).

#### MOB-CH-03 Intervals and ranges

**Statement.** The interval opens a sheet with date ranges, starred favourites and the server's
intervals grouped Seconds to Months, with the chart's interval ticked. Custom intervals (for
example 7 minutes, 2 hours, 3 days) are added and built from the server's own as OpenAlgo web
builds them.

**Acceptance.**
- A pick posts once and the sheet closes; the bar follows the page.
- A star adds or removes a favourite; stars last for one profile and one chart-storage epoch.
- Custom intervals sit in their group with a remove button (never on the one on screen); the add
  dialog takes a whole number and a unit, its Number box at least 44 dp tall at font 1.0 and 1.3.
- The default interval is the saved one while the server still offers it, else 5m, else the first
  minute interval, else the first interval offered, else D.

**Sources.** `src/features/chart/components/IntervalSheet.tsx`,
`src/features/chart/components/AddIntervalSheet.tsx`, `src/dom/chart/customIntervals.ts`,
`src/dom/chart/intervals.ts`.

**Tests.** `src/features/chart/intervals.test.tsx`; `src/dom/chart/customIntervals.test.ts`;
`src/dom/chart/chart.test.ts` ("intervals", "a custom interval is added ...");
`src/features/chart/components/AddIntervalSheet.fit.test.tsx`; `e2e/chart-controls.yaml`
(interval sheet, star, ranges).

#### MOB-CH-04 The phone's own view

**Statement.** Every chart, and every new interval, opens on its latest candles at 8 px a candle
with a 4-candle pad on the right (about 45 candles on a phone), whatever view was saved on the
phone or the web.

**Acceptance.**
- Never fitted to the whole history; zoom, a refresh and scroll-back keep the trader's view.
- Scrolled back in time, a round "latest" button at the bottom right brings back the latest
  candles at the same zoom.
- A tap on a candle marks it and shows its time, O, H, L, C and volume; a tap on it again lets it
  go. There is no crosshair (section 8).
- The price scale shows the time left in the bar under the last price.

**Sources.** `src/dom/chart/phoneView.ts`, `src/dom/chart/widgetOptions.ts` (`barCountdown`).

**Tests.** `src/dom/chart/chart.test.ts` ("the chart opens on its latest bars at 8 px with a 4-bar
pad ...", "a tap picks the bar under it ...", "the latest button shows once the newest bar is off
the right edge ..."); `src/dom/chart/phoneView.test.ts`.

#### MOB-CH-05 History and live candles as the web builds them

**Statement.** The first load reaches back as far as OpenAlgo web's chart does for the interval,
and live candles are built and repaired as web's `/trading` builds them.

**Acceptance.**
- Lookback: a seconds interval 2 days; 1 minute 7 days; up to 5 minutes 30; up to 15 minutes 60;
  longer minute intervals 120; hours 180; D 3 years; W 5 years; M 10 years; custom coarse
  intervals bounded.
- Every price lands on the candle of its own trade time, inside the exchange's session; each
  closed candle is checked against history; candles missed while the feed was down, the app in
  the background or the phone asleep are fetched once the feed is back.
- A tradeable instrument subscribes Depth 5 and an index LTP, on the one socket.
- Under polling the forming candle moves with each polled price, only in session (section 8).

**Sources.** `src/dom/chart/lookback.ts`, `src/dom/chart/liveCandles.ts`, `src/dom/chart/feeds.ts`.

**Tests.** `src/dom/chart/lookback.test.ts`; `src/dom/chart/liveCandles.test.ts`;
`src/dom/chart/chart.test.ts` ("feeds", "the first-load window", "the candles subscribe Depth 5
for a tradeable and LTP for an index, on one socket"); `test/compat/chart.test.ts`.

#### MOB-CH-06 More

**Statement.** More holds the chart types, Settings, Objects and Go to date, Bar replay once the
page is ready, Market depth for any instrument with a book (not an index), and last the chart
setup line where chart sync applies.

**Acceptance.**
- A chart type posts and closes More; the mark follows the page.
- More opens at 60% of the screen; its handle takes it to full height and back.
- Settings, Objects and Go to date close More, then open their panels.
- Market depth opens depth, or goes back to the depth the chart was opened from.
- With chart sync off there is no setup row (`MOB-CS-04`).

**Sources.** `src/features/chart/components/ChartMoreSheet.tsx`, `src/features/chart/model/bar.ts`
(`showsDepth`).

**Tests.** `src/features/chart/more.test.tsx`; `src/features/chart/screen.test.tsx` ("the bar");
`e2e/chart-controls.yaml` (More's chart type).

#### MOB-CH-07 Bar replay

**Statement.** Bar replay (from More) plays a loaded session back candle by candle, from a tapped
candle, the first candle or a date and time (India time), at speeds from ¼x to 30x.

**Acceptance.**
- Picking shows the hint, Cancel, Jump to date and First candle; loading has Cancel only.
- Running shows the clock and count, play or pause, the steps, the speed, the jump and the way
  out; the speed sheet ticks the speed.
- Exit gives the chart its live data back.

**Sources.** `src/features/chart/components/ReplayBar.tsx`,
`src/features/chart/components/ReplaySheets.tsx`, `src/dom/chart/replay.ts`.

**Tests.** `src/features/chart/replay.test.tsx`; `src/dom/chart/chart.test.ts` ("bar replay: armed,
a tap on a candle starts there ...").

#### MOB-CH-08 Trading from the chart

**Statement.** The chart draws the instrument's open orders and positions; BUY and SELL in the bar
open the order ticket (LIMIT at the last price, `source=chart`); a long press opens a price menu;
order and position lines can be modified, cancelled or closed. With one-tap on, BUY and SELL in
the bar send at once (`MOB-SAFE-09`).

**Acceptance.**
- The price menu titles the price ("RELIANCE @ 1,410.00"): above the last price a SELL limit or
  a BUY stop; below it a BUY limit or a SELL stop; with no last price the two limits. A pick opens
  the preset ticket.
- An intent for another instrument is refused with a toast and opens nothing; a double tap opens
  one ticket.
- Modify on an order no longer open says so and redraws; an open one opens modify with the
  preset. A chart cancel asks the same confirm as the Orders tab and sends `mobile-chart`.
- Chart tickets place with the strategy tag `mobile-chart`.
- Orders and positions are pushed when the books change; in steady state over 120 s with order
  events, at most 4 order book reads.

**Sources.** `src/features/chart/hooks/useChartIntents.ts`,
`src/features/chart/components/PriceActionSheet.tsx`, `src/dom/chart/trading/`.

**Tests.** `src/features/chart/intents.test.tsx` ("intents"); `src/dom/chart/trading/trading.test.ts`;
`src/features/chart/screen.test.tsx` ("books", "BUY from the bar opens the ticket ...");
`e2e/chart-analyzer.yaml` (the bar's BUY opens a LIMIT at the last price, placed, Done back to the
chart); `e2e/chart-controls.yaml` (the long-press price menu).

#### MOB-CH-09 What a chart page may do

**Statement.** The chart page has no network of its own and no way to save files: its history
and feed go through the native bridge, links go to native and open only after the link guard,
and captures and exports say the page cannot save files.

**Acceptance.**
- History goes over the bridge with a placeholder key; the real token never reaches the page.
- Errors in the page are reported to native.

**Sources.** `src/dom/chart/ChartDom.tsx`, `src/dom/gateway/`, `scripts/patch-dom-webview.mjs` (the
navigation lock).

**Tests.** `src/dom/chart/chart.test.ts` ("history the chart asks for goes over the bridge with the
placeholder key", "captures and exports say the page cannot save files", "links go to native;
errors and rejections in the page are reported").

### 5.7 Chart sync (`MOB-CS`)

Feature file: `docs/bdd/chart-sync.feature`. Controller: `src/core/chartsync/controller.ts`.

#### MOB-CS-01 When chart sync applies

**Statement.** On a server whose discovery has the `chart_sync` block, a device signed in with
Charts (`read:charts`) opens its charts with the setup made on OpenAlgo web `/trading`: studies and
their settings, the chart type and settings, interval favourites and drawings. The phone follows
the first chart of the web's layout and never writes back.

**Acceptance.**
- A profile with no device sign-in, an older server, endpoints that no longer name this origin,
  or a grant without `read:charts` sends nothing and keeps its own chart.
- No request carries an API key; the token travels only as Authorization.

**Sources.** `src/core/chartsync/controller.ts`, `src/core/chartsync/project.ts`.

**Tests.** `src/core/chartsync/controller.test.ts` ("profiles and servers chart sync does not apply
to", "no request carries an API key ..."); `test/compat/chartSync.test.ts`;
`e2e/chart-sync-device.yaml`.

#### MOB-CS-02 When it syncs

**Statement.** The setup is fetched at sign-in and at each app open: a cold start, or a return
after 2 minutes or more in the background. A quicker return checks for a change but leaves the
chart on screen as it is.

**Acceptance.**
- Back after 119 s: one conditional read (a 304) and nothing applied; after 120 s: applied.
- A new revision found with a chart on screen is stored, not applied, and the line says "Chart
  setup changed on OpenAlgo web. Reopen the chart to see it."
- One sync at a time; the apply waits for the unlock.
- ETag and If-None-Match: a 304 keeps the copy; 15 s of silence is abandoned and the stored copy
  stays.

**Sources.** `src/core/chartsync/controller.ts`, `src/core/services/services.tsx`.

**Tests.** `src/core/chartsync/controller.test.ts` ("when it syncs (design 5)", "the answers
(design 6)"); `src/core/services/services.chartsync.test.ts`.

#### MOB-CS-03 Changes here are temporary

**Statement.** A study added or a line drawn on the phone lasts until the app opens again, when
the web's setup comes back; the view (scroll and zoom) is always the phone's own (`MOB-CH-04`).

**Acceptance.**
- After a change made on the phone the line shows the hint "Changes made here last until the app
  is opened again" for 4 s.
- A newer epoch drops the phone's journal; a page posted before the reset can never write over the
  new setup.

**Sources.** `src/core/chartsync/controller.ts` (the epoch), `src/dom/chart/` (the journal),
`src/features/chart/hooks/useChartSetupNote.ts`.

**Tests.** `src/core/chartsync/controller.test.ts` ("the reset behind the epoch (design 10)");
`src/dom/chart/chart.test.ts` ("with a chart sync setup"); `src/features/chart/setupNote.test.tsx`.

#### MOB-CS-04 The chart setup line and sheet

**Statement.** The last row of More states where the chart setup comes from, or why it does not;
a tap opens a sheet that explains and lists what the phone left out and why.

**Acceptance.**

| State | Line |
|---|---|
| Synced | "Chart setup comes from OpenAlgo web" (with the time it was fetched, in IST) |
| Waiting (offline, no copy yet) | "Chart setup from OpenAlgo web will appear when OpenAlgo can be reached" |
| Nothing saved on the web | "Open the chart on OpenAlgo web once to bring its setup here" |
| Changed on the web | "Chart setup changed on OpenAlgo web. Reopen the chart to see it." |
| Signed in without Charts | "This device was not allowed to read charts. Sign it out and sign it in again with Charts ticked." |
| A newer envelope | "Update the app to use your chart setup from OpenAlgo web" |

- The sheet: "Studies, drawings and chart settings come from OpenAlgo web each time the app opens.
  Changes made here last until the app is opened again." then "Not available on this phone:" and
  each dropped study with its reason (for example "(not supported on this phone yet)" for a custom
  JavaScript indicator).
- Off: no line at all. At 360 dp and font 1.3 the line is one ellipsized line with 44 dp targets.
- No line opens a sign-in.

**Sources.** `src/features/chart/hooks/useChartSetupNote.ts` (`SETUP_COPY`),
`src/features/chart/components/ChartSetupNote.tsx`, `src/features/chart/components/ChartSetupSheet.tsx`.

**Tests.** `src/features/chart/setupNote.test.tsx`; `e2e/chart-sync-device.yaml`
(`chart-setup-note`, the sheet).

#### MOB-CS-05 OpenScript and custom JavaScript

**Statement.** OpenScript studies from the web load on the phone; custom JavaScript indicators are
listed as "not supported on this phone yet". While a page lists one, BUY and SELL from the bar
open the ticket even with one-tap on, and links from the chart are refused.

**Acceptance.**
- `readModule` serves only a hash the setup lists for that kind, and only intact.
- A marked page with one-tap on opens the ticket and places nothing.

**Sources.** `src/core/chartsync/controller.ts`, `src/features/chart/hooks/useOneTap.ts`.

**Tests.** `src/core/chartsync/controller.customjs.test.ts`; `src/features/chart/screen.test.tsx`
("a listed indicator module marks the page before its init ..."); `src/features/chart/intents.test.tsx`
("custom code on the chart page").

#### MOB-CS-06 Before-sync copy and sign-out

**Statement.** At the first sign-in with sync, the phone's own chart records are kept in a
before-sync copy that Backup offers; a sign-out deletes the synced folders.

**Acceptance.** Backup shows "Chart setup from before OpenAlgo web sync" only when that copy exists.

**Sources.** `src/core/chartsync/controller.ts`, `src/features/backup/screens/BackupScreen.tsx`.

**Tests.** `src/core/chartsync/controller.test.ts` ("the sign-in import ...", "sign-out and
dispose"); `src/features/backup/backup.test.tsx` ("chart sync (design 7.4, 12.5)").

### 5.8 Option chain (`MOB-OC`)

Feature file: `docs/bdd/option-chain.feature`. Route: `src/app/(app)/optionchain/`. Screen:
`src/features/optionchain/`.

#### MOB-OC-01 The chain

**Statement.** A native option chain opens on NIFTY (NFO), the nearest expiry, 21 rows with the ATM
strike in view, CALLS and PUTS named over their halves, OI bars and the largest OI in bold.

**Acceptance.**
- One live spot marks ATM (in the accent colour) and shades the in-the-money side.
- An expiry sheet and a strike-count sheet (5, 10, 15, 20 or 25 strikes each side, 10 by
  default); ±25 strikes is 51 rows and at most 103 symbols held.
- An underlying picker searches ("BANK" offers BANKNIFTY).
- Switching expiry twice fast renders only the last reply.
- First load is a skeleton; a failed read offers Try again; an empty chain says what to do; a
  failed refresh keeps the rows and says when it failed.
- `/optionchain/NSE_INDEX%3ANIFTY` and `/tools/optionchain?u=NFO%3ANIFTY` render the same chain.
- One mode badge, in the header.

**Sources.** `src/features/optionchain/screens/OptionChainScreen.tsx`,
`src/features/optionchain/model.ts`.

**Tests.** `src/features/optionchain/optionchain.test.tsx` ("the screen", "the underlying picker",
"links into the chain"); `e2e/optionchain-analyzer.yaml`.

#### MOB-OC-02 Greeks

**Statement.** A Greeks view shows IV and delta per side, and chips switch to gamma and vega (two
at a time) or theta.

**Acceptance.** A server without server-side Greeks still shows them, computed on the phone.

**Sources.** `src/features/optionchain/`, `src/core/capabilities/gates.ts` (`optionchainGreeks`).

**Tests.** `src/features/optionchain/optionchain.test.tsx` ("Greeks view shows IV and delta per
side ...", "the Greek chips switch to gamma and vega, two at a time").

#### MOB-OC-03 Refresh

**Statement.** On the live feed the chain refreshes every 30 s and holds the visible legs at depth;
in polling mode every 5 s at home and 10 s on a tunnel; hidden, never.

**Acceptance.** Legs are released on blur; a moving LTP flashes at most once per 400 ms, and never
under reduced motion.

**Sources.** `src/features/optionchain/`, `src/core/realtime/polling.ts`.

**Tests.** `src/features/optionchain/optionchain.test.tsx` ("live: optionchain every 30 s; polling
home 5 s, tunnel 10 s; hidden: none (RF 3)", "legs are held at Depth while active and all released
on blur"); `test/compat/optionChainLive.test.ts`.

#### MOB-OC-04 A leg

**Statement.** Tapping a strike's CE or PE opens a leg sheet with a lots stepper (1 lot to start),
BUY and SELL, Chart and Depth; BUY opens a LIMIT ticket at the ask (SELL at the bid, the LTP when
that side of the book is empty, and no price when nothing is priced) for those lots, in units.

**Acceptance.** A view-only phone shows the reason and disables BUY and SELL.

**Sources.** `src/features/optionchain/model.ts` (`legTicket`), `src/features/optionchain/components/`.

**Tests.** `src/features/optionchain/optionchain.test.tsx` ("legTicket: ...", "tapping a CE opens
the leg sheet ...", "a view-only phone ..."); `e2e/optionchain-analyzer.yaml` (an ATM leg BUY
reviewed in ANALYZE).

### 5.9 Market depth (`MOB-MD`)

Feature file: `docs/bdd/market-depth.feature`. Route: `src/app/(app)/depth/`. Screen:
`src/features/depth/screens/DepthScreen.tsx`.

#### MOB-MD-01 The ladder

**Statement.** Market depth shows bids and offers with price, orders and quantity per level, a
share bar under each level, and a header with LTP, change, O/H/L, prev close, volume, the totals
and OI on a derivative exchange.

**Acceptance.**
- Heads read Bid, Orders, Qty and Offer, Orders, Qty.
- Each column is as wide as its widest figure and never narrows as prices tick; figures shrink to
  fit, never under 9 dp; every column shows.
- A skeleton until the first book; a book that does not come in time while the feed is not live is
  an error with a retry.

**Sources.** `src/features/depth/components/Ladder.tsx`, `src/features/depth/components/ladderFit.ts`,
`src/features/depth/hooks/useDepthBook.ts`.

**Tests.** `src/features/depth/depth.test.tsx` ("ladder", "header", "a book that does not come
(design 7.11)"); `src/features/depth/components/ladderFit.test.ts`;
`src/features/depth/components/Ladder.fit.test.tsx`.

#### MOB-MD-02 Orders from depth

**Statement.** Tapping a bid opens a SELL LIMIT ticket at its price, an ask a BUY LIMIT; BUY and
SELL open a ticket at LIMIT on the LTP.

**Acceptance.** While the broker is logged out the broker banner shows and nothing opens.

**Sources.** `src/features/depth/screens/DepthScreen.tsx`.

**Tests.** `src/features/depth/depth.test.tsx` ("a bid opens SELL LIMIT at its price; an ask BUY
LIMIT", "logged out: ..."); `e2e/trading-analyzer.yaml` (depth into a ticket).

#### MOB-MD-03 Deeper levels

**Statement.** Where the broker's feed serves 20 levels on that exchange, a switch offers 5 or 20;
choosing 20 subscribes depth 20. The app confirms the feed delivers it, and otherwise goes back to
5 for that broker and exchange for the session.

**Acceptance.**
- A broker with 5 levels only shows no switch; polling hides the switch and says deeper levels
  need the live feed.
- The feed dropping after 20 was chosen goes back to 5, and 20 returns with it.
- A thin 20-level book does not downgrade; two 5-level ticks after the subscribe do.
- No broker offers 30 levels in 0.6.0.

**Sources.** `src/market/instruments/depthSupport.ts`, `src/features/depth/hooks/useDepthBook.ts`.

**Tests.** `src/features/depth/depth.test.tsx` ("levels switch", "confirming deeper levels (ruling
10)"); `e2e/depth-levels.yaml` (a 20-level switch on a mock broker profile).

### 5.10 Order ticket and review (`MOB-OT`)

Feature file: `docs/bdd/order-ticket.feature`. Routes: `src/app/(app)/order/`. Screen:
`src/features/order/screens/TicketScreen.tsx`; rules: `src/market/orders/ticket.ts`.

#### MOB-OT-01 The ticket

**Statement.** The order ticket has two steps, edit and review. Edit takes the side, product,
type (LIMIT, MARKET, SL, SL-M), quantity (or lots), price and trigger price as the type needs; the
head carries the side in its colour (a 4 dp rule and the side's word, BUY blue, SELL orange), with
the header's chips, the mode plate among them, under it.

**Acceptance.**
- A link with no type opens on LIMIT at the last price on the tick; with no price yet, review waits
  and the first quote fills the price; a price the trader typed stays.
- MARKET is one tap away and sends no price; a link that names MARKET keeps it.
- Prices snap to the tick on blur; a decimal comma is the decimal point, never a group.
- Derivatives take lots and show the units; their products are MIS and NRML; cash takes CNC and
  MIS.
- Field errors: "Enter a quantity of at least 1.", "Enter a price above 0.", "Enter a trigger price
  above 0.", "{product} isn't available on {exchange}."
- An index or an unknown symbol shows only its issue; params that do not parse show that the link
  is incomplete; metadata that cannot be read is an error with a retry.
- While the broker is logged out the banner shows and Review is disabled.

**Sources.** `src/features/order/screens/TicketScreen.tsx`,
`src/features/order/components/TicketForm.tsx`, `src/market/orders/ticket.ts`.

**Tests.** `src/features/order/ticket.test.tsx` ("edit", "the head, the chips and Review", "the
LIMIT default (controller follow-up 4)"); `src/market/orders/ticket.test.ts`;
`e2e/trading-analyzer.yaml` (an ITC LIMIT buy).

#### MOB-OT-02 Margin preview

**Statement.** The ticket shows the margin the order needs beside the funds available, from
`/api/v1/margin`, debounced.

**Acceptance.**
- Three edits within 600 ms make one call.
- Funds that cannot be read leave the required margin alone, never a guess.
- A CNC sell says "A CNC sell delivers shares you hold, so it needs no margin."; a zero margin on
  any other order is not shown.
- After a 501 there are no more margin calls that session; another error hides the line quietly.

**Sources.** `src/features/order/components/TicketForm.tsx` (`CNC_SELL_MARGIN`),
`src/features/order/hooks/`.

**Tests.** `src/features/order/ticket.test.tsx` ("margin preview").

#### MOB-OT-03 Review, then send

**Statement.** "Review {side}" opens the review step: the mode plate, a one-line summary of what
will be sent, a split line when it splits, and "Place {side} order" and Back. Nothing is sent
before the confirm.

**Acceptance.**
- Back returns to edit with the ticket as it was.
- A placed order shows its id; an ANALYZE reply carries the sandbox mark ("Analyzer (sandbox)");
  the result shows a green tick, or the error mark in red when the broker rejected it ("Rejected by
  the broker. See the order book for the reason.").
- A stop the last price has crossed since the review goes back to edit, unsent ("The price moved
  since the review. The order was not sent.").
- A refusal shows the server's message back on the edit step.
- Ticket orders carry the strategy tag `mobile`; chart tickets `mobile-chart`.
- An order event for the placed order reads its status at once.

**Sources.** `src/features/order/components/ReviewStep.tsx`,
`src/features/order/components/ResultView.tsx`, `src/market/orders/submit.ts`,
`src/market/orders/placedStatus.ts`.

**Tests.** `src/features/order/ticket.test.tsx` ("review and send");
`src/features/order/components/ResultView.mark.test.tsx`; `test/compat/trading.test.ts`;
`e2e/trading-analyzer.yaml`; `e2e/chart-analyzer.yaml`.

#### MOB-OT-04 Freeze-quantity splits

**Statement.** An order above the instrument's freeze quantity is split as OpenAlgo's split order
service splits it: children of the largest whole number of lots within the limit, the last taking
the rest, at most 100 orders.

**Acceptance.**
- The edit step shows the split note; the review says "Sent as {n} orders: ...".
- More than 100 orders: "This needs {n} orders; OpenAlgo splits into 100 at most. Reduce the
  quantity." and nothing goes.
- A server known to lack `splitorder`: "Above the freeze limit of {n}. Reduce the quantity."
- A split timeout reconciles each child against the order book.

**Sources.** `src/market/orders/ticket.ts` (`planOrder`), `src/features/order/components/SplitResult.tsx`.

**Tests.** `src/features/order/ticket.test.tsx` ("split orders"); `src/market/orders/ticket.test.ts`.

#### MOB-OT-05 Status unknown

**Statement.** When the reply does not say whether the order was taken (no reply, a timeout, a
502, a 500 from the server itself, or a success without an order id), the app reads the order book
to find out and never sends again.

**Acceptance.**
- "Not in the order book yet. The server may still be sending it, so check the order book before
  placing it again."
- "A matching order is in the order book, but it may be an earlier one. Check the order book before
  trying again." An identical order already in the book at review time is not reported as found.
- A book that cannot be read says so; a 500 is checked for the 17 s the book can lag.

**Sources.** `src/market/orders/result.ts`, `src/market/orders/outcome.ts`, `src/market/orders/submit.ts`.

**Tests.** `src/features/order/ticket.test.tsx` ("status unknown"); `src/market/orders/submit.test.ts`;
`test/compat/trading.test.ts` ("a 502 after the order was taken is maybe, then reconcile finds it,
with one request").

#### MOB-OT-06 The sheet while the order is out

**Statement.** The ticket is held while its order is on its way; if it goes anyway, the outcome
shows as a toast and no other ticket sends until it is known.

**Acceptance.**
- "The order is being sent. Wait for its outcome." while held; "Your order is still being sent. Its
  outcome will show here." as the toast when the sheet goes anyway; the next ticket's review says
  "An earlier order's outcome isn't known yet. This one can be sent once it is." and its confirm
  waits.
- An outcome only the toast carried shows at the next review, once.

**Sources.** `src/market/orders/useHoldSheet.ts`, `src/market/orders/useConfirmedReview.ts`,
`src/features/order/screens/TicketScreen.tsx` (`STILL_SENDING`),
`src/features/order/components/ReviewStep.tsx` (`OTHER_OUT`).

**Tests.** `src/features/order/ticket.test.tsx` ("the sheet while the order is out").

#### MOB-OT-07 Baskets

**Statement.** Multi-leg orders from Strategy Builder and Arbitrage go through one basket review
that lists every leg, warns about legging, and sends one `basketorder`.

**Acceptance.**
- The review shows the legs, the mode plate, and "The legs are sent together but fill on their own:
  one can fill without the other." (`basket-legging`), with Confirm in view without scrolling.
- The result counts legs ("Sandbox · 2 of 2 legs placed"); an unclear leg says "Unclear · check the
  order book".
- A leg expired or unknown here stops the basket: "A leg is expired or unknown here, so the basket
  cannot be sent."

**Sources.** `src/features/order/components/BasketReview.tsx`,
`src/features/order/hooks/useBasketSubmit.ts`, `src/market/orders/basket.ts`.

**Tests.** `src/features/order/basket.test.tsx`; `e2e/tools-strategy-basket.yaml`;
`e2e/arbitrage-analyzer.yaml`.

### 5.11 Order safety, across every write (`MOB-SAFE`)

Feature file: `docs/bdd/order-safety.feature`. These requirements hold for every path that writes
an order: the ticket, modify, cancel, cancel all, close one, close all, GTT, baskets, tool orders
and one-tap. The shared path is `submitOrderAction` (`src/market/orders/submit.ts`).

**How each write is confirmed** (stated exactly, since a review before every order has exceptions):

| Write | What the trader sees before anything is sent |
|---|---|
| A new order (ticket, depth, sheet, option chain, chart bar with one-tap off, price menu) | The review step with the mode plate (`MOB-OT-03`) |
| A GTT, new or modified | The GTT review with the mode plate (`MOB-GT-02`) |
| A basket (Strategy Builder, Arbitrage) | The basket review with the mode plate (`MOB-OT-07`) |
| An order a tool page asks for | The held order review, native, with the mode plate (`MOB-TL-05`) |
| Modify an order | The modify sheet's confirm, with the mode plate |
| Cancel, Cancel all, Cancel a GTT, Close a position, Close all | A native confirm titled "LIVE · ..." or "ANALYZE · ..." with the mode read just before |
| A chart BUY or SELL with one-tap trading on | **No review**: one MARKET order at once (`MOB-SAFE-09`). Off by default; turning it on asks first |

#### MOB-SAFE-01 The mode plate shows the server's mode

**Statement.** Every screen that can place an order shows the server's LIVE or ANALYZE mode as
last read, and a write is never confirmed against an unknown mode.

**Acceptance.**
- The header badge, the chart overlay, the option chain header, each tool header, Arbitrage, every
  review and confirm show it; LIVE in the danger tone, ANALYZE in the accent.
- The mode is read on each foreground and is stale after 5 s; a failed read is unknown, never
  assumed.
- One-tap with the mode unknown reads it and sends nothing; a tap after the read sends once.

**Sources.** `src/ui/StatusBadges.tsx`, `src/market/components/ModeBadge.tsx`, `src/features/account/api.ts`
(`useAnalyzer`), `src/market/orders/analyzerGate.ts`.

**Tests.** `src/ui/StatusBadges.test.tsx`; `src/features/account/account.test.tsx` ("useAnalyzer");
`src/features/chart/intents.test.tsx` ("one-tap with the mode unknown reads it and sends nothing; a
tap after the read sends once"); `e2e/gtt-analyzer.yaml`; `e2e/trading-semiauto.yaml` (the LIVE
review badge).

#### MOB-SAFE-02 The mode is read again before each write

**Statement.** Before any write goes, the app takes the server's mode from `/api/v1/analyzer`
(a reading at most 5 s old, else a fresh read, never retried, with a 5 s deadline) and sends only
if it matches the mode the trader confirmed.

**Acceptance.**
- A different mode sends nothing: a review shows again with the new mode; after a native confirm
  the app says "The server is now in {MODE} mode. Nothing was sent."
- A mode that cannot be read in time sends nothing.
- A tab's write on a row read in the other mode asks nothing and reads the books again.

**Sources.** `src/market/orders/submit.ts` (`readMode`), `src/market/orders/analyzerGate.ts`,
`src/market/orders/confirmWrite.ts` (`confirmInMode`).

**Tests.** `src/market/orders/submit.test.ts`; `src/market/orders/confirmWrite.test.ts`;
`src/features/order/ticket.test.tsx` ("the mode changed since the review: nothing is sent, and the
review shows the new mode"); `src/features/gtt/gtt.test.tsx` ("the mode read differs from the
badge: nothing is sent, and the review says so").

#### MOB-SAFE-03 A LIVE reply after an ANALYZE review is a danger notice

**Statement.** If the trader reviewed in ANALYZE but the reply carries no sandbox mark, the app
says so in the danger tone with an error haptic, never as a success.

**Acceptance.**
- The line names the write and "in LIVE mode. The server switched to LIVE after your review."
  (for example "This order was placed in LIVE mode. ...").
- The next review reads the mode again.
- A reply that names no mode (a Semi-Auto queue, a success without an id) proves nothing and raises
  no notice; a success without an id is checked against the books (`MOB-OT-05`).

**Sources.** `src/market/orders/submit.ts` (`SENT_LIVE`), `src/market/orders/result.ts`.

**Tests.** `src/features/order/ticket.test.tsx` ("reviewed as ANALYZE, placed LIVE: the danger
notice, the error haptic, and the next review reads the mode again");
`src/features/orders/orders.test.tsx` ("confirmed as ANALYZE, cancelled LIVE ...");
`src/features/portfolio/portfolio.test.tsx` ("confirmed as ANALYZE, closed LIVE: the danger
notice, never a success"); `src/features/chart/intents.test.tsx` ("one-tap answered LIVE after an
ANALYZE badge sets the live notice").

#### MOB-SAFE-04 The one-time Live order notice

**Statement.** The first LIVE write that can open risk (place, split, modify, close one, close all,
GTT place, GTT modify, basket; never a cancel) shows "Live order": "This order goes to your broker
and uses real money. Most individual traders in equity F&O lose money (SEBI studies). Only trade
what you can afford to lose." with "I understand" and Cancel, once per install.

**Acceptance.**
- Cancel sends nothing and the review stays as it was; a double tap during the notice sends once.
- After "I understand" the mode is read again before the write.
- Never in ANALYZE. The acknowledgement survives a restart.

**Sources.** `src/market/orders/liveRisk.ts` (`LIVE_RISK_COPY`), `src/market/orders/submit.ts`
(`RISK_KINDS`), `src/market/components/LiveRiskNotice.tsx`.

**Tests.** `src/market/orders/liveRisk.test.ts`; `src/market/orders/submit.test.ts` ("every write
that can open or change a position asks; a cancellation does not"); `src/features/order/ticket.test.tsx`
("the one-time live notice (controller follow-up 2)"); `src/core/config/prefs.test.ts`;
`e2e/trading-semiauto.yaml` (`live-risk-notice`, then the acknowledgement).

#### MOB-SAFE-05 Sent once, never retried

**Statement.** Every write is sent once per confirm. The HTTP layer never retries a write, a double
tap sends one request (a single-flight guard with a 120 ms cooldown), and an unknown outcome is
reconciled against the books, never re-sent.

**Acceptance.**
- A double tap on confirm sends one `placeorder` (one `placegttorder`, one close).
- Two taps on the chart bar less than 120 ms apart are one trade.
- A timeout is "status unknown", then a reconcile (`MOB-OT-05`).

**Sources.** `src/market/orders/guard.ts`, `src/market/orders/submit.ts`, `src/core/http/client.ts`.

**Tests.** `src/market/orders/guard.test.tsx`; `src/features/order/ticket.test.tsx` ("single flight:
a double tap on confirm sends one placeorder"); `src/features/chart/bar.test.tsx` ("two taps less
than 120 ms apart are one trade ..."); `src/features/chart/intents.test.tsx` ("one-tap timeout:
Status unknown, a reconcile, never a re-send"); `test/compat/trading.test.ts`.

#### MOB-SAFE-06 No biometric prompt on an order

**Statement.** A LIVE order asks no biometrics, even with biometrics enrolled (owner decision,
28 November 2026); a stored older "confirm live writes" preference is dropped.

**Sources.** `src/market/orders/submit.ts`, `src/core/config/prefs.ts`.

**Tests.** `src/features/order/ticket.test.tsx` ("owner 2026-11-28: a live order asks no biometrics,
with biometrics enrolled, and goes once"); `src/features/gtt/gtt.test.tsx` ("owner 2026-11-28: a
live GTT asks no biometrics ..."); `src/core/config/prefs.test.ts` ("owner 2026-11-28: a stored
confirmLiveWrites from an older install is dropped on read and never written back").

#### MOB-SAFE-07 Orders cannot be opened from a link

**Statement.** A link from outside the app (a deep link, a notification, another app) cannot open
an order or GTT ticket or a modify sheet; it opens the instrument sheet or the watchlist instead.

**Acceptance.** `/order/new`, `/order/{id}/modify`, `/gtt/new` and `/gtt/{id}/modify` from outside
are refused with the toast "Orders can't be opened from a link" and open the instrument the link
names (when its exchange and symbol are real ones) or the watchlist; a link that hides an order
route in another form (an encoded, wrapped or `/chart/../order/new` path) is refused the same way.
Inside the app, `router.push` still opens the ticket.

**Sources.** `src/app/+native-intent.tsx`, `src/market/linkGuard.ts`.

**Tests.** `src/market/linkGuard.test.ts`; `test/app/nativeIntent.test.tsx`.

#### MOB-SAFE-08 Positions are not closed twice

**Statement.** Close one refuses, with no confirm and nothing sent, while an order on the closing
side (a protective stop included) is working, or while the order book cannot be read to rule one
out.

**Acceptance.** The line names the working order. Orders that do not close it (the other side,
another product, a filled one) do not hold it.

**Sources.** `src/features/portfolio/hooks/usePositionWrites.ts`, `src/market/books/`.

**Tests.** `src/features/portfolio/portfolio.test.tsx` ("an order working on the closing side: no
confirm and nothing sent; the line names that order", "a protective stop on the closing side holds
it too", "the order book cannot be read: no confirm and nothing sent ...").

#### MOB-SAFE-09 One-tap chart trading is off until turned on

**Statement.** One-tap trading is off by default. Turning it on in Account → One-tap trading asks
"Turn on one-tap trading?" with the warning "BUY and SELL on the chart will send a MARKET order at
once, with no review, in the segment's product and quantity set here." While it is on, BUY and SELL
in the chart's bar each place one MARKET order with the strategy tag `mobile-chart`.

**Acceptance.**
- The chart overlay shows a One-tap chip with the product while it is on.
- Per segment: equity (NSE, BSE; CNC or MIS; shares), F&O (NFO, BFO), currency (CDS, BCD),
  commodity (MCX, NCO, NCDEX) and crypto (CRYPTO), each NRML or MIS in lots; defaults CNC (equity)
  or NRML with quantity 1; quantities 1 to 9,999.
- The mode is read before each one-tap; a tap during the send is ignored.
- Above the freeze quantity, on an index, with the broker logged out or the IP banned, while the
  mode is not known yet, or while another order's outcome is not known yet, it sends nothing and
  says why.
- The first LIVE one-tap asks the Live order notice (`MOB-SAFE-04`).
- A trade intent from the chart page itself never places; only the native bar does. A page with a
  custom JavaScript indicator opens the ticket instead.
- A view-only phone cannot turn it on.

**Sources.** `src/market/orders/oneTap.ts`, `src/features/chart/hooks/useOneTap.ts`,
`src/features/account/screens/OneTapScreen.tsx`, `src/core/config/prefs.ts` (`chartOneTap`).

**Tests.** `src/market/orders/oneTap.test.ts`; `src/features/chart/intents.test.tsx` ("one-tap");
`src/features/account/account.test.tsx` ("one-tap is off by default and turning it on asks with the
warning", "a view-only phone cannot turn one-tap on ..."); `src/features/chart/screen.test.tsx`
("with one-tap on, SELL from the bar places one MARKET order; a page marked custom code opens the
ticket instead (RF 3)"); `src/core/config/prefs.test.ts` ("defaults"); `e2e/account-onetap.yaml`
opens the One-tap trading screen and its F&O defaults and switches nothing on (it does not assert
the switch's state or the confirm).

#### MOB-SAFE-10 View only

**Statement.** A device signed in without Trading is view only, decided in one place: every order
control is disabled with the reason "View only: this phone was signed in without Trading. Sign in
again with Trading ticked to trade.", and the header shows "View only".

**Acceptance.**
- Disabled with the reason: the sheet's BUY, SELL and Create GTT; the ticket's Review; the depth
  ladder's levels; Modify, Cancel and Cancel all, and the modify sheet's Modify order; the GTT
  segment's Create GTT, Modify and Cancel; Close, Add and Close all; Sell and Add on holdings; the
  option chain leg; Arbitrage's Review spread; the basket review's Place; Review GTT; the one-tap
  switch.
- No order request is sent at all; a phone that may trade shows no reason.

**Sources.** `src/market/tradeAccess.ts` (`VIEW_ONLY_REASON`), `src/core/auth/scopes.ts`.

**Tests.** `test/compat/deviceSignIn.test.ts` ("a view-only phone (Trading not ticked) sends no order
request at all"); `src/features/instrument/instrument.test.tsx`; `src/features/order/ticket.test.tsx`;
`src/features/orders/orders.test.tsx`; `src/features/portfolio/portfolio.test.tsx`;
`src/features/gtt/gtt.test.tsx`; `src/features/optionchain/optionchain.test.tsx`;
`src/features/arbitrage/arbitrage.test.tsx`; `src/market/orders/deviceSignIn.test.ts`.

#### MOB-SAFE-11 A rejected order is never shown as placed

**Statement.** An order the broker accepted and then rejected is said in the danger tone, also for
one-tap.

**Acceptance.** After "Order placed" the app follows the order id in the order book (after 1.5,
3 and 6 s, and at once on its order event); a rejection plays the error haptic and says "Rejected
by the broker. See the order book for the reason.": on the ticket's result in the loss colour beside
the error mark, on one-tap's chart line in the danger tone after what the order was.

**Sources.** `src/market/orders/placedStatus.ts` (`followPlaced`, `PLACED_REJECTED`),
`src/features/order/components/ResultView.tsx`, `src/features/chart/hooks/useOneTap.ts`.

**Tests.** `src/features/order/ticket.test.tsx` ("after "Order placed" the book says what became of
it: a broker rejection in danger", "an order event for the placed order reads its status at once");
`src/features/order/components/ResultView.mark.test.tsx`; `src/features/chart/intents.test.tsx` ("a
placed one-tap order the broker then rejects is said in danger, never left as placed").

#### MOB-SAFE-12 Semi-Auto

**Statement.** When the account uses Semi-Auto orders, a queued order, basket or GTT shows "Queued
for approval in the web Action Center" with "Open Action Center" (the toast, once its sheet has
gone, says "Order queued in the web Action Center", "Basket queued in the web Action Center" or
"GTT queued in the web Action Center"). A write the server refuses for Semi-Auto shows the
server's reason: with its own "Open Action Center" link on Orders, Portfolio, the chart, the modify
sheet, the GTT form and the basket review, and as the error on the order ticket's edit step. Once
Semi-Auto has been seen, a standing banner on Orders, Portfolio and the chart says "Orders need
approval in the web Action Center", with "Open Action Center".

**Acceptance.** Never retried; Account shows "Mode switching is off because this account uses
Semi-Auto orders. Change the mode on the web."

**Sources.** `src/market/components/SessionBanners.tsx` (`QUEUED_COPY`, `SEMI_AUTO_COPY`),
`src/features/order/components/ResultView.tsx`, `src/market/orders/result.ts`,
`src/features/account/screens/AccountScreen.tsx`.

**Tests.** `src/features/order/ticket.test.tsx` ("Semi-Auto"); `src/features/orders/orders.test.tsx`
("a Semi-Auto 403 shows the server reason and the Action Center link"); `src/market/components/components.test.tsx`
("SemiAutoBanner"); `e2e/trading-semiauto.yaml` (`open-action-center`, `banner-semi-auto`).

#### MOB-SAFE-13 Rate-limited and blocked writes fail fast

**Statement.** A write on an endpoint the server has rate-limited is refused at once with nothing
sent; while the IP is banned or the sign-in has ended, the scheduler refuses every request, writes
included. While the broker is logged out nothing halts the scheduler: the order controls are
disabled (`useBrokerBlocked`) and one-tap sends nothing, so no write goes.

**Sources.** `src/core/http/scheduler.ts`, `src/core/services/services.tsx`,
`src/market/session.tsx` (`useBrokerBlocked`).

**Tests.** `src/core/http/scheduler.test.ts`; `src/core/services/services.test.ts`;
`src/features/instrument/instrument.test.tsx` ("BUY and SELL are disabled while the broker is
logged out"); `src/features/chart/intents.test.tsx` ("one-tap while the broker is logged out sends
nothing and says why").

### 5.12 GTT (`MOB-GT`)

Feature file: `docs/bdd/gtt.feature`. Routes: `src/app/(app)/gtt/`. Screen:
`src/features/gtt/screens/GttTicketScreen.tsx`; rules: `src/market/gtt/`.

#### MOB-GT-01 Where GTT is offered

**Statement.** Create GTT shows only where the server serves GTT for this broker in this mode:
support is learned per broker and mode and kept with the profile.

**Acceptance.**
- Hidden while support is not known, where the broker has no GTT, and for an index ("Indices have
  no GTT").
- A server below the GTT floors names the version ("GTT needs OpenAlgo 2.0.0.8"; in the analyzer
  2.0.1.9).
- Diagnostics shows GTT support, settled by one read of the GTT book.

**Sources.** `src/market/gtt/support.ts`.

**Tests.** `src/market/gtt/support.test.ts`; `src/features/order/ticket.test.tsx` ("Create GTT");
`src/features/instrument/instrument.test.tsx` ("Create GTT"); `src/features/account/account.test.tsx`
("shows GTT support, which one read of the GTT book settles while it is open").

#### MOB-GT-02 Single and OCO GTT

**Statement.** The GTT ticket creates a SINGLE (one trigger and limit price) or an OCO (a stop-loss
trigger and limit and a target trigger and limit), reviews it with the mode plate and sends one
`placegttorder`.

**Acceptance.**
- SINGLE BUY of 1 by default; each mistake shows under its field once the field is left; OCO
  triggers out of order show under the target.
- A GTT goes as CNC on cash and NRML on a derivative; MIS is never sent.
- An LTP that crosses the trigger during the review sends nothing ("The price moved since the
  review. The GTT was not sent.").
- A double tap sends one; the result leads to the GTT list.
- Status unknown reads the GTT book and never sends again.

**Sources.** `src/features/gtt/components/GttForm.tsx`, `src/features/gtt/components/GttReview.tsx`,
`src/features/gtt/components/GttResultView.tsx`, `src/market/gtt/ticket.ts`.

**Tests.** `src/features/gtt/gtt.test.tsx` ("edit", "review and send", "status unknown");
`src/market/gtt/ticket.test.ts`; `test/compat/gtt.test.ts`; `e2e/gtt-analyzer.yaml` (a SELL GTT
reviewed in ANALYZE, listed active, cancelled).

#### MOB-GT-03 Modify and cancel

**Statement.** An active GTT can be modified (its type and side fixed) or cancelled from the GTT
segment.

**Acceptance.**
- A GTT no longer in the book, or no longer active, cannot be modified ("Only an active GTT can be
  modified.").
- A 404 (the GTT fired meanwhile) reads the GTT book again.
- A modify keeps the row's product.

**Sources.** `src/features/gtt/screens/GttTicketScreen.tsx`, `src/features/orders/`.

**Tests.** `src/features/gtt/gtt.test.tsx` ("modify"); `e2e/gtt-analyzer.yaml`.

### 5.13 Orders and trades (`MOB-OB`)

Feature file: `docs/bdd/orders.feature`. Route: `src/app/(app)/(tabs)/orders.tsx`. Screen:
`src/features/orders/`.

#### MOB-OB-01 The books

**Statement.** The Orders tab has segments Open, All orders, Trades and GTT. Open lists working
orders; All lists every order newest first, with the statistics in the header; Trades lists the
trade book.

**Acceptance.**
- Each status in its own colour; a derivative quantity in lots when the instrument is known.
- A row without an order id is dropped and counted; a missing price shows "--".
- Empty states say what shows there and give a next step; a book that cannot be read is an error
  with a retry.
- A tapped row shows its details: order id, filled of total and the average price.
- Refresh: an order event refetches the order book once after 500 ms; without a live order stream
  a working book polls every 5 s and an idle one every 30 s; five times slower with the market
  closed; a hidden screen reads nothing.
- While the broker is logged out the rows are dimmed under the stale note and no order book call is
  made.
- The book also opens as its own screen (`/orderbook`, a tool page's or a basket's "View in order
  book"), on the linked segment, with one mode badge and its own broker banner.

**Sources.** `src/features/orders/screens/OrdersScreen.tsx`,
`src/features/orders/screens/OrderBookScreen.tsx`, `src/app/(app)/orderbook.tsx`,
`src/market/books/queries.ts`, `src/market/books/policy.ts`.

**Tests.** `src/features/orders/orders.test.tsx` ("the books", "logged out", "order events");
`src/market/books/queries.test.tsx`; `src/market/books/policy.test.ts`.

#### MOB-OB-02 Modify, cancel and cancel all

**Statement.** A working row has Modify and Cancel; Open has Cancel all. Cancel and Cancel all ask a
mode-titled native confirm; Modify opens the modify sheet.

**Acceptance.**
- Cancel all names the count ("with 2 open orders the confirm names 2") and is hidden with no open
  orders.
- A 502 reads the order book to report the new status; never sent again.
- Modify sends all fields; a 400 keeps the sheet open with the message.
- A chart cancel sends `mobile-chart`; the tab keeps `mobile`.

**Sources.** `src/features/orders/screens/ModifySheet.tsx`, `src/market/orders/confirmWrite.ts`.

**Tests.** `src/features/orders/orders.test.tsx` ("row actions", "cancel", "cancel all", "modify",
"from the chart"); `test/compat/trading.test.ts` ("LIMIT is open; modify sends all fields and changes
the price; cancel cancels"); `e2e/trading-analyzer.yaml` (modify, cancel).

#### MOB-OB-03 The GTT segment

**Statement.** Where GTT is served, the GTT segment lists the GTT book, each row with its status,
triggers and legs; opening the segment reads it once.

**Sources.** `src/features/orders/`, `src/market/gtt/`.

**Tests.** `src/features/orders/orders.test.tsx` ("the GTT segment"); `e2e/gtt-analyzer.yaml`.

### 5.14 Positions, holdings and funds (`MOB-PF`)

Feature file: `docs/bdd/portfolio.feature`. Route: `src/app/(app)/(tabs)/portfolio.tsx`. Screen:
`src/features/portfolio/`.

#### MOB-PF-01 Positions

**Statement.** Positions lists each position with its P&L at the live price (green or red) and the
total; a row opens its sheet with Add, Close and Chart.

**Acceptance.**
- A tick updates the row and the total with no refetch; positions are read every 5 s in polling
  mode.
- A closed row has no Close or Add, and with nothing open there is no Close all.
- A row without a symbol is dropped and counted.

**Sources.** `src/features/portfolio/components/PositionRow.tsx`,
`src/features/portfolio/components/RowSheets.tsx`.

**Tests.** `src/features/portfolio/portfolio.test.tsx` ("positions").

#### MOB-PF-02 Close one and close all

**Statement.** Close sends one smart order at market for the row's product, behind a mode-titled
confirm that names the position; Close all, in the positions summary's More sheet, is the server's
square-off of every open position, behind a confirm that names the count.

**Acceptance.**
- Refused while an exit is working (`MOB-SAFE-08`).
- The first LIVE close asks the Live order notice after the confirm.
- A 500 or 502 is checked against the position book: closed, still open with a closing order
  working, or still open; a flat reply says so; a rejected close says what is still open.
- An ANALYZE outcome carries the sandbox mark ("Sandbox · Position is closed" in the e2e flow).

**Sources.** `src/features/portfolio/hooks/usePositionWrites.ts`, `src/market/orders/submit.ts`.

**Tests.** `src/features/portfolio/portfolio.test.tsx` ("close one", "close all");
`e2e/trading-analyzer.yaml` (close a position).

#### MOB-PF-03 Holdings

**Statement.** Holdings shows the statistics and each holding with P&L and P&L % at the live price,
with Sell and Add.

**Acceptance.** A view-only phone disables Sell and Add with the reason; Chart still opens. The
statistics include the day's P&L, the sum of each holding's quantity times its change on the day,
shown as "--" until every holding's change is known.

**Sources.** `src/features/portfolio/components/HoldingRow.tsx`.

**Tests.** `src/features/portfolio/portfolio.test.tsx` ("holdings"); `e2e/trading-analyzer.yaml` (sell
a holding).

#### MOB-PF-04 Funds

**Statement.** Funds shows the available margin as the headline, then Used margin, Collateral, Unrealised M2M and
Realised M2M, with when they were read in IST.

**Acceptance.** Refetched every 60 s while visible; stale funds keep every figure under the stale
note; "The funds can't be read right now." when blocked.

**Sources.** `src/features/portfolio/components/FundsView.tsx`.

**Tests.** `src/features/portfolio/portfolio.test.tsx` ("funds").

### 5.15 Tools (`MOB-TL`)

Feature file: `docs/bdd/tools.feature`. Routes: `src/app/(app)/(tabs)/tools.tsx`,
`src/app/(app)/tools/`. Screens: `src/features/tools/`; pages: `src/dom/tools/`, `src/dom/routes/`;
gateway: `src/dom/gateway/`.

#### MOB-TL-01 The Tools tab

**Statement.** The Tools tab lists 18 tools in three groups, each with its own two-letter mark and a
line of what it does on the phone. Option Chain and Arbitrage are native screens; the other 16 are
OpenAlgo web's own tool pages at the commit pinned in `openalgo.ref`.

| Group | Tools |
|---|---|
| Option chain & trading | Option Chain (native), Arbitrage (native), Strategy Builder, Strategy Portfolio |
| Options analytics | OI Tracker, OI Range, Max Pain, IV Smile, GEX Dashboard, Gamma Density, Strike Profile, Vol Surface, Option Greeks, Straddle Chart |
| Portfolio & research | Portfolio Backtester, SIP Backtester, Portfolio Analyzer, Sector Rotation |

**Acceptance.**
- Every tool is in exactly one group, Option Chain first; all 18 open; none is "later".
- A tool whose feature the server lacks shows why and never opens: Portfolio Backtester, SIP
  Backtester and Portfolio Analyzer need OpenAlgo 2.0.1.8 (`portfolioTools`), Sector Rotation 2.0.3.0
  (`sectorRotation`); a server new enough but missing the endpoint says what is missing.
- OI Profile and Straddle PnL are not offered (section 8).

**Sources.** `src/features/tools/model.ts` (`TOOL_BUILD`, `TOOL_GROUPS`, `tileState`),
`src/features/tools/tiles.ts` (`TILE_COPY`), `src/market/tools/registry.ts`.

**Tests.** `src/features/tools/tools.test.tsx` ("the Tools tab", "the Tools tab on OpenAlgo
Desktop").

#### MOB-TL-02 A tool page

**Statement.** A tool opens in a WebView under a native header with the tool's name, the mode plate
and a subtitle that says when it last updated. The page computes its figures on the phone from
`/api/v1` data, as the web computes them.

**Acceptance.**
- A skeleton shaped like the page until the first figures; after 20 s "The tool didn't load." with
  Reload; a WebView the system closed shows "The tool was closed to free memory." with Reload.
- A release page that reports no Content Security Policy in force is not shown.
- The subtitle: updating, then updated at the server time; a failure says why and how to retry.
- One mode badge, in the header.
- Back asks the page first; leaving while a backtest runs asks "Stop the backtest?" ("It is still
  running. Leaving stops it.").
- A tool streams at most 120 contracts; past that: "Live prices paused for {n} contracts: a tool
  streams at most 120."
- Hidden behind another screen, a tool reads nothing; identical requests waiting while hidden
  become one call on focus.

**Sources.** `src/features/tools/screens/ToolScreen.tsx`, `src/features/tools/model.ts`,
`src/dom/gateway/toolRoutes.ts`, `src/dom/gateway/wsEmulation.ts` (`MAX_TOOL_SYMBOLS`).

**Tests.** `src/features/tools/tools.test.tsx` ("the tool screen", "back", "the gateway", "plan F
tools"); `src/dom/routes/routes.golden.test.ts`; `src/dom/routes/routesF.golden.test.ts`;
`test/compat/toolPages.test.tsx`; `test/compat/toolPagesF.test.tsx`; `e2e/tools-maxpain.yaml`
(an on-device figure, `tool-csp` violations 0).

#### MOB-TL-03 What a tool page may reach

**Statement.** Each tool page reaches only its own allowlisted routes through the native gateway.
It never holds the token: requests carry a placeholder key that the gateway drops. It cannot reach
Remote MCP, OAuth or discovery, cannot switch the analyzer or log out, and can place an order only
through the held review (`MOB-TL-05`).

**Acceptance.**
- Max Pain allows its three routes and refuses `/api/v1/placeorder` except through the held path.
- A pass-through POST loses the placeholder key and returns the server's body unchanged; a body
  that is not an object or is over 200,000 characters is refused unsent.
- `analyzer-toggle` and `/auth/logout` are refused with a JSON 403.
- A page may save a file (a tearsheet as HTML) through the share sheet; a chart intent is refused.

**Sources.** `src/dom/gateway/toolAllowlist.ts`, `src/dom/gateway/toolRoutes.ts`, `src/dom/gateway/startupRoutes.ts`, `src/dom/gateway/requests.ts`.

**Tests.** `src/dom/gateway/tools.test.ts` ("startup calls", "allowlists", "pass-through, lookups
and downloads"); `src/features/tools/tools.test.tsx` ("a save intent writes the file and opens the
share sheet; a chart intent is refused").

#### MOB-TL-04 Simulation notice and the strategy note

**Statement.** Portfolio Backtester, SIP Backtester, Portfolio Analyzer, Strategy Builder and
Strategy Portfolio carry under the header, word for word: "Historical simulation or projection.
Past results do not guarantee future returns. Not investment advice." No other tool shows it.
Strategy Portfolio also says "Strategies saved on the OpenAlgo web don't appear here. This list is
kept on this phone and goes into Backup."

**Sources.** `src/features/tools/model.ts` (`SIM_NOTICE`, `PORTFOLIO_NOTE`, `TOOL_BUILD`
`simulation`), `src/market/strategies/store.ts`.

**Tests.** `src/features/tools/tools.test.tsx` ("the simulation caption (controller follow-up 3)",
"Strategy Portfolio shows the note ..."); `src/market/strategies/store.test.ts`.

#### MOB-TL-05 Orders from a tool go through a native review

**Statement.** A tool page's `placeorder` or `basketorder` is held by the gateway and reviewed on a
native sheet that shows the order as it goes (side, symbol, where it comes from, its terms in lots)
and the mode plate. Confirm reads the mode again and sends once. A smart order, a split or an
options multi-order from a page answers 501 at once, unsent; any other write (a modify, a cancel,
a close) is off every page's allowlist and refused with a 403.

**Acceptance.**
- An unreadable order is answered "This order couldn't be read, so it wasn't sent." and never blocks
  the next.
- Two identical held orders are two reviews; more waiting show "{n} more orders from this tool are
  waiting".
- Leaving with an unconfirmed held order answers it cancelled, never sent.
- Strategy Builder's Execute opens the basket review (`MOB-OT-07`).
- After a send, "View in order book" opens the order book as its own screen over the tool
  (`/orderbook`), so Back returns to the live tool rather than to a second tab bar.

**Sources.** `src/dom/gateway/heldWrites.ts`, `src/features/tools/components/HeldOrderSheet.tsx`.

**Tests.** `src/dom/gateway/heldWrites.test.ts`; `src/features/tools/tools.test.tsx` ("held order
review"); `e2e/tools-strategy-basket.yaml` (Short Straddle, Execute (2), basket review in ANALYZE,
"Sandbox · 2 of 2 legs placed").

#### MOB-TL-06 Charts on tool pages zoom

**Statement.** Every tool chart pinches, pans and double-taps to zoom, with zoom in, zoom out and
reset buttons at its top right; a zoom stays while live prices redraw it. Vol Surface opens as a
heatmap (Map) on a phone, with a Map | 3D switch in its header remembered on the device.

**Acceptance.**
- Two fingers zoom the x axis around them; the page never zooms; a double tap gives the whole range
  back; never narrower than a fiftieth of the range.
- A 3D scene keeps its own rotation, with no buttons.
- Another symbol or expiry opens on the page's own view.

**Sources.** `src/dom/tools/plotlyPinch.ts`, `src/dom/tools/plotlyTouch.ts`,
`src/dom/tools/phoneFigure.ts`, `src/features/tools/model.ts` (`VOL_SURFACE_MAP_BELOW`).

**Tests.** `src/dom/tools/plotlyPinch.test.ts`; `src/dom/tools/zoomKeep.test.ts`;
`src/dom/tools/volSurfacePlot.test.ts`; `src/features/tools/tools.test.tsx` ("Vol Surface: Map | 3D
in the header, Map by default on a phone, remembered on the device").

#### MOB-TL-07 Tools in polling mode

**Statement.** In polling mode a tool page's prices still update, through polls, with no live ticks.

**Sources.** `src/dom/gateway/wsEmulation.ts`, `src/core/realtime/polling.ts`.

**Tests.** `e2e/tools-polling.yaml` (ticks 0, polls 2 or more); `src/features/tools/tools.test.tsx`
("under polling the page ...").

### 5.16 Arbitrage (`MOB-AR`)

Feature file: `docs/bdd/arbitrage.feature`. Screen: `src/features/arbitrage/`.

#### MOB-AR-01 The scanner

**Statement.** Arbitrage is a native scanner of futures calendar spreads on NFO and MCX, ranked,
each row with the legs' mids, the spread % in its sign colour and the net.

**Acceptance.**
- Of about 900 contracts only the visible legs are held on the feed, never more than 200;
  scrolling releases after 2 s.
- A snapshot: two `multiquotes` calls at open, one round per 60 s while shown, none while hidden; in
  polling mode one call per 5 s for the visible rows.
- It re-ranks only at the top, idle, with no sheet open; otherwise a Re-rank pill.
- After hours with NFO closed and MCX trading it opens on MCX; with nothing quoting it says when NFO
  opens.
- The header has one mode plate and the feed state; filters take two rows.

**Sources.** `src/features/arbitrage/screens/ArbitrageScreen.tsx`, `src/features/arbitrage/`.

**Tests.** `src/features/arbitrage/arbitrage.test.tsx` ("the list (ux-bar ARB-L1..L8)", "about 900
symbols: only visible legs are held, never over 200 ...", "snapshot: ...").

#### MOB-AR-02 Trading a spread

**Statement.** A row opens a trade sheet with both legs (side, best bid and ask with sizes, quantity)
and Review spread; the review is the basket review; Confirm sends one `basketorder` with the strategy
tag `calendar_arbitrage` and shows the legging warning.

**Acceptance.**
- Prices prefill at each leg's side and read as the ticket reads them; a refusal holds Review.
- A view-only phone disables Review spread with the reason.
- Every control is a 44 dp target.

**Sources.** `src/features/arbitrage/components/TradeSheet.tsx`, `src/market/orders/basket.ts`.

**Tests.** `src/features/arbitrage/arbitrage.test.tsx` ("trade → review → confirm sends one
basketorder with strategy calendar_arbitrage; the legging warning shows", "the trade sheet (ux-bar
ARB-T1..T8)"); `e2e/arbitrage-analyzer.yaml` (a NIFTY near-next basket, "Sandbox · 2 of 2 legs
placed").

### 5.17 Account (`MOB-AC`)

Feature file: `docs/bdd/account.feature`. Route: `src/app/(app)/(tabs)/account.tsx` and
`src/app/(app)/account/`. Screen: `src/features/account/screens/AccountScreen.tsx`.

#### MOB-AC-01 The Account tab

**Statement.** Account shows, top to bottom: the server summary (address, OpenAlgo version or
OpenAlgo Desktop version, live feed state), Server settings, the sign-in group, the trading mode,
the broker, Settings (Theme, App lock, Lock after, Check for app updates on the GitHub build, Hide
content on Android), then One-tap trading, Diagnostics, Back up and restore, Lost phone, Help &
about, Privacy policy, and About (the OpenAlgo mark, the app name and version).

**Acceptance.**
- No API key row, no LIVE/ANALYZE switch and no "API key" text anywhere.
- An OpenAlgo Desktop is named so, never as a bare OpenAlgo version.
- Each row ends in a chevron; Privacy policy in an external-link icon.

**Sources.** `src/features/account/screens/AccountScreen.tsx` (`ACCOUNT_COPY`).

**Tests.** `src/features/account/account.test.tsx` ("account screen", "Account rows");
`e2e/device-account.yaml` (no "API key").

#### MOB-AC-02 This device

**Statement.** The sign-in group shows "This device", its name, "Permissions: ..." in the app's
order and "Signed in {date}" (the IST day), with one action, Sign out of this device.

**Acceptance.** A view-only device says why and what to do and lists only what it was given; the
rows wrap at font scale 1.3.

**Sources.** `src/features/account/components/SignInGroup.tsx`, `src/features/account/signIn.ts`.

**Tests.** `src/features/account/account.test.tsx` ("sign-in group (design 12.1)");
`e2e/device-account.yaml` ("Permissions: Market data · Account · Trading").

#### MOB-AC-03 Trading mode and broker

**Statement.** The trading mode line shows LIVE or "ANALYZE (sandbox)" with no switch, and says
"On a signed-in device, switch LIVE and ANALYZE on the OpenAlgo web."; once Semi-Auto has been seen
that line gives way to the Semi-Auto note. The broker line reads "Logged in", "Logged out" or "Not
checked yet"; logged out offers "Log in to your broker", which opens `{origin}/login`.

**Sources.** `src/features/account/screens/AccountScreen.tsx`, `src/features/account/signIn.ts`.

**Tests.** `src/features/account/account.test.tsx` ("trading mode (design 8.5)", "a logged-out broker
offers a login that opens {origin}/login", "the device line gives way to the Semi-Auto note ...").

#### MOB-AC-04 Theme

**Statement.** Theme is System (the phone's, falling back to dark), Dark or Light, System by default;
the choice applies at once and screen readers hear which one is chosen.

**Sources.** `src/core/config/prefs.ts` (`theme`), `src/ui/theme.tsx`, `src/ui/v3-tokens.ts`.

**Tests.** `src/ui/ui.test.tsx` ("system resolves through the device scheme and falls back to dark");
`src/features/account/account.test.tsx` ("the theme buttons tell a screen reader which one is
chosen"); `src/ui/v3-tokens.test.ts`.

#### MOB-AC-05 App lock

**Statement.** App lock is on by default. The app starts locked, with no token in memory; unlocking
prompts for biometrics or the device passcode and only then reads the sign-in. After the chosen time
in the background (1, 5 or 15 minutes; 5 by default) it locks again and drops the tokens from memory.

**Acceptance.**
- Locked at 300 s in the background, not at 299 s (5 minutes); "inactive" never locks; a clock set
  back locks (fails closed).
- A refused or failed prompt stays locked; concurrent unlocks share one prompt.
- The cover is opaque and hides what it covers from assistive technology.
- Off, or no passcode or biometrics on the phone: it opens with no prompt; Account says "Set a device
  passcode to use app lock".
- Two failed secure reads in a row make the sign-in unreadable, and the cover offers to forget it.

**Sources.** `src/core/credentials/lock.ts`, `src/ui/LockOverlay.tsx`, `src/core/config/prefs.ts`
(`appLock`, `lockAfterMs`).

**Tests.** `src/core/credentials/lock.test.ts`; `src/ui/LockOverlay.test.tsx`; `src/core/config/prefs.test.ts`.

#### MOB-AC-06 Hiding content

**Statement.** On Android, "Hide content in screenshots and recent apps" (off by default) turns on
FLAG_SECURE for the whole app, which blocks screenshots and screen recording and blanks the
recent-apps preview; on iOS, where the row is not shown, the app always blurs its app-switcher
snapshot. Nothing else hides content: no screen sets FLAG_SECURE on its own (`useSecureScreen` is
not used), so with the switch off Android shows the app in screenshots and in recent apps.

**Acceptance.**
- The switch is applied at start and whenever it changes; off is the default.
- A native failure is logged, not thrown.

**Sources.** `src/core/platform/privacy.ts` (`applyPrivacy`), `src/app/_layout.tsx`,
`src/core/config/prefs.ts` (`hideContentAndroid`), `src/features/account/screens/AccountScreen.tsx`
(`row-hide-content`, Android only).

**Tests.** `src/core/platform/privacy.test.ts`.

#### MOB-AC-07 One-tap trading page

**Statement.** Account → One-tap trading holds the "One-tap chart trading" switch ("BUY and SELL on
the chart send a MARKET order at once, with no review.") and each segment's product and quantity.
See `MOB-SAFE-09`.

**Acceptance.** Product chips and steppers are 44 px targets; the quantity rows hold at font 1.3; the
keyboard never covers a quantity.

**Sources.** `src/features/account/screens/OneTapScreen.tsx`.

**Tests.** `src/features/account/account.test.tsx`; `e2e/account-onetap.yaml` (F&O NRML in lots,
one-tap stays off).

#### MOB-AC-08 Server settings

**Statement.** Server settings changes the address of the same profile: it runs the server step and
discovery at the new address and keeps the profile id, watchlists and sign-in. "Test live feed" tests
the feed.

**Acceptance.**
- Save waits for an address that differs; a change asks first, naming the new host; Cancel changes
  nothing.
- An unreachable new address, or one below the floor with no discovery, is not saved and says so;
  an OpenAlgo Desktop without device sign-in says so with the browser address.
- `ws://` to a public host opens no socket; a different feed host needs the confirm.

**Sources.** `src/features/account/screens/ServerSettingsScreen.tsx`.

**Tests.** `src/features/account/account.test.tsx` ("server settings: what it shows and asks",
"server settings", "server settings with a sign-in (design 12.5, device-only design 3)").

#### MOB-AC-09 Diagnostics

**Statement.** Diagnostics shows a one-line verdict, then Copy diagnostics and Refresh, then the
server's features (what works on this server and why), the live feed setting, GTT support, the
device's sign-in (status, scopes, token age, failures) and the log, folded, with times in IST.

**Acceptance.** The copied report has the sign-in section and no token from the log lines; it never
shows the device's id.

**Sources.** `src/features/account/screens/DiagnosticsScreen.tsx`, `src/features/account/diagnostics.ts`,
`src/core/log/logger.ts`.

**Tests.** `src/features/account/account.test.tsx` ("diagnostics screen", "diagnostics: the screen",
"diagnostics: the sign-in (design 12.1)"); `src/features/account/diagnostics.test.ts`.

#### MOB-AC-10 Lost phone

**Statement.** Lost phone explains the one step on the web: "Sign it out on the OpenAlgo web". On
the web, Connected devices signs out the named device at once, live feed included; the API key and
other apps are not affected. "Open Connected devices" opens `{origin}/devices`; "Copy device name"
copies the name; "No web access to hand? Changing your OpenAlgo password also signs out every
device."

**Sources.** `src/features/account/screens/LostPhoneScreen.tsx`.

**Tests.** `src/features/account/account.test.tsx` ("lost phone (design 12.6, device-only design
4.2)").

#### MOB-AC-11 Sign out of this device

**Statement.** Sign out revokes the sign-in at the server ("Signs this phone out on OpenAlgo too: it
leaves Connected devices, and its live feed stops."), then signs out here: tokens deleted, the
profile id kept, watchlists kept unless the trader turns on "Also delete watchlists and saved data on
this phone" (off by default). "Back up watchlists first" shares a backup without signing out.

**Acceptance.**
- An unreachable server asks first, then offers "Sign out on this phone" and names the device to
  remove on the web's Connected devices page; a revoke that throws is treated as unreachable, never
  a silent local sign-out.
- After sign out the app returns to the server step.

**Sources.** `src/features/account/screens/SignOutScreen.tsx`, `src/core/auth/kit.ts`.

**Tests.** `src/features/account/account.test.tsx` ("sign out", "sign out backup", "sign out of this
device (design 12.4)"); `test/compat/deviceSignIn.test.ts` ("Sign out of this device: ...");
`e2e/device-account.yaml` (sign out revokes and returns to `server-url`).

#### MOB-AC-12 The update check (GitHub build)

**Statement.** The GitHub build asks GitHub Releases once a day for the latest release (one anonymous
GET with only the Accept header, a 10 s timeout) and shows "Version {x} is available" over the tabs
with View and Dismiss. "Check for app updates" (on by default; "Once a day the app asks GitHub for the
latest release. Nothing about you or your server is sent.") turns it off. The Play build never checks
and has no switch.

**Acceptance.** Equal or older versions, a dismissed version, drafts, prereleases and non `x.y.z` tags
give no notice; a link to another host falls back to the releases page; a failure records the check
time.

**Sources.** `src/core/update/check.ts` (`CHECK_EVERY_MS`, `UPDATE_TIMEOUT_MS`),
`src/features/account/update.tsx`, `src/core/platform/distribution.ts` (`hasUpdateCheck`).

**Tests.** `src/core/update/check.test.ts`; `src/features/account/account.test.tsx` ("useUpdateNotice",
"the Play build: no update setting, no stored notice, and no GitHub on Account");
`src/core/platform/distribution.test.ts`.

#### MOB-AC-13 Help & about and the privacy policy

**Statement.** Help & about starts with a contents list, then "Using the app" (five short answers:
how this phone signs in, what View only means, LIVE or ANALYZE, how to open a chart, where orders
go), then the setup help and, under About, the Before you start lines; Privacy policy opens
https://openalgo.in/privacy in the browser, in both builds.

**Sources.** `src/app/(app)/help.tsx`, `src/features/account/components/UsingTheApp.tsx`
(`USING_THE_APP`), `src/core/config/constants.ts` (`PRIVACY_POLICY_URL`).

**Tests.** `src/features/account/account.test.tsx` ("Help & about", "a browser that will not open the
privacy policy is logged, not thrown").

### 5.18 Backup and restore (`MOB-BK`)

Feature file: `docs/bdd/backup.feature`. Screen: `src/features/backup/screens/BackupScreen.tsx`;
format: `src/features/backup/format.ts`.

#### MOB-BK-01 What a backup holds

**Statement.** "A backup holds your watchlists, chart drawings and strategies. It never contains your
sign-in or server address." A backup is a JSON file (kind `openalgo-mobile-backup`, schema 2) shared
through the share sheet under an IST time name.

**Acceptance.**
- Building refuses (`BackupLeakError`) text that carries an API key field, an access, refresh or
  device code key, an `oadr_` token or a JWT-shaped string, inside chart records too.
- No server address or profile id is in the file.
- Over 2 MB the screen names what was left out.

**Sources.** `src/features/backup/format.ts`, `src/features/backup/screens/BackupScreen.tsx`.

**Tests.** `src/features/backup/format.test.ts` ("buildBackup"); `src/features/backup/backup.test.tsx`
("the screen says what a backup holds ...", "create builds the file ...", "over 2 MB the screen names
what was left out").

#### MOB-BK-02 Restore

**Statement.** Restore from a file sums the file up first; the lists stay until the trader confirms
Replace ("The lists on this phone are removed and the lists from the file take their place.") or picks
Add to my watchlists (a merge, which renames a clashing name, with no confirm).

**Acceptance.**
- A file over 2 MB, a schema 1 file or not a backup is refused ("This isn't an OpenAlgo Mobile backup
  file.", "This file is too large to be an OpenAlgo backup.").
- Limits apply on restore: 60 lists keep 50, 300 items keep 250, 21 groups keep 20; names are cut to
  30 characters; an unknown exchange is left out and counted.
- Chart records replace same-key records and keep the rest; strategies are added with new ids, and
  duplicates are skipped ("Strategies are added to yours; the ones you already have are kept.").
- A chart-write failure leaves the lists untouched.

**Sources.** `src/features/backup/format.ts` (`parseBackup`, `applyRestore`),
`src/features/backup/screens/BackupScreen.tsx`.

**Tests.** `src/features/backup/format.test.ts` ("parseBackup (RF 5)", "schema 2 (groups and sort)",
"applyRestore"); `src/features/backup/backup.test.tsx`.

---

## 6. Non-functional requirements

Feature file for the cross-cutting checks: `docs/bdd/security-and-quality.feature`.

### 6.1 Security and privacy (`MOB-NFR-SEC`)

#### MOB-NFR-SEC-01 Tokens live only in the secure store

**Statement.** The device's access and refresh tokens are kept only in the Android Keystore through
`expo-secure-store`, as one secure item with a marker written last; they are in memory only while the
app is unlocked. They never reach a WebView, a bridge message, a log, a crash report, a test snapshot
or a backup.

**Acceptance.**
- A clear deletes the marker first, then the tokens; a rotation touches the secure item only.
- The chart and tool pages get a placeholder key, never the token (`MOB-CH-09`, `MOB-TL-03`).
- Tests build any token-shaped value at run time; nothing token-shaped is committed.

**Sources.** `src/core/auth/tokenStore.ts`, `src/core/auth/session.ts`, `src/core/credentials/lock.ts`,
`src/dom/gateway/`.

**Tests.** `src/core/auth/tokenStore.test.ts`; `src/core/auth/session.test.ts`;
`src/core/credentials/lock.test.ts` ("locked at start, with no token in memory and no prompt yet");
`src/dom/chart/chart.test.ts` (the placeholder key); `src/dom/gateway/tools.test.ts`.

#### MOB-NFR-SEC-02 No API key, anywhere

**Statement.** The app never asks for, holds or sends an OpenAlgo API key. Every request is Bearer;
no screen says "API key" except to say the phone never holds it.

**Sources.** `src/core/http/client.ts`, `src/core/auth/`.

**Tests.** `test/compat/deviceSignIn.test.ts` ("every endpoint the app calls goes over Bearer and
carries no apikey"); `src/features/account/account.test.tsx` ("no key row, no LIVE/ANALYZE switch and
no API key text anywhere on it (device-only 5.4)"); `e2e/device-account.yaml`.

#### MOB-NFR-SEC-03 Logs are redacted

**Statement.** The in-app log keeps the last 500 lines, mirrors to the console only in development
builds, and masks API-key-like keys and query values, bare 64-hex strings, token and code keys,
Bearer credentials, `oadr_` tokens, JWT-shaped strings and `user_code=` values, in the message and
the data. Diagnostics' copied report carries no token.

**Sources.** `src/core/log/logger.ts`.

**Tests.** `src/core/log/logger.test.ts`; `src/features/account/account.test.tsx` ("the copied report
has the section and no token from the log lines").

#### MOB-NFR-SEC-04 No app data leaves the phone in backups

**Statement.** Android `allowBackup` is off, and the data extraction rules keep every file, database
and setting out of cloud backup and device-to-device transfer. The app's own Backup holds no sign-in
and no server address (`MOB-BK-01`).

**Sources.** `app.config.ts`, `plugins/withNoBackup.js`, `src/features/backup/format.ts`.

**Tests.** `test/app.config.test.ts` ("Android: no backup, cleartext allowed (the URL rule is enforced
in app code)", "Android: no app data in backups or device transfer"); `src/features/backup/format.test.ts`.

#### MOB-NFR-SEC-05 Transport rules

**Statement.** https everywhere except home-network addresses, where http needs an acknowledged "Not
encrypted" warning and the header keeps a "Not encrypted" badge; `ws://` to a public host is refused;
a feed on another host needs a confirm before the token goes there; discovery URLs must stay on the
entered origin (sections 4.3 and 4.7).

**Sources.** `src/core/config/urlRules.ts`, `src/core/auth/discovery.ts`.

**Tests.** `src/core/config/urlRules.test.ts`; `src/core/auth/discovery.test.ts`;
`src/features/onboarding/screens/screens.test.tsx`.

#### MOB-NFR-SEC-06 Web content is contained

**Statement.** The chart and the 16 tool pages run as Expo DOM components whose WebView is locked to
its own bundle (the navigation lock CI applies before every native build), with no network of their
own: each page reaches only its allowlisted routes through the native gateway, and a tool page in a
release build that reports no Content Security Policy in force is not shown.

**Sources.** `scripts/patch-dom-webview.mjs`, `src/dom/gateway/toolAllowlist.ts`,
`src/features/tools/screens/ToolScreen.tsx`.

**Tests.** `scripts/patch-dom-webview.test.mjs`; `src/dom/gateway/tools.test.ts` ("no page reaches
Remote MCP, OAuth or discovery: denied for every tool page, nothing sent"); `src/features/tools/tools.test.tsx` ("a release page that reports no
CSP in force is not shown; a dev build shows it"); `e2e/tools-maxpain.yaml` (`tool-csp` violations 0).

#### MOB-NFR-SEC-07 Permissions and secrets in builds

**Statement.** The Android build blocks the storage, media-images and system-alert-window
permissions; CI scans the git history and the exported bundles with gitleaks and fails on any 64-hex
run in the exported bundles; the pre-commit hook refuses a staged `.env.test.local` and any staged
file that holds the local test API key.

**Sources.** `app.config.ts` (`blockedPermissions`), `.github/workflows/ci.yml`,
`scripts/check-bundle-keys.mjs`, `scripts/check-staged.mjs`.

**Tests.** `test/app.config.test.ts` ("Android: blockedPermissions is exactly the permissions
nothing uses"); `scripts/check-bundle-keys.test.mjs`; `scripts/check-staged.test.mjs`; the gitleaks
steps themselves run in CI's `checks` job.

#### MOB-NFR-SEC-08 Screens can be hidden

**Statement.** Screenshot and recents hiding on Android when the trader turns it on (off by
default), and the app-switcher blur on iOS (`MOB-AC-06`); the app lock with a fail-closed clock
(`MOB-AC-05`).

**Tests.** `src/core/platform/privacy.test.ts`; `src/core/credentials/lock.test.ts`.

#### MOB-NFR-SEC-09 What the app sends to third parties

**Statement.** The only request to anything but the trader's own server is the GitHub build's daily
anonymous release check (`MOB-AC-12`); `package.json` lists no analytics or crash-reporting SDK. The
privacy policy is https://openalgo.in/privacy (`docs/play/privacy-policy.md` is its source).

**Tests.** `src/core/update/check.test.ts` ("sends exactly one anonymous GET with only the Accept
header"); manual review of `package.json`.

### 6.2 Accessibility and readability (`MOB-NFR-A11Y`)

#### MOB-NFR-A11Y-01 Text contrast

**Statement.** Text reads at 4.5:1 or better against its background in the light and the dark theme;
a disabled control stays readable and plainly looks disabled.

**Sources.** `src/ui/contrast.ts` (`contrastRatio`), `src/ui/v3-tokens.ts`.

**Tests.** 64 test files check contrast, most of them the `*.look.test.*` files beside each screen
(for example `src/features/chart/components/ChartBar.look.test.ts`,
`src/features/account/screens/AccountScreen.look.test.tsx`) and `src/ui/StatusBadges.test.tsx`.

#### MOB-NFR-A11Y-02 Touch targets

**Statement.** Controls are at least 44 dp (the Button 48 dp where the design draws 44).

**Tests.** `src/features/watchlist/components/ListTabs.test.tsx` ("the manage control is a 44 pt cell
..."); `src/features/optionchain/optionchain.test.tsx` ("every chip in the row of chips keeps a 44 dp
target ..."); `src/features/arbitrage/arbitrage.test.tsx` ("every control on the list and the sheet is
a 44 dp target ..."); `src/features/chart/setupNote.test.tsx`.

#### MOB-NFR-A11Y-03 Narrow screens and large text

**Statement.** Screens fit a 360 dp width at font scale 1.3 without cutting text, most also at 320 dp,
and the chart, market depth, a tool's held order, the Portfolio total and Arbitrage's scanner and
header also at the largest font size. A long option symbol shrinks and then wraps; the chart's bottom
bar cuts a symbol in the middle, keeping an option's CE or PE and its strike whole or not at all.

**Tests.** 19 `*.fit.test.*` files (for example `src/features/chart/components/ChartBar.fit.test.tsx`,
`src/features/depth/components/Ladder.fit.test.tsx`, `src/features/tools/components/HeldOrderSheet.fit.test.tsx`);
the CI e2e pass at 360 dp, dark, font scale 1.3 (`e2e/README.md`).

#### MOB-NFR-A11Y-04 Reduced motion

**Statement.** Price flashes (watchlist, option chain, Arbitrage's sheet) are off under reduced
motion, and the tool page cover goes at once.

**Tests.** `src/features/watchlist/watchlist.test.tsx` ("a price change flashes for 400 ms; reduced
motion has no flash"); `src/features/optionchain/optionchain.test.tsx` ("under reduced motion a moving
LTP never flashes (G14)"); `src/features/tools/tools.test.tsx` ("the page cover holds for the first
figures, then fades; under reduced motion at once").

#### MOB-NFR-A11Y-05 Screen readers

**Statement.** Icon-only controls carry their names (Indicators, Draw, More), choices say which is
chosen, a cut symbol is read whole, and the lock cover hides what it covers.

**Tests.** `src/features/chart/bar.test.tsx`; `src/features/account/account.test.tsx` ("the theme
buttons tell a screen reader which one is chosen"); `src/ui/LockOverlay.test.tsx` ("what it covers is
hidden from assistive technology").

#### MOB-NFR-A11Y-06 Typed input is never lost and never lands in front of a figure

**Statement.** A field never selects its text when tapped, so the first digit typed into an empty
price or quantity field is never dropped (fixed in 0.6.0). A number field's cursor goes after its
last character a frame after it takes focus (`src/ui/cursorAtEnd.ts`), so a digit typed is added at
the end. The number fields are right-aligned or centred, and without this a tap left of the figure
put the cursor at its start: 100 typed over a ticket's 1475.00 read 1001475.00 (caught by e2e before
the 0.6.0 tag).

**Acceptance criteria.**
- No source file uses `selectTextOnFocus`.
- Every `TextInput` with a number keyboard, or whose props come from a wrapper, uses the helper.
- In e2e, a modified order's price reads 101.00 after a tap, an erase and 101 typed.

**Tests.** `test/no-select-on-focus.test.ts`; `test/number-fields-cursor.test.ts`;
`src/ui/cursorAtEnd.test.tsx`; `e2e/trading-analyzer.yaml` (the modify to 101.00).

### 6.3 Performance (`MOB-NFR-PERF`)

#### MOB-NFR-PERF-01 Bundle budgets

**Statement.** CI fails a build whose bundles grow past `bundle-baseline.json`: 5 percent over the
baseline, and never over the hard limits.

| Bundle | Baseline (bytes) | Limit (bytes) |
|---|---|---|
| Android Hermes | 7,074,597 | 7,500,000 |
| iOS Hermes | 6,971,974 | 7,500,000 |
| Chart DOM | 2,195,862 | 2,330,000 |
| Chart runtime | 1,576,465 | 1,655,288 |
| Tool DOM pages (default) | | 1,900,000 each |
| OptionTools / SeriesTools DOM | 1,974,254 / 1,234,630 | 2,200,000 each |
| StrategyBuilder DOM | 4,212,850 | 4,347,344 |
| VolSurface DOM | 2,422,659 | 2,529,065 |
| PortfolioTools / SectorRotation / StrategyPortfolio DOM | 1,714,222 / 1,378,846 / 976,740 | 1,900,000 each |

**Sources.** `bundle-baseline.json`, `scripts/check-bundles.mjs` (`npm run bundles`).

**Tests.** `scripts/check-bundles.test.mjs`; `scripts/bundle-limits.test.mjs`; CI's "Bundle budgets"
step on every build.

#### MOB-NFR-PERF-02 Device performance bars

**Statement.** The phase 1 design sets these bars, measured on a device and not automated: cold start
3.5 s or less (`adb shell am start -W`, TotalTime); chart open and tool open 2.5 s or less; a tool's
memory 250 MB or less; native UI 55 fps or more, JS 45 fps or more, slow frames 5 percent or less;
chart pan 30 fps or more.

**Sources.** `docs/superpowers/specs/2026-11-23-openalgo-mobile-phase1-design.md` (section 12).

**Tests.** Manual.

#### MOB-NFR-PERF-03 The chart opens and stays quick

**Statement.** The phase 1 design budgets a chart at about 8 calls at load and about 4 a minute
after (section 12); on a live feed with order events a steady chart reads the order book every 30 s
(4 reads in 120 s) and positions only after an order change; a chart hidden behind the ticket polls
no quotes and makes no history call until focus; a chart source still pending after 3 s is sent as
its fallback.

**Tests.** `src/features/chart/screen.test.tsx` ("hidden behind the ticket: no quotes poll and no
history call until focus", "a source still pending after 3 s is sent as its fallback", "steady state,
120 s with order events: at most 4 orderbook reads ...").

#### MOB-NFR-PERF-04 Request budgets

**Statement.** About 5 requests a second across the app; no steady REST calls on a live watchlist
(its one `multiquotes` seed is the only call in 10 s); at most about 1 a second for the visible
screen while polling (a home-rate watchlist makes at most 6 calls in 10 s); at most 500 live
symbols; nothing polled while hidden (`MOB-CN-03`, `MOB-CN-07`).

**Tests.** `test/compat/budgets.test.ts`; `src/core/realtime/polling.test.ts`;
`src/core/http/scheduler.test.ts`.

### 6.4 Reliability (`MOB-NFR-REL`)

#### MOB-NFR-REL-01 Writes are safe under failure

**Statement.** No write is retried by the app or its HTTP layer; an unknown outcome is reconciled
against the books; a write that outlives its sheet reports its outcome later, once (`MOB-SAFE-05`,
`MOB-OT-05`, `MOB-OT-06`).

**Tests.** `test/compat/trading.test.ts`; `src/market/orders/submit.test.ts`.

#### MOB-NFR-REL-02 The connection recovers

**Statement.** The live feed reconnects with backoff and resubscribes; token renewal is single-flight
with a grace for a lost refresh answer; the broker re-check runs every 60 s while logged out; a server
restart (close 1012) reconnects at once (`MOB-CN-01`, `MOB-CN-02`).

**Tests.** `src/core/realtime/wsClient.test.ts`; `test/compat/deviceSignIn.test.ts` ("deviceAccessTtlS
2: twenty concurrent reads on a lapsed token share one refresh, per expiry", "a lost refresh answer
(delayNext afterApply) is recovered through the 60 s grace").

#### MOB-NFR-REL-03 Hour-independent end-to-end flows

**Statement.** The e2e flows hold at any hour of the day (an NFO session closed included) and on any
landing of a swipe.

**Tests.** `e2e/*.yaml` run by CI's `e2e-android` job; `e2e/README.md`.

#### MOB-NFR-REL-04 Pages that fail recover

**Statement.** A chart or tool page that does not load in 20 s, errors, or is killed by the system
shows Reload; a first load that failed while hidden loads again in front.

**Tests.** `src/features/chart/screen.test.tsx` ("loading"); `src/features/tools/tools.test.tsx` ("a
skeleton until toolReady, then tool-ready; after 20 s Reload; a gone WebView shows Reload").

### 6.5 Markets and localisation (`MOB-NFR-MKT`)

#### MOB-NFR-MKT-01 India today

**Statement.** 0.6.0 is built for Indian markets: prices in rupees with Indian digit grouping
(`FORMAT = 'en-IN'`), times in IST, NSE, BSE, NFO, BFO, CDS, BCD, MCX, NCO and NCDEX, the index
exchanges, products CNC, MIS and NRML, NIFTY as the option chain's default, and the Indian session
table.

| Exchange | Session (IST) |
|---|---|
| NSE, BSE and their indices | 09:15 to 15:30 |
| NFO, BFO | 09:15 to 15:40 |
| CDS, BCD | 09:00 to 17:00 |
| MCX, NCO, MCX_INDEX | 09:00 to 23:55 |
| CRYPTO | Always open |

Weekends are closed; the session table drives polling rates and in-session candles.

**Sources.** `src/ui/format.ts`, `src/core/realtime/marketHours.ts`, `src/market/instruments/exchanges.ts`.

**Tests.** `src/core/realtime/marketHours.test.ts`; `src/ui/format.test.ts`;
`src/market/instruments/exchanges.test.ts`.

#### MOB-NFR-MKT-02 Crypto now

**Statement.** The app knows the CRYPTO exchange (from OpenAlgo 2.0.0.1): always open, in lots with
NRML or MIS, one-tap's crypto segment, and in search under All. A 22 December 2026 audit found crypto
shown wrongly in places (section 8).

**Sources.** `src/market/instruments/exchanges.ts`, `src/market/orders/oneTap.ts`,
`src/market/brokers/registry.ts` (generated; an unknown broker falls back to `IN_stock`).

**Tests.** `src/market/instruments/exchanges.test.ts`; `src/market/orders/oneTap.test.ts`.

#### MOB-NFR-MKT-03 Global next, without new India-only assumptions

**Statement.** Global markets need the server first (upstream refuses non-Indian exchanges today).
New code adds no new India-only assumption: currency, grouping, time zone, products, exchanges and
quantity step come from the instrument or the broker, and where the app has no such source yet the
India value stays in one named place.

**Sources.** `CLAUDE.md` (Markets: India today, crypto now, global next).

**Tests.** Manual (a code review rule).

### 6.6 Look and feel (`MOB-NFR-UI`)

#### MOB-NFR-UI-01 The v3 design

**Statement.** Every screen uses OpenAlgo's v3 design (Live light and Live dark, `src/ui/v3-tokens.ts`):
BUY blue and SELL orange wherever a side is shown; profit green and loss red, the chart's candles
included; LIVE red and ANALYZE in the accent colour; the chosen option marked in the accent colour;
prices and quantities in the phone's monospaced face. The design's Mona Sans and Geist Mono are not
bundled (section 8).

**Tests.** The 70 `*.look.test.*` files; `src/dom/chart/chart.test.ts` ("candles rise in profit green
and fall in loss red; BUY is blue and SELL orange (v3)"); `src/ui/v3-tokens.test.ts`.

---

## 7. Distribution and release

#### MOB-DIST-01 Two builds of one app

**Statement.** The same code builds two ways, chosen by `OPENALGO_DISTRIBUTION` (`app.config.ts`
puts it in `extra.distribution`; `src/core/platform/distribution.ts` reads it):

| | GitHub build (default) | Play build (`play`) |
|---|---|---|
| Artifact | `openalgo-mobile-<version>.apk` on GitHub Releases, with its `.sha256` | An App Bundle (`android-aab`) for the Play Console |
| Update check | Daily, with the Account switch (`MOB-AC-12`) | None, and no switch: Play updates it |
| APK wording | Release notes and Setup say how to install the APK | Nothing tells anyone to download or install an APK |
| Signing | The release key | The same key |
| Home-network http | Kept | Kept (owner decision, 4 December 2026) |

**Acceptance.** Both builds have Account → Privacy policy and the no-backup rules.

**Sources.** `app.config.ts`, `src/core/platform/distribution.ts`, `docs/play/README.md`.

**Tests.** `src/core/platform/distribution.test.ts`; `src/features/account/account.test.tsx` ("the
Play build: no update setting, no stored notice, and no GitHub on Account", "the GitHub build keeps
the update setting and its stored notice").

#### MOB-DIST-02 Versioning

**Statement.** The version name is the app's semantic version (`app.config.ts`); the Android
versionCode and the iOS buildNumber are `BUILD_NUMBER`, which CI sets to the workflow's run number,
so every CI build is newer than the last.

**Sources.** `app.config.ts`, `.github/workflows/ci.yml` (`BUILD_NUMBER: ${{ github.run_number }}`).

**Tests.** `test/app.config.test.ts`.

#### MOB-DIST-03 CI checks before any build

**Statement.** On every push and pull request to `main`, the `checks` job runs lint, typecheck, unit
tests, script tests, compat tests, import boundaries, the theme tokens and frontend constants against
the pinned web, the chart runtime files, Expo dependency versions and Expo doctor, the bundle export
and DOM export check, bundle budgets, and gitleaks on the history and on the exported bundles plus the
bundle key scan. The builds wait for it: `android` (the APK and the Play AAB), `ios-simulator`,
`ios-device` (the unsigned IPA, not on pull requests) and `e2e-android` (not on pull requests). A
`golden` job regenerates the tool goldens from the pinned server when a pull request changes
`openalgo.ref`.

**Sources.** `.github/workflows/ci.yml`, `README.md` (Checks; CI and artifacts).

**Tests.** CI itself.

#### MOB-DIST-04 The release checks

**Statement.** Before a release, `node scripts/release-check.mjs <apk> --version <x.y.z>
--min-version-code <n>` checks the release APK: the release certificate (one signer), the package
`in.openalgo.mobile`, the version name and a versionCode above the last release's (0.5.1's is 54). Only
then does it write `dist-release/openalgo-mobile-<x.y.z>.apk` and its `.sha256`. Given an `.aab` and
bundletool, it checks the Play build the same way. CI's `scripts/check-aab.mjs` checks the AAB's
certificate, package, versions, Play's target SDK, distribution `play` and 16 KB page alignment.

**Acceptance.** The signing certificate's SHA-256 is the same in every release since 0.1.0; each
release's notes print it and the `apksigner` and `shasum` commands to verify.

**Sources.** `scripts/release-check.mjs`, `scripts/check-aab.mjs`, `scripts/lib/release.mjs`.

**Tests.** `scripts/release.test.mjs` ("checkRelease fails, and names it, on each mismatch",
"release-check exits 1 and writes nothing on a mismatch"), run by `npm run test:scripts` in CI.

#### MOB-DIST-05 Upgrades keep what the trader has

**Statement.** Releases are signed with the same key, so each installs over the last. 0.6.0 installs
over 0.5.1, 0.5.0 and 0.4.0 with the sign-in, watchlists, chart drawings and settings kept; from 0.1.0
the trader signs in again with device sign-in, 0.1.0's watchlists and backups are not kept, and the API
key 0.1.0 saved stays in secure storage, never read or sent (0.2.0's notes).

**Sources.** `docs/releases/v0.6.0.md` (Upgrading), `docs/releases/v0.2.0.md` (Upgrading from 0.1.0).

**Tests.** Manual.

---

## 8. Known limits, out of scope and future work

### 8.1 Known limits of 0.6.0

From `docs/releases/v0.6.0.md`, confirmed against the code where it can be:

| Limit | Where it shows in the code |
|---|---|
| The v3 typefaces (Mona Sans, Geist Mono) are not bundled; the phone's own sans-serif and monospaced faces stand in | `MONO_FONT` in the screens (`Menlo` on iOS, `monospace` elsewhere) |
| While polling, the forming candle moves with each polled price, every 2 to 5 s, on the candle of the time the phone received it, only in session | `src/features/chart/screen.test.tsx` ("a polled quote is framed only in session, by the server ...") |
| One candle at a time: a tap shows one candle's values; there is no crosshair to drag | `src/dom/chart/chart.test.ts` ("a tap picks the bar under it ...") |
| The chart's bottom bar has little room for the symbol at 360 and 320 dp; the line at the top always shows the whole symbol | `src/features/chart/components/ChartBar.fit.test.tsx` |
| Sector Rotation's controls can cover part of its chart on a phone | Manual |
| Portrait only | `app.config.ts` `orientation: 'portrait'` (no test pins it) |
| Search shows the server's first 500 matches, 100 a tab; a tab can be empty for a short query | `src/features/search/api.ts` (`MAX_FETCHED`, `MAX_RESULTS`) |
| Watchlists from OpenAlgo web are not in the app | `MOB-WL-01` |
| Strategies saved on OpenAlgo web do not appear in Strategy Portfolio | `PORTFOLIO_NOTE` |
| No Action Center: Semi-Auto orders are approved on the web | `MOB-SAFE-12` |
| Vol Surface opens as a heatmap on a phone; Map \| 3D shows 3D where the WebView supports it | `src/dom/tools/volSurfacePlot.test.ts` |
| Portfolio Backtester and SIP Backtester need OpenAlgo web; the release notes say OpenAlgo Desktop does not have them | Not hard-coded: the tiles are gated on the server serving `portfolio/backtest` and `sip/backtest`, then on the version, Desktop's floor being 1.0.0 (section 4.6, `MOB-TL-01`) |
| OI Profile and Straddle PnL are on OpenAlgo web only | Not in `TOOL_BUILD` |
| Custom JavaScript chart indicators stay on the web ("not supported on this phone yet") | `MOB-CS-05` |
| No push notifications | Not built |
| No iPhone build is distributed | CI builds an unsigned IPA and a simulator app only |

### 8.2 Also out of scope in 0.6.0

- Switching LIVE and ANALYZE from the phone (`MOB-AC-03`).
- Chart alerts, price alerts and notes.
- OpenAlgo web pages outside `/tools` (Scalping, Historify, Flow, strategies, admin).
- Over-the-air JavaScript updates, offline trading, landscape.
- Servers behind an extra access layer in front of OpenAlgo, such as an access gateway or basic
  auth (a phase 1 design non-goal; nothing in 0.6.0 adds support).
- Signing in to OpenAlgo Desktop, until a Desktop release offers device sign-in (`MOB-ON-11`).

### 8.3 Future work the code and notes point to

- **OpenAlgo Desktop sign-in**: the Desktop feature table's floors (all 1.0.0) are to be checked when
  Desktop ships device sign-in (`src/core/capabilities/gates.ts`).
- **Custom JavaScript indicators** on the phone, once each platform passes a release-build device
  test of an isolated worker with no network (`README.md`, Chart sync).
- **Crypto shown right and global brokers**: the CRYPTO segment exists, the broker map is generated
  (one crypto broker is missing from it at 0.6.0) and global markets wait for the server's per-venue capability manifest
  (`CLAUDE.md`, Markets).
- **Newer Expo patches**: `expo.install.exclude` holds 0.6.0 at the SDK 58 versions 0.5.1 shipped;
  the README says 0.6.1 takes the newer patches.
- **A crosshair, landscape, push notifications, an iPhone distribution**: listed as limits, with no
  plan in the repository.

---

## 9. Glossary and version history

### 9.1 Glossary

| Term | Meaning here |
|---|---|
| OpenAlgo | The trader's self-hosted trading ecosystem: a server connected to their own broker account, with a web interface, `/api/v1` and a WebSocket feed |
| OpenAlgo web | The OpenAlgo server's browser interface, numbered 2.0.x.x |
| OpenAlgo Desktop | The Rust/Tauri OpenAlgo engine, numbered 1.0.x, recognised but not yet signable |
| Device sign-in | OpenAlgo's OAuth 2.0 device authorization grant (RFC 8628): a code shown on the phone, approved on the web |
| Discovery | `GET /.well-known/openalgo-device`, the server's statement of whether and how it offers device sign-in |
| Scope | A permission the approval page grants: Market data, Account, Trading, Charts |
| View only | A device signed in without Trading: it reads everything and sends no order |
| LIVE / ANALYZE | OpenAlgo's server-wide mode: orders go to the broker, or to OpenAlgo's sandbox (Analyze) |
| Mode plate | The LIVE or ANALYZE badge on every screen that can place an order |
| Semi-Auto | An account setting under which orders wait for approval in the web Action Center |
| Live feed | The OpenAlgo WebSocket, for prices, depth and order updates |
| Polling mode | The fallback when the live feed cannot be reached: prices by REST every few seconds |
| Home network | Private, link-local, carrier-grade NAT addresses and `.local` names, where http is allowed with a warning |
| Review | The step that shows an order with the mode plate before it is sent |
| One-tap trading | The opt-in Account setting under which the chart's BUY and SELL send a MARKET order with no review |
| Held order | An order a tool page asks for, held by the gateway for a native review |
| Basket | Several legs sent as one `basketorder` (Strategy Builder, Arbitrage) |
| GTT | Good till triggered: a SINGLE or OCO trigger order kept by the broker |
| Freeze quantity | The exchange's largest quantity in one order; larger orders are split |
| Chart sync | The phone reading the chart setup made on OpenAlgo web `/trading`, one way |
| Epoch | The chart storage generation; a new web setup starts a new epoch and drops the phone's changes |
| DOM component | An Expo component that runs web code (the chart, a tool page) in a WebView |
| Strategy tag | The `strategy` field the app sends: `mobile`, `mobile-chart`, `calendar_arbitrage`; a tool page's basket keeps the strategy name the page gives it |
| dp | Android's density-independent pixel |
| IST | India Standard Time, the app's clock for sessions and dates |

### 9.2 Version history

| Version | Date | What it brought |
|---|---|---|
| 0.1.0 | 26 Nov 2026 (tag `v0.1.0`) | Phase 1 foundation and trading core. Signed in with the server address and API key; theme and app lock. No release notes file in `docs/releases/` |
| 0.2.0 | 30 Nov 2026 | Device sign-in only (no API key on the phone); the watchlist and instrument sheet; GTT; the chart with the web's chart setup; the Option Chain and 18 tools; the update check |
| 0.3.0 | 2 Dec 2026 | The chart uses the whole screen: a thin price line, one bottom bar, the interval sheet, Draw, Indicators and More; search category tabs and a watchlist toggle; the chart's BUY and SELL take the quantity from Account → One-tap trading |
| 0.4.0 | 4 Dec 2026 | Missed candles fetched at once; candles built as OpenAlgo web builds them; the first Google Play build; the privacy policy link; no app data in Android backups |
| 0.5.0 | 8 Dec 2026 | The chart opens on the latest candles; tap a candle; back to the latest; the interval sheet ticks the interval; custom intervals; bar replay; zoom on every tool chart |
| 0.5.1 | 8 Dec 2026 | A tool chart's zoom stays; NCO on the tools and the option chain; three depth levels at half height; Indian number and date formats on the tool pages |
| 0.6.0 | 22 Dec 2026 (merge `6d5749a`) | Every screen in the v3 design; BUY blue and SELL orange; text at 4.5:1; 44 dp controls; depth fits every digit; the option chain marks ATM and the money; long names stay readable; a typed digit is never lost |

Sources: `docs/releases/v0.2.0.md` to `v0.6.0.md`, the git tags.

---

## 10. Spec differences and open questions

Where the design documents, the release notes and the code differ, or something could not be
confirmed:

1. **Minimum version.** `app.config.ts` sets `extra.minServerVersion` to `'2.0.3.0'`, but no app
   code reads it (`src/core/platform/distribution.ts` reads only `extra.distribution`;
   `test/app.config.test.ts` pins the value and other tests copy it into fixtures). What the app
   uses is `MIN_SERVER_VERSION`, `'2.0.3.7'` (`src/core/config/constants.ts`): the version its
   update copy names, and, when discovery is absent, the line between `/device-off` ("missing")
   and `/update`. Neither turns a server away
   whose discovery says device sign-in is on (section 4.2). The phase 1 design's floor (OpenAlgo
   2.0.3.0 or later, with an API key) is superseded by the device-only design.
2. **API key sign-in.** The phase 1 design (sections 1 to 3) builds on the API key; since 0.2.0 the
   app signs in with device sign-in only.
3. **Hermes budget.** The phase 1 design's 4.34 MB Hermes budget is superseded by 7,500,000 bytes
   (design section 17.6 and `bundle-baseline.json`).
4. **Device performance bars** (cold start 3.5 s and the frame rates) are design targets measured by
   hand; no automated test enforces them.
5. **OpenAlgo Desktop and the backtesters.** The 0.6.0 notes say Desktop does not have the Portfolio
   and SIP Backtesters. The code hard-codes nothing about Desktop here: the two backtesters and
   Portfolio Analyzer open only where `portfolio/backtest` and `sip/backtest` are seen to be served,
   and fall back to Desktop's version floor of 1.0.0 only when nothing is seen (section 4.6).
   Desktop cannot sign in at 0.6.0, so this cannot show yet.
6. **Play listing state.** The app has been live on Google Play since 4 December 2026 (0.4.0), and
   0.5.1 since 8 December; 0.6.0 is on GitHub Releases (root `README.md`, `docs/play/README.md`).
7. **No `v0.6.0` tag** in the repository at the time of writing; 0.6.0 is the merge commit `6d5749a`.
8. **Search tab label.** The README lists "Commodities"; the app's tab label is "Commodity"
   (`CATEGORY_LABEL`).
9. **`useSecureScreen`** (`src/core/platform/useSecureScreen.ts`) is exported but no screen uses it.
   What hides content is `applyPrivacy` (`src/core/platform/privacy.ts`, applied from
   `src/app/_layout.tsx`): on Android the Account switch, off by default, which sets FLAG_SECURE for
   the whole app; on iOS the app-switcher blur, always on. With the switch off, Android screenshots,
   screen recordings and the recent-apps preview show the app as it is (`MOB-AC-06`).
10. **Portrait only** is set in `app.config.ts` but no test pins it.
11. **A review before every order** is true of new orders, GTT, baskets and tool orders; modify uses
    the modify sheet's confirm, cancel and close use a mode-titled native confirm, and one-tap (opt-in)
    sends with no review (section 5.11).
12. **The 0.5.1 release notes** name a broker in a heading, against the repository's copy rule.

---

## 11. Traceability summary

| Area | Section | Prefix | Requirements | Cite a Maestro flow | Cite a Jest or script test | Manual only | BDD feature file |
|---|---|---|---|---|---|---|---|
| Onboarding and sign-in | 5.1 | `MOB-ON` | 14 | 9 | 14 | 0 | [`bdd/onboarding.feature`](bdd/onboarding.feature) |
| Connection, live data and status | 5.2 | `MOB-CN` | 7 | 2 | 7 | 0 | [`bdd/connection.feature`](bdd/connection.feature) |
| Watchlist | 5.3 | `MOB-WL` | 8 | 6 | 8 | 0 | [`bdd/watchlist.feature`](bdd/watchlist.feature) |
| Search | 5.4 | `MOB-SR` | 5 | 3 | 5 | 0 | [`bdd/search.feature`](bdd/search.feature) |
| Instrument sheet | 5.5 | `MOB-IS` | 4 | 2 | 4 | 0 | [`bdd/instrument-sheet.feature`](bdd/instrument-sheet.feature) |
| Chart | 5.6 | `MOB-CH` | 9 | 5 | 9 | 0 | [`bdd/chart.feature`](bdd/chart.feature) |
| Chart sync | 5.7 | `MOB-CS` | 6 | 2 | 6 | 0 | [`bdd/chart-sync.feature`](bdd/chart-sync.feature) |
| Option chain | 5.8 | `MOB-OC` | 4 | 2 | 4 | 0 | [`bdd/option-chain.feature`](bdd/option-chain.feature) |
| Market depth | 5.9 | `MOB-MD` | 3 | 2 | 3 | 0 | [`bdd/market-depth.feature`](bdd/market-depth.feature) |
| Order ticket and review | 5.10 | `MOB-OT` | 7 | 3 | 7 | 0 | [`bdd/order-ticket.feature`](bdd/order-ticket.feature) |
| Order safety | 5.11 | `MOB-SAFE` | 13 | 4 | 13 | 0 | [`bdd/order-safety.feature`](bdd/order-safety.feature) |
| GTT | 5.12 | `MOB-GT` | 3 | 2 | 3 | 0 | [`bdd/gtt.feature`](bdd/gtt.feature) |
| Orders and trades | 5.13 | `MOB-OB` | 3 | 2 | 3 | 0 | [`bdd/orders.feature`](bdd/orders.feature) |
| Positions, holdings and funds | 5.14 | `MOB-PF` | 4 | 2 | 4 | 0 | [`bdd/portfolio.feature`](bdd/portfolio.feature) |
| Tools | 5.15 | `MOB-TL` | 7 | 3 | 7 | 0 | [`bdd/tools.feature`](bdd/tools.feature) |
| Arbitrage | 5.16 | `MOB-AR` | 2 | 1 | 2 | 0 | [`bdd/arbitrage.feature`](bdd/arbitrage.feature) |
| Account | 5.17 | `MOB-AC` | 13 | 4 | 13 | 0 | [`bdd/account.feature`](bdd/account.feature) |
| Backup and restore | 5.18 | `MOB-BK` | 2 | 0 | 2 | 0 | [`bdd/backup.feature`](bdd/backup.feature) |
| Security and privacy | 6.1 | `MOB-NFR-SEC` | 9 | 2 | 9 | 0 | [`bdd/security-and-quality.feature`](bdd/security-and-quality.feature) |
| Accessibility and readability | 6.2 | `MOB-NFR-A11Y` | 6 | 1 | 6 | 0 | [`bdd/security-and-quality.feature`](bdd/security-and-quality.feature) |
| Performance | 6.3 | `MOB-NFR-PERF` | 4 | 0 | 3 | 1 | [`bdd/security-and-quality.feature`](bdd/security-and-quality.feature) |
| Reliability | 6.4 | `MOB-NFR-REL` | 4 | 1 | 3 | 0 | [`bdd/security-and-quality.feature`](bdd/security-and-quality.feature) |
| Markets and localisation | 6.5 | `MOB-NFR-MKT` | 3 | 0 | 2 | 1 | [`bdd/security-and-quality.feature`](bdd/security-and-quality.feature) |
| Look and feel | 6.6 | `MOB-NFR-UI` | 1 | 0 | 1 | 0 | [`bdd/security-and-quality.feature`](bdd/security-and-quality.feature) |
| Distribution and release | 7 | `MOB-DIST` | 5 | 0 | 3 | 2 | [`bdd/security-and-quality.feature`](bdd/security-and-quality.feature) |
| **Total** | | | **146** | **58** | **141** | **4** | |

Requirements with no automated test: `MOB-NFR-PERF-02`, `MOB-NFR-MKT-03`, `MOB-DIST-03`, `MOB-DIST-05`.

The BDD specification in [`bdd/`](bdd/README.md) holds 215 scenarios in 19 feature files: 52 carry
an `@e2e` tag, 207 an `@unit` tag, 4 a `@script` tag and 8 a `@manual` tag (a scenario can carry
several). Each of the 21 Maestro flows in `e2e/` is named by at least one scenario.

The test base behind 0.6.0, for scale: 363 Jest test files under `src/` and `test/`. `npm test` runs
348 suites: 345 of those files (all but the 17 under `test/compat/`, which `npm run test:compat`
runs, and the one under `test/real/`, for `npm run real-server-check`) and 3 under `plugins/`. The
0.6.0 notes' count ("Over 7,400 unit and component tests in 347 suites") was made before
`test/no-select-on-focus.test.ts` was added for the typing fix. Among the 363 are 70
`*.look.test.*` files that pin each screen's colours in both themes, 19 `*.fit.test.*` files that
fit screens at 360 dp (most also 320 dp) with large text, and 64 files that check text contrast;
the script tests under `scripts/` and `dev/`; and the 21 Maestro flows, run again at 360 dp, dark, font scale 1.3 for the
screens `e2e/README.md` names.
