// The chart's floating bar (0.3.0 design 2.3, 8.8): `[symbol · interval] [Draw] [Indicators] |
// [BUY] [SELL] [More]`, a pill in its own strip under the chart (ruling V-R2). BUY and SELL are
// 0.2.0's, moved from the chart page: a tap is the page's trade intent, with its 120 ms guard
// shared by both sides, and they show only on a ready page for an instrument that takes orders
// (RF 3). The divider keeps them apart from the chart's own controls (anti-goal 1). On a narrow
// screen or a large font Draw, Indicators and More are icons with their names; BUY and SELL keep
// their words, the symbol truncates, and nothing scrolls sideways. A control whose handler is
// absent is text (the symbol, the interval) or left out (Draw, More). The symbol and the interval
// read as they show (a flow matches the interval's words), Draw, Indicators and More by name. The
// symbol opens symbol search for this chart, whose pick the chart shows in place (design 8.5).
import { type JSX, useRef } from 'react'
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native'
import { intervalLabel } from '~/market/chart/intervalSheet'
import { Icon, type IconName } from '~/ui/Icon'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { barCompact, ORDER_COOLDOWN_MS } from '../model/bar'

/** The bar's words grow with the OS font only this far (ux-bar G9). */
const MAX_SCALE = 1.3
/** A 40 dp control reaches 44 dp with this either side (ux-bar G4). */
const SLOP = { top: 2, bottom: 2, left: 2, right: 2 }
const NO_INTERVAL = '—'
/** What the symbol does, after its name: it reads as it shows. */
export const SYMBOL_HINT = 'Search for another symbol for this chart'

const DRAW: IconName = { ios: 'pencil.and.outline', android: 'draw' }
const INDICATORS: IconName = { ios: 'function', android: 'function' }
const MORE: IconName = { ios: 'ellipsis', android: 'more_horiz' }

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
  const { c, trade } = useTheme()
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
      style={styles.symbol}
    >
      {p.symbol}
    </Text>
  )
  const intervalText = (
    <Text
      testID={p.onInterval ? undefined : 'chart-bar-interval'}
      numberOfLines={1}
      maxFontSizeMultiplier={MAX_SCALE}
      style={[styles.interval, { color: c.mutedForeground }]}
    >
      {interval}
    </Text>
  )

  return (
    <View
      testID="chart-bar"
      style={[styles.bar, { backgroundColor: c.card, borderColor: c.border }]}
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
        compact={compact}
        disabled={!p.ready}
        onPress={p.onIndicators}
      />
      {tradeShown ? (
        <>
          <View
            testID="chart-bar-divider"
            style={[styles.divider, { backgroundColor: c.border }]}
          />
          <Pressable
            testID="chart-bar-buy"
            accessibilityRole="button"
            accessibilityLabel="Buy"
            hitSlop={SLOP}
            onPress={() => tap('BUY')}
            style={[styles.side, { backgroundColor: trade.buy }]}
          >
            <Text
              maxFontSizeMultiplier={MAX_SCALE}
              numberOfLines={1}
              style={[styles.sideLabel, { color: trade.onBuy }]}
            >
              BUY
            </Text>
          </Pressable>
          <Pressable
            testID="chart-bar-sell"
            accessibilityRole="button"
            accessibilityLabel="Sell"
            hitSlop={SLOP}
            onPress={() => tap('SELL')}
            style={[styles.side, { backgroundColor: trade.sell }]}
          >
            <Text
              maxFontSizeMultiplier={MAX_SCALE}
              numberOfLines={1}
              style={[styles.sideLabel, { color: trade.onSell }]}
            >
              SELL
            </Text>
          </Pressable>
        </>
      ) : null}
      {p.onMore ? (
        <Control
          testID="chart-bar-more"
          label="More"
          icon={MORE}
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
  compact: boolean
  selected?: boolean
  disabled?: boolean
  onPress(): void
}) {
  const { c } = useTheme()
  const disabled = p.disabled === true
  const color = p.selected ? c.primaryForeground : c.foreground
  return (
    <Pressable
      testID={p.testID}
      accessibilityRole="button"
      accessibilityLabel={p.label}
      accessibilityState={{ disabled, selected: p.selected === true }}
      disabled={disabled}
      hitSlop={SLOP}
      onPress={p.onPress}
      style={[
        styles.control,
        p.selected ? { backgroundColor: c.primary } : null,
        disabled ? styles.disabled : null,
      ]}
    >
      {p.compact ? (
        <Icon name={p.icon} size={20} color={color} />
      ) : (
        <Text maxFontSizeMultiplier={MAX_SCALE} numberOfLines={1} style={[styles.word, { color }]}>
          {p.label}
        </Text>
      )}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    padding: 2,
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
  },
  title: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', paddingLeft: 10 },
  titlePart: { flexShrink: 1, minWidth: 0, minHeight: 44, justifyContent: 'center' },
  intervalPart: { minHeight: 44, justifyContent: 'center', paddingLeft: 6, paddingRight: 4 },
  symbol: { fontSize: 14, fontWeight: '700' },
  interval: { fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
  control: {
    minWidth: 40,
    minHeight: 44,
    paddingHorizontal: 8,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  word: { fontSize: 13, fontWeight: '600' },
  disabled: { opacity: 0.4 },
  divider: { width: 1, height: 24, marginHorizontal: 4 },
  side: {
    minWidth: 56,
    minHeight: 44,
    paddingHorizontal: 10,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sideLabel: { fontSize: 14, fontWeight: '700' },
})
