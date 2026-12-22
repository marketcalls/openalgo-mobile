// The chart's floating bar (0.3.0 design 2.3, 8.8): `[symbol · interval] [Draw] [Indicators] |
// [BUY] [SELL] [More]`, in its own strip under the chart (ruling V-R2). BUY and SELL are
// 0.2.0's, moved from the chart page: a tap is the page's trade intent, with its 120 ms guard
// shared by both sides, and they show only on a ready page for an instrument that takes orders
// (RF 3). The divider keeps them apart from the chart's own controls (anti-goal 1). On a narrow
// screen or a large font Draw, Indicators and More are icons with their names; BUY and SELL keep
// their words, the symbol shrinks and past its least size is cut in the middle, and nothing
// scrolls sideways. A control whose handler is absent is text (the symbol, the interval) or left
// out (Draw, More). The symbol reads whole, however it is cut, and the interval as it shows (a
// flow matches the interval's words), Draw, Indicators and More by name. The symbol opens symbol
// search for this chart, whose pick the chart shows in place (design 8.5).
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
// - The board draws the symbol whole at 13. Here it shrinks to fit beside the interval, down to 11
//   dp drawn, and only past that is it cut, in the middle, never at its tail (the overlay line
//   above shows the whole symbol). At 13 on one line with the default ellipsis, the bar drew
//   "RELIAN… 15m" on a 411 dp phone at font 1.0 (emulator, 2026-12-22). The bar reckons the size
//   itself (barSymbolSize): React Native 0.88's layout never reads minimumFontScale, so
//   adjustsFontSizeToFit could not be given a floor (src/ui/fitText.ts). An option is cut by the
//   bar (barSymbolDrawn), keeping its CE or PE wherever two glyphs fit and its strike whole or
//   none of it; any other symbol by the platform's middle ellipsis. Either way the symbol is named
//   whole, as it read at v0.5.1.
// - The board draws no disabled control. Before the page is ready a control's word or icon takes
//   the edge grey at full strength on the raised plate (the chart sheets' disabled plate), tools
//   out or not, and a word drops to 400. 0.3.0 faded the whole control to 40%; text 3, held to
//   4.5:1, sat too near the live text 2 and read as live. A disabled word keeps 3:1, the app's rule
//   for a disabled button's label (WCAG 1.4.3 exempts an inactive control).
import { type JSX, useRef, useState } from 'react'
import { Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native'
import { intervalLabel } from '~/market/chart/intervalSheet'
import { drawnScale, fitMonoSize, monoGlyphs, monoWidth } from '~/ui/fitText'
import { Icon, type IconName } from '~/ui/Icon'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import { barCompact, barSymbolText, ORDER_COOLDOWN_MS } from '../model/bar'

/** The bar's words grow with the OS font only this far (ux-bar G9). */
const MAX_SCALE = 1.3
/** A 40 dp control reaches 44 dp with this either side (ux-bar G4). */
const SLOP = { top: 2, bottom: 2, left: 2, right: 2 }
const NO_INTERVAL = '—'
/** What the symbol does, after its name: it reads as it shows. */
export const SYMBOL_HINT = 'Search for another symbol for this chart'

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** The chart page holds the bar this far in from each side (its strip, ChartScreen's styles). */
const STRIP_INSET = 8
/** The bar's padding and its line at each side, and the space between its parts. */
const BAR_PAD = 4
const BAR_EDGE = 1
const BAR_GAP = 2
/** Before the symbol (the board's 6), and the interval's room at each side of it. */
const TITLE_INDENT = 6
const INTERVAL_PAD = 5
/** The symbol (sp, on its 20 line) and the interval after it (on its 16), in the mono face. */
const SYMBOL_SIZE = 13
const INTERVAL_SIZE = 12
/**
 * The least the symbol is drawn at, in dp, whatever the OS font scale: 11, the least the depth
 * ladder draws a figure at. At 11 dp an eight-letter NSE symbol shows whole beside a three-letter
 * interval on a 411 dp phone at font 1.0 (Draw, Indicators and More as words). Past it the symbol
 * is cut in the middle (barSymbolDrawn).
 */
const SYMBOL_LEAST_DP = 11
/** Draw, Indicators and More: at least 40 wide, a plate 6 in at each side, an icon or a word. */
const CONTROL_MIN = 40
const PLATE_PAD = 6
const ICON_SIZE = 20
const WORD_SIZE = 13
/** BUY and SELL: at least 56 wide, a plate 10 in at each side, the word in the mono face. */
const SIDE_MIN = 56
const SIDE_PAD = 10
const SIDE_SIZE = 13
/** The divider: 1 wide, 4 clear at each side. */
const DIVIDER_WIDTH = 1
const DIVIDER_MARGIN = 4
/**
 * Draw's, Indicators' and More's words at 500, in ems of their size: the wider of iOS's SF
 * (CoreText, 2026-12-22: 2.453, 4.758 and 2.433) and Android's Roboto (the bar as the Android
 * emulator laid it out at 411 dp, 2026-12-22: about 2.32, 4.6 and 2.44). Only the title's width
 * before the bar is laid out is reckoned from them.
 */
const WORD_EMS = { Draw: 2.46, Indicators: 4.76, More: 2.44 } as const

/** What the bar shows beside its title: Draw and More (when handled), and BUY and SELL. */
export type BarShown = { draw: boolean; more: boolean; trade: boolean }

/**
 * The title's width (the 6 before the symbol, the symbol and the interval's target) before the bar
 * is laid out, on a window `width` dp wide at the OS font scale `fontScale`: the bar's width, less
 * its insets, its gaps and what else it shows, each as wide as the bar draws it (Draw, Indicators
 * and More as words reckoned from WORD_EMS, so the title errs narrow).
 */
export function barTitleWidth(width: number, fontScale: number, shown: BarShown): number {
  const scale = drawnScale(fontScale, MAX_SCALE)
  const compact = barCompact(width, fontScale)
  const control = (word: keyof typeof WORD_EMS) =>
    Math.max(
      CONTROL_MIN,
      2 * PLATE_PAD + (compact ? ICON_SIZE : WORD_EMS[word] * WORD_SIZE * scale),
    )
  const side = (word: string) =>
    Math.max(SIDE_MIN, 2 * SIDE_PAD + monoWidth(word, SIDE_SIZE * scale))
  const parts = [control('Indicators')]
  if (shown.draw) parts.push(control('Draw'))
  if (shown.more) parts.push(control('More'))
  if (shown.trade) parts.push(DIVIDER_WIDTH + 2 * DIVIDER_MARGIN, side('BUY'), side('SELL'))
  const bar = width - 2 * STRIP_INSET - 2 * (BAR_PAD + BAR_EDGE)
  return bar - parts.reduce((sum, w) => sum + w, 0) - BAR_GAP * parts.length
}

/** The symbol's room, in dp: the title less the 6 before it and the interval's target after it. */
function symbolRoom(interval: string, titleWidth: number, scale: number): number {
  return titleWidth - TITLE_INDENT - 2 * INTERVAL_PAD - monoWidth(interval, INTERVAL_SIZE * scale)
}

/**
 * The symbol's size, in sp as the style takes it, in a title `titleWidth` dp wide at the OS font
 * scale `fontScale`, beside the interval as it reads (`interval`): 13 when it fits, else as large
 * as fits, never under 11 dp drawn; past that it is cut in the middle (see barSymbolDrawn).
 */
export function barSymbolSize(
  symbol: string,
  interval: string,
  titleWidth: number,
  fontScale: number,
): number {
  const scale = drawnScale(fontScale, MAX_SCALE)
  return fitMonoSize({
    text: symbol,
    room: symbolRoom(interval, titleWidth, scale),
    base: SYMBOL_SIZE,
    floor: SYMBOL_LEAST_DP / scale,
    scale,
  })
}

/**
 * What the symbol's text holds, as barSymbolSize sizes it: the whole symbol where it fits; past
 * the floor an option is cut to the glyphs that surely fit its room, keeping its CE or PE and its
 * strike whole or none of it (barSymbolText), and anything else stays whole for the platform's
 * middle ellipsis, which measures its glyphs exactly.
 */
export function barSymbolDrawn(
  symbol: string,
  interval: string,
  titleWidth: number,
  fontScale: number,
): string {
  const scale = drawnScale(fontScale, MAX_SCALE)
  const size = barSymbolSize(symbol, interval, titleWidth, fontScale)
  return barSymbolText(symbol, monoGlyphs(symbolRoom(interval, titleWidth, scale), size * scale))
}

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
  // the title's width once laid out for what the bar shows now; before that, or once it shows
  // something else (BUY and SELL come in when the page is ready), the window's reckoning
  const shown = { draw: p.onDraw !== undefined, more: p.onMore !== undefined, trade: tradeShown }
  const parts = `${width}:${fontScale}:${shown.draw}:${shown.more}:${shown.trade}`
  const [laidOut, setLaidOut] = useState<{ parts: string; width: number } | null>(null)
  const titleWidth =
    laidOut?.parts === parts ? laidOut.width : barTitleWidth(width, fontScale, shown)
  const symbolSize = barSymbolSize(p.symbol, interval, titleWidth, fontScale)
  const symbolShown = barSymbolDrawn(p.symbol, interval, titleWidth, fontScale)

  // named whole however it is cut, as at v0.5.1; the middle ellipsis is the platform's own cut of
  // any symbol but an option, and a backstop for an option's, which surely fits
  const symbolText = (
    <Text
      testID={p.onSymbol ? undefined : 'chart-bar-symbol'}
      accessibilityLabel={p.symbol}
      numberOfLines={1}
      ellipsizeMode="middle"
      maxFontSizeMultiplier={MAX_SCALE}
      style={[styles.symbol, { color: look.text, fontSize: symbolSize }]}
    >
      {symbolShown}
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
      <View
        onLayout={(e) => setLaidOut({ parts, width: e.nativeEvent.layout.width })}
        style={styles.title}
      >
        {p.onSymbol ? (
          <Pressable
            testID="chart-bar-symbol"
            accessibilityRole="button"
            accessibilityLabel={p.symbol}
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
          <Icon name={p.icon} size={ICON_SIZE} color={ink} />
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
    gap: BAR_GAP,
    minHeight: 52,
    paddingHorizontal: BAR_PAD,
    borderRadius: 8,
    borderWidth: BAR_EDGE,
  },
  // 6 before the symbol, as the board's symbol and interval group
  title: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: TITLE_INDENT,
  },
  titlePart: { flexShrink: 1, minWidth: 0, minHeight: 44, justifyContent: 'center' },
  // the board's 5 between the symbol and the interval; 5 after it keeps the target as wide as before
  intervalPart: {
    minHeight: 44,
    justifyContent: 'center',
    paddingLeft: INTERVAL_PAD,
    paddingRight: INTERVAL_PAD,
  },
  // its size is barSymbolSize's (13 when it fits); the line stays 20 high as it shrinks
  symbol: { fontFamily: MONO_FONT, fontSize: SYMBOL_SIZE, lineHeight: 20, fontWeight: '600' },
  interval: {
    fontFamily: MONO_FONT,
    fontSize: INTERVAL_SIZE,
    lineHeight: 16,
    fontWeight: '400',
    fontVariant: ['tabular-nums'],
  },
  // the target: at least 40 by 44, 44 by 48 with the slop (ux-bar G4); the plate fills its width
  control: { minWidth: CONTROL_MIN, minHeight: 44, justifyContent: 'center' },
  // the board's word plate: 36 high, 6 at the sides, radius 6
  plate: {
    minHeight: 36,
    paddingHorizontal: PLATE_PAD,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  word: { fontSize: WORD_SIZE, lineHeight: 20, fontWeight: '500' },
  divider: { width: DIVIDER_WIDTH, height: 24, marginHorizontal: DIVIDER_MARGIN },
  // BUY's and SELL's targets, as before: at least 56 by 44; the plate fills their width
  side: { minWidth: SIDE_MIN, minHeight: 44, justifyContent: 'center' },
  // the board's BUY and SELL: 36 high, 10 at the sides, radius 6
  sidePlate: {
    minHeight: 36,
    paddingHorizontal: SIDE_PAD,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sideLabel: { fontFamily: MONO_FONT, fontSize: SIDE_SIZE, lineHeight: 20, fontWeight: '600' },
})
