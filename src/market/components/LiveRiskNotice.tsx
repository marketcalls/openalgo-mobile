// The one-time notice before the first LIVE order (market/orders/liveRisk.ts), drawn by the app
// shell over every screen: a bottom sheet over a scrim (ux-bar G12), "I understand" the one
// action (G13) and Cancel below it. A presented sheet (the ticket, modify, GTT) is a view
// controller above the React Native root on iOS, so the notice goes in a window above every
// presented one there (FullWindowOverlay, as the lock cover); Android and the web draw a Modal,
// a window of its own above a held order's Modal. While the app is locked it is never shown, and
// one open when the app locks is cancelled: its order is not sent.
import { type ReactNode, useEffect } from 'react'
import { Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { FullWindowOverlay } from 'react-native-screens'
import { useStore } from 'zustand'
import { Button } from '~/ui/Button'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { LIVE_RISK_COPY, liveRiskOpen, registerLiveRiskHost } from '../orders/liveRisk'

function Layer({ onBack, children }: { onBack: () => void; children: ReactNode }) {
  if (Platform.OS === 'ios') {
    return (
      <FullWindowOverlay unstable_accessibilityContainerViewIsModal>{children}</FullWindowOverlay>
    )
  }
  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onBack}
    >
      {children}
    </Modal>
  )
}

export function LiveRiskNoticeHost({ locked }: { locked: boolean }) {
  const open = useStore(liveRiskOpen, (s) => s.open)
  useEffect(() => registerLiveRiskHost(), [])
  useEffect(() => {
    if (locked) open?.answer(false)
  }, [locked, open])
  if (open === null || locked) return null
  const cancel = () => open.answer(false)
  return (
    <Layer onBack={cancel}>
      <NoticeSheet onAck={() => open.answer(true)} onCancel={cancel} />
    </Layer>
  )
}

function NoticeSheet({ onAck, onCancel }: { onAck: () => void; onCancel: () => void }) {
  const { c } = useTheme()
  const insets = useSafeAreaInsets()
  return (
    <View style={styles.root}>
      <Pressable
        testID="live-risk-backdrop"
        accessibilityRole="button"
        accessibilityLabel={LIVE_RISK_COPY.cancel}
        style={[StyleSheet.absoluteFill, styles.scrim]}
        onPress={onCancel}
      />
      <View
        testID="live-risk-notice"
        accessibilityViewIsModal
        onAccessibilityEscape={onCancel}
        style={[styles.sheet, { backgroundColor: c.card, paddingBottom: 16 + insets.bottom }]}
      >
        <ScrollView contentContainerStyle={styles.body} bounces={false}>
          <Text variant="heading" accessibilityRole="header">
            {LIVE_RISK_COPY.title}
          </Text>
          <Text style={styles.text}>{LIVE_RISK_COPY.body}</Text>
        </ScrollView>
        <View style={styles.actions}>
          <Button testID="live-risk-ack" title={LIVE_RISK_COPY.ack} onPress={onAck} />
          <Button
            testID="live-risk-cancel"
            title={LIVE_RISK_COPY.cancel}
            variant="secondary"
            onPress={onCancel}
          />
        </View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  scrim: { backgroundColor: '#00000080' },
  sheet: {
    maxHeight: '85%',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingTop: 20,
    paddingHorizontal: 16,
    gap: 16,
  },
  body: { gap: 8 },
  text: { lineHeight: 22 },
  actions: { gap: 12 },
})
