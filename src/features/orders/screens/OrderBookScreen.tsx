// The order book as its own stack screen (`/orderbook`), for a screen that stays alive under it:
// a tool's "View in order book" (ux-bar F12-04). The Orders tab is a route of the tab shell, so a
// push of it from a stack screen stacks a second shell (a second tab bar, whose Back goes to its
// Watchlist); this screen is the same book with the stack's back button, so Back returns to the
// live tool. The tab shell's badges and broker banner are not over it, so it shows its own.
import { StyleSheet, View } from 'react-native'
import { useConnection } from '~/core/services/connection'
import { BrokerBanner } from '~/market/components/SessionBanners'
import { StatusBadges } from '~/ui/StatusBadges'
import { useTheme } from '~/ui/theme'
import { OrdersScreen } from './OrdersScreen'

export function OrderBookScreen() {
  const { c } = useTheme()
  const conn = useConnection()
  return (
    <View testID="orderbook-screen" style={[styles.fill, { backgroundColor: c.background }]}>
      <View style={styles.badges}>
        <StatusBadges
          transport={conn.transport}
          feed={conn.feed}
          brokerSession={conn.brokerSession}
          analyzer={conn.analyzer}
        />
      </View>
      <BrokerBanner />
      <OrdersScreen />
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  badges: { paddingHorizontal: 16, paddingVertical: 8 },
})
