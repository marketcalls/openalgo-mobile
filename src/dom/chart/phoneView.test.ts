// The phone's own view (phoneView.ts): a saved state's view is left out, the rest kept.
import { phoneViewStorage, VIEW_SETTINGS, withoutSavedView } from './phoneView'

const SAVED = {
  version: 1,
  symbol: 'INFY',
  exchange: 'NSE',
  interval: '5m',
  chartType: 'candles',
  chart: {
    viewport: { from: 3, to: 300 },
    barSpacing: 1.2,
    navigation: {
      defaultVisibleBars: 0,
      defaultBarSpacing: 2,
      mousePan: 'both',
      zoomEnabled: true,
    },
    indicators: [{ indicatorId: 'rsi' }],
    grid: { vertLines: false },
  },
  rail: { magnet: 'weak' },
}

describe('the phone view', () => {
  test('a state loses its bar positions, spacing and navigation defaults, and keeps the rest', () => {
    expect(withoutSavedView(SAVED)).toEqual({
      ...SAVED,
      chart: {
        navigation: { mousePan: 'both', zoomEnabled: true },
        indicators: [{ indicatorId: 'rsi' }],
        grid: { vertLines: false },
      },
    })
    // the caller's state is not changed
    expect(SAVED.chart.viewport).toEqual({ from: 3, to: 300 })
  })

  test('a state with no chart, or no navigation, or not an object, is as it was', () => {
    expect(withoutSavedView({ version: 1, interval: '15m' })).toEqual({
      version: 1,
      interval: '15m',
    })
    expect(withoutSavedView({ chart: { barSpacing: 3 } })).toEqual({ chart: {} })
    expect(withoutSavedView(null)).toBeNull()
    expect(withoutSavedView('text')).toBe('text')
  })

  test('the navigation defaults are the flat settings left out', () => {
    expect([...VIEW_SETTINGS]).toEqual([
      'navigation.defaultVisibleBars',
      'navigation.defaultBarSpacing',
    ])
  })

  test("the storage reads the widget's state without its view; other keys and writes pass through", async () => {
    const data = new Map<string, string>([
      ['oac-widget:chart:state', JSON.stringify(SAVED)],
      ['oac-widget:chart:rail', '{"magnet":"weak"}'],
      ['oac-widget:chart:bad', 'x'],
    ])
    const storage = phoneViewStorage({
      entries: async (prefix) => [...data].filter(([k]) => k.startsWith(prefix)),
      getItem: async (k) => data.get(k) ?? null,
      setItem: async (k, v) => void data.set(k, v),
      removeItem: async (k) => void data.delete(k),
    })
    const state = JSON.parse((await storage.getItem?.('oac-widget:chart:state')) as string)
    expect(state.chart.viewport).toBeUndefined()
    expect(state.chart.barSpacing).toBeUndefined()
    expect(state.chart.indicators).toEqual([{ indicatorId: 'rsi' }])
    expect(await storage.getItem?.('oac-widget:chart:rail')).toBe('{"magnet":"weak"}')
    expect(await storage.getItem?.('oac-widget:chart:missing')).toBeNull()
    // the widget's own load: its namespace at once
    const loaded = new Map(await storage.entries('oac-widget:chart:'))
    expect(
      JSON.parse(loaded.get('oac-widget:chart:state') as string).chart.viewport,
    ).toBeUndefined()
    expect(loaded.get('oac-widget:chart:rail')).toBe('{"magnet":"weak"}')
    expect(loaded.get('oac-widget:chart:bad')).toBe('x')
    // the widget's own writes are untouched: what it saves is what native keeps
    await storage.setItem('oac-widget:chart:state', JSON.stringify(SAVED))
    expect(JSON.parse(data.get('oac-widget:chart:state') as string).chart.barSpacing).toBe(1.2)
  })

  test('a saved state that is not JSON is read as it is, for the widget to report', async () => {
    const storage = phoneViewStorage({
      entries: async () => [],
      getItem: async () => '{not json',
      setItem: async () => {},
      removeItem: async () => {},
    })
    expect(await storage.getItem?.('oac-widget:chart:state')).toBe('{not json')
  })
})
