import { render, screen, userEvent, within } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import type { AuthControl, AuthDiagnostics } from '~/core/auth/contract'
import { AuthControlContext } from '~/core/auth/contract'
import type { Capabilities } from '~/core/capabilities/gates'
import { usePrefs } from '~/core/config/prefs'
import type { ServerProfile } from '~/core/config/profile'
import type { SchedulerStats } from '~/core/http/scheduler'
import type { FeedStatus } from '~/core/realtime/wsClient'
import { type Services, ServicesProvider } from '~/core/services/services'
import { contrastRatio } from '~/ui/contrast'
import { ThemeProvider } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import {
  DiagnosticsScreen,
  diagnosticsLook,
  FOLD_MIN,
  MONO_FONT,
  summaryInk,
} from './DiagnosticsScreen'

// the header is the account sub-screens' own (ScreenHeader.look.test.tsx pins it)
jest.mock('expo-router', () => ({ Stack: { Screen: () => null } }))
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }))
// The icon's tint and size come through to the host View, so the mark's colour can be read.
jest.mock('expo-symbols', () => {
  const { createElement } = require('react')
  const { View } = require('react-native')
  return {
    SymbolView: (p: { testID?: string; tintColor?: string; size?: number }) =>
      createElement(View, { testID: p.testID, tintColor: p.tintColor, size: p.size }),
  }
})
// the screen's look, not GTT's detection read (account.test.tsx covers it)
jest.mock('~/market/gtt/queries', () => ({
  useGttSupport: () => ({
    state: 'yes',
    reason: 'The server serves GTT for zerodha in LIVE',
    detect: false,
  }),
}))
// the log lines the screen reads, set per test
let mockLogs: string[] = []
jest.mock('~/core/log/logger', () => ({
  ...jest.requireActual('~/core/log/logger'),
  getLogLines: () => mockLogs,
}))

const SCHEMES = ['light', 'dark'] as const

const ORIGIN = 'https://algo.example.com'

const PROFILE = {
  id: 'p0123456789ab',
  restOrigin: ORIGIN,
  wsUrl: 'wss://algo.example.com/ws',
  feedMode: 'live',
  httpWarningAcked: false,
  serverVersion: '2.0.4.4',
  broker: 'zerodha',
  createdAt: 0,
  lastFeedRetryAt: null,
} as unknown as ServerProfile

const CAPS = {
  host: ORIGIN,
  version: '2.0.4.4',
  versionSource: 'app-info',
  endpoints: null,
  probed: {},
  fields: {},
  features: {},
  ws: { orderStream: true, ping: true, close1012: true, authDeadline: true },
  probedAt: 0,
} as unknown as Capabilities

const SIGN_IN: AuthDiagnostics = {
  status: 'ok',
  scopes: ['read:market', 'read:account', 'write:orders'],
  accessValidForS: 742,
  lastRefreshAgoS: 158,
  refreshFailures: 0,
}

const STATS: SchedulerStats = {
  queued: {},
  inFlight: 1,
  started: 412,
  deduped: 38,
  rateLimited: 0,
  gated: [],
  paused: false,
  halted: false,
} as unknown as SchedulerStats

const feedOf = (state: FeedStatus['state']): FeedStatus => ({
  state,
  lastCloseCode: null,
  failures: 0,
  everLive: true,
  broker: 'zerodha',
})

const flat = (testID: string) =>
  StyleSheet.flatten(screen.getByTestId(testID, { includeHiddenElements: true }).props.style)

/** A Button's word, by its testID and its words. */
const wordOf = (testID: string, words: string) =>
  StyleSheet.flatten(within(screen.getByTestId(testID)).getByText(words).props.style)

/** The screen with all checks OK (the boards), or with the live feed reconnecting (one problem). */
async function show(theme: 'light' | 'dark', o: { problem?: boolean; logs?: string[] } = {}) {
  usePrefs.setState({ theme })
  mockLogs = o.logs ?? ['2026-12-07T05:25:28.363Z INFO [test] a line']
  const services = {
    profile: { get: () => PROFILE },
    caps: { get: () => CAPS, subscribe: () => () => {} },
    realtime: { status: () => feedOf(o.problem ? 'reconnecting' : 'live') },
    scheduler: { stats: () => STATS },
    store: { stats: () => ({ ticksIn: 18406, flushes: 3112, keysPublished: 0, keys: 24 }) },
  } as unknown as Services
  const control = { diagnostics: () => SIGN_IN } as unknown as AuthControl
  await render(
    <ServicesProvider value={services}>
      <AuthControlContext.Provider value={control}>
        <ThemeProvider>
          <DiagnosticsScreen />
        </ThemeProvider>
      </AuthControlContext.Provider>
    </ServicesProvider>,
  )
}

