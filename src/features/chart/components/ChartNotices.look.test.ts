import { render, screen } from '@testing-library/react-native'
import { createElement } from 'react'
import { StyleSheet, Text } from 'react-native'
import { tokens } from '~/ui/v3-tokens'
import { ChartNotices, chartNoticesLook } from './ChartNotices'

// WCAG relative luminance and contrast ratio, for the text the band carries.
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

describe('the notices band stays readable', () => {
  test.each(['light', 'dark'] as const)(
    "Live %s: the polling note's muted words and the plain text colour reach 4.5:1 on the band",
    (scheme) => {
      const look = chartNoticesLook(scheme)
      // the chart screen's polling note is a muted caption straight on the band's ground
      for (const ink of [tokens[scheme].mutedForeground, tokens[scheme].foreground]) {
        expect(contrast(ink, look.surface)).toBeGreaterThanOrEqual(4.5)
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: a neutral outcome's raised plate still shows on the band (it is not the band's ground)",
    (scheme) => {
      expect(tokens[scheme].muted).not.toBe(chartNoticesLook(scheme).surface)
    },
  )
})

// The notices band's look. No board draws it: it is pinned to the body of the Paper boards "Chart /
// Live light" (a6TR; body a6TS.f) and "Chart / Live dark" (a6TJ; body a6TK.f) and the ShellBanner
// component's line (CaF0; board "Watchlist / Live dark / Banners", a723) in file "OpenAlgo Mobile
// v3" (01MAAQHKM6HBVERCW4HKKQRZE3). If the boards change, change this too.
describe('the v3 notices band look', () => {
  test('Live dark', () => {
    expect(chartNoticesLook('dark')).toEqual({
      surface: '#0a0a0a',
      line: '#1e1e1e',
    })
  })

  test('Live light', () => {
    expect(chartNoticesLook('light')).toEqual({
      surface: '#ffffff',
      line: '#e3e3e3',
    })
  })

  test.each(['light', 'dark'] as const)(
    "Live %s: each colour is the v3 palette's role of the same name",
    (scheme) => {
      const roles: Record<string, string> = tokens.roles[scheme]
      for (const [role, hex] of Object.entries(chartNoticesLook(scheme))) {
        expect(hex).toBe(roles[role])
      }
    },
  )

  test('an empty band takes no height and shows no line: the chart meets the bar', async () => {
    await render(createElement(ChartNotices, null, null))
    const band = StyleSheet.flatten(screen.getByTestId('chart-notices').props.style)
    // no padding, margin or border of its own; whatever the edge draws is clipped by its 0 height
    expect(band).toEqual({ flexShrink: 0, overflow: 'hidden', backgroundColor: '#0a0a0a' })
    const edge = screen.getByTestId('chart-notices-edge')
    expect(StyleSheet.flatten(edge.props.style)).toEqual({
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      height: 1,
      backgroundColor: '#1e1e1e',
    })
    expect(edge.props.pointerEvents).toBe('none')
  })

  test('the line lies under the notices: a notice with its own ground paints over it', async () => {
    await render(
      createElement(ChartNotices, null, createElement(Text, { testID: 'a-notice' }, 'Polling')),
    )
    const kids = screen.getByTestId('chart-notices').children as { props: { testID?: string } }[]
    expect(kids.map((k) => k.props.testID)).toEqual(['chart-notices-edge', 'a-notice'])
  })
})
