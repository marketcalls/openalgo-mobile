import { render, screen, userEvent } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import { Button, type ButtonVariant } from './Button'
import { buildTheme, useTheme } from './theme'

jest.mock('~/core/platform/haptics', () => ({ tapLight: jest.fn() }))

jest.mock('./theme', () => {
  const actual = jest.requireActual('./theme')
  return { ...actual, useTheme: jest.fn(() => actual.buildTheme('dark')) }
})

const mockedTheme = jest.mocked(useTheme)
type Tree =
  | { type?: string; props?: { color?: string }; children?: (Tree | string)[] | null }
  | string
  | null
// the colour the spinner is drawn in, read from the rendered tree (the spinner has no test id)
const spinnerColor = (): string | undefined => {
  const walk = (n: Tree): string | undefined => {
    if (!n || typeof n === 'string') return undefined
    if (n.type === 'ActivityIndicator') return n.props?.color
    for (const child of n.children ?? []) {
      const hit = walk(child)
      if (hit) return hit
    }
    return undefined
  }
  return walk(screen.toJSON() as Tree)
}
const flat = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style)

// Literal values from the Paper file "OpenAlgo Mobile v3" (Foundations), pinned here on purpose:
// a token change must show up as a failing test, not pass silently.
type Look = Record<
  | 'canvas'
  | 'ink'
  | 'onInk'
  | 'raised'
  | 'text'
  | 'line'
  | 'muted'
  | 'loss'
  | 'onFill'
  | 'buy'
  | 'sell',
  string
>
const LOOKS: Record<'light' | 'dark', Look> = {
  light: {
    canvas: '#f5f5f5',
    ink: '#0f0f0f',
    onInk: '#fcfcfc',
    raised: '#f6f6f6',
    text: '#0f0f0f',
    line: '#e3e3e3',
    muted: '#6e6e6e',
    loss: '#cd1622',
    onFill: '#ffffff',
    buy: '#1957d2',
    sell: '#c14900',
  },
  dark: {
    canvas: '#040404',
    ink: '#f3f3f3',
    onInk: '#0a0a0a',
    raised: '#131313',
    text: '#f3f3f3',
    line: '#1e1e1e',
    muted: '#828282',
    loss: '#ff5e5e',
    onFill: '#0a0a0a',
    buy: '#5ea1ff',
    sell: '#fe973b',
  },
}

// Each variant's live fill and label, per look
const VARIANTS: Record<ButtonVariant, (l: Look) => { bg: string; fg: string }> = {
  primary: (l) => ({ bg: l.ink, fg: l.onInk }),
  secondary: (l) => ({ bg: l.raised, fg: l.text }),
  destructive: (l) => ({ bg: l.loss, fg: l.onFill }),
  buy: (l) => ({ bg: l.buy, fg: l.onFill }),
  sell: (l) => ({ bg: l.sell, fg: l.onFill }),
}

