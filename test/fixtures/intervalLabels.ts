// The openalgo-charts 2.7.5 widget's pill label (`intervalLabel`) for every interval code the
// server's `history` accepts (src/market/chart/intervals.ts HISTORY_INTERVALS). The chart page's
// test (src/dom/chart/chart.test.ts) holds the widget to these; native's test
// (src/market/chart/intervalSheet.test.ts) holds the bar's own intervalLabel to them. A WebView
// page may not import native code (dom-content-allowlist), nor native code the chart library
// (chart-libraries-in-dom-pages), so these literals are the tie: a library or app change that
// would make the bar spell an interval otherwise than the widget fails one of the two tests.
export const HISTORY_INTERVAL_LABELS: Readonly<Record<string, string>> = {
  '1s': '1s',
  '5s': '5s',
  '10s': '10s',
  '15s': '15s',
  '30s': '30s',
  '45s': '45s',
  '1m': '1m',
  '2m': '2m',
  '3m': '3m',
  '5m': '5m',
  '10m': '10m',
  '15m': '15m',
  '20m': '20m',
  '30m': '30m',
  '1h': '1h',
  '2h': '2h',
  '3h': '3h',
  '4h': '4h',
  D: 'D',
  W: 'W',
  M: 'M',
}
