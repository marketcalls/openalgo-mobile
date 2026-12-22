import { render, screen, userEvent } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import { SafeAreaInsetsContext } from 'react-native-safe-area-context'
import { type AuthControl, AuthControlContext } from '~/core/auth/contract'
import { PREFS_DEFAULTS, usePrefs } from '~/core/config/prefs'
import type { ServerProfile } from '~/core/config/profile'
import { useConnection } from '~/core/services/connection'
import { type Services, ServicesProvider } from '~/core/services/services'
import { VIEW_ONLY_REASON } from '~/market/tradeAccess'
import { contrastRatio } from '~/ui/contrast'
import { segmentInk } from '~/ui/Segmented'
import { ThemeProvider } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import {
  CHOICE_MIN_HEIGHT,
  ONE_TAP_SCREEN_COPY,
  OneTapScreen,
  oneTapLook,
  QTY_MIN_HEIGHT,
  QTY_WIDTH,
  ROW_MIN_HEIGHT,
  STEP_SIZE,
  stepInk,
} from './OneTapScreen'

// the header is the account sub-screens' own (ScreenHeader.look.test.tsx pins it)
jest.mock('expo-router', () => ({ Stack: { Screen: () => null } }))

const SCHEMES = ['light', 'dark'] as const

const PROFILE = {
  id: 'p0123456789ab',
  restOrigin: 'https://algo.example.com',
  wsUrl: 'wss://algo.example.com/ws',
  feedMode: 'live',
  httpWarningAcked: false,
  serverVersion: '2.0.3.7',
  broker: 'zerodha',
  createdAt: 0,
  lastFeedRetryAt: null,
} as unknown as ServerProfile

// the screen reads the saved profile's broker and the stored caps (none yet)
const SERVICES = {
  profile: { get: () => PROFILE },
  caps: { get: () => null },
} as unknown as Services

/** A sign-in without Trading: the one-tap switch is disabled, with the reason. */
const VIEW_ONLY = {
  getState: () => ({ viewOnly: true }),
  subscribe: () => () => {},
} as unknown as AuthControl

const NO_INSETS = { top: 0, bottom: 0, left: 0, right: 0 }

/** `top` at `alpha` laid over `under`, both #rrggbb: what a faded layer shows. */
const blend = (top: string, alpha: number, under: string) => {
  const at = (hex: string, i: number) => Number.parseInt(hex.slice(i, i + 2), 16)
  const mix = (i: number) =>
    Math.round(at(top, i) * alpha + at(under, i) * (1 - alpha))
      .toString(16)
      .padStart(2, '0')
  return `#${mix(1)}${mix(3)}${mix(5)}`
}

const flat = (testID: string) =>
  StyleSheet.flatten(screen.getByTestId(testID, { includeHiddenElements: true }).props.style)

async function show(theme: 'light' | 'dark', auth?: AuthControl) {
  usePrefs.setState({
    theme,
    chartOneTap: false,
    oneTapDefaults: PREFS_DEFAULTS.oneTapDefaults,
  })
  await render(
    <SafeAreaInsetsContext.Provider value={NO_INSETS}>
      <ServicesProvider value={SERVICES}>
        <AuthControlContext.Provider value={auth ?? null}>
          <ThemeProvider>
            <OneTapScreen />
          </ThemeProvider>
        </AuthControlContext.Provider>
      </ServicesProvider>
    </SafeAreaInsetsContext.Provider>,
  )
}

beforeEach(() => {
  useConnection.getState().reset()
})

