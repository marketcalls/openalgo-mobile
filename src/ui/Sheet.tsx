import { type ReactNode, useContext } from 'react'
import { Modal, Platform, Pressable, StyleSheet, View } from 'react-native'
import { SafeAreaInsetsContext } from 'react-native-safe-area-context'
import { useTheme } from './theme'

/** The card's padding on every side, in dp. */
export const SHEET_PAD = 16
const PAD = SHEET_PAD

/**
 * A page sheet on iOS; on Android a card at the bottom over a dimmed backdrop. Its content ends
 * above the bottom safe area (the gesture bar, the home indicator). While it is not
 * `dismissible` (a write on its way), the backdrop and Android's back do nothing; an iOS page
 * sheet is never swiped away (the Modal's allowSwipeDismissal is off).
 */
export function Sheet({
  visible,
  onClose,
  dismissible = true,
  children,
}: {
  visible: boolean
  onClose: () => void
  dismissible?: boolean
  children?: ReactNode
}) {
  const { c } = useTheme()
  // read without the throwing hook, so a sheet renders without a provider (tests) as if insetless
  const bottom = PAD + (useContext(SafeAreaInsetsContext)?.bottom ?? 0)
  const ios = Platform.OS === 'ios'
  const close = dismissible ? onClose : noop
  return (
    <Modal
      visible={visible}
      onRequestClose={close}
      animationType="slide"
      presentationStyle={ios ? 'pageSheet' : undefined}
      transparent={!ios}
      onDismiss={onClose}
    >
      {ios ? (
        <View
          testID="sheet-card"
          style={[styles.page, { backgroundColor: c.background, paddingBottom: bottom }]}
        >
          {children}
        </View>
      ) : (
        <View style={styles.backdrop}>
          <Pressable
            testID="sheet-backdrop"
            accessibilityLabel="Close"
            style={StyleSheet.absoluteFill}
            onPress={close}
          />
          <View
            testID="sheet-card"
            style={[styles.card, { backgroundColor: c.card, paddingBottom: bottom }]}
          >
            {children}
          </View>
        </View>
      )}
    </Modal>
  )
}

const noop = () => {}

const styles = StyleSheet.create({
  page: { flex: 1, padding: PAD },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#00000080' },
  card: { borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: PAD, maxHeight: '90%' },
})
