// Edit mode's controls for one row: move it up or down within its group, move it to another
// group, or remove it. `EditButton` is the 44 pt control the group headers and the list sheet use
// too; each draws a system icon (never a text arrow), and its label says what it does.
import { Pressable, StyleSheet, View, type ViewStyle } from 'react-native'
import { Icon, type IconName } from '~/ui/Icon'
import { useTheme } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'

export const UP: IconName = { ios: 'arrow.up', android: 'arrow_upward' }
export const DOWN: IconName = { ios: 'arrow.down', android: 'arrow_downward' }
const REGROUP: IconName = { ios: 'folder', android: 'drive_file_move' }
const REMOVE: IconName = { ios: 'trash', android: 'delete' }

export function EditControls(p: {
  /** `EX-SYM`, the row's testID suffix. */
  id: string
  symbol: string
  first: boolean
  last: boolean
  onUp: () => void
  onDown: () => void
  onRemove: () => void
  /** Offers to move the row to a group; absent while the list has no group. */
  onRegroup?: () => void
}) {
  return (
    <View style={styles.row}>
      <EditButton
        testID={`wl-up-${p.id}`}
        icon={UP}
        label={`Move ${p.symbol} up`}
        disabled={p.first}
        onPress={p.onUp}
      />
      <EditButton
        testID={`wl-down-${p.id}`}
        icon={DOWN}
        label={`Move ${p.symbol} down`}
        disabled={p.last}
        onPress={p.onDown}
      />
      {p.onRegroup ? (
        <EditButton
          testID={`wl-regroup-${p.id}`}
          icon={REGROUP}
          label={`Move ${p.symbol} to a group`}
          onPress={p.onRegroup}
        />
      ) : null}
      <EditButton
        testID={`wl-remove-${p.id}`}
        icon={REMOVE}
        label={`Remove ${p.symbol}`}
        danger
        onPress={p.onRemove}
      />
    </View>
  )
}

/** A square control showing an icon, labelled for screen readers. */
export function EditButton(p: {
  testID: string
  label: string
  icon: IconName
  disabled?: boolean
  danger?: boolean
  style?: ViewStyle
  onPress: () => void
}) {
  const { c, scheme } = useTheme()
  // v3 board (Watchlist / Live dark, Edit): the reorder control is muted text (text 3) and the
  // remove control is the loss colour, both drawn without a fill.
  const color = p.danger ? c.destructive : tokens.roles[scheme].text3
  return (
    <Pressable
      testID={p.testID}
      accessibilityRole="button"
      accessibilityLabel={p.label}
      accessibilityState={{ disabled: p.disabled === true }}
      disabled={p.disabled}
      onPress={p.onPress}
      style={[styles.control, p.style, p.disabled && styles.off]}
    >
      <Icon testID={`${p.testID}-icon`} name={p.icon} size={20} color={color} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  control: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  off: { opacity: 0.3 },
})
