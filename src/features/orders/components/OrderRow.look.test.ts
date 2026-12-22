import { tokens } from '~/ui/v3-tokens'
import { orderRowLook } from './OrderRow'

// WCAG relative luminance and contrast ratio, for the text the order row draws.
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

describe('the order row stays readable', () => {
  test.each(['light', 'dark'] as const)(
    'Live %s: every text colour reaches 4.5:1 on the row, the expanded row and the pill plate',
    (scheme) => {
      const look = orderRowLook(scheme)
      // the row's ground, and the raised ground of an expanded row and of the status pill
      for (const ground of [look.surface, look.raised]) {
        for (const ink of [look.text, look.text3, look.buy, look.sell]) {
          expect(contrast(ink, ground)).toBeGreaterThanOrEqual(4.5)
        }
      }
    },
  )
})

// The order row's look, pinned to the Paper boards "Orders / Live light" (a6OW; rows a6P0, expanded,
// and a6OZ) and "Orders / Live dark" (a6ON; rows a6OT, expanded, and a6OU) in file "OpenAlgo Mobile
// v3" (01MAAQHKM6HBVERCW4HKKQRZE3), with the StatusPill component's tones (CaV). If the board
// changes, change this too.
describe('the v3 order row look', () => {
  test('Live dark', () => {
    expect(orderRowLook('dark')).toEqual({
      surface: '#0a0a0a',
      raised: '#131313',
      grid: '#141414',
      line: '#1e1e1e',
      edge: '#636363',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      buy: '#5ea1ff',
      sell: '#fe973b',
      profit: '#3ddf7d',
      loss: '#ff5e5e',
    })
  })

  test('Live light', () => {
    expect(orderRowLook('light')).toEqual({
      surface: '#ffffff',
      raised: '#f6f6f6',
      grid: '#f0f0f0',
      line: '#e3e3e3',
      edge: '#808080',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
      buy: '#1957d2',
      sell: '#c14900',
      profit: '#007a34',
      loss: '#cd1622',
    })
  })

  test.each(['light', 'dark'] as const)(
    "Live %s: each colour is the v3 palette's role of the same name",
    (scheme) => {
      const look = orderRowLook(scheme)
      const roles: Record<string, string> = tokens.roles[scheme]
      for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
    },
  )
})
