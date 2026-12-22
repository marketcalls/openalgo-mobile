# OpenAlgo Mobile docs

Everything in `docs/`, one line each. The product documents describe the app as it ships; the
design specs and plans record intent at the time they were written, and where they differ from the
code, the code is the truth (the PRD's section 10 lists the differences that matter).

## Product

- [`PRD.md`](PRD.md): the product requirements for OpenAlgo Mobile 0.6.0, every requirement traced to code and tests.
- [`bdd/README.md`](bdd/README.md): the BDD specification's layout, tag conventions and coverage table.
- [`bdd/*.feature`](bdd/): one Gherkin feature file per product area, each scenario tagged with its requirement and what verifies it.

## Release notes

- [`releases/v0.2.0.md`](releases/v0.2.0.md): 0.2.0, device sign-in only, the watchlist and instrument sheet, GTT, the chart, the Option Chain and 18 tools.
- [`releases/v0.3.0.md`](releases/v0.3.0.md): 0.3.0, the full-screen chart with one bottom bar, and search category tabs.
- [`releases/v0.4.0.md`](releases/v0.4.0.md): 0.4.0, missed candles filled at once, candles built as the web builds them, the first Google Play build.
- [`releases/v0.5.0.md`](releases/v0.5.0.md): 0.5.0, the chart opens on the latest candles, tap a candle, custom intervals, bar replay, zoom on tool charts.
- [`releases/v0.5.1.md`](releases/v0.5.1.md): 0.5.1, a fix release: tool chart zoom stays, three depth levels at half height, Indian formats on the tool pages.
- [`releases/v0.6.0.md`](releases/v0.6.0.md): 0.6.0, every screen in the v3 design, with readability and fit fixes.

## Google Play

- [`play/README.md`](play/README.md): the Play build and what is left to do for the listing, in order.
- [`play/console-answers.md`](play/console-answers.md): the Play Console's App content answers, each with the code that makes it true.
- [`play/privacy-policy.md`](play/privacy-policy.md): the source text of the app's privacy policy, published at https://openalgo.in/privacy.
- [`play/signing.md`](play/signing.md): the owner's steps for Play App Signing with the existing release key.

## Design specs (`superpowers/specs/`)

- [`2026-11-23-openalgo-mobile-phase1-design.md`](superpowers/specs/2026-11-23-openalgo-mobile-phase1-design.md): the phase 1 design: intent, goals, decisions, architecture, budgets and the later scope rulings.
- [`2026-11-28-device-signin-design.md`](superpowers/specs/2026-11-28-device-signin-design.md): device sign-in on the app side.
- [`2026-11-28-device-signin-integration.md`](superpowers/specs/2026-11-28-device-signin-integration.md): device sign-in, the merge step after its four tracks.
- [`2026-11-28-device-signin-track-A.md`](superpowers/specs/2026-11-28-device-signin-track-A.md): device sign-in track A: the core sign-in, REST and the live feed.
- [`2026-11-28-device-signin-track-B.md`](superpowers/specs/2026-11-28-device-signin-track-B.md): device sign-in track B: the sign-in screens, the QR code and the device e2e flows.
- [`2026-11-28-device-signin-track-C.md`](superpowers/specs/2026-11-28-device-signin-track-C.md): device sign-in track C: the mock server's device flow and token checks.
- [`2026-11-28-device-signin-track-D.md`](superpowers/specs/2026-11-28-device-signin-track-D.md): device sign-in track D: Account for both sign-in methods.
- [`2026-11-29-chart-sync-app-design.md`](superpowers/specs/2026-11-29-chart-sync-app-design.md): chart sync on the app side.
- [`2026-11-29-chart-sync-integration.md`](superpowers/specs/2026-11-29-chart-sync-integration.md): chart sync, the merge step after its three tracks.
- [`2026-11-29-chart-sync-track-A.md`](superpowers/specs/2026-11-29-chart-sync-track-A.md): chart sync track A: fetch, ETag, the local copy, the module cache, the reset and the mock.
- [`2026-11-29-chart-sync-track-B.md`](superpowers/specs/2026-11-29-chart-sync-track-B.md): chart sync track B: the chart page, the setup check, OpenScript and custom indicators.
- [`2026-11-29-chart-sync-track-C.md`](superpowers/specs/2026-11-29-chart-sync-track-C.md): chart sync track C: the chart host, bridge routes, guards, the setup line, backup and e2e.
- [`2026-11-29-device-only-design.md`](superpowers/specs/2026-11-29-device-only-design.md): device sign-in only, with OpenAlgo 2.0.3.7 or later.
- [`2026-11-29-device-only-integration.md`](superpowers/specs/2026-11-29-device-only-integration.md): device sign-in only, the merge step after its three tracks.
- [`2026-11-29-device-only-track-A.md`](superpowers/specs/2026-11-29-device-only-track-A.md): device-only track A: credentials, HTTP, the live feed, services and the backup format.
- [`2026-11-29-device-only-track-B.md`](superpowers/specs/2026-11-29-device-only-track-B.md): device-only track B: onboarding, the turned-off screen, Account and help.
- [`2026-11-29-device-only-track-C.md`](superpowers/specs/2026-11-29-device-only-track-C.md): device-only track C: the mock, compat tests, the real-server check, e2e, CI and docs.
- [`2026-11-30-v030-chart-space-design.md`](superpowers/specs/2026-11-30-v030-chart-space-design.md): the 0.3.0 design for the chart that uses the whole screen.
- [`2026-12-07-chart-ux-score.md`](superpowers/specs/2026-12-07-chart-ux-score.md): the chart's UX score out of 100, with the bar it must clear.

## Implementation plans (`superpowers/plans/`)

- [`2026-11-24-m0-m1-foundation.md`](superpowers/plans/2026-11-24-m0-m1-foundation.md): M0 and M1, the scaffold, CI and the app foundation.
- [`2026-11-24-m2-trading-core.md`](superpowers/plans/2026-11-24-m2-trading-core.md): M2, the native trading core.
- [`2026-11-26-m3-chart.md`](superpowers/plans/2026-11-26-m3-chart.md): 0.2.0 part D (M3), the chart.
- [`2026-11-26-m4-tools-part1.md`](superpowers/plans/2026-11-26-m4-tools-part1.md): 0.2.0 part E (M4), tools part 1 and the Option Chain.
- [`2026-11-26-m5-tools-part2.md`](superpowers/plans/2026-11-26-m5-tools-part2.md): 0.2.0 part F (M5), tools part 2 and the 0.2.0 release.
- [`2026-11-26-v020-kite-ui-gtt.md`](superpowers/plans/2026-11-26-v020-kite-ui-gtt.md): 0.2.0 part C, the watchlist and instrument sheet, GTT and the update check.
- [`2026-11-30-v030-chart-space.md`](superpowers/plans/2026-11-30-v030-chart-space.md): the 0.3.0 plan for the chart that uses the whole screen.
