// Onboarding's first screen on a new install (owner decision 2026-11-28): what the app is and is
// not, before the server step. "I understand" keeps the ack in prefs; the route then goes on to
// the server step and never shows this again (app/(onboarding)/index.tsx).
import { ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { BrandMark } from '~/ui/BrandMark'
import { Button } from '~/ui/Button'
import { Text } from '~/ui/Text'
import { DisclosureLines } from '../components/DisclosureLines'
import { DISCLOSURE_ACK, DISCLOSURE_TITLE } from '../copy'

export function DisclosureScreen({ onAck }: { onAck: () => void }) {
  const insets = useSafeAreaInsets()
  return (
    <View testID="disclosure" style={[styles.fill, { paddingTop: insets.top }]}>
      <ScrollView contentContainerStyle={styles.body}>
        {/* Decorative: the lines below name OpenAlgo. */}
        <BrandMark testID="disclosure-mark" size={56} decorative style={styles.mark} />
        <Text variant="title" accessibilityRole="header">
          {DISCLOSURE_TITLE}
        </Text>
        <DisclosureLines />
      </ScrollView>
      {/* The one action, in thumb reach above the home indicator (ux-bar G13). */}
      <View style={[styles.footer, { paddingBottom: 16 + insets.bottom }]}>
        <Button testID="disclosure-ack" title={DISCLOSURE_ACK} onPress={onAck} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  body: { padding: 16, gap: 20 },
  mark: { alignSelf: 'center', marginTop: 24, marginBottom: 8 },
  footer: { paddingHorizontal: 16, paddingTop: 8 },
})
