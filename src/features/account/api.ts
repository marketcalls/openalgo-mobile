// Account's server call (design 7.2, 7.3): the analyzer mode, read on foreground for the header
// badge and Account's line. A signed-in device never switches it (device sign-in design 8.5): the
// mode is install-wide and is switched on the OpenAlgo web.
import { useQuery } from '@tanstack/react-query'
import { useEffect, useSyncExternalStore } from 'react'
import { AnalyzerSchema } from '~/core/http/schemas'
import { qk } from '~/core/query/keys'
import { useConnection } from '~/core/services/connection'
import { useServices } from '~/core/services/services'

export type AnalyzerMode = 'live' | 'analyze'

/**
 * The server's analyzer mode, asked again on every foreground (stale after 5 s), and written to
 * `conn.analyzer` for the header badge. An error reads as `unknown`. Mounted by the tabs layout.
 */
export function useAnalyzer(): AnalyzerMode | 'unknown' {
  const s = useServices()
  const pid = s.profile.get().id
  const locked = useSyncExternalStore(s.lock.subscribe, s.lock.isLocked)
  const q = useQuery({
    queryKey: qk.analyzer(pid),
    queryFn: () => s.api.call('analyzer', {}, AnalyzerSchema),
    staleTime: 5_000,
    // the sign-in is in memory only while unlocked
    enabled: !locked,
  })
  const mode: AnalyzerMode | 'unknown' = q.isError || !q.data ? 'unknown' : q.data.mode
  useEffect(() => {
    useConnection.getState().set({ analyzer: mode })
  }, [mode])
  return mode
}
