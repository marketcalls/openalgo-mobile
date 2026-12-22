# End-to-end flows

Maestro flows for the Android release build. They run only in CI (the `e2e-android` job in
`.github/workflows/ci.yml`): the job builds an x86_64 APK, starts the mock server on the runner and
runs the flows in an API 34 emulator with the Pixel 6 profile (1080 x 2400), where the host is
`10.0.2.2`. The app signs in with device sign-in only, on any OpenAlgo whose discovery offers it
(2.0.3.7, or the 2.0.3.6 candidate; owner 2026-11-29: discovery is the gate, not the version;
device-only design 8.4): every flow signs in with a code that the mock approves, as the trader
would on the OpenAlgo web, and none holds an API key. The job hides system error dialogs on the
emulator (`hide_error_dialogs`): after a slow boot, a "Pixel Launcher isn't responding" dialog
once covered every screen. A failed flow does not stop the next one; the job fails at the end and
uploads `e2e-debug-<PROFILE>`: Maestro's output for each run (`maestro/`: screenshots, the commands with
the UI hierarchy at the failure, its log), each mock start's log, and the device log and activity
stack of each failed flow.

Writing a flow:
- Do not launch the app before `runFlow: onboarding-live.yaml` (or `onboarding-polling.yaml`): it
  launches with `clearState` itself, and the job clears the app before each flow. A flow that
  carries its own server step (`device-off.yaml`, `desktop-not-yet.yaml`) launches once, with
  `clearState`, as its first launch, after only the mock's controls. A second
  `clearState` launch kills the app the first one showed, and Android kills that task's processes
  again about 1 s later ("Destroy timeout of remove-task" in the device log), the relaunched app
  among them: the flow then fails at `server-url` on the home screen. Mock controls a flow needs
  before onboarding (`scripts/mock.js`) run before it with no app launched.
- A row of a list may be below the fold on a small screen: `scrollUntilVisible` it before an
  assert or a tap.
- Maestro waits for the screen to settle before and after each tap, and after each swipe. A
  screen that keeps ticking (the mock streams 10 ticks a second) never settles: in CI each of
  `depth-levels.yaml`'s taps took 27 to 31 s. A flow that reaches the 20-level depth ladder,
  Arbitrage or Strategy Builder on the live feed gives every `tapOn`, `scrollUntilVisible` and
  `swipe` after `onboarding-live.yaml` the field `waitToSettleTimeoutMs: 500`. The watchlist it
  starts on ticks too, and on a screen that settles the field changes nothing. A string
  `tapOn: "Tools"` cannot take it: write `text: "Tools"` under `tapOn:`. `scripts/e2e-ids.test.mjs`
  checks it.
- On Android, `hideKeyboard` presses Back. Use it only right after `inputText`, where the keyboard
  is up; otherwise it leaves the screen. To leave a screen whose keyboard may or may not be up,
  repeat `back` while one of its ids is visible.
- A button that waits for a read (Confirm in the review, Modify order) is tapped with
  `enabled: true`.
- The first LIVE order a flow sends (a cleared app) shows the one-time notice
  (`live-risk-notice`): tap `live-risk-ack` after the confirm. ANALYZE orders never show it.
- Reach the order ticket, the modify sheet and the GTT screens through the UI, never with
  `openLink`: a link from outside the app opens the instrument sheet instead
  (`src/app/+native-intent.tsx`). `scripts/e2e-ids.test.mjs` checks it.

