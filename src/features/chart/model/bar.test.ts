// The bar's rules (design 2.3, 7.10, 8.8): when it is compact, the lots BUY and SELL send, when
// they show at all, and where the page puts its legend under the overlay line.
import type { ChartMeta } from '~/dom/bridge/protocol'
import {
  barCompact,
  barLots,
  LEGEND_FALLBACK_TOP,
  legendTopOf,
  MAX_LOTS,
  ORDER_COOLDOWN_MS,
  showsDepth,
  showsTrade,
} from './bar'

const INFY: ChartMeta = {
  exchange: 'NSE',
  symbol: 'INFY',
  tick: 0.05,
  lotsize: 1,
  lots: false,
  quoteOnly: false,
  freezeQty: 0,
}
const NIFTY: ChartMeta = { ...INFY, exchange: 'NSE_INDEX', symbol: 'NIFTY', quoteOnly: true }

test('compact below 400 dp or above font scale 1.0 (design 8.8)', () => {
  expect(barCompact(360, 1)).toBe(true)
  expect(barCompact(399.9, 1)).toBe(true)
  expect(barCompact(412, 1.3)).toBe(true)
  expect(barCompact(400, 1)).toBe(false)
  expect(barCompact(412, 1)).toBe(false)
})

test("the lots are the 0.2.0 chip's first count: a whole number from 1 to 9,999, else 1, or the bound it is over", () => {
  const lots = (startLots: number | undefined) => barLots({ ...INFY, startLots })
  expect(barLots(null)).toBe(1)
  expect(lots(undefined)).toBe(1)
  expect(lots(3)).toBe(3)
  expect(lots(0)).toBe(1)
  expect(lots(2.5)).toBe(1)
  expect(lots(Number.NaN)).toBe(1)
  expect(lots(12_000)).toBe(9_999)
  expect(lots(-2)).toBe(1)
  expect(lots(MAX_LOTS)).toBe(MAX_LOTS)
  // the terminal's double-fire guard, as the page's panel kept it in 0.2.0
  expect(ORDER_COOLDOWN_MS).toBe(120)
})

test('BUY and SELL show for a ready page and a tradeable instrument only (RF 3)', () => {
  expect(showsTrade(true, INFY)).toBe(true)
  // a page still loading, or one that failed
  expect(showsTrade(false, INFY)).toBe(false)
  // no metadata yet (a symbol change's new instrument), and an index
  expect(showsTrade(true, null)).toBe(false)
  expect(showsTrade(true, NIFTY)).toBe(false)
  expect(showsTrade(false, NIFTY)).toBe(false)
})

test('legendTopOf: the overlay height plus 6, rounded up; 76 before a layout; never above 240', () => {
  expect(legendTopOf(null)).toBe(LEGEND_FALLBACK_TOP)
  expect(LEGEND_FALLBACK_TOP).toBe(76)
  expect(legendTopOf(63.6)).toBe(70)
  expect(legendTopOf(64)).toBe(70)
  expect(legendTopOf(0)).toBe(6)
  expect(legendTopOf(234)).toBe(240)
  expect(legendTopOf(400)).toBe(240)
  // what the page takes: a whole number from 0 to 240 (widgetOptions' legendOffset)
  for (const h of [null, 0, 1.2, 63.6, 400]) {
    const top = legendTopOf(h)
    expect(Number.isInteger(top) && top >= 0 && top <= 240).toBe(true)
  }
  expect(legendTopOf(Number.NaN)).toBe(LEGEND_FALLBACK_TOP)
})

test("Market depth is 0.2.0's rule, by exchange: anything tradeable, never an index", () => {
  for (const ex of ['NSE', 'BSE', 'NFO', 'MCX', 'CDS', 'CRYPTO']) expect(showsDepth(ex)).toBe(true)
  for (const ex of ['NSE_INDEX', 'BSE_INDEX', 'MCX_INDEX', 'GLOBAL_INDEX']) {
    expect(showsDepth(ex)).toBe(false)
  }
})
