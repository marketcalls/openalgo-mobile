import { ActivityIndicator, Pressable, StyleSheet } from 'react-native'
import { tapLight } from '~/core/platform/haptics'
import { Text } from './Text'
import { useTheme, withAlpha } from './theme'
import { tokens } from './v3-tokens'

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
  // Paper "OpenAlgo Mobile v3" Button: solid fills take their on-fill text; a secondary is raised
  // with a hairline border. Buy is v3 blue and sell v3 orange; destructive is the loss red.
  const roles = tokens.roles[scheme]
  const colors = {
    primary: { bg: c.primary, fg: c.primaryForeground, bd: 'transparent' },
    secondary: { bg: c.secondary, fg: c.secondaryForeground, bd: roles.line },
    destructive: { bg: c.destructive, fg: roles.onFill, bd: 'transparent' },
    buy: { bg: trade.buy, fg: trade.onBuy, bd: 'transparent' },
    sell: { bg: trade.sell, fg: trade.onSell, bd: 'transparent' },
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
      style={[
        styles.button,
        { backgroundColor: fill, borderColor: colors.bd },
        inactive && !dimmed && styles.inactive,
      ]}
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
    borderRadius: 6,
    borderWidth: 1,
    // Paper's 44 size: 16 less the 1px border
    paddingHorizontal: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  inactive: { opacity: 0.5 },
})
