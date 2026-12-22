// The interval sheet and the phone's stars (0.3.0 design 8.6).
import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react-native'
import { StyleSheet, TextInput } from 'react-native'
import { usePrefs } from '~/core/config/prefs'
import { segmentedLook } from '~/ui/Segmented'
import { ThemeProvider } from '~/ui/theme'
import { AddIntervalSheet, addIntervalSheetLook, COUNT_HINT } from './components/AddIntervalSheet'
import { IntervalSheet } from './components/IntervalSheet'
import { useIntervalStars } from './hooks/useIntervalStars'

const OFFERED = ['1m', '5m', '15m', '1h', 'D', 'W', 'M']

function sheet(o: { current?: string | null; favourites?: string[] } = {}) {
  const calls = {
    onRange: jest.fn(),
    onInterval: jest.fn(),
    onStar: jest.fn(),
    onClose: jest.fn(),
  }
  const ui = (
    <IntervalSheet
      intervals={OFFERED}
      current={o.current === undefined ? '15m' : o.current}
      favourites={o.favourites ?? ['5m', '1h']}
      {...calls}
    />
  )
  return { ui, calls }
}

test('the sheet: the ranges, Favourites, then the groups; the current interval marked', async () => {
  const { ui } = sheet()
  await render(ui)
  expect(screen.getByTestId('interval-sheet')).toBeTruthy()
  for (const id of ['1D', '5D', '1M', '3M', '6M', 'YTD', '1Y', '5Y', 'ALL']) {
    expect(screen.getByTestId(`interval-range-${id}`)).toBeTruthy()
  }
  expect(screen.getByTestId('interval-fav-5MIN')).toBeTruthy()
  expect(screen.getByTestId('interval-row-15MIN').props.accessibilityState.selected).toBe(true)
  expect(screen.getByTestId('interval-row-5MIN').props.accessibilityState.selected).toBe(false)
  // and seen (0.5.0): one tick, on the current interval's row; 15m is not a favourite here
  expect(screen.getAllByTestId('interval-row-current')).toHaveLength(1)
  expect(screen.queryByTestId('interval-fav-current')).toBeNull()
})

test('the current interval is ticked in Favourites too, and nothing is ticked before the chart says its interval', async () => {
  const { ui } = sheet({ current: '5m' })
  const r = await render(ui)
  expect(screen.getAllByTestId('interval-fav-current')).toHaveLength(1)
  expect(screen.getAllByTestId('interval-row-current')).toHaveLength(1)
  await r.rerender(sheet({ current: null }).ui)
  expect(screen.queryByTestId('interval-fav-current')).toBeNull()
  expect(screen.queryByTestId('interval-row-current')).toBeNull()
})

test('a range or an interval is picked once and the sheet closes', async () => {
  const { ui, calls } = sheet()
  await render(ui)
  await fireEvent.press(screen.getByTestId('interval-range-5D'))
  expect(calls.onRange).toHaveBeenCalledTimes(1)
  expect(calls.onRange).toHaveBeenCalledWith('5D')
  expect(calls.onClose).toHaveBeenCalledTimes(1)
  await fireEvent.press(screen.getByTestId('interval-row-1H'))
  expect(calls.onInterval).toHaveBeenCalledWith('1h')
  expect(calls.onClose).toHaveBeenCalledTimes(2)
})

test('a star adds or removes a favourite', async () => {
  const { ui, calls } = sheet({ favourites: ['5m'] })
  await render(ui)
  const star = screen.getByTestId('interval-star-1H')
  expect(star.props.accessibilityState.checked).toBe(false)
  await fireEvent.press(star)
  expect(calls.onStar).toHaveBeenCalledWith('1h', true)
  await fireEvent.press(screen.getByTestId('interval-star-5MIN'))
  expect(calls.onStar).toHaveBeenCalledWith('5m', false)
  expect(calls.onClose).not.toHaveBeenCalled()
})

