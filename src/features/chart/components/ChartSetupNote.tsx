// The quiet line under the chart header (chart sync design 12.4): where the chart's setup comes
// from, one muted caption line with an ellipsis. A tap opens the sheet where the line has one; no
// line offers a sign-in. Targets are 44 dp (ux-bar G4) without taking more of the chart's height
// than a caption: a 36 dp row with 4 dp of slop each way.
import { Pressable, StyleSheet, View } from 'react-native'
import { Text } from '~/ui/Text'
import type { SetupLine } from '../hooks/useChartSetupNote'

/** The line grows with the OS font only this far (ux-bar G9). */
const MAX_SCALE = 1.3
const SLOP = { top: 4, bottom: 4, left: 0, right: 0 }

export function ChartSetupNote(p: { line: SetupLine | null; onSheet: () => void }) {
  const { line } = p
  if (!line) return null
  const tap = line.tap === 'sheet' ? p.onSheet : undefined
  return (
    <View style={styles.row}>
      <Pressable
        testID="chart-setup-note"
        accessibilityRole={tap ? 'button' : 'text'}
        accessibilityLabel={line.text}
        disabled={!tap}
        hitSlop={SLOP}
        onPress={tap}
        style={styles.line}
      >
        <Text variant="caption" tone="muted" numberOfLines={1} maxFontSizeMultiplier={MAX_SCALE}>
          {line.text}
        </Text>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 },
  line: { flex: 1, minWidth: 0, minHeight: 36, justifyContent: 'center' },
})
