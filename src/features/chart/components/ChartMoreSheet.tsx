// The More sheet (0.3.0 design 2.3, 8.7): a bottom sheet from the bar's More. It holds the page's
// chart types (the current one marked), the widget's own panels (Settings, Objects, Go to date),
// Market depth where the instrument has one, and the chart setup line (chart sync) as its last
// row. A pick closes the sheet first and then acts: the widget's dialogs open inside the WebView
// and must not open under the sheet.
import { type JSX, type ReactNode, useEffect, useRef } from 'react'
import { BackHandler, Pressable, StyleSheet, View } from 'react-native'
import type { ChartTypeChoice } from '~/dom/bridge/protocol'
import { BottomSheet } from '~/ui/BottomSheet'
import { Icon, type IconName } from '~/ui/Icon'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import type { SetupLine } from '../hooks/useChartSetupNote'
import { ChartSetupNote } from './ChartSetupNote'

const MAX_SCALE = 1.3
const SNAPS = [0.6, 1] as const
const CHECK: IconName = { ios: 'checkmark', android: 'check' }

export function ChartMoreSheet(p: {
  chartTypes: readonly ChartTypeChoice[]
  chartType: string | null
  depth: boolean
  setupLine: SetupLine | null
  onChartType(id: string): void
  onPanel(panel: 'settings' | 'objects' | 'dateNavigation'): void
  onDepth(): void
  onSetupLine(): void
  onClose(): void
  /** Bar replay (0.5.0); without it there is no row. */
  onReplay?(): void
}): JSX.Element {
  const { c } = useTheme()
  const close = useRef(p.onClose)
  close.current = p.onClose
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      close.current()
      return true
    })
    return () => sub.remove()
  }, [])
  /** Closes the sheet, then acts. */
  const pick = (act: () => void) => () => {
    p.onClose()
    act()
  }
  const row = (
    testID: string,
    label: string,
    onPress: () => void,
    selected?: boolean,
  ): ReactNode => (
    <Pressable
      key={testID}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={selected === undefined ? undefined : { selected }}
      onPress={onPress}
      style={styles.row}
    >
      <Text maxFontSizeMultiplier={MAX_SCALE} numberOfLines={1} style={styles.name}>
        {label}
      </Text>
      {selected === true ? <Icon name={CHECK} size={18} color={c.primary} /> : null}
    </Pressable>
  )
  return (
    <View style={StyleSheet.absoluteFill}>
      <BottomSheet
        testID="chart-more-sheet"
        snapPoints={SNAPS}
        onClose={p.onClose}
        header={
          <Text variant="title" maxFontSizeMultiplier={MAX_SCALE} style={styles.title}>
            More
          </Text>
        }
      >
        <View style={styles.body}>
          {p.chartTypes.length > 0 ? (
            <>
              <Text variant="caption" tone="muted" style={styles.section}>
                Chart type
              </Text>
              {p.chartTypes.map((t) =>
                row(
                  `chart-more-type-${t.id.toUpperCase()}`,
                  t.label,
                  pick(() => p.onChartType(t.id)),
                  p.chartType === t.id,
                ),
              )}
            </>
          ) : null}
          <Text variant="caption" tone="muted" style={styles.section}>
            Chart
          </Text>
          {row(
            'chart-more-settings',
            'Settings',
            pick(() => p.onPanel('settings')),
          )}
          {row(
            'chart-more-objects',
            'Objects',
            pick(() => p.onPanel('objects')),
          )}
          {row(
            'chart-more-goto',
            'Go to date',
            pick(() => p.onPanel('dateNavigation')),
          )}
          {p.onReplay ? row('chart-more-replay', 'Bar replay', pick(p.onReplay)) : null}
          {p.depth ? row('chart-more-depth', 'Market depth', pick(p.onDepth)) : null}
          <ChartSetupNote line={p.setupLine} onSheet={pick(p.onSetupLine)} />
        </View>
      </BottomSheet>
    </View>
  )
}

const styles = StyleSheet.create({
  title: { paddingHorizontal: 16, paddingBottom: 8 },
  body: { paddingBottom: 16 },
  section: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    paddingHorizontal: 16,
    gap: 12,
  },
  name: { flex: 1, minWidth: 0 },
})
