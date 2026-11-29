// The note's sheet (chart sync design 12.4): why the chart looks as it does, the studies this phone
// left out and why, and the instruments whose drawings stayed on the web. A bottom sheet over the
// chart (ux-bar G12): the backdrop, Close and Android's back close it, and its body scrolls.
import { useEffect, useRef } from 'react'
import { BackHandler, Pressable, StyleSheet, View } from 'react-native'
import { BottomSheet } from '~/ui/BottomSheet'
import { Text } from '~/ui/Text'
import { type DroppedRow, SETUP_COPY } from '../hooks/useChartSetupNote'

export function ChartSetupSheet(p: {
  rows: readonly DroppedRow[]
  left: string | null
  onClose: () => void
}) {
  const close = useRef(p.onClose)
  close.current = p.onClose
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      close.current()
      return true
    })
    return () => sub.remove()
  }, [])
  return (
    <View style={StyleSheet.absoluteFill}>
      <BottomSheet
        testID="chart-setup-sheet"
        onClose={p.onClose}
        header={
          <View style={styles.head}>
            <Text variant="heading" style={styles.title} numberOfLines={1}>
              {SETUP_COPY.title}
            </Text>
            <Pressable
              testID="chart-setup-sheet-close"
              accessibilityRole="button"
              accessibilityLabel={SETUP_COPY.close}
              onPress={p.onClose}
              style={styles.close}
            >
              <Text style={styles.closeLabel}>{SETUP_COPY.close}</Text>
            </Pressable>
          </View>
        }
      >
        <View style={styles.body}>
          <Text>{SETUP_COPY.explain}</Text>
          {p.rows.length > 0 ? (
            <View style={styles.group}>
              <Text variant="caption" tone="muted">
                {SETUP_COPY.droppedTitle}
              </Text>
              {p.rows.map((r) => (
                <Text key={r.key} testID="chart-setup-dropped">
                  {r.text}
                </Text>
              ))}
            </View>
          ) : null}
          {p.left !== null ? <Text testID="chart-setup-left">{p.left}</Text> : null}
        </View>
      </BottomSheet>
    </View>
  )
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 4 },
  title: { flex: 1, minWidth: 0 },
  close: { minHeight: 44, minWidth: 44, paddingHorizontal: 8, justifyContent: 'center' },
  closeLabel: { fontWeight: '600' },
  body: { paddingHorizontal: 16, paddingBottom: 16, gap: 16 },
  group: { gap: 8 },
})
