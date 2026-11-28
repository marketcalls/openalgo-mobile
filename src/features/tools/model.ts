// The Tools tab's model (design 7.8): which tools this build hosts and how, the groups the tab
// lists them in, whether a tile opens on this server, and the tool screen's copy. A held order a
// tool page sends is read here too, strictly: only an order the review can show as it will go.
import { z } from 'zod'
import { type Capabilities, type FeatureId, gate, VERSION_GATES } from '~/core/capabilities/gates'
import { atLeast } from '~/core/config/version'
import { type JSONValue, TOOL_PAGE_IDS, type ToolPageId } from '~/dom/bridge/protocol'
import { TOOL_SEARCH } from '~/dom/bridge/schemas'
import { MAX_TOOL_SYMBOLS } from '~/dom/gateway/wsEmulation'
import { ALL_EXCHANGES, isQuoteOnly } from '~/market/instruments/exchanges'
import { TOOLS, type ToolEntry } from '~/market/tools/registry'

export type TileState =
  | { kind: 'open' }
  | { kind: 'needs'; version: string; reason: string }
  | { kind: 'later' }

/**
 * How each registry tool is built: Option Chain and Arbitrage natively, the eighteen tool pages as
 * DOM pages (the portfolio three and Sector Rotation behind their feature gates). 'later' is a
 * tool this build does not host yet; none is, in this one. `simulation`: what the tool shows is a
 * historical simulation, a backtest or a projected payoff, so its screen carries SIM_NOTICE under
 * the header (controller follow-up 3): the two backtesters, Portfolio Analyzer (the holdings
 * through past drawdowns and crises), Straddle PnL (a simulated intraday straddle) and Strategy
 * Builder and its portfolio (payoffs and what-if P&L). The live analytics carry none.
 */
export const TOOL_BUILD: Readonly<
  Record<string, { build: 'native' | 'dom' | 'later'; feature?: FeatureId; simulation?: true }>
> = {
  optionchain: { build: 'native' },
  oitracker: { build: 'dom' },
  oirange: { build: 'dom' },
  maxpain: { build: 'dom' },
  ivsmile: { build: 'dom' },
  gex: { build: 'dom' },
  gammadensity: { build: 'dom' },
  'portfolio-backtester': { build: 'dom', feature: 'portfolioTools', simulation: true },
  'sip-backtester': { build: 'dom', feature: 'portfolioTools', simulation: true },
  'portfolio-analyzer': { build: 'dom', feature: 'portfolioTools', simulation: true },
  'sector-rotation': { build: 'dom', feature: 'sectorRotation' },
  strategybuilder: { build: 'dom', simulation: true },
  'strategybuilder-portfolio': { build: 'dom', simulation: true },
  ivchart: { build: 'dom' },
  straddle: { build: 'dom' },
  straddlepnl: { build: 'dom', simulation: true },
  volsurface: { build: 'dom' },
  strikeprofile: { build: 'dom' },
  oiprofile: { build: 'dom' },
  arbitrage: { build: 'native' },
}

/** The tab's sections, ours (not the web's order): Option Chain first, as a trader looks for it. */
export const TOOL_GROUPS: readonly { title: string; ids: readonly string[] }[] = [
  {
    title: 'Option chain & trading',
    ids: ['optionchain', 'arbitrage', 'strategybuilder', 'strategybuilder-portfolio'],
  },
  {
    title: 'Options analytics',
    ids: [
      'oitracker',
      'oirange',
      'maxpain',
      'ivsmile',
      'gex',
      'gammadensity',
      'strikeprofile',
      'volsurface',
      'ivchart',
      'oiprofile',
      'straddle',
      'straddlepnl',
    ],
  },
  {
    title: 'Portfolio & research',
    ids: ['portfolio-backtester', 'sip-backtester', 'portfolio-analyzer', 'sector-rotation'],
  },
]

const BY_ID: ReadonlyMap<string, ToolEntry> = new Map(TOOLS.map((t) => [t.id, t]))

/** The registry's entry for `id`; undefined for an id the web frontend does not list. */
export const toolOf = (id: string): ToolEntry | undefined => BY_ID.get(id)

export const isToolPage = (id: string): id is ToolPageId =>
  (TOOL_PAGE_IDS as readonly string[]).includes(id)

const BY_HREF: ReadonlyMap<string, string> = new Map(TOOLS.map((t) => [t.href, t.id]))

/**
 * The screen a tool page's link opens (an `open` intent's raw path; plan F preflight conflict 4):
 * the tool page or native screen whose web href it is, by the registry's hrefs. Null for a path no
 * tool opens at (the web's /, /login, a results route).
 */
