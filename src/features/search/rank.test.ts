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

  // UX re-score 2026-12-07: "NIFTY 25700 ce" listed FINNIFTY's 25700 calls first
  test("a query's first word is an exact underlying before anything else: NIFTY's contracts before FINNIFTY's", () => {
    const rows = [
      opt('FINNIFTY', '29-DEC-26', 25700, 'CE'),
      opt('FINNIFTY', '25-JAN-27', 25700, 'CE'),
      opt('NIFTY', '15-DEC-26', 25700, 'CE'),
      opt('NIFTY', '08-DEC-26', 25700, 'CE'),
    ]
    expect(ids(rankResults(rows, 'NIFTY 25700 CE'))).toEqual([
      'NFO:NIFTY08DEC2625700CE',
      'NFO:NIFTY15DEC2625700CE',
      'NFO:FINNIFTY29DEC2625700CE',
      'NFO:FINNIFTY25JAN2725700CE',
    ])
  })

  // UX re-score 2026-12-07: NIFTY's options started at deep in-the-money 22050
  test("with the underlying's last price known, an expiry's options list nearest the money first", () => {
    const strikes = [22050, 22100, 25700, 25750, 25800, 26000]
    const rows = [
      ...strikes.flatMap((k) => [
        opt('NIFTY', '08-DEC-26', k, 'CE'),
        opt('NIFTY', '08-DEC-26', k, 'PE'),
      ]),
      opt('NIFTY', '15-DEC-26', 25750, 'CE'),
    ]
    const asked: string[] = []
    const spotOf = (base: string, exchange: string) => {
      asked.push(`${exchange}:${base}`)
      return base === 'NIFTY' ? 25763.85 : undefined
    }
    expect(ids(rankResults(rows, 'NIFTY', spotOf)).slice(0, 7)).toEqual([
      'NFO:NIFTY08DEC2625750CE',
      'NFO:NIFTY08DEC2625750PE',
      'NFO:NIFTY08DEC2625800CE',
      'NFO:NIFTY08DEC2625800PE',
      'NFO:NIFTY08DEC2625700CE',
      'NFO:NIFTY08DEC2625700PE',
      'NFO:NIFTY08DEC2626000CE',
    ])
    // the nearest expiry still comes first: the next one after all of it
    expect(ids(rankResults(rows, 'NIFTY', spotOf)).at(-1)).toBe('NFO:NIFTY15DEC2625750CE')
    // asked once per underlying
    expect(new Set(asked)).toEqual(new Set(['NFO:NIFTY']))
    // no price known: the strikes in order, as before
    expect(ids(rankResults(rows, 'NIFTY', () => undefined)).slice(0, 2)).toEqual([
      'NFO:NIFTY08DEC2622050CE',
      'NFO:NIFTY08DEC2622050PE',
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
