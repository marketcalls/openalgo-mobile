// One leg's sheet (design 17.4, ux OC-6): the tabs header's chips (LIVE or ANALYZE, View only),
// which the sheet's scrim would otherwise hide, the contract and its live LTP, a lots stepper, BUY
// (blue, left) and SELL (orange, right), each captioned with the price its ticket opens at, the
// chart and the depth, then the leg's facts and its five Greeks. It follows the leg's own ticks.
// BUY and SELL open the order ticket (its review is where an order is checked and sent); a
// view-only phone has them disabled, with the reason over them, as the ticket and the instrument
// sheet do.
// The v3 look is the leg sheet of the component "OptionChainBody" (CaEU) on the board "Option
// chain / Live dark / Leg sheet" (Paper file "OpenAlgo Mobile v3", page "PaN Option chain"); no
// board draws it in Live light, so that look is the same component's light tones. Its rows are
// 16 dp apart and 16 dp in. The header: the chips, then the contract at the left, mono 18 (600) on
// a 28 dp line in the text colour over its expiry, exchange and lot, mono 12 on a 16 dp line in
// text 3, 2 dp apart; the LTP at the right, mono 16 (600) on a 22 dp line in the text colour over
// its change, mono 12 on a 16 dp line, green up and red down, the two blocks 8 dp apart on a shared
// foot. The stepper is one 44 dp box inside a 1 dp line, radius 6: a 44 dp step at each end in
// the text colour and the lots between, mono 14 (500) on a 20 dp line in the text colour,
// centred, 8 dp apart. BUY and SELL share a row 8 dp apart, each the Button's fill (the on-fill
// word 14 (500) on a 20 dp line on the buy blue or the sell orange, radius 6, 15 dp in) over its
// caption, mono 12 on a 16 dp line in text 2, centred, 4 dp under it. Chart and Depth are ghost
// buttons: a 16 dp icon and the word 14 (500) on a 20 dp line, both in text 2, 6 dp apart, 15 dp
// in, radius 6, 8 dp apart. The facts wrap three to a row, 12 dp between rows: each a label, 12 on
// a 16 dp line in text 3, over its value, mono 14 on a 20 dp line in the text colour, 2 dp apart.
// Departures, each to keep what the sheet already promised:
// - The sheet's own frame (its ground, corners, grabber and scrim) stays the shared BottomSheet's
//   (src/ui/BottomSheet), which every bottom sheet in the app uses, so it draws on the surface
//   rather than the board's overlay ground; every word here keeps 4.5:1 on either.
// - The chips are the app's ModeChips (the tabs header's StatusBadges: LIVE or ANALYZE, View only
//   and the feed's badges), where the board draws a LIVE plate alone; the view-only reason
//   (ViewOnlyNote) keeps its place over BUY and SELL, which the board, a phone that may trade,
//   does not draw.
// - BUY and SELL keep the shared Button's 48 dp target, where the board draws 44.
// - A disabled BUY or SELL (view only, or the broker blocked) is the raised plate inside a 1 dp
//   line with its word in text 3 at full strength, where the Button component fades the whole
//   button to half: the half-strength word on the half-strength fill is 2.31:1 (BUY) and 2.14:1
//   (SELL) in Live light, and the app's Button (src/ui/Button) dims it to the muted colour on a
//   quarter of the fill in Live dark, 3.48:1 and 3.30:1. So BUY and SELL are drawn here with the
//   Button's metrics (48 dp, radius 6, 15 dp in, 14 (500)) and its light tap, not with
//   src/ui/Button, as the chart's add interval sheet draws its Add.
// - A step that cannot move (1 lot, or the most) takes text 3 at full strength, where it faded
//   to 40% (2.65:1 in Live light); the board draws no dead step.
// - The steps keep their − and + characters (20, in the text colour), where the board draws 18 dp
//   minus and plus icons, so no word on the sheet changes. Each step stays a full 44 dp target
//   inside the box's 1 dp line, so the box is 46 high, where the board's is 44, and it grows with
//   the OS font.
// - Chart and Depth keep their 44 dp targets, where the board's ghost buttons are 36 high.
// - A flat change (none, or 0.00%) is in text 3, as on the ladder, where the board draws a rise.
// - A missing fact ("–") is in text 3, as the ladder's missing Greek; the board draws none missing.
// - A fact takes a third of the row, where the board sets 120 dp: three 120s do not fit the
//   328 dp inside a 360 dp phone. Each keeps 8 dp at its right, so its value never meets the next.
// - Paper sets Mona Sans and Geist Mono, which the app does not bundle: the system face and the
//   platform mono stand in.
import { useEffect } from 'react'
import { Platform, Pressable, StyleSheet, View } from 'react-native'
import { tapLight } from '~/core/platform/haptics'
import { quoteKey } from '~/core/realtime/protocol'
import { useQuoteFrom } from '~/core/realtime/useQuote'
import { useServices } from '~/core/services/services'
import { ModeChips } from '~/market/components/ModeChips'
import { ViewOnlyNote } from '~/market/components/ViewOnlyNote'
import { type ChainPricing, mergeLeg, priceRow } from '~/market/options/live'
import type { ChainLeg } from '~/market/options/schemas'
import { useBrokerBlocked } from '~/market/session'
import { useViewOnly } from '~/market/tradeAccess'
import type { Side as OrderSide } from '~/market/types'
import { BottomSheet } from '~/ui/BottomSheet'
import { fmtOi, fmtPct, fmtPrice, fmtQty, fmtStrike, signOf } from '~/ui/format'
import { Icon, type IconName } from '~/ui/Icon'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import {
  changePct,
  clampLots,
  expiryLabel,
  GREEK_DP,
  GREEK_LABEL,
  GREEKS,
  greekOf,
  MAX_LOTS,
  MIN_LOTS,
  ticketCaption,
} from '../model'
import { MAX_SCALE, type Side } from './StrikeRow'

