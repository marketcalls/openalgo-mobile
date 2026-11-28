import { act, renderHook } from '@testing-library/react-native'
import { asyncStorageKV as kv } from './bindings'
import { DEFAULT_LOCK_AFTER_MS } from './constants'
import { PREFS_DEFAULTS, usePrefs, usePrefsHydrated } from './prefs'

beforeEach(async () => {
  for (const k of await kv.keys('oa.')) await kv.del(k)
  usePrefs.setState(PREFS_DEFAULTS)
})

test('defaults', () => {
  expect(PREFS_DEFAULTS).toEqual({
    theme: 'system',
    appLock: true,
    lockAfterMs: DEFAULT_LOCK_AFTER_MS,
    hideContentAndroid: false,
    updateCheck: true,
    chartOneTap: false,
    oneTapDefaults: {
      equity: { product: 'CNC', qty: 1 },
      fno: { product: 'NRML', qty: 1 },
      currency: { product: 'NRML', qty: 1 },
      commodity: { product: 'NRML', qty: 1 },
      crypto: { product: 'NRML', qty: 1 },
    },
    volSurfaceMode: null,
    disclosureAck: false,
    liveRiskAck: false,
  })
})

test('One-tap trading defaults survive a restart; a stored pref from before them loads the defaults', async () => {
  const set = {
    ...PREFS_DEFAULTS.oneTapDefaults,
    equity: { product: 'MIS', qty: 25 },
    fno: { product: 'MIS', qty: 3 },
  } as const
  usePrefs.getState().setPrefs({ oneTapDefaults: set })
  const raw = (await kv.get('oa.prefs.v1')) ?? ''
  expect(JSON.parse(raw).state.oneTapDefaults).toEqual(set)
  usePrefs.setState(PREFS_DEFAULTS)
  await kv.set('oa.prefs.v1', raw) // setState above also persisted the defaults
  await usePrefs.persist.rehydrate()
  expect(usePrefs.getState().oneTapDefaults).toEqual(set)

  await kv.set('oa.prefs.v1', JSON.stringify({ state: { theme: 'dark' }, version: 0 }))
  await usePrefs.persist.rehydrate()
  expect(usePrefs.getState().oneTapDefaults).toEqual(PREFS_DEFAULTS.oneTapDefaults)
})

test('a stored One-tap default no segment takes loads as its default, field by field', async () => {
  await kv.set(
    'oa.prefs.v1',
    JSON.stringify({
      state: {
        oneTapDefaults: {
          // equity has no NRML, and F&O no CNC: neither can be stored
          equity: { product: 'NRML', qty: 0 },
          fno: { product: 'CNC', qty: 2.5 },
          currency: { product: 'MIS', qty: 10_000 },
          commodity: 'NRML',
        },
      },
      version: 0,
    }),
  )
  await usePrefs.persist.rehydrate()
  expect(usePrefs.getState().oneTapDefaults).toEqual({
    equity: { product: 'CNC', qty: 1 },
    fno: { product: 'NRML', qty: 1 },
    currency: { product: 'MIS', qty: 1 },
    commodity: { product: 'NRML', qty: 1 },
    crypto: { product: 'NRML', qty: 1 },
  })
})

test('the live notice ack survives a prefs rehydration; a stored pref from before it loads as not acked', async () => {
  usePrefs.getState().setPrefs({ liveRiskAck: true })
  const raw = (await kv.get('oa.prefs.v1')) ?? ''
  expect(JSON.parse(raw).state.liveRiskAck).toBe(true)
  usePrefs.setState(PREFS_DEFAULTS)
  await kv.set('oa.prefs.v1', raw)
  await usePrefs.persist.rehydrate()
  expect(usePrefs.getState().liveRiskAck).toBe(true)
  await kv.set('oa.prefs.v1', JSON.stringify({ state: { theme: 'dark' }, version: 0 }))
  await usePrefs.persist.rehydrate()
  expect(usePrefs.getState().liveRiskAck).toBe(false)
})

test('the disclosure ack survives a prefs rehydration; a stored pref from before it loads as not acked', async () => {
  usePrefs.getState().setPrefs({ disclosureAck: true })
  const raw = (await kv.get('oa.prefs.v1')) ?? ''
  expect(JSON.parse(raw).state.disclosureAck).toBe(true)
  usePrefs.setState(PREFS_DEFAULTS)
  await kv.set('oa.prefs.v1', raw)
  await usePrefs.persist.rehydrate()
  expect(usePrefs.getState().disclosureAck).toBe(true)
  // 0.1.0's prefs have no such field: onboarding then asks only an install with no saved profile
  await kv.set('oa.prefs.v1', JSON.stringify({ state: { theme: 'dark' }, version: 0 }))
  await usePrefs.persist.rehydrate()
  expect(usePrefs.getState().disclosureAck).toBe(false)
  await kv.set('oa.prefs.v1', JSON.stringify({ state: { disclosureAck: 'yes' }, version: 0 }))
  await usePrefs.persist.rehydrate()
  expect(usePrefs.getState().disclosureAck).toBe(false)
})

