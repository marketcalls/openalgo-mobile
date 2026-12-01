// What the chart has to say, in flow between the chart and the bar (0.3.0 global constraints,
// Layout): the broker banner, the polling note, a LIVE surprise, the Semi-Auto banners, a write's
// outcome, and the chart setup line until More holds it. Nothing here covers the plot.
import type { JSX, ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'

export function ChartNotices(p: { children: ReactNode }): JSX.Element {
  return (
    <View testID="chart-notices" style={styles.wrap}>
      {p.children}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { flexShrink: 0 },
})
