// The native Option Chain (design 7.8, 17.4): one underlying's ladder at one expiry, its legs live
// at Depth and repriced on every tick, and BUY or SELL on any leg into the order ticket. The
// header stays; only the ladder scrolls, opening centred on the strike nearest the live spot and
// moving only when the underlying, the expiry or the count changes (ux OC-1, OC-4). It is never
// blank: a skeleton while a chain is out, the server's sentence and Try again when the first read
// fails, the rows kept and a line when a refresh fails (OC-7).
// The v3 look is the component "OptionChainBody" (CaEU) in its "MobileScreen" (CaE2) on the boards
// "Option chain / Live dark" (a6Y3) and "Option chain / Live light" (a6Y8) (Paper file "OpenAlgo
// Mobile v3", page "PaN Option chain"). The header (ChainHeader), the ladder (StrikeRow), its
// skeleton and the sheets wear their own parts of it; this screen wears the rest: the screen and
// the gesture inset on the surface ground, and the footer line on the canvas under a 1 dp rule in
// the line colour, 12 at the sides and 8 above and below, its words 12 (16 line) in text 2 on one
// line. What no board draws follows the closest component the file has:
// - The refresh line ("Couldn't refresh at …. Retrying.") is the status line of the "ToolFrame"
//   component (CaEW) when it failed: 12 (16 line) in the mono face, in the warning colour, at least
//   24 high, on the canvas. The ToolFrame keeps it inside its header, over the header's rule; here
//   it sits under the chain's header, so it carries that rule (1 dp, the line colour) under itself.
//   It keeps the chain's 12 dp gutter (the footer's and the header's) rather than the ToolFrame's 16.
// - Back to ATM is the "Button" component (CaS) at primary and size 36: the ink fill, its word in
//   the on-ink colour, 14 (20 line, 500), 6 round, 15 at the sides inside a 1 dp edge that does not
//   show. It keeps its 56 dp width and its 4 dp slop, so its target stays 44 high.
// - A link that names no chain is the "MobileScreen" with no header: the status bar's strip on the
//   canvas, the body on the surface.
// - The empty and error states are the app's own (EmptyState, ErrorState, Button); two buttons
//   stacked are 8 apart, as the "MobileFooter" component (CaEA) stacks its buttons.
// Departures, each to keep what the screen already promised:
// - The footer line keeps the platform sans (tabular figures), where the board sets it in the mono
//   face: a mono line ("PCR 1.03 · CE OI 35.5L · PE OI 36.5L · Updated 14:35:02") is some 397 dp
//   wide at 12, so on a 360 dp phone (336 dp inside the gutters) its time would be cut off.
// - The refresh line may wrap, where the ToolFrame's status line stays on one: at the OS font's 1.3
//   the line is wider than a 360 dp phone, and the time it failed is the point of it.
// - Paper sets Geist Mono, which the app does not bundle: the platform mono stands in.
import { FlashList, type FlashListRef, type ViewToken } from '@shopify/flash-list'
import { type Href, useRouter } from 'expo-router'
import {
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  BackHandler,
  type LayoutChangeEvent,
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native'
import { SafeAreaInsetsContext } from 'react-native-safe-area-context'
import { useFeedStale } from '~/core/realtime/useQuote'
import { useScreenActive } from '~/core/realtime/useScreenActive'
import { useConnection } from '~/core/services/connection'
import { useServices } from '~/core/services/services'
import { BrokerBanner } from '~/market/components/SessionBanners'
import { chartHref, depthHref, ticketHref } from '~/market/links'
import { DEFAULT_STRIKE_COUNT } from '~/market/options/live'
import type { ChainLeg } from '~/market/options/schemas'
import type { Side as OrderSide } from '~/market/types'
import { Button } from '~/ui/Button'
import { EmptyState } from '~/ui/EmptyState'
import { ErrorState } from '~/ui/ErrorState'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import { useReduceMotion } from '~/ui/useReduceMotion'
import { ChainHeader } from '../components/ChainHeader'
import { ChainSkeleton } from '../components/ChainSkeleton'
import { CountPicker, ExpiryPicker } from '../components/ExpiryPicker'
import { LegSheet } from '../components/LegSheet'
import {
  rowHeight,
  type Side,
  SpotMarker,
  StrikeRow,
  type StrikeRowProps,
} from '../components/StrikeRow'
import { UnderlyingPicker } from '../components/UnderlyingPicker'
import { useChainFeed } from '../hooks/useChainFeed'
import { useOptionChain } from '../hooks/useOptionChain'
import {
  CHAIN_LINK_INCOMPLETE,
  type ChainTarget,
  type ChainView,
  chainSession,
  DEFAULT_TARGET,
  footerLine,
  type Greek,
  type GreekPair,
  type LadderItem,
  ladderItems,
  legTicket,
  maxOi,
  noExpiries,
  noStrikes,
  pickGreek,
  refreshFailed,
} from '../model'

const NO_INSETS = { top: 0, right: 0, bottom: 0, left: 0 }
/** The board's gutter: the footer line and the refresh line keep it at both edges. */
const GUTTER = 12
/** The footer line's padding above and below its words (the board's 8). */
const FOOTER_PAD = 8
/** The footer line's and the refresh line's words: 12 on a 16 line. */
const LINE_SIZE = 12
const LINE_HEIGHT = 16
/** The footer's height at font scale 1: its 16 dp line, its padding and the rule over it. */
const FOOTER_LINE = LINE_HEIGHT + 2 * FOOTER_PAD + 1
/** The refresh line: at least the ToolFrame status line's 24, its words 4 from top and bottom. */
const REFRESH_MIN = 24
const REFRESH_PAD = (REFRESH_MIN - LINE_HEIGHT) / 2

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** The chain screen's own colours for one look: literal copies of the board's values. */
export type OptionChainScreenLook = {
  /** The footer line's ground, the refresh line's, and the status bar's strip on a bad link. */
  canvas: string
  /** The screen's ground: under the ladder, the empty and error states and the gesture inset. */
  surface: string
  /** The rule over the footer line and under the refresh line. */
  line: string
  /** The footer line's words. */
  text2: string
  /** The refresh line's words (the ToolFrame's failed status). */
  warning: string
  /** Back to ATM's fill (the Button's primary). */
  ink: string
  /** Back to ATM's word. */
  onInk: string
}

// Read from the Paper file "OpenAlgo Mobile v3": board "Option chain / Live light" (a6Y8; screen
// a6Y9, body a6YB, footer line a6YB.T) and "Option chain / Live dark" (a6Y3; screen a6Y4, body a6Y6,
// footer line a6Y6.T), with the ToolFrame's failed status line (CaEW) and the Button's primary (CaS).
const OPTION_CHAIN_SCREEN_LIGHT: OptionChainScreenLook = {
  canvas: '#f5f5f5',
  surface: '#ffffff',
  line: '#e3e3e3',
  text2: '#525252',
  warning: '#976200',
  ink: '#0f0f0f',
  onInk: '#fcfcfc',
}

const OPTION_CHAIN_SCREEN_DARK: OptionChainScreenLook = {
  canvas: '#040404',
  surface: '#0a0a0a',
  line: '#1e1e1e',
  text2: '#ababab',
  warning: '#f9c635',
  ink: '#f3f3f3',
  onInk: '#0a0a0a',
}

/** The chain screen's own colours for one look (Live light or Live dark). */
export function optionChainScreenLook(scheme: Scheme): OptionChainScreenLook {
  return scheme === 'dark' ? OPTION_CHAIN_SCREEN_DARK : OPTION_CHAIN_SCREEN_LIGHT
}

type Sheet =
  | { kind: 'underlying' }
  | { kind: 'expiry' }
  | { kind: 'count' }
  | { kind: 'leg'; strike: number; side: Side }

const keyOf = (i: LadderItem) => (i.kind === 'spot' ? 'spot' : `r${i.row.strike}`)
const typeOf = (i: LadderItem) => i.kind

/** `initial` null opens NIFTY on NFO. */
export function OptionChainScreen({ initial }: { initial: ChainTarget | null }) {
  const router = useRouter()
  const s = useServices()
  const { scheme } = useTheme()
  const look = optionChainScreenLook(scheme)
  const insets = useContext(SafeAreaInsetsContext) ?? NO_INSETS
  const { height: windowHeight, fontScale } = useWindowDimensions()
  const active = useScreenActive()
  const polling = useConnection((st) => st.feed === 'polling')
  const live = !polling
  const feeding = active && live
  const stale = useFeedStale()
  const reduceMotion = useReduceMotion()

  const [target, setTarget] = useState<ChainTarget>(initial ?? DEFAULT_TARGET)
  const [picked, setPicked] = useState<string | null>(null)
  const [count, setCount] = useState<number>(DEFAULT_STRIKE_COUNT)
  const [view, setViewState] = useState<ChainView>(chainSession.view)
  const [greeks, setGreeks] = useState<GreekPair>(chainSession.greeks)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [lots, setLots] = useState(1)

  const read = useOptionChain({ target, picked, count, active, live })
  const { chain, expiry } = read
  const feed = useChainFeed({ chain, target, active, live })

  const setView = (v: ChainView) => {
    chainSession.view = v
    setViewState(v)
  }
  const onGreek = (g: Greek) => {
    const next = pickGreek(greeks, g)
    chainSession.greeks = next
    setGreeks(next)
  }

  // Android's back closes a sheet before it leaves the screen (ux G12).
  const open = sheet !== null
  useEffect(() => {
    if (!open) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setSheet(null)
      return true
    })
    return () => sub.remove()
  }, [open])

  // --- The ladder ---------------------------------------------------------------------------
  const height = rowHeight(fontScale)
  const spot = feed.pricing?.spot ?? chain?.underlying_ltp ?? 0
  const ladder = useMemo(() => ladderItems(chain?.chain ?? [], spot), [chain, spot])
  const oiMax = useMemo(() => maxOi(chain?.chain ?? []), [chain])
  // The body is laid out while its skeleton shows, so the first list knows where its middle is.
  const [bodyHeight, setBodyHeight] = useState<number | null>(null)
  const onBodyLayout = (e: LayoutChangeEvent) => setBodyHeight(e.nativeEvent.layout.height)
  const listRef = useRef<FlashListRef<LadderItem>>(null)
  const [atmInView, setAtmInView] = useState(true)
  const onViewable = useRef((info: { viewableItems: ViewToken<LadderItem>[] }) => {
    setAtmInView(info.viewableItems.some((v) => v.item?.kind === 'row' && v.item.atm))
  }).current

  const onLeg = useCallback((strike: number, side: Side) => {
    setLots(1)
    setSheet({ kind: 'leg', strike, side })
  }, [])
  const rowProps: Omit<StrikeRowProps, 'item'> = {
    underlying: target.underlying,
    optionsExchange: target.optionsExchange,
    view,
    greeks,
    pricing: feed.pricing,
    feeding,
    stale,
    maxOi: oiMax,
    height,
    reduceMotion,
    onLeg,
  }
  const renderItem = ({ item }: { item: LadderItem }) =>
    item.kind === 'spot' ? <SpotMarker spot={item.spot} /> : <StrikeRow item={item} {...rowProps} />

  // Centred on ATM at the first layout of each underlying, expiry and count (a new list).
  const listKey = `${target.optionsExchange}:${target.underlying}|${expiry}|${count}`
  // less the footer's line
  const viewHeight = (bodyHeight ?? windowHeight * 0.6) - FOOTER_LINE * Math.min(fontScale, 1.3)
  const jumpToAtm = () =>
    void listRef.current?.scrollToIndex({
      index: ladder.atmIndex,
      animated: !reduceMotion,
      viewPosition: 0.5,
    })

  // --- What the body shows -------------------------------------------------------------------
  let body: ReactNode
  if (read.expiriesError) {
    body = (
      <View testID="oc-error">
        <ErrorState error={read.expiriesError} onRetry={read.retry} />
      </View>
    )
  } else if (read.expiries !== undefined && read.expiries.length === 0) {
    // the server answers no expiries while it reloads its symbols (the day's first broker
    // login): reading the list again is the way back, not only another underlying
    body = (
      <EmptyState
        title={noExpiries(target.underlying)}
        action={
          <View style={styles.emptyActions}>
            <Button testID="oc-empty-retry" title="Try again" onPress={read.retry} />
            <Button
              testID="oc-empty-underlying"
              title="Pick another underlying"
              variant="secondary"
              onPress={() => setSheet({ kind: 'underlying' })}
            />
          </View>
        }
      />
    )
  } else if (read.chainError) {
    body = (
      <View testID="oc-error">
        <ErrorState error={read.chainError} onRetry={read.retry} />
      </View>
    )
  } else if (!chain || read.chainPending) {
    body = <ChainSkeleton height={height} />
  } else if (chain.chain.length === 0) {
    body = (
      <EmptyState
        title={noStrikes(target.underlying, expiry ?? chain.expiry_date)}
        action={
          <Button
            testID="oc-empty-expiry"
            title="Pick another expiry"
            variant="secondary"
            onPress={() => setSheet({ kind: 'expiry' })}
          />
        }
      />
    )
  } else {
    body = (
      <>
        {read.refreshFailedAt !== null ? (
          <View
            style={[styles.refresh, { backgroundColor: look.canvas, borderBottomColor: look.line }]}
          >
            <Text testID="oc-refresh-error" style={[styles.refreshText, { color: look.warning }]}>
              {refreshFailed(read.refreshFailedAt)}
            </Text>
          </View>
        ) : null}
        <View style={styles.fill}>
          <FlashList
            key={listKey}
            ref={listRef}
            testID="oc-ladder"
            data={ladder.items}
            keyExtractor={keyOf}
            getItemType={typeOf}
            renderItem={renderItem}
            extraData={rowProps}
            initialScrollIndex={ladder.atmIndex >= 0 ? ladder.atmIndex : undefined}
            initialScrollIndexParams={{ viewOffset: -(viewHeight - height) / 2 }}
            onViewableItemsChanged={onViewable}
          />
          {atmInView || ladder.atmIndex < 0 ? null : (
            <Pressable
              testID="oc-jump-atm"
              accessibilityRole="button"
              accessibilityLabel="Back to ATM"
              hitSlop={4}
              onPress={jumpToAtm}
              style={[styles.jump, { backgroundColor: look.ink }]}
            >
              <Text style={[styles.jumpText, { color: look.onInk }]}>ATM</Text>
            </Pressable>
          )}
        </View>
        <View style={[styles.footer, { backgroundColor: look.canvas, borderTopColor: look.line }]}>
          <Text
            testID="oc-footer"
            numberOfLines={1}
            style={[styles.footerText, { color: look.text2 }]}
          >
            {footerLine(chain.chain, read.updatedAt)}
          </Text>
        </View>
      </>
    )
  }

  // --- Sheets -------------------------------------------------------------------------------
  const close = () => setSheet(null)
  const legKey = sheet?.kind === 'leg' ? `${expiry}|${sheet.strike}|${sheet.side}` : null
  const latestLeg: ChainLeg | null =
    sheet?.kind === 'leg'
      ? (chain?.chain.find((r) => r.strike === sheet.strike)?.[sheet.side] ?? null)
      : null
  // A refresh whose ±N window drops the open leg's strike (the ATM moved; an edge strike) keeps
  // the sheet, its lots and Android's back on it, at the leg as last seen; the sheet holds the
  // leg's own ticks meanwhile (LegSheet).
  const [lastLeg, setLastLeg] = useState<{ key: string; leg: ChainLeg } | null>(null)
  useEffect(() => {
    if (legKey !== null && latestLeg !== null) setLastLeg({ key: legKey, leg: latestLeg })
  }, [legKey, latestLeg])
  const selectedLeg: ChainLeg | null =
    latestLeg ?? (lastLeg !== null && lastLeg.key === legKey ? lastLeg.leg : null)
  const trade = (leg: ChainLeg, side: OrderSide) =>
    router.push(ticketHref(legTicket(leg, side, lots, target.optionsExchange)) as Href)

  return (
    <View testID="oc-screen" style={[styles.fill, { backgroundColor: look.surface }]}>
      <ChainHeader
        topInset={insets.top}
        target={target}
        chain={chain}
        underlyingKey={feed.underlyingKey}
        feeding={feeding}
        expiries={read.expiries}
        expiry={expiry}
        nowMs={s.clock.now()}
        count={count}
        view={view}
        greeks={greeks}
        pollMs={read.pollMs}
        onBack={() => router.back()}
        onUnderlying={() => setSheet({ kind: 'underlying' })}
        onExpiry={setPicked}
        onMoreExpiries={() => setSheet({ kind: 'expiry' })}
        onCount={() => setSheet({ kind: 'count' })}
        onView={setView}
        onGreek={onGreek}
      />
      <BrokerBanner />
      <View style={[styles.fill, { paddingBottom: insets.bottom }]} onLayout={onBodyLayout}>
        {body}
      </View>

      {sheet?.kind === 'underlying' ? (
        <UnderlyingPicker
          target={target}
          onClose={close}
          onPick={(t) => {
            setTarget(t)
            setPicked(null)
            close()
          }}
        />
      ) : null}
      {sheet?.kind === 'expiry' && read.expiries ? (
        <ExpiryPicker
          expiries={read.expiries}
          selected={expiry}
          nowMs={s.clock.now()}
          onClose={close}
          onPick={(e) => {
            setPicked(e)
            close()
          }}
        />
      ) : null}
      {sheet?.kind === 'count' ? (
        <CountPicker
          count={count}
          onClose={close}
          onPick={(n) => {
            setCount(n)
            close()
          }}
        />
      ) : null}
      {sheet?.kind === 'leg' && selectedLeg && expiry ? (
        <LegSheet
          leg={selectedLeg}
          strike={sheet.strike}
          side={sheet.side}
          underlying={target.underlying}
          optionsExchange={target.optionsExchange}
          expiry={expiry}
          pricing={feed.pricing}
          feeding={feeding}
          lots={lots}
          onLots={setLots}
          onTrade={trade}
          onChart={(leg) => router.push(chartHref(target.optionsExchange, leg.symbol) as Href)}
          onDepth={(leg) => router.push(depthHref(target.optionsExchange, leg.symbol) as Href)}
          onClose={close}
        />
      ) : null}
    </View>
  )
}

