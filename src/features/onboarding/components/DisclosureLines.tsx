// The disclosure's three lines (copy.ts), as onboarding's first screen and Help both show them.
import { StyleSheet, View } from 'react-native'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { DISCLOSURE_LINES } from '../copy'

export function DisclosureLines() {
  const { c } = useTheme()
  return (
    <View style={styles.lines}>
      {DISCLOSURE_LINES.map((line) => (
        <View key={line} style={styles.line}>
          <View style={[styles.dot, { backgroundColor: c.mutedForeground }]} />
          <Text style={styles.text}>{line}</Text>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  lines: { gap: 12 },
  line: { flexDirection: 'row', gap: 10 },
  // centred on the first line of 15 sp text (its line height is about 20)
  dot: { width: 6, height: 6, borderRadius: 3, marginTop: 8 },
  text: { flex: 1, minWidth: 0, lineHeight: 22 },
})
