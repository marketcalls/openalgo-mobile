// The app chrome's colours (UX review 2026-12-07): every one legible on its background in both
// themes, so the dark theme no longer hides the inactive tabs, the selected tab's underline or a
// switch that is off. Also the themed Switch, and icons that keep their glyph whole at font scale.
import { render, screen } from '@testing-library/react-native'
import { Platform, StyleSheet } from 'react-native'
import { contrastRatio } from './contrast'
import { iconBox } from './Icon'
import { Switch } from './Switch'
import { buildTheme, useTheme } from './theme'
import { tokens } from './v3-tokens'

jest.mock('./theme', () => {
  const actual = jest.requireActual('./theme')
  return { ...actual, useTheme: jest.fn(() => actual.buildTheme('dark')) }
})
const mockedTheme = jest.mocked(useTheme)

test('contrastRatio follows WCAG: black on white is 21, a colour on itself 1', () => {
  expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 1)
  expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 1)
  expect(contrastRatio('#777777', '#777777')).toBeCloseTo(1, 5)
  // a translucent colour is laid over the background first
  expect(contrastRatio('#ffffff00', '#000000')).toBeCloseTo(1, 5)
  expect(contrastRatio('#ffffff1a', '#0a0a0a')).toBeLessThan(1.5)
})

describe.each(['light', 'dark'] as const)('%s chrome', (scheme) => {
  const t = buildTheme(scheme)
  const bg = t.c.background

  test('inactive tab icons and labels read at 4.5:1, the active ones at 7:1', () => {
    expect(contrastRatio(t.ui.tabInactive, bg)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(t.ui.tabActive, bg)).toBeGreaterThanOrEqual(7)
    // the active icon sits on the pill and still reads
    expect(contrastRatio(t.ui.tabActive, t.ui.tabPill)).toBeGreaterThanOrEqual(4.5)
    // and the pill itself is seen against the bar
    expect(contrastRatio(t.ui.tabPill, bg)).toBeGreaterThan(1.2)
  })

  test("a tab strip's selected underline is a 3:1 mark (WCAG 1.4.11)", () => {
    expect(contrastRatio(t.ui.tabIndicator, bg)).toBeGreaterThanOrEqual(3)
  })

  test('the profit or loss text on a tick flash reads at 4.5:1, or keeps four fifths of its contrast', () => {
    for (const [text, flash] of [
      [t.trade.profit, t.ui.flashUp],
      [t.trade.loss, t.ui.flashDown],
    ] as const) {
      // light's profit green is itself 3.2:1 on white (the web's green-600)
      const floor = Math.min(4.5, 0.8 * contrastRatio(text, bg))
      expect(contrastRatio(text, flash, bg)).toBeGreaterThanOrEqual(floor)
      // and it is seen at all
      expect(contrastRatio(flash, bg)).toBeGreaterThan(1.05)
    }
  })

  // UX re-score 2026-12-07: the chain's red change under a red flash read poorly in dark
  test('the neutral flash is seen, and the profit or loss text on it keeps four fifths of its contrast', () => {
    for (const text of [t.trade.profit, t.trade.loss]) {
      const floor = Math.min(4.5, 0.8 * contrastRatio(text, bg))
      expect(contrastRatio(text, t.ui.flash, bg)).toBeGreaterThanOrEqual(floor)
    }
    // the body text too, and the tint is seen at all
    expect(contrastRatio(t.c.foreground, t.ui.flash, bg)).toBeGreaterThanOrEqual(7)
    expect(contrastRatio(t.ui.flash, bg)).toBeGreaterThan(1.05)
    // neutral: no hue of its own
    const [r, g, b] = [1, 3, 5].map((i) => t.ui.flash.slice(i, i + 2))
    expect(new Set([r, g, b]).size).toBe(1)
  })

  test('the hairline under the pinned header is drawn in the border colour', () => {
    expect(t.ui.divider).toBe(tokens[scheme].border)
  })
})

test("dark: a switch that is off shows its track at 3:1 (Android's light theme drew it black)", () => {
  const t = buildTheme('dark')
  expect(t.ui.switchOff).not.toBeNull()
  const off = t.ui.switchOff as NonNullable<typeof t.ui.switchOff>
  expect(contrastRatio(off.track, t.c.background)).toBeGreaterThanOrEqual(3)
  expect(contrastRatio(off.thumb, off.track)).toBeGreaterThanOrEqual(2)
})

test("light: a switch keeps the platform's own colours, as it read well before", () => {
  expect(buildTheme('light').ui.switchOff).toBeNull()
})

describe('Switch', () => {
  test('dark: the off track and thumb come from the theme, the label and value pass through', async () => {
    mockedTheme.mockReturnValue(buildTheme('dark'))
    const off = buildTheme('dark').ui.switchOff as { track: string; thumb: string }
    await render(<Switch testID="s" accessibilityLabel="App lock" value={false} />)
    const s = screen.getByTestId('s')
    expect(s.props.accessibilityLabel).toBe('App lock')
    expect(screen.getByLabelText('App lock')).toBeOnTheScreen()
    // RN's Switch hands the colours to the native view as these props
    expect(s.props.tintColor ?? s.props.trackColorForFalse).toBe(off.track)
    expect(s.props.thumbTintColor ?? s.props.thumbColor).toBe(off.thumb)
  })

  test('light: nothing is overridden', async () => {
    mockedTheme.mockReturnValue(buildTheme('light'))
    await render(<Switch testID="s" value={false} />)
    const s = screen.getByTestId('s')
    expect(s.props.tintColor ?? s.props.trackColorForFalse).toBeUndefined()
    expect(s.props.thumbTintColor ?? s.props.thumbColor).toBeUndefined()
  })
})

describe('iconBox', () => {
  test('Android: the box grows with the font scale, as the glyph (a font character) does, so it is never clipped', () => {
    expect(iconBox(11, 1.3, 'android')).toEqual({ width: 14.3, height: 14.3 })
    expect(iconBox(20, 1, 'android')).toEqual({ width: 20, height: 20 })
    // a smaller font never shrinks it below its size
    expect(iconBox(20, 0.85, 'android')).toEqual({ width: 20, height: 20 })
  })

  test('iOS draws an SF Symbol at its size: no box', () => {
    expect(iconBox(11, 1.3, 'ios')).toBeUndefined()
  })

  test('the platform in use is the default', () => {
    const box = iconBox(10, 2)
    if (Platform.OS === 'android')
      expect(StyleSheet.flatten(box)).toEqual({ width: 20, height: 20 })
    else expect(box).toBeUndefined()
  })
})
