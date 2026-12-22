# OpenAlgo Mobile

The OpenAlgo mobile app, built with **React Native + Expo** (SDK 58) for Android and iOS.
It talks to an unmodified OpenAlgo server over its REST API and WebSocket feed. It signs in with
**device sign-in only**: a short code you approve on the OpenAlgo web (below). Any OpenAlgo whose
device sign-in discovery answers is accepted, whatever version it names (OpenAlgo **2.0.3.7**, or
the 2.0.3.6 candidate); a server without it gets "Update OpenAlgo to 2.0.3.7 or later" and the
steps to update. The app never asks for, holds or sends your API key.

**OpenAlgo Desktop** (the Rust/Tauri engine) is recognised: it answers `/auth/app-info` as
OpenAlgo does but numbers its releases 1.0.x, so the app tells it apart (its `product`, once it
names one, else its three-part version) and reads its features from a Desktop version table of
their own. Signing in needs an OpenAlgo Desktop release with device sign-in, which is coming.
Until then the app says "OpenAlgo Desktop does not offer device sign-in yet", never the web's
update steps, and points to the full OpenAlgo screens in the phone's browser at the address you
entered.

> The previous Flutter app is preserved, unchanged, on the
> [`backup/flutter-main-2026-11-23`](https://github.com/marketcalls/openalgo-mobile/tree/backup/flutter-main-2026-11-23)
> branch.

## Layout

| Path | What it is |
|---|---|
| `src/` | App code (Expo Router screens, features, core services, UI) |
| `assets/` | Icons and splash images |
| `dev/mock-server/` | A local OpenAlgo-compatible server (REST and WebSocket) for development and tests |
| `scripts/` | Build helpers: theme token generation, openalgo sync, bundle budgets, pre-commit check |
| `test/` | Test helpers, fixtures, `compat` tests (against the mock) and `real` tests (against a real server) |
| `openalgo.ref` | The pinned `marketcalls/openalgo` commit whose frontend the tool pages run, and from which `src/ui/tokens.ts` is generated (the app's colours are `src/ui/v3-tokens.ts`) |
| `spike/` | The earlier performance spike, kept for reference; it has its own README |
| `docs/` | The docs index, `docs/README.md`: the PRD, the BDD specification, release notes, Play and design docs |
| `docs/superpowers/` | The design and plans |

## Setup

What the server and the phone need (`docs/releases/v0.6.0.md` gives the same steps for users):

- **OpenAlgo 2.0.3.7 or later**, and **2.0.3.8** recommended: it closes a sign-in gap over HTTPS
  and shows device sign-in events on OpenAlgo web's Diagnostics.
- **Device sign-in turned on** in OpenAlgo web under **Admin → Device sign-in**. It is off on every
  install; turning it on needs no restart and nothing in `.env`.
- **An API key on the OpenAlgo account** (the web's API Key page). Signed-in devices use it on the
  server and never see it.
- **A server the phone can reach.** On a home network, set `FLASK_HOST_IP='0.0.0.0'` and
  `WEBSOCKET_HOST='0.0.0.0'` in `.env`, restart OpenAlgo and use `http://<PC address>:5000`. From
  the internet, https only: the app allows http only for home-network addresses, with a "Not
  encrypted" warning. A proxy in front of OpenAlgo lets `/.well-known/openalgo-device` and
  `/oauth/device/` through. ngrok, cloudflared quick tunnels and Dev Tunnels carry only the web
  port, so prices refresh every few seconds instead of streaming.
- **The app**: `openalgo-mobile-<version>.apk` from GitHub Releases (Verify your download, below).
  From 0.4.0 there is a Google Play build too: CI builds it as an AAB next to the APK (artifact
  `android-aab`), without the GitHub update check. 0.4.0's AAB was the first Play upload; 0.5.1
  went live on Google Play on 8 December 2026 and is the Play version, and 0.6.0 is on GitHub
  Releases. `docs/play/README.md` has the state.

## Signing in

1. Enter the address you open OpenAlgo with in a browser. The app reads the server's version and
   its device sign-in discovery (`/.well-known/openalgo-device`); discovery, not the version,
   decides whether the app can sign in there.
2. **Sign in with this device** shows a code such as `BCDF-GHJK`, a QR code and "Open approval
   page". Approve the code on the OpenAlgo web, ticking **Market data**, **Account** and, to place
   orders, **Trading** (and **Charts** for chart sync). Without Trading the phone is view only.
3. The app tests the live feed with the new sign-in and saves the profile.

The phone keeps its tokens in the secure store only, renews them on its own, and never puts them
in a WebView, a log line or a backup. Your OpenAlgo account still has its API key (the web's API
Key page): signed-in devices use it on the server and never see it.

- **Turned off.** Device sign-in starts off on every OpenAlgo install. Until an admin turns it on
  in the OpenAlgo web under **Admin → Device sign-in**, the app shows "Device sign-in is turned off
  on this server" with **Open Device sign-in admin**, which opens that page; once it is on, tap
  **Check again** (OpenAlgo needs no restart). A server whose `API_KEY_PEPPER` is
  shorter than 32 characters is "not ready": change it only as OpenAlgo's
  `upgrade/rotate_pepper.py` describes. A proxy (nginx, Cloudflare) in front of OpenAlgo must let
  `/.well-known/openalgo-device` and `/oauth/device/` through.
- **Signing out.** Account → **Sign out of this device** signs the phone out on the server and
  here. The OpenAlgo web's **Connected devices** page signs any device out at once, live feed
  included (a lost phone); changing the OpenAlgo password signs out every device. A phone the
  server signed out says so and offers **Sign in again**.

## Features (0.6.0)

- **The v3 design**: every screen in OpenAlgo's v3 look, Live light and Live dark
  (`src/ui/v3-tokens.ts`). BUY is blue and SELL orange wherever a side is shown; profit is green
  and loss red, the chart's candles included; LIVE is red and ANALYZE takes the accent colour.
- **Watchlist**: list tabs, a Search & add bar with the list's count, sort (as added,
  A to Z, % change, LTP, exchange), groups inside a list, and plain rows with a holdings marker. The
  index strip above it collapses.
- **Instrument sheet**: a draggable sheet with BUY and SELL, View chart, Option chain, Create GTT,
  inline market depth and the quote details.
- **GTT**: single and OCO triggers, where the broker supports them, with a GTT segment in Orders.
- **Chart**: the openalgo-charts widget fills the screen, with its standard indicators, drawings,
  intervals and chart types and no bands of its own. A thin line over the plot shows the
  instrument, the last price and the day's change, with LIVE or ANALYZE and One-tap as chips; the
  price scale shows the time left in the bar under the last price. One bar at the bottom holds
  the symbol and interval, Draw, Indicators, BUY, SELL and More:
  - the **symbol** opens search for this chart, and a pick changes the chart in place;
  - the **interval** opens a sheet of date ranges (1D to All), starred favourites and the server's
    intervals, Seconds to Months;
  - **Draw** shows and hides the drawing tools, and **Indicators** opens the indicator picker;
  - **More** holds the chart type, Settings, Objects, Go to date, Market depth and the chart setup
    line.

  It opens on the latest candles at the phone's zoom, whatever view was saved. A tap on a candle
  marks it and shows its time, open, high, low, close and volume; back in time, a round button at
  the bottom right returns to the latest candles at the same zoom. The interval sheet ticks the
  chart's interval, lists custom intervals and adds one (7 minutes, 2 hours, 3 days), built from
  the server's own as OpenAlgo web builds them. **Bar replay** (More) plays a past session back
  candle by candle, from a tapped candle, the first one or a date and time, at ¼x to 30x.
  Open orders and positions are drawn on it, a long press starts an order at a price, and
  one-tap chart trading (Account → One-tap trading, off by default) sends the quantity set there.
  Its candles are built and repaired as OpenAlgo web's `/trading` builds and repairs them: every
  price on the candle of its own trade time, in the exchange's session, each closed candle
  checked against OpenAlgo's history, and the candles missed while the feed was down, the app in
  the background or the phone asleep fetched at once.
- **Search**: category tabs (All, Stocks, Futures, Options, Indices, Commodities, Currency) over
  one search, ranked by match, the last ten searches before a query, and on each row a tick or a
  plus that removes it from, or adds it to, the watchlist shown last.
- **Chart sync**: the chart opens with the setup made on OpenAlgo web (below).
- **Option Chain**: native, with live prices, a Greeks view and BUY or SELL from any strike.
- **Tools**: 18 tools in the Tools tab (below), with baskets and tool orders through the app's
  review. Every tool chart pinches, pans and double-taps to zoom, with zoom in, zoom out and
  reset buttons at its top right (`src/dom/tools/plotlyPinch.ts`).
- **Portfolio and Orders**: a tapped position, holding or order opens its sheet or details; a
  phone signed in without Trading shows every order control disabled with the reason
  (`src/market/tradeAccess.ts`).
- **Light and dark themes**: Account → Theme: System (the phone's), Dark or Light.
- **Strategy Portfolio in Backup**: a backup holds the watchlists, the chart drawings and the
  strategies saved on the phone, never the sign-in or the server address.
- **Update check** (the GitHub APK): once a day the app asks GitHub Releases for a newer version.
  Turn it off with the **Check for app updates** switch on the Account screen. The Play build has
  neither the check nor the switch: Play updates it.
- **Privacy policy**: Account → **Privacy policy** opens https://openalgo.in/privacy in the
  browser (`PRIVACY_POLICY_URL`, `src/core/config/constants.ts`), in both builds.
- **No app data in Android backups**: `allowBackup` is off, and the data extraction rules keep
  every file, database and setting out of cloud backup and device-to-device transfer
  (`plugins/withNoBackup.js`).

## What changed since 0.5.1

- **The v3 design, the look only** (`src/ui/v3-tokens.ts`, from the design file "OpenAlgo Mobile
  v3"): onboarding and sign-in, the watchlist, search, the chart's bars and sheets, the option
  chain, market depth and the instrument sheet, the order and GTT tickets with their review and
  result, Orders, Positions, Holdings and Funds, the Tools tab and the tool headers, Arbitrage,
  the Account tab and its pages (server settings, one-tap, lost phone, sign out, diagnostics,
  update) and Backup. `src/ui/theme.tsx` reads the v3 tokens under the old tokens' names, so the
  features, what every order sends, the stores and the routes are unchanged; the e2e flows run
  as they were, and the tool pages stay OpenAlgo web's own.
- **Colours** (owner, 21 December 2026): BUY blue and SELL orange (`trade.buy`, `trade.sell`) on
  the BUY and SELL buttons, the tickets, depth's bids and asks, the orders list and the chart's
  order and position lines (`src/dom/chart/trading/lines.ts`). Profit green and loss red on P&L,
  the day's change and the chart's candles, wicks and last-price tag (`src/dom/chart/theme.ts`).
  LIVE in the Badge's danger tone (the loss fill) on StatusBadges, every review's ModeBadge, the
  chart overlay, the option chain header, the tool header and Arbitrage's header; ANALYZE on the accent. A chosen
  segment takes one selected look (`segmentInk`, `src/ui/Segmented.tsx`: accent soft, accent edge,
  accent word); a chosen side fills in its own colour. Most screens set figures in the platform's
  monospaced face (Menlo on iOS, `monospace` on Android) and the rest in tabular digits, since
  the design's Mona Sans and Geist Mono are not bundled.
- **Readability and fit**: text held to 4.5:1 in both looks (`src/ui/contrast.ts` in the look
  tests), a disabled control's label at 3:1 or more, and 44 dp targets. Market depth fits its
  columns to the phone (`src/features/depth/components/ladderFit.ts`) and always draws 0.5.1's
  columns, Orders included, each level's accessibility label 0.5.1's "Sell at <price>" or "Buy at
  <price>": the heads give way to 9 dp, then the figures to 11 dp in the board's spacing; then the
  spacing narrows (8 dp between the sides, 2 dp insets, columns 4 apart) and the figures may go
  down to 9 dp, never under. On a narrow phone a very wide level can give a figure a second line
  rather than lose a digit: on 320 dp a crore-deep quantity, or a six-figure price or five-figure
  orders in a busy book; on 360 dp rarer still, such as a 12-crore quantity beside five-figure
  orders; none of the books swept wraps at 411 dp (`Ladder.fit.test.tsx`). A column only widens,
  per instrument and level count, so a tick never narrows the ladder (it holds still unless a
  wider figure arrives), and the day's totals sit as far apart as the ladder's two sides (12 dp,
  or 8 when the ladder narrows). The option chain's ATM strike sits in accent soft inside an
  accent edge and the in-the-money halves on the warning soft fill. Text that must fit takes a
  size worked out in JS (`src/ui/fitText.ts`), as the new architecture ignores
  `minimumFontScale`:
  - The Portfolio total shrinks to stay on one line.
  - The chart's top line, the order, modify and GTT tickets and the orders and trades rows shrink
    a long symbol to a floor (12 dp drawn on the chart's line), then give it a second line, never
    cutting it. A tool's held order does the same with its head, the side and the symbol as one
    line (`heldHeadFit`), never under 13 dp drawn.
  - The chart's bottom bar shrinks its symbol beside the interval, down to 11 dp, and past that
    cuts it, never at its end. The bar cuts an option itself (`barSymbolText`,
    `src/features/chart/model/bar.ts`), keeping its CE or PE first, then its strike whole or none of it,
    then as much of its start as fits, so a call and its put never look alike wherever any of it
    shows; any other symbol takes Android's even middle cut. The bar names the symbol whole to a
    screen reader, as in 0.5.1. Beside BUY and SELL, on 360 dp it still cuts an 8-letter symbol, and on 320 dp it has
    room only for "…", as 0.5.1 had.
  - Arbitrage's trade sheet moves a leg's bid and ask under its head when the head or the contract
    would not fit beside them (`legsStack`), and there the contract wraps rather than being cut.
    The scanner rows size both legs' mids to show whole (`midsFit`, `SpreadRow.tsx`): a row
    widens its mids into the underlying's spare room, or, where it has none, shrinks them, never
    under 12 dp drawn, and past that gives them a second line. The header puts the "Feed: …" tag
    on its own line under the row (`arb-conn-line`) where the row cannot hold the widest feed tag
    beside the title and the plate (320 dp with a LIVE or ANALYZE plate; 360 dp with ANALYZE at a font
    scale over about 1.45, so Android's 1.5, 1.8 and 2.0); the choice ignores the feed's state, so the header does not move as the feed
    changes.
  - React Native on Android rounds a text's size up to whole pixels (`TextAttributeProps.kt`: 12
    sp is drawn at 32 px, not 31.5, at a 2.625 density), so a zone sized exactly to its glyphs can
    overflow by a pixel; `fitText`'s spare (3% plus 2 dp) covers that at common densities.
- **A rejected order** shows an error mark in the loss colour on the result card, never the
  success tick (`src/features/order/components/ResultView.tsx`).
- **Over a 0.5.1, 0.5.0 or 0.4.0 install**: 0.6.0 installs over it (same package and
  certificate), stays signed in, and keeps the watchlists, the chart drawings and the settings.

## What changed in 0.5.1

- **Tool charts keep a zoom** (`src/dom/tools/plotlyPinch.ts` keepZoom): the pinch, pan and zoom
  buttons zoom through `Plotly.relayout`, which Plotly never records for `uirevision`, so a page
  that drew a new layout (Strategy Builder's payoff, about 8 times a second from live prices) took
  the zoom away within a second. Every draw now passes through keepZoom, which puts the trader's x
  ranges back until a reset, a double tap or a new `uirevision`; reset gives the page's own view.
- **Market depth at half height** (`src/features/depth/components/Ladder.tsx`): the ladder's
  column heads were drawn in the levels' 44 dp cells (48 dp) while the sheet counted a line, so
  the third level was cut off by the pinned footer; the heads take a line now.
- **Leaving a tool page** (`src/dom/bridge/DomHost.tsx`): Expo 58's DOM proxy drops the promise of
  a handle method's `injectJavaScript`, so a batch for a WebView already gone was an unhandled
  rejection; the host calls `injectJavaScript` itself, in the proxy's script, and catches it.
- **iOS, Back from Market depth** (`src/features/instrument/screens/overSheet.tsx`): the depth page
  opened from the instrument sheet replaces the sheet on iOS; its header Back now opens the sheet
  again, and its edge swipe is off.
- **iOS CI**: the Expo module scan gets 120 s instead of a fixed 5 s
  (`scripts/patch-expo-scan-timeout.mjs`, run by `.github/actions/ios-build`).
- **The tool pages at a newer OpenAlgo** (`openalgo.ref`): the pages the phone hosts come from a
  newer `marketcalls/openalgo` main, with Indian number and date formats on the tool pages
  (openalgo #2658, #2666).
- **Over a 0.5.0 or 0.4.0 install**: 0.5.1 installs over it (same package and certificate), stays
  signed in, and keeps the watchlists, the chart drawings and the settings.

## What changed in 0.5.0

- **Chart, opens on the latest candles at the phone's zoom** (`src/dom/chart/phoneView.ts`): a saved
  view is no longer restored, from chart sync or the phone's own state. OpenAlgo web saves its
  view with its layout: the visible bars as bar positions, its bar spacing, and navigation
  defaults stored as `{ defaultVisibleBars: 0 }` with no bar spacing. Restored on the phone, the
  positions could land on old candles, and the missing spacing made every open, reset and
  interval change fit the whole history at the minimum spacing: about 330 hairline candles. The
  phone now opens every chart, and every new interval, on its latest candles at 8 px a candle
  (about 45 on a phone). Studies, settings, chart type and drawings still come from the web.
- **Chart, tap a candle** (`src/dom/chart/touchAids.ts`): a tap on the price pane marks the candle
  and shows a card with its time, O, H, L, C and volume, and the studies' legends read it; a tap
  on the same candle hides it. A drag still pans and a long press is still the price menu.
- **Chart, back to the latest candles**: once the newest candle is off the right edge, a round
  button at the bottom right of the price pane brings it back at the same zoom.
- **Interval sheet**: the chart's interval is ticked, in bold on a tinted row.
- **Custom intervals** (`src/dom/chart/timeframes.ts`, `customIntervals.ts`): OpenAlgo web's
  timeframe feed, ported, sits under the chart's history, so an interval the broker does not serve
  (7m, 2h, 3D, W, M) is built from one it does, in the exchange's session, as on the web's
  `/trading`. The interval sheet lists the web's custom intervals and the phone's own, each with a
  remove button, and "Add custom interval" takes a whole number and a unit. Studies that ask for
  another interval's bars get them from the same resampler.
- **Bar replay** (`src/dom/chart/replay.ts`, More → Bar replay): OpenAlgo web's replay, on the same
  engine (openalgo-charts `ReplayController`): the chart's data and live candles pause while it
  runs, a candle forms over the interval one rung down (5m over 1m, 1h over 15m, D over 1h), and
  a large faint REPLAY marks the chart. Start on a tapped candle, the first one, or a date and
  time; play, pause, step either way, scrub to any candle, ¼x to 30x. BUY and SELL are hidden while
  it runs, and Android's back leaves replay first.
- **Over a 0.4.0 install**: 0.5.0 installs over it (same package and certificate), stays signed
  in, and keeps the watchlists, the chart drawings and the settings.

## What changed in 0.4.0

- **Chart, missed candles at once**: when the live feed comes back, and when the app returns
  from the background or the phone wakes, the chart asks OpenAlgo's history for its last candles
  at once and fills in the ones it missed. Hidden behind another screen or in the background, it
  stops its refreshes, and refreshes once back in front. Its 30-second refresh and the repair of
  candles a price skipped are as in 0.3.0.
- **Chart, candles as OpenAlgo web builds them** (`frontend/src/lib/trading/terminal.ts`, with the
  same openalgo-charts 2.7.5): each price lands on the candle of its own trade time; every price
  counts, none merged with the next; candles follow the exchange's session from the server's
  calendar (NSE hourly at 09:15 to 15:15, MCX to 23:00, crypto on the UTC hour), and a price
  outside it opens none. Tradeables stream market depth and indices their last price; daily and
  longer candles follow history alone. As in 0.3.0, a closed candle is checked against history
  2.5 s after it closes (twice more, 5 s apart, while history lags) and the forming one every
  30 s, keeping its live last price, the wider high and low and the larger volume.
- **Expo SDK 58 patches** (58.1.1).
- **The Play build** (`docs/play/`, owner 2026-12-03 and 2026-12-04): `OPENALGO_DISTRIBUTION=play`
  builds the app without the GitHub update check or any APK wording; CI's `android` job builds it
  as an AAB next to the APK, signed with the same key, checks it (`scripts/check-aab.mjs`: the
  certificate, versions, Play's target SDK, 16 KB pages) and uploads it as `android-aab`. The
  APK is still the GitHub build and still checks GitHub for updates.
- **Privacy policy link**: Account → Privacy policy opens https://openalgo.in/privacy, in both
  builds.
- **No app data in backups or device transfer**: `android:dataExtractionRules` (Android 12+) and
  `android:fullBackupContent` (11 and lower) exclude every storage domain from cloud backup and
  device-to-device transfer, which `allowBackup` false alone does not stop on Android 12+. A new
  phone signs in again; Backup and restore moves the watchlists, drawings and strategies.
- **Over a 0.3.0 install**: 0.4.0 installs over it (same package and certificate), stays signed
  in, and keeps the watchlists, the chart drawings and the settings, as it does over 0.2.0. Over
  a 0.1.0 install it does what 0.2.0 did (`docs/releases/v0.2.0.md`, Upgrading from 0.1.0).
  0.5.0 does the same over each of them.

## Tools

The Tools tab lists 18 tools:

- **Option chain & trading**: Option Chain, Arbitrage, Strategy Builder, Strategy Portfolio.
- **Options analytics**: OI Tracker, OI Range, Max Pain, IV Smile, GEX Dashboard, Gamma Density,
  Strike Profile, Vol Surface, Option Greeks, Straddle Chart.
- **Portfolio & research**: Portfolio Backtester, SIP Backtester, Portfolio Analyzer, Sector
  Rotation.

Option Chain and Arbitrage are native screens. The others are OpenAlgo web's own pages, unchanged,
in a WebView. Their figures come from web routes (`/gex/api/gex-data` and the like) that a signed-in
device cannot call, so **the phone computes them** from the server's `/api/v1` data (option chains,
quotes, history, expiries and the symbol master), each route a port of the server service it
replaces (`src/dom/routes/`).

- **Portfolio & research** run on the server: the pages call `/api/v1/portfolio/*`,
  `/api/v1/sip/backtest` and `/api/v1/sectorrotation`, which can take up to two minutes. They
  need OpenAlgo 2.0.1.8 or later (Sector Rotation 2.0.3.0) and a server that lists their
  endpoints; otherwise the tile says what it needs.
- **History.** Option Greeks, Straddle Chart and Strategy Builder's chart tab read candle history
  at most three requests at a time, so their first open takes longer. Strike Profile and Vol
  Surface read one option chain per expiry, one after another.
- **Vol Surface** opens as the map (a strike × expiry heatmap) on a phone; the header's Map | 3D
  switch draws the 3D surface where the WebView has WebGL, and the map otherwise.
- **Strategy Portfolio** is kept on the phone and goes into Backup. Strategies saved on the
  OpenAlgo web do not appear in it.
- **Orders from a tool** (a Strategy Builder or Arbitrage basket, an order a page sends) wait for
  the app's review, one send per tap.
- **OI Profile and Straddle PnL** stay on the OpenAlgo web: their first loads were too slow for a
  phone (owner, 2026-11-28). An old link to either opens "This tool link is incomplete."

## Chart sync

With an OpenAlgo that has chart sync (2.0.3.7, or the 2.0.3.6 candidate), a phone signed in with
a code and with **Charts** ticked on the approval page opens its chart with the setup made on
OpenAlgo web `/trading`: the studies and their settings, the chart type and chart settings, the
interval favourites and the drawings. The phone follows the first chart of the web's layout.

- **One way.** OpenAlgo web is the single source of truth: the phone reads the setup with its
  device sign-in (scope `read:charts`, never the API key) and never writes anything back.
- **When.** At the first sign-in, then at each app open: a cold start, or a return after more than
  two minutes in the background. A shorter return checks for a change but leaves the chart on
  screen as it is.
- **Changes here are temporary.** A study added or a line drawn on the phone lasts until the app
  is opened again, when the web's setup comes back. Alerts never sync.
- **The view is the phone's own.** The web's scroll position, zoom and default-view settings stay
  on the web: the phone opens on its latest candles at its own zoom (0.5.0).
- **The line.** The last row of the chart's More says "Chart setup comes from OpenAlgo web"
  (or why not: offline with no copy yet, nothing saved on the web, a device without Charts, an app
  that needs an update). Tap it for what the phone left out and why. A device signed in without
  Charts signs out and in again with Charts ticked.
- **OpenScript studies** from the web load on the phone. **Custom JavaScript indicators** need a
  phone whose WebView runs them in an isolated worker with no network, a check each platform
  passes in a release-build device test before it is turned on; until then they are listed as
  "not supported on this phone yet", and while one is on a chart, Buy and Sell open the order
  ticket even with one-tap on and links from the chart are off.
- A server without chart sync, or a device signed in without Charts, keeps its own chart as
  before. Backup offers the chart setup the phone had before its first sync.

## Verify your download

Each release has `openalgo-mobile-<version>.apk` and `openalgo-mobile-<version>.apk.sha256`.

- **The APK's SHA-256**: with both files in one folder,
  `shasum -a 256 -c openalgo-mobile-0.6.0.apk.sha256` (macOS) or
  `sha256sum -c openalgo-mobile-0.6.0.apk.sha256` (Linux). GitHub also shows the digest beside
  the APK.
- **The signing certificate's SHA-256**, the same for every release since 0.1.0:
  `FB:E5:0D:99:DA:AF:51:9C:A4:D6:68:60:98:A6:70:89:1D:3E:CE:51:2E:13:44:12:27:30:F3:B8:0E:10:63:55`.
  `apksigner verify --print-certs openalgo-mobile-0.6.0.apk` prints it in lower case without the
  colons. An APK signed with another certificate is not a release, and it does not install over
  one.

## Mock server

```bash
npm ci
npm run mock          # starts the mock (OpenAlgo 2.0.3.7) and prints MOCK_READY rest=... ws=...
PROFILE=2.0.3.5 npm run mock   # an older OpenAlgo: the app says "Update OpenAlgo to 2.0.3.7 or later"
```

Point the app's server step at the printed REST URL and choose **Sign in with this device**. The
mock plays the OpenAlgo web: approve the code with
`curl -X POST <rest>/__mock/control -H 'Content-Type: application/json' -d '{"deviceApprove":true}'`,
or let it approve every code on its first poll with `'{"deviceAutoApprove":{"afterPolls":1}}'`;
`'{"deviceAuth":"off"}'` turns device sign-in off, as a real OpenAlgo has it until an admin turns
it on (the mock keeps it on by default so every flow signs in); `PROFILE=2.0.3.6` runs the
candidate, which names 2.0.3.6 and has device sign-in.
`npm run test:compat` runs the integration tests against it, every suite signed in with a code.

`npm run real-server-check` runs the same checks against a real OpenAlgo test server: the
openalgo checkout on your Mac, with device sign-in turned on in its Admin → Device sign-in (any
version whose discovery offers it), in analyzer mode and logged in to the broker,
never the live trading server. Copy `.env.test.example` to `.env.test.local` (git ignores it) and
fill in `OPENALGO_TEST_URL` and, when the live feed is not at the address the server's discovery
names, `OPENALGO_TEST_WS_URL`. The test server needs `FLASK_HOST_IP='0.0.0.0'` and
`WEBSOCKET_HOST='0.0.0.0'`. The check signs in with device sign-in: it prints a code and the
approval link and waits up to 10 minutes for you to approve it on the web (tick Market data,
Account and Trading). The tokens stay in memory and are never printed, and the check signs the
device out at the end (or says to sign it out on Connected devices). Without the file the suite
skips itself; on a server without device sign-in (whatever its version) it skips with a line
saying why; in live mode every test fails, and the suite never toggles the mode. Besides the connection
and feed checks it reads the five books (none may drop a row), `/symbol`, and runs the analyzer
order loop: place a LIMIT BUY of 1 RELIANCE at 90% of the ltp, modify it, cancel it. While NSE is
open it also buys 1 RELIANCE CNC at market and sells back exactly that share (never a smart
order, which would close the whole position). On a server that lists the GTT book with `status`
(2.0.2.4 or later) it also runs the GTT loop: place a SINGLE SELL of 1 RELIANCE CNC with its
trigger at 120% of the ltp, watch the book for 12 s to see it stay active, modify the trigger to
125%, cancel it and see it cancelled. `OPENALGO_TEST_APIKEY`, commented in the example, is only
for `npm run record-fixtures` and the golden pipeline, developer tools that call the REST API as
any script does.

## Checks

| Command | What it checks |
|---|---|
| `npm run lint` | Biome |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Unit and component tests (jest) |
| `npm run test:scripts` | Tests for `scripts/` and `dev/` (node test runner) |
| `npm run test:compat` | App services against the mock server |
| `npm run boundaries` | Import boundaries (dependency-cruiser) |
| `npm run tokens:check` | The generated `src/ui/tokens.ts` matches the pinned openalgo web source |
| `npm run export` then `npm run bundles` | Production bundles build and stay inside the size budgets |

CI also runs `expo install --check`, `expo-doctor`, gitleaks (git history and the
exported bundles) and `scripts/check-bundle-keys.mjs`, which fails on any 64-hex run in the
Hermes bundles (gitleaks cannot see a key there). `.githooks` runs a fast subset before each
commit. `expo.install.exclude` in `package.json` holds 0.6.0 at the Expo SDK 58 versions 0.5.1
shipped and was tested with; Expo published newer patches since, and 0.6.1 takes them.

## CI and artifacts

`.github/workflows/ci.yml` runs on every push and pull request to `main`. The `checks`
job gates the builds. Open the run under the **Actions** tab and download from
**Artifacts**:

- **`android-apk`**: a release APK for arm64 and armv7, to sideload
  (`adb install -r <file>.apk`). It is not suitable for the Play Store. With the release
  keystore secrets set (below) it is `openalgo-<version>-b<run>-<sha7>-release.apk`, and
  the job summary shows the signing certificate's SHA-256; the job fails unless it is the
  release certificate (`expect-cert-sha256`, `RELEASE_CERT_SHA256` in `scripts/lib/release.mjs`).
  Without them (and on pull requests from forks) it is signed with the debug key and named
  `...-debugkey.apk`; that build will not update a release-signed install.
- **`android-aab`**: the Google Play build (`OPENALGO_DISTRIBUTION=play`), an App Bundle for the
  Play Console upload, signed with the same key and named like the APK, ending `-release.aab` (or
  `-debugkey.aab`, which Play refuses). `scripts/check-aab.mjs` checks its certificate, package,
  versions, Play's target SDK, distribution play and 16 KB page alignment, and fails the job on
  any miss.
- **`ios-simulator-app`**: the app for the iOS Simulator on an Apple Silicon Mac. Unzip it,
  then `xcrun simctl install booted <name>.app`.
- **`ios-ipa-unsigned`** (not built for pull requests): an unsigned iPhone build. Re-sign it
  with your own Apple ID (for example Sideloadly or AltStore) to install it.

Before a release, `node scripts/release-check.mjs <apk> --version <x.y.z> --min-version-code <n>`
checks the release APK with the newest `$ANDROID_HOME/build-tools`: the release certificate (one
signer), the package `in.openalgo.mobile`, the versionName and a versionCode above `<n>`, the last
release's (v0.5.1's is 54). Only then does it write `dist-release/openalgo-mobile-<x.y.z>.apk` and
its `.sha256`, in the release asset's format; it exits 1 on any mismatch. Given an `.aab` and
`--bundletool <bundletool-all jar>`, it checks the Play build the same way, with Play's target SDK
and distribution play, and writes `openalgo-mobile-<x.y.z>.aab` and its `.sha256`.

The **Android e2e** job (`e2e-android`, not on pull requests) runs every Maestro flow on the
mock's 2.0.3.7 profile, each signing in with a code the mock approves, then again at 360 dp, dark,
font scale 1.3 for the screens the UX bar names (`e2e/README.md`).

Before each native build (the APK, both iOS builds, the e2e APK and the spike's), the job runs
`node scripts/patch-dom-webview.mjs node_modules/@expo/dom-webview` on its own install: the
navigation lock, which keeps every DOM page (the chart, the tools) on its own bundle. It edits
only the pinned `@expo/dom-webview` and refuses any other version; never run it on a worktree's
shared `node_modules`.

`.github/workflows/spike.yml` (**Spike builds**) builds the old spike and runs only when
`spike/**` or the workflow itself changes. Store signing, golden-image regeneration and
TestFlight upload are not set up yet.

## Android release signing (owner steps)

The builder never handles the key. Do this once, on your own machine:

1. `keytool -genkeypair -v -storetype PKCS12 -keystore openalgo-release.jks -alias openalgo -keyalg RSA -keysize 4096 -validity 10000`
2. `base64 -i openalgo-release.jks | gh secret set ANDROID_KEYSTORE_BASE64`, then
   `gh secret set ANDROID_KEY_ALIAS`, `gh secret set ANDROID_KEYSTORE_PASSWORD` and
   `gh secret set ANDROID_KEY_PASSWORD` (for a PKCS12 keystore the two passwords are equal).
3. Keep the `.jks` and its passwords in two offline places. Losing them means installs
   signed with it can never be updated.

## Bumping the openalgo ref

The tool pages run the OpenAlgo web frontend's source at the commit in `openalgo.ref`, and
`npm run tokens` generates `src/ui/tokens.ts` from that frontend's CSS. Since 0.6.0 the app's
colours come from `src/ui/v3-tokens.ts`, written by hand from the v3 design, and nothing in the
app reads the generated `tokens.ts`: a new ref changes the tool pages, not the app's colours, and
`tokens:check` only keeps the generated file in step. To move to a newer commit:

1. Put the new commit SHA in `openalgo.ref`.
2. Run `npm run sync-openalgo -- --extract` (finds the commit in your local `../openalgo`
   checkout and extracts its `frontend/src` to `./openalgo`, which Metro, tsc and jest read;
   Metro refuses to start without it), then `npm run tokens` to regenerate the tokens. Install
   any DOM package whose version the new `frontend/package-lock.json` changed:
   `scripts/frontend-pins.test.mjs` names them.
3. Commit `openalgo.ref` and the regenerated files together. CI fetches only
   `frontend/src` and `frontend/package-lock.json` at that commit and runs `tokens:check`.

Renovate (`renovate.json`) proposes weekly dependency updates, grouping `expo`, `expo-*`
and `react-native*`, and pins GitHub Actions to digests.

## Openflare Technologies Ecosystem

This project is part of the **Openflare Technologies Ecosystem**, created by **Rajandran R** and developed and maintained by **Openflare Technologies**.

Website: [openflare.in](https://openflare.in)

## License

[AGPL-3.0](LICENSE). The app reuses OpenAlgo web frontend code, which is AGPL-3.0, so this
repository and any build you distribute must stay AGPL-3.0 with source available. The
Flutter app remains available on the backup branch above.
