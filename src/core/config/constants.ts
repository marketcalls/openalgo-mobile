/**
 * The OpenAlgo release with device sign-in, the app's only way in, which the update screen names
 * ("Update OpenAlgo to 2.0.3.7 or later"). Not a floor: discovery is the gate (owner, 2026-11-29),
 * so a lower version whose discovery answers is signed in to; a server without discovery that
 * names this version or later has device sign-in behind a proxy (device-only design 3).
 */
export const MIN_SERVER_VERSION = '2.0.3.7'
export const NGROK_HEADER = { 'ngrok-skip-browser-warning': '1' } as const
export const DEFAULT_REST_PORT = 5000
export const DEFAULT_WS_PORT = 8765
export const WS_PATH = '/ws'
export const DEFAULT_LOCK_AFTER_MS = 300_000
/**
 * The privacy policy (owner 2026-12-04): Account's "Privacy policy" opens it in the browser, and the
 * Play listing names it. docs/play/privacy-policy.md is its source text.
 */
export const PRIVACY_POLICY_URL = 'https://openalgo.in/privacy'
