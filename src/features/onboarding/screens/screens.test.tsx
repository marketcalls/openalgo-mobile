import {
  fireEvent,
  isHiddenFromAccessibility,
  userEvent,
  within,
} from '@testing-library/react-native'
import * as Clipboard from 'expo-clipboard'
import { router, Stack } from 'expo-router'
import { act, renderRouter, screen, waitFor } from 'expo-router/testing-library'
import { usePreventScreenCapture } from 'expo-screen-capture'
import { Linking, Platform, StyleSheet } from 'react-native'
import AppHelpRoute from '~/app/(app)/help'
import OnboardingLayout from '~/app/(onboarding)/_layout'
import DeviceRoute from '~/app/(onboarding)/device'
import FeedRoute from '~/app/(onboarding)/feed'
import HelpRoute from '~/app/(onboarding)/help'
import OnboardingIndex from '~/app/(onboarding)/index'
import KeyRoute from '~/app/(onboarding)/key'
import ServerRoute from '~/app/(onboarding)/server'
import SignedOutRoute from '~/app/(onboarding)/signed-out'
import UpdateRoute from '~/app/(onboarding)/update'
import {
  DEVICE_PATHS,
  type DeviceAuthorization,
  type DeviceEndpoints,
  type DeviceKit,
  DeviceKitContext,
  type SignInCheck,
  type TokenSet,
} from '~/core/auth/contract'
import { asyncStorageKV } from '~/core/config/bindings'
import { usePrefs } from '~/core/config/prefs'
import type { ServerProfile } from '~/core/config/profile'
import { ApiError } from '~/core/http/errors'
import type { AppDeps } from '~/core/services/services'
import { useSession } from '~/core/services/services'
import { type Route, scriptedFetch } from '../../../../test/helpers/fakeFetch'
import { AUTH_OK, fakeSockets, PONG, wsError } from '../../../../test/helpers/fakeSocket'
import { memoryKV } from '../../../../test/helpers/memoryKV'
import { KeyField } from '../components/KeyField'
import {
  COPY,
  DEVICE_COPY,
  DISCLOSURE_ACK,
  DISCLOSURE_LINES,
  DISCLOSURE_TITLE,
  ENV_LINES,
  HELP,
  SIGNED_OUT_COPY,
  signedOutReason,
} from '../copy'

// The routes read the app's deps from deps.ts; each test puts its fakes here.
const mockDeps = {} as AppDeps
jest.mock('~/core/services/deps', () => ({
  get defaultDeps() {
    return mockDeps
  },
}))
jest.mock('expo-screen-capture', () => ({ usePreventScreenCapture: jest.fn() }))
jest.mock('expo-clipboard', () => ({
  getStringAsync: jest.fn(async () => ''),
  setStringAsync: jest.fn(async () => true),
}))

const ORIGIN = 'https://algo.example.com'
const LAN = 'http://192.168.1.20:5000'
const KEY = 'ab'.repeat(32)
const T0 = Date.UTC(2026, 10, 24, 4, 0)
const UUID = '0123abcd-4567-4890-a123-456789abcdef'

const LAN_ENDPOINTS: DeviceEndpoints = {
  origin: LAN,
  authorization: `${LAN}/oauth/device/code`,
  token: `${LAN}/oauth/device/token`,
  revocation: `${LAN}/oauth/device/revoke`,
  verification: `${LAN}/device`,
  scopes: ['read:market', 'read:account', 'write:orders'],
  websocket: { url: 'ws://192.168.1.20:8765', reachableFromNetwork: true },
}
const USER_CODE = 'BDKF-QRTW'
const COMPLETE = `${LAN}/device?user_code=${USER_CODE}`
// built at run time: no token-shaped literal is committed
const ACCESS = ['hdr', 'claims', 'sig'].join('.')
const REFRESH = `r-${'q'.repeat(12)}`
const DEVICE_CODE = `dc-${'w'.repeat(12)}`

/** A code that arrived 5 s ago: its first poll is due at once. */
const authorization = (o: Partial<DeviceAuthorization> = {}): DeviceAuthorization => ({
  deviceCode: DEVICE_CODE,
  userCode: USER_CODE,
  verificationUri: `${LAN}/device`,
  verificationUriComplete: COMPLETE,
  expiresInS: 600,
  intervalS: 5,
  receivedAt: Date.now() - 5000,
  ...o,
})

const tokens = (scopes: TokenSet['scopes'] = LAN_ENDPOINTS.scopes): TokenSet => ({
  accessToken: ACCESS,
  refreshToken: REFRESH,
  expiresInS: 900,
  scopes,
  deviceId: 'dev-1',
  receivedAt: Date.now(),
})

/** The device kit with every method a jest.fn: discovery says absent unless told otherwise. */
function fakeKit(o: Partial<DeviceKit> = {}) {
  const kit = {
    readDiscovery: jest.fn<ReturnType<DeviceKit['readDiscovery']>, [string]>(async () => ({
      kind: 'absent',
    })),
    start: jest.fn<ReturnType<DeviceKit['start']>, Parameters<DeviceKit['start']>>(async () => ({
      kind: 'ok',
      authorization: authorization(),
    })),
    poll: jest.fn<ReturnType<DeviceKit['poll']>, Parameters<DeviceKit['poll']>>(async () => ({
      kind: 'pending',
    })),
    check: jest.fn<ReturnType<DeviceKit['check']>, Parameters<DeviceKit['check']>>(async () => ({
      kind: 'ok',
      brokerSession: 'active',
      broker: 'zerodha',
    })),
    testFeed: jest.fn<ReturnType<DeviceKit['testFeed']>, Parameters<DeviceKit['testFeed']>>(
      async () => ({ ok: true, broker: 'zerodha', ping: true }),
    ),
    revoke: jest.fn<Promise<void>, Parameters<DeviceKit['revoke']>>(async () => {}),
    save: jest.fn<Promise<void>, Parameters<DeviceKit['save']>>(async () => {}),
    deviceName: jest.fn(() => 'Pixel 8'),
    openApproval: jest.fn<Promise<void>, [string]>(async () => {}),
    takeSignedOutNotice: jest.fn<ReturnType<DeviceKit['takeSignedOutNotice']>, []>(
      async () => null,
    ),
    clearSignedOutNotice: jest.fn<Promise<void>, []>(async () => {}),
  }
  return Object.assign(kit, o)
}
type FakeKit = ReturnType<typeof fakeKit>

const BAD_KEY: Route = {
  status: 403,
  body: { status: 'error', message: 'Invalid openalgo apikey' },
}
const OK_ROUTES: Record<string, Route> = {
  'GET /auth/app-info': { status: 200, body: { status: 'success', version: '2.0.3.5' } },
  'GET /api/v1/swagger.json': { status: 200, body: { paths: { '/multioptiongreeks/': {} } } },
  'POST /api/v1/search': { status: 200, body: { status: 'success', data: [] } },
  'POST /api/v1/funds': { status: 200, body: { status: 'success', data: { availablecash: '1' } } },
  'POST /api/v1/ping': {
    status: 200,
    body: { status: 'success', data: { message: 'pong', broker: 'zerodha' } },
  },
}

// The root layout provides the device kit (track A); each test puts its fake here.
let mockKit: DeviceKit = fakeKit()
const ROUTES = {
  _layout: () => (
    <DeviceKitContext.Provider value={mockKit}>
      <OnboardingLayout />
    </DeviceKitContext.Provider>
  ),
  index: OnboardingIndex,
  server: ServerRoute,
  update: UpdateRoute,
  device: DeviceRoute,
  'signed-out': SignedOutRoute,
  key: KeyRoute,
  feed: FeedRoute,
  help: HelpRoute,
}

