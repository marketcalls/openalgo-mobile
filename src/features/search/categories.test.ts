import { CATEGORY_LABEL, inCategory, SEARCH_CATEGORIES, type SearchCategory } from './categories'

type Shape = { exchange: string; instrumenttype?: string | null }

/** The tabs a row shows in, in the tabs' order. */
const tabsOf = (row: Shape): SearchCategory[] => SEARCH_CATEGORIES.filter((c) => inCategory(row, c))

test('the tabs, in order, with their words', () => {
  expect(SEARCH_CATEGORIES).toEqual([
    'ALL',
    'STOCKS',
    'FUTURES',
    'OPTIONS',
    'INDICES',
    'COMMODITIES',
    'CURRENCY',
  ])
  expect(SEARCH_CATEGORIES.map((c) => CATEGORY_LABEL[c])).toEqual([
    'All',
    'Stocks',
    'Futures',
    'Options',
    'Indices',
    // short enough that the strip reads as tabs, not a cut word (UX review 2026-12-07)
    'Commodity',
    'Currency',
  ])
})

test("design 8.3's mapping over broker-specific shapes (RF 4)", () => {
  const table: [Shape, SearchCategory[]][] = [
    // a cash share: EQ, or no type at all, on NSE or BSE
    [{ exchange: 'NSE', instrumenttype: 'EQ' }, ['ALL', 'STOCKS']],
    [{ exchange: 'NSE', instrumenttype: '' }, ['ALL', 'STOCKS']],
    [{ exchange: 'BSE', instrumenttype: null }, ['ALL', 'STOCKS']],
    [{ exchange: 'NSE' }, ['ALL', 'STOCKS']],
    [{ exchange: 'BSE', instrumenttype: ' eq ' }, ['ALL', 'STOCKS']],
    // a future, in any spelling; an exchange's own tab as well
    [{ exchange: 'NFO', instrumenttype: 'FUTSTK' }, ['ALL', 'FUTURES']],
    [{ exchange: 'NFO', instrumenttype: 'FUTIDX' }, ['ALL', 'FUTURES']],
    [{ exchange: 'MCX', instrumenttype: 'FUTCOM' }, ['ALL', 'FUTURES', 'COMMODITIES']],
    [{ exchange: 'BFO', instrumenttype: 'fut' }, ['ALL', 'FUTURES']],
    [{ exchange: 'CDS', instrumenttype: 'FUTCUR' }, ['ALL', 'FUTURES', 'CURRENCY']],
    [{ exchange: 'BCD', instrumenttype: 'FUTCUR' }, ['ALL', 'FUTURES', 'CURRENCY']],
    // an option: CE, PE or any OPT type; an MCX option is in Options and Commodities
    [{ exchange: 'NFO', instrumenttype: 'OPTIDX' }, ['ALL', 'OPTIONS']],
    [{ exchange: 'NFO', instrumenttype: 'CE' }, ['ALL', 'OPTIONS']],
    [{ exchange: 'BFO', instrumenttype: 'PE' }, ['ALL', 'OPTIONS']],
    [{ exchange: 'MCX', instrumenttype: 'OPTFUT' }, ['ALL', 'OPTIONS', 'COMMODITIES']],
    [{ exchange: 'CDS', instrumenttype: 'OPTCUR' }, ['ALL', 'OPTIONS', 'CURRENCY']],
    // an F&O type on a cash exchange is not a stock
    [{ exchange: 'NSE', instrumenttype: 'FUTSTK' }, ['ALL', 'FUTURES']],
    // an index: NSE_INDEX or BSE_INDEX, whatever its type
    [{ exchange: 'NSE_INDEX', instrumenttype: 'INDEX' }, ['ALL', 'INDICES']],
    [{ exchange: 'BSE_INDEX', instrumenttype: null }, ['ALL', 'INDICES']],
    // a commodity or a currency row of no known type is still in its exchange's tab
    [{ exchange: 'MCX', instrumenttype: null }, ['ALL', 'COMMODITIES']],
    [{ exchange: 'CDS' }, ['ALL', 'CURRENCY']],
    // what no tab names is in All only
    [{ exchange: 'MCX_INDEX', instrumenttype: 'INDEX' }, ['ALL']],
    [{ exchange: 'CRYPTO', instrumenttype: null }, ['ALL']],
    [{ exchange: 'CRYPTO', instrumenttype: 'SPOT' }, ['ALL']],
  ]
  for (const [row, tabs] of table) expect([row, tabsOf(row)]).toEqual([row, tabs])
})
