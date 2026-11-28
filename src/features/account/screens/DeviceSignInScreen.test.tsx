import { userEvent } from '@testing-library/react-native'
import { Stack } from 'expo-router'
import { act, renderRouter, screen, waitFor } from 'expo-router/testing-library'
import DeviceSignInRoute from '~/app/(app)/account/device-sign-in'
import {
  type AuthControl,
  AuthControlContext,
  type AuthState,
  type DeviceAvailability,
  type DeviceEndpoints,
  type DeviceKit,
  DeviceKitContext,
  type TokenSet,
} from '~/core/auth/contract'
import type { ServerProfile } from '~/core/config/profile'
import { type Services, ServicesProvider } from '~/core/services/services'
import { DEVICE_COPY, SWITCH_COPY, switchedToast } from '~/features/onboarding'
import { toast } from '~/ui/Toast'

jest.mock('~/ui/Toast', () => ({ toast: jest.fn() }))

const ORIGIN = 'https://algo.example.com'
const ENDPOINTS: DeviceEndpoints = {
  origin: ORIGIN,
  authorization: `${ORIGIN}/oauth/device/code`,
  token: `${ORIGIN}/oauth/device/token`,
  revocation: `${ORIGIN}/oauth/device/revoke`,
  verification: `${ORIGIN}/device`,
  scopes: ['read:market', 'read:account', 'write:orders'],
  websocket: { url: 'wss://algo.example.com/ws', reachableFromNetwork: true },
}
const PROFILE: ServerProfile = {
  id: 'p0123456789ab',
  restOrigin: ORIGIN,
  wsUrl: 'wss://algo.example.com/ws',
  feedMode: 'live',
  httpWarningAcked: false,
  serverVersion: '2.0.3.7',
  broker: 'zerodha',
  createdAt: 0,
  lastFeedRetryAt: null,
}
// built at run time: no token-shaped literal is committed
const ACCESS = ['hdr', 'claims', 'sig'].join('.')
const REFRESH = `r-${'k'.repeat(12)}`
const tokens = (scopes: TokenSet['scopes'] = ENDPOINTS.scopes): TokenSet => ({
  accessToken: ACCESS,
  refreshToken: REFRESH,
  expiresInS: 900,
  scopes,
  deviceId: 'dev-1',
  receivedAt: Date.now(),
})

function fakeKit(poll: Awaited<ReturnType<DeviceKit['poll']>> = { kind: 'pending' }) {
  return {
    readDiscovery: jest.fn(async () => ({ kind: 'absent' }) as const),
    start: jest.fn<ReturnType<DeviceKit['start']>, Parameters<DeviceKit['start']>>(async () => ({
      kind: 'ok',
      authorization: {
        deviceCode: `dc-${'w'.repeat(12)}`,
        userCode: 'BDKF-QRTW',
        verificationUri: `${ORIGIN}/device`,
        verificationUriComplete: `${ORIGIN}/device?user_code=BDKF-QRTW`,
        expiresInS: 600,
        intervalS: 5,
        // the first poll is due at once
        receivedAt: Date.now() - 5000,
      },
    })),
    poll: jest.fn<ReturnType<DeviceKit['poll']>, Parameters<DeviceKit['poll']>>(async () => poll),
    check: jest.fn(),
    testFeed: jest.fn(),
    revoke: jest.fn<Promise<void>, Parameters<DeviceKit['revoke']>>(async () => {}),
    save: jest.fn(),
    deviceName: jest.fn(() => 'Pixel 8'),
    openApproval: jest.fn(async () => {}),
    takeSignedOutNotice: jest.fn(async () => null),
    clearSignedOutNotice: jest.fn(async () => {}),
  }
}

