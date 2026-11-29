import { ENDPOINTS, type EndpointId } from '~/core/http/endpoints'
import { userMessage } from '~/core/http/errors'
import { ENDPOINT_SCOPE, refusalFor } from './scopes'

// Design table 8.2, row by row.
const TABLE: [readonly string[], string][] = [
  [
    [
      'funds',
      'orderbook',
      'tradebook',
      'positionbook',
      'holdings',
      'orderstatus',
      'margin',
      'analyzer',
      'gttorderbook',
      'portfolio/holdings',
    ],
    'read:account',
  ],
  [
    [
      'placeorder',
      'placesmartorder',
      'modifyorder',
      'cancelorder',
      'cancelallorder',
      'closeposition',
      'basketorder',
      'splitorder',
      'optionsorder',
      'optionsmultiorder',
      'placegttorder',
      'modifygttorder',
      'cancelgttorder',
    ],
    'write:orders',
  ],
  [
    [
      'search',
      'symbol',
      'expiry',
      'quotes',
      'multiquotes',
      'depth',
      'history',
      'intervals',
      'market/timings',
      'market/holidays',
      'optionchain',
      'multioptiongreeks',
      'portfolio/backtest',
      'portfolio/tearsheet',
      'sip/backtest',
      'sectorrotation',
      'instruments',
      'portfolio/benchmarks',
    ],
    'read:market',
  ],
  [['sip/frequencies', 'sectorrotation/options'], 'none'],
  [['ping'], 'any'],
  [['analyzer/toggle'], 'not_for_devices'],
]

test('ENDPOINT_SCOPE is design table 8.2, and maps every endpoint the app calls', () => {
  const fromTable = Object.fromEntries(
    TABLE.flatMap(([ids, scope]) => ids.map((id) => [id, scope])),
  )
  expect(ENDPOINT_SCOPE).toEqual(fromTable)
  expect(Object.keys(ENDPOINT_SCOPE).sort()).toEqual(Object.keys(ENDPOINTS).sort())
})

test('the keyless routes are exactly the GETs that take no key', () => {
  const none = Object.entries(ENDPOINT_SCOPE)
    .filter(([, s]) => s === 'none')
    .map(([id]) => id)
  expect(none.every((id) => ENDPOINTS[id as EndpointId].method === 'GET')).toBe(true)
})

describe('refusalFor', () => {
  const ALL = ['read:market', 'read:account', 'write:orders'] as const
  const VIEW_ONLY = ['read:market', 'read:account'] as const

  test('a full grant sends everything but the toggle', () => {
    for (const id of Object.keys(ENDPOINT_SCOPE) as EndpointId[]) {
      if (id === 'analyzer/toggle') continue
      expect(refusalFor(id, ALL)).toBeNull()
    }
  })

  test('a view-only device refuses every order write unsent, with the trading sentence', () => {
    for (const id of TABLE[1]?.[0] ?? []) {
      const e = refusalFor(id as EndpointId, VIEW_ONLY)
      expect(e?.kind).toBe('NotPermitted')
      expect(e?.status).toBe(0)
      expect(e && userMessage(e)).toBe(
        'This phone was signed in without Trading. To trade here, sign out of this device and sign in again with Trading ticked.',
      )
    }
    expect(refusalFor('funds', VIEW_ONLY)).toBeNull()
    expect(refusalFor('ping', VIEW_ONLY)).toBeNull()
  })

  test('the mode switch is refused whatever the token holds, with its own sentence', () => {
    const e = refusalFor('analyzer/toggle', ALL)
    expect(e?.kind).toBe('NotPermitted')
    expect(e && userMessage(e)).toBe(
      'On a signed-in device, switch LIVE and ANALYZE on the OpenAlgo web.',
    )
  })

  test('a read scope that is missing names itself; ping needs any scope', () => {
    const e = refusalFor('quotes', ['read:account'])
    expect(e && userMessage(e)).toBe('This device was not given market data access.')
    expect(refusalFor('ping', [])?.kind).toBe('NotPermitted')
    expect(refusalFor('sip/frequencies', [])).toBeNull()
  })
})
