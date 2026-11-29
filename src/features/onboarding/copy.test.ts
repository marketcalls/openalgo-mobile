import type { DeviceEndpoints } from '~/core/auth/contract'
import { ApiError } from '~/core/http/errors'
import { POLLING_BANNER } from '~/core/services/services'
import {
  COPY,
  DEVICE_COPY,
  DISCLOSURE_ACK,
  DISCLOSURE_LINES,
  DISCLOSURE_TITLE,
  deviceLinkLine,
  deviceNote,
  deviceScopesLine,
  ENV_LINES,
  expiresInText,
  HELP,
  keyErrorText,
  pollFailedText,
  SIGNED_OUT_COPY,
  SWITCH_COPY,
  scopesMissingText,
  serverErrorLines,
  signedOutReason,
  startErrorText,
  switchedToast,
  urlErrorText,
  usingUrl,
  wsHostDiffers,
  wsHostDiffersDevice,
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

test('the http warning and its button: the key or the sign-in', () => {
  expect(COPY.httpWarning).toBe(
    'Not encrypted: anyone on the same Wi-Fi can capture what the app sends, your API key or sign-in included. Use this only on a network you trust.',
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

test('too_old: the title and the two update lines', () => {
  expect(COPY.tooOld).toBe('Update OpenAlgo')
  expect(COPY.tooOldNative).toBe('Native install: run install/update.sh, then restart OpenAlgo.')
  expect(COPY.tooOldDocker).toBe(
    'Docker: docker pull marketcalls/openalgo:latest, then recreate the container.',
  )
})

test('the key: format, broker logged out, and the scan hint', () => {
  expect(keyErrorText({ kind: 'format' })).toBe(
    'An OpenAlgo API key is 64 characters, 0-9 and a-f.',
  )
  expect(COPY.brokerLoggedOut).toBe(
    'Your key works; log in to your broker on the OpenAlgo web to see live data.',
  )
  expect(COPY.scanHint).toBe('To scan the key with the camera, tap Show first.')
  expect(COPY.findKey).toBe('Where do I find this?')
})

test('a refused key and a failed check are plain sentences', () => {
  expect(keyErrorText({ kind: 'invalid' })).toMatch(/^[A-Z].*\.$/)
  const rateLimited = new ApiError({ kind: 'RateLimited', status: 429, endpoint: 'search' })
  expect(keyErrorText({ kind: 'error', error: rateLimited })).toBe(
    'The server is busy. Wait a few seconds and try again.',
  )
  expect(keyErrorText({ kind: 'error', error: new Error('x') })).toMatch(/^[A-Z].*\.$/)
})

test('feed failed matches the app banner, with Setup help', () => {
  expect(COPY.feedFailed).toBe('Live feed unavailable: prices refresh every few seconds')
  expect(COPY.feedFailed).toBe(POLLING_BANNER)
  expect(COPY.setupHelp).toBe('Setup help')
})

test('ws host differs', () => {
  expect(wsHostDiffers('feed.example.net', 'algo.example.com')).toBe(
    'The live feed is on feed.example.net, not algo.example.com. Your API key will be sent there. Continue?',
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
      useKey: 'Use an API key instead',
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
        `This server's device sign-in did not accept this app (${error}). Use your API key.`,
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

  test("the key screen's note for each discovery answer (table 4.2)", () => {
    const at = { host: '192.168.1.20' }
    expect(deviceNote({ kind: 'off', reason: 'turned_off' }, at)).toBe(
      "Device sign-in is turned off on this server. Use your API key, or turn it on in OpenAlgo's .env (DEVICE_AUTH_ENABLED) and restart.",
    )
    expect(deviceNote({ kind: 'off', reason: 'server_not_ready' }, at)).toBe(
      'Device sign-in is not ready on this server (its API_KEY_PEPPER is too short). Use your API key.',
    )
    expect(deviceNote({ kind: 'unusable', reason: 'version' }, at)).toBe(
      "This server's device sign-in is newer than this app. Update the app, or use your API key.",
    )
    expect(deviceNote({ kind: 'unusable', reason: 'address_mismatch' }, at)).toBe(
      "This server's sign-in links do not match the address you entered (192.168.1.20). Use the address you open OpenAlgo with, or your API key.",
    )
    expect(deviceNote({ kind: 'unusable', reason: 'scopes' }, at)).toBe(
      'This server does not offer Market data and Account to devices. Use your API key.',
    )
    // owner 2026-11-29: an older server's key screen names the release that adds the code
    expect(deviceNote({ kind: 'absent' }, at)).toBe(
      'Update OpenAlgo to 2.0.3.7 or later to sign in with a code instead of the API key.',
    )
    expect(DEVICE_COPY.checkAgain).toBe("Couldn't check for device sign-in. Try again")
  })

  test('the live feed on another host: the sign-in is sent there', () => {
    expect(wsHostDiffersDevice('feed.example.net', 'algo.example.com')).toBe(
      'The live feed is on feed.example.net, not algo.example.com. Your sign-in will be sent there. Continue?',
    )
  })

  test('the signed-out screen (10.1)', () => {
    expect(SIGNED_OUT_COPY).toEqual({
      title: 'This device was signed out',
      kept: 'Your watchlists and chart drawings are still on this phone.',
      signIn: 'Sign in again',
      useKey: 'Use an API key instead',
    })
    expect(signedOutReason('Pixel 8')).toBe(
      "OpenAlgo no longer accepts this phone's sign-in ('Pixel 8'). It was signed out on the OpenAlgo web, the OpenAlgo password was changed, it went unused for 30 days, or its Trading approval reached its 90 days.",
    )
  })

  test('the switch from the API key (12.2)', () => {
    expect(SWITCH_COPY.explain).toBe(
      'This phone will stop holding your API key. TradingView, scripts and your other apps keep using the key.',
    )
    expect(SWITCH_COPY.watchOnly).toBe(
      "Trading is turned off for devices on this server: after switching, this phone can't place orders.",
    )
    expect(switchedToast('Pixel 8')).toBe(
      "This phone now signs in as 'Pixel 8'. Its API key is gone from the phone.",
    )
  })

  test('Setup help has a Device sign-in item: OpenAlgo 2.0.3.7, the approval page, Connected devices', () => {
    expect(HELP.device.title).toBe('Device sign-in')
    const text = HELP.device.lines.join(' ')
    // owner 2026-11-29: the release that adds sign-in with a code is named
    expect(text).toMatch(/OpenAlgo 2\.0\.3\.7 and later can sign this phone in with a short code/)
    expect(text).toMatch(/approval page/)
    expect(text).toMatch(/Connected devices/)
  })
})