/** Both folds open. */
async function unfold() {
  await userEvent.press(screen.getByTestId('diag-caps-toggle'))
  await userEvent.press(screen.getByTestId('diag-log-toggle'))
}

const HEADINGS = [
  'diag-server-heading',
  'diag-signin-heading',
  'diag-caps-heading',
  'diag-live-feed-heading',
  'diag-requests-heading',
  'diag-store-heading',
  'diag-log-heading',
]
const MONO_LINES = ['diag-app', 'diag-origin', 'diag-broker', 'diag-signin-0', 'diag-feed']
const MONO_CAPS = [
  'diag-signin-1',
  'diag-signin-2',
  'diag-feed-failures',
  'diag-requests-line',
  'diag-store-line',
]
const CAPTIONS = ['diag-caps-summary', 'diag-log-note']

describe('diagnostics stays readable', () => {
  test.each(SCHEMES)(
    'Live %s: every word reaches 4.5:1 on what is behind it, and the marks 3:1',
    (scheme) => {
      const look = diagnosticsLook(scheme)
      const ok = summaryInk(look, true)
      const bad = summaryInk(look, false)
      for (const [what, fg, bg] of [
        ['headings and mono lines', look.text, look.surface],
        ['mono captions', look.text2, look.surface],
        ['captions', look.text3, look.surface],
        ['All checks OK', ok.text, ok.ground],
        ['the problems', bad.text, bad.ground],
        ['Copy diagnostics', look.onInk, look.ink],
        ['Refresh and the folds', look.text, look.raised],
      ] as const) {
        expect([what, contrastRatio(fg, bg) >= 4.5]).toEqual([what, true])
      }
      // the summary's marks are glyphs: 3:1 at the least
      expect(contrastRatio(ok.icon, ok.ground)).toBeGreaterThanOrEqual(3)
      expect(contrastRatio(bad.icon, bad.ground)).toBeGreaterThanOrEqual(3)
    },
  )

  test.each(SCHEMES)(
    'Live %s: Copy, Refresh and both folds are 44 dp targets at the least',
    async (scheme) => {
      expect(FOLD_MIN).toBeGreaterThanOrEqual(44)
      await show(scheme)
      for (const id of ['diagnostics-copy', 'diagnostics-refresh']) {
        expect([id, flat(id).minHeight >= 44]).toEqual([id, true])
      }
      for (const id of ['diag-caps-toggle', 'diag-log-toggle']) {
        expect([id, flat(id).minHeight >= 44, flat(id).minWidth >= 44]).toEqual([id, true, true])
      }
    },
  )

  test.each(SCHEMES)('Live %s: no word fades, in any state', async (scheme) => {
    const words = [
      'diag-summary',
      'diag-summary-plate',
      'diagnostics-copy',
      'diagnostics-refresh',
      'diag-caps-toggle',
      'diag-caps-toggle-label',
      'diag-log-toggle',
      'diag-log-toggle-label',
      ...HEADINGS,
      ...MONO_LINES,
      ...MONO_CAPS,
      ...CAPTIONS,
    ]
    await show(scheme)
    for (const id of words) expect([id, flat(id).opacity]).toEqual([id, undefined])
    await unfold()
    for (const id of ['cap-gtt', 'cap-close1012']) {
      expect([id, flat(id).opacity]).toEqual([id, undefined])
    }
    for (const line of screen.getAllByTestId('diag-log-line')) {
      expect(StyleSheet.flatten(line.props.style).opacity).toBeUndefined()
    }
    await show(scheme, { problem: true })
    for (const id of ['diag-summary', 'diag-summary-plate']) {
      expect([id, flat(id).opacity]).toEqual([id, undefined])
    }
    await show(scheme, { logs: [] })
    await userEvent.press(screen.getByTestId('diag-log-toggle'))
    expect(flat('diag-log-empty').opacity).toBeUndefined()
  })
})