function setup(
  routes: Record<string, Route> = {},
  seed: Record<string, string> = {},
  kit: FakeKit = fakeKit(),
) {
  mockKit = kit
  const fetch = scriptedFetch({ ...OK_ROUTES, ...routes })
  const ws = fakeSockets()
  const kv = memoryKV(seed)
  const secureKV = memoryKV()
  Object.assign(mockDeps, {
    fetch,
    WebSocketImpl: ws.WebSocketImpl,
    kv,
    secureKV,
    now: () => T0,
    uuid: () => UUID,
    allowDevHosts: false,
  })
  return { fetch, ws, kv, secureKV, kit }
}

async function open() {
  await renderRouter(ROUTES, { initialUrl: '/' })
  await screen.findByTestId('server-url')
}

async function submitServer(text: string) {
  await fireEvent.changeText(screen.getByTestId('server-url'), text)
  await userEvent.press(screen.getByTestId('server-continue'))
}

/** From the server screen to the key screen, over https. */
async function toKey() {
  await open()
  await submitServer(ORIGIN)
  await screen.findByTestId('key-input')
}

async function toFeed() {
  await toKey()
  await fireEvent.changeText(screen.getByTestId('key-input'), KEY)
  await userEvent.press(screen.getByTestId('key-continue'))
  await screen.findByTestId('feed-url')
}

const posts = (fetch: ReturnType<typeof scriptedFetch>) =>
  fetch.calls.filter((c) => c.method === 'POST')

beforeEach(() => {
  useSession.setState({ status: 'onboarding', profileId: null })
  // the disclosure has its own tests below; every other test starts at the server step
  usePrefs.setState({ disclosureAck: true })
  jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined)
  for (const m of ['debug', 'info', 'warn', 'error'] as const) {
    jest.spyOn(console, m).mockImplementation(() => {})
  }
})
afterEach(() => jest.restoreAllMocks())

/** A saved profile, as sign-out keeps it (0.1.0 saved one too). */
const SAVED: ServerProfile = {
  id: 'pexisting0001',
  restOrigin: LAN,
  wsUrl: 'ws://192.168.1.20:8765',
  feedMode: 'live',
  httpWarningAcked: true,
  serverVersion: '2.0.3.5',
  broker: null,
  createdAt: 0,
  lastFeedRetryAt: null,
}
const savedSeed = { 'oa.profiles.v1': JSON.stringify({ activeId: SAVED.id, profiles: [SAVED] }) }

describe('disclosure (before the server step)', () => {
  beforeEach(() => usePrefs.setState({ disclosureAck: false }))

  test('a first launch shows the three lines and the ack before the server step, and keeps the ack', async () => {
    const { fetch, secureKV } = setup()
    await renderRouter(ROUTES, { initialUrl: '/' })
    const block = await screen.findByTestId('disclosure')
    expect(within(block).getByText(DISCLOSURE_TITLE)).toBeOnTheScreen()
    for (const line of DISCLOSURE_LINES) expect(within(block).getByText(line)).toBeOnTheScreen()
    expect(within(block).getByTestId('disclosure-ack')).toHaveTextContent(DISCLOSURE_ACK)
    expect(screen.queryByTestId('server-url')).toBeNull()

    await userEvent.press(screen.getByTestId('disclosure-ack'))
    expect(await screen.findByTestId('server-url')).toBeOnTheScreen()
    expect(screen).toHavePathname('/server')
    expect(screen.queryByTestId('disclosure')).toBeNull()
    // a pref like the others (AsyncStorage), never the secure store or a server
    expect(usePrefs.getState().disclosureAck).toBe(true)
    expect(JSON.parse((await asyncStorageKV.get('oa.prefs.v1')) ?? '{}').state.disclosureAck).toBe(
      true,
    )
    expect(secureKV.data.size).toBe(0)
    expect(fetch.calls).toHaveLength(0)
  })

  test('once acked it is not shown again: the app opens at the server step', async () => {
    setup()
    usePrefs.setState({ disclosureAck: true })
    await renderRouter(ROUTES, { initialUrl: '/' })
    expect(await screen.findByTestId('server-url')).toBeOnTheScreen()
    expect(screen.queryByTestId('disclosure')).toBeNull()
  })

  test('an install with a saved profile (onboarded before it, or signed out) is never asked', async () => {
    setup({}, savedSeed)
    await renderRouter(ROUTES, { initialUrl: '/' })
    expect(await screen.findByTestId('server-url')).toBeOnTheScreen()
    expect(screen.getByTestId('server-url').props.value).toBe(LAN)
    expect(screen.queryByTestId('disclosure')).toBeNull()
  })
})

