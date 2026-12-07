import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { AccessibilityInfo, Platform } from 'react-native'
import { SafeAreaInsetsContext } from 'react-native-safe-area-context'
import {
  ACTION_TOAST_MS,
  LONG_TOAST_MS,
  SNACKBAR_CLEARANCE,
  TOAST_MS,
  ToastHost,
  toast,
} from './Toast'

beforeEach(() => jest.useFakeTimers())
afterEach(() => jest.useRealTimers())

describe('Toast', () => {
  test('shows one line for 2 s, then goes', async () => {
    await render(<ToastHost />)
    expect(screen.queryByTestId('toast')).toBeNull()
    await act(async () => toast('Added ITC to Watchlist'))
    expect(screen.getByTestId('toast')).toHaveTextContent('Added ITC to Watchlist')
    await act(async () => jest.advanceTimersByTime(TOAST_MS - 1))
    expect(screen.getByTestId('toast')).toBeOnTheScreen()
    await act(async () => jest.advanceTimersByTime(1))
    expect(screen.queryByTestId('toast')).toBeNull()
  })

  test('a newer toast replaces the text and restarts the 2 s', async () => {
    await render(<ToastHost />)
    await act(async () => toast('first'))
    await act(async () => jest.advanceTimersByTime(1500))
    await act(async () => toast('second'))
    await act(async () => jest.advanceTimersByTime(1500))
    expect(screen.getByTestId('toast')).toHaveTextContent('second')
    await act(async () => jest.advanceTimersByTime(500))
    expect(screen.queryByTestId('toast')).toBeNull()
  })

  test('a long message stays 4 s and wraps rather than being cut to one line', async () => {
    await render(<ToastHost />)
    const long = 'Close may have gone through: checking positions. This can take a while.'
    await act(async () => toast(long))
    expect(screen.getByText(long).props.numberOfLines).toBeGreaterThan(1)
    await act(async () => jest.advanceTimersByTime(LONG_TOAST_MS - 1))
    expect(screen.getByTestId('toast')).toBeOnTheScreen()
    await act(async () => jest.advanceTimersByTime(1))
    expect(screen.queryByTestId('toast')).toBeNull()
  })

  // A link refused at a cold start toasts before the unlock prompt is answered (+native-intent).
  test('a held host (the app is locked) keeps the toast, then shows it for its full time', async () => {
    const view = await render(<ToastHost hold />)
    await act(async () => toast('Orders cannot open from here'))
    await act(async () => jest.advanceTimersByTime(TOAST_MS * 5))
    expect(screen.queryByTestId('toast')).toBeNull()
    await view.rerender(<ToastHost hold={false} />)
    expect(screen.getByTestId('toast')).toHaveTextContent('Orders cannot open from here')
    await act(async () => jest.advanceTimersByTime(TOAST_MS - 1))
    expect(screen.getByTestId('toast')).toBeOnTheScreen()
    await act(async () => jest.advanceTimersByTime(1))
    expect(screen.queryByTestId('toast')).toBeNull()
  })

  test('VoiceOver hears it: iOS announces each toast, Android reads the live region', async () => {
    const say = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => {})
    try {
      const os = jest.replaceProperty(Platform, 'OS', 'ios')
      toast('Position is closed')
      expect(say).toHaveBeenCalledWith('Position is closed')
      os.replaceValue('android')
      toast('Order cancelled')
      expect(say).not.toHaveBeenCalledWith('Order cancelled')
    } finally {
      jest.restoreAllMocks()
    }
  })

  // UX review 2026-12-07: a removed watchlist row is undone from here, as a snackbar
  describe('with an action (a snackbar)', () => {
    test('shows its button for 5 s; a press runs it once and closes the toast', async () => {
      const undo = jest.fn()
      await render(<ToastHost />)
      await act(async () => toast('Removed TCS from Watchlist', { label: 'Undo', onPress: undo }))
      const button = screen.getByRole('button', { name: 'Undo' })
      expect(screen.getByTestId('toast')).toHaveTextContent('Removed TCS from WatchlistUndo')
      // a 44 dp target
      expect(button).toHaveStyle({ minHeight: 44, minWidth: 44 })
      await act(async () => jest.advanceTimersByTime(TOAST_MS))
      expect(screen.getByTestId('toast')).toBeOnTheScreen()
      await fireEvent.press(button)
      expect(undo).toHaveBeenCalledTimes(1)
      expect(screen.queryByTestId('toast')).toBeNull()
    })

    test('it goes by itself after ACTION_TOAST_MS without running the action', async () => {
      const undo = jest.fn()
      await render(<ToastHost />)
      await act(async () => toast('Removed TCS', { label: 'Undo', onPress: undo }))
      await act(async () => jest.advanceTimersByTime(ACTION_TOAST_MS - 1))
      expect(screen.getByTestId('toast')).toBeOnTheScreen()
      await act(async () => jest.advanceTimersByTime(1))
      expect(screen.queryByTestId('toast')).toBeNull()
      expect(undo).not.toHaveBeenCalled()
    })

    test('a toast after it drops its action: the button cannot act on the newer message', async () => {
      await render(<ToastHost />)
      await act(async () => toast('Removed TCS', { label: 'Undo', onPress: jest.fn() }))
      await act(async () => toast('Could not save your lists. Try again.'))
      expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
    })

    test('it sits above a bottom tab bar and the safe area, so no tab is under it', async () => {
      await render(
        <SafeAreaInsetsContext.Provider value={{ top: 0, right: 0, bottom: 24, left: 0 }}>
          <ToastHost />
        </SafeAreaInsetsContext.Provider>,
      )
      await act(async () => toast('Removed TCS', { label: 'Undo', onPress: jest.fn() }))
      expect(screen.getByTestId('toast-wrap')).toHaveStyle({ bottom: SNACKBAR_CLEARANCE + 24 })
      // a plain toast stays where it was
      await act(async () => toast('Added ITC to Watchlist'))
      expect(screen.getByTestId('toast-wrap')).toHaveStyle({ bottom: 48 })
    })

    test('the bar takes touches only on its button: the rest of the screen stays usable', async () => {
      await render(<ToastHost />)
      await act(async () => toast('Removed TCS', { label: 'Undo', onPress: jest.fn() }))
      expect(screen.getByTestId('toast-wrap').props.pointerEvents).toBe('box-none')
    })
  })
})
