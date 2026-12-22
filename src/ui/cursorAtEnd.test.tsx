import { fireEvent, render, screen } from '@testing-library/react-native'
import { TextInput, type TextInputInstance } from 'react-native'
import { putCursorAtEnd, useCursorAtEnd } from './cursorAtEnd'

afterEach(() => {
  jest.useRealTimers()
})

test('the cursor goes after the last character a frame later, not at once', () => {
  jest.useFakeTimers()
  const setSelection = jest.fn()
  putCursorAtEnd({ setSelection } as unknown as TextInputInstance, '1475.00')
  expect(setSelection).not.toHaveBeenCalled()
  jest.runOnlyPendingTimers()
  expect(setSelection).toHaveBeenCalledTimes(1)
  expect(setSelection).toHaveBeenCalledWith(7, 7)
})

test('an empty field, a field with no instance and an instance with no setSelection are fine', () => {
  jest.useFakeTimers()
  const setSelection = jest.fn()
  putCursorAtEnd({ setSelection } as unknown as TextInputInstance, undefined)
  putCursorAtEnd(null, '12')
  putCursorAtEnd({} as TextInputInstance, '12')
  expect(() => jest.runOnlyPendingTimers()).not.toThrow()
  expect(setSelection).toHaveBeenCalledWith(0, 0)
})

function Field(p: { value: string; onFocus?: () => void }) {
  const cursor = useCursorAtEnd(p.value, p.onFocus)
  return (
    <TextInput
      testID="field"
      value={p.value}
      ref={cursor.ref}
      onFocus={cursor.onFocus}
      keyboardType="decimal-pad"
    />
  )
}

test("focusing a field runs its own onFocus and puts the cursor after the field's text", async () => {
  jest.useFakeTimers()
  // the Jest preset's TextInput mock has no setSelection; the app's runs on the native one
  const proto = (TextInput as unknown as { prototype: Record<string, unknown> }).prototype
  const setSelection = jest.fn()
  proto.setSelection = setSelection
  try {
    const own = jest.fn()
    await render(<Field value="100.00" onFocus={own} />)
    await fireEvent(screen.getByTestId('field'), 'focus')
    expect(own).toHaveBeenCalledTimes(1)
    jest.runOnlyPendingTimers()
    expect(setSelection).toHaveBeenCalledWith(6, 6)
  } finally {
    delete proto.setSelection
  }
})
