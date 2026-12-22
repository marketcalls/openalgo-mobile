// The bar's rules (design 2.3, 7.10, 8.8): when it is compact, the lots BUY and SELL send, when
// they show at all, and where the page puts its legend under the overlay line.
import type { ChartMeta } from '~/dom/bridge/protocol'
import {
  barCompact,
  barLots,
  barSymbolText,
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

// The bar's symbol past its least size (review 2026-12-22): Android's middle ellipsis splits a
// symbol evenly, so an option lost its strike and, on a 360 dp phone at font 1.3, the C or P of
// its CE or PE ("BA…E"), and a call read as its put beside the one-tap BUY and SELL.
describe('barSymbolText', () => {
  const CALL = 'BANKNIFTY30DEC2552000CE'
  const PUT = 'BANKNIFTY30DEC2552000PE'

  test('a symbol with room for all of it is whole', () => {
    expect(barSymbolText(CALL, 23)).toBe(CALL)
    expect(barSymbolText(CALL, 40)).toBe(CALL)
    expect(barSymbolText('RELIANCE', 8)).toBe('RELIANCE')
  })

  test.each([
    // glyphs, what shows
    [22, 'BANKNIFTY30DEC…52000CE'],
    [12, 'BANK…52000CE'],
    [9, 'B…52000CE'],
    [8, '…52000CE'],
    // the strike and the type alone: no room for the ellipsis as well
    [7, '52000CE'],
    // no room for the strike: none of it, since part of one reads as another strike
    [6, 'BAN…CE'],
    [4, 'B…CE'],
    [3, '…CE'],
    [2, 'CE'],
    [1, '…'],
    [0, '…'],
    [-3, '…'],
  ] as const)('an option in %s glyphs: %s', (glyphs, shown) => {
    expect(barSymbolText(CALL, glyphs)).toBe(shown)
    // its put twin keeps its PE wherever the call keeps its CE
    expect(barSymbolText(PUT, glyphs)).toBe(shown.replace(/CE$/, 'PE'))
  })

  test('an option never takes more glyphs than it has, keeps its CE or PE, and shows its strike whole or not at all', () => {
    for (const [symbol, strike] of [
      ['NIFTY30DEC2526000CE', '26000'],
      ['BANKNIFTY30DEC2552000PE', '52000'],
      ['SENSEX30DEC2685000CE', '85000'],
      ['CRUDEOIL19DEC256000.5CE', '6000.5'],
      ['M&M30DEC253200PE', '3200'],
      ['NIFTYNXT5030DEC2570000CE', '70000'],
    ] as const) {
      const type = symbol.slice(-2)
      for (let n = 2; n < symbol.length; n++) {
        const shown = barSymbolText(symbol, n)
        expect([symbol, n, [...shown].length <= n]).toEqual([symbol, n, true])
        expect([symbol, n, shown.endsWith(type)]).toEqual([symbol, n, true])
        const kept = shown.endsWith(`${strike}${type}`)
        const none = shown === type || shown.endsWith(`…${type}`)
        expect([symbol, n, kept || none]).toEqual([symbol, n, true])
        // the strike shows wherever the strike, the type and the ellipsis fit
        if (n > strike.length + 2) expect([symbol, n, kept]).toEqual([symbol, n, true])
      }
    }
  })

  test("anything else is the whole symbol: the text's own middle ellipsis cuts it, measured by the platform", () => {
    for (const symbol of ['RELIANCE', 'TATAMOTORS', 'BAJAJ-AUTO', 'BANKNIFTY30DEC25FUT', 'NIFTY']) {
      for (const n of [0, 3, 7])
        expect([symbol, n, barSymbolText(symbol, n)]).toEqual([symbol, n, symbol])
    }
    // not parse_option_symbol's form: no DDMMMYY before the strike, or no strike
    expect(barSymbolText('ABCDEFGH12345CE', 5)).toBe('ABCDEFGH12345CE')
    expect(barSymbolText('NIFTY30DEC25CE', 5)).toBe('NIFTY30DEC25CE')
  })
})
