# Track D — Account for both sign-in methods

**Design:** `2026-11-28-device-signin-design.md` (sections 8.5, 12, 13, 14). **Contract:** `src/core/auth/contract.ts` (fixed; do not edit — if it must change, stop and report). **Parallel with:** A (core: makes `AuthControl` work), B (sign-in screens; owns `/account/device-sign-in`), C (mock). You reach the sign-in only through `useAuthControl()` and `useAuthState()`; in your tree they have no implementation, so every test provides a fake `AuthControl` through `AuthControlContext`.

## Working rules

- Your own worktree and branch (the controller names them), created from `phase1/v0.2.0-signin`; symlinks and rules as in `/Users/openalgo/openmobile/openalgo-mobile/.superpowers/sdd/2026-11-26-m5-tools-part2/fixwave-rules.md` (TMPDIR, never add a package, never touch `/Users/openalgo/openmobile/openalgo` or ports 5000/8765, no native builds, no subagents, never push).
- Logical commits ending `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Every new `testID` goes into `e2e/README.md`'s Account bullets in the same commit (your only README edit; B writes the flow-table row for your flow).
- UX: ux-bar section 1 (G4, G5, G7, G9 at font 1.3, G10, G13, G16 one mode badge, G20) at 360 dp, dark and light; Kite-like quiet rows.
- Never show or log a token, a code or the device id (Account shows the device's name, permissions and sign-in date only).

## Requirements

1. **Sign-in group** (`AccountScreen.tsx`, `account-signin`): design 12.1's table — both profiles' lines, ids and actions, from `useAuthState()`; `link-device-signin` only when `availability.kind === 'on'`; the device's permissions as `SCOPE_LABELS` joined by " · " in `DEVICE_SCOPES` order.
2. **Migration offer** (design 13): `account-device-offer` with its two actions on API key profiles when discovery is `on`, dismissal stored per profile (`s.storage.setJSON('deviceOfferDismissed', true)`); "Check again" (`account-device-check`) calls `refreshAvailability()` when the last reading is `unknown`.
3. **Trading mode** (design 8.5): on a device profile the switch is replaced by `analyzer-device`; the mode line and the badge stay.
4. **View only**: `ui/StatusBadges.tsx` gains an optional `viewOnly` prop drawing `badge-view-only` "View only" (warning tone, after the broker badge, before the mode); the tabs layout (`src/app/(app)/(tabs)/_layout.tsx`) passes `useAuthState().viewOnly`; Account shows `account-device-viewonly`.
5. **Use an API key** (`ChangeKeyScreen.tsx` in device mode, design 12.3): the title, intro and the two outcome sentences as a `toast` (the app group restarts right after `adoptApiKey` resolves, design 19.3); `keyStep` unchanged, then `adoptApiKey(key)`; the clipboard rule and the secure-screen block unchanged. API key profiles: exactly today's screen.
6. **Sign out** (`SignOutScreen.tsx`, `signOut.ts`, design 12.4): device copy; `revokeAtServer()` then the local sign-out with `auth.wipe()` in place of `s.vault.wipe()` (API key profiles: `wipe()` does what `vault.wipe()` did); `signout-revoke-failed` and `signout-anyway` when unreachable; the backup offer unchanged.
7. **Server settings** (`ServerSettingsScreen.tsx`, `serverChange.ts`, design 12.5): after `serverStep` (called as today, without a kit), `auth.moveTo(url)`; its outcomes `server-not-this`, `server-no-device`, the unreachable copy; the live-feed test through `auth.testFeed(url)` on both paths.
8. **Lost phone** (`LostPhoneScreen.tsx`, design 12.6): the device step, and the API key steps plus the device sign-in note.
9. **Diagnostics** (`diagnostics.ts`, `DiagnosticsScreen.tsx`): the `signIn` section from `auth.diagnostics()` (`diag-signin`); the copied report still passes `redact` and holds no secret.
10. **e2e** `e2e/device-account.yaml` (design 17): `runFlow: onboarding-device.yaml` first (B writes it), then the Account checks and the switch to the API key with the mock's default key.

## Interfaces

- **Consumes:** `AuthControl` (`getState`/`useAuthState`, `refreshAvailability`, `revokeAtServer`, `wipe`, `adoptApiKey`, `testFeed`, `moveTo`, `diagnostics`), `SCOPE_LABELS`, `DEVICE_SCOPES`; existing `keyStep`, `serverStep`, `feedStep` copy through the onboarding barrel; `ProfileStorage`.
- **Produces:** the Account ids of design 12 (`account-signin`, `account-signin-method`, `account-device-name`, `account-device-scopes`, `account-device-since`, `account-device-viewonly`, `device-sign-out`, `link-use-key`, `link-device-signin`, `account-device-offer`, `account-device-offer-go`, `account-device-offer-dismiss`, `account-device-check`, `analyzer-device`, `signout-revoke-failed`, `signout-anyway`, `server-not-this`, `server-no-device`, `diag-signin`, `badge-view-only`); the `viewOnly` prop of `StatusBadges`.

## Files you own

`src/features/account/**` except `screens/DeviceSignInScreen.tsx` (B's), `src/ui/StatusBadges.tsx`, `src/app/(app)/(tabs)/_layout.tsx`, `e2e/device-account.yaml`, the Account bullets of `e2e/README.md`, and the tests beside them (`account.test.tsx`, `diagnostics.test.ts`, a `StatusBadges` test). Touch nothing else.

## Tests that prove it

- `account.test.tsx` (RNTL, fake `AuthControl` whose state the test sets): both sign-in groups; `link-device-signin` and the offer only when `on`, the offer gone after dismissal and after a reload of the same profile; the toggle replaced on device profiles and kept on key profiles; `badge-view-only` from the tabs header; both switch outcomes as toasts after `adoptApiKey` resolves; sign-out calls `revokeAtServer` then `wipe` in that order on device profiles and only `wipe` on key profiles, and the unreachable path asks first; server settings refuse a `not_this_server` address without saving it and save an `ok` one; lost-phone copy per method; text at font scale 1.3 does not clip (`maxFontSizeMultiplier` on the dense rows).
- `diagnostics.test.ts`: the `signIn` section present; a serialized report containing a fake token-shaped string is redacted.
- `node --test scripts/e2e-ids.test.mjs` passes in your tree (your flow's ids are in README and src).

## Done

`npm run -s typecheck && npm run -s lint && npx jest --ci && npm run -s test:scripts && npm run -s boundaries && npm run -s test:compat && TMPDIR=$PWD/.tmp npm run -s export && npm run -s bundles` and `node scripts/check-dom-export.mjs` green from your tree (only violations under `src/` count); report android/ios growth and chartDom byte-identical. Report anything in the design you could not do as written, with file paths.
