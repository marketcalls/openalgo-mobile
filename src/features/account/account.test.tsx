import { QueryClientProvider } from '@tanstack/react-query'
import {
  cleanup,
  fireEvent,
  isHiddenFromAccessibility,
  renderHook,
  userEvent,
  waitFor,
  within,
} from '@testing-library/react-native'
import Constants from 'expo-constants'
import { router, Stack } from 'expo-router'
import { act, renderRouter, screen } from 'expo-router/testing-library'
import * as Sharing from 'expo-sharing'
import type { ReactNode } from 'react'
import {
  Alert,
  Dimensions,
  Keyboard,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
} from 'react-native'
import { type EdgeInsets, SafeAreaInsetsContext } from 'react-native-safe-area-context'
import TabsLayout from '~/app/(app)/(tabs)/_layout'
import AccountTab from '~/app/(app)/(tabs)/account'
import BackupRoute from '~/app/(app)/account/backup'
import DiagnosticsRoute from '~/app/(app)/account/diagnostics'
import LostPhoneRoute from '~/app/(app)/account/lost-phone'
import OneTapRoute from '~/app/(app)/account/one-tap'
import ServerRoute from '~/app/(app)/account/server'
import SignOutRoute from '~/app/(app)/account/sign-out'
import HelpRoute from '~/app/(app)/help'
import {
  type AuthControl,
  AuthControlContext,
  type AuthDiagnostics,
  type AuthState,
  type DeviceAvailability,
  type DeviceInfo,
  type DeviceKit,
  DeviceKitContext,
} from '~/core/auth/contract'
import { MIN_SERVER_VERSION, PRIVACY_POLICY_URL } from '~/core/config/constants'
import { PREFS_DEFAULTS, usePrefs } from '~/core/config/prefs'
import { createProfileRepo, type ServerProfile } from '~/core/config/profile'
import { ApiError } from '~/core/http/errors'
import { log } from '~/core/log/logger'
import { testLiveFeed } from '~/core/realtime/handshake'
import { useConnection } from '~/core/services/connection'
import {
  type AppDeps,
  createServices,
  disposeServices,
  type Services,
  ServicesProvider,
  useSession,
} from '~/core/services/services'
import * as updateModule from '~/core/update/check'
import { COPY, DISCLOSURE_LINES } from '~/features/onboarding'
import { createMemoryMasterDb } from '~/market/master/memoryDb'
import { VIEW_ONLY_REASON } from '~/market/tradeAccess'
import { createTrading, TradingProvider } from '~/market/trading'
import { ToastHost } from '~/ui/Toast'
import { buildTheme } from '~/ui/theme'
import { type Route, scriptedFetch } from '../../../test/helpers/fakeFetch'
import { AUTH_OK, fakeSockets, PONG } from '../../../test/helpers/fakeSocket'
import { memoryKV } from '../../../test/helpers/memoryKV'
import {
  bearerOf,
  deviceEndpointsFor,
  type SignedIn,
  signedIn,
} from '../../../test/helpers/signedIn'
import { useAnalyzer } from './api'
import { USING_THE_APP } from './components/UsingTheApp'
import { ONE_TAP_COPY } from './screens/OneTapScreen'
import { SIGN_OUT_COPY } from './screens/SignOutScreen'
import { signOut } from './signOut'
import { resetUpdateCheck, useUpdateNotice } from './update'

const mockDeps = {} as AppDeps
jest.mock('~/core/services/deps', () => ({
  get defaultDeps() {
    return mockDeps
  },
}))
// the share sheet and the file system are the native edges of the backup
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn(async () => {}) }))
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }))
jest.mock('expo-file-system', () => {
  const written = new Map<string, string>()
  class File {
    uri: string
    constructor(...parts: unknown[]) {
      this.uri = parts.map((p) => (typeof p === 'string' ? p : 'cache')).join('/')
    }
    create() {}
    async write(text: string) {
      written.set(this.uri, text)
    }
    async text() {
      return written.get(this.uri) ?? ''
    }
  }
  return { File, Paths: { cache: 'cache' }, __written: written }
})
jest.mock('expo-screen-capture', () => ({ usePreventScreenCapture: jest.fn() }))
// AppState is never 'active' in jest; the diagnostics screen's GTT read waits for focus
jest.mock('~/core/realtime/useScreenActive', () => ({ useScreenActive: () => true }))
jest.mock('expo-clipboard', () => ({
  getStringAsync: jest.fn(async () => ''),
  setStringAsync: jest.fn(async () => true),
}))
// The native tab bar has no jest renderer: its screens render in a plain slot under the header,
// and the props the bar was given are kept for the tests to read.
const mockTabBar: { props: Record<string, unknown> | null } = { props: null }
jest.mock('expo-router/native-tabs', () => {
  const { createElement } = jest.requireActual('react')
  const { Slot } = jest.requireActual('expo-router')
  const none = () => null
  const NativeTabs = (p: Record<string, unknown>) => {
    mockTabBar.props = p
    return createElement(Slot)
  }
  NativeTabs.Trigger = Object.assign(none, { Label: none, Icon: none })
  return { NativeTabs }
})

const ORIGIN = 'https://algo.example.com'
const PID = 'p0123456789ab'
const T0 = Date.UTC(2026, 10, 24, 4, 0)

const PROFILE: Omit<ServerProfile, 'auth'> = {
  id: PID,
  restOrigin: ORIGIN,
  wsUrl: 'wss://algo.example.com/ws',
  feedMode: 'live',
  httpWarningAcked: false,
  serverVersion: '2.0.3.7',
  broker: 'zerodha',
  createdAt: 0,
  lastFeedRetryAt: null,
}

const analyzer = (mode: 'live' | 'analyze'): Route => ({
  status: 200,
  body: { status: 'success', data: { mode, analyze_mode: mode === 'analyze', total_logs: 0 } },
})
const OK_ROUTES: Record<string, Route> = {
  'POST /api/v1/analyzer': analyzer('live'),
  'GET /auth/app-info': { status: 200, body: { status: 'success', version: '2.0.3.7' } },
  'GET /api/v1/swagger.json': { status: 200, body: { paths: { '/multioptiongreeks/': {} } } },
  'POST /api/v1/funds': { status: 200, body: { status: 'success', data: { availablecash: '1' } } },
  'POST /api/v1/ping': {
    status: 200,
    body: { status: 'success', data: { message: 'pong', broker: 'zerodha' } },
  },
}

/** Discovery at `origin` offering device sign-in. */
const onAt = (origin: string): DeviceAvailability => ({
  kind: 'on',
  endpoints: deviceEndpointsFor(origin, { wsUrl: `${origin.replace(/^http/, 'ws')}/ws` }),
})
const ON = onAt(ORIGIN)
const PIXEL: DeviceInfo = {
  name: 'Pixel 8',
  // in the server's order, not the app's: Account sorts them
  scopes: ['write:orders', 'read:account', 'read:market'],
  signedInAt: T0,
  deviceId: 'dev-0f3a9c',
}
/** This phone's sign-in as the control reports it; built without the method 9.2 removes. */
const deviceState = (o: Partial<AuthState> = {}): AuthState =>
  ({ device: PIXEL, availability: ON, status: 'ok', viewOnly: false, ...o }) as AuthState
const DIAG: Omit<AuthDiagnostics, 'method'> = {
  status: 'ok',
  scopes: ['read:market', 'read:account', 'write:orders'],
  accessValidForS: 742,
  lastRefreshAgoS: 158,
  refreshFailures: 0,
}

/** The members of a running group's sign-in that Account uses (device-only design 9.2). */
type Control = Pick<
  AuthControl,
  | 'getState'
  | 'subscribe'
  | 'refreshAvailability'
  | 'revokeAtServer'
  | 'wipe'
  | 'testFeed'
  | 'moveTo'
  | 'diagnostics'
>
type Fn<K extends keyof Control> = Control[K]
/** The fake as the context's value: the members 9.2 keeps are all Account may call. */
const provided = (c: Control) => c as AuthControl
const mockOf = <K extends keyof Control>(impl: (...args: Parameters<Fn<K>>) => ReturnType<Fn<K>>) =>
  jest.fn<ReturnType<Fn<K>>, Parameters<Fn<K>>>(impl)

/**
 * The running group's sign-in, as track A's AuthControl answers, with a state the test sets.
 * `order` records the calls that change something, in the order they were made. `wipe` ends the
 * container's own sign-in, and the feed test authenticates with the seeded access token.
 */
function fakeAuth(initial: AuthState) {
  let state = initial
  const listeners = new Set<() => void>()
  const order: string[] = []
  const control = {
    getState: () => state,
    subscribe(fn: () => void) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    refreshAvailability: mockOf<'refreshAvailability'>(async () => {
      order.push('refreshAvailability')
      return state.availability ?? { kind: 'absent' }
    }),
    revokeAtServer: mockOf<'revokeAtServer'>(async () => {
      order.push('revokeAtServer')
      return 'revoked'
    }),
    wipe: mockOf<'wipe'>(async () => {
      order.push('wipe')
      await services?.auth.wipe()
    }),
    testFeed: mockOf<'testFeed'>((url) =>
      testLiveFeed(
        url,
        { kind: 'bearer', token: seed.accessToken },
        { WebSocketImpl: sockets.WebSocketImpl },
      ),
    ),
    moveTo: mockOf<'moveTo'>(async () => {
      order.push('moveTo')
      return 'ok'
    }),
    diagnostics: mockOf<'diagnostics'>(() => DIAG as AuthDiagnostics),
  } satisfies Control
  return {
    control,
    order,
    set(next: AuthState) {
      state = next
      for (const fn of [...listeners]) fn()
    },
  }
}

/** The root layout's device kit: Server settings reads discovery at a new address through it. */
function fakeKit() {
  const refuse = async () => {
    throw new Error('not in these tests')
  }
  return {
    readDiscovery: jest.fn<Promise<DeviceAvailability>, [string]>(async (origin) => onAt(origin)),
    start: refuse,
    poll: refuse,
    check: refuse,
    testFeed: refuse,
    revoke: refuse,
    save: refuse,
    deviceName: () => 'Pixel 8',
    openApproval: refuse,
    takeSignedOutNotice: async () => null,
    clearSignedOutNotice: async () => {},
  } satisfies DeviceKit
}

let auth = fakeAuth(deviceState())
let kit = fakeKit()
let services: Services | null = null
let seed: SignedIn = signedIn(PROFILE, { receivedAt: T0 })
let kv = memoryKV()
let secureKV = memoryKV()
let sockets = fakeSockets()
let fetchFake = scriptedFetch({})
/** The routes `fetchFake` answers from; a test may change them. */
let liveRoutes: Record<string, Route> = {}
const NO_INSETS: EdgeInsets = { top: 0, bottom: 0, left: 0, right: 0 }
/** The safe-area insets the screens see; a test may set a phone's. */
let insets = NO_INSETS

/**
 * A phone signed in to `profile`'s server with device sign-in (device-only design 9.1): its
 * profile, marker and tokens seeded as onboarding saves them, and the container built on them.
 */
async function setup(
  routes: Record<string, Route> = {},
  profile: Omit<ServerProfile, 'auth'> = PROFILE,
  unlockApp = false,
  state: AuthState = deviceState(),
) {
  auth = fakeAuth(state)
  kit = fakeKit()
  liveRoutes = { ...OK_ROUTES, ...routes }
  fetchFake = scriptedFetch(liveRoutes)
  sockets = fakeSockets()
  // the token arrived at the test's clock, so nothing refreshes
  seed = signedIn(profile, { receivedAt: T0 })
  kv = memoryKV(seed.kv)
  secureKV = memoryKV(seed.secure)
  await kv.set(`oa.${profile.id}.watchlists`, '{"lists":[]}')
  Object.assign(mockDeps, {
    fetch: fetchFake,
    WebSocketImpl: sockets.WebSocketImpl,
    secureKV,
    kv,
    now: () => T0,
    uuid: () => 'u',
    allowDevHosts: false,
    lock: {
      settings: () => ({ enabled: false, lockAfterMs: 60_000 }),
      authenticate: jest.fn(async () => true),
      available: async () => true,
      confirm: jest.fn(async () => 'ok' as const),
    },
  })
  services = createServices(seed.profile, mockDeps)
  // the lock controller opens the app and reads the tokens (queries wait for it)
  if (unlockApp) await services.lock.unlock()
  return services
}

const wrapper = ({ children }: { children: ReactNode }) =>
  services ? (
    <ServicesProvider value={services}>
      <AuthControlContext.Provider value={provided(auth.control)}>
        <QueryClientProvider client={services.queryClient}>{children}</QueryClientProvider>
      </AuthControlContext.Provider>
    </ServicesProvider>
  ) : null

