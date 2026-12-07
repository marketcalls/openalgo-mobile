// An empty book (Orders, GTT): an icon, one line saying what shows there, and the next step, so
// an empty tab is never one bold line alone.
import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { Icon, type IconName } from '~/ui/Icon'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'

export function BookEmpty(p: {
  testID: string
  icon: IconName
  title: string
  body: string
  /** The next step: a button, with any note it needs. */
  children?: ReactNode
}) {
  const { c } = useTheme()
  return (
    <View testID={p.testID} style={styles.wrap}>
      <View style={[styles.badge, { backgroundColor: c.muted }]}>
        <Icon testID={`${p.testID}-icon`} name={p.icon} size={28} color={c.mutedForeground} />
      </View>
      <Text variant="heading" style={styles.center}>
        {p.title}
      </Text>
      <Text tone="muted" style={styles.center}>
        {p.body}
      </Text>
      {p.children ? <View style={styles.next}>{p.children}</View> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 10, paddingHorizontal: 32, paddingVertical: 32 },
  badge: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: { textAlign: 'center' },
  next: { alignSelf: 'stretch', gap: 8, marginTop: 6 },
})
