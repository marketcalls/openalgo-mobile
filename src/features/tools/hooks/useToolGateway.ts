// What a tool page may ask of native (design 7.7, 7.8): the startup calls answered on the phone,
// its allowlist (the session routes ported to the phone, its /api/v1 calls), its order writes
// held for review, its WebSocket emulated over the app's feed, and its file saves. Its events go
// to the screen.
// - A hidden tool sends nothing: its requests wait for the next focus (one shared wait per hidden
//   period). Identical ones that waited go as one call when the tool is back in front (RF 5); an
//   order write is never merged. Background, the lock or the share sheet only make new requests
//   wait: what is in flight goes on.
// - Each request has its own abort, linked to the page's: `reset` aborts them all, closes the
//   page's sockets, drops what the page was not yet sent, and answers an unconfirmed held order or
//   basket "cancelled" (RF 5, plan F RF 2). One whose send has begun keeps its real outcome.
// - Under polling the page's sockets are refused (whenPolling 'fail'): the page's MarketDataManager
//   takes its REST fallback (multiquotes, a pass-through; RF 6). A socket holds MAX_TOOL_SYMBOLS.
// - `status` is what the tool's header line tells: its last update, a long pass under way (a
//   backtest's, never a quick read's: LONG_PASS), a route's progress and the line a finished load
//   leaves, the contracts the socket's caps leave without prices. `net` counts the page's
//   market_data frames and multiquotes (the tool-net probe).
// - The device routes get the screen's focus, its progress line, one /intervals read (plan D's
//   query), the phone's Strategy Portfolio list and a lifetime: `reset` (the screen goes, or the
//   page loads again) aborts it, so work a route keeps on after its reply stops there, and the next
//   load gets a new one. Every /api/v1 read a route makes waits while the screen is hidden, so a
//   route admitted in front reads nothing more once the screen goes behind another (design 7.5).
// - A page's link to a path its entry does not host (an `open` intent) goes to the screen while
//   the tool is in front; one from a tool behind another screen is dropped and logged.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createStore, type StoreApi } from 'zustand/vanilla'
import { gate } from '~/core/capabilities/gates'
import { stableJson } from '~/core/http/api'
import { log } from '~/core/log/logger'
import { useConnection } from '~/core/services/connection'
import { useServices } from '~/core/services/services'
import { type DomHandlers, REFUSED_REPLY } from '~/dom/bridge/DomHost'
import type { Outbox } from '~/dom/bridge/outbox'
import type { DomEvent, DomReply, DomRequest, ToolPageId } from '~/dom/bridge/protocol'
import {
  createHeldWriteRoutes,
  createHeldWrites,
  type HeldWrites,
  ORDER_WRITE_PATHS,
  REVIEWABLE_WRITES,
} from '~/dom/gateway/heldWrites'
import {
  createRequestRouter,
  MAX_TOOL_INFLIGHT,
  type Route,
  untilActive,
} from '~/dom/gateway/requests'
import { createStartupRoutes } from '~/dom/gateway/startupRoutes'
import { TOOL_ALLOWLIST } from '~/dom/gateway/toolAllowlist'
import { createToolRoutes, type RouteDeps, type SavedFile } from '~/dom/gateway/toolRoutes'
import { createWsEmulation, MAX_TOOL_SYMBOLS } from '~/dom/gateway/wsEmulation'
import { brokerCaps } from '~/market/brokers/seed'
import { chartIntervalsQuery } from '~/market/chart/queries'
import { createPrevOiCache } from '~/market/history/prevOi'
import { currentBroker } from '~/market/session'
import { useTrading } from '~/market/trading'
import { toast } from '~/ui/Toast'
import { writeAndShare } from '../files'
import {
  answeredInPart,
  LOADED_LINE_MS,
  LONG_PASS,
  OI_LOADED_COPY,
  PRIMARY_ROUTE,
  PROGRESS_STALL_MS,
  SHARE_FAILED,
} from '../model'

/** Of the page's figures: the last reply of a primary route, ok or not, with the time. */
export type LastUpdate = { ok: true; at: number } | { ok: false; at: number; message: string }