export function pageForPath(path: string): ToolPageId | 'optionchain' | 'arbitrage' | null {
  const id = BY_HREF.get(path)
  if (id === undefined) return null
  if (isToolPage(id) || id === 'optionchain' || id === 'arbitrage') return id
  return null
}

/**
 * Whether a tile opens on this server. A gated tool with no capabilities read yet needs its
 * version, as `gate` says of a server whose version is unknown.
 */
export function tileState(id: string, caps: Capabilities | null): TileState {
  const b = TOOL_BUILD[id]
  if (!b || b.build === 'later') return { kind: 'later' }
  if (!b.feature) return { kind: 'open' }
  const min = VERSION_GATES[b.feature as keyof typeof VERSION_GATES]
  if (!caps) return { kind: 'needs', version: min, reason: 'server version unknown' }
  const g = gate(caps, b.feature)
  return g.on ? { kind: 'open' } : { kind: 'needs', version: g.needs ?? min, reason: g.reason }
}

export const LATER_NOTE = 'Not in this build yet'
export const needsNote = (version: string) => `Needs OpenAlgo ${version}`

/**
 * What a tap on a tile that does not open says: both versions, and why when the server is new
 * enough yet lacks the tool (a main-branch build, design 5.8).
 */
export function gatedToast(state: Exclude<TileState, { kind: 'open' }>, server: string | null) {
  if (state.kind === 'later') return `${LATER_NOTE}. It arrives in the next update.`
  const head = `${needsNote(state.version)}.`
  if (server === null) return `${head} This server's version is unknown.`
  return atLeast(server, state.version)
    ? `${head} This server is ${server}, but ${state.reason}.`
    : `${head} This server is ${server}.`
}

/** Whether `s` is a query string a tool page may get (ToolInit.search, checked before init). */
export const isToolSearch = (s: string): boolean => TOOL_SEARCH.test(s)

/** The path the page opens at (the shell's TOOL_ROUTES, dom/tools/pages.ts). */
export const mainPath = (page: ToolPageId) =>
  page === 'strategybuilder-portfolio' ? '/strategybuilder/portfolio' : `/${page}`

/**
 * The routes each tool's figures come from (its data POSTs under `/<tool>/api/`, ux-bar F12-02):
 * a reply of one is what "Updated" times, and its failure the line's error. Strategy Builder's
 * are its two chart tabs (the strategy's premium chart and its multi-strike OI); its portfolio's
 * list is the phone's own, so it has none.
 */
export const PRIMARY_ROUTE: Readonly<Partial<Record<ToolPageId, readonly string[]>>> = {
  oitracker: ['/oitracker/api/oi-data'],
  oirange: ['/oitracker/api/oi-data'],
  maxpain: ['/oitracker/api/maxpain'],
  ivsmile: ['/ivsmile/api/iv-smile-data'],
  gex: ['/gex/api/gex-data'],
  gammadensity: ['/gammadensity/api/gamma-data'],
  strikeprofile: ['/strikeprofile/api/profile-data'],
  volsurface: ['/volsurface/api/surface-data'],
  ivchart: ['/ivchart/api/iv-data'],
  oiprofile: ['/oiprofile/api/profile-data'],
  straddle: ['/straddle/api/straddle-data'],
  straddlepnl: ['/straddlepnl/api/simulate'],
  strategybuilder: ['/strategybuilder/api/strategy-chart', '/strategybuilder/api/multi-strike-oi'],
}

/**
 * The pass-throughs and downloads that run long on the server (plan E's: the two backtests, the
 * tearsheet, the holdings' analysis, a sector rotation). While one is out the line says
 * "Working… m:ss", and leaving asks first (STOP_BACKTEST). Strategy Builder's /api/v1 reads
 * (expiry, quotes, multiquotes, margin) answer in a moment, and its REST fallback polls
 * multiquotes every 5 s: none of them is one.
 */
export const LONG_PASS: ReadonlySet<string> = new Set([
  '/api/v1/portfolio/backtest',
  '/api/v1/portfolio/tearsheet',
  '/api/v1/sip/backtest',
  '/api/v1/portfolio/holdings',
  '/api/v1/sectorrotation',
])

/** The button a page loads its figures again with, which the line's error names; else Refresh. */
export const RETRY_WORD: Readonly<Partial<Record<ToolPageId, string>>> = {
  volsurface: 'Load Surface',
  straddlepnl: 'Simulate',
}

/**
 * The pages whose figures come only when the trader asks (Load Surface, Simulate, the builder's
 * chart tabs): the cover waits for none.
 */
export const FIGURES_ON_TAP: ReadonlySet<ToolPageId> = new Set([
  'volsurface',
  'straddlepnl',
  'strategybuilder',
])

