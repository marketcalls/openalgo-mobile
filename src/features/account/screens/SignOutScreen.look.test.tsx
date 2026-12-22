import { render, screen, userEvent, within } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import {
  type AuthControl,
  AuthControlContext,
  type AuthState,
  type DeviceInfo,
} from '~/core/auth/contract'
import { usePrefs } from '~/core/config/prefs'
import { type Services, ServicesProvider } from '~/core/services/services'
import { backupNow } from '~/features/backup'
import { contrastRatio } from '~/ui/contrast'
import { ThemeProvider } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import {
  alertInk,
  SIGN_OUT_COPY,
  SignOutScreen,
  SWITCH_LANE,
  SWITCH_ROW_MIN_HEIGHT,
  signOutLook,
} from './SignOutScreen'

// the header is the account sub-screens' own (ScreenHeader.look.test.tsx pins it)
jest.mock('expo-router', () => ({ Stack: { Screen: () => null } }))
// The icon's tint and size come through to the host View, so the mark's colour can be read.
jest.mock('expo-symbols', () => {
  const { createElement } = require('react')
  const { View } = require('react-native')
  return {
    SymbolView: (p: { testID?: string; tintColor?: string; size?: number }) =>
      createElement(View, { testID: p.testID, tintColor: p.tintColor, size: p.size }),
  }
})
// the screen's look, not the sign-out or the backup (account.test.tsx covers those)
jest.mock('../signOut', () => ({ signOut: jest.fn(async () => {}) }))
jest.mock('~/market/trading', () => ({ useTrading: () => ({ watchlists: {}, strategies: {} }) }))
jest.mock('~/features/backup', () => ({
  backupNow: jest.fn(async () => ({ dropped: [] })),
  droppedNotice: jest.requireActual('~/features/backup/format').droppedNotice,
}))

const SCHEMES = ['light', 'dark'] as const

const SERVICES = {
  lifecycle: { cancelSignOut: jest.fn() },
  storage: {},
} as unknown as Services

const PIXEL: DeviceInfo = {
  name: 'Pixel 8',
  scopes: ['write:orders', 'read:account', 'read:market'],
  signedInAt: Date.UTC(2026, 10, 24, 4, 0),
  deviceId: 'dev-0f3a9c',
}

const flat = (testID: string) =>
  StyleSheet.flatten(screen.getByTestId(testID, { includeHiddenElements: true }).props.style)

/** A Button's word, by its testID and its words. */
const wordOf = (testID: string, words: string) =>
  StyleSheet.flatten(within(screen.getByTestId(testID)).getByText(words).props.style)

async function show(
  theme: 'light' | 'dark',
  revoke: () => Promise<'ok' | 'unreachable'> = async () => 'ok',
) {
  usePrefs.setState({ theme })
  const snapshot = {
    device: PIXEL,
    availability: null,
    status: 'ok',
    viewOnly: false,
  } as unknown as AuthState
  const control = {
    subscribe: () => () => {},
    getState: () => snapshot,
    revokeAtServer: jest.fn(revoke),
  } as unknown as AuthControl
  await render(
    <ServicesProvider value={SERVICES}>
      <AuthControlContext.Provider value={control}>
        <ThemeProvider>
          <SignOutScreen />
        </ThemeProvider>
      </AuthControlContext.Provider>
    </ServicesProvider>,
  )
}

/** OpenAlgo could not be reached: the warning and "Sign out on this phone". */
async function showUnreachable(theme: 'light' | 'dark') {
  await show(theme, async () => 'unreachable')
  await userEvent.press(screen.getByTestId('sign-out-confirm'))
  await screen.findByTestId('signout-revoke-failed')
}

/** The backup failed: the failure alert. */
async function showFailed(theme: 'light' | 'dark') {
  jest.mocked(backupNow).mockRejectedValueOnce(new Error('no space'))
  await show(theme)
  await userEvent.press(screen.getByTestId('signout-backup'))
  await screen.findByTestId('signout-error')
}

