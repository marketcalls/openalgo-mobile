import { DEFAULT_UNDERLYINGS, FALLBACK_EXCHANGES, TOOLS } from '../tools/registry'
import { BROKERS } from './registry'
import { brokerCaps } from './seed'

describe('brokerCaps', () => {
  test('filters to what the server version accepts', () => {
    expect(brokerCaps('zerodha', '2.0.0.0', 'web').supported_exchanges).not.toContain('NCO')
    expect(brokerCaps('zerodha', '2.0.3.5', 'web').supported_exchanges).toContain('NCO')
    expect(brokerCaps('zerodha', '2.0.3.5', 'web').supported_exchanges).toContain('GLOBAL_INDEX')
    expect(brokerCaps('zerodha', '2.0.0.0', 'web').supported_exchanges.slice(0, 3)).toEqual([
      'NSE',
      'BSE',
      'NFO',
    ])
  })

  test("owner 2026-11-30: an OpenAlgo Desktop's version is read against Desktop's floors", () => {
    expect(brokerCaps('zerodha', '1.0.11', 'desktop').supported_exchanges).toEqual(
      brokerCaps('zerodha', '2.0.3.5', 'web').supported_exchanges,
    )
    expect(brokerCaps('zerodha', '1.0.11', 'web').supported_exchanges).not.toContain('NCO')
  })

  test('zerodha is IN_stock without leverage', () => {
    expect(brokerCaps('zerodha', '2.0.3.5', 'web')).toMatchObject({
      broker_name: 'zerodha',
      broker_type: 'IN_stock',
      leverage_config: false,
    })
  })

  test('an unknown broker gets the web fallback, filtered the same way', () => {
    expect(brokerCaps('nobroker', '2.0.3.5', 'web').supported_exchanges).toEqual([
      ...FALLBACK_EXCHANGES,
    ])
    expect(brokerCaps(null, '2.0.0.0', 'web').supported_exchanges).toEqual(
      FALLBACK_EXCHANGES.filter((e) => e !== 'CRYPTO'),
    )
    expect(brokerCaps(null, null, 'web').broker_type).toBe('IN_stock')
  })

  test('a crypto broker keeps CRYPTO only from 2.0.0.1', () => {
    const name = Object.keys(BROKERS).find((n) => BROKERS[n]?.type === 'crypto')
    expect(name).toBeDefined()
    expect(brokerCaps(name ?? '', '2.0.0.0', 'web').supported_exchanges).not.toContain('CRYPTO')
    expect(brokerCaps(name ?? '', '2.0.3.5', 'web').supported_exchanges).toContain('CRYPTO')
  })
})

describe('generated registries', () => {
  test("18 tools (the web's 20 less the two the app does not ship), the web underlyings", () => {
    expect(TOOLS).toHaveLength(18)
    expect(TOOLS[0]?.id).toBe('strategybuilder')
    expect(DEFAULT_UNDERLYINGS.NFO).toEqual(['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY'])
  })
})