describe('server', () => {
  test('the first screen shows the OpenAlgo mark under the "Connect to OpenAlgo" header', async () => {
    setup()
    await open()
    const mark = screen.getByTestId('onboarding-mark', { includeHiddenElements: true })
    expect(JSON.stringify(mark.props.source)).toContain('assets/brand/openalgo-mark.png')
    // decorative: the header already says OpenAlgo
    expect(isHiddenFromAccessibility(mark)).toBe(true)
  })

  test('LAN http needs the ack before anything is sent', async () => {
    const { fetch } = setup()
    await open()
    await submitServer('192.168.1.20')
    expect(screen.getByText(COPY.httpWarning)).toBeOnTheScreen()
    expect(fetch.calls).toHaveLength(0)
    await userEvent.press(screen.getByTestId('http-ack'))
    expect(await screen.findByTestId('key-input')).toBeOnTheScreen()
    expect(screen).toHavePathname('/key')
    expect(fetch.calls[0]?.url).toBe(`${LAN}/auth/app-info`)
  })

  test('https needs no ack', async () => {
    setup()
    await open()
    await submitServer(ORIGIN)
    expect(await screen.findByTestId('key-input')).toBeOnTheScreen()
    expect(screen.queryByText(COPY.httpWarning)).toBeNull()
  })

  test('the ack is one-time: a saved profile that acked is prefilled and not asked again', async () => {
    const old: ServerProfile = {
      id: 'pexisting0001',
      restOrigin: LAN,
      wsUrl: 'ws://192.168.1.20:8765',
      feedMode: 'live',
      httpWarningAcked: true,
      serverVersion: '2.0.3.5',
      broker: null,
      createdAt: 0,
      lastFeedRetryAt: null,
    }
    setup({}, { 'oa.profiles.v1': JSON.stringify({ activeId: old.id, profiles: [old] }) })
    await open()
    expect(screen.getByTestId('server-url').props.value).toBe(LAN)
    await userEvent.press(screen.getByTestId('server-continue'))
    expect(await screen.findByTestId('key-input')).toBeOnTheScreen()
    expect(screen.queryByText(COPY.httpWarning)).toBeNull()
  })

  test('a stripped URL shows "Using …"', async () => {
    setup()
    await open()
    await fireEvent.changeText(screen.getByTestId('server-url'), `${ORIGIN}/dashboard?tab=1`)
    expect(screen.getByText(`Using ${ORIGIN}`)).toBeOnTheScreen()
    await fireEvent.changeText(screen.getByTestId('server-url'), ORIGIN)
    expect(screen.queryByText(/^Using /)).toBeNull()
  })

  test('a failure on a home host shows the .env lines (and, on iOS, Local Network)', async () => {
    setup({ 'GET /auth/app-info': 'throw' })
    await open()
    await submitServer('192.168.1.20')
    await userEvent.press(screen.getByTestId('http-ack'))
    expect(await screen.findByText(COPY.homeUnreachable)).toBeOnTheScreen()
    for (const line of ENV_LINES) expect(COPY.homeUnreachable).toContain(line)
    expect(screen.getByText(COPY.iosLocalNetwork)).toBeOnTheScreen()
    expect(screen).toHavePathname('/server')
  })

  test('a failure on a public host shows no .env lines', async () => {
    setup({ 'GET /auth/app-info': 'throw' })
    await open()
    await submitServer(ORIGIN)
    expect(await screen.findByText(COPY.unreachable)).toBeOnTheScreen()
    expect(screen.queryByText(COPY.homeUnreachable)).toBeNull()
  })

  test('a refused URL says why and sends nothing', async () => {
    const { fetch } = setup()
    await open()
    await submitServer('http://algo.example.com')
    expect(
      screen.getByText('This address needs https. http is allowed only on your home network.'),
    ).toBeOnTheScreen()
    expect(fetch.calls).toHaveLength(0)
  })

  test('something else answering is not_openalgo', async () => {
    setup({
      'GET /auth/app-info': { status: 200, contentType: 'text/html', body: '<html></html>' },
      'GET /api/v1/swagger.json': { status: 200, contentType: 'text/html', body: '<html></html>' },
      'POST /api/v1/multioptiongreeks': { status: 200, contentType: 'text/html', body: '<p>' },
      'POST /api/v1/ping': { status: 200, contentType: 'text/html', body: '<p>' },
    })
    await open()
    await submitServer(ORIGIN)
    expect(await screen.findByText(COPY.notOpenAlgo)).toBeOnTheScreen()
  })

  test('too_old goes to /update with the update steps', async () => {
    setup({ 'GET /auth/app-info': { status: 200, body: { version: '1.0.0.41' } } })
    await open()
    await submitServer(ORIGIN)
    expect(await screen.findByText(COPY.tooOldNative)).toBeOnTheScreen()
    expect(screen.getByText(COPY.tooOldDocker)).toBeOnTheScreen()
    expect(screen.getByText(/1\.0\.0\.41/)).toBeOnTheScreen()
    expect(screen).toHavePathname('/update')
  })

  test('owner 2026-11-28: a 2.0.2.9 server is told it needs 2.0.3.0 or later', async () => {
    setup({ 'GET /auth/app-info': { status: 200, body: { version: '2.0.2.9' } } })
    await open()
    await submitServer(ORIGIN)
    expect(
      await screen.findByText('This server runs OpenAlgo 2.0.2.9. The app needs 2.0.3.0 or later.'),
    ).toBeOnTheScreen()
    expect(screen).toHavePathname('/update')
  })
})

describe('key', () => {
  test('the key stays masked until the toggle is pressed; the screen blocks capture', async () => {
    setup()
    await toKey()
    const input = () => screen.getByTestId('key-input')
    expect(input().props.secureTextEntry).toBe(true)
    await fireEvent.changeText(input(), KEY)
    expect(input().props.secureTextEntry).toBe(true)
    expect(screen.getByText(COPY.scanHint)).toBeOnTheScreen()
    await userEvent.press(screen.getByTestId('key-show'))
    expect(input().props).toMatchObject({
      secureTextEntry: false,
      autoCorrect: false,
      spellCheck: false,
      autoCapitalize: 'none',
      autoComplete: 'off',
      importantForAutofill: 'no',
    })
    await userEvent.press(screen.getByTestId('key-show'))
    expect(input().props.secureTextEntry).toBe(true)
    expect(usePreventScreenCapture).toHaveBeenCalledWith('oa-key')
  })

  test('a format error is refused with nothing sent', async () => {
    const { fetch } = setup()
    await toKey()
    await fireEvent.changeText(screen.getByTestId('key-input'), `api key: ${KEY}`)
    await userEvent.press(screen.getByTestId('key-continue'))
    expect(
      await screen.findByText('An OpenAlgo API key is 64 characters, 0-9 and a-f.'),
    ).toBeOnTheScreen()
    expect(posts(fetch)).toHaveLength(0)
  })

  test('a refused key stays on the key screen', async () => {
    setup({ 'POST /api/v1/search': BAD_KEY })
    await toKey()
    await fireEvent.changeText(screen.getByTestId('key-input'), KEY)
    await userEvent.press(screen.getByTestId('key-continue'))
    await waitFor(() => expect(screen.getByTestId('key-error')).toBeOnTheScreen())
    expect(screen).toHavePathname('/key')
  })

  test('a logged-out broker shows the message, and continuing is still allowed', async () => {
    setup({ 'POST /api/v1/funds': BAD_KEY, 'POST /api/v1/ping': BAD_KEY })
    await toKey()
    await fireEvent.changeText(screen.getByTestId('key-input'), KEY)
    await userEvent.press(screen.getByTestId('key-continue'))
    expect(await screen.findByText(COPY.brokerLoggedOut)).toBeOnTheScreen()
    expect(screen).toHavePathname('/key')
    await userEvent.press(screen.getByTestId('key-continue'))
    expect(await screen.findByTestId('feed-url')).toBeOnTheScreen()
  })

  test('a pasted key that validates is cleared from the clipboard', async () => {
    setup()
    jest.mocked(Clipboard.getStringAsync).mockResolvedValue(KEY)
    await toKey()
    await fireEvent.changeText(screen.getByTestId('key-input'), KEY)
    await userEvent.press(screen.getByTestId('key-continue'))
    await screen.findByTestId('feed-url')
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith('')
  })

  test('"Where do I find this?" opens {origin}/apikey in the browser', async () => {
    setup()
    await toKey()
    await userEvent.press(screen.getByText(COPY.findKey))
    expect(Linking.openURL).toHaveBeenCalledWith(`${ORIGIN}/apikey`)
  })

  test('shown on Android, the keyboard is visible-password', async () => {
    jest.replaceProperty(Platform, 'OS', 'android')
    await act(async () => {
      await renderRouter({ index: () => <KeyField value="" onChangeText={() => {}} /> })
    })
    expect(screen.getByTestId('key-input').props.secureTextEntry).toBe(true)
    await userEvent.press(screen.getByTestId('key-show'))
    expect(screen.getByTestId('key-input').props.keyboardType).toBe('visible-password')
  })
})

