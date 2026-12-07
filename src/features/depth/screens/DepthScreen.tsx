// Quote and market depth (design 7.5): the header's chips, the day's quote over a ladder of bids
// and asks. A level tap opens a LIMIT ticket at its price, BUY and SELL one at the LTP (the
// ticket's default); a view-only phone has them disabled, with the reason over the footer. Where
// the broker's feed sends deeper books (C8) a level switch appears, kept only while the feed bears
// it out (ruling 10). An index shows its quote alone, without the figures it never trades
// (volume, average, last quantity); an expired or unknown contract shows only that, and takes no
// feed slot (ruling 8). A book that does not come is a read error, with a retry (design 7.11).
import { type Href, useRouter } from 'expo-router'
import { ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { istClock } from '~/core/realtime/marketHours'
import { type Quote, quoteKey } from '~/core/realtime/protocol'
import { useLiveQuote } from '~/core/realtime/useLive'
import { useFeedStale, useQuote } from '~/core/realtime/useQuote'
import { useScreenActive } from '~/core/realtime/useScreenActive'
import { ModeChips } from '~/market/components/ModeChips'
import { BrokerBanner } from '~/market/components/SessionBanners'
import { StaleNote } from '~/market/components/StaleNote'
import { ViewOnlyNote } from '~/market/components/ViewOnlyNote'
import { isQuoteOnly, usesLots } from '~/market/instruments/exchanges'
import { useInstrument, useIsUnknown } from '~/market/instruments/useInstrument'
import { chartHref, ticketHref } from '~/market/links'
import { useBrokerBlocked } from '~/market/session'
import { useViewOnly } from '~/market/tradeAccess'
import type { TicketParams } from '~/market/types'
import { useOpenOrBack } from '~/market/useOpenOrBack'
import { Badge } from '~/ui/Badge'
import { Button } from '~/ui/Button'
import { Change } from '~/ui/Change'
import { fmtPrice, fmtQty } from '~/ui/format'
import { Skeleton } from '~/ui/Skeleton'
import { Text } from '~/ui/Text'
import { DepthPanel } from '../components/DepthPanel'

/** The footer's own padding above and below its buttons, before the safe-area inset. */
const FOOTER_PAD = 12

type Key = { exchange: string; symbol: string }

const pad = (n: number) => String(n).padStart(2, '0')

/** `HH:MM:SS` in IST, whatever the device time zone. */
const istTime = (ms: number) => {
  const { hh, mm, ss } = istClock(ms)
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}`
}

export function DepthScreen({ exchange, symbol }: Key) {
  const refused = useIsUnknown(exchange, symbol)
  const inst = useInstrument(exchange, symbol)
  const name = inst.meta?.name
  return (
    <View style={styles.fill} testID="depth-screen">
      <BrokerBanner />
      <View style={styles.chips}>
        <ModeChips />
      </View>
      {refused || inst.unknown ? (
        <View style={styles.body}>
          <Title exchange={exchange} symbol={symbol} />
          <Badge testID="depth-unknown" label="Expired or unknown" tone="warning" />
        </View>
      ) : inst.loading ? (
        <Skeleton />
      ) : isQuoteOnly(exchange) ? (
        <QuoteOnly exchange={exchange} symbol={symbol} name={name} />
      ) : (
        <Depth exchange={exchange} symbol={symbol} name={name} />
      )}
    </View>
  )
}

/** An index: its quote and a chart, nothing to trade (mode 2, no book). */
function QuoteOnly(p: Key & { name?: string }) {
  const q = useLiveQuote(p.exchange, p.symbol, 2)
  return (
    <ScrollView contentContainerStyle={styles.body}>
      <Header {...p} q={q} />
    </ScrollView>
  )
}

function Depth(p: Key & { name?: string }) {
  const { exchange, symbol } = p
  const router = useRouter()
  const active = useScreenActive()
  const blocked = useBrokerBlocked()
  const viewOnly = useViewOnly()
  const insets = useSafeAreaInsets()
  // The panel holds the book subscription; the header only reads its quote (ruling 31).
  const q = useQuote(quoteKey(exchange, symbol), active)
  const open = (t: TicketParams) => router.push(ticketHref(t) as Href)
  // no type: the ticket opens on LIMIT at the LTP, MARKET one tap away (controller ruling)
  const trade = (action: TicketParams['action']) => open({ exchange, symbol, action })

  return (
    <>
      <ScrollView contentContainerStyle={styles.body}>
        <Header {...p} q={q} />
        <DepthPanel exchange={exchange} symbol={symbol} onLevel={open} />
      </ScrollView>
      {/* The home indicator or gesture bar sits under the screen's bottom edge. */}
      <View
        testID="depth-footer"
        style={[styles.footer, { paddingBottom: FOOTER_PAD + insets.bottom }]}
      >
        <ViewOnlyNote />
        <View style={styles.pair}>
          <View style={styles.fill}>
            <Button
              testID="depth-buy"
              title="BUY"
              variant="buy"
              disabled={blocked || viewOnly}
              onPress={() => trade('BUY')}
            />
          </View>
          <View style={styles.fill}>
            <Button
              testID="depth-sell"
              title="SELL"
              variant="sell"
              disabled={blocked || viewOnly}
              onPress={() => trade('SELL')}
            />
          </View>
        </View>
      </View>
    </>
  )
}

function Title({ exchange, symbol, name }: Key & { name?: string }) {
  return (
    <View style={styles.title}>
      <Text variant="heading" numberOfLines={1}>
        {symbol}
      </Text>
      <Text variant="caption" tone="muted" numberOfLines={1}>
        {name ? `${name} · ${exchange}` : exchange}
      </Text>
    </View>
  )
}

/**
 * LTP and change, the day's range and prev close; on a traded contract the volume, average, last
 * trade and circuits the quote carries, and OI where contracts trade in lots.
 */
function Header(p: Key & { name?: string; q: Quote | undefined }) {
  const { exchange, symbol, q } = p
  const openOrBack = useOpenOrBack()
  const stale = useFeedStale()
  const traded = !isQuoteOnly(exchange)
  return (
    <View style={styles.header}>
      <View style={styles.titleRow}>
        <Title {...p} />
        <Button
          testID="depth-chart"
          title="Chart"
          variant="secondary"
          onPress={() => openOrBack('chart/[key]', p, chartHref(exchange, symbol))}
        />
      </View>
      <View style={{ opacity: stale ? 0.5 : 1 }}>
        <Text variant="title" testID="depth-ltp" style={styles.ltp}>
          {fmtPrice(q?.ltp)}
        </Text>
        <Change change={q?.change} pct={q?.changePct} testID="depth-change" />
        <View style={styles.stats}>
          <Stat testID="depth-open" label="Open" value={fmtPrice(q?.open)} />
          <Stat testID="depth-high" label="High" value={fmtPrice(q?.high)} />
          <Stat testID="depth-low" label="Low" value={fmtPrice(q?.low)} />
          <Stat testID="depth-prev-close" label="Prev close" value={fmtPrice(q?.close)} />
          {traded ? <Stat testID="depth-volume" label="Volume" value={fmtQty(q?.volume)} /> : null}
          {usesLots(exchange) ? <Stat testID="depth-oi" label="OI" value={fmtQty(q?.oi)} /> : null}
          {traded && q?.avgPrice !== undefined ? (
            <Stat testID="depth-avg" label="Avg price" value={fmtPrice(q.avgPrice)} />
          ) : null}
          {traded && q?.lastQty !== undefined ? (
            <Stat testID="depth-ltq" label="Last qty" value={fmtQty(q.lastQty)} />
          ) : null}
          {traded && q?.ltt !== undefined ? (
            <Stat testID="depth-ltt" label="Last trade" value={istTime(q.ltt)} />
          ) : null}
          {q?.lowerCircuit !== undefined ? (
            <Stat testID="depth-lc" label="Lower circuit" value={fmtPrice(q.lowerCircuit)} />
          ) : null}
          {q?.upperCircuit !== undefined ? (
            <Stat testID="depth-uc" label="Upper circuit" value={fmtPrice(q.upperCircuit)} />
          ) : null}
        </View>
      </View>
      {stale && q ? <StaleNote at={q.ts} /> : null}
    </View>
  )
}

function Stat({ testID, label, value }: { testID: string; label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text variant="caption" tone="muted">
        {label}
      </Text>
      <Text variant="mono" testID={testID}>
        {value}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  body: { padding: 16, gap: 16 },
  header: { gap: 8 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { flex: 1, minWidth: 0, gap: 2 },
  ltp: { fontVariant: ['tabular-nums'] },
  stats: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 8, marginTop: 8 },
  stat: { width: '33%', gap: 2 },
  chips: { paddingHorizontal: 16, paddingTop: 8 },
  footer: { gap: 8, paddingHorizontal: 16, paddingTop: FOOTER_PAD },
  pair: { flexDirection: 'row', gap: 12 },
})
