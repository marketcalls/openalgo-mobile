import { QueryClientProvider } from '@tanstack/react-query'
import {
  cleanup,
  fireEvent,
  isHiddenFromAccessibility,
  renderHook,
  userEvent,
  waitFor,
} from '@testing-library/react-native'
import Constants from 'expo-constants'
import { router, Stack } from 'expo-router'
import { act, renderRouter, screen } from 'expo-router/testing-library'
import { usePreventScreenCapture } from 'expo-screen-capture'
import * as Sharing from 'expo-sharing'
import type { ReactNode } from 'react'
import { Alert, Dimensions, Keyboard, Linking, Platform, StyleSheet, Text } from 'react-native'
import { type EdgeInsets, SafeAreaInsetsContext } from 'react-native-safe-area-context'
import TabsLayout from '~/app/(app)/(tabs)/_layout'
import AccountTab from '~/app/(app)/(tabs)/account'
import BackupRoute from '~/app/(app)/account/backup'
import DiagnosticsRoute from '~/app/(app)/account/diagnostics'
import KeyRoute from '~/app/(app)/account/key'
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
  type DeviceEndpoints,
  type DeviceInfo,
} from '~/core/auth/contract'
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
import { COPY, DISCLOSURE_LINES, wsHostDiffers } from '~/features/onboarding'
import { createMemoryMasterDb } from '~/market/master/memoryDb'
import { createTrading, TradingProvider } from '~/market/trading'
import * as Toast from '~/ui/Toast'
import { ToastHost } from '~/ui/Toast'
import { type Route, scriptedFetch } from '../../../test/helpers/fakeFetch'
import { AUTH_OK, fakeSockets, PONG } from '../../../test/helpers/fakeSocket'
import { memoryKV } from '../../../test/helpers/memoryKV'
import { ANALYZER_COPY, useAnalyzer, useToggleAnalyzer } from './api'
import { LOST_PHONE_STEPS } from './screens/LostPhoneScreen'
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
// The native tab bar has no jest renderer: its screens render in a plain slot under the header.
jest.mock('expo-router/native-tabs', () => {
  const { createElement } = jest.requireActual('react')
  const { Slot } = jest.requireActual('expo-router')
  const none = () => null
  const NativeTabs = () => createElement(Slot)
  NativeTabs.Trigger = Object.assign(none, { Label: none, Icon: none })
  return { NativeTabs }
})

const ORIGIN = 'https://algo.example.com'
const PID = 'p0123456789ab'
const KEY = 'ab'.repeat(32)
const KEY2 = 'cd'.repeat(32)
const T0 = Date.UTC(2026, 10, 24, 4, 0)

const PROFILE: ServerProfile = {
  id: PID,
  restOrigin: ORIGIN,
  wsUrl: 'wss://algo.example.com/ws',
  feedMode: 'live',
  httpWarningAcked: false,
  serverVersion: '2.0.3.5',
  broker: 'zerodha',
  createdAt: 0,
  lastFeedRetryAt: null,
}

const analyzer = (mode: 'live' | 'analyze'): Route => ({
  status: 200,
  body: { status: 'success', data: { mode, analyze_mode: mode === 'analyze', total_logs: 0 } },
})
const BUSY = 'Another mode change is still in progress. Try again in a moment.'
const OK_ROUTES: Record<string, Route> = {
  'POST /api/v1/analyzer': analyzer('live'),
  'GET /auth/app-info': { status: 200, body: { status: 'success', version: '2.0.3.5' } },
  'GET /api/v1/swagger.json': { status: 200, body: { paths: { '/multioptiongreeks/': {} } } },
  'POST /api/v1/search': { status: 200, body: { status: 'success', data: [] } },
  'POST /api/v1/funds': { status: 200, body: { status: 'success', data: { availablecash: '1' } } },
  'POST /api/v1/ping': {
    status: 200,
    body: { status: 'success', data: { message: 'pong', broker: 'zerodha' } },
  },
}

/** The API key path's sign-in, as every 0.1.0 profile has it. */
const KEY_STATE: AuthState = {
  method: 'apikey',
  device: null,
  availability: null,
  status: 'ok',
  viewOnly: false,
}
const ENDPOINTS: DeviceEndpoints = {
  origin: ORIGIN,
  authorization: `${ORIGIN}/oauth/device/code`,
  token: `${ORIGIN}/oauth/device/token`,
  revocation: `${ORIGIN}/oauth/device/revoke`,
  verification: `${ORIGIN}/device`,
  scopes: ['read:market', 'read:account', 'write:orders'],
  websocket: { url: 'wss://algo.example.com/ws', reachableFromNetwork: true },
}
const ON: DeviceAvailability = { kind: 'on', endpoints: ENDPOINTS }
const PIXEL: DeviceInfo = {
  name: 'Pixel 8',
  // in the server's order, not the app's: Account sorts them
  scopes: ['write:orders', 'read:account', 'read:market'],
  signedInAt: T0,
  deviceId: 'dev-0f3a9c',
}
const deviceState = (o: Partial<AuthState> = {}): AuthState => ({
  method: 'device',
  device: PIXEL,
  availability: ON,
  status: 'ok',
  viewOnly: false,
  ...o,
})
const DIAG: AuthDiagnostics = {
  method: 'device',
  status: 'ok',
  scopes: ['read:market', 'read:account', 'write:orders'],
  accessValidForS: 742,
  lastRefreshAgoS: 158,
  refreshFailures: 0,
}

type Fn<K extends keyof AuthControl> = AuthControl[K]
const mockOf = <K extends keyof AuthControl>(
  impl: (...args: Parameters<Fn<K>>) => ReturnType<Fn<K>>,
) => jest.fn<ReturnType<Fn<K>>, Parameters<Fn<K>>>(impl)