/** The backup left the chart drawings out: the note. */
async function showNote(theme: 'light' | 'dark') {
  jest.mocked(backupNow).mockResolvedValueOnce({ dropped: ['chartDrawings'] })
  await show(theme)
  await userEvent.press(screen.getByTestId('signout-backup'))
  await screen.findByTestId('signout-note')
}

describe('sign out stays readable', () => {
  test.each(SCHEMES)(
    'Live %s: every word reaches 4.5:1 on what is behind it, and the marks 3:1',
    (scheme) => {
      const look = signOutLook(scheme)
      const warn = alertInk(look, 'warning')
      const fail = alertInk(look, 'loss')
      for (const [what, fg, bg] of [
        ['paragraphs and the switch row', look.text, look.surface],
        ['the note', look.text3, look.surface],
        ['Back up watchlists first', look.text, look.raised],
        ['Sign out', look.onFill, look.loss],
        ['the could-not-reach alert', warn.text, warn.ground],
        ['the failure alert', fail.text, fail.ground],
      ] as const) {
        expect([what, contrastRatio(fg, bg) >= 4.5]).toEqual([what, true])
      }
      // the alerts' marks are glyphs: 3:1 at the least
      expect(contrastRatio(warn.icon, warn.ground)).toBeGreaterThanOrEqual(3)
      expect(contrastRatio(fail.icon, fail.ground)).toBeGreaterThanOrEqual(3)
    },
  )

  test.each(SCHEMES)(
    'Live %s: the switch and the buttons are 44 dp targets at the least',
    async (scheme) => {
      expect(SWITCH_ROW_MIN_HEIGHT).toBeGreaterThanOrEqual(44)
      expect(SWITCH_LANE).toBeGreaterThanOrEqual(44)
      await showUnreachable(scheme)
      expect(flat('sign-out-delete-row').minHeight).toBeGreaterThanOrEqual(44)
      expect(flat('sign-out-delete-lane')).toMatchObject({
        minWidth: SWITCH_LANE,
        minHeight: SWITCH_LANE,
      })
      expect(screen.getByTestId('sign-out-delete-lane')).toContainElement(
        screen.getByTestId('sign-out-delete'),
      )
      for (const id of ['signout-backup', 'signout-anyway']) {
        expect([id, flat(id).minHeight >= 44]).toEqual([id, true])
      }
    },
  )

  test.each(SCHEMES)('Live %s: Sign out is a 44 dp target at the least', async (scheme) => {
    await show(scheme)
    expect(flat('sign-out-confirm').minHeight).toBeGreaterThanOrEqual(44)
  })

  test.each(SCHEMES)('Live %s: no word fades, in any state', async (scheme) => {
    const words = [
      'signout-keeps',
      'signout-device',
      'sign-out-delete-label',
      'signout-backup',
      'sign-out-confirm',
    ]
    await show(scheme)
    for (const id of words) expect([id, flat(id).opacity]).toEqual([id, undefined])
    await showUnreachable(scheme)
    for (const id of ['signout-revoke-failed', 'signout-revoke-failed-text', 'signout-anyway']) {
      expect([id, flat(id).opacity]).toEqual([id, undefined])
    }
    await showFailed(scheme)
    for (const id of ['signout-error', 'signout-error-text']) {
      expect([id, flat(id).opacity]).toEqual([id, undefined])
    }
    await showNote(scheme)
    expect(flat('signout-note').opacity).toBeUndefined()
  })
})