/** What the header line reads, kept outside React so a reply re-renders only the line. */
export type ToolStatus = {
  /** Primary-route requests the page is waiting for (PRIMARY_ROUTE). */
  updating: number
  last: LastUpdate | null
  /** When the oldest pass-through or download still out started (device ms), or null. */
  longSince: number | null
  /** A long load's progress, from a route that reports one (RouteDeps.progress), until it ends. */
  progress: { label: string; done: number; total: number } | null
  /** The line a finished load leaves for a while (OI_LOADED_COPY), else null. */
  notice: string | null
  /** The contracts the page asked to stream that the socket's caps refuse (ux-bar F12-06). */
  capped: number
}

/** What the tool-net probe reads: market_data frames posted, multiquotes passed through. */
export type NetCount = { ticks: number; polls: number }

const IDLE: ToolStatus = {
  updating: 0,
  last: null,
  longSince: null,
  progress: null,
  notice: null,
  capped: 0,
}
const NO_NET: NetCount = { ticks: 0, polls: 0 }
const ERROR_LOG_EVERY_MS = 10_000
const MULTIQUOTES = '/api/v1/multiquotes'
/** A frame the emulation posts with a tick in it (JSON.stringify keeps `type` first). */
const isTick = (m: { kind: string; event?: string; data?: string }) =>
  m.kind === 'socket' && m.event === 'message' && m.data?.startsWith('{"type":"market_data"')

/** The message an error reply carries, else none. */
function messageOf(r: DomReply): string {
  const b = r.body
  if (typeof b === 'object' && b !== null && !Array.isArray(b) && typeof b.message === 'string') {
    return b.message
  }
  return ''
}

/** Resolves the requests that wait for the screen to be shown again. */
type Waiting = { promise: Promise<void>; resolve: () => void }

