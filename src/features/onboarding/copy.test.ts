import type { DeviceAvailability, DeviceEndpoints } from '~/core/auth/contract'
import { MIN_SERVER_VERSION } from '~/core/config/constants'
import { ApiError } from '~/core/http/errors'
import { POLLING_BANNER } from '~/core/services/services'
import * as copy from './copy'
import {
  COPY,
  DESKTOP_COPY,
  DEVICE_COPY,
  DEVICE_OFF_COPY,
  type DeviceOffVariant,
  DISCLOSURE_ACK,
  DISCLOSURE_LINES,
  DISCLOSURE_TITLE,
  desktopBrowserLine,
  desktopNotYetFix,
  desktopNotYetLines,
  deviceLinkLine,
  deviceOffAdmin,
  deviceOffText,
  deviceOffVariant,
  deviceScopesLine,
  ENV_LINES,
  expiresInText,
  HELP,
  pollFailedText,
  SIGNED_OUT_COPY,
  scopesMissingText,
  serverErrorLines,
  signedOutReason,
  startErrorText,
  updateVersionText,
  urlErrorText,
  usingUrl,
  wsHostDiffers,
} from './copy'

const ENV_SENTENCE =
  "If OpenAlgo runs on this PC with a stock .env, it listens only on 127.0.0.1. In .env set FLASK_HOST_IP='0.0.0.0' and WEBSOCKET_HOST='0.0.0.0', then restart OpenAlgo."
const LOCAL_NETWORK =
  'Also allow Local Network for OpenAlgo in Settings > Privacy & Security > Local Network.'

test('the disclosure, word for word (owner decision 2026-11-28), with no claim only the owner can make', () => {
  expect(DISCLOSURE_TITLE).toBe('Before you start')
  expect(DISCLOSURE_LINES).toEqual([
    'OpenAlgo Mobile works with your own OpenAlgo server. You need one running to use the app.',
    'Orders go from your OpenAlgo server to your own broker account. The app is not a broker.',
    'Nothing in the app is investment advice. Trading in securities and derivatives can lose you money.',
  ])
  expect(DISCLOSURE_ACK).toBe('I understand')
  // SEBI registration, empanelment and affiliations are the owner's to state, so none is claimed
  expect([DISCLOSURE_TITLE, ...DISCLOSURE_LINES].join(' ')).not.toMatch(
    /SEBI|regist|empanel|affiliat|partner|approved/i,
  )
})

test('the http warning and its button: the sign-in (device-only design 4.2)', () => {
  expect(COPY.httpWarning).toBe(
    'Not encrypted: anyone on the same Wi-Fi can capture what the app sends, your sign-in included. Use this only on a network you trust.',
  )
  expect(COPY.httpAck).toBe('I understand')
})

test('cleartext_public and dev_host_in_release', () => {
  expect(urlErrorText('cleartext_public')).toBe(
    'This address needs https. http is allowed only on your home network.',
  )
  expect(urlErrorText('dev_host_in_release')).toBe(
    "localhost is this phone, not your PC. Use your PC's network address, for example 192.168.1.20:5000.",
  )
})

test('every other URL error is one plain sentence', () => {
  for (const reason of ['empty', 'invalid', 'has_credentials', 'wrong_scheme'] as const) {
    const text = urlErrorText(reason)
    expect(text).toMatch(/^[A-Z].*\.$/)
    expect(text).not.toMatch(/\. [A-Z]/)
  }
})

test('unreachable on a home host adds the .env line, and on iOS the Local Network line', () => {
  const unreachable = { kind: 'unreachable' } as const
  expect(serverErrorLines(unreachable, { home: true, ios: true })).toEqual([
    COPY.unreachable,
    ENV_SENTENCE,
    LOCAL_NETWORK,
  ])
  expect(serverErrorLines(unreachable, { home: true, ios: false })).toEqual([
    COPY.unreachable,
    ENV_SENTENCE,
  ])
  expect(serverErrorLines(unreachable, { home: false, ios: true })).toEqual([COPY.unreachable])
})

