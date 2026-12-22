// The thin line over the plot's top-left (0.3.0 design 2.2), in place of 0.2.0's header band:
// Back, the instrument, its last price and the day's change in the colour of the change's sign,
// and the facts that stand for a review before a one-tap order (design 7.10): the server's mode
// once it is known (preflight conflict 7), and One-tap while it is on, with the product it sends
// here (One-tap trading's for the segment, as useOneTap places it). The chip only shows: One-tap
// is switched where 0.2.0 switches it (design 8.7). Only Back takes a touch: a pan, a long press
// or a pinch that starts on the text or a chip is the chart's (RF 2). Market depth is in More.
// The v3 look is the component "ChartOverlayLine" (CaEN), with its "ModePlate" (CaU) and "Tag"
// (CaT), on the boards "Chart / Live dark" and "Chart / Live light" (Paper file "OpenAlgo Mobile
// v3", page "PaL Chart"): two rows, 4 dp in from the top and the left. The first has Back (a
// chevron, 22, in the text colour), the symbol 16 in the mono face (600) in the text colour and
// the exchange 12 mono in text 3, 8 dp after it. The second, 12 dp further in and 8 dp between
// its parts, has the last price 16 mono (500) and the change 12 mono, both green on a day up, red
// on a day down and the text colour when flat; the mode as a 20 dp plate, radius 4, its word 12
// mono (500) spaced 0.06 em (LIVE on the ink fill, ANALYZE in the accent on the accent soft plate
// inside a dashed accent edge; LIVE is red here, see below); and One-tap as a 20 dp tag, radius
// 4, 12 (500) in the warning colour on the warning soft plate. Departures, each to keep what the
// line already promised:
// - Back keeps its 44 dp target (the board's is 40), centred where the board's sits, so the rows
//   keep the board's places.
// - In Live light the One-tap chip takes the v3 Tag's solid warning form (the on-fill word on the
//   warning fill, 5.17:1): the board's warning word on its soft plate reads 4.47:1.
// - The plates are at least 20 dp high rather than exactly 20, so a word grown by the OS font
//   (to 1.3, ux-bar G9) is not clipped.
// - LIVE is red, the app's danger tone (src/ui/Badge: the loss fill, its word on-fill), as
//   StatusBadges, the review and the leg sheet draw it, where the board puts it on the ink fill:
//   on a screen that places an order in one tap, LIVE reads as it does everywhere else (review
//   2026-12-21). Its word reads 5.62:1 in Live light and 6.61:1 in Live dark.
// - A long symbol shrinks to fit beside the exchange, never under 12 dp drawn, and one that does
//   not fit at 12 dp takes a second line: it is never cut, so an option's strike, its expiry and
//   its CE or PE stay in view (reviews 2026-12-21 and -22). The line reckons the size itself
//   (overlaySymbolFit): React Native 0.88's layout never reads minimumFontScale, so
//   adjustsFontSizeToFit had no floor and never cut. The floor is in dp drawn alone: 0.7 of the
//   symbol's size, 14.56 dp at the OS font's 1.3, cut BANKNIFTY30DEC2552000CE in the middle on a
//   320 dp phone and took its month out of view (review 2026-12-22).
import { type JSX, type ReactNode, useState } from 'react'
import {
  type LayoutChangeEvent,
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native'
import { useLiveQuote } from '~/core/realtime/useLive'
import type { Inst } from '~/dom/bridge/protocol'
import { isQuoteOnly } from '~/market/instruments/exchanges'
import { MODE_LABEL } from '~/market/orders/confirmWrite'
import type { Product } from '~/market/types'
import { drawnScale, fitMonoWhole, monoWidth } from '~/ui/fitText'
import { fmtPct, fmtPrice, fmtSigned, signOf } from '~/ui/format'
import { Icon, type IconName } from '~/ui/Icon'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'

// the board's chevron on both platforms
const BACK: IconName = { ios: 'chevron.left', android: 'chevron_left' }
/** The line's words grow with the OS font only this far (ux-bar G9): its badges' too. */
export const OVERLAY_MAX_SCALE = 1.3
const MAX_SCALE = OVERLAY_MAX_SCALE

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })
/**
 * The symbol's size (sp) and its line, and the exchange's size after it, 8 dp on (the board's 4
 * and its own 4).
 */
