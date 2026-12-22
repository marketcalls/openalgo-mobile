import { segmentedLook } from '~/ui/Segmented'
import { tokens } from '~/ui/v3-tokens'
import { modifySheetLook } from './ModifySheet'

// WCAG relative luminance and contrast ratio, for the text the modify sheet draws.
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

describe('the modify sheet stays readable', () => {
  test.each(['light', 'dark'] as const)(
    'Live %s: the head, the labels, the LTP and what stops the change reach 4.5:1 on the sheet',
    (scheme) => {
      const look = modifySheetLook(scheme)
      for (const ink of [look.text, look.text2, look.text3, look.buy, look.sell, look.loss])
        expect(contrast(ink, look.sheet)).toBeGreaterThanOrEqual(4.5)
    },
  )

  test.each(['light', 'dark'] as const)(
    'Live %s: a field value and its ₹ reach 4.5:1 on the field',
    (scheme) => {
      const look = modifySheetLook(scheme)
      expect(contrast(look.text, look.raised)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(look.text3, look.raised)).toBeGreaterThanOrEqual(4.5)
    },
  )

  test.each(['light', 'dark'] as const)(
    'Live %s: the types reach 4.5:1 on the track, the chosen one on its own ground',
    (scheme) => {
      const look = modifySheetLook(scheme)
      const { chosen, other } = segmentedLook(scheme)
      expect(contrast(look.text2, look.track)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(other.text, look.track)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(chosen.text, chosen.fill)).toBeGreaterThanOrEqual(4.5)
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: the chosen type's edge reaches 3:1 on the track, so beside the bare types (WCAG 1.4.11)",
    (scheme) => {
      const look = modifySheetLook(scheme)
      expect(contrast(segmentedLook(scheme).chosen.edge, look.track)).toBeGreaterThanOrEqual(3)
    },
  )
})

// The modify sheet's look, pinned to the Paper boards "Order ticket / Live light" (a6U4; sheet
// a6U7.f, rule a6U7.g, grabber a6U7.i, head a6U7.j, title row a6U7.r, type track a6U7.x, field
// a6U7.B.f, LTP a6U7.I) and "Order ticket / Live dark" (a6TZ; the same layers under a6U2), with
// "Order ticket / Live dark / SELL futures, view only" (a6U9) and "GTT ticket / Live dark / Price
// outside the triggers" (a6UY), in file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3). The file
// has no board of the modify sheet itself. If the boards change, change this too.
describe('the v3 modify sheet look', () => {
  test('Live dark', () => {
    expect(modifySheetLook('dark')).toEqual({
      canvas: '#040404',
      sheet: '#171717',
      line: '#1e1e1e',
      lineStrong: '#3d3d3d',
      edge: '#636363',
      raised: '#131313',
      track: '#0a0a0a',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      buy: '#5ea1ff',
      sell: '#fe973b',
      loss: '#ff5e5e',
    })
  })

  test('Live light', () => {
    expect(modifySheetLook('light')).toEqual({
      canvas: '#f5f5f5',
      sheet: '#ffffff',
      line: '#e3e3e3',
      lineStrong: '#cacaca',
      edge: '#808080',
      raised: '#f6f6f6',
      track: '#f6f6f6',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
      buy: '#1957d2',
      sell: '#c14900',
      loss: '#cd1622',
    })
  })

  test.each(['light', 'dark'] as const)(
    "Live %s: each colour is the v3 palette's role the board names",
    (scheme) => {
      const r = tokens.roles[scheme]
      const dark = scheme === 'dark'
      expect(modifySheetLook(scheme)).toEqual({
        canvas: r.canvas,
        sheet: r.overlay,
        line: r.line,
        lineStrong: r.lineStrong,
        edge: r.edge,
        raised: r.raised,
        // on the overlay the dark track drops to the surface; the chosen type is the shared
        // segmented look (src/ui/Segmented)
        track: dark ? r.surface : r.raised,
        text: r.text,
        text2: r.text2,
        text3: r.text3,
        buy: r.buy,
        sell: r.sell,
        loss: r.loss,
      })
    },
  )
})
