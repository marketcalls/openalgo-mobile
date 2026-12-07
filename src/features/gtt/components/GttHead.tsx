// The GTT ticket's head: what the sheet does (Create GTT, or Modify GTT) and its close button.
// The contract shows under it, with the form.
import { Pressable, StyleSheet, View } from 'react-native'
import { Icon, type IconName } from '~/ui/Icon'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'

const CLOSE: IconName = { ios: 'xmark', android: 'close' }

export function GttHead({ title, onClose }: { title: string; onClose: () => void }) {
  const { c } = useTheme()
  return (
    <View testID="gtt-head" style={[styles.head, { borderBottomColor: c.border }]}>
      <Text testID="gtt-title" variant="title" style={styles.title} numberOfLines={1}>
        {title}
      </Text>
      <Pressable
        testID="gtt-close"
        accessibilityRole="button"
        accessibilityLabel="Close"
        onPress={onClose}
        style={styles.close}
      >
        <Icon name={CLOSE} size={22} />
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 16,
    paddingRight: 4,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: { flex: 1, fontSize: 20 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
})
