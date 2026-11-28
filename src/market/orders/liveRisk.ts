// The one-time notice before the first LIVE order (owner decision 2026-11-28, controller
// follow-up 2). `submitOrderAction` asks it once the server reads LIVE, before the live confirm,
// inside the caller's single flight: "I understand" keeps `liveRiskAck` in prefs and the write
// goes on (the mode read again first); Cancel sends nothing, as a declined live confirm. The app
// shell's LiveRiskNoticeHost (market/components/LiveRiskNotice.tsx) shows it over whatever screen
// the order came from, so every path through the shared shells asks the same one.
import { create } from 'zustand'
import { usePrefs } from '~/core/config/prefs'
import { log } from '~/core/log/logger'

/** Word for word (the owner's copy). */
export const LIVE_RISK_COPY = {
  title: 'Live order',
  body: 'This order goes to your broker and uses real money. Most individual traders in equity F&O lose money (SEBI studies). Only trade what you can afford to lose.',
  ack: 'I understand',
  cancel: 'Cancel',
} as const

/** `seen`: acked on an earlier order, nothing shown. `acked`: "I understand" now. */
export type RiskNotice = 'seen' | 'acked' | 'cancelled'

/** The notice on screen: its first answer counts, any later one (a double tap) is dropped. */
export type OpenNotice = { answer: (understood: boolean) => void }

/** What the host shows: the notice open now, if any. */
export const liveRiskOpen = create<{ open: OpenNotice | null }>(() => ({ open: null }))

let hosts = 0

/**
 * The host says it is mounted; the returned function says it has gone. When the last one goes,
 * an open notice is cancelled, so its order is never left waiting.
 */
export function registerLiveRiskHost(): () => void {
  hosts++
  let gone = false
  return () => {
    if (gone) return
    gone = true
    hosts--
    if (hosts === 0) liveRiskOpen.getState().open?.answer(false)
  }
}

/** For `submitOrderAction`'s `riskNotice`: what the trader said, or `seen` once acked. */
export function liveRiskNotice(): Promise<RiskNotice> {
  if (usePrefs.getState().liveRiskAck) return Promise.resolve('seen')
  if (hosts === 0) {
    log.error('orders', 'no screen can show the live notice: the order was not sent')
    return Promise.resolve('cancelled')
  }
  // One at a time: the notice covers the screen, so a second ask is a write from elsewhere.
  if (liveRiskOpen.getState().open !== null) return Promise.resolve('cancelled')
  return new Promise<RiskNotice>((resolve) => {
    let answered = false
    const notice: OpenNotice = {
      answer(understood) {
        if (answered) return
        answered = true
        if (understood) usePrefs.getState().setPrefs({ liveRiskAck: true })
        if (liveRiskOpen.getState().open === notice) liveRiskOpen.setState({ open: null })
        resolve(understood ? 'acked' : 'cancelled')
      },
    }
    liveRiskOpen.setState({ open: notice })
  })
}
