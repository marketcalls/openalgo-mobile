import { contrastRatio } from '~/ui/contrast'
import { tokens } from '~/ui/v3-tokens'
import { chartNoticesLook } from '../components/ChartNotices'
import { chartScreenLook } from './ChartScreen'

describe('the chart screen stays readable', () => {
  test.each(['light', 'dark'] as const)(
    "Live %s: a failed page's or an unknown contract's message reaches 4.5:1 on the chart's area",
    (scheme) => {
      const look = chartScreenLook(scheme)
      expect(contrastRatio(look.text, look.surface)).toBeGreaterThanOrEqual(4.5)
    },
  )

  test.each(['light', 'dark'] as const)(
    'Live %s: the polling note reaches 4.5:1 on the notices band it sits on',
    (scheme) => {
      const look = chartScreenLook(scheme)
      // the note has no ground of its own: what is behind it is the band's
      const band = chartNoticesLook(scheme).surface
      expect(contrastRatio(look.text3, band)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(look.text3, look.surface)).toBeGreaterThanOrEqual(4.5)
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: Reload's word reaches 4.5:1 on the primary Button's fill",
    (scheme) => {
      expect(
        contrastRatio(tokens[scheme].primaryForeground, tokens[scheme].primary),
      ).toBeGreaterThanOrEqual(4.5)
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: the chart's area and its loading cover are the ground the overlay line was checked on",
    (scheme) => {
      // ChartOverlay.look.test checks the line's words on tokens.background (and the skeleton's
      // muted rows): the area under the line must be that ground
      expect(chartScreenLook(scheme).surface).toBe(tokens[scheme].background)
    },
  )
})

// The chart screen's look, pinned to the Paper boards "Chart / Live light" (a6TR; status bar
// a6TS.e, body a6TS.f, chart a6TX, bar strip a6TT) and "Chart / Live dark" (a6TJ; status bar
// a6TK.e, body a6TK.f, chart a6TN, bar strip a6TQ) in file "OpenAlgo Mobile v3"
// (01MAAQHKM6HBVERCW4HKKQRZE3), with the ToolFrame component's blank and note (CaEW). If the board
// changes, change this too.
describe('the v3 chart screen look', () => {
  test('Live dark', () => {
    expect(chartScreenLook('dark')).toEqual({
      canvas: '#040404',
      surface: '#0a0a0a',
      text: '#f3f3f3',
      text3: '#828282',
    })
  })

  test('Live light', () => {
    expect(chartScreenLook('light')).toEqual({
      canvas: '#f5f5f5',
      surface: '#ffffff',
      text: '#0f0f0f',
      text3: '#6e6e6e',
    })
  })

  test.each(['light', 'dark'] as const)(
    "Live %s: each colour is the v3 palette's role of the same name",
    (scheme) => {
      const roles: Record<string, string> = tokens.roles[scheme]
      for (const [role, hex] of Object.entries(chartScreenLook(scheme))) {
        expect(hex).toBe(roles[role])
      }
    },
  )
})
