// The instrument sheet (design 17.2), Kite's: it opens at half height, and its header drags, or
// its handle taps, it to full height. The header holds the tabs header's chips, the symbol, the
// price and the watchlist toggle; the body what the account holds in it, one row of actions (the
// chart, option chain where the instrument lists options, GTT where the server serves it, and the
// market depth page, which opens over the sheet so its Back returns here), the depth, and at full
// height the day's quote. BUY and SELL are pinned in the footer, above the gesture bar, at any
// height; a view-only phone has them (and Create GTT) disabled, with the reason over them. An
// index shows its day's quote at any height instead of the depth. The depth panel holds the
// sheet's one subscription (an index, with no book, holds its mode-2 quote instead); the rest only
// read its quote. An expired or unknown contract shows only that, and takes no feed slot. At half
// height the sheet grows to keep the depth's first three levels in view under what the account
// holds and the actions; when even three quarters of the screen cannot, the depth waits for full
// height rather than show its column heads alone (UX re-score 2026-12-07). Hidden, the panel stays
// mounted, so its subscription stays.
import { type Href, useRouter } from 'expo-router'
import { useState } from 'react'
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native'
import { useLiveQuote } from '~/core/realtime/useLive'
import { DepthPanel, ladderPeek } from '~/features/depth'
import { BrokerBanner } from '~/market/components/SessionBanners'
import { ViewOnlyNote } from '~/market/components/ViewOnlyNote'
import { useGttSupport } from '~/market/gtt/queries'
import { isQuoteOnly } from '~/market/instruments/exchanges'
import type { InstrumentMeta } from '~/market/instruments/meta'
import { useInstrument, useIsUnknown } from '~/market/instruments/useInstrument'
import { chartHref, depthHref, gttHref, optionChainHref, ticketHref } from '~/market/links'
import { useOptionChainTarget } from '~/market/optionChain'
import { useBrokerBlocked } from '~/market/session'
import { useViewOnly } from '~/market/tradeAccess'
import type { Side } from '~/market/types'
import { Badge } from '~/ui/Badge'
import { BottomSheet } from '~/ui/BottomSheet'
import { Button } from '~/ui/Button'
import { Icon, type IconName } from '~/ui/Icon'
import { Skeleton } from '~/ui/Skeleton'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import { HeldLine } from '../components/HeldLine'
import { QuoteDetails } from '../components/QuoteDetails'
import { SheetHeader } from '../components/SheetHeader'
import { openOverSheet } from './overSheet'

const SNAP_POINTS = [0.5, 1] as const
const CHART: IconName = { ios: 'chart.xyaxis.line', android: 'show_chart' }
const CHAIN: IconName = { ios: 'list.bullet.rectangle', android: 'view_list' }
const GTT: IconName = { ios: 'clock', android: 'schedule' }
const DEPTH: IconName = { ios: 'chart.bar.xaxis', android: 'stacked_bar_chart' }

/**
 * The instrument sheet's colours for one look (Paper "Instrument sheet / Live light" a6XO and
 * "Instrument sheet / Live dark" a6W7, file "OpenAlgo Mobile v3"): the sheet on the overlay, the
 * action tiles and the footer's rule on the line, the icons in text and the labels in text 2. Buy is
 * blue and sell orange; profit and loss stay green and red. Literal values, pinned by a test.
 */
const LOOK = {
  light: {
    overlay: '#ffffff',
    line: '#e3e3e3',
    lineStrong: '#cacaca',
    text: '#0f0f0f',
    text2: '#525252',
    text3: '#6e6e6e',
    profit: '#007a34',
    loss: '#cd1622',
    buy: '#1957d2',
    sell: '#c14900',
  },
  dark: {
    overlay: '#171717',
    line: '#1e1e1e',
    lineStrong: '#3d3d3d',
    text: '#f3f3f3',
    text2: '#ababab',
    text3: '#828282',
    profit: '#3ddf7d',
    loss: '#ff5e5e',
    buy: '#5ea1ff',
    sell: '#fe973b',
  },
} as const

