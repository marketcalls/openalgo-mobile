// One position (design 7.11: dense, tabular numbers): the contract, product and net quantity,
// the average and live last price, and the P&L in profit or loss colour. A tap opens its sheet
// (PositionSheet): Close, Add and Chart are there, never a button on every row.
import { Pressable, StyleSheet, View } from 'react-native'
import type { LivePnl } from '~/market/books/livePnl'
import type { PositionRow as Row } from '~/market/books/schemas'
import { fmtPct, fmtPrice, fmtQty, fmtSignedRupee, signOf } from '~/ui/format'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'

export const pnlTone = (n: number | undefined) =>
  signOf(n) > 0 ? 'profit' : signOf(n) < 0 ? 'loss' : 'default'

export const positionId = (r: Pick<Row, 'exchange' | 'symbol' | 'product'>) =>
  `${r.exchange}-${r.symbol}-${r.product}`

export function PositionRow(p: { row: Row; live: LivePnl; onPress: () => void }) {
  const { c } = useTheme()
  const { row: r, live } = p
  const id = positionId(r)
  return (
    <Pressable
      testID={`pos-row-${id}`}
      accessibilityRole="button"
      accessibilityHint="Opens Close, Add and Chart"
      onPress={p.onPress}
      style={[styles.wrap, { borderBottomColor: c.border }, r.quantity === 0 && styles.closed]}
    >
      <View style={styles.line}>
        <Text style={styles.symbol} numberOfLines={1}>
          {r.symbol}
        </Text>
        <Text variant="caption" tone="muted">
          {`${r.exchange} · ${r.product}`}
        </Text>
        <View style={styles.spacer} />
        <Text variant="mono" tone={pnlTone(live.pnl)} testID={`pos-pnl-${id}`}>
          {fmtSignedRupee(live.pnl)}
        </Text>
      </View>
      <View style={styles.line}>
        <Text variant="caption" tone="muted">
          Qty
        </Text>
        <Text variant="mono" testID={`pos-qty-${id}`}>
          {fmtQty(r.quantity)}
        </Text>
        <Text variant="caption" tone="muted">
          Avg
        </Text>
        <Text variant="mono">{fmtPrice(r.average_price)}</Text>
        <Text variant="caption" tone="muted">
          LTP
        </Text>
        <Text variant="mono" testID={`pos-ltp-${id}`}>
          {fmtPrice(live.ltp)}
        </Text>
        <View style={styles.spacer} />
        <Text variant="caption" tone={pnlTone(live.pnlPct)}>
          {fmtPct(live.pnlPct)}
        </Text>
      </View>
    </Pressable>
  )
}

export const rowStyles = StyleSheet.create({
  wrap: {
    minHeight: 56,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 10,
    gap: 6,
  },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 },
  symbol: { fontWeight: '600', flexShrink: 1 },
  spacer: { flex: 1 },
  closed: { opacity: 0.6 },
})
const styles = rowStyles
