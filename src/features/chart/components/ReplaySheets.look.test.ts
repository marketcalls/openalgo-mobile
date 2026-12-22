import { fireEvent, render, screen } from '@testing-library/react-native'
import { createElement } from 'react'
import { StyleSheet } from 'react-native'
import { contrastRatio } from '~/ui/contrast'
import { withAlpha } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import {
  arrowInk,
  dayInk,
  jumpInk,
  ReplayJumpSheet,
  ReplaySpeedSheet,
  replaySheetsLook,
  speedRowInk,
  timeEdge,
} from './ReplaySheets'

/**
 * What is behind the sheets' bare words: the specs' overlay ground, and the shared BottomSheet's
 * own panel (src/ui/BottomSheet draws it on the palette's card colour), which is what the app shows.
 */
const grounds = (scheme: 'light' | 'dark') => [
  replaySheetsLook(scheme).overlay,
  tokens[scheme].card,
]

/** `top` at `alpha` laid over `under`, both #rrggbb: what a faded layer shows. */
const blend = (top: string, alpha: number, under: string) => {
  const at = (hex: string, i: number) => Number.parseInt(hex.slice(i, i + 2), 16)
  const mix = (i: number) =>
    Math.round(at(top, i) * alpha + at(under, i) * (1 - alpha))
      .toString(16)
      .padStart(2, '0')
  return `#${mix(1)}${mix(3)}${mix(5)}`
}