function waiting(): Waiting {
  let resolve = () => {}
  const promise = new Promise<void>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

/** Identical requests that waited through one hidden period, sent as one. */
type Group = { ctl: AbortController; members: number; reply: Promise<DomReply> }

const abortError = () =>
  Object.assign(new Error('The page aborted the request.'), { name: 'AbortError' })

/** The routes the page's long passes go to: its pass and download rows that run long. */
function longPaths(page: ToolPageId): ReadonlySet<string> {
  return new Set(
    TOOL_ALLOWLIST[page]
      .filter((r) => (r.kind === 'pass' || r.kind === 'download') && LONG_PASS.has(r.path))
      .map((r) => r.path),
  )
}

export function useToolGateway(o: {
  page: ToolPageId
  outbox: Outbox
  active: boolean
  onEvent: (e: DomEvent) => void
  /** The page's link to a web path its entry does not host, and its query string. */
  onOpen: (path: string, search: string) => void
}): {
  handlers: DomHandlers
  held: HeldWrites
  reset(): void
  status: StoreApi<ToolStatus>
  net: StoreApi<NetCount>
} {
  const s = useServices()
  const trading = useTrading()
  const latest = useRef(o)
  latest.current = o
  const [held] = useState(createHeldWrites)
  const [status] = useState(() => createStore<ToolStatus>(() => IDLE))
  const [net] = useState(() => createStore<NetCount>(() => NO_NET))
  /**
   * The progress line's timers: a bar that stopped moving, and the loaded line. `inPart`: the
   * page was answered before the load had ended; `ended`: the last report was its end.
   */
  const [line] = useState(() => ({
    stall: null as ReturnType<typeof setTimeout> | null,
    notice: null as ReturnType<typeof setTimeout> | null,
    inPart: false,
    ended: false,
  }))

  // The emulation and the hidden-period wait read the screen's state when they run.
  const shown = useRef<{
    active: boolean
    waiting: Waiting | null
    /** The hidden period's groups: a request that arrives hidden joins its period's. */
    groups: Map<string, Group>
  }>({ active: o.active, waiting: null, groups: new Map() })
  useEffect(() => {
    const g = shown.current
    if (g.active === o.active) return
    g.active = o.active
    if (!o.active) {
      g.groups = new Map()
      return
    }
    g.waiting?.resolve()
    g.waiting = null
  }, [o.active])

  const [emulation] = useState(() => {
    /** Ticks posted since the count was last written: one write per burst of frames. */
    let unwritten = 0
    const countTick = () => {
      if (unwritten++ > 0) return
      queueMicrotask(() => {
        const n = unwritten
        unwritten = 0
        net.setState((c) => ({ ticks: c.ticks + n }))
      })
    }
    return createWsEmulation({
      realtime: s.realtime,
      store: s.store,
      polling: s.polling,
      orderEvents: s.orderEvents,
      // the same feed status the polling consumers and the app's badges follow
      feedMode: () =>
        useConnection.getState().feed === 'polling' || s.realtime.status().state === 'polling'
          ? 'polling'
          : 'live',
      whenPolling: 'fail',
      active: () => shown.current.active,
      maxSymbols: MAX_TOOL_SYMBOLS,
      onCapped: (n) => status.setState({ capped: n }),
      post: (m) => {
        if (isTick(m)) countTick()
        latest.current.outbox.post(m)
      },
    })
  })

  const clearLine = useCallback(() => {
    if (line.stall !== null) clearTimeout(line.stall)
    if (line.notice !== null) clearTimeout(line.notice)
    line.stall = null
    line.notice = null
    line.inPart = false
    line.ended = false
  }, [line])
  /** The loaded line, for LOADED_LINE_MS. */
  const showLoaded = useCallback(() => {
    if (line.notice !== null) clearTimeout(line.notice)
    status.setState({ notice: OI_LOADED_COPY })
    line.notice = setTimeout(() => {
      line.notice = null
      status.setState({ notice: null })
    }, LOADED_LINE_MS)
  }, [line, status])
  /**
   * A route's progress (RouteDeps.progress). The bar shows until the load ends; then, if the page
   * was answered before it ended, the loaded line says the rest is in (ux-bar F12-01). A bar that
   * stops short (a read refused with a 429 is never loaded) goes after PROGRESS_STALL_MS.
   */
  const onProgress = useCallback(
    (p: NonNullable<ToolStatus['progress']>) => {
      if (line.stall !== null) clearTimeout(line.stall)
      line.stall = null
      if (p.done < p.total) {
        if (line.notice !== null) clearTimeout(line.notice)
        line.notice = null
        line.ended = false
        status.setState({ progress: p, notice: null })
        line.stall = setTimeout(() => {
          line.stall = null
          status.setState({ progress: null })
        }, PROGRESS_STALL_MS)
        return
      }
      status.setState({ progress: null })
      line.ended = true
      if (!line.inPart) return
      line.inPart = false
      showLoaded()
    },
    [line, status, showLoaded],
  )
  /** The page's figures came before its load had ended: the loaded line once it does. */
  const onAnsweredInPart = useCallback(() => {
    if (!line.ended) {
      line.inPart = true
      return
    }
    // the load ended between the answer and its reply reaching here
    line.ended = false
    showLoaded()
  }, [line, showLoaded])

  /** Every request's own abort, while it is out. */
  const [controllers] = useState(() => new Set<AbortController>())
  /** The routes' lifetime (RouteDeps.lifetime), until the next `reset`. */
  const [lifetime] = useState(() => ({ current: new AbortController() }))
  const reset = useCallback(() => {
    lifetime.current.abort()
    lifetime.current = new AbortController()
    for (const c of [...controllers]) c.abort()
    controllers.clear()
    emulation.closeAll()
    latest.current.outbox.clear()
    held.cancelAll()
    clearLine()
    status.setState({ updating: 0, longSince: null, progress: null, notice: null, capped: 0 })
    net.setState(NO_NET)
  }, [controllers, lifetime, emulation, held, status, net, clearLine])
  // the screen goes: nothing it held stays
  useEffect(() => reset, [reset])

  const whenActive = useCallback((): Promise<void> => {
    const g = shown.current
    if (g.active) return Promise.resolve()
    g.waiting ??= waiting()
    return g.waiting.promise
  }, [])

  /** One share sheet at a time: a save while one is open is dropped. */
  const sharing = useRef(false)
  const share = useCallback(async (f: SavedFile) => {
    if (sharing.current) return
    sharing.current = true
    try {
      await writeAndShare(f)
    } catch (e) {
      log.warn('tool', 'could not share a file', e)
      toast(SHARE_FAILED)
    } finally {
      sharing.current = false
    }
  }, [])

  /** The page's error reports: counted, and the count logged at most once per 10 s. */
  const errorReports = useRef({ n: 0, logged: Number.NEGATIVE_INFINITY })

  // One set per page: its requests are counted against the per-page cap on their own.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new outbox is a new page, which gets its own set
  const handlers = useMemo<DomHandlers>(() => {
    const { page } = latest.current
    /** The hidden period each request that arrived hidden joins, by request. */
    const arrivals = new WeakMap<DomRequest, Map<string, Group>>()
    /** Each hidden period's own number, for the router's shared slots. */
    const periods = new WeakMap<Map<string, Group>, number>()
    let lastPeriod = 0
    const isOrderWrite = (r: { method: string; path: string }) =>
      r.method === 'POST' && ORDER_WRITE_PATHS.has(r.path)
    const groupKey = (r: DomRequest) =>
      `${r.method} ${r.path} ${stableJson({ q: r.query ?? null, b: r.body ?? null })}`
    /** The slot a request that waits through a hidden period shares with those identical to it,
     *  which go as one (coalesce); an order write, or one that arrived in front, has its own. */
    const slotKey = (r: DomRequest): string | null => {
      const groups = arrivals.get(r)
      if (!groups || isOrderWrite(r)) return null
      let n = periods.get(groups)
      if (n === undefined) {
        lastPeriod += 1
        n = lastPeriod
        periods.set(groups, n)
      }
      return `${n} ${groupKey(r)}`
    }

    /** Identical waiting requests go as one; an order write never merges with another. */
    const coalesce = (route: Route): Route => {
      if (isOrderWrite(route)) return route
      return {
        ...route,
        handle(r, signal) {
          const groups = arrivals.get(r)
          if (!groups) return route.handle(r, signal)
          const key = groupKey(r)
          let g = groups.get(key)
          if (!g) {
            const ctl = new AbortController()
            const made: Group = { ctl, members: 0, reply: route.handle(r, ctl.signal) }
            const drop = () => {
              if (groups.get(key) === made) groups.delete(key)
            }
            made.reply.then(drop, drop)
            groups.set(key, made)
            g = made
          }
          const group = g
          group.members++
          return new Promise<DomReply>((resolve, reject) => {
            const leave = () => {
              group.members--
              if (group.members === 0) group.ctl.abort()
            }
            if (signal.aborted) {
              leave()
              reject(abortError())
              return
            }
            const onAbort = () => {
              leave()
              reject(abortError())
            }
            signal.addEventListener('abort', onAbort, { once: true })
            group.reply
              .finally(() => signal.removeEventListener('abort', onAbort))
              .then(resolve, reject)
          })
        },
      }
    }

    const greeksOnServer = () => {
      const caps = s.caps.get()
      return caps !== null && gate(caps, 'optionchainGreeks').on
    }
    // A route's reads wait while the screen is hidden; a page that goes or loads again ends the
    // wait (its lifetime, when the read has no signal of its own).
    const shownFirst = (signal?: AbortSignal) =>
      untilActive(whenActive, signal ?? lifetime.current.signal)
    const api: RouteDeps['api'] = {
      async call(id, body, schema, opts) {
        await shownFirst(opts?.signal)
        return s.api.call(id, body, schema, opts)
      },
    }
    const options: RouteDeps['options'] = {
      async expiries(exchange, underlying, type) {
        await shownFirst()
        return trading.options.expiries(exchange, underlying, type)
      },
      expiriesQuery: (exchange, underlying, type) =>
        trading.options.expiriesQuery(exchange, underlying, type),
      async futuresPrice(underlying, exchange, expiry, chainLtp) {
        await shownFirst()
        return trading.options.futuresPrice(underlying, exchange, expiry, chainLtp)
      },
      async chain(q, opts) {
        await shownFirst(opts?.signal)
        return trading.options.chain(q, opts)
      },
    }
    const routes: Route[] = [
      ...createStartupRoutes({
        seed: () => {
          const broker = currentBroker(s)
          return { broker, capabilities: brokerCaps(broker, s.caps.get()?.version ?? null) }
        },
        analyzer: () => trading.analyzer.read(),
        onErrorReport: () => {
          // the report itself is never read: it can hold the page's state
          const r = errorReports.current
          r.n++
          const now = Date.now()
          if (now - r.logged < ERROR_LOG_EVERY_MS) return
          r.logged = now
          log.info('tool', `${page} error reports ${r.n}`)
        },
      }),
      ...createToolRoutes(page, {
        api: s.api,
        deps: {
          options,
          master: trading.master,
          api,
          now: () => s.clock.now(),
          greeksOnServer,
          // read when a route starts its work: the current load's
          get lifetime() {
            return lifetime.current.signal
          },
          progress: onProgress,
          active: () => shown.current.active,
          untilActive: (signal) => untilActive(whenActive, signal),
          intervals: () => s.queryClient.fetchQuery(chartIntervalsQuery(s.api, s.profile.get().id)),
          // every cache on the profile's storage shares one copy and one write queue
          prevOi: createPrevOiCache(s.storage),
        },
        save: share,
        greeksOnServer,
        portfolio: trading.strategies,
      }),
      ...createHeldWriteRoutes(held, page, { reviewable: REVIEWABLE_WRITES }),
    ].map(coalesce)
    const route = createRequestRouter(routes, {
      whenActive,
      slotKey,
      maxInflight: MAX_TOOL_INFLIGHT,
    })
    const primary: ReadonlySet<string> = new Set(PRIMARY_ROUTE[page])
    const long = longPaths(page)
    /** When each long pass still out started, by its own token. */
    const passes = new Map<object, number>()
    const noteLong = () =>
      status.setState({ longSince: passes.size === 0 ? null : Math.min(...passes.values()) })
    let loaded = false

    return {
      async request(r, hostSignal) {
        const ctl = new AbortController()
        const onAbort = () => ctl.abort()
        if (hostSignal.aborted) ctl.abort()
        else hostSignal.addEventListener('abort', onAbort, { once: true })
        controllers.add(ctl)
        if (!shown.current.active) arrivals.set(r, shown.current.groups)
        const isPrimary = r.method === 'POST' && primary.has(r.path)
        const isLong = r.method === 'POST' && long.has(r.path)
        const pass = {}
        if (isPrimary) status.setState((st) => ({ updating: st.updating + 1 }))
        if (isLong) {
          passes.set(pass, Date.now())
          noteLong()
        }
        try {
          const reply = await route(r, ctl.signal)
          if (isPrimary) {
            const at = s.clock.now()
            status.setState({
              last:
                reply.status === 200
                  ? { ok: true, at }
                  : { ok: false, at, message: messageOf(reply) },
            })
            if (reply.status === 200 && answeredInPart(reply.body)) onAnsweredInPart()
          }
          if (r.method === 'POST' && r.path === MULTIQUOTES && reply.status === 200) {
            net.setState((c) => ({ polls: c.polls + 1 }))
          }
          return reply
        } catch (e) {
          // `reset` let go of it: the page is gone or loads again, and waits for nothing
          if (ctl.signal.aborted && !hostSignal.aborted) return REFUSED_REPLY
          throw e
        } finally {
          controllers.delete(ctl)
          hostSignal.removeEventListener('abort', onAbort)
          if (isPrimary) status.setState((st) => ({ updating: Math.max(0, st.updating - 1) }))
          if (isLong) {
            passes.delete(pass)
            noteLong()
          }
        }
      },
      socket: (m) => emulation.handle(m),
      intent: (m) => {
        // a tool page saves files and links to other screens; a chart's order or menu intent is
        // never one of its own
        const i = m.intent
        if (i.type === 'save') {
          void share({ name: i.name, mime: i.mime, base64: i.base64 })
          return
        }
        if (i.type === 'open') {
          // a page behind another screen opens nothing: the router acts on the screen in front,
          // which is the trader's, never this page's (design 7.7)
          if (!shown.current.active) {
            log.info('tool', `open-intent ${i.path} dropped: ${page} is not in front`)
            return
          }
          latest.current.onOpen(i.path, i.search)
          return
        }
        log.warn('tool', `refused a ${i.type} intent from ${page}`)
      },
      event: (e) => {
        if (e.name === 'loaded') {
          // the page loaded again on this host: what the last load held goes first
          if (loaded) reset()
          loaded = true
        }
        latest.current.onEvent(e)
      },
    }
  }, [
    o.outbox,
    s,
    trading,
    whenActive,
    emulation,
    held,
    reset,
    share,
    status,
    controllers,
    lifetime,
    net,
    onProgress,
    onAnsweredInPart,
  ])

  return { handlers, held, reset, status, net }
}
