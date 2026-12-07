// One holding: the contract, quantity, the average (when the book gave it), live last price and
// P&L. A tap opens its sheet (HoldingSheet): Sell, Add and Chart are there, never a button on
// every row.
import { Pressable, View } from 'react-native'
import type { LivePnl } from '~/market/books/livePnl'
import type { HoldingRow as Row } from '~/market/books/schemas'
import { fmtPct, fmtPrice, fmtQty, fmtSignedRupee } from '~/ui/format'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { pnlTone, rowStyles as styles } from './PositionRow'

export const holdingId = (r: Pick<Row, 'exchange' | 'symbol'>) => `${r.exchange}-${r.symbol}`

export function HoldingRow(p: { row: Row; live: LivePnl; onPress: () => void }) {
  const { c } = useTheme()
  const { row: r, live } = p
  const id = holdingId(r)
  return (
    <Pressable
      testID={`hold-row-${id}`}
      accessibilityRole="button"
      accessibilityHint="Opens Sell, Add and Chart"
      onPress={p.onPress}
      style={[styles.wrap, { borderBottomColor: c.border }]}
    >
      <View style={styles.line}>
        <Text style={styles.symbol} numberOfLines={1}>
          {r.symbol}
        </Text>
        <Text variant="caption" tone="muted">
          {r.exchange}
        </Text>
        <View style={styles.spacer} />
        <Text variant="mono" tone={pnlTone(live.pnl)} testID={`hold-pnl-${id}`}>
          {fmtSignedRupee(live.pnl)}
        </Text>
      </View>
      <View style={styles.line}>
        <Text variant="caption" tone="muted">
          Qty
        </Text>
        <Text variant="mono" testID={`hold-qty-${id}`}>
          {fmtQty(r.quantity)}
        </Text>
        {r.average_price !== undefined ? (
          <>
            <Text variant="caption" tone="muted">
              Avg
            </Text>
            <Text variant="mono" testID={`hold-avg-${id}`}>
              {fmtPrice(r.average_price)}
            </Text>
          </>
        ) : null}
        <Text variant="caption" tone="muted">
          LTP
        </Text>
        <Text variant="mono" testID={`hold-ltp-${id}`}>
          {fmtPrice(live.ltp)}
        </Text>
        <View style={styles.spacer} />
        <Text variant="caption" tone={pnlTone(live.pnlPct)} testID={`hold-pct-${id}`}>
          {fmtPct(live.pnlPct)}
        </Text>
      </View>
    </Pressable>
  )
}
