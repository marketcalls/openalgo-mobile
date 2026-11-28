// The portfolio's writes (design 7.10). Close all: behind a native confirm that names the server's
// mode, sent once through the order safety of T10 and one at a time. Any 5xx or an unreadable
// reply may hide it, so it is checked against the positionbook, never sent again. A write the
// server took LIVE after an ANALYZE confirm is told as a danger notice.
//
// A position's Close is no market order sent from here (controller ruling 2026-11-28): it opens
// the order ticket for the exit, which starts on LIMIT at the LTP with MARKET one tap away, and
// sends with the ticket's safety. It opens only while no close of the position (or close all) is
// out on another screen and the order book shows no order already working to close it: a second
// exit on a resting one would reverse the position when both fill (rulings 5). The position's
// Close waits (`onPosition`) for close all, here and on any other screen.
import { useState } from 'react'
import type { EndpointId } from '~/core/http/endpoints'
import { notifyError, notifySuccess, notifyWarning } from '~/core/platform/haptics'
import { useServices } from '~/core/services/services'
import type { PositionRow } from '~/market/books/schemas'
import type { WriteOutcome } from '~/market/components/OutcomeLine'
import { ticketHref } from '~/market/links'
import { confirmLiveOrder } from '~/market/orders/confirmLive'
import { confirmInMode } from '~/market/orders/confirmWrite'
import { useSubmitGuard } from '~/market/orders/guard'
import { liveRiskNotice } from '~/market/orders/liveRisk'
import { CHECKING, errorText, modeChanged, sandboxed, settle, sleep } from '~/market/orders/outcome'
import {
  ALL_POSITIONS,
  holdOrder,
  isPositionScope,
  onPosition,
  otherOrderOut,
  otherScopeOut,
  type PendingScope,
} from '~/market/orders/pending'
import { findWorkingExit, noReplyDelays, RECONCILE_DELAYS_MS } from '~/market/orders/reconcile'
import { type ActionKind, liveSurpriseText, submitOrderAction } from '~/market/orders/submit'
import { useFreshBook, useFreshPositions } from '~/market/orders/useFreshBook'
import { useTrading } from '~/market/trading'
import { PRODUCTS } from '~/market/types'
import { toast } from '~/ui/Toast'

export const NOT_READ = "The positions can't be read right now."
export const ALL_CLOSED = 'All positions are closed'
export const CLOSE_UNCHECKED =
  "Couldn't check the positions. Check the order book before closing again."
/** Another screen's close of this position, or close all, is not settled yet. */
export const CLOSE_OUT = 'A close of this position is on its way. Close waits for it.'
/** Another screen's close of a position is not settled yet. */
export const CLOSE_ALL_OUT = 'A close is on its way. Close all waits for it.'
export const CLOSE_ALL_BODY =
  'This closes every open position in the account at market, across all strategies and the web.'
/** The book shows an order working to close it: closing again would close twice. */
export const exitWorking = (status: string) =>
  `A closing order is working (${status || '--'}). Check the order book before closing again.`
const positions = (n: number) => `${n} ${n === 1 ? 'position' : 'positions'}`

type Line = WriteOutcome

type Write<R> = {
  kind: ActionKind
  endpoint: EndpointId
  /** What the write is on, which the session holds until its outcome is known. */
  scope: PendingScope
  /** `cancel`: the dismiss button, named for what it keeps ("Keep position"). */
  confirm: { title: string; body: string; ok: string; cancel: string }
  send: () => Promise<R>
  unknown?: (reply: R) => boolean
  /** What it says once it went; `follow` is a check to run next, whose line replaces it. */
  done: (reply: R) => { line: Line; ok: boolean; follow?: () => Promise<Line> }
  /**
   * The line after an unknown outcome, once the books say. `noReply`: the server may still be
   * sending it, so the check reads on longer.
   */
  check: (o: { noReply: boolean }) => Promise<Line>
}

const ok = (text: string): Line => ({ text, tone: 'neutral' })
const warn = (text: string): Line => ({ text, tone: 'warning', orderbook: true })

/**
 * Close one and close all, one write at a time on the screen (its confirm included), then the
 * cooldown; `busy` disables the buttons meanwhile. The session also holds the position (or every
 * position, for close all) until the write's outcome is known, its check included, so a Close for
 * it waits even after this screen remounts. `semiBlocked` is the reason of a write Semi-Auto
 * refused, until the next write starts; `liveSurprise` the notice for a write the server took
 * LIVE after an ANALYZE confirm, until dismissed or the next write starts; `outcome` the last
 * write's line, until dismissed or the next write starts.
 */
