import { PREFS_DEFAULTS } from '~/core/config/prefs'
import { ALL_EXCHANGES, isQuoteOnly, productOptionsFor } from '../instruments/exchanges'
import type { Product } from '../types'
import {
  MAX_ONE_TAP_QTY,
  ONE_TAP_SEGMENTS,
  oneTapDefaultsFor,
  segmentOf,
  segmentsFor,
  withOneTapProduct,
  withOneTapQty,
} from './oneTap'

const D = PREFS_DEFAULTS.oneTapDefaults

describe('segments', () => {
  test('every exchange the app trades is in exactly one segment; the index exchanges in none', () => {
    for (const ex of ALL_EXCHANGES) {
      const homes = ONE_TAP_SEGMENTS.filter((s) => s.exchanges.includes(ex))
      expect([ex, homes.length]).toEqual([ex, isQuoteOnly(ex) ? 0 : 1])
      expect(segmentOf(ex)).toBe(homes[0]?.id ?? null)
    }
    expect(segmentOf('NSE')).toBe('equity')
    expect(segmentOf('BFO')).toBe('fno')
    expect(segmentOf('BCD')).toBe('currency')
    expect(segmentOf('NCDEX')).toBe('commodity')
    expect(segmentOf('CRYPTO')).toBe('crypto')
    expect(segmentOf('XYZ')).toBeNull()
  })

  test("a segment's products are its exchanges' (productOptionsFor), the same for each of them", () => {
    for (const s of ONE_TAP_SEGMENTS) {
      for (const ex of s.exchanges) expect(productOptionsFor(ex)).toEqual(s.products)
    }
  })

  test("the segments shown are the broker's, in the list's order; none known shows them all", () => {
    const zerodha = ['NSE', 'BSE', 'NFO', 'BFO', 'CDS', 'MCX', 'NCO', 'NSE_INDEX', 'BSE_INDEX']
    expect(segmentsFor(zerodha).map((s) => s.id)).toEqual([
      'equity',
      'fno',
      'currency',
      'commodity',
    ])
    expect(segmentsFor(['CRYPTO']).map((s) => s.id)).toEqual(['crypto'])
    expect(segmentsFor(['NSE', 'NSE_INDEX']).map((s) => s.id)).toEqual(['equity'])
    expect(segmentsFor([]).map((s) => s.id)).toEqual(ONE_TAP_SEGMENTS.map((s) => s.id))
  })
})

describe('oneTapDefaultsFor', () => {
  test('the defaults are CNC for shares and NRML for derivatives, one share or one lot', () => {
    expect(oneTapDefaultsFor('NSE', D)).toEqual({ product: 'CNC', qty: 1 })
    expect(oneTapDefaultsFor('NFO', D)).toEqual({ product: 'NRML', qty: 1 })
    expect(oneTapDefaultsFor('MCX', D)).toEqual({ product: 'NRML', qty: 1 })
    expect(oneTapDefaultsFor('CDS', D)).toEqual({ product: 'NRML', qty: 1 })
  })

  test("each exchange takes its own segment's choice", () => {
    let d = withOneTapProduct(D, 'equity', 'MIS')
    d = withOneTapQty(d, 'equity', 50)
    d = withOneTapProduct(d, 'commodity', 'MIS')
    d = withOneTapQty(d, 'fno', 4)
    expect(oneTapDefaultsFor('BSE', d)).toEqual({ product: 'MIS', qty: 50 })
    expect(oneTapDefaultsFor('NFO', d)).toEqual({ product: 'NRML', qty: 4 })
    expect(oneTapDefaultsFor('NCO', d)).toEqual({ product: 'MIS', qty: 1 })
    expect(oneTapDefaultsFor('CDS', d)).toEqual({ product: 'NRML', qty: 1 })
  })

  test('the product is always one the exchange takes, whatever is stored', () => {
    const stored: Product[] = ['CNC', 'MIS', 'NRML']
    for (const ex of ALL_EXCHANGES.filter((e) => !isQuoteOnly(e))) {
      for (const p of stored) {
        const forced = Object.fromEntries(
          ONE_TAP_SEGMENTS.map((s) => [s.id, { product: p, qty: 1 }]),
        ) as unknown as typeof D
        expect([ex, productOptionsFor(ex).includes(oneTapDefaultsFor(ex, forced).product)]).toEqual(
          [ex, true],
        )
      }
    }
  })

  test("an exchange in no segment takes the exchange's default, at 1", () => {
    expect(oneTapDefaultsFor('XYZ', withOneTapQty(D, 'equity', 9))).toEqual({
      product: 'CNC',
      qty: 1,
    })
  })
})

describe('the setters', () => {
  test("a product the segment's exchanges do not take is refused: the defaults come back as they were", () => {
    expect(withOneTapProduct(D, 'equity', 'NRML')).toBe(D)
    expect(withOneTapProduct(D, 'fno', 'CNC')).toBe(D)
    expect(withOneTapProduct(D, 'fno', 'MIS').fno).toEqual({ product: 'MIS', qty: 1 })
  })

  test("a quantity is a whole number from 1 to the chip's 9,999", () => {
    expect(MAX_ONE_TAP_QTY).toBe(9_999)
    expect(withOneTapQty(D, 'fno', 0).fno.qty).toBe(1)
    expect(withOneTapQty(D, 'fno', -3).fno.qty).toBe(1)
    expect(withOneTapQty(D, 'fno', 2.7).fno.qty).toBe(2)
    expect(withOneTapQty(D, 'fno', 12_000).fno.qty).toBe(9_999)
    expect(withOneTapQty(D, 'fno', Number.NaN)).toBe(D)
    expect(withOneTapQty(D, 'equity', 75)).toEqual({ ...D, equity: { product: 'CNC', qty: 75 } })
  })
})
