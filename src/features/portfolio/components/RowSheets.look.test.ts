import { contrastRatio } from '~/ui/contrast'
import { tokens } from '~/ui/v3-tokens'
import { rowSheetLook } from './RowSheets'

describe('the row sheets stay readable', () => {
  test.each(['light', 'dark'] as const)(
    "Live %s: the title, subtitle and notes reach 4.5:1 on the board's ground and on the shared Sheet's",
    (scheme) => {
      const look = rowSheetLook(scheme)
      // the shared Sheet (src/ui/Sheet) draws its card on the palette's card colour
      for (const ground of [look.overlay, tokens[scheme].card]) {
        for (const hex of [look.text, look.text2]) {
          expect(contrastRatio(hex, ground)).toBeGreaterThanOrEqual(4.5)
        }
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: the figures' labels, figures and a P&L's green and red reach 4.5:1 on the figures' canvas",
    (scheme) => {
      const look = rowSheetLook(scheme)
      for (const hex of [look.text3, look.text, look.profit, look.loss]) {
        expect(contrastRatio(hex, look.canvas)).toBeGreaterThanOrEqual(4.5)
      }
    },
  )
})

// The row sheets' look, pinned to the Paper boards "Portfolio / Live light / Position sheet"
// (a6SC; sheet a6SE.d, head a6SF.b, figures a6SF.h, P&L a6SF.k@P&L) and "Portfolio / Live dark /
// Position sheet" (a6R0; sheet a6RA.d, head a6RB.b, figures a6RB.h, P&L a6RB.k@P&L) in file
// "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3), with the ActionSheetBody component's tones
// (CaEK). If the board changes, change this too.
describe('the v3 row sheets look', () => {
  test('Live dark', () => {
    expect(rowSheetLook('dark')).toEqual({
      overlay: '#171717',
      canvas: '#040404',
      line: '#1e1e1e',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      profit: '#3ddf7d',
      loss: '#ff5e5e',
    })
  })

  test('Live light', () => {
    expect(rowSheetLook('light')).toEqual({
      overlay: '#ffffff',
      canvas: '#f5f5f5',
      line: '#e3e3e3',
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
      const look = rowSheetLook(scheme)
      const roles: Record<string, string> = tokens.roles[scheme]
      for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
    },
  )
})
