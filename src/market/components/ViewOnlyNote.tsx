// The reason beside the order controls a view-only phone cannot use (`useViewOnly`): never a dead
// button without one. It shows only while the sign-in is view only, in the "View only" badge's
// warning colours.
import { StyleSheet, View } from 'react-native'
import { useToneColors } from '~/ui/Badge'
import { Text } from '~/ui/Text'
import { useViewOnly, VIEW_ONLY_REASON } from '../tradeAccess'

export function ViewOnlyNote({ testID = 'view-only-note' }: { testID?: string }) {
  const viewOnly = useViewOnly()
  const { bg, fg } = useToneColors('warning')
  if (!viewOnly) return null
  return (
    <View style={[styles.box, { backgroundColor: bg }]}>
      <Text testID={testID} variant="caption" style={[styles.text, { color: fg }]}>
        {VIEW_ONLY_REASON}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  box: { borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
  text: { fontWeight: '600' },
})