const SYMBOL_SIZE = 16
const SYMBOL_LINE = 24
const EXCHANGE_SIZE = 12
const EXCHANGE_GAP = 8
/**
 * The least a long symbol is drawn at, in dp, whatever the OS font scale: 12, the exchange's own
 * size at 1.0. Shrunk to fit beside the exchange down to here, and past it on a second line, never
 * cut. At 12 dp a 23-letter index option symbol (BANKNIFTY30DEC2552000CE) fits on one line beside
 * its exchange on a 320 dp phone at the OS font's 1.3, and a 24-letter one (the longest an NSE
 * stock option's runs to) at 1.0; at 1.3 the estimate puts the 24-letter one on a second line,
 * though a device draws it on one.
 */
const SYMBOL_LEAST_DP = 12

/** The overlay line's colours for one look: literal copies of the board's values. */
export type ChartOverlayLook = {
  /** Back's chevron, the symbol, and the price and change on a flat day. */
  text: string
  /** The exchange. */
  text3: string
  /** The price and change on a day up. */
  profit: string
  /** The price and change on a day down; the LIVE plate and its edge (see above). */
  loss: string
  /** LIVE's word. */
  onFill: string
  /** ANALYZE's word and its dashed edge. */
  accent: string
  /** ANALYZE's plate. */
  accentSoft: string
  /** The One-tap chip's plate: the warning soft plate, or the warning fill in Live light (see above). */
  oneTapPlate: string
  /** The One-tap chip's word: the warning colour, or the on-fill colour in Live light. */
  oneTapInk: string
}

// Read from the Paper file "OpenAlgo Mobile v3": board "Chart / Live light" (a6TR; line a6TW) and
// "Chart / Live dark" (a6TJ; line a6TP), with the ChartOverlayLine component's tones (CaEN), the
// ModePlate's (CaU) and the Tag's warning tones (CaT).
const CHART_OVERLAY_LIGHT: ChartOverlayLook = {
  text: '#0f0f0f',
  text3: '#6e6e6e',
  profit: '#007a34',
  loss: '#cd1622',
  onFill: '#ffffff',
  accent: '#c003a0',
  accentSoft: '#ffe6f7',
  // the Tag's solid warning form: the board's soft one (#976200 on #fbeec9) reads 4.47:1
  oneTapPlate: '#976200',
  oneTapInk: '#ffffff',
}

const CHART_OVERLAY_DARK: ChartOverlayLook = {
  text: '#f3f3f3',
  text3: '#828282',
  profit: '#3ddf7d',
  loss: '#ff5e5e',
  onFill: '#0a0a0a',
  accent: '#f94ad3',
  accentSoft: '#401035',
  oneTapPlate: '#3a2c01',
  oneTapInk: '#f9c635',
}

/** The overlay line's colours for one look (Live light or Live dark). */
export function chartOverlayLook(scheme: Scheme): ChartOverlayLook {
  return scheme === 'dark' ? CHART_OVERLAY_DARK : CHART_OVERLAY_LIGHT
}

/** The price's and the change's colour: green up, red down, the text colour when flat. */
export function changeInk(sign: number, look: ChartOverlayLook): string {
  return sign > 0 ? look.profit : sign < 0 ? look.loss : look.text
}

/**
 * The mode plate's colours: LIVE red (the loss fill, its word on-fill: the Badge's danger tone, as
 * StatusBadges draws LIVE), ANALYZE on the accent soft plate.
 */
export function modePlate(
  mode: 'live' | 'analyze',
  look: ChartOverlayLook,
): { plate: string; edge: string; edgeStyle: 'solid' | 'dashed'; ink: string } {
  return mode === 'live'
    ? { plate: look.loss, edge: look.loss, edgeStyle: 'solid', ink: look.onFill }
    : { plate: look.accentSoft, edge: look.accent, edgeStyle: 'dashed', ink: look.accent }
}

/**
 * The symbol on a head row `headWidth` dp wide (Back's column and the exchange included) at the OS
 * font scale `fontScale`: 16 on its 24 line when it fits beside the exchange, else as large as
 * fits, never under 12 dp drawn; one that does not fit at 12 dp takes a second line (see
 * fitMonoWhole). The size and line height are in sp, as the style takes them.
 */
