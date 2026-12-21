import { toneColors } from '~/ui/Badge'
import { buildTheme } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import { changeInk, chartOverlayLook, modePlate } from './ChartOverlay'

// WCAG relative luminance and contrast ratio, for the text the overlay line draws.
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

/**
 * What is behind the line's bare words: the chart page's ground (chartTheme's background) and its
 * grid lines (chartTheme's grid), which are also the loading cover and its skeleton rows.
 */
const grounds = (scheme: 'light' | 'dark') => [tokens[scheme].background, tokens[scheme].muted]

describe('the overlay line stays readable', () => {
  test.each(['light', 'dark'] as const)(
    'Live %s: Back, the symbol, the exchange, the price and the change reach 4.5:1 on the chart and its grid',
    (scheme) => {
      const look = chartOverlayLook(scheme)
      for (const ground of grounds(scheme)) {
        for (const [role, ink] of [
          ['text', look.text],
          ['text3', look.text3],
          ['profit', look.profit],
          ['loss', look.loss],
        ]) {
          expect([role, ground, contrast(ink as string, ground) >= 4.5]).toEqual([
            role,
            ground,
            true,
          ])
        }
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    'Live %s: LIVE and ANALYZE reach 4.5:1 on their own plates',
    (scheme) => {
      const look = chartOverlayLook(scheme)
      for (const mode of ['live', 'analyze'] as const) {
        const m = modePlate(mode, look)
        expect([mode, contrast(m.ink, m.plate) >= 4.5]).toEqual([mode, true])
      }
    },
  )

  // the figures, so a change to the danger tone shows here: 5.62:1 in Live light, 6.61:1 in Live
  // dark (the white word the danger tone had read 2.99:1 on the dark red)
  test.each([
    ['light', 5.62],
    ['dark', 6.61],
  ] as const)('Live %s: the LIVE word on its red plate reads %s:1', (scheme, ratio) => {
    const m = modePlate('live', chartOverlayLook(scheme))
    expect(contrast(m.ink, m.plate)).toBeCloseTo(ratio, 2)
  })

  test.each(['light', 'dark'] as const)(
    'Live %s: the One-tap chip reaches 4.5:1 on its plate',
    (scheme) => {
      const look = chartOverlayLook(scheme)
      expect(contrast(look.oneTapInk, look.oneTapPlate)).toBeGreaterThanOrEqual(4.5)
    },
  )

  test("Live light: the board's soft One-tap chip would read under 4.5:1, so it takes the solid warning form", () => {
    const r = tokens.roles.light
    expect(contrast(r.warning, r.warningSoft)).toBeLessThan(4.5)
    expect(chartOverlayLook('light')).toMatchObject({ oneTapPlate: r.warning, oneTapInk: r.onFill })
  })
})

// The overlay line's look, pinned to the Paper boards "Chart / Live light" (a6TR; line a6TW) and
// "Chart / Live dark" (a6TJ; line a6TP) in file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3),
// with the ChartOverlayLine component's tones (CaEN), the ModePlate's (CaU) and the Tag's warning
// tones (CaT). If the board changes, change this too.
describe('the v3 overlay line look', () => {
  test('Live dark', () => {
    expect(chartOverlayLook('dark')).toEqual({
      text: '#f3f3f3',
      text3: '#828282',
      profit: '#3ddf7d',
      loss: '#ff5e5e',
      onFill: '#0a0a0a',
      accent: '#f94ad3',
      accentSoft: '#401035',
      oneTapPlate: '#3a2c01',
      oneTapInk: '#f9c635',
    })
  })

  test('Live light', () => {
    expect(chartOverlayLook('light')).toEqual({
      text: '#0f0f0f',
      text3: '#6e6e6e',
      profit: '#007a34',
      loss: '#cd1622',
      onFill: '#ffffff',
      accent: '#c003a0',
      accentSoft: '#ffe6f7',
      oneTapPlate: '#976200',
      oneTapInk: '#ffffff',
    })
  })

  test.each(['light', 'dark'] as const)(
    "Live %s: each colour is the v3 palette's role of the same name",
    (scheme) => {
      const { oneTapPlate: _plate, oneTapInk: _ink, ...colours } = chartOverlayLook(scheme)
      const roles: Record<string, string> = tokens.roles[scheme]
      for (const [role, hex] of Object.entries(colours)) expect(hex).toBe(roles[role])
    },
  )

  test("Live dark: the One-tap chip is the board's warning tag, the warning word on its soft plate", () => {
    const r = tokens.roles.dark
    expect(chartOverlayLook('dark')).toMatchObject({
      oneTapPlate: r.warningSoft,
      oneTapInk: r.warning,
    })
  })

  test.each(['light', 'dark'] as const)(
    'Live %s: the price and the change are green up, red down and the text colour when flat',
    (scheme) => {
      const look = chartOverlayLook(scheme)
      expect(changeInk(1, look)).toBe(look.profit)
      expect(changeInk(-1, look)).toBe(look.loss)
      expect(changeInk(0, look)).toBe(look.text)
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: the board's mode plates: LIVE red (the loss fill, its word on-fill), ANALYZE in the accent inside a dashed edge",
    (scheme) => {
      const look = chartOverlayLook(scheme)
      expect(modePlate('live', look)).toEqual({
        plate: look.loss,
        edge: look.loss,
        edgeStyle: 'solid',
        ink: look.onFill,
      })
      expect(modePlate('analyze', look)).toEqual({
        plate: look.accentSoft,
        edge: look.accent,
        edgeStyle: 'dashed',
        ink: look.accent,
      })
    },
  )

  // Review 2026-12-21: the redesign drew LIVE black (or white) here, on a screen that places an
  // order in one tap, where every other screen draws it red. LIVE is the danger tone of the app's
  // Badge, the one StatusBadges' LIVE (and the review's ModeBadge) is drawn in.
  test.each(['light', 'dark'] as const)(
    "Live %s: LIVE is drawn in exactly StatusBadges' LIVE colours, the Badge's danger tone",
    (scheme) => {
      const danger = toneColors('danger', buildTheme(scheme))
      expect(modePlate('live', chartOverlayLook(scheme))).toMatchObject({
        plate: danger.bg,
        edge: danger.bg,
        ink: danger.fg,
      })
    },
  )
})
