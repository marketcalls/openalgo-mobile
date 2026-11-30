// Exchange rules: the accepted set per server version (C2) and the ticket rules (C9,
// frontend/src/lib/trading/terminal.ts:891-905).
import type { ServerProduct } from '~/core/config/product'
import { atLeast } from '~/core/config/version'
import type { Product } from '../types'

/** Exchanges that show a price and nothing else: no ladder, no ticket. */
export const QUOTE_ONLY: ReadonlySet<string> = new Set([
  'NSE_INDEX',
  'BSE_INDEX',
  'MCX_INDEX',
  'GLOBAL_INDEX',
])

/** Quantity is entered in lots here, and the products are MIS and NRML. */
export const DERIVATIVE_EXCHANGES: ReadonlySet<string> = new Set([
  'NFO',
  'BFO',
  'CDS',
  'BCD',
  'MCX',
  'NCO',
  'NCDEX',
  'CRYPTO',
])

export const isQuoteOnly = (ex: string): boolean => QUOTE_ONLY.has(ex)
/** The section label for an exchange: the index exchanges share one. */
export const exchangeLabel = (ex: string): string => (isQuoteOnly(ex) ? 'INDICES' : ex)
export const usesLots = (ex: string): boolean => DERIVATIVE_EXCHANGES.has(ex)

export const productOptionsFor = (ex: string): Product[] =>
  usesLots(ex) ? ['MIS', 'NRML'] : ['MIS', 'CNC']

export const defaultProduct = (ex: string): Product => (usesLots(ex) ? 'NRML' : 'CNC')

// utils/constants.py:52-67, from 2.0.0.0.
const BASE = ['NSE', 'NFO', 'CDS', 'BSE', 'BFO', 'BCD', 'MCX', 'NCDEX', 'NSE_INDEX', 'BSE_INDEX']

/** Every exchange any supported server version accepts. */
export const ALL_EXCHANGES: readonly string[] = [
  ...BASE,
  'CRYPTO',
  'NCO',
  'MCX_INDEX',
  'GLOBAL_INDEX',
]

/**
 * The versions that add exchanges, per product: on OpenAlgo web 2.0.0.1 adds CRYPTO and 2.0.1.0
 * NCO and two indices; OpenAlgo Desktop (owner 2026-11-30) has them all from 1.0.0, to be checked
 * when it ships device sign-in, as core/capabilities/gates.ts's DESKTOP_VERSION_GATES.
 */
const EXCHANGE_FLOORS: Readonly<Record<ServerProduct, { crypto: string; nco: string }>> = {
  web: { crypto: '2.0.0.1', nco: '2.0.1.0' },
  desktop: { crypto: '1.0.0', nco: '1.0.0' },
}

/** The exchanges a server of `product` at `version` accepts. */
export function searchExchanges(version: string | null, product: ServerProduct): string[] {
  const floors = EXCHANGE_FLOORS[product]
  const out = [...BASE]
  if (atLeast(version, floors.crypto)) out.push('CRYPTO')
  if (atLeast(version, floors.nco)) out.push('NCO', 'MCX_INDEX', 'GLOBAL_INDEX')
  return out
}
