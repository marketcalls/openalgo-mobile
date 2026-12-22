// The order book as its own stack screen (`/orderbook`), for a screen that stays alive under it:
// a tool's "View in order book" (ux-bar F12-04). The Orders tab is a route of the tab shell, so a
// push of it from a stack screen stacks a second shell (a second tab bar, whose Back goes to its
// Watchlist); this screen is the same book with the stack's back button, so Back returns to the
// live tool. The tab shell's badges and broker banner are not over it, so it shows its own.
// The v3 look is the board "Orders" (Paper file "OpenAlgo Mobile v3", Live dark and Live light): its header
// on the canvas over a hairline, with a pushed screen's 18 title and the badges, the book on the
// surface. One departure: the board's header holds the badges beside the title; here the stack's
// header holds the back button and the title, and the badges keep a strip of the same canvas under
// it, ruled off below, where several of them (not encrypted, polling, broker, the mode) still fit.
import { Stack } from 'expo-router'
import { StyleSheet, View } from 'react-native'
import { useConnection } from '~/core/services/connection'
import { BrokerBanner } from '~/market/components/SessionBanners'
import { StatusBadges } from '~/ui/StatusBadges'
import { type Scheme, useTheme } from '~/ui/theme'
import { OrdersScreen } from './OrdersScreen'

/** The order book screen's colours for one look: literal copies of the board's values. */
export type OrderBookLook = {
  /** The header's ground: the stack's header and the badge strip under it. */
  canvas: string
  /** The book's ground under the header. */
  surface: string
  /** The hairline under the header. */
  line: string
  /** The header's title and back button. */
  text: string
}

// Read from the Paper file "OpenAlgo Mobile v3": boards "Orders / Live dark" (a6ON; header a6OP,
// body a6OO.f) and "Orders / Live light" (a6OW; header a6P3, body a6OX.f).
const BOOK_DARK: OrderBookLook = {
  canvas: '#040404',
  surface: '#0a0a0a',
  line: '#1e1e1e',
  text: '#f3f3f3',
}

const BOOK_LIGHT: OrderBookLook = {
  canvas: '#f5f5f5',
  surface: '#ffffff',
  line: '#e3e3e3',
  text: '#0f0f0f',
}

/** The order book screen's colours for one look (Live light or Live dark). */
export function orderBookLook(scheme: Scheme): OrderBookLook {
  return scheme === 'dark' ? BOOK_DARK : BOOK_LIGHT
}

/** The board's pushed-screen title (MobileHeader, size "screen"): 18, semibold. */
const TITLE = { fontSize: 18, fontWeight: '600' } as const

export function OrderBookScreen() {
  const { scheme } = useTheme()
  const look = orderBookLook(scheme)
  const conn = useConnection()
  return (
    <View testID="orderbook-screen" style={[styles.fill, { backgroundColor: look.surface }]}>
      {/* The app layout declares the header (title, back button, no shadow); its ground and ink
          are the board's, set here with the look. */}
      <Stack.Screen
        options={{
          headerStyle: { backgroundColor: look.canvas },
          headerTintColor: look.text,
          headerTitleStyle: { ...TITLE, color: look.text },
        }}
      />
      <View
        testID="orderbook-badges"
        style={[styles.badges, { backgroundColor: look.canvas, borderBottomColor: look.line }]}
      >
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

// The board's header: a 16 inset, the badges 6 apart (StatusBadges' own gap), a hairline below.
const styles = StyleSheet.create({
  fill: { flex: 1 },
  badges: { paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: 1 },
})
