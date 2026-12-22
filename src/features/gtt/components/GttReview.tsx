// The review before every GTT write (design 7.10): the GTT as it will be sent, and the mode the
// server is in now, LIVE or ANALYZE. Confirm waits for that mode and for the GTT book, and sends
// it, in the side's colour.
import { Platform, StyleSheet, View } from 'react-native'
import { ModeBadge } from '~/market/components/ModeBadge'
import type { AnalyzerMode } from '~/market/orders/analyzerGate'
import type { Side } from '~/market/types'
import { Button } from '~/ui/Button'
import { ErrorState } from '~/ui/ErrorState'
import { Skeleton } from '~/ui/Skeleton'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'

const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/**
 * The GTT review's colours for a look: the board's canvas for the summary box, its hairline, the
 * text and the buy and sell colours. Literal values copied from the v3 palette (v3-tokens.ts),
 * pinned to the Paper board "GTT ticket / Live dark / Review" (a6V3) and its Live light twin, file
 * "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3). The light twin has no board of its own yet.
 */
export function gttReviewLook(scheme: Scheme) {
  return scheme === 'dark'
    ? {
        canvas: '#040404',
        line: '#1e1e1e',
        text: '#f3f3f3',
        text2: '#ababab',
        buy: '#5ea1ff',
        sell: '#fe973b',
      }
    : {
        canvas: '#f5f5f5',
        line: '#e3e3e3',
        text: '#0f0f0f',
        text2: '#525252',
        buy: '#1957d2',
        sell: '#c14900',
      }
}

/** Another GTT ticket's write on the same GTT (or a new one) has an outcome not known yet. */
export const GTT_OTHER_OUT =
  "An earlier GTT's outcome isn't known yet. This one can be sent once it is."

/** The outcome of an earlier GTT write whose sheet had gone, which only a toast carried. */
export const earlierGtt = (line: string) => `Your earlier GTT: ${line}`

export function GttReview(p: {
  /** `gttSummary`'s one line. */
  summary: string
  side: Side
  /** A modify of a GTT in the book, not a new one. */
  modify: boolean
  /** Null while the mode is being read. */
  mode: AnalyzerMode | null
  /** The mode read failed: nothing can be confirmed until it works. */
  readError?: unknown
  onRetryRead: () => void
  /** The GTT book is being read for this review: confirm waits for it. */
  bookPending: boolean
  otherOut: boolean
  earlier: string | null
  /** Why the review is shown again: the mode changed, or the live check did not pass. */
  notice?: string
  sending: boolean
  /** Nothing may be sent: the broker is logged out, or the last confirm is cooling down. */
  blocked: boolean
  onConfirm: () => void
  onBack: () => void
}) {
  const { scheme } = useTheme()
  const look = gttReviewLook(scheme)
  return (
    <View style={styles.wrap} testID="gtt-review-step">
      <View style={styles.modeRow}>
        <Text variant="heading" style={styles.heading}>
          {p.modify ? 'Review the change' : 'Review GTT'}
        </Text>
        {p.mode ? <ModeBadge mode={p.mode} testID="gtt-mode-badge" /> : null}
      </View>
      <View style={[styles.summary, { backgroundColor: look.canvas, borderColor: look.line }]}>
        <Text testID="gtt-summary" style={styles.mono}>
          {p.summary}
        </Text>
      </View>
      {p.notice ? <Text tone="loss">{p.notice}</Text> : null}
      {p.readError !== undefined ? (
        <ErrorState error={p.readError} onRetry={p.onRetryRead} />
      ) : p.mode === null || p.bookPending ? (
        <Skeleton rows={1} />
      ) : null}
      {p.earlier !== null ? <Text>{earlierGtt(p.earlier)}</Text> : null}
      {p.otherOut ? <Text tone="muted">{GTT_OTHER_OUT}</Text> : null}
      <View style={styles.actions}>
        <Button
          testID="gtt-confirm"
          title={`${p.modify ? 'Modify' : 'Place'} ${p.side} GTT`}
          variant={p.side === 'BUY' ? 'buy' : 'sell'}
          loading={p.sending}
          disabled={p.mode === null || p.bookPending || p.otherOut || p.blocked}
          onPress={p.onConfirm}
        />
        <Button
          testID="gtt-back"
          title="Back"
          variant="secondary"
          disabled={p.sending}
          onPress={p.onBack}
        />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: 16 },
  modeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  // The board's "Review GTT" title: 18 px on a 28 px line.
  heading: { lineHeight: 28 },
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
