# Device sign-in only — merge step (after tracks A, B and C)

**Not a parallel track.** Start once the controller has merged A, B and C into `phase1/v0.2.0-deviceonly` (design 9.6; any order: their files are disjoint and `e2e/README.md` is edited in three separate sections). If `src/features/onboarding/screens/DeviceOffScreen.tsx`, `e2e/device-off.yaml` or the `// TRANSITIONAL (device-only design 9.3)` markers are missing, stop and report.

**Design:** `2026-11-29-device-only-design.md` (sections 5.5, 7, 8.5, 9.3, 9.6). Working rules as in the track briefs (fixwave rules, mocks on 5099/8799 or ephemeral ports, never the owner's server, ports 5000/8765, an OpenAlgo worktree or the main tree; no package, no subagents, never push; commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`).

## Requirements

1. **The tracks' reports.** Every failure each track listed as foreign must be gone after the merge; anything left is a defect in the owning track's area: fix it there, with a test, and say so in the report.
2. **Transitional modules** (design 9.3 item 4): delete `src/core/credentials/keyFormat.ts`, `keyStore.ts`, `clipboard.ts` (with their tests), `checkKey` in `status.ts`, `DEVICE_SIGN_IN_VERSION`; `git grep` shows no importer first. `SecureKV` stays in `secureKV.ts`.
3. **Chart sync's API-key offer** (design 5.5): only after the controller says the chart sync review has landed on `phase1/v0.2.0`, merge that branch in, then remove the `apikey` mode, the `offer` status, `dismissOffer`, `offerDismissedAt` (`src/core/chartsync/{contract,controller,store}.ts`), the offer line and its "Not now" (`src/features/chart/{hooks/useChartSetupNote.ts,components/ChartSetupNote.tsx,screens/ChartScreen.tsx}`), their tests and the `chart-setup-offer*` ids in `e2e/README.md`; then `ProfileAuth.method` (`src/core/config/profile.ts`, `kit.ts`'s `signInRecord`, the `method: 'device'` line in `test/helpers/signedIn.ts`, the services' and chart sync's reads of it). Chart sync's own tests and `test/compat/chartSync.test.ts` stay green. If the review has not landed, do 1, 2 and 4–7 and report this item as waiting.
4. **The grep** (design 7): `git grep -niE "apikey|api_key|api key|getKey|KeyVault|keyStep|hasKey|KeyInvalid|keyState|key_invalid|adoptApiKey|adoptDeviceSignIn|0\.1\.0"` over `src/`, `test/`, `dev/`, `e2e/`, `scripts/`, `.github/`; list every remaining hit with the row of design 7 that keeps it. A hit no row explains is dead code: remove it in the owning area, with a test where behaviour changes.
5. **Server check**: compare `openalgo-chartsync/docs/prd/device-auth.md` at the current `feat/chart-sync` commit with `ce9097b40` for discovery's `off` reasons, where device sign-in is switched on (as built: OpenAlgo web's Admin → Device sign-in, no `.env` key, owner 2026-11-29) and the version in `utils/version.py` (read only). A change to what section 3 or 4.1 relies on is a design change: report it.
6. **Full local suite and budgets**: `npm run -s typecheck && npm run -s lint && npx jest --ci && npm run -s test:scripts && npm run -s boundaries && npm run -s test:compat && TMPDIR=$PWD/.tmp npm run -s export && npm run -s bundles` and `node scripts/check-dom-export.mjs dist-export`. Report android, ios, chartDom and every tool DOM entry against their limits and against `f8fa16a`: the native bundles must shrink, chartDom stays byte-identical, nothing in `bundle-baseline.json` changes.
7. **Preview review**: in the web preview (`OUT=$PWD/.tmp/preview REF=<HEAD>`; wait and retry if a port is busy, never kill another process) onboard with device sign-in, then set `{"deviceAuth":"off"}` on the mock and run the server step again: `/device-off` (`turned_off`) and the update screen against a 2.0.3.5 mock, at 360 and 412 px, dark, font 1.3 (ux-bar G2, G4, G9, G13); numbers and screenshots in the report.
8. **CI** (after the owner's OK to push): the 2.0.3.7 e2e run, every flow green; review `device-code-360-dark-1.3x.png` and `device-off-360-dark-1.3x.png` from the phone pass.

## Files you own

The transitional files' deletion; `src/core/chartsync/**`, `src/features/chart/**` (but `hooks/useOneTap.ts`) for item 3; `src/core/config/profile.ts`, `src/core/auth/kit.ts` and `test/helpers/signedIn.ts` for `ProfileAuth.method`; fixes the suite or the grep forces, each in its owning area with a note in the report.

## Done

Item 6 green; a report with the grep list of item 4, the bundle numbers, the server check, the preview measurements and, once it has run, CI's e2e result. Merging into `phase1/v0.2.0` and releasing need the owner's OK.
