// Test helper for the chart page's chart sync tests (design 14.2): the shared example
// (test/fixtures/chartSync/) as native would hand it to the page. Track A's projection writes the
// widget records and its `prepareChart` builds the setup; here the same records are built from the
// same fixture by the projection's rules for the setup pane `p0` (design 8.2, 8.3), so the page is
// tested against what native stores, without native's code. The runtime files are loaded as a
// WebView loads them: a <script> whose src the test serves from public/chart-runtime/.
import type { ChartSetupInit, DomReply, DomToNative, JSONValue } from '~/dom/bridge/protocol'

const { readFileSync } = jest.requireActual<typeof import('node:fs')>('node:fs')
const { join } = jest.requireActual<typeof import('node:path')>('node:path')

const ROOT = join(__dirname, '..', '..', '..')
const FIXTURE = join(ROOT, 'test', 'fixtures', 'chartSync')

type Doc = {
  workspace: { panes: Array<Record<string, unknown> & { chart: Record<string, unknown> }> }
  drawings: Record<
    string,
    Record<string, Record<string, { version: number; drawings: Array<Record<string, unknown>> }>>
  >
  preferences: { timeframes: JSONValue }
  custom_ids: Record<string, string>
  modules: {
    indicators: Array<{ file: string; sha256: string }>
    openscript: Array<{ file: string; id: string; sha256: string }>
  }
}

/** The fixture's `data`: one GET reply of the server. */
export const SYNC: Doc = JSON.parse(readFileSync(join(FIXTURE, 'state-reply.json'), 'utf8')).data

/** A module or script's bytes, by its file in the fixture. */
export const fixtureFile = (file: string) => readFileSync(join(FIXTURE, 'modules', file), 'utf8')

/** What `prepareChart` hands the page for the fixture (contract ChartSetupInit). */
export function fixtureSetup(o: { epoch?: number; customJs?: boolean } = {}): ChartSetupInit {
  const p0 = SYNC.workspace.panes[0] as unknown as { settings: Record<string, JSONValue> }
  const customJs = o.customJs ?? false
  return {
    revision: 42,
    epoch: o.epoch ?? 1,
    settings: p0.settings,
    customIds: SYNC.custom_ids,
    // only while custom JavaScript may load: indicators is empty while customJs is false
    modules: {
      indicators: customJs
        ? SYNC.modules.indicators.map(({ file, sha256 }) => ({ file, sha256 }))
        : [],
      openscript: SYNC.modules.openscript.map(({ file, id, sha256 }) => ({ file, id, sha256 })),
    },
    customJs,
  }
}

/** `oac-widget:chart:state` as native's reset writes it from the setup pane `p0` (design 8.2). */
export function fixtureState(): Record<string, JSONValue> {
  const p0 = SYNC.workspace.panes[0] as Record<string, JSONValue> & {
    chart: Record<string, JSONValue>
  }
  const { drawings: _d, alerts: _a, ...chart } = p0.chart
  return {
    version: 1,
    symbol: p0.symbol as string,
    exchange: p0.exchange as string,
    interval: p0.interval as string,
    chartType: p0.chartType as string,
    theme: 'dark',
    chart,
    rail: { favorites: [], magnet: p0.magnet as string, stay: p0.stay as boolean, last: {} },
  }
}

/**
 * NSE:INFY's drawings document as the projection writes it (design 8.3): `p0`'s entry, then from
 * `p1` the price-pane drawings not fixed to the screen, an id clash suffixed `-p1`.
 */
export function fixtureInfyDrawings(): {
  version: number
  drawings: Array<Record<string, unknown>>
} {
  const grid = SYNC.drawings.grid as Record<
    string,
    Record<string, { version: number; drawings: Array<Record<string, unknown>> }>
  >
  const own = grid.p0?.['NSE:INFY']?.drawings ?? []
  const ids = new Set(own.map((d) => d.id))
  const other = (grid.p1?.['NSE:INFY']?.drawings ?? [])
    .filter((d) => d.paneIndex === 0 && d.space !== 'viewport')
    .map((d) => (ids.has(d.id) ? { ...d, id: `${String(d.id)}-p1` } : d))
  return { version: 2, drawings: [...own, ...other] }
}

/** Native's chart storage, filled as a reset leaves it for the fixture. */
export function fixtureStore(): Map<string, string> {
  return new Map([
    ['oac-widget:chart:state', JSON.stringify(fixtureState())],
    ['oac-widget:chart:drawings:NSE:INFY', JSON.stringify(fixtureInfyDrawings())],
    ['oac-widget:chart:timeframes', JSON.stringify(SYNC.preferences.timeframes)],
  ])
}