test('stars last for one profile and chart-storage epoch only (RF 5)', async () => {
  const a = await renderHook(({ p, e }: { p: string; e: number }) => useIntervalStars(p, e), {
    initialProps: { p: 'p1', e: 0 },
  })
  await act(async () => a.result.current.star('1h', true))
  expect(a.result.current.stars.get('1h')).toBe(true)
  await a.rerender({ p: 'p1', e: 1 })
  expect(a.result.current.stars.size).toBe(0)
  await a.rerender({ p: 'p2', e: 0 })
  expect(a.result.current.stars.size).toBe(0)
  await a.rerender({ p: 'p1', e: 0 })
  expect(a.result.current.stars.get('1h')).toBe(true)
})

test('custom intervals (0.5.0): in their group with a remove button, never on the one on screen; the last row adds one', async () => {
  const onAddCustom = jest.fn()
  const onRemoveCustom = jest.fn()
  const calls = { onRange: jest.fn(), onInterval: jest.fn(), onStar: jest.fn(), onClose: jest.fn() }
  await render(
    <IntervalSheet
      intervals={OFFERED}
      current="2h"
      favourites={['5m']}
      custom={['7m', '2h']}
      onAddCustom={onAddCustom}
      onRemoveCustom={onRemoveCustom}
      {...calls}
    />,
  )
  expect(screen.getByTestId('interval-row-7MIN')).toBeTruthy()
  expect(screen.getByTestId('interval-row-2H').props.accessibilityState.selected).toBe(true)
  // the one on screen keeps no remove button; a served one never has one
  expect(screen.queryByTestId('interval-remove-2H')).toBeNull()
  expect(screen.queryByTestId('interval-remove-5MIN')).toBeNull()
  await fireEvent.press(screen.getByTestId('interval-remove-7MIN'))
  expect(onRemoveCustom).toHaveBeenCalledWith('7m')
  await fireEvent.press(screen.getByTestId('interval-row-7MIN'))
  expect(calls.onInterval).toHaveBeenCalledWith('7m')
  await fireEvent.press(screen.getByTestId('interval-add-custom'))
  expect(onAddCustom).toHaveBeenCalledTimes(1)
})

test('no add row without its handler', async () => {
  const { ui } = sheet()
  await render(ui)
  expect(screen.queryByTestId('interval-add-custom')).toBeNull()
})

test("the add dialog: a whole number and a unit make the web's code; a number it refuses says why; seconds only where the server serves them", async () => {
  const onAdd = jest.fn()
  const onClose = jest.fn()
  const r = await render(<AddIntervalSheet seconds={false} onAdd={onAdd} onClose={onClose} />)
  expect(screen.queryByText('Sec')).toBeNull()
  expect(screen.getByTestId('interval-add-confirm').props.accessibilityState?.disabled).toBe(true)
  await fireEvent.changeText(screen.getByTestId('interval-add-count'), '0')
  expect(screen.getByTestId('interval-add-preview').props.children).toBe(COUNT_HINT)
  await fireEvent.changeText(screen.getByTestId('interval-add-count'), '7')
  expect(screen.getByTestId('interval-add-preview').props.children).toBe('7 minutes')
  await fireEvent.press(screen.getByText('Hour'))
  expect(screen.getByTestId('interval-add-preview').props.children).toBe('7 hours')
  await fireEvent.press(screen.getByTestId('interval-add-confirm'))
  expect(onAdd).toHaveBeenCalledWith('7h')
  expect(onClose).toHaveBeenCalledTimes(1)
  await r.rerender(<AddIntervalSheet seconds onAdd={onAdd} onClose={onClose} />)
  expect(screen.getByText('Sec')).toBeTruthy()
})