describe('feed', () => {
  test('the feed URL is derived, and the same host runs the test with no confirm', async () => {
    const { ws } = setup()
    await toFeed()
    expect(screen.getByTestId('feed-url').props.value).toBe('wss://algo.example.com/ws')
    await userEvent.press(screen.getByTestId('feed-test'))
    expect(ws.sockets).toHaveLength(1)
    expect(ws.last().url).toBe('wss://algo.example.com/ws')
  })

  test('a different WS host needs a confirm before the key goes there', async () => {
    const { ws } = setup()
    await toFeed()
    await fireEvent.changeText(screen.getByTestId('feed-url'), 'wss://feed.example.net/ws')
    await userEvent.press(screen.getByTestId('feed-test'))
    expect(
      screen.getByText(
        'The live feed is on feed.example.net, not algo.example.com. Your API key will be sent there. Continue?',
      ),
    ).toBeOnTheScreen()
    expect(ws.sockets).toHaveLength(0)
    await userEvent.press(screen.getByTestId('feed-host-continue'))
    expect(ws.last().url).toBe('wss://feed.example.net/ws')
  })

  test('cancelling the confirm sends nothing', async () => {
    const { ws } = setup()
    await toFeed()
    await fireEvent.changeText(screen.getByTestId('feed-url'), 'wss://feed.example.net/ws')
    await userEvent.press(screen.getByTestId('feed-test'))
    await userEvent.press(screen.getByTestId('feed-host-cancel'))
    expect(screen.queryByTestId('feed-host-continue')).toBeNull()
    expect(ws.sockets).toHaveLength(0)
  })

  test('ws:// to a public host is refused', async () => {
    const { ws } = setup()
    await toFeed()
    await fireEvent.changeText(screen.getByTestId('feed-url'), 'ws://feed.example.net:8765')
    await userEvent.press(screen.getByTestId('feed-test'))
    expect(
      screen.getByText('This address needs https. http is allowed only on your home network.'),
    ).toBeOnTheScreen()
    expect(ws.sockets).toHaveLength(0)
  })

  test('a live feed saves the profile and the key, then the session is ready', async () => {
    const { ws, kv, secureKV } = setup()
    await toFeed()
    expect(screen.queryByTestId('onboarding-save')).toBeNull()
    await userEvent.press(screen.getByTestId('feed-test'))
    await act(async () => {
      const s = ws.last()
      s.serverOpen()
      s.serverSend(AUTH_OK)
      s.serverSend(PONG)
    })
    expect(await screen.findByTestId('feed-live')).toBeOnTheScreen()
    await userEvent.press(screen.getByTestId('onboarding-save'))
    await waitFor(() => expect(useSession.getState().status).toBe('ready'))
    const { activeId, profiles } = JSON.parse(kv.data.get('oa.profiles.v1') ?? '{}')
    expect(useSession.getState().profileId).toBe(activeId)
    expect(profiles[0]).toMatchObject({
      restOrigin: ORIGIN,
      wsUrl: 'wss://algo.example.com/ws',
      feedMode: 'live',
      broker: 'zerodha',
      serverVersion: '2.0.3.5',
    })
    expect(secureKV.data.get(`oa.${activeId}.apikey`)).toBe(KEY)
    expect(kv.data.get(`oa.${activeId}.hasKey`)).toBe('1')
  })

  test('a failed feed offers Setup help and saves in polling mode', async () => {
    const { ws, kv } = setup()
    await toFeed()
    await userEvent.press(screen.getByTestId('feed-test'))
    await act(async () => {
      ws.last().serverOpen()
      ws.last().serverSend(wsError('AUTHENTICATION_ERROR', 'Invalid API key'))
    })
    expect(await screen.findByText(COPY.feedFailed)).toBeOnTheScreen()
    expect(screen.getByTestId('feed-help')).toBeOnTheScreen()
    await userEvent.press(screen.getByTestId('onboarding-save'))
    await waitFor(() => expect(useSession.getState().status).toBe('ready'))
    const { profiles } = JSON.parse(kv.data.get('oa.profiles.v1') ?? '{}')
    expect(profiles[0]).toMatchObject({ feedMode: 'polling', lastFeedRetryAt: T0 })
  })

  test('with the broker logged out, BROKER_ERROR shows the broker message and saves live', async () => {
    const { ws, kv } = setup({ 'POST /api/v1/funds': BAD_KEY, 'POST /api/v1/ping': BAD_KEY })
    await toKey()
    await fireEvent.changeText(screen.getByTestId('key-input'), KEY)
    await userEvent.press(screen.getByTestId('key-continue'))
    await screen.findByText(COPY.brokerLoggedOut)
    await userEvent.press(screen.getByTestId('key-continue'))
    await screen.findByTestId('feed-url')
    await userEvent.press(screen.getByTestId('feed-test'))
    await act(async () => {
      ws.last().serverOpen()
      ws.last().serverSend(wsError('BROKER_ERROR', 'No broker configuration found for user'))
    })
    const banner = await screen.findByTestId('feed-broker')
    expect(banner).toHaveTextContent(COPY.brokerLoggedOut)
    expect(screen.queryByText(COPY.feedFailed)).toBeNull()
    expect(screen.queryByTestId('feed-help')).toBeNull()
    expect(screen.queryByTestId('feed-live')).toBeNull()
    expect(ws.sockets).toHaveLength(1)
    await userEvent.press(screen.getByTestId('onboarding-save'))
    await waitFor(() => expect(useSession.getState().status).toBe('ready'))
    const { profiles } = JSON.parse(kv.data.get('oa.profiles.v1') ?? '{}')
    expect(profiles[0]).toMatchObject({
      wsUrl: 'wss://algo.example.com/ws',
      feedMode: 'live',
      lastFeedRetryAt: null,
      broker: null,
    })
  })

  test('Setup help opens the help screen', async () => {
    const { ws } = setup()
    await toFeed()
    await userEvent.press(screen.getByTestId('feed-test'))
    await act(async () => {
      ws.last().serverOpen()
      ws.last().serverSend(wsError('AUTHENTICATION_ERROR', 'Invalid API key'))
    })
    await userEvent.press(await screen.findByTestId('feed-help'))
    expect(await screen.findByText(HELP.cloudflaredRule)).toBeOnTheScreen()
    expect(screen).toHavePathname('/help')
  })

  test('editing the URL after a test asks for a new test', async () => {
    const { ws } = setup()
    await toFeed()
    await userEvent.press(screen.getByTestId('feed-test'))
    await act(async () => {
      ws.last().serverOpen()
      ws.last().serverSend(AUTH_OK)
      ws.last().serverSend(PONG)
    })
    await screen.findByTestId('onboarding-save')
    await fireEvent.changeText(screen.getByTestId('feed-url'), 'wss://algo.example.com/ws2')
    expect(screen.queryByTestId('onboarding-save')).toBeNull()
  })
})