/** The app group as AppShell builds it, under the root layout's kit, with the test's sign-in. */
function Layout() {
  if (!services) return null
  return (
    <SafeAreaInsetsContext.Provider value={insets}>
      <DeviceKitContext.Provider value={kit}>
        <ServicesProvider value={services}>
          <AuthControlContext.Provider value={provided(auth.control)}>
            <TradingProvider now={() => T0}>
              <QueryClientProvider client={services.queryClient}>
                <Stack />
                <ToastHost />
              </QueryClientProvider>
            </TradingProvider>
          </AuthControlContext.Provider>
        </ServicesProvider>
      </DeviceKitContext.Provider>
    </SafeAreaInsetsContext.Provider>
  )
}

const ROUTES = {
  _layout: Layout,
  index: AccountTab,
  '(tabs)/_layout': TabsLayout,
  '(tabs)/watch': () => <Text>watchlist</Text>,
  'account/server': ServerRoute,
  'account/diagnostics': DiagnosticsRoute,
  'account/lost-phone': LostPhoneRoute,
  'account/one-tap': OneTapRoute,
  'account/sign-out': SignOutRoute,
  'account/backup': BackupRoute,
  help: HelpRoute,
}

const calls = (path: string) =>
  fetchFake.calls.filter((c) => c.method === 'POST' && c.url.endsWith(path))

/** The confirm button of the last Alert. */
const confirmAlert = async (spy: jest.SpyInstance) => {
  const buttons = spy.mock.calls.at(-1)?.[2] as { text: string; onPress: () => void }[]
  await act(async () => buttons[1]?.onPress())
}

/** What the server saw: every /api/v1 call carries the device's token and no key (design 8.1). */
const expectBearerOnly = () => {
  const api = fetchFake.calls.filter((c) => c.url.includes('/api/v1/') && c.method === 'POST')
  expect(api.length).toBeGreaterThan(0)
  for (const c of api) {
    expect(bearerOf(c)).toBe(seed.accessToken)
    expect(JSON.stringify(c.body ?? {})).not.toMatch(/api_?key/i)
    expect(c.url).not.toMatch(/api_?key/i)
  }
}

beforeEach(() => {
  insets = NO_INSETS
  useSession.setState({ status: 'ready', profileId: PID })
  useConnection.getState().reset()
  usePrefs.setState({
    updateCheck: true,
    chartOneTap: false,
    oneTapDefaults: PREFS_DEFAULTS.oneTapDefaults,
  })
  jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined)
  for (const m of ['debug', 'info', 'warn', 'error'] as const) {
    jest.spyOn(console, m).mockImplementation(() => {})
  }
})
afterEach(async () => {
  // unmount first, so no observer touches a query the disposal has dropped
  await cleanup()
  if (services) disposeServices(services)
  services = null
  jest.restoreAllMocks()
})

describe('useAnalyzer', () => {
  test.each(['live', 'analyze'] as const)('reads %s and writes conn.analyzer', async (mode) => {
    await setup({ 'POST /api/v1/analyzer': analyzer(mode) }, PROFILE, true)
    const { result } = await renderHook(() => useAnalyzer(), { wrapper })
    await waitFor(() => expect(result.current).toBe(mode))
    expect(useConnection.getState().analyzer).toBe(mode)
    // read with this device's sign-in, never a key
    expectBearerOnly()
  })

  test('an error is unknown', async () => {
    // a refusal is not retried, so the query settles in error at once
    await setup(
      { 'POST /api/v1/analyzer': { status: 400, body: { status: 'error', message: 'bad' } } },
      PROFILE,
      true,
    )
    useConnection.getState().set({ analyzer: 'live' })
    const { result } = await renderHook(() => useAnalyzer(), { wrapper })
    await waitFor(() => expect(calls('/analyzer')).toHaveLength(1))
    await waitFor(() => expect(services?.queryClient.isFetching()).toBe(0))
    expect(result.current).toBe('unknown')
    expect(useConnection.getState().analyzer).toBe('unknown')
  })
})

/**
 * Runs `fn` as the Play build (or the GitHub one): the embedded config's extra.distribution, which
 * a build takes from OPENALGO_DISTRIBUTION (app.config.ts). Jest has no embedded config.
 */
async function asBuild(d: 'github' | 'play', fn: () => Promise<void>) {
  const config = Constants.expoConfig as unknown as Record<string, unknown>
  const had = 'extra' in config
  const saved = config.extra
  config.extra = { minServerVersion: '2.0.3.0', distribution: d }
  try {
    await fn()
  } finally {
    if (had) config.extra = saved
    else delete config.extra
  }
}

/** A newer release, as the last check stored it at T0. */
const storeNewerRelease = () =>
  kv.set(
    'oa.update.v1',
    JSON.stringify({
      checkedAt: T0,
      latest: {
        version: '99.0.0',
        url: 'https://github.com/marketcalls/openalgo-mobile/releases/tag/v99.0.0',
      },
    }),
  )

// before any renderRouter test: renderHook does not render once the router test library has run
describe('useUpdateNotice', () => {
  const releaseFetch = () =>
    scriptedFetch({
      'GET /repos/marketcalls/openalgo-mobile/releases/latest': {
        status: 200,
        body: {
          tag_name: 'v99.0.0',
          html_url: 'https://github.com/marketcalls/openalgo-mobile/releases/tag/v99.0.0',
        },
      },
    })

  beforeEach(() => {
    resetUpdateCheck()
    usePrefs.setState({ updateCheck: true })
  })

  test('turning the switch off stops the check', async () => {
    await setup()
    mockDeps.fetch = releaseFetch()
    usePrefs.setState({ updateCheck: false })
    await renderHook(() => useUpdateNotice())
    await act(async () => {})
    expect((mockDeps.fetch as ReturnType<typeof scriptedFetch>).calls).toHaveLength(0)
  })

  test('a mount before the prefs load sends nothing when the saved choice is off', async () => {
    await setup()
    const f = releaseFetch()
    mockDeps.fetch = f
    let finish: () => void = () => {}
    const hydrated = jest.spyOn(usePrefs.persist, 'hasHydrated').mockReturnValue(false)
    const onFinish = jest.spyOn(usePrefs.persist, 'onFinishHydration').mockImplementation((fn) => {
      finish = () => fn(usePrefs.getState())
      return () => {}
    })
    try {
      await renderHook(() => useUpdateNotice())
      await act(async () => {})
      expect(f.calls).toHaveLength(0)
      usePrefs.setState({ updateCheck: false }) // the saved value arrives
      hydrated.mockReturnValue(true)
      await act(async () => finish())
      expect(f.calls).toHaveLength(0)
    } finally {
      hydrated.mockRestore()
      onFinish.mockRestore()
    }
  })

  test('the Play build never checks: no request to GitHub, with the switch on and the prefs loaded', async () => {
    await setup()
    const f = releaseFetch()
    mockDeps.fetch = f
    const check = jest.spyOn(updateModule, 'checkForUpdate')
    await asBuild('play', async () => {
      const { result } = await renderHook(() => useUpdateNotice())
      await act(async () => {})
      expect(result.current?.notice).toBeNull()
    })
    expect(check).not.toHaveBeenCalled()
    expect(f.calls).toHaveLength(0)
  })

  test('the GitHub build checks, with the same switch and prefs', async () => {
    await setup()
    const f = releaseFetch()
    mockDeps.fetch = f
    await asBuild('github', async () => {
      const { result } = await renderHook(() => useUpdateNotice())
      await waitFor(() => expect(result.current?.notice?.version).toBe('99.0.0'))
    })
    expect(f.calls.map((c) => c.url)).toEqual([
      'https://api.github.com/repos/marketcalls/openalgo-mobile/releases/latest',
    ])
  })

  test('two concurrent mounts send one request and both get the notice', async () => {
    await setup()
    const f = releaseFetch()
    mockDeps.fetch = f
    const { result } = await renderHook(() => [useUpdateNotice(), useUpdateNotice()] as const)
    await waitFor(() => expect(result.current?.[0].notice?.version).toBe('99.0.0'))
    expect(result.current?.[1].notice?.version).toBe('99.0.0')
    expect(f.calls).toHaveLength(1)
  })
})

