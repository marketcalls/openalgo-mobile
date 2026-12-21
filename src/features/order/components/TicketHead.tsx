// The order ticket's head, as the v3 board "Order ticket / Live light" and "/ Live dark" draws it
// (Paper file "OpenAlgo Mobile v3", boards a6U4 and a6TZ): a 4 px rule in the side's colour, then
// the side and the symbol in mono over the name and exchange, and the
// close button. The head has no fill of its own: the sheet's surface shows through. A ticket that
// cannot trade (an index, an unknown contract) has no rule and no side. The GTT ticket shares it.
import { Platform, Pressable, StyleSheet, View } from 'react-native'
import type { Side } from '~/market/types'
import { Icon, type IconName } from '~/ui/Icon'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'

const CLOSE: IconName = { ios: 'xmark', android: 'close' }
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** The head's colours for a look: the board's text, muted text, buy and sell. */
export function ticketHeadLook(scheme: Scheme) {
  const r = tokens.roles[scheme]
  const trade = tokens.trade[scheme]
  return {
    text: r.text,
    text2: r.text2,
    text3: r.text3,
    buy: trade.buy,
    sell: trade.sell,
  }
}

export function TicketHead(p: {
  /** The side whose colour the rule and the side's word take; none for a ticket that cannot trade. */
  side?: Side
  /** What the side reads as, when not the side itself ("GTT BUY"). */
  sideLabel?: string
  symbol: string
  exchange: string
  name?: string
  onClose: () => void
  /** The ids: the ticket's by default. */
  ids?: { head: string; side: string; close: string; rule?: string }
}) {
  const { scheme } = useTheme()
  const v = ticketHeadLook(scheme)
  const ids = p.ids ?? {
    head: 'ticket-head',
    side: 'ticket-head-side',
    close: 'ticket-close',
    rule: 'ticket-head-rule',
  }
  const sideColor = p.side === 'BUY' ? v.buy : p.side === 'SELL' ? v.sell : undefined
  const sub = p.name && p.name !== p.symbol ? `${p.name} · ${p.exchange}` : p.exchange
  return (
    <View testID={ids.head}>
      {sideColor ? (
        <View
          testID={ids.rule ?? 'ticket-head-rule'}
          style={[styles.rule, { backgroundColor: sideColor }]}
        />
      ) : null}
      <View style={styles.head}>
        <View style={styles.text}>
          <View style={styles.line}>
            {p.side ? (
              <Text testID={ids.side} style={[styles.mono, styles.side, { color: sideColor }]}>
                {p.sideLabel ?? p.side}
              </Text>
            ) : null}
            <Text numberOfLines={1} style={[styles.mono, styles.symbol, { color: v.text }]}>
              {p.symbol}
            </Text>
          </View>
          <Text numberOfLines={1} style={[styles.mono, styles.caption, { color: v.text3 }]}>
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
          <Icon name={CLOSE} size={20} color={v.text2} />
        </Pressable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  rule: { height: 4 },
  head: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingLeft: 16,
    paddingRight: 4,
    paddingTop: 4,
  },
  text: { flex: 1, minWidth: 0, gap: 2, paddingTop: 6 },
  line: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  mono: { fontFamily: MONO_FONT },
  side: { flexShrink: 0, fontSize: 18, lineHeight: 28, fontWeight: '600' },
  symbol: { flexShrink: 1, fontSize: 18, lineHeight: 28, fontWeight: '600' },
  caption: { fontSize: 12, lineHeight: 16 },
  close: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
