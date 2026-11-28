import { useSyncExternalStore } from 'react'
import { z } from 'zod'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { log } from '../log/logger'
import { persistStorage } from './bindings'
import { DEFAULT_LOCK_AFTER_MS } from './constants'

/** A one-tap starting quantity: shares on equity, lots elsewhere; the chart chip's 1 to 9,999. */
const OneTapQty = z.number().int().min(1).max(9_999).catch(1)
/** A derivative segment's one-tap default: NRML unless set (the products productOptionsFor gives). */
const DerivativeDefault = z
  .object({ product: z.enum(['NRML', 'MIS']).catch('NRML'), qty: OneTapQty })
  .catch(() => ({ product: 'NRML' as const, qty: 1 }))
/**
 * Account > One-tap trading (owner, 2026-11-28): per segment, the product a one-tap order goes in
 * and the chart chip's starting quantity. Only the products the segment's exchanges take can be
 * stored; market/orders/oneTap.ts maps an exchange to its segment.
 */
const OneTapDefaultsSchema = z.object({
  equity: z
    .object({ product: z.enum(['CNC', 'MIS']).catch('CNC'), qty: OneTapQty })
    .catch(() => ({ product: 'CNC' as const, qty: 1 })),
  fno: DerivativeDefault,
  currency: DerivativeDefault,
  commodity: DerivativeDefault,
  crypto: DerivativeDefault,
})

/** Every field falls back to its default, so a corrupt stored value never reaches the app. */
const PrefsSchema = z.object({
  theme: z.enum(['system', 'dark', 'light']).catch('system'),
  appLock: z.boolean().catch(true),
  lockAfterMs: z
    .union([z.literal(60_000), z.literal(300_000), z.literal(900_000)])
    .catch(DEFAULT_LOCK_AFTER_MS),
  hideContentAndroid: z.boolean().catch(false),
  // 0.1.0's confirmLiveWrites ("Confirm live actions with biometrics") is gone (owner,
  // 2026-11-28): a stored one is dropped on read, so an install that had it on stops prompting.
  updateCheck: z.boolean().catch(true),
  /** BUY and SELL on the chart place a market order without the review (Account, off by default). */
  chartOneTap: z.boolean().catch(false),
  oneTapDefaults: OneTapDefaultsSchema.catch(() => OneTapDefaultsSchema.parse({})),
  /** Vol Surface's Map or 3D, as the trader last chose it; null: by the screen's width. */
  volSurfaceMode: z.enum(['map', '3d']).nullable().catch(null),
  /**
   * The trader tapped "I understand" under onboarding's disclosure. Never in a backup (that holds
   * the trader's content only) or the secure store. An install with a saved profile counts as
   * acked without it (onboarding reads both), so an update from 0.1.0 is never asked.
   */
  disclosureAck: z.boolean().catch(false),
  /**
   * The trader tapped "I understand" on the notice before the first LIVE order
   * (market/orders/liveRisk.ts): it is shown once per install.
   */
  liveRiskAck: z.boolean().catch(false),
})
export type Prefs = z.infer<typeof PrefsSchema>
export type OneTapDefaults = Prefs['oneTapDefaults']
export type OneTapSegment = keyof OneTapDefaults

export const PREFS_DEFAULTS: Prefs = PrefsSchema.parse({})

type PrefsStore = Prefs & { setPrefs: (patch: Partial<Prefs>) => void }

/** The stored prefs could not be read (storage failed, or the JSON is corrupt): defaults apply. */
let readFailed = false
const readFailedListeners = new Set<() => void>()

export const usePrefs = create<PrefsStore>()(
  persist(
    (set) => ({
      ...PREFS_DEFAULTS,
      setPrefs: (patch) => set(patch),
    }),
    {
      name: 'oa.prefs.v1',
      storage: persistStorage,
      partialize: ({
        theme,
        appLock,
        lockAfterMs,
        hideContentAndroid,
        updateCheck,
        chartOneTap,
        oneTapDefaults,
        volSurfaceMode,
        disclosureAck,
        liveRiskAck,
      }) => ({
        theme,
        appLock,
        lockAfterMs,
        hideContentAndroid,
        updateCheck,
        chartOneTap,
        oneTapDefaults,
        volSurfaceMode,
        disclosureAck,
        liveRiskAck,
      }),
      onRehydrateStorage: () => (_state, error) => {
        if (error === undefined) return
        log.warn('prefs', 'the stored settings could not be read: the defaults apply', error)
        readFailed = true
        for (const cb of [...readFailedListeners]) cb()
      },
      merge: (persisted, current) => ({
        ...current,
        ...PrefsSchema.parse(persisted && typeof persisted === 'object' ? persisted : {}),
      }),
    },
  ),
)

function onRead(cb: () => void): () => void {
  const off = usePrefs.persist.onFinishHydration(cb)
  readFailedListeners.add(cb)
  return () => {
    off()
    readFailedListeners.delete(cb)
  }
}
const read = () => usePrefs.persist.hasHydrated() || readFailed

/**
 * True once the stored prefs have been read, so a screen never decides on the defaults; also
 * when they could not be read, so a corrupt value never holds a screen back.
 */
export function usePrefsHydrated(): boolean {
  return useSyncExternalStore(onRead, read)
}
