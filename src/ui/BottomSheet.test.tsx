import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { AccessibilityInfo, Text } from 'react-native'
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils'
import { withSpring, withTiming } from 'react-native-reanimated'
import { BottomSheet } from './BottomSheet'
import { SHEET_CLOSE_MS, sheetOffsets, snapIndexFor } from './sheetMath'

// The mock's shared values reset on every render, so a snap is checked by where it sends the panel.
jest.mock('react-native-reanimated', () => {
  const mock = require('react-native-reanimated/mock')
  return { ...mock, withSpring: jest.fn(mock.withSpring), withTiming: jest.fn(mock.withTiming) }
})
const springTo = () => jest.mocked(withSpring).mock.lastCall?.[0]

describe('sheet math', () => {
  test('a snap point is the translateY that shows that share of the height', () => {
    expect(sheetOffsets([0.5, 1], 800)).toEqual([400, 0])
  })

  test('a release snaps to the offset nearest where its fling would carry it', () => {
    expect(snapIndexFor(390, 0, [400, 0])).toBe(0)
    expect(snapIndexFor(100, 0, [400, 0])).toBe(1)
    expect(snapIndexFor(300, -900, [400, 0])).toBe(1)
    expect(snapIndexFor(500, 0, [400, 0])).toBe(0)
  })

  test('a release carried more than SHEET_CLOSE_PX below the lowest offset closes', () => {
    expect(snapIndexFor(400, 1200, [400, 0])).toBe('close')
    expect(snapIndexFor(530, 0, [400, 0])).toBe('close')
  })
})

type Props = Partial<Parameters<typeof BottomSheet>[0]>

async function renderSheet(p: Props = {}) {
  const onClose = jest.fn()
  const onSnap = jest.fn()
  const view = await render(
    <BottomSheet testID="s" header={<Text>H</Text>} onClose={onClose} onSnap={onSnap} {...p}>
      <Text>B</Text>
    </BottomSheet>,
  )
  return { onClose, onSnap, ...view }
}

/** Lays out the sheet's container and its header as the device would. */
async function layOut(height: number, header: number) {
  const layout = (h: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width: 400, height: h } } })
  await fireEvent(screen.getByTestId('s'), 'layout', layout(height))
  await fireEvent(screen.getByTestId('s-header'), 'layout', layout(header))
}

/** Where the panel opens: its translateY as rendered. */
const openedAt = () => {
  const style = [screen.getByTestId('s-panel').props.style].flat(Infinity)
  const transform = style.find((s) => s?.transform)?.transform as { translateY?: number }[]
  return transform.find((t) => 'translateY' in t)?.translateY
}

afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
  jest.clearAllMocks()
})

test('it renders the header and the body', async () => {
  await renderSheet()
  expect(screen.getByText('H')).toBeOnTheScreen()
  expect(screen.getByText('B')).toBeOnTheScreen()
})

test('(RF 5) the handle is a button that toggles half and full height', async () => {
  const { onSnap } = await renderSheet()
  const handle = () => screen.getByTestId('s-handle')
  expect(screen.getByRole('button', { name: 'Expand' })).toBe(handle())

  await fireEvent.press(handle())
  expect(onSnap).toHaveBeenLastCalledWith(1)
  expect(springTo()).toBe(0)
  expect(handle()).toHaveAccessibleName('Collapse')

  await fireEvent.press(handle())
  expect(onSnap).toHaveBeenLastCalledWith(0)
  expect(handle()).toHaveAccessibleName('Expand')
  expect(onSnap).toHaveBeenCalledTimes(2)
})

test('the handle goes to the last snap point and back to the first', async () => {
  const { onSnap } = await renderSheet({ snapPoints: [0.3, 0.6, 1] })
  await fireEvent.press(screen.getByTestId('s-handle'))
  expect(onSnap).toHaveBeenLastCalledWith(2)
  await fireEvent.press(screen.getByTestId('s-handle'))
  expect(onSnap).toHaveBeenLastCalledWith(0)
})

test('a press on the backdrop closes once, after the slide down', async () => {
  jest.useFakeTimers()
  const { onClose } = await renderSheet()
  await layOut(800, 60)
  await fireEvent.press(screen.getByTestId('s-backdrop'))
  await fireEvent.press(screen.getByTestId('s-backdrop'))
  expect(withTiming).toHaveBeenCalledTimes(1)
  expect(withTiming).toHaveBeenCalledWith(800, { duration: SHEET_CLOSE_MS })
  await act(async () => jest.advanceTimersByTime(SHEET_CLOSE_MS - 1))
  expect(onClose).not.toHaveBeenCalled()
  await act(async () => jest.advanceTimersByTime(1))
  expect(onClose).toHaveBeenCalledTimes(1)
})