describe('one-tap trading stays readable', () => {
  test.each(SCHEMES)('Live %s: every word reaches 4.5:1 on the body', (scheme) => {
    const look = oneTapLook(scheme)
    for (const [role, hex] of [
      ['text', look.text],
      ['text2', look.text2],
      ['text3', look.text3],
    ] as const) {
      expect([role, contrastRatio(hex, look.surface) >= 4.5]).toEqual([role, true])
    }
  })

  test.each(SCHEMES)(
    "Live %s: a product's code reaches 4.5:1 on its plate, chosen or not",
    (scheme) => {
      const look = oneTapLook(scheme)
      for (const on of [true, false]) {
        const ink = segmentInk(scheme, on)
        // a bare segment shows the track through it
        const plate = ink.fill === 'transparent' ? look.raised : ink.fill
        expect([on, contrastRatio(ink.text, plate) >= 4.5]).toEqual([on, true])
      }
    },
  )

  // review 2026-12-22: the chosen default product goes straight into a one-tap MARKET order, with
  // no review, and the faint lift (a surface plate inside the line) read 1.07 to 1.28:1 on its track
  test.each(SCHEMES)(
    'Live %s: the chosen product is told apart at 3:1, its edge against the track and the bare segment beside it',
    (scheme) => {
      const look = oneTapLook(scheme)
      const chosen = segmentInk(scheme, true)
      const other = segmentInk(scheme, false)
      // the bare segment beside it is the track itself
      expect(other.fill).toBe('transparent')
      expect(contrastRatio(chosen.edge, look.raised)).toBeGreaterThanOrEqual(3)
      expect(contrastRatio(chosen.fill, look.raised)).toBeLessThan(3)
      // and it is set in the heavier weight
      expect([chosen.weight, other.weight]).toEqual(['600', '500'])
    },
  )

  test.each(SCHEMES)(
    "Live %s: the number and each step's mark reach 4.5:1 in the quantity, at its end too",
    (scheme) => {
      const look = oneTapLook(scheme)
      // the three boxes are unfilled: the body's surface is behind the number and the marks
      expect(contrastRatio(look.text, look.surface)).toBeGreaterThanOrEqual(4.5)
      for (const enabled of [true, false]) {
        expect([enabled, contrastRatio(stepInk(look, enabled), look.surface) >= 4.5]).toEqual([
          enabled,
          true,
        ])
      }
      // each box's edge is seen against the body (3:1, a boundary), and against the raised track
      // over it
      expect(contrastRatio(look.edge, look.surface)).toBeGreaterThanOrEqual(3)
      expect(contrastRatio(look.edge, look.raised)).toBeGreaterThanOrEqual(3)
    },
  )

  test.each(SCHEMES)(
    'Live %s: a step at its end recedes through a quieter colour at full strength, not a fade',
    (scheme) => {
      const look = oneTapLook(scheme)
      expect(stepInk(look, false)).toBe(look.text3)
      expect(contrastRatio(stepInk(look, false), look.surface)).toBeLessThan(
        contrastRatio(stepInk(look, true), look.surface),
      )
      // review 2026-12-22: text 2 and text 3 were 1.53 to 1.67:1 apart, too close to tell a live
      // step from a dead one; the text colour and text 3 are 3:1 apart at the least
      expect(contrastRatio(stepInk(look, true), stepInk(look, false))).toBeGreaterThanOrEqual(3)
    },
  )

  test.each(SCHEMES)("Live %s: the app's 40% faded step would fall under 4.5:1", (scheme) => {
    const look = oneTapLook(scheme)
    expect(contrastRatio(blend(look.text, 0.4, look.surface), look.surface)).toBeLessThan(4.5)
  })

  test.each(SCHEMES)(
    'Live %s: the view-only reason reaches 4.5:1 on its warning plate',
    async (scheme) => {
      await show(scheme, VIEW_ONLY)
      const status = tokens.status[scheme]
      const note = screen.getByTestId('view-only-note')
      expect(note).toHaveTextContent(VIEW_ONLY_REASON)
      expect(flat('view-only-note').color).toBe(status.onWarning)
      expect(contrastRatio(status.onWarning, status.warning)).toBeGreaterThanOrEqual(4.5)
      expect(screen.getByTestId('pref-chart-onetap').props.disabled).toBe(true)
    },
  )

  test('the switch lane, each product, each step and the number are 44 dp targets at the least', () => {
    expect(ROW_MIN_HEIGHT).toBeGreaterThanOrEqual(44)
    expect(CHOICE_MIN_HEIGHT).toBeGreaterThanOrEqual(44)
    expect(STEP_SIZE).toBeGreaterThanOrEqual(44)
    expect(QTY_MIN_HEIGHT).toBeGreaterThanOrEqual(44)
  })
})

