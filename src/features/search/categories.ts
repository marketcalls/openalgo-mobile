// Search's category tabs (0.3.0 design 2.7, 8.3): one server search, filtered on the phone by
// each row's exchange and instrument type. A row can be in two tabs (an MCX future is in Futures
// and Commodities); a row no tab names (MCX_INDEX, CRYPTO) is in All only.
import type { Instrument } from '~/core/http/schemas'

export const SEARCH_CATEGORIES = [
  'ALL',
  'STOCKS',
  'FUTURES',
  'OPTIONS',
  'INDICES',
  'COMMODITIES',
  'CURRENCY',
] as const
export type SearchCategory = (typeof SEARCH_CATEGORIES)[number]

export const CATEGORY_LABEL: Readonly<Record<SearchCategory, string>> = {
  ALL: 'All',
  STOCKS: 'Stocks',
  FUTURES: 'Futures',
  OPTIONS: 'Options',
  INDICES: 'Indices',
  // short, so the strip's last tabs read as tabs past the edge, not a cut word
  COMMODITIES: 'Commodity',
  CURRENCY: 'Currency',
}

/** What a tab holds, for "No futures in these results". */
export const CATEGORY_NOUN: Readonly<Record<SearchCategory, string>> = {
  ALL: 'symbols',
  STOCKS: 'stocks',
  FUTURES: 'futures',
  OPTIONS: 'options',
  INDICES: 'indices',
  COMMODITIES: 'commodities',
  CURRENCY: 'currency contracts',
}

/**
 * Whether a search row belongs in a tab. Brokers spell the type differently (EQ or none for a
 * share; FUTSTK, FUTIDX, FUTCOM, FUTCUR for a future; OPTIDX, OPTFUT, CE, PE for an option), so
 * the type is read trimmed and upper-cased, and only its family is matched.
 */
export function inCategory(
  row: Pick<Instrument, 'exchange' | 'instrumenttype'>,
  c: SearchCategory,
): boolean {
  const t = (row.instrumenttype ?? '').trim().toUpperCase()
  switch (c) {
    case 'ALL':
      return true
    case 'STOCKS':
      return (row.exchange === 'NSE' || row.exchange === 'BSE') && (t === '' || t === 'EQ')
    case 'FUTURES':
      return t.startsWith('FUT')
    case 'OPTIONS':
      return t === 'CE' || t === 'PE' || t.startsWith('OPT')
    case 'INDICES':
      return row.exchange === 'NSE_INDEX' || row.exchange === 'BSE_INDEX'
    case 'COMMODITIES':
      return row.exchange === 'MCX'
    case 'CURRENCY':
      return row.exchange === 'CDS' || row.exchange === 'BCD'
  }
}