/** A link that names no chain: it says so, with a way back (the route has no header). */
export function ChainLinkIncomplete() {
  const router = useRouter()
  const { scheme } = useTheme()
  const look = optionChainScreenLook(scheme)
  const insets = useContext(SafeAreaInsetsContext) ?? NO_INSETS
  return (
    <View testID="oc-screen-incomplete" style={[styles.fill, { backgroundColor: look.surface }]}>
      {/* the status bar's strip, on the canvas as on every board (MobileScreen) */}
      <View style={{ height: insets.top, backgroundColor: look.canvas }} />
      <View style={styles.incomplete}>
        <EmptyState title={CHAIN_LINK_INCOMPLETE} />
        <View style={styles.back}>
          <Button testID="oc-back" title="Back" variant="secondary" onPress={() => router.back()} />
        </View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  incomplete: { flex: 1, paddingTop: 8 },
  back: { paddingHorizontal: 16 },
  // the ToolFrame's failed status line, under the header
  refresh: {
    minHeight: REFRESH_MIN,
    justifyContent: 'center',
    paddingHorizontal: GUTTER,
    paddingVertical: REFRESH_PAD,
    borderBottomWidth: 1,
  },
  refreshText: { fontFamily: MONO_FONT, fontSize: LINE_SIZE, lineHeight: LINE_HEIGHT },
  // the board's footer line
  footer: { paddingHorizontal: GUTTER, paddingVertical: FOOTER_PAD, borderTopWidth: 1 },
  footerText: { fontSize: LINE_SIZE, lineHeight: LINE_HEIGHT, fontVariant: ['tabular-nums'] },
  // the Button at primary and size 36: 16 at the sides less its 1 dp edge, 6 round
  jump: {
    position: 'absolute',
    right: GUTTER,
    bottom: GUTTER,
    minHeight: 36,
    minWidth: 56,
    paddingHorizontal: 15,
    borderWidth: 1,
    borderColor: 'transparent',
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  jumpText: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  // two buttons stacked, as the MobileFooter stacks them
  emptyActions: { alignSelf: 'stretch', gap: 8 },
})