/**
 * The running group's sign-in, as track A's AuthControl answers (design 19.3), with a state the
 * test sets. `order` records the calls that change something, in the order they were made. On the
 * API key path `wipe` does what `vault.wipe()` did, and the feed test uses the vault's key.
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
      return state.method === 'device' ? 'revoked' : 'not_needed'
    }),
    wipe: mockOf<'wipe'>(async () => {
      order.push('wipe')
      await services?.vault.wipe()
    }),
    adoptDeviceSignIn: mockOf<'adoptDeviceSignIn'>(async () => {
      throw new Error('not in these tests')
    }),
    adoptApiKey: mockOf<'adoptApiKey'>(async () => {
      order.push('adoptApiKey')
      return { revoked: 'revoked' }
    }),
    testFeed: mockOf<'testFeed'>((url) =>
      testLiveFeed(url, services?.vault.get() ?? '', { WebSocketImpl: sockets.WebSocketImpl }),
    ),
    moveTo: mockOf<'moveTo'>(async () => {
      order.push('moveTo')
      return 'ok'
    }),
    diagnostics: mockOf<'diagnostics'>(() =>
      state.method === 'device'
        ? DIAG
        : {
            method: 'apikey',
            status: 'ok',
            scopes: null,
            accessValidForS: null,
            lastRefreshAgoS: null,
            refreshFailures: 0,
          },
    ),
  } satisfies AuthControl
  return {
    control,
    order,
    set(next: AuthState) {
      state = next
      for (const fn of [...listeners]) fn()
    },
  }
}

let auth = fakeAuth(KEY_STATE)
let services: Services | null = null
let kv = memoryKV()
let secureKV = memoryKV()
let sockets = fakeSockets()
let fetchFake = scriptedFetch({})
/** The routes `fetchFake` answers from; a test may change them. */
let liveRoutes: Record<string, Route> = {}
const NO_INSETS: EdgeInsets = { top: 0, bottom: 0, left: 0, right: 0 }
/** The safe-area insets the screens see; a test may set a phone's. */
let insets = NO_INSETS

async function setup(
  routes: Record<string, Route> = {},
  profile: ServerProfile = PROFILE,
  unlockApp = false,
  state: AuthState = KEY_STATE,
) {
  auth = fakeAuth(state)
  liveRoutes = { ...OK_ROUTES, ...routes }
  fetchFake = scriptedFetch(liveRoutes)
  sockets = fakeSockets()
  kv = memoryKV()
  secureKV = memoryKV({ [`oa.${profile.id}.apikey`]: KEY })
  await kv.set(`oa.${profile.id}.hasKey`, '1')
  await kv.set(`oa.${profile.id}.watchlists`, '{"lists":[]}')
  await createProfileRepo(kv).save(profile)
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
  services = createServices(profile, mockDeps)
  // the lock controller opens the app (queries wait for it); the vault alone only holds the key
  if (unlockApp) await services.lock.unlock()
  else await services.vault.unlock()
  return services
}

const wrapper = ({ children }: { children: ReactNode }) =>
  services ? (
    <ServicesProvider value={services}>
      <AuthControlContext.Provider value={auth.control}>
        <QueryClientProvider client={services.queryClient}>{children}</QueryClientProvider>
      </AuthControlContext.Provider>
    </ServicesProvider>
  ) : null

/** The app group as AppShell builds it, with the sign-in the test sets (design 19.3). */
function Layout() {
  if (!services) return null
  return (
    <SafeAreaInsetsContext.Provider value={insets}>
      <ServicesProvider value={services}>
        <AuthControlContext.Provider value={auth.control}>
          <TradingProvider now={() => T0}>
            <QueryClientProvider client={services.queryClient}>
              <Stack />
              <ToastHost />
            </QueryClientProvider>
          </TradingProvider>
        </AuthControlContext.Provider>
      </ServicesProvider>
    </SafeAreaInsetsContext.Provider>
  )
}

const ROUTES = {
  _layout: Layout,
  index: AccountTab,
  '(tabs)/_layout': TabsLayout,
  '(tabs)/watch': () => <Text>watchlist</Text>,
  // track B's screen; Account only links to it
  'account/device-sign-in': () => <Text>device sign-in</Text>,
  'account/server': ServerRoute,
  'account/key': KeyRoute,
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
  })

  test('a replaced key refetches the mode, and the broker is checked again', async () => {
    const BAD_KEY: Route = {
      status: 403,
      body: { status: 'error', message: 'Invalid openalgo apikey' },
    }
    // the key was regenerated on the web: every keyed call is refused, search included
    await setup({ 'POST /api/v1/analyzer': BAD_KEY, 'POST /api/v1/search': BAD_KEY }, PROFILE, true)
    const { result } = await renderHook(() => useAnalyzer(), { wrapper })
    await waitFor(() => expect(useConnection.getState().keyState).toBe('invalid'))
    await waitFor(() => expect(services?.queryClient.isFetching()).toBe(0))
    expect(result.current).toBe('unknown')
    const funds = calls('/funds').length

    // the user saves the new key on /account/key
    liveRoutes['POST /api/v1/analyzer'] = analyzer('live')
    liveRoutes['POST /api/v1/search'] = OK_ROUTES['POST /api/v1/search'] as Route
    await act(async () => services?.vault.replace(KEY2))
    await waitFor(() => expect(result.current).toBe('live'))
    expect(calls('/analyzer').at(-1)?.body).toMatchObject({ apikey: KEY2 })
    await waitFor(() => expect(calls('/funds').length).toBe(funds + 1))
    expect(useConnection.getState()).toMatchObject({ keyState: 'ok', brokerSession: 'active' })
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

describe('useToggleAnalyzer', () => {
  test('going LIVE confirms, then sends {mode:false} once and asks the mode again', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
    await setup({ 'POST /api/v1/analyzer/toggle': analyzer('live') }, PROFILE, true)
    const { result } = await renderHook(
      () => {
        useAnalyzer()
        return useToggleAnalyzer()
      },
      { wrapper },
    )
    await waitFor(() => expect(calls('/analyzer')).toHaveLength(1))
    let done: Promise<void> = Promise.resolve()
    await act(async () => {
      done = result.current.toggle('live')
    })
    expect(alert).toHaveBeenCalledWith(
      ANALYZER_COPY.live.title,
      ANALYZER_COPY.live.message,
      expect.any(Array),
      expect.anything(),
    )
    expect(ANALYZER_COPY.live.title).toBe('Switch to LIVE?')
    expect(calls('/analyzer/toggle')).toHaveLength(0)
    await confirmAlert(alert)
    await act(async () => done)
    expect(calls('/analyzer/toggle')).toHaveLength(1)
    expect(calls('/analyzer/toggle')[0]?.body).toMatchObject({ mode: false })
    await waitFor(() => expect(calls('/analyzer')).toHaveLength(2))
  })

  test('a cancelled confirm sends nothing', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
    await setup()
    const { result } = await renderHook(() => useToggleAnalyzer(), { wrapper })
    await act(async () => {
      void result.current.toggle('analyze')
    })
    const buttons = alert.mock.calls[0]?.[2] as { onPress: () => void }[]
    await act(async () => buttons[0]?.onPress())
    expect(calls('/analyzer/toggle')).toHaveLength(0)
  })

  test('owner 2026-11-28: the switch to LIVE asks no biometrics, even with a passcode and enrolled biometrics', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
    await setup({ 'POST /api/v1/analyzer/toggle': analyzer('live') })
    mockDeps.lock.available = async () => true
    mockDeps.lock.confirm = jest.fn(async () => 'failed' as const)
    const { result } = await renderHook(() => useToggleAnalyzer(), { wrapper })
    let done: Promise<void> = Promise.resolve()
    await act(async () => {
      done = result.current.toggle('live')
    })
    await confirmAlert(alert)
    await act(async () => done)
    expect(mockDeps.lock.confirm).not.toHaveBeenCalled()
    expect(mockDeps.lock.authenticate).not.toHaveBeenCalled()
    expect(calls('/analyzer/toggle')).toHaveLength(1)
    expect(result.current.error).toBeNull()
  })

  test("a 409 shows the server's message", async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
    await setup({
      'POST /api/v1/analyzer/toggle': { status: 409, body: { status: 'error', message: BUSY } },
    })
    const { result } = await renderHook(() => useToggleAnalyzer(), { wrapper })
    await act(async () => {
      void result.current.toggle('analyze')
    })
    await confirmAlert(alert)
    await waitFor(() => expect(result.current.error).toBe(BUSY))
    expect(calls('/analyzer/toggle')).toHaveLength(1)
  })
})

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
  test('shows the URL, and "unknown, 2.0.3.0 or later" when the version is not known', async () => {
    await setup({}, { ...PROFILE, serverVersion: null })
    await renderRouter(ROUTES, { initialUrl: '/' })
    expect(await screen.findByText(ORIGIN)).toBeOnTheScreen()
    expect(screen.getByText('OpenAlgo unknown, 2.0.3.0 or later')).toBeOnTheScreen()
  })

  test('the toggle is replaced by a note once Semi-Auto has been seen', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/' })
    expect(await screen.findByTestId('analyzer-toggle')).toBeOnTheScreen()
    await act(async () => useConnection.getState().set({ semiAutoSeen: true }))
    expect(screen.queryByTestId('analyzer-toggle')).toBeNull()
    expect(
      screen.getByText(
        'Mode switching is off because this account uses Semi-Auto orders. Change the mode on the web.',
      ),
    ).toBeOnTheScreen()
  })

  test('a logged-out broker offers a login that opens {origin}/login', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/' })
    await screen.findByTestId('analyzer-toggle')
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
    expect(ONE_TAP_COPY).toBe(
      'BUY and SELL on the chart will place a market order at once, without the review step, in ' +
        'the product set on this screen for its segment: CNC (delivery) for shares and NRML for ' +
        'futures, options, currency and commodities, unless you change it.',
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
    expect(title).toBe('One-tap chart trading')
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
    await userEvent.press(await screen.findByTestId('link-key'))
    expect(screen).toHavePathname('/account/key')
  })
})

