// The bridge protocol between the native app and the WebView page. Both runtimes load this file,
// so it holds only types, constants and a dependency-free guard (no zod: the DOM bundle budget).
// The zod schemas that validate DOM-to-native traffic live in schemas.ts, native only.
import type { DOMImperativeFactory, DOMProps } from 'expo/dom'
import type { Ref } from 'react'

export type JSONValue =
  | boolean
  | number
  | string
  | null
  | JSONValue[]
  | { [k: string]: JSONValue | undefined }

export const BRIDGE_VERSION = 1 as const
/**
 * The API-key placeholder the pinned web pages send where they expect a key. The native gateway
 * drops it on allowlisted routes and the HTTP client sends the device's sign-in instead; no real
 * key exists on the phone, and the DOM never holds a sign-in (device-only design 7).
 */
export const NATIVE_KEY = '__native__'
/** The socket URL the DOM opens; the gateway emulates it. It never resolves on a network. */
export const DOM_WS_URL = 'wss://native.invalid/ws'
export const DOM_ORIGIN = 'https://native.invalid'

export type Inst = { exchange: string; symbol: string }

export type ChartIntent = { inst: Inst } & (
  | { type: 'trade'; side: 'BUY' | 'SELL'; lots: number }
  | { type: 'priceMenu'; price: number }
  | { type: 'modify'; orderid: string; price: number }
  | { type: 'cancel'; orderid: string }
  | { type: 'close'; product: 'MIS' | 'CNC' | 'NRML' }
  | { type: 'depth' }
  | { type: 'symbol' }
)

/**
 * Why the chart page left a study of the web's setup out (chart sync design 11.4); the note's
 * sheet words each one. Shown to the trader only: nothing native decides rests on it.
 */
export const DROPPED_REASONS = [
  /** Not registered on this phone (a newer built-in, an unknown id): "needs a newer app". */
  'unknown_study',
  /** Its module did not load or register (no default export, threw, never registered). */
  'module_failed',
  /** Its id is in `customIds` and this page did not load that file's module. */
  'module_not_loaded',
  /** Custom JavaScript indicators are off on this platform: "not supported on this phone yet". */
  'custom_js_off',
  /** Its module needs what a worker does not have (the DOM, the chart object, a render hook). */
  'not_allowed',
  /** The widget refused its settings against this phone's descriptor. */
  'settings_mismatch',
  /** An OpenScript study written for a newer language version. */
  'script_newer',
  /** An OpenScript study that did not compile. */
  'script_error',
] as const
export type DroppedReason = (typeof DROPPED_REASONS)[number]
/** `id` is the study's indicatorId; `file` the module or script it came from; `detail` ≤ 200 chars. */
export type DroppedStudy = { id: string; reason: DroppedReason; file?: string; detail?: string }
/** The chart page's custom JavaScript check at ready (chart sync design 11.6): `off` when not asked. */
export const CUSTOM_JS_PROBES = [
  'off',
  'ok',
  'no_worker',
  'policy_not_inherited',
  'runtime_failed',
] as const
export type CustomJsProbe = (typeof CUSTOM_JS_PROBES)[number]

export type ChartReady = {
  bars: number
  indicators: number
  mobile: boolean
  csp: boolean
  /** Studies of the web's setup left out (chart sync); absent without a setup. */
  dropped?: DroppedStudy[]
  /** The custom JavaScript check (chart sync); absent without a setup. */
  customJs?: CustomJsProbe
  /** The chart types the widget offers, for the bar's menu (id and the widget's label). */
  chartTypes?: ChartTypeChoice[]
  /** The web's starred interval codes the page holds; null when it holds none, absent when unknown. */
  favourites?: string[] | null
  /** The custom intervals the page can build (0.5.0): the web's and the phone's own. */
  custom?: string[]
}

