import { tokens } from '~/ui/v3-tokens'
import { holdingRowLook, holdingToneInk } from './HoldingRow'

// WCAG relative luminance and contrast ratio, for the text the holding row draws.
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

describe('the holding row stays readable', () => {
  test.each(['light', 'dark'] as const)(
    'Live %s: every text colour of the row reaches 4.5:1 on the row',
    (scheme) => {
      const look = holdingRowLook(scheme)
      for (const hex of [look.text, look.text2, look.text3, look.profit, look.loss]) {
        expect(contrast(hex, look.surface)).toBeGreaterThanOrEqual(4.5)
      }
    },
  )
})

// The holding row's look, pinned to the Paper boards "Portfolio / Live light / Holdings" (a6RU;
// rows a6S0, profit, and a6RX, loss) and "Portfolio / Live dark / Holdings" (a6QI; rows a6QO,
// profit, and a6QR, loss) in file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3), with the
// PositionRow component's tones (CaEH). If the board changes, change this too.
describe('the v3 holding row look', () => {
  test('Live dark', () => {
    expect(holdingRowLook('dark')).toEqual({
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
    expect(holdingRowLook('light')).toEqual({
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
      const look = holdingRowLook(scheme)
      const roles: Record<string, string> = tokens.roles[scheme]
      for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
    },
  )

  test.each(['light', 'dark'] as const)(
    'Live %s: a P&L is green above zero, red below, and in the text colour when flat or unknown',
    (scheme) => {
      const look = holdingRowLook(scheme)
      expect(holdingToneInk(8402.5, look)).toBe(look.profit)
      expect(holdingToneInk(-210, look)).toBe(look.loss)
      expect(holdingToneInk(0, look)).toBe(look.text)
      expect(holdingToneInk(undefined, look)).toBe(look.text)
    },
  )
})
