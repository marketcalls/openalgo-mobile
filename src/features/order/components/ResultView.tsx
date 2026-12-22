// What came of the order (design 7.10). Placed shows its id, the sandbox mark for an analyzer
// reply, and then its status as the order book shows it (a broker can reject a placed order a
// moment later); an order the server took LIVE after an ANALYZE review leads with the danger
// notice; queued points to the web Action Center; an unknown outcome says what the order book
// shows. Nothing here sends the order again: the way on is the order book.
// The placed result is the v3 board's card (Paper file "OpenAlgo Mobile v3", boards a6UJ and a6V8):
// a canvas ground with a hairline, a profit tick (an error mark in loss once the broker rejected
// the order), the heading, the mono id and the status.
import { Platform, StyleSheet, View } from 'react-native'
import { LiveSurpriseNotice } from '~/market/components/LiveSurpriseNotice'
import { QUEUED_COPY } from '~/market/components/SessionBanners'
import { CHECKING } from '~/market/orders/outcome'
import { PLACED_REJECTED } from '~/market/orders/placedStatus'
import { reconcileText, type TicketResult, waitText } from '~/market/orders/result'
import { LIVE_SURPRISE } from '~/market/orders/submit'
import { Badge } from '~/ui/Badge'
import { Button } from '~/ui/Button'
import { Icon, type IconName } from '~/ui/Icon'
import { Skeleton } from '~/ui/Skeleton'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import { SplitResult } from './SplitResult'

const SANDBOX = 'Analyzer (sandbox)'
// Outline marks on iOS: the board's tick is a ring drawn as a stroke (Lucide circle-check, a6UM.ae),
// and the app's error mark is the outline exclamationmark.circle elsewhere (ToolScreen, SignOut).
const CIRCLE_CHECK: IconName = { ios: 'checkmark.circle', android: 'check_circle' }
const CIRCLE_ERROR: IconName = { ios: 'exclamationmark.circle', android: 'error' }
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/**
 * The placed result's colours for a look: the board's canvas for the card, its hairline, the text,
 * the secondary text, and the profit tick and loss colour. Pinned to the Paper board
 * "Order ticket / Live dark / Placed" (a6UJ) and "GTT ticket / Live dark / Placed" (a6V8), file
 * "OpenAlgo Mobile v3".
 */
export function resultLook(scheme: Scheme) {
  const r = tokens.roles[scheme]
  const trade = tokens.trade[scheme]
  return {
    canvas: r.canvas,
    line: r.line,
    text: r.text,
    text2: r.text2,
    profit: trade.profit,
    loss: trade.loss,
  }
}

type Look = ReturnType<typeof resultLook>

/**
 * The mark beside "Order placed" for what became of the order: the board's profit tick, and once
 * the broker rejected it the error mark in loss, as the rejection line under it reads.
 */
export function resultMark(
  scheme: Scheme,
  status: string | null | undefined,
): { name: IconName; color: string } {
  const look = resultLook(scheme)
  return status === 'rejected'
    ? { name: CIRCLE_ERROR, color: look.loss }
    : { name: CIRCLE_CHECK, color: look.profit }
}

/** A placed order's status, as the order book or its order event showed it: rejected in danger. */
function PlacedStatus({ status, look }: { status: string; look: Look }) {
  const rejected = status === 'rejected'
  return (
    <Text
      testID="order-result-status"
      style={[styles.status, { color: rejected ? look.loss : look.text2 }]}
    >
      {rejected ? PLACED_REJECTED : `Status: ${status || '--'}`}
    </Text>
  )
}

export function ResultView(p: {
  result: TicketResult
  /** The placed order's status once the book shows it; null until then. */
  placedStatus?: string | null
  onDone: () => void
  onViewOrderbook: () => void
  onOpenActionCenter: () => void
}) {
  const { result: r } = p
  const { scheme } = useTheme()
  const look = resultLook(scheme)
  const mark = resultMark(scheme, p.placedStatus)
  const orderbook = (
    <Button
      testID="view-orderbook"
      title="View order book"
      variant="secondary"
      onPress={p.onViewOrderbook}
    />
  )
  return (
    <View style={styles.wrap} testID="order-result">
      {(r.kind === 'placed' || r.kind === 'split') && r.liveSurprise ? (
        <LiveSurpriseNotice text={LIVE_SURPRISE} />
      ) : null}
      {r.kind === 'placed' ? (
        <>
          <View style={[styles.card, { backgroundColor: look.canvas, borderColor: look.line }]}>
            <View style={styles.headRow}>
              <Icon name={mark.name} size={20} color={mark.color} testID="order-result-mark" />
              <Text variant="heading" style={[styles.heading, { color: look.text }]}>
                Order placed
              </Text>
            </View>
            <Text
              variant="mono"
              testID="order-result-id"
              style={[styles.mono, { color: look.text }]}
            >{`Order ID ${r.orderid}`}</Text>
            {r.analyze ? <Badge testID="result-sandbox" label={SANDBOX} tone="analyze" /> : null}
            {p.placedStatus ? <PlacedStatus status={p.placedStatus} look={look} /> : null}
          </View>
          {orderbook}
        </>
      ) : r.kind === 'queued' ? (
        <>
          <Text variant="heading">{QUEUED_COPY}</Text>
          <Button
            testID="open-action-center"
            title="Open Action Center"
            variant="secondary"
            onPress={p.onOpenActionCenter}
          />
        </>
      ) : r.kind === 'split' ? (
        <>
          {r.reply.analyze ? (
            <Badge testID="result-sandbox" label={SANDBOX} tone="analyze" />
          ) : null}
          <SplitResult reply={r.reply} />
          {orderbook}
        </>
      ) : (
        <>
          <Text variant="heading">{CHECKING}</Text>
          {r.check === null ? (
            <>
              {r.waitSec !== undefined ? (
                <Text testID="result-wait" tone="muted">
                  {waitText(r.waitSec)}
                </Text>
              ) : null}
              <Skeleton rows={1} />
            </>
          ) : (
            <Text testID="result-reconcile">{reconcileText(r.check)}</Text>
          )}
          {orderbook}
        </>
      )}
      <Button testID="ticket-done" title="Done" onPress={p.onDone} />
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: 16 },
  // The board's card: a 6 px radius, a hairline, 16 px padding and 6 px between its lines.
  card: {
    padding: 16,
    gap: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderStyle: 'solid',
  },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  heading: { lineHeight: 28 },
  mono: { fontFamily: MONO_FONT, fontSize: 14, lineHeight: 20 },
  status: { fontSize: 14, lineHeight: 20 },
})