/** A running group's sign-in on the API key, whose availability a test can change. */
function fakeControl(availability: DeviceAvailability | null) {
  let state: AuthState = {
    method: 'apikey',
    device: null,
    availability,
    status: 'ok',
    viewOnly: false,
  }
  const listeners = new Set<() => void>()
  const control = {
    getState: () => state,
    subscribe: (fn: () => void) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    set(next: Partial<AuthState>) {
      state = { ...state, ...next }
      for (const fn of listeners) fn()
    },
    refreshAvailability: jest.fn(async () => state.availability as DeviceAvailability),
    revokeAtServer: jest.fn(),
    wipe: jest.fn(),
    adoptDeviceSignIn: jest.fn<Promise<void>, Parameters<AuthControl['adoptDeviceSignIn']>>(
      async () => {},
    ),
    adoptApiKey: jest.fn(),
    testFeed: jest.fn(),
    moveTo: jest.fn(),
    diagnostics: jest.fn(),
  }
  return control
}

async function open(
  control: ReturnType<typeof fakeControl>,
  kit: ReturnType<typeof fakeKit> = fakeKit(),
) {
  const services = { profile: { get: () => PROFILE } } as unknown as Services
  await renderRouter(
    {
      _layout: () => (
        <ServicesProvider value={services}>
          <DeviceKitContext.Provider value={kit as unknown as DeviceKit}>
            <AuthControlContext.Provider value={control as unknown as AuthControl}>
              <Stack />
            </AuthControlContext.Provider>
          </DeviceKitContext.Provider>
        </ServicesProvider>
      ),
      'account/device-sign-in': DeviceSignInRoute,
    },
    { initialUrl: '/account/device-sign-in' },
  )
  await screen.findByTestId('device-switch-screen')
  return { control, kit }
}

beforeEach(() => {
  jest.mocked(toast).mockClear()
  for (const m of ['debug', 'info', 'warn', 'error'] as const) {
    jest.spyOn(console, m).mockImplementation(() => {})
  }
})
afterEach(() => jest.restoreAllMocks())

test('it explains the switch first and asks for no code until Start', async () => {
  const { kit } = await open(fakeControl({ kind: 'on', endpoints: ENDPOINTS }))
  expect(screen.getByText(SWITCH_COPY.explain)).toBeOnTheScreen()
  expect(screen.queryByText(SWITCH_COPY.watchOnly)).toBeNull()
  expect(screen.getByTestId('device-switch-start')).toHaveTextContent('Sign in with this device')
  expect(screen.queryByTestId('device-code')).toBeNull()
  expect(kit.start).not.toHaveBeenCalled()
})

test('a server that lets devices only watch says so before the switch', async () => {
  const watch = { ...ENDPOINTS, scopes: ['read:market', 'read:account'] as const }
  await open(fakeControl({ kind: 'on', endpoints: watch }))
  expect(screen.getByText(SWITCH_COPY.watchOnly)).toBeOnTheScreen()
})

test('Start shows the same code panel; the approval is adopted and told as a toast', async () => {
  const kit = fakeKit({ kind: 'approved', tokens: tokens() })
  const { control } = await open(fakeControl({ kind: 'on', endpoints: ENDPOINTS }), kit)
  await userEvent.press(screen.getByTestId('device-switch-start'))
  await waitFor(() => expect(control.adoptDeviceSignIn).toHaveBeenCalledTimes(1))
  expect(kit.start.mock.calls).toEqual([
    [ENDPOINTS, { deviceName: 'Pixel 8', scopes: ENDPOINTS.scopes }],
  ])
  expect(control.adoptDeviceSignIn.mock.calls[0]?.[0]).toEqual({
    tokens: expect.objectContaining({ accessToken: ACCESS, refreshToken: REFRESH }),
    endpoints: ENDPOINTS,
    deviceName: 'Pixel 8',
  })
  await waitFor(() => expect(toast).toHaveBeenCalledWith(switchedToast('Pixel 8')))
  expect(switchedToast('Pixel 8')).toBe(
    "This phone now signs in as 'Pixel 8'. Its API key is gone from the phone.",
  )
})