test('a sheet that is gone before the slide ends never calls onClose', async () => {
  jest.useFakeTimers()
  const { onClose, unmount } = await renderSheet()
  await fireEvent.press(screen.getByTestId('s-backdrop'))
  await unmount()
  await act(async () => jest.advanceTimersByTime(SHEET_CLOSE_MS))
  expect(onClose).not.toHaveBeenCalled()
})

test('under reduce motion a snap and the close are not animated', async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValueOnce(true)
  jest.useFakeTimers()
  const { onClose, onSnap } = await renderSheet()
  await fireEvent.press(screen.getByTestId('s-handle'))
  expect(onSnap).toHaveBeenLastCalledWith(1)
  expect(withSpring).not.toHaveBeenCalled()
  await fireEvent.press(screen.getByTestId('s-backdrop'))
  expect(withTiming).not.toHaveBeenCalled()
  expect(onClose).toHaveBeenCalledTimes(1)
})

test("VoiceOver's escape gesture closes it", async () => {
  jest.useFakeTimers()
  const { onClose } = await renderSheet()
  await fireEvent(screen.getByTestId('s'), 'accessibilityEscape')
  await act(async () => jest.advanceTimersByTime(SHEET_CLOSE_MS))
  expect(onClose).toHaveBeenCalledTimes(1)
})

test('(RF 5) only the header drags: the body is outside the gesture detector', async () => {
  await renderSheet()
  const detectors = screen.root?.queryAll((n) => 'handlerTags' in n.props) ?? []
  expect(detectors).toHaveLength(1)
  const inside = detectors.flatMap((d) => d.queryAll((n) => !!n.props.testID))
  const ids = inside.map((n) => n.props.testID)
  expect(ids).toContain('s-handle')
  expect(ids).not.toContain('s-body')
  expect(screen.getByTestId('s-body')).toBeOnTheScreen()
})

test('the body fits what each snap point shows below the header', async () => {
  await renderSheet()
  await layOut(800, 60)
  expect(screen.getByTestId('s-body')).toHaveStyle({ maxHeight: 340 })
  expect(openedAt()).toBe(400)

  await fireEvent.press(screen.getByTestId('s-handle'))
  expect(screen.getByTestId('s-body')).toHaveStyle({ maxHeight: 740 })
})

test('it opens at the initial snap point', async () => {
  await renderSheet({ initial: 1 })
  await layOut(800, 60)
  expect(screen.getByTestId('s-handle')).toHaveAccessibleName('Collapse')
  expect(openedAt()).toBe(0)
})

