// The GTT ticket's head: what the sheet does (Create GTT, or Modify GTT) and its close button.
// The contract shows under it, with the form. The look is the board's Head: the title in the
// sans heading (18px, semibold), the close in the secondary text, one hairline under.
// Layout and colours are pinned to the Paper board "GTT ticket / Live dark" and "/ Live light"
// (file "OpenAlgo Mobile v3", boards a6UO and a6UT; the head is layer a6UR.j, the light one a6UW.j).
import { Pressable, StyleSheet, View } from 'react-native'
import { Icon, type IconName } from '~/ui/Icon'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'

const CLOSE: IconName = { ios: 'xmark', android: 'close' }

// The head's colours, literal copies of the board's Live dark and Live light tokens.
const HEAD_DARK = { line: '#1e1e1e', text: '#f3f3f3', text2: '#ababab' } as const
const HEAD_LIGHT = { line: '#e3e3e3', text: '#0f0f0f', text2: '#525252' } as const

/** The GTT head's colours for one look: the hairline under, the title and the close glyph. */
export function gttHeadLook(scheme: Scheme) {
  return scheme === 'dark' ? HEAD_DARK : HEAD_LIGHT
}

export function GttHead({ title, onClose }: { title: string; onClose: () => void }) {
  const { scheme } = useTheme()
  const v = gttHeadLook(scheme)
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
