// Versions the app must match exactly. openalgo-charts is the chart sync web's library (OpenAlgo
// 2.0.3.7, feat/chart-sync: frontend/package.json and the server's versions.json `library`), so the
// phone reads the documents the web writes with the same code; the chart's eager-chunk list is tied
// to it. openalgo-script is the web's compiler, the only implementation of OpenScript, which the
// generated chart runtime (scripts/gen-chart-runtime.mjs) is built from.
export const OPENALGO_CHARTS = '2.7.5'
export const OPENALGO_SCRIPT = '0.9.0'
