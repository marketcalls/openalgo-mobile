// What covers a tool page until it is ready (design 7.8): the shape of the tool's screen on the
// theme's background, so opening one never flashes white or a spinner (ux-bar F12-03).
// - option (the default): two control rows, a 2×2 grid of figures, then the chart's block;
// - series (Option Greeks, the straddles): a toolbar, then the chart's block;
// - builder (Strategy Builder): the metrics block, a chip row, the template row, a card;
// - portfolio (Strategy Portfolio): four rows.
// The shape is the view's nativeID (`skeleton-<shape>`), which tests read.
import { type StyleProp, StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native'
import { useTheme } from '~/ui/theme'
import type { SkeletonShape } from '../model'

export function ToolSkeleton({ shape = 'option' }: { shape?: SkeletonShape }) {
  const { c } = useTheme()
  const { height } = useWindowDimensions()
  const fill = { backgroundColor: c.muted }
  const chart = [styles.block, fill, { height: Math.min(500, 0.58 * height) }]
  const chips = (keys: string[], style: StyleProp<ViewStyle> = styles.chip) => (
    <View style={styles.row}>
      {keys.map((k) => (
        <View key={k} style={[style, fill]} />
      ))}
    </View>
  )
  return (
    <View
      testID="tool-skeleton"
      nativeID={`skeleton-${shape}`}
      accessibilityLabel="Loading"
      style={[styles.wrap, { backgroundColor: c.background }]}
    >
      {shape === 'option' ? (
        <>
          <View style={[styles.bar, fill]} />
          <View style={[styles.bar, fill]} />
          {chips(['a', 'b', 'c', 'd'])}
          <View style={chart} />
        </>
      ) : null}
      {shape === 'series' ? (
        <>
          <View style={[styles.bar, fill]} />
          <View style={chart} />
        </>
      ) : null}
      {shape === 'builder' ? (
        <>
          <View style={[styles.metrics, fill]} />
          {chips(['a', 'b', 'c', 'd'], styles.pill)}
          <View style={[styles.bar, fill]} />
          <View style={[styles.card, fill]} />
        </>
      ) : null}
      {shape === 'portfolio'
        ? ['a', 'b', 'c', 'd'].map((k) => <View key={k} style={[styles.listRow, fill]} />)
        : null}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { flex: 1, gap: 12, paddingHorizontal: 16, paddingTop: 8 },
  bar: { height: 44, borderRadius: 8 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexBasis: '47%', flexGrow: 1, height: 36, borderRadius: 6 },
  pill: { width: 72, height: 32, borderRadius: 16 },
  block: { borderRadius: 8 },
  metrics: { height: 96, borderRadius: 8 },
  card: { height: 220, borderRadius: 8 },
  listRow: { height: 64, borderRadius: 8 },
})
