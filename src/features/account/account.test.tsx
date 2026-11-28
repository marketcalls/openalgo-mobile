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
import { Alert, Dimensions, Keyboard, Linking, Platform, StyleSheet } from 'react-native'
import { type EdgeInsets, SafeAreaInsetsContext } from 'react-native-safe-area-context'
import AccountTab from '~/app/(app)/(tabs)/account'
import BackupRoute from '~/app/(app)/account/backup'
import DiagnosticsRoute from '~/app/(app)/account/diagnostics'
import KeyRoute from '~/app/(app)/account/key'
import LostPhoneRoute from '~/app/(app)/account/lost-phone'
import OneTapRoute from '~/app/(app)/account/one-tap'
import ServerRoute from '~/app/(app)/account/server'
import SignOutRoute from '~/app/(app)/account/sign-out'
import HelpRoute from '~/app/(app)/help'
import { PREFS_DEFAULTS, usePrefs } from '~/core/config/prefs'
import { createProfileRepo, type ServerProfile } from '~/core/config/profile'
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
) {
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
      <QueryClientProvider client={services.queryClient}>{children}</QueryClientProvider>
    </ServicesProvider>
  ) : null

function Layout() {
  if (!services) return null
  return (
    <SafeAreaInsetsContext.Provider value={insets}>
      <ServicesProvider value={services}>
        <TradingProvider now={() => T0}>
          <QueryClientProvider client={services.queryClient}>
            <Stack />
          </QueryClientProvider>
        </TradingProvider>
      </ServicesProvider>
    </SafeAreaInsetsContext.Provider>
  )
}

const ROUTES = {
  _layout: Layout,
  index: AccountTab,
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