describe('account screen', () => {
  test('shows the URL, and "version unknown" when the version is not known (never a floor it may not meet)', async () => {
    await setup({}, { ...PROFILE, serverVersion: null })
    await renderRouter(ROUTES, { initialUrl: '/' })
    expect(await screen.findByText(ORIGIN)).toBeOnTheScreen()
    expect(screen.getByTestId('account-version')).toHaveTextContent('OpenAlgo version unknown')
  })

  test('owner 2026-11-30: an OpenAlgo Desktop is named so, never as a bare OpenAlgo version', async () => {
    await setup({}, { ...PROFILE, serverVersion: '1.0.11', serverProduct: 'desktop' })
    await renderRouter(ROUTES, { initialUrl: '/' })
    expect(await screen.findByTestId('account-version')).toHaveTextContent(
      'OpenAlgo Desktop 1.0.11',
    )
  })

  test('a profile saved before products reads it from the version: 1.0.10 is Desktop, 2.0.3.7 web', async () => {
    await setup({}, { ...PROFILE, serverVersion: '1.0.10' })
    await renderRouter(ROUTES, { initialUrl: '/' })
    expect(await screen.findByTestId('account-version')).toHaveTextContent(
      'OpenAlgo Desktop 1.0.10',
    )
  })

  test('no key row, no LIVE/ANALYZE switch and no API key text anywhere on it (device-only 5.4)', async () => {
    await setup({}, PROFILE, true)
    await renderRouter(ROUTES, { initialUrl: '/' })
    const page = await screen.findByTestId('account-screen')
    await waitFor(() => expect(calls('/analyzer')).toHaveLength(1))
    for (const id of [
      'link-key',
      'link-use-key',
      'link-device-signin',
      'account-device-offer',
      'account-device-check',
      'analyzer-toggle',
      'analyzer-error',
      'sign-out',
    ]) {
      expect(screen.queryByTestId(id)).toBeNull()
    }
    expect(page).not.toHaveTextContent(/api key/i)
    // the mode is still read and shown, with where to switch it
    expect(screen.getByText('LIVE')).toBeOnTheScreen()
    expect(screen.getByTestId('analyzer-device')).toBeOnTheScreen()
  })

  test('the device line gives way to the Semi-Auto note once Semi-Auto has been seen', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/' })
    expect(await screen.findByTestId('analyzer-device')).toBeOnTheScreen()
    await act(async () => useConnection.getState().set({ semiAutoSeen: true }))
    expect(screen.queryByTestId('analyzer-device')).toBeNull()
    expect(screen.getByTestId('analyzer-semi-auto')).toHaveTextContent(
      'Mode switching is off because this account uses Semi-Auto orders. Change the mode on the web.',
    )
  })

  test('a logged-out broker offers a login that opens {origin}/login', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/' })
    await screen.findByTestId('analyzer-device')
    expect(screen.queryByTestId('broker-login')).toBeNull()
    await act(async () => useConnection.getState().set({ brokerSession: 'logged_out' }))
    await userEvent.press(screen.getByText('Log in to your broker'))
    expect(Linking.openURL).toHaveBeenCalledWith(`${ORIGIN}/login`)
  })

  test('owner 2026-11-28: no "Confirm live actions with biometrics" row; App Lock stays, on by default', async () => {
    usePrefs.setState({ appLock: true, lockAfterMs: 300_000 })
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/' })
    const lock = await screen.findByTestId('pref-app-lock')
    expect(lock.props.value).toBe(true)
    expect(screen.getByTestId('lock-after-60000')).toBeOnTheScreen()
    expect(screen.getByTestId('lock-after-300000')).toBeOnTheScreen()
    expect(screen.getByTestId('lock-after-900000')).toBeOnTheScreen()
    expect(screen.queryByTestId('pref-confirm-live')).toBeNull()
    expect(screen.queryByTestId('confirm-live-unavailable')).toBeNull()
    expect(screen.queryByText(/biometrics/i)).toBeNull()
  })

  test('the update switch is on by default, saves its choice, and shows a stored notice', async () => {
    await setup()
    await kv.set(
      'oa.update.v1',
      JSON.stringify({ checkedAt: 1, latest: { version: '99.0.0', url: 'u' } }),
    )
    usePrefs.setState({ updateCheck: true })
    await renderRouter(ROUTES, { initialUrl: '/' })
    const sw = await screen.findByTestId('pref-update-check')
    expect(sw.props.value).toBe(true)
    expect(await screen.findByTestId('account-update')).toHaveTextContent(
      'Version 99.0.0 is available',
    )
    expect(screen.getByText(/Nothing about you or your server is sent/)).toBeOnTheScreen()
    await act(async () => fireEvent(sw, 'valueChange', false))
    expect(usePrefs.getState().updateCheck).toBe(false)
    expect(screen.queryByTestId('account-update')).toBeNull()
  })

  test('UX review 2026-12-07: in the dark theme an off switch shows its track, not black on black', async () => {
    // the tests render without a provider: the dark theme
    const off = buildTheme('dark').ui.switchOff as { track: string; thumb: string }
    usePrefs.setState({ appLock: false, hideContentAndroid: false })
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/' })
    const lock = await screen.findByTestId('pref-app-lock')
    expect(lock.props.tintColor ?? lock.props.trackColorForFalse).toBe(off.track)
    expect(lock.props.thumbTintColor ?? lock.props.thumbColor).toBe(off.thumb)
  })

  test('the Play build: no update setting, no stored notice, and no GitHub on Account', async () => {
    await setup()
    await storeNewerRelease()
    usePrefs.setState({ updateCheck: true })
    await asBuild('play', async () => {
      await renderRouter(ROUTES, { initialUrl: '/' })
      const page = await screen.findByTestId('account-screen')
      await act(async () => {})
      expect(screen.queryByTestId('pref-update-check')).toBeNull()
      expect(screen.queryByTestId('account-update')).toBeNull()
      expect(screen.queryByText('Check for app updates')).toBeNull()
      expect(page).not.toHaveTextContent(/github|\bapk\b|latest release/i)
      // the settings around it stay
      expect(screen.getByTestId('pref-app-lock')).toBeOnTheScreen()
      expect(screen.getByTestId('account-about')).toBeOnTheScreen()
    })
  })

  test('the GitHub build keeps the update setting and its stored notice', async () => {
    await setup()
    await storeNewerRelease()
    usePrefs.setState({ updateCheck: true })
    await asBuild('github', async () => {
      await renderRouter(ROUTES, { initialUrl: '/' })
      expect(await screen.findByTestId('pref-update-check')).toBeOnTheScreen()
      expect(await screen.findByTestId('account-update')).toHaveTextContent(
        'Version 99.0.0 is available',
      )
      expect(
        screen.getByText(
          'Once a day the app asks GitHub for the latest release. Nothing about you or your server is sent.',
        ),
      ).toBeOnTheScreen()
    })
  })

  test('owner 2026-11-28: Account opens One-tap trading, which reads Off by default', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/' })
    const row = await screen.findByTestId('link-one-tap')
    expect(row).toHaveTextContent('One-tap trading', { exact: false })
    expect(screen.getByTestId('link-one-tap-state')).toHaveTextContent('Off')
    // the switch lives on its own screen now
    expect(screen.queryByTestId('pref-chart-onetap')).toBeNull()
    await userEvent.press(row)
    expect(screen).toHavePathname('/account/one-tap')
    expect(await screen.findByTestId('onetap-screen')).toBeOnTheScreen()
    await act(async () => usePrefs.setState({ chartOneTap: true }))
    await act(async () => router.back())
    expect(await screen.findByTestId('link-one-tap-state')).toHaveTextContent('On')
  })

  test('one-tap is off by default and turning it on asks with the warning', async () => {
    // short, and says what it sends: a MARKET order, with no review
    expect(ONE_TAP_COPY).toBe(
      "BUY and SELL on the chart will send a MARKET order at once, with no review, in the segment's product and quantity set here.",
    )
    await setup()
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
    await renderRouter(ROUTES, { initialUrl: '/account/one-tap' })
    const sw = () => screen.getByTestId('pref-chart-onetap')
    await screen.findByTestId('pref-chart-onetap')
    expect(sw().props.value).toBe(false)
    expect(usePrefs.getState().chartOneTap).toBe(false)
    // the setting says what it sends, on or off: the ticket opens on LIMIT, one-tap does not
    expect(screen.getByTestId('pref-chart-onetap-caption')).toHaveTextContent(
      'BUY and SELL on the chart send a MARKET order at once, with no review.',
    )

    // turning it on asks first; Cancel leaves it off
    await act(async () => fireEvent(sw(), 'valueChange', true))
    const [title, body, buttons] = alert.mock.calls.at(-1) ?? []
    expect(title).toBe('Turn on one-tap trading?')
    expect(body).toBe(ONE_TAP_COPY)
    const choices = buttons as { text: string; onPress: () => void }[]
    expect(choices.map((b) => b.text)).toEqual(['Cancel', 'Turn on'])
    await act(async () => choices[0]?.onPress())
    expect(usePrefs.getState().chartOneTap).toBe(false)
    expect(sw().props.value).toBe(false)

    await act(async () => fireEvent(sw(), 'valueChange', true))
    await confirmAlert(alert)
    expect(usePrefs.getState().chartOneTap).toBe(true)
    expect(sw().props.value).toBe(true)

    // turning it off asks nothing
    const asked = alert.mock.calls.length
    await act(async () => fireEvent(sw(), 'valueChange', false))
    expect(alert).toHaveBeenCalledTimes(asked)
    expect(usePrefs.getState().chartOneTap).toBe(false)
  })

  test('a view-only phone cannot turn one-tap on: the switch is disabled, with the reason', async () => {
    await setup({}, PROFILE, false, deviceState({ viewOnly: true }))
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
    await renderRouter(ROUTES, { initialUrl: '/account/one-tap' })
    const sw = await screen.findByTestId('pref-chart-onetap')
    expect(sw.props.disabled).toBe(true)
    expect(screen.getByTestId('view-only-note')).toHaveTextContent(VIEW_ONLY_REASON)
    await act(async () => fireEvent(sw, 'valueChange', true))
    expect(alert).not.toHaveBeenCalled()
    expect(usePrefs.getState().chartOneTap).toBe(false)
  })

  test('a phone that may trade shows no reason', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/account/one-tap' })
    const sw = await screen.findByTestId('pref-chart-onetap')
    expect(sw.props.disabled).toBeFalsy()
    expect(screen.queryByTestId('view-only-note')).toBeNull()
  })

  test("One-tap trading lists the broker's segments, each with only its exchanges' products", async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/account/one-tap' })
    await screen.findByTestId('onetap-screen')
    // zerodha: NSE BSE NFO BFO CDS MCX NCO; no crypto
    for (const seg of ['EQUITY', 'FNO', 'CURRENCY', 'COMMODITY']) {
      expect(screen.getByTestId(`onetap-${seg}`)).toBeOnTheScreen()
    }
    expect(screen.queryByTestId('onetap-CRYPTO')).toBeNull()
    expect(screen.getByTestId('onetap-EQUITY')).toHaveTextContent('NSE · BSE', { exact: false })
    // equity is CNC or MIS, a derivative NRML or MIS: no other pair can be picked
    expect(screen.getByTestId('onetap-EQUITY-CNC')).toBeOnTheScreen()
    expect(screen.getByTestId('onetap-EQUITY-MIS')).toBeOnTheScreen()
    expect(screen.queryByTestId('onetap-EQUITY-NRML')).toBeNull()
    for (const seg of ['FNO', 'CURRENCY', 'COMMODITY']) {
      expect(screen.getByTestId(`onetap-${seg}-NRML`)).toBeOnTheScreen()
      expect(screen.getByTestId(`onetap-${seg}-MIS`)).toBeOnTheScreen()
      expect(screen.queryByTestId(`onetap-${seg}-CNC`)).toBeNull()
    }
    // the defaults as today: CNC and NRML, chosen; one share, one lot
    const chosen = (id: string) => screen.getByTestId(id).props.accessibilityState?.checked
    expect(chosen('onetap-EQUITY-CNC')).toBe(true)
    expect(chosen('onetap-FNO-NRML')).toBe(true)
    expect(screen.getByTestId('onetap-EQUITY-qty').props.value).toBe('1')
    expect(screen.getByTestId('onetap-EQUITY-unit')).toHaveTextContent('share', { exact: true })
    expect(screen.getByTestId('onetap-FNO-unit')).toHaveTextContent('lot', { exact: true })
    // the chart has no lots counter (0.3.0, owner 2026-12-01): its BUY and SELL use this quantity
    expect(screen.getByTestId('onetap-defaults-caption')).toHaveTextContent(
      "The chart's BUY and SELL use each segment's product and quantity. With one-tap off, they " +
        'only fill in the ticket.',
    )
  })

  test('a product, the steppers and a typed quantity are kept; a quantity outside 1 to 9,999 never is', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/account/one-tap' })
    await screen.findByTestId('onetap-screen')
    const d = () => usePrefs.getState().oneTapDefaults

    await userEvent.press(screen.getByTestId('onetap-EQUITY-MIS'))
    expect(d().equity.product).toBe('MIS')
    expect(screen.getByTestId('onetap-EQUITY-MIS').props.accessibilityState?.checked).toBe(true)
    await userEvent.press(screen.getByTestId('onetap-COMMODITY-MIS'))
    expect(d().commodity.product).toBe('MIS')
    expect(d().fno.product).toBe('NRML')

    // the steppers: 1 is the floor
    expect(screen.getByTestId('onetap-FNO-dec').props.accessibilityState?.disabled).toBe(true)
    await userEvent.press(screen.getByTestId('onetap-FNO-inc'))
    await userEvent.press(screen.getByTestId('onetap-FNO-inc'))
    expect(d().fno.qty).toBe(3)
    expect(screen.getByTestId('onetap-FNO-qty').props.value).toBe('3')
    expect(screen.getByTestId('onetap-FNO-unit')).toHaveTextContent('lots', { exact: true })
    await userEvent.press(screen.getByTestId('onetap-FNO-dec'))
    expect(d().fno.qty).toBe(2)

    // typed: kept as it is typed when it is a whole number from 1 to 9,999
    const qty = () => screen.getByTestId('onetap-EQUITY-qty')
    await fireEvent.changeText(qty(), '250')
    expect(d().equity.qty).toBe(250)
    expect(screen.getByTestId('onetap-EQUITY-unit')).toHaveTextContent('shares', { exact: true })
    // a blank, 0, a fraction or text is not kept, and on leaving the field it shows what is
    for (const typed of ['', '0', '2.5', 'ab']) {
      await fireEvent.changeText(qty(), typed)
      expect([typed, d().equity.qty]).toEqual([typed, 250])
    }
    await fireEvent(qty(), 'blur')
    expect(qty().props.value).toBe('250')
    // four digits at most, so 9,999 is the most it can hold
    expect(qty().props.maxLength).toBe(4)
    await userEvent.press(screen.getByTestId('onetap-EQUITY-inc'))
    expect(d().equity.qty).toBe(251)
  })

  test('ux-bar G4, G9: 44 px product chips and steppers, and the quantity rows hold at font scale 1.3', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/account/one-tap' })
    await screen.findByTestId('onetap-screen')
    const flat = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style)
    // every segment's product chips: a 44 px target, not the ticket's 40 (G4)
    const chips = screen.getAllByTestId(/^onetap-[A-Z]+-(CNC|MIS|NRML)$/)
    expect(chips.length).toBeGreaterThanOrEqual(4)
    for (const chip of chips) {
      expect(StyleSheet.flatten(chip.props.style).minHeight).toBeGreaterThanOrEqual(44)
    }
    expect(flat('onetap-FNO-inc')).toMatchObject({ width: 44, height: 44 })
    expect(flat('onetap-FNO-dec')).toMatchObject({ width: 44, height: 44 })
    expect(flat('onetap-FNO-qty').minHeight).toBeGreaterThanOrEqual(44)
    expect(flat('onetap-FNO-qty').width).toBe(88)
    expect(screen.getByTestId('onetap-FNO-qty').props.maxFontSizeMultiplier).toBe(1.3)
    expect(screen.getByTestId('onetap-FNO-unit').props.maxFontSizeMultiplier).toBe(1.3)
  })

  test('the keyboard never covers a quantity: an edge-to-edge Android window that does not shrink for it ends the page at its top', async () => {
    jest.replaceProperty(Platform, 'OS', 'android')
    // a 360 x 740 phone with three-button navigation, drawn edge to edge
    insets = { top: 24, bottom: 48, left: 0, right: 0 }
    type Listener = (e: { endCoordinates: { height: number } }) => void
    const listeners: { name: string; fn: Listener }[] = []
    const addListener = Keyboard.addListener.bind(Keyboard)
    jest.spyOn(Keyboard, 'addListener').mockImplementation((name, fn) => {
      listeners.push({ name, fn: fn as Listener })
      return addListener(name, fn)
    })
    const window = { width: 360, height: 740, scale: 3, fontScale: 1 }
    jest.spyOn(Dimensions, 'get').mockImplementation(() => window)
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/account/one-tap' })
    await screen.findByTestId('onetap-screen')
    const page = () => screen.getByTestId('onetap-screen').props
    const end = () => StyleSheet.flatten(page().style)?.marginBottom ?? 0
    const keyboard = (name: string) =>
      act(async () => {
        for (const l of listeners) if (l.name === name) l.fn({ endCoordinates: { height: 300 } })
      })
    // at rest the last quantity, at full scroll, ends 16 dp above the navigation bar
    expect(StyleSheet.flatten(page().contentContainerStyle).paddingBottom).toBe(16 + 48)
    expect(end()).toBe(0)

    // The window stays 740 high: the page ends at the keyboard's top, its 300 dp over the 48 dp
    // bar (React Native's Android height leaves the bar out). The scroller shrinks as it would for
    // a window resized for the keyboard, so Android keeps the focused quantity in view.
    await keyboard('keyboardDidShow')
    expect(end()).toBe(348)
    await keyboard('keyboardDidHide')
    expect(end()).toBe(0)
    // the window resized for it: the page ends above it already
    window.height = 440
    await keyboard('keyboardDidShow')
    expect(end()).toBe(0)
  })

  test('on iOS the page insets itself by the keyboard, which scrolls the focused quantity above it', async () => {
    insets = { top: 59, bottom: 34, left: 0, right: 0 }
    type Listener = (e: { endCoordinates: { height: number } }) => void
    const listeners: { name: string; fn: Listener }[] = []
    const addListener = Keyboard.addListener.bind(Keyboard)
    jest.spyOn(Keyboard, 'addListener').mockImplementation((name, fn) => {
      listeners.push({ name, fn: fn as Listener })
      return addListener(name, fn)
    })
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/account/one-tap' })
    const page = await screen.findByTestId('onetap-screen')
    expect(Platform.OS).toBe('ios')
    expect(page.props.automaticallyAdjustKeyboardInsets).toBe(true)
    expect(page.props.keyboardShouldPersistTaps).toBe('handled')
    expect(StyleSheet.flatten(page.props.contentContainerStyle).paddingBottom).toBe(16 + 34)
    // the scroller's own inset is the only one: the page is never shortened as well
    await act(async () => {
      for (const l of listeners) {
        if (l.name === 'keyboardDidShow') l.fn({ endCoordinates: { height: 336 } })
      }
    })
    expect(
      StyleSheet.flatten(screen.getByTestId('onetap-screen').props.style)?.marginBottom ?? 0,
    ).toBe(0)
  })

  test('About shows the OpenAlgo mark with the app name and version', async () => {
    // The test runtime has no app config (a build embeds app.config.ts), so give it one.
    const config = Constants.expoConfig as unknown as Record<string, unknown>
    const saved = { ...config }
    Object.assign(config, { name: 'OpenAlgo', version: '9.8.7' })
    try {
      await setup()
      await renderRouter(ROUTES, { initialUrl: '/' })
      expect(await screen.findByTestId('account-about')).toHaveTextContent(
        'AboutOpenAlgoVersion 9.8.7',
      )
      const mark = screen.getByTestId('about-mark', { includeHiddenElements: true })
      expect(JSON.stringify(mark.props.source)).toContain('assets/brand/openalgo-mark.png')
      // decorative: the name beside it says OpenAlgo
      expect(isHiddenFromAccessibility(mark)).toBe(true)
    } finally {
      for (const k of Object.keys(config)) delete config[k]
      Object.assign(config, saved)
    }
  })

  test('links to back up and restore', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/' })
    await userEvent.press(await screen.findByText('Back up and restore'))
    expect(screen).toHavePathname('/account/backup')
  })

  test('"Help & about" opens Help, whose About shows the disclosure after onboarding (controller ruling)', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/' })
    const row = await screen.findByTestId('link-help')
    expect(row).toHaveTextContent('Help & about')
    await userEvent.press(row)
    expect(screen).toHavePathname('/help')
    const about = await screen.findByTestId('help-disclosure')
    for (const line of DISCLOSURE_LINES) expect(about).toHaveTextContent(line, { exact: false })
  })

  test('links to the other screens', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/' })
    await userEvent.press(await screen.findByTestId('link-server'))
    expect(screen).toHavePathname('/account/server')
    await act(async () => router.back())
    await userEvent.press(await screen.findByTestId('link-lost-phone'))
    expect(screen).toHavePathname('/account/lost-phone')
  })

  // owner 2026-12-04: the privacy policy is at openalgo.in/privacy, and Play wants it in the app
  test.each(['github', 'play'] as const)(
    'the %s build lists "Privacy policy" after Help & about, opening https://openalgo.in/privacy in the browser',
    async (d) => {
      await setup()
      await asBuild(d, async () => {
        await renderRouter(ROUTES, { initialUrl: '/' })
        const row = await screen.findByTestId('link-privacy')
        expect(row).toHaveTextContent('Privacy policy')
        // in the list of links, right after Help & about
        // the rows, not their chevron and link icons
        const links = screen
          .getAllByTestId(/^link-/)
          .map((r) => String(r.props.testID))
          .filter((id) => !/-(chevron|external)$/.test(id))
        expect(links.slice(links.indexOf('link-help'))).toEqual(['link-help', 'link-privacy'])
        // the spy keeps the earlier tests' calls: count from here
        jest.mocked(Linking.openURL).mockClear()
        await userEvent.press(row)
        expect(jest.mocked(Linking.openURL).mock.calls).toEqual([['https://openalgo.in/privacy']])
        expect(Linking.openURL).toHaveBeenCalledWith(PRIVACY_POLICY_URL)
        // the browser opens it: the app stays where it was
        expect(screen).toHavePathname('/')
      })
    },
  )

  test('a browser that will not open the privacy policy is logged, not thrown', async () => {
    jest.mocked(Linking.openURL).mockRejectedValueOnce(new Error('no browser'))
    const warn = jest.spyOn(log, 'warn')
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/' })
    await userEvent.press(await screen.findByTestId('link-privacy'))
    await waitFor(() =>
      expect(warn).toHaveBeenCalledWith(
        'account',
        'could not open the privacy policy',
        expect.any(Error),
      ),
    )
    expect(screen.getByTestId('account-screen')).toBeOnTheScreen()
  })
})

