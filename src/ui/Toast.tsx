// A short message at the bottom for two seconds (four for a long one). `toast` can be called from
// anywhere; the host mounted once in the app shell shows it. A new toast replaces the one on
// screen. A screen reader hears each one: TalkBack through the live region, VoiceOver, which
// ignores live regions, through `announce`. With an action it is a snackbar: its button (Undo)
// stays five seconds, and a press runs it once and closes it. It sits above a bottom tab bar, so
// for those five seconds no tab is under it.
import { useContext, useEffect } from 'react'
import { AccessibilityInfo, Platform, Pressable, StyleSheet, View } from 'react-native'
import { SafeAreaInsetsContext } from 'react-native-safe-area-context'
import { create } from 'zustand'
import { Text } from './Text'
import { useTheme } from './theme'

export const TOAST_MS = 2000
/** A message longer than one short line stays this long, so it can be read. */
export const LONG_TOAST_MS = 4000
/** A toast with an action stays long enough to reach for it. */
export const ACTION_TOAST_MS = 5000
/** A snackbar's height over the bottom safe area: clear of an 80 dp bottom tab bar. */
export const SNACKBAR_CLEARANCE = 88

export type ToastAction = { label: string; onPress: () => void }

const toastMs = (text: string, action: ToastAction | null) =>
  action ? ACTION_TOAST_MS : text.length > 48 ? LONG_TOAST_MS : TOAST_MS

type ToastState = { id: number; text: string | null; action: ToastAction | null }

const useToastStore = create<ToastState>(() => ({ id: 0, text: null, action: null }))

/**
 * Reads `text` out on iOS, where VoiceOver ignores `accessibilityLiveRegion`; Android's TalkBack
 * reads the live region, so announcing there too would say it twice.
 */
export function announce(text: string): void {
  if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(text)
}

export function toast(text: string, action?: ToastAction): void {
  useToastStore.setState((s) => ({ id: s.id + 1, text, action: action ?? null }))
  announce(text)
}

const close = () => useToastStore.setState({ text: null, action: null })

/**
 * `hold` (the app is locked) keeps a toast off screen with its timer stopped, so one that came
 * under the lock, such as a refused link's at a cold start, shows for its full time after.
 */
export function ToastHost({ hold = false }: { hold?: boolean }) {
  const { id, text, action } = useToastStore()
  const { c } = useTheme()
  // read without the throwing hook: a host without a provider (tests) is insetless
  const inset = useContext(SafeAreaInsetsContext)?.bottom ?? 0
  // biome-ignore lint/correctness/useExhaustiveDependencies: `id` restarts the timer for a new toast
  useEffect(() => {
    if (text === null || hold) return
    const t = setTimeout(close, toastMs(text, action))
    return () => clearTimeout(t)
  }, [id, text, action, hold])
  if (text === null || hold) return null
  return (
    <View
      testID="toast-wrap"
      pointerEvents={action ? 'box-none' : 'none'}
      style={[styles.wrap, action && { bottom: SNACKBAR_CLEARANCE + inset }]}
    >
      <View
        testID="toast"
        accessibilityLiveRegion="polite"
        style={[styles.pill, action && styles.bar, { backgroundColor: c.foreground }]}
      >
        <Text numberOfLines={4} style={[{ color: c.background }, action && styles.barText]}>
          {text}
        </Text>
        {action ? (
          <Pressable
            testID="toast-action"
            accessibilityRole="button"
            accessibilityLabel={action.label}
            hitSlop={4}
            onPress={() => {
              close()
              action.onPress()
            }}
            style={styles.action}
          >
            <Text style={[styles.actionText, { color: c.background }]}>{action.label}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 16, right: 16, bottom: 48, alignItems: 'center' },
  pill: { borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10, maxWidth: '100%' },
  // a snackbar: the message, then its action at the end
  bar: {
    alignSelf: 'stretch',
    borderRadius: 8,
    paddingVertical: 0,
    paddingRight: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  barText: { flex: 1, paddingVertical: 12 },
  action: { minHeight: 44, minWidth: 44, paddingHorizontal: 12, justifyContent: 'center' },
  actionText: { fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
})
