import { ActivityIndicator, Pressable, StyleSheet } from 'react-native'
import { tapLight } from '~/core/platform/haptics'
import { Text } from './Text'
import { useTheme, withAlpha } from './theme'

export type ButtonVariant = 'primary' | 'secondary' | 'destructive' | 'buy' | 'sell'

/**
 * A disabled button in dark dims its fill and its label (UX re-score 2026-12-07): at half opacity
 * a BUY's green over the dark sheet still read as a live green button. The fill drops to a
 * quarter of its colour (a secondary keeps its own grey fill, already dim) and the label takes the
 * muted text colour. Light keeps half opacity, which reads as disabled on white.
 */
const DARK_OFF_FILL = 0.25

export function Button({
  title,
  onPress,
  variant = 'primary',
  loading = false,
  disabled = false,
  selected,
  testID,
}: {
  title: string
  onPress: () => void
  variant?: ButtonVariant
  loading?: boolean
  disabled?: boolean
  /** One of a set of choices (the theme): tells a screen reader whether it is the chosen one. */
  selected?: boolean
  testID?: string
}) {
  const { c, trade, scheme } = useTheme()
  const colors = {
    primary: { bg: c.primary, fg: c.primaryForeground },
    secondary: { bg: c.secondary, fg: c.secondaryForeground },
    destructive: { bg: c.destructive, fg: '#ffffff' },
    buy: { bg: trade.buy, fg: trade.onBuy },
    sell: { bg: trade.sell, fg: trade.onSell },
  }[variant]
  const inactive = disabled || loading
  const dimmed = disabled && !loading && scheme === 'dark'
  const fill = dimmed && variant !== 'secondary' ? withAlpha(colors.bg, DARK_OFF_FILL) : colors.bg
  const fg = dimmed ? c.mutedForeground : colors.fg
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{
        disabled: inactive,
        busy: loading,
        ...(selected === undefined ? null : { selected }),
      }}
      disabled={inactive}
      onPress={() => {
        if (inactive) return
        tapLight()
        onPress()
      }}
      style={[styles.button, { backgroundColor: fill }, inactive && !dimmed && styles.inactive]}
    >
      {loading ? (
        <ActivityIndicator color={colors.fg} />
      ) : (
        <Text style={[styles.label, { color: fg }]}>{title}</Text>
      )}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    borderRadius: 8,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { fontWeight: '600' },
  inactive: { opacity: 0.5 },
})
