// One-tap trading's defaults (Account > One-tap trading, owner 2026-11-28). The web terminal's
// One-Click keeps one product and one lots chip (frontend/src/lib/trading/terminal.ts setProduct,
// setQty at c8b2896); the app keeps one of each per segment, so 50 shares of equity never start a
// NIFTY chart at 50 lots. A one-tap order goes in its segment's product, and the chart's BUY and
// SELL send its quantity: shares on equity, lots on a derivative exchange. Only a product the
// exchange takes (productOptionsFor) is ever stored or sent.
import type { OneTapDefaults, OneTapSegment } from '~/core/config/prefs'
import { defaultProduct, productOptionsFor } from '../instruments/exchanges'
import type { Product } from '../types'

/** The chart bar's own bound (features/chart/model/bar.ts MAX_LOTS, the bridge's lots max). */
export const MAX_ONE_TAP_QTY = 9_999

export type OneTapSegmentInfo = {
  id: OneTapSegment
  label: string
  exchanges: readonly string[]
  products: readonly Product[]
  /** The quantity's unit: shares, or lots on a derivative exchange. */
  unit: 'shares' | 'lots'
}

const DERIVATIVE = productOptionsFor('NFO')

/** In the Account screen's order. The index exchanges take no orders, so they are in none. */
export const ONE_TAP_SEGMENTS: readonly OneTapSegmentInfo[] = [
  {
    id: 'equity',
    label: 'Equity',
    exchanges: ['NSE', 'BSE'],
    products: productOptionsFor('NSE'),
    unit: 'shares',
  },
  { id: 'fno', label: 'F&O', exchanges: ['NFO', 'BFO'], products: DERIVATIVE, unit: 'lots' },
  {
    id: 'currency',
    label: 'Currency',
    exchanges: ['CDS', 'BCD'],
    products: DERIVATIVE,
    unit: 'lots',
  },
  {
    id: 'commodity',
    label: 'Commodity',
    exchanges: ['MCX', 'NCO', 'NCDEX'],
    products: DERIVATIVE,
    unit: 'lots',
  },
  { id: 'crypto', label: 'Crypto', exchanges: ['CRYPTO'], products: DERIVATIVE, unit: 'lots' },
]

export function segmentOf(ex: string): OneTapSegment | null {
  return ONE_TAP_SEGMENTS.find((s) => s.exchanges.includes(ex))?.id ?? null
}

/** The segments the broker trades (its exchanges on this server); every one when none is known. */
export function segmentsFor(exchanges: readonly string[]): readonly OneTapSegmentInfo[] {
  const own = ONE_TAP_SEGMENTS.filter((s) => s.exchanges.some((e) => exchanges.includes(e)))
  return own.length ? own : ONE_TAP_SEGMENTS
}

const clampQty = (n: number) => Math.min(MAX_ONE_TAP_QTY, Math.max(1, Math.floor(n)))

/**
 * What a one-tap order on `ex` starts with: its segment's product when the exchange takes it,
 * else the exchange's default, and its segment's quantity; an exchange in no segment, its default
 * at 1.
 */
export function oneTapDefaultsFor(
  ex: string,
  d: OneTapDefaults,
): { product: Product; qty: number } {
  const seg = segmentOf(ex)
  if (seg === null) return { product: defaultProduct(ex), qty: 1 }
  const own = d[seg]
  const product = productOptionsFor(ex).includes(own.product) ? own.product : defaultProduct(ex)
  return { product, qty: Number.isFinite(own.qty) ? clampQty(own.qty) : 1 }
}

/** `d` with the segment's product set; `d` itself when its exchanges do not take `product`. */
export function withOneTapProduct(
  d: OneTapDefaults,
  seg: OneTapSegment,
  product: Product,
): OneTapDefaults {
  const info = ONE_TAP_SEGMENTS.find((s) => s.id === seg)
  if (!info?.products.includes(product)) return d
  // the schema's own pairs: CNC or MIS for equity, NRML or MIS elsewhere (checked just above)
  return { ...d, [seg]: { ...d[seg], product } } as OneTapDefaults
}

/** `d` with the segment's quantity, a whole number from 1 to 9,999; `d` itself for NaN. */
export function withOneTapQty(d: OneTapDefaults, seg: OneTapSegment, qty: number): OneTapDefaults {
  if (!Number.isFinite(qty)) return d
  return { ...d, [seg]: { ...d[seg], qty: clampQty(qty) } }
}