/** Native's storage answers over `store`, as chart.test.ts's round trip has them. */
export function storageAnswer(store: Map<string, string>, m: DomToNative): DomReply | undefined {
  if (m.kind !== 'storage') return undefined
  if (m.op === 'set') store.set(m.key, m.value)
  if (m.op === 'remove') store.delete(m.key)
  if (m.op === 'get') return { status: 200, body: store.get(m.key) ?? null }
  if (m.op === 'entries') {
    return { status: 200, body: [...store].filter(([k]) => k.startsWith(m.prefix)) }
  }
  return { status: 204, body: null }
}

/** Native's chart routes for the fixture's files (gateway chartRoutes, design 12.2): a listed
 *  hash's bytes as a JSON string, a 404 JSON otherwise. */
export function filesAnswer(
  m: DomToNative,
  files: Record<string, string> = byHash(),
): DomReply | undefined {
  if (m.kind !== 'request') return undefined
  const hit = /^\/native\/chart-(module|script)\/([0-9a-f]{64})$/.exec(m.path)
  if (hit === null) return undefined
  const text = files[hit[2] as string]
  return text === undefined
    ? { status: 404, body: { status: 'error', message: 'This indicator changed on OpenAlgo' } }
    : { status: 200, body: text }
}

/** The fixture's two files, by the hashes its manifest names. */
export function byHash(): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of [...SYNC.modules.indicators, ...SYNC.modules.openscript])
    out[m.sha256] = fixtureFile(m.file)
  return out
}

/**
 * Serves `<script src=…/chart-runtime/<file>>` as the WebView would: the committed file,
 * evaluated in this window, then `load`; any other src, `error`. Returns the srcs asked for.
 */
export function serveRuntime(): string[] {
  const asked: string[] = []
  jest.spyOn(HTMLScriptElement.prototype, 'src', 'set').mockImplementation(function (
    this: HTMLScriptElement,
    src: string,
  ) {
    asked.push(src)
    const name = /\/chart-runtime\/([^/]+)$/.exec(src)?.[1]
    queueMicrotask(() => {
      if (name === undefined) return void this.dispatchEvent(new Event('error'))
      let code: string
      try {
        code = readFileSync(join(ROOT, 'public', 'chart-runtime', name), 'utf8')
      } catch {
        return void this.dispatchEvent(new Event('error'))
      }
      // a classic script, in this window's global scope, as the WebView runs the file
      // biome-ignore lint/security/noGlobalEval: the test stands in for the page's <script>
      window.eval(code)
      this.dispatchEvent(new Event('load'))
    })
  })
  return asked
}

/** `crypto.subtle` and TextEncoder as a WebView has them (jsdom has neither); undoes itself. */
export function withSubtle(): () => void {
  const { webcrypto } = jest.requireActual<typeof import('node:crypto')>('node:crypto')
  const { TextEncoder: Encoder } = jest.requireActual<typeof import('node:util')>('node:util')
  const g = globalThis as { TextEncoder?: unknown; crypto: { subtle?: unknown } }
  const hadEncoder = 'TextEncoder' in g
  Object.defineProperty(g.crypto, 'subtle', { value: webcrypto.subtle, configurable: true })
  if (!hadEncoder) g.TextEncoder = Encoder
  return () => {
    Reflect.deleteProperty(g.crypto, 'subtle')
    if (!hadEncoder) Reflect.deleteProperty(g, 'TextEncoder')
  }
}

// ---- The custom indicator worker, as a fake (jsdom has no Worker): the real worker source runs in
// a `vm` context of its own with no document, window or peer connection, and with fetch,
// XMLHttpRequest and import() failing as the chart policy makes them, or succeeding as they would
// under no policy (`leaky`). A module is imported from its blob: its text evaluated in the worker's
// context, `export default` read as the value it exports.

/** What a fake worker's global is given beyond the JavaScript built-ins. */
export type WorkerWorld = 'held' | 'leaky'

const vm = jest.requireActual<typeof import('node:vm')>('node:vm')
const v8 = jest.requireActual<typeof import('node:v8')>('node:v8')

/** Blobs by the URLs the fake createObjectURL gave them. */
const blobs = new Map<string, Blob>()
let blobSeq = 0

const readBlob = (b: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(r.error)
    r.readAsText(b)
  })

/** A structured clone, as postMessage makes one: a function in it throws. */
const clone = <T>(m: T): T => v8.deserialize(v8.serialize(m)) as T

