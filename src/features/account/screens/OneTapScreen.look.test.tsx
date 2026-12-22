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
import { ThemeProvider } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import {
  CHOICE_MIN_HEIGHT,
  choiceInk,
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
        const ink = choiceInk(look, on)
        // a bare segment shows the track through it
        const plate = ink.plate === 'transparent' ? look.raised : ink.plate
        expect([on, contrastRatio(ink.ink, plate) >= 4.5]).toEqual([on, true])
      }
    },
  )

  test.each(SCHEMES)(
    "Live %s: the number and each step's mark reach 4.5:1 in the quantity, at its end too",
    (scheme) => {
      const look = oneTapLook(scheme)
      expect(contrastRatio(look.text, look.raised)).toBeGreaterThanOrEqual(4.5)
      for (const enabled of [true, false]) {
        expect([enabled, contrastRatio(stepInk(look, enabled), look.raised) >= 4.5]).toEqual([
          enabled,
          true,
        ])
      }
      // the quantity's edge is seen against the body and against its own fill (3:1, a boundary)
      expect(contrastRatio(look.edge, look.surface)).toBeGreaterThanOrEqual(3)
      expect(contrastRatio(look.edge, look.raised)).toBeGreaterThanOrEqual(3)
    },
  )

  test.each(SCHEMES)(
    'Live %s: a step at its end recedes through a quieter colour at full strength, not a fade',
    (scheme) => {
      const look = oneTapLook(scheme)
      expect(stepInk(look, false)).toBe(look.text3)
      expect(contrastRatio(stepInk(look, false), look.raised)).toBeLessThan(
        contrastRatio(stepInk(look, true), look.raised),
      )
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

// The screen's look. The boards "One-tap trading / Live dark" (a709) and "One-tap trading / Live
// light" (a719) of the Paper file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3) could not be
// read (see OneTapScreen.tsx): it is pinned to the components it follows, Segmented (Ca1I), Field
// (Ca1O) and Input (Ca1E), with MobileSection (CaE8) and MobileListRow (CaE7) as the Account tab
// reads them, in their Live dark and Live light tones. If the boards differ, change this too.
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

  test('a product: the chosen one on the surface inside the line, the other bare in text 2', () => {
    expect(choiceInk(oneTapLook('dark'), true)).toEqual({
      plate: '#0a0a0a',
      edge: '#1e1e1e',
      ink: '#f3f3f3',
    })
    expect(choiceInk(oneTapLook('light'), false)).toEqual({
      plate: 'transparent',
      edge: 'transparent',
      ink: '#525252',
    })
  })

  test("a step's mark: text 2, and text 3 at its end", () => {
    expect(stepInk(oneTapLook('dark'), true)).toBe('#ababab')
    expect(stepInk(oneTapLook('dark'), false)).toBe('#828282')
    expect(stepInk(oneTapLook('light'), true)).toBe('#525252')
    expect(stepInk(oneTapLook('light'), false)).toBe('#6e6e6e')
  })
})

