// A row of a list: a title, a line under it, and what sits at its end. `accessory` says where a
// press goes, as Kite's rows do: a chevron to another screen, an external-link icon to the browser
// (a link, which a screen reader is told opens there). `destructive` draws the title red, for an
// action that ends something (signing out); `separated` rules a hairline above it too, to set it
// apart from what is over it.
import type { ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { Icon, type IconName } from './Icon'
import { Text } from './Text'
import { useTheme } from './theme'

const CHEVRON: IconName = { ios: 'chevron.right', android: 'chevron_right' }
const EXTERNAL: IconName = { ios: 'arrow.up.right.square', android: 'open_in_new' }

export function ListRow({
  title,
  subtitle,
  right,
  onPress,
  testID,
  accessory,
  destructive = false,
  separated = false,
  accessibilityHint,
}: {
  title: string
  subtitle?: string
  right?: ReactNode
  onPress?: () => void
  testID?: string
  /** `chevron`: opens another screen; `external`: opens the browser. */
  accessory?: 'chevron' | 'external'
  destructive?: boolean
  separated?: boolean
  accessibilityHint?: string
}) {
  const { c } = useTheme()
  const external = accessory === 'external'
  return (
    <Pressable
      testID={testID}
      accessibilityRole={onPress ? (external ? 'link' : 'button') : undefined}
      accessibilityHint={accessibilityHint ?? (external ? 'Opens in the browser' : undefined)}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        { borderBottomColor: c.border },
        separated && [styles.separated, { borderTopColor: c.border }],
        pressed && { backgroundColor: c.muted },
      ]}
    >
      <View style={styles.main}>
        <Text style={destructive ? [styles.destructive, { color: c.destructive }] : undefined}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="caption" tone="muted">
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right}
      {accessory ? (
        <Icon
          testID={testID ? `${testID}-${accessory}` : undefined}
          name={external ? EXTERNAL : CHEVRON}
          size={external ? 18 : 20}
          color={c.mutedForeground}
        />
      ) : null}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: {
    minHeight: 56,
    paddingHorizontal: 16,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  main: { flex: 1, gap: 2 },
  destructive: { fontWeight: '600' },
  separated: { borderTopWidth: StyleSheet.hairlineWidth },
})