// The screen's look: the boards "One-tap trading / Live dark" (a709) and "One-tap trading / Live
// light" (a719) of the Paper file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3), drawn by the
// AccountPage component (CaEY, page "one-tap"), read 2026-12-22, in their Live dark and Live light
// tones, with the departures OneTapScreen.tsx records. If the boards change, change this too.
describe('the v3 one-tap look', () => {
  test('Live dark', () => {
    expect(oneTapLook('dark')).toEqual({
      surface: '#0a0a0a',
      raised: '#131313',
      line: '#1e1e1e',
      edge: '#636363',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
    })
  })

  test('Live light', () => {
    expect(oneTapLook('light')).toEqual({
      surface: '#ffffff',
      raised: '#f6f6f6',
      line: '#e3e3e3',
      edge: '#808080',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
    })
  })

  test.each(SCHEMES)("Live %s: each colour is the v3 palette's role of the same name", (scheme) => {
    const look = oneTapLook(scheme)
    const roles: Record<string, string> = tokens.roles[scheme]
    for (const [role, hex] of Object.entries(look)) expect([role, hex]).toEqual([role, roles[role]])
  })

  test("a product: the chosen one in the app's selected-segment look (accent soft, accent edge and word, 600), the other bare in text 2", () => {
    expect(segmentInk('dark', true)).toEqual({
      fill: '#401035',
      edge: '#f94ad3',
      text: '#f94ad3',
      weight: '600',
    })
    expect(segmentInk('light', true)).toEqual({
      fill: '#ffe6f7',
      edge: '#c003a0',
      text: '#c003a0',
      weight: '600',
    })
    expect(segmentInk('light', false)).toEqual({
      fill: 'transparent',
      edge: 'transparent',
      text: '#525252',
      weight: '500',
    })
  })

  test("a step's mark: the text colour, and text 3 at its end", () => {
    expect(stepInk(oneTapLook('dark'), true)).toBe('#f3f3f3')
    expect(stepInk(oneTapLook('dark'), false)).toBe('#828282')
    expect(stepInk(oneTapLook('light'), true)).toBe('#0f0f0f')
    expect(stepInk(oneTapLook('light'), false)).toBe('#6e6e6e')
  })
})

