// A long load's progress line (ux-bar F12-01 should), for the routes that read one call after
// another: Strike Profile and Vol Surface (a chain per expiry), Straddle and Straddle PnL (the
// reference's history, then each ATM strike's CE and PE). A load that makes more than
// QUIET_READS reads reports `{label}: {done} of {total}` as each read lands, in the header line
// OI Profile uses, and lets go of the bar when it ends, however it ends.
// - The line follows the latest load of the screen's lifetime that reports: an older one still
//   running goes quiet, so two loads at once (an auto-refresh and a tap) never fight over it.
// - Nothing reports after the lifetime ends: the screen has gone, or its page loads again.
import type { RouteDeps } from './deps'

/** A load of this many reads or fewer says nothing: its line reads "Updating…". */
export const QUIET_READS = 3
/** The chain tools' label: the expiries read of those asked. */
export const EXPIRIES_LABEL = 'Expiries'
/** The straddle tools' label: the history reads done of those the load needs. */
export const HISTORY_LABEL = 'Price history'

/** The load of each tool screen's lifetime that owns the line: the latest to report. */
const owners = new WeakMap<AbortSignal, object>()

export type LoadProgress = {
  /** `done` of `total` reads, shown when the load makes more than `reads` (default `total`). */
  report(done: number, total: number, reads?: number): void
  /** The load ended (answered, refused or aborted): a bar it put up goes. */
  end(): void
}

export function loadProgress(
  d: Pick<RouteDeps, 'lifetime' | 'progress'>,
  label: string,
): LoadProgress {
  // the load's own: the screen's next load gets a new one
  const lifetime = d.lifetime
  const me = {}
  let claimed = false
  /** The total of the bar this load has on show, or null when none is. */
  let open: number | null = null
  /** What the line was last told, so the same report goes once. */
  let last = ''
  const mine = () => !lifetime.aborted && owners.get(lifetime) === me
  return {
    report(done, total, reads = total) {
      if (reads <= QUIET_READS || lifetime.aborted) return
      if (!claimed) {
        claimed = true
        owners.set(lifetime, me)
      }
      if (!mine() || last === `${done}/${total}`) return
      last = `${done}/${total}`
      open = done < total ? total : null
      d.progress({ label, done, total })
    },
    end() {
      if (open === null || !mine()) return
      const total = open
      open = null
      d.progress({ label, done: total, total })
    },
  }
}