export function instrumentLook(scheme: Scheme) {
  return LOOK[scheme]
}

/** The action labels grow with the OS font only this far, so four share one row (ux-bar G9). */
const MAX_SCALE = 1.3
/** The body's gap between its blocks (styles.body). */
const GAP = 16
/** The depth levels the half height keeps in view. */
const PEEK_LEVELS = 3

type Key = { exchange: string; symbol: string }

export function InstrumentSheet({ exchange, symbol }: Key) {
  const router = useRouter()
  const refused = useIsUnknown(exchange, symbol)
  const inst = useInstrument(exchange, symbol)
  const unknown = refused || inst.unknown
  const [expanded, setExpanded] = useState(false)
  // The sheet is replaced, not stacked under: a push after a modal would sit beneath it on iOS.
  const go = (href: string) => router.replace(href as Href)
  const trades = !unknown && !inst.loading && !isQuoteOnly(exchange)
  // what the half height must show: the body down to the depth's third level (null until laid out)
  const { fontScale } = useWindowDimensions()
  const [space, setSpace] = useState<number | null>(null)
  const [actionsEnd, setActionsEnd] = useState<number | null>(null)
  const [ladderTop, setLadderTop] = useState(0)
  const need =
    trades && actionsEnd !== null
      ? actionsEnd + GAP + ladderTop + ladderPeek(PEEK_LEVELS, fontScale)
      : undefined
  const hideDepth = !expanded && need !== undefined && space !== null && space + 1 < need
  return (
    <BottomSheet
      testID="instrument-sheet"
      snapPoints={SNAP_POINTS}
      minFirstBody={need}
      onBodySpace={setSpace}
      onClose={router.back}
      onSnap={(index) => setExpanded(index === 1)}
      header={<SheetHeader exchange={exchange} symbol={symbol} priced={!unknown} />}
      footer={trades ? <Trade exchange={exchange} symbol={symbol} go={go} /> : undefined}
    >
      <View style={styles.body}>
        <BrokerBanner />
        {unknown ? (
          <Badge testID="inst-unknown" label="Expired or unknown" tone="warning" />
        ) : inst.loading ? (
          <Skeleton />
        ) : (
          <Body
            exchange={exchange}
            symbol={symbol}
            meta={inst.meta ?? { exchange, symbol, name: '' }}
            expanded={expanded}
            hideDepth={hideDepth}
            onActionsEnd={setActionsEnd}
            onLadderTop={setLadderTop}
            go={go}
          />
        )}
      </View>
    </BottomSheet>
  )
}

function Body(
  p: Key & {
    meta: Pick<InstrumentMeta, 'exchange' | 'symbol' | 'name'>
    expanded: boolean
    /** The half height cannot show three levels: the depth waits for full height. */
    hideDepth: boolean
    /** Where the actions row ends in the body (dp). */
    onActionsEnd: (y: number) => void
    onLadderTop: (y: number) => void
    go: (href: string) => void
  },
) {
  const { exchange, symbol, go } = p
  const router = useRouter()
  const gtt = useGttSupport(exchange)
  const viewOnly = useViewOnly()
  const blocked = useBrokerBlocked()
  const quoteOnly = isQuoteOnly(exchange)
  const chain = useOptionChainTarget(p.meta)
  return (
    <>
      {quoteOnly ? <IndexQuote exchange={exchange} symbol={symbol} /> : null}
      {quoteOnly ? null : <HeldLine exchange={exchange} symbol={symbol} />}
      <View
        testID="inst-actions"
        style={styles.actions}
        onLayout={(e) => p.onActionsEnd(e.nativeEvent.layout.y + e.nativeEvent.layout.height)}
      >
        <Action
          testID="inst-chart"
          icon={CHART}
          title="Chart"
          onPress={() => go(chartHref(exchange, symbol))}
        />
        {chain ? (
          <Action
            testID="inst-optionchain"
            icon={CHAIN}
            title="Option chain"
            onPress={() => go(optionChainHref(chain.exchange, chain.symbol))}
          />
        ) : null}
        {gtt.state === 'yes' ? (
          <Action
            testID="inst-gtt"
            icon={GTT}
            title="Create GTT"
            disabled={viewOnly || blocked}
            onPress={() => go(gttHref({ exchange, symbol }))}
          />
        ) : null}
        {quoteOnly ? null : (
          <Action
            testID="inst-depth"
            icon={DEPTH}
            title="Depth"
            onPress={() => openOverSheet(router, depthHref(exchange, symbol))}
          />
        )}
      </View>
      {quoteOnly ? null : (
        <View testID="inst-depth-block" style={p.hideDepth ? styles.hidden : undefined}>
          <DepthPanel
            exchange={exchange}
            symbol={symbol}
            onLevel={(t) => go(ticketHref(t))}
            onLadderTop={p.onLadderTop}
          />
        </View>
      )}
      {quoteOnly || p.expanded ? <QuoteDetails exchange={exchange} symbol={symbol} /> : null}
    </>
  )
}

