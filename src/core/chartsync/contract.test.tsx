import { act, renderHook } from '@testing-library/react-native'
import type { ReactNode } from 'react'
import { CHART_SYNC_PATHS, DEVICE_PATHS } from '~/core/auth/contract'
import { CHART_NATIVE_PATHS, DROPPED_REASONS } from '~/dom/bridge/protocol'
import { MAX_VALUE } from '~/dom/bridge/schemas'
import {
  CHART_SYNC_BUDGET,
  CHART_SYNC_VERSION,
  type ChartSync,
  ChartSyncContext,
  type ChartSyncState,
  CUSTOM_JS_PLATFORMS,
  FETCH_IDLE_MS,
  FETCH_TOTAL_MS,
  OPEN_WAIT_MS,
  PROJECTION_MAX_BYTES,
  PROJECTION_MAX_ENTRY_BYTES,
  useChartSync,
  useChartSyncState,
} from './contract'

const STATE: ChartSyncState = {
  status: { kind: 'off' },
  report: { drawingsLeftOnWeb: 0, skippedModules: [] },
  epoch: 0,
}

/** A ChartSync whose state the test sets; every action rejects. */
function fakeSync(initial: ChartSyncState) {
  let state = initial
  const listeners = new Set<() => void>()
  const no = () => Promise.reject(new Error('not in this test'))
  const sync: ChartSync = {
    getState: () => state,
    subscribe(fn) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    prepareChart: no,
    chartMounted: () => () => {},
    storageHandler: () => no,
    readModule: no,
    instrumentFacts: no,
    dismissOffer: no,
    beforeSync: no,
  }
  return {
    sync,
    set(next: ChartSyncState) {
      state = next
      for (const fn of [...listeners]) fn()
    },
  }
}

test("chart sync's routes are its own: none is a device sign-in, Remote MCP or /api/v1 path", () => {
  const paths = Object.values(CHART_SYNC_PATHS)
  for (const p of paths) {
    expect(p.startsWith('/chart-sync/api/')).toBe(true)
    expect(Object.values(DEVICE_PATHS)).not.toContain(p)
  }
  for (const p of Object.values(CHART_NATIVE_PATHS))
    expect(p.startsWith('/native/chart-')).toBe(true)
})

test('the numbers the tracks share agree with each other', () => {
  expect(CHART_SYNC_VERSION).toBe(1)
  expect(PROJECTION_MAX_BYTES).toBeLessThanOrEqual(CHART_SYNC_BUDGET)
  expect(PROJECTION_MAX_ENTRY_BYTES).toBe(MAX_VALUE)
  expect(FETCH_IDLE_MS).toBeLessThan(FETCH_TOTAL_MS)
  expect(OPEN_WAIT_MS).toBe(3_000)
  expect(new Set(DROPPED_REASONS).size).toBe(DROPPED_REASONS.length)
})

test('custom JavaScript indicators start off on both platforms (the device test turns one on)', () => {
  expect(CUSTOM_JS_PLATFORMS).toEqual({ android: false, ios: false })
  expect(Object.isFrozen(CUSTOM_JS_PLATFORMS)).toBe(true)
})

test('without a provider the seams answer null, so a caller behaves as before chart sync', async () => {
  expect((await renderHook(() => useChartSync())).result.current).toBeNull()
  expect((await renderHook(() => useChartSyncState())).result.current).toBeNull()
})

test('useChartSyncState follows the snapshots', async () => {
  const f = fakeSync(STATE)
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ChartSyncContext.Provider value={f.sync}>{children}</ChartSyncContext.Provider>
  )
  const { result } = await renderHook(() => useChartSyncState(), { wrapper })
  expect(result.current?.status.kind).toBe('off')
  const next: ChartSyncState = { ...STATE, status: { kind: 'synced', asOf: null }, epoch: 1 }
  await act(() => f.set(next))
  expect(result.current).toBe(next)
  expect((await renderHook(() => useChartSync(), { wrapper })).result.current).toBe(f.sync)
})
