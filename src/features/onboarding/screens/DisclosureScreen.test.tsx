// The look of DisclosureScreen against the Paper board "Before you start / Live light" (a6LU) and
// "Before you start / Live dark" (a6LO) in "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3). The
// literal values were read with get_computed_styles and are pinned here per look.
import { render, screen, within } from '@testing-library/react-native'
import { buildTheme, useTheme } from '~/ui/theme'
import { DISCLOSURE_LINES, DISCLOSURE_TITLE } from '../copy'
import { DisclosureScreen } from './DisclosureScreen'

jest.mock('~/core/platform/haptics', () => ({ tapLight: jest.fn() }))

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}))

jest.mock('~/ui/theme', () => {
  const actual = jest.requireActual('~/ui/theme')
  return { ...actual, useTheme: jest.fn(() => actual.buildTheme('dark')) }
})

const mockedTheme = jest.mocked(useTheme)

// Board values per look: the body surface, the title and bullet text, the muted bullet dot, the
// primary ink button and its label.
const BOARD = {
  light: {
    surface: '#ffffff',
    text: '#0f0f0f',
    dot: '#6e6e6e',
    ink: '#0f0f0f',
    onInk: '#fcfcfc',
  },
  dark: {
    surface: '#0a0a0a',
    text: '#f3f3f3',
    dot: '#828282',
    ink: '#f3f3f3',
    onInk: '#0a0a0a',
  },
} as const

describe.each(['light', 'dark'] as const)('DisclosureScreen in the Live %s look', (scheme) => {
  const board = BOARD[scheme]

  beforeEach(() => mockedTheme.mockReturnValue(buildTheme(scheme)))

  test('the body sits on the board surface', async () => {
    await render(<DisclosureScreen onAck={jest.fn()} />)
    expect(screen.getByTestId('disclosure')).toHaveStyle({
      backgroundColor: board.surface,
    })
  })

  test('the mark is 56 px in the board text colour', async () => {
    await render(<DisclosureScreen onAck={jest.fn()} />)
    expect(screen.getByTestId('disclosure-mark', { includeHiddenElements: true })).toHaveStyle({
      width: 56,
      height: 56,
      tintColor: board.text,
    })
  })

  test('the title is 30 px on 36 px, weight 600, tracking -0.02em, centred', async () => {
    await render(<DisclosureScreen onAck={jest.fn()} />)
    expect(screen.getByText(DISCLOSURE_TITLE)).toHaveStyle({
      fontSize: 30,
      lineHeight: 36,
      fontWeight: '600',
      letterSpacing: -0.6,
      textAlign: 'center',
      color: board.text,
    })
  })

  test('the three bullets are 16 px on 24 px in the board text colour, with a 6 px muted dot', async () => {
    await render(<DisclosureScreen onAck={jest.fn()} />)
    const dots = screen.getAllByTestId('disclosure-dot')
    expect(dots).toHaveLength(DISCLOSURE_LINES.length)
    DISCLOSURE_LINES.forEach((line, i) => {
      expect(screen.getByText(line)).toHaveStyle({
        fontSize: 16,
        lineHeight: 24,
        color: board.text,
      })
      expect(dots[i]).toHaveStyle({
        width: 6,
        height: 6,
        borderRadius: 3,
        marginTop: 9,
        backgroundColor: board.dot,
      })
    })
  })

  test('the ack is the full-width ink button with the on-ink label', async () => {
    await render(<DisclosureScreen onAck={jest.fn()} />)
    const ack = screen.getByTestId('disclosure-ack')
    expect(ack).toHaveStyle({
      backgroundColor: board.ink,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: 'transparent',
    })
    expect(within(ack).getByText('I understand')).toHaveStyle({
      fontSize: 14,
      lineHeight: 20,
      fontWeight: '500',
      color: board.onInk,
    })
  })
})