describe('one-tap trading draws the specs', () => {
  test.each(SCHEMES)(
    'Live %s: the body on the surface; the switch a list row with its line under it',
    async (scheme) => {
      const look = oneTapLook(scheme)
      await show(scheme)
      const page = screen.getByTestId('onetap-screen')
      expect(StyleSheet.flatten(page.props.style).backgroundColor).toBe(look.surface)
      expect(StyleSheet.flatten(page.props.contentContainerStyle)).toMatchObject({
        padding: 16,
        gap: 20,
      })
      expect(flat('onetap-row')).toMatchObject({
        minHeight: ROW_MIN_HEIGHT,
        marginHorizontal: -16,
        paddingLeft: 16,
        paddingRight: 12,
      })
      expect(flat('onetap-row-title')).toMatchObject({
        fontSize: 16,
        lineHeight: 24,
        fontWeight: '500',
        color: look.text,
      })
      expect(flat('pref-chart-onetap-caption')).toMatchObject({
        fontSize: 12,
        lineHeight: 16,
        color: look.text2,
      })
      // "Defaults" is the section's micro label, its note under it
      expect(flat('onetap-defaults-label')).toMatchObject({
        fontSize: 12,
        lineHeight: 16,
        fontWeight: '500',
        letterSpacing: 0.72,
        textTransform: 'uppercase',
        color: look.text3,
      })
      expect(flat('onetap-defaults-caption')).toMatchObject({
        fontSize: 14,
        lineHeight: 20,
        color: look.text2,
      })
      // no word on the screen fades
      for (const id of ['onetap-row-title', 'pref-chart-onetap-caption', 'onetap-defaults-label']) {
        expect([id, flat(id).opacity]).toEqual([id, undefined])
      }
    },
  )

  test.each(SCHEMES)(
    "Live %s: each segment under the line's rule, its name a row title, its exchanges mono",
    async (scheme) => {
      const look = oneTapLook(scheme)
      await show(scheme)
      for (const key of ['EQUITY', 'FNO', 'CURRENCY', 'COMMODITY']) {
        expect([key, flat(`onetap-${key}`)]).toEqual([
          key,
          expect.objectContaining({ borderTopWidth: 1, borderTopColor: look.line, paddingTop: 20 }),
        ])
        expect([key, flat(`onetap-${key}-label`)]).toEqual([
          key,
          expect.objectContaining({
            fontSize: 16,
            lineHeight: 24,
            fontWeight: '500',
            color: look.text,
          }),
        ])
        const exchanges = flat(`onetap-${key}-exchanges`)
        expect([key, exchanges]).toEqual([
          key,
          expect.objectContaining({ fontSize: 12, lineHeight: 16, color: look.text3 }),
        ])
        expect(exchanges.fontFamily).toBeTruthy()
      }
    },
  )

  test.each(SCHEMES)(
    'Live %s: Product is a Segmented at 44 under its calm label, its legend the hint',
    async (scheme) => {
      const look = oneTapLook(scheme)
      await show(scheme)
      expect(flat('onetap-EQUITY-product-label')).toMatchObject({
        fontSize: 14,
        lineHeight: 20,
        fontWeight: '500',
        color: look.text,
      })
      expect(flat('onetap-EQUITY-product-hint')).toMatchObject({
        fontSize: 12,
        lineHeight: 16,
        color: look.text2,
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
        const ink = choiceInk(look, on)
        expect([id, flat(id).minHeight]).toEqual([id, CHOICE_MIN_HEIGHT])
        expect([id, flat(`${id}-plate`)]).toEqual([
          id,
          expect.objectContaining({
            borderRadius: 4,
            borderWidth: 1,
            backgroundColor: ink.plate,
            borderColor: ink.edge,
          }),
        ])
        expect([id, flat(`${id}-text`)]).toEqual([
          id,
          expect.objectContaining({
            fontSize: 14,
            lineHeight: 20,
            fontWeight: '500',
            color: ink.ink,
          }),
        ])
      }
      // choosing moves the plate
      await userEvent.press(screen.getByTestId('onetap-EQUITY-MIS'))
      expect(flat('onetap-EQUITY-MIS-plate').backgroundColor).toBe(look.surface)
      expect(flat('onetap-EQUITY-CNC-plate').backgroundColor).toBe('transparent')
    },
  )

  test.each(SCHEMES)(
    'Live %s: the quantity is Input with its stepper, the unit after it',
    async (scheme) => {
      const look = oneTapLook(scheme)
      await show(scheme)
      expect(flat('onetap-FNO-quantity-label')).toMatchObject({
        fontSize: 14,
        lineHeight: 20,
        fontWeight: '500',
        color: look.text,
      })
      expect(flat('onetap-FNO-qty-box')).toMatchObject({
        backgroundColor: look.raised,
        borderColor: look.edge,
        borderWidth: 1,
        borderRadius: 6,
      })
      expect(flat('onetap-FNO-qty')).toMatchObject({
        width: QTY_WIDTH,
        minHeight: QTY_MIN_HEIGHT,
        textAlign: 'center',
        fontSize: 14,
        lineHeight: 20,
        color: look.text,
      })
      expect(flat('onetap-FNO-dec')).toMatchObject({
        width: STEP_SIZE,
        height: STEP_SIZE,
        borderRightWidth: 1,
        borderRightColor: look.line,
      })
      expect(flat('onetap-FNO-inc')).toMatchObject({
        width: STEP_SIZE,
        height: STEP_SIZE,
        borderLeftWidth: 1,
        borderLeftColor: look.line,
      })
      // at 1, "−" cannot go further: its mark in text 3 at full strength; "+" in text 2
      expect(screen.getByTestId('onetap-FNO-dec')).toBeDisabled()
      expect(flat('onetap-FNO-dec-mark').color).toBe(stepInk(look, false))
      expect(flat('onetap-FNO-inc-mark').color).toBe(stepInk(look, true))
      for (const id of ['onetap-FNO-dec', 'onetap-FNO-inc', 'onetap-FNO-qty-box']) {
        expect([id, flat(id).opacity]).toEqual([id, undefined])
      }
      expect(flat('onetap-FNO-unit')).toMatchObject({
        fontSize: 14,
        lineHeight: 20,
        color: look.text3,
      })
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
