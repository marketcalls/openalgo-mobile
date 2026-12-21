// Bar replay's native side (0.5.0): the transport, the speed sheet and the date jump.
import { fireEvent, render, screen } from '@testing-library/react-native'
import type { ChartReplayState } from '~/dom/bridge/protocol'
import { ReplayBar, replayTime, speedLabel } from './components/ReplayBar'
import { istTime, ReplayJumpSheet, ReplaySpeedSheet } from './components/ReplaySheets'

const utc = (iso: string) => Date.parse(iso) / 1000
/** 07 Dec 2026, 10:15 IST. */
const T = utc('2026-12-07T04:45:00Z')
/**
 * T on the replay clock. The clock is Intl's en-IN short date, so its words are the platform's date
 * data: CLDR 48 and before spell the year "26" (0.5.1's form), CLDR 49 (ICU 79) "’26" (U+2019). A
 * phone shows its OS's form; the test pins the exact one its own ICU gives.
 */
const CLOCK =
  Number(process.versions.cldr?.split('.')[0]) >= 49 ? '07 Dec ’26, 10:15' : '07 Dec 26, 10:15'

const state = (o: Partial<ChartReplayState> = {}): ChartReplayState => ({
  phase: 'active',
  index: 12,
  total: 202,
  playing: false,
  speed: 1,
  time: T,
  from: utc('2026-10-01T03:45:00Z'),
  to: T,
  ...o,
})

function bar(s: ChartReplayState) {
  const calls = { onOp: jest.fn(), onSeek: jest.fn(), onSpeed: jest.fn(), onJump: jest.fn() }
  return { calls, ui: <ReplayBar state={s} {...calls} /> }
}

test('the labels: speeds as the video spells them, the clock in India time', () => {
  expect([0.25, 0.5, 1, 10, 30].map(speedLabel)).toEqual(['¼x', '½x', '1x', '10x', '30x'])
  expect(replayTime(T)).toBe(CLOCK)
  expect(replayTime(null)).toBe('')
})

test('picking: the hint, Cancel, Jump to date and First candle; loading has Cancel only', async () => {
  const { calls, ui } = bar(state({ phase: 'picking', index: -1, time: null }))
  const r = await render(ui)
  expect(screen.getByText('Tap a candle to start the replay there.')).toBeTruthy()
  await fireEvent.press(screen.getByTestId('replay-first'))
  expect(calls.onOp).toHaveBeenLastCalledWith('first')
  await fireEvent.press(screen.getByTestId('replay-jump-start'))
  expect(calls.onJump).toHaveBeenCalledTimes(1)
  await fireEvent.press(screen.getByTestId('replay-cancel'))
  expect(calls.onOp).toHaveBeenLastCalledWith('exit')
  await r.rerender(
    <ReplayBar state={state({ phase: 'loading', index: -1, time: null })} {...calls} />,
  )
  expect(screen.getByText('Preparing the replay…')).toBeTruthy()
  expect(screen.queryByTestId('replay-first')).toBeNull()
})

test('running: the clock and count, play or pause by state, the steps, the speed, the jump and the way out', async () => {
  const { calls, ui } = bar(state())
  const r = await render(ui)
  expect(screen.getByTestId('replay-time').props.children).toBe(CLOCK)
  expect(screen.getByTestId('replay-count').props.children).toBe('13 / 202')
  expect(screen.getByTestId('replay-play').props.accessibilityLabel).toBe('Play')
  await fireEvent.press(screen.getByTestId('replay-play'))
  expect(calls.onOp).toHaveBeenLastCalledWith('play')
  await r.rerender(<ReplayBar state={state({ playing: true, speed: 30 })} {...calls} />)
  expect(screen.getByTestId('replay-play').props.accessibilityLabel).toBe('Pause')
  expect(screen.getByTestId('replay-speed').props.accessibilityLabel).toBe('Speed 30x')
  await fireEvent.press(screen.getByTestId('replay-play'))
  expect(calls.onOp).toHaveBeenLastCalledWith('pause')
  await fireEvent.press(screen.getByTestId('replay-back'))
  expect(calls.onOp).toHaveBeenLastCalledWith('back')
  await fireEvent.press(screen.getByTestId('replay-step'))
  expect(calls.onOp).toHaveBeenLastCalledWith('step')
  await fireEvent.press(screen.getByTestId('replay-exit'))
  expect(calls.onOp).toHaveBeenLastCalledWith('exit')
  await fireEvent.press(screen.getByTestId('replay-speed'))
  expect(calls.onSpeed).toHaveBeenCalledTimes(1)
  await fireEvent.press(screen.getByTestId('replay-jump'))
  expect(calls.onJump).toHaveBeenCalledTimes(1)
  // the scrub track is a screen reader's adjustable: a step either way seeks a candle
  await fireEvent(screen.getByTestId('replay-scrub'), 'accessibilityAction', {
    nativeEvent: { actionName: 'increment' },
  })
  expect(calls.onSeek).toHaveBeenLastCalledWith(13)
})

test('the speed sheet ticks the speed and picks another', async () => {
  const onSpeed = jest.fn()
  const onClose = jest.fn()
  await render(<ReplaySpeedSheet speed={10} onSpeed={onSpeed} onClose={onClose} />)
  expect(screen.getByTestId('replay-speed-10').props.accessibilityState.selected).toBe(true)
  await fireEvent.press(screen.getByTestId('replay-speed-30'))
  expect(onSpeed).toHaveBeenCalledWith(30)
  expect(onClose).toHaveBeenCalledTimes(1)
})

test("the date jump: India's wall clock to a UTC second; only loaded days; the button says where", async () => {
  expect(istTime({ y: 2026, m: 11, d: 5 }, '10:30')).toBe(utc('2026-12-05T05:00:00Z'))
  expect(istTime({ y: 2026, m: 11, d: 5 }, '24:00')).toBeNull()
  const onJump = jest.fn()
  const onClose = jest.fn()
  await render(
    <ReplayJumpSheet
      from={utc('2026-12-01T03:45:00Z')}
      to={T}
      current={null}
      onJump={onJump}
      onClose={onClose}
    />,
  )
  // December 2026 only: no month before or after
  expect(screen.getByTestId('replay-month-prev').props.accessibilityState.disabled).toBe(true)
  expect(screen.getByTestId('replay-month-next').props.accessibilityState.disabled).toBe(true)
  expect(screen.getByTestId('replay-day-8').props.accessibilityState.disabled).toBe(true)
  expect(screen.getByTestId('replay-jump-confirm').props.accessibilityState?.disabled).toBe(true)
  await fireEvent.press(screen.getByTestId('replay-day-5'))
  await fireEvent.changeText(screen.getByTestId('replay-jump-time'), '10:30')
  await fireEvent.press(screen.getByTestId('replay-jump-confirm'))
  expect(onJump).toHaveBeenCalledWith(utc('2026-12-05T05:00:00Z'))
  expect(onClose).toHaveBeenCalledTimes(1)
})