// UX review 2026-12-07: Account's rows say where they go, and signing out reads as what it is
describe('Account rows', () => {
  const { c } = buildTheme('dark')
  const NAV = ['link-server', 'link-one-tap', 'link-diagnostics', 'link-backup', 'link-lost-phone']

  test('each navigation row ends in a chevron; Privacy policy in an external-link icon, as a link', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/' })
    await screen.findByTestId('link-server')
    for (const id of [...NAV, 'link-help']) {
      expect(screen.getByTestId(id)).toContainElement(screen.getByTestId(`${id}-chevron`))
      expect(screen.queryByTestId(`${id}-external`)).toBeNull()
    }
    const privacy = screen.getByTestId('link-privacy')
    expect(privacy).toContainElement(screen.getByTestId('link-privacy-external'))
    expect(screen.queryByTestId('link-privacy-chevron')).toBeNull()
    expect(privacy).toHaveProp('accessibilityRole', 'link')
    expect(privacy).toHaveProp('accessibilityHint', 'Opens in the browser')
  })

  test('"Sign out of this device" is red, set apart, has no chevron, and opens a confirmation, signing nothing out', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/' })
    const out = await screen.findByTestId('device-sign-out')
    expect(within(out).getByText('Sign out of this device')).toHaveStyle({ color: c.destructive })
    expect(screen.queryByTestId('device-sign-out-chevron')).toBeNull()
    // a rule above it as well as below: apart from the lines over it (the v3 boards: the lines'
    // block has a 1 dp rule beneath, right over the row, and the row is the last of the section's
    // rows, which end on their own 1 dp rule, see SignInGroup.tsx)
    const rows = screen.getByTestId('account-signin-rows')
    const info = screen.getByTestId('account-signin-info')
    expect(rows.children.at(-2)).toBe(info)
    expect(rows.children.at(-1)).toBe(out)
    expect(StyleSheet.flatten(info.props.style)).toMatchObject({ borderBottomWidth: 1 })
    expect(StyleSheet.flatten(rows.props.style)).toMatchObject({ borderBottomWidth: 1 })
    expect(out).toHaveProp('accessibilityHint', 'Asks before signing out')
    await userEvent.press(out)
    expect(screen).toHavePathname('/account/sign-out')
    // only the screen's own red button signs out: nothing has happened yet
    expect(auth.control.revokeAtServer).not.toHaveBeenCalled()
    expect(auth.control.wipe).not.toHaveBeenCalled()
    expect(await screen.findByTestId('sign-out-confirm')).toHaveStyle({
      backgroundColor: c.destructive,
    })
  })

  test('the rows line their text up with the headings', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/' })
    const rows = await screen.findByTestId('account-links')
    // the screen pads 16; the rows' own 16 sits at the edge instead of doubling it
    expect(rows).toHaveStyle({ marginHorizontal: -16 })
    expect(rows).toContainElement(screen.getByTestId('link-diagnostics'))
  })

  test('the theme buttons tell a screen reader which one is chosen', async () => {
    usePrefs.setState({ theme: 'dark' })
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/' })
    const selected = () =>
      ['system', 'dark', 'light'].map(
        (t) => screen.getByTestId(`theme-${t}`).props.accessibilityState?.selected,
      )
    await screen.findByTestId('theme-dark')
    expect(selected()).toEqual([false, true, false])
    await userEvent.press(screen.getByTestId('theme-light'))
    expect(selected()).toEqual([false, false, true])
    usePrefs.setState({ theme: PREFS_DEFAULTS.theme })
  })
})

/** A trading container over its own memory master, as the app shell builds one. */
const tradingOf = (s: Services, db = createMemoryMasterDb()) =>
  createTrading(s, { now: () => T0, masterDb: Promise.resolve(db) })

describe('sign out', () => {
  test('keeps watchlists unless asked; deletes the tokens and the marker; keeps the profile id', async () => {
    const s = await setup()
    expect(secureKV.data.has(`oa.${PID}.device`)).toBe(true)
    // no control given: the container's own sign-in ends
    await signOut(s, tradingOf(s), { deleteUserContent: false })
    expect(secureKV.data.has(`oa.${PID}.device`)).toBe(false)
    expect(kv.data.has(`oa.${PID}.hasDevice`)).toBe(false)
    expect(kv.data.has(`oa.${PID}.watchlists`)).toBe(true)
    expect((await createProfileRepo(kv).load())?.id).toBe(PID)
    expect(useSession.getState().status).toBe('onboarding')
  })

  test('deletes the watchlists when asked', async () => {
    const s = await setup()
    await signOut(s, tradingOf(s), { deleteUserContent: true })
    expect(kv.data.has(`oa.${PID}.watchlists`)).toBe(false)
    expect((await createProfileRepo(kv).load())?.restOrigin).toBe(ORIGIN)
  })

  test('sign-out clears the master', async () => {
    const s = await setup()
    const db = createMemoryMasterDb()
    const row = {
      symbol: 'NIFTY30DEC2624000CE',
      name: 'NIFTY',
      exchange: 'NFO',
      expiry: '30-DEC-26',
      strike: 24000,
      lotsize: 65,
      tick: 0.05,
      itype: 'CE',
      underlying: 'NIFTY',
    }
    await db.write(PID, 'NFO', '2026-11-24', async (add) => {
      await add([row])
      return 1
    })
    const trading = tradingOf(s, db)
    expect(await trading.master.hasOptions('NFO', 'NIFTY')).toBe(true)
    await signOut(s, trading, { deleteUserContent: false })
    expect(await db.loaded(PID, 'NFO')).toBeNull()
    expect(await trading.master.hasOptions('NFO', 'NIFTY')).toBeNull()
  })

  test('the screen says what stays and signs out with the switch off by default', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/account/sign-out' })
    expect(await screen.findByText(SIGN_OUT_COPY.keeps)).toBeOnTheScreen()
    expect(screen.getByTestId('sign-out-delete').props.value).toBe(false)
    await userEvent.press(screen.getByTestId('sign-out-confirm'))
    await waitFor(() => expect(useSession.getState().status).toBe('onboarding'))
    expect(kv.data.has(`oa.${PID}.watchlists`)).toBe(true)
  })
})

describe('sign out backup', () => {
  test('signout-backup shares the lists first and does not sign out', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/account/sign-out' })
    await userEvent.press(await screen.findByTestId('signout-backup'))
    await waitFor(() => expect(Sharing.shareAsync).toHaveBeenCalledTimes(1))
    const [uri, options] = jest.mocked(Sharing.shareAsync).mock.calls[0] ?? []
    expect(uri).toMatch(/^cache\/openalgo-backup-\d{8}-\d{4}\.json$/)
    expect(options).toMatchObject({ mimeType: 'application/json', dialogTitle: 'Save backup' })
    const written = (jest.requireMock('expo-file-system') as { __written: Map<string, string> })
      .__written
    expect(JSON.parse(written.get(uri ?? '') ?? '').kind).toBe('openalgo-mobile-backup')
    expect(useSession.getState().status).not.toBe('onboarding')
  })

  test('a dropped-chart note is neutral, not the red error, and the keeps copy names drawings', async () => {
    await setup()
    await kv.set(
      `oa.${PID}.chartDrawings:NSE:INFY`,
      JSON.stringify({ k: 'oac-widget:chart:drawings:NSE:INFY', v: 'x'.repeat(1_000_000) }),
    )
    await kv.set(
      `oa.${PID}.chartDrawings:NSE:TCS`,
      JSON.stringify({ k: 'oac-widget:chart:drawings:NSE:TCS', v: 'x'.repeat(1_000_000) }),
    )
    await renderRouter(ROUTES, { initialUrl: '/account/sign-out' })
    expect(SIGN_OUT_COPY.keeps).toMatch(/chart drawings/)
    await userEvent.press(await screen.findByTestId('signout-backup'))
    const note = await screen.findByTestId('signout-note')
    expect(note).toHaveTextContent(/^Chart drawings were left out/)
    expect(screen.queryByText(SIGN_OUT_COPY.backupFailed)).toBeNull()
  })

  test('a failed backup says so and leaves the sign-out button usable', async () => {
    await setup()
    jest.mocked(Sharing.shareAsync).mockRejectedValueOnce(new Error('no space'))
    await renderRouter(ROUTES, { initialUrl: '/account/sign-out' })
    await userEvent.press(await screen.findByTestId('signout-backup'))
    expect(await screen.findByText(SIGN_OUT_COPY.backupFailed)).toBeOnTheScreen()
  })
})

