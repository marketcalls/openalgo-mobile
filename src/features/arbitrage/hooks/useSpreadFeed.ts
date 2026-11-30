// Arbitrage's prices (design 7.6, 7.8; RF 5). Three sources, the newest of which prices a leg:
// - a snapshot of the whole universe (one multiquotes per ARB_CHUNK symbols) when the screen
//   shows, every ARB_SNAPSHOT_MS while it does, and on a refresh: the only prices that can rank
//   ~900 futures, as the socket carries only the rows in view;
// - the socket: the rows in view (and the few below) hold both legs at Depth (mode 3, 5 levels),
//   once the first snapshot has ranked them, at most ARB_MAX_LIVE symbols, each let go
//   ARB_RELEASE_MS after its row leaves the screen, and all at once when the screen hides or the
//   feed is polling;
// - polling: one custom consumer at POLL_RATES.arbitrage reads the rows in view with one
//   multiquotes, and the trade sheet's two legs with one depth each.
// Every REFRESH_MS the rows are priced again in place; their order is the screen's, which only a
// snapshot (onSnapshot) or the trader changes. A hidden screen calls nothing.
import { useEffect, useMemo, useRef, useState } from 'react'
import { pollNetwork } from '~/core/config/urlRules'
import type { Api } from '~/core/http/api'
import { DepthSchema, MultiQuotesSchema } from '~/core/http/schemas'
import { POLL_RATES } from '~/core/realtime/polling'
import { depthRestToPatch, multiquoteToPatch, quoteKey } from '~/core/realtime/protocol'
import type { TickStore } from '~/core/realtime/tickStore'
import type { Realtime } from '~/core/realtime/wsClient'
import { useServices } from '~/core/services/services'
import {
  ARB_CHUNK,
  ARB_MAX_LIVE,
  ARB_RELEASE_MS,
  ARB_SNAPSHOT_MS,
  type ArbQuote,
  computeRow,
  extractQuote,
  FRESH_MS,
  legKey,
  REFRESH_MS,
  type SpreadRow,
} from '~/market/arbitrage/spread'
import type { ArbPair } from '~/market/arbitrage/universe'

/** A refresh within this long of the last snapshot sends nothing (ux-bar ARB-L8). */
export const REFRESH_AFTER_MS = 10_000

type Leg = { symbol: string; exchange: string }
type Quotes = Map<string, ArbQuote>
/** A held leg: `dropAt` once its row has left the screen. */
type Hold = { release: () => void; dropAt: number | null }

export type Snapshot = {
  /** When the last snapshot landed; null before the first. */
  at: number | null
  pending: boolean
  /** The last snapshot failed (its rows keep what they had). */
  error: unknown
}

export type SpreadFeed = {
  /** Each pair's row by its id, priced at most REFRESH_MS ago. */
  rows: ReadonlyMap<string, SpreadRow>
  /** When the rows were priced (device ms): the screen's clock for what changes with time. */
  pricedAt: number
  snapshot: Snapshot
  /**
   * A snapshot now, and null; within REFRESH_AFTER_MS of the last one (or while one is out)
   * nothing is sent, and it answers how long ago the last one landed.
   */
  refresh(): number | null
  /** How often polling reads the rows in view. */
  pollMs: number
  /** How young a row's newest price must be to count as live. */
  freshMs: number
}

/** Each leg once, in the pairs' order: near, then far. */
function legsOf(pairs: readonly ArbPair[], max = Number.POSITIVE_INFINITY): Leg[] {
  const out = new Map<string, Leg>()
  for (const p of pairs) {
    for (const l of [p.near, p.far]) {
      if (out.size >= max) return [...out.values()]
      out.set(legKey(l), { symbol: l.symbol, exchange: l.exchange })
    }
  }
  return [...out.values()]
}

/** A REST quote as a leg's prices at `ts`. */
const restQuote = (data: unknown, ts: number): ArbQuote | undefined =>
  extractQuote({ ...multiquoteToPatch(data), ts })

/** The newest of the socket's or poll's tick and the REST quote: ticks override the snapshot. */
const quoteFrom =
  (store: Pick<TickStore, 'get'>, rest: Quotes) =>
  (key: string): ArbQuote | undefined => {
    const tick = extractQuote(store.get(key))
    const r = rest.get(key)
    if (!tick) return r
    if (!r) return tick
    return (tick.ts ?? 0) >= (r.ts ?? 0) ? tick : r
  }

function priceAll(
  pairs: readonly ArbPair[],
  quote: (key: string) => ArbQuote | undefined,
  now: number,
  freshMs: number,
): ReadonlyMap<string, SpreadRow> {
  return new Map(pairs.map((p) => [p.id, computeRow(p, quote, now, freshMs)]))
}