test('not_openalgo, banned and URL errors', () => {
  const at = { home: true, ios: true }
  expect(serverErrorLines({ kind: 'not_openalgo' }, at)).toEqual([
    "This doesn't look like an OpenAlgo server",
  ])
  expect(serverErrorLines({ kind: 'banned', form: 'text' }, at)).toEqual([
    "This server has banned your IP address. Unban it in OpenAlgo's Security page from another network, then try again.",
  ])
  expect(serverErrorLines({ kind: 'url_error', reason: 'cleartext_public' }, at)).toEqual([
    urlErrorText('cleartext_public'),
  ])
})

test('too_old: the title, the floor, the version line and the two update lines (4.2)', () => {
  expect(COPY.tooOld).toBe('Update OpenAlgo')
  expect(COPY.updateFloor).toBe(`Update OpenAlgo to ${MIN_SERVER_VERSION} or later`)
  expect(updateVersionText('2.0.2.9')).toBe('This server runs OpenAlgo 2.0.2.9.')
  expect(updateVersionText(null)).toBe('This server does not say which OpenAlgo it runs.')
  expect(COPY.tooOldNative).toBe('Native install: run install/update.sh, then restart OpenAlgo.')
  expect(COPY.tooOldDocker).toBe(
    'Docker: docker pull marketcalls/openalgo:latest, then recreate the container.',
  )
})

test("discovery with no answer: the server step's line (design 3)", () => {
  expect(COPY.deviceUnknown).toBe(
    "Couldn't check whether this server offers device sign-in. Try again.",
  )
})

test('no API key copy is left: no key errors, no key notes, no switch (device-only design 5.4)', () => {
  for (const gone of [
    'KEY_ERRORS',
    'keyErrorText',
    'deviceNote',
    'SWITCH_COPY',
    'switchedToast',
    'wsHostDiffersDevice',
  ]) {
    expect(copy).not.toHaveProperty(gone)
  }
  expect(COPY).not.toHaveProperty('findKey')
  expect(COPY).not.toHaveProperty('scanHint')
  expect(COPY).not.toHaveProperty('brokerLoggedOut')
  expect(DEVICE_COPY).not.toHaveProperty('useKey')
  expect(SIGNED_OUT_COPY).not.toHaveProperty('useKey')
  // only the sentences that say the phone never holds the account's key name it (design 7)
  const all = JSON.stringify({ COPY, DEVICE_COPY, SIGNED_OUT_COPY, DEVICE_OFF_COPY })
  expect(all.match(/API key/g)).toEqual(['API key'])
  expect(DEVICE_COPY.intro).toContain('It never holds your API key')
})

test('feed failed matches the app banner, with Setup help', () => {
  expect(COPY.feedFailed).toBe('Live feed unavailable: prices refresh every few seconds')
  expect(COPY.feedFailed).toBe(POLLING_BANNER)
  expect(COPY.setupHelp).toBe('Setup help')
})

test('ws host differs: the sign-in is sent there', () => {
  expect(wsHostDiffers('feed.example.net', 'algo.example.com')).toBe(
    'The live feed is on feed.example.net, not algo.example.com. Your sign-in will be sent there. Continue?',
  )
})

test('a stripped URL', () => {
  expect(usingUrl('https://algo.example.com')).toBe('Using https://algo.example.com')
})

test('setup help holds the .env lines, docker-run, the cloudflared rule and the tunnel note', () => {
  expect(ENV_LINES).toEqual(["FLASK_HOST_IP='0.0.0.0'", "WEBSOCKET_HOST='0.0.0.0'"])
  expect(HELP.dockerRun).toContain("WEBSOCKET_HOST='0.0.0.0'")
  expect(HELP.dockerRun).toContain('install/docker-run.sh')
  expect(HELP.cloudflaredRule).toContain('path: ^/ws')
  expect(HELP.cloudflaredRule).toContain('service: http://127.0.0.1:8765')
  expect(HELP.tunnels).toMatch(/ngrok/)
  expect(HELP.tunnels).toMatch(/quick tunnel/)
  expect(HELP.tunnels).toMatch(/polling mode/)
  // the design 7.1 matrix, one entry per setup
  expect(HELP.matrix.map((r) => r.setup)).toEqual([
    'VPS installers (native or Docker, with nginx and TLS)',
    'Docker on a home PC (docker-compose or docker-build.sh)',
    'Docker via install/docker-run.sh',
    'Native install on a home PC, unchanged .env',
    'Built-in ngrok, cloudflared quick tunnel, Dev Tunnels',
    'OpenAlgo Desktop (Rust/Tauri engine)',
  ])
})

