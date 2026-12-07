// Search's order and names (UX review 2026-12-07): exact and prefix matches first, a stock before
// its contracts, NSE before BSE, the nearest expiry first, and contracts named as a trader says
// them, with the raw symbol still shown.
import { displayOf, expiryLabel, rankResults, type SearchRow } from './rank'

type Instrument = SearchRow

const eq = (symbol: string, exchange = 'NSE', name?: string): Instrument => ({
  symbol,
  exchange,
  name: name ?? symbol,
  instrumenttype: 'EQ',
})
const fut = (base: string, expiry: string): Instrument => ({
  symbol: `${base}${expiry.replace(/-/g, '')}FUT`,
  exchange: 'NFO',
  name: base,
  expiry,
  instrumenttype: 'FUTSTK',
})
const opt = (base: string, expiry: string, strike: number, right: 'CE' | 'PE'): Instrument => ({
  symbol: `${base}${expiry.replace(/-/g, '')}${strike}${right}`,
  exchange: 'NFO',
  name: base,
  expiry,
  strike,
  instrumenttype: right,
})
const ids = (rows: readonly Instrument[]) => rows.map((r) => `${r.exchange}:${r.symbol}`)

describe('rankResults', () => {
  test('"tata": the stocks with F&O (TATASTEEL, TATAMOTORS) come before the rest, NSE before BSE', () => {
    // in the order a server answered on the review's phone
    const rows = [
      eq('TATACAP', 'BSE', 'TATA CAPITAL '),
      eq('TATACAP', 'NSE', 'TATA CAPITAL'),
      eq('TATAGOLD', 'BSE', 'TATA GOLD ETF'),
      eq('TATAGOLD', 'NSE', 'TATA GOLD ETF'),
      fut('TATASTEEL', '23-FEB-27'),
      fut('TATAMOTORS', '29-DEC-26'),
      eq('TATASTEEL', 'BSE', 'TATA STEEL'),
      eq('TATASTEEL', 'NSE', 'TATA STEEL'),
      eq('TATAMOTORS', 'BSE', 'TATA MOTORS'),
      eq('TATAMOTORS', 'NSE', 'TATA MOTORS'),
    ]
    expect(ids(rankResults(rows, 'TATA'))).toEqual([
      'NSE:TATAMOTORS',
      'NSE:TATASTEEL',
      'NSE:TATACAP',
      'NSE:TATAGOLD',
      'BSE:TATAMOTORS',
      'BSE:TATASTEEL',
      'BSE:TATACAP',
      'BSE:TATAGOLD',
      'NFO:TATAMOTORS29DEC26FUT',
      'NFO:TATASTEEL23FEB27FUT',
    ])
  })

  test('an exact symbol comes first, then prefixes, then a word of the name, then the rest', () => {
    const rows = [
      eq('ITC', 'NSE', 'ITC LTD'),
      eq('NIFTYBEES', 'NSE', 'NIPPON INDIA ETF NIFTY BEES'),
      { symbol: 'NIFTY', exchange: 'NSE_INDEX', name: 'NIFTY 50' },
      eq('SETFNIF50', 'NSE', 'SBI NIFTY 50 ETF'),
    ]
    expect(ids(rankResults(rows, 'NIFTY'))).toEqual([
      'NSE_INDEX:NIFTY',
      'NSE:NIFTYBEES',
      'NSE:SETFNIF50',
      'NSE:ITC',
    ])
  })

  test('an underlying typed in full: its stock, then its futures and options, nearest expiry first', () => {
    const rows = [
      opt('TATAPOWER', '23-FEB-27', 260, 'CE'),
      fut('TATAPOWER', '23-FEB-27'),
      opt('TATAPOWER', '29-DEC-26', 280, 'PE'),
      fut('TATAPOWER', '25-JAN-27'),
      opt('TATAPOWER', '29-DEC-26', 280, 'CE'),
      fut('TATAPOWER', '29-DEC-26'),
      opt('TATAPOWER', '29-DEC-26', 260, 'CE'),
      eq('TATAPOWER', 'BSE', 'TATA POWER'),
      eq('TATAPOWER', 'NSE', 'TATA POWER'),
    ]
    expect(ids(rankResults(rows, 'TATAPOWER'))).toEqual([
      'NSE:TATAPOWER',
      'BSE:TATAPOWER',
      'NFO:TATAPOWER29DEC26FUT',
      'NFO:TATAPOWER25JAN27FUT',
      'NFO:TATAPOWER23FEB27FUT',
      'NFO:TATAPOWER29DEC26260CE',
      'NFO:TATAPOWER29DEC26280CE',
      'NFO:TATAPOWER29DEC26280PE',
      'NFO:TATAPOWER23FEB27260CE',
    ])
  })

  test('numbers in symbols sort as numbers; rows of no expiry keep a stable order', () => {
    const rows = ['C10', 'C2', 'C1'].map((s) => ({
      symbol: s,
      exchange: 'NFO',
      instrumenttype: 'CE',
    }))
    expect(ids(rankResults(rows, 'ZZ'))).toEqual(['NFO:C1', 'NFO:C2', 'NFO:C10'])
  })

  test('the input is left as it was', () => {
    const rows = [eq('B'), eq('A')]
    rankResults(rows, 'A')
    expect(ids(rows)).toEqual(['NSE:B', 'NSE:A'])
  })
})

