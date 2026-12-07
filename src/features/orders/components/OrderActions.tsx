// An order row's details and actions, under the row once it is tapped: the order id, how much of
// it has filled and at what average (from the day's trades, which the order book itself does not
// carry), then Modify and Cancel while the order is working (open, pending or trigger pending),
// and Depth and Chart for its contract. A view-only phone has Modify and Cancel disabled, with the
// reason.
import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { useTradebook } from '~/market/books/queries'
import type { OrderRow } from '~/market/books/schemas'
import { ViewOnlyNote } from '~/market/components/ViewOnlyNote'
import type { InstrumentMeta } from '~/market/instruments/meta'
import { useViewOnly } from '~/market/tradeAccess'
import { Button } from '~/ui/Button'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { ROW_OUT } from '../hooks/useOrderWrites'
import { pxText, qtyText } from './OrderRow'

export function OrderActions(p: {
  row: OrderRow
  meta: InstrumentMeta | undefined
  working: boolean
  /** A write on this order is still out, so its outcome is not known yet: the bar says so. */
  pending: boolean
  /** Blocked, or a write on this order or from the tab is out: Modify and Cancel wait. */
  writesDisabled: boolean
  onModify: () => void
  onCancel: () => void
  onDepth: () => void
  onChart: () => void
}) {
  const viewOnly = useViewOnly()
  return (
    <View style={styles.wrap}>
      <OrderDetails row={p.row} meta={p.meta} />
      {p.working && p.pending ? (
        <Text testID="order-pending" variant="caption" tone="muted" style={styles.note}>
          {ROW_OUT}
        </Text>
      ) : null}
      {p.working ? (
        <View style={styles.note}>
          <ViewOnlyNote />
        </View>
      ) : null}
      <View style={styles.bar}>
        {p.working ? (
          <>
            <Slot>
              <Button
                testID="order-modify"
                title="Modify"
                variant="secondary"
                disabled={p.writesDisabled || viewOnly}
                onPress={p.onModify}
              />
            </Slot>
            <Slot>
              <Button
                testID="order-cancel"
                title="Cancel"
                variant="secondary"
                disabled={p.writesDisabled || viewOnly}
                onPress={p.onCancel}
              />
            </Slot>
          </>
        ) : null}
        <Slot>
          <Button testID="order-depth" title="Depth" variant="secondary" onPress={p.onDepth} />
        </Slot>
        <Slot>
          <Button testID="order-chart" title="Chart" variant="secondary" onPress={p.onChart} />
        </Slot>
      </View>
    </View>
  )
}

/**
 * The order id, filled of total and the average fill price: the day's trades of this order
 * (`--` until the tradebook is read, or when no trade gave a price).
 */
function OrderDetails({ row: r, meta }: { row: OrderRow; meta: InstrumentMeta | undefined }) {
  const { c } = useTheme()
  const trades = useTradebook().data?.rows
  const mine = trades?.filter((t) => t.orderid === r.orderid)
  const filled = mine?.reduce((n, t) => n + t.quantity, 0)
  const priced = mine !== undefined && mine.length > 0 && mine.every((t) => t.average_price)
  const avg =
    priced && filled
      ? mine.reduce((n, t) => n + t.quantity * (t.average_price ?? 0), 0) / filled
      : undefined
  const cell = (label: string, testID: string, value: string) => (
    <View style={styles.cell}>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <Text variant="mono" testID={testID} numberOfLines={1}>
        {value}
      </Text>
    </View>
  )
  return (
    <View testID="order-details" style={[styles.details, { backgroundColor: c.muted }]}>
      {cell('Order ID', 'order-detail-id', r.orderid)}
      {cell(
        'Filled',
        'order-detail-filled',
        filled === undefined ? '--' : `${qtyText(filled, meta)} / ${qtyText(r.quantity, meta)}`,
      )}
      {cell('Avg price', 'order-detail-avg', pxText(avg, meta))}
      {r.trigger_price
        ? cell('Trigger', 'order-detail-trigger', pxText(r.trigger_price, meta))
        : null}
    </View>
  )
}

const Slot = ({ children }: { children: ReactNode }) => <View style={styles.slot}>{children}</View>

const styles = StyleSheet.create({
  wrap: { gap: 8, paddingBottom: 10 },
  note: { paddingHorizontal: 16 },
  details: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: 8,
    marginHorizontal: 16,
    padding: 12,
    borderRadius: 8,
  },
  cell: { width: '50%', gap: 2, paddingRight: 8 },
  bar: { flexDirection: 'row', gap: 8, paddingHorizontal: 16 },
  slot: { flex: 1 },
})