test("Vol Surface's Map or 3D survives a prefs rehydration; anything else is the width's", async () => {
  usePrefs.getState().setPrefs({ volSurfaceMode: '3d' })
  const raw = (await kv.get('oa.prefs.v1')) ?? ''
  expect(JSON.parse(raw).state.volSurfaceMode).toBe('3d')
  usePrefs.setState(PREFS_DEFAULTS)
  await kv.set('oa.prefs.v1', raw)
  await usePrefs.persist.rehydrate()
  expect(usePrefs.getState().volSurfaceMode).toBe('3d')
  await kv.set('oa.prefs.v1', JSON.stringify({ state: { volSurfaceMode: 'surface' }, version: 0 }))
  await usePrefs.persist.rehydrate()
  expect(usePrefs.getState().volSurfaceMode).toBeNull()
})

test('chartOneTap survives a prefs rehydration', async () => {
  usePrefs.getState().setPrefs({ chartOneTap: true })
  const raw = (await kv.get('oa.prefs.v1')) ?? ''
  expect(JSON.parse(raw).state.chartOneTap).toBe(true)
  usePrefs.setState(PREFS_DEFAULTS)
  await kv.set('oa.prefs.v1', raw) // setState above also persisted the defaults
  await usePrefs.persist.rehydrate()
  expect(usePrefs.getState().chartOneTap).toBe(true)

  // a stored pref from before it, or one that cannot be read, loads as off
  await kv.set('oa.prefs.v1', JSON.stringify({ state: { theme: 'dark' }, version: 0 }))
  await usePrefs.persist.rehydrate()
  expect(usePrefs.getState().chartOneTap).toBe(false)
  await kv.set('oa.prefs.v1', JSON.stringify({ state: { chartOneTap: 'yes' }, version: 0 }))
  await usePrefs.persist.rehydrate()
  expect(usePrefs.getState().chartOneTap).toBe(false)
})

test('owner 2026-11-28: a stored confirmLiveWrites from an older install is dropped on read and never written back', async () => {
  await kv.set(
    'oa.prefs.v1',
    JSON.stringify({ state: { theme: 'dark', confirmLiveWrites: true }, version: 0 }),
  )
  await usePrefs.persist.rehydrate()
  expect(usePrefs.getState().theme).toBe('dark')
  expect('confirmLiveWrites' in usePrefs.getState()).toBe(false)
  usePrefs.getState().setPrefs({ theme: 'light' })
  const stored = JSON.parse((await kv.get('oa.prefs.v1')) ?? '{}')
  expect(stored.state.theme).toBe('light')
  expect('confirmLiveWrites' in stored.state).toBe(false)
})

test('a stored pref without updateCheck loads as on', async () => {
  await kv.set('oa.prefs.v1', JSON.stringify({ state: { theme: 'dark' }, version: 0 }))
  await usePrefs.persist.rehydrate()
  expect(usePrefs.getState().updateCheck).toBe(true)
})

test('setPrefs persists under oa.prefs.v1 and survives a reload', async () => {
  usePrefs.getState().setPrefs({ theme: 'dark', lockAfterMs: 900_000 })
  const stored = JSON.parse((await kv.get('oa.prefs.v1')) ?? '{}')
  expect(stored.state).toMatchObject({ theme: 'dark', lockAfterMs: 900_000 })
  expect(stored.state.setPrefs).toBeUndefined()

  const raw = (await kv.get('oa.prefs.v1')) ?? ''
  usePrefs.setState(PREFS_DEFAULTS)
  await kv.set('oa.prefs.v1', raw) // setState above also persisted the defaults
  await usePrefs.persist.rehydrate()
  expect(usePrefs.getState()).toMatchObject({ theme: 'dark', lockAfterMs: 900_000 })
})

test('invalid saved values load back as the defaults', async () => {
  await kv.set(
    'oa.prefs.v1',
    JSON.stringify({ state: { theme: 'neon', lockAfterMs: 7, appLock: false }, version: 0 }),
  )
  await usePrefs.persist.rehydrate()
  expect(usePrefs.getState()).toMatchObject({
    theme: 'system',
    lockAfterMs: DEFAULT_LOCK_AFTER_MS,
    appLock: false,
  })
})

test('usePrefsHydrated is true once the stored prefs are read, and also when they cannot be', async () => {
  const { result } = await renderHook(() => usePrefsHydrated())
  await act(() => usePrefs.persist.rehydrate())
  expect(result.current).toBe(true)
  // corrupt JSON fails the read: the defaults apply and nothing waits for it forever
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
  await kv.set('oa.prefs.v1', '{not json')
  await act(() => usePrefs.persist.rehydrate())
  expect(usePrefs.persist.hasHydrated()).toBe(false)
  expect(result.current).toBe(true)
  expect(warn).toHaveBeenCalledWith(
    expect.stringContaining('the stored settings could not be read'),
  )
  warn.mockRestore()
})