// The screen's look: the boards "Sign out / Live dark" (a6ZR) and "Sign out / Live light" (a70X) of
// the Paper file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3), drawn by AccountPage (CaEY,
// page "sign-out"), with Button (CaS) and, for the states the boards do not draw, InlineAlert
// (Ca14), in their Live dark and Live light tones. If the boards differ, change this too.
describe('the v3 sign out look', () => {
  test('Live dark', () => {
    expect(signOutLook('dark')).toEqual({
      surface: '#0a0a0a',
      raised: '#131313',
      line: '#1e1e1e',
      text: '#f3f3f3',
      text3: '#828282',
      loss: '#ff5e5e',
      onFill: '#0a0a0a',
      lossSoft: '#491414',
      warning: '#f9c635',
      warningSoft: '#3a2c01',
    })
  })

  test('Live light', () => {
    expect(signOutLook('light')).toEqual({
      surface: '#ffffff',
      raised: '#f6f6f6',
      line: '#e3e3e3',
      text: '#0f0f0f',
      text3: '#6e6e6e',
      loss: '#cd1622',
      onFill: '#ffffff',
      lossSoft: '#ffe7e5',
      warning: '#976200',
      warningSoft: '#fbeec9',
    })
  })

  test.each(SCHEMES)("Live %s: each colour is the v3 palette's role of the same name", (scheme) => {
    const look = signOutLook(scheme)
    const roles: Record<string, string> = tokens.roles[scheme]
    for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
  })

  test("the alerts: the tone's soft ground inside its 40% edge, its mark, the words in the text colour", () => {
    expect(alertInk(signOutLook('dark'), 'warning')).toEqual({
      ground: '#3a2c01',
      edge: '#f9c63566',
      icon: '#f9c635',
      text: '#f3f3f3',
    })
    expect(alertInk(signOutLook('dark'), 'loss')).toEqual({
      ground: '#491414',
      edge: '#ff5e5e66',
      icon: '#ff5e5e',
      text: '#f3f3f3',
    })
    expect(alertInk(signOutLook('light'), 'warning')).toEqual({
      ground: '#fbeec9',
      edge: '#97620066',
      icon: '#976200',
      text: '#0f0f0f',
    })
    expect(alertInk(signOutLook('light'), 'loss')).toEqual({
      ground: '#ffe7e5',
      edge: '#cd162266',
      icon: '#cd1622',
      text: '#0f0f0f',
    })
  })
})