| Flow | Mock server | What it checks |
|---|---|---|
| `onboarding-live.yaml` | `PORT=5000 WS_PORT=8765` | the shared device sign-in subflow, which every other flow runs first: launches with `clearState`; the disclosure, the server address and the http warning, then `device-screen` with `device-code` matching `[BCDFGHJKLMNPQRSTVWXZ]{4}-[BCDFGHJKLMNPQRSTVWXZ]{4}`, `device-qr` and `device-open` in view with no scroll (`takeScreenshot: device-code`); control `{"deviceApprove":true}`, the approval of what the app asked for (Market data, Account and Trading, and Charts when a flow turned `chartSync` on first); `feed-test`, `feed-live`, `onboarding-save`; the watchlist shows a price within 10 s; no `badge-polling` and no "View only" badge |
| `onboarding-polling.yaml` | `PORT=5000 WS_PORT=off` | the same device sign-in, then the feed test fails, the profile saves in polling mode, `badge-polling` shows, and the price updates |
| `trading-analyzer.yaml` | `PORT=5000 WS_PORT=8765`, control `analyzer` | add ITC, a LIMIT buy from its instrument sheet (the ticket opens on LIMIT at the LTP; 100 is typed over it) reviewed as ANALYZE, modify, cancel, the sheet's depth into a ticket, close a position (the smart close at market), sell a holding (opens on LIMIT) |
| `watchlist-kite.yaml` | `PORT=5000 WS_PORT=8765` | the `7/250` count, sort A to Z (TCS last, below SBIN), a new group and a regroup in edit mode, the held marker, the index strip toggle, the instrument sheet's BUY and quote details |
| `gtt-analyzer.yaml` | `PORT=5000 WS_PORT=8765`, control `analyzer` (set before onboarding) | the header badge reads ANALYZE; a SELL GTT from the instrument sheet reviewed as ANALYZE, listed active as 1001 in the Orders GTT segment, then cancelled |
| `trading-semiauto.yaml` | `PORT=5000 WS_PORT=8765`, control `semiAuto` | a market buy from the instrument sheet (MARKET tapped: the ticket opens on LIMIT), the install's first LIVE order, shows the one-time notice; after "I understand" it is queued for the web Action Center and the Orders tab shows the Semi-Auto banner |
| `depth-levels.yaml` | `BROKER=dhan PORT=5000 WS_PORT=8765`, control `maxDepth` 20 | in the instrument sheet at full height, the 20-level switch shows `depth-bid-19` |
| `chart-analyzer.yaml` | `PORT=5000 WS_PORT=8765`, control `analyzer` (set before onboarding) | the chart opens from the instrument sheet (`chart-ready`, the ANALYZE badge), its `chart-bar-buy` opens the order ticket on LIMIT at the LTP, reviewed (`ticket-review` once enabled) as ANALYZE and placed, Done returns to the chart |
| `chart-controls.yaml` | `PORT=5000 WS_PORT=8765` | RELIANCE's chart (`chart-ready`) shows the bar's seven controls (`chart-bar-symbol`, `chart-bar-interval`, `chart-bar-draw`, `chart-bar-indicators`, `chart-bar-buy`, `chart-bar-sell`, `chart-bar-more`; `takeScreenshot: chart-bar`); a long press on `chart-overlay-symbol` shows `chart-price-title`, closed by `chart-price-cancel` (RF 2); `interval-sheet` (`takeScreenshot: interval-sheet`) picks `interval-row-15MIN` (the bar reads `15m`), the star `interval-star-1H` adds and then removes `interval-fav-1H` (the star is unticked first, as the web's favourites may hold 1H), `interval-range-5D` makes the bar read `5m`; `chart-bar-draw` becomes selected and then not; `chart-bar-indicators` shows "Search indicators", closed by "Close"; `chart-more-sheet` (`takeScreenshot: chart-more`), taken to full height by `chart-more-sheet-handle` each time it opens, picks `chart-more-type-HEIKIN-ASHI`, which More then shows selected, and back to `chart-more-type-CANDLESTICK`; it asserts no price and no market state |
| `search-categories.yaml` | `PORT=5000 WS_PORT=8765` | `wl-search-add`, "NIFTY30DEC26" typed: `search-tab-FUTURES` lists `search-row-NFO-NIFTY30DEC26FUT` and not the call `search-row-NFO-NIFTY30DEC2624000CE` (`takeScreenshot: search-categories`); `search-toggle-NFO-NIFTY30DEC26FUT` shows `search-added-NFO-NIFTY30DEC26FUT` and a second tap takes it away; on RELIANCE's chart, `chart-bar-symbol` opens search and a pick of `search-row-NSE-INFY` makes `chart-overlay-symbol` read `INFY` with `chart-ready` still in view |
| `tools-maxpain.yaml` | `PORT=5000 WS_PORT=8765` | Tools tab, the Max Pain tile opens the tool (`tool-ready`), its figure `Max Pain: {n}` is computed from the on-device route (matched as `Max Pain:.*`: the label and the number are two text nodes) and `tool-csp` reads `violations 0` |
| `optionchain-analyzer.yaml` | `PORT=5000 WS_PORT=8765`, control `analyzer` (set before onboarding) | the Option Chain tool shows `oc-ce-ATM`, its leg sheet's BUY opens the order ticket, reviewed as ANALYZE and placed, Done returns to `oc-screen` |
| `tools-strategy-basket.yaml` | `PORT=5000 WS_PORT=8765`, control `analyzer` (set before onboarding) | Strategy Builder opens (`tool-ready`), `tool-net` reads `ticks {n}` with n above 0, the feed state reads "Prices: Live" (or Stale), `tool-layout` reads `overflow 0` and `tool-csp` `violations 0`; then the Neutral chip, "Short Straddle" typed into "Search strategy...", its card, Add Strategy, a scroll to the Positions panel's Execute, Execute, "Execute (2)": the basket review shows 2 legs as ANALYZE with `basket-legging` and `basket-confirm` in view with no scroll, and Confirm reads `Sandbox · 2 of 2 legs placed`; after Done, Greeks and then Payoff again make the payoff's panel anew (its region, named "... payoff analysis", in the tree), its "Profit / Loss" title is found in slow steps down, or back up if a step passed it, and a swipe from the payoff's centre scrolls that centred title off the screen and shows "Maximum profit", at font 1 and 1.3 (ux-bar T16F-01, BR-1, F11-03; ruling V-R14) |
| `tools-polling.yaml` | `PORT=5000 WS_PORT=off` | with the profile saved in polling mode, Strategy Builder's `tool-net` reads `ticks 0 polls {n}` with n at least 2 within 40 s, and the page still shows its feed state ("Prices: Stale" and so on, SB-8): `tool-net` counts what native passed through, not what the page drew |
| `arbitrage-analyzer.yaml` | `PORT=5000 WS_PORT=8765`, control `analyzer` (set before onboarding) | Arbitrage's search finds `arb-row-NFO-NIFTY-NEAR-NEXT`, which opens its trade sheet; `arb-review`, pinned in its footer, is tapped with no scroll and shows the basket review as ANALYZE with `basket-confirm` in view, and Confirm reads `Sandbox · 2 of 2 legs placed` (ux-bar T16F-02, ARB-T1) |
| `account-onetap.yaml` | `PORT=5000 WS_PORT=8765` | the Account tab's `link-one-tap` opens One-tap trading (`onetap-screen`); below the fold, the F&O segment shows `onetap-FNO-NRML`, `onetap-FNO-inc` and its unit `lot`; one-tap stays off (owner 2026-11-28, ux-bar G4, G9) |
| `device-signedout.yaml` | `PORT=5000 WS_PORT=8765` | after `onboarding-live.yaml`, control `deviceRevoke`: `signedout-screen` within 20 s with `signedout-reason`; `signedout-signin` shows `device-code` again |
| `device-account.yaml` | the same | Account shows `account-signin-method` "This device", `account-device-name` and `account-device-scopes` "Permissions: Market data · Account · Trading", and no "API key" anywhere; `device-sign-out`, then `sign-out-confirm`: the grant is revoked on the mock and the app is back on the server step (`server-url`), with no `signedout-screen` |
| `device-off.yaml` | the same, control `{"deviceAuth":"off"}` (set before its one launch: a real OpenAlgo starts with device sign-in off until an admin turns it on in OpenAlgo web's Admin → Device sign-in) | launches with `clearState` after the control; the disclosure, the server address and the http warning, then `device-off-screen` with `device-off-reason` "Device sign-in is turned off on this server", `device-off-admin` "Open Device sign-in admin" (not tapped: it opens the browser) and `device-off-check` in view with no scroll (`takeScreenshot: device-off`), and no "API key" anywhere; control `{"deviceAuth":"on"}` (the admin turned it on; no restart), then `device-off-check` shows `device-code` |
| `desktop-not-yet.yaml` | the same, control `{"profile":"desktop-1.0.11"}` (set before its one launch: OpenAlgo Desktop 1.0.11, whose app-info names 1.0.11 and no product, with no device sign-in discovery; the next `reset_mock` puts 2.0.3.7 back) | launches with `clearState` after the control; the disclosure, the server address and the http warning, then `desktop-not-yet` with `desktop-not-yet-reason` "OpenAlgo Desktop does not offer device sign-in yet", `desktop-not-yet-browser` naming `http://10.0.2.2:5000` (the address as typed), `desktop-not-yet-open` "Open in browser" (not tapped: it opens the browser) and `desktop-not-yet-check` in view with no scroll (`takeScreenshot: desktop-not-yet`); no `update-floor` and no "API key" anywhere |
| `chart-sync-device.yaml` | the same, controls `chartSync` and `chartSyncDoc` `fixture` (set before onboarding) | chart sync (its design 14.6): with the mock's chart sync on, discovery offers Charts and the app asks for it, so `onboarding-live.yaml`'s approval grants `read:charts`; RELIANCE's chart (`chart-ready`), once `chart-bar-more` is tapped, shows More's `chart-setup-note` row reading "Chart setup comes from OpenAlgo web" (`takeScreenshot: chart-setup-note`), whose tap shows `chart-setup-sheet` with its explanation (`takeScreenshot: chart-setup-sheet`), closed by `chart-setup-sheet-close` |

`onboarding-device.yaml` and `trading-device.yaml` are gone (device-only design 8.4): the first
became `onboarding-live.yaml`, which every flow runs, and an analyzer order over the device's
sign-in is `trading-analyzer.yaml`'s.

The job runs every flow for `PROFILE` 2.0.3.7 only, the mock's default with device sign-in. The
mock's 2.0.3.6 profile (the candidate, with device sign-in) signs in as 2.0.3.7 does, and an older
profile, which has no discovery, stops at "Update OpenAlgo to 2.0.3.7 or later"; the compat suite
holds both. Its `desktop-1.0.11` profile is OpenAlgo Desktop without device sign-in, which goes
to its own not-yet screen, never the update screen: `desktop-not-yet.yaml` switches the running
mock to it with the `profile` control. The mock keeps device sign-in on so every flow signs in; a
real OpenAlgo starts with it off (`device-off.yaml`). Every flow starts from a reset mock
(`POST /__mock/reset`), on the mock restarted with `PORT=5000 WS_PORT=8765`, or `WS_PORT=off` for
`onboarding-polling.yaml` and `tools-polling.yaml`; `depth-levels.yaml` needs the mock started
with `BROKER=dhan` as well. A flow sets the mock's controls with `scripts/mock.js` (env `CONTROL`,
a JSON patch for `POST /__mock/control`). Run the mock yourself with `npm run mock` (2.0.3.7 by
default), then `maestro test e2e/onboarding-live.yaml` against an emulator with the release APK
installed.

The phone pass (ux-bar T16-02, T16F-03) runs `tools-maxpain`, `optionchain-analyzer`,
`tools-strategy-basket`, `arbitrage-analyzer`, `chart-analyzer`, `chart-controls`,
`search-categories`, `account-onetap`, `device-off`, `desktop-not-yet`
and `chart-sync-device` again at 360 dp (`wm density 480`), dark, font scale 1.3, each from a reset
mock. A screenshot is saved as `shots/<name>-<pass>.png`, the pass being `default` or
`360-dark-1.3x`: the ux-bar's `basket-review-360` is `basket-review-360-dark-1.3x.png`,
`arb-list-360-fs13` is `arb-list-360-dark-1.3x.png`, `arb-trade-sheet-360-fs13` is
`arb-trade-sheet-360-dark-1.3x.png` and One-tap trading at 360 dp and font 1.3 is
`onetap-360-dark-1.3x.png`. Device sign-in's: `device-code-360-dark-1.3x.png` comes from
`onboarding-live.yaml` in that pass (the code on one line, the QR and "Open approval page" in view
with no scroll), `device-off-360-dark-1.3x.png` from `device-off.yaml` (the reason, the .env line
and "Check again" in view with no scroll), `desktop-not-yet-360-dark-1.3x.png` from
`desktop-not-yet.yaml` (the reason, the browser line, "Open in browser" and "Check again" in view
with no scroll), and `chart-setup-note-360-dark-1.3x.png` and
`chart-setup-sheet-360-dark-1.3x.png` from `chart-sync-device.yaml`.

## Test IDs

The flows use the ids marked with *. The rest are listed for writing new flows. `{X}` is a part
that varies: an upper-case instrument id such as `NSE-ITC` (`{ID}`, `{EXCHANGE}`, `{SYMBOL}`), a
product or order type, or a number.

Onboarding
- `disclosure` * (the first screen until it is acked: what the app is, before the server step),
  `disclosure-mark`, `disclosure-ack` * ("I understand"; not shown again once acked)
- `onboarding-mark` (the OpenAlgo mark above the server step's form), `server-url` *,
  `server-using`, `server-continue` *, `http-ack` *; when discovery gets no answer the server step
  stays with "Couldn't check whether this server offers device sign-in. Try again."
- the turned-off screen (`/device-off`, header "Device sign-in": an OpenAlgo whose discovery
  answered but cannot sign this phone in, the usual first run since device sign-in starts off;
  there is no API key way in): `device-off-screen` *, `device-off-reason` * ("Device sign-in is
  turned off on this server", or its kin: not ready, off, did not answer the device sign-in check,
  newer than this app, links to another address, no Market data or Account), `device-off-fix` (on
  the turned-off and off screens: an admin turns it on in OpenAlgo web under Admin → Device
  sign-in, then Check again, no restart; on OpenAlgo Desktop, in its Admin page),
  `device-off-admin` * ("Open Device sign-in admin": opens {server}/admin/device-sign-in in the
  browser, on the turned-off and off screens only; on OpenAlgo Desktop "Open OpenAlgo Desktop
  admin", {server}/admin),
  `device-off-check` * ("Check again": the server step at the same address, then `device-screen`
  once it is on), `device-off-back` ("Change address"), `device-off-help` ("Setup help")
- OpenAlgo Desktop's not-yet screen (`/desktop-not-yet`, header "OpenAlgo Desktop": a Desktop
  with no device sign-in discovery, owner 2026-11-30; it never names web's 2.0.3.7 or its update
  steps): `desktop-not-yet` *, `desktop-not-yet-reason` * ("OpenAlgo Desktop does not offer device
  sign-in yet"), `desktop-not-yet-fix` (the Desktop version, and that device sign-in is coming in
  an OpenAlgo Desktop update), `desktop-not-yet-browser` * ("Until then, open {server} in this
  phone's browser for the full OpenAlgo screens.", the address as typed), `desktop-not-yet-open` *
  ("Open in browser": opens {server}/ in the browser), `desktop-not-yet-check` * ("Check again":
  the server step at the same address, then `device-screen` once Desktop offers device sign-in, or
  `device-off-screen` while it is off), `desktop-not-yet-back` ("Change address"),
  `desktop-not-yet-help` ("Setup help")
- `feed-url`, `feed-test` *, `feed-live` *, `feed-broker`, `feed-error`, `feed-help` *,
  `feed-host-cancel`, `feed-host-continue`, `onboarding-save` *
- after the sign-in: `feed-ws-hint` (the server's live feed listens only on its own computer),
  `device-viewonly-note` ("View only: Trading was not ticked. …")
- the update screen (`/update`, an OpenAlgo web with no device sign-in discovery that names no
  version of 2.0.3.7 or later; never OpenAlgo Desktop): `update-floor` * ("Update OpenAlgo to
  2.0.3.7 or later"; `desktop-not-yet.yaml` checks it is not shown), `update-version` ("This server runs OpenAlgo 2.0.3.5." or "This server does
  not say which OpenAlgo it runs."), `update-back`; `start-retry`, `start-forget`
- `help-device` (Setup help's "Device sign-in" item: OpenAlgo 2.0.3.7, the account's API key the
  phone never holds, Admin → Device sign-in where it is turned on, the approval page, Connected
  devices)

Device sign-in (onboarding's `/device`, and the signed-out screen)
- `device-screen` * (onboarding's screen)
- the code panel: `device-intro`, `device-scopes` (what it asks for, or "This server lets devices
  watch only …"), `device-code` * (`XXXX-XXXX` from `BCDFGHJKLMNPQRSTVWXZ`, one line),
  `device-open` * ("Open approval page"), `device-qr` * (not drawn past QR version 10),
  `device-link`, `device-status` ("Waiting for approval…", "Can't reach the server. Still
  trying…", "Approved. Checking the sign-in…", "Checking the server again…"), `device-expiry`
  ("Code expires in 9:12"), `device-cancel`
- its other states: `device-error` (a code not sent, a refusal of this app, final with
  `device-cancel` only, "Sign-in failed: …", or "This server no longer offers device sign-in."
  when the code endpoint went away but discovery still says on; a server whose device sign-in
  went off goes to `device-off-screen`), `device-retry` ("Try again", or "Start again" after a
  denial or an error), `device-denied`, `device-expired`, `device-restart` ("Get a new code"),
  `device-scopes-missing` (Market data or Account left out: the sign-in is revoked, never saved),
  `device-signin-again`
- after the approval: the broker check with the new token (`device-status` "Approved. Checking
  the sign-in…"; when it fails `device-error` with `device-retry` and `device-cancel`, which
  revokes the approval), `device-broker` (the broker is logged out), `device-continue`
- the signed-out screen: `signedout-screen` * ("This device was signed out"), `signedout-reason` *,
  `signedout-signin` * ("Sign in again", its one action: the saved address's server step, then
  `device-screen`, or `device-off-screen` when the server no longer signs devices in)

Watchlist
- `watch-row-{ID}` *, `watch-ltp-{ID}` *, `watch-ex-{ID}`, `watch-held-{ID}` *, `watch-flash-{ID}`,
  `watch-swipe-{ID}`, `watch-unknown-{ID}` (`watch-ltp-{ID}`, `watch-flash-{ID}` and
  `watch-unknown-{ID}` are not shown in edit mode, where a row is its symbol and the controls)
- `wl-tab-{LISTID}` (not for flows: list ids are lower case; tap a tab by its label), `wl-manage`
- `wl-search-add` *, `wl-count` *, `wl-sort` *, `wl-sort-{SORT}` * (`ADDED`, `AZ`, `CHANGE`, `LTP`,
  `EXCHANGE`), `wl-edit` *, `wl-empty-add`
- edit mode: `wl-up-{ID}`, `wl-down-{ID}`, `wl-regroup-{ID}` * (once the list has a group),
  `wl-remove-{ID}`, `wl-new-group` *, `wl-move-{N}` *, `wl-move-none`
- groups: `wl-group-{N}` *, and in edit mode `wl-group-up-{N}`, `wl-group-down-{N}`,
  `wl-group-menu-{N}` (a native menu: tap Rename or Delete by its text)
- the manage sheet: `wl-list-{N}`, `wl-list-up-{N}`, `wl-list-down-{N}`, `wl-list-rename-{N}`,
  `wl-list-delete-{N}`, `wl-new`, `wl-manage-done`
- the name sheet: `wl-name-input` *, `wl-name-save` *, `wl-name-cancel`
- `index-strip`, `index-toggle` *, `index-edit`, `index-edit-done`, `index-panel`,
  `index-panel-{ID}`, `index-pick-{ID}`, `index-{ID}` *

Search
- `search-input` *, `search-row-{ID}` * (a tap: the instrument sheet; in add mode it adds to that
  list; opened from the chart's `chart-bar-symbol`, it changes that chart in place and closes),
  `search-open-{ID}` (add mode), `search-status` (Added, Removed, This list is full (250))
- the category tabs over one search: `search-tab-{CATEGORY}` (`ALL`, `STOCKS`, `FUTURES`,
  `OPTIONS`, `INDICES`, `COMMODITIES`, `CURRENCY`; an MCX future is in Futures and Commodities),
  `search-tab-empty` ("No futures in these results. Type more of the name." when the tab holds
  none of them)
- each row's toggle for the current watchlist (the list the Watchlist tab showed last), in any
  mode: `search-toggle-{ID}` (a checkbox: a tick, which removes, holding `search-added-{ID}` *
  while the symbol is in that list; else a plus, which adds, disabled on a full list),
  `search-full` ("This list is full", above the results)

Instrument sheet
- `instrument-sheet`, `instrument-sheet-handle` * (a button: half or full height),
  `instrument-sheet-backdrop` (closes the sheet)
- the header: `inst-sub` (the exchange, LTP and change), `inst-ltp`, `inst-change`, `inst-watch`
  (an icon button: its label is "Add to {list}" or "Remove from {list}")
- `inst-unknown`, `inst-buy` *, `inst-sell`, `inst-chart`, `inst-optionchain`, `inst-gtt` *
  ("Create GTT", while the server serves GTT for the broker in this mode)
- what the account holds: `inst-held` ("You hold 100 @ 1,335.70") with `inst-held-pnl`
  ("P&L -₹370.00 (-0.28%)", at the live price), and each open position's `inst-position`
  ("Position -10 MIS @ 1,340.00") with its `inst-position-pnl`
- the depth below them, in `inst-depth-block`, carries the Depth ids (`depth-ladder`,
  `depth-levels-{N}`, `depth-bid-{N}`, `depth-ask-{N}`, the totals); at half height the sheet
  grows to keep three levels in view, and where three quarters of the screen cannot, the block is
  hidden until full height
- at full height: `inst-quote-details` *, `inst-q-{FIGURE}` (not for flows: the figure is lower
  case, one of open, high, low, close, volume, avg, ltq, ltt, oi, lc and uc; each shows only when
  the quote carries it)

Depth
- `depth-screen`, `depth-ladder`, `depth-levels-{N}` *, `depth-levels-note`, `depth-bid-{N}` *,
  `depth-ask-{N}` *, `depth-buy`, `depth-sell`, `depth-ltp`, `depth-change`, `depth-open`,
  `depth-high`, `depth-low`, `depth-prev-close`, `depth-volume`, `depth-oi`, `depth-total-buy`,
  `depth-total-sell`, `depth-chart`, `depth-footer`, `depth-error`, `depth-unknown`

Order ticket and review
- `ticket-screen`, `ticket-back`, `ticket-ltp`, `ticket-side-buy`, `ticket-side-sell` *,
  `ticket-product-{PRODUCT}` *, `ticket-type-{TYPE}` *, `ticket-qty`, `ticket-qty-units`,
  `ticket-price` *, `ticket-trigger`, `ticket-margin`, `ticket-review` *, `ticket-error`,
  `ticket-refused`, `ticket-split-note`, `ticket-issue-{ISSUE}`
- `ticket-review-step`, `review-mode-badge` *, `review-summary`, `review-split`, `review-notice`,
  `review-wait`, `review-earlier`, `ticket-confirm` *, `split-summary`, `split-child-{N}`
- `order-result` *, `order-result-id`, `order-result-status`, `result-reconcile`, `result-wait`,
  `result-sandbox`, `view-orderbook`, `open-action-center` *, `ticket-done` *
- `ticket-gtt` ("Create GTT", while the server serves GTT for the broker in this mode)
- A link that names no type opens on `ticket-type-LIMIT` with `ticket-price` at the LTP on the
  tick (or the first quote's, unless a price was typed first); `ticket-review` stays disabled with
  `ticket-issue-{ISSUE}` (ISSUE `price_required`) until a price exists. A flow that types a price
  erases the field first; one that wants a market order taps `ticket-type-MARKET`. Every entry
  point opens this way: depth's buttons, the chart's BUY and SELL and a holding's Sell. A
  position's Close (`pos-close-*`) is no ticket: it is the server-sized smart close at market
  behind a confirm. It asks nothing, and says why, while an order is working on the closing side
  or while the order book cannot be read ("Can't check your open orders right now. Try again.").
  An option leg with no bid, ask or LTP (its leg sheet
  caption reads "no quote: enter a price") opens on LIMIT with no price, and no quote fills it:
  Review waits for a typed one. Only one-tap sends MARKET.

The one-time notice before the install's first LIVE order (any order screen: the ticket, modify,
a position's close, a tool's held order or basket, one-tap, GTT)
- `live-risk-notice` * (its sheet: "Live order"), `live-risk-ack` * ("I understand": the order
  then goes, and the notice never shows again), `live-risk-cancel` (nothing is sent; the review
  stays as it was), `live-risk-backdrop` (the scrim: cancels too). A flow that sends a LIVE order
  taps `live-risk-ack` once; ANALYZE never shows it.

Basket review (a tool's held basket, Arbitrage's trade sheet)
- `basket-review` *, `basket-head`, `basket-title`, `basket-meta` ("NFO · NRML · LIMIT", "mixed"
  where the legs differ), `basket-mode-badge` *, `basket-legs` (the legs' scroll)
- `basket-leg-{N}` (`{N}` from 1, the legs' order), `basket-leg-side-{N}` (BUY or SELL, in its
  colour)
- the footer: `basket-footer`, `basket-net` (the option legs' premium, a future counting 0:
  "Net credit ₹…", "Net debit ₹…", "Net credit ≈ ₹… (1 leg at market)" or "Net premium at
  market (…)"; futures only: "Net spread +₹…"; one future: "No option premium"), `basket-margin`, `basket-legging` * (2 or more legs), `basket-notice`,
  `basket-earlier`, `basket-reason` (why confirm waits), `basket-confirm` * ("Place 2 orders"),
  `basket-back`
- once it has gone: `basket-result-text` * ("Sandbox · 2 of 2 legs placed"; "1 of 2 legs placed,
  1 unclear. Checking the order book." while an unclear leg is looked for), `basket-wait`,
  `basket-result-leg-{N}` ("Placed · #id", "Failed · …", "Unclear · check the order book" or
  "Missing · check the order book"), `basket-view-orders`, `basket-action-center`, `basket-done` *

GTT ticket (new and modify)
- `gtt-screen`, `gtt-ltp`, `gtt-type-{TYPE}` (`SINGLE`, `OCO`; not on a modify), `gtt-side-buy`,
  `gtt-side-sell` * (not on a modify), `gtt-qty`, `gtt-trigger` *, `gtt-price` *, `gtt-sl-trigger`,
  `gtt-sl-price`, `gtt-tg-trigger`, `gtt-tg-price`, `gtt-ltp-note`, each field's group
  `gtt-field-{FIELD}` (`qty`, `trigger`, `price`, `slTrigger`, `slPrice`, `tgTrigger`,
  `tgPrice`) with its mistake under it as the field's id plus `-error` (such as
  `gtt-trigger-error`), `gtt-error`, `gtt-refused`, `gtt-review` *
- `gtt-review-step`, `gtt-mode-badge` *, `gtt-summary`, `gtt-confirm` *, `gtt-back`
- `gtt-result` *, `gtt-result-id`, `gtt-done`, `gtt-view-list` * (also after an unknown outcome)

Orders
- `orderbook-screen`: the same book as its own screen with a back button (`/orderbook`, no tab
  bar), which a tool's `tool-held-orderbook` and `basket-view-orders` open over the live tool;
  Back returns to the tool
- `orders-screen`, `orders-list`, `orders-header` (the statistics and Cancel all), `orders-stats`
  (chips on Open and All orders: `orders-stat-open`, `-completed`, `-rejected`, `-buy`, `-sell`,
  each with `-chip` on its chip and `-count` on its count), `orders-cancel-all` (on Open, only
  while an order is open), `orders-empty` (Open's empty state) and its `orders-empty-action`,
  `orders-segments` (the tab strip), `orders-seg-{SEGMENT}` (`-label` on its text),
  `orders-seg-gtt` ("GTT", while the server serves GTT for the broker in this mode),
  `order-row-{ID}`, `order-status-{ID}` (the pill; `-dot` on its tone dot, `-label`
  on its text), `order-side-{ID}`, `order-qty-{ID}`, `order-price-{ID}`, `order-time-{ID}`,
  `trade-row-{ID}`
- under a tapped row: `order-details`, `order-detail-id`, `order-detail-filled`,
  `order-detail-avg`, `order-detail-trigger`, then `order-modify` *, `order-cancel` *,
  `order-depth`, `order-chart`, `order-pending`
- the GTT segment: `gtt-list`, `gtt-empty` (with `gtt-empty-create`, which opens search, and
  `gtt-empty-hint`), `gtt-row-{TRIGGER}` *, `gtt-status-{TRIGGER}` * (its text is
  the status, such as `active`), `gtt-ltp-{TRIGGER}` (active GTTs only), `gtt-modify`, `gtt-cancel` *
  (confirm: tap `Cancel GTT`), `gtt-pending`; `{TRIGGER}` is a trigger id (the mock's are digits)
- `stale-note`, `books-dropped`, `live-surprise`, `live-surprise-dismiss`
- `write-outcome`, `write-outcome-text`, `write-outcome-orderbook`, `write-outcome-dismiss` (the
  last write's line on the Orders and Portfolio tabs)

Modify
- `modify-screen`, `modify-sheet` (the sheet's ground), `modify-head-rule` (the side's rule),
  `modify-head`, `modify-head-side`, `modify-type-{TYPE}`, `modify-price` *, `modify-trigger`,
  `modify-qty`, `modify-qty-units`, `modify-ltp`, `modify-mode-badge`, `modify-check`,
  `modify-confirm` *, `modify-done`, `modify-wait`, `modify-earlier`, `modify-closing`,
  `modify-notice`, `modify-error`, `modify-refused`, `modify-issue-{ISSUE}`

Portfolio
- `portfolio-screen`, `portfolio-list`, `pf-total-pnl`, `pf-open-count`, `pf-more` (the
  positions' overflow), `pf-more-sheet`, `pf-close-all` (in that sheet), `pf-seg-holdings` *,
  `pf-seg-funds` (and pf-seg-positions, which the tests name but src builds from the segment id)
- `pos-row-{ID}` * (a tap opens `pos-sheet`), `pos-qty-{ID}` *, `pos-ltp-{ID}`, `pos-pnl-{ID}`;
  in the sheet `pos-close-{ID}` *, `pos-add-{ID}`, `pos-chart-{ID}`, `pos-sheet-qty`,
  `pos-sheet-avg`, `pos-sheet-ltp`, `pos-sheet-pnl`, `pf-sheet-out` (a sheet's close button is
  its id plus `-close`, such as pos-sheet-close)
- `hold-row-{ID}` * (a tap opens `hold-sheet`), `hold-qty-{ID}`, `hold-avg-{ID}`,
  `hold-ltp-{ID}`, `hold-pnl-{ID}`, `hold-pct-{ID}`, `hold-stats`, `hold-stat-invested`,
  `hold-stat-value`, `hold-stat-pnl`, `hold-stat-pct`, `hold-stat-day`; in the sheet
  `hold-sell-{ID}` *, `hold-add-{ID}`, `hold-chart-{ID}`, `hold-sheet-day`, `hold-sheet-value`,
  `hold-sheet-invested`
- `funds-view`, `funds-available` (the headline), `funds-updated`, `funds-{ID}`,
  `funds-collateral`, `funds-margin-used`, `funds-m2m-realised`, `funds-m2m-unrealised`
- `view-only-note` (any trading screen: the reason beside the controls a view-only phone cannot
  use), `mode-chips` (the header's chips on a screen that covers the header)

Chart
- `chart-screen` *, `chart-ready` *, `chart-mode` *, `chart-back` *, `chart-dom`,
  `chart-onetap`, `chart-polling-note`, `chart-reload`, `chart-price-title`,
  `chart-price-buy-limit`, `chart-price-sell-limit`, `chart-price-buy-stop`,
  `chart-price-sell-stop`, `chart-price-cancel` (the long press's price menu; the widget's own
  buttons are DOM, with no ids)
- the overlay line over the plot's top-left, where only `chart-back` takes a touch:
  `chart-overlay`, `chart-overlay-info` (the text and the chips, touch-through to the chart),
  `chart-overlay-symbol`, `chart-overlay-price` (the last price, in the colour of the day's
  change), with `chart-mode` and `chart-onetap` as its chips
- `chart-notices` (the banners and notes, in flow between the chart and the bar),
  `chart-bar-strip` (the bar's strip inside the bottom safe area), `chart-bar` (the pill),
  `chart-bar-symbol` (a button only once `chart-ready`: opens search for this chart, and a
  picked row is shown on this chart, on the same page), `chart-bar-interval` (the page's interval as the widget labels it, "—"
  until the page says), `chart-bar-draw` (an icon named Draw under 400 dp or above font scale
  1.0; disabled until `chart-ready`; a tap shows or hides the widget's drawing tools, and it is
  selected only once the page says they are out: each page opens with them folded, and a
  finished drawing leaves them out until Draw is pressed again), `chart-bar-indicators` (an icon named Indicators under
  400 dp or above font scale 1.0; disabled until `chart-ready`), `chart-bar-buy` *,
  `chart-bar-sell` (words always; only on a ready chart of an instrument that takes orders: the
  0.2.0 ticket or one-tap order, with One-tap trading's quantity), `chart-bar-more` (an icon
  named More under 400 dp or above font scale 1.0; opens More)
- the More sheet: `chart-more-sheet`, `chart-more-sheet-handle` (a button: 60% or full height;
  it opens at 60%), `chart-more-type-{TYPE}` (the page's chart types in its
  order, the type upper-cased: `CANDLESTICK`, `HEIKIN-ASHI`; marked on the page's current one),
  `chart-more-settings`, `chart-more-objects`, `chart-more-goto` (the widget's Settings, Objects
  and Go to date; each closes More, then the widget's dialog opens), `chart-more-depth` (Market
  depth: only for an instrument that has one, never an index), and `chart-setup-note` below
- the interval sheet (the bar's interval button opens it): `interval-sheet`, `interval-range-{ID}`
  (1D, 5D, 1M, 3M, 6M, YTD, 1Y, 5Y, ALL; a tap asks the page for the range and closes the sheet),
  `interval-fav-{KEY}` (the favourites: the web's, or 1m 5m 15m 1h D, with this phone's stars,
  only what the server offers) and `interval-row-{KEY}` (the server's intervals, Seconds to
  Months; selected on the page's current one), `interval-star-{KEY}` (a checkbox on each row; kept
  until the app opens again). `{KEY}` is the code through `intervalKey`: `5m` is `5MIN`, `1h` `1H`,
  `30s` `30S`, and `D`, `W`, `M`
- chart sync (a device signed in with Charts, OpenAlgo 2.0.3.7): `chart-setup-note` * (More's
  last row, the chart setup line: "Chart setup comes from OpenAlgo web", ", as fetched on {day} at {time}" from
  the last copy, "Chart setup from OpenAlgo web will appear when OpenAlgo can be reached", "Open
  the chart on OpenAlgo web once to bring its setup here", "Chart setup changed on OpenAlgo web.
  Reopen the chart to see it.", the no-Charts and update-the-app sentences, and for 4 s after a
  change made here "Changes made here last until the app is opened again"; no line offers a
  sign-in), `chart-setup-sheet` * (the line's sheet: the explanation), `chart-setup-sheet-close` *,
  `chart-setup-dropped` (one per study this phone left out, with why), `chart-setup-left`
  ("Drawings on {n} instruments stayed on OpenAlgo web.")

Tools
- the tab: `tools-grid`, `tool-tile-{ID}` * (the tool's web id in upper case, such as `MAXPAIN` or
  `PORTFOLIO-BACKTESTER`), `tool-tile-note-{ID}` (on a tool that does not open here: "Needs
  OpenAlgo {version}" or "Not in this build yet")
- the tool screen: `tool-screen`, `tool-back` *, `tool-title` (a tap scrolls the page to its top;
  it names the page the entry shows), `tool-mode`, `tool-subtitle` (the line under the header,
  with the status badges), `tool-subtitle-text` (also a long load's `{label}: {done} of {total}`:
  "Expiries" on Strike Profile and Vol Surface, "Price history" on Straddle Chart; and "Live
  prices paused for {n} contracts: a tool streams at most 120."),
  `tool-progress` (the load's bar), `tool-body`, `tool-dom`, `tool-skeleton`, `tool-reload`,
  `tool-unavailable` (a broken link or an id the app does not ship)
- Vol Surface's header: `tool-vs-map`, `tool-vs-3d` (Map | 3D, remembered on the device; Map by
  default below 768 dp)
- the backtests and payoffs (Portfolio and SIP Backtester, Portfolio Analyzer, Strategy Builder
  and its portfolio): `tool-sim-notice` ("Historical simulation or
  projection. Past results do not guarantee future returns. Not investment advice.", one muted
  caption under the header)
- Strategy Portfolio: `tool-note` ("Strategies saved on the OpenAlgo web don't appear here. This
  list is kept on this phone and goes into Backup."), `tool-note-text`, `tool-note-dismiss` (its
  ×: the note stays away on this profile until a restore)
- its probes, each a 1×1 text read by its label: `tool-ready` * (`page {id}`), `tool-csp` *
  (`violations {n}`), `tool-layout` * (`overflow {n}`, once the page has measured itself),
  `tool-net` * (`ticks {n} polls {m}`: the market_data frames the page was sent, and its multiquotes
  answered; under polling RF 6 wants `polls` above 0 within 6 s of the page opening)
- a held order's review: `tool-held-sheet`, `tool-held-scroll`, `tool-held-head`,
  `tool-held-review`, `tool-held-mode`, `tool-held-summary`, `tool-held-notice`,
  `tool-held-earlier`, `tool-held-wait`, `tool-held-footer`, `tool-held-confirm`,
  `tool-held-cancel`, `tool-held-result`, `tool-held-orderbook`, `tool-held-done`,
  `tool-held-queue` (in the footer while more orders from the tool wait: "1 more order from this
  tool is waiting")
- a held basket's sheet: `tool-held-basket`, `tool-held-basket-backdrop`; its review carries the
  Basket review ids

Option chain (`/optionchain/{key}`, and the Option Chain tool)
- `oc-screen` *, `oc-screen-incomplete` (a link that names no chain), `oc-back`
- the header: `oc-underlying` (a tap opens the underlying picker), `oc-spot-ltp`,
  `oc-spot-change` (its change and percent), `oc-mode`,
  `oc-polling-note` (polling only: "Polling: prices refresh every 5 s." or 10 s),
  `oc-expiry-{N}` (the two nearest expiries' chips, `0` the nearest: "02 Dec · 2d" or "Today"),
  `oc-expiry` ("More": every expiry; outside the chips' scroll, always in view), `oc-greeks` (the Price/Greeks switch), `oc-count` ("±10"),
  `oc-greek-{GREEK}` (Greeks view; not for flows: the Greek is lower case, one of iv, delta,
  gamma, theta and vega), `oc-sides` (the CALLS | PUTS line over the column heads), `oc-colhead`
- the ladder: `oc-ladder`, `oc-row-{STRIKE}` (a strike's `.` is `_`), `oc-ce-{STRIKE}`,
  `oc-pe-{STRIKE}` (a side: a tap opens its leg sheet), `oc-ce-ATM` *, `oc-pe-ATM` (the strike
  nearest the live spot), `oc-ce-ltp-{STRIKE}`, `oc-pe-ltp-{STRIKE}`, `oc-ce-oi-{STRIKE}`,
  `oc-pe-oi-{STRIKE}`, `oc-oibar-ce-{STRIKE}`, `oc-oibar-pe-{STRIKE}`, `oc-spot` (the live spot
  between its strikes), `oc-jump-atm` (while ATM is off screen), `oc-footer` (PCR, OI totals and
  "Updated hh:mm:ss")
- states: `oc-skeleton` (its rows `oc-skeleton-row-{N}`, jest only), `oc-error` (with "Try again"), `oc-refresh-error`, `oc-empty-expiry`
  ("Pick another expiry"), `oc-empty-retry` ("Try again": no expiries listed, read the list
  again), `oc-empty-underlying`
- the pickers: `oc-underlying-sheet`, `oc-pick-search`, `oc-exchange-{EXCHANGE}`,
  `oc-pick-{UNDERLYING}`, `oc-expiry-sheet`, `oc-expiry-row-{N}`, `oc-count-sheet`, `oc-count-{N}`
- a leg's sheet: `oc-leg-sheet`, `oc-leg-title`, `oc-leg-sub`, `oc-leg-ltp`, `oc-leg-lots`
  ("2 lots · 150 qty"), `oc-leg-lots-inc`, `oc-leg-lots-dec`, `oc-leg-trade`, `oc-leg-buy` *,
  `oc-leg-sell`, `oc-leg-buy-caption`, `oc-leg-sell-caption` ("at 120.55 ask"), `oc-leg-chart`,
  `oc-leg-depth`, `oc-leg-greeks` (the facts: bid, ask, OI, volume and the five Greeks)

Arbitrage (`/tools/arbitrage`: the native calendar-spread scanner)
- `arb-screen`, the header `arb-header`: `arb-back`, `arb-mode` (LIVE or ANALYZE), `arb-conn`
  ("Feed: live", "Feed: polling" or "Feed: connecting"; it stands in for the Polling badge),
  `arb-refresh` (within 10 s of the last snapshot it sends nothing and the status line says
  "Updated 4 s ago");
  `arb-status` (the line under it, with `badge-http` and `badge-broker` at its end),
  `arb-status-text` ("212 of 604 pairs · ranked 14:32:05", " · visible rows every 5 s" when
  polling, "NFO closed · showing MCX" after NFO's close), `arb-legend` (the marks' legend at the
  line's end, "Live" by `arb-legend-live` and "Stale" by `arb-legend-stale`; it gives way to
  `badge-http` and `badge-broker`)
- the filters: `arb-filter-bar`, `arb-search` *, `arb-search-clear`, `arb-rerank` ("Re-rank", in
  the bar's first row beside `arb-filters` while a snapshot that could not re-rank under the
  reader has a new order), `arb-filters` (opens the
  filters sheet), `arb-filters-count` (how many of its filters are on), `arb-ex-{EXCHANGE}`
  (`ALL`, `NFO`, `MCX`), `arb-type-{TYPE}` (`ALL`, `NEAR-NEXT`, `NEAR-THIRD`); the sheet:
  `arb-filters-sheet`, `arb-min` (minimum spread %), `arb-liquid` ("Two-sided quotes only"),
  `arb-filters-clear`
- the list: `arb-list`, `arb-row-{EXCHANGE}-{UNDERLYING}-{TYPE}` * (such as
  `arb-row-NFO-NIFTY-NEAR-NEXT`; a ranked list may not mount a row below the fold: search for it
  first), and in each row `arb-row-fresh-{ID}`, `arb-row-near-{ID}`, `arb-row-far-{ID}` (the mids,
  when the row is wide enough), `arb-row-pct-{ID}` (spread %), `arb-row-net-{ID}` (net per unit),
  where `{ID}` is the row's `{EXCHANGE}-{UNDERLYING}-{TYPE}`
- states: `arb-skeleton`, `arb-downloading` ("Downloading the NFO and MCX contract lists…"),
  `arb-no-master` (with `arb-retry`), `arb-snapshot-error` (with Retry), `arb-no-match` (with
  `arb-clear-filters`), `arb-closed` ("NFO is closed (opens 09:15 IST). …")
- the trade sheet: `arb-trade-sheet`, `arb-trade-sheet-body` (the form's scroll),
  `arb-trade-sheet-footer` (the pinned `arb-issue` and `arb-review` *), `arb-trade-sheet-backdrop`,
  `arb-trade-title` ("NIFTY calendar spread"), `arb-trade-sub` ("NFO · 26 Nov → 29 Dec"),
  `arb-expiry-note` ("Near month expires in 2 days"), `arb-dir-short`, `arb-dir-long`,
  `arb-limit`, `arb-market`, `arb-nrml`, `arb-mis`, `arb-lots`, `arb-lots-inc`, `arb-lots-dec`
- each leg: `arb-near-leg`, `arb-near-action` (BUY or SELL), `arb-near-bid` ("Bid 26,010.00 × 450",
  or "No bids"), `arb-near-ask` ("Ask 26,012.80 × 75", or "No offers"; a tap on either makes it
  the limit; each flashes for 400 ms as it moves, never under reduced motion), `arb-near-qty` ("75 (1 × 75)"), `arb-near-price` (LIMIT only), and the same
  `arb-far-leg`, `arb-far-action`, `arb-far-bid`, `arb-far-ask`, `arb-far-qty`, `arb-far-price`
  (a price is read on its leg's tick: Review with the field still focused reviews it there)
- `arb-net` ("Net +167.30 per unit · 0.64% of near mid"), `arb-net-mine` ("At your prices
  +167.30", LIMIT only), `arb-prices-live` ("Use live prices"); `arb-review` opens the Basket
  review in the same sheet

Status
- `badge-http`, `badge-polling` *, `badge-broker`, `mode-badge`
- `banner-banned`, `banner-broker`, `banner-polling`, `broker-banner-login`,
  `broker-banner-recheck`
- `banner-device-off` (the device's sign-in turned off on the server, no longer offered, or
  refused; "Try again" for each: the fix is on the server, Admin → Device sign-in in OpenAlgo web
  or OpenAlgo 2.0.3.7 or later)
- `banner-semi-auto` *, `banner-semi-auto-blocked`, `blocked-open-action-center`

Lock
- `lock-overlay`, `lock-unlock`, `lock-forget` ("Forget the saved sign-in and set up again",
  once the stored sign-in failed to read twice: deletes the tokens and the marker)

Account
- `account-screen`, `account-url`, `account-version` ("OpenAlgo 2.0.3.7", or "OpenAlgo version
  unknown"), `account-feed`, `app-version`
- `link-server`, `link-diagnostics`, `link-lost-phone`, `link-backup`, `link-help`
  ("Help & about": opens Help, whose `help-disclosure` keeps the disclosure reachable after
  onboarding)
- `server-save`, `broker-status`, `broker-login`; a new address with no device sign-in discovery
  below OpenAlgo 2.0.3.7 shows the address's error lines ("Update OpenAlgo to 2.0.3.7 or later. This address runs OpenAlgo …",
  then the native and Docker steps); one that does not take this device's sign-in:
  `server-no-device` (no device sign-in there: turned off, or an OpenAlgo older than 2.0.3.7),
  `server-not-this` (another server, or one that does not know this phone); nothing is saved
- the Sign-in group (device sign-in design 12.1): `account-signin`, `account-signin-method` *
  ("This device"), `account-device-name` * ("'Pixel 8'"), `account-device-scopes` *
  ("Permissions: Market data · Account · Trading"), `account-device-since` ("Signed in 28 Nov
  2026", the IST day), `account-device-viewonly` * (a device without Trading), `device-sign-out` *
  ("Sign out of this device": the one way out, `/account/sign-out`)
- `badge-view-only` (in the tabs header, between `badge-broker` and `mode-badge`: "View only", a
  device signed in without Trading, whose orders are refused unsent)
- `analyzer-semi-auto`, `analyzer-device` ("On a signed-in device, switch LIVE and ANALYZE on the
  OpenAlgo web.": the mode is read and badged, never switched in the app)
- `link-one-tap` * ("One-tap trading": its own screen), `link-one-tap-state` (On or Off), `pref-app-lock`, `pref-hide-content`, `pref-update-check`, `account-update`, `app-lock-unavailable`,
  `lock-after-{MS}`, `theme-{MODE}` (no `pref-confirm-live`: live actions ask no biometrics, owner 2026-11-28)
- One-tap trading (`/account/one-tap`): `onetap-screen` *, `pref-chart-onetap` (the chart's one-tap
  switch), `pref-chart-onetap-caption` (it sends MARKET orders), `onetap-defaults-caption`, then
  per segment the broker trades `onetap-{SEGMENT}` (`EQUITY`, `FNO`, `CURRENCY`, `COMMODITY`,
  `CRYPTO`), its products `onetap-{SEGMENT}-{PRODUCT}` * (CNC or MIS for equity, NRML or MIS
  elsewhere; 44 px tall), its quantity `onetap-{SEGMENT}-qty` with `onetap-{SEGMENT}-dec` and
  `onetap-{SEGMENT}-inc` *, and `onetap-{SEGMENT}-unit` * ("share" or "shares", "lot" or "lots")
- Diagnostics: `diag-summary` (first: "All checks OK", or "2 problems: ..." naming each in plain
  words), `diagnostics-copy`, `diagnostics-refresh`, `diag-signin` ("This device, {status}",
  the scopes, the access token's seconds left, the last refresh's age and failures; never a token,
  a code or the device id), `diag-caps-summary` ("9 of 10 on, GTT on"), `diag-caps-toggle` (a 44 dp
  button: Show or Hide), then while shown `cap-{FEATURE}` and `cap-gtt`, `diag-feed`,
  `diag-log-toggle` (a 44 dp button: "Show 200" or Hide)
- Lost phone: `lost-step-1` (the one step: sign the device out on the web's Connected devices),
  `lost-password` ("No web access to hand? Changing your OpenAlgo password also signs out every
  device.")
- Sign out of this device: `sign-out-confirm` *, `sign-out-delete`, `signout-backup`,
  `signout-revoke-failed` (OpenAlgo could not be reached to sign it out there) and
  `signout-anyway` ("Sign out on this phone", in place of `sign-out-confirm`)
- `backup-screen`, `backup-create`, `backup-found`, `backup-summary`, `backup-note`,
  `backup-error`, `backup-dropped`, `backup-restore`, `restore-chart`, `restore-strategies`, `restore-merge`, `restore-replace`,
  `backup-sync-note` (on a device whose chart follows OpenAlgo web: "Chart drawings restored here
  are replaced by OpenAlgo web's at the next open."), `backup-before-sync` ("Chart setup from
  before OpenAlgo web sync": the chart records from before the first sync, shared as a backup file)

Help (Setup help, from onboarding's feed step and the polling banner)
- `help-disclosure` (About: the disclosure's three lines, always shown)

Update banner (tabs)
- `update-banner`, `update-view`, `update-dismiss`

Shared
- `skeleton`, `sheet-backdrop`, `toast`

Order confirms are native dialogs, so the flows tap their button by its text (`Cancel order`,
`Close position`). The tab bar has no ids either: tap a tab by its label.
