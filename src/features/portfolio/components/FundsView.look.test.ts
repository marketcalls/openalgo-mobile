import { contrastRatio } from '~/ui/contrast'
import { tokens } from '~/ui/v3-tokens'
import { freshInks, fundsFigureInk, fundsLook, staleInks } from './FundsView'

describe('the funds view stays readable', () => {
  test.each(['light', 'dark'] as const)(
    "Live %s: the headline's texts, fresh and stale, reach 4.5:1 on the canvas",
    (scheme) => {
      const look = fundsLook(scheme)
      for (const ink of [freshInks(look), staleInks(look)]) {
        for (const hex of [ink.caption, ink.available]) {
          expect(contrastRatio(hex, look.canvas)).toBeGreaterThanOrEqual(4.5)
        }
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: a row's label and figure, fresh and stale, and an M2M's green and red reach 4.5:1 on the surface",
    (scheme) => {
      const look = fundsLook(scheme)
      for (const ink of [freshInks(look), staleInks(look)]) {
        for (const hex of [ink.label, ink.figure, look.profit, look.loss]) {
          expect(contrastRatio(hex, look.surface)).toBeGreaterThanOrEqual(4.5)
        }
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    'Live %s: stale funds recede through quieter colours, never fainter than the caption',
    (scheme) => {
      const look = fundsLook(scheme)
      const fresh = freshInks(look)
      const stale = staleInks(look)
      expect(contrastRatio(stale.available, look.canvas)).toBeLessThan(
        contrastRatio(fresh.available, look.canvas),
      )
      expect(contrastRatio(stale.figure, look.surface)).toBeLessThan(
        contrastRatio(fresh.figure, look.surface),
      )
      expect(contrastRatio(stale.label, look.surface)).toBeLessThan(
        contrastRatio(fresh.label, look.surface),
      )
      expect(stale.label).toBe(look.text3)
      expect(stale.caption).toBe(fresh.caption)
    },
  )
})

// The funds view's look, pinned to the Paper boards "Portfolio / Live light / Funds" (a6S5;
// FundsView a6S8, headline a6S8.g, rows a6S8.a) and "Portfolio / Live dark / Funds" (a6QT;
// FundsView a6QY, headline a6QY.g, rows a6QY.a) in file "OpenAlgo Mobile v3"
// (01MAAQHKM6HBVERCW4HKKQRZE3), with the FundsView component's tones (CaEJ). If the board changes,
// change this too.
describe('the v3 funds view look', () => {
  test('Live dark', () => {
    expect(fundsLook('dark')).toEqual({
      canvas: '#040404',
      surface: '#0a0a0a',
      line: '#1e1e1e',
      grid: '#141414',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      profit: '#3ddf7d',
      loss: '#ff5e5e',
    })
  })

  test('Live light', () => {
    expect(fundsLook('light')).toEqual({
      canvas: '#f5f5f5',
      surface: '#ffffff',
      line: '#e3e3e3',
      grid: '#f0f0f0',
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
      const look = fundsLook(scheme)
      const roles: Record<string, string> = tokens.roles[scheme]
      for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: fresh funds' inks are the board's (caption text 3, figures text, labels text 2)",
    (scheme) => {
      const look = fundsLook(scheme)
      expect(freshInks(look)).toEqual({
        caption: look.text3,
        available: look.text,
        label: look.text2,
        figure: look.text,
      })
    },
  )

  test.each(['light', 'dark'] as const)(
    'Live %s: an M2M is green above zero, red below, and in the figure ink when flat or unknown',
    (scheme) => {
      const look = fundsLook(scheme)
      for (const ink of [freshInks(look), staleInks(look)]) {
        expect(fundsFigureInk(2962.5, true, look, ink)).toBe(look.profit)
        expect(fundsFigureInk(-418.75, true, look, ink)).toBe(look.loss)
        expect(fundsFigureInk(0, true, look, ink)).toBe(ink.figure)
        expect(fundsFigureInk(undefined, true, look, ink)).toBe(ink.figure)
        // an unsigned figure (used margin, collateral) never takes a tone
        expect(fundsFigureInk(-5, false, look, ink)).toBe(ink.figure)
      }
    },
  )
})