export type DomRequest = {
  v: typeof BRIDGE_VERSION
  kind: 'request'
  rid: number
  method: 'GET' | 'POST' | 'PUT' | 'DELETE'
  path: string
  query?: Record<string, string>
  body?: JSONValue
}
export type DomAbort = { v: typeof BRIDGE_VERSION; kind: 'abort'; rid: number }
export type DomSocketMsg = { v: typeof BRIDGE_VERSION; kind: 'socket'; sid: number } & (
  | { op: 'open'; url: string }
  | { op: 'send'; data: string }
  | { op: 'close' }
)
export type DomStorageMsg = { v: typeof BRIDGE_VERSION; kind: 'storage' } & (
  | { op: 'entries'; prefix: string }
  | { op: 'get'; key: string }
  | { op: 'set'; key: string; value: string }
  | { op: 'remove'; key: string }
)
export type DomIntentMsg = {
  v: typeof BRIDGE_VERSION
  kind: 'intent'
  intent: ChartIntent | ToolIntent
}
export type DomEvent = { v: typeof BRIDGE_VERSION; kind: 'event' } & (
  | { name: 'loaded' }
  | { name: 'ready'; info: ChartReady }
  /** What the floating bar shows of the page: sent after ready, then on each change. */
  | { name: 'chartState'; state: ChartState }
  /**
   * The custom intervals after an addInterval or a removeInterval (0.5.0). `refused`: the code
   * asked for, when the page did not add it (one the data cannot build, or not a whole number).
   */
  | { name: 'intervals'; custom: string[]; refused?: string }
  /** Bar replay's state (0.5.0): on each change, at most ten times a second while it plays. */
  | { name: 'replay'; state: ChartReplayState }
  | { name: 'toolReady'; info: ToolReady }
  /** A CSP violation the tool page saw: its effective directive, never the blocked URL. */
  | { name: 'violation'; directive: string }
  /**
   * `load`: the chart's first load failed, and the page cannot show it. Without it, the error is
   * the page's own (a window error or an unhandled rejection), which the page goes on after.
   */
  | { name: 'error'; message: string; load?: true }
  | { name: 'link'; url: string }
  /** The tool page's widest overflow past the viewport's right edge, in whole px (0: none). */
  | { name: 'layout'; overflow: number }
  /** The path a tool page shows (its MemoryRouter's), at most 64 characters. */
  | { name: 'route'; path: string }
  /** The tool page's answer to a `back` push: whether it closed something or went back itself. */
  | { name: 'back'; handled: boolean }
  /** A tool page's route failed to render and shows its fallback; at most 200 characters. */
  | { name: 'pageError'; message: string }
  /** The trader asked for the tool page to load again (its fallback's Reload tool). */
  | { name: 'reload' }
  /** The tool page now shows another page of its own entry (the native header follows it). */
  | { name: 'toolRoute'; page: ToolPageId }
)
export type DomToNative =
  | DomRequest
  | DomAbort
  | DomSocketMsg
  | DomStorageMsg
  | DomIntentMsg
  | DomEvent

export type DomReply = { status: number; body: JSONValue }

export type NativeToDom =
  | { kind: 'socket'; sid: number; event: 'open' | 'close' }
  | { kind: 'socket'; sid: number; event: 'message'; data: string }
  | { kind: 'push'; topic: string; payload: JSONValue }

export type ChartMeta = {
  exchange: string
  symbol: string
  tick: number
  lotsize: number
  lots: boolean
  quoteOnly: boolean
  freezeQty: number
  /**
   * The lots BUY and SELL send (Account > One-tap trading): shares where `lots` is false. The
   * bar's barLots reads anything but a whole number from 1 to 9,999 as 1.
   */
  startLots?: number
}
export type CalendarSpecJson = {
  timezone: string
  sessions: string[]
  exceptions: Record<string, string[]>
  preMarketMinutes?: number
}
/**
 * The chart page's own requests to native for chart sync (chart sync design 11.3, 12.2), on the
 * `request` bridge kind, GET only, never forwarded as they are: `module` + 64 hex is a custom
 * indicator module's verified bytes (asking for one marks the page "custom code"), `script` + 64
 * hex an OpenScript source, `instrument` (query `symbol`, `exchange`) an OpenScript study's
 * instrument facts, which native forwards with the device token.
 */
export const CHART_NATIVE_PATHS = {
  module: '/native/chart-module/',
  script: '/native/chart-script/',
  instrument: '/native/chart-instrument',
} as const
/** A module this page may load: its hash (64 lower-case hex) and the web's file name. */
export type ChartModuleRef = { sha256: string; file: string }
/** An OpenScript source this page may compile, registered as `id` (`openscript:<stem>`). */
export type ChartScriptRef = { sha256: string; file: string; id: string }
/**
 * What native tells a chart page about the web's setup (chart sync design 10, 11). Null on an
 * API-key profile, a server without chart sync and a device without Charts: the page then builds
 * exactly as before chart sync.
 */
