import { act, renderHook } from '@testing-library/react-native'
import type { ReactNode } from 'react'
import {
  type AuthControl,
  AuthControlContext,
  type AuthState,
  DEVICE_PATHS,
  DEVICE_SCOPES,
  type DeviceKit,
  DeviceKitContext,
  REQUIRED_SCOPES,
  SCOPE_LABELS,
  useAuthControl,
  useAuthState,
  useDeviceKit,
} from './contract'

const SIGNED_IN: AuthState = {
  device: {
    name: 'Pixel 8',
    scopes: ['read:market', 'read:account', 'write:orders'],
    signedInAt: 1,
    deviceId: 'd1',
  },
  availability: null,
  status: 'ok',
  viewOnly: false,
}

/** An AuthControl whose state the test sets; every action rejects. */
function fakeControl(initial: AuthState) {
  let state = initial
  const listeners = new Set<() => void>()
  const no = () => Promise.reject(new Error('not in this test'))
  const control: AuthControl = {
    getState: () => state,
    subscribe(fn) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    refreshAvailability: no,
    revokeAtServer: no,
    wipe: no,
    testFeed: no,
    moveTo: no,
    diagnostics: () => {
      throw new Error('not in this test')
    },
  }
  return {
    control,
    set(next: AuthState) {
      state = next
      for (const fn of [...listeners]) fn()
    },
  }
}

test('every scope the app asks for has a label, and the required ones are among them', () => {
  expect(Object.keys(SCOPE_LABELS).sort()).toEqual([...DEVICE_SCOPES].sort())
  for (const s of REQUIRED_SCOPES) expect(DEVICE_SCOPES).toContain(s)
})

test('device sign-in reaches only /oauth/device/* and /device outside /api/v1, never MCP routes', () => {
  const paths = Object.values(DEVICE_PATHS)
  expect(paths).toEqual([
    '/oauth/device/code',
    '/oauth/device/token',
    '/oauth/device/revoke',
    '/device',
  ])
  for (const p of paths) {
    expect(p).not.toMatch(/^\/mcp|^\/oauth\/(authorize|token|revoke|register|jwks)/)
  }
})

test('the contract has one sign-in, the device: no method, no key, no switch', () => {
  const state: Record<keyof AuthState, true> = {
    device: true,
    availability: true,
    status: true,
    viewOnly: true,
  }
  const actions: Record<keyof AuthControl, true> = {
    getState: true,
    subscribe: true,
    refreshAvailability: true,
    revokeAtServer: true,
    wipe: true,
    testFeed: true,
    moveTo: true,
    diagnostics: true,
  }
  expect(Object.keys(state)).not.toContain('method')
  expect(Object.keys(actions)).not.toContain('adoptApiKey')
})

test('the seams throw without their provider, so a missing wiring fails loudly', async () => {
  const quiet = jest.spyOn(console, 'error').mockImplementation(() => {})
  await expect(renderHook(() => useDeviceKit())).rejects.toThrow('DeviceKitContext is missing')
  await expect(renderHook(() => useAuthControl())).rejects.toThrow('AuthControlContext is missing')
  quiet.mockRestore()
})

test('useDeviceKit returns the provided kit', async () => {
  const kit = { deviceName: () => 'Pixel 8' } as unknown as DeviceKit
  const wrapper = ({ children }: { children: ReactNode }) => (
    <DeviceKitContext.Provider value={kit}>{children}</DeviceKitContext.Provider>
  )
  const { result } = await renderHook(() => useDeviceKit(), { wrapper })
  expect(result.current.deviceName()).toBe('Pixel 8')
})

test('useAuthState follows the control: a new snapshot re-renders, the same one does not', async () => {
  const fake = fakeControl(SIGNED_IN)
  let renders = 0
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AuthControlContext.Provider value={fake.control}>{children}</AuthControlContext.Provider>
  )
  const { result } = await renderHook(
    () => {
      renders++
      return useAuthState()
    },
    { wrapper },
  )
  expect(result.current.viewOnly).toBe(false)
  const before = renders
  await act(() => fake.set(SIGNED_IN))
  expect(renders).toBe(before)
  await act(() =>
    fake.set({
      device: {
        name: 'Pixel 8',
        scopes: ['read:market', 'read:account'],
        signedInAt: 1,
        deviceId: 'd1',
      },
      availability: null,
      status: 'ok',
      viewOnly: true,
    }),
  )
  expect(result.current).toMatchObject({ viewOnly: true })
  expect(result.current.device?.name).toBe('Pixel 8')
})
