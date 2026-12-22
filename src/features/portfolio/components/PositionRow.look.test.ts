import { tokens } from '~/ui/v3-tokens'
import { closedInks, openInks, positionRowLook } from './PositionRow'

// WCAG relative luminance and contrast ratio, for the text the position row draws.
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

describe('the position row stays readable', () => {
  test.each(['light', 'dark'] as const)(
    'Live %s: every text colour of an open and a closed row reaches 4.5:1 on the row',
    (scheme) => {
      const look = positionRowLook(scheme)
      for (const ink of [openInks(look), closedInks(look)]) {
        for (const hex of [...Object.values(ink), look.profit, look.loss]) {
          expect(contrast(hex, look.surface)).toBeGreaterThanOrEqual(4.5)
        }
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    'Live %s: a closed row recedes through quieter colours, never fainter than the labels',
    (scheme) => {
      const look = positionRowLook(scheme)
      const open = openInks(look)
      const closed = closedInks(look)
      expect(contrast(closed.symbol, look.surface)).toBeLessThan(
        contrast(open.symbol, look.surface),
      )
      expect(contrast(closed.flat, look.surface)).toBeLessThan(contrast(open.flat, look.surface))
      expect(closed.figure).toBe(look.text3)
      expect(closed.label).toBe(open.label)
    },
  )
})

// The position row's look, pinned to the Paper boards "Portfolio / Live light" (a6RJ; rows a6RP,
// profit, a6RN, loss, and a6RM, closed) and "Portfolio / Live dark" (a6Q7; rows a6QD, profit,
// a6QF, loss, and a6QG, closed) in file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3), with
// the PositionRow component's tones (CaEH). If the board changes, change this too.
describe('the v3 position row look', () => {
  test('Live dark', () => {
    expect(positionRowLook('dark')).toEqual({
      surface: '#0a0a0a',
      grid: '#141414',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      profit: '#3ddf7d',
      loss: '#ff5e5e',
    })
  })

  test('Live light', () => {
    expect(positionRowLook('light')).toEqual({
      surface: '#ffffff',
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
      const look = positionRowLook(scheme)
      const roles: Record<string, string> = tokens.roles[scheme]
      for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: an open row's inks are the board's (symbol text, figures text 2, labels text 3)",
    (scheme) => {
      const look = positionRowLook(scheme)
      expect(openInks(look)).toEqual({
        symbol: look.text,
        label: look.text3,
        figure: look.text2,
        flat: look.text,
      })
    },
  )
})
