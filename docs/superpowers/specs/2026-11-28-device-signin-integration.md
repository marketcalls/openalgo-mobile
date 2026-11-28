# Device sign-in — merge step (after tracks A, B, C and D)

**Not a parallel track.** Start only once the controller has merged A, then C, B and D into `phase1/v0.2.0-signin` (design 19.5). If `src/core/auth/session.ts`, `src/features/onboarding/devicePoll.ts`, `dev/mock-server/deviceAuth.mjs` or the Account sign-in group is missing, stop and report.

**Design:** `2026-11-28-device-signin-design.md` (sections 11, 18.1, 19.5, 19.6). Working rules as in the track briefs (fixwave rules, mock ports 5099/8799 or ephemeral, never the owner's server, no package, no subagents, never push; commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`).

## Requirements

1. **Reconcile in-flight work.** The minimum-server change (2.0.3.0) on `phase1/v0.2.0` touches `src/features/onboarding/flow.ts` (`serverStep`'s `minVersion`), `src/features/account/screens/AccountScreen.tsx`, their tests, `test/helpers/compatApp.ts` and `test/compat/{onboarding,capabilities}.test.ts`. When it is merged, keep both changes (both are additive) and run the suite.
2. **The PRD check.** Compare `openalgo-deviceauth/docs/prd/device-auth.md`'s current commit with `c17a4c263`. Any change to the wire contract is a design change: report it with the affected sections before coding around it.
3. **`test/compat/deviceSignIn.test.ts`** (and a `makeDeviceApp` helper in `test/helpers/compatApp.ts`): every case of design 18.1 against `startMockServerProcess({PROFILE:'2.0.3.7'})`, using the merged app code (`createDeviceKit` over Node's fetch and `ws`, `memoryKV`, the services container).
4. **Remote MCP non-interference** (design 11, owner decision 11): after every case of item 3, with the mock's `mcp` control both on and off, `stats.device.mcpHits` is empty and no request path starts with `/oauth/` other than `/oauth/device/`; a scan of `getLogLines()` and of a backup built after the run finds no token, device code, user code or `oadr_` string.
5. **Full local suite and budgets**: `npm run -s typecheck && npm run -s lint && npx jest --ci && npm run -s test:scripts && npm run -s boundaries && npm run -s test:compat && TMPDIR=$PWD/.tmp npm run -s export && npm run -s bundles` and `node scripts/check-dom-export.mjs`. Report android and ios against the 5 % rule (design 19.6 estimates 60–80 KB), chartDom byte-identical, each tool DOM entry against its limit.
6. **Phone pass review** (once CI has run the 2.0.3.7 e2e entry): `device-code-360-dark-1.3x.png` shows the code on one line, the QR and "Open approval page" with no scroll (ux-bar G9, G13).

## Files you own

`test/compat/deviceSignIn.test.ts`, `test/helpers/compatApp.ts` (the helper only), and fixes the suite forces, each in its owning track's file with a note in the report.

## Done

Item 5 green; a report listing the 18.1 cases, the MCP assertions, the bundle numbers and anything reconciled in item 1.
