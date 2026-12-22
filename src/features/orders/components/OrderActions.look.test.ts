import { tokens } from '~/ui/v3-tokens'
import { orderActionsLook } from './OrderActions'

// WCAG relative luminance and contrast ratio, for the text the order actions draw.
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

describe('the order actions stay readable', () => {
  test.each(['light', 'dark'] as const)(
    'Live %s: the grid labels and figures reach 4.5:1 on the grid ground',
    (scheme) => {
      const look = orderActionsLook(scheme)
      expect(contrast(look.text, look.canvas)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(look.text3, look.canvas)).toBeGreaterThanOrEqual(4.5)
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: Cancel's label, the pending note and the button labels reach 4.5:1 on the expanded row",
    (scheme) => {
      const look = orderActionsLook(scheme)
      // Cancel has no fill: its label sits on the expanded row's raised ground
      expect(contrast(look.loss, look.raised)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(look.text3, look.raised)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(look.text, look.raised)).toBeGreaterThanOrEqual(4.5)
    },
  )
})

// The order actions' look, pinned to the Paper boards "Orders / Live light" (a6OW; expanded row
// a6P0, detail grid a6P0.u, Cancel a6P0.z) and "Orders / Live dark" (a6ON; expanded row a6OT,
// detail grid a6OT.u, Cancel a6OT.z) in file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3),
// with the Button component's danger outline (CaS). If the board changes, change this too.
describe('the v3 order actions look', () => {
  test('Live dark', () => {
    expect(orderActionsLook('dark')).toEqual({
      raised: '#131313',
      canvas: '#040404',
      line: '#1e1e1e',
      text: '#f3f3f3',
      text3: '#828282',
      loss: '#ff5e5e',
    })
  })

  test('Live light', () => {
    expect(orderActionsLook('light')).toEqual({
      raised: '#f6f6f6',
      canvas: '#f5f5f5',
      line: '#e3e3e3',
      text: '#0f0f0f',
      text3: '#6e6e6e',
      loss: '#cd1622',
    })
  })

  test.each(['light', 'dark'] as const)(
    "Live %s: each colour is the v3 palette's role of the same name",
    (scheme) => {
      const look = orderActionsLook(scheme)
      const roles: Record<string, string> = tokens.roles[scheme]
      for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
    },
  )
})
