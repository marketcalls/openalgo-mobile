import { StyleSheet, View } from 'react-native'
import { Text } from './Text'
import { useTheme } from './theme'

export type Tone = 'neutral' | 'warning' | 'danger' | 'analyze'

/** Background and text colours for a tone, shared by Badge and Banner. */
export function useToneColors(tone: Tone): { bg: string; fg: string } {
  const { c, status, analyzer } = useTheme()
  switch (tone) {
    case 'warning':
      return { bg: status.warning, fg: status.onWarning }
    case 'danger':
      return { bg: c.destructive, fg: '#ffffff' }
    case 'analyze':
      return { bg: analyzer.primary, fg: analyzer.primaryForeground }
    default:
      return { bg: c.muted, fg: c.mutedForeground }
  }
}

/**
 * `maxFontSizeMultiplier` bounds how far the OS font grows the label, for a badge in a dense line
 * (the chart's overlay, ux-bar G9); unset, it grows as any text does.
 */
export function Badge({
  label,
  tone,
  testID,
  maxFontSizeMultiplier,
}: {
  label: string
  tone: Tone
  testID?: string
  maxFontSizeMultiplier?: number
}) {
  const { bg, fg } = useToneColors(tone)
  return (
    <View testID={testID} style={[styles.badge, { backgroundColor: bg }]}>
      <Text
        variant="caption"
        maxFontSizeMultiplier={maxFontSizeMultiplier}
        style={[styles.label, { color: fg }]}
      >
        {label}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  badge: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  label: { fontWeight: '700' },
})