describe('diagnostics screen', () => {
  test('shows the capability report', async () => {
    await setup()
    await services?.caps.save({
      host: ORIGIN,
      version: '2.0.1.6',
      versionSource: 'app-info',
      endpoints: null,
      probed: {},
      fields: {},
      features: {},
      ws: { orderStream: null, ping: null, close1012: false, authDeadline: false },
      probedAt: 0,
    })
    await renderRouter(ROUTES, { initialUrl: '/account/diagnostics' })
    // folded behind its button (UX re-score 2026-12-07)
    await userEvent.press(await screen.findByTestId('diag-caps-toggle'))
    expect(await screen.findByTestId('cap-optionchainGreeks')).toHaveTextContent(/needs 2\.0\.2\.0/)
    expect(screen.getByTestId('diagnostics-copy')).toBeOnTheScreen()
  })

  test("owner 2026-11-30: an OpenAlgo Desktop's version and its gates name Desktop", async () => {
    await setup({}, { ...PROFILE, serverVersion: '1.0.11', serverProduct: 'desktop' })
    await services?.caps.save({
      host: ORIGIN,
      version: '1.0.11',
      versionSource: 'app-info',
      endpoints: null,
      probed: {},
      fields: {},
      features: {},
      ws: { orderStream: null, ping: null, close1012: true, authDeadline: true },
      probedAt: 0,
      product: 'desktop',
    })
    await renderRouter(ROUTES, { initialUrl: '/account/diagnostics' })
    expect(await screen.findByText(`${ORIGIN} (OpenAlgo Desktop 1.0.11)`)).toBeOnTheScreen()
    await userEvent.press(screen.getByTestId('diag-caps-toggle'))
    expect(screen.getByTestId('cap-optionchainGreeks')).toHaveTextContent(
      /the server is OpenAlgo Desktop 1\.0\.11/,
    )
  })

  test('shows GTT support, which one read of the GTT book settles while it is open', async () => {
    await setup(
      { 'POST /api/v1/gttorderbook': { status: 200, body: { status: 'success', data: [] } } },
      PROFILE,
      true,
    )
    useConnection.getState().set({ analyzer: 'live' })
    await services?.caps.save({
      host: ORIGIN,
      version: '2.0.1.6',
      versionSource: 'app-info',
      endpoints: null,
      probed: {},
      fields: {},
      features: {},
      ws: { orderStream: null, ping: null, close1012: false, authDeadline: false },
      probedAt: 0,
    })
    await renderRouter(ROUTES, { initialUrl: '/account/diagnostics' })
    await userEvent.press(await screen.findByTestId('diag-caps-toggle'))
    await waitFor(() =>
      expect(screen.getByTestId('cap-gtt')).toHaveTextContent(
        'on   gtt: The server serves GTT for zerodha in LIVE',
      ),
    )
    expect(calls('/gttorderbook')).toHaveLength(1)
    expect(services?.caps.get()?.features).toEqual({ 'gtt:zerodha:live': true })
  })
})

/** Answers every Alert with its button that is not Cancel: a server change's confirm. */
const confirmEveryAlert = () =>
  jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => {
    buttons?.find((b) => b.style !== 'cancel')?.onPress?.()
  })

// UX review 2026-12-07: two equal black buttons, and Save live with nothing changed
// UX review 2026-12-07: Help & about was the setup matrix alone, with no way in
describe('Help & about', () => {
  test('a contents list first, then "Using the app" with its five questions, then the setup matrix', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/help' })
    const contents = await screen.findByTestId('help-contents')
    expect(
      within(contents)
        .getAllByRole('button')
        .map((b) => b.props.accessibilityLabel),
    ).toEqual([
      'Go to Using the app',
      'Go to What works where',
      'Go to OpenAlgo on your PC',
      'Go to Device sign-in',
      'Go to Tunnels',
      'Go to About',
    ])
    const using = screen.getByTestId('help-using')
    for (const { q, a } of USING_THE_APP) {
      expect(within(using).getByText(q)).toBeOnTheScreen()
      expect(within(using).getByText(a)).toBeOnTheScreen()
    }
    expect(USING_THE_APP.map((x) => x.q)).toEqual([
      'How does this phone sign in?',
      'What does View only mean?',
      'LIVE or ANALYZE?',
      'How do I open a chart?',
      'Where do my orders go?',
    ])
    // the matrix and the disclosure stay
    expect(screen.getByTestId('help-where')).toHaveTextContent(/^What works where.*VPS installers/)
    expect(screen.getByTestId('help-disclosure')).toBeOnTheScreen()
    // in that order
    const order = screen
      .getAllByTestId(/^help-(contents|using|where|device|disclosure)$/)
      .map((n) => n.props.testID)
    expect(order).toEqual([
      'help-contents',
      'help-using',
      'help-where',
      'help-device',
      'help-disclosure',
    ])
    // never the phrase the owner retired (2026-12-04)
    expect(using).not.toHaveTextContent(/algorithmic/i)
  })

  test('a contents entry scrolls to its section', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/help' })
    const lay = (y: number) => ({ nativeEvent: { layout: { x: 0, y, width: 400, height: 300 } } })
    await fireEvent(await screen.findByTestId('help-device'), 'layout', lay(1840))
    const scrollTo = jest.spyOn(
      ScrollView.prototype as unknown as { scrollTo: () => void },
      'scrollTo',
    )
    await userEvent.press(screen.getByRole('button', { name: 'Go to Device sign-in' }))
    expect(scrollTo).toHaveBeenCalledWith({ y: 1840, animated: true })
  })
})

// UX review 2026-12-07: Copy under 200 lines, times in UTC, and "mode live" read as trading
describe('diagnostics: the screen', () => {
  test('the summary line, then Copy and Refresh, come first, before the sections', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/account/diagnostics' })
    await screen.findByTestId('diag-signin')
    const order = screen
      .getAllByTestId(
        /^(diag-summary|diagnostics-copy|diagnostics-refresh|diag-signin|diag-log-toggle)$/,
      )
      .map((n) => n.props.testID)
    expect(order).toEqual([
      'diag-summary',
      'diagnostics-copy',
      'diagnostics-refresh',
      'diag-signin',
      'diag-log-toggle',
    ])
  })

  test('the log is folded until asked for, and its times read in IST', async () => {
    await setup()
    log.info('test', 'a line to find')
    await renderRouter(ROUTES, { initialUrl: '/account/diagnostics' })
    const toggle = await screen.findByTestId('diag-log-toggle')
    expect(toggle).toHaveProp('accessibilityState', expect.objectContaining({ expanded: false }))
    expect(toggle).toHaveTextContent(/^Show/)
    expect(screen.queryByText(/a line to find/)).toBeNull()
    await userEvent.press(toggle)
    expect(screen.getByTestId('diag-log-toggle')).toHaveProp(
      'accessibilityState',
      expect.objectContaining({ expanded: true }),
    )
    expect(screen.getByText(/a line to find/)).toHaveTextContent(
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3} IST INFO \[test\] a line to find$/,
    )
    await userEvent.press(screen.getByTestId('diag-log-toggle'))
    expect(screen.queryByText(/a line to find/)).toBeNull()
  })

  // UX re-score 2026-12-07: gate names first (json404, close1012), no verdict, and a text-only Show
  test('a plain one-line verdict first; the server features folded behind a 44 dp button', async () => {
    await setup()
    await services?.caps.save({
      host: ORIGIN,
      version: '2.0.4.0',
      versionSource: 'app-info',
      endpoints: null,
      probed: {},
      fields: {},
      features: {},
      ws: { orderStream: true, ping: true, close1012: true, authDeadline: true },
      probedAt: 0,
    })
    await renderRouter(ROUTES, { initialUrl: '/account/diagnostics' })
    const summary = await screen.findByTestId('diag-summary')
    expect(summary).toHaveTextContent(/^(All checks OK|[1-9]\d* problems?: [a-z].+)$/)
    // the screen's own words, never a gate name or a close code
    expect(summary).not.toHaveTextContent(/json404|close1012|authDeadline|orderStream|_/)
    // folded: a count, and no gate names until asked for
    expect(screen.getByTestId('diag-caps-summary')).toHaveTextContent(/^\d+ of \d+ on/)
    expect(screen.queryByText(/json404|close1012/)).toBeNull()
    const toggle = screen.getByTestId('diag-caps-toggle')
    expect(toggle).toHaveProp('accessibilityState', expect.objectContaining({ expanded: false }))
    await userEvent.press(toggle)
    expect(screen.getByTestId('cap-close1012')).toBeOnTheScreen()
    await userEvent.press(screen.getByTestId('diag-caps-toggle'))
    expect(screen.queryByTestId('cap-close1012')).toBeNull()
    // both folds are 44 dp buttons that look like buttons: a fill and a border
    for (const id of ['diag-caps-toggle', 'diag-log-toggle']) {
      const style = StyleSheet.flatten(screen.getByTestId(id).props.style)
      expect(style.minHeight).toBeGreaterThanOrEqual(44)
      expect(style.minWidth).toBeGreaterThanOrEqual(44)
      expect(style.backgroundColor).toBeDefined()
      expect(style.borderWidth).toBeGreaterThan(0)
      expect(screen.getByTestId(id)).toHaveProp('accessibilityRole', 'button')
    }
  })

  test('the live feed line names the feed setting "feed:", never a "mode" that reads as trading', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/account/diagnostics' })
    const feed = await screen.findByTestId('diag-feed')
    expect(feed).toHaveTextContent(/, feed: live$/)
    expect(feed).not.toHaveTextContent(/mode/)
  })
})

describe('server settings: what it shows and asks', () => {
  const NEW = 'https://algo2.example.com'

  test('Save waits for an address that differs from the one in use', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/account/server' })
    const save = await screen.findByTestId('server-save')
    expect(save).toBeDisabled()
    // the same address, written another way, is no change
    await fireEvent.changeText(screen.getByTestId('server-url'), `${ORIGIN}/`)
    expect(screen.getByTestId('server-save')).toBeDisabled()
    await fireEvent.changeText(screen.getByTestId('server-url'), NEW)
    expect(screen.getByTestId('server-save')).toBeEnabled()
  })

  test('a change asks first, naming the new host; Cancel checks and changes nothing', async () => {
    await setup()
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
    await renderRouter(ROUTES, { initialUrl: '/account/server' })
    await fireEvent.changeText(await screen.findByTestId('server-url'), NEW)
    await userEvent.press(screen.getByTestId('server-save'))
    expect(alert).toHaveBeenCalledTimes(1)
    const [title, body, buttons] = alert.mock.calls[0] ?? []
    expect(title).toBe('Change the server to algo2.example.com?')
    expect(body).toBe(
      "The app checks the new address and moves this phone's sign-in there. Your watchlists stay.",
    )
    expect((buttons ?? []).map((b) => b.text)).toEqual(['Cancel', 'Change server'])
    await act(async () => buttons?.[0]?.onPress?.())
    expect(kit.readDiscovery).not.toHaveBeenCalled()
    expect(auth.control.moveTo).not.toHaveBeenCalled()
    expect(fetchFake.calls.some((c) => c.url.startsWith(NEW))).toBe(false)
    expect((await createProfileRepo(kv).load())?.restOrigin).toBe(ORIGIN)
    // and Change server goes on to check it
    await userEvent.press(screen.getByTestId('server-save'))
    await act(async () => (alert.mock.calls[1]?.[2] ?? [])[1]?.onPress?.())
    await waitFor(() => expect(kit.readDiscovery).toHaveBeenCalledWith(NEW))
  })

  test('Test live feed is the secondary button, under the primary Save', async () => {
    const { c } = buildTheme('dark')
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/account/server' })
    expect(await screen.findByTestId('feed-test')).toHaveStyle({ backgroundColor: c.secondary })
    // read once Save is live: a disabled button in dark dims its fill (UX re-score 2026-12-07)
    await fireEvent.changeText(screen.getByTestId('server-url'), 'https://algo2.example.com')
    expect(screen.getByTestId('server-save')).toHaveStyle({ backgroundColor: c.primary })
  })

  test('a summary at the top: the server and its version, the live feed now, and the encryption', async () => {
    await setup()
    useConnection.getState().set({ feed: 'live', transport: 'https' })
    await renderRouter(ROUTES, { initialUrl: '/account/server' })
    const status = await screen.findByTestId('server-status')
    expect(status).toHaveTextContent('Serveralgo.example.com · OpenAlgo 2.0.3.7', { exact: false })
    expect(screen.getByTestId('server-status-feed')).toHaveTextContent('Streaming')
    expect(screen.getByTestId('server-status-transport')).toHaveTextContent('Encrypted (https)')
    await act(async () => useConnection.getState().set({ feed: 'polling', transport: 'http' }))
    expect(screen.getByTestId('server-status-feed')).toHaveTextContent(
      'Polling: prices refresh every few seconds',
    )
    expect(screen.getByTestId('server-status-transport')).toHaveTextContent('Not encrypted (http)')
  })
})