export type ChartSetupInit = {
  /** The web revision the chart storage holds; 0 when nothing came from the web yet. */
  revision: number
  /** The chart-storage epoch this page was posted under; a newer one than the page last saw clears its journal. */
  epoch: number
  /** The setup pane's flat chart settings, for `applyChartSettings` once per epoch; null for none. */
  settings: { [key: string]: JSONValue } | null
  /** The document's `custom_ids`: every id a custom module registered on the web, to its file. */
  customIds: { [id: string]: string }
  /** Only modules native holds verified bytes for; `indicators` is empty while `customJs` is false. */
  modules: { indicators: ChartModuleRef[]; openscript: ChartScriptRef[] }
  /** Custom JavaScript indicators may load on this platform (the device-test switch). */
  customJs: boolean
}
export type ChartInit = {
  inst: Inst
  intervals: string[]
  calendars: Record<string, CalendarSpecJson>
  meta: ChartMeta | null
  ltp: number | null
  polling: boolean
  /** Chart sync's part (absent or null: none). */
  setup?: ChartSetupInit | null
  /** The top of the plot's legend from the page's top edge, in CSS px (= dp in the WebView). */
  legendTop?: number
}
export type ChartOrder = {
  id: string
  side: 'BUY' | 'SELL'
  type: string
  qty: number
  price: number
  trigger: number | null
}
export type ChartPosition = { product: 'MIS' | 'CNC' | 'NRML'; net: number; avg: number }

export const CHART_TOPICS = {
  init: 'chart.init',
  meta: 'chart.meta',
  calendars: 'chart.calendars',
  orders: 'chart.orders',
  positions: 'chart.positions',
  redraw: 'chart.redraw',
  command: 'chart.command',
  /**
   * Whether the chart is in front with the app in the foreground (useScreenActive), a boolean,
   * after chart.init and on each change: OpenAlgo web's visibilitychange (terminal.ts:1581-1585).
   * The page starts as shown.
   */
  visible: 'chart.visible',
} as const

/**
 * What native's socket emulation sends a chart page's authenticated socket each time the app's
 * own feed is live again (a reconnect, polling back to live, the app back from the background).
 * The page's socket never closes for those (RF 4), so this stands in for the socket 'open' OpenAlgo
 * web reseeds its candles and repairs on (terminal.ts:8113-8117). No server frame has this type.
 */
export const FEED_OPEN = { type: 'oa_feed', status: 'open' } as const

export const CHART_RANGE_IDS = ['1D', '5D', '1M', '3M', '6M', 'YTD', '1Y', '5Y', 'ALL'] as const
export type ChartRangeId = (typeof CHART_RANGE_IDS)[number]
export const CHART_PANELS = ['indicators', 'settings', 'objects', 'dateNavigation'] as const
export type ChartPanel = (typeof CHART_PANELS)[number]
/** What native asks of the chart page. Whatever it asks, the page places nothing. */
export type ChartCommand =
  | { cmd: 'interval'; code: string }
  | { cmd: 'range'; id: ChartRangeId }
  | { cmd: 'chartType'; id: string }
  | { cmd: 'open'; panel: ChartPanel }
  | { cmd: 'drawing'; on: boolean }
  | { cmd: 'symbol'; inst: Inst }
  /** A custom interval (0.5.0): added, kept with the favourites, and shown at once. */
  | { cmd: 'addInterval'; code: string }
  /** A custom interval let go of; never the one on screen. */
  | { cmd: 'removeInterval'; code: string }
  /** Bar replay (0.5.0): the transport's buttons. */
  | { cmd: 'replay'; op: ReplayOp }
  | { cmd: 'replaySpeed'; speed: number }
  /** Seek to a candle (0-based, of the replay's). */
  | { cmd: 'replaySeek'; index: number }
  /** Start at (picking) or seek to the candles shown at a UTC time, in seconds. */
  | { cmd: 'replayTime'; time: number }
/** The transport's buttons: arm the pick, leave replay, the first candle, play, pause and steps. */
export const REPLAY_OPS = ['arm', 'exit', 'first', 'play', 'pause', 'step', 'back'] as const
export type ReplayOp = (typeof REPLAY_OPS)[number]
/** Replay speeds, as multiples of one step a second (the video's range, OpenAlgo web's within it). */
export const REPLAY_SPEEDS = [0.25, 0.5, 1, 2, 3, 5, 8, 10, 15, 30] as const
/** Most candles a replay seeks among: well above the page's 20,000-bar ceiling. */
export const MAX_REPLAY_BARS = 1_000_000
export type ChartReplayState = {
  phase: 'off' | 'picking' | 'loading' | 'active'
  /** The newest candle shown, 0-based; -1 before the first. */
  index: number
  total: number
  playing: boolean
  speed: number
  /** The newest candle shown's time; null with none. UTC seconds. */
  time: number | null
  /** The first and last loaded candles' times, the jump sheet's range; null with no candles. */
  from: number | null
  to: number | null
}
/** What the bar shows of the page: sent after ready, then on each change. */
export type ChartState = { interval: string; chartType: string; drawing: boolean }
export type ChartTypeChoice = { id: string; label: string }
export const INTERVAL_CODE = /^\d{0,6}[smhdwDWMQY]$/
export const CHART_TYPE_ID = /^[a-z0-9-]{1,32}$/
/** A custom interval's code, as OpenAlgo web's dialog makes one (customTimeframeCode): a count of
 *  1 to 100000 and a unit, the count left out for one day, week, month, quarter or year. */