class XhrRefused {
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null
  open() {}
  send() {
    setTimeout(() => this.onerror?.(), 0)
  }
}
class XhrOk extends XhrRefused {
  override send() {
    setTimeout(() => this.onload?.(), 0)
  }
}

/** The fake workers made, newest last, and what the test may change of the next ones. */
export const fakeWorkers = {
  all: [] as FakeWorker[],
  world: 'held' as WorkerWorld,
  /** Extra globals for the next workers (a `document`, a peer connection). */
  extra: {} as Record<string, unknown>,
  /** Extra globals the next workers hold fixed in place (non-configurable, as some engines do). */
  fixed: {} as Record<string, unknown>,
  /** Make the next workers say nothing at all. */
  silent: false,
  reset() {
    this.all.length = 0
    this.world = 'held'
    this.extra = {}
    this.fixed = {}
    this.silent = false
  },
}

export class FakeWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null
  onerror: ((e: { preventDefault(): void; message: string }) => void) | null = null
  terminated = false
  private ctx: Record<string, unknown> | null = null
  constructor(url: string) {
    fakeWorkers.all.push(this)
    const blob = blobs.get(url)
    if (blob === undefined) throw new Error(`no blob at ${url}`)
    if (fakeWorkers.silent) return
    const world = fakeWorkers.world
    const extra = fakeWorkers.extra
    const fixed = fakeWorkers.fixed
    void readBlob(blob).then((source) => this.start(source, world, extra, fixed))
  }
  private start(
    source: string,
    world: WorkerWorld,
    extra: Record<string, unknown>,
    fixed: Record<string, unknown>,
  ) {
    const held = world === 'held'
    const ctx: Record<string, unknown> = vm.createContext({})
    const deliver = (m: unknown) => {
      const data = clone(m)
      setTimeout(() => {
        if (!this.terminated) this.onmessage?.({ data })
      }, 0)
    }
    Object.assign(ctx, {
      self: ctx,
      postMessage: deliver,
      setTimeout,
      clearTimeout,
      fetch: held
        ? () => Promise.reject(new TypeError('Refused to connect: connect-src none'))
        : () => Promise.resolve({ ok: true }),
      XMLHttpRequest: held ? XhrRefused : XhrOk,
      __import: (u: string) => importIn(ctx, u, held),
      ...extra,
    })
    for (const [name, value] of Object.entries(fixed)) {
      Object.defineProperty(ctx, name, { value, writable: false, configurable: false })
    }
    // the loop's one dynamic import, which a vm script cannot take without a flag
    const code = source.replace('(url) => import(url)', '(url) => __import(url)')
    if (code === source)
      throw new Error("the worker loop's import is not where the fake expects it")
    try {
      vm.runInContext(code, ctx)
    } catch (e) {
      setTimeout(() => this.onerror?.({ preventDefault() {}, message: String(e) }), 0)
      return
    }
    this.ctx = ctx
  }
  postMessage(m: unknown) {
    const data = clone(m)
    setTimeout(() => {
      const on = this.ctx?.onmessage as ((e: { data: unknown }) => void) | undefined
      if (!this.terminated) on?.({ data })
    }, 0)
  }
  terminate() {
    this.terminated = true
  }
}

/** A module's blob, imported in the worker's context: its default export, as data or code. */
async function importIn(ctx: Record<string, unknown>, url: string, held: boolean) {
  if (url.startsWith('data:')) {
    if (held) throw new TypeError("Refused to load the script: script-src 'self' blob:")
    return { default: 0 }
  }
  const blob = blobs.get(url)
  if (blob === undefined) throw new TypeError(`Failed to fetch dynamically imported module: ${url}`)
  const text = await readBlob(blob)
  // `export default <value>` is what the import gives; a named export is a plain declaration
  const body = text
    .replace(/^export default /m, 'return ')
    .replace(/^export (?=const |let |var |function |class )/gm, '')
  const value = vm.runInContext(`(function(){${body}\n})()`, ctx)
  return { default: value }
}

/** The page's object URLs and Worker, over the fakes. */
export function workerDeps(): {
  createObjectURL: (b: Blob) => string
  revokeObjectURL: (url: string) => void
  Worker: (new (url: string) => Worker) | undefined
} {
  return {
    createObjectURL: (b: Blob) => {
      const url = `blob:fake/${++blobSeq}`
      blobs.set(url, b)
      return url
    },
    revokeObjectURL: (url: string) => void blobs.delete(url),
    Worker: FakeWorker as unknown as new (url: string) => Worker,
  }
}

/** The URLs still not revoked. */
export const liveBlobs = () => [...blobs.keys()]