describe('server settings', () => {
  beforeEach(() => {
    confirmEveryAlert()
  })
  test('a new URL keeps the id, watchlist and sign-in, and stores the probe it ran', async () => {
    // the old server was a tunnel: polling, with a live-feed retry a moment ago
    await setup({}, { ...PROFILE, feedMode: 'polling', lastFeedRetryAt: T0 })
    const NEW = 'https://algo2.example.com'
    const tokens = secureKV.data.get(`oa.${PID}.device`)
    await services?.storage.setJSON('caps', { stale: true })
    await renderRouter(ROUTES, { initialUrl: '/account/server' })
    await fireEvent.changeText(await screen.findByTestId('server-url'), NEW)
    await userEvent.press(screen.getByTestId('server-save'))
    await waitFor(async () => expect((await createProfileRepo(kv).load())?.restOrigin).toBe(NEW))
    const saved = await createProfileRepo(kv).load()
    expect(saved?.id).toBe(PID)
    expect(kv.data.has(`oa.${PID}.watchlists`)).toBe(true)
    expect(secureKV.data.get(`oa.${PID}.device`)).toBe(tokens)
    expect(kv.data.has(`oa.${PID}.hasDevice`)).toBe(true)
    // the new server's feed is tried afresh: live, with no retry clock from the old one
    expect(saved).toMatchObject({
      wsUrl: 'wss://algo2.example.com/ws',
      feedMode: 'live',
      lastFeedRetryAt: null,
      serverVersion: '2.0.3.7',
    })
    // the probe just run is kept, so the next start does not probe the new server again
    const caps = JSON.parse(kv.data.get(`oa.${PID}.caps`) ?? '{}')
    expect(caps).toMatchObject({ host: NEW, version: '2.0.3.7' })
    await waitFor(() => expect(useSession.getState().status).toBe('ready'))
    const probes = () => fetchFake.calls.filter((c) => c.url.endsWith('/swagger.json')).length
    const before = probes()
    const next = createServices(saved as ServerProfile, mockDeps)
    try {
      await next.lifecycle.coldStart()
      expect(probes()).toBe(before)
    } finally {
      disposeServices(next)
    }
  })

  test('a server below the floor with no discovery: "Update OpenAlgo to {floor} or later" with its version, then the steps; nothing changes', async () => {
    await setup({
      'GET /auth/app-info': { status: 200, body: { status: 'success', version: '2.0.2.9' } },
    })
    kit.readDiscovery.mockResolvedValueOnce({ kind: 'absent' })
    await renderRouter(ROUTES, { initialUrl: '/account/server' })
    await fireEvent.changeText(await screen.findByTestId('server-url'), 'https://algo2.example.com')
    await userEvent.press(screen.getByTestId('server-save'))
    expect(
      await screen.findByText(
        `Update OpenAlgo to ${MIN_SERVER_VERSION} or later. This address runs OpenAlgo 2.0.2.9.`,
      ),
    ).toBeOnTheScreen()
    expect(screen.getByText(COPY.tooOldNative)).toBeOnTheScreen()
    expect(screen.getByText(COPY.tooOldDocker)).toBeOnTheScreen()
    expect(kit.readDiscovery).toHaveBeenCalledTimes(1)
    expect(auth.control.moveTo).not.toHaveBeenCalled()
    expect((await createProfileRepo(kv).load())?.restOrigin).toBe(ORIGIN)
  })

  test('a server that names no version and shows no 2.0.3.0 marker or discovery is too old too', async () => {
    await setup({
      'GET /auth/app-info': { status: 404, contentType: 'text/html', body: '<html></html>' },
      'GET /api/v1/swagger.json': { status: 200, body: { paths: { '/funds/': {} } } },
    })
    kit.readDiscovery.mockResolvedValueOnce({ kind: 'absent' })
    await renderRouter(ROUTES, { initialUrl: '/account/server' })
    await fireEvent.changeText(await screen.findByTestId('server-url'), 'https://algo2.example.com')
    await userEvent.press(screen.getByTestId('server-save'))
    expect(
      await screen.findByText(
        `Update OpenAlgo to ${MIN_SERVER_VERSION} or later. This address does not say which OpenAlgo it runs.`,
      ),
    ).toBeOnTheScreen()
    expect((await createProfileRepo(kv).load())?.restOrigin).toBe(ORIGIN)
  })

  test('ws:// to a public host shows the cleartext_public error and opens no socket', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/account/server' })
    await fireEvent.changeText(await screen.findByTestId('feed-url'), 'ws://feed.example.net/ws')
    await userEvent.press(screen.getByTestId('feed-test'))
    expect(
      await screen.findByText(
        'This address needs https. http is allowed only on your home network.',
      ),
    ).toBeOnTheScreen()
    expect(sockets.sockets).toHaveLength(0)
  })

  test('a different feed host needs the confirm, then the test authenticates with the token and saves', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/account/server' })
    await fireEvent.changeText(await screen.findByTestId('feed-url'), 'wss://feed.example.net/ws')
    await userEvent.press(screen.getByTestId('feed-test'))
    expect(
      screen.getByText(
        'The live feed is on feed.example.net, not algo.example.com. Your sign-in will be sent there. Continue?',
      ),
    ).toBeOnTheScreen()
    expect(sockets.sockets).toHaveLength(0)
    await userEvent.press(screen.getByTestId('feed-host-continue'))
    await waitFor(() => expect(sockets.sockets.length).toBeGreaterThan(0))
    const ws = sockets.sockets[0] as NonNullable<(typeof sockets.sockets)[0]>
    expect(ws.url).toBe('wss://feed.example.net/ws')
    await act(async () => {
      ws.serverOpen()
      ws.serverSend(AUTH_OK)
      ws.serverSend(PONG)
    })
    expect(await screen.findByText(COPY.feedLive)).toBeOnTheScreen()
    expect((await createProfileRepo(kv).load())?.wsUrl).toBe('wss://feed.example.net/ws')
    // the frame carried the access token and no key
    expect(ws.frames()[0]).toEqual({ action: 'authenticate', access_token: seed.accessToken })
    for (const s of sockets.sockets) expect(s.sent.join('\n')).not.toMatch(/api_?key/i)
  })
})

describe('the update banner over the tabs', () => {
  test.each([
    ['github', true],
    ['play', false],
  ] as const)('a stored newer release in the %s build: banner %p', async (d, shown) => {
    usePrefs.setState({ updateCheck: true })
    await setup({}, PROFILE, true)
    await storeNewerRelease()
    const check = jest.spyOn(updateModule, 'checkForUpdate')
    await asBuild(d, async () => {
      await renderRouter(ROUTES, { initialUrl: '/watch' })
      expect(await screen.findByText('watchlist')).toBeOnTheScreen()
      if (shown) {
        expect(await screen.findByTestId('update-banner')).toHaveTextContent(
          'Version 99.0.0 is availableViewDismiss',
        )
      } else {
        await waitFor(() => expect(screen.getByTestId('mode-badge')).toHaveTextContent('LIVE'))
        expect(screen.queryByTestId('update-banner')).toBeNull()
        expect(check).not.toHaveBeenCalled()
      }
    })
    // nothing reached GitHub: the stored check is a day fresh, and Play never asks
    expect(fetchFake.calls.filter((c) => c.url.includes('github'))).toEqual([])
  })
})

describe('the tab bar and its pinned header (UX review 2026-12-07)', () => {
  // the tests render without a provider: the dark theme, where the review found them faint
  const { c, ui } = buildTheme('dark')

  test('all five tabs show their label always, as Kite does, in colours that read in the theme', async () => {
    usePrefs.setState({ updateCheck: false })
    await setup({}, PROFILE, true)
    await renderRouter(ROUTES, { initialUrl: '/watch' })
    expect(await screen.findByText('watchlist')).toBeOnTheScreen()
    const bar = mockTabBar.props as Record<string, unknown>
    expect(bar.labelVisibilityMode).toBe('labeled')
    expect(bar.iconColor).toEqual({ default: ui.tabInactive, selected: ui.tabActive })
    expect(bar.labelStyle).toEqual({
      default: expect.objectContaining({ color: ui.tabInactive }),
      selected: expect.objectContaining({ color: ui.tabActive }),
    })
    expect(bar.indicatorColor).toBe(ui.tabPill)
    expect(bar.backgroundColor).toBe(c.background)
  })

  test('the pinned badges sit on a solid background over a hairline, so a heading scrolls under an edge, not under the chips', async () => {
    usePrefs.setState({ updateCheck: false })
    await setup({}, PROFILE, true)
    await renderRouter(ROUTES, { initialUrl: '/watch' })
    const header = await screen.findByTestId('tabs-header')
    expect(header).toContainElement(await screen.findByTestId('mode-badge'))
    expect(StyleSheet.flatten(header.props.style)).toMatchObject({
      backgroundColor: c.background,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: ui.divider,
    })
  })
})

describe('view only (design 8.5)', () => {
  test('the tabs header shows badge-view-only while the sign-in is view only, before the mode', async () => {
    usePrefs.setState({ updateCheck: false })
    await setup({}, PROFILE, true)
    await renderRouter(ROUTES, { initialUrl: '/watch' })
    expect(await screen.findByText('watchlist')).toBeOnTheScreen()
    await waitFor(() => expect(screen.getByTestId('mode-badge')).toHaveTextContent('LIVE'))
    expect(screen.queryByTestId('badge-view-only')).toBeNull()

    await act(async () =>
      auth.set(deviceState({ viewOnly: true, device: { ...PIXEL, scopes: ['read:market'] } })),
    )
    expect(screen.getByTestId('badge-view-only')).toHaveTextContent('View only')
    const order = screen.getAllByTestId(/^(badge-|mode-badge)/).map((n) => n.props.testID)
    expect(order).toEqual(['badge-view-only', 'mode-badge'])
    // one LIVE badge on the screen (ux-bar G16)
    expect(screen.getAllByText('LIVE')).toHaveLength(1)

    await act(async () => auth.set(deviceState()))
    expect(screen.queryByTestId('badge-view-only')).toBeNull()
  })
})

const UNKNOWN: DeviceAvailability = {
  kind: 'unknown',
  error: new ApiError({ kind: 'Network', status: 0, endpoint: 'probe' }),
}
const textOf = (id: string) => {
  const n = screen.getByTestId(id)
  return (n.props.children ?? '').toString()
}

