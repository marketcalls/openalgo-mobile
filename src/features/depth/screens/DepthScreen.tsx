// Quote and market depth (design 7.5): the header's chips, the day's quote over a ladder of bids
// and asks. A level tap opens a LIMIT ticket at its price, BUY and SELL one at the LTP (the
// ticket's default); a view-only phone has them disabled, with the reason over the footer. Where
// the broker's feed sends deeper books (C8) a level switch appears, kept only while the feed bears
// it out (ruling 10). An index shows its quote alone, without the figures it never trades
// (volume, average, last quantity); an expired or unknown contract shows only that, and takes no
// feed slot (ruling 8). A book that does not come is a read error, with a retry (design 7.11).
import { type Href, useRouter } from 'expo-router'
import { Platform, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native'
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
import { type Scheme, useTheme } from '~/ui/theme'
import { DepthPanel } from '../components/DepthPanel'

/** The footer's own padding above and below its buttons, before the safe-area inset. */
const FOOTER_PAD = 12

// The depth screen's colours, literal copies of the board's Live dark and Live light values
// (Paper file "OpenAlgo Mobile v3", boards "Market depth / Live dark" a6X1 and "/ Live light" a6XE:
// the body and footer on the surface, the title, quote and stats, the hairlines above the stats).
const DEPTH_DARK = {
  surface: '#0a0a0a',
  line: '#1e1e1e',
  text: '#f3f3f3',
  text3: '#828282',
  profit: '#3ddf7d',
  loss: '#ff5e5e',
} as const
const DEPTH_LIGHT = {
  surface: '#ffffff',
  line: '#e3e3e3',
  text: '#0f0f0f',
  text3: '#6e6e6e',
  profit: '#007a34',
  loss: '#cd1622',
} as const

/** The depth screen's colours for one look: the surface, the hairlines, the text and the gain and loss. */
export function depthLook(scheme: Scheme) {
  return scheme === 'dark' ? DEPTH_DARK : DEPTH_LIGHT
}

// The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in.
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/**
 * A quote figure's cell: the board's 126 dp, wider at a larger OS font so the widest figure (a
 * 14-character volume, 1,23,45,67,890, in the mono face at 14 sp: 118 dp at 1.0) and the widest
 * label (LOWER CIRCUIT, 104 dp at 1.0) keep one line. At 360 dp and font 1.3 a cell is 156 dp, two
 * to a row; the board's 126 held neither the volume (153 dp) nor the label (136). The stat style
 * holds a cell to its row (maxWidth 100%): at the largest OS font sizes (3.0 asks for 360 dp, the
 * page at 360 dp is 328) it takes the row's width and its caption and figure wrap inside it.
 */
const statWidth = (fontScale: number) => Math.max(126, Math.ceil(120 * fontScale))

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
  const { scheme } = useTheme()
  return (
    <View
      style={[styles.fill, { backgroundColor: depthLook(scheme).surface }]}
      testID="depth-screen"
    >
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
  const { scheme } = useTheme()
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
        style={[
          styles.footer,
          { backgroundColor: depthLook(scheme).surface, paddingBottom: FOOTER_PAD + insets.bottom },
        ]}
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
  const { scheme } = useTheme()
  const v = depthLook(scheme)
  return (
    <View style={styles.title}>
      <Text variant="heading" numberOfLines={1} style={[styles.symbol, { color: v.text }]}>
        {symbol}
      </Text>
      <Text variant="caption" numberOfLines={1} style={[styles.name, { color: v.text3 }]}>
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
  const { scheme } = useTheme()
  const v = depthLook(scheme)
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
      <View style={[styles.quoteBlock, { opacity: stale ? 0.5 : 1 }]}>
        <View style={styles.quote}>
          <Text variant="title" testID="depth-ltp" style={[styles.ltp, { color: v.text }]}>
            {fmtPrice(q?.ltp)}
          </Text>
          <Change change={q?.change} pct={q?.changePct} testID="depth-change" />
        </View>
        <View style={[styles.stats, { borderTopColor: v.line }]}>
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
  const { scheme } = useTheme()
  const v = depthLook(scheme)
  const { fontScale } = useWindowDimensions()
  return (
    <View style={[styles.stat, { width: statWidth(fontScale) }]}>
      <Text variant="caption" style={[styles.statLabel, { color: v.text3 }]}>
        {label}
      </Text>
      <Text variant="mono" testID={testID} style={[styles.statValue, { color: v.text }]}>
        {value}
      </Text>
    </View>
  )
}

// The board's type: the title and quote in the mono face, labels in 12px caps, figures in 14px mono.
const styles = StyleSheet.create({
  fill: { flex: 1 },
  body: { padding: 16, gap: 16 },
  header: { gap: 16 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { flex: 1, minWidth: 0, gap: 2 },
  symbol: { fontFamily: MONO_FONT, fontSize: 18, lineHeight: 28, fontWeight: '600' },
  name: { fontFamily: MONO_FONT, fontSize: 12, lineHeight: 16 },
  quoteBlock: { gap: 16 },
  quote: { gap: 2 },
  ltp: {
    fontFamily: MONO_FONT,
    fontSize: 30,
    lineHeight: 36,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  stats: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 12, paddingTop: 12, borderTopWidth: 1 },
  // as wide as statWidth (the board's 126 at the default font size), never wider than its row
  stat: { flexShrink: 0, maxWidth: '100%', gap: 2 },
  statLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: 0.72,
    textTransform: 'uppercase',
  },
  statValue: { fontFamily: MONO_FONT, fontSize: 14, lineHeight: 20, fontVariant: ['tabular-nums'] },
  chips: { paddingHorizontal: 16, paddingTop: 8 },
  footer: { gap: 8, paddingHorizontal: 16, paddingTop: FOOTER_PAD },
  pair: { flexDirection: 'row', gap: 8 },
})
