// The thin line over the plot's top-left (0.3.0 design 2.2), in place of 0.2.0's header band:
// Back, the instrument, its last price and the day's change in the colour of the change's sign,
// and the facts that stand for a review before a one-tap order (design 7.10): the server's mode
// once it is known (preflight conflict 7), and One-tap while it is on, with the product it sends
// here (One-tap trading's for the segment, as useOneTap places it). The chip only shows: One-tap
// is switched where 0.2.0 switches it (design 8.7). Only Back takes a touch: a pan, a long press
// or a pinch that starts on the text or a chip is the chart's (RF 2). Market depth is in More.
import type { JSX, ReactNode } from 'react'
import { type LayoutChangeEvent, Pressable, StyleSheet, View } from 'react-native'
import { useLiveQuote } from '~/core/realtime/useLive'
import type { Inst } from '~/dom/bridge/protocol'
import { isQuoteOnly } from '~/market/instruments/exchanges'
import { MODE_LABEL } from '~/market/orders/confirmWrite'
import type { Product } from '~/market/types'
import { type Tone, useToneColors } from '~/ui/Badge'
import { fmtPct, fmtPrice, fmtSigned, signOf } from '~/ui/format'
import { Icon, type IconName } from '~/ui/Icon'
import { Text, type TextTone } from '~/ui/Text'
import { useTheme } from '~/ui/theme'

const BACK: IconName = { ios: 'chevron.left', android: 'arrow_back' }
/** The line's words grow with the OS font only this far (ux-bar G9): its badges' too. */
export const OVERLAY_MAX_SCALE = 1.3
const MAX_SCALE = OVERLAY_MAX_SCALE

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
  const { c } = useTheme()
  const { exchange, symbol } = p.inst
  const { onHeight } = p
  const onLayout = onHeight
    ? (e: LayoutChangeEvent) => onHeight(e.nativeEvent.layout.height)
    : undefined
  return (
    <View testID="chart-overlay" pointerEvents="box-none" onLayout={onLayout} style={styles.wrap}>
      <Pressable
        testID="chart-back"
        accessibilityRole="button"
        accessibilityLabel="Back"
        hitSlop={4}
        onPress={p.onBack}
        style={styles.back}
      >
        <Icon name={BACK} size={22} color={c.foreground} />
      </Pressable>
      <View testID="chart-overlay-info" pointerEvents="none" style={styles.info}>
        <View style={styles.row}>
          <Text
            testID="chart-overlay-symbol"
            numberOfLines={1}
            maxFontSizeMultiplier={MAX_SCALE}
            style={styles.symbol}
          >
            {symbol}
          </Text>
          <Text variant="caption" tone="muted" maxFontSizeMultiplier={MAX_SCALE}>
            {exchange}
          </Text>
        </View>
        {p.priced ? (
          <View style={styles.row}>
            <Price inst={p.inst} />
            {p.mode === 'unknown' ? null : (
              <Chip
                testID="chart-mode"
                label={MODE_LABEL[p.mode]}
                tone={p.mode === 'live' ? 'danger' : 'analyze'}
              />
            )}
            {p.oneTap !== null ? (
              <Chip
                testID="chart-onetap"
                label={isQuoteOnly(exchange) ? 'One-tap' : `One-tap · ${p.oneTap}`}
                tone="warning"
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
function Price({ inst }: { inst: Inst }) {
  const q = useLiveQuote(inst.exchange, inst.symbol, 2)
  const sign = signOf(q?.change ?? q?.changePct)
  const tone: TextTone = sign > 0 ? 'profit' : sign < 0 ? 'loss' : 'default'
  return (
    <>
      <Text
        testID="chart-overlay-price"
        variant="mono"
        tone={tone}
        maxFontSizeMultiplier={MAX_SCALE}
        style={styles.ltp}
      >
        {fmtPrice(q?.ltp)}
      </Text>
      <Text
        variant="mono"
        tone={sign === 0 ? 'muted' : tone}
        maxFontSizeMultiplier={MAX_SCALE}
        style={styles.change}
      >
        {`${fmtSigned(q?.change)} (${fmtPct(q?.changePct)})`}
      </Text>
    </>
  )
}

/**
 * A small chip, as a Badge, with its id on the label (so a flow reads the id and the text from
 * one node, as ModeBadge does) and the line's font bound.
 */
function Chip({ label, tone, testID }: { label: string; tone: Tone; testID: string }) {
  const { bg, fg } = useToneColors(tone)
  return (
    <View style={[styles.chip, { backgroundColor: bg }]}>
      <Text
        testID={testID}
        variant="caption"
        maxFontSizeMultiplier={MAX_SCALE}
        style={[styles.chipLabel, { color: fg }]}
      >
        {label}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 56,
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingLeft: 2,
    paddingTop: 2,
  },
  back: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  info: { flexShrink: 1, minWidth: 0, paddingTop: 4, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 6, rowGap: 2 },
  symbol: { fontSize: 15, fontWeight: '700', flexShrink: 1 },
  ltp: { fontSize: 13, fontWeight: '700' },
  change: { fontSize: 12 },
  chip: { borderRadius: 999, paddingHorizontal: 6, paddingVertical: 1 },
  chipLabel: { fontSize: 11, fontWeight: '700' },
})
