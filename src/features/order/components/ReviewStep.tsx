// The review before every order (design 7.10): the order as it will be sent, how it splits, and
// the mode the server is in now, LIVE or ANALYZE. Confirm sends it, in the side's colour. The
// ticket shows it as it is; a sheet with its own head and a fixed footer (a tool's held order)
// gives it its title, its own ids and a footer of its own.
import type { ReactNode } from 'react'
import { Platform, StyleSheet, View } from 'react-native'
import { ModeBadge } from '~/market/components/ModeBadge'
import type { AnalyzerMode } from '~/market/orders/analyzerGate'
import type { Side } from '~/market/types'
import { Button } from '~/ui/Button'
import { ErrorState } from '~/ui/ErrorState'
import { Skeleton } from '~/ui/Skeleton'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'

const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/**
 * The review's colours for a look: the board's canvas for the summary box, its hairline, the text
 * and the buy and sell colours. Pinned to the Paper board "Order ticket / Live dark / Review"
 * (a6UE) and "GTT ticket / Live dark / Review" (a6V3), file "OpenAlgo Mobile v3".
 */
export function reviewStepLook(scheme: Scheme) {
  const r = tokens.roles[scheme]
  const trade = tokens.trade[scheme]
  return {
    canvas: r.canvas,
    line: r.line,
    text: r.text,
    text2: r.text2,
    buy: trade.buy,
    sell: trade.sell,
  }
}

export const OTHER_OUT =
  "An earlier order's outcome isn't known yet. This one can be sent once it is."

/** The outcome of an earlier order whose sheet had gone, which only a toast carried. */
export const earlierOutcome = (line: string) => `Your earlier order: ${line}`

/** The review's test ids; the ticket's by default. */
export type ReviewIds = {
  step: string
  mode: string
  summary: string
  split: string
  notice: string
  earlier: string
  wait: string
  confirm: string
  back: string
}

const TICKET_IDS: ReviewIds = {
  step: 'ticket-review-step',
  mode: 'review-mode-badge',
  summary: 'review-summary',
  split: 'review-split',
  notice: 'review-notice',
  earlier: 'review-earlier',
  wait: 'review-wait',
  confirm: 'ticket-confirm',
  back: 'ticket-back',
}

export function ReviewStep(p: {
  /** `ticketSummary`'s one line. */
  summary: string
  /** The split, when the order goes out as several: "1,755 + 65". */
  split: { orders: number; breakdown: string } | null
  side: Side
  /** Null while the mode is being read. */
  mode: AnalyzerMode | null
  /** The mode read failed: nothing can be confirmed until it works. */
  readError?: unknown
  onRetryRead: () => void
  /** The order book is being read for this review (ruling 26): confirm waits for it. */
  bookPending: boolean
  /** Another ticket's order has an outcome not known yet: nothing is sent until it is. */
  otherOut: boolean
  /** That order's outcome once known, when its own sheet had gone and only a toast said it. */
  earlier: string | null
  /** Why the review is shown again: the mode changed, or the live check did not pass. */
  notice?: string
  /** The confirm is in flight. */
  sending: boolean
  /** While sending a split: how long it may take before its outcome is unknown, in seconds. */
  splitWaitSec?: number
  /** Nothing may be sent: the broker is logged out, or the last confirm is cooling down. */
  blocked: boolean
  onConfirm: () => void
  onBack: () => void
  /** Ids in place of the ticket's, by name. */
  ids?: Partial<ReviewIds>
  /** In place of the "Review" heading; the mode badge stays beside it (under it: modeUnderTitle). */
  title?: ReactNode
  /**
   * The title takes the whole width, and the mode badge sits 8 dp under it, where the board's
   * status chips row places the mode (a6UH.r): a title that is the order's side and contract (a
   * tool's held order) keeps the contract whole on a narrow phone. Beside it by default.
   */
  modeUnderTitle?: boolean
  /**
   * In place of the Confirm and Back buttons: a sheet that keeps them in a fixed footer of its
   * own passes null.
   */
  footer?: ReactNode
}) {
  const ids = { ...TICKET_IDS, ...p.ids }
  const { scheme } = useTheme()
  const look = reviewStepLook(scheme)
  const badge = p.mode ? <ModeBadge mode={p.mode} testID={ids.mode} /> : null
  return (
    <View style={styles.wrap} testID={ids.step}>
      <View style={p.modeUnderTitle ? styles.modeUnder : styles.modeRow}>
        {p.title ?? <Text variant="heading">Review</Text>}
        {badge !== null && p.modeUnderTitle ? <View style={styles.modePlate}>{badge}</View> : badge}
      </View>
      <View style={[styles.summary, { backgroundColor: look.canvas, borderColor: look.line }]}>
        <Text testID={ids.summary} style={styles.mono}>
          {p.summary}
        </Text>
      </View>
      {p.split ? (
        <Text testID={ids.split}>{`Sent as ${p.split.orders} orders: ${p.split.breakdown}`}</Text>
      ) : null}
      {p.notice ? (
        <Text testID={ids.notice} tone="loss">
          {p.notice}
        </Text>
      ) : null}
      {p.readError !== undefined ? (
        <ErrorState error={p.readError} onRetry={p.onRetryRead} />
      ) : p.mode === null || p.bookPending ? (
        <Skeleton rows={1} />
      ) : null}
      {p.earlier !== null ? <Text testID={ids.earlier}>{earlierOutcome(p.earlier)}</Text> : null}
      {p.otherOut ? (
        <Text testID={ids.wait} tone="muted">
          {OTHER_OUT}
        </Text>
      ) : null}
      {p.sending && p.splitWaitSec !== undefined ? (
        <Text variant="caption" tone="muted">
          {`A split order can take up to ${p.splitWaitSec} s.`}
        </Text>
      ) : null}
      {p.footer !== undefined ? (
        p.footer
      ) : (
        <View style={styles.actions}>
          <Button
            testID={ids.confirm}
            title={`Place ${p.side} order`}
            variant={p.side === 'BUY' ? 'buy' : 'sell'}
            loading={p.sending}
            disabled={!canConfirm(p)}
            onPress={p.onConfirm}
          />
          <Button
            testID={ids.back}
            title="Back"
            variant="secondary"
            disabled={p.sending}
            onPress={p.onBack}
          />
        </View>
      )}
    </View>
  )
}

/** Confirm waits for the mode and the book, for another order's outcome, and while blocked. */
export const canConfirm = (p: {
  mode: AnalyzerMode | null
  bookPending: boolean
  otherOut: boolean
  blocked: boolean
}) => p.mode !== null && !p.bookPending && !p.otherOut && !p.blocked

const styles = StyleSheet.create({
  wrap: { gap: 16 },
  modeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  // the title across the whole width, the mode 8 dp under it (the board's status chips row)
  modeUnder: { gap: 8 },
  // the badge keeps its own width rather than the column's
  modePlate: { alignSelf: 'flex-start' },
  // The board's summary box: a canvas ground, a hairline and a 6 px radius.
  summary: {
    padding: 12,
    borderRadius: 6,
    borderWidth: 1,
    borderStyle: 'solid',
  },
  mono: { fontFamily: MONO_FONT, fontSize: 14, lineHeight: 22, fontWeight: '500' },
  actions: { gap: 8 },
})