/** The shape of each page's cover (ux-bar F12-03); an option tool's is the default. */
export type SkeletonShape = 'option' | 'series' | 'builder' | 'portfolio'
export const SKELETON: Readonly<Partial<Record<ToolPageId, SkeletonShape>>> = {
  ivchart: 'series',
  straddle: 'series',
  straddlepnl: 'series',
  strategybuilder: 'builder',
  'strategybuilder-portfolio': 'portfolio',
}

/** Below this width Vol Surface opens as the map (plan F ruling 11), as its page's own default
 *  (dom/tools/phoneFigure.ts PHONE_MAX_WIDTH, which native cannot import). */
export const VOL_SURFACE_MAP_BELOW = 768

/** The two strategy pages: their links to each other push, and back returns (ux-bar F12-04). */
export const STRATEGY_PAIR: ReadonlySet<ToolPageId> = new Set([
  'strategybuilder',
  'strategybuilder-portfolio',
])

/** Under the header of a `simulation` tool (owner decision 2026-11-28, word for word). */
export const SIM_NOTICE =
  'Historical simulation or projection. Past results do not guarantee future returns. Not investment advice.'

export const PORTFOLIO_NOTE =
  "Strategies saved on the OpenAlgo web don't appear here. This list is kept on this phone and goes into Backup."
export const OI_LOADED_COPY = 'Previous-day OI loaded. Tap Refresh to see the change.'
/** How long the loaded line stays (ux-bar F12-01). */
export const LOADED_LINE_MS = 10_000
/** A progress line that has not moved for this long is dropped (a read refused with a 429). */
export const PROGRESS_STALL_MS = 30_000

/** What the line says while the socket's caps leave contracts without live prices (F12-06). */
export const cappedLine = (n: number): string =>
  `Live prices paused for ${n} ${n === 1 ? 'contract' : 'contracts'}: a tool streams at most ${MAX_TOOL_SYMBOLS}.`

/**
 * Whether a reply answered before every leg's previous-day OI was in (OI Profile's
 * `oi_change_loaded` of `oi_change_requested`): its line then says when the rest have loaded.
 */
export function answeredInPart(body: JSONValue): boolean {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return false
  const { oi_change_loaded: loaded, oi_change_requested: asked } = body
  return typeof loaded === 'number' && typeof asked === 'number' && loaded < asked
}

export const TOOL_READY_TIMEOUT_MS = 20_000
export const TOOL_TIMEOUT_COPY = "The tool didn't load."
export const TOOL_GONE_COPY = 'The tool was closed to free memory.'
export const TOOL_LINK_INCOMPLETE = 'This tool link is incomplete.'
export const UNREADABLE_ORDER = "This order couldn't be read, so it wasn't sent."
export const SHARE_FAILED = "Couldn't open the share sheet. Try again."
export const STOP_BACKTEST = 'Stop the backtest?'
export const STOP_BACKTEST_BODY = 'It is still running. Leaving stops it.'
/** The held orders behind the one on the sheet (ux-bar T12-12), `n` ≥ 1. */
export const heldQueueLine = (n: number): string =>
  n === 1 ? '1 more order from this tool is waiting' : `${n} more orders from this tool are waiting`

const MAX_TEXT = 64
const nonNegative = z.number().finite().min(0)

/**
 * The placeorder body a page may send, its `apikey` placeholder aside (the HTTP client adds the
 * real key): every field the review shows, and nothing it does not. The prices default to 0, as
 * the server's OrderSchema does; the type and product never default, so the review shows what
 * the page chose.
 */
const HeldOrderSchema = z.strictObject({
  strategy: z.string().min(1).max(MAX_TEXT),
  exchange: z.string().refine((e) => ALL_EXCHANGES.includes(e)),
  symbol: z.string().min(1).max(MAX_TEXT),
  action: z.enum(['BUY', 'SELL']),
  quantity: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  pricetype: z.enum(['MARKET', 'LIMIT', 'SL', 'SL-M']),
  product: z.enum(['MIS', 'CNC', 'NRML']),
  price: nonNegative.default(0),
  trigger_price: nonNegative.default(0),
  disclosed_quantity: z.number().int().min(0).default(0),
})

export type HeldOrder = z.output<typeof HeldOrderSchema>

/**
 * The order a held placeorder carries, or null when it cannot be read: then it is answered
 * without a send. An index cannot be traded, whatever the page says (the server would take it:
 * its VALID_EXCHANGES lists the index exchanges).
 */
export function readHeldOrder(body: Record<string, unknown>): HeldOrder | null {
  const { apikey: _placeholder, ...rest } = body
  const r = HeldOrderSchema.safeParse(rest)
  if (!r.success || isQuoteOnly(r.data.exchange)) return null
  return r.data
}
