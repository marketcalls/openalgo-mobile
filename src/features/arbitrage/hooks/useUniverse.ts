// Arbitrage's universe (design 7.8): read from the symbol master once the screen shows, the NFO
// and MCX masters downloaded first unless today's are stored. Read once per open, and again on
// Retry; a screen hidden before the read lands reads again when it shows.
import { useEffect, useRef, useState } from 'react'
import { log } from '~/core/log/logger'
import { readUniverse, type UniverseRead } from '~/market/arbitrage/universe'
import { useTrading } from '~/market/trading'

/** After this, the loading state says it is downloading the contract lists (ux-bar ARB-L6). */
export const SLOW_MS = 1000

export type UniverseState = { kind: 'loading'; slow: boolean } | UniverseRead

export function useUniverse(active: boolean): { state: UniverseState; retry(): void } {
  const { master } = useTrading()
  const [read, setRead] = useState<UniverseRead | null>(null)
  const [slow, setSlow] = useState(false)
  const [attempt, setAttempt] = useState(0)
  /** The attempt whose read has landed. */
  const landed = useRef(-1)

  useEffect(() => {
    if (!active || landed.current === attempt) return
    let live = true
    const timer = setTimeout(() => {
      if (live) setSlow(true)
    }, SLOW_MS)
    readUniverse(master)
      .catch((e: unknown): UniverseRead => {
        log.warn('arbitrage', 'the symbol master could not be read', e)
        return { kind: 'none' }
      })
      .then((r) => {
        if (!live) return
        landed.current = attempt
        clearTimeout(timer)
        setRead(r)
      })
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [active, attempt, master])

  return {
    state: read ?? { kind: 'loading', slow },
    retry: () => {
      setRead(null)
      setSlow(false)
      setAttempt((n) => n + 1)
    },
  }
}
