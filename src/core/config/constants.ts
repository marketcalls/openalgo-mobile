/**
 * The oldest OpenAlgo the app supports: the release that adds device sign-in, the app's only way
 * in (owner, 2026-11-29). Older servers see "Update OpenAlgo to 2.0.3.7 or later".
 */
export const MIN_SERVER_VERSION = '2.0.3.7'
// TRANSITIONAL (device-only design 9.3): deleted at the merge step.
export const DEVICE_SIGN_IN_VERSION = MIN_SERVER_VERSION
export const NGROK_HEADER = { 'ngrok-skip-browser-warning': '1' } as const
export const DEFAULT_REST_PORT = 5000
export const DEFAULT_WS_PORT = 8765
export const WS_PATH = '/ws'
export const DEFAULT_LOCK_AFTER_MS = 300_000
