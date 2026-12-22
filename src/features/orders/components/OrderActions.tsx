// An order row's details and actions, under the row once it is tapped: the order id, how much of
// it has filled and at what average (from the day's trades, which the order book itself does not
// carry), then Modify and Cancel while the order is working (open, pending or trigger pending),
// and Depth and Chart for its contract. A view-only phone has Modify and Cancel disabled, with the
// reason.
// The v3 look is the component "OrderRow" (CaEE), expanded, on the boards "Orders / Live dark" and
// "Orders / Live light" (Paper file "OpenAlgo Mobile v3", page "PaM Orders"): the details in a
// square grid on the canvas ground inside a 1 dp line, each cell a caption label over its figure
// in the mono face, then, 12 dp below, the actions in one row of equal buttons 8 dp apart, Cancel
// drawn as the board's danger outline (the loss colour's 1 dp line and label, no fill).
// Departures: a long figure keeps 8 dp off its neighbouring cell (the board has none), the buttons
// keep the app's 48 dp target (the board draws 44), and the v3 Button has no danger outline, so
// Cancel draws it here to the Button's own shape and its disabled forms.
import type { ReactNode } from 'react'
import { Platform, Pressable, StyleSheet, View } from 'react-native'
import { tapLight } from '~/core/platform/haptics'
import { useTradebook } from '~/market/books/queries'
import type { OrderRow } from '~/market/books/schemas'
import { ViewOnlyNote } from '~/market/components/ViewOnlyNote'
import type { InstrumentMeta } from '~/market/instruments/meta'
import { useViewOnly } from '~/market/tradeAccess'
import { Button } from '~/ui/Button'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme, withAlpha } from '~/ui/theme'
import { ROW_OUT } from '../hooks/useOrderWrites'
import { pxText, qtyText } from './OrderRow'

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/**
 * A disabled Cancel in dark dims as the v3 Button does (its DARK_OFF_FILL): the outline drops to a
 * quarter of its colour and the label takes the muted text colour. Light keeps half opacity.
 */
const DARK_OFF_EDGE = 0.25

/** The order actions' colours for one look: literal copies of the board's values. */
export type OrderActionsLook = {
  /** The expanded row's ground, under the notes and the Cancel outline (the row draws it). */
  raised: string
  /** The detail grid's ground. */
  canvas: string
  /** The detail grid's edge. */
  line: string
  /** The figures in the grid. */
  text: string
  /** The grid's labels, the pending note and a disabled Cancel's label in dark. */
  text3: string
  /** Cancel's outline and label. */
  loss: string
}

// Read from the Paper file "OpenAlgo Mobile v3": board "Orders / Live light" (a6OW; expanded row
// a6P0, detail grid a6P0.u, Cancel a6P0.z) and "Orders / Live dark" (a6ON; expanded row a6OT,
// detail grid a6OT.u, Cancel a6OT.z), with the Button component's danger outline (CaS).
const ORDER_ACTIONS_LIGHT: OrderActionsLook = {
  raised: '#f6f6f6',
  canvas: '#f5f5f5',
  line: '#e3e3e3',
  text: '#0f0f0f',
  text3: '#6e6e6e',
  loss: '#cd1622',
}

const ORDER_ACTIONS_DARK: OrderActionsLook = {
  raised: '#131313',
  canvas: '#040404',
  line: '#1e1e1e',
  text: '#f3f3f3',
  text3: '#828282',
  loss: '#ff5e5e',
}

/** The order actions' colours for one look (Live light or Live dark). */
export function orderActionsLook(scheme: Scheme): OrderActionsLook {
  return scheme === 'dark' ? ORDER_ACTIONS_DARK : ORDER_ACTIONS_LIGHT
}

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
  const { scheme } = useTheme()
  const look = orderActionsLook(scheme)
  return (
    <View style={styles.wrap}>
      <OrderDetails row={p.row} meta={p.meta} look={look} />
      {p.working && p.pending ? (
        <Text testID="order-pending" variant="caption" style={[styles.note, { color: look.text3 }]}>
          {ROW_OUT}
        </Text>
      ) : null}
      {p.working ? <ViewOnlyNote /> : null}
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
              <CancelButton
                testID="order-cancel"
                title="Cancel"
                disabled={p.writesDisabled || viewOnly}
                onPress={p.onCancel}
                look={look}
                dark={scheme === 'dark'}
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
function OrderDetails({
  row: r,
  meta,
  look,
}: {
  row: OrderRow
  meta: InstrumentMeta | undefined
  look: OrderActionsLook
}) {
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
      <Text variant="caption" style={[styles.label, { color: look.text3 }]}>
        {label}
      </Text>
      <Text testID={testID} numberOfLines={1} style={[styles.value, { color: look.text }]}>
        {value}
      </Text>
    </View>
  )
  return (
    <View
      testID="order-details"
      style={[styles.details, { backgroundColor: look.canvas, borderColor: look.line }]}
    >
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

/**
 * Cancel as the board's danger outline: no fill, the loss colour's 1 dp line and label, in the v3
 * Button's shape (48 dp target, 6 radius, 15 at the sides, 14/20 medium label). It acts as the
 * Button does: a light tap, nothing while disabled, and disabled dims as the Button's do.
 */
function CancelButton(p: {
  testID: string
  title: string
  disabled: boolean
  onPress: () => void
  look: OrderActionsLook
  dark: boolean
}) {
  const dimmed = p.disabled && p.dark
  const edge = dimmed ? withAlpha(p.look.loss, DARK_OFF_EDGE) : p.look.loss
  const fg = dimmed ? p.look.text3 : p.look.loss
  return (
    <Pressable
      testID={p.testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: p.disabled }}
      disabled={p.disabled}
      onPress={() => {
        if (p.disabled) return
        tapLight()
        p.onPress()
      }}
      style={[styles.outline, { borderColor: edge }, p.disabled && !dimmed && styles.inactive]}
    >
      <Text style={[styles.outlineLabel, { color: fg }]}>{p.title}</Text>
    </Pressable>
  )
}

const Slot = ({ children }: { children: ReactNode }) => <View style={styles.slot}>{children}</View>

const styles = StyleSheet.create({
  // the board's details: 16 at the sides and below, 12 between the grid, the notes and the actions
  wrap: { gap: 12, paddingHorizontal: 16, paddingBottom: 16 },
  note: { fontSize: 12, lineHeight: 16 },
  // a square grid, 1 dp line, 12 at the sides and 6 above and below (each cell adds its own 6)
  details: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
  },
  // two cells a line; 8 at the right keeps a long figure off its neighbour's label
  cell: { width: '50%', gap: 2, paddingVertical: 6, paddingRight: 8 },
  label: { fontSize: 12, lineHeight: 16 },
  value: { fontFamily: MONO_FONT, fontSize: 14, lineHeight: 20, fontVariant: ['tabular-nums'] },
  bar: { flexDirection: 'row', gap: 8 },
  slot: { flex: 1 },
  // the v3 Button's shape (src/ui/Button), with no fill
  outline: {
    minHeight: 48,
    borderRadius: 6,
    borderWidth: 1,
    paddingHorizontal: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
  },
  outlineLabel: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  inactive: { opacity: 0.5 },
})
