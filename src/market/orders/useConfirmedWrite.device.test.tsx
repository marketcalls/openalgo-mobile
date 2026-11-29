// Order safety through a tab's write hook on a device profile (device sign-in design 8.4): what
// `useConfirmedWrite` decides from a write's outcome. Every refusal that provably sent nothing is
// told as a refusal and never checked against the book; the order goes out at most once; a send
// that got no reply is still checked, as on the API key path. Real services over the in-memory
// OpenAlgo with device sign-in.
import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native'
import { Alert, type AlertButton, Pressable, Text } from 'react-native'
import { type EdgeInsets, SafeAreaInsetsContext } from 'react-native-safe-area-context'
import type { DeviceEndpoints, DeviceScope } from '~/core/auth/contract'
import type { Capabilities } from '~/core/capabilities/gates'
import { usePrefs } from '~/core/config/prefs'
import type { ServerProfile } from '~/core/config/profile'
import { ApiError, userMessage } from '~/core/http/errors'
import { useConnection } from '~/core/services/connection'
import {
  type AppDeps,
  createServices,
  disposeServices,
  type Services,
  ServicesProvider,
  useSession,
} from '~/core/services/services'
import { TradingProvider, useTrading } from '~/market/trading'
import { type FakeDeviceServer, fakeDeviceAuth } from '../../../test/helpers/fakeDeviceAuth'
import { fakeSockets } from '../../../test/helpers/fakeSocket'
import { memoryKV } from '../../../test/helpers/memoryKV'
import { CHECKING } from './outcome'
import { useConfirmedWrite } from './useConfirmedWrite'

const ORIGIN = 'https://algo.example.com'
const PID = 'p0123456789ab'
const KEY = 'ab'.repeat(32)
const T0 = Date.UTC(2026, 10, 24, 4, 0)
const S = 1000
const ORDER_ID = '2611240001'
const INSETS: EdgeInsets = { top: 0, bottom: 0, left: 0, right: 0 }
const E: DeviceEndpoints = {
  origin: ORIGIN,
  authorization: `${ORIGIN}/oauth/device/code`,
  token: `${ORIGIN}/oauth/device/token`,
  revocation: `${ORIGIN}/oauth/device/revoke`,
  verification: `${ORIGIN}/device`,
  scopes: ['read:market', 'read:account', 'write:orders'],
  websocket: { url: null, reachableFromNetwork: true },
}
const CAPS: Capabilities = {
  host: ORIGIN,
  version: '2.0.3.7',
  versionSource: 'app-info',
  endpoints: null,
  probed: {},
  fields: {},
  features: {},
  ws: { orderStream: null, ping: null, close1012: true, authDeadline: true },
  probedAt: T0,
}
const ANALYZE = {
  status: 200,
  body: { status: 'success', data: { analyze_mode: true, mode: 'analyze', total_logs: 0 } },
}
const CANCELLED = { status: 200, body: { status: 'success', orderid: ORDER_ID, mode: 'analyze' } }
const TRADING_OFF =
  'This phone was signed in without Trading. To trade here, sign out of this device and sign in again with Trading ticked.'
const AUTH_RETRY = 'Not sent: this phone was renewing its sign-in. Review and send again.'

const check = jest.fn(async () => 'Checked against the order book.')

/** A tab's cancel, as the Orders tab writes it through the hook. */
function CancelRow() {
  const trading = useTrading()
  const w = useConfirmedWrite({ scopeOut: 'Another write on this order is still out.' })
  return (
    <>
      <Pressable
        testID="cancel"
        onPress={() =>
          w.run({
            kind: 'cancel',
            endpoint: 'cancelorder',
            confirm: {
              title: 'Cancel this order?',
              body: 'BUY 1 SBIN',
              ok: 'Cancel order',
              cancel: 'Keep order',
            },
            send: () => trading.orders.cancel(ORDER_ID),
            unknown: (reply) => reply.kind === 'no_id',
            done: () => ({ line: 'Cancelled.', ok: true }),
            check,
          })
        }
      />
      <Text testID="outcome">{w.outcome?.text ?? ''}</Text>
    </>
  )
}

let services: Services | null = null

type Setup = {
  scopes?: DeviceScope[]
  /** Seconds the stored access token has left. */
  leftS?: number
  /** Set on the fake before the unlock reads anything. */
  before?: (fake: FakeDeviceServer) => void
  cancelorder?: unknown
}