// The screen's look: the boards "Diagnostics / Live dark" (a70F) and "Diagnostics / Live light"
// (a71F) of the Paper file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3), drawn by AccountPage
// (CaEY, page "diagnostics"), with Button (CaS) and, for the problems the boards do not draw,
// InlineAlert (Ca14) in its warning tone. If the boards differ, change this too.
describe('the v3 diagnostics look', () => {
  test('Live dark', () => {
    expect(diagnosticsLook('dark')).toEqual({
      surface: '#0a0a0a',
      raised: '#131313',
      line: '#1e1e1e',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      ink: '#f3f3f3',
      onInk: '#0a0a0a',
      profit: '#3ddf7d',
      warning: '#f9c635',
      warningSoft: '#3a2c01',
    })
  })

  test('Live light', () => {
    expect(diagnosticsLook('light')).toEqual({
      surface: '#ffffff',
      raised: '#f6f6f6',
      line: '#e3e3e3',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
      ink: '#0f0f0f',
      onInk: '#fcfcfc',
      profit: '#007a34',
      warning: '#976200',
      warningSoft: '#fbeec9',
    })
  })

  test.each(SCHEMES)("Live %s: each colour is the v3 palette's role of the same name", (scheme) => {
    const look = diagnosticsLook(scheme)
    const roles: Record<string, string> = tokens.roles[scheme]
    for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
  })

  test('the summary: the raised plate and the profit check when OK; the warning tone with problems', () => {
    expect(summaryInk(diagnosticsLook('dark'), true)).toEqual({
      ground: '#131313',
      edge: null,
      icon: '#3ddf7d',
      text: '#f3f3f3',
    })
    expect(summaryInk(diagnosticsLook('light'), true)).toEqual({
      ground: '#f6f6f6',
      edge: null,
      icon: '#007a34',
      text: '#0f0f0f',
    })
    expect(summaryInk(diagnosticsLook('dark'), false)).toEqual({
      ground: '#3a2c01',
      edge: '#f9c63566',
      icon: '#f9c635',
      text: '#f3f3f3',
    })
    expect(summaryInk(diagnosticsLook('light'), false)).toEqual({
      ground: '#fbeec9',
      edge: '#97620066',
      icon: '#976200',
      text: '#0f0f0f',
    })
  })
})

