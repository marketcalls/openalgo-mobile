// The chart sync fixture's custom indicator (design 13): a band around each bar's typical price.
// Computation only, so it can run in a worker: no DOM, no chart object, no network.
export default function (api) {
  api.registerIndicator({
    id: 'vwap_bands',
    name: 'VWAP Bands (fixture)',
    category: 'Custom',
    placement: 'onchart',
    inputs: [{ key: 'width', type: 'number', label: 'Width %', default: 1, min: 0.1, max: 10 }],
    plots: [
      { key: 'upper', type: 'line', label: 'Upper' },
      { key: 'lower', type: 'line', label: 'Lower' },
    ],
    calc(bars, settings) {
      const w = Number(settings.width) / 100
      const upper = []
      const lower = []
      for (const b of bars) {
        const tp = (b.high + b.low + b.close) / 3
        upper.push(tp * (1 + w))
        lower.push(tp * (1 - w))
      }
      return { upper, lower }
    },
  })
}
