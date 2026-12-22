// Onboarding's first screen on a new install (owner decision 2026-11-28): what the app is and is
// not, before the server step. "I understand" keeps the ack in prefs; the route then goes on to
// the server step and never shows this again (app/(onboarding)/index.tsx).
// Restyled to the Paper board "Before you start" (both looks, a6LU light and a6LO dark): a 56 px
// mark on 32 px top padding, a 30 px title on 36 px, three 16 px bullets on 24 px with 6 px dots, and
// one full-width "I understand" button in the footer. Colours come from the theme (src/ui/v3-tokens.ts)
// only. The lines are the same copy as Help's (DisclosureLines), laid out here for the board.
import { ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { BrandMark } from '~/ui/BrandMark'
import { Button } from '~/ui/Button'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { DISCLOSURE_ACK, DISCLOSURE_LINES, DISCLOSURE_TITLE } from '../copy'

export function DisclosureScreen({ onAck }: { onAck: () => void }) {
  const insets = useSafeAreaInsets()
  const { c } = useTheme()
  return (
    <View
      testID="disclosure"
      style={[styles.fill, { paddingTop: insets.top, backgroundColor: c.background }]}
    >
      <ScrollView contentContainerStyle={styles.body}>
        {/* Decorative: the lines below name OpenAlgo. */}
        <View style={styles.markRow}>
          <BrandMark testID="disclosure-mark" size={56} decorative />
        </View>
        <Text variant="title" accessibilityRole="header" style={styles.title}>
          {DISCLOSURE_TITLE}
        </Text>
        <View style={styles.lines}>
          {DISCLOSURE_LINES.map((line) => (
            <View key={line} style={styles.line}>
              <View
                testID="disclosure-dot"
                style={[styles.dot, { backgroundColor: c.mutedForeground }]}
              />
              <Text style={styles.text}>{line}</Text>
            </View>
          ))}
        </View>
      </ScrollView>
      {/* The one action, in thumb reach above the home indicator (ux-bar G13). The board's footer
          keeps 8 px under the button and a 20 px gesture inset; the device inset wins when larger. */}
      <View style={[styles.footer, { paddingBottom: 8 + Math.max(insets.bottom, 20) }]}>
        <Button testID="disclosure-ack" title={DISCLOSURE_ACK} onPress={onAck} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  body: { paddingTop: 32, paddingBottom: 16, paddingHorizontal: 16, gap: 16 },
  markRow: { alignItems: 'center', paddingBottom: 8 },
  // Paper: 30 px on 36 px, weight 600, tracking -0.02em, centred
  title: {
    fontSize: 30,
    lineHeight: 36,
    fontWeight: '600',
    letterSpacing: -0.6,
    textAlign: 'center',
  },
  lines: { paddingTop: 8, gap: 16 },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  // Paper: a 6 px dot, 9 px down from the top of the 24 px line
  dot: { width: 6, height: 6, borderRadius: 3, marginTop: 9, flexShrink: 0 },
  text: { flex: 1, minWidth: 0, fontSize: 16, lineHeight: 24 },
  footer: { paddingHorizontal: 16, paddingTop: 12 },
})