describe('diagnostics draws the board', () => {
  test.each(SCHEMES)(
    'Live %s: the body on the surface, 16 dp in, its blocks 16 apart',
    async (scheme) => {
      const look = diagnosticsLook(scheme)
      await show(scheme)
      const page = screen.getByTestId('diagnostics-screen')
      expect(StyleSheet.flatten(page.props.style).backgroundColor).toBe(look.surface)
      expect(StyleSheet.flatten(page.props.contentContainerStyle)).toMatchObject({
        padding: 16,
        gap: 16,
      })
    },
  )

  test.each(SCHEMES)(
    'Live %s: All checks OK on the raised plate, the circled check in the profit colour',
    async (scheme) => {
      const look = diagnosticsLook(scheme)
      await show(scheme)
      const plate = flat('diag-summary-plate')
      expect(plate).toMatchObject({
        flexDirection: 'row',
        gap: 8,
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderRadius: 6,
        backgroundColor: look.raised,
      })
      expect(plate.borderWidth).toBeUndefined()
      expect(flat('diag-summary')).toMatchObject({
        fontSize: 14,
        lineHeight: 20,
        fontWeight: '600',
        color: look.text,
      })
      const mark = screen.getByTestId('diag-summary-icon', { includeHiddenElements: true })
      expect([mark.props.tintColor, mark.props.size]).toEqual([look.profit, 18])
    },
  )

  test.each(SCHEMES)(
    "Live %s: problems take InlineAlert's warning tone, the words in the text colour",
    async (scheme) => {
      const look = diagnosticsLook(scheme)
      const ink = summaryInk(look, false)
      await show(scheme, { problem: true })
      expect(flat('diag-summary-plate')).toMatchObject({
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderRadius: 6,
        borderWidth: 1,
        backgroundColor: ink.ground,
        borderColor: ink.edge,
      })
      expect(flat('diag-summary')).toMatchObject({
        fontSize: 14,
        lineHeight: 20,
        fontWeight: '600',
        color: look.text,
      })
      const mark = screen.getByTestId('diag-summary-icon', { includeHiddenElements: true })
      expect([mark.props.tintColor, mark.props.size]).toEqual([look.warning, 18])
    },
  )

  test.each(SCHEMES)(
    'Live %s: Copy is the primary Button and Refresh the secondary, side by side 8 apart',
    async (scheme) => {
      const look = diagnosticsLook(scheme)
      await show(scheme)
      expect(flat('diag-actions')).toMatchObject({ flexDirection: 'row', gap: 8 })
      expect(flat('diagnostics-copy')).toMatchObject({ borderRadius: 6, backgroundColor: look.ink })
      expect(wordOf('diagnostics-copy', 'Copy diagnostics')).toMatchObject({
        fontSize: 14,
        lineHeight: 20,
        fontWeight: '500',
        color: look.onInk,
      })
      expect(flat('diagnostics-refresh')).toMatchObject({
        borderRadius: 6,
        borderWidth: 1,
        backgroundColor: look.raised,
        borderColor: look.line,
      })
      expect(wordOf('diagnostics-refresh', 'Refresh')).toMatchObject({
        fontSize: 14,
        lineHeight: 20,
        fontWeight: '500',
        color: look.text,
      })
    },
  )

  test.each(SCHEMES)(
    'Live %s: each section: its lines 4 apart under a head row 8 dp down, the heading 18 (600) on 28',
    async (scheme) => {
      const look = diagnosticsLook(scheme)
      await show(scheme)
      for (const id of HEADINGS) {
        const section = id.replace(/-heading$/, '')
        expect([section, flat(section).gap]).toEqual([section, 4])
        expect([section, flat(`${section}-head`)]).toEqual([
          section,
          expect.objectContaining({
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            paddingTop: 8,
          }),
        ])
        expect([id, flat(id)]).toEqual([
          id,
          expect.objectContaining({
            fontSize: 18,
            lineHeight: 28,
            fontWeight: '600',
            color: look.text,
          }),
        ])
      }
    },
  )

  test.each(SCHEMES)(
    "Live %s: the figures are the page's mono lines (13 on 20, text) and mono captions (12 on 16, text 2)",
    async (scheme) => {
      const look = diagnosticsLook(scheme)
      await show(scheme)
      for (const id of MONO_LINES) {
        expect([id, flat(id)]).toEqual([
          id,
          expect.objectContaining({
            fontFamily: MONO_FONT,
            fontSize: 13,
            lineHeight: 20,
            color: look.text,
          }),
        ])
      }
      for (const id of MONO_CAPS) {
        expect([id, flat(id)]).toEqual([
          id,
          expect.objectContaining({
            fontFamily: MONO_FONT,
            fontSize: 12,
            lineHeight: 16,
            color: look.text2,
          }),
        ])
      }
    },
  )

  test.each(SCHEMES)(
    "Live %s: the features' count and the log's note are the page's caption, 12 on 16 in text 3",
    async (scheme) => {
      const look = diagnosticsLook(scheme)
      await show(scheme)
      for (const id of CAPTIONS) {
        expect([id, flat(id)]).toEqual([
          id,
          expect.objectContaining({ fontSize: 12, lineHeight: 16, color: look.text3 }),
        ])
        expect([id, flat(id).fontFamily]).toEqual([id, undefined])
      }
    },
  )

  test.each(SCHEMES)(
    'Live %s: a fold is 44 dp, 14 in, inside a 1 dp line, radius 6, its word 14 (500) in the text colour',
    async (scheme) => {
      const look = diagnosticsLook(scheme)
      await show(scheme)
      for (const id of ['diag-caps-toggle', 'diag-log-toggle']) {
        expect([id, flat(id)]).toEqual([
          id,
          expect.objectContaining({
            minHeight: 44,
            paddingHorizontal: 14,
            borderRadius: 6,
            borderWidth: 1,
            borderColor: look.line,
            // the departure: the secondary Button's raised plate, so it reads as a button
            backgroundColor: look.raised,
          }),
        ])
        expect([id, flat(`${id}-label`)]).toEqual([
          id,
          expect.objectContaining({
            fontSize: 14,
            lineHeight: 20,
            fontWeight: '500',
            color: look.text,
          }),
        ])
        expect(screen.getByTestId(`${id}-head`.replace('-toggle', ''))).toContainElement(
          screen.getByTestId(id),
        )
      }
    },
  )

  test.each(SCHEMES)(
    'Live %s: unfolded, the features, GTT and the log lines are mono captions; no lines, a caption',
    async (scheme) => {
      const look = diagnosticsLook(scheme)
      const monoCap = expect.objectContaining({
        fontFamily: MONO_FONT,
        fontSize: 12,
        lineHeight: 16,
        color: look.text2,
      })
      await show(scheme)
      await unfold()
      for (const id of ['cap-close1012', 'cap-gtt']) expect([id, flat(id)]).toEqual([id, monoCap])
      const lines = screen.getAllByTestId('diag-log-line')
      expect(lines).toHaveLength(1)
      expect(StyleSheet.flatten(lines[0]?.props.style)).toEqual(monoCap)
      await show(scheme, { logs: [] })
      await userEvent.press(screen.getByTestId('diag-log-toggle'))
      expect(flat('diag-log-empty')).toMatchObject({
        fontSize: 12,
        lineHeight: 16,
        color: look.text3,
      })
    },
  )

  test('the words stay as they were', async () => {
    await show('dark')
    const words = (id: string) => screen.getByTestId(id).props.children
    expect(HEADINGS.map(words)).toEqual([
      'Server',
      'Sign-in',
      'Server features',
      'Live feed',
      'Requests',
      'Quote store',
      'Last 200 log lines',
    ])
    expect(words('diag-summary')).toBe('All checks OK')
    expect(screen.getByTestId('diagnostics-copy')).toHaveTextContent('Copy diagnostics')
    expect(screen.getByTestId('diagnostics-refresh')).toHaveTextContent('Refresh')
    expect(words('diag-app')).toMatch(/^App /)
    expect(words('diag-origin')).toBe(`${ORIGIN} (2.0.4.4)`)
    expect(words('diag-broker')).toBe('Broker zerodha')
    expect(words('diag-signin-0')).toBe('This device, ok')
    expect(words('diag-signin-1')).toBe('scopes read:market read:account write:orders')
    expect(words('diag-signin-2')).toBe(
      'access token 742 s left, last refresh 158 s ago, 0 failed in a row',
    )
    expect(words('diag-caps-summary')).toMatch(/^\d+ of \d+ on, GTT on$/)
    expect(words('diag-feed')).toBe('live, feed: live')
    expect(words('diag-feed-failures')).toBe('failures 0, last close none')
    expect(words('diag-requests-line')).toBe('started 412, deduped 38, rate limited 0, in flight 1')
    expect(words('diag-store-line')).toBe('24 keys, 18406 ticks, 3112 flushes')
    expect(words('diag-log-note')).toBe('Times in IST. Copy diagnostics includes them.')
    expect(words('diag-caps-toggle-label')).toBe('Show')
    expect(screen.getByTestId('diag-caps-toggle')).toHaveProp(
      'accessibilityLabel',
      "Show the server's features",
    )
    expect(words('diag-log-toggle-label')).toBe('Show 1')
    expect(screen.getByTestId('diag-log-toggle')).toHaveProp(
      'accessibilityLabel',
      'Show the log lines',
    )
    await unfold()
    expect(words('diag-caps-toggle-label')).toBe('Hide')
    expect(words('diag-log-toggle-label')).toBe('Hide')
    expect(words('cap-gtt')).toBe('on   gtt: The server serves GTT for zerodha in LIVE')
    expect(screen.getByTestId('diag-log-line').props.children).toBe(
      '2026-12-07 10:55:28.363 IST INFO [test] a line',
    )

    await show('dark', { problem: true })
    expect(words('diag-summary')).toBe('1 problem: the live feed is reconnecting')

    await show('dark', { logs: [] })
    await userEvent.press(screen.getByTestId('diag-log-toggle'))
    expect(words('diag-log-empty')).toBe('No log lines')
  })
})
