import { tokens } from '~/ui/v3-tokens'
import { tradeRowLook } from './TradeRow'

// WCAG relative luminance and contrast ratio, for the text the trade row draws.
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

describe('the trade row stays readable', () => {
  test.each(['light', 'dark'] as const)(
    'Live %s: every text colour reaches 4.5:1 on the row',
    (scheme) => {
      const look = tradeRowLook(scheme)
      for (const ink of [look.text, look.text3, look.buy, look.sell]) {
        expect(contrast(ink, look.surface)).toBeGreaterThanOrEqual(4.5)
      }
    },
  )
})

// The trade row's look, pinned to the Paper boards "Orders / Live light / Trades" (a6PO; rows a6PT,
// sell, and a6PS, buy) and "Orders / Live dark / Trades" (a6P5; rows a6PA, sell, and a6PB, buy) in
// file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3). If the board changes, change this too.
describe('the v3 trade row look', () => {
  test('Live dark', () => {
    expect(tradeRowLook('dark')).toEqual({
      surface: '#0a0a0a',
      grid: '#141414',
      text: '#f3f3f3',
      text3: '#828282',
      buy: '#5ea1ff',
      sell: '#fe973b',
    })
  })

  test('Live light', () => {
    expect(tradeRowLook('light')).toEqual({
      surface: '#ffffff',
      grid: '#f0f0f0',
      text: '#0f0f0f',
      text3: '#6e6e6e',
      buy: '#1957d2',
      sell: '#c14900',
    })
  })

  test.each(['light', 'dark'] as const)(
    "Live %s: each colour is the v3 palette's role of the same name",
    (scheme) => {
      const look = tradeRowLook(scheme)
      const roles: Record<string, string> = tokens.roles[scheme]
      for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
    },
  )
})