describe('a drag on the header', () => {
  const drag = (translationY: number, velocityY: number) =>
    act(async () =>
      fireGestureHandler(getByGestureTestId('s-pan'), [
        { translationY: 0, velocityY: 0 },
        { translationY, velocityY },
        { translationY, velocityY },
      ]),
    )

  test('up past the middle snaps to full height', async () => {
    const { onSnap } = await renderSheet()
    await layOut(800, 60)
    await drag(-300, 0)
    expect(onSnap).toHaveBeenLastCalledWith(1)
    expect(springTo()).toBe(0)
    expect(screen.getByTestId('s-handle')).toHaveAccessibleName('Collapse')
  })

  test('a short drag down springs back to half height', async () => {
    const { onSnap, onClose } = await renderSheet()
    await layOut(800, 60)
    await drag(100, 0)
    expect(onSnap).toHaveBeenLastCalledWith(0)
    expect(springTo()).toBe(400)
    expect(onClose).not.toHaveBeenCalled()
  })

  test('a fling down closes it after the slide', async () => {
    // The release reaches JS in a microtask (scheduleOnRN); only the close's timer is faked.
    jest.useFakeTimers({ doNotFake: ['queueMicrotask'] })
    const { onClose, onSnap } = await renderSheet()
    await layOut(800, 60)
    await drag(40, 1200)
    expect(onSnap).not.toHaveBeenCalled()
    expect(withTiming).toHaveBeenCalledWith(800, { duration: SHEET_CLOSE_MS })
    expect(onClose).not.toHaveBeenCalled()
    await act(async () => jest.advanceTimersByTime(SHEET_CLOSE_MS))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('while not dismissible (an order on its way)', () => {
  const drag = (translationY: number, velocityY: number) =>
    act(async () =>
      fireGestureHandler(getByGestureTestId('s-pan'), [
        { translationY: 0, velocityY: 0 },
        { translationY, velocityY },
        { translationY, velocityY },
      ]),
    )

  test('the backdrop and the escape leave it open', async () => {
    jest.useFakeTimers()
    const { onClose } = await renderSheet({ dismissible: false })
    await layOut(800, 60)
    await fireEvent.press(screen.getByTestId('s-backdrop'))
    await fireEvent(screen.getByTestId('s'), 'accessibilityEscape')
    await act(async () => jest.advanceTimersByTime(SHEET_CLOSE_MS))
    expect(withTiming).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  test('a fling down springs back to where it rested; once dismissible again it closes', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask'] })
    const { onClose, onSnap, rerender } = await renderSheet({ dismissible: false })
    await layOut(800, 60)
    await drag(40, 1200)
    expect(onSnap).toHaveBeenLastCalledWith(0)
    expect(springTo()).toBe(400)
    await act(async () => jest.advanceTimersByTime(SHEET_CLOSE_MS))
    expect(onClose).not.toHaveBeenCalled()

    await rerender(
      <BottomSheet testID="s" header={<Text>H</Text>} onClose={onClose} onSnap={onSnap}>
        <Text>B</Text>
      </BottomSheet>,
    )
    await fireEvent.press(screen.getByTestId('s-backdrop'))
    await act(async () => jest.advanceTimersByTime(SHEET_CLOSE_MS))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  /** The sheet again, as its owner renders it once a write went on its way. */
  const sheet = (p: Props) => (
    <BottomSheet testID="s" header={<Text>H</Text>} onClose={jest.fn()} {...p}>
      <Text>B</Text>
    </BottomSheet>
  )

  test('a backdrop close still sliding out when a write goes springs back; onClose never runs (BR-1)', async () => {
    jest.useFakeTimers()
    const { onClose, onSnap, rerender } = await renderSheet()
    await layOut(800, 60)
    await fireEvent.press(screen.getByTestId('s-backdrop'))
    expect(withTiming).toHaveBeenCalledWith(800, { duration: SHEET_CLOSE_MS })
    await act(async () => jest.advanceTimersByTime(SHEET_CLOSE_MS / 2))
    // a confirm tapped as the panel slides: the owner says it may no longer close
    await rerender(sheet({ onClose, onSnap, dismissible: false }))
    await act(async () => jest.advanceTimersByTime(SHEET_CLOSE_MS))
    expect(onClose).not.toHaveBeenCalled()
    expect(springTo()).toBe(400)
    expect(onSnap).toHaveBeenLastCalledWith(0)
    // it rests open: still inert, and it closes once the write is done
    await fireEvent.press(screen.getByTestId('s-backdrop'))
    await act(async () => jest.advanceTimersByTime(SHEET_CLOSE_MS))
    expect(onClose).not.toHaveBeenCalled()
    await rerender(sheet({ onClose, onSnap }))
    await fireEvent.press(screen.getByTestId('s-backdrop'))
    await act(async () => jest.advanceTimersByTime(SHEET_CLOSE_MS))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  test('a fling-down close still sliding out when a write goes springs back too', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask'] })
    const { onClose, onSnap, rerender } = await renderSheet()
    await layOut(800, 60)
    await drag(40, 1200)
    expect(withTiming).toHaveBeenCalledWith(800, { duration: SHEET_CLOSE_MS })
    await rerender(sheet({ onClose, onSnap, dismissible: false }))
    await act(async () => jest.advanceTimersByTime(SHEET_CLOSE_MS))
    expect(onClose).not.toHaveBeenCalled()
    expect(springTo()).toBe(400)
  })
})

test('the slide down ends in the latest onClose, never the one of the render the close began in', async () => {
  jest.useFakeTimers()
  const { onClose, rerender } = await renderSheet()
  await fireEvent.press(screen.getByTestId('s-backdrop'))
  const latest = jest.fn()
  await rerender(
    <BottomSheet testID="s" header={<Text>H</Text>} onClose={latest}>
      <Text>B</Text>
    </BottomSheet>,
  )
  await act(async () => jest.advanceTimersByTime(SHEET_CLOSE_MS))
  expect(onClose).not.toHaveBeenCalled()
  expect(latest).toHaveBeenCalledTimes(1)
})

test('a body that scrolls itself is a plain view of the height the snap point shows', async () => {
  await renderSheet({ bodyScrolls: false, snapPoints: [1] })
  await layOut(800, 60)
  const body = screen.getByTestId('s-body')
  expect(body.type).toBe('View')
  expect(body).toHaveStyle({ height: 740 })
  expect(screen.getByText('B')).toBeOnTheScreen()
})

test('a footer sits below the scrolling body, padded by the safe area, and the body gives it room (ARB-T1)', async () => {
  const { SafeAreaInsetsContext } = require('react-native-safe-area-context')
  const onClose = jest.fn()
  await render(
    <SafeAreaInsetsContext.Provider value={{ top: 0, bottom: 24, left: 0, right: 0 }}>
      <BottomSheet
        testID="s"
        snapPoints={[1]}
        header={<Text>H</Text>}
        footer={<Text>F</Text>}
        persistTaps
        onClose={onClose}
      >
        <Text>B</Text>
      </BottomSheet>
    </SafeAreaInsetsContext.Provider>,
  )
  await layOut(800, 60)
  const layout = (h: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width: 400, height: h } } })
  await fireEvent(screen.getByTestId('s-footer'), 'layout', layout(100))
  const body = screen.getByTestId('s-body')
  // the footer is outside the scroll; the body ends where it starts
  expect(body).not.toContainElement(screen.getByText('F'))
  expect(body).toHaveStyle({ maxHeight: 640 })
  expect(body.props.keyboardShouldPersistTaps).toBe('handled')
  expect(screen.getByTestId('s-footer')).toHaveStyle({ paddingBottom: 24 })
  expect([body.props.contentContainerStyle].flat()).toContainEqual({ paddingBottom: 0 })
})

test('the scrolling body tells its height as laid out and its offset as it scrolls (ARB-T1)', async () => {
  const onBodyLayout = jest.fn()
  const onBodyScroll = jest.fn()
  await renderSheet({ onBodyLayout, onBodyScroll })
  const body = screen.getByTestId('s-body')
  await fireEvent(body, 'layout', {
    nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 230 } },
  })
  await fireEvent.scroll(body, { nativeEvent: { contentOffset: { x: 0, y: 116 } } })
  expect(onBodyLayout).toHaveBeenCalledWith(230)
  expect(onBodyScroll).toHaveBeenCalledWith(116)
  expect(body.props.scrollEventThrottle).toBe(16)
})

// UX re-score 2026-12-07: the instrument sheet's half height showed its depth's head and no level
describe('minFirstBody', () => {
  test('the first snap point grows to show that much of the body, and back to it from full height', async () => {
    const onBodySpace = jest.fn()
    await renderSheet({ minFirstBody: 500, onBodySpace })
    await layOut(800, 60)
    // (60 + 500) / 800: 0.7 of the height, not half
    expect(screen.getByTestId('s-body')).toHaveStyle({ maxHeight: 500 })
    expect(openedAt()).toBeCloseTo(240, 6)
    expect(onBodySpace).toHaveBeenLastCalledWith(500)
    await fireEvent.press(screen.getByTestId('s-handle'))
    expect(onBodySpace).toHaveBeenLastCalledWith(740)
    await fireEvent.press(screen.getByTestId('s-handle'))
    expect(springTo()).toBeCloseTo(240, 6)
    expect(onBodySpace).toHaveBeenLastCalledWith(500)
  })

  test('never past three quarters of the height; a smaller need keeps the snap point as given', async () => {
    const onBodySpace = jest.fn()
    const { rerender, onClose } = await renderSheet({ minFirstBody: 900, onBodySpace })
    await layOut(800, 60)
    expect(openedAt()).toBe(200)
    expect(onBodySpace).toHaveBeenLastCalledWith(540)
    // the owner's need shrinks while the sheet rests at its first point: it follows
    await rerender(
      <BottomSheet
        testID="s"
        header={<Text>H</Text>}
        onClose={onClose}
        minFirstBody={100}
        onBodySpace={onBodySpace}
      >
        <Text>B</Text>
      </BottomSheet>,
    )
    expect(springTo()).toBe(400)
    expect(onBodySpace).toHaveBeenLastCalledWith(340)
  })
})
