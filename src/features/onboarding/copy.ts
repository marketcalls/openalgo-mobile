// What onboarding says, by case (design 7.1). Account's server settings reuse it. Device sign-in's
// sentences follow the device sign-in design (5.2, 6, 10.1) and the device-only design (4) word
// for word.
import {
  type DeviceAvailability,
  type DeviceEndpoints,
  type DeviceScope,
  SCOPE_LABELS,
  type StartResult,
} from '~/core/auth/contract'
import { MIN_SERVER_VERSION } from '~/core/config/constants'
import { type ServerProduct, serverName } from '~/core/config/product'
import { ApiError, userMessage } from '~/core/http/errors'
import type { ServerPage } from '~/market/session'
import type { ServerStepResult, UrlError } from './flow'

export const ENV_LINES = ["FLASK_HOST_IP='0.0.0.0'", "WEBSOCKET_HOST='0.0.0.0'"] as const

export const COPY = {
  httpWarning:
    'Not encrypted: anyone on the same Wi-Fi can capture what the app sends, your sign-in included. Use this only on a network you trust.',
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
  /** The server step's discovery got no answer (device-only design 3): `server-continue` again. */
  deviceUnknown: "Couldn't check whether this server offers device sign-in. Try again.",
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

export const urlErrorText = (reason: UrlError): string => URL_ERRORS[reason]

export const usingUrl = (url: string) => `Using ${url}`

/** The confirm before the feed test carries this phone's access token to another host. */
export const wsHostDiffers = (wsHost: string, restHost: string) =>
  `The live feed is on ${wsHost}, not ${restHost}. Your sign-in will be sent there. Continue?`

const errorText = (e: unknown) => (e instanceof ApiError ? userMessage(e) : COPY.failed)

/**
 * The lines a server step that did not reach `ok` shows (`too_old` and `desktop_not_yet` have
 * their own screens).
 */
export function serverErrorLines(
  r: Exclude<ServerStepResult, { kind: 'ok' } | { kind: 'too_old' } | { kind: 'desktop_not_yet' }>,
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
  /** The code endpoint went away since discovery: the server step runs again. */
  recheck: 'Checking the server again…',
  gone: 'This server no longer offers device sign-in.',
  cancel: 'Cancel',
  tooMany: 'Too many sign-in requests are waiting. Try again in a few minutes.',
  unreachable: "Can't reach the server. Check your connection and try again.",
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

/**
 * `device-error`: why no code came (design 6, "Device screen, start"). A refusal other than 429
 * is final: trying again cannot help (device-only design 4.2).
 */
export function startErrorText(r: Exclude<StartResult, { kind: 'ok' } | { kind: 'gone' }>): string {
  if (r.kind === 'failed') {
    const k = r.error.kind
    return k === 'Network' || k === 'Server' ? DEVICE_COPY.unreachable : userMessage(r.error)
  }
  if (r.error === 'temporarily_unavailable') return DEVICE_COPY.tooMany
  if (r.error === 'invalid_request' && r.message) return r.message
  return `This server's device sign-in did not accept this app (${r.error}).`
}

/** A poll refused with an OAuth error the loop does not know (design 6, "Other OAuth error"). */
export const pollFailedText = (r: { error: string; message: string | null }) =>
  `Sign-in failed: ${(r.message ?? r.error).replace(/\.$/, '')}.`

/** `device-scopes-missing`: the approval left out a permission the app cannot work without. */
export const scopesMissingText = (missing: readonly DeviceScope[]) =>
  `This phone needs Market data and Account to work, and the approval left out ${labelsOf(missing)}.`

/** The signed-out screen (device sign-in design 10.1). */
export const SIGNED_OUT_COPY = {
  title: 'This device was signed out',
  kept: 'Your watchlists and chart drawings are still on this phone.',
  signIn: 'Sign in again',
} as const

export const signedOutReason = (deviceName: string) =>
  `OpenAlgo no longer accepts this phone's sign-in ('${deviceName}'). It was signed out on the OpenAlgo web, the OpenAlgo password was changed, it went unused for 30 days, or its Trading approval reached its 90 days.`

/** The update screen (device-only design 4.2): `update-floor`, then `update-version`. */
export const updateVersionText = (version: string | null) =>
  version
    ? `This server runs OpenAlgo ${version}.`
    : 'This server does not say which OpenAlgo it runs.'

/**
 * Why a server that passed the probe cannot sign this phone in (device-only design 4.1): one per
 * discovery answer that is not `on` (and not `unknown`, which stays on the server step).
 */
export type DeviceOffVariant =
  | { kind: 'turned_off' | 'not_ready' | 'off_other' | 'version' | 'scopes' }
  /** `host` is the address as entered, without its scheme. */
  | { kind: 'address_mismatch'; host: string }
  | { kind: 'missing'; version: string; host: string }

/** The variant for discovery's answer at `url`, or null when it is `on` or `unknown`. */
export function deviceOffVariant(
  device: DeviceAvailability,
  at: { url: string; version: string | null },
): DeviceOffVariant | null {
  const host = at.url.replace(/^https?:\/\//i, '')
  switch (device.kind) {
    case 'off':
      if (device.reason === 'turned_off') return { kind: 'turned_off' }
      return { kind: device.reason === 'server_not_ready' ? 'not_ready' : 'off_other' }
    case 'unusable':
      if (device.reason === 'address_mismatch') return { kind: 'address_mismatch', host }
      return { kind: device.reason }
    case 'absent':
      // a server with no discovery that names no version at the floor or later is too old, and
      // never gets here (the server step's too_old, design 3)
      return at.version === null ? null : { kind: 'missing', version: at.version, host }
    default:
      return null
  }
}

/**
 * `/device-off`: its heading and fix per variant, and whether it offers the button to the server's
 * Admin page (`device-off-admin`). On OpenAlgo web that is Admin → Device sign-in (owner
 * 2026-11-29: the switch moved there from .env, it starts off on every install, and turning it on
 * needs no restart). OpenAlgo Desktop has no device sign-in yet, so where its switch will be is
 * not known: its fixes name its Admin page and nothing of web's (owner 2026-11-30).
 */
export function deviceOffText(
  v: DeviceOffVariant,
  product: ServerProduct,
): {
  reason: string
  fix: string
  admin: boolean
} {
  if (product === 'desktop') {
    const desktop = desktopOffFix(v)
    if (desktop) return { ...webOffText(v), ...desktop }
  }
  return webOffText(v)
}

/** Desktop's own fix for the variants whose web fix names web's pages, scripts or version. */
function desktopOffFix(v: DeviceOffVariant): { fix: string } | null {
  switch (v.kind) {
    case 'turned_off':
      return {
        fix: "OpenAlgo Mobile signs in only with a code you approve on your OpenAlgo Desktop. An admin turns device sign-in on in OpenAlgo Desktop's Admin page. Then tap Check again.",
      }
    case 'not_ready':
      return {
        fix: "OpenAlgo Desktop reports that its device sign-in is not ready. Check OpenAlgo Desktop's logs, then tap Check again.",
      }
    case 'off_other':
      return {
        fix: "An admin can turn it on in OpenAlgo Desktop's Admin page. Then tap Check again.",
      }
    case 'missing':
      return {
        fix: `It runs ${serverName('desktop', v.version)}, but ${v.host}/.well-known/openalgo-device did not answer. If a proxy sits in front of OpenAlgo Desktop, let that path through to it.`,
      }
    default:
      return null
  }
}

/** `device-off-admin`: its label and the server page it opens, per product. */
export function deviceOffAdmin(product: ServerProduct): { label: string; path: ServerPage } {
  return product === 'desktop'
    ? { label: DEVICE_OFF_COPY.desktopAdmin, path: '/admin' }
    : { label: DEVICE_OFF_COPY.admin, path: '/admin/device-sign-in' }
}

function webOffText(v: DeviceOffVariant): { reason: string; fix: string; admin: boolean } {
  switch (v.kind) {
    case 'turned_off':
      return {
        reason: 'Device sign-in is turned off on this server',
        fix: 'OpenAlgo Mobile signs in only with a code you approve on the OpenAlgo web. Device sign-in starts off: an admin turns it on in OpenAlgo web under Admin → Device sign-in. Then tap Check again. OpenAlgo needs no restart.',
        admin: true,
      }
    case 'not_ready':
      return {
        reason: 'Device sign-in is not ready on this server',
        fix: "Its API_KEY_PEPPER is shorter than 32 characters. Change it only as OpenAlgo's upgrade/rotate_pepper.py describes, then restart OpenAlgo.",
        admin: false,
      }
    case 'off_other':
      return {
        reason: 'Device sign-in is off on this server',
        fix: 'An admin can turn it on in OpenAlgo web under Admin → Device sign-in. Then tap Check again. OpenAlgo needs no restart.',
        admin: true,
      }
    case 'missing':
      return {
        reason: 'This server did not answer the device sign-in check',
        fix: `It runs OpenAlgo ${v.version}, but ${v.host}/.well-known/openalgo-device did not answer. If nginx, Cloudflare or another proxy sits in front of OpenAlgo, let that path through to it.`,
        admin: false,
      }
    case 'version':
      return {
        reason: "This server's device sign-in is newer than this app",
        fix: 'Update OpenAlgo Mobile, then check again.',
        admin: false,
      }
    case 'address_mismatch':
      return {
        reason: "This server's sign-in links point to another address",
        fix: `They do not match ${v.host}. Enter the address you open OpenAlgo with in a browser.`,
        admin: false,
      }
    case 'scopes':
      return {
        reason: 'This server does not offer what the app needs',
        fix: 'Its device sign-in offers no Market data or Account permission, which the app needs to show prices and your books.',
        admin: false,
      }
  }
}

export const DEVICE_OFF_COPY = {
  title: 'Device sign-in',
  /** Opens {server}/admin/device-sign-in in the browser. */
  admin: 'Open Device sign-in admin',
  /** OpenAlgo Desktop's: opens {server}/admin, its Admin page. */
  desktopAdmin: 'Open OpenAlgo Desktop admin',
  check: 'Check again',
  back: 'Change address',
  help: 'Setup help',
} as const

/**
 * `/desktop-not-yet` (owner 2026-11-30): OpenAlgo Desktop answers as OpenAlgo does but has no
 * device sign-in yet, the app's only way in. It says so plainly, and that the full OpenAlgo
 * screens are in the phone's browser meanwhile; never web's floor or its update steps.
 */
export const DESKTOP_COPY = {
  title: 'OpenAlgo Desktop',
  reason: 'OpenAlgo Desktop does not offer device sign-in yet',
  /** Opens the address as typed in the phone's browser. */
  open: 'Open in browser',
  check: 'Check again',
  back: 'Change address',
  help: 'Setup help',
} as const

/** `desktop-not-yet-fix`: what the server runs, and why the app cannot sign in there yet. */
export const desktopNotYetFix = (version: string | null) =>
  `${version ? `This server runs ${serverName('desktop', version)}. ` : ''}OpenAlgo Mobile signs in only with device sign-in, which is coming in an OpenAlgo Desktop update.`

/** `desktop-not-yet-browser`: the address as typed (Desktop's port is its own), in the browser. */
export const desktopBrowserLine = (url: string) =>
  `Until then, open ${url} in this phone's browser for the full OpenAlgo screens.`

/** The same, as lines: Server settings, when the new address is a Desktop without it. */
export const desktopNotYetLines = (url: string, version: string | null): string[] => [
  `${DESKTOP_COPY.reason}. ${desktopNotYetFix(version)}`,
  desktopBrowserLine(url),
]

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
      rest: 'Recognised',
      feed: 'Comes with device sign-in',
      note: "Sign-in needs an OpenAlgo Desktop release with device sign-in, which is coming. Until then, open its address in this phone's browser.",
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
      `OpenAlgo Mobile signs in with a short code you approve on your OpenAlgo web. It needs OpenAlgo ${MIN_SERVER_VERSION} or later and never holds your API key.`,
      "Your OpenAlgo account needs an API key (the web's API Key page): signed-in devices use it on the server and never see it.",
      'Device sign-in starts off on OpenAlgo. An admin turns it on in OpenAlgo web under Admin → Device sign-in; OpenAlgo needs no restart. Until then the app says it is turned off, with a button to that page.',
      'The app opens the approval page at the address you entered. Sign in to OpenAlgo there, check the code, and tick Trading only if this phone should place orders.',
      "This phone then shows on the web's Connected devices page. Signing it out there stops it at once, live feed included; your API key and other apps keep working.",
    ],
  },
} as const