test('the panel carries the onboarding ids, without "Use an API key instead"', async () => {
  await open(fakeControl({ kind: 'on', endpoints: ENDPOINTS }))
  await userEvent.press(screen.getByTestId('device-switch-start'))
  expect(await screen.findByTestId('device-code')).toHaveTextContent('BDKF-QRTW')
  for (const id of [
    'device-intro',
    'device-scopes',
    'device-open',
    'device-qr',
    'device-link',
    'device-status',
    'device-expiry',
    'device-cancel',
  ]) {
    expect(screen.getByTestId(id)).toBeOnTheScreen()
  }
  expect(screen.queryByTestId('device-use-key')).toBeNull()
})

test('Cancel stops the poll and goes back to Start', async () => {
  const { kit } = await open(fakeControl({ kind: 'on', endpoints: ENDPOINTS }))
  await userEvent.press(screen.getByTestId('device-switch-start'))
  await waitFor(() => expect(kit.poll).toHaveBeenCalledTimes(1))
  await userEvent.press(screen.getByTestId('device-cancel'))
  expect(await screen.findByTestId('device-switch-start')).toBeOnTheScreen()
  // renderRouter runs on jest's fake timers
  await act(() => jest.advanceTimersByTimeAsync(60_000))
  expect(kit.poll).toHaveBeenCalledTimes(1)
})

test('an approval without Account is revoked and never adopted', async () => {
  const kit = fakeKit({ kind: 'approved', tokens: tokens(['read:market', 'write:orders']) })
  const { control } = await open(fakeControl({ kind: 'on', endpoints: ENDPOINTS }), kit)
  await userEvent.press(screen.getByTestId('device-switch-start'))
  expect(await screen.findByTestId('device-scopes-missing')).toBeOnTheScreen()
  expect(kit.revoke.mock.calls).toEqual([[ENDPOINTS, REFRESH]])
  expect(control.adoptDeviceSignIn).not.toHaveBeenCalled()
})

test('a failed adopt says so, and Start is offered again', async () => {
  const kit = fakeKit({ kind: 'approved', tokens: tokens() })
  const control = fakeControl({ kind: 'on', endpoints: ENDPOINTS })
  control.adoptDeviceSignIn.mockRejectedValueOnce(new Error('keystore'))
  await open(control, kit)
  await userEvent.press(screen.getByTestId('device-switch-start'))
  expect(await screen.findByTestId('device-error')).toHaveTextContent(SWITCH_COPY.saveFailed)
  expect(screen.getByTestId('device-switch-start')).toBeOnTheScreen()
  expect(toast).not.toHaveBeenCalled()
})

test('without device sign-in on offer: why, and Check again reads discovery', async () => {
  const control = fakeControl({ kind: 'off', reason: 'turned_off' })
  await open(control)
  expect(screen.getByTestId('device-switch-unavailable')).toHaveTextContent(
    new RegExp(SWITCH_COPY.unavailable),
  )
  expect(screen.queryByTestId('device-switch-start')).toBeNull()
  control.refreshAvailability.mockImplementation(async () => {
    const on = { kind: 'on', endpoints: ENDPOINTS } as const
    control.set({ availability: on })
    return on
  })
  await userEvent.press(screen.getByTestId('device-switch-check'))
  expect(await screen.findByTestId('device-switch-start')).toBeOnTheScreen()
  expect(control.refreshAvailability).toHaveBeenCalledTimes(1)
})

test('gone since discovery: the panel gives way to the note', async () => {
  const kit = fakeKit()
  kit.start.mockImplementation(async () => ({ kind: 'gone' }))
  await open(fakeControl({ kind: 'on', endpoints: ENDPOINTS }), kit)
  await userEvent.press(screen.getByTestId('device-switch-start'))
  expect(await screen.findByText(DEVICE_COPY.gone)).toBeOnTheScreen()
  expect(screen.getByTestId('device-switch-check')).toBeOnTheScreen()
})