describe('the replay sheets stay readable', () => {
  test.each(['light', 'dark'] as const)(
    "Live %s: the titles, the speeds, the month, the weekdays, every day, the time's label and the hint reach 4.5:1 on the specs' ground and on the shared sheet's",
    (scheme) => {
      const look = replaySheetsLook(scheme)
      for (const ground of grounds(scheme)) {
        for (const [role, ink] of [
          ['title', look.text],
          ['speed', speedRowInk(look, false).name],
          ['month', look.text],
          ['weekday', look.text3],
          ['loaded day', dayInk(look, true, false).ink],
          ['day outside the candles', dayInk(look, false, false).ink],
          ['label', look.text3],
          ['hint', look.text3],
        ] as const) {
          expect([role, ground, contrastRatio(ink, ground) >= 4.5]).toEqual([role, ground, true])
        }
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: the replay's speed reaches 4.5:1 and its tick 3:1 on the accent soft tint",
    (scheme) => {
      const look = replaySheetsLook(scheme)
      const on = speedRowInk(look, true)
      expect(on.tint).toBe(look.accentSoft)
      expect(contrastRatio(on.name, on.tint)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(on.tick, on.tint)).toBeGreaterThanOrEqual(3)
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: the chosen day's number reaches 4.5:1 on its plate, and its edge 3:1 on the sheet",
    (scheme) => {
      const look = replaySheetsLook(scheme)
      // chosen wins, loaded or not
      for (const loaded of [true, false]) {
        const { plate, edge, ink } = dayInk(look, loaded, true)
        expect([loaded, contrastRatio(ink, plate) >= 4.5]).toEqual([loaded, true])
        for (const ground of grounds(scheme)) {
          expect([loaded, ground, contrastRatio(edge, ground) >= 3]).toEqual([loaded, ground, true])
        }
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    'Live %s: the time reaches 4.5:1 in its raised box, and the clock 3:1',
    (scheme) => {
      const look = replaySheetsLook(scheme)
      expect(contrastRatio(look.text, look.raised)).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(look.text3, look.raised)).toBeGreaterThanOrEqual(3)
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: the jump's word reaches 4.5:1 on its plate, enabled or not",
    (scheme) => {
      const look = replaySheetsLook(scheme)
      for (const enabled of [true, false]) {
        const { plate, ink } = jumpInk(look, enabled)
        expect([enabled, contrastRatio(ink, plate) >= 4.5]).toEqual([enabled, true])
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    'Live %s: a month arrow reaches 3:1 on the sheet whether it moves or not, and a dead one stays quieter than a live one',
    (scheme) => {
      const look = replaySheetsLook(scheme)
      for (const ground of grounds(scheme)) {
        for (const moves of [true, false]) {
          expect([moves, ground, contrastRatio(arrowInk(look, moves), ground) >= 3]).toEqual([
            moves,
            ground,
            true,
          ])
        }
        expect(contrastRatio(arrowInk(look, false), ground)).toBeLessThan(
          contrastRatio(arrowInk(look, true), ground),
        )
      }
    },
  )

  test.each(['light', 'dark'] as const)(
    'Live %s: what cannot be used recedes through a quieter colour at full strength, not a fade',
    (scheme) => {
      const look = replaySheetsLook(scheme)
      expect(dayInk(look, false, false)).toEqual({
        plate: 'transparent',
        edge: 'transparent',
        ink: look.text3,
      })
      expect(arrowInk(look, false)).toBe(look.text3)
      expect(jumpInk(look, false)).toEqual({ plate: look.raised, edge: look.line, ink: look.text3 })
      expect(contrastRatio(look.text3, look.raised)).toBeLessThan(
        contrastRatio(look.onInk, look.ink),
      )
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: the faded forms the sheets leave behind would fall under 4.5:1: a day outside the candles at 40% and the IconButton's half-strength arrow",
    (scheme) => {
      const look = replaySheetsLook(scheme)
      for (const ground of grounds(scheme)) {
        expect(contrastRatio(blend(look.text3, 0.4, ground), ground)).toBeLessThan(4.5)
        expect(contrastRatio(blend(look.text2, 0.5, ground), ground)).toBeLessThan(4.5)
      }
    },
  )

  test("the Button's half-strength jump would fall under 4.5:1 in Live light, and the app's dimmed Button under it in Live dark", () => {
    const light = replaySheetsLook('light')
    const sheet = tokens.light.card
    expect(
      contrastRatio(blend(light.onInk, 0.5, sheet), blend(light.ink, 0.5, sheet)),
    ).toBeLessThan(4.5)
    const dark = replaySheetsLook('dark')
    // src/ui/Button in dark: a quarter of the ink, the word in the muted text colour
    expect(
      contrastRatio(tokens.dark.mutedForeground, withAlpha(dark.ink, 0.25), tokens.dark.card),
    ).toBeLessThan(4.5)
  })
})

const utc = (iso: string) => Date.parse(iso) / 1000
/** 07 Dec 2026, 10:15 IST. */
const T = utc('2026-12-07T04:45:00Z')
/**
 * The jump's words for 05 Dec 2026 at 15:30. The date is Intl's en-IN short date, so its words are
 * the platform's date data: CLDR 48 and before spell the year "26", CLDR 49 (ICU 79) "’26"
 * (U+2019). A phone shows its OS's form; the test pins the exact one its own ICU gives.
 */
const JUMP_5 =
  Number(process.versions.cldr?.split('.')[0]) >= 49
    ? 'Jump to 05 Dec ’26, 15:30'
    : 'Jump to 05 Dec 26, 15:30'
const styleOf = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style)

describe('the replay sheets as drawn (Live dark)', () => {
  const look = replaySheetsLook('dark')

  test("every speed is a 44 dp row; the replay's is the tinted one with its speed 600 in the accent and a tick, the rest plain, nothing faded", async () => {
    await render(
      createElement(ReplaySpeedSheet, { speed: 10, onSpeed: () => {}, onClose: () => {} }),
    )
    for (const id of [
      'replay-speed-0.25',
      'replay-speed-1',
      'replay-speed-10',
      'replay-speed-30',
    ]) {
      expect([id, styleOf(id).minHeight, styleOf(id).opacity]).toEqual([id, 44, undefined])
    }
    expect(styleOf('replay-speed-10').backgroundColor).toBe(look.accentSoft)
    expect(StyleSheet.flatten(screen.getByText('10x').props.style)).toMatchObject({
      color: look.accent,
      fontWeight: '600',
    })
    expect(screen.getAllByTestId('replay-speed-current')).toHaveLength(1)
    expect(styleOf('replay-speed-1').backgroundColor).toBe('transparent')
    expect(StyleSheet.flatten(screen.getByText('1x').props.style).color).toBe(look.text)
    expect(StyleSheet.flatten(screen.getByText('Replay speed').props.style)).toMatchObject({
      color: look.text,
      fontSize: 18,
      fontWeight: '600',
    })
  })

  async function jump() {
    await render(
      createElement(ReplayJumpSheet, {
        from: utc('2026-12-01T03:45:00Z'),
        to: T,
        current: null,
        onJump: () => {},
        onClose: () => {},
      }),
    )
  }

  test('its targets: the arrows 44 by 44, each day 44 high, the time 44 high, the jump 48 high', async () => {
    await jump()
    for (const id of ['replay-month-prev', 'replay-month-next']) {
      expect([id, styleOf(id).width, styleOf(id).height]).toEqual([id, 44, 44])
    }
    for (const d of [1, 7, 8, 31]) expect([d, styleOf(`replay-day-${d}`).height]).toEqual([d, 44])
    expect(styleOf('replay-jump-time').minHeight).toBe(44)
    expect(styleOf('replay-jump-confirm').minHeight).toBe(48)
  })

  test('a day outside the candles is text 3 at full strength; a chosen day is the chip; the jump wakes when a day is chosen', async () => {
    await jump()
    const words = (label: string) => StyleSheet.flatten(screen.getByText(label).props.style)
    expect(words('8')).toMatchObject({ color: look.text3 })
    expect(words('8').opacity).toBeUndefined()
    expect(words('5')).toMatchObject({ color: look.text })
    expect(styleOf('replay-jump-confirm')).toMatchObject({
      backgroundColor: look.raised,
      borderColor: look.line,
    })
    expect(styleOf('replay-jump-confirm').opacity).toBeUndefined()
    expect(words('Choose a day').color).toBe(look.text3)
    await fireEvent.press(screen.getByTestId('replay-day-5'))
    expect(words('5')).toMatchObject({ color: look.accent, fontWeight: '600' })
    expect(styleOf('replay-jump-confirm')).toMatchObject({ backgroundColor: look.ink })
    expect(StyleSheet.flatten(screen.getByText(JUMP_5).props.style).color).toBe(look.onInk)
  })

  test("the time's box takes the accent edge and its ring while it has focus", async () => {
    await jump()
    expect(styleOf('replay-jump-time')).toMatchObject({
      backgroundColor: look.raised,
      borderColor: look.edge,
      color: look.text,
    })
    expect(screen.queryByTestId('replay-jump-time-ring')).toBeNull()
    await fireEvent(screen.getByTestId('replay-jump-time'), 'focus')
    expect(styleOf('replay-jump-time').borderColor).toBe(look.accent)
    expect(styleOf('replay-jump-time-ring').borderColor).toBe(look.accent)
    await fireEvent(screen.getByTestId('replay-jump-time'), 'blur')
    expect(screen.queryByTestId('replay-jump-time-ring')).toBeNull()
  })
})

// The replay sheets' look. No board draws them: it is pinned to the components they follow in the
// Paper file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3): ChartSheet (CaF3), GoToDialog
// (Ca5O), MobileSheet (CaE6), Field (Ca1O), Input (Ca1E), IconButton (Ca1D) and Button (CaS), in
// their Live dark and Live light tones. If those change, change this too.
describe('the v3 replay sheets look', () => {
  test('Live dark', () => {
    expect(replaySheetsLook('dark')).toEqual({
      overlay: '#171717',
      raised: '#131313',
      line: '#1e1e1e',
      edge: '#636363',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      accent: '#f94ad3',
      accentSoft: '#401035',
      ink: '#f3f3f3',
      onInk: '#0a0a0a',
    })
  })

  test('Live light', () => {
    expect(replaySheetsLook('light')).toEqual({
      overlay: '#ffffff',
      raised: '#f6f6f6',
      line: '#e3e3e3',
      edge: '#808080',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
      accent: '#c003a0',
      accentSoft: '#ffe6f7',
      ink: '#0f0f0f',
      onInk: '#fcfcfc',
    })
  })

  test.each(['light', 'dark'] as const)(
    "Live %s: each colour is the v3 palette's role of the same name",
    (scheme) => {
      const look = replaySheetsLook(scheme)
      const roles: Record<string, string> = tokens.roles[scheme]
      for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: ChartSheet's rows: a speed in the text colour on no tint; the replay's speed and its tick in the accent on the accent soft tint",
    (scheme) => {
      const look = replaySheetsLook(scheme)
      expect(speedRowInk(look, false)).toEqual({
        tint: 'transparent',
        name: look.text,
        tick: look.accent,
      })
      expect(speedRowInk(look, true)).toEqual({
        tint: look.accentSoft,
        name: look.accent,
        tick: look.accent,
      })
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: a loaded day bare in the text colour; the chosen day the kit's chosen chip, the accent soft plate inside the accent edge, its number in the accent",
    (scheme) => {
      const look = replaySheetsLook(scheme)
      expect(dayInk(look, true, false)).toEqual({
        plate: 'transparent',
        edge: 'transparent',
        ink: look.text,
      })
      expect(dayInk(look, true, true)).toEqual({
        plate: look.accentSoft,
        edge: look.accent,
        ink: look.accent,
      })
    },
  )

  test.each(['light', 'dark'] as const)(
    "Live %s: the jump is the primary button, the on-ink word on the ink; a live arrow is the text colour; the time's edge takes the accent while it has focus",
    (scheme) => {
      const look = replaySheetsLook(scheme)
      expect(jumpInk(look, true)).toEqual({ plate: look.ink, edge: 'transparent', ink: look.onInk })
      expect(arrowInk(look, true)).toBe(look.text)
      expect(timeEdge(look, false)).toBe(look.edge)
      expect(timeEdge(look, true)).toBe(look.accent)
    },
  )
})
