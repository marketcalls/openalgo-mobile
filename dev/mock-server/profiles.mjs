// Stock-server behaviour per OpenAlgo version (plan contract S6 and S10-S12). The app signs in
// with device sign-in only (device-only design, 2026-11-29), so 2.0.3.7 is the default
// (state.mjs) and the profile every flow and compat suite runs. The app's gate is discovery, not
// the version (owner, 2026-11-29): 2.0.3.6 is the OpenAlgo candidate (openalgo-chartsync
// feat/chart-sync at ce9097b40), which names 2.0.3.6 and has device sign-in and chart sync, so it
// is 2.0.3.7 in all but the version app-info names. The older rows, without discovery, stay for
// the update screen's tests ("Update OpenAlgo to 2.0.3.7 or later") and the mock's own per-version
// tests.
//
// | id       | app-info | missing  | 4401 | orderStream | 1012 | omitAbsent | with_greeks | portfolio+sip | sectorrotation | device |
// | 1.0.0.41 | 404 html | 404 html |  -   |      -      |  -   |     -      |      -      |       -       |       -        |   -    |
// | 2.0.0.0  |    ✓     | 200 html |  -   |      -      |  -   |     -      |      -      |       -       |       -        |   -    |
// | 2.0.1.6  |    ✓     | 200 html |  ✓   |      ✓      |  -   |     -      |      -      |       -       |       -        |   -    |
// | 2.0.2.0  |    ✓     | 200 html |  ✓   |      ✓      |  -   |     -      |      ✓      |       ✓       |       -        |   -    |
// | 2.0.3.5  |    ✓     | 404 json |  ✓   |      ✓      |  ✓   |     ✓      |      ✓      |       ✓       |       ✓        |   -    |
// | 2.0.3.6  |    ✓     | 404 json |  ✓   |      ✓      |  ✓   |     ✓      |      ✓      |       ✓       |       ✓        |   ✓    |
// | 2.0.3.7  |    ✓     | 404 json |  ✓   |      ✓      |  ✓   |     ✓      |      ✓      |       ✓       |       ✓        |   ✓    |
// | desktop-1.0.11 | ✓  | 404 json |  ✓   |      ✓      |  ✓   |     ✓      |      ✓      |       ✓       |       ✓        |   -    |
//
// desktop-1.0.11 is OpenAlgo Desktop (the Rust/Tauri engine; openalgo-desktop, owner 2026-11-30):
// it mirrors web's /api/v1 and WebSocket on the same ports and answers app-info in web's shape,
// {"status": "success", "version": "1.0.11", "name": "OpenAlgo"}, with no `product` field
// (src-tauri/src/server/routes/auth.rs), and it has no device sign-in discovery yet. Its
// /api/v1 and feed here are 2.0.3.5's: what Desktop really does there is checked when it ships
// device sign-in. Its id is not a version, so `appVersion` is what its app-info names.
//
// device (deviceAuth) is device sign-in (openalgo-deviceauth docs/prd/device-auth.md at c17a4c263;
// the app's design section 16): discovery at /.well-known/openalgo-device, /oauth/device/code,
// token and revoke (deviceAuth.mjs), Bearer tokens on /api/v1 (the gate in rest.mjs) and
// access_token on the live feed (feed.mjs). Every other profile answers discovery and
// /oauth/device/* as a missing route and has no gate. 2.0.3.6 and 2.0.3.7 are otherwise 2.0.3.5.
//
// Chart sync (openalgo docs/prd/chart-sync.md at 6a531eda9; the app's chart sync design 13.1) is
// on the device profiles only, behind the `chartSync` control (off by default, so every flow above
// is as it was): read:charts grantable, discovery's chart_sync block, and GET
// /chart-sync/api/state, /chart-sync/api/modules/<sha256> and /chart-sync/api/instrument
// (chartSync.mjs). Every other profile, and a device profile with the control off, answers those
// paths as a missing route.
//
// The portfolio+sip column is portfolio/{backtest,tearsheet,holdings} and sip/backtest (POST) and
// portfolio/benchmarks and sip/frequencies (GET); sectorrotation is POST sectorrotation and GET
// sectorrotation/options. `expiry` (POST) and `instruments` (GET) exist on every profile.
//
// Every profile from 2.0.0.0 also has multioptiongreeks, the WS ping, history.source and the
// trading endpoints (symbol, the four books, the order writes and margin).
// modeLabels (2.0.1.1): subscribe acks carry the mode label and unsubscribe normalizes the
// mode; before it, the ack echoes the request and unsubscribe matches the numeric mode only.
// exchanges (plan B contract C2, utils/constants.py:52-67): the 2.0.0.0 set, then from 2.0.1.6
// CRYPTO (2.0.0.1) and NCO MCX_INDEX GLOBAL_INDEX (2.0.1.0). fractionalQty (2.0.0.1,
// restx_api/schemas.py:6-19): quantities are Float and a fractional one is refused; before,
// they are Int and 1.5 truncates to 1.
//
// GTT (plan C contract G1-G5): gtt serves the four GTT endpoints (2.0.0.8); sandboxGtt answers
// them in analyzer mode (2.0.1.9; before, a 501); gttStatus is gttorderbook.status (2.0.2.4);
// gttBrokers are the brokers with a gtt_api module, and every other one answers 501 in LIVE.
//
// | id       | gtt | sandboxGtt | gttStatus | gttBrokers                                        |
// | 1.0.0.41 |  -  |     -      |     -     | -                                                 |
// | 2.0.0.0  |  -  |     -      |     -     | -                                                 |
// | 2.0.1.6  |  ✓  |     -      |     -     | zerodha dhan                                      |
// | 2.0.2.0  |  ✓  |     ✓      |     -     | zerodha dhan                                      |
// | 2.0.3.5  |  ✓  |     ✓      |     ✓     | zerodha dhan angel fyers upstox pocketful rupeezy |
// | 2.0.3.6  |  ✓  |     ✓      |     ✓     | zerodha dhan angel fyers upstox pocketful rupeezy |
// | 2.0.3.7  |  ✓  |     ✓      |     ✓     | zerodha dhan angel fyers upstox pocketful rupeezy |