async function readQuotes(
  api: Pick<Api, 'call'>,
  legs: readonly Leg[],
  rest: Quotes,
  signal?: AbortSignal,
): Promise<void> {
  const results = await api.call('multiquotes', { symbols: legs }, MultiQuotesSchema, { signal })
  const ts = Date.now()
  for (const r of results) {
    const q = r.data ? restQuote(r.data, ts) : undefined
    if (q) rest.set(quoteKey(r.exchange, r.symbol), q)
  }
}

/** Lets go of every hold whose row left the screen ARB_RELEASE_MS ago. */
function releaseDue(held: Map<string, Hold>, now: number) {
  for (const [k, h] of held) {
    if (h.dropAt !== null && h.dropAt <= now) {
      h.release()
      held.delete(k)
    }
  }
}

/**
 * Holds `want` (at most ARB_MAX_LIVE), and starts the release clock of every other hold; without
 * `linger`, those are let go at once. A hold whose row is back on screen keeps going. When the
 * new holds would pass ARB_MAX_LIVE, the rows leaving go first, the soonest due first.
 */
function syncHolds(
  held: Map<string, Hold>,
  want: readonly Leg[],
  acquire: (l: Leg) => () => void,
  now: number,
  linger: boolean,
) {
  const wanted = new Set(want.map(legKey))
  for (const [k, h] of held) {
    if (wanted.has(k)) h.dropAt = null
    else if (!linger) h.dropAt = now
    else if (h.dropAt === null) h.dropAt = now + ARB_RELEASE_MS
  }
  releaseDue(held, now)
  const fresh = want.filter((l) => !held.has(legKey(l)))
  let over = held.size + fresh.length - ARB_MAX_LIVE
  if (over > 0) {
    const leaving = [...held.entries()]
      .filter(([, h]) => h.dropAt !== null)
      .sort((a, b) => (a[1].dropAt ?? 0) - (b[1].dropAt ?? 0))
    for (const [k, h] of leaving) {
      if (over <= 0) break
      h.release()
      held.delete(k)
      over--
    }
  }
  for (const l of fresh) held.set(legKey(l), { release: acquire(l), dropAt: null })
}

const earliestDrop = (held: Map<string, Hold>): number | null => {
  let at: number | null = null
  for (const h of held.values())
    if (h.dropAt !== null && (at === null || h.dropAt < at)) at = h.dropAt
  return at
}