describe.each(['light', 'dark'] as const)('Button in the %s look', (scheme) => {
  const look = LOOKS[scheme]
  beforeEach(() => mockedTheme.mockReturnValue(buildTheme(scheme)))

  test('the shape and label are the Paper button at size 44', async () => {
    await render(<Button title="Go" onPress={() => {}} testID="b" />)
    expect(flat('b')).toMatchObject({
      minHeight: 48,
      borderRadius: 6,
      borderWidth: 1,
      paddingHorizontal: 15,
    })
    expect(screen.getByText('Go')).toHaveStyle({ fontSize: 14, lineHeight: 20, fontWeight: '500' })
  })

  describe.each(Object.keys(VARIANTS) as ButtonVariant[])('%s', (variant) => {
    const { bg, fg } = VARIANTS[variant](look)

    test('enabled: literal fill and label', async () => {
      await render(<Button title="Go" variant={variant} onPress={() => {}} testID="b" />)
      expect(flat('b')).toMatchObject({ backgroundColor: bg })
      expect(flat('b').opacity).toBeUndefined()
      expect(screen.getByText('Go')).toHaveStyle({ color: fg })
    })

    test('disabled: both looks dim the fill to 12% and the label to muted, with no half opacity', async () => {
      await render(<Button title="Off" variant={variant} disabled onPress={() => {}} testID="b" />)
      // a secondary keeps its own grey fill; the others take the 12% alpha (0x1f)
      const dimFill = variant === 'secondary' ? bg : `${bg}1f`
      expect(flat('b')).toMatchObject({ backgroundColor: dimFill })
      expect(flat('b').opacity).toBeUndefined()
      expect(screen.getByText('Off')).toHaveStyle({ color: look.muted })
      expect(screen.getByText('Off')).not.toHaveStyle({ color: fg })
      expect(screen.getByTestId('b')).toBeDisabled()
    })

    test('loading: the spinner takes the label colour, the fill stays live, presses are ignored', async () => {
      const onPress = jest.fn()
      await render(<Button title="Go" variant={variant} loading onPress={onPress} testID="b" />)
      expect(spinnerColor()).toBe(fg)
      expect(screen.queryByText('Go')).toBeNull()
      // a loading button is inactive, not disabled: its fill stays live and it takes half opacity in both looks
      expect(flat('b')).toMatchObject({ backgroundColor: bg, opacity: 0.5 })
      expect(screen.getByTestId('b').props.accessibilityState).toMatchObject({ busy: true })
      await userEvent.press(screen.getByTestId('b'))
      expect(onPress).not.toHaveBeenCalled()
    })
  })

  test('a secondary has a hairline border in the look', async () => {
    await render(<Button title="Go" variant="secondary" onPress={() => {}} testID="b" />)
    expect(flat('b').borderColor).toBe(look.line)
  })

  test('a solid button has a transparent border', async () => {
    await render(<Button title="Go" variant="buy" onPress={() => {}} testID="b" />)
    expect(flat('b').borderColor).toBe('transparent')
  })
})

test('the light look pins the literal Paper values', async () => {
  mockedTheme.mockReturnValue(buildTheme('light'))
  await render(<Button title="Buy" variant="buy" onPress={() => {}} testID="b" />)
  expect(flat('b').backgroundColor).toBe('#1957d2')
  expect(screen.getByText('Buy')).toHaveStyle({ color: '#ffffff' })
})

test('the dark look pins the literal Paper values', async () => {
  mockedTheme.mockReturnValue(buildTheme('dark'))
  await render(<Button title="Sell" variant="sell" onPress={() => {}} testID="s" />)
  expect(flat('s').backgroundColor).toBe('#fe973b')
  expect(screen.getByText('Sell')).toHaveStyle({ color: '#0a0a0a' })
  await render(<Button title="Stop" variant="destructive" onPress={() => {}} testID="d" />)
  expect(flat('d').backgroundColor).toBe('#ff5e5e')
  expect(screen.getByText('Stop')).toHaveStyle({ color: '#0a0a0a' })
})

test('the dark disabled buy pins its dimmed literal fill', async () => {
  mockedTheme.mockReturnValue(buildTheme('dark'))
  await render(<Button title="Buy" variant="buy" disabled onPress={() => {}} testID="b" />)
  expect(flat('b').backgroundColor).toBe('#5ea1ff1f')
  expect(screen.getByText('Buy')).toHaveStyle({ color: '#828282' })
})

test('the light disabled buy pins its dimmed literal fill', async () => {
  mockedTheme.mockReturnValue(buildTheme('light'))
  await render(<Button title="Buy" variant="buy" disabled onPress={() => {}} testID="b" />)
  expect(flat('b').backgroundColor).toBe('#1957d21f')
  expect(flat('b').opacity).toBeUndefined()
  expect(screen.getByText('Buy')).toHaveStyle({ color: '#6e6e6e' })
})
