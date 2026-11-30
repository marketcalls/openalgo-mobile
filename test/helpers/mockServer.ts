// Runs dev/mock-server as a child process for the compat suite: `npm run mock` with
// PORT=0 WS_PORT=0 on 127.0.0.1, ready once it prints MOCK_READY. It runs 2.0.3.7 unless told,
// and its stop() is the suite's shared check that nothing reached it with an API key.
import { spawn } from 'node:child_process'
import path from 'node:path'
import type { XhrFactory, XhrLike } from '~/core/http/conditional'

const MAIN = path.resolve(__dirname, '../../dev/mock-server/main.mjs')
const READY = /^MOCK_READY rest=(\S+) ws=(\S+)$/m
// Taken at load: a tool page's runtime replaces the global fetch (see compatApp.ts).
const nodeFetch = globalThis.fetch
const START_TIMEOUT_MS = 10_000
/**
 * OpenAlgo 2.0.3.7 (compatApp's PROFILE); a suite names another: 2.0.3.6 (the candidate, with
 * device sign-in) or an older one without discovery, for the update screen.
 */
const START_PROFILE = '2.0.3.7'

/**
 * Device sign-in's stats (design section 16; dev/mock-server/deviceAuth.mjs). Never a token or a
 * device code; user codes only in `pending`.
 */
export type MockDeviceStats = {
  /** Requests to /oauth/device/code, /oauth/device/token by grant, and /oauth/device/revoke. */
  codeRequests: number
  polls: number
  refreshes: number
  revokes: number
  pending: {
    userCode: string
    deviceName: string
    scopesRequested: string[]
    status: 'pending' | 'approved' | 'denied' | 'expired' | 'consumed'
  }[]
  grants: {
    deviceId: string
    deviceName: string
    scopes: string[]
    revoked: boolean
    revokeReason: string | null
  }[]
  /** The credential each /api/v1 endpoint last carried (by the gate's precedence). */
  lastAuth: Record<string, 'apikey' | 'bearer' | 'none'>
  /** Hits on the Remote MCP routes, served (control `mcp`) or not. */
  mcpHits: Record<string, number>
}

/**
 * Chart sync's stats (chart sync design 13.1; dev/mock-server/chartSync.mjs), on PROFILE 2.0.3.7
 * only. Never a token: `lastAuth` is the credential each route last carried.
 */
export type MockChartSyncStats = {
  /** State reads that passed the guard (200 or 304). */
  stateReads: number
  notModified: number
  moduleReads: Record<string, number>
  instrumentReads: number
  lastQuery: { v: string | null; budget: string | null } | null
  lastIfNoneMatch: string | null
  lastAuth: Partial<Record<'state' | 'modules' | 'instrument', 'apikey' | 'bearer' | 'none'>>
  gzipReplies: number
}

export type MockStats = {
  requests: Record<string, number>
  wsConnections: number
  wsAuthAttempts: number
  /** Orders in the engine's book, by status. */
  orders: Record<string, number>
  /** The last body that reached each endpoint, without the apikey. */
  lastBody: Record<string, Record<string, unknown>>
  device: MockDeviceStats
  /** Absent on every profile but 2.0.3.7. */
  chartSync?: MockChartSyncStats
}

export type MockServerProcess = {
  origin: string
  /** Null with WS_PORT=off. */
  wsUrl: string | null
  /** POST /__mock/control: merges the patch and returns the state. */
  control(patch: Record<string, unknown>): Promise<Record<string, unknown>>
  stats(): Promise<MockStats>
  /**
   * Stops the mock, then fails when any route it served last saw an API key (the gate's
   * `lastAuth`): the app signs in with a device only (device-only design 8.2), so every suite's
   * afterEach checks it.
   */
  stop(): Promise<void>
}

/** The routes whose last request carried an API key: device sign-in's and chart sync's. */
export function keyedRoutes(stats: MockStats): string[] {
  const last = { ...stats.device.lastAuth, ...prefixed('chart-sync ', stats.chartSync?.lastAuth) }
  return Object.entries(last)
    .filter(([, how]) => how === 'apikey')
    .map(([route]) => route)
    .sort()
}

const prefixed = (p: string, o: Record<string, string> | undefined) =>
  Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [`${p}${k}`, v]))