describe('displayOf', () => {
  test('an option reads "TATAPOWER 260 CE · 23 Feb 27", the raw symbol kept in the line under it', () => {
    expect(displayOf(opt('TATAPOWER', '23-FEB-27', 260, 'CE'))).toEqual({
      title: 'TATAPOWER 260 CE · 23 Feb 27',
      subtitle: 'NFO · TATAPOWER23FEB27260CE',
    })
    expect(displayOf(opt('NIFTY', '30-DEC-26', 25850.5, 'PE')).title).toBe(
      'NIFTY 25850.5 PE · 30 Dec 26',
    )
  })

  test('a future reads "TATASTEEL FUT · 29 Dec 26"', () => {
    expect(displayOf(fut('TATASTEEL', '29-DEC-26'))).toEqual({
      title: 'TATASTEEL FUT · 29 Dec 26',
      subtitle: 'NFO · TATASTEEL29DEC26FUT',
    })
  })

  test('a contract without the expiry and strike fields is read from its symbol', () => {
    expect(
      displayOf({ symbol: 'BANKNIFTY27JAN2654000CE', exchange: 'NFO', instrumenttype: 'OPTIDX' })
        .title,
    ).toBe('BANKNIFTY 54000 CE · 27 Jan 26')
    expect(displayOf({ symbol: 'CRUDEOIL19JAN26FUT', exchange: 'MCX' }).title).toBe(
      'CRUDEOIL FUT · 19 Jan 26',
    )
  })

  test('a stock is its symbol over its name and exchange, the name trimmed: no double space', () => {
    expect(displayOf(eq('TATACAP', 'BSE', 'TATA CAPITAL '))).toEqual({
      title: 'TATACAP',
      subtitle: 'TATA CAPITAL · BSE',
    })
    expect(displayOf({ symbol: 'NIFTY', exchange: 'NSE_INDEX' })).toEqual({
      title: 'NIFTY',
      subtitle: 'NSE_INDEX',
    })
  })

  test('a symbol of no known shape stays as it is', () => {
    expect(displayOf({ symbol: 'BTCUSDT', exchange: 'CRYPTO', instrumenttype: 'FUT' }).title).toBe(
      'BTCUSDT',
    )
  })
})

test('expiryLabel: 23-FEB-27 and 23FEB27 read 23 Feb 27; anything else stays', () => {
  expect(expiryLabel('23-FEB-27')).toBe('23 Feb 27')
  expect(expiryLabel('23FEB27')).toBe('23 Feb 27')
  expect(expiryLabel('23-FEB-2027')).toBe('23 Feb 27')
  expect(expiryLabel('next week')).toBe('next week')
})
