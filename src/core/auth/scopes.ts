// What each /api/v1 endpoint the app calls needs from a device token (design 8.2, from the PRD's
// scope map). A Record, so a new endpoint id fails the typecheck until it is mapped here.
import type { EndpointId } from '~/core/http/endpoints'
import { ApiError } from '~/core/http/errors'
import type { DeviceScope } from './contract'

/**
 * `any`: any granted scope (ping). `not_for_devices`: refused unsent whatever the token holds.
 * `none`: a keyless route, sent without a credential on both paths.
 */
export type EndpointScope = DeviceScope | 'any' | 'not_for_devices' | 'none'

const ACCOUNT: DeviceScope = 'read:account'
const ORDERS: DeviceScope = 'write:orders'
const MARKET: DeviceScope = 'read:market'

export const ENDPOINT_SCOPE: Record<EndpointId, EndpointScope> = {
  funds: ACCOUNT,
  orderbook: ACCOUNT,
  tradebook: ACCOUNT,
  positionbook: ACCOUNT,
  holdings: ACCOUNT,
  orderstatus: ACCOUNT,
  margin: ACCOUNT,
  analyzer: ACCOUNT,
  gttorderbook: ACCOUNT,
  'portfolio/holdings': ACCOUNT,
  placeorder: ORDERS,
  placesmartorder: ORDERS,
  modifyorder: ORDERS,
  cancelorder: ORDERS,
  cancelallorder: ORDERS,
  closeposition: ORDERS,
  basketorder: ORDERS,
  splitorder: ORDERS,
  optionsorder: ORDERS,
  optionsmultiorder: ORDERS,
  placegttorder: ORDERS,
  modifygttorder: ORDERS,
  cancelgttorder: ORDERS,
  search: MARKET,
  symbol: MARKET,
  expiry: MARKET,
  quotes: MARKET,
  multiquotes: MARKET,
  depth: MARKET,
  history: MARKET,
  intervals: MARKET,
  'market/timings': MARKET,
  'market/holidays': MARKET,
  optionchain: MARKET,
  multioptiongreeks: MARKET,
  'portfolio/backtest': MARKET,
  'portfolio/tearsheet': MARKET,
  'sip/backtest': MARKET,
  sectorrotation: MARKET,
  instruments: MARKET,
  'portfolio/benchmarks': MARKET,
  'sip/frequencies': 'none',
  'sectorrotation/options': 'none',
  ping: 'any',
  // It switches every surface of the install between Sandbox and Live (PRD M-3).
  'analyzer/toggle': 'not_for_devices',
}

/** The PRD's sentences for a read scope the device was not given. */
const NOT_GIVEN: Partial<Record<DeviceScope, string>> = {
  'read:market': 'This device was not given market data access.',
  'read:account': 'This device was not given account access.',
}

/**
 * The NotPermitted error a device gives before sending `id` with `granted`, or null when it may
 * send. Nothing is sent for a refusal (design 8.4: view only, the toggle).
 */
export function refusalFor(id: EndpointId, granted: readonly DeviceScope[]): ApiError | null {
  const need = ENDPOINT_SCOPE[id]
  if (need === 'none') return null
  if (need === 'any') {
    return granted.length > 0
      ? null
      : new ApiError({ kind: 'NotPermitted', status: 0, endpoint: id })
  }
  if (need !== 'not_for_devices' && granted.includes(need)) return null
  // The trading copy and the toggle's are userMessage's own; a read names what is missing.
  const serverMessage = need === 'not_for_devices' ? undefined : NOT_GIVEN[need]
  return new ApiError({ kind: 'NotPermitted', status: 0, endpoint: id, serverMessage })
}
