// What the account holds in the sheet's instrument (Kite's "You hold"): the holding's quantity at
// its average, and each open position's net quantity, product and average. It reads the books the
// watchlist's held marker reads (at most once a minute), so the sheet seldom asks for them anew.
import { StyleSheet, View } from 'react-native'
import { useHoldings, usePositionbook } from '~/market/books/queries'
import type { HoldingRow } from '~/market/books/schemas'
import { fmtPrice, fmtQty } from '~/ui/format'
import { Text } from '~/ui/Text'

type Key = { exchange: string; symbol: string }

const at = (avg: number | undefined) => (avg !== undefined && avg > 0 ? ` @ ${fmtPrice(avg)}` : '')

/** The rows' quantity-weighted average, when every row gave one. */
function averageOf(rows: readonly Pick<HoldingRow, 'quantity' | 'average_price'>[]) {
  const qty = rows.reduce((n, r) => n + r.quantity, 0)
  if (qty === 0 || rows.some((r) => r.average_price === undefined)) return undefined
  return rows.reduce((n, r) => n + r.quantity * (r.average_price ?? 0), 0) / qty
}

export function HeldLine({ exchange, symbol }: Key) {
  const holdings = useHoldings({ staleTime: 60_000 }).data?.rows
  const positions = usePositionbook({ staleTime: 60_000 }).data?.rows
  const mine = (r: Key) => r.exchange === exchange && r.symbol === symbol
  const held = (holdings ?? []).filter(mine)
  const qty = held.reduce((n, r) => n + r.quantity, 0)
  const open = (positions ?? []).filter((r) => mine(r) && r.quantity !== 0)
  if (qty <= 0 && open.length === 0) return null
  return (
    <View style={styles.wrap}>
      {qty > 0 ? (
        <Text testID="inst-held" variant="mono">
          {`You hold ${fmtQty(qty)}${at(averageOf(held))}`}
        </Text>
      ) : null}
      {open.map((r) => (
        <Text key={r.product} testID="inst-position" variant="mono">
          {`Position ${fmtQty(r.quantity)} ${r.product}${at(r.average_price)}`}
        </Text>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: 2 },
})
