import { useRef } from 'react'
import type { TextInputInstance, TextInputProps } from 'react-native'

type OnFocus = NonNullable<TextInputProps['onFocus']>

/**
 * Puts a field's cursor after its last character, a frame after it takes focus.
 *
 * The app's number fields are right-aligned or centred, and none selects its text on focus (on
 * Android that drops the first digit typed into an empty field: test/no-select-on-focus.test.ts).
 * Android puts the cursor where the finger lands, so a tap left of the figure put it at the start
 * and the digits typed went in front of the old figure: 100 typed over 1475.00 read 1001475.00.
 * The move waits a frame so it comes after Android's own, which the tap makes as focus starts.
 * `setSelection` is called only where the instance has it (a test's mock TextInput has none).
 */
export function putCursorAtEnd(input: TextInputInstance | null, text: string | undefined): void {
  const end = (text ?? '').length
  requestAnimationFrame(() => input?.setSelection?.(end, end))
}

/**
 * A number field's `ref` and `onFocus`: on focus the field's own `onFocus`, if any, runs, and its
 * cursor goes after its last character (putCursorAtEnd). `text` is the field's value.
 */
export function useCursorAtEnd(
  text: string | undefined,
  onFocus?: OnFocus,
): { ref: React.RefObject<TextInputInstance | null>; onFocus: OnFocus } {
  const ref = useRef<TextInputInstance>(null)
  return {
    ref,
    onFocus: (e) => {
      onFocus?.(e)
      putCursorAtEnd(ref.current, text)
    },
  }
}
