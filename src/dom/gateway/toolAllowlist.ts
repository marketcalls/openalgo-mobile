// What each tool page may call (design 7.7; the plan's tool contract, from each page's API modules
// at openalgo.ref), matched by method and exact path, or by a row's anchored `match` pattern for a
// path with a parameter (`/api/strategy-portfolio/:id`). Anything else gets plan D's JSON 403, and
// nothing is sent. No row is an order write: every page has those through the held path
// (heldWrites.ts), whatever its list. The kinds:
// - device: a session route ported to the phone (dom/routes), never sent;
// - pass: an /api/v1 POST, sent with the page's body less its key placeholder;
// - lookup: a GET-only /api/v1 route, with the real key in its query only where KEYED_GETS says;
// - download: an /api/v1 POST whose file native saves itself (the tearsheet);
// - optionchain: /api/v1/optionchain, its Greeks priced on the phone when the server has none;
// - local: a web route of the phone's own data, answered from its store (Strategy Portfolio's
//   list, which the server keeps in its own database and /api/v1 does not serve).
// How a page's body and the server's reply cross on a pass-through is here as well.
import { z } from 'zod'
import { isRecord } from '~/core/http/errors'
import type { ToolPageId } from '~/dom/bridge/protocol'
import { PORTFOLIO_ITEM, PORTFOLIO_PATH } from './portfolioRoutes'

export type ToolRouteSpec = {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE'
  /** Matched exactly; for a row with `match`, the route's name (`/api/strategy-portfolio/:id`). */
  path: string
  kind: 'device' | 'pass' | 'lookup' | 'download' | 'optionchain' | 'local'
  /** A path with a parameter: the anchored pattern the request's path must match instead. */
  match?: RegExp
}

const route = (
  method: ToolRouteSpec['method'],
  kind: ToolRouteSpec['kind'],
  path: string,
  match?: RegExp,
): ToolRouteSpec => (match ? { method, path, kind, match } : { method, path, kind })
/** The underlying and expiry pickers of the option tools. */
const PICKERS: readonly ToolRouteSpec[] = [
  route('GET', 'device', '/search/api/underlyings'),
  route('GET', 'device', '/search/api/expiries'),
]
const BENCHMARKS = route('GET', 'lookup', '/api/v1/portfolio/benchmarks')
/** The backtesters' symbol picker (components/portfolio/SymbolSearchInput.tsx). */
const CHARTINK = route('GET', 'device', '/chartink/search')
const ITEM_PATH = `${PORTFOLIO_PATH}/:id`
const MULTIQUOTES = route('POST', 'pass', '/api/v1/multiquotes')
/** The saved-strategy list on the phone, as api/strategy-portfolio.ts calls it. */
const PORTFOLIO_ROUTES: readonly ToolRouteSpec[] = [
  route('GET', 'local', PORTFOLIO_PATH),
  route('GET', 'local', ITEM_PATH, PORTFOLIO_ITEM),
  route('POST', 'local', PORTFOLIO_PATH),
  route('PUT', 'local', ITEM_PATH, PORTFOLIO_ITEM),
  route('DELETE', 'local', ITEM_PATH, PORTFOLIO_ITEM),
]
/**
 * Strategy Builder's (the tool contract): its underlyings (oiProfileApi.getUnderlyings), FUTURE
 * legs' contracts, its two chart tabs and their intervals; the /api/v1 reads it makes itself
 * (apiClient: expiries, the reference's quote, the legs' multiquotes, the margin), its chain
 * through the Greeks adapter; and the saved list it loads and saves to. Its basket is the held
 * write, as every page's is.
 */
const STRATEGY_ROUTES: readonly ToolRouteSpec[] = [
  route('GET', 'device', '/search/api/underlyings'),
  route('GET', 'device', '/scalping/api/futures'),
  route('POST', 'device', '/strategybuilder/api/strategy-chart'),
  route('POST', 'device', '/strategybuilder/api/multi-strike-oi'),
  route('GET', 'device', '/strategybuilder/api/intervals'),
  route('POST', 'pass', '/api/v1/expiry'),
  route('POST', 'pass', '/api/v1/quotes'),
  MULTIQUOTES,
  route('POST', 'pass', '/api/v1/margin'),
  route('POST', 'optionchain', '/api/v1/optionchain'),
  ...PORTFOLIO_ROUTES,
]

