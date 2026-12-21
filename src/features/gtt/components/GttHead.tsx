// The GTT ticket's head: what the sheet does (Create GTT, or Modify GTT) and its close button.
// The contract shows under it, with the form. The look is the board's Head: the title in the
// sans heading, the close in the secondary text, one hairline under.
import { Pressable, StyleSheet, View } from 'react-native'
import { Icon, type IconName } from '~/ui/Icon'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { gttTicketLook } from './GttForm'

const CLOSE: IconName = { ios: 'xmark', android: 'close' }

export function GttHead({ title, onClose }: { title: string; onClose: () => void }) {
  const { scheme } = useTheme()
  const v = gttTicketLook(scheme)
  return (
    <View testID="gtt-head" style={[styles.head, { borderBottomColor: v.line }]}>
      <Text
        testID="gtt-title"
        variant="heading"
        style={[styles.title, { color: v.text }]}
        numberOfLines={1}
      >
        {title}
      </Text>
      <Pressable
        testID="gtt-close"
        accessibilityRole="button"
        accessibilityLabel="Close"
        onPress={onClose}
        style={styles.close}
      >
        <Icon name={CLOSE} size={20} color={v.text2} />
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
    borderBottomWidth: 1,
  },
  title: { flex: 1, fontSize: 18, lineHeight: 28 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
})
