import { ladderLook } from './Ladder'

// WCAG relative luminance and contrast ratio, for the prices the ladder draws.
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

// The grounds the ladder sits on: the sheet's overlay and the depth page's surface, per look.
const GROUNDS = { light: ['#ffffff'], dark: ['#171717', '#0a0a0a'] } as const

describe('depth prices stay readable', () => {
  test.each(['light', 'dark'] as const)(
    'Live %s: buy and sell prices reach 4.5:1 on every ground',
    (scheme) => {
      const look = ladderLook(scheme)
      for (const ground of GROUNDS[scheme]) {
        expect(contrast(look.buy, ground)).toBeGreaterThanOrEqual(4.5)
        expect(contrast(look.sell, ground)).toBeGreaterThanOrEqual(4.5)
      }
    },
  )
})

// The depth ladder's look, pinned to the Paper board "Market depth / Live light" (a6XE, levels
// frame a6XM.r) and "Market depth / Live dark" (a6X1, levels frame a6X4.r) in file "OpenAlgo
// Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3). If the board changes, change this too.
describe('the v3 depth ladder look', () => {
  test('Live dark', () => {
    expect(ladderLook('dark')).toEqual({
      line: '#1e1e1e',
      grid: '#141414',
      text: '#f3f3f3',
      text3: '#828282',
      buy: '#5ea1ff',
      sell: '#fe973b',
      buySoft: '#0e2648',
      sellSoft: '#412308',
    })
  })

  test('Live light', () => {
    expect(ladderLook('light')).toEqual({
      line: '#e3e3e3',
      grid: '#f0f0f0',
      text: '#0f0f0f',
      text3: '#6e6e6e',
      buy: '#1957d2',
      sell: '#c14900',
      buySoft: '#e4efff',
      sellSoft: '#ffe9d5',
    })
  })
})
