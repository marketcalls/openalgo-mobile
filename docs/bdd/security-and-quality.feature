@area:security-and-quality
Feature: Security, privacy, accessibility and release quality
  Cross-cutting rules that every screen and build keeps.

  @MOB-NFR-SEC-01 @unit:src/core/auth/tokenStore.test.ts @unit:src/core/credentials/lock.test.ts
  Scenario: Tokens live only in the secure store
    Given the phone is signed in
    When the app starts
    Then it is locked with no token in memory
    And the tokens are read from the secure store only after the unlock

  @MOB-NFR-SEC-02 @e2e:device-account.yaml @unit:test/compat/deviceSignIn.test.ts
  Scenario: No request carries an API key
    When the app calls any endpoint
    Then it sends the device token as a Bearer credential
    And no request carries an API key
    And Account shows no "API key" text and no way to enter one

  @MOB-NFR-SEC-03 @unit:src/core/log/logger.test.ts
  Scenario Outline: The log masks credentials
    When a log line carries <value>
    Then the line shows it masked

    Examples:
      | value                     |
      | an apikey field           |
      | an apikey= query value    |
      | a bare 64-hex string      |
      | a Bearer credential       |
      | an oadr_ token            |
      | a JWT-shaped string       |
      | a user_code= value        |

  @MOB-NFR-SEC-04 @unit:test/app.config.test.ts
  Scenario: No app data in Android backups
    Then the Android build has backups off
    And the data extraction rules keep every file, database and setting out of cloud backup and device transfer

  @MOB-NFR-SEC-05 @unit:src/core/config/urlRules.test.ts @unit:src/core/auth/discovery.test.ts @unit:src/features/onboarding/screens/screens.test.tsx
  Scenario Outline: Transport rules
    When the server or its live feed is <address>
    Then the app <does>

    Examples:
      | address                                         | does                                              |
      | an https address on the internet                | connects with no warning                          |
      | an http address on the internet                 | refuses it                                        |
      | an http address on the home network             | connects after the Not encrypted warning          |
      | a ws:// feed on a public host                   | refuses it and opens no socket                    |
      | a discovery URL on another origin               | refuses the discovery as pointing elsewhere       |

  @MOB-NFR-SEC-08 @unit:src/core/platform/privacy.test.ts
  Scenario: The app switcher never shows the app on iOS
    Given the phone runs iOS
    When the app goes to the app switcher
    Then its snapshot is blurred

  @MOB-NFR-SEC-06 @unit:src/features/tools/tools.test.tsx @unit:src/dom/gateway/tools.test.ts @script:scripts/patch-dom-webview.test.mjs
  Scenario: Web content is contained
    Given a release build
    Then the chart's and the tool pages' WebViews cancel every navigation off their own bundle
    And a tool page reaches only its allowlisted routes, never Remote MCP, OAuth or discovery
    And a tool page that reports no Content Security Policy in force is not shown

  @MOB-NFR-SEC-07 @unit:test/app.config.test.ts @script:scripts/check-bundle-keys.test.mjs @manual
  Scenario: The build blocks needless permissions and is scanned for secrets
    Then the Android build blocks the storage, media-images and system-alert-window permissions
    And CI scans the git history and the exported bundles for secrets before any build

  @MOB-NFR-SEC-09 @unit:src/core/update/check.test.ts @manual
  Scenario: Nothing goes to a third party but the update check
    Then the only request not to the trader's server is the GitHub build's daily anonymous release check
    And the app has no analytics or crash-reporting SDK

  @MOB-NFR-A11Y-01 @unit:src/ui/StatusBadges.test.tsx @unit:src/features/chart/components/ChartBar.look.test.ts @unit:src/features/account/screens/AccountScreen.look.test.tsx
  Scenario: Text contrast
    Then text reads at 4.5:1 or better against its background, in the light and the dark theme

  @MOB-NFR-A11Y-02 @unit:src/features/optionchain/optionchain.test.tsx @unit:src/features/arbitrage/arbitrage.test.tsx
  Scenario: Touch targets
    Then every control is at least 44 dp

  @MOB-NFR-A11Y-03 @e2e:onboarding-live.yaml @e2e:device-off.yaml @e2e:desktop-not-yet.yaml @e2e:chart-sync-device.yaml @unit:src/features/chart/components/ChartBar.fit.test.tsx
  Scenario: Narrow screens and large text
    Given a 360 dp screen, the dark theme and font scale 1.3
    Then the device code, the turned-off screen, the Desktop not-yet screen and the chart setup line fit with their main action in view
    And no text is cut

  @MOB-NFR-A11Y-04 @unit:src/features/watchlist/watchlist.test.tsx @unit:src/features/optionchain/optionchain.test.tsx
  Scenario: Reduced motion
    Given the phone asks for reduced motion
    Then prices never flash

  @MOB-NFR-A11Y-05 @unit:src/features/chart/bar.test.tsx @unit:src/ui/LockOverlay.test.tsx
  Scenario: Screen readers
    Given the chart's bar shows Indicators as an icon on a 360 dp screen
    Then a screen reader names it Indicators
    And the lock cover hides what it covers from assistive technology

  @MOB-NFR-A11Y-06 @unit:test/no-select-on-focus.test.ts
  Scenario: A typed digit is never lost
    When the trader taps an empty price or quantity field
    Then the field does not select its text
    And so Android never drops the first digit typed into it

  @MOB-NFR-A11Y-06 @unit:src/ui/cursorAtEnd.test.tsx @unit:test/number-fields-cursor.test.ts @e2e:trading-analyzer.yaml
  Scenario: A digit typed into a number field goes after the figure
    Given an open order whose price field shows 100.00, right-aligned
    When the trader taps the field left of the figure
    Then the cursor goes after the last digit
    And after erasing and typing 101 the order's price reads 101.00

  @MOB-NFR-PERF-01 @script:scripts/check-bundles.test.mjs @script:scripts/bundle-limits.test.mjs
  Scenario: Bundle budgets
    When CI exports the bundles
    Then each bundle stays within 5 percent of its baseline and under its hard limit in bundle-baseline.json

  @MOB-NFR-PERF-02 @manual
  Scenario: Device performance bars
    When the release build is measured on a phone
    Then a cold start takes 3.5 s or less and a chart or tool opens in 2.5 s or less

  @MOB-NFR-PERF-03 @unit:src/features/chart/screen.test.tsx
  Scenario: A hidden chart costs nothing
    Given a chart is hidden behind the order ticket
    Then it polls no quotes and makes no history call until it is in front again

  @MOB-NFR-PERF-04 @unit:test/compat/budgets.test.ts @unit:src/core/realtime/polling.test.ts
  Scenario: Request budgets
    Given a live watchlist
    Then it makes one multiquotes call in 10 s and no other steady REST call

  @MOB-NFR-REL-01 @unit:test/compat/trading.test.ts @unit:src/market/orders/submit.test.ts
  Scenario: A write is never retried
    When an order's reply is lost
    Then the order was sent exactly once
    And the app finds its outcome in the order book

  @MOB-NFR-REL-02 @unit:test/compat/deviceSignIn.test.ts
  Scenario: Token renewal survives a lost answer
    Given twenty reads wait on a lapsed access token
    Then they share one refresh
    And a refresh whose answer was lost is recovered within the 60 s grace

  @MOB-NFR-REL-03 @manual
  Scenario: The end-to-end flows hold at any hour
    When CI runs the e2e flows at any hour, an NFO session closed included
    Then their assertions hold, whatever the swipe's landing

  @MOB-NFR-REL-04 @unit:src/features/chart/screen.test.tsx
  Scenario: A page that failed while hidden loads again in front
    Given a chart's first load failed while it was hidden
    When the chart comes to the front
    Then it loads again

  @MOB-NFR-MKT-01 @unit:src/core/realtime/marketHours.test.ts
  Scenario Outline: Market sessions in IST
    Then <exchange> is open from <open> to <close> on a weekday

    Examples:
      | exchange | open  | close |
      | NSE      | 09:15 | 15:30 |
      | NFO      | 09:15 | 15:40 |
      | CDS      | 09:00 | 17:00 |
      | MCX      | 09:00 | 23:55 |

  @MOB-NFR-MKT-02 @unit:src/core/realtime/marketHours.test.ts
  Scenario: Crypto is always open
    Then CRYPTO counts as open at any hour on any day

  @MOB-NFR-MKT-03 @manual
  Scenario: No new India-only assumption
    When new code needs a currency, grouping, time zone, product list, exchange or quantity step
    Then it takes it from the instrument or the broker
    But where there is no such source yet, it keeps the India value in one named place

  @MOB-NFR-UI-01 @unit:src/dom/chart/chart.test.ts
  Scenario: The v3 colours
    Then candles rise in profit green and fall in loss red
    And BUY is blue and SELL is orange

  @MOB-DIST-01 @unit:src/core/platform/distribution.test.ts @unit:src/features/account/account.test.tsx
  Scenario: The Play build has no GitHub update check
    Given the app was built with OPENALGO_DISTRIBUTION play
    Then it never asks GitHub for a release and Account has no update switch

  @MOB-DIST-02 @unit:test/app.config.test.ts
  Scenario: The versionCode comes from the build number
    Given BUILD_NUMBER is set by CI to the workflow run number
    Then the Android versionCode and the iOS buildNumber are that number

  @MOB-DIST-04 @script:scripts/release.test.mjs
  Scenario: The release check
    When the release APK is checked with scripts/release-check.mjs
    Then it passes only with the release certificate, the package in.openalgo.mobile, the version name and a versionCode above the last release's

  @MOB-DIST-03 @manual
  Scenario: CI gates every build
    When a change is pushed or a pull request is opened against main
    Then lint, typecheck, unit, script and compat tests, the bundle budgets and the secret scans pass before any build starts

  @MOB-DIST-05 @manual
  Scenario: An upgrade keeps what the trader has
    Given OpenAlgo Mobile 0.5.1 is installed and signed in
    When the trader installs 0.6.0 over it
    Then the sign-in, watchlists, chart drawings and settings are kept
