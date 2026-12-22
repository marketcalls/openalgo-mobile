// The look of ServerScreen against the Paper board "Connect to OpenAlgo / Live light" (a6M6) and
// "Connect to OpenAlgo / Live dark" (a6M0) in "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3).
// The literal values were read with get_computed_styles and are pinned here per look.
import { fireEvent, render, screen } from '@testing-library/react-native'
import { StyleSheet, type TextStyle } from 'react-native'
import { buildTheme, useTheme } from '~/ui/theme'
import { ServerScreen } from './ServerScreen'

jest.mock('~/core/platform/haptics', () => ({ tapLight: jest.fn() }))

jest.mock('~/ui/theme', () => {
  const actual = jest.requireActual('~/ui/theme')
  return { ...actual, useTheme: jest.fn(() => actual.buildTheme('dark')) }
})

// The screen reads its onboarding state and submits through these two; the look does not depend
// on either, so they are stubbed with an idle draft.
const mockUpdate = jest.fn()
jest.mock('../context', () => ({
  useOnboarding: () => ({
    deps: { allowDevHosts: false },
    draft: { httpAcked: false, existing: null },
    update: mockUpdate,
  }),
}))

jest.mock('../useServerSubmit', () => ({
  useServerSubmit: () => ({
    busy: false,
    errors: [],
    setErrors: jest.fn(),
    submit: jest.fn(),
  }),
}))

const mockedTheme = jest.mocked(useTheme)

// Board values per look: the address field fill and text, the muted lead and the note, the mark
// size, and the primary ink button with its label.
const BOARD = {
  light: {
    raised: '#f6f6f6',
    text: '#0f0f0f',
    text2: '#525252',
    ink: '#0f0f0f',
    onInk: '#fcfcfc',
  },
  dark: {
    raised: '#131313',
    text: '#f3f3f3',
    text2: '#ababab',
    ink: '#f3f3f3',
    onInk: '#0a0a0a',
  },
} as const

const LEAD = 'The address of your OpenAlgo server, as you open it in a browser.'

describe.each(['light', 'dark'] as const)('ServerScreen in the Live %s look', (scheme) => {
  const board = BOARD[scheme]

  beforeEach(() => mockedTheme.mockReturnValue(buildTheme(scheme)))

  test('the mark is 56 px', async () => {
    await render(<ServerScreen />)
    expect(screen.getByTestId('onboarding-mark', { includeHiddenElements: true })).toHaveStyle({
      width: 56,
      height: 56,
    })
  })

  test('the lead is 14 px on 20 px in the board secondary text colour', async () => {
    await render(<ServerScreen />)
    expect(screen.getByText(LEAD)).toHaveStyle({
      fontSize: 14,
      lineHeight: 20,
      color: board.text2,
    })
  })

  test('the address field is at least 48 px high, 6 px radius, raised fill, 16 px on 24 px text', async () => {
    await render(<ServerScreen />)
    expect(screen.getByTestId('server-url')).toHaveStyle({
      minHeight: 48,
      borderRadius: 6,
      paddingHorizontal: 12,
      fontSize: 16,
      lineHeight: 24,
      backgroundColor: board.raised,
      color: board.text,
    })
  })

  // The address is never clipped (review 2026-12-21: a fixed 48 high field held the 24 line at 1.0,
  // but at the OS font scale 1.3 the line is 31.2 and, with the field's edges and Android's own
  // padding, no longer fitted). RNTL lays nothing out, so the field is reckoned from its style.
  test.each([1, 1.3])(
    'at the OS font scale %s the address field grows with its text: no fixed height, at least 48',
    async (scale) => {
      await render(<ServerScreen />)
      const field = StyleSheet.flatten(screen.getByTestId('server-url').props.style) as TextStyle
      expect(field.height).toBeUndefined()
      expect(field.maxHeight).toBeUndefined()
      expect(field.minHeight).toBe(48)
      // the line and the edge above and below: 26 at 1.0, inside the board's 48; 33.2 at 1.3
      const line = (field.lineHeight as number) * scale + 2 * (field.borderWidth as number)
      expect(line).toBeCloseTo(scale === 1 ? 26 : 33.2, 5)
    },
  )

  test('the note under the field is 12 px on 16 px in the board secondary text colour', async () => {
    await render(<ServerScreen />)
    await fireEvent.changeText(
      screen.getByTestId('server-url'),
      'https://algo.example.com/dashboard',
    )
    expect(screen.getByTestId('server-using')).toHaveStyle({
      fontSize: 12,
      lineHeight: 16,
      color: board.text2,
    })
  })

  test('the Continue button is the ink fill with the on-ink label', async () => {
    await render(<ServerScreen />)
    expect(screen.getByTestId('server-continue')).toHaveStyle({
      backgroundColor: board.ink,
    })
    expect(screen.getByText('Continue')).toHaveStyle({
      color: board.onInk,
      fontSize: 14,
      lineHeight: 20,
      fontWeight: '500',
    })
  })
})