async function setup(o: Setup = {}) {
  const fake = fakeDeviceAuth({
    origin: ORIGIN,
    apiKey: KEY,
    now: () => Date.now(),
    wsUrl: null,
    routes: {
      'GET /auth/app-info': { status: 200, body: { status: 'success', version: '2.0.3.7' } },
      'POST /api/v1/funds': { status: 200, body: { status: 'success', data: {} } },
      'POST /api/v1/analyzer': ANALYZE,
      'POST /api/v1/cancelorder': (o.cancelorder ?? CANCELLED) as never,
    },
  })
  const scopes = o.scopes ?? ['read:market', 'read:account', 'write:orders']
  const grant = fake.signIn(scopes)
  const profile: ServerProfile = {
    id: PID,
    restOrigin: ORIGIN,
    wsUrl: null,
    feedMode: 'polling',
    httpWarningAcked: false,
    serverVersion: '2.0.3.7',
    broker: 'zerodha',
    createdAt: T0,
    lastFeedRetryAt: null,
    auth: {
      method: 'device',
      deviceName: 'Pixel 8',
      deviceId: grant.device_id,
      scopes,
      endpoints: E,
      signedInAt: T0,
    },
  }
  const kv = memoryKV({
    'oa.profiles.v1': JSON.stringify({ activeId: PID, profiles: [profile] }),
    [`oa.${PID}.caps`]: JSON.stringify(CAPS),
    [`oa.${PID}.hasDevice`]: '1',
  })
  const secure = memoryKV({
    [`oa.${PID}.device`]: JSON.stringify({
      v: 1,
      refresh: grant.refresh_token,
      access: grant.access_token,
      accessExpiresInS: 900,
      accessReceivedAt: Date.now() - (900 - (o.leftS ?? 900)) * S,
    }),
  })
  const deps: AppDeps = {
    fetch: fake.fetch,
    WebSocketImpl: fakeSockets().WebSocketImpl,
    secureKV: secure,
    kv,
    now: () => Date.now(),
    uuid: () => '00000000-0000-4000-8000-000000000000',
    allowDevHosts: false,
    lock: {
      settings: () => ({ enabled: false, lockAfterMs: 300_000 }),
      authenticate: async () => true,
      available: async () => true,
      confirm: async () => 'ok',
    },
  }
  o.before?.(fake)
  const s = createServices(profile, deps)
  services = s
  await s.caps.load()
  await s.lock.unlock()
  await act(async () => {
    await jest.advanceTimersByTimeAsync(600)
  })
  await render(
    <SafeAreaInsetsContext.Provider value={INSETS}>
      <ServicesProvider value={s}>
        <TradingProvider now={Date.now}>
          <QueryClientProvider client={s.queryClient}>
            <CancelRow />
          </QueryClientProvider>
        </TradingProvider>
      </ServicesProvider>
    </SafeAreaInsetsContext.Provider>,
  )
  const cancels = () => fake.fetch.calls.filter((c) => c.url.endsWith('/api/v1/cancelorder')).length
  return { fake, cancels }
}

/** Presses Cancel, answers the confirm, and lets the write settle. */
async function cancelNow() {
  await act(async () => {
    fireEvent.press(screen.getByTestId('cancel'))
    await jest.advanceTimersByTimeAsync(2 * S)
  })
}

const outcome = () => screen.getByTestId('outcome').props.children as string

beforeEach(() => {
  jest.useFakeTimers({ now: T0 })
  check.mockClear()
  useConnection.getState().reset()
  useSession.setState({ status: 'ready', profileId: PID })
  usePrefs.setState({ confirmLiveWrites: false, liveRiskAck: true })
  jest.spyOn(Alert, 'alert').mockImplementation((_t, _b, buttons?: AlertButton[]) => {
    buttons?.find((x) => x.style !== 'cancel')?.onPress?.()
  })
  for (const m of ['debug', 'info', 'warn', 'error'] as const) {
    jest.spyOn(console, m).mockImplementation(() => {})
  }
})
afterEach(async () => {
  await cleanup()
  if (services) disposeServices(services)
  services = null
  jest.useRealTimers()
  jest.restoreAllMocks()
})

test('a full grant cancels over Bearer, once', async () => {
  const h = await setup()
  await cancelNow()
  expect(outcome()).toContain('Cancelled.')
  expect(h.cancels()).toBe(1)
  expect(h.fake.stats.lastAuth.cancelorder).toBe('bearer')
  expect(check).not.toHaveBeenCalled()
})

test('view only: refused with the trading sentence, nothing sent, nothing checked', async () => {
  const h = await setup({ scopes: ['read:market', 'read:account'] })
  await cancelNow()
  expect(outcome()).toBe(TRADING_OFF)
  expect(h.cancels()).toBe(0)
  expect(check).not.toHaveBeenCalled()
})

test('a pre-send refresh that fails is refused: nothing sent, nothing checked', async () => {
  // under 60 s left: the order needs a refresh first, and the token endpoint answers 5xx
  const h = await setup({
    leftS: 30,
    before: (fake) =>
      fake.control.failNext.set('/oauth/device/token', {
        status: 503,
        body: { error: 'server_error' },
      }),
  })
  await cancelNow()
  // the refresh went to the token endpoint, and its own failure is what the tab tells
  expect(h.fake.fetch.calls.some((c) => c.url.endsWith('/oauth/device/token'))).toBe(true)
  expect(outcome()).toBe(
    userMessage(new ApiError({ kind: 'Server', status: 503, endpoint: 'device-sign-in' })),
  )
  expect(outcome()).not.toBe(CHECKING)
  expect(h.cancels()).toBe(0)
  expect(check).not.toHaveBeenCalled()
})

test('401 invalid_token from the gate: AuthRetry, refused, sent once and never again', async () => {
  const h = await setup({
    cancelorder: {
      status: 401,
      body: { status: 'error', error: 'invalid_token', message: 'Invalid token.' },
    },
  })
  await cancelNow()
  expect(outcome()).toBe(AUTH_RETRY)
  expect(h.cancels()).toBe(1)
  expect(check).not.toHaveBeenCalled()
  await act(async () => {
    await jest.advanceTimersByTimeAsync(60 * S)
  })
  expect(h.cancels()).toBe(1)
})

test('a send that got no reply is still checked against the book, as on the API key path', async () => {
  const h = await setup({ cancelorder: 'throw' })
  await cancelNow()
  expect(h.cancels()).toBe(1)
  expect(check).toHaveBeenCalledTimes(1)
  expect(check).toHaveBeenCalledWith({ noReply: true })
})
