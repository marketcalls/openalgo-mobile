import { buttonOffLook } from './Button'
import { contrastRatio } from './contrast'
import { withAlpha } from './theme'
import { tokens } from './v3-tokens'

// A disabled button's look, the same in both looks: its fill at 12% over what is behind it (a
// secondary keeps its own grey fill) and its label in the muted text colour (text 3). The Paper
// file "OpenAlgo Mobile v3" draws no disabled button, so the values are the component's own.
// Pinned on purpose: a token change must show up as a failing test, not pass silently.
describe('the disabled button look', () => {
  test('Live light', () => {
    expect(buttonOffLook('light')).toEqual({ fillAlpha: 0.12, label: '#6e6e6e' })
  })

  test('Live dark', () => {
    expect(buttonOffLook('dark')).toEqual({ fillAlpha: 0.12, label: '#828282' })
  })

  test.each(['light', 'dark'] as const)("Live %s: the label is the palette's text 3", (scheme) => {
    expect(buttonOffLook(scheme).label).toBe(tokens.roles[scheme].text3)
    expect(buttonOffLook(scheme).label).toBe(tokens[scheme].mutedForeground)
  })
})

/** Each variant's live fill and label, read from the palette. */
const LIVE = (scheme: 'light' | 'dark') => {
  const r = tokens.roles[scheme]
  return {
    primary: { bg: r.ink, fg: r.onInk, solid: true },
    secondary: { bg: r.raised, fg: r.text, solid: false },
    destructive: { bg: r.loss, fg: r.onFill, solid: true },
    buy: { bg: r.buy, fg: r.onFill, solid: true },
    sell: { bg: r.sell, fg: r.onFill, solid: true },
  }
}

/** Every ground a button sits on: the page, the card, a raised panel and a sheet or popover. */
const GROUNDS = ['canvas', 'surface', 'raised', 'overlay'] as const

describe('a disabled button stays legible and plainly off', () => {
  test.each(['light', 'dark'] as const)(
    'Live %s: every variant keeps its label at 3:1 on its dimmed fill over every ground (as 0.5.1 did)',
    (scheme) => {
      const off = buttonOffLook(scheme)
      for (const [variant, live] of Object.entries(LIVE(scheme))) {
        const fill = live.solid ? withAlpha(live.bg, off.fillAlpha) : live.bg
        for (const ground of GROUNDS) {
          const ratio = contrastRatio(off.label, fill, tokens.roles[scheme][ground])
          expect([variant, ground, ratio >= 3]).toEqual([variant, ground, true])
        }
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    'Live %s: a solid fill dims to under a third of its live contrast with the ground, and the label sits 3:1 from the live one',
    (scheme) => {
      const off = buttonOffLook(scheme)
      for (const [variant, live] of Object.entries(LIVE(scheme))) {
        for (const ground of GROUNDS) {
          if (!live.solid) continue
          const behind = tokens.roles[scheme][ground]
          const dim = contrastRatio(withAlpha(live.bg, off.fillAlpha), behind)
          expect([variant, ground, dim < contrastRatio(live.bg, behind) / 3]).toEqual([
            variant,
            ground,
            true,
          ])
        }
        expect([variant, contrastRatio(off.label, live.fg) >= 3]).toEqual([variant, true])
      }
    },
  )
})