// VALID_EXCHANGES in its own order: the 2.0.0.0 set, and the c8b2896 set.
const EXCHANGES_2_0_0_0 = Object.freeze([
  'NSE',
  'NFO',
  'CDS',
  'BSE',
  'BFO',
  'BCD',
  'MCX',
  'NCDEX',
  'NSE_INDEX',
  'BSE_INDEX',
])
const EXCHANGES_2_0_1_0 = Object.freeze([
  'NSE',
  'NFO',
  'CDS',
  'BSE',
  'BFO',
  'BCD',
  'MCX',
  'NCDEX',
  'NCO',
  'NSE_INDEX',
  'BSE_INDEX',
  'MCX_INDEX',
  'GLOBAL_INDEX',
  'CRYPTO',
])
const GTT_BROKERS_2_0_0_8 = Object.freeze(['zerodha', 'dhan'])
const GTT_BROKERS_C8B2896 = Object.freeze([
  'zerodha',
  'dhan',
  'angel',
  'fyers',
  'upstox',
  'pocketful',
  'rupeezy',
])

const V1 = {
  appInfo: false,
  missing: 'html404',
  authDeadline: false,
  orderStream: false,
  close1012: false,
  omitAbsent: false,
  withGreeks: false,
  portfolioSip: false,
  sectorRotation: false,
  multiOptionGreeks: false,
  wsPing: false,
  historySource: false,
  modeLabels: false,
  trading: false,
  exchanges: EXCHANGES_2_0_0_0,
  fractionalQty: false,
  gtt: false,
  sandboxGtt: false,
  gttStatus: false,
  gttBrokers: Object.freeze([]),
  // Before 2.0.2.2 `intervals` lists the broker map's aliases (Zerodha's 60m), which `history` refuses.
  intervalAliases: true,
  deviceAuth: false,
}
const V2_0_0_0 = {
  ...V1,
  appInfo: true,
  missing: 'html200',
  multiOptionGreeks: true,
  wsPing: true,
  historySource: true,
  trading: true,
}
const V2_0_1_6 = {
  ...V2_0_0_0,
  authDeadline: true,
  orderStream: true,
  modeLabels: true,
  exchanges: EXCHANGES_2_0_1_0,
  fractionalQty: true,
  gtt: true,
  gttBrokers: GTT_BROKERS_2_0_0_8,
}
const V2_0_2_0 = { ...V2_0_1_6, withGreeks: true, portfolioSip: true, sandboxGtt: true }
const V2_0_3_5 = {
  ...V2_0_2_0,
  missing: 'json404',
  close1012: true,
  omitAbsent: true,
  sectorRotation: true,
  gttStatus: true,
  gttBrokers: GTT_BROKERS_C8B2896,
  intervalAliases: false,
}
const V2_0_3_6 = { ...V2_0_3_5, deviceAuth: true }
const V2_0_3_7 = { ...V2_0_3_5, deviceAuth: true }
const DESKTOP_1_0_11 = { ...V2_0_3_5, appVersion: '1.0.11' }