export const CUSTOM_INTERVAL_CODE = /^(?:[1-9]\d{0,5}[smh]|(?:[1-9]\d{0,5})?[DWMQY])$/

/** Units of a custom interval, as the web's dialog names them, and their letters. */
export const CUSTOM_INTERVAL_UNITS = {
  seconds: 's',
  minutes: 'm',
  hours: 'h',
  days: 'D',
  weeks: 'W',
  months: 'M',
} as const
export type CustomIntervalUnit = keyof typeof CUSTOM_INTERVAL_UNITS

/**
 * The code for `count` of `unit`, or null for a count that is not a whole number from 1 to 100000:
 * OpenAlgo web's customTimeframeCode (openalgo-charts timeframe-preferences.ts), restated for
 * native, which never imports the chart library.
 */
export function customIntervalCode(count: number, unit: CustomIntervalUnit): string | null {
  if (!Number.isInteger(count) || count < 1 || count > 100_000) return null
  const letter = CUSTOM_INTERVAL_UNITS[unit]
  return count === 1 && /^[DWMQY]$/.test(letter) ? letter : `${count}${letter}`
}

const INST_EXCHANGE = /^[A-Z_]{2,16}$/
function isInst(x: unknown): x is Inst {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) return false
  const o = x as Record<string, unknown>
  return (
    Object.keys(o).length === 2 &&
    typeof o.exchange === 'string' &&
    INST_EXCHANGE.test(o.exchange) &&
    typeof o.symbol === 'string' &&
    o.symbol.length >= 1 &&
    o.symbol.length <= 64
  )
}

/** The page's check of a command native pushed: exact keys, fixed lists, patterns. */
export function isChartCommand(x: unknown): x is ChartCommand {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) return false
  const o = x as Record<string, unknown>
  if (Object.keys(o).length !== 2) return false
  switch (o.cmd) {
    case 'interval':
      return typeof o.code === 'string' && INTERVAL_CODE.test(o.code)
    case 'range':
      return (CHART_RANGE_IDS as readonly unknown[]).includes(o.id)
    case 'chartType':
      return typeof o.id === 'string' && CHART_TYPE_ID.test(o.id)
    case 'open':
      return (CHART_PANELS as readonly unknown[]).includes(o.panel)
    case 'drawing':
      return typeof o.on === 'boolean'
    case 'symbol':
      return isInst(o.inst)
    case 'addInterval':
    case 'removeInterval':
      return typeof o.code === 'string' && CUSTOM_INTERVAL_CODE.test(o.code)
    case 'replay':
      return (REPLAY_OPS as readonly unknown[]).includes(o.op)
    case 'replaySpeed':
      return (REPLAY_SPEEDS as readonly unknown[]).includes(o.speed)
    case 'replaySeek':
      return (
        Number.isInteger(o.index) &&
        (o.index as number) >= 0 &&
        (o.index as number) < MAX_REPLAY_BARS
      )
    case 'replayTime':
      // a UTC second from 1970 to 2100
      return Number.isFinite(o.time) && (o.time as number) > 0 && (o.time as number) < 4_102_444_800
    default:
      return false
  }
}

/** The rare prop; everything else reaches the page as pushes. */
export type ChartDomProps = { scheme: 'dark' | 'light' }

/** The web tool pages the app hosts (design 7.8), by the web frontend's tool ids. */
export const TOOL_PAGE_IDS = [
  'oitracker',
  'oirange',
  'maxpain',
  'ivsmile',
  'gex',
  'gammadensity',
  'portfolio-backtester',
  'sip-backtester',
  'portfolio-analyzer',
  'sector-rotation',
  'strikeprofile',
  'volsurface',
  'ivchart',
  'straddle',
  'strategybuilder',
  'strategybuilder-portfolio',
] as const
export type ToolPageId = (typeof TOOL_PAGE_IDS)[number]
/** The web's broker store (`/api/broker/capabilities`); market/brokers' BrokerCaps is this shape. */
export type BrokerCapsJson = {
  broker_name: string
  broker_type: 'IN_stock' | 'crypto'
  supported_exchanges: string[]
  leverage_config: boolean
}
/** `viewOnly`: the phone signed in without Trading (market/tradeAccess.ts): the page's own order
 *  controls show disabled with the reason (strategy.phone.css), and native sends nothing. */
