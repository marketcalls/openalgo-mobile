// The depth ladder: bids on the left and asks on the right, best first. Each level shows its
// price, orders and quantity (Kite's order) above a bar of its share of the side; a tap opens a
// LIMIT ticket. The instrument sheet and the market depth page share it (DepthPanel).
import { Pressable, StyleSheet, View } from 'react-native'
import { fmtPrice, fmtQty } from '~/ui/format'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import type { LadderRow, LadderSide } from '../model'

/** A level's least height: a 44 dp target (ux-bar G4). */
const LEVEL_MIN = 44

/**
 * The height of the ladder's column heads and its first `levels` levels at the OS font scale (the
 * heads' 13 sp line over its 4 dp gap and hairline, each level 44 dp unless its 13 sp line grows
 * past it): what the instrument sheet keeps in view at half height. The heads are no target, so
 * they take a line, not a level's 44 dp (0.5.1: drawn at 48 dp, they cut the third level off).
 */
export function ladderPeek(levels: number, fontScale: number): number {
  const head = Math.ceil(18 * fontScale) + 5
  const level = Math.max(LEVEL_MIN, Math.ceil(18 * fontScale) + 4)
  return head + levels * level
}

type Props = {
  bids: LadderRow[]
  asks: LadderRow[]
  /** The broker is blocked: levels open nothing. */
  disabled: boolean
  onLevel: (side: LadderSide, price: number) => void
}

export function Ladder(p: Props) {
  const { c } = useTheme()
  const positions = Array.from({ length: Math.max(p.bids.length, p.asks.length) }, (_, i) => i)
  return (
    <View testID="depth-ladder">
      <View testID="depth-head" style={[styles.row, styles.head, { borderBottomColor: c.border }]}>
        <Columns first="Bid" />
        <Columns first="Offer" />
      </View>
      {positions.map((i) => (
        <View key={i} style={styles.row}>
          <Level side="bid" index={i} row={p.bids[i]} disabled={p.disabled} onLevel={p.onLevel} />
          <Level side="ask" index={i} row={p.asks[i]} disabled={p.disabled} onLevel={p.onLevel} />
        </View>
      ))}
    </View>
  )
}

function Columns({ first }: { first: string }) {
  return (
    <View style={styles.headCell}>
      <Text variant="caption" tone="muted" style={styles.price}>
        {first}
      </Text>
      <Text variant="caption" tone="muted" style={styles.orders}>
        Orders
      </Text>
      <Text variant="caption" tone="muted" style={styles.qty}>
        Qty
      </Text>
    </View>
  )
}

/**
 * A level's share of its side as a strip along the level's foot, under the numbers rather than
 * behind them, so a price reads on the plain background in both themes; a bid's grows from the
 * middle of the ladder leftwards, an ask's rightwards.
 */
export function DepthBar({
  side,
  share,
  testID,
}: {
  side: LadderSide
  share: number
  testID?: string
}) {
  const { trade } = useTheme()
  return (
    <View
      testID={testID}
      pointerEvents="none"
      style={[
        styles.bar,
        side === 'bid' ? styles.fromCentreLeft : styles.fromCentreRight,
        { width: `${share * 100}%`, backgroundColor: side === 'bid' ? trade.buy : trade.sell },
      ]}
    />
  )
}

function Level(p: {
  side: LadderSide
  index: number
  row: LadderRow | undefined
  disabled: boolean
  onLevel: (side: LadderSide, price: number) => void
}) {
  const { trade } = useTheme()
  const { row, side } = p
  if (!row) return <View style={styles.cell} />
  // the text colours for a gain and a loss, which each theme keeps legible on its background
  const colour = side === 'bid' ? trade.profit : trade.loss
  return (
    <Pressable
      testID={`depth-${side}-${p.index}`}
      accessibilityRole="button"
      accessibilityLabel={`${side === 'bid' ? 'Sell' : 'Buy'} at ${fmtPrice(row.price)}`}
      accessibilityState={{ disabled: p.disabled }}
      disabled={p.disabled}
      onPress={() => p.onLevel(side, row.price)}
      style={styles.cell}
    >
      <DepthBar side={side} share={row.share} testID={`depth-bar-${side}-${p.index}`} />
      <Text
        testID={`depth-${side}-price-${p.index}`}
        variant="mono"
        style={[styles.price, { color: colour }]}
      >
        {fmtPrice(row.price)}
      </Text>
      <Text variant="mono" tone="muted" style={styles.orders}>
        {row.orders === undefined ? '' : fmtQty(row.orders)}
      </Text>
      <Text variant="mono" style={styles.qty}>
        {fmtQty(row.quantity)}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8 },
  head: { borderBottomWidth: StyleSheet.hairlineWidth, paddingBottom: 4 },
  // a 44 px target (ux-bar G4); the text clears the bar under it by its bottom padding
  cell: {
    flex: 1,
    minHeight: LEVEL_MIN,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingBottom: 4,
    overflow: 'hidden',
  },
  // the column heads: a line, aligned with the levels' columns, no target
  headCell: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6 },
  // a strip at the level's foot: the numbers above it sit on the plain background
  bar: { position: 'absolute', bottom: 0, height: 3, opacity: 0.6, borderRadius: 1.5 },
  // a bid's bar grows from the middle of the ladder leftwards, an ask's rightwards
  fromCentreLeft: { right: 0 },
  fromCentreRight: { left: 0 },
  price: { flex: 5, fontSize: 13 },
  qty: { flex: 4, fontSize: 13, textAlign: 'right' },
  orders: { flex: 3, fontSize: 13, textAlign: 'right' },
})