describe('device sign-in (design 5.2, 6, 10.1, 12.2)', () => {
  const ORIGIN = 'http://192.168.1.20:5000'
  const endpoints = (scopes: DeviceEndpoints['scopes']): DeviceEndpoints => ({
    origin: ORIGIN,
    authorization: `${ORIGIN}/oauth/device/code`,
    token: `${ORIGIN}/oauth/device/token`,
    revocation: `${ORIGIN}/oauth/device/revoke`,
    verification: `${ORIGIN}/device`,
    scopes,
    websocket: { url: null, reachableFromNetwork: true },
  })

  test('the device screen, word for word', () => {
    expect(DEVICE_COPY).toMatchObject({
      intro:
        'Approve this phone on your OpenAlgo web. It never holds your API key, and you can sign it out there at any time.',
      codeCaption: 'Your code',
      codeHint: 'Check that the OpenAlgo page shows the same code.',
      open: 'Open approval page',
      qrCaption: 'Or scan this with a phone or tablet signed in to OpenAlgo.',
      waiting: 'Waiting for approval…',
      stillTrying: "Can't reach the server. Still trying…",
      cancel: 'Cancel',
      denied: 'Sign-in was denied on the OpenAlgo web.',
      expired: 'The code expired before it was approved.',
      restart: 'Get a new code',
      retry: 'Start again',
      signInAgain: 'Sign in again',
      gone: 'This server no longer offers device sign-in.',
      brokerLoggedOut:
        'Your sign-in works; log in to your broker on the OpenAlgo web to see live data.',
      viewOnly:
        'View only: Trading was not ticked. To trade here, sign out of this device and sign in again with Trading ticked.',
      wsLoopback:
        "The server's live feed only listens on that computer. Set WEBSOCKET_HOST to 0.0.0.0 in .env and restart OpenAlgo.",
    })
  })

  test('the permissions line names what is asked, or says the server only lets devices watch', () => {
    expect(deviceScopesLine(endpoints(['read:market', 'read:account', 'write:orders']))).toBe(
      'It asks for Market data, Account and Trading. Trading stays off unless you tick it on the approval page.',
    )
    expect(deviceScopesLine(endpoints(['read:market', 'read:account']))).toBe(
      'This server lets devices watch only (Market data and Account): this phone will not trade.',
    )
    expect(
      deviceScopesLine(endpoints(['read:market', 'read:account', 'write:orders', 'read:charts'])),
    ).toBe(
      'It asks for Market data, Account, Trading and Charts. Trading stays off unless you tick it on the approval page.',
    )
  })

  test('the address line drops the scheme; the countdown is m:ss', () => {
    expect(deviceLinkLine(`${ORIGIN}/device`)).toBe(
      'Or open 192.168.1.20:5000/device on any browser signed in to OpenAlgo, and type the code.',
    )
    expect(deviceLinkLine('https://demo.openalgo.in/device')).toBe(
      'Or open demo.openalgo.in/device on any browser signed in to OpenAlgo, and type the code.',
    )
    expect(expiresInText(552_000)).toBe('Code expires in 9:12')
    expect(expiresInText(600_000)).toBe('Code expires in 10:00')
    expect(expiresInText(5_400)).toBe('Code expires in 0:06')
    expect(expiresInText(-3)).toBe('Code expires in 0:00')
  })

  test('the start errors of design 6', () => {
    expect(
      startErrorText({ kind: 'refused', error: 'temporarily_unavailable', message: 'x' }),
    ).toBe('Too many sign-in requests are waiting. Try again in a few minutes.')
    expect(
      startErrorText({
        kind: 'refused',
        error: 'invalid_request',
        message: "Use this server's https address to sign in.",
      }),
    ).toBe("Use this server's https address to sign in.")
    for (const error of ['invalid_scope', 'invalid_client', 'invalid_request']) {
      expect(startErrorText({ kind: 'refused', error, message: null })).toBe(
        `This server's device sign-in did not accept this app (${error}).`,
      )
    }
    const failed = (kind: 'Network' | 'Server' | 'IpBanned') => ({
      kind: 'failed' as const,
      error: new ApiError({ kind, status: 0, endpoint: 'device-code' }),
    })
    expect(startErrorText(failed('Network'))).toBe(
      "Can't reach the server. Check your connection and try again.",
    )
    expect(startErrorText(failed('Server'))).toBe(
      "Can't reach the server. Check your connection and try again.",
    )
    expect(startErrorText(failed('IpBanned'))).toMatch(/banned your IP address/)
  })

  test('a refused poll and a sign-in that left out a required permission', () => {
    expect(pollFailedText({ error: 'invalid_client', message: 'Unknown client.' })).toBe(
      'Sign-in failed: Unknown client.',
    )
    expect(pollFailedText({ error: 'unsupported_grant_type', message: null })).toBe(
      'Sign-in failed: unsupported_grant_type.',
    )
    expect(scopesMissingText(['read:account'])).toBe(
      'This phone needs Market data and Account to work, and the approval left out Account.',
    )
    expect(scopesMissingText(['read:market', 'read:account'])).toBe(
      'This phone needs Market data and Account to work, and the approval left out Market data and Account.',
    )
  })

  test('the signed-out screen (10.1)', () => {
    expect(SIGNED_OUT_COPY).toEqual({
      title: 'This device was signed out',
      kept: 'Your watchlists and chart drawings are still on this phone.',
      signIn: 'Sign in again',
    })
    expect(signedOutReason('Pixel 8')).toBe(
      "OpenAlgo no longer accepts this phone's sign-in ('Pixel 8'). It was signed out on the OpenAlgo web, the OpenAlgo password was changed, it went unused for 30 days, or its Trading approval reached its 90 days.",
    )
  })

  test("Setup help's Device sign-in item, word for word (device-only design 4.2)", () => {
    expect(HELP.device.title).toBe('Device sign-in')
    expect(HELP.device.lines).toEqual([
      `OpenAlgo Mobile signs in with a short code you approve on your OpenAlgo web. It needs OpenAlgo ${MIN_SERVER_VERSION} or later and never holds your API key.`,
      "Your OpenAlgo account needs an API key (the web's API Key page): signed-in devices use it on the server and never see it.",
      'Device sign-in starts off on OpenAlgo. An admin turns it on in OpenAlgo web under Admin → Device sign-in; OpenAlgo needs no restart. Until then the app says it is turned off, with a button to that page.',
      'The app opens the approval page at the address you entered. Sign in to OpenAlgo there, check the code, and tick Trading only if this phone should place orders.',
      "This phone then shows on the web's Connected devices page. Signing it out there stops it at once, live feed included; your API key and other apps keep working.",
    ])
    // never "asks for the API key otherwise": there is no other way in
    expect(HELP.device.lines.join(' ')).not.toMatch(/instead of the API key|asks for the API key/)
    // owner 2026-11-29: the switch is on OpenAlgo web's Admin page, and no .env key exists for it
    expect(HELP.device.lines.join(' ')).not.toMatch(/\.env|DEVICE_AUTH_/)
  })
})

