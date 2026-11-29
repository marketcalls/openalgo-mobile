// What onboarding says, by case (design 7.1). Account's server settings reuse it. Device sign-in's
// sentences follow the device sign-in design (5.2, 6, 10.1, 12.2) word for word.
import {
  type DeviceAvailability,
  type DeviceEndpoints,
  type DeviceScope,
  SCOPE_LABELS,
  type StartResult,
} from '~/core/auth/contract'
import { DEVICE_SIGN_IN_VERSION, MIN_SERVER_VERSION } from '~/core/config/constants'
import { ApiError, userMessage } from '~/core/http/errors'
import type { KeyStepResult, ServerStepResult, UrlError } from './flow'

export const ENV_LINES = ["FLASK_HOST_IP='0.0.0.0'", "WEBSOCKET_HOST='0.0.0.0'"] as const

export const COPY = {
  httpWarning:
    'Not encrypted: anyone on the same Wi-Fi can capture what the app sends, your API key or sign-in included. Use this only on a network you trust.',
  httpAck: 'I understand',
  unreachable: "Can't reach this server. Check the address and that OpenAlgo is running.",
  homeUnreachable: `If OpenAlgo runs on this PC with a stock .env, it listens only on 127.0.0.1. In .env set ${ENV_LINES[0]} and ${ENV_LINES[1]}, then restart OpenAlgo.`,
  iosLocalNetwork:
    'Also allow Local Network for OpenAlgo in Settings > Privacy & Security > Local Network.',
  notOpenAlgo: "This doesn't look like an OpenAlgo server",
  tooOld: 'Update OpenAlgo',
  /** The floor (device-only design 4.2): the update screen's `update-floor`, Server settings' line. */
  updateFloor: `Update OpenAlgo to ${MIN_SERVER_VERSION} or later`,
  tooOldNative: 'Native install: run install/update.sh, then restart OpenAlgo.',
  tooOldDocker: 'Docker: docker pull marketcalls/openalgo:latest, then recreate the container.',
  findKey: 'Where do I find this?',
  scanHint: 'To scan the key with the camera, tap Show first.',
  brokerLoggedOut: 'Your key works; log in to your broker on the OpenAlgo web to see live data.',
  feedLive: 'Live feed works.',
  feedFailed: 'Live feed unavailable: prices refresh every few seconds',
  setupHelp: 'Setup help',
  /** The app's Help screen, also opened from Account: setup help, then About. */
  helpAbout: 'Help & about',
  failed: 'Something went wrong. Try again.',
  saveFailed: 'Could not save this server on the phone. Try again.',
} as const

/**
 * What the app is, shown once before the server step and always in Help (owner decision
 * 2026-11-28, word for word). It claims no registration, empanelment or affiliation: only the
 * owner can confirm those.
 */
export const DISCLOSURE_TITLE = 'Before you start'
export const DISCLOSURE_LINES = [
  'OpenAlgo Mobile works with your own OpenAlgo server. You need one running to use the app.',
  'Orders go from your OpenAlgo server to your own broker account. The app is not a broker.',
  'Nothing in the app is investment advice. Trading in securities and derivatives can lose you money.',
] as const
export const DISCLOSURE_ACK = 'I understand'

const URL_ERRORS: Record<UrlError, string> = {
  cleartext_public: 'This address needs https. http is allowed only on your home network.',
  dev_host_in_release:
    "localhost is this phone, not your PC. Use your PC's network address, for example 192.168.1.20:5000.",
  empty: "Enter your OpenAlgo server's address.",
  invalid: 'That is not a server address, for example https://algo.example.com.',
  has_credentials: 'Leave the user name and password out of the address.',
  wrong_scheme: 'A live feed address starts with wss:// or ws://.',
}

const KEY_ERRORS = {
  format: 'An OpenAlgo API key is 64 characters, 0-9 and a-f.',
  invalid: 'This server does not accept that key. Copy it again from its API key page.',
} as const

export const urlErrorText = (reason: UrlError): string => URL_ERRORS[reason]

export const usingUrl = (url: string) => `Using ${url}`

export const wsHostDiffers = (wsHost: string, restHost: string) =>
  `The live feed is on ${wsHost}, not ${restHost}. Your API key will be sent there. Continue?`

/** The same confirm when the feed test would carry a device's access token. */
export const wsHostDiffersDevice = (wsHost: string, restHost: string) =>
  `The live feed is on ${wsHost}, not ${restHost}. Your sign-in will be sent there. Continue?`

const errorText = (e: unknown) => (e instanceof ApiError ? userMessage(e) : COPY.failed)

/** The lines a server step that did not reach `ok` (or `too_old`, its own screen) shows. */
export function serverErrorLines(
  r: Exclude<ServerStepResult, { kind: 'ok' } | { kind: 'too_old' }>,
  at: { home: boolean; ios: boolean },
): string[] {
  switch (r.kind) {
    case 'url_error':
      return [urlErrorText(r.reason)]
    case 'not_openalgo':
      return [COPY.notOpenAlgo]
    case 'banned':
      return [errorText(new ApiError({ kind: 'IpBanned', status: 403, endpoint: 'probe' }))]
    case 'unreachable':
      if (!at.home) return [COPY.unreachable]
      return [COPY.unreachable, COPY.homeUnreachable, ...(at.ios ? [COPY.iosLocalNetwork] : [])]
  }
}

