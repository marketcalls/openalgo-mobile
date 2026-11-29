/** The oldest OpenAlgo the app supports (owner, 2026-11-28): older servers see "Update OpenAlgo". */
export const MIN_SERVER_VERSION = '2.0.3.0'
/**
 * The OpenAlgo release that adds device sign-in (owner, 2026-11-29). Copy only: whether a server
 * offers it is decided by its discovery document, never by its version.
 */
export const DEVICE_SIGN_IN_VERSION = '2.0.3.7'
export const NGROK_HEADER = { 'ngrok-skip-browser-warning': '1' } as const
export const DEFAULT_REST_PORT = 5000
export const DEFAULT_WS_PORT = 8765
export const WS_PATH = '/ws'
export const DEFAULT_LOCK_AFTER_MS = 300_000