describe('/device-off (device-only design 4.1)', () => {
  const at = { url: 'https://algo.example.com', version: '2.0.3.7' }

  test.each<[string, DeviceAvailability, DeviceOffVariant | null]>([
    ['turned off', { kind: 'off', reason: 'turned_off' }, { kind: 'turned_off' }],
    ['not ready', { kind: 'off', reason: 'server_not_ready' }, { kind: 'not_ready' }],
    ['off, another reason', { kind: 'off', reason: 'other' }, { kind: 'off_other' }],
    [
      'absent at a version',
      { kind: 'absent' },
      { kind: 'missing', version: '2.0.3.7', host: 'algo.example.com' },
    ],
    ['newer', { kind: 'unusable', reason: 'version' }, { kind: 'version' }],
    [
      'links elsewhere',
      { kind: 'unusable', reason: 'address_mismatch' },
      { kind: 'address_mismatch', host: 'algo.example.com' },
    ],
    ['no scopes', { kind: 'unusable', reason: 'scopes' }, { kind: 'scopes' }],
    ['on', { kind: 'on', endpoints: {} as DeviceEndpoints }, null],
    [
      'unknown',
      { kind: 'unknown', error: new ApiError({ kind: 'Network', status: 0, endpoint: 'x' }) },
      null,
    ],
  ])('%s', (_, availability, variant) => {
    expect(deviceOffVariant(availability, at)).toEqual(variant)
  })

  test('the address keeps its port and drops its scheme; with no version, absent is too old', () => {
    expect(
      deviceOffVariant({ kind: 'absent' }, { url: 'http://192.168.1.20:5000', version: '2.0.3.7' }),
    ).toEqual({ kind: 'missing', version: '2.0.3.7', host: '192.168.1.20:5000' })
    expect(deviceOffVariant({ kind: 'absent' }, { url: at.url, version: null })).toBeNull()
  })

  test.each<[DeviceOffVariant, string, string, boolean]>([
    [
      { kind: 'turned_off' },
      'Device sign-in is turned off on this server',
      'OpenAlgo Mobile signs in only with a code you approve on the OpenAlgo web. Device sign-in starts off: an admin turns it on in OpenAlgo web under Admin → Device sign-in. Then tap Check again. OpenAlgo needs no restart.',
      true,
    ],
    [
      { kind: 'not_ready' },
      'Device sign-in is not ready on this server',
      "Its API_KEY_PEPPER is shorter than 32 characters. Change it only as OpenAlgo's upgrade/rotate_pepper.py describes, then restart OpenAlgo.",
      false,
    ],
    [
      { kind: 'off_other' },
      'Device sign-in is off on this server',
      'An admin can turn it on in OpenAlgo web under Admin → Device sign-in. Then tap Check again. OpenAlgo needs no restart.',
      true,
    ],
    [
      { kind: 'missing', version: '2.0.3.7', host: 'algo.example.com' },
      'This server did not answer the device sign-in check',
      'It runs OpenAlgo 2.0.3.7, but algo.example.com/.well-known/openalgo-device did not answer. If nginx, Cloudflare or another proxy sits in front of OpenAlgo, let that path through to it.',
      false,
    ],
    [
      { kind: 'version' },
      "This server's device sign-in is newer than this app",
      'Update OpenAlgo Mobile, then check again.',
      false,
    ],
    [
      { kind: 'address_mismatch', host: 'algo.example.com' },
      "This server's sign-in links point to another address",
      'They do not match algo.example.com. Enter the address you open OpenAlgo with in a browser.',
      false,
    ],
    [
      { kind: 'scopes' },
      'This server does not offer what the app needs',
      'Its device sign-in offers no Market data or Account permission, which the app needs to show prices and your books.',
      false,
    ],
  ])('%o, word for word', (variant, reason, fix, admin) => {
    expect(deviceOffText(variant, 'web')).toEqual({ reason, fix, admin })
    expect(`${reason} ${fix}`).not.toMatch(/api key/i)
    // no .env key exists for device sign-in any more (owner 2026-11-29)
    expect(`${reason} ${fix}`).not.toMatch(/DEVICE_AUTH_|\.env/)
  })

  test('its header and actions', () => {
    expect(DEVICE_OFF_COPY).toEqual({
      title: 'Device sign-in',
      admin: 'Open Device sign-in admin',
      desktopAdmin: 'Open OpenAlgo Desktop admin',
      check: 'Check again',
      back: 'Change address',
      help: 'Setup help',
    })
    expect(deviceOffAdmin('web')).toEqual({
      label: 'Open Device sign-in admin',
      path: '/admin/device-sign-in',
    })
  })

  // Owner 2026-11-30: a Desktop whose discovery is off gets the same screen, pointed at its own
  // Admin page; nothing names OpenAlgo web, its pepper script or its update.
  test.each<[DeviceOffVariant, string, string, boolean]>([
    [
      { kind: 'turned_off' },
      'Device sign-in is turned off on this server',
      "OpenAlgo Mobile signs in only with a code you approve on your OpenAlgo Desktop. An admin turns device sign-in on in OpenAlgo Desktop's Admin page. Then tap Check again.",
      true,
    ],
    [
      { kind: 'not_ready' },
      'Device sign-in is not ready on this server',
      "OpenAlgo Desktop reports that its device sign-in is not ready. Check OpenAlgo Desktop's logs, then tap Check again.",
      false,
    ],
    [
      { kind: 'off_other' },
      'Device sign-in is off on this server',
      "An admin can turn it on in OpenAlgo Desktop's Admin page. Then tap Check again.",
      true,
    ],
    [
      { kind: 'missing', version: '1.0.11', host: '192.168.1.20:5000' },
      'This server did not answer the device sign-in check',
      'It runs OpenAlgo Desktop 1.0.11, but 192.168.1.20:5000/.well-known/openalgo-device did not answer. If a proxy sits in front of OpenAlgo Desktop, let that path through to it.',
      false,
    ],
  ])('Desktop: %o, word for word', (variant, reason, fix, admin) => {
    expect(deviceOffText(variant, 'desktop')).toEqual({ reason, fix, admin })
    expect(`${reason} ${fix}`).not.toMatch(/OpenAlgo web|rotate_pepper|2\.0\.3|api key|\.env/i)
  })

  test("Desktop: the other variants read as web's, and the admin button opens Desktop's Admin page", () => {
    for (const v of [
      { kind: 'version' },
      { kind: 'scopes' },
      { kind: 'address_mismatch', host: 'algo.example.com' },
    ] as const) {
      expect(deviceOffText(v, 'desktop')).toEqual(deviceOffText(v, 'web'))
    }
    expect(deviceOffAdmin('desktop')).toEqual({
      label: 'Open OpenAlgo Desktop admin',
      path: '/admin',
    })
  })
})