export function usePositionWrites() {
  const s = useServices()
  const trading = useTrading()
  const guard = useSubmitGuard()
  const readPositions = useFreshPositions()
  const readOrders = useFreshBook()
  const [semiBlocked, setSemiBlocked] = useState<string | null>(null)
  const [liveSurprise, setLiveSurprise] = useState<string | null>(null)
  const [outcome, setOutcome] = useState<Line | null>(null)
  /** This screen, as the session's writes still out know it. */
  const [me] = useState(() => ({}))

  /** The line on the tab, and as a toast (which a screen reader hears). */
  const tell = (line: Line) => {
    setOutcome(line)
    toast(line.text)
  }

  /**
   * Another screen holds a close this write would repeat: the position's own, close all's, or for
   * close all any position's. Said with a toast; true when so.
   */
  const heldElsewhere = (scope: PendingScope): boolean => {
    const all = scope === ALL_POSITIONS
    const out = all
      ? otherScopeOut(trading, me, isPositionScope)
      : otherOrderOut(trading, me, scope) || otherOrderOut(trading, me, ALL_POSITIONS)
    if (!out) return false
    notifyWarning()
    toast(all ? CLOSE_ALL_OUT : CLOSE_OUT)
    return true
  }

  const write = <R>(w: Write<R>) =>
    void guard.run(async () => {
      setSemiBlocked(null)
      setLiveSurprise(null)
      setOutcome(null)
      if (heldElsewhere(w.scope)) return
      const c = await confirmInMode(trading.analyzer, { ...w.confirm, destructive: true })
      if (c.kind === 'error') {
        notifyWarning()
        toast(errorText(c.error))
        return
      }
      if (c.kind === 'mode_changed') {
        notifyWarning()
        tell(warn(modeChanged(c.now)))
        return
      }
      if (c.kind === 'declined') return
      // and once more: another screen's close may have gone while the confirm was up
      if (heldElsewhere(w.scope)) return
      const release = holdOrder(trading, me, w.scope)
      try {
        const out = await submitOrderAction({
          kind: w.kind,
          shownMode: c.mode,
          send: w.send,
          gate: trading.analyzer,
          riskNotice: liveRiskNotice,
          confirmLive: confirmLiveOrder,
          books: s.books,
        })
        const r = settle(out, w.endpoint, w.unknown)
        switch (r.kind) {
          case 'ok': {
            const d = w.done(r.reply)
            if (r.liveSurprise) {
              notifyError()
              setLiveSurprise(liveSurpriseText(w.kind))
            } else if (d.ok) notifySuccess()
            else notifyWarning()
            tell(d.line)
            if (d.follow) tell(await d.follow())
            return
          }
          case 'maybe':
            notifyWarning()
            tell(warn(CHECKING))
            tell(await w.check({ noReply: r.noReply }))
            return
          case 'refused':
            notifyWarning()
            tell({ text: r.message, tone: 'warning' })
            return
          case 'semi_auto_blocked':
            notifyWarning()
            setSemiBlocked(r.message)
            return
          case 'mode_changed':
            notifyWarning()
            tell(warn(modeChanged(r.now)))
            return
          case 'cancelled':
            if (r.message) toast(r.message)
            return
        }
      } finally {
        release()
      }
    })

  /**
   * A position's Close: the ticket for its exit, the closing side and the net quantity (units; the
   * ticket makes lots) in the row's product, with no type, so it opens on LIMIT at the LTP. `go`
   * opens a route (the chart's is its own); `source: 'chart'` sends it as 'mobile-chart'. Not
   * while another screen's close of it (or close all) is out, or a working order already closes
   * it; a book that cannot be read does not hold it, since the ticket's review reads it again.
   */
  const exit = (row: PositionRow, go: (href: string) => void, o?: { source?: 'chart' }) =>
    void guard.run(async () => {
      setSemiBlocked(null)
      setLiveSurprise(null)
      setOutcome(null)
      const scope = onPosition(row)
      if (heldElsewhere(scope)) return
      const action = row.quantity > 0 ? 'SELL' : 'BUY'
      const working = await findWorkingExit({
        fetchOrders: readOrders,
        row,
        side: action,
        sentAt: Number.NEGATIVE_INFINITY,
      })
      if (working.found) {
        notifyWarning()
        tell(warn(exitWorking(working.found.status)))
        return
      }
      // and once more: another screen's close may have gone while the book was read
      if (heldElsewhere(scope)) return
      go(
        ticketHref({
          exchange: row.exchange,
          symbol: row.symbol,
          action,
          product: PRODUCTS.find((p) => p === row.product),
          quantity: Math.abs(row.quantity),
          source: o?.source,
        }),
      )
    })

  /** `n` is the count of open positions the book shows, which the confirm names. */
  const closeAll = (n: number) =>
    write({
      kind: 'closeAll',
      endpoint: 'closeposition',
      scope: ALL_POSITIONS,
      confirm: {
        title: `Close all ${n} open ${n === 1 ? 'position' : 'positions'}?`,
        body: CLOSE_ALL_BODY,
        ok: 'Close all',
        cancel: 'Keep positions',
      },
      send: () => trading.orders.closeAll(),
      done: (reply) => ({ line: ok(sandboxed(reply.message, reply.analyze)), ok: true }),
      // The book lags the write: it is read after each delay until none is open.
      check: async ({ noReply }) => {
        let open: number | null = null
        let dropped = 0
        for (const ms of noReply ? noReplyDelays() : RECONCILE_DELAYS_MS) {
          await sleep(ms)
          try {
            const b = await readPositions()
            open = b.rows.filter((p) => p.quantity !== 0).length
            dropped = b.dropped
          } catch {
            continue
          }
          if (open === 0 && dropped === 0) break
        }
        if (open === null || (open === 0 && dropped > 0)) {
          return warn(`Status unknown. ${CLOSE_UNCHECKED}`)
        }
        if (open === 0) return ok(ALL_CLOSED)
        return warn(
          `Status unknown. ${positions(open)} still open. Check the order book before closing again.`,
        )
      },
    })

  return {
    exit,
    closeAll,
    busy: guard.busy(),
    semiBlocked,
    liveSurprise,
    dismissLiveSurprise: () => setLiveSurprise(null),
    outcome,
    dismissOutcome: () => setOutcome(null),
  }
}
