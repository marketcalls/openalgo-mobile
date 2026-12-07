// Help's "Using the app" (UX review 2026-12-07): the five questions a new user asks, answered in
// a sentence or two, ahead of the setup matrix. Plain copy, no hooks: the help route passes it to
// the setup help screen.
import { StyleSheet, View } from 'react-native'
import { Text } from '~/ui/Text'

export const USING_THE_APP: readonly { q: string; a: string }[] = [
  {
    q: 'How does this phone sign in?',
    a: "With a short code you approve on your OpenAlgo web, at its /device page. The phone never holds your API key, and the web's Connected devices page lists it and can sign it out.",
  },
  {
    q: 'What does View only mean?',
    a: 'The phone was signed in without Trading ticked: it shows prices, charts, orders and positions, but it cannot place, change or cancel an order. To trade here, sign out of this device and sign in again with Trading ticked.',
  },
  {
    q: 'LIVE or ANALYZE?',
    a: "LIVE sends orders to your broker. ANALYZE is OpenAlgo's sandbox: orders are simulated on your server and nothing reaches the broker. The badge at the top shows which one is on; switch it on the OpenAlgo web.",
  },
  {
    q: 'How do I open a chart?',
    a: 'Tap a symbol in the watchlist or in search, then Chart. Its history and live prices come from your OpenAlgo server. BUY and SELL on the chart open the order ticket, unless One-tap trading is on (Account, One-tap trading).',
  },
  {
    q: 'Where do my orders go?',
    a: "To your OpenAlgo server, which places them with your broker in LIVE, or in its sandbox in ANALYZE. Each one is reviewed on the ticket before it is sent, unless One-tap trading is on. The Orders tab lists them, with the day's trades and GTT orders.",
  },
]

export function UsingTheApp() {
  return (
    <View style={styles.list}>
      {USING_THE_APP.map(({ q, a }) => (
        <View key={q} style={styles.item}>
          <Text style={styles.q}>{q}</Text>
          <Text>{a}</Text>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  list: { gap: 16 },
  item: { gap: 4 },
  q: { fontWeight: '600' },
})
