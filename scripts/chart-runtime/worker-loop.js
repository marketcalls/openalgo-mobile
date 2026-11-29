// The custom indicator worker's message loop (chart sync design 11.6). scripts/gen-chart-runtime.mjs
// puts it after openalgo-charts' two classic builds (core, then indicators) in the string
// public/chart-runtime/indicator-worker-2.7.5.js holds; the chart page makes one classic `blob:`
// worker per module from that string (src/dom/chart/customModules.ts). A `blob:` worker inherits the
// page's policy, so `connect-src 'none'` and `script-src 'self' blob:` hold in here too.
//
// What runs here: the trader's module, imported from a `blob:` URL of its verified bytes, called
// with the web's `api` ({...core, ...indicators}, frontend/src/lib/trading/customIndicators.ts
// loaderEnv) and a `registerIndicator` that checks each descriptor as the web does
// (descriptorErrors) and posts its declarative parts to the page. Each calculation the page asks
// for runs the descriptor's own `calc` here and posts the columns back; the page treats everything
// posted as data and checks it again. Nothing here can reach the page, its storage, its bridge or
// a network: the page's realm is not this one, and the network names a module could call are
// replaced, before it is imported, with ones that refuse and say so (`denied`).
//
// Messages, page to worker: {t: 'probe', blob, module} | {t: 'load', url} |
// {t: 'calc', rid, id, bars, settings, ctx} | {t: 'cancel', rid}. Worker to page:
// {t: 'hello', runtime} | {t: 'probe', checks} | {t: 'loaded', indicators} |
// {t: 'failed', reason, detail} | {t: 'values', rid, values, levels} |
// {t: 'error', rid, reason, detail} | {t: 'denied', what}.
//
// A block, not a module: a classic worker runs the library's classic builds as they are, and the
// names below stay out of the global scope the trader's module shares.
{
  // Chromium exposes RTCDataChannel in dedicated workers, for a channel a page transfers in. It has
  // no constructor, and the chart page that could open one has no RTCPeerConnection (its prelude),
  // so it is no way out; it goes first, as the preludes take it from the page, and the probe reads
  // it gone (one this worker cannot remove still fails the probe). RTCPeerConnection, which would
  // be a way out, is left for the probe to find.
  try {
    Object.defineProperty(self, 'RTCDataChannel', {
      value: undefined,
      writable: false,
      configurable: false,
      enumerable: false,
    })
  } catch {
    // held in place by the engine: the probe says so
  }
  const charts = self.OpenAlgoCharts
  const runtime =
    self.__oaRuntimeError === undefined &&
    typeof charts === 'object' &&
    charts !== null &&
    typeof charts.registerIndicator === 'function' &&
    typeof charts.indicators === 'object'

  // The one dynamic import: a module's own blob, and the probe's two.
  const importModule = (url) => import(url)

  const post = (m) => self.postMessage(m)
  const text = (e) => String(e instanceof Error ? e.message : e).slice(0, 200)

  /** What a module needs that a worker has not, or that this one refuses. */
  class NotAllowed extends Error {}

  // A module that reaches for the page: ReferenceError "document is not defined" and the like.
  const PAGE = /\b(document|window|localStorage|sessionStorage|alert|parent|top|frames)\b/
  const reasonOf = (e) => {
    if (e instanceof NotAllowed) return 'not_allowed'
    if (e instanceof ReferenceError && PAGE.test(String(e.message))) return 'not_allowed'
    return 'module_failed'
  }

  // The web's checks (customIndicators.ts INPUT_TYPES, PLACEMENTS, descriptorErrors).
  const INPUT_TYPES = ['number', 'boolean', 'color', 'text', 'select', 'source', 'interval', 'time']
  const PLACEMENTS = ['onchart', 'pane']
  // The descriptor parts that run on the chart itself: a lifecycle with the chart object, and
  // drawing or render hooks. A worker cannot give them what they need.
  const ON_CHART = ['attach', 'markers', 'table', 'tables', 'draws', 'background', 'barColors']

  const inputErrors = (inputs) => {
    const out = []
    for (const input of inputs) {
      if (!input || typeof input.key !== 'string' || input.key === '') {
        out.push('every input needs a key')
        break
      }
      if (!INPUT_TYPES.includes(input.type)) {
        out.push(`input '${input.key}' has unsupported type '${String(input.type)}'`)
      }
      if (input.default === undefined) out.push(`input '${input.key}' has no default`)
    }
    return out
  }
  const plotErrors = (plots) => {
    const out = []
    const keys = new Set()
    for (const plot of plots) {
      if (!plot || typeof plot.key !== 'string' || plot.key === '') {
        out.push('every plot needs a key')
        break
      }
      if (keys.has(plot.key)) out.push(`duplicate plot key '${plot.key}'`)
      keys.add(plot.key)
      if (typeof plot.type !== 'string' || plot.type === '') {
        out.push(`plot '${plot.key}' needs a type`)
      }
    }
    return out
  }
  const descriptorErrors = (d) => {
    const out = []
    const id = typeof d.id === 'string' ? d.id : ''
    if (!id.trim()) out.push('descriptor.id must be a non-empty string')
    else if (/\s/.test(id)) out.push(`id '${id}' contains whitespace`)
    if (typeof d.name !== 'string' || d.name.trim() === '') out.push('descriptor.name is required')
    if (!PLACEMENTS.includes(d.placement)) out.push("placement must be 'onchart' or 'pane'")
    if (typeof d.calc !== 'function') out.push('calc must be a function')
    if (!Array.isArray(d.inputs)) out.push('inputs must be an array (use [] for none)')
    else out.push(...inputErrors(d.inputs))
    if (!Array.isArray(d.plots) || d.plots.length === 0) out.push('plots must be a non-empty array')
    else out.push(...plotErrors(d.plots))
    return out
  }

  // JSON-safe copies: what crosses to the page is data, never a function.
  const plain = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)))
  // A column as numbers and nulls; anything else as text, which the page refuses. A number that is
  // not finite is a gap (null), as the web draws it: the library's helpers (sma, rsi, stdev...)
  // give NaN for the bars before their window fills.
  const cell = (v) => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null
    return v === null || v === undefined ? null : String(v)
  }
  const column = (col) => {
    if (col === null || typeof col !== 'object' || typeof col.length !== 'number') return col
    return Array.from(col, cell)
  }
  const columns = (values) => {
    if (values === null || typeof values !== 'object' || Array.isArray(values)) return null
    const out = {}
    for (const key of Object.keys(values)) out[key] = column(values[key])
    return out
  }
  const defaultsOf = (inputs) => Object.fromEntries(inputs.map((i) => [i.key, i.default]))

  // Before a module is imported: every way out of a worker, refused and reported. The policy
  // already blocks them; this names the module that tried (not_allowed).
  const DENIED = [
    'fetch',
    'XMLHttpRequest',
    'WebSocket',
    'EventSource',
    'WebTransport',
    'importScripts',
    'Worker',
    'SharedWorker',
    'BroadcastChannel',
    'RTCPeerConnection',
    'webkitRTCPeerConnection',
    'RTCDataChannel',
    'indexedDB',
    'caches',
  ]
  let denied = false
  const deny = () => {
    if (denied) return
    denied = true
    for (const name of DENIED) {
      const refuse = () => {
        post({ t: 'denied', what: name })
        throw new NotAllowed(`${name} is not allowed in a chart indicator on the phone`)
      }
      try {
        Object.defineProperty(self, name, {
          value: refuse,
          writable: false,
          configurable: false,
          enumerable: false,
        })
      } catch {
        // a name the worker keeps non-configurable stays, under the policy
      }
    }
  }

  // The page's runtime check (design 11.6): each true is the policy or the worker doing its part.
  const refused = (start) => {
    try {
      return Promise.resolve(start()).then(
        () => false,
        () => true,
      )
    } catch {
      return Promise.resolve(true)
    }
  }
  const xhrRefused = (url) =>
    new Promise((resolve) => {
      // no answer at all proves nothing
      const timer = setTimeout(() => resolve(false), 1500)
      const done = (v) => {
        clearTimeout(timer)
        resolve(v)
      }
      try {
        const x = new XMLHttpRequest()
        x.onload = () => done(false)
        x.onerror = () => done(true)
        x.onabort = () => done(true)
        x.open('GET', url)
        x.send()
      } catch {
        done(true)
      }
    })
  const probe = (m) => {
    const checks = {
      document: typeof document === 'undefined',
      window: typeof window === 'undefined',
      peer:
        typeof RTCPeerConnection === 'undefined' && typeof webkitRTCPeerConnection === 'undefined',
      channel: typeof RTCDataChannel === 'undefined',
    }
    Promise.all([
      refused(() => fetch('data:text/plain,0')),
      refused(() => fetch(m.blob)),
      xhrRefused('data:text/plain,0'),
      refused(() => importModule('data:text/javascript,0')),
      importModule(m.module).then(
        (ns) => ns !== null && typeof ns === 'object' && ns.default === 1,
        () => false,
      ),
    ]).then(([fetchData, fetchBlob, xhrData, importData, importBlob]) => {
      post({
        t: 'probe',
        checks: { ...checks, fetchData, fetchBlob, xhrData, importData, importBlob },
      })
    })
  }

  // The module's indicators, by id, with their own calc: this worker's only state.
  const descriptors = new Map()
  let loaded = false

  const load = (m) => {
    if (loaded) {
      post({ t: 'failed', reason: 'module_failed', detail: 'one module per worker' })
      return
    }
    loaded = true
    deny()
    // the last registration of an id wins, as in the library's registry
    const declared = new Map()
    const registerIndicator = (d) => {
      if (typeof d !== 'object' || d === null) {
        throw new Error('registerIndicator needs a descriptor object')
      }
      const problems = descriptorErrors(d)
      if (problems.length > 0) throw new Error(problems.join('; '))
      const hook = ON_CHART.find((name) => d[name] !== undefined)
      if (hook !== undefined) {
        throw new NotAllowed(`${d.id} uses ${hook}, which runs on the chart itself`)
      }
      descriptors.set(d.id, d)
      declared.set(d.id, {
        id: d.id,
        name: d.name,
        category: typeof d.category === 'string' ? d.category : undefined,
        placement: d.placement,
        inputs: plain(d.inputs),
        plots: plain(d.plots),
        fills: plain(d.fills),
        levels: typeof d.levels === 'function',
        range: typeof d.range === 'function' ? plain(d.range(defaultsOf(d.inputs))) : undefined,
      })
    }
    importModule(m.url)
      .then((ns) => {
        const register = ns === null || typeof ns !== 'object' ? undefined : ns.default
        if (typeof register !== 'function')
          throw new Error('module has no default-exported function')
        return register({ ...charts, ...charts.indicators, registerIndicator })
      })
      .then(() => {
        if (declared.size === 0) throw new Error('module never called registerIndicator')
        post({ t: 'loaded', indicators: [...declared.values()] })
      })
      .catch((e) => post({ t: 'failed', reason: reasonOf(e), detail: text(e) }))
  }

  // Calculations wait one turn, so a cancel that comes behind one skips it.
  const waiting = new Set()
  const calc = (m) => {
    waiting.add(m.rid)
    setTimeout(() => {
      if (!waiting.delete(m.rid)) return
      const d = descriptors.get(m.id)
      if (d === undefined) {
        post({ t: 'error', rid: m.rid, reason: 'module_failed', detail: 'unknown indicator' })
        return
      }
      try {
        const values = d.calc(m.bars, m.settings, {}, m.ctx)
        const levels =
          typeof d.levels === 'function'
            ? plain(d.levels({ ...m.settings, settings: m.settings, bars: m.bars, values }))
            : undefined
        post({ t: 'values', rid: m.rid, values: columns(values), levels })
      } catch (e) {
        post({ t: 'error', rid: m.rid, reason: reasonOf(e), detail: text(e) })
      }
    }, 0)
  }

  self.onmessage = (e) => {
    const m = e.data
    if (m === null || typeof m !== 'object') return
    if (m.t === 'probe') probe(m)
    else if (m.t === 'load') load(m)
    else if (m.t === 'calc') calc(m)
    else if (m.t === 'cancel') waiting.delete(m.rid)
  }
  post({ t: 'hello', runtime })
}