export function useSpreadFeed(p: {
  pairs: readonly ArbPair[]
  active: boolean
  polling: boolean
  /** The pairs in view and the few below them. */
  visible: readonly ArbPair[]
  /** The trade sheet's pair, whose depth polling reads; null with no sheet open. */
  sheet: ArbPair | null
  /** Each snapshot that lands, with the rows it priced, and whether the trader asked for it. */
  onSnapshot(rows: ReadonlyMap<string, SpreadRow>, manual: boolean): void
}): SpreadFeed {
  const s = useServices()
  const { pairs, active, polling } = p
  const pollMs = POLL_RATES.arbitrage[pollNetwork(s.profile.get().restOrigin)]
  // polled rows refresh every few seconds: a row stays live until the next poll is late
  const freshMs = polling ? Math.max(FRESH_MS, pollMs + 2000) : FRESH_MS
  const legs = useMemo(() => legsOf(pairs), [pairs])

  /** The snapshot's and the polls' quotes, by quote key. */
  const rest = useRef<Quotes>(new Map())
  const [rows, setRows] = useState<ReadonlyMap<string, SpreadRow>>(() => new Map())
  const [pricedAt, setPricedAt] = useState(0)
  const [snapshot, setSnapshot] = useState<Snapshot>({ at: null, pending: false, error: null })

  // --- Pricing in place ----------------------------------------------------------------------
  useEffect(() => {
    if (!active || pairs.length === 0) return
    const price = () => {
      const now = Date.now()
      setRows(priceAll(pairs, quoteFrom(s.store, rest.current), now, freshMs))
      setPricedAt(now)
    }
    price()
    const t = setInterval(price, REFRESH_MS)
    return () => clearInterval(t)
  }, [active, pairs, freshMs, s.store])

  // --- Snapshots ---------------------------------------------------------------------------
  /** The snapshot asked for: `n` counts the asks. */
  const [ask, setAsk] = useState({ n: 0, manual: false })
  /** Snapshots tried (each lands or fails): the next automatic one is timed from the last. */
  const [tries, setTries] = useState(0)
  const lastTry = useRef<number | null>(null)
  const lastAt = useRef<number | null>(null)
  /** The last ask a snapshot went out for. */
  const started = useRef(0)
  /** What a snapshot prices with when it lands, and whom it tells. */
  const latest = useRef({ pairs, freshMs, onSnapshot: p.onSnapshot })
  useEffect(() => {
    latest.current = { pairs, freshMs, onSnapshot: p.onSnapshot }
  })

  // the first when the screen shows, then ARB_SNAPSHOT_MS after the last try
  useEffect(() => {
    if (!active || legs.length === 0) return
    const wait =
      tries === 0 || lastTry.current === null
        ? 0
        : Math.max(0, lastTry.current + ARB_SNAPSHOT_MS - Date.now())
    const t = setTimeout(() => setAsk((a) => ({ n: a.n + 1, manual: false })), wait)
    return () => clearTimeout(t)
  }, [active, legs, tries])

  useEffect(() => {
    if (!active || legs.length === 0 || ask.n === started.current) return
    started.current = ask.n
    const ctrl = new AbortController()
    setSnapshot((sn) => ({ ...sn, pending: true }))
    void (async () => {
      let error: unknown = null
      try {
        for (let i = 0; i < legs.length; i += ARB_CHUNK) {
          await readQuotes(s.api, legs.slice(i, i + ARB_CHUNK), rest.current, ctrl.signal)
        }
      } catch (e) {
        error = e
      }
      if (ctrl.signal.aborted) {
        setSnapshot((sn) => ({ ...sn, pending: false }))
        return
      }
      const at = Date.now()
      const l = latest.current
      lastTry.current = at
      const priced = priceAll(l.pairs, quoteFrom(s.store, rest.current), at, l.freshMs)
      setRows(priced)
      setPricedAt(at)
      if (error === null) {
        lastAt.current = at
        setSnapshot({ at, pending: false, error: null })
        l.onSnapshot(priced, ask.manual)
      } else {
        setSnapshot((sn) => ({ ...sn, pending: false, error }))
      }
      setTries((n) => n + 1)
    })()
    return () => ctrl.abort()
  }, [active, legs, ask, s.api, s.store])

  // --- The socket: the rows in view ------------------------------------------------------------
  const held = useRef(new Map<string, Hold>())
  const dropTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  // from the first snapshot's try on: until it ranks the list, its first rows are not the ones
  // the reader will look at
  const feeding = active && !polling && tries > 0
  const want = feeding ? legsOf(p.visible, ARB_MAX_LIVE) : []
  const wantKey = want.map(legKey).join('\n')
  useEffect(() => {
    const realtime: Pick<Realtime, 'acquire'> = s.realtime
    const legs = wantKey === '' ? [] : wantKey.split('\n').map(splitKey)
    const acquire = (l: Leg) => realtime.acquire({ ...l, mode: 3, depth: 5 })
    const holds = held.current
    syncHolds(holds, legs, acquire, Date.now(), feeding)
    const arm = () => {
      clearTimeout(dropTimer.current)
      const due = earliestDrop(holds)
      if (due === null) return
      dropTimer.current = setTimeout(
        () => {
          releaseDue(holds, Date.now())
          arm()
        },
        Math.max(0, due - Date.now()),
      )
    }
    arm()
  }, [wantKey, feeding, s.realtime])
  useEffect(() => {
    const holds = held.current
    return () => {
      clearTimeout(dropTimer.current)
      for (const h of holds.values()) h.release()
      holds.clear()
    }
  }, [])

  // --- Polling: the rows in view, and the sheet's depth --------------------------------------
  const now = useRef({ active, polling, visible: [] as Leg[], sheet: null as ArbPair | null })
  useEffect(() => {
    now.current = { active, polling, visible: legsOf(p.visible, ARB_MAX_LIVE), sheet: p.sheet }
  })
  const ready = legs.length > 0
  useEffect(() => {
    if (!ready) return
    return s.polling.register(
      {
        kind: 'custom',
        intervalMs: () => POLL_RATES.arbitrage[pollNetwork(s.profile.get().restOrigin)],
        run: async () => {
          const { visible, sheet } = now.current
          if (visible.length > 0) await readQuotes(s.api, visible, rest.current)
          for (const l of sheet ? [sheet.near, sheet.far] : []) {
            const data = await s.api.call(
              'depth',
              { symbol: l.symbol, exchange: l.exchange },
              DepthSchema,
            )
            s.store.put(legKey(l), depthRestToPatch(data), 'poll')
          }
        },
      },
      () => {
        const c = now.current
        return c.active && c.polling && (c.visible.length > 0 || c.sheet !== null)
      },
    )
  }, [ready, s])

  return {
    rows,
    pricedAt,
    snapshot,
    pollMs,
    freshMs,
    refresh: () => {
      // one on its way already answers this refresh
      if (snapshot.pending) return null
      const since = lastAt.current === null ? null : Date.now() - lastAt.current
      if (since !== null && since < REFRESH_AFTER_MS) return since
      setAsk((a) => ({ n: a.n + 1, manual: true }))
      return null
    },
  }
}

const splitKey = (key: string): Leg => {
  const i = key.indexOf(':')
  return { exchange: key.slice(0, i), symbol: key.slice(i + 1) }
}
