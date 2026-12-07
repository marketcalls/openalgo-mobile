// A sheet over a dimmed backdrop that rests at snap points, each a share of the height. Only the
// header drags, so a drag in the body (a depth ladder, a list) scrolls the body instead. Screen
// readers and Maestro cannot drag: the handle is a button and the backdrop closes (RF 5). While
// it is not `dismissible` (an order on its way) nothing closes it: not the backdrop, not a drag
// down (it springs back), not the screen reader's escape, and not a close begun before: if it
// stops being dismissible while it slides out, it springs back and onClose never runs. A footer
// (a form's one action) stays pinned below the scrolling body, above the safe area. A sheet may ask
// its first snap point to show at least so much of its body (`minFirstBody`): it grows to, up to
// three quarters of the height, and moves with it while it rests there.
import { type ReactNode, type Ref, useContext, useEffect, useRef, useState } from 'react'
import {
  type LayoutChangeEvent,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native'
import {
  GestureDetector,
  GestureHandlerRootView,
  usePanGesture,
} from 'react-native-gesture-handler'
import Animated, {
  SnappySpringConfig,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { type EdgeInsets, SafeAreaInsetsContext } from 'react-native-safe-area-context'
import { scheduleOnRN } from 'react-native-worklets'
import { SHEET_CLOSE_MS, sheetOffsets, snapIndexFor } from './sheetMath'
import { useTheme } from './theme'
import { useReduceMotionRef } from './useReduceMotion'

const NO_INSETS: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 }
const HALF_AND_FULL = [0.5, 1] as const
/** The share of the height the first snap point grows to at most for `minFirstBody`. */
export const FIRST_SNAP_MAX = 0.75

type Props = {
  testID: string
  /** Shares of the height the sheet rests at, smallest first. */
  snapPoints?: readonly number[]
  /** The snap point it opens at. */
  initial?: number
  /**
   * Called once the sheet has slid down, if it is still `dismissible` then: the owner removes it
   * (a route goes back). The latest one is called, not the one of the render the close began in.
   */
  onClose(): void
  onSnap?(index: number): void
  /** The drag area, under the handle. */
  header: ReactNode
  /** A tap on the body reaches its row while the keyboard is up (a search field in the header). */
  persistTaps?: boolean
  /**
   * False while a write is on its way: the backdrop, a drag and the escape leave it open, and a
   * close already sliding out springs back.
   */
  dismissible?: boolean
  /**
   * False: the body is a plain view of the height the snap point shows below the header, for
   * content that scrolls itself and pins its own footer (a basket's review).
   */
  bodyScrolls?: boolean
  /** Pinned below the body, outside its scroll, over the bottom safe area (ux-bar ARB-T1). */
  footer?: ReactNode
  /** The scrolling body, for content that brings a focused field into view. */
  bodyRef?: Ref<ScrollViewInstance>
  /** The scrolling body's height as laid out (what shows of it above the footer). */
  onBodyLayout?(height: number): void
  /** The scrolling body's offset as it scrolls. */
  onBodyScroll?(offsetY: number): void
  /**
   * How much of the body (dp, below the header and above the footer) the first snap point shows
   * at least: it grows to show it, never past FIRST_SNAP_MAX of the height nor the next point.
   */
  minFirstBody?: number
  /** What the snap point in use shows of the body, above the footer, as it changes. */
  onBodySpace?(height: number): void
  children: ReactNode
}

export function BottomSheet({
  testID,
  snapPoints = HALF_AND_FULL,
  initial = 0,
  onClose,
  onSnap,
  header,
  persistTaps = false,
  dismissible = true,
  bodyScrolls = true,
  footer,
  bodyRef,
  onBodyLayout,
  onBodyScroll,
  minFirstBody,
  onBodySpace,
  children,
}: Props) {
  const { c } = useTheme()
  const { height: windowHeight } = useWindowDimensions()
  // Read without the throwing hook, so a sheet renders without a provider (tests) as if insetless.
  const insets = useContext(SafeAreaInsetsContext) ?? NO_INSETS
  const [boxHeight, setBoxHeight] = useState<number | null>(null)
  const [headerHeight, setHeaderHeight] = useState(0)
  const [footerHeight, setFooterHeight] = useState(0)
  const [index, setIndex] = useState(initial)
  // The panel runs from below the status bar to the bottom; snap points are shares of that.
  const height = (boxHeight ?? windowHeight) - insets.top
  const pinned = footer ? footerHeight : 0
  /** The snap points at panel height `h`, the first grown to show `minFirstBody` of the body. */
  const pointsFor = (h: number): readonly number[] => {
    const [first = 1, ...rest] = snapPoints
    if (minFirstBody === undefined || h <= 0) return snapPoints
    const cap = Math.max(first, Math.min(FIRST_SNAP_MAX, rest[0] ?? 1))
    const fitted = Math.min(cap, Math.max(first, (headerHeight + pinned + minFirstBody) / h))
    return fitted === first ? snapPoints : [fitted, ...rest]
  }
  const points = pointsFor(height)
  const offsets = sheetOffsets(points, height)
  const offsetOf = (i: number) => offsets[i] ?? 0
  const top = Math.min(...offsets)

  const y = useSharedValue(offsetOf(initial))
  const start = useSharedValue(0)
  const dragging = useSharedValue(false)
  const closing = useRef(false)
  const closeTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const reduceMotion = useReduceMotionRef()
  // read when a release or a press lands, which may come from an earlier render's gesture
  const canClose = useRef(dismissible)
  canClose.current = dismissible

  useEffect(() => () => clearTimeout(closeTimer.current), [])

  // The first snap point grew or shrank (`minFirstBody`, or the header or footer it adds to
  // changed): a sheet resting there moves with it, unless a drag or a close has it. A new height
  // is the box layout's to place.
  const firstShare = points[0] ?? 1
  const firstAt = offsetOf(0)
  const placedShare = useRef(firstShare)
  useEffect(() => {
    if (placedShare.current === firstShare) return
    placedShare.current = firstShare
    if (index !== 0 || closing.current || dragging.value) return
    y.value = reduceMotion.current ? firstAt : withSpring(firstAt, SnappySpringConfig)
  }, [firstShare, firstAt, index, y, dragging, reduceMotion])

  function snapTo(i: number) {
    if (closing.current) return
    y.value = reduceMotion.current ? offsetOf(i) : withSpring(offsetOf(i), SnappySpringConfig)
    setIndex(i)
    onSnap?.(i)
  }

  /**
   * The slide down has ended: the owner's `onClose` as it is now, never the one of the render the
   * close began in. A write that went on its way meanwhile (a confirm tapped while the panel slid
   * out) keeps the sheet instead: it springs back to where it rested, and onClose never runs.
   */
  const slidOut = useRef(() => {})
  slidOut.current = () => {
    if (canClose.current) {
      onClose()
      return
    }
    closing.current = false
    snapTo(index)
  }

  // onClose runs from a JS timer, never from the animation's callback, so fake timers decide it.
  function close() {
    if (closing.current || !canClose.current) return
    closing.current = true
    if (reduceMotion.current) {
      y.value = height
      onClose()
      return
    }
    y.value = withTiming(height, { duration: SHEET_CLOSE_MS })
    closeTimer.current = setTimeout(() => slidOut.current(), SHEET_CLOSE_MS)
  }

  function release(at: number, vy: number) {
    const to = snapIndexFor(at, vy, offsets)
    if (to !== 'close') snapTo(to)
    else if (canClose.current) close()
    else snapTo(index)
  }

  const pan = usePanGesture({
    testID: `${testID}-pan`,
    activeOffsetY: [-10, 10],
    onActivate: () => {
      dragging.value = true
      start.value = y.value
    },
    onUpdate: (e) => {
      y.value = Math.max(top, start.value + e.translationY)
    },
    onDeactivate: (e) => {
      dragging.value = false
      scheduleOnRN(release, y.value, e.velocityY)
    },
  })

  const slide = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }))

  function onBoxLayout(e: LayoutChangeEvent) {
    const box = e.nativeEvent.layout.height
    setBoxHeight(box)
    const h = box - insets.top
    if (!closing.current) y.value = sheetOffsets(pointsFor(h), h)[index] ?? 0
  }

  const last = snapPoints.length - 1
  /** What the snap point shows below the header (and above the footer). */
  const bodyHeight = Math.max(0, height * (points[index] ?? 1) - headerHeight - pinned)
  const tellSpace = useRef(onBodySpace)
  tellSpace.current = onBodySpace
  useEffect(() => {
    tellSpace.current?.(bodyHeight)
  }, [bodyHeight])
  /** The safe area goes under the footer when there is one, else under the body. */
  const bodyInset = footer ? 0 : insets.bottom
  return (
    <GestureHandlerRootView
      testID={testID}
      style={styles.root}
      onLayout={onBoxLayout}
      accessibilityViewIsModal
      onAccessibilityEscape={close}
    >
      <Pressable
        testID={`${testID}-backdrop`}
        accessibilityRole="button"
        accessibilityLabel="Close"
        style={[StyleSheet.absoluteFill, styles.backdrop]}
        onPress={close}
      />
      <Animated.View
        testID={`${testID}-panel`}
        style={[styles.panel, { top: insets.top, height, backgroundColor: c.card }, slide]}
      >
        <GestureDetector gesture={pan}>
          <View
            testID={`${testID}-header`}
            onLayout={(e) => setHeaderHeight(e.nativeEvent.layout.height)}
          >
            <Pressable
              testID={`${testID}-handle`}
              accessibilityRole="button"
              accessibilityLabel={index === 0 ? 'Expand' : 'Collapse'}
              hitSlop={8}
              style={styles.handle}
              onPress={() => snapTo(index === 0 ? last : 0)}
            >
              <View style={[styles.grip, { backgroundColor: c.ring }]} />
            </Pressable>
            {header}
          </View>
        </GestureDetector>
        {bodyScrolls ? (
          <ScrollView
            ref={bodyRef}
            testID={`${testID}-body`}
            style={{ maxHeight: bodyHeight }}
            contentContainerStyle={{ paddingBottom: bodyInset }}
            keyboardShouldPersistTaps={persistTaps ? 'handled' : 'never'}
            onLayout={onBodyLayout && ((e) => onBodyLayout(e.nativeEvent.layout.height))}
            onScroll={onBodyScroll && ((e) => onBodyScroll(e.nativeEvent.contentOffset.y))}
            scrollEventThrottle={onBodyScroll ? 16 : undefined}
          >
            {children}
          </ScrollView>
        ) : (
          <View testID={`${testID}-body`} style={{ height: bodyHeight, paddingBottom: bodyInset }}>
            {children}
          </View>
        )}
        {footer ? (
          <View
            testID={`${testID}-footer`}
            onLayout={(e) => setFooterHeight(e.nativeEvent.layout.height)}
            style={{ paddingBottom: insets.bottom }}
          >
            {footer}
          </View>
        ) : null}
      </Animated.View>
    </GestureHandlerRootView>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  backdrop: { backgroundColor: '#00000080' },
  panel: {
    position: 'absolute',
    left: 0,
    right: 0,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    overflow: 'hidden',
  },
  handle: { alignItems: 'center', paddingVertical: 12 },
  grip: { width: 36, height: 4, borderRadius: 2 },
})
