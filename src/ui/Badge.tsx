import { StyleSheet, View } from 'react-native'
import { Text } from './Text'
import { type Theme, useTheme } from './theme'
import { tokens } from './v3-tokens'

export type Tone = 'neutral' | 'warning' | 'danger' | 'analyze'

/**
 * Background and text colours for a tone in one theme. Danger is the loss red with the v3 on-fill
 * word (white in Live light, near black in Live dark, as on the v3 solid loss Tag): LIVE is drawn
 * in it on every screen, and a white word on Live dark's red read 2.99:1.
 */
export function toneColors(tone: Tone, theme: Theme): { bg: string; fg: string } {
  const { c, status, analyzer } = theme
  switch (tone) {
    case 'warning':
      return { bg: status.warning, fg: status.onWarning }
    case 'danger':
      return { bg: c.destructive, fg: tokens.roles[theme.scheme].onFill }
    case 'analyze':
      return { bg: analyzer.primary, fg: analyzer.primaryForeground }
    default:
      return { bg: c.muted, fg: c.mutedForeground }
  }
}

/** Background and text colours for a tone, shared by Badge and Banner. */
export function useToneColors(tone: Tone): { bg: string; fg: string } {
  return toneColors(tone, useTheme())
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
