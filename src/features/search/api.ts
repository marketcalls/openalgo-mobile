// Symbol search (C1): rows carry the instrument fields, so each result a tab can show also warms
// the metadata cache and the sheet it opens needs no `/symbol` call. One search serves every
// category tab (0.3.0 design 8.3): the screen filters what the server answered, which the phone
// ranks first (rank.ts: exact and prefix matches, NSE, the nearest expiry, and the strikes nearest
// the money when the quote store holds the underlying's last price).
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { type Instrument, SearchSchema } from '~/core/http/schemas'
import { log } from '~/core/log/logger'
import { qk } from '~/core/query/keys'
import { quoteKey } from '~/core/realtime/protocol'
import type { TickStore } from '~/core/realtime/tickStore'
import { useServices } from '~/core/services/services'
import { optionChainTarget } from '~/market/optionChain'
import { useTrading } from '~/market/trading'
import { inCategory, SEARCH_CATEGORIES, type SearchCategory } from './categories'
import { rankResults, type SpotOf } from './rank'

export const MIN_QUERY = 2
export const MAX_QUERY = 40
export const DEBOUNCE_MS = 300
/** The rows a list shows: a tab's first 100. */
export const MAX_RESULTS = 100
/** The rows kept of one answer, for the tabs to filter. */
export const MAX_FETCHED = 500

const NONE: readonly Instrument[] = []

/** The rows some tab can show (each tab's first MAX_RESULTS): the ones whose sheet may open. */
function tabHeads(rows: readonly Instrument[]): Instrument[] {
  const counts = new Map<SearchCategory, number>()
  return rows.filter((r) => {
    let shown = false
    for (const c of SEARCH_CATEGORIES) {
      if (!inCategory(r, c)) continue
      const n = counts.get(c) ?? 0
      counts.set(c, n + 1)
      if (n < MAX_RESULTS) shown = true
    }
    return shown
  })
}

/**
 * An option's underlying's last price as the quote store holds it (an index or a stock on the
 * watchlist, its strip or a screen open a moment ago): NFO's NSE index or stock, BFO's BSE index.
 */
export const spotFrom =
  (store: Pick<TickStore, 'get'>): SpotOf =>
  (base, exchange) => {
    const u = optionChainTarget({ exchange, symbol: base, name: base })
    return u ? store.get(quoteKey(u.exchange, u.symbol))?.ltp : undefined
  }

/** Trimmed, single-spaced, upper case, at most 40 characters. */
export const normalizeQuery = (raw: string): string =>
  raw.trim().replace(/\s+/g, ' ').toUpperCase().slice(0, MAX_QUERY)

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

export function useSymbolSearch(
  raw: string,
  exchange?: string,
): {
  /** What the server answered, in search order (rank.ts), up to MAX_FETCHED rows. */
  all: readonly Instrument[]
  /** The first MAX_RESULTS of `all`. */
  rows: readonly Instrument[]
  /** The query is long enough to search. */
  ready: boolean
  /** Waiting on the debounce or on the first answer for this query. */
  loading: boolean
  error: unknown
  retry: () => void
} {
  const s = useServices()
  const { instruments } = useTrading()
  const pid = s.profile.get().id
  const q = normalizeQuery(raw)
  const settled = useDebounced(q, DEBOUNCE_MS)
  const ready = q.length >= MIN_QUERY
  const query = useQuery({
    queryKey: qk.search(pid, settled, exchange),
    queryFn: async () => {
      const body = exchange ? { query: settled, exchange } : { query: settled }
      // ranked before the cut, so an exact or prefix match past the server's 500th row is kept
      const answered = await s.api.call('search', body, SearchSchema)
      const rows = rankResults(answered, settled, spotFrom(s.store)).slice(0, MAX_FETCHED)
      // the cache is a convenience: rows show without waiting for its write
      instruments
        .putMany(tabHeads(rows))
        .catch((e) => log.warn('search', 'could not cache results', e))
      return rows
    },
    enabled: settled.length >= MIN_QUERY,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  })
  const all = ready ? (query.data ?? NONE) : NONE
  const rows = useMemo(() => all.slice(0, MAX_RESULTS), [all])
  return {
    all,
    rows,
    ready,
    loading: ready && (settled !== q || (query.isPending && !query.isError)),
    error: ready && settled === q ? query.error : null,
    retry: () => void query.refetch(),
  }
}
