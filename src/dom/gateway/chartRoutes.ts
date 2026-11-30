// The chart page's allowlist (design 7.9.1): openalgo-charts' OpenAlgoDataFeed calls only history
// and search (openalgo-rest.ts:157,180 at 2.7.3). Each goes through Api.call, on its lane and
// with the request's signal, so a superseded load leaves the history lane. Only the fields below
// are forwarded, each bounded: the bridge caps a body's size, not its strings.
//
// Chart sync (its design 12.2) adds three GET routes on the page's placeholder origin, matched by
// anchored patterns and never forwarded as the page sent them, on a page native posted a setup
// only: a custom indicator module's verified bytes (asking marks the page "custom code" before
// anything is read, design 12.3), an OpenScript source's, both from the sync's cache and never
// the network, and an OpenScript study's instrument facts, which the sync reads with the device
// token (never the key) and which reach the page bounded.
import { z } from 'zod'
import type { ChartSync } from '~/core/chartsync/contract'
import type { Api } from '~/core/http/api'
import { SearchSchema } from '~/core/http/schemas'
import { log } from '~/core/log/logger'
import { CHART_NATIVE_PATHS, type DomReply, type Inst, type JSONValue } from '~/dom/bridge/protocol'
import { HistorySchema } from '~/market/chart/schemas'
import { ALL_EXCHANGES } from '~/market/instruments/exchanges'
import { utf8Length } from './domStorage'
import { ok, pickFields, type Route, refused } from './requests'

const MAX_TEXT = 64
/** The pattern alone allows any run of digits. */
const MAX_INTERVAL = 8
const EXCHANGES: ReadonlySet<string> = new Set(ALL_EXCHANGES)
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
/** The largest instrument facts reply a page is given (design 12.2). */
export const MAX_FACTS_BYTES = 65_536
/** A module or script native does not hold for this setup (refused by hash or kind, or gone). */
export const NOT_ON_PHONE_COPY = 'This file is not on the phone.'
export const FACTS_TOO_LARGE_COPY = 'The instrument facts were too large.'

const HistoryBody = z.object({
  symbol: z.string().min(1).max(MAX_TEXT),
  exchange: z.string().refine((x) => EXCHANGES.has(x)),
  interval: z
    .string()
    .max(MAX_INTERVAL)
    .regex(/^[0-9]*[A-Za-z]{1,2}$/),
  start_date: date,
  end_date: date,
})
const SearchBody = z.object({ query: z.string().min(1).max(MAX_TEXT) })
const FactsQuery = z.object({
  symbol: z.string().min(1).max(MAX_TEXT),
  exchange: z.string().refine((x) => EXCHANGES.has(x)),
})

/** A POST route that sends the body's `fields` and answers the result as a success envelope. */
function post<S extends z.ZodType>(
  path: string,
  fields: S,
  send: (body: z.output<S>, signal: AbortSignal) => Promise<JSONValue>,
): Route {
  return {
    method: 'POST',
    path,
    async handle(r, signal) {
      const body = pickFields(r.body, fields)
      return body === null ? refused() : ok(await send(body, signal))
    },
  }
}

/**
 * The path then exactly 64 lower-case hex, and nothing after: the hash as the manifest names it.
 * The two paths (CHART_NATIVE_PATHS) hold letters, `-` and `/` only, none of them special here.
 */
const byHash = (prefix: string) => new RegExp(`^${prefix}([0-9a-f]{64})$`)
const MODULE = byHash(CHART_NATIVE_PATHS.module)
const SCRIPT = byHash(CHART_NATIVE_PATHS.script)

const notOnPhone = (): DomReply => ({
  status: 404,
  body: { status: 'error', message: NOT_ON_PHONE_COPY },
})

export type ChartRouteOptions = {
  /** The running group's chart sync, or null (none): the page then gets history and search only. */
  sync?: Pick<ChartSync, 'readModule' | 'instrumentFacts'> | null
  /** Whether native posted this page a setup: the chart sync routes answer only then. */
  hasSetup?: () => boolean
  /** Marks this page "custom code" (chart sync design 12.3); nothing the page sends clears it. */
  markCustomCode?: () => void
  /** The instrument of each history request, as the page asks it (the order frames' filter). */
  onHistory?: (inst: Inst) => void
}

/** The three chart sync routes; each refuses at once, reading nothing, on a page with no setup. */
function syncRoutes(
  sync: Pick<ChartSync, 'readModule' | 'instrumentFacts'>,
  o: ChartRouteOptions,
): Route[] {
  const hasSetup = o.hasSetup ?? (() => false)
  const file = (path: string, match: RegExp, kind: 'indicator' | 'openscript'): Route => ({
    method: 'GET',
    path,
    match,
    async handle(r) {
      if (!hasSetup()) return refused()
      const sha = match.exec(r.path)?.[1]
      if (sha === undefined) return refused()
      // Native decides that custom code is on the page from what it serves, before it serves it.
      if (kind === 'indicator') o.markCustomCode?.()
      const text = await sync.readModule(kind, sha)
      return text === null ? notOnPhone() : { status: 200, body: text }
    },
  })
  return [
    file(CHART_NATIVE_PATHS.module, MODULE, 'indicator'),
    file(CHART_NATIVE_PATHS.script, SCRIPT, 'openscript'),
    {
      method: 'GET',
      path: CHART_NATIVE_PATHS.instrument,
      async handle(r, signal) {
        if (!hasSetup()) return refused()
        const q = pickFields(r.query, FactsQuery)
        if (q === null) return refused()
        // An error is an ApiError the router answers by fromApiError: never a 401 to a page.
        const facts = await sync.instrumentFacts({ symbol: q.symbol, exchange: q.exchange }, signal)
        if (utf8Length(JSON.stringify(facts) ?? '') > MAX_FACTS_BYTES) {
          log.warn('chart', 'instrument facts over 64 KiB were not passed to the page')
          return { status: 502, body: { status: 'error', message: FACTS_TOO_LARGE_COPY } }
        }
        return { status: 200, body: facts }
      },
    },
  ]
}

export function createChartRoutes(api: Pick<Api, 'call'>, o: ChartRouteOptions = {}): Route[] {
  return [
    post('/api/v1/history', HistoryBody, async (body, signal) => {
      o.onHistory?.({ exchange: body.exchange, symbol: body.symbol })
      const { rows, dropped } = await api.call('history', body, HistorySchema, { signal })
      // The chart draws a gap where a candle could not be read: say so, without the rows.
      if (dropped > 0) log.warn('chart', `history dropped ${dropped} rows`)
      return rows
    }),
    post('/api/v1/search', SearchBody, (body, signal) =>
      api.call('search', body, SearchSchema, { signal }),
    ),
    ...(o.sync ? syncRoutes(o.sync, o) : []),
  ]
}