const SNAP_POINTS = [0.5, 1] as const

/** The instrument sheet's chart and depth icons, so the two sheets' actions read alike. */
const CHART: IconName = { ios: 'chart.xyaxis.line', android: 'show_chart' }
const DEPTH: IconName = { ios: 'chart.bar.xaxis', android: 'stacked_bar_chart' }

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** The leg sheet's colours for one look: literal copies of the board's values. */
export type LegSheetLook = {
  /**
   * The board's sheet ground, kept for reference: the shared BottomSheet draws its own (the
   * surface), and every word here is checked against both.
   */
  overlay: string
  /** The shared sheet's ground. */
  surface: string
  /** A disabled BUY's or SELL's plate. */
  raised: string
  /** The stepper's box; a disabled BUY's or SELL's edge. */
  line: string
  /** The contract, the LTP, the lots, a live step and a fact's value. */
  text: string
  /** The captions under BUY and SELL; Chart and Depth, their words and icons. */
  text2: string
  /**
   * The expiry line, a fact's label, a missing fact, a flat change, a dead step and a disabled
   * BUY's or SELL's word.
   */
  text3: string
  /** The change on a day up. */
  profit: string
  /** The change on a day down. */
  loss: string
  /** BUY's fill. */
  buy: string
  /** SELL's fill. */
  sell: string
  /** BUY's and SELL's words on their fills. */
  onFill: string
}

// Read from the Paper file "OpenAlgo Mobile v3": board "Option chain / Live dark / Leg sheet"
// (a6YD; sheet a6YG.W), drawn by the component OptionChainBody (CaEU) with the Button (CaS), and
// the same components' light tones for Live light.
const LEG_SHEET_LIGHT: LegSheetLook = {
  overlay: '#ffffff',
  surface: '#ffffff',
  raised: '#f6f6f6',
  line: '#e3e3e3',
  text: '#0f0f0f',
  text2: '#525252',
  text3: '#6e6e6e',
  profit: '#007a34',
  loss: '#cd1622',
  buy: '#1957d2',
  sell: '#c14900',
  onFill: '#ffffff',
}