// The Segmented's white lift read 1.08:1 on the raised track in Live light: Min and Hour barely
// differed.
test.each(['light', 'dark'] as const)(
  'the add dialog, Live %s: the chosen unit is unmistakable: the shared segmented look, the others bare',
  async (scheme) => {
    const before = usePrefs.getState().theme
    usePrefs.setState({ theme: scheme })
    try {
      await render(
        <ThemeProvider>
          <AddIntervalSheet seconds onAdd={jest.fn()} onClose={jest.fn()} />
        </ThemeProvider>,
      )
      const { chosen, other } = segmentedLook(scheme)
      const expectInk = (unit: string, word: string, on: boolean) => {
        const target = screen.getByTestId(unit)
        const plate = (target as unknown as { children: { props: { style: unknown } }[] })
          .children[0]
        const ink = on ? chosen : other
        expect([unit, target.props.accessibilityState]).toEqual([
          unit,
          { selected: on, checked: on },
        ])
        expect([unit, StyleSheet.flatten(plate?.props.style as never)]).toMatchObject([
          unit,
          { backgroundColor: ink.fill, borderColor: ink.edge },
        ])
        expect([
          unit,
          StyleSheet.flatten(within(target).getByText(word).props.style),
        ]).toMatchObject([unit, { color: ink.text, fontWeight: ink.weight }])
      }
      expectInk('minutes', 'Min', true)
      expectInk('hours', 'Hour', false)
      expectInk('seconds', 'Sec', false)
      await fireEvent.press(screen.getByTestId('hours'))
      expectInk('hours', 'Hour', true)
      expectInk('minutes', 'Min', false)
    } finally {
      usePrefs.setState({ theme: before })
    }
  },
)

// At 0.5.1 a number the dialog refuses was said in the loss red; the redesign drew it in text 2,
// so an error no longer looked like one.
test.each([
  ['light', '#cd1622'],
  ['dark', '#ff5e5e'],
] as const)(
  'the add dialog, Live %s: a number it refuses says why in the loss red (%s); the interval it makes stays quiet',
  async (scheme, loss) => {
    const before = usePrefs.getState().theme
    usePrefs.setState({ theme: scheme })
    try {
      await render(
        <ThemeProvider>
          <AddIntervalSheet seconds={false} onAdd={jest.fn()} onClose={jest.fn()} />
        </ThemeProvider>,
      )
      const { text2 } = addIntervalSheetLook(scheme)
      const preview = () => screen.getByTestId('interval-add-preview')
      const colour = () => StyleSheet.flatten(preview().props.style).color
      expect(colour()).toBe(text2)
      await fireEvent.changeText(screen.getByTestId('interval-add-count'), '0')
      expect(preview().props.children).toBe(COUNT_HINT)
      expect(colour()).toBe(loss)
      await fireEvent.changeText(screen.getByTestId('interval-add-count'), '7')
      expect(preview().props.children).toBe('7 minutes')
      expect(colour()).toBe(text2)
    } finally {
      usePrefs.setState({ theme: before })
    }
  },
)

// The number's digits sit on a 20 dp line inside its 44 dp box, and only that line took a touch:
// the whole box takes it, and puts the keyboard on the number.
test('the add dialog: the whole Number box, at least 44 dp tall at the font scale 1.0 and 1.3, takes a touch and focuses the number', async () => {
  const proto = (TextInput as unknown as { prototype: { focus(): void } }).prototype
  const focus = jest.spyOn(proto, 'focus')
  try {
    await render(<AddIntervalSheet seconds onAdd={jest.fn()} onClose={jest.fn()} />)
    const field = screen.getByTestId('interval-add-count-field')
    const input = screen.getByTestId('interval-add-count')
    // the box holds the number, and the box is the target
    expect(within(field).getByTestId('interval-add-count')).toBe(input)
    const box = StyleSheet.flatten(field.props.style)
    const line = StyleSheet.flatten(input.props.style).lineHeight as number
    for (const scale of [1, 1.3]) {
      const height = Math.max(
        box.minHeight as number,
        line * scale + 2 * (box.borderWidth as number),
      )
      expect([scale, height >= 44]).toEqual([scale, true])
    }
    // a screen reader still finds the number field itself, named Number, and no second stop
    expect(field.props.accessible).toBe(false)
    expect(input.props.accessibilityLabel).toBe('Number')
    focus.mockClear()
    await fireEvent.press(field)
    expect(
      focus.mock.contexts.map((c) => (c as { props: { testID?: string } }).props.testID),
    ).toEqual(['interval-add-count'])
  } finally {
    focus.mockRestore()
  }
})