describe('one-tap trading draws the specs', () => {
  test.each(SCHEMES)(
    'Live %s: the body on the surface; the switch a plain row with its caption under it',
    async (scheme) => {
      const look = oneTapLook(scheme)
      await show(scheme)
      const page = screen.getByTestId('onetap-screen')
      expect(StyleSheet.flatten(page.props.style).backgroundColor).toBe(look.surface)
      // AccountPage: 16 dp in, its blocks 16 apart
      expect(StyleSheet.flatten(page.props.contentContainerStyle)).toMatchObject({
        padding: 16,
        gap: 16,
      })
      // the switch's group: its row, its caption and the view-only reason 4 apart
      expect(flat('onetap-switch-group')).toMatchObject({ gap: 4 })
      // a plain row inside the page's padding: at least 48, the words and the switch 16 apart
      const row = flat('onetap-row')
      expect(row).toMatchObject({
        minHeight: ROW_MIN_HEIGHT,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 16,
      })
      expect(ROW_MIN_HEIGHT).toBe(48)
      for (const key of [
        'marginHorizontal',
        'marginLeft',
        'marginRight',
        'paddingLeft',
        'paddingRight',
      ] as const) {
        expect([key, row[key]]).toEqual([key, undefined])
      }
      expect(flat('onetap-row-title')).toMatchObject({
        fontSize: 16,
        lineHeight: 24,
        fontWeight: '400',
        color: look.text,
      })
      expect(flat('pref-chart-onetap-caption')).toMatchObject({
        fontSize: 12,
        lineHeight: 16,
        color: look.text3,
      })
      // "Defaults" is the page's heading, in sentence case, its caption 4 under it
      expect(flat('onetap-defaults-group')).toMatchObject({ gap: 4 })
      const heading = flat('onetap-defaults-label')
      expect(heading).toMatchObject({
        fontSize: 18,
        lineHeight: 28,
        fontWeight: '600',
        paddingTop: 8,
        color: look.text,
      })
      expect(heading.textTransform).toBeUndefined()
      expect(heading.letterSpacing).toBeUndefined()
      expect(flat('onetap-defaults-caption')).toMatchObject({
        fontSize: 12,
        lineHeight: 16,
        color: look.text3,
      })
      // no word on the screen fades
      for (const id of ['onetap-row-title', 'pref-chart-onetap-caption', 'onetap-defaults-label']) {
        expect([id, flat(id).opacity]).toEqual([id, undefined])
      }
    },
  )

  test.each(SCHEMES)(
    "Live %s: each segment under the line's rule, its name a 600 title, its exchanges in the sans face",
    async (scheme) => {
      const look = oneTapLook(scheme)
      await show(scheme)
      for (const key of ['EQUITY', 'FNO', 'CURRENCY', 'COMMODITY']) {
        expect([key, flat(`onetap-${key}`)]).toEqual([
          key,
          expect.objectContaining({
            borderTopWidth: 1,
            borderTopColor: look.line,
            paddingTop: 16,
            gap: 12,
          }),
        ])
        expect([key, flat(`onetap-${key}-label`)]).toEqual([
          key,
          expect.objectContaining({
            fontSize: 16,
            lineHeight: 24,
            fontWeight: '600',
            color: look.text,
          }),
        ])
        const exchanges = flat(`onetap-${key}-exchanges`)
        expect([key, exchanges]).toEqual([
          key,
          expect.objectContaining({ fontSize: 12, lineHeight: 16, color: look.text3 }),
        ])
        expect([key, exchanges.fontFamily]).toEqual([key, undefined])
      }
    },
  )

  test.each(SCHEMES)(
    'Live %s: Product is a Segmented at 44 under its caption, its legend under it, 4 apart',
    async (scheme) => {
      const look = oneTapLook(scheme)
      await show(scheme)
      expect(flat('onetap-EQUITY-product')).toMatchObject({ gap: 4 })
      const label = flat('onetap-EQUITY-product-label')
      expect(label).toMatchObject({ fontSize: 12, lineHeight: 16, color: look.text3 })
      expect(label.fontWeight).toBeUndefined()
      expect(flat('onetap-EQUITY-product-hint')).toMatchObject({
        fontSize: 12,
        lineHeight: 16,
        color: look.text3,
      })
      expect(flat('onetap-EQUITY-products')).toMatchObject({
        backgroundColor: look.raised,
        borderRadius: 6,
        paddingHorizontal: 2,
      })
      // CNC is the equity default, MIS the other
      for (const [id, on] of [
        ['onetap-EQUITY-CNC', true],
        ['onetap-EQUITY-MIS', false],
      ] as const) {
        const ink = segmentInk(scheme, on)
        expect([id, flat(id).minHeight]).toEqual([id, CHOICE_MIN_HEIGHT])
        expect([id, flat(`${id}-plate`)]).toEqual([
          id,
          expect.objectContaining({
            borderRadius: 4,
            borderWidth: 1,
            backgroundColor: ink.fill,
            borderColor: ink.edge,
          }),
        ])
        expect([id, flat(`${id}-text`)]).toEqual([
          id,
          expect.objectContaining({
            fontSize: 14,
            lineHeight: 20,
            fontWeight: ink.weight,
            color: ink.text,
          }),
        ])
      }
      // choosing moves the chosen look
      await userEvent.press(screen.getByTestId('onetap-EQUITY-MIS'))
      expect(flat('onetap-EQUITY-MIS-plate')).toMatchObject({
        backgroundColor: segmentInk(scheme, true).fill,
        borderColor: segmentInk(scheme, true).edge,
      })
      expect(flat('onetap-EQUITY-MIS-text')).toMatchObject({
        color: segmentInk(scheme, true).text,
        fontWeight: '600',
      })
      expect(flat('onetap-EQUITY-CNC-plate').backgroundColor).toBe('transparent')
    },
  )

  test.each(SCHEMES)(
    'Live %s: the quantity is three unfilled boxes 8 apart, the unit 8 after them',
    async (scheme) => {
      const look = oneTapLook(scheme)
      await show(scheme)
      expect(flat('onetap-FNO-quantity')).toMatchObject({ gap: 4 })
      const label = flat('onetap-FNO-quantity-label')
      expect(label).toMatchObject({ fontSize: 12, lineHeight: 16, color: look.text3 })
      expect(label.fontWeight).toBeUndefined()
      expect(flat('onetap-FNO-qty-row')).toMatchObject({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
      })
      const box = flat('onetap-FNO-qty-box')
      expect(box).toMatchObject({ flexDirection: 'row', alignItems: 'center', gap: 8 })
      expect([box.backgroundColor, box.borderWidth]).toEqual([undefined, undefined])
      // each box its own 1 dp edge, radius 6, unfilled; the edge holds 3:1 (see above)
      for (const id of ['onetap-FNO-dec', 'onetap-FNO-qty', 'onetap-FNO-inc']) {
        expect([id, flat(id)]).toEqual([
          id,
          expect.objectContaining({ borderWidth: 1, borderColor: look.edge, borderRadius: 6 }),
        ])
        expect([id, flat(id).backgroundColor]).toEqual([id, undefined])
      }
      const qty = flat('onetap-FNO-qty')
      expect(qty).toMatchObject({
        width: QTY_WIDTH,
        minHeight: QTY_MIN_HEIGHT,
        textAlign: 'center',
        fontSize: 16,
        lineHeight: 24,
        color: look.text,
      })
      expect(qty.fontFamily).toBeTruthy()
      expect(flat('onetap-FNO-dec')).toMatchObject({ width: STEP_SIZE, height: STEP_SIZE })
      expect(flat('onetap-FNO-inc')).toMatchObject({ width: STEP_SIZE, height: STEP_SIZE })
      // at 1, "−" cannot go further: its mark in text 3 at full strength; "+" in the text colour
      expect(screen.getByTestId('onetap-FNO-dec')).toBeDisabled()
      expect(flat('onetap-FNO-dec-mark').color).toBe(stepInk(look, false))
      expect(flat('onetap-FNO-inc-mark').color).toBe(stepInk(look, true))
      expect(flat('onetap-FNO-inc-mark').color).toBe(look.text)
      for (const id of ['onetap-FNO-dec', 'onetap-FNO-inc', 'onetap-FNO-qty-box']) {
        expect([id, flat(id).opacity]).toEqual([id, undefined])
      }
      const unit = flat('onetap-FNO-unit')
      expect(unit).toMatchObject({ fontSize: 14, lineHeight: 20, color: look.text2 })
      expect(unit.fontFamily).toBeTruthy()
      // the unit is still read at 4.5:1 or more on the body
      expect(contrastRatio(unit.color as string, look.surface)).toBeGreaterThanOrEqual(4.5)
      await userEvent.press(screen.getByTestId('onetap-FNO-inc'))
      expect(screen.getByTestId('onetap-FNO-dec')).toBeEnabled()
      expect(flat('onetap-FNO-dec-mark').color).toBe(stepInk(look, true))
    },
  )

  test('the words stay as they were', async () => {
    await show('dark')
    const words = (id: string) => screen.getByTestId(id).props.children
    expect(words('onetap-row-title')).toBe('One-tap chart trading')
    expect(words('pref-chart-onetap-caption')).toBe(
      'BUY and SELL on the chart send a MARKET order at once, with no review.',
    )
    expect(words('onetap-defaults-label')).toBe('Defaults')
    expect(words('onetap-defaults-caption')).toBe(ONE_TAP_SCREEN_COPY.defaultsCaption)
    expect(words('onetap-EQUITY-label')).toBe('Equity')
    expect(words('onetap-EQUITY-exchanges')).toBe('NSE · BSE')
    expect(words('onetap-FNO-label')).toBe('F&O')
    expect(words('onetap-FNO-exchanges')).toBe('NFO · BFO')
    expect(words('onetap-EQUITY-product-label')).toBe('Product')
    expect(words('onetap-EQUITY-product-hint')).toBe('CNC: delivery · MIS: intraday')
    expect(words('onetap-FNO-product-hint')).toBe('NRML: carry forward · MIS: intraday')
    expect(words('onetap-EQUITY-quantity-label')).toBe('Quantity (shares)')
    expect(words('onetap-FNO-quantity-label')).toBe('Quantity (lots)')
    expect(words('onetap-FNO-dec-mark')).toBe('−')
    expect(words('onetap-FNO-inc-mark')).toBe('+')
    expect(words('onetap-EQUITY-unit')).toBe('share')
    expect(words('onetap-FNO-unit')).toBe('lot')
    expect(screen.getByTestId('pref-chart-onetap')).toHaveProp(
      'accessibilityLabel',
      'One-tap chart trading',
    )
    expect(screen.getByTestId('onetap-EQUITY-products')).toHaveProp('accessibilityLabel', 'Product')
    expect(screen.getByTestId('onetap-FNO-dec')).toHaveProp('accessibilityLabel', 'One lot less')
    expect(screen.getByTestId('onetap-FNO-inc')).toHaveProp('accessibilityLabel', 'One lot more')
    expect(screen.getByTestId('onetap-EQUITY-dec')).toHaveProp(
      'accessibilityLabel',
      'One share less',
    )
    expect(screen.getByTestId('onetap-EQUITY-qty')).toHaveProp(
      'accessibilityLabel',
      'Equity quantity in shares',
    )
  })
})