describe('sign-in group (design 12.1)', () => {
  test('This device, its name, its permissions in the app order and the date', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/' })
    const group = await screen.findByTestId('account-signin')
    expect(group).toHaveTextContent(/^Sign-in/)
    // its lines and its row sit together in the section's ruled rows as every Account section's
    // do (the v3 boards), the micro label 8 dp over them
    expect(StyleSheet.flatten(group.props.style)).toMatchObject({ gap: 8 })
    const rows = screen.getByTestId('account-signin-rows')
    expect(rows).toContainElement(screen.getByTestId('account-signin-info'))
    expect(rows).toContainElement(screen.getByTestId('device-sign-out'))
    expect(textOf('account-signin-method')).toBe('This device')
    expect(textOf('account-device-name')).toBe("'Pixel 8'")
    expect(textOf('account-device-scopes')).toBe('Permissions: Market data · Account · Trading')
    // T0 is 09:30 IST on 24 Nov
    expect(textOf('account-device-since')).toBe('Signed in 24 Nov 2026')
    expect(screen.queryByTestId('account-device-viewonly')).toBeNull()
    // the device id is never shown (design 12.1)
    expect(screen.queryByText(/dev-0f3a9c/)).toBeNull()
    expect(screen.getByTestId('account-screen')).not.toHaveTextContent(/dev-0f3a9c/)
  })

  test('its one action is "Sign out of this device": no key row, no offer, no check', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/' })
    const out = await screen.findByTestId('device-sign-out')
    expect(out).toHaveTextContent('Sign out of this device')
    for (const id of [
      'link-key',
      'link-use-key',
      'link-device-signin',
      'account-device-offer',
      'account-device-check',
      'sign-out',
    ]) {
      expect(screen.queryByTestId(id)).toBeNull()
    }
    expect(screen.getByTestId('account-signin')).not.toHaveTextContent(/api key/i)
    await userEvent.press(out)
    expect(screen).toHavePathname('/account/sign-out')
  })

  // design 6: no 0.1.0 profile exists, so nothing is offered whatever discovery last said
  test.each([ON, UNKNOWN, { kind: 'absent' } as DeviceAvailability])(
    'no migration card and no "Check again" while discovery reads %o',
    async (availability) => {
      await setup({}, PROFILE, false, deviceState({ availability }))
      await renderRouter(ROUTES, { initialUrl: '/' })
      await screen.findByTestId('account-signin')
      await act(async () => {})
      expect(screen.queryByTestId('account-device-offer')).toBeNull()
      expect(screen.queryByTestId('account-device-check')).toBeNull()
      expect(auth.control.refreshAvailability).not.toHaveBeenCalled()
      // nor is a stored "Not now" ever read
      expect(kv.data.has(`oa.${PID}.deviceOfferDismissed`)).toBe(false)
    },
  )

  test('before the sign-in record is read: This device and the sign-out row only', async () => {
    await setup({}, PROFILE, false, deviceState({ device: null }))
    await renderRouter(ROUTES, { initialUrl: '/' })
    await screen.findByTestId('account-signin')
    expect(textOf('account-signin-method')).toBe('This device')
    expect(screen.queryByTestId('account-device-name')).toBeNull()
    expect(screen.getByTestId('device-sign-out')).toBeOnTheScreen()
  })

  test('the sign-in date is the IST calendar day', async () => {
    // 20:00 UTC on 27 Nov is 01:30 IST on 28 Nov
    const late = { ...PIXEL, signedInAt: Date.UTC(2026, 10, 27, 20, 0) }
    await setup({}, PROFILE, false, deviceState({ device: late }))
    await renderRouter(ROUTES, { initialUrl: '/' })
    expect(await screen.findByTestId('account-device-since')).toHaveTextContent(
      'Signed in 28 Nov 2026',
    )
  })

  test('a view-only device says why and what to do, and lists only what it was given', async () => {
    const watching = { ...PIXEL, scopes: ['read:account', 'read:market'] as const }
    await setup({}, PROFILE, false, deviceState({ viewOnly: true, device: watching }))
    await renderRouter(ROUTES, { initialUrl: '/' })
    // the sentence a refused order shows (design 8.3's NotPermitted copy, cited by 8.5 and 12.1)
    expect(await screen.findByTestId('account-device-viewonly')).toHaveTextContent(
      'This phone was signed in without Trading. To trade here, sign out of this device and sign in again with Trading ticked.',
    )
    expect(textOf('account-device-scopes')).toBe('Permissions: Market data · Account')
  })

  test('the dense rows wrap at font scale 1.3 instead of clipping (ux-bar G9)', async () => {
    await setup({}, PROFILE, false, deviceState({ viewOnly: true }))
    await renderRouter(ROUTES, { initialUrl: '/' })
    await screen.findByTestId('account-signin')
    for (const id of [
      'account-signin-method',
      'account-device-name',
      'account-device-scopes',
      'account-device-since',
      'account-device-viewonly',
    ]) {
      const t = screen.getByTestId(id)
      expect([id, t.props.maxFontSizeMultiplier, t.props.numberOfLines]).toEqual([
        id,
        1.3,
        undefined,
      ])
    }
  })
})

describe('trading mode (design 8.5)', () => {
  test('no switch: the device line says where to switch it, and the mode line stays', async () => {
    await setup({}, PROFILE, true)
    await renderRouter(ROUTES, { initialUrl: '/' })
    expect(await screen.findByTestId('analyzer-device')).toHaveTextContent(
      'On a signed-in device, switch LIVE and ANALYZE on the OpenAlgo web.',
    )
    expect(screen.queryByTestId('analyzer-toggle')).toBeNull()
    expect(screen.queryByRole('switch', { name: 'Analyzer (sandbox) mode' })).toBeNull()
    // the server's mode is still read and shown
    await waitFor(() => expect(calls('/analyzer')).toHaveLength(1))
    expect(screen.getByText('LIVE')).toBeOnTheScreen()
    // and nothing can switch it from here
    expect(calls('/analyzer/toggle')).toHaveLength(0)
  })
})

describe('sign out of this device (design 12.4)', () => {
  const DEVICE_LINE =
    'Signs this phone out on OpenAlgo too: it leaves Connected devices, and its live feed stops.'
  const FAILED =
    "Could not reach OpenAlgo to sign this phone out there. It will be signed out on this phone only; remove 'Pixel 8' on the OpenAlgo web's Connected devices page."

  test('the screen says it ends the sign-in on OpenAlgo, and nothing about a key', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/account/sign-out' })
    expect(await screen.findByText(DEVICE_LINE)).toBeOnTheScreen()
    expect(screen.getByText(SIGN_OUT_COPY.keeps)).toBeOnTheScreen()
    expect(screen.queryByText(/regenerat|api key/i)).toBeNull()
    // the backup-first offer stays
    expect(screen.getByTestId('signout-backup')).toBeOnTheScreen()
  })

  test('confirm revokes at the server, then signs out here: revokeAtServer before wipe', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/account/sign-out' })
    await userEvent.press(await screen.findByTestId('sign-out-confirm'))
    await waitFor(() => expect(useSession.getState().status).toBe('onboarding'))
    expect(auth.order).toEqual(['revokeAtServer', 'wipe'])
    // the tokens and the marker are gone from the phone; the profile and watchlists stay
    expect(secureKV.data.has(`oa.${PID}.device`)).toBe(false)
    expect(kv.data.has(`oa.${PID}.hasDevice`)).toBe(false)
    expect(kv.data.has(`oa.${PID}.watchlists`)).toBe(true)
    expect((await createProfileRepo(kv).load())?.id).toBe(PID)
    expect(screen.queryByTestId('signout-revoke-failed')).toBeNull()
  })

  test('an unreachable server asks first; "Sign out on this phone" then signs out here only', async () => {
    await setup()
    auth.control.revokeAtServer.mockImplementationOnce(async () => {
      auth.order.push('revokeAtServer')
      return 'unreachable'
    })
    await renderRouter(ROUTES, { initialUrl: '/account/sign-out' })
    await fireEvent(await screen.findByTestId('sign-out-delete'), 'valueChange', true)
    await userEvent.press(screen.getByTestId('sign-out-confirm'))
    expect(await screen.findByTestId('signout-revoke-failed')).toHaveTextContent(FAILED)
    // nothing is wiped until the user says so
    expect(auth.order).toEqual(['revokeAtServer'])
    expect(useSession.getState().status).toBe('ready')
    expect(screen.queryByTestId('sign-out-confirm')).toBeNull()

    const anyway = screen.getByTestId('signout-anyway')
    expect(anyway).toHaveTextContent('Sign out on this phone')
    await userEvent.press(anyway)
    await waitFor(() => expect(useSession.getState().status).toBe('onboarding'))
    // the revoke is not sent again, and the delete choice still holds
    expect(auth.order).toEqual(['revokeAtServer', 'wipe'])
    expect(kv.data.has(`oa.${PID}.watchlists`)).toBe(false)
    expect(secureKV.data.has(`oa.${PID}.device`)).toBe(false)
  })

  test('left after an unreachable revoke, the screen gives the quietened sign-in back', async () => {
    const s = await setup()
    const cancel = jest.spyOn(s.lifecycle, 'cancelSignOut')
    auth.control.revokeAtServer.mockImplementationOnce(async () => 'unreachable')
    await renderRouter(ROUTES, { initialUrl: '/' })
    await userEvent.press(await screen.findByTestId('device-sign-out'))
    await userEvent.press(await screen.findByTestId('sign-out-confirm'))
    expect(await screen.findByTestId('signout-revoke-failed')).toBeOnTheScreen()
    // while the choice is open the sign-in stays quiet
    expect(cancel).not.toHaveBeenCalled()
    await act(async () => router.back())
    expect(await screen.findByTestId('device-sign-out')).toBeOnTheScreen()
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(auth.control.wipe).not.toHaveBeenCalled()
  })

  test('left without a revoke, or after signing out here, the screen gives nothing back', async () => {
    const s = await setup()
    const cancel = jest.spyOn(s.lifecycle, 'cancelSignOut')
    await renderRouter(ROUTES, { initialUrl: '/' })
    await userEvent.press(await screen.findByTestId('device-sign-out'))
    await screen.findByTestId('sign-out-confirm')
    await act(async () => router.back())
    expect(await screen.findByTestId('device-sign-out')).toBeOnTheScreen()
    await userEvent.press(screen.getByTestId('device-sign-out'))
    await userEvent.press(await screen.findByTestId('sign-out-confirm'))
    await waitFor(() => expect(useSession.getState().status).toBe('onboarding'))
    expect(cancel).not.toHaveBeenCalled()
  })

  test('a revoke that throws is treated as unreachable: asked, never a silent local sign-out', async () => {
    await setup()
    auth.control.revokeAtServer.mockRejectedValueOnce(new Error('boom'))
    await renderRouter(ROUTES, { initialUrl: '/account/sign-out' })
    await userEvent.press(await screen.findByTestId('sign-out-confirm'))
    expect(await screen.findByTestId('signout-revoke-failed')).toBeOnTheScreen()
    expect(auth.control.wipe).not.toHaveBeenCalled()
  })

  test("signOut ends the sign-in through the control it is given, else the container's own", async () => {
    const s = await setup()
    const own = jest.spyOn(s.auth, 'wipe')
    const wipe = jest.fn(async () => {})
    await signOut(s, tradingOf(s), { deleteUserContent: false }, { wipe })
    expect(wipe).toHaveBeenCalledTimes(1)
    expect(own).not.toHaveBeenCalled()
    expect(useSession.getState().status).toBe('onboarding')

    const next = await setup()
    const nextOwn = jest.spyOn(next.auth, 'wipe')
    await signOut(next, tradingOf(next), { deleteUserContent: false })
    expect(nextOwn).toHaveBeenCalledTimes(1)
  })
})