export function keyErrorText(r: Exclude<KeyStepResult, { kind: 'ok' }>): string {
  return r.kind === 'error' ? errorText(r.error) : KEY_ERRORS[r.kind]
}

/** "Sign in with this device" and its states (device sign-in design 5.2 and 6). */
export const DEVICE_COPY = {
  intro:
    'Approve this phone on your OpenAlgo web. It never holds your API key, and you can sign it out there at any time.',
  tradingOff: 'Trading stays off unless you tick it on the approval page.',
  watchOnly:
    'This server lets devices watch only (Market data and Account): this phone will not trade.',
  codeCaption: 'Your code',
  codeHint: 'Check that the OpenAlgo page shows the same code.',
  open: 'Open approval page',
  qrCaption: 'Or scan this with a phone or tablet signed in to OpenAlgo.',
  qrLabel: 'QR code of the approval page',
  waiting: 'Waiting for approval…',
  stillTrying: "Can't reach the server. Still trying…",
  gettingCode: 'Getting a code…',
  checking: 'Approved. Checking the sign-in…',
  cancel: 'Cancel',
  useKey: 'Use an API key instead',
  tooMany: 'Too many sign-in requests are waiting. Try again in a few minutes.',
  unreachable: "Can't reach the server. Check your connection and try again.",
  gone: 'This server no longer offers device sign-in.',
  denied: 'Sign-in was denied on the OpenAlgo web.',
  expired: 'The code expired before it was approved.',
  restart: 'Get a new code',
  retry: 'Start again',
  tryAgain: 'Try again',
  signInAgain: 'Sign in again',
  continue: 'Continue',
  brokerLoggedOut:
    'Your sign-in works; log in to your broker on the OpenAlgo web to see live data.',
  viewOnly:
    'View only: Trading was not ticked. To trade here, sign out of this device and sign in again with Trading ticked.',
  wsLoopback:
    "The server's live feed only listens on that computer. Set WEBSOCKET_HOST to 0.0.0.0 in .env and restart OpenAlgo.",
  checkAgain: "Couldn't check for device sign-in. Try again",
} as const

/** "A, B and C": the approval page's labels, in DEVICE_SCOPES order. */
const labelsOf = (scopes: readonly DeviceScope[]) => {
  const labels = scopes.map((s) => SCOPE_LABELS[s])
  return labels.length < 2
    ? (labels[0] ?? '')
    : `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`
}

/** `device-scopes`: what the code asks for; a server without Trading for devices says so. */
export function deviceScopesLine(e: Pick<DeviceEndpoints, 'scopes'>): string {
  if (!e.scopes.includes('write:orders')) return DEVICE_COPY.watchOnly
  return `It asks for ${labelsOf(e.scopes)}. ${DEVICE_COPY.tradingOff}`
}

/** `device-link`: the approval page's address as the phone used it, without the scheme. */
export const deviceLinkLine = (verificationUri: string) =>
  `Or open ${verificationUri.replace(/^https?:\/\//i, '')} on any browser signed in to OpenAlgo, and type the code.`

/** `device-expiry`: minutes and seconds, no time zone. */
export function expiresInText(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `Code expires in ${m}:${String(s).padStart(2, '0')}`
}

/** `device-error`: why no code came (design 6, "Device screen, start"). */
export function startErrorText(r: Exclude<StartResult, { kind: 'ok' } | { kind: 'gone' }>): string {
  if (r.kind === 'failed') {
    const k = r.error.kind
    return k === 'Network' || k === 'Server' ? DEVICE_COPY.unreachable : userMessage(r.error)
  }
  if (r.error === 'temporarily_unavailable') return DEVICE_COPY.tooMany
  if (r.error === 'invalid_request' && r.message) return r.message
  return `This server's device sign-in did not accept this app (${r.error}). Use your API key.`
}

/** A poll refused with an OAuth error the loop does not know (design 6, "Other OAuth error"). */
export const pollFailedText = (r: { error: string; message: string | null }) =>
  `Sign-in failed: ${(r.message ?? r.error).replace(/\.$/, '')}.`

/** `device-scopes-missing`: the approval left out a permission the app cannot work without. */
export const scopesMissingText = (missing: readonly DeviceScope[]) =>
  `This phone needs Market data and Account to work, and the approval left out ${labelsOf(missing)}.`

/**
 * `key-device-note`: why the key screen shows instead of the device screen (table 4.2), or null
 * when there is nothing to say. An older server without device sign-in gets the release that
 * adds it (owner, 2026-11-29).
 */
