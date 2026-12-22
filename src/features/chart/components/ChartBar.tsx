// The chart's floating bar (0.3.0 design 2.3, 8.8): `[symbol · interval] [Draw] [Indicators] |
// [BUY] [SELL] [More]`, in its own strip under the chart (ruling V-R2). BUY and SELL are
// 0.2.0's, moved from the chart page: a tap is the page's trade intent, with its 120 ms guard
// shared by both sides, and they show only on a ready page for an instrument that takes orders
// (RF 3). The divider keeps them apart from the chart's own controls (anti-goal 1). On a narrow
// screen or a large font Draw, Indicators and More are icons with their names; BUY and SELL keep
// their words, the symbol truncates, and nothing scrolls sideways. A control whose handler is
// absent is text (the symbol, the interval) or left out (Draw, More). The symbol and the interval
// read as they show (a flow matches the interval's words), Draw, Indicators and More by name. The
// symbol opens symbol search for this chart, whose pick the chart shows in place (design 8.5).
// The v3 look is the component "MobileChartBar" (CaE9) on the boards "Chart / Live dark" and
// "Chart / Live light" (Paper file "OpenAlgo Mobile v3", page "PaL Chart"): a 52 dp bar on the
// overlay ground inside a 1 dp line, radius 8, with the board's drop shadow; the symbol 13 in the
// mono face (600) in the text colour and the interval 12 mono in text 2; Draw, Indicators and More
// 13 (500) in text 2 on a 36 dp plate, radius 6, the accent on the accent soft plate while the
// drawing tools are out; BUY and SELL 13 mono (600) in the on-fill colour on buy blue and sell
// orange 36 dp plates, radius 6; the divider 1 by 24 in the line colour.
// Every plate sits in a 44 dp target, as before: the board's 36 is what shows, not what a thumb
// must hit. Departures, each to keep what the bar already promised:
// - BUY and SELL plates are at least 56 dp wide (the trade targets' width), where the board draws
//   them as wide as their words, so the fill covers the whole target.
// - The divider keeps 4 dp either side on top of the 2 dp gap (the board has the gap only), so a
//   tap meant for Indicators does not land on BUY (anti-goal 1).
// - The board draws no disabled control. Before the page is ready a control's word or icon takes
//   the edge grey at full strength on the raised plate (the chart sheets' disabled plate), tools
//   out or not, and a word drops to 400. 0.3.0 faded the whole control to 40%; text 3, held to
//   4.5:1, sat too near the live text 2 and read as live. A disabled word keeps 3:1, the app's rule
//   for a disabled button's label (WCAG 1.4.3 exempts an inactive control).
import { type JSX, useRef } from 'react'
import { Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native'
import { intervalLabel } from '~/market/chart/intervalSheet'
import { Icon, type IconName } from '~/ui/Icon'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import { barCompact, ORDER_COOLDOWN_MS } from '../model/bar'

/** The bar's words grow with the OS font only this far (ux-bar G9). */
const MAX_SCALE = 1.3
/** A 40 dp control reaches 44 dp with this either side (ux-bar G4). */
const SLOP = { top: 2, bottom: 2, left: 2, right: 2 }
const NO_INTERVAL = '—'
/** What the symbol does, after its name: it reads as it shows. */
export const SYMBOL_HINT = 'Search for another symbol for this chart'

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

const DRAW: IconName = { ios: 'pencil.and.outline', android: 'draw' }
const INDICATORS: IconName = { ios: 'function', android: 'function' }
const MORE: IconName = { ios: 'ellipsis', android: 'more_horiz' }

/** The chart bar's colours for one look: literal copies of the board's values. */
export type ChartBarLook = {
  /** The bar's ground. */
  overlay: string
  /** A disabled control's plate (Draw and Indicators before the page is ready). */
  raised: string
  /** The bar's 1 dp edge and the divider. */
  line: string
  /** A disabled control's word or icon, on the raised plate. */
  edge: string
  /** The symbol. */
  text: string
  /** The interval; Draw, Indicators and More, as words or icons. */
  text2: string
  /** Draw's word or icon while the drawing tools are out. */
  accent: string
  /** Draw's plate while the drawing tools are out. */
  accentSoft: string
  /** BUY's plate. */
  buy: string
  /** SELL's plate. */
  sell: string
  /** BUY's and SELL's words on their plates. */
  onFill: string
  /** The bar's drop shadow (the board's 0 8 24, not a palette colour). */
  shadow: string
}

// Read from the Paper file "OpenAlgo Mobile v3": board "Chart / Live light" (a6TR; bar a6TT) and
// "Chart / Live dark" (a6TJ; bar a6TQ), with the MobileChartBar component's tones (CaE9).
const CHART_BAR_LIGHT: ChartBarLook = {
  overlay: '#ffffff',
  raised: '#f6f6f6',
  line: '#e3e3e3',
  edge: '#808080',
  text: '#0f0f0f',
  text2: '#525252',
  accent: '#c003a0',
  accentSoft: '#ffe6f7',
  buy: '#1957d2',
  sell: '#c14900',
  onFill: '#ffffff',
  shadow: '0px 8px 24px #0f0f0f1f',
}

const CHART_BAR_DARK: ChartBarLook = {
  overlay: '#171717',
  raised: '#131313',
  line: '#1e1e1e',
  edge: '#636363',
  text: '#f3f3f3',
  text2: '#ababab',
  accent: '#f94ad3',
  accentSoft: '#401035',
  buy: '#5ea1ff',
  sell: '#fe973b',
  onFill: '#0a0a0a',
  shadow: '0px 8px 24px #00000080',
}

/** The chart bar's colours for one look (Live light or Live dark). */
export function chartBarLook(scheme: Scheme): ChartBarLook {
  return scheme === 'dark' ? CHART_BAR_DARK : CHART_BAR_LIGHT
}

/**
 * Draw's, Indicators' or More's plate and ink. The board's: text 2 on no plate, or the accent on
 * the accent soft plate while selected. Disabled (see the departure above): the edge grey on the
 * raised plate at full strength, selected or not, since the accent on its plate says the tools are
 * out and live (a screen reader still hears a disabled Draw selected). It reaches 3.65:1 (light)
 * and 3.09:1 (dark) on the plate, 1.98:1 and 2.62:1 from the live text 2; on the bare bar the edge
 * grey is 2.98:1 in dark, under 3:1, and no quieter palette grey keeps 3:1 there.
 */
export function controlInk(
  look: ChartBarLook,
  state: { selected: boolean; disabled: boolean },
): { plate: string; ink: string } {
  if (state.disabled) return { plate: look.raised, ink: look.edge }
  if (state.selected) return { plate: look.accentSoft, ink: look.accent }
  return { plate: 'transparent', ink: look.text2 }
}

/**
 * Draw's, Indicators' or More's word weight: the board's 500, or 400 while disabled, the disabled
 * control's second cue after its colour.
 */
export function controlWeight(state: { disabled: boolean }): '400' | '500' {
  return state.disabled ? '400' : '500'
}

export type ChartBarProps = {
  symbol: string
  /** The page's interval code, null until the page says it. */
  interval: string | null
  /** The page is ready: until then Indicators is disabled and BUY and SELL are absent. */
  ready: boolean
  /** The instrument takes orders here (showsTrade). */
  trade: boolean
  /** The drawing tools are out, as the page last said. */
  drawing?: boolean
  onSymbol?(): void
  onInterval?(): void
  onDraw?(): void
  onIndicators(): void
  onTrade(side: 'BUY' | 'SELL'): void
  onMore?(): void
}

export function ChartBar(p: ChartBarProps): JSX.Element {
  const { scheme } = useTheme()
  const look = chartBarLook(scheme)
  const { width, fontScale } = useWindowDimensions()
  const compact = barCompact(width, fontScale)
  /** The last tap that counted, on either side. */
  const lastTap = useRef(Number.NEGATIVE_INFINITY)
  const tap = (side: 'BUY' | 'SELL') => {
    const now = Date.now()
    if (now - lastTap.current < ORDER_COOLDOWN_MS) return
    lastTap.current = now
    p.onTrade(side)
  }
  const interval = p.interval === null ? NO_INTERVAL : intervalLabel(p.interval)
  const tradeShown = p.ready && p.trade

  const symbolText = (
    <Text
      testID={p.onSymbol ? undefined : 'chart-bar-symbol'}
      numberOfLines={1}
      maxFontSizeMultiplier={MAX_SCALE}
      style={[styles.symbol, { color: look.text }]}
    >
      {p.symbol}
    </Text>
  )
  const intervalText = (
    <Text
      testID={p.onInterval ? undefined : 'chart-bar-interval'}
      numberOfLines={1}
      maxFontSizeMultiplier={MAX_SCALE}
      style={[styles.interval, { color: look.text2 }]}
    >
      {interval}
    </Text>
  )

  return (
    <View
      testID="chart-bar"
      style={[
        styles.bar,
        { backgroundColor: look.overlay, borderColor: look.line, boxShadow: look.shadow },
      ]}
    >
      <View style={styles.title}>
        {p.onSymbol ? (
          <Pressable
            testID="chart-bar-symbol"
            accessibilityRole="button"
            accessibilityHint={SYMBOL_HINT}
            hitSlop={SLOP}
            onPress={p.onSymbol}
            style={styles.titlePart}
          >
            {symbolText}
          </Pressable>
        ) : (
          <View style={styles.titlePart}>{symbolText}</View>
        )}
        {p.onInterval ? (
          <Pressable
            testID="chart-bar-interval"
            accessibilityRole="button"
            hitSlop={SLOP}
            onPress={p.onInterval}
            style={styles.intervalPart}
          >
            {intervalText}
          </Pressable>
        ) : (
          <View style={styles.intervalPart}>{intervalText}</View>
        )}
      </View>
      {p.onDraw ? (
        <Control
          testID="chart-bar-draw"
          label="Draw"
          icon={DRAW}
          look={look}
          compact={compact}
          selected={p.drawing === true}
          disabled={!p.ready}
          onPress={p.onDraw}
        />
      ) : null}
      <Control
        testID="chart-bar-indicators"
        label="Indicators"
        icon={INDICATORS}
        look={look}
        compact={compact}
        disabled={!p.ready}
        onPress={p.onIndicators}
      />
      {tradeShown ? (
        <>
          <View
            testID="chart-bar-divider"
            style={[styles.divider, { backgroundColor: look.line }]}
          />
          <Pressable
            testID="chart-bar-buy"
            accessibilityRole="button"
            accessibilityLabel="Buy"
            hitSlop={SLOP}
            onPress={() => tap('BUY')}
            style={styles.side}
          >
            <View style={[styles.sidePlate, { backgroundColor: look.buy }]}>
              <Text
                maxFontSizeMultiplier={MAX_SCALE}
                numberOfLines={1}
                style={[styles.sideLabel, { color: look.onFill }]}
              >
                BUY
              </Text>
            </View>
          </Pressable>
          <Pressable
            testID="chart-bar-sell"
            accessibilityRole="button"
            accessibilityLabel="Sell"
            hitSlop={SLOP}
            onPress={() => tap('SELL')}
            style={styles.side}
          >
            <View style={[styles.sidePlate, { backgroundColor: look.sell }]}>
              <Text
                maxFontSizeMultiplier={MAX_SCALE}
                numberOfLines={1}
                style={[styles.sideLabel, { color: look.onFill }]}
              >
                SELL
              </Text>
            </View>
          </Pressable>
        </>
      ) : null}
      {p.onMore ? (
        <Control
          testID="chart-bar-more"
          label="More"
          icon={MORE}
          look={look}
          compact={compact}
          onPress={p.onMore}
        />
      ) : null}
    </View>
  )
}

/** Draw, Indicators or More: its icon when compact, else its word; its name either way. */
function Control(p: {
  testID: string
  label: string
  icon: IconName
  look: ChartBarLook
  compact: boolean
  selected?: boolean
  disabled?: boolean
  onPress(): void
}) {
  const disabled = p.disabled === true
  const selected = p.selected === true
  const { plate, ink } = controlInk(p.look, { selected, disabled })
  return (
    <Pressable
      testID={p.testID}
      accessibilityRole="button"
      accessibilityLabel={p.label}
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      hitSlop={SLOP}
      onPress={p.onPress}
      style={styles.control}
    >
      <View style={[styles.plate, { backgroundColor: plate }]}>
        {p.compact ? (
          <Icon name={p.icon} size={20} color={ink} />
        ) : (
          <Text
            maxFontSizeMultiplier={MAX_SCALE}
            numberOfLines={1}
            style={[styles.word, { color: ink, fontWeight: controlWeight({ disabled }) }]}
          >
            {p.label}
          </Text>
        )}
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  // the board's floating bar: 52 high (it grows with the OS font), 4 at the sides, a 1 dp line,
  // radius 8; the 44 dp targets sit centred in it
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minHeight: 52,
    paddingHorizontal: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  // 6 before the symbol, as the board's symbol and interval group
  title: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', paddingLeft: 6 },
  titlePart: { flexShrink: 1, minWidth: 0, minHeight: 44, justifyContent: 'center' },
  // the board's 5 between the symbol and the interval; 5 after it keeps the target as wide as before
  intervalPart: { minHeight: 44, justifyContent: 'center', paddingLeft: 5, paddingRight: 5 },
  symbol: { fontFamily: MONO_FONT, fontSize: 13, lineHeight: 20, fontWeight: '600' },
  interval: {
    fontFamily: MONO_FONT,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '400',
    fontVariant: ['tabular-nums'],
  },
  // the target: at least 40 by 44, 44 by 48 with the slop (ux-bar G4); the plate fills its width
  control: { minWidth: 40, minHeight: 44, justifyContent: 'center' },
  // the board's word plate: 36 high, 6 at the sides, radius 6
  plate: {
    minHeight: 36,
    paddingHorizontal: 6,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  word: { fontSize: 13, lineHeight: 20, fontWeight: '500' },
  divider: { width: 1, height: 24, marginHorizontal: 4 },
  // BUY's and SELL's targets, as before: at least 56 by 44; the plate fills their width
  side: { minWidth: 56, minHeight: 44, justifyContent: 'center' },
  // the board's BUY and SELL: 36 high, 10 at the sides, radius 6
  sidePlate: {
    minHeight: 36,
    paddingHorizontal: 10,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sideLabel: { fontFamily: MONO_FONT, fontSize: 13, lineHeight: 20, fontWeight: '600' },
})