export type ToolSeed = { broker: string | null; capabilities: BrokerCapsJson; viewOnly?: boolean }
/** `search`: the page's query string with no `?` (`load=3`), ^[A-Za-z0-9=&_-]{0,256}$. */
export type ToolInit = { page: ToolPageId; seed: ToolSeed; search?: string }
export const TOOL_TOPICS = { init: 'tool.init' } as const
/**
 * Every topic native pushes to a tool page: init, then back (answered by a `back` event), top
 * (scroll to the top), surfaceMode (Vol Surface's Map or 3D, a SurfaceMode) and refresh (the root
 * page mounts again, so it loads what it loads on mount: Strategy Portfolio's list, shown again
 * after a builder over it saved). ChartDom loads this file, so only `init` is a value here; the
 * others are spelled where they are used, typed by this (dom/bridge/schemas.ts for native,
 * dom/tools for the page), so the two sides cannot drift.
 */
export type ToolTopics = typeof TOOL_TOPICS & {
  readonly back: 'tool.back'
  readonly top: 'tool.top'
  readonly surfaceMode: 'tool.surfaceMode'
  readonly refresh: 'tool.refresh'
}
/** What Vol Surface draws (ux-bar F12-07): the strike × expiry map, or the 3D surface. */
export type SurfaceMode = 'map' | '3d'
export type ToolDomProps = { scheme: 'dark' | 'light'; page: ToolPageId; reduceMotion: boolean }

/** What a tool page may save to the phone: a Sector Rotation PNG, a CSV, the tearsheet's HTML. */
export const SAVE_MIMES = ['image/png', 'text/csv', 'text/html'] as const
/** The longest file a save carries, as base64: 3,000,000 bytes. */
export const MAX_SAVE_BASE64 = 4_000_000
/**
 * What a tool page hands to native:
 * - save: a file download (the WebView cannot save one); `name` is ^[A-Za-z0-9._ -]{1,128}$.
 * - open: a link to a web path the page's entry does not host (another tool, Option Chain),
 *   posted raw; native finds the screen (features/tools pageForPath). `path` is
 *   ^\/[a-z0-9\/-]{1,63}$ and `search` is ToolInit's.
 */
export type SaveIntent = {
  type: 'save'
  name: string
  mime: (typeof SAVE_MIMES)[number]
  base64: string
}
export type OpenIntent = { type: 'open'; path: string; search: string }
export type ToolIntent = SaveIntent | OpenIntent
/** The body native answers a download with once it has saved the file itself: the page's own
 *  save of it (a blob link) is then dropped. Here, not in dom/web, so the gateway can import it. */
export const OPENED_IN_APP = '<!-- oa:opened-in-app -->'
/** `surface`: what Vol Surface draws with at ready (its page only), for the tool-open log. */
export type ToolReady = {
  page: ToolPageId
  csp: boolean
  webgl: boolean
  surface?: '3d' | 'heatmap'
}

// Declared here (type-only imports) so DOM entries can type their props.
export interface DomHandle extends DOMImperativeFactory {
  deliver: (batch: JSONValue) => void
}
export type DomEntryProps = {
  bridge: (msg: JSONValue) => Promise<JSONValue>
  dom?: DOMProps
  ref?: Ref<DomHandle>
}

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x)
const isSid = (x: unknown): x is number =>
  Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 999

function isOne(x: unknown): x is NativeToDom {
  if (!isObj(x)) return false
  if (x.kind === 'push') {
    return typeof x.topic === 'string' && x.payload !== undefined && Object.keys(x).length === 3
  }
  if (x.kind !== 'socket' || !isSid(x.sid)) return false
  if (x.event === 'open' || x.event === 'close') return Object.keys(x).length === 3
  return x.event === 'message' && typeof x.data === 'string' && Object.keys(x).length === 4
}

/** The DOM client's check of what the native side delivered, without a schema library. */
export function isNativeToDomBatch(x: unknown): x is NativeToDom[] {
  return Array.isArray(x) && x.every(isOne)
}