describe('device sign-in', () => {
  const on = () =>
    fakeKit({
      readDiscovery: jest.fn(async () => ({ kind: 'on', endpoints: LAN_ENDPOINTS }) as const),
    })
  const answering = (...answers: Awaited<ReturnType<DeviceKit['poll']>>[]) => {
    const kit = on()
    let i = 0
    kit.poll.mockImplementation(
      async () => answers[Math.min(i++, answers.length - 1)] ?? { kind: 'pending' },
    )
    return kit
  }
  const styleOf = (id: string) =>
    StyleSheet.flatten(screen.getByTestId(id).props.style) as { minHeight?: number }

  /** Server step over LAN http, then discovery says on: the device screen. */
  async function toDevice(kit: FakeKit = on(), routes: Record<string, Route> = {}) {
    const env = setup(routes, {}, kit)
    await open()
    await submitServer('192.168.1.20')
    await userEvent.press(screen.getByTestId('http-ack'))
    await screen.findByTestId('device-screen')
    return env
  }

  test('a server that offers it goes to the device screen, which asks for one code and shows it', async () => {
    const kit = on()
    const { fetch } = await toDevice(kit)
    expect(screen).toHavePathname('/device')
    expect(kit.readDiscovery.mock.calls).toEqual([[LAN]])
    expect(await screen.findByTestId('device-code')).toHaveTextContent(USER_CODE)
    expect(kit.start.mock.calls).toEqual([
      [LAN_ENDPOINTS, { deviceName: 'Pixel 8', scopes: LAN_ENDPOINTS.scopes }],
    ])
    expect(screen.getByTestId('device-intro')).toHaveTextContent(DEVICE_COPY.intro)
    expect(screen.getByTestId('device-scopes')).toHaveTextContent(
      'It asks for Market data, Account and Trading. Trading stays off unless you tick it on the approval page.',
    )
    expect(screen.getByText(DEVICE_COPY.codeCaption)).toBeOnTheScreen()
    expect(screen.getByText(DEVICE_COPY.codeHint)).toBeOnTheScreen()
    expect(screen.getByTestId('device-open')).toHaveTextContent(DEVICE_COPY.open)
    expect(screen.getByTestId('device-qr')).toBeOnTheScreen()
    expect(screen.getByText(DEVICE_COPY.qrCaption)).toBeOnTheScreen()
    expect(screen.getByTestId('device-link')).toHaveTextContent(
      'Or open 192.168.1.20:5000/device on any browser signed in to OpenAlgo, and type the code.',
    )
    expect(screen.getByTestId('device-status')).toHaveTextContent(DEVICE_COPY.waiting)
    expect(screen.getByTestId('device-expiry')).toHaveTextContent(/^Code expires in 9:5\d$/)
    expect(screen.getByTestId('device-cancel')).toHaveTextContent(DEVICE_COPY.cancel)
    expect(screen.getByTestId('device-use-key')).toHaveTextContent(DEVICE_COPY.useKey)
    // the device sign-in itself goes through the kit; nothing of it rides the app's fetch
    expect(fetch.calls.map((c) => c.url)).toEqual([
      `${LAN}/auth/app-info`,
      `${LAN}/api/v1/swagger.json`,
    ])
    await waitFor(() => expect(kit.poll).toHaveBeenCalledWith(LAN_ENDPOINTS, DEVICE_CODE))
  })

  test('the code: one line, monospace, font scale capped at 1.3, spelled out; 44 and 48 dp targets', async () => {
    await toDevice()
    const code = await screen.findByTestId('device-code')
    expect(code.props.numberOfLines).toBe(1)
    expect(code.props.maxFontSizeMultiplier).toBe(1.3)
    expect(code.props.selectable).toBe(true)
    expect(code).toHaveStyle({ fontSize: 34, fontWeight: '700' })
    expect(code.props.accessibilityLabel).toBe('Your code: B D K F dash Q R T W')
    expect(styleOf('device-open').minHeight).toBeGreaterThanOrEqual(48)
    expect(styleOf('device-cancel').minHeight).toBeGreaterThanOrEqual(44)
    expect(styleOf('device-use-key').minHeight).toBeGreaterThanOrEqual(44)
    // the QR is the 200 dp square, dark on white
    expect(screen.getByTestId('device-qr')).toHaveStyle({
      width: 200,
      height: 200,
      backgroundColor: '#ffffff',
    })
  })

  test('"Open approval page" opens verification_uri_complete through the kit, never a WebView', async () => {
    const kit = on()
    await toDevice(kit)
    jest.mocked(Linking.openURL).mockClear()
    await userEvent.press(await screen.findByTestId('device-open'))
    expect(kit.openApproval.mock.calls).toEqual([[COMPLETE]])
    expect(Linking.openURL).not.toHaveBeenCalled()
  })

  test('polls that get no answer say "Still trying", and keep the code on screen', async () => {
    const kit = answering({
      kind: 'failed',
      error: new ApiError({ kind: 'Network', status: 0, endpoint: 'device-token' }),
    })
    await toDevice(kit)
    await waitFor(() =>
      expect(screen.getByTestId('device-status')).toHaveTextContent(DEVICE_COPY.stillTrying),
    )
    expect(screen.getByTestId('device-code')).toHaveTextContent(USER_CODE)
  })

  test('denied: the sentence and "Start again", which asks for a new code', async () => {
    const kit = answering({ kind: 'denied' })
    await toDevice(kit)
    expect(await screen.findByTestId('device-denied')).toHaveTextContent(DEVICE_COPY.denied)
    expect(screen.queryByTestId('device-code')).toBeNull()
    kit.poll.mockImplementation(async () => ({ kind: 'pending' }))
    await userEvent.press(screen.getByTestId('device-retry'))
    expect(await screen.findByTestId('device-code')).toBeOnTheScreen()
    expect(kit.start).toHaveBeenCalledTimes(2)
  })

  test('expired: the sentence and "Get a new code"', async () => {
    const kit = answering({ kind: 'expired' })
    await toDevice(kit)
    expect(await screen.findByTestId('device-expired')).toHaveTextContent(DEVICE_COPY.expired)
    expect(screen.getByTestId('device-restart')).toHaveTextContent(DEVICE_COPY.restart)
    kit.poll.mockImplementation(async () => ({ kind: 'pending' }))
    await userEvent.press(screen.getByTestId('device-restart'))
    expect(await screen.findByTestId('device-code')).toBeOnTheScreen()
    expect(kit.start).toHaveBeenCalledTimes(2)
  })

  test('another OAuth error: "Sign-in failed" with the server\'s message, and "Start again"', async () => {
    await toDevice(
      answering({ kind: 'refused', error: 'invalid_client', message: 'Unknown client.' }),
    )
    expect(await screen.findByTestId('device-error')).toHaveTextContent(
      'Sign-in failed: Unknown client.',
    )
    expect(screen.getByTestId('device-retry')).toHaveTextContent(DEVICE_COPY.retry)
  })

  test('a ban while polling stops with the ban copy and no retry', async () => {
    await toDevice(
      answering({
        kind: 'failed',
        error: new ApiError({ kind: 'IpBanned', status: 403, endpoint: 'device-token' }),
      }),
    )
    expect(await screen.findByTestId('device-error')).toHaveTextContent(/banned your IP address/)
    expect(screen.queryByTestId('device-retry')).toBeNull()
  })

  describe('asking for the code', () => {
    const starting = (r: Awaited<ReturnType<DeviceKit['start']>>) => {
      const kit = on()
      kit.start.mockImplementation(async () => r)
      return kit
    }

    test('too many waiting (429): the sentence, and Try again disabled for Retry-After', async () => {
      await toDevice(
        starting({
          kind: 'refused',
          error: 'temporarily_unavailable',
          message: 'whatever the server said',
          retryAfterS: 60,
        }),
      )
      expect(await screen.findByTestId('device-error')).toHaveTextContent(DEVICE_COPY.tooMany)
      expect(screen.getByTestId('device-retry').props.accessibilityState).toMatchObject({
        disabled: true,
      })
    })

    test("plain HTTP from the internet: the server's sentence, and the API key", async () => {
      await toDevice(
        starting({
          kind: 'refused',
          error: 'invalid_request',
          message: "Use this server's https address to sign in.",
        }),
      )
      expect(await screen.findByTestId('device-error')).toHaveTextContent(
        "Use this server's https address to sign in.",
      )
      expect(screen.queryByTestId('device-retry')).toBeNull()
      await userEvent.press(screen.getByTestId('device-use-key'))
      expect(await screen.findByTestId('key-input')).toBeOnTheScreen()
    })

    test('a refused scope or client names the error', async () => {
      await toDevice(starting({ kind: 'refused', error: 'invalid_scope', message: null }))
      expect(await screen.findByTestId('device-error')).toHaveTextContent(
        "This server's device sign-in did not accept this app (invalid_scope). Use your API key.",
      )
    })

    test('no reply: the sentence and Try again, which asks again', async () => {
      const kit = starting({
        kind: 'failed',
        error: new ApiError({ kind: 'Network', status: 0, endpoint: 'device-code' }),
      })
      await toDevice(kit)
      expect(await screen.findByTestId('device-error')).toHaveTextContent(
        "Can't reach the server. Check your connection and try again.",
      )
      kit.start.mockImplementation(async () => ({ kind: 'ok', authorization: authorization() }))
      await userEvent.press(screen.getByTestId('device-retry'))
      expect(await screen.findByTestId('device-code')).toBeOnTheScreen()
    })

    test('a ban: the ban copy, no retry', async () => {
      await toDevice(
        starting({
          kind: 'failed',
          error: new ApiError({ kind: 'IpBanned', status: 403, endpoint: 'device-code' }),
        }),
      )
      expect(await screen.findByTestId('device-error')).toHaveTextContent(/banned your IP address/)
      expect(screen.queryByTestId('device-retry')).toBeNull()
    })

    test('gone since discovery: back to the key screen, which says so', async () => {
      setup({}, {}, starting({ kind: 'gone' }))
      await open()
      await submitServer('192.168.1.20')
      await userEvent.press(screen.getByTestId('http-ack'))
      expect(await screen.findByTestId('key-device-note')).toHaveTextContent(DEVICE_COPY.gone)
      expect(screen).toHavePathname('/key')
    })
  })

  // renderRouter runs on jest's fake timers: the poll's 5 s waits are advanced by hand
  test('polling goes on every interval until Cancel, which stops it at once and returns to the server step', async () => {
    const kit = on()
    await toDevice(kit)
    await waitFor(() => expect(kit.poll).toHaveBeenCalledTimes(1))
    await act(() => jest.advanceTimersByTimeAsync(5000))
    expect(kit.poll).toHaveBeenCalledTimes(2)
    await userEvent.press(screen.getByTestId('device-cancel'))
    expect(await screen.findByTestId('server-url')).toBeOnTheScreen()
    expect(screen).toHavePathname('/server')
    await act(() => jest.advanceTimersByTimeAsync(60_000))
    expect(kit.poll).toHaveBeenCalledTimes(2)
    expect(kit.start).toHaveBeenCalledTimes(1)
  })

  test('the countdown ticks each second', async () => {
    await toDevice()
    const before = screen.getByTestId('device-expiry').props.children
    await act(() => jest.advanceTimersByTimeAsync(3000))
    expect(screen.getByTestId('device-expiry').props.children).not.toBe(before)
    expect(screen.getByTestId('device-expiry')).toHaveTextContent(/^Code expires in 9:5\d$/)
  })

  test('"Use an API key instead" goes to the key screen and stops polling', async () => {
    const kit = on()
    await toDevice(kit)
    await waitFor(() => expect(kit.poll).toHaveBeenCalledTimes(1))
    await userEvent.press(screen.getByTestId('device-use-key'))
    expect(await screen.findByTestId('key-input')).toBeOnTheScreen()
    expect(screen).toHavePathname('/key')
    expect(screen.queryByTestId('key-device-note')).toBeNull()
    await act(() => jest.advanceTimersByTimeAsync(60_000))
    expect(kit.poll).toHaveBeenCalledTimes(1)
  })

  test('an approval without Account is revoked at once and never saved; "Sign in again" asks anew', async () => {
    const kit = answering({ kind: 'approved', tokens: tokens(['read:market', 'write:orders']) })
    const { kv, secureKV } = await toDevice(kit)
    expect(await screen.findByTestId('device-scopes-missing')).toHaveTextContent(
      'This phone needs Market data and Account to work, and the approval left out Account.',
    )
    expect(kit.revoke.mock.calls).toEqual([[LAN_ENDPOINTS, REFRESH]])
    expect(kit.check).not.toHaveBeenCalled()
    expect(kit.save).not.toHaveBeenCalled()
    expect(kv.data.get('oa.profiles.v1')).toBeUndefined()
    expect(secureKV.data.size).toBe(0)
    expect(screen.getByTestId('device-use-key')).toBeOnTheScreen()
    kit.poll.mockImplementation(async () => ({ kind: 'pending' }))
    await userEvent.press(screen.getByTestId('device-signin-again'))
    expect(await screen.findByTestId('device-code')).toBeOnTheScreen()
    expect(kit.start).toHaveBeenCalledTimes(2)
    expect(kit.revoke).toHaveBeenCalledTimes(1)
  })

  /** Through the device screen to an approval on the first poll: the feed step. */
  async function approve(kit: FakeKit) {
    const env = setup({}, {}, kit)
    await open()
    await submitServer('192.168.1.20')
    await userEvent.press(screen.getByTestId('http-ack'))
    const feed = await screen.findByTestId('feed-url')
    return { env, feed }
  }

  test("approved: the broker check with the token, then the feed step at discovery's address", async () => {
    const kit = answering({ kind: 'approved', tokens: tokens() })
    const { feed } = await approve(kit)
    expect(screen).toHavePathname('/feed')
    expect(kit.check.mock.calls).toEqual([[LAN, expect.objectContaining({ accessToken: ACCESS })]])
    expect(feed.props.value).toBe('ws://192.168.1.20:8765')
    expect(screen.queryByTestId('device-viewonly-note')).toBeNull()
    expect(screen.queryByTestId('feed-ws-hint')).toBeNull()
  })

  test('a logged-out broker says so on the device screen, and Continue goes on', async () => {
    const kit = answering({ kind: 'approved', tokens: tokens() })
    kit.check.mockImplementation(async () => ({
      kind: 'ok',
      brokerSession: 'logged_out',
      broker: null,
    }))
    await toDevice(kit)
    expect(await screen.findByTestId('device-broker')).toHaveTextContent(
      DEVICE_COPY.brokerLoggedOut,
    )
    await userEvent.press(screen.getByTestId('device-continue'))
    expect(await screen.findByTestId('feed-url')).toBeOnTheScreen()
  })

  test('a failed check says why and tries again on demand', async () => {
    const kit = answering({ kind: 'approved', tokens: tokens() })
    kit.check.mockImplementationOnce(async () => ({
      kind: 'error',
      error: new ApiError({ kind: 'Network', status: 0, endpoint: 'funds' }),
    }))
    await toDevice(kit)
    expect(await screen.findByTestId('device-error')).toHaveTextContent(/Can't reach the server/)
    await userEvent.press(screen.getByTestId('device-retry'))
    expect(await screen.findByTestId('feed-url')).toBeOnTheScreen()
    expect(kit.check).toHaveBeenCalledTimes(2)
    expect(kit.start).toHaveBeenCalledTimes(1)
  })

  test('leaving while the sign-in is checked revokes it, and the check that ends after goes nowhere', async () => {
    const kit = answering({ kind: 'approved', tokens: tokens() })
    let answer: (r: SignInCheck) => void = () => {}
    kit.check.mockImplementation(
      () =>
        new Promise<SignInCheck>((resolve) => {
          answer = resolve
        }),
    )
    await toDevice(kit)
    await waitFor(() => expect(kit.check).toHaveBeenCalledTimes(1))
    expect(screen.getByTestId('device-status')).toHaveTextContent(DEVICE_COPY.checking)
    expect(screen.queryByTestId('device-cancel')).toBeNull()
    // the header's back (Android's back pops the same way): the approval is ended on the server
    await act(() => router.back())
    await screen.findByTestId('server-url')
    expect(kit.revoke.mock.calls).toEqual([[LAN_ENDPOINTS, REFRESH]])
    // funds and ping answer only now: nothing of the revoked sign-in goes on
    await act(async () => answer({ kind: 'ok', brokerSession: 'active', broker: 'zerodha' }))
    await act(() => jest.advanceTimersByTimeAsync(1000))
    expect(screen).toHavePathname('/server')
    expect(screen.queryByTestId('feed-url')).toBeNull()
    expect(kit.revoke).toHaveBeenCalledTimes(1)
    expect(kit.save).not.toHaveBeenCalled()
  })

  test('without Trading: accepted, and the feed step says the phone is view only', async () => {
    await approve(answering({ kind: 'approved', tokens: tokens(['read:market', 'read:account']) }))
    expect(screen.getByTestId('device-viewonly-note')).toHaveTextContent(DEVICE_COPY.viewOnly)
  })

  test('a server whose feed listens only on its own computer: the hint, before the test', async () => {
    const kit = answering({ kind: 'approved', tokens: tokens() })
    kit.readDiscovery.mockImplementation(async () => ({
      kind: 'on',
      endpoints: {
        ...LAN_ENDPOINTS,
        websocket: { url: 'ws://192.168.1.20:8765', reachableFromNetwork: false },
      },
    }))
    kit.start.mockImplementation(async () => ({ kind: 'ok', authorization: authorization() }))
    await approve(kit)
    expect(screen.getByTestId('feed-ws-hint')).toHaveTextContent(DEVICE_COPY.wsLoopback)
    expect(kit.testFeed).not.toHaveBeenCalled()
  })

  test('the feed test sends the token; Save stores the profile, then the sign-in through the kit', async () => {
    const kit = answering({ kind: 'approved', tokens: tokens() })
    const order: string[] = []
    kit.save.mockImplementation(async (pid) => {
      order.push(`save ${pid} after ${env.kv.data.has('oa.profiles.v1') ? 'profile' : 'nothing'}`)
    })
    const env = setup({}, {}, kit)
    await open()
    await submitServer('192.168.1.20')
    await userEvent.press(screen.getByTestId('http-ack'))
    await screen.findByTestId('feed-url')
    await userEvent.press(screen.getByTestId('feed-test'))
    expect(await screen.findByTestId('feed-live')).toBeOnTheScreen()
    expect(kit.testFeed.mock.calls).toEqual([
      ['ws://192.168.1.20:8765', { kind: 'bearer', token: ACCESS }, { attempts: 3 }],
    ])
    expect(env.ws.sockets).toHaveLength(0)
    await userEvent.press(screen.getByTestId('onboarding-save'))
    await waitFor(() => expect(useSession.getState().status).toBe('ready'))
    const { activeId, profiles } = JSON.parse(env.kv.data.get('oa.profiles.v1') ?? '{}')
    expect(profiles[0]).toMatchObject({
      restOrigin: LAN,
      wsUrl: 'ws://192.168.1.20:8765',
      broker: 'zerodha',
    })
    expect(order).toEqual([`save ${activeId} after profile`])
    expect(kit.save.mock.calls[0]?.[1]).toEqual({
      tokens: expect.objectContaining({ accessToken: ACCESS, refreshToken: REFRESH }),
      endpoints: LAN_ENDPOINTS,
      deviceName: 'Pixel 8',
    })
    // no API key anywhere, and no token outside the kit
    expect(env.secureKV.data.size).toBe(0)
    expect(env.kv.data.get(`oa.${activeId}.hasKey`)).toBeUndefined()
    for (const v of env.kv.data.values()) {
      expect(v).not.toContain(ACCESS)
      expect(v).not.toContain(REFRESH)
    }
  })

  // Remote MCP is not affected (device sign-in design 11, owner decision 11): onboarding reads
  // only device sign-in's own discovery and routes, through the kit, at the endpoints discovery
  // gave; the app's own requests never reach an OAuth or MCP route.
  test('a whole device onboarding never touches a Remote MCP route', async () => {
    const kit = answering({ kind: 'approved', tokens: tokens() })
    const { env } = await approve(kit)
    await userEvent.press(screen.getByTestId('feed-test'))
    await userEvent.press(await screen.findByTestId('onboarding-save'))
    await waitFor(() => expect(useSession.getState().status).toBe('ready'))
    const paths = env.fetch.calls.map((c) => c.url.replace(/^https?:\/\/[^/]+/, ''))
    expect(paths).toEqual(['/auth/app-info', '/api/v1/swagger.json'])
    for (const p of paths) expect(p).not.toMatch(/^\/(oauth|mcp|\.well-known)/)
    // every device call went to the validated endpoints, whose paths are device sign-in's own
    const used = [
      ...kit.start.mock.calls.map((c) => c[0]),
      ...kit.poll.mock.calls.map((c) => c[0]),
      ...kit.save.mock.calls.map((c) => c[1].endpoints),
    ]
    expect(used.length).toBeGreaterThan(2)
    for (const e of used) {
      expect(e).toBe(LAN_ENDPOINTS)
      expect(
        [e.authorization, e.token, e.revocation, e.verification].map((u) => new URL(u).pathname),
      ).toEqual(Object.values(DEVICE_PATHS))
    }
    expect(kit.check.mock.calls.map((c) => c[0])).toEqual([LAN])
  })

  test('a live feed on another host asks first: the sign-in will be sent there', async () => {
    const kit = answering({ kind: 'approved', tokens: tokens() })
    await approve(kit)
    await fireEvent.changeText(screen.getByTestId('feed-url'), 'ws://192.168.1.30:8765')
    await userEvent.press(screen.getByTestId('feed-test'))
    expect(
      screen.getByText(
        'The live feed is on 192.168.1.30, not 192.168.1.20. Your sign-in will be sent there. Continue?',
      ),
    ).toBeOnTheScreen()
    expect(kit.testFeed).not.toHaveBeenCalled()
  })

  test('going back to another server revokes the unsaved sign-in', async () => {
    const kit = answering({ kind: 'approved', tokens: tokens() })
    await approve(kit)
    // the feed step replaced the device screen: back is the server step
    await act(() => router.back())
    await screen.findByTestId('server-url')
    expect(kit.revoke).not.toHaveBeenCalled()
    kit.readDiscovery.mockImplementation(async () => ({ kind: 'absent' }))
    await submitServer(ORIGIN)
    await screen.findByTestId('key-input')
    expect(kit.revoke.mock.calls).toEqual([[LAN_ENDPOINTS, REFRESH]])
  })
})

describe("the key screen's device notes (table 4.2)", () => {
  const discovering = (a: Awaited<ReturnType<DeviceKit['readDiscovery']>>) =>
    fakeKit({ readDiscovery: jest.fn(async () => a) })

  test.each([
    [
      'turned off',
      { kind: 'off', reason: 'turned_off' },
      "Device sign-in is turned off on this server. Use your API key, or turn it on in OpenAlgo's .env (DEVICE_AUTH_ENABLED) and restart.",
    ],
    [
      'not ready',
      { kind: 'off', reason: 'server_not_ready' },
      'Device sign-in is not ready on this server (its API_KEY_PEPPER is too short). Use your API key.',
    ],
    [
      'newer',
      { kind: 'unusable', reason: 'version' },
      "This server's device sign-in is newer than this app. Update the app, or use your API key.",
    ],
    [
      'links elsewhere',
      { kind: 'unusable', reason: 'address_mismatch' },
      "This server's sign-in links do not match the address you entered (algo.example.com). Use the address you open OpenAlgo with, or your API key.",
    ],
    [
      'no scopes',
      { kind: 'unusable', reason: 'scopes' },
      'This server does not offer Market data and Account to devices. Use your API key.',
    ],
  ] as const)('%s', async (_, availability, note) => {
    setup({}, {}, discovering(availability))
    await toKey()
    expect(screen.getByTestId('key-device-note')).toHaveTextContent(note)
    expect(screen.queryByTestId('key-device-retry')).toBeNull()
  })

  test('an older server (no discovery) names the OpenAlgo that signs in with a code', async () => {
    setup({}, {}, discovering({ kind: 'absent' }))
    await toKey()
    expect(screen.getByTestId('key-device-note')).toHaveTextContent(
      'Update OpenAlgo to 2.0.3.7 or later to sign in with a code instead of the API key.',
    )
    expect(screen.queryByTestId('key-device-retry')).toBeNull()
  })

  test('no answer offers "Try again", which reads discovery again and goes on when it is on', async () => {
    const kit = discovering({
      kind: 'unknown',
      error: new ApiError({ kind: 'Network', status: 0, endpoint: 'discovery' }),
    })
    setup({}, {}, kit)
    await toKey()
    const retry = screen.getByTestId('key-device-retry')
    expect(retry).toHaveTextContent("Couldn't check for device sign-in. Try again")
    expect(StyleSheet.flatten(retry.props.style)).toMatchObject({ minHeight: 44 })
    kit.readDiscovery.mockImplementation(async () => ({ kind: 'on', endpoints: LAN_ENDPOINTS }))
    await userEvent.press(retry)
    expect(await screen.findByTestId('device-code')).toBeOnTheScreen()
    expect(kit.readDiscovery.mock.calls).toEqual([[ORIGIN], [ORIGIN]])
  })

  test('a ban while reading discovery shows the ban copy, not "Try again"', async () => {
    setup(
      {},
      {},
      discovering({
        kind: 'unknown',
        error: new ApiError({ kind: 'IpBanned', status: 403, endpoint: 'discovery' }),
      }),
    )
    await toKey()
    expect(screen.getByTestId('key-device-note')).toHaveTextContent(/banned your IP address/)
    expect(screen.queryByTestId('key-device-retry')).toBeNull()
  })
})

describe('signed out (design 10.1)', () => {
  const NOTICE = { reason: 'revoked', deviceName: 'Pixel 8', at: T0 } as const
  const noticed = () =>
    fakeKit({
      takeSignedOutNotice: jest.fn(async () => NOTICE),
      readDiscovery: jest.fn(async () => ({ kind: 'on', endpoints: LAN_ENDPOINTS }) as const),
    })

  test('the notice is shown first, before the disclosure and the server step', async () => {
    usePrefs.setState({ disclosureAck: false })
    const kit = noticed()
    setup({}, savedSeed, kit)
    await renderRouter(ROUTES, { initialUrl: '/' })
    expect(await screen.findByTestId('signedout-screen')).toBeOnTheScreen()
    expect(screen).toHavePathname('/signed-out')
    expect(screen.getByText(SIGNED_OUT_COPY.title)).toBeOnTheScreen()
    expect(screen.getByTestId('signedout-reason')).toHaveTextContent(signedOutReason('Pixel 8'))
    expect(screen.getByText(SIGNED_OUT_COPY.kept)).toBeOnTheScreen()
    expect(screen.getByTestId('signedout-signin')).toHaveTextContent('Sign in again')
    expect(screen.getByTestId('signedout-use-key')).toHaveTextContent('Use an API key instead')
    expect(screen.queryByTestId('disclosure')).toBeNull()
    expect(kit.clearSignedOutNotice).not.toHaveBeenCalled()
  })

  test('"Sign in again" clears the notice, runs the saved address\'s server step, then the device screen', async () => {
    const kit = noticed()
    const { fetch } = setup({}, savedSeed, kit)
    await renderRouter(ROUTES, { initialUrl: '/' })
    await userEvent.press(await screen.findByTestId('signedout-signin'))
    expect(await screen.findByTestId('device-code')).toBeOnTheScreen()
    expect(kit.clearSignedOutNotice).toHaveBeenCalledTimes(1)
    expect(fetch.calls[0]?.url).toBe(`${LAN}/auth/app-info`)
    expect(kit.readDiscovery.mock.calls).toEqual([[LAN]])
  })

  test('"Use an API key instead" clears the notice and goes to the key, with no discovery', async () => {
    const kit = noticed()
    setup({}, savedSeed, kit)
    await renderRouter(ROUTES, { initialUrl: '/' })
    await userEvent.press(await screen.findByTestId('signedout-use-key'))
    expect(await screen.findByTestId('key-input')).toBeOnTheScreen()
    expect(screen.getByText(`The API key from ${LAN}.`)).toBeOnTheScreen()
    expect(kit.clearSignedOutNotice).toHaveBeenCalledTimes(1)
    expect(kit.readDiscovery).not.toHaveBeenCalled()
  })

  test('without a notice the app opens at the server step as before', async () => {
    const kit = fakeKit()
    setup({}, savedSeed, kit)
    await renderRouter(ROUTES, { initialUrl: '/' })
    expect(await screen.findByTestId('server-url')).toBeOnTheScreen()
    expect(kit.takeSignedOutNotice).toHaveBeenCalledTimes(1)
  })
})

describe('setup help', () => {
  test('shows the matrix, the .env lines, docker-run, the cloudflared rule and the tunnel note', async () => {
    setup()
    await renderRouter({ _layout: () => <Stack />, help: AppHelpRoute }, { initialUrl: '/help' })
    for (const row of HELP.matrix) expect(screen.getByText(row.setup)).toBeOnTheScreen()
    for (const line of ENV_LINES) expect(screen.getByText(line)).toBeOnTheScreen()
    expect(screen.getByText(HELP.dockerRun)).toBeOnTheScreen()
    expect(screen.getByText(HELP.cloudflaredRule)).toBeOnTheScreen()
    expect(screen.getByText(HELP.tunnels)).toBeOnTheScreen()
  })

  test('a Device sign-in item: a newer OpenAlgo, the approval page, Connected devices', async () => {
    setup()
    await renderRouter({ _layout: () => <Stack />, help: HelpRoute }, { initialUrl: '/help' })
    const item = screen.getByTestId('help-device')
    expect(within(item).getByText(HELP.device.title)).toBeOnTheScreen()
    for (const line of HELP.device.lines) expect(within(item).getByText(line)).toBeOnTheScreen()
  })

  for (const [name, Route] of [
    ['the app', AppHelpRoute],
    ['onboarding', HelpRoute],
  ] as const) {
    test(`${name}'s Help always shows the disclosure's three lines under About`, async () => {
      setup()
      // acked or not, the lines stay in Help
      usePrefs.setState({ disclosureAck: true })
      await renderRouter({ _layout: () => <Stack />, help: Route }, { initialUrl: '/help' })
      const about = screen.getByTestId('help-disclosure')
      expect(within(about).getByText('About')).toBeOnTheScreen()
      for (const line of DISCLOSURE_LINES) expect(within(about).getByText(line)).toBeOnTheScreen()
    })
  }
})
