import { tokens } from '~/ui/v3-tokens'
import { chartBarLook, controlInk, controlWeight } from './ChartBar'

// WCAG relative luminance and contrast ratio, for the text the chart bar draws.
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

const STATES = [
  { selected: false, disabled: false },
  { selected: true, disabled: false },
  { selected: false, disabled: true },
  { selected: true, disabled: true },
] as const

describe('the chart bar stays readable', () => {
  test.each(['light', 'dark'] as const)(
    'Live %s: the symbol and the interval reach 4.5:1 on the bar',
    (scheme) => {
      const look = chartBarLook(scheme)
      expect(contrast(look.text, look.overlay)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(look.text2, look.overlay)).toBeGreaterThanOrEqual(4.5)
    },
  )

  test.each(['light', 'dark'] as const)(
    'Live %s: BUY and SELL reach 4.5:1 on their own plates',
    (scheme) => {
      const look = chartBarLook(scheme)
      expect(contrast(look.onFill, look.buy)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(look.onFill, look.sell)).toBeGreaterThanOrEqual(4.5)
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: Draw's, Indicators' and More's words reach 4.5:1 on what is behind them, selected or not, enabled or not",
    (scheme) => {
      const look = chartBarLook(scheme)
      for (const state of STATES) {
        const { plate, ink } = controlInk(look, state)
        const ground = plate === 'transparent' ? look.overlay : plate
        expect([state, contrast(ink, ground) >= 4.5]).toEqual([state, true])
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    'Live %s: a disabled control recedes through a quieter colour at full strength, not a fade',
    (scheme) => {
      const look = chartBarLook(scheme)
      expect(controlInk(look, { selected: false, disabled: true })).toEqual({
        plate: 'transparent',
        ink: look.text3,
      })
      // the tools out while the page rebuilds: the plate stays, the accent gives way to text 2
      expect(controlInk(look, { selected: true, disabled: true })).toEqual({
        plate: look.accentSoft,
        ink: look.text2,
      })
      expect(contrast(look.text3, look.overlay)).toBeLessThan(contrast(look.text2, look.overlay))
    },
  )

  // Review 2026-12-21: text 3 alone sits only 1.53:1 (light) and 1.67:1 (dark) from the live text
  // 2, so a disabled Draw or Indicators read as live before the chart was ready. Its word also
  // drops a weight, 500 to 400, the way a disabled Button's label drops to the muted colour.
  test.each(['light', 'dark'] as const)(
    "Live %s: a disabled control's word is lighter than a live one's, 400 to the board's 500",
    (scheme) => {
      expect(controlWeight({ disabled: false })).toBe('500')
      expect(controlWeight({ disabled: true })).toBe('400')
      // text 3 is the quietest grey of the palette that keeps a word at 4.5:1 on the bar: the
      // edge grey, the next one down, is under it, so the colour cannot recede further
      const look = chartBarLook(scheme)
      expect(contrast(look.text3, look.overlay)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(tokens.roles[scheme].edge, look.overlay)).toBeLessThan(4.5)
    },
  )
})

// The chart bar's look, pinned to the Paper boards "Chart / Live light" (a6TR; bar a6TT) and
// "Chart / Live dark" (a6TJ; bar a6TQ) in file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3),
// with the MobileChartBar component's tones (CaE9). If the board changes, change this too.
describe('the v3 chart bar look', () => {
  test('Live dark', () => {
    expect(chartBarLook('dark')).toEqual({
      overlay: '#171717',
      line: '#1e1e1e',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      accent: '#f94ad3',
      accentSoft: '#401035',
      buy: '#5ea1ff',
      sell: '#fe973b',
      onFill: '#0a0a0a',
      shadow: '0px 8px 24px #00000080',
    })
  })

  test('Live light', () => {
    expect(chartBarLook('light')).toEqual({
      overlay: '#ffffff',
      line: '#e3e3e3',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
      accent: '#c003a0',
      accentSoft: '#ffe6f7',
      buy: '#1957d2',
      sell: '#c14900',
      onFill: '#ffffff',
      shadow: '0px 8px 24px #0f0f0f1f',
    })
  })

  test.each(['light', 'dark'] as const)(
    "Live %s: each colour is the v3 palette's role of the same name",
    (scheme) => {
      const { shadow: _shadow, ...colours } = chartBarLook(scheme)
      const roles: Record<string, string> = tokens.roles[scheme]
      for (const [role, hex] of Object.entries(colours)) expect(hex).toBe(roles[role])
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: the board's states: text 2 on no plate, the accent on the accent soft plate",
    (scheme) => {
      const look = chartBarLook(scheme)
      expect(controlInk(look, { selected: false, disabled: false })).toEqual({
        plate: 'transparent',
        ink: look.text2,
      })
      expect(controlInk(look, { selected: true, disabled: false })).toEqual({
        plate: look.accentSoft,
        ink: look.accent,
      })
    },
  )
})