// A 360 dp phone at the OS font scale 1.0 and 1.3 (ux-bar G9). RNTL lays nothing out, so a text's
// width is reckoned from its glyphs' advances: every glyph of the mono face is 0.602 em (Menlo,
// CoreText; Android's monospace is 0.600 em), and a sans word is bounded by that advance, which is
// wider.
describe.each([1, 1.3])('one-tap trading at 360 dp and font scale %s', (scale) => {
  const MONO_EM = 0.602
  const WIDTH = 360
  const num = (v: unknown) => (typeof v === 'number' ? v : 0)
  /** The scale a text is drawn at: the OS's, up to its own cap. */
  const at = (id: string) =>
    Math.min(scale, screen.getByTestId(id).props.maxFontSizeMultiplier ?? Number.POSITIVE_INFINITY)

  test('the stepper, the number and the unit hold on one line', async () => {
    await show('dark')
    const body = StyleSheet.flatten(screen.getByTestId('onetap-screen').props.contentContainerStyle)
    const inner = WIDTH - 2 * num(body.padding)
    for (const key of ['EQUITY', 'FNO']) {
      const box = flat(`onetap-${key}-qty-box`)
      const row = flat(`onetap-${key}-qty-row`)
      const dec = flat(`onetap-${key}-dec`)
      const inc = flat(`onetap-${key}-inc`)
      const qty = flat(`onetap-${key}-qty`)
      const unit = flat(`onetap-${key}-unit`)
      // the longest unit a segment shows
      const word = key === 'EQUITY' ? 'shares' : 'lots'
      const unitWidth = word.length * MONO_EM * num(unit.fontSize) * at(`onetap-${key}-unit`)
      const used =
        num(dec.width) +
        num(box.gap) +
        num(qty.width) +
        num(box.gap) +
        num(inc.width) +
        num(row.gap) +
        unitWidth
      expect([key, used <= inner]).toEqual([key, true])
      // four digits inside the number's box, its padding and its edge
      const digits =
        4 * MONO_EM * num(qty.fontSize) * at(`onetap-${key}-qty`) +
        2 * num(qty.paddingHorizontal) +
        2 * num(qty.borderWidth)
      expect([key, digits <= num(qty.width)]).toEqual([key, true])
      // the number's line inside the box's height
      expect([
        key,
        num(qty.lineHeight) * at(`onetap-${key}-qty`) + 2 * num(qty.borderWidth) <=
          num(qty.minHeight),
      ]).toEqual([key, true])
    }
  })

  test("each segment's name and exchanges share one line, and each product code fits its segment", async () => {
    await show('dark')
    const body = StyleSheet.flatten(screen.getByTestId('onetap-screen').props.contentContainerStyle)
    const inner = WIDTH - 2 * num(body.padding)
    for (const [key, name, exchanges] of [
      ['EQUITY', 'Equity', 'NSE · BSE'],
      ['FNO', 'F&O', 'NFO · BFO'],
      ['CURRENCY', 'Currency', 'CDS · BCD'],
      ['COMMODITY', 'Commodity', 'MCX · NCO · NCDEX'],
    ] as const) {
      expect(screen.getByTestId(`onetap-${key}-exchanges`)).toHaveTextContent(exchanges)
      const label = flat(`onetap-${key}-label`)
      const ex = flat(`onetap-${key}-exchanges`)
      // the name, the head's 8 dp gap, the exchanges
      const width =
        name.length * MONO_EM * num(label.fontSize) * at(`onetap-${key}-label`) +
        8 +
        exchanges.length * MONO_EM * num(ex.fontSize) * at(`onetap-${key}-exchanges`)
      expect([key, width <= inner]).toEqual([key, true])
    }
    // two codes share the track: each gets half of it, less the track's inset
    const track = flat('onetap-FNO-products')
    const plate = flat('onetap-FNO-NRML-plate')
    const text = flat('onetap-FNO-NRML-text')
    const room =
      (inner - 2 * num(track.paddingHorizontal)) / 2 -
      2 * num(plate.paddingHorizontal) -
      2 * num(plate.borderWidth)
    expect(
      'NRML'.length * MONO_EM * num(text.fontSize) * at('onetap-FNO-NRML-text'),
    ).toBeLessThanOrEqual(room)
  })
})
