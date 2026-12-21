import { ActivityIndicator, Pressable, StyleSheet } from 'react-native'
import { tapLight } from '~/core/platform/haptics'
import { Text } from './Text'
import { type Scheme, useTheme, withAlpha } from './theme'
import { tokens } from './v3-tokens'

export type ButtonVariant = 'primary' | 'secondary' | 'destructive' | 'buy' | 'sell'

/**
 * A disabled button dims its fill and its label (UX re-score 2026-12-07): at half opacity a BUY
 * over the dark sheet still read as a live button. The fill drops to 12% of its colour over what
 * is behind it (a secondary keeps its own grey fill, already quiet) and the label takes the muted
 * text colour (text 3), in both looks. The label stays legible, 3:1 at least on its dimmed fill
 * over the canvas, the surface, the raised grey and the overlay, as 0.5.1 held it: the quarter
 * fill v3's darker text 3 had in dark took it to 2.2:1 on a primary and 2.85:1 on a SELL on the
 * overlay, and light's half opacity left white on a half blue BUY at 2.3:1. At 12% the least is
 * 3.35:1 (a dark primary on the overlay) and 3.61:1 in light (a primary on the canvas). The label
 * sits 3.46:1 or more from the live one's, and a solid fill keeps under a third of its live
 * contrast with the ground, so it stays plainly off. A loading button is not disabled: it keeps
 * its live colours at half opacity.
 */
export function buttonOffLook(scheme: Scheme): { fillAlpha: number; label: string } {
  return { fillAlpha: 0.12, label: tokens[scheme].mutedForeground }
}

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
  const dimmed = disabled && !loading
  const off = buttonOffLook(scheme)
  const fill = dimmed && variant !== 'secondary' ? withAlpha(colors.bg, off.fillAlpha) : colors.bg
  const fg = dimmed ? off.label : colors.fg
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