/** An index has no book for a depth panel to hold: its mode-2 quote is the sheet's feed. */
function IndexQuote({ exchange, symbol }: Key) {
  useLiveQuote(exchange, symbol, 2)
  return null
}

/**
 * BUY (green) and SELL (red), side by side in the footer; disabled while the broker is blocked
 * (its banner says why) or the phone is view only (the reason shows over them).
 */
function Trade({ exchange, symbol, go }: Key & { go: (href: string) => void }) {
  const { scheme } = useTheme()
  const blocked = useBrokerBlocked()
  const viewOnly = useViewOnly()
  const trade = (action: Side) => go(ticketHref({ exchange, symbol, action }))
  return (
    <View style={[styles.footer, { borderTopColor: instrumentLook(scheme).line }]}>
      <ViewOnlyNote />
      <View style={styles.pair}>
        <View style={styles.fill}>
          <Button
            testID="inst-buy"
            title="BUY"
            variant="buy"
            disabled={blocked || viewOnly}
            onPress={() => trade('BUY')}
          />
        </View>
        <View style={styles.fill}>
          <Button
            testID="inst-sell"
            title="SELL"
            variant="sell"
            disabled={blocked || viewOnly}
            onPress={() => trade('SELL')}
          />
        </View>
      </View>
    </View>
  )
}

/** One of the row's actions: its icon over its label, an equal share of the row. */
function Action(p: {
  testID: string
  icon: IconName
  title: string
  disabled?: boolean
  onPress: () => void
}) {
  const { scheme } = useTheme()
  const v = instrumentLook(scheme)
  return (
    <Pressable
      testID={p.testID}
      accessibilityRole="button"
      accessibilityLabel={p.title}
      accessibilityState={{ disabled: p.disabled === true }}
      disabled={p.disabled}
      onPress={p.onPress}
      style={[styles.action, { borderColor: v.line }, p.disabled && styles.off]}
    >
      <Icon name={p.icon} size={20} color={v.text} />
      <Text
        variant="caption"
        numberOfLines={2}
        maxFontSizeMultiplier={MAX_SCALE}
        style={[styles.actionLabel, { color: v.text2 }]}
      >
        {p.title}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 16, paddingBottom: 16, gap: GAP },
  hidden: { display: 'none' },
  footer: {
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  pair: { flexDirection: 'row', gap: 8 },
  fill: { flex: 1 },
  // one row whatever the count: each action takes an equal share; a tile is the board's 68 dp
  actions: { flexDirection: 'row', gap: 8 },
  action: {
    flex: 1,
    minHeight: 68,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 4,
    paddingVertical: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 6,
  },
  actionLabel: { fontWeight: '500', textAlign: 'center' },
  off: { opacity: 0.5 },
})