export const PROFILES = Object.freeze({
  '1.0.0.41': Object.freeze(V1),
  '2.0.0.0': Object.freeze(V2_0_0_0),
  '2.0.1.6': Object.freeze(V2_0_1_6),
  '2.0.2.0': Object.freeze(V2_0_2_0),
  '2.0.3.5': Object.freeze(V2_0_3_5),
  '2.0.3.6': Object.freeze(V2_0_3_6),
  '2.0.3.7': Object.freeze(V2_0_3_7),
  'desktop-1.0.11': Object.freeze(DESKTOP_1_0_11),
})

/** The version a profile's app-info names: its id, unless the id is not one (`appVersion`). */
export const appVersionOf = (id) => PROFILES[id]?.appVersion ?? id

const BASE_ENDPOINTS = [
  'ping',
  'search',
  'funds',
  'analyzer',
  'analyzer/toggle',
  'quotes',
  'multiquotes',
  'depth',
  'history',
  'optionchain',
  'basketorder',
  'expiry',
  'intervals',
  'market/timings',
  'market/holidays',
]
const TRADING_ENDPOINTS = [
  'symbol',
  'orderbook',
  'tradebook',
  'positionbook',
  'holdings',
  'placeorder',
  'placesmartorder',
  'splitorder',
  'modifyorder',
  'cancelorder',
  'cancelallorder',
  'closeposition',
  'margin',
]
const GTT_ENDPOINTS = ['placegttorder', 'modifygttorder', 'cancelgttorder', 'gttorderbook']

/** The POST endpoint ids a profile serves under /api/v1. */
export function endpointsOf(p) {
  return [
    ...BASE_ENDPOINTS,
    ...(p.multiOptionGreeks ? ['multioptiongreeks'] : []),
    ...(p.trading ? TRADING_ENDPOINTS : []),
    ...(p.gtt ? GTT_ENDPOINTS : []),
    ...(p.portfolioSip
      ? ['portfolio/backtest', 'portfolio/tearsheet', 'portfolio/holdings', 'sip/backtest']
      : []),
    ...(p.sectorRotation ? ['sectorrotation'] : []),
  ]
}

/** The swagger.json `paths` key flask-restx gives an endpoint: route "/" adds a slash. */
export function swaggerKey(id) {
  return [
    'analyzer/toggle',
    'multioptiongreeks',
    'portfolio/backtest',
    'portfolio/tearsheet',
    'portfolio/holdings',
    'sip/backtest',
  ].includes(id)
    ? `/${id}`
    : `/${id}/`
}

/** The GET-only routes under /api/v1 (design 7.2) and whether a profile serves each. */
export const GET_ROUTES = Object.freeze({
  instruments: () => true,
  'portfolio/benchmarks': (p) => p.portfolioSip,
  'sip/frequencies': (p) => p.portfolioSip,
  'sectorrotation/options': (p) => p.sectorRotation,
})
