// What the account holds in the sheet's instrument (Kite's "You hold"): the holding's quantity at
// its average, and each open position's net quantity, product and average, each with its P&L at
// the live price (UX re-score 2026-12-07). It reads the books the watchlist's held marker reads (at
// most once a minute), so the sheet seldom asks for them anew, and the quote the sheet's one
// subscription brings (ruling 31); the P&L is the portfolio's own (livePnl), the book's figure
// until a price comes. A line that does not fit puts its P&L under it.
import { StyleSheet, View } from 'react-native'
import { quoteKey } from '~/core/realtime/protocol'
import { useQuote } from '~/core/realtime/useQuote'
import { useScreenActive } from '~/core/realtime/useScreenActive'
import { type LivePnl, liveHoldingPnl, livePositionPnl } from '~/market/books/livePnl'
import { useHoldings, usePositionbook } from '~/market/books/queries'
import type { HoldingRow } from '~/market/books/schemas'
import { fmtPct, fmtPrice, fmtQty, fmtSignedRupee, signOf } from '~/ui/format'
import { Text } from '~/ui/Text'

type Key = { exchange: string; symbol: string }

type Pnl = Pick<LivePnl, 'pnl' | 'pnlPct'>

const at = (avg: number | undefined) => (avg !== undefined && avg > 0 ? ` @ ${fmtPrice(avg)}` : '')

/** The rows' quantity-weighted average, when every row gave one. */
function averageOf(rows: readonly Pick<HoldingRow, 'quantity' | 'average_price'>[]) {
  const qty = rows.reduce((n, r) => n + r.quantity, 0)
  if (qty === 0 || rows.some((r) => r.average_price === undefined)) return undefined
  return rows.reduce((n, r) => n + r.quantity * (r.average_price ?? 0), 0) / qty
}

/** The holding rows' P&L together: their sum, against what they cost when every row says. */
function holdingPnl(rows: readonly HoldingRow[], ltp: number | undefined): Pnl {
  if (rows.length === 1 && rows[0]) return liveHoldingPnl(rows[0], ltp)
  const each = rows.map((r) => liveHoldingPnl(r, ltp))
  if (each.every((p) => p.pnl === undefined)) return { pnl: undefined, pnlPct: undefined }
  const pnl = each.reduce((n, p) => n + (p.pnl ?? 0), 0)
  const cost = rows.every((r) => r.average_price !== undefined && r.average_price > 0)
    ? rows.reduce((n, r) => n + Math.abs((r.average_price ?? 0) * r.quantity), 0)
    : 0
  return { pnl, pnlPct: cost > 0 ? (pnl / cost) * 100 : undefined }
}

export function HeldLine({ exchange, symbol }: Key) {
  const active = useScreenActive()
  const ltp = useQuote(quoteKey(exchange, symbol), active)?.ltp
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
        <Line
          testID="inst-held"
          pnlTestID="inst-held-pnl"
          text={`You hold ${fmtQty(qty)}${at(averageOf(held))}`}
          pnl={holdingPnl(held, ltp)}
        />
      ) : null}
      {open.map((r) => (
        <Line
          key={r.product}
          testID="inst-position"
          pnlTestID="inst-position-pnl"
          text={`Position ${fmtQty(r.quantity)} ${r.product}${at(r.average_price)}`}
          pnl={livePositionPnl(r, ltp)}
        />
      ))}
    </View>
  )
}

/** "You hold 100 @ 1,335.70", and its P&L at the line's end in the colour of its sign. */
function Line(p: { testID: string; pnlTestID: string; text: string; pnl: Pnl }) {
  const { pnl, pnlPct } = p.pnl
  const sign = signOf(pnl)
  const value =
    pnlPct === undefined ? fmtSignedRupee(pnl) : `${fmtSignedRupee(pnl)} (${fmtPct(pnlPct)})`
  return (
    <View style={styles.line}>
      <Text testID={p.testID} variant="mono" style={styles.what}>
        {p.text}
      </Text>
      {pnl === undefined ? null : (
        <Text testID={p.pnlTestID} variant="mono" accessibilityLabel={`P&L ${value}`}>
          <Text variant="caption" tone="muted">
            {'P&L '}
          </Text>
          <Text variant="mono" tone={sign > 0 ? 'profit' : sign < 0 ? 'loss' : 'default'}>
            {value}
          </Text>
        </Text>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: 2 },
  line: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    columnGap: 8,
  },
  what: { flexShrink: 1 },
})