const LEG_SHEET_DARK: LegSheetLook = {
  overlay: '#171717',
  surface: '#0a0a0a',
  raised: '#131313',
  line: '#1e1e1e',
  text: '#f3f3f3',
  text2: '#ababab',
  text3: '#828282',
  profit: '#3ddf7d',
  loss: '#ff5e5e',
  buy: '#5ea1ff',
  sell: '#fe973b',
  onFill: '#0a0a0a',
}

/** The leg sheet's colours for one look (Live light or Live dark). */
export function legSheetLook(scheme: Scheme): LegSheetLook {
  return scheme === 'dark' ? LEG_SHEET_DARK : LEG_SHEET_LIGHT
}

/** The LTP's change: green up, red down, text 3 when flat or unknown (see the departure above). */
export function ltpChangeInk(sign: number, look: LegSheetLook): string {
  return sign > 0 ? look.profit : sign < 0 ? look.loss : look.text3
}

/** A step's character: the text colour while it moves the lots, text 3 when it cannot. */
export function stepInk(enabled: boolean, look: LegSheetLook): string {
  return enabled ? look.text : look.text3
}

/** A fact's value: the text colour, or text 3 for the dash of a missing one. */
export function factInk(missing: boolean, look: LegSheetLook): string {
  return missing ? look.text3 : look.text
}

/** A plate, its edge and its word. */
export type TradeInk = { plate: string; edge: string; ink: string }

/**
 * BUY or SELL. The board's: the on-fill word on the buy blue or the sell orange. Disabled (see the
 * departure above): the raised plate inside the line, its word in text 3, each at full strength.
 */
export function tradeInk(side: OrderSide, enabled: boolean, look: LegSheetLook): TradeInk {
  if (!enabled) return { plate: look.raised, edge: look.line, ink: look.text3 }
  return { plate: side === 'BUY' ? look.buy : look.sell, edge: 'transparent', ink: look.onFill }
}