describe('server settings with a sign-in (design 12.5, device-only design 3)', () => {
  beforeEach(() => {
    confirmEveryAlert()
  })
  const NEW = 'https://algo2.example.com'
  const NOT_THIS =
    'This address is a different OpenAlgo server, or it does not know this phone. Check the address.'
  const NO_DEVICE = `This address does not offer device sign-in (it is turned off there, or its OpenAlgo is older than ${MIN_SERVER_VERSION}). Use the address you signed in with.`

  /** Types the new address and saves it. */
  async function saveNew() {
    await renderRouter(ROUTES, { initialUrl: '/account/server' })
    await fireEvent.changeText(await screen.findByTestId('server-url'), NEW)
    await userEvent.press(screen.getByTestId('server-save'))
  }
  const probedNew = () => fetchFake.calls.some((c) => c.url === `${NEW}/auth/app-info`)

  test('the server step runs first, then discovery there, then moveTo; an ok address is saved', async () => {
    await setup()
    let probedFirst = false
    kit.readDiscovery.mockImplementationOnce(async (origin) => {
      probedFirst = probedNew()
      auth.order.push(`discovery ${origin}`)
      return onAt(origin)
    })
    auth.control.moveTo.mockImplementationOnce(async (origin) => {
      auth.order.push(`moveTo ${origin}`)
      return 'ok'
    })
    await saveNew()
    await waitFor(async () => expect((await createProfileRepo(kv).load())?.restOrigin).toBe(NEW))
    expect(probedFirst).toBe(true)
    expect(auth.order).toEqual([`discovery ${NEW}`, `moveTo ${NEW}`])
    await waitFor(() => expect(useSession.getState().status).toBe('ready'))
    // the probe and discovery are keyless: no token and no key went to the new address
    for (const c of fetchFake.calls.filter((c) => c.url.startsWith(NEW))) {
      expect(c.headers.authorization).toBeUndefined()
      expect(JSON.stringify(c.body ?? {})).not.toMatch(/api_?key/i)
    }
  })

  test('owner 2026-11-29: an address on 2.0.3.6 whose device sign-in is on is moved to', async () => {
    await setup({
      'GET /auth/app-info': { status: 200, body: { status: 'success', version: '2.0.3.6' } },
    })
    auth.control.moveTo.mockResolvedValueOnce('ok')
    await saveNew()
    await waitFor(async () => expect((await createProfileRepo(kv).load())?.restOrigin).toBe(NEW))
    expect(auth.control.moveTo).toHaveBeenCalledWith(NEW)
    expect(screen.queryByText(new RegExp(`Update OpenAlgo to ${MIN_SERVER_VERSION}`))).toBeNull()
  })

  test.each<[string, DeviceAvailability]>([
    ['turned off', { kind: 'off', reason: 'turned_off' }],
    ['not ready', { kind: 'off', reason: 'server_not_ready' }],
    ['off for another reason', { kind: 'off', reason: 'other' }],
    ['absent at a known version', { kind: 'absent' }],
    ['newer than the app', { kind: 'unusable', reason: 'version' }],
    ['links elsewhere', { kind: 'unusable', reason: 'address_mismatch' }],
    ['no scopes', { kind: 'unusable', reason: 'scopes' }],
  ])('discovery %s: server-no-device, no moveTo, nothing saved', async (_, availability) => {
    await setup()
    kit.readDiscovery.mockResolvedValueOnce(availability)
    await saveNew()
    expect(await screen.findByTestId('server-no-device')).toHaveTextContent(NO_DEVICE)
    expect(auth.control.moveTo).not.toHaveBeenCalled()
    expect((await createProfileRepo(kv).load())?.restOrigin).toBe(ORIGIN)
    expect(screen.queryByText(/api key/i)).toBeNull()
  })

  // Owner 2026-11-30: OpenAlgo Desktop answers as OpenAlgo does, numbered 1.0.x, without device
  // sign-in yet: never web's floor or update steps, and nothing is saved.
  const DESKTOP = {
    'GET /auth/app-info': { status: 200, body: { status: 'success', version: '1.0.11' } },
  }

  test('a new address that is OpenAlgo Desktop without device sign-in says so, with the browser address', async () => {
    await setup(DESKTOP)
    kit.readDiscovery.mockResolvedValueOnce({ kind: 'absent' })
    await saveNew()
    expect(
      await screen.findByText(
        'OpenAlgo Desktop does not offer device sign-in yet. This server runs OpenAlgo Desktop 1.0.11. OpenAlgo Mobile signs in only with device sign-in, which is coming in an OpenAlgo Desktop update.',
      ),
    ).toBeOnTheScreen()
    expect(
      screen.getByText(
        `Until then, open ${NEW} in this phone's browser for the full OpenAlgo screens.`,
      ),
    ).toBeOnTheScreen()
    expect(screen.queryByText(/Update OpenAlgo to|install\/update\.sh|docker pull/)).toBeNull()
    // the floor is named nowhere; the summary's line is the server in use, which runs it
    const floor = new RegExp(MIN_SERVER_VERSION.replace(/\./g, '\\.'))
    expect(
      screen.queryAllByText(floor).filter((n) => n.props.testID !== 'server-status-server'),
    ).toEqual([])
    expect(auth.control.moveTo).not.toHaveBeenCalled()
    expect((await createProfileRepo(kv).load())?.restOrigin).toBe(ORIGIN)
  })

  test("a Desktop address whose device sign-in is off: server-no-device in Desktop's words", async () => {
    await setup(DESKTOP)
    kit.readDiscovery.mockResolvedValueOnce({ kind: 'off', reason: 'turned_off' })
    await saveNew()
    expect(await screen.findByTestId('server-no-device')).toHaveTextContent(
      'This address does not offer device sign-in (it is turned off there, or this OpenAlgo Desktop has none yet). Use the address you signed in with.',
    )
    expect(auth.control.moveTo).not.toHaveBeenCalled()
  })

  test('no answer from discovery reads as unreachable; a ban there shows the ban copy', async () => {
    await setup()
    kit.readDiscovery.mockResolvedValueOnce(UNKNOWN)
    await saveNew()
    expect(await screen.findByText(COPY.unreachable)).toBeOnTheScreen()
    expect(screen.queryByTestId('server-no-device')).toBeNull()

    kit.readDiscovery.mockResolvedValueOnce({
      kind: 'unknown',
      error: new ApiError({ kind: 'IpBanned', status: 403, endpoint: 'discovery' }),
    })
    await userEvent.press(screen.getByTestId('server-save'))
    expect(await screen.findByText(/banned your IP address/)).toBeOnTheScreen()
    expect(auth.control.moveTo).not.toHaveBeenCalled()
    expect((await createProfileRepo(kv).load())?.restOrigin).toBe(ORIGIN)
  })

  test.each([
    ['not_this_server', 'server-not-this', NOT_THIS],
    ['no_device_sign_in', 'server-no-device', NO_DEVICE],
  ] as const)('%s is refused with %s, and nothing is saved', async (answer, id, text) => {
    await setup()
    auth.control.moveTo.mockResolvedValueOnce(answer)
    const status = jest.fn()
    const unsub = useSession.subscribe((st) => status(st.status))
    try {
      await saveNew()
      expect(await screen.findByTestId(id)).toHaveTextContent(text)
      expect((await createProfileRepo(kv).load())?.restOrigin).toBe(ORIGIN)
      expect(kv.data.get(`oa.${PID}.caps`)).toBeUndefined()
      // no restart of the app group
      expect(status).not.toHaveBeenCalled()
    } finally {
      unsub()
    }
    // a new address clears it
    await fireEvent.changeText(screen.getByTestId('server-url'), ORIGIN)
    expect(screen.queryByTestId(id)).toBeNull()
  })

  test('an unreachable new address reads as today, and is not saved', async () => {
    await setup()
    auth.control.moveTo.mockResolvedValueOnce('unreachable')
    await saveNew()
    expect(await screen.findByText(COPY.unreachable)).toBeOnTheScreen()
    expect((await createProfileRepo(kv).load())?.restOrigin).toBe(ORIGIN)
  })

  test('a moveTo that throws says something went wrong, and is not saved', async () => {
    await setup()
    auth.control.moveTo.mockRejectedValueOnce(new Error('boom'))
    await saveNew()
    expect(await screen.findByText(COPY.failed)).toBeOnTheScreen()
    expect((await createProfileRepo(kv).load())?.restOrigin).toBe(ORIGIN)
  })

  test.each([
    [{ ok: true, broker: 'zerodha', ping: true }, 'live'],
    [{ ok: false, reason: 'broker_error' }, 'live'],
    [{ ok: false, reason: 'auth_error' }, 'polling'],
    [{ ok: false, reason: 'timeout' }, 'polling'],
  ] as const)('the feed is tested through auth.testFeed: %o saves %s', async (r, mode) => {
    await setup()
    let socketsDuringTest = -1
    auth.control.testFeed.mockImplementationOnce(async () => {
      socketsDuringTest = sockets.sockets.length
      return r
    })
    await renderRouter(ROUTES, { initialUrl: '/account/server' })
    await fireEvent.changeText(await screen.findByTestId('feed-url'), 'wss://algo.example.com/ws2')
    await userEvent.press(screen.getByTestId('feed-test'))
    await waitFor(async () =>
      expect((await createProfileRepo(kv).load())?.wsUrl).toBe('wss://algo.example.com/ws2'),
    )
    expect(auth.control.testFeed).toHaveBeenCalledWith('wss://algo.example.com/ws2')
    // the control tests with the sign-in: the screen ran no handshake of its own (a socket after
    // it is the feed restarting on the saved address)
    expect(socketsDuringTest).toBe(0)
    expect(sockets.sockets.flatMap((ws) => ws.sent)).toEqual([])
    expect((await createProfileRepo(kv).load())?.feedMode).toBe(mode)
    if (mode === 'live') expect(await screen.findByText(COPY.feedLive)).toBeOnTheScreen()
    else expect(await screen.findByText(COPY.feedFailed)).toBeOnTheScreen()
  })

  test('a different feed host is told its sign-in goes there, never an API key', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/account/server' })
    await fireEvent.changeText(await screen.findByTestId('feed-url'), 'wss://feed.example.net/ws')
    await userEvent.press(screen.getByTestId('feed-test'))
    expect(
      screen.getByText(
        'The live feed is on feed.example.net, not algo.example.com. Your sign-in will be sent there. Continue?',
      ),
    ).toBeOnTheScreen()
    expect(screen.queryByText(/Your API key will be sent there/)).toBeNull()
    expect(auth.control.testFeed).not.toHaveBeenCalled()
  })
})

describe('lost phone (design 12.6, device-only design 4.2)', () => {
  test('one step, on the web, that leaves the API key alone; then the password note', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/account/lost-phone' })
    expect(await screen.findByTestId('lost-step-1')).toHaveTextContent(
      "On the OpenAlgo web, open Connected devices and sign out 'Pixel 8'. It stops at once, live feed included. Your API key and other apps are not affected.",
      { exact: false },
    )
    expect(screen.queryByTestId('lost-step-2')).toBeNull()
    expect(screen.getByTestId('lost-password')).toHaveTextContent(
      'No web access to hand? Changing your OpenAlgo password also signs out every device.',
    )
    // no key steps: nothing to regenerate, and never the web's "Sign out all devices", which
    // also ends Remote MCP's tokens (design 11)
    expect(screen.queryByText(/regenerate/i)).toBeNull()
    expect(screen.queryByText(/Device sign-in avoids this/)).toBeNull()
    expect(screen.getByTestId('lost-step-1')).not.toHaveTextContent(/all devices/i)
  })

  // UX review 2026-12-07: the steps named the page; now the phone opens it, and copies the name
  test("a button opens the web's Connected devices page at this server, in the browser", async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/account/lost-phone' })
    const open = await screen.findByTestId('lost-open-devices')
    expect(open).toHaveProp('accessibilityRole', 'link')
    // the address it opens, under its name
    expect(open).toHaveTextContent(`Open Connected devices${ORIGIN}/devices`)
    jest.mocked(Linking.openURL).mockClear()
    await userEvent.press(open)
    expect(jest.mocked(Linking.openURL).mock.calls).toEqual([[`${ORIGIN}/devices`]])
    // the app stays where it was
    expect(screen).toHavePathname('/account/lost-phone')
  })

  test("Copy device name puts this phone's name on the clipboard, to find it in the list", async () => {
    const clipboard: { setStringAsync: jest.Mock } = jest.requireMock('expo-clipboard')
    clipboard.setStringAsync.mockClear()
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/account/lost-phone' })
    await userEvent.press(await screen.findByTestId('lost-copy-name'))
    expect(clipboard.setStringAsync).toHaveBeenCalledWith('Pixel 8')
    expect(await screen.findByTestId('lost-copy-name')).toHaveTextContent('Copied')
  })

  test('a browser that will not open is logged, not thrown', async () => {
    jest.mocked(Linking.openURL).mockRejectedValueOnce(new Error('no browser'))
    const warn = jest.spyOn(log, 'warn')
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/account/lost-phone' })
    await userEvent.press(await screen.findByTestId('lost-open-devices'))
    await waitFor(() =>
      expect(warn).toHaveBeenCalledWith(
        'account',
        'could not open Connected devices',
        expect.any(Error),
      ),
    )
  })
})

describe('diagnostics: the sign-in (design 12.1)', () => {
  const clipboard: { setStringAsync: jest.Mock } = jest.requireMock('expo-clipboard')
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
  // built at run time: no committed file holds a token (design 14)
  const JWT = `${b64({ alg: 'RS256', typ: 'at+jwt' })}.${b64({ sub: 'u' })}.${'s'.repeat(43)}`

  test('This device with its status, scopes, the token age and failures; no method, never its id', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/account/diagnostics' })
    const section = await screen.findByTestId('diag-signin')
    expect(section).toHaveTextContent(/^Sign-in/)
    expect(section).toHaveTextContent('This device, ok', { exact: false })
    expect(section).toHaveTextContent('scopes read:market read:account write:orders', {
      exact: false,
    })
    expect(section).toHaveTextContent(
      'access token 742 s left, last refresh 158 s ago, 0 failed in a row',
      { exact: false },
    )
    expect(section).not.toHaveTextContent(/api key|apikey|method/i)
    expect(screen.queryByText(/dev-0f3a9c/)).toBeNull()
  })

  test('the copied report has the section and no token from the log lines', async () => {
    await setup()
    log.info('test', `sent Authorization: Bearer ${JWT}`)
    await renderRouter(ROUTES, { initialUrl: '/account/diagnostics' })
    await userEvent.press(await screen.findByTestId('diagnostics-copy'))
    await waitFor(() => expect(clipboard.setStringAsync).toHaveBeenCalled())
    const text = clipboard.setStringAsync.mock.calls.at(-1)?.[0] as string
    expect(JSON.parse(text).signIn).toEqual(DIAG)
    expect(text).not.toContain(JWT)
    expect(text).not.toContain(seed.accessToken)
    expect(text).not.toContain(seed.refreshToken)
    expect(text).not.toContain('dev-0f3a9c')
    // nor does the screen show it
    expect(screen.queryByText(new RegExp(JWT.slice(0, 20)))).toBeNull()
  })
})