export const TOOL_ALLOWLIST: Readonly<Record<ToolPageId, readonly ToolRouteSpec[]>> = {
  oitracker: [...PICKERS, route('POST', 'device', '/oitracker/api/oi-data')],
  oirange: [...PICKERS, route('POST', 'device', '/oitracker/api/oi-data')],
  maxpain: [...PICKERS, route('POST', 'device', '/oitracker/api/maxpain')],
  ivsmile: [...PICKERS, route('POST', 'device', '/ivsmile/api/iv-smile-data')],
  gex: [...PICKERS, route('POST', 'device', '/gex/api/gex-data')],
  gammadensity: [...PICKERS, route('POST', 'device', '/gammadensity/api/gamma-data')],
  'portfolio-backtester': [
    BENCHMARKS,
    route('POST', 'pass', '/api/v1/portfolio/backtest'),
    route('POST', 'download', '/api/v1/portfolio/tearsheet'),
    CHARTINK,
  ],
  'sip-backtester': [
    BENCHMARKS,
    route('POST', 'pass', '/api/v1/sip/backtest'),
    route('GET', 'lookup', '/api/v1/sip/frequencies'),
    CHARTINK,
  ],
  'portfolio-analyzer': [route('POST', 'pass', '/api/v1/portfolio/holdings')],
  'sector-rotation': [
    route('GET', 'lookup', '/api/v1/sectorrotation/options'),
    route('POST', 'pass', '/api/v1/sectorrotation'),
    // the instrument picker (components/sector-rotation/InstrumentSearch.tsx)
    route('GET', 'device', '/search/api/search'),
  ],
  strikeprofile: [...PICKERS, route('POST', 'device', '/strikeprofile/api/profile-data')],
  volsurface: [...PICKERS, route('POST', 'device', '/volsurface/api/surface-data')],
  ivchart: [
    ...PICKERS,
    route('POST', 'device', '/ivchart/api/iv-data'),
    route('GET', 'device', '/ivchart/api/intervals'),
  ],
  oiprofile: [
    ...PICKERS,
    route('POST', 'device', '/oiprofile/api/profile-data'),
    route('GET', 'device', '/oiprofile/api/intervals'),
  ],
  straddle: [
    ...PICKERS,
    route('POST', 'device', '/straddle/api/straddle-data'),
    route('GET', 'device', '/straddle/api/intervals'),
  ],
  straddlepnl: [
    ...PICKERS,
    route('POST', 'device', '/straddlepnl/api/simulate'),
    route('GET', 'device', '/straddlepnl/api/lotsize'),
    route('GET', 'device', '/straddlepnl/api/intervals'),
  ],
  // Two entries (plan F ruling 7), each with its own list: they link to each other through
  // native. The portfolio lists and deletes its entries (StrategyPortfolio.tsx:227-228, 380 at
  // c8b2896) from its API module, and seeds its legs' prices with one multiquotes (:294-298),
  // which is also the market data manager's REST fallback; nothing of the builder's.
  strategybuilder: STRATEGY_ROUTES,
  'strategybuilder-portfolio': [MULTIQUOTES, ...PORTFOLIO_ROUTES],
}

/** The server's body on a pass-through: any JSON object with a string `status`, kept whole. */
export const PassThroughSchema = z.looseObject({ status: z.string() })

/** The longest body a page may pass through, as JSON text. */
export const MAX_PAGE_BODY = 200_000

/**
 * A page's body as a pass-through sends it: an object of at most MAX_PAGE_BODY characters, less
 * the page's `apikey` placeholder (the HTTP client adds the real key). Null when it is not one.
 */
export function pageBody(body: unknown): Record<string, unknown> | null {
  if (!isRecord(body) || JSON.stringify(body).length > MAX_PAGE_BODY) return null
  const { apikey: _placeholder, ...rest } = body
  return rest
}