export function LegSheet(p: {
  leg: ChainLeg
  strike: number
  side: Side
  underlying: string
  optionsExchange: string
  expiry: string
  pricing: ChainPricing | null
  feeding: boolean
  lots: number
  onLots(n: number): void
  onTrade(leg: ChainLeg, side: OrderSide): void
  onChart(leg: ChainLeg): void
  onDepth(leg: ChainLeg): void
  onClose(): void
}) {
  const { scheme } = useTheme()
  const look = legSheetLook(scheme)
  const { store, realtime } = useServices()
  const blocked = useBrokerBlocked()
  const viewOnly = useViewOnly()
  // The sheet holds its own leg, as the chain does (mode 3, 5 levels): a refresh that drops the
  // strike from the chain's window releases the chain's hold, never the open sheet's prices.
  useEffect(() => {
    if (!p.feeding) return
    return realtime.acquire({
      exchange: p.optionsExchange,
      symbol: p.leg.symbol,
      mode: 3,
      depth: 5,
    })
  }, [p.feeding, p.optionsExchange, p.leg.symbol, realtime])
  const q = useQuoteFrom(store, quoteKey(p.optionsExchange, p.leg.symbol), p.feeding)
  const merged = p.feeding ? mergeLeg(p.leg, q) : p.leg
  const row = {
    strike: p.strike,
    ce: p.side === 'ce' ? merged : null,
    pe: p.side === 'pe' ? merged : null,
  }
  const priced = p.pricing ? priceRow(row, p.pricing) : row
  const leg = (p.side === 'ce' ? priced.ce : priced.pe) ?? merged
  const lot = Math.max(1, leg.lotsize)
  const pct = changePct(leg.ltp, leg.prev_close)
  const sign = signOf(pct)

  const facts: { label: string; value: string | undefined }[] = [
    { label: 'Bid', value: leg.bid > 0 ? fmtPrice(leg.bid) : undefined },
    { label: 'Ask', value: leg.ask > 0 ? fmtPrice(leg.ask) : undefined },
    { label: 'OI', value: fmtOi(leg.oi) },
    { label: 'Volume', value: fmtQty(leg.volume) },
    ...GREEKS.map((g) => {
      const v = greekOf(leg, g)
      return {
        label: GREEK_LABEL[g],
        value: v === undefined ? undefined : fmtPrice(v, GREEK_DP[g]),
      }
    }),
  ]

  return (
    <View style={StyleSheet.absoluteFill}>
      <BottomSheet
        testID="oc-leg-sheet"
        snapPoints={SNAP_POINTS}
        onClose={p.onClose}
        header={
          <View style={styles.head}>
            <ModeChips />
            <View style={styles.titleRow}>
              <View style={styles.contract}>
                <Text
                  testID="oc-leg-title"
                  maxFontSizeMultiplier={MAX_SCALE}
                  style={[styles.title, { color: look.text }]}
                >
                  {`${p.underlying} ${fmtStrike(p.strike)} ${p.side === 'ce' ? 'CE' : 'PE'}`}
                </Text>
                <Text
                  testID="oc-leg-sub"
                  maxFontSizeMultiplier={MAX_SCALE}
                  style={[styles.sub, { color: look.text3 }]}
                >
                  {`${expiryLabel(p.expiry, true)} · ${p.optionsExchange} · Lot ${fmtQty(lot)}`}
                </Text>
              </View>
              <View style={styles.price}>
                <Text testID="oc-leg-ltp" style={[styles.ltp, { color: look.text }]}>
                  {leg.ltpMissing ? '--' : fmtPrice(leg.ltp)}
                </Text>
                <Text
                  testID="oc-leg-change"
                  style={[styles.change, { color: ltpChangeInk(sign, look) }]}
                >
                  {fmtPct(pct)}
                </Text>
              </View>
            </View>
          </View>
        }
      >
        <View style={styles.body}>
          <View testID="oc-leg-stepper" style={[styles.stepper, { borderColor: look.line }]}>
            <Step
              testID="oc-leg-lots-dec"
              label="−"
              hint="One lot less"
              disabled={p.lots <= MIN_LOTS}
              look={look}
              onPress={() => p.onLots(clampLots(p.lots - 1))}
            />
            <Text testID="oc-leg-lots" style={[styles.lots, { color: look.text }]}>
              {`${p.lots} ${p.lots === 1 ? 'lot' : 'lots'} · ${fmtQty(p.lots * lot)} qty`}
            </Text>
            <Step
              testID="oc-leg-lots-inc"
              label="+"
              hint="One lot more"
              disabled={p.lots >= MAX_LOTS}
              look={look}
              onPress={() => p.onLots(clampLots(p.lots + 1))}
            />
          </View>

          <ViewOnlyNote />
          <View testID="oc-leg-trade" style={styles.pair}>
            {(['BUY', 'SELL'] as const).map((side) => (
              <View key={side} style={styles.fill}>
                <TradeButton
                  testID={side === 'BUY' ? 'oc-leg-buy' : 'oc-leg-sell'}
                  side={side}
                  disabled={blocked || viewOnly}
                  look={look}
                  onPress={() => p.onTrade(leg, side)}
                />
                <Text
                  testID={side === 'BUY' ? 'oc-leg-buy-caption' : 'oc-leg-sell-caption'}
                  maxFontSizeMultiplier={MAX_SCALE}
                  style={[styles.caption, { color: look.text2 }]}
                >
                  {ticketCaption(leg, side)}
                </Text>
              </View>
            ))}
          </View>

          <View style={styles.links}>
            <Ghost
              testID="oc-leg-chart"
              icon={CHART}
              label="Chart"
              look={look}
              onPress={() => p.onChart(leg)}
            />
            <Ghost
              testID="oc-leg-depth"
              icon={DEPTH}
              label="Depth"
              look={look}
              onPress={() => p.onDepth(leg)}
            />
          </View>

          <View testID="oc-leg-greeks" style={styles.grid}>
            {facts.map((f) => (
              <View key={f.label} style={styles.fact}>
                <Text style={[styles.factLabel, { color: look.text3 }]}>{f.label}</Text>
                <Text
                  maxFontSizeMultiplier={MAX_SCALE}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={[styles.factValue, { color: factInk(f.value === undefined, look) }]}
                >
                  {f.value ?? '–'}
                </Text>
              </View>
            ))}
          </View>
        </View>
      </BottomSheet>
    </View>
  )
}

