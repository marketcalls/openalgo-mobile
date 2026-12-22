import {
  fireEvent,
  isHiddenFromAccessibility,
  userEvent,
  within,
} from '@testing-library/react-native'
import { router, Stack } from 'expo-router'
import { act, renderRouter, screen, waitFor } from 'expo-router/testing-library'
import { Dimensions, Linking, StyleSheet } from 'react-native'
import AppHelpRoute from '~/app/(app)/help'
import OnboardingLayout from '~/app/(onboarding)/_layout'
import DesktopNotYetRoute from '~/app/(onboarding)/desktop-not-yet'
import DeviceRoute from '~/app/(onboarding)/device'
import DeviceOffRoute from '~/app/(onboarding)/device-off'
import FeedRoute from '~/app/(onboarding)/feed'
import HelpRoute from '~/app/(onboarding)/help'
import OnboardingIndex from '~/app/(onboarding)/index'
import ServerRoute from '~/app/(onboarding)/server'
import SignedOutRoute from '~/app/(onboarding)/signed-out'
import UpdateRoute from '~/app/(onboarding)/update'
import {
  DEVICE_PATHS,
  type DeviceAuthorization,
  type DeviceAvailability,
  type DeviceEndpoints,
  type DeviceKit,
  DeviceKitContext,
  type SignInCheck,
  type TokenSet,
} from '~/core/auth/contract'
import { asyncStorageKV } from '~/core/config/bindings'
import { MIN_SERVER_VERSION } from '~/core/config/constants'
import { usePrefs } from '~/core/config/prefs'
import type { ServerProfile } from '~/core/config/profile'
import { ApiError } from '~/core/http/errors'
import type { AppDeps } from '~/core/services/services'
import { useSession } from '~/core/services/services'
import { type Route, scriptedFetch } from '../../../../test/helpers/fakeFetch'
import { fakeSockets } from '../../../../test/helpers/fakeSocket'
import { memoryKV } from '../../../../test/helpers/memoryKV'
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
  deviceOffText,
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

const ORIGIN = 'https://algo.example.com'
const LAN = 'http://192.168.1.20:5000'
const T0 = Date.UTC(2026, 10, 24, 4, 0)
const UUID = '0123abcd-4567-4890-a123-456789abcdef'

/** Discovery's endpoints for `origin`, as the app keeps them once validated; one object each. */
const endpointsCache = new Map<string, DeviceEndpoints>()
function endpointsAt(origin: string): DeviceEndpoints {
  const known = endpointsCache.get(origin)
  if (known) return known
  const ws = origin.startsWith('https:')
    ? `${origin.replace(/^https:/, 'wss:')}/ws`
    : `ws://${new URL(origin).hostname}:8765`
  const e: DeviceEndpoints = {
    origin,
    authorization: `${origin}/oauth/device/code`,
    token: `${origin}/oauth/device/token`,
    revocation: `${origin}/oauth/device/revoke`,
    verification: `${origin}/device`,
    scopes: ['read:market', 'read:account', 'write:orders'],
    websocket: { url: ws, reachableFromNetwork: true },
  }
  endpointsCache.set(origin, e)
  return e
}
const LAN_ENDPOINTS = endpointsAt(LAN)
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