describe('sign out draws the board', () => {
  test.each(SCHEMES)(
    'Live %s: the body on the surface, 16 dp in, its blocks 16 apart',
    async (scheme) => {
      const look = signOutLook(scheme)
      await show(scheme)
      const page = screen.getByTestId('sign-out-screen')
      expect(StyleSheet.flatten(page.props.style).backgroundColor).toBe(look.surface)
      expect(StyleSheet.flatten(page.props.contentContainerStyle)).toMatchObject({
        padding: 16,
        gap: 16,
      })
    },
  )

  test.each(SCHEMES)(
    "Live %s: the two lines and the switch row's words are the page's paragraph",
    async (scheme) => {
      const look = signOutLook(scheme)
      await show(scheme)
      for (const id of ['signout-keeps', 'signout-device', 'sign-out-delete-label']) {
        expect([id, flat(id)]).toEqual([
          id,
          expect.objectContaining({ fontSize: 16, lineHeight: 24, color: look.text }),
        ])
        expect([id, flat(id).fontWeight]).toEqual([id, undefined])
      }
    },
  )

  test.each(SCHEMES)(
    'Live %s: the switch row: at least 48 dp, the words filling it, the switch 16 dp from them',
    async (scheme) => {
      await show(scheme)
      expect(flat('sign-out-delete-row')).toMatchObject({
        minHeight: 48,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 16,
      })
      expect(flat('sign-out-delete-label')).toMatchObject({ flex: 1 })
      expect(screen.getByTestId('sign-out-delete-row')).toContainElement(
        screen.getByTestId('sign-out-delete'),
      )
    },
  )

  test.each(SCHEMES)(
    'Live %s: Back up watchlists first is the secondary Button: the raised plate inside the line',
    async (scheme) => {
      const look = signOutLook(scheme)
      await show(scheme)
      expect(flat('signout-backup')).toMatchObject({
        borderRadius: 6,
        borderWidth: 1,
        backgroundColor: look.raised,
        borderColor: look.line,
      })
      expect(wordOf('signout-backup', 'Back up watchlists first')).toMatchObject({
        fontSize: 14,
        lineHeight: 20,
        fontWeight: '500',
        color: look.text,
      })
    },
  )

  test.each(SCHEMES)(
    'Live %s: Sign out is the danger Button: the on-fill word on the loss fill',
    async (scheme) => {
      const look = signOutLook(scheme)
      await show(scheme)
      expect(flat('sign-out-confirm')).toMatchObject({
        borderRadius: 6,
        backgroundColor: look.loss,
      })
      expect(wordOf('sign-out-confirm', 'Sign out')).toMatchObject({
        fontSize: 14,
        lineHeight: 20,
        fontWeight: '500',
        color: look.onFill,
      })
    },
  )

  test.each(SCHEMES)(
    'Live %s: OpenAlgo out of reach: an InlineAlert in the warning tone, then the danger Button',
    async (scheme) => {
      const look = signOutLook(scheme)
      const ink = alertInk(look, 'warning')
      await showUnreachable(scheme)
      expect(flat('signout-revoke-failed')).toMatchObject({
        flexDirection: 'row',
        gap: 8,
        padding: 12,
        borderRadius: 6,
        borderWidth: 1,
        backgroundColor: ink.ground,
        borderColor: ink.edge,
      })
      expect(flat('signout-revoke-failed-text')).toMatchObject({
        fontSize: 14,
        lineHeight: 20,
        color: look.text,
      })
      const mark = screen.getByTestId('signout-revoke-failed-icon', { includeHiddenElements: true })
      expect([mark.props.tintColor, mark.props.size]).toEqual([look.warning, 16])
      expect(flat('signout-anyway')).toMatchObject({ backgroundColor: look.loss })
      expect(wordOf('signout-anyway', SIGN_OUT_COPY.anyway)).toMatchObject({ color: look.onFill })
    },
  )

  test.each(SCHEMES)(
    'Live %s: a failure is an InlineAlert in the loss tone, its words in the text colour',
    async (scheme) => {
      const look = signOutLook(scheme)
      const ink = alertInk(look, 'loss')
      await showFailed(scheme)
      expect(flat('signout-error')).toMatchObject({
        padding: 12,
        borderRadius: 6,
        borderWidth: 1,
        backgroundColor: ink.ground,
        borderColor: ink.edge,
      })
      expect(flat('signout-error-text')).toMatchObject({
        fontSize: 14,
        lineHeight: 20,
        color: look.text,
      })
      const mark = screen.getByTestId('signout-error-icon', { includeHiddenElements: true })
      expect([mark.props.tintColor, mark.props.size]).toEqual([look.loss, 16])
    },
  )

  test.each(SCHEMES)(
    "Live %s: the note after a backup is the page's caption, 12 on 16 in text 3",
    async (scheme) => {
      const look = signOutLook(scheme)
      await showNote(scheme)
      expect(flat('signout-note')).toMatchObject({
        fontSize: 12,
        lineHeight: 16,
        color: look.text3,
      })
    },
  )

  test('the words stay as they were', async () => {
    await show('dark')
    const words = (id: string) => screen.getByTestId(id).props.children
    expect(words('signout-keeps')).toBe(
      'Your watchlists and chart drawings stay on this phone unless you delete them below.',
    )
    expect(words('signout-device')).toBe(
      'Signs this phone out on OpenAlgo too: it leaves Connected devices, and its live feed stops.',
    )
    expect(words('sign-out-delete-label')).toBe(
      'Also delete watchlists and saved data on this phone',
    )
    expect(screen.getByTestId('sign-out-delete')).toHaveProp(
      'accessibilityLabel',
      'Also delete watchlists and saved data on this phone',
    )
    expect(screen.getByTestId('signout-backup')).toHaveTextContent('Back up watchlists first')
    expect(screen.getByTestId('sign-out-confirm')).toHaveTextContent('Sign out')

    await showUnreachable('dark')
    expect(words('signout-revoke-failed-text')).toBe(
      "Could not reach OpenAlgo to sign this phone out there. It will be signed out on this phone only; remove 'Pixel 8' on the OpenAlgo web's Connected devices page.",
    )
    expect(screen.getByTestId('signout-anyway')).toHaveTextContent('Sign out on this phone')

    await showFailed('dark')
    expect(words('signout-error-text')).toBe('Could not create the backup. Try again.')

    await showNote('dark')
    expect(words('signout-note')).toBe(
      'Chart drawings were left out: the backup would be larger than 2 MB.',
    )
  })
})