export function overlaySymbolFit(
  symbol: string,
  exchange: string,
  headWidth: number,
  fontScale: number,
) {
  const scale = drawnScale(fontScale, MAX_SCALE)
  const room = headWidth - HEAD_INDENT - EXCHANGE_GAP - monoWidth(exchange, EXCHANGE_SIZE * scale)
  return fitMonoWhole({
    text: symbol,
    room,
    base: SYMBOL_SIZE,
    line: SYMBOL_LINE,
    floor: SYMBOL_LEAST_DP / scale,
    scale,
  })
}

export function ChartOverlay(p: {
  inst: Inst
  /** The live quote and the chips; off for an expired or unknown contract. */
  priced: boolean
  mode: 'live' | 'analyze' | 'unknown'
  /** The product a one-tap order goes in on this chart; null while one-tap is off. */
  oneTap: Product | null
  /** The connection badges (StatusBadges without the mode, which the line shows). */
  badges?: ReactNode
  onBack(): void
  /** The line's height once laid out: the page puts the legend under it. */
  onHeight?(h: number): void
}): JSX.Element {
  const { scheme } = useTheme()
  const look = chartOverlayLook(scheme)
  const { exchange, symbol } = p.inst
  const { onHeight } = p
  const onLayout = onHeight
    ? (e: LayoutChangeEvent) => onHeight(e.nativeEvent.layout.height)
    : undefined
  // the head row's width once laid out; before, the window's less the line's own insets (the
  // chart spans the window)
  const win = useWindowDimensions()
  const [headWidth, setHeadWidth] = useState<number | null>(null)
  const symbolFit = overlaySymbolFit(
    symbol,
    exchange,
    headWidth ?? win.width - WRAP_RIGHT - INSET,
    win.fontScale,
  )
  return (
    <View testID="chart-overlay" pointerEvents="box-none" onLayout={onLayout} style={styles.wrap}>
      {/* at the first row's start; the info drawn over it takes no touch, so Back still does */}
      <Pressable
        testID="chart-back"
        accessibilityRole="button"
        accessibilityLabel="Back"
        hitSlop={4}
        onPress={p.onBack}
        style={styles.back}
      >
        <Icon name={BACK} size={22} color={look.text} />
      </Pressable>
      <View testID="chart-overlay-info" pointerEvents="none" style={styles.info}>
        <View
          testID="chart-overlay-head"
          onLayout={(e) => setHeadWidth(e.nativeEvent.layout.width)}
          style={styles.head}
        >
          <Text
            testID="chart-overlay-symbol"
            maxFontSizeMultiplier={MAX_SCALE}
            style={[
              styles.symbol,
              { color: look.text, fontSize: symbolFit.size, lineHeight: symbolFit.lineHeight },
            ]}
          >
            {symbol}
          </Text>
          <Text
            variant="caption"
            maxFontSizeMultiplier={MAX_SCALE}
            style={[styles.exchange, { color: look.text3 }]}
          >
            {exchange}
          </Text>
        </View>
        {p.priced ? (
          <View style={styles.row}>
            <Price inst={p.inst} look={look} />
            {p.mode === 'unknown' ? null : (
              <ModeChip testID="chart-mode" mode={p.mode} look={look} />
            )}
            {p.oneTap !== null ? (
              <OneTapChip
                testID="chart-onetap"
                label={isQuoteOnly(exchange) ? 'One-tap' : `One-tap · ${p.oneTap}`}
                look={look}
              />
            ) : null}
            {p.badges}
          </View>
        ) : null}
      </View>
    </View>
  )
}

/** Its own component: a tick re-renders the price, not the screen. */
function Price({ inst, look }: { inst: Inst; look: ChartOverlayLook }) {
  const q = useLiveQuote(inst.exchange, inst.symbol, 2)
  const color = changeInk(signOf(q?.change ?? q?.changePct), look)
  return (
    <>
      <Text
        testID="chart-overlay-price"
        variant="mono"
        maxFontSizeMultiplier={MAX_SCALE}
        style={[styles.ltp, { color }]}
      >
        {fmtPrice(q?.ltp)}
      </Text>
      <Text variant="mono" maxFontSizeMultiplier={MAX_SCALE} style={[styles.change, { color }]}>
        {`${fmtSigned(q?.change)} (${fmtPct(q?.changePct)})`}
      </Text>
    </>
  )
}