describe('OpenAlgo Desktop without device sign-in (owner 2026-11-30)', () => {
  const LAN = 'http://192.168.1.20:5000'

  test('/desktop-not-yet, word for word', () => {
    expect(DESKTOP_COPY).toEqual({
      title: 'OpenAlgo Desktop',
      reason: 'OpenAlgo Desktop does not offer device sign-in yet',
      open: 'Open in browser',
      check: 'Check again',
      back: 'Change address',
      help: 'Setup help',
    })
    expect(desktopNotYetFix('1.0.11')).toBe(
      'This server runs OpenAlgo Desktop 1.0.11. OpenAlgo Mobile signs in only with device sign-in, which is coming in an OpenAlgo Desktop update.',
    )
    expect(desktopNotYetFix(null)).toBe(
      'OpenAlgo Mobile signs in only with device sign-in, which is coming in an OpenAlgo Desktop update.',
    )
    expect(desktopBrowserLine(LAN)).toBe(
      "Until then, open http://192.168.1.20:5000 in this phone's browser for the full OpenAlgo screens.",
    )
    // the address as typed, its own port: never a 5000 the app made up
    expect(desktopBrowserLine('http://192.168.1.20:5050')).toContain('http://192.168.1.20:5050 ')
  })

  test("Server settings' lines for a Desktop address: the same sentences", () => {
    expect(desktopNotYetLines(LAN, '1.0.11')).toEqual([
      `${DESKTOP_COPY.reason}. ${desktopNotYetFix('1.0.11')}`,
      desktopBrowserLine(LAN),
    ])
  })

  test("never web's floor, its update steps or an API key", () => {
    const all = [
      ...Object.values(DESKTOP_COPY),
      desktopNotYetFix('1.0.11'),
      desktopBrowserLine(LAN),
      ...desktopNotYetLines(LAN, '1.0.11'),
    ].join('\n')
    expect(all).not.toContain(MIN_SERVER_VERSION)
    expect(all).not.toMatch(/2\.0\.3|install\/update\.sh|docker pull|Update OpenAlgo to/)
    expect(all).not.toMatch(/api key|\.env/i)
  })

  test("Setup help's Desktop row: recognised, sign-in needs a Desktop release with device sign-in", () => {
    const row = HELP.matrix.find((r) => r.setup === 'OpenAlgo Desktop (Rust/Tauri engine)')
    expect(row).toEqual({
      setup: 'OpenAlgo Desktop (Rust/Tauri engine)',
      rest: 'Recognised',
      feed: 'Comes with device sign-in',
      note: "Sign-in needs an OpenAlgo Desktop release with device sign-in, which is coming. Until then, open its address in this phone's browser.",
    })
    expect(JSON.stringify(row)).not.toMatch(/not supported/i)
  })
})
