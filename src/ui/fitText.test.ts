// The one-line mono text's size, reckoned in JS (React Native 0.88's layout never reads
// minimumFontScale, so a text with adjustsFontSizeToFit shrinks without a floor and is never cut).
import { drawnScale, fitMonoSize, fitMonoWhole, MONO_EM, monoGlyphs, monoWidth } from './fitText'

/** The mono face's widest glyph: Menlo 0.602 em (CoreText); Android's monospace is 0.600. */
const MENLO_EM = 0.602

describe('monoWidth', () => {
  test('errs wide of every glyph the mono face draws', () => {
    expect(MONO_EM).toBeGreaterThanOrEqual(MENLO_EM)
    for (const [text, dp] of [
      ['NSE', 12],
      ['BANKNIFTY30DEC2658000PE', 16],
      ['-₹12,34,567.89', 30],
      ['+₹1,23,45,67,890.12', 39],
    ] as const) {
      expect([text, monoWidth(text, dp) > text.length * MENLO_EM * dp]).toEqual([text, true])
    }
  })

  test('counts a glyph, not a UTF-16 unit', () => {
    expect(monoWidth('₹', 10)).toBe(monoWidth('1', 10))
  })
})

describe('monoGlyphs', () => {
  test('the most glyphs whose estimate fits the room: one more does not', () => {
    for (const dp of [11, 14.3, 16]) {
      for (const room of [9, 40.7, 53.8, 61.2, 177, 300]) {
        const n = monoGlyphs(room, dp)
        expect([dp, room, monoWidth('X'.repeat(n), dp) <= room]).toEqual([dp, room, true])
        expect([dp, room, monoWidth('X'.repeat(n + 1), dp) > room]).toEqual([dp, room, true])
      }
    }
  })

  test('a text sized to fill its room fits it to the glyph, whatever the rounding', () => {
    for (const scale of [1, 1.3]) {
      for (const room of [40.7, 53.8, 61.2]) {
        const text = 'BANKNIFTY30DEC2552000CE'.slice(0, 8)
        const sp = fitMonoSize({ text, room, base: 30, floor: 1, scale })
        expect([scale, room, monoGlyphs(room, sp * scale)]).toEqual([scale, room, 8])
      }
    }
  })

  test('none in a room too small for one, or under nothing', () => {
    expect(monoGlyphs(5, 11)).toBe(0)
    expect(monoGlyphs(0, 11)).toBe(0)
    expect(monoGlyphs(-10, 11)).toBe(0)
  })
})

describe('drawnScale', () => {
  test('the OS font scale, bound by the text own multiplier when it has one', () => {
    expect(drawnScale(1.3, 1.3)).toBe(1.3)
    expect(drawnScale(2, 1.3)).toBe(1.3)
    expect(drawnScale(0.85, 1.3)).toBe(0.85)
    expect(drawnScale(2)).toBe(2)
    // 0 is React Native's "no bound"
    expect(drawnScale(2, 0)).toBe(2)
  })
})

describe('fitMonoSize', () => {
  const base = { base: 30, floor: 18 }

  test('a text that fits keeps its size', () => {
    expect(fitMonoSize({ ...base, text: '+₹50.00', room: 280, scale: 1 })).toBe(30)
    expect(fitMonoSize({ ...base, text: '+₹50.00', room: 280, scale: 1.3 })).toBe(30)
  })

  test('a text that does not shrinks until it fits, its estimate filling the room', () => {
    for (const scale of [1, 1.3]) {
      const text = '-₹1,23,45,678.90'
      const sp = fitMonoSize({ ...base, text, room: 280, scale })
      expect(sp).toBeLessThan(30)
      expect(sp).toBeGreaterThan(18)
      expect(monoWidth(text, sp * scale)).toBeCloseTo(280, 6)
    }
  })

  test('it shrinks no further than its floor, however long the text or narrow the room', () => {
    for (const scale of [1, 1.3, 2]) {
      for (const room of [280, 100, 10, 0, -5]) {
        const sp = fitMonoSize({ ...base, text: '-₹12,34,56,78,90,12,345.60', room, scale })
        expect([scale, room, sp]).toEqual([scale, room, 18])
      }
    }
  })

  test('a text that must show whole: one line while it fits, else its floor and more lines', () => {
    const at = (room: number, scale: number) =>
      fitMonoWhole({
        text: 'BANKNIFTY30DEC2658000PE',
        room,
        base: 18,
        floor: 13 / scale,
        line: 28,
        scale,
      })
    // fits at its size, and shrunk to fit: one line, its own line height
    expect(at(400, 1)).toEqual({ size: 18, oneLine: true, lineHeight: 28 })
    for (const scale of [1, 1.3]) {
      const fit = at(220, scale)
      expect(fit.oneLine).toBe(true)
      expect(fit.lineHeight).toBe(28)
      expect(monoWidth('BANKNIFTY30DEC2658000PE', fit.size * scale)).toBeCloseTo(220, 6)
    }
    // past the floor: the floor, and lines as tall for 13 as 28 is for 18
    for (const scale of [1, 1.3]) {
      const fit = at(150, scale)
      expect(fit.size * scale).toBeCloseTo(13, 9)
      expect(fit.oneLine).toBe(false)
      expect(fit.lineHeight).toBe(Math.round((fit.size * 28) / 18))
    }
  })

  test('a floor above the size is the size; an empty text keeps its size', () => {
    expect(fitMonoSize({ text: 'ABCDEFGHIJ', room: 10, base: 12, floor: 14, scale: 1 })).toBe(12)
    expect(fitMonoSize({ ...base, text: '', room: 10, scale: 1 })).toBe(30)
  })
})