/**
 * The mode as the board's plate, with its id on the label (so a flow reads the id and the text
 * from one node, as ModeBadge does) and the line's font bound.
 */
function ModeChip(p: { mode: 'live' | 'analyze'; look: ChartOverlayLook; testID: string }) {
  const m = modePlate(p.mode, p.look)
  return (
    <View
      style={[
        styles.plate,
        { backgroundColor: m.plate, borderColor: m.edge, borderStyle: m.edgeStyle },
      ]}
    >
      <Text
        testID={p.testID}
        variant="caption"
        maxFontSizeMultiplier={MAX_SCALE}
        style={[styles.modeLabel, { color: m.ink }]}
      >
        {MODE_LABEL[p.mode]}
      </Text>
    </View>
  )
}

/** One-tap as the board's warning tag, its id on the label and the line's font bound. */
function OneTapChip(p: { label: string; look: ChartOverlayLook; testID: string }) {
  return (
    <View style={[styles.plate, styles.tag, { backgroundColor: p.look.oneTapPlate }]}>
      <Text
        testID={p.testID}
        variant="caption"
        maxFontSizeMultiplier={MAX_SCALE}
        style={[styles.tagLabel, { color: p.look.oneTapInk }]}
      >
        {p.label}
      </Text>
    </View>
  )
}

const BACK_SIZE = 44
/** The board's line starts 4 dp in; Back's 44 dp target sits 2 dp out so it centres on the board's 40. */
const INSET = 2
/** The page's own controls at the right, which the line leaves clear. */
const WRAP_RIGHT = 56
/** The head row's start before the symbol: Back's column. */
const HEAD_INDENT = BACK_SIZE + INSET

const styles = StyleSheet.create({
  // the board's line: as wide as the chart less 56 dp at the right (the page's own controls)
  wrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: WRAP_RIGHT,
    paddingLeft: INSET,
    paddingTop: INSET,
  },
  // Back: a 44 dp target (48 with the slop, ux-bar G4), its chevron centred 24 dp in and down
  back: {
    position: 'absolute',
    top: INSET,
    left: INSET,
    minWidth: BACK_SIZE,
    minHeight: BACK_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: { minWidth: 0 },
  // the first row beside Back: the symbol 48 dp in (4 + 40 + 4 on the board), centred on Back
  head: {
    minHeight: BACK_SIZE,
    paddingLeft: HEAD_INDENT,
    flexDirection: 'row',
    alignItems: 'center',
  },
  // the second row 16 dp in (4 + 12 on the board), 8 dp between its parts; it starts where the
  // board's does, under Back's 40
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    paddingLeft: 14,
  },
  // its size and line are overlaySymbolFit's (16 on 24 when it fits); on one line the line stays
  // 24 high as it shrinks
  symbol: {
    fontFamily: MONO_FONT,
    fontSize: SYMBOL_SIZE,
    lineHeight: SYMBOL_LINE,
    fontWeight: '600',
    flexShrink: 1,
  },
  // the board's 4 dp gap and the exchange's own 4 dp
  exchange: {
    fontFamily: MONO_FONT,
    fontSize: EXCHANGE_SIZE,
    lineHeight: 16,
    paddingLeft: EXCHANGE_GAP,
  },
  ltp: {
    fontFamily: MONO_FONT,
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  change: {
    fontFamily: MONO_FONT,
    fontSize: 12,
    lineHeight: 16,
    fontVariant: ['tabular-nums'],
  },
  // the board's ModePlate (size 20) and Tag: 20 high (it grows with the OS font), 6 at the sides,
  // radius 4, a 1 dp edge
  plate: {
    minHeight: 20,
    paddingHorizontal: 6,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // the Tag's edge is there, transparent
  tag: { borderColor: 'transparent' },
  // 0.06 em of 12
  modeLabel: {
    fontFamily: MONO_FONT,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: 0.72,
  },
  // the Tag's sans form (mono off)
  tagLabel: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
})
