import { contrastRatio } from '~/ui/contrast'
import { tokens } from '~/ui/v3-tokens'
import { portfolioLook } from './PortfolioScreen'

describe('the Portfolio tab stays readable', () => {
  test.each(['light', 'dark'] as const)(
    "Live %s: the tabs' labels, current and not, reach 4.5:1 on the body",
    (scheme) => {
      const look = portfolioLook(scheme)
      for (const ink of [look.text, look.text2]) {
        expect(contrastRatio(ink, look.surface)).toBeGreaterThanOrEqual(4.5)
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: the summary's captions, open count and every total or figure (green, red or flat) reach 4.5:1 on the canvas",
    (scheme) => {
      const look = portfolioLook(scheme)
      for (const ink of [look.text3, look.text2, look.text, look.profit, look.loss]) {
        expect(contrastRatio(ink, look.canvas)).toBeGreaterThanOrEqual(4.5)
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    'Live %s: the More icon reaches 3:1 on the canvas, as a control must',
    (scheme) => {
      const look = portfolioLook(scheme)
      expect(contrastRatio(look.text2, look.canvas)).toBeGreaterThanOrEqual(3)
    },
  )
})

// The Portfolio tab's look, pinned to the Paper boards "Portfolio / Live dark" (a6Q7; body
// a6Q8.f, tabs a6QB, summary a6QC), "Portfolio / Live light" (a6RJ; body a6RK.f, tabs a6RR,
// summary a6RQ), "Portfolio / Live dark / Holdings" (a6QI; summary a6QN) and "Portfolio / Live
// light / Holdings" (a6RU; summary a6S1) in file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3),
// with the Tabs (Ca1J) and PortfolioSummary (CaEI) components. If the board changes, change this too.
describe('the v3 Portfolio tab look', () => {
  test('Live dark', () => {
    expect(portfolioLook('dark')).toEqual({
      surface: '#0a0a0a',
      canvas: '#040404',
      line: '#1e1e1e',
      accent: '#f94ad3',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      profit: '#3ddf7d',
      loss: '#ff5e5e',
    })
  })

  test('Live light', () => {
    expect(portfolioLook('light')).toEqual({
      surface: '#ffffff',
      canvas: '#f5f5f5',
      line: '#e3e3e3',
      accent: '#c003a0',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
      profit: '#007a34',
      loss: '#cd1622',
    })
  })

  test.each(['light', 'dark'] as const)(
    "Live %s: each colour is the v3 palette's role of the same name",
    (scheme) => {
      const look = portfolioLook(scheme)
      const roles: Record<string, string> = tokens.roles[scheme]
      for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
    },
  )
})