function Step(p: {
  testID: string
  label: string
  hint: string
  disabled: boolean
  look: LegSheetLook
  onPress(): void
}) {
  return (
    <Pressable
      testID={p.testID}
      accessibilityRole="button"
      accessibilityLabel={p.hint}
      accessibilityState={{ disabled: p.disabled }}
      disabled={p.disabled}
      onPress={p.onPress}
      style={styles.step}
    >
      <Text style={[styles.stepText, { color: stepInk(!p.disabled, p.look) }]}>{p.label}</Text>
    </Pressable>
  )
}

/** BUY or SELL, with the shared Button's metrics and light tap (see the departure above). */
function TradeButton(p: {
  testID: string
  side: OrderSide
  disabled: boolean
  look: LegSheetLook
  onPress(): void
}) {
  const ink = tradeInk(p.side, !p.disabled, p.look)
  return (
    <Pressable
      testID={p.testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: p.disabled, busy: false }}
      disabled={p.disabled}
      onPress={() => {
        if (p.disabled) return
        tapLight()
        p.onPress()
      }}
      style={[styles.trade, { backgroundColor: ink.plate, borderColor: ink.edge }]}
    >
      <Text style={[styles.tradeText, { color: ink.ink }]}>{p.side}</Text>
    </Pressable>
  )
}

/** The board's ghost Button: an icon and a word in text 2, no plate. */
function Ghost(p: {
  testID: string
  icon: IconName
  label: string
  look: LegSheetLook
  onPress(): void
}) {
  return (
    <Pressable
      testID={p.testID}
      accessibilityRole="button"
      onPress={p.onPress}
      style={styles.ghost}
    >
      <Icon name={p.icon} size={16} color={p.look.text2} />
      <Text style={[styles.ghostText, { color: p.look.text2 }]}>{p.label}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  // the board's rows are 16 apart; the shared sheet's handle sits over the chips
  head: { paddingHorizontal: 16, paddingBottom: 16, gap: 16 },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 8,
  },
  contract: { flexShrink: 1, minWidth: 0, gap: 2 },
  title: { fontFamily: MONO_FONT, fontSize: 18, lineHeight: 28, fontWeight: '600' },
  sub: { fontFamily: MONO_FONT, fontSize: 12, lineHeight: 16 },
  price: { flexShrink: 0, alignItems: 'flex-end' },
  ltp: {
    fontFamily: MONO_FONT,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  change: { fontFamily: MONO_FONT, fontSize: 12, lineHeight: 16, fontVariant: ['tabular-nums'] },
  body: { paddingHorizontal: 16, paddingBottom: 16, gap: 16 },
  // one box inside a 1 dp line around two 44 dp steps (46 high, the board's 44)
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 6,
  },
  step: {
    width: 44,
    minHeight: 44,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepText: { fontSize: 20, lineHeight: 24 },
  lots: {
    flex: 1,
    textAlign: 'center',
    fontFamily: MONO_FONT,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  pair: { flexDirection: 'row', gap: 8 },
  fill: { flex: 1, gap: 4 },
  // the shared Button's: 48 dp, radius 6, a 1 dp edge and 15 in (the board's 44 size less the edge)
  trade: {
    minHeight: 48,
    borderRadius: 6,
    borderWidth: 1,
    paddingHorizontal: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tradeText: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  caption: {
    fontFamily: MONO_FONT,
    fontSize: 12,
    lineHeight: 16,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  links: { flexDirection: 'row', gap: 8 },
  // the board's ghost Button (36 high, 15 in, radius 6), kept a 44 dp target
  ghost: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 15,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  ghostText: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 12 },
  fact: { width: '33.33%', paddingRight: 8, gap: 2 },
  factLabel: { fontSize: 12, lineHeight: 16 },
  factValue: {
    fontFamily: MONO_FONT,
    fontSize: 14,
    lineHeight: 20,
    fontVariant: ['tabular-nums'],
  },
})