/** A trading container over its own memory master, as the app shell builds one. */
const tradingOf = (s: Services, db = createMemoryMasterDb()) =>
  createTrading(s, { now: () => T0, masterDb: Promise.resolve(db) })

describe('sign out', () => {
  test('keeps watchlists unless asked; deletes the key and marker; keeps the profile id', async () => {
    const s = await setup()
    await signOut(s, tradingOf(s), { deleteUserContent: false })
    expect(secureKV.data.has(`oa.${PID}.apikey`)).toBe(false)
    expect(kv.data.has(`oa.${PID}.hasKey`)).toBe(false)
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
    expect(await screen.findByText(SIGN_OUT_COPY.notRevoked)).toBeOnTheScreen()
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

describe('lost phone', () => {
  test('shows the two steps in order', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/account/lost-phone' })
    expect(await screen.findByTestId('lost-step-1')).toHaveTextContent(
      new RegExp(LOST_PHONE_STEPS[0].title),
    )
    expect(screen.getByTestId('lost-step-2')).toHaveTextContent(
      new RegExp(LOST_PHONE_STEPS[1].title),
    )
    expect(screen.getByText(/breaks other API clients/)).toBeOnTheScreen()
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
    expect(await screen.findByTestId('cap-optionchainGreeks')).toHaveTextContent(/needs 2\.0\.2\.0/)
    expect(screen.getByTestId('diagnostics-copy')).toBeOnTheScreen()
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
    await waitFor(() =>
      expect(screen.getByTestId('cap-gtt')).toHaveTextContent(
        'on   gtt: The server serves GTT for zerodha in LIVE',
      ),
    )
    expect(calls('/gttorderbook')).toHaveLength(1)
    expect(services?.caps.get()?.features).toEqual({ 'gtt:zerodha:live': true })
  })
})

describe('change key', () => {
  test('blocks screenshots, and a valid key goes to vault.replace', async () => {
    const s = await setup()
    const replace = jest.spyOn(s.vault, 'replace')
    await renderRouter(ROUTES, { initialUrl: '/account/key' })
    await screen.findByTestId('key-input')
    expect(usePreventScreenCapture).toHaveBeenCalled()
    await fireEvent.changeText(screen.getByTestId('key-input'), KEY2)
    await userEvent.press(screen.getByTestId('key-save'))
    await waitFor(() => expect(replace).toHaveBeenCalledWith(KEY2))
    expect(secureKV.data.get(`oa.${PID}.apikey`)).toBe(KEY2)
  })

  test('a malformed key sends nothing and is not saved', async () => {
    const s = await setup()
    const replace = jest.spyOn(s.vault, 'replace')
    await renderRouter(ROUTES, { initialUrl: '/account/key' })
    await fireEvent.changeText(await screen.findByTestId('key-input'), 'nope')
    await userEvent.press(screen.getByTestId('key-save'))
    expect(await screen.findByTestId('key-error')).toBeOnTheScreen()
    expect(replace).not.toHaveBeenCalled()
    expect(fetchFake.calls.filter((c) => c.method === 'POST')).toHaveLength(0)
  })
})

describe('server settings', () => {
  test('a new URL keeps the id, watchlist and key, and stores the probe it ran', async () => {
    // the old server was a tunnel: polling, with a live-feed retry a moment ago
    await setup({}, { ...PROFILE, feedMode: 'polling', lastFeedRetryAt: T0 })
    const NEW = 'https://algo2.example.com'
    await services?.storage.setJSON('caps', { stale: true })
    await renderRouter(ROUTES, { initialUrl: '/account/server' })
    await fireEvent.changeText(await screen.findByTestId('server-url'), NEW)
    await userEvent.press(screen.getByTestId('server-save'))
    await waitFor(async () => expect((await createProfileRepo(kv).load())?.restOrigin).toBe(NEW))
    const saved = await createProfileRepo(kv).load()
    expect(saved?.id).toBe(PID)
    expect(kv.data.has(`oa.${PID}.watchlists`)).toBe(true)
    expect(secureKV.data.get(`oa.${PID}.apikey`)).toBe(KEY)
    expect(kv.data.has(`oa.${PID}.hasKey`)).toBe(true)
    // the new server's feed is tried afresh: live, with no retry clock from the old one
    expect(saved).toMatchObject({
      wsUrl: 'wss://algo2.example.com/ws',
      feedMode: 'live',
      lastFeedRetryAt: null,
      serverVersion: '2.0.3.5',
    })
    // the probe just run is kept, so the next start does not probe the new server again
    const caps = JSON.parse(kv.data.get(`oa.${PID}.caps`) ?? '{}')
    expect(caps).toMatchObject({ host: NEW, version: '2.0.3.5' })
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

  test('owner 2026-11-28: a server below 2.0.3.0 says "Update OpenAlgo" and changes nothing', async () => {
    await setup({
      'GET /auth/app-info': { status: 200, body: { status: 'success', version: '2.0.2.9' } },
    })
    await renderRouter(ROUTES, { initialUrl: '/account/server' })
    await fireEvent.changeText(await screen.findByTestId('server-url'), 'https://algo2.example.com')
    await userEvent.press(screen.getByTestId('server-save'))
    expect(
      await screen.findByText(`${COPY.tooOld}: ${COPY.tooOldNative} ${COPY.tooOldDocker}`),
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

  test('a different feed host needs the confirm, then the test saves the result', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/account/server' })
    await fireEvent.changeText(await screen.findByTestId('feed-url'), 'wss://feed.example.net/ws')
    await userEvent.press(screen.getByTestId('feed-test'))
    expect(
      screen.getByText(wsHostDiffers('feed.example.net', 'algo.example.com')),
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
  })
})

describe('view only (design 8.5)', () => {
  test('the tabs header shows badge-view-only while the sign-in is view only, before the mode', async () => {
    usePrefs.setState({ updateCheck: false })
    await setup({}, PROFILE, true, deviceState())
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

    await act(async () => auth.set(KEY_STATE))
    expect(screen.queryByTestId('badge-view-only')).toBeNull()
  })
})

const UNKNOWN: DeviceAvailability = {
  kind: 'unknown',
  error: new ApiError({ kind: 'Network', status: 0, endpoint: 'probe' }),
}
const NOT_ON: DeviceAvailability[] = [
  { kind: 'absent' },
  { kind: 'off', reason: 'turned_off' },
  { kind: 'unusable', reason: 'address_mismatch' },
  UNKNOWN,
]
const textOf = (id: string) => {
  const n = screen.getByTestId(id)
  return (n.props.children ?? '').toString()
}

describe('sign-in group (design 12.1)', () => {
  test('an API key profile reads "API key" with Change API key, and no device rows', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/' })
    const group = await screen.findByTestId('account-signin')
    expect(group).toHaveTextContent(/^Sign-in/)
    // its rows sit apart from its lines as every Account group's do: the screen's own 20 px gap
    expect(StyleSheet.flatten(group.props.style)).toMatchObject({ gap: 20 })
    expect(screen.getByTestId('account-signin-method')).toHaveTextContent('API key')
    expect(screen.getByTestId('link-key')).toHaveTextContent('Change API key')
    for (const id of [
      'link-device-signin',
      'account-device-name',
      'account-device-scopes',
      'account-device-since',
      'account-device-viewonly',
      'device-sign-out',
      'link-use-key',
      'account-device-offer',
      'account-device-check',
    ]) {
      expect(screen.queryByTestId(id)).toBeNull()
    }
    // sign-out stays where it was
    expect(screen.getByTestId('sign-out')).toBeOnTheScreen()
  })

  test.each(NOT_ON.filter((a) => a.kind !== 'unknown'))(
    'no device link while discovery reads %o',
    async (availability) => {
      await setup({}, PROFILE, false, { ...KEY_STATE, availability })
      await renderRouter(ROUTES, { initialUrl: '/' })
      await screen.findByTestId('account-signin')
      expect(screen.queryByTestId('link-device-signin')).toBeNull()
      expect(screen.queryByTestId('account-device-offer')).toBeNull()
      expect(screen.queryByTestId('account-device-check')).toBeNull()
    },
  )

  test('once discovery is on, link-device-signin opens the in-app switch', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/' })
    await screen.findByTestId('account-signin')
    expect(screen.queryByTestId('link-device-signin')).toBeNull()
    await act(async () => auth.set({ ...KEY_STATE, availability: ON }))
    const link = screen.getByTestId('link-device-signin')
    expect(link).toHaveTextContent('Sign in with this device instead')
    await userEvent.press(link)
    expect(screen).toHavePathname('/account/device-sign-in')
  })

  test('a device profile: This device, its name, its permissions in the app order and the date', async () => {
    await setup({}, PROFILE, false, deviceState())
    await renderRouter(ROUTES, { initialUrl: '/' })
    await screen.findByTestId('account-signin')
    expect(textOf('account-signin-method')).toBe('This device')
    expect(textOf('account-device-name')).toBe("'Pixel 8'")
    expect(textOf('account-device-scopes')).toBe('Permissions: Market data · Account · Trading')
    // T0 is 09:30 IST on 24 Nov
    expect(textOf('account-device-since')).toBe('Signed in 24 Nov 2026')
    expect(screen.queryByTestId('account-device-viewonly')).toBeNull()
    // a key action has no place here, and the device id is never shown (design 12.1)
    expect(screen.queryByTestId('link-key')).toBeNull()
    expect(screen.queryByTestId('link-device-signin')).toBeNull()
    expect(screen.queryByTestId('account-device-offer')).toBeNull()
    expect(screen.queryByText(/dev-0f3a9c/)).toBeNull()
    expect(screen.getByTestId('account-screen')).not.toHaveTextContent(/dev-0f3a9c/)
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

  test('a device profile signs out of this device or switches to the API key', async () => {
    await setup({}, PROFILE, false, deviceState())
    await renderRouter(ROUTES, { initialUrl: '/' })
    const out = await screen.findByTestId('device-sign-out')
    expect(out).toHaveTextContent('Sign out of this device')
    // one way out on this profile: the row in the sign-in group
    expect(screen.queryByTestId('sign-out')).toBeNull()
    await userEvent.press(out)
    expect(screen).toHavePathname('/account/sign-out')
    await act(async () => router.back())
    const useKey = await screen.findByTestId('link-use-key')
    expect(useKey).toHaveTextContent('Use an API key instead')
    await userEvent.press(useKey)
    expect(screen).toHavePathname('/account/key')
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

describe('trading mode on a device (design 8.5)', () => {
  test('the switch gives way to a note; the mode line stays', async () => {
    await setup({}, PROFILE, true, deviceState())
    await renderRouter(ROUTES, { initialUrl: '/' })
    expect(await screen.findByTestId('analyzer-device')).toHaveTextContent(
      'On a signed-in device, switch LIVE and ANALYZE on the OpenAlgo web.',
    )
    expect(screen.queryByTestId('analyzer-toggle')).toBeNull()
    // the server's mode is still read and shown
    await waitFor(() => expect(calls('/analyzer')).toHaveLength(1))
    expect(screen.getByText('LIVE')).toBeOnTheScreen()
  })

  test('an API key profile keeps the switch', async () => {
    await setup({}, PROFILE, true)
    await renderRouter(ROUTES, { initialUrl: '/' })
    expect(await screen.findByTestId('analyzer-toggle')).toBeOnTheScreen()
    expect(screen.queryByTestId('analyzer-device')).toBeNull()
  })
})

describe('the 0.1.0 migration offer (design 13)', () => {
  test('on an API key profile whose server offers device sign-in: one card, both actions', async () => {
    await setup({}, PROFILE, false, { ...KEY_STATE, availability: ON })
    await renderRouter(ROUTES, { initialUrl: '/' })
    const card = await screen.findByTestId('account-device-offer')
    expect(card).toHaveTextContent(/^Sign in without the API key/)
    expect(card).toHaveTextContent(
      'This server can approve this phone with a code instead. The phone then stops holding your API key, and you can sign it out from the OpenAlgo web at any time.',
      { exact: false },
    )
    expect(screen.getByTestId('account-device-offer-dismiss')).toHaveTextContent('Not now')
    const go = screen.getByTestId('account-device-offer-go')
    expect(go).toHaveTextContent('Sign in with this device')
    await userEvent.press(go)
    expect(screen).toHavePathname('/account/device-sign-in')
  })

  test('"Not now" keeps it away for this profile, after a reload too; the link stays', async () => {
    await setup({}, PROFILE, false, { ...KEY_STATE, availability: ON })
    await renderRouter(ROUTES, { initialUrl: '/' })
    await userEvent.press(await screen.findByTestId('account-device-offer-dismiss'))
    expect(screen.queryByTestId('account-device-offer')).toBeNull()
    await waitFor(() => expect(kv.data.get(`oa.${PID}.deviceOfferDismissed`)).toBe('true'))
    expect(screen.getByTestId('link-device-signin')).toBeOnTheScreen()

    // the app restarts on the same profile
    await cleanup()
    await renderRouter(ROUTES, { initialUrl: '/' })
    expect(await screen.findByTestId('link-device-signin')).toBeOnTheScreen()
    await act(async () => {})
    expect(screen.queryByTestId('account-device-offer')).toBeNull()
  })

  test('a device profile is never offered it', async () => {
    await setup({}, PROFILE, false, deviceState())
    await renderRouter(ROUTES, { initialUrl: '/' })
    await screen.findByTestId('account-signin')
    await act(async () => {})
    expect(screen.queryByTestId('account-device-offer')).toBeNull()
  })

  test('when the last reading is unknown, "Check again" reads discovery once', async () => {
    await setup({}, PROFILE, false, { ...KEY_STATE, availability: UNKNOWN })
    await renderRouter(ROUTES, { initialUrl: '/' })
    const check = await screen.findByTestId('account-device-check')
    expect(check).toHaveTextContent('Check again')
    expect(screen.queryByTestId('account-device-offer')).toBeNull()
    auth.control.refreshAvailability.mockImplementationOnce(async () => {
      auth.set({ ...KEY_STATE, availability: ON })
      return ON
    })
    await userEvent.press(check)
    expect(auth.control.refreshAvailability).toHaveBeenCalledTimes(1)
    expect(await screen.findByTestId('account-device-offer')).toBeOnTheScreen()
    expect(screen.queryByTestId('account-device-check')).toBeNull()
  })

  test('a device profile with an unknown reading is not asked to check', async () => {
    await setup({}, PROFILE, false, deviceState({ availability: UNKNOWN }))
    await renderRouter(ROUTES, { initialUrl: '/' })
    await screen.findByTestId('account-signin')
    expect(screen.queryByTestId('account-device-check')).toBeNull()
  })
})

describe('use an API key on a device (design 12.3)', () => {
  const clipboard: { getStringAsync: jest.Mock; setStringAsync: jest.Mock } =
    jest.requireMock('expo-clipboard')

  /** A promise the test settles, for a step that must not be seen before it resolves. */
  function deferred<T>() {
    let resolve: (v: T) => void = () => {}
    const promise = new Promise<T>((r) => {
      resolve = r
    })
    return { promise, resolve }
  }

  test('the screen says what switching does, and blocks screenshots', async () => {
    await setup({}, PROFILE, false, deviceState())
    await renderRouter(ROUTES, { initialUrl: '/account/key' })
    expect(
      await screen.findByText(
        "This phone will use your API key instead of its device sign-in, and 'Pixel 8' will be signed out on OpenAlgo.",
      ),
    ).toBeOnTheScreen()
    expect(screen.queryByText(`The new API key from ${ORIGIN}.`)).toBeNull()
    expect(usePreventScreenCapture).toHaveBeenCalled()
  })

  test.each([
    ['revoked', "This phone now uses your API key. 'Pixel 8' was signed out on OpenAlgo."],
    [
      'unreachable',
      "This phone now uses your API key, but could not reach OpenAlgo to sign 'Pixel 8' out: remove it on the web's Connected devices page.",
    ],
  ] as const)(
    'a checked key is adopted; %s is told as a toast once it resolves',
    async (revoked, text) => {
      const s = await setup({}, PROFILE, false, deviceState())
      const replace = jest.spyOn(s.vault, 'replace')
      // the toast store outlives a test, so the calls tell when it was shown
      const told = jest.spyOn(Toast, 'toast')
      const adopted = deferred<{ revoked: 'revoked' | 'unreachable' }>()
      auth.control.adoptApiKey.mockImplementationOnce(async (key) => {
        auth.order.push(`adoptApiKey ${key === KEY2 ? 'KEY2' : 'other'}`)
        return adopted.promise
      })
      await renderRouter(ROUTES, { initialUrl: '/account/key' })
      await fireEvent.changeText(await screen.findByTestId('key-input'), KEY2)
      await userEvent.press(screen.getByTestId('key-save'))
      // keyStep ran first, unchanged: the key alone, then the broker and its name
      await waitFor(() => expect(auth.order).toEqual(['adoptApiKey KEY2']))
      expect(calls('/search').at(-1)?.body).toMatchObject({ apikey: KEY2 })
      expect(calls('/funds')).toHaveLength(1)
      expect(calls('/ping')).toHaveLength(1)
      expect(told).not.toHaveBeenCalled()

      await act(async () => adopted.resolve({ revoked }))
      expect(told.mock.calls).toEqual([[text]])
      expect(await screen.findByTestId('toast')).toHaveTextContent(text)
      // the switch is the control's: the vault is not touched, and the screen stays put for the
      // app group's restart (design 19.3)
      expect(replace).not.toHaveBeenCalled()
      expect(screen).toHavePathname('/account/key')
      expect(screen.getByTestId('key-save')).toBeDisabled()
    },
  )

  test('a phone that chose the key is not offered device sign-in again (design 13)', async () => {
    await setup({}, PROFILE, false, deviceState())
    await renderRouter(ROUTES, { initialUrl: '/account/key' })
    await fireEvent.changeText(await screen.findByTestId('key-input'), KEY2)
    await userEvent.press(screen.getByTestId('key-save'))
    await waitFor(() => expect(auth.control.adoptApiKey).toHaveBeenCalledTimes(1))
    expect(kv.data.get(`oa.${PID}.deviceOfferDismissed`)).toBe('true')

    // after the restart, on the API key, with the server still offering it
    await cleanup()
    auth.set({ ...KEY_STATE, availability: ON })
    await renderRouter(ROUTES, { initialUrl: '/' })
    expect(await screen.findByTestId('link-device-signin')).toBeOnTheScreen()
    await act(async () => {})
    expect(screen.queryByTestId('account-device-offer')).toBeNull()
  })

  test('a pasted key leaves the clipboard once adopted, as on the API key path', async () => {
    await setup({}, PROFILE, false, deviceState())
    clipboard.getStringAsync.mockResolvedValue(KEY2)
    await renderRouter(ROUTES, { initialUrl: '/account/key' })
    await fireEvent.changeText(await screen.findByTestId('key-input'), KEY2)
    await userEvent.press(screen.getByTestId('key-save'))
    await waitFor(() => expect(clipboard.setStringAsync).toHaveBeenCalledWith(''))
    expect(auth.control.adoptApiKey).toHaveBeenCalledWith(KEY2)
    clipboard.getStringAsync.mockResolvedValue('')
  })

  test('a malformed or refused key is never adopted', async () => {
    await setup(
      {
        'POST /api/v1/search': {
          status: 403,
          body: { status: 'error', message: 'Invalid openalgo apikey' },
        },
      },
      PROFILE,
      false,
      deviceState(),
    )
    await renderRouter(ROUTES, { initialUrl: '/account/key' })
    await fireEvent.changeText(await screen.findByTestId('key-input'), 'nope')
    await userEvent.press(screen.getByTestId('key-save'))
    expect(await screen.findByTestId('key-error')).toBeOnTheScreen()
    expect(fetchFake.calls.filter((c) => c.method === 'POST')).toHaveLength(0)

    await fireEvent.changeText(screen.getByTestId('key-input'), KEY2)
    await userEvent.press(screen.getByTestId('key-save'))
    await waitFor(() =>
      expect(screen.getByTestId('key-error')).toHaveTextContent(
        'This server does not accept that key. Copy it again from its API key page.',
      ),
    )
    expect(auth.control.adoptApiKey).not.toHaveBeenCalled()
  })

  test('a failed switch says so and can be tried again', async () => {
    const s = await setup({}, PROFILE, false, deviceState())
    const told = jest.spyOn(Toast, 'toast')
    const feedBefore = s.realtime.status().state
    auth.control.adoptApiKey.mockRejectedValueOnce(new Error('secure store unavailable'))
    await renderRouter(ROUTES, { initialUrl: '/account/key' })
    await fireEvent.changeText(await screen.findByTestId('key-input'), KEY2)
    await userEvent.press(screen.getByTestId('key-save'))
    expect(await screen.findByTestId('key-error')).toHaveTextContent(COPY.failed)
    expect(told).not.toHaveBeenCalled()
    expect(screen.getByTestId('key-save')).toBeEnabled()
    // a feed that was not running is left as it was
    expect(s.realtime.status().state).toBe(feedBefore)
    expect(sockets.sockets).toHaveLength(0)
  })

  /** The app open on a device sign-in, its live feed live. */
  async function liveDevice() {
    const s = await setup({}, PROFILE, true, deviceState())
    await waitFor(() => expect(sockets.sockets).toHaveLength(1))
    const ws = sockets.last()
    await act(async () => {
      ws.serverOpen()
      ws.serverSend(AUTH_OK)
    })
    expect(s.realtime.status().state).toBe('live')
    return { s, ws }
  }

  test("the live feed stops before the switch revokes the device: the server's 4403 close is not heard", async () => {
    const { s, ws } = await liveDevice()
    let feedAtSwitch: string | null = null
    auth.control.adoptApiKey.mockImplementationOnce(async () => {
      feedAtSwitch = s.realtime.status().state
      // OpenAlgo ends a revoked device's socket before it answers the revoke; on a device that
      // close sets off a confirming refresh, whose invalid_grant would sign the phone out under
      // the switch
      ws.serverClose(4403)
      return { revoked: 'revoked' }
    })
    await renderRouter(ROUTES, { initialUrl: '/account/key' })
    await fireEvent.changeText(await screen.findByTestId('key-input'), KEY2)
    await userEvent.press(screen.getByTestId('key-save'))
    await waitFor(() => expect(auth.control.adoptApiKey).toHaveBeenCalledTimes(1))
    expect(feedAtSwitch).toBe('stopped')
    // the app closed the socket itself, and nothing heard the server's close
    expect(ws.closeCode).toBe(1000)
    expect(await screen.findByTestId('toast')).toBeOnTheScreen()
    expect(s.realtime.status().state).toBe('stopped')
    expect(sockets.sockets).toHaveLength(1)
  })

  test('a switch that fails puts the live feed back', async () => {
    const { s } = await liveDevice()
    auth.control.adoptApiKey.mockImplementationOnce(async () => {
      expect(s.realtime.status().state).toBe('stopped')
      throw new Error('secure store unavailable')
    })
    await renderRouter(ROUTES, { initialUrl: '/account/key' })
    await fireEvent.changeText(await screen.findByTestId('key-input'), KEY2)
    await userEvent.press(screen.getByTestId('key-save'))
    expect(await screen.findByTestId('key-error')).toHaveTextContent(COPY.failed)
    // the device is still signed in: its feed connects again
    expect(sockets.sockets).toHaveLength(2)
    expect(s.realtime.status().state).toBe('connecting')
  })

  test('a switch that fails while the app is locked leaves the feed to the unlock', async () => {
    const { s } = await liveDevice()
    auth.control.adoptApiKey.mockImplementationOnce(async () => {
      // the app went to the background and locked meanwhile: the unlock starts the feed
      jest.spyOn(s.lock, 'isLocked').mockReturnValue(true)
      throw new Error('secure store unavailable')
    })
    await renderRouter(ROUTES, { initialUrl: '/account/key' })
    await fireEvent.changeText(await screen.findByTestId('key-input'), KEY2)
    await userEvent.press(screen.getByTestId('key-save'))
    expect(await screen.findByTestId('key-error')).toHaveTextContent(COPY.failed)
    expect(sockets.sockets).toHaveLength(1)
    expect(s.realtime.status().state).toBe('stopped')
  })

  test("an API key profile keeps today's screen: vault.replace, no adoptApiKey", async () => {
    const s = await setup()
    const replace = jest.spyOn(s.vault, 'replace')
    const stop = jest.spyOn(s.realtime, 'stop')
    await renderRouter(ROUTES, { initialUrl: '/account/key' })
    expect(await screen.findByText(`The new API key from ${ORIGIN}.`)).toBeOnTheScreen()
    await fireEvent.changeText(screen.getByTestId('key-input'), KEY2)
    await userEvent.press(screen.getByTestId('key-save'))
    await waitFor(() => expect(replace).toHaveBeenCalledWith(KEY2))
    expect(auth.control.adoptApiKey).not.toHaveBeenCalled()
    expect(stop).not.toHaveBeenCalled()
  })
})

describe('sign out of this device (design 12.4)', () => {
  const DEVICE_LINE =
    'Signs this phone out on OpenAlgo too: it leaves Connected devices, and its live feed stops.'
  const FAILED =
    "Could not reach OpenAlgo to sign this phone out there. It will be signed out on this phone only; remove 'Pixel 8' on the OpenAlgo web's Connected devices page."

  test('the screen says it ends the sign-in on OpenAlgo, not that only a new key cuts it off', async () => {
    await setup({}, PROFILE, false, deviceState())
    await renderRouter(ROUTES, { initialUrl: '/account/sign-out' })
    expect(await screen.findByText(DEVICE_LINE)).toBeOnTheScreen()
    expect(screen.getByText(SIGN_OUT_COPY.keeps)).toBeOnTheScreen()
    expect(screen.queryByText(SIGN_OUT_COPY.notRevoked)).toBeNull()
    // the backup-first offer stays
    expect(screen.getByTestId('signout-backup')).toBeOnTheScreen()
  })

  test('confirm revokes at the server, then signs out here: revokeAtServer before wipe', async () => {
    await setup({}, PROFILE, false, deviceState())
    await renderRouter(ROUTES, { initialUrl: '/account/sign-out' })
    await userEvent.press(await screen.findByTestId('sign-out-confirm'))
    await waitFor(() => expect(useSession.getState().status).toBe('onboarding'))
    expect(auth.order).toEqual(['revokeAtServer', 'wipe'])
    expect(kv.data.has(`oa.${PID}.watchlists`)).toBe(true)
    expect((await createProfileRepo(kv).load())?.id).toBe(PID)
    expect(screen.queryByTestId('signout-revoke-failed')).toBeNull()
  })

  test('an unreachable server asks first; "Sign out on this phone" then signs out here only', async () => {
    await setup({}, PROFILE, false, deviceState())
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
  })

  test('left after an unreachable revoke, the screen gives the quietened sign-in back', async () => {
    const s = await setup({}, PROFILE, false, deviceState())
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
    const s = await setup({}, PROFILE, false, deviceState())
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
    await setup({}, PROFILE, false, deviceState())
    auth.control.revokeAtServer.mockRejectedValueOnce(new Error('boom'))
    await renderRouter(ROUTES, { initialUrl: '/account/sign-out' })
    await userEvent.press(await screen.findByTestId('sign-out-confirm'))
    expect(await screen.findByTestId('signout-revoke-failed')).toBeOnTheScreen()
    expect(auth.control.wipe).not.toHaveBeenCalled()
  })

  test('an API key profile sends no revoke: only wipe', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/account/sign-out' })
    expect(await screen.findByText(SIGN_OUT_COPY.notRevoked)).toBeOnTheScreen()
    expect(screen.queryByText(DEVICE_LINE)).toBeNull()
    await userEvent.press(screen.getByTestId('sign-out-confirm'))
    await waitFor(() => expect(useSession.getState().status).toBe('onboarding'))
    expect(auth.order).toEqual(['wipe'])
    expect(auth.control.revokeAtServer).not.toHaveBeenCalled()
    expect(secureKV.data.has(`oa.${PID}.apikey`)).toBe(false)
  })

  test('signOut ends the sign-in through the control it is given, not the vault', async () => {
    const s = await setup({}, PROFILE, false, deviceState())
    const vaultWipe = jest.spyOn(s.vault, 'wipe')
    const wipe = jest.fn(async () => {})
    await signOut(s, tradingOf(s), { deleteUserContent: false }, { wipe })
    expect(wipe).toHaveBeenCalledTimes(1)
    expect(vaultWipe).not.toHaveBeenCalled()
    expect(useSession.getState().status).toBe('onboarding')
  })
})

describe('server settings with a sign-in (design 12.5)', () => {
  const NEW = 'https://algo2.example.com'
  const NOT_THIS =
    'This address is a different OpenAlgo server, or it does not know this phone. Check the address.'
  const NO_DEVICE =
    'This address does not offer device sign-in. Use the address you signed in with, or switch to an API key first.'

  /** Types the new address and saves it. */
  async function saveNew() {
    await renderRouter(ROUTES, { initialUrl: '/account/server' })
    await fireEvent.changeText(await screen.findByTestId('server-url'), NEW)
    await userEvent.press(screen.getByTestId('server-save'))
  }
  const probedNew = () => fetchFake.calls.some((c) => c.url === `${NEW}/auth/app-info`)

  test('the server step runs first, as today, then moveTo; an ok address is saved', async () => {
    await setup({}, PROFILE, false, deviceState())
    let probedFirst = false
    auth.control.moveTo.mockImplementationOnce(async (origin) => {
      probedFirst = probedNew()
      auth.order.push(`moveTo ${origin}`)
      return 'ok'
    })
    await saveNew()
    await waitFor(async () => expect((await createProfileRepo(kv).load())?.restOrigin).toBe(NEW))
    expect(probedFirst).toBe(true)
    expect(auth.order).toEqual([`moveTo ${NEW}`])
    await waitFor(() => expect(useSession.getState().status).toBe('ready'))
  })

  test.each([
    ['not_this_server', 'server-not-this', NOT_THIS],
    ['no_device_sign_in', 'server-no-device', NO_DEVICE],
  ] as const)('%s is refused with %s, and nothing is saved', async (answer, id, text) => {
    await setup({}, PROFILE, false, deviceState())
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
    await setup({}, PROFILE, false, deviceState())
    auth.control.moveTo.mockResolvedValueOnce('unreachable')
    await saveNew()
    expect(await screen.findByText(COPY.unreachable)).toBeOnTheScreen()
    expect((await createProfileRepo(kv).load())?.restOrigin).toBe(ORIGIN)
  })

  test('a moveTo that throws says something went wrong, and is not saved', async () => {
    await setup({}, PROFILE, false, deviceState())
    auth.control.moveTo.mockRejectedValueOnce(new Error('boom'))
    await saveNew()
    expect(await screen.findByText(COPY.failed)).toBeOnTheScreen()
    expect((await createProfileRepo(kv).load())?.restOrigin).toBe(ORIGIN)
  })

  test('an API key profile asks moveTo too (it answers ok at once) and saves as today', async () => {
    await setup()
    await saveNew()
    await waitFor(async () => expect((await createProfileRepo(kv).load())?.restOrigin).toBe(NEW))
    expect(auth.control.moveTo).toHaveBeenCalledWith(NEW)
  })

  test.each([
    [{ ok: true, broker: 'zerodha', ping: true }, 'live'],
    [{ ok: false, reason: 'broker_error' }, 'live'],
    [{ ok: false, reason: 'auth_error' }, 'polling'],
    [{ ok: false, reason: 'timeout' }, 'polling'],
  ] as const)('a device tests the feed through auth.testFeed: %o saves %s', async (r, mode) => {
    await setup({}, PROFILE, false, deviceState())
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

  test('a device is told its sign-in, not an API key, goes to a different feed host', async () => {
    await setup({}, PROFILE, false, deviceState())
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

  test('an API key profile tests the feed through auth.testFeed too', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/account/server' })
    await fireEvent.changeText(await screen.findByTestId('feed-url'), 'wss://algo.example.com/ws')
    await userEvent.press(screen.getByTestId('feed-test'))
    await waitFor(() => expect(sockets.sockets.length).toBeGreaterThan(0))
    expect(auth.control.testFeed).toHaveBeenCalledWith('wss://algo.example.com/ws')
  })
})

describe('lost phone per sign-in method (design 12.6)', () => {
  const NOTE =
    'Device sign-in avoids this: a phone signed in with a code can be signed out on its own.'

  test('a device: one step, on the web, that leaves the API key alone', async () => {
    await setup({}, PROFILE, false, deviceState())
    await renderRouter(ROUTES, { initialUrl: '/account/lost-phone' })
    expect(await screen.findByTestId('lost-step-1')).toHaveTextContent(
      "On the OpenAlgo web, open Connected devices and sign out 'Pixel 8'. It stops at once, live feed included. Your API key and other apps are not affected.",
      { exact: false },
    )
    expect(screen.queryByTestId('lost-step-2')).toBeNull()
    expect(screen.queryByText(new RegExp(LOST_PHONE_STEPS[0].title))).toBeNull()
    expect(screen.queryByText(NOTE)).toBeNull()
    // never the web's "Sign out all devices", which also ends Remote MCP's tokens (design 11)
    expect(screen.getByTestId('lost-step-1')).not.toHaveTextContent(/all devices/i)
  })

  test('an API key profile: the two steps, then the note on device sign-in', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/account/lost-phone' })
    expect(await screen.findByTestId('lost-step-1')).toHaveTextContent(
      new RegExp(LOST_PHONE_STEPS[0].title),
    )
    expect(screen.getByTestId('lost-step-2')).toHaveTextContent(
      new RegExp(LOST_PHONE_STEPS[1].title),
    )
    expect(screen.getByText(NOTE)).toBeOnTheScreen()
  })
})

describe('diagnostics: the sign-in (design 12.1)', () => {
  const clipboard: { setStringAsync: jest.Mock } = jest.requireMock('expo-clipboard')
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
  // built at run time: no committed file holds a token (design 14)
  const JWT = `${b64({ alg: 'RS256', typ: 'at+jwt' })}.${b64({ sub: 'u' })}.${'s'.repeat(43)}`

  test('a device: method, status, scopes, the token age and failures, never its id', async () => {
    await setup({}, PROFILE, false, deviceState())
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
    expect(screen.queryByText(/dev-0f3a9c/)).toBeNull()
  })

  test('an API key profile reads API key, with no token lines', async () => {
    await setup()
    await renderRouter(ROUTES, { initialUrl: '/account/diagnostics' })
    const section = await screen.findByTestId('diag-signin')
    expect(section).toHaveTextContent('API key, ok', { exact: false })
    expect(section).not.toHaveTextContent(/access token|scopes/)
  })

  test('the copied report has the section and no token from the log lines', async () => {
    await setup({}, PROFILE, false, deviceState())
    log.info('test', `sent Authorization: Bearer ${JWT}`)
    await renderRouter(ROUTES, { initialUrl: '/account/diagnostics' })
    await userEvent.press(await screen.findByTestId('diagnostics-copy'))
    await waitFor(() => expect(clipboard.setStringAsync).toHaveBeenCalled())
    const text = clipboard.setStringAsync.mock.calls.at(-1)?.[0] as string
    expect(JSON.parse(text).signIn).toEqual(DIAG)
    expect(text).not.toContain(JWT)
    expect(text).not.toContain('dev-0f3a9c')
    // nor does the screen show it
    expect(screen.queryByText(new RegExp(JWT.slice(0, 20)))).toBeNull()
  })
})