/** The device kit with every method a jest.fn: discovery says on at whatever origin it is asked. */
function fakeKit(o: Partial<DeviceKit> = {}) {
  const kit = {
    readDiscovery: jest.fn<ReturnType<DeviceKit['readDiscovery']>, [string]>(async (origin) => ({
      kind: 'on',
      endpoints: endpointsAt(origin),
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

/** A kit whose discovery answers `a` at every origin. */
const discovering = (a: DeviceAvailability) => fakeKit({ readDiscovery: jest.fn(async () => a) })

const OK_ROUTES: Record<string, Route> = {
  'GET /auth/app-info': { status: 200, body: { status: 'success', version: '2.0.3.7' } },
  'GET /api/v1/swagger.json': { status: 200, body: { paths: { '/multioptiongreeks/': {} } } },
}
const HTML: Route = { status: 404, contentType: 'text/html', body: '<html></html>' }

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
  'device-off': DeviceOffRoute,
  'desktop-not-yet': DesktopNotYetRoute,
  'signed-out': SignedOutRoute,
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

/** No request onboarding sent before a sign-in carries a credential (device-only design 8.1). */
function expectNoCredential(fetch: ReturnType<typeof scriptedFetch>) {
  for (const c of fetch.calls) {
    expect([c.url, c.headers.authorization]).toEqual([c.url, undefined])
    expect(c.url).not.toMatch(/api_?key/i)
    expect(JSON.stringify(c.body ?? {})).not.toMatch(/api_?key/i)
  }
}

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

/** A saved profile, as sign-out keeps it. */
const SAVED: ServerProfile = {
  id: 'pexisting0001',
  restOrigin: LAN,
  wsUrl: 'ws://192.168.1.20:8765',
  feedMode: 'live',
  httpWarningAcked: true,
  serverVersion: '2.0.3.7',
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

  test('exactly while not acked: a saved profile does not skip it (device-only design 6)', async () => {
    setup({}, savedSeed)
    await renderRouter(ROUTES, { initialUrl: '/' })
    expect(await screen.findByTestId('disclosure')).toBeOnTheScreen()
    expect(screen.queryByTestId('server-url')).toBeNull()
    await userEvent.press(screen.getByTestId('disclosure-ack'))
    // then the saved address is prefilled, as after a sign-out
    expect((await screen.findByTestId('server-url')).props.value).toBe(LAN)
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

  test('LAN http needs the ack before anything is sent, then discovery leads to the device screen', async () => {
    const { fetch, kit } = setup()
    await open()
    await submitServer('192.168.1.20')
    expect(screen.getByText(COPY.httpWarning)).toBeOnTheScreen()
    expect(fetch.calls).toHaveLength(0)
    await userEvent.press(screen.getByTestId('http-ack'))
    expect(await screen.findByTestId('device-screen')).toBeOnTheScreen()
    expect(screen).toHavePathname('/device')
    expect(fetch.calls[0]?.url).toBe(`${LAN}/auth/app-info`)
    expect(kit.readDiscovery.mock.calls).toEqual([[LAN]])
    expectNoCredential(fetch)
  })

  test('https needs no ack', async () => {
    setup()
    await open()
    await submitServer(ORIGIN)
    expect(await screen.findByTestId('device-screen')).toBeOnTheScreen()
    expect(screen.queryByText(COPY.httpWarning)).toBeNull()
  })

  test('the ack is one-time: a saved profile that acked is prefilled and not asked again', async () => {
    setup({}, savedSeed)
    await open()
    expect(screen.getByTestId('server-url').props.value).toBe(LAN)
    await userEvent.press(screen.getByTestId('server-continue'))
    expect(await screen.findByTestId('device-screen')).toBeOnTheScreen()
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
      'POST /api/v1/sectorrotation': { status: 200, contentType: 'text/html', body: '<p>' },
      'POST /api/v1/ping': { status: 200, contentType: 'text/html', body: '<p>' },
    })
    await open()
    await submitServer(ORIGIN)
    expect(await screen.findByText(COPY.notOpenAlgo)).toBeOnTheScreen()
  })

  test('below the floor with no discovery: /update says "Update OpenAlgo to {floor} or later", the version, then the steps', async () => {
    const { kit } = setup(
      { 'GET /auth/app-info': { status: 200, body: { version: '2.0.2.9' } } },
      {},
      discovering({ kind: 'absent' }),
    )
    await open()
    await submitServer(ORIGIN)
    expect(await screen.findByTestId('update-floor')).toHaveTextContent(
      `Update OpenAlgo to ${MIN_SERVER_VERSION} or later`,
    )
    expect(screen.getByTestId('update-version')).toHaveTextContent(
      'This server runs OpenAlgo 2.0.2.9.',
    )
    expect(screen.getByText(COPY.tooOldNative)).toBeOnTheScreen()
    expect(screen.getByText(COPY.tooOldDocker)).toBeOnTheScreen()
    expect(screen).toHavePathname('/update')
    // the gate is discovery (owner 2026-11-29): read once, and it said there is none
    expect(kit.readDiscovery).toHaveBeenCalledTimes(1)
    await userEvent.press(screen.getByTestId('update-back'))
    expect(await screen.findByTestId('server-url')).toBeOnTheScreen()
  })

  describe('owner 2026-11-29: discovery is the gate, not the version', () => {
    const V2036 = { 'GET /auth/app-info': { status: 200, body: { version: '2.0.3.6' } } }

    test('2.0.3.6 with device sign-in on goes on to the device code', async () => {
      const { kit } = setup(V2036)
      await open()
      await submitServer(ORIGIN)
      expect(await screen.findByTestId('device-code')).toBeOnTheScreen()
      expect(screen).toHavePathname('/device')
      expect(kit.start).toHaveBeenCalledTimes(1)
    })

    test('2.0.3.6 with device sign-in switched off goes to /device-off', async () => {
      setup(V2036, {}, discovering({ kind: 'off', reason: 'turned_off' }))
      await open()
      await submitServer(ORIGIN)
      expect(await screen.findByTestId('device-off-screen')).toBeOnTheScreen()
      expect(screen).toHavePathname('/device-off')
      expect(screen.queryByTestId('update-floor')).toBeNull()
    })

    test('2.0.3.5 without discovery goes to /update, naming its version', async () => {
      setup(
        { 'GET /auth/app-info': { status: 200, body: { version: '2.0.3.5' } } },
        {},
        discovering({ kind: 'absent' }),
      )
      await open()
      await submitServer(ORIGIN)
      expect(await screen.findByTestId('update-floor')).toHaveTextContent(
        `Update OpenAlgo to ${MIN_SERVER_VERSION} or later`,
      )
      expect(screen.getByTestId('update-version')).toHaveTextContent(
        'This server runs OpenAlgo 2.0.3.5.',
      )
      expect(screen).toHavePathname('/update')
    })
  })

  test.each<[string, Record<string, Route>, DeviceAvailability | null]>([
    [
      'no app-info and no 2.0.3.0 marker',
      {
        'GET /auth/app-info': HTML,
        'GET /api/v1/swagger.json': { status: 200, body: { paths: { '/funds/': {} } } },
      },
      { kind: 'absent' },
    ],
    [
      'no app-info and no discovery (design 3, call 2)',
      {
        'GET /auth/app-info': HTML,
        'GET /api/v1/swagger.json': { status: 200, body: { paths: { '/sectorrotation/': {} } } },
      },
      { kind: 'absent' },
    ],
  ])('%s: /update, which says the server names no version', async (_, routes, discovery) => {
    setup(routes, {}, discovery ? discovering(discovery) : fakeKit())
    await open()
    await submitServer(ORIGIN)
    expect(await screen.findByTestId('update-version')).toHaveTextContent(
      'This server does not say which OpenAlgo it runs.',
    )
    expect(screen).toHavePathname('/update')
  })

  test('discovery with no answer stays here and says so; Continue tries again', async () => {
    const kit = discovering({
      kind: 'unknown',
      error: new ApiError({ kind: 'Server', status: 503, endpoint: 'discovery' }),
    })
    setup({}, {}, kit)
    await open()
    await submitServer(ORIGIN)
    expect(await screen.findByText(COPY.deviceUnknown)).toBeOnTheScreen()
    expect(screen).toHavePathname('/server')
    kit.readDiscovery.mockImplementation(async () => ({
      kind: 'on',
      endpoints: endpointsAt(ORIGIN),
    }))
    await userEvent.press(screen.getByTestId('server-continue'))
    expect(await screen.findByTestId('device-screen')).toBeOnTheScreen()
    expect(kit.readDiscovery).toHaveBeenCalledTimes(2)
  })

  test('a ban at discovery: the ban copy, and nothing goes on', async () => {
    const kit = discovering({
      kind: 'unknown',
      error: new ApiError({ kind: 'IpBanned', status: 403, endpoint: 'discovery' }),
    })
    setup({}, {}, kit)
    await open()
    await submitServer(ORIGIN)
    expect(await screen.findByText(/banned your IP address/)).toBeOnTheScreen()
    expect(screen.queryByText(COPY.deviceUnknown)).toBeNull()
    expect(screen).toHavePathname('/server')
  })
})

/** Every variant of 4.1 and the discovery answer that leads to it, at ORIGIN on 2.0.3.7. */
const VARIANTS: [string, DeviceAvailability, DeviceOffVariant, boolean][] = [
  ['turned_off', { kind: 'off', reason: 'turned_off' }, { kind: 'turned_off' }, true],
  ['not_ready', { kind: 'off', reason: 'server_not_ready' }, { kind: 'not_ready' }, false],
  ['off_other', { kind: 'off', reason: 'other' }, { kind: 'off_other' }, true],
  [
    'missing',
    { kind: 'absent' },
    { kind: 'missing', version: '2.0.3.7', host: 'algo.example.com' },
    false,
  ],
  ['version', { kind: 'unusable', reason: 'version' }, { kind: 'version' }, false],
  [
    'address_mismatch',
    { kind: 'unusable', reason: 'address_mismatch' },
    { kind: 'address_mismatch', host: 'algo.example.com' },
    false,
  ],
  ['scopes', { kind: 'unusable', reason: 'scopes' }, { kind: 'scopes' }, false],
]

describe('/device-off (device-only design 4.1)', () => {
  async function toDeviceOff(kit: FakeKit, routes: Record<string, Route> = {}) {
    const env = setup(routes, {}, kit)
    await open()
    await submitServer(ORIGIN)
    await screen.findByTestId('device-off-screen')
    return env
  }

  test.each(VARIANTS)(
    '%s: its heading and fix, the admin page button only where listed, the three actions, no API key and no .env',
    async (_, availability, variant, admin) => {
      const { fetch } = await toDeviceOff(discovering(availability))
      expect(screen).toHavePathname('/device-off')
      const text = deviceOffText(variant, 'web')
      expect(screen.getByTestId('device-off-reason')).toHaveTextContent(text.reason)
      expect(screen.getByTestId('device-off-fix')).toHaveTextContent(text.fix)
      if (admin) {
        expect(screen.getByTestId('device-off-admin')).toHaveTextContent(DEVICE_OFF_COPY.admin)
      } else {
        expect(screen.queryByTestId('device-off-admin')).toBeNull()
      }
      // the switch is on OpenAlgo web's Admin page: no .env line, no .env key (owner 2026-11-29)
      expect(screen.queryByTestId('device-off-env')).toBeNull()
      expect(screen.getByTestId('device-off-screen')).not.toHaveTextContent(/\.env|DEVICE_AUTH_/)
      expect(screen.getByTestId('device-off-check')).toHaveTextContent(DEVICE_OFF_COPY.check)
      expect(screen.getByTestId('device-off-back')).toHaveTextContent(DEVICE_OFF_COPY.back)
      expect(screen.getByTestId('device-off-help')).toHaveTextContent(DEVICE_OFF_COPY.help)
      // never a way to an API key (brief 1)
      expect(screen.getByTestId('device-off-screen')).not.toHaveTextContent(/api key/i)
      expect(screen.queryByTestId('key-input')).toBeNull()
      expect(screen.queryByTestId('device-use-key')).toBeNull()
      expectNoCredential(fetch)
    },
  )

  test('turned off, word for word', async () => {
    await toDeviceOff(discovering({ kind: 'off', reason: 'turned_off' }))
    expect(screen.getByTestId('device-off-reason')).toHaveTextContent(
      'Device sign-in is turned off on this server',
    )
    expect(screen.getByTestId('device-off-fix')).toHaveTextContent(
      'OpenAlgo Mobile signs in only with a code you approve on the OpenAlgo web. Device sign-in starts off: an admin turns it on in OpenAlgo web under Admin → Device sign-in. Then tap Check again. OpenAlgo needs no restart.',
    )
    expect(screen.getByTestId('device-off-admin')).toHaveTextContent('Open Device sign-in admin')
  })

  test('the first run on a server that starts with it off: the admin page opens in the browser at the address being onboarded, and Check again with it on goes straight to the device code', async () => {
    const kit = discovering({ kind: 'off', reason: 'turned_off' })
    setup({}, {}, kit)
    await open()
    await submitServer('192.168.1.20')
    await userEvent.press(screen.getByTestId('http-ack'))
    await screen.findByTestId('device-off-screen')
    jest.mocked(Linking.openURL).mockClear()
    await userEvent.press(screen.getByTestId('device-off-admin'))
    expect(Linking.openURL).toHaveBeenCalledWith('http://192.168.1.20:5000/admin/device-sign-in')
    expect(screen).toHavePathname('/device-off')
    // the admin turned it on; nothing on the server restarted
    kit.readDiscovery.mockImplementation(async (origin: string) => ({
      kind: 'on',
      endpoints: endpointsAt(origin),
    }))
    await userEvent.press(screen.getByTestId('device-off-check'))
    expect(await screen.findByTestId('device-code')).toHaveTextContent(USER_CODE)
    expect(screen).toHavePathname('/device')
    expect(kit.start).toHaveBeenCalledTimes(1)
  })

  test('missing names the version and the address, port included', async () => {
    setup({}, {}, discovering({ kind: 'absent' }))
    await open()
    await submitServer('192.168.1.20')
    await userEvent.press(screen.getByTestId('http-ack'))
    expect(await screen.findByTestId('device-off-fix')).toHaveTextContent(
      'It runs OpenAlgo 2.0.3.7, but 192.168.1.20:5000/.well-known/openalgo-device did not answer. If nginx, Cloudflare or another proxy sits in front of OpenAlgo, let that path through to it.',
    )
  })

  test('"Check again" runs the server step at the same address and goes on to the device screen once on', async () => {
    const kit = discovering({ kind: 'off', reason: 'turned_off' })
    const { fetch } = await toDeviceOff(kit)
    kit.readDiscovery.mockImplementation(async () => ({
      kind: 'on',
      endpoints: endpointsAt(ORIGIN),
    }))
    await userEvent.press(screen.getByTestId('device-off-check'))
    expect(await screen.findByTestId('device-code')).toBeOnTheScreen()
    expect(screen).toHavePathname('/device')
    expect(kit.readDiscovery.mock.calls).toEqual([[ORIGIN], [ORIGIN]])
    expect(fetch.calls.filter((c) => c.url === `${ORIGIN}/auth/app-info`)).toHaveLength(2)
    // the device screen took the turned-off screen's place: back is the server step
    await act(() => router.back())
    expect(await screen.findByTestId('server-url')).toBeOnTheScreen()
    expect(screen.getByTestId('server-url').props.value).toBe(ORIGIN)
  })

  test('"Check again" while it is still not on stays here, with what the server says now', async () => {
    const kit = discovering({ kind: 'off', reason: 'turned_off' })
    await toDeviceOff(kit)
    kit.readDiscovery.mockImplementation(async () => ({ kind: 'off', reason: 'server_not_ready' }))
    await userEvent.press(screen.getByTestId('device-off-check'))
    await waitFor(() =>
      expect(screen.getByTestId('device-off-reason')).toHaveTextContent(
        'Device sign-in is not ready on this server',
      ),
    )
    expect(screen).toHavePathname('/device-off')
    // not ready is the pepper, which the admin page does not fix: no button to it
    expect(screen.queryByTestId('device-off-admin')).toBeNull()
    // one turned-off screen on the stack, not two
    await act(() => router.back())
    expect(await screen.findByTestId('server-url')).toBeOnTheScreen()
  })

  test('"Check again" with no answer says so and stays', async () => {
    const kit = discovering({ kind: 'off', reason: 'turned_off' })
    await toDeviceOff(kit)
    kit.readDiscovery.mockImplementation(async () => ({
      kind: 'unknown',
      error: new ApiError({ kind: 'Network', status: 0, endpoint: 'discovery' }),
    }))
    await userEvent.press(screen.getByTestId('device-off-check'))
    expect(await screen.findByText(COPY.deviceUnknown)).toBeOnTheScreen()
    expect(screen.getByTestId('device-off-reason')).toHaveTextContent(
      'Device sign-in is turned off on this server',
    )
  })

  test('back during "Check again": the answer that comes after changes nothing and goes nowhere', async () => {
    const kit = discovering({ kind: 'off', reason: 'turned_off' })
    await toDeviceOff(kit)
    let late: () => void = () => {}
    kit.readDiscovery.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          late = () => resolve({ kind: 'on', endpoints: endpointsAt(ORIGIN) })
        }),
    )
    await userEvent.press(screen.getByTestId('device-off-check'))
    await waitFor(() => expect(kit.readDiscovery).toHaveBeenCalledTimes(2))
    // the header's back (Android's back pops the same way)
    await act(() => router.back())
    await screen.findByTestId('server-url')
    await act(async () => late())
    await act(() => jest.advanceTimersByTimeAsync(1000))
    expect(screen).toHavePathname('/server')
    expect(screen.queryByTestId('device-screen')).toBeNull()
    expect(kit.start).not.toHaveBeenCalled()
  })

  test('"Change address" goes back to the server step, its address kept', async () => {
    await toDeviceOff(discovering({ kind: 'off', reason: 'turned_off' }))
    await userEvent.press(screen.getByTestId('device-off-back'))
    expect(await screen.findByTestId('server-url')).toBeOnTheScreen()
    expect(screen).toHavePathname('/server')
    expect(screen.getByTestId('server-url').props.value).toBe(ORIGIN)
  })

  test('"Setup help" opens Setup help, whose Device sign-in item names where the switch is', async () => {
    await toDeviceOff(discovering({ kind: 'off', reason: 'turned_off' }))
    expect(screen.getByTestId('device-off-help').props.accessibilityRole).toBe('link')
    await userEvent.press(screen.getByTestId('device-off-help'))
    expect(await screen.findByTestId('help-device')).toHaveTextContent(/Admin → Device sign-in/)
    expect(screen).toHavePathname('/help')
  })

  // ux-bar G2, G4, G9, G13 at 360 dp and font scale 1.3. RNTL lays nothing out, so the screen is
  // measured as the device screen's test does (wrapping text, the targets' sizes) and its height
  // above the primary is estimated from the copy at the widest glyphs Roboto and SF draw on
  // average (0.6 em); the phone pass and the web preview measure it for real.
  describe('at 360 dp and font scale 1.3', () => {
    const WIDTH = 360
    const HEIGHT = 740
    const SCALE = 1.3
    /** The status bar and the stack header above the screen's scroll view. */
    const CHROME = 24 + 56
    beforeEach(() => {
      jest
        .spyOn(Dimensions, 'get')
        .mockImplementation(() => ({ width: WIDTH, height: HEIGHT, scale: 3, fontScale: SCALE }))
    })

    /** Lines a text needs at `size` sp in the 16 dp-padded column, and their height. */
    const block = (text: string, size: number, inset = 0) => {
      const perLine = Math.floor((WIDTH - 32 - inset * 2) / (0.6 * size * SCALE))
      const lines = text
        .split('\n')
        .reduce((n, part) => n + Math.max(1, Math.ceil(part.length / perLine)), 0)
      return lines * size * SCALE * 1.35 + inset * 2
    }

    test.each(VARIANTS)(
      '%s: every line wraps, and "Check again" is in view with no scroll',
      async (_, availability) => {
        await toDeviceOff(discovering(availability))
        const page = screen.getByTestId('device-off-screen')
        expect(StyleSheet.flatten(page.props.contentContainerStyle)).toMatchObject({ padding: 16 })
        // nothing is cut to a line count or held below the OS font
        for (const id of ['device-off-reason', 'device-off-fix']) {
          const t = screen.queryByTestId(id)
          if (!t) continue
          expect([id, t.props.numberOfLines, t.props.maxFontSizeMultiplier]).toEqual([
            id,
            undefined,
            undefined,
          ])
        }
        const check = screen.getByTestId('device-off-check')
        expect(StyleSheet.flatten(check.props.style).minHeight).toBeGreaterThanOrEqual(48)
        expect(StyleSheet.flatten(screen.getByTestId('device-off-help').props.style)).toMatchObject(
          {
            minHeight: 44,
          },
        )
        const reason = screen.getByTestId('device-off-reason').props.children as string
        const fix = screen.getByTestId('device-off-fix').props.children as string
        const admin = screen.queryByTestId('device-off-admin')
        if (admin) {
          // a 48 dp button whose label wraps rather than clips (it has no line count)
          expect(StyleSheet.flatten(admin.props.style).minHeight).toBeGreaterThanOrEqual(48)
          expect(within(admin).getByText(DEVICE_OFF_COPY.admin).props.numberOfLines).toBeUndefined()
        }
        // the admin button sits above "Check again" (48 dp and the 12 dp gap)
        const above = 16 + block(reason, 18) + 16 + block(fix, 15) + 16 + (admin ? 48 + 12 : 0)
        expect(CHROME + above + 48).toBeLessThanOrEqual(HEIGHT)
      },
    )
  })
})

// Owner 2026-11-30: OpenAlgo Desktop answers app-info as OpenAlgo web does, numbered 1.0.x, and
// has no device sign-in discovery yet. It gets its own screen, never "Update OpenAlgo to 2.0.3.7".
describe('/desktop-not-yet (OpenAlgo Desktop without device sign-in)', () => {
  const DESKTOP = { 'GET /auth/app-info': { status: 200, body: { version: '1.0.11' } } }
  /** Onboards `typed` (a LAN address: the http ack first) to the not-yet screen. */
  async function toNotYet(typed = '192.168.1.20', kit = discovering({ kind: 'absent' })) {
    const env = setup(DESKTOP, {}, kit)
    await open()
    await submitServer(typed)
    await userEvent.press(screen.getByTestId('http-ack'))
    await screen.findByTestId('desktop-not-yet')
    return env
  }

  test("says plainly it has no device sign-in yet, that it is coming, and the browser's way meanwhile; never web's floor, its update steps or a key", async () => {
    const { fetch, kit } = await toNotYet()
    expect(screen).toHavePathname('/desktop-not-yet')
    expect(screen.getByTestId('desktop-not-yet-reason')).toHaveTextContent(
      'OpenAlgo Desktop does not offer device sign-in yet',
    )
    expect(screen.getByTestId('desktop-not-yet-fix')).toHaveTextContent(
      'This server runs OpenAlgo Desktop 1.0.11. OpenAlgo Mobile signs in only with device sign-in, which is coming in an OpenAlgo Desktop update.',
    )
    expect(screen.getByTestId('desktop-not-yet-browser')).toHaveTextContent(
      "Until then, open http://192.168.1.20:5000 in this phone's browser for the full OpenAlgo screens.",
    )
    expect(screen.getByTestId('desktop-not-yet-open')).toHaveTextContent(DESKTOP_COPY.open)
    expect(screen.getByTestId('desktop-not-yet-check')).toHaveTextContent(DESKTOP_COPY.check)
    expect(screen.getByTestId('desktop-not-yet-back')).toHaveTextContent(DESKTOP_COPY.back)
    expect(screen.getByTestId('desktop-not-yet-help')).toHaveTextContent(DESKTOP_COPY.help)
    const page = screen.getByTestId('desktop-not-yet')
    expect(page).not.toHaveTextContent(new RegExp(MIN_SERVER_VERSION.replace(/\./g, '\\.')))
    expect(page).not.toHaveTextContent(/install\/update\.sh|docker pull|Update OpenAlgo/)
    expect(page).not.toHaveTextContent(/api key|\.env/i)
    expect(screen.queryByTestId('update-floor')).toBeNull()
    expect(screen.queryByTestId('key-input')).toBeNull()
    expect(kit.readDiscovery).toHaveBeenCalledTimes(1)
    expect(kit.start).not.toHaveBeenCalled()
    expectNoCredential(fetch)
  })

  test('"Open in browser" opens the address as typed, its own port, in the browser', async () => {
    await toNotYet('192.168.1.20:5050')
    expect(screen.getByTestId('desktop-not-yet-browser')).toHaveTextContent(
      desktopBrowserLine('http://192.168.1.20:5050'),
    )
    jest.mocked(Linking.openURL).mockClear()
    await userEvent.press(screen.getByTestId('desktop-not-yet-open'))
    expect(Linking.openURL).toHaveBeenCalledWith('http://192.168.1.20:5050/')
    expect(screen).toHavePathname('/desktop-not-yet')
  })

  test('"Check again" probes again, and once Desktop offers device sign-in goes on to the code', async () => {
    const { kit, fetch } = await toNotYet()
    kit.readDiscovery.mockImplementation(async (origin: string) => ({
      kind: 'on',
      endpoints: endpointsAt(origin),
    }))
    await userEvent.press(screen.getByTestId('desktop-not-yet-check'))
    expect(await screen.findByTestId('device-code')).toHaveTextContent(USER_CODE)
    expect(screen).toHavePathname('/device')
    expect(kit.readDiscovery.mock.calls).toEqual([[LAN], [LAN]])
    expect(fetch.calls.filter((c) => c.url === `${LAN}/auth/app-info`)).toHaveLength(2)
    // the code took the not-yet screen's place: back is the server step
    await act(() => router.back())
    expect(await screen.findByTestId('server-url')).toBeOnTheScreen()
  })

  test('"Check again" while it still has none stays here, one screen on the stack', async () => {
    const { kit } = await toNotYet()
    await userEvent.press(screen.getByTestId('desktop-not-yet-check'))
    await waitFor(() => expect(kit.readDiscovery).toHaveBeenCalledTimes(2))
    expect(screen).toHavePathname('/desktop-not-yet')
    expect(screen.getByTestId('desktop-not-yet-reason')).toBeOnTheScreen()
    await act(() => router.back())
    expect(await screen.findByTestId('server-url')).toBeOnTheScreen()
  })

  test("Desktop with device sign-in switched off: /device-off, pointed at OpenAlgo Desktop's Admin page", async () => {
    const { kit } = await toNotYet()
    // the PC has the Desktop release with device sign-in, switched off
    kit.readDiscovery.mockImplementation(async () => ({ kind: 'off', reason: 'turned_off' }))
    await userEvent.press(screen.getByTestId('desktop-not-yet-check'))
    expect(await screen.findByTestId('device-off-screen')).toBeOnTheScreen()
    const text = deviceOffText({ kind: 'turned_off' }, 'desktop')
    expect(screen.getByTestId('device-off-fix')).toHaveTextContent(text.fix)
    expect(screen.getByTestId('device-off-screen')).not.toHaveTextContent(/OpenAlgo web/)
    expect(screen.getByTestId('device-off-admin')).toHaveTextContent(DEVICE_OFF_COPY.desktopAdmin)
    jest.mocked(Linking.openURL).mockClear()
    await userEvent.press(screen.getByTestId('device-off-admin'))
    expect(Linking.openURL).toHaveBeenCalledWith(`${LAN}/admin`)
  })

  test('"Change address" goes back to the server step, its address kept', async () => {
    await toNotYet()
    await userEvent.press(screen.getByTestId('desktop-not-yet-back'))
    expect(await screen.findByTestId('server-url')).toBeOnTheScreen()
    expect(screen).toHavePathname('/server')
    // as it was typed
    expect(screen.getByTestId('server-url').props.value).toBe('192.168.1.20')
  })

  test('a web server with no discovery still goes to /update, never here', async () => {
    setup(
      { 'GET /auth/app-info': { status: 200, body: { version: '2.0.3.6' } } },
      {},
      discovering({ kind: 'absent' }),
    )
    await open()
    await submitServer(ORIGIN)
    expect(await screen.findByTestId('update-floor')).toBeOnTheScreen()
    expect(screen.queryByTestId('desktop-not-yet')).toBeNull()
  })

  // As /device-off's below: at 360 dp and font scale 1.3 every line wraps, and "Open in browser"
  // and "Check again" are in view with no scroll (the phone pass measures it for real).
  test('at 360 dp and font scale 1.3: every line wraps, and Open and Check again are in view', async () => {
    const WIDTH = 360
    const HEIGHT = 740
    const SCALE = 1.3
    const CHROME = 24 + 56
    jest
      .spyOn(Dimensions, 'get')
      .mockImplementation(() => ({ width: WIDTH, height: HEIGHT, scale: 3, fontScale: SCALE }))
    const block = (text: string, size: number) => {
      const perLine = Math.floor((WIDTH - 32) / (0.6 * size * SCALE))
      return Math.max(1, Math.ceil(text.length / perLine)) * size * SCALE * 1.35
    }
    await toNotYet()
    const page = screen.getByTestId('desktop-not-yet')
    expect(StyleSheet.flatten(page.props.contentContainerStyle)).toMatchObject({ padding: 16 })
    for (const id of ['desktop-not-yet-reason', 'desktop-not-yet-fix', 'desktop-not-yet-browser']) {
      const t = screen.getByTestId(id)
      expect([id, t.props.numberOfLines, t.props.maxFontSizeMultiplier]).toEqual([
        id,
        undefined,
        undefined,
      ])
    }
    for (const id of ['desktop-not-yet-open', 'desktop-not-yet-check']) {
      expect(
        StyleSheet.flatten(screen.getByTestId(id).props.style).minHeight,
      ).toBeGreaterThanOrEqual(48)
    }
    expect(
      within(screen.getByTestId('desktop-not-yet-open')).getByText(DESKTOP_COPY.open).props
        .numberOfLines,
    ).toBeUndefined()
    expect(
      StyleSheet.flatten(screen.getByTestId('desktop-not-yet-help').props.style),
    ).toMatchObject({ minHeight: 44 })
    const above =
      16 +
      block(DESKTOP_COPY.reason, 18) +
      16 +
      block(desktopNotYetFix('1.0.11'), 15) +
      16 +
      block(desktopBrowserLine(LAN), 15) +
      16 +
      48 +
      12
    expect(CHROME + above + 48).toBeLessThanOrEqual(HEIGHT)
  })
})

describe('device sign-in', () => {
  const on = () => fakeKit()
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
    // one way in: no API key link (device-only design 5.4)
    expect(screen.queryByTestId('device-use-key')).toBeNull()
    expect(screen.queryByText(/Use an API key/)).toBeNull()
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
    // the v3 board's code: mono 30/40 semibold (DeviceCodeBody, "Sign in" a6LE and a6LJ)
    expect(code).toHaveStyle({ fontSize: 30, lineHeight: 40, fontWeight: '600' })
    expect(code.props.accessibilityLabel).toBe('Your code: B D K F dash Q R T W')
    expect(styleOf('device-open').minHeight).toBeGreaterThanOrEqual(48)
    expect(styleOf('device-cancel').minHeight).toBeGreaterThanOrEqual(44)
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

    test("plain HTTP from the internet: the server's sentence, final: Cancel only", async () => {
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
      expect(screen.queryByTestId('device-use-key')).toBeNull()
      await userEvent.press(screen.getByTestId('device-cancel'))
      expect(await screen.findByTestId('server-url')).toBeOnTheScreen()
    })

    test.each(['invalid_scope', 'invalid_client'])(
      'a refused %s names the error and is final: Cancel only (device-only design 4.2)',
      async (error) => {
        await toDevice(starting({ kind: 'refused', error, message: null }))
        expect(await screen.findByTestId('device-error')).toHaveTextContent(
          `This server's device sign-in did not accept this app (${error}).`,
        )
        expect(screen.getByTestId('device-error')).not.toHaveTextContent(/api key/i)
        expect(screen.queryByTestId('device-retry')).toBeNull()
        expect(screen.queryByTestId('device-use-key')).toBeNull()
        expect(screen.getByTestId('device-cancel')).toBeOnTheScreen()
      },
    )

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

    test('gone since discovery: the server step runs again and goes where it says', async () => {
      const kit = starting({ kind: 'gone' })
      kit.readDiscovery
        .mockImplementationOnce(async () => ({ kind: 'on', endpoints: LAN_ENDPOINTS }))
        .mockImplementation(async () => ({ kind: 'off', reason: 'turned_off' }))
      const { fetch } = setup({}, {}, kit)
      await open()
      await submitServer('192.168.1.20')
      await userEvent.press(screen.getByTestId('http-ack'))
      expect(await screen.findByTestId('device-off-reason')).toHaveTextContent(
        'Device sign-in is turned off on this server',
      )
      expect(screen).toHavePathname('/device-off')
      expect(kit.readDiscovery.mock.calls).toEqual([[LAN], [LAN]])
      expect(fetch.calls.filter((c) => c.url === `${LAN}/auth/app-info`)).toHaveLength(2)
      expect(screen.queryByTestId('key-input')).toBeNull()
    })

    // A server mid-restart answers the re-check late, after the trader has moved on to another
    // address: that answer must neither change the draft nor send the new server's token to it.
    test('Cancel during the re-check, then another address, then a late "on": the sign-in stays at the new server', async () => {
      const kit = on()
      const atOrigin = endpointsAt(ORIGIN)
      kit.start.mockImplementation(async (e) =>
        e === LAN_ENDPOINTS ? { kind: 'gone' } : { kind: 'ok', authorization: authorization() },
      )
      let late: () => void = () => {}
      kit.readDiscovery
        .mockImplementationOnce(async () => ({ kind: 'on', endpoints: LAN_ENDPOINTS }))
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              late = () => resolve({ kind: 'on', endpoints: LAN_ENDPOINTS })
            }),
        )
      const { kv, fetch } = await toDevice(kit)
      expect(await screen.findByTestId('device-status')).toHaveTextContent(DEVICE_COPY.recheck)
      await userEvent.press(screen.getByTestId('device-cancel'))
      await screen.findByTestId('server-url')
      await submitServer(ORIGIN)
      expect(await screen.findByTestId('device-code')).toBeOnTheScreen()
      expect(kit.start.mock.calls.map((c) => c[0])).toEqual([LAN_ENDPOINTS, atOrigin])
      // the LAN server answers the abandoned re-check only now
      await act(async () => late())
      await act(() => jest.advanceTimersByTimeAsync(1000))
      expect(screen).toHavePathname('/device')
      // the new server approves: its token is checked there, and only there
      kit.poll.mockImplementation(async () => ({ kind: 'approved', tokens: tokens() }))
      await act(() => jest.advanceTimersByTimeAsync(5000))
      const feed = await screen.findByTestId('feed-url')
      expect(kit.check.mock.calls).toEqual([
        [ORIGIN, expect.objectContaining({ accessToken: ACCESS })],
      ])
      expect(feed.props.value).toBe('wss://algo.example.com/ws')
      await userEvent.press(screen.getByTestId('feed-test'))
      expect(kit.testFeed.mock.calls.map((c) => c[0])).toEqual(['wss://algo.example.com/ws'])
      await userEvent.press(await screen.findByTestId('onboarding-save'))
      await waitFor(() => expect(useSession.getState().status).toBe('ready'))
      const { profiles } = JSON.parse(kv.data.get('oa.profiles.v1') ?? '{}')
      expect(profiles[0]).toMatchObject({ restOrigin: ORIGIN, wsUrl: 'wss://algo.example.com/ws' })
      expect(kit.save.mock.calls.map((c) => c[1].endpoints)).toEqual([atOrigin])
      expect(kit.revoke).not.toHaveBeenCalled()
      expect(kit.readDiscovery.mock.calls).toEqual([[LAN], [LAN], [ORIGIN]])
      expectNoCredential(fetch)
    })

    test('gone while discovery still says on: said here, never a loop; Try again asks for a code', async () => {
      const kit = starting({ kind: 'gone' })
      await toDevice(kit)
      expect(await screen.findByTestId('device-error')).toHaveTextContent(DEVICE_COPY.gone)
      expect(screen).toHavePathname('/device')
      expect(kit.start).toHaveBeenCalledTimes(1)
      expect(kit.readDiscovery).toHaveBeenCalledTimes(2)
      await act(() => jest.advanceTimersByTimeAsync(30_000))
      expect(kit.start).toHaveBeenCalledTimes(1)
      kit.start.mockImplementation(async () => ({ kind: 'ok', authorization: authorization() }))
      await userEvent.press(screen.getByTestId('device-retry'))
      expect(await screen.findByTestId('device-code')).toBeOnTheScreen()
      expect(kit.start).toHaveBeenCalledTimes(2)
      // Cancel still leads back to the server step
      await userEvent.press(screen.getByTestId('device-cancel'))
      expect(await screen.findByTestId('server-url')).toBeOnTheScreen()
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

  test('an approval without Account is revoked at once and never saved; "Sign in again" and Cancel only', async () => {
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
    expect(screen.getByTestId('device-cancel')).toBeOnTheScreen()
    expect(screen.queryByTestId('device-use-key')).toBeNull()
    kit.poll.mockImplementation(async () => ({ kind: 'pending' }))
    await userEvent.press(screen.getByTestId('device-signin-again'))
    expect(await screen.findByTestId('device-code')).toBeOnTheScreen()
    expect(kit.start).toHaveBeenCalledTimes(2)
    expect(kit.revoke).toHaveBeenCalledTimes(1)
  })

  /** Through the device screen to an approval on the first poll: the feed step. */
  async function approve(kit: FakeKit, at = '192.168.1.20') {
    const env = setup({}, {}, kit)
    await open()
    await submitServer(at)
    if (at === '192.168.1.20') await userEvent.press(screen.getByTestId('http-ack'))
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

  // Discovery's endpoints always carry the origin it was read at; were a draft ever to pair a
  // server with another origin's sign-in, the token still goes only where it was issued.
  test("a sign-in from another origin than the draft's server: checked only where it was issued, then refused", async () => {
    const kit = answering({ kind: 'approved', tokens: tokens() })
    const atOrigin = endpointsAt(ORIGIN)
    kit.readDiscovery.mockImplementation(async () => ({ kind: 'on', endpoints: atOrigin }))
    const { kv } = setup({}, {}, kit)
    await open()
    await submitServer('192.168.1.20')
    await userEvent.press(screen.getByTestId('http-ack'))
    await waitFor(() => expect(kit.check).toHaveBeenCalled())
    await act(() => jest.advanceTimersByTimeAsync(1000))
    expect(screen).toHavePathname('/server')
    expect(kit.check.mock.calls.map((c) => c[0])).toEqual([ORIGIN])
    expect(screen.queryByTestId('feed-url')).toBeNull()
    expect(kit.testFeed).not.toHaveBeenCalled()
    expect(kit.save).not.toHaveBeenCalled()
    expect(kv.data.get('oa.profiles.v1')).toBeUndefined()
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
      feedMode: 'live',
      serverVersion: '2.0.3.7',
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
    expectNoCredential(env.fetch)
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

  test('going back to another server revokes the unsaved sign-in', async () => {
    const kit = answering({ kind: 'approved', tokens: tokens() })
    await approve(kit)
    // the feed step replaced the device screen: back is the server step
    await act(() => router.back())
    await screen.findByTestId('server-url')
    expect(kit.revoke).not.toHaveBeenCalled()
    kit.readDiscovery.mockImplementation(async () => ({ kind: 'off', reason: 'turned_off' }))
    await submitServer(ORIGIN)
    await screen.findByTestId('device-off-screen')
    expect(kit.revoke.mock.calls).toEqual([[LAN_ENDPOINTS, REFRESH]])
  })
})

describe('feed (design 7.1 step 4, device sign-in design 5.5 item 4)', () => {
  const approved = () => {
    const kit = fakeKit()
    kit.poll.mockImplementation(async () => ({ kind: 'approved', tokens: tokens() }))
    return kit
  }
  /** Signed in at ORIGIN over https: the feed step. */
  async function toFeed(kit: FakeKit = approved()) {
    const env = setup({}, {}, kit)
    await open()
    await submitServer(ORIGIN)
    await screen.findByTestId('feed-url')
    return env
  }

  test("discovery's address; the same host runs the test with no confirm", async () => {
    const kit = approved()
    await toFeed(kit)
    expect(screen.getByTestId('feed-url').props.value).toBe('wss://algo.example.com/ws')
    await userEvent.press(screen.getByTestId('feed-test'))
    expect(kit.testFeed.mock.calls[0]?.[0]).toBe('wss://algo.example.com/ws')
  })

  test('without one from discovery, the address is derived', async () => {
    const kit = approved()
    kit.readDiscovery.mockImplementation(async () => ({
      kind: 'on',
      endpoints: { ...endpointsAt(ORIGIN), websocket: { url: null, reachableFromNetwork: true } },
    }))
    await toFeed(kit)
    expect(screen.getByTestId('feed-url').props.value).toBe('wss://algo.example.com/ws')
  })

  test('a different host needs a confirm before the sign-in goes there; Cancel sends nothing', async () => {
    const kit = approved()
    await toFeed(kit)
    await fireEvent.changeText(screen.getByTestId('feed-url'), 'wss://feed.example.net/ws')
    await userEvent.press(screen.getByTestId('feed-test'))
    expect(
      screen.getByText(
        'The live feed is on feed.example.net, not algo.example.com. Your sign-in will be sent there. Continue?',
      ),
    ).toBeOnTheScreen()
    expect(screen.queryByText(/API key/)).toBeNull()
    await userEvent.press(screen.getByTestId('feed-host-cancel'))
    expect(screen.queryByTestId('feed-host-continue')).toBeNull()
    expect(kit.testFeed).not.toHaveBeenCalled()
    await userEvent.press(screen.getByTestId('feed-test'))
    await userEvent.press(screen.getByTestId('feed-host-continue'))
    expect(kit.testFeed.mock.calls[0]?.slice(0, 2)).toEqual([
      'wss://feed.example.net/ws',
      { kind: 'bearer', token: ACCESS },
    ])
  })

  test('ws:// to a public host is refused', async () => {
    const kit = approved()
    await toFeed(kit)
    await fireEvent.changeText(screen.getByTestId('feed-url'), 'ws://feed.example.net:8765')
    await userEvent.press(screen.getByTestId('feed-test'))
    expect(
      screen.getByText('This address needs https. http is allowed only on your home network.'),
    ).toBeOnTheScreen()
    expect(kit.testFeed).not.toHaveBeenCalled()
  })

  test('a failed feed offers Setup help and saves in polling mode', async () => {
    const kit = approved()
    kit.testFeed.mockImplementation(async () => ({ ok: false, reason: 'auth_error' }))
    const { kv } = await toFeed(kit)
    await userEvent.press(screen.getByTestId('feed-test'))
    expect(await screen.findByText(COPY.feedFailed)).toBeOnTheScreen()
    expect(screen.getByTestId('feed-help')).toBeOnTheScreen()
    await userEvent.press(screen.getByTestId('onboarding-save'))
    await waitFor(() => expect(useSession.getState().status).toBe('ready'))
    const { profiles } = JSON.parse(kv.data.get('oa.profiles.v1') ?? '{}')
    expect(profiles[0]).toMatchObject({ feedMode: 'polling', lastFeedRetryAt: T0 })
  })

  test('with the broker logged out, BROKER_ERROR shows the broker message and saves live', async () => {
    const kit = approved()
    kit.check.mockImplementation(async () => ({
      kind: 'ok',
      brokerSession: 'logged_out',
      broker: null,
    }))
    kit.testFeed.mockImplementation(async () => ({ ok: false, reason: 'broker_error' }))
    const env = setup({}, {}, kit)
    await open()
    await submitServer(ORIGIN)
    await userEvent.press(await screen.findByTestId('device-continue'))
    await screen.findByTestId('feed-url')
    await userEvent.press(screen.getByTestId('feed-test'))
    const banner = await screen.findByTestId('feed-broker')
    expect(banner).toHaveTextContent(DEVICE_COPY.brokerLoggedOut)
    expect(screen.queryByText(COPY.feedFailed)).toBeNull()
    expect(screen.queryByTestId('feed-help')).toBeNull()
    expect(screen.queryByTestId('feed-live')).toBeNull()
    expect(kit.testFeed).toHaveBeenCalledTimes(1)
    await userEvent.press(screen.getByTestId('onboarding-save'))
    await waitFor(() => expect(useSession.getState().status).toBe('ready'))
    const { profiles } = JSON.parse(env.kv.data.get('oa.profiles.v1') ?? '{}')
    expect(profiles[0]).toMatchObject({
      wsUrl: 'wss://algo.example.com/ws',
      feedMode: 'live',
      lastFeedRetryAt: null,
      broker: null,
    })
  })

  test('Setup help opens the help screen', async () => {
    const kit = approved()
    kit.testFeed.mockImplementation(async () => ({ ok: false, reason: 'timeout' }))
    await toFeed(kit)
    await userEvent.press(screen.getByTestId('feed-test'))
    await userEvent.press(await screen.findByTestId('feed-help'))
    expect(await screen.findByText(HELP.cloudflaredRule)).toBeOnTheScreen()
    expect(screen).toHavePathname('/help')
  })

  test('editing the URL after a test asks for a new test', async () => {
    await toFeed()
    await userEvent.press(screen.getByTestId('feed-test'))
    await screen.findByTestId('onboarding-save')
    await fireEvent.changeText(screen.getByTestId('feed-url'), 'wss://algo.example.com/ws2')
    expect(screen.queryByTestId('onboarding-save')).toBeNull()
  })
})

describe('signed out (design 10.1)', () => {
  const NOTICE = { reason: 'revoked', deviceName: 'Pixel 8', at: T0 } as const
  const noticed = (availability?: DeviceAvailability) =>
    fakeKit({
      takeSignedOutNotice: jest.fn(async () => NOTICE),
      readDiscovery: jest.fn(
        async (): Promise<DeviceAvailability> =>
          availability ?? { kind: 'on', endpoints: LAN_ENDPOINTS },
      ),
    })

  test('the notice is shown first, before the disclosure and the server step; one action', async () => {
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
    // no API key way out (device-only design 4.2)
    expect(screen.queryByTestId('signedout-use-key')).toBeNull()
    expect(screen.getByTestId('signedout-screen')).not.toHaveTextContent(/api key/i)
    expect(screen.getAllByRole('button')).toHaveLength(1)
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

  test('"Sign in again" at a server now turned off goes to the turned-off screen', async () => {
    const kit = noticed({ kind: 'off', reason: 'turned_off' })
    setup({}, savedSeed, kit)
    await renderRouter(ROUTES, { initialUrl: '/' })
    await userEvent.press(await screen.findByTestId('signedout-signin'))
    expect(await screen.findByTestId('device-off-reason')).toHaveTextContent(
      'Device sign-in is turned off on this server',
    )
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

  test('a Device sign-in item: the floor, the account key, the switch, the approval page, Connected devices', async () => {
    setup()
    await renderRouter({ _layout: () => <Stack />, help: HelpRoute }, { initialUrl: '/help' })
    const item = screen.getByTestId('help-device')
    expect(within(item).getByText(HELP.device.title)).toBeOnTheScreen()
    for (const line of HELP.device.lines) expect(within(item).getByText(line)).toBeOnTheScreen()
    expect(item).toHaveTextContent(`It needs OpenAlgo ${MIN_SERVER_VERSION} or later`, {
      exact: false,
    })
    expect(item).toHaveTextContent('Admin → Device sign-in', { exact: false })
    expect(item).not.toHaveTextContent(/\.env|DEVICE_AUTH_/)
    expect(item).not.toHaveTextContent(/asks for the API key/)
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
