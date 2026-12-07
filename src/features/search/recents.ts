// Recent searches (UX review 2026-12-07): the last ten instruments opened, added or picked from
// search, newest first, kept in this profile's storage as `recentSearches` and shown while the
// query is empty. A row's toggle that adds it to the watchlist is a search found, so it is
// remembered too (UX re-score 2026-12-07); one that removes it is not.
import { useCallback, useEffect, useRef, useState } from 'react'
import { z } from 'zod'
import type { ProfileStorage } from '~/core/config/storage'
import type { Instrument } from '~/core/http/schemas'
import { log } from '~/core/log/logger'
import { useServices } from '~/core/services/services'

export const RECENT_MAX = 10
const NAME = 'recentSearches'

const num = z.number().nullish()
const RecentSchema = z.array(
  z.object({
    symbol: z.string(),
    exchange: z.string(),
    name: z.string().nullish(),
    token: z.string().nullish(),
    expiry: z.string().nullish(),
    strike: num,
    lotsize: num,
    instrumenttype: z.string().nullish(),
    tick_size: num,
    freeze_qty: num,
  }),
)

const same = (a: Instrument, b: Instrument) => a.exchange === b.exchange && a.symbol === b.symbol

/** `row` first, any earlier copy of it dropped, at most RECENT_MAX. */
export function pushRecent(list: readonly Instrument[], row: Instrument): Instrument[] {
  return [row, ...list.filter((r) => !same(r, row))].slice(0, RECENT_MAX)
}

export async function loadRecents(s: ProfileStorage): Promise<Instrument[]> {
  const saved = await s.getJSON(NAME, RecentSchema)
  return (saved ?? []).slice(0, RECENT_MAX).map((r) => ({
    ...r,
    strike: r.strike ?? undefined,
    lotsize: r.lotsize ?? undefined,
    tick_size: r.tick_size ?? undefined,
    freeze_qty: r.freeze_qty ?? undefined,
  }))
}

/** The recent searches, and the two ways to change them; a failed write is logged, not shown. */
export function useRecentSearches() {
  const { storage } = useServices()
  const [rows, setRows] = useState<Instrument[]>([])
  /** The list as it is now, for a change made before the saved one is read. */
  const current = useRef<Instrument[]>([])

  useEffect(() => {
    let live = true
    loadRecents(storage)
      .then((saved) => {
        if (!live) return
        // anything remembered while the read was out stays on top
        const merged = current.current.reduceRight((acc, r) => pushRecent(acc, r), saved)
        current.current = merged
        setRows(merged)
      })
      .catch((e) => log.warn('search', 'could not read the recent searches', e))
    return () => {
      live = false
    }
  }, [storage])

  const remember = useCallback(
    (row: Instrument) => {
      const next = pushRecent(current.current, row)
      current.current = next
      setRows(next)
      storage
        .setJSON(NAME, next)
        .catch((e) => log.warn('search', 'could not save the recent searches', e))
    },
    [storage],
  )

  const clear = useCallback(() => {
    current.current = []
    setRows([])
    storage.del(NAME).catch((e) => log.warn('search', 'could not clear the recent searches', e))
  }, [storage])

  return { rows, remember, clear }
}
