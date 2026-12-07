// The order ticket's head (Kite's order window): the side, the symbol and its name over the side's
// colour, so a BUY never reads as a SELL, and the close button. A ticket that cannot trade (an
// index, an unknown contract) has a plain head. The GTT ticket shares it.
import { Pressable, StyleSheet, View } from 'react-native'
import type { Side } from '~/market/types'
import { Icon, type IconName } from '~/ui/Icon'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'

const CLOSE: IconName = { ios: 'xmark', android: 'close' }

export function TicketHead(p: {
  /** The side whose colour the head takes; none for a ticket that cannot trade. */
  side?: Side
  /** What the side reads as, when not the side itself ("GTT BUY"). */
  sideLabel?: string
  symbol: string
  exchange: string
  name?: string
  onClose: () => void
  /** The ids: the ticket's by default. */
  ids?: { head: string; side: string; close: string }
}) {
  const { c, trade } = useTheme()
  const ids = p.ids ?? { head: 'ticket-head', side: 'ticket-head-side', close: 'ticket-close' }
  const bg = p.side === 'BUY' ? trade.buy : p.side === 'SELL' ? trade.sell : c.card
  const fg = p.side === 'BUY' ? trade.onBuy : p.side === 'SELL' ? trade.onSell : c.foreground
  const sub = p.name && p.name !== p.symbol ? `${p.name} · ${p.exchange}` : p.exchange
  return (
    <View testID={ids.head} style={[styles.head, { backgroundColor: bg }]}>
      <View style={styles.text}>
        <View style={styles.line}>
          {p.side ? (
            <Text testID={ids.side} style={[styles.side, { color: fg }]}>
              {p.sideLabel ?? p.side}
            </Text>
          ) : null}
          <Text variant="heading" numberOfLines={1} style={[styles.symbol, { color: fg }]}>
            {p.symbol}
          </Text>
        </View>
        <Text variant="caption" numberOfLines={1} style={{ color: fg }}>
          {sub}
        </Text>
      </View>
      <Pressable
        testID={ids.close}
        accessibilityRole="button"
        accessibilityLabel="Close"
        onPress={p.onClose}
        style={styles.close}
      >
        <Icon name={CLOSE} size={22} color={fg} />
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 16,
    paddingRight: 4,
    paddingVertical: 10,
  },
  text: { flex: 1, minWidth: 0, gap: 2 },
  line: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  side: { fontWeight: '800', fontSize: 15 },
  symbol: { flexShrink: 1 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
})
