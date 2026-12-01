import { type BrokerCaps, brokerCaps } from '~/market/brokers/seed'
import { TOOLS } from '~/market/tools/registry'
import {
  type BrokerCapsJson,
  CHART_PANELS,
  CHART_RANGE_IDS,
  CHART_TOPICS,
  isChartCommand,
  isNativeToDomBatch,
  TOOL_PAGE_IDS,
} from './protocol'
import { NativeToDomBatchSchema } from './schemas'

const good = [
  { kind: 'socket', sid: 1, event: 'open' },
  { kind: 'socket', sid: 2, event: 'message', data: '{}' },
  { kind: 'push', topic: CHART_TOPICS.redraw, payload: { a: [1] } },
]
const bad = [
  {},
  [{ kind: 'eval', code: 'x' }],
  [{ kind: 'socket', sid: 1, event: 'message' }],
  [{ kind: 'socket', sid: 1000, event: 'open' }],
  [{ kind: 'socket', sid: 1, event: 'open', extra: 1 }],
  [{ kind: 'push', topic: 1, payload: null }],
  [{ kind: 'push', topic: 't' }],
  [{ kind: 'push', topic: 't', payload: 1, extra: 1 }],
  [null],
  [{ kind: 'socket', sid: 1.5, event: 'open' }],
]

test('the guard accepts a native batch, empty included', () => {
  expect(isNativeToDomBatch(good)).toBe(true)
  expect(isNativeToDomBatch([])).toBe(true)
})

test('the guard refuses what the schema refuses', () => {
  for (const b of bad) {
    expect(isNativeToDomBatch(b)).toBe(false)
    expect(NativeToDomBatchSchema.safeParse(b).success).toBe(false)
  }
})

test('every tool page is a tool of the pinned frontend, once', () => {
  const tools = new Set(TOOLS.map((t) => t.id))
  for (const page of TOOL_PAGE_IDS) expect(tools.has(page)).toBe(true)
  expect(new Set(TOOL_PAGE_IDS).size).toBe(TOOL_PAGE_IDS.length)
})

test("the seed's broker capabilities are the protocol's BrokerCapsJson, both ways", () => {
  // protocol.ts imports nothing from market, so the two declarations are held together here
  const caps: BrokerCapsJson = brokerCaps('zerodha', '2.0.3.5', 'web')
  const back: BrokerCaps = caps
  expect(Object.keys(back).sort()).toEqual([
    'broker_name',
    'broker_type',
    'leverage_config',
    'supported_exchanges',
  ])
})

test('chart.command is one topic; its ranges and panels are fixed lists', () => {
  expect(CHART_TOPICS.command).toBe('chart.command')
  expect([...CHART_RANGE_IDS]).toEqual(['1D', '5D', '1M', '3M', '6M', 'YTD', '1Y', '5Y', 'ALL'])
  expect([...CHART_PANELS]).toEqual(['indicators', 'settings', 'objects', 'dateNavigation'])
})

test('isChartCommand takes each command as native builds it', () => {
  const good = [
    { cmd: 'interval', code: '15m' },
    { cmd: 'interval', code: 'D' },
    { cmd: 'range', id: 'YTD' },
    { cmd: 'chartType', id: 'heikin-ashi' },
    { cmd: 'open', panel: 'dateNavigation' },
    { cmd: 'drawing', on: false },
    { cmd: 'symbol', inst: { exchange: 'NSE_INDEX', symbol: 'NIFTY' } },
  ]
  for (const c of good) expect(isChartCommand(c)).toBe(true)
})

test('isChartCommand refuses an extra key, a wrong type, an unknown value or a malformed instrument', () => {
  const bad = [
    { cmd: 'interval', code: '15m', x: 1 },
    { cmd: 'interval', code: '15 m' },
    { cmd: 'range', id: '2D' },
    { cmd: 'chartType', id: 'Heikin Ashi' },
    { cmd: 'open', panel: 'alerts' },
    { cmd: 'drawing', on: 'yes' },
    { cmd: 'symbol', inst: { exchange: 'nse', symbol: 'INFY' } },
    { cmd: 'symbol', inst: { exchange: 'NSE', symbol: 'X'.repeat(65) } },
    { cmd: 'placeorder' },
    null,
    [],
  ]
  for (const c of bad) expect(isChartCommand(c)).toBe(false)
})
