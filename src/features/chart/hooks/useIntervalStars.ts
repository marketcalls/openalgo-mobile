// The phone's own interval stars (0.3.0 design 8.6): kept in memory only, per profile and
// chart-storage epoch, under chart sync's rule that a change made here lasts until the app opens
// again, or until the web's setup is applied again (a new epoch). They are never stored or sent.
import { useCallback, useSyncExternalStore } from 'react'

type Stars = ReadonlyMap<string, boolean>
const NO_STARS: Stars = new Map()
const store = new Map<string, Stars>()
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

export function useIntervalStars(
  profileId: string,
  epoch: number,
): { stars: ReadonlyMap<string, boolean>; star(code: string, on: boolean): void } {
  const key = `${profileId}:${epoch}`
  const stars = useSyncExternalStore(subscribe, () => store.get(key) ?? NO_STARS)
  const star = useCallback(
    (code: string, on: boolean) => {
      store.set(key, new Map(store.get(key)).set(code, on))
      for (const l of listeners) l()
    },
    [key],
  )
  return { stars, star }
}
