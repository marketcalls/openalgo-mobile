import { render, screen } from '@testing-library/react-native'
import { createElement } from 'react'
import { StyleSheet } from 'react-native'
import { tokens } from '~/ui/v3-tokens'
import { ChartSetupNote, chartSetupNoteLook } from './ChartSetupNote'

// WCAG relative luminance and contrast ratio, for the sentence the line carries.
const channel = (hex: string, i: number) => {
  const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}
const lum = (hex: string) =>
  0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5)
const contrast = (a: string, b: string) => {
  const x = lum(a)
  const y = lum(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

const LINE = 'Chart setup comes from OpenAlgo web'

describe('the setup line stays readable', () => {
  test.each(['light', 'dark'] as const)(
    'Live %s: the sentence reaches 4.5:1 on the sheet as the app paints it and as the board does',
    (scheme) => {
      const look = chartSetupNoteLook(scheme)
      // the More sheet's ground: BottomSheet's card today, the board's overlay
      for (const ground of [tokens[scheme].card, tokens.roles[scheme].overlay]) {
        expect([ground, contrast(look.text3, ground) >= 4.5]).toEqual([ground, true])
      }
    },
  )

  test('a line without a tap keeps its colour at full strength: no fade', async () => {
    await render(
      createElement(ChartSetupNote, { line: { text: LINE, tap: null }, onSheet: () => {} }),
    )
    const words = StyleSheet.flatten(screen.getByText(LINE).props.style)
    expect(words.color).toBe('#828282')
    expect(words.opacity).toBeUndefined()
    expect(StyleSheet.flatten(screen.getByTestId('chart-setup-note').props.style).opacity).toBe(
      undefined,
    )
    expect(
      StyleSheet.flatten(screen.getByTestId('chart-setup-note-row').props.style).opacity,
    ).toBeUndefined()
  })
})

// The setup line's look. No board draws it: it is pinned to the ChartSheet component (CaF3) in
// file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3): its quiet words (board "Chart / Live dark
// / More sheet", a759; caption a75Q.f) and its closing row (board "Chart / Live dark / Interval
// sheet", a75H; row a75P.j). If the component changes, change this too.
describe('the v3 setup line look', () => {
  test('Live dark', () => {
    expect(chartSetupNoteLook('dark')).toEqual({
      text3: '#828282',
      line: '#1e1e1e',
    })
  })

  test('Live light', () => {
    expect(chartSetupNoteLook('light')).toEqual({
      text3: '#6e6e6e',
      line: '#e3e3e3',
    })
  })

  test.each(['light', 'dark'] as const)(
    "Live %s: each colour is the v3 palette's role of the same name",
    (scheme) => {
      const roles: Record<string, string> = tokens.roles[scheme]
      for (const [role, hex] of Object.entries(chartSetupNoteLook(scheme))) {
        expect(hex).toBe(roles[role])
      }
    },
  )

  test("the closing row's top line, 4 dp below the rows, and the sheet's quiet words", async () => {
    await render(
      createElement(ChartSetupNote, { line: { text: LINE, tap: 'sheet' }, onSheet: () => {} }),
    )
    expect(StyleSheet.flatten(screen.getByTestId('chart-setup-note-row').props.style)).toEqual({
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 16,
      marginTop: 4,
      borderTopWidth: 1,
      borderTopColor: '#1e1e1e',
    })
    expect(StyleSheet.flatten(screen.getByText(LINE).props.style)).toEqual({
      fontSize: 12,
      lineHeight: 16,
      fontWeight: '400',
      color: '#828282',
    })
    // the top slop stays inside the 4 dp gap and the line: it does not reach the row above
    const slop = screen.getByTestId('chart-setup-note').props.hitSlop as { top: number }
    expect(slop.top).toBeLessThanOrEqual(4 + 1)
  })
})
