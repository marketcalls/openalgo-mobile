# OpenAlgo Mobile: how we work

OpenAlgo Mobile is the Android phone app for a self-hosted OpenAlgo server: watchlists, charts, option tools, orders,
GTT, positions and holdings. It signs in with OpenAlgo's device sign-in and talks only to the user's own server. The
designs and plans are in `docs/superpowers/specs/` and `docs/superpowers/plans/`; read the one for an area before
changing its behaviour.

## Product rules

- **BUY is blue and SELL is orange** wherever a direction is shown (the v3 palette, owner decision 21 Dec 2026).
  **PROFIT is green and LOSS is red.**
- **Device sign-in only.** A server is accepted when its discovery offers device sign-in. **OpenAlgo Desktop**
  (1.0.x) has none yet: detect it by the discovery `product` field or a 1.x version and show the "not yet" screen.
- **Copy.** Never call OpenAlgo "algorithmic trading": it is a self-hosted trading ecosystem. No broker names or logos,
  no profit claims and no emoji in the app, the docs, commits, PRs or release notes.

## Markets: India today, crypto now, global next

OpenAlgo has Indian brokers, two crypto brokers (Delta Exchange, and CoinDCX since 18 Dec 2026), and global brokers
such as IBKR and Alpaca are planned upstream. The app was built for India, and a 22 Dec 2026 audit found it shows
crypto wrongly in places and would break on a global broker. So:

- **Add no new India-only assumption.** No new hard-coded `₹`, `en-IN` lakh grouping, `Asia/Kolkata`, IST session
  table, NSE or NIFTY default, `CNC`/`MIS`/`NRML`-only product list, or whole-number-only quantity. Take currency,
  grouping, time zone, products, exchanges and quantity step from the instrument or the broker, and where the app
  has no such source yet, keep the India value in one named place so it can be swapped.
- **The broker map is generated.** `src/market/brokers/registry.ts` comes from upstream `broker/*/plugin.json` at
  `openalgo.ref` through `npm run gen:frontend`. An unknown broker falls back to `IN_stock`, so regenerate when
  upstream adds a broker (CoinDCX is missing at 0.6.0).
- **Global support needs the server first.** Upstream refuses non-Indian exchanges today, and its global-market spec
  (`docs/superpowers/specs/2026-07-13-global-market-architecture-design.md` in openalgo) plans a per-venue
  capability manifest with currency and fails closed. Design the app's market profile to match that spec, not around
  it.

## Security rules (never break these)

- The device token and refresh token live only in the Android Keystore through expo-secure-store. They never reach a
  WebView, a bridge message, a log, a crash report, a test snapshot or a backup.
- Never commit `.env` files, keys, keystores or tokens. Tests build any token-shaped value at run time. Never write or
  repeat an API key or token the owner pastes.
- Run `gitleaks git --redact --log-opts="origin/main..HEAD"` before every push, and chain the push after it with `&&`
  so a finding stops the push.
- Never read or touch the signing folder `/Users/openalgo/openmobile/openalgo-mobile-signing`, and never touch the
  owner's running OpenAlgo server at `/Users/openalgo/openmobile/openalgo` or its ports 5000 and 8765 unless the owner
  asks. Read OpenAlgo's source from a separate clone.
- Never type a password, a code or a 2FA answer for the owner: stop and ask them to sign in or approve.
- **A LIVE account is real money.** When testing or recording against a server in LIVE mode, never tap Place,
  Confirm, Submit or Review, never exit, modify or cancel an order or position, never turn on one-tap trading and
  never sign out.

## How to change code

- **Test first.** Write the failing test, watch it fail, then write the code. Bug fixes start with a test that
  reproduces the bug.
- **Root cause first.** On a failure, read the logs and the debug artifacts before changing anything. Fix the cause,
  not the symptom.
- **Check on a device what tests cannot see.** RNTL does not run Android's EditText, keyboard or text measurement:
  type into fields with the on-screen keyboard and look at text at 320 dp and font scale 1.3. Example: on Android,
  `selectTextOnFocus` on a field that is empty when focused made the first typed digit vanish (1200 became 200),
  and no screen test could see it. `test/no-select-on-focus.test.ts` now keeps that prop out of `src`.
- **Before every push, run what CI runs** and check each exit code (do not pipe a check into `tail`, which hides its
  exit code):
  `npx biome ci . && npx tsc --noEmit && npx depcruise src --config .dependency-cruiser.cjs && npx jest && npm run test:scripts && npm run test:compat && npm run tokens:check && npm run gen:frontend:check && npm run export && npm run bundles`
  CI also runs `npx expo install --check` and `npx expo-doctor`; `expo.install.exclude` in `package.json` holds a
  release at the Expo SDK patch versions it was tested with.
- **e2e flows must hold at any hour and any landing.** Market hours change what the server returns (NFO closes at
  15:30 IST while MCX runs to 23:30); a swipe can fling a little further than expected. Assert on what is true in
  every case, and look for the same pattern in the other flows before re-running CI.
- **Bundle budgets.** A change that grows a bundle past its budget needs a rebaseline commit that says why.
- **Import boundaries** live in `.dependency-cruiser.cjs`; change a rule there only with a reason in the commit.
- **Commits.** Conventional prefixes (`feat`, `fix`, `test`, `docs`, `chore`, `ci`, `build`, `style`), a subject that
  says what is now true, and a body that says why.
- **Branches.** Work on a branch and open a pull request into `main`; merge with a merge commit once its CI is green.
- **Load.** The owner's Mac runs at most two heavy jobs at once (test suites, exports, builds, background agents).

## Release process (no shortcuts)

1. A pull request into `main` with its CI all green, e2e included (about 100 minutes; there is no sharding).
2. Merge with a merge commit; `main`'s push CI all green.
3. Download the `android-apk` artifact from that run and run
   `node scripts/release-check.mjs <apk> --version X.Y.Z --min-version-code <last release's code>`. The version code
   is the CI run number.
4. Tag `vX.Y.Z` (annotated) on the merge commit, publish the GitHub release with the APK and its `.sha256` and the
   notes from `docs/releases/`, and verify the published asset with `shasum -c`.
5. Google Play uploads and store listing changes need the owner's OK each time.

## Where things are

- Release notes: `docs/releases/`. Play listing material: `docs/play/`.
- The pinned OpenAlgo frontend: `openalgo/`, at the commit in `openalgo.ref` (`npm run sync-openalgo -- --extract`).
- The TV app that shares sign-in, chart sync and the chart page: `marketcalls/openalgo-tv`; say in a commit to a
  shared file whether the TV needs the same change.
- The chart library: `openalgo-charts` on npm (`marketcalls/openalgo-charts`).
