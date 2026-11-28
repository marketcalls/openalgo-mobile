import AsyncStorage from '@react-native-async-storage/async-storage'
import { act, render, waitFor } from '@testing-library/react-native'
import AppLayout from '~/app/(app)/_layout'
import { useSession } from '~/core/services/services'
import { toast } from '~/ui/Toast'

// The real app layout, whose stack records the screens it declares (preflight conflict 32): only
// the options each route is given are under test here.
const mockScreens: { name: string; options?: Record<string, unknown> }[] = []
jest.mock('expo-router', () => {
  const { createElement, Fragment } = require('react')
  const Stack = ({ children }: { children?: unknown }) => createElement(Fragment, null, children)
  Stack.Screen = (p: { name: string; options?: Record<string, unknown> }) => {
    mockScreens.push(p)
    return null
  }
  return { ...jest.requireActual('expo-router'), Stack }
})

jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(async () => true),
  hideAsync: jest.fn(async () => true),
}))

jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  getItemAsync: jest.fn(async () => 'ab'.repeat(32)),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {}),
}))

// The unlock prompt stays up, so the shell never sends a keyed request or opens a socket.
jest.mock('expo-local-authentication', () => ({
  SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
  authenticateAsync: jest.fn(() => new Promise(() => {})),
  getEnrolledLevelAsync: jest.fn(async () => 3),
}))

// SQLite is native: the shell's symbol master lives in memory here.
jest.mock('~/market/master/sqlite', () => {
  const { createMemoryMasterDb } = jest.requireActual('~/market/master/memoryDb')
  return { openMasterDb: async () => createMemoryMasterDb() }
})

const PID = 'p0123456789ab'
const PROFILES = JSON.stringify({
  activeId: PID,
  profiles: [
    {
      id: PID,
      restOrigin: 'https://algo.example.com',
      wsUrl: 'wss://algo.example.com/ws',
      feedMode: 'live',
      httpWarningAcked: false,
      serverVersion: null,
      broker: null,
      createdAt: 0,
      lastFeedRetryAt: null,
    },
  ],
})

beforeEach(async () => {
  mockScreens.length = 0
  await AsyncStorage.clear()
  await AsyncStorage.multiSet([
    ['oa.profiles.v1', PROFILES],
    [`oa.${PID}.hasKey`, '1'],
  ])
  useSession.setState({ status: 'ready', profileId: PID })
  // The cold start's app-info check fails like an unreachable server: no real network.
  jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Network request failed'))
  for (const m of ['debug', 'info', 'warn', 'error'] as const) {
    jest.spyOn(console, m).mockImplementation(() => {})
  }
})

afterEach(() => {
  jest.restoreAllMocks()
  jest.clearAllMocks()
})

test('chart/[key] has no header and no back swipe', async () => {
  const view = await render(<AppLayout />)
  await waitFor(() => expect(mockScreens.some((s) => s.name === 'chart/[key]')).toBe(true))
  const chart = mockScreens.filter((s) => s.name === 'chart/[key]').at(-1)
  // the chart owns every pan: an edge swipe would leave it mid-drag
  expect(chart?.options).toEqual({
    headerShown: false,
    gestureEnabled: false,
    fullScreenGestureEnabled: false,
    animation: 'slide_from_right',
  })
  await act(async () => view.unmount())
})

test('tools/[toolId] has no header', async () => {
  const view = await render(<AppLayout />)
  await waitFor(() => expect(mockScreens.some((s) => s.name === 'tools/[toolId]')).toBe(true))
  const tool = mockScreens.filter((s) => s.name === 'tools/[toolId]').at(-1)
  // the tool draws its own header; its swipe back follows the page's view (ToolScreen)
  expect(tool?.options).toEqual({ headerShown: false })
  await act(async () => view.unmount())
})

test('optionchain/[key] has no header', async () => {
  const view = await render(<AppLayout />)
  await waitFor(() => expect(mockScreens.some((s) => s.name === 'optionchain/[key]')).toBe(true))
  const chain = mockScreens.filter((s) => s.name === 'optionchain/[key]').at(-1)
  // the chain draws its own header (OptionChainScreen), as the tool route does
  expect(chain?.options).toEqual({ headerShown: false })
  await act(async () => view.unmount())
})

test('orderbook has a header whose back button returns to the screen under it', async () => {
  const view = await render(<AppLayout />)
  await waitFor(() => expect(mockScreens.some((s) => s.name === 'orderbook')).toBe(true))
  const book = mockScreens.filter((s) => s.name === 'orderbook').at(-1)
  // a tool under it has no title for the back button to show, so only the chevron
  expect(book?.options).toEqual({
    headerShown: true,
    title: 'Orders',
    headerBackButtonDisplayMode: 'minimal',
    headerStyle: { backgroundColor: expect.any(String) },
    headerTintColor: expect.any(String),
    headerShadowVisible: false,
  })
  await act(async () => view.unmount())
})

// A link refused at a cold start toasts before the unlock prompt is answered (+native-intent):
// the host holds it under the lock, so it is not spent behind the overlay.
test('a toast waits while the app is locked', async () => {
  const view = await render(<AppLayout />)
  await waitFor(() => expect(mockScreens.length).toBeGreaterThan(0))
  await act(async () => toast('Orders cannot open from here'))
  // the overlay hides the app from a screen reader, so look past that
  expect(view.queryByTestId('toast', { includeHiddenElements: true })).toBeNull()
  expect(view.getByTestId('lock-overlay', { includeHiddenElements: true })).toBeOnTheScreen()
  await act(async () => view.unmount())
})