/** Starts the mock with `env` over PORT=0 WS_PORT=0 HOST=127.0.0.1, on 2.0.3.7 unless `env` says. */
export function startMockServerProcess(
  env: Record<string, string> = {},
): Promise<MockServerProcess> {
  const child = spawn(process.execPath, [MAIN], {
    env: {
      ...process.env,
      PORT: '0',
      WS_PORT: '0',
      HOST: '127.0.0.1',
      PROFILE: START_PROFILE,
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let exited = false
  let onEarlyExit: ((code: number | null) => void) | null = null
  const exit = new Promise<void>((resolve) => {
    child.once('exit', (code) => {
      exited = true
      onEarlyExit?.(code)
      resolve()
    })
  })
  const stop = async () => {
    if (!exited) child.kill('SIGTERM')
    await exit
  }

  return new Promise((resolve, reject) => {
    let out = ''
    let err = ''
    const fail = (why: string) => {
      clearTimeout(timer)
      onEarlyExit = null
      void stop()
      reject(new Error(`the mock did not start: ${why}${err ? `\n${err}` : ''}`))
    }
    const timer = setTimeout(
      () => fail(`no MOCK_READY in ${START_TIMEOUT_MS} ms`),
      START_TIMEOUT_MS,
    )
    onEarlyExit = (code) => fail(`it exited with ${code}`)
    child.stderr.on('data', (b: Buffer) => {
      err += b.toString('utf8')
    })
    child.stdout.on('data', (b: Buffer) => {
      if (!onEarlyExit) return
      out += b.toString('utf8')
      const m = READY.exec(out)
      if (!m?.[1] || !m[2]) return
      clearTimeout(timer)
      onEarlyExit = null
      const origin = m[1]
      const call = async (method: 'GET' | 'POST', body?: unknown) => {
        const res = await nodeFetch(`${origin}/__mock/control`, {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body),
        })
        if (!res.ok) throw new Error(`mock control ${res.status}: ${await res.text()}`)
        return (await res.json()) as Record<string, unknown> & { stats: MockStats }
      }
      const stats = async () => (await call('GET')).stats
      resolve({
        origin,
        wsUrl: m[2] === 'off' ? null : m[2],
        control: (patch) => call('POST', patch),
        stats,
        async stop() {
          const keyed = exited ? [] : await stats().then(keyedRoutes, () => [])
          await stop()
          if (keyed.length) {
            throw new Error(
              `an API key reached the mock (device sign-in only): ${keyed.join(', ')}`,
            )
          }
        },
      })
    })
  })
}

/**
 * XMLHttpRequest as chart sync uses it (core/http/conditional.ts), over Node's fetch: a progress
 * event per chunk, and, as OkHttp and NSURLSession do, `Accept-Encoding: gzip` added by the
 * transport and the body decompressed. `made` counts the requests opened.
 */
export function nodeXhr(): { xhr: XhrFactory; made: () => number } {
  let made = 0
  const xhr = (): XhrLike => {
    made++
    const headers: Record<string, string> = {}
    const ctrl = new AbortController()
    let method = 'GET'
    let url = ''
    let res: Response | null = null
    const x: XhrLike = {
      readyState: 0,
      status: 0,
      responseText: '',
      responseType: '',
      withCredentials: false,
      timeout: 0,
      onreadystatechange: null,
      onprogress: null,
      onload: null,
      onerror: null,
      ontimeout: null,
      onabort: null,
      open(m, u) {
        method = m
        url = u
      },
      setRequestHeader(k, v) {
        headers[k] = v
      },
      getResponseHeader: (k) => res?.headers.get(k) ?? null,
      abort() {
        ctrl.abort()
      },
      send() {
        const set = (patch: Partial<Pick<XhrLike, 'readyState' | 'status' | 'responseText'>>) =>
          Object.assign(x as object, patch)
        void (async () => {
          try {
            res = await nodeFetch(url, { method, headers, signal: ctrl.signal })
            set({ status: res.status, readyState: 2 })
            x.onreadystatechange?.()
            const reader = res.body?.getReader()
            const decoder = new TextDecoder()
            for (;;) {
              const chunk = reader ? await reader.read() : { done: true, value: undefined }
              if (chunk.done) break
              set({
                readyState: 3,
                responseText: x.responseText + decoder.decode(chunk.value, { stream: true }),
              })
              x.onreadystatechange?.()
              x.onprogress?.({ loaded: x.responseText.length })
            }
            set({ readyState: 4, responseText: x.responseText + decoder.decode() })
            x.onreadystatechange?.()
            x.onload?.()
          } catch {
            if (ctrl.signal.aborted) x.onabort?.()
            else x.onerror?.()
          }
        })()
      },
    }
    return x
  }
  return { xhr, made: () => made }
}