export function deviceNote(a: DeviceAvailability, at: { host: string }): string | null {
  switch (a.kind) {
    case 'off':
      if (a.reason === 'server_not_ready') {
        return 'Device sign-in is not ready on this server (its API_KEY_PEPPER is too short). Use your API key.'
      }
      return "Device sign-in is turned off on this server. Use your API key, or turn it on in OpenAlgo's .env (DEVICE_AUTH_ENABLED) and restart."
    case 'unusable':
      if (a.reason === 'version') {
        return "This server's device sign-in is newer than this app. Update the app, or use your API key."
      }
      if (a.reason === 'scopes') {
        return 'This server does not offer Market data and Account to devices. Use your API key.'
      }
      return `This server's sign-in links do not match the address you entered (${at.host}). Use the address you open OpenAlgo with, or your API key.`
    case 'absent':
      return `Update OpenAlgo to ${DEVICE_SIGN_IN_VERSION} or later to sign in with a code instead of the API key.`
    case 'unknown':
      return a.error.kind === 'IpBanned' ? userMessage(a.error) : null
    default:
      return null
  }
}

/** The signed-out screen (device sign-in design 10.1). */
export const SIGNED_OUT_COPY = {
  title: 'This device was signed out',
  kept: 'Your watchlists and chart drawings are still on this phone.',
  signIn: 'Sign in again',
  useKey: 'Use an API key instead',
} as const

export const signedOutReason = (deviceName: string) =>
  `OpenAlgo no longer accepts this phone's sign-in ('${deviceName}'). It was signed out on the OpenAlgo web, the OpenAlgo password was changed, it went unused for 30 days, or its Trading approval reached its 90 days.`

/** Account's switch from the API key to this device (device sign-in design 12.2). */
export const SWITCH_COPY = {
  title: 'Sign in with this device',
  explain:
    'This phone will stop holding your API key. TradingView, scripts and your other apps keep using the key.',
  watchOnly:
    "Trading is turned off for devices on this server: after switching, this phone can't place orders.",
  start: 'Sign in with this device',
  unavailable: 'This server does not offer device sign-in right now.',
  already: 'This phone already signs in with this device.',
  checkAgain: 'Check again',
  saveFailed: 'Could not save the sign-in on this phone. Try again.',
} as const

export const switchedToast = (deviceName: string) =>
  `This phone now signs in as '${deviceName}'. Its API key is gone from the phone.`

/** Setup help (design 7.1 deployment matrix), in the user's terms. */
export const HELP = {
  matrix: [
    {
      setup: 'VPS installers (native or Docker, with nginx and TLS)',
      rest: 'https://your-domain',
      feed: 'wss://your-domain/ws',
      note: 'Works as is.',
    },
    {
      setup: 'Docker on a home PC (docker-compose or docker-build.sh)',
      rest: 'http://<PC address>:5000',
      feed: 'ws://<PC address>:8765',
      note: 'Works, with a Not encrypted badge.',
    },
    {
      setup: 'Docker via install/docker-run.sh',
      rest: 'Works',
      feed: "Off until WEBSOCKET_HOST='0.0.0.0'",
      note: 'Set that one .env line, then restart the container.',
    },
    {
      setup: 'Native install on a home PC, unchanged .env',
      rest: 'Not reachable: it listens on 127.0.0.1',
      feed: 'Not reachable',
      note: 'Set the two .env lines below, then restart OpenAlgo.',
    },
    {
      setup: 'Built-in ngrok, cloudflared quick tunnel, Dev Tunnels',
      rest: 'https tunnel address',
      feed: 'Not carried',
      note: 'Polling mode. A named cloudflared tunnel can carry the live feed (below).',
    },
    {
      setup: 'OpenAlgo Desktop (Rust/Tauri engine)',
      rest: 'Not verified',
      feed: 'Not verified',
      note: 'Not supported yet.',
    },
  ],
  envIntro: 'OpenAlgo on a PC listens only on 127.0.0.1 until you set these two lines in .env:',
  dockerRun:
    "Docker via install/docker-run.sh: set WEBSOCKET_HOST='0.0.0.0' in .env, then restart the container.",
  cloudflaredIntro:
    'cloudflared: put this ingress rule before the rule for the web port, so the live feed reaches port 8765:',
  cloudflaredRule: '- hostname: <your-domain>\n  path: ^/ws\n  service: http://127.0.0.1:8765',
  tunnels:
    'ngrok, cloudflared quick tunnels and Dev Tunnels carry only the web port, so the app runs in polling mode: prices refresh every few seconds.',
  device: {
    title: 'Device sign-in',
    lines: [
      `OpenAlgo ${DEVICE_SIGN_IN_VERSION} and later can sign this phone in with a short code instead of the API key. The app offers it when the server does, and asks for the API key otherwise.`,
      'The app opens the approval page at the address you entered. Sign in to OpenAlgo there, check the code, and tick Trading only if this phone should place orders.',
      "This phone then shows on the web's Connected devices page. Signing it out there stops it at once, live feed included; your API key and other apps keep working.",
    ],
  },
} as const
