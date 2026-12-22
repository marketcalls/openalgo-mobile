import { QueryClient } from '@tanstack/react-query'
import { render, screen, userEvent, within } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import { ChartSyncContext } from '~/core/chartsync/contract'
import { usePrefs } from '~/core/config/prefs'
import { profileStorage } from '~/core/config/storage'
import { createOrderEventBus } from '~/core/realtime/orderEvents'
import { type Services, ServicesProvider } from '~/core/services/services'
import { TradingProvider } from '~/market/trading'
import { contrastRatio } from '~/ui/contrast'
import { ThemeProvider } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import { type FakeChartSync, fakeChartSync } from '../../../../test/helpers/fakeChartSync'
import { memoryKV } from '../../../../test/helpers/memoryKV'
import { BACKUP_KIND, BACKUP_SCHEMA } from '../format'
import { pickBackup } from '../io'
import {
  BACKUP_COPY,
  BACKUP_TITLE,
  BackupScreen,
  backupLook,
  failureInk,
  HEADER_TITLE,
} from './BackupScreen'

/** Each render's `<Stack.Screen options>`: what the screen sets on the stack's native header. */
const mockHeader = jest.fn()
jest.mock('expo-router', () => ({
  Stack: {
    Screen: ({ options }: { options: unknown }) => {
      mockHeader(options)
      return null
    },
  },
}))
// The icon's tint and size come through to the host View, so the mark's colour can be read.
jest.mock('expo-symbols', () => {
  const { createElement } = require('react')
  const { View } = require('react-native')
  return {
    SymbolView: (p: { testID?: string; tintColor?: string; size?: number }) =>
      createElement(View, { testID: p.testID, tintColor: p.tintColor, size: p.size }),
  }
})
// the screen's look, not the backup or the restore (backup.test.tsx covers those)
jest.mock('../io', () => ({ shareBackup: jest.fn(async () => {}), pickBackup: jest.fn() }))
jest.mock('~/core/platform/haptics', () => ({
  notifySuccess: jest.fn(),
  notifyWarning: jest.fn(),
  notifyError: jest.fn(),
  tapLight: jest.fn(),
}))

const pick = jest.mocked(pickBackup)

const SCHEMES = ['light', 'dark'] as const

// a file of two lists (three symbols) and a strategy: the "File picked" board's
const FILE = JSON.stringify({
  kind: BACKUP_KIND,
  schema: BACKUP_SCHEMA,
  createdAt: 't',
  appVersion: '1',
  content: {
    watchlists: {
      version: 2,
      lists: [
        { id: 'x', name: 'Options', items: [{ exchange: 'NSE', symbol: 'SBIN' }] },
        {
          id: 'y',
          name: 'Banks',
          items: [
            { exchange: 'NSE', symbol: 'HDFCBANK' },
            { exchange: 'NSE', symbol: 'ICICIBANK' },
          ],
        },
      ],
    },
    strategyPortfolio: [
      {
        id: 1,
        watchlist: 'mytrades',
        name: 'A',
        underlying: 'NIFTY',
        exchange: 'NSE_INDEX',
        expiry: null,
        legs: [
          {
            segment: 'OPTION',
            side: 'SELL',
            lots: 1,
            lotSize: 75,
            expiry: '27NOV25',
            price: 100,
            symbol: 'NIFTY27NOV2524500CE',
          },
        ],
        notes: null,
        created_at: 'c1',
        updated_at: 'c1',
      },
    ],
  },
})

const flat = (testID: string) =>
  StyleSheet.flatten(screen.getByTestId(testID, { includeHiddenElements: true }).props.style)

/** The style of the word inside a button. */
const wordOf = (testID: string, word: string) =>
  StyleSheet.flatten(within(screen.getByTestId(testID)).getByText(word).props.style)

async function show(theme: 'light' | 'dark', sync: FakeChartSync | null = null) {
  usePrefs.setState({ theme })
  mockHeader.mockClear()
  const services = {
    api: { call: jest.fn() },
    storage: profileStorage(memoryKV(), 'p1'),
    profile: { get: () => ({ id: 'p1' }) },
    queryClient: new QueryClient(),
    orderEvents: createOrderEventBus(),
  } as unknown as Services
  await render(
    <ChartSyncContext.Provider value={sync}>
      <ServicesProvider value={services}>
        <TradingProvider now={Date.now}>
          <ThemeProvider>
            <BackupScreen />
          </ThemeProvider>
        </TradingProvider>
      </ServicesProvider>
    </ChartSyncContext.Provider>,
  )
  await screen.findByTestId('backup-create')
}

/** Opens the screen with the board's file picked. */
async function picked(theme: 'light' | 'dark') {
  await show(theme)
  pick.mockResolvedValueOnce(FILE)
  await userEvent.press(screen.getByTestId('backup-restore'))
  await screen.findByTestId('backup-found')
}

/** Opens the screen showing a failure: a file that is no backup. */
async function failed(theme: 'light' | 'dark') {
  await show(theme)
  pick.mockResolvedValueOnce('{}')
  await userEvent.press(screen.getByTestId('backup-restore'))
  await screen.findByTestId('backup-error')
}

/** Opens the screen on a profile whose chart follows the web, with a copy from before sync. */
async function synced(theme: 'light' | 'dark') {
  const sync = fakeChartSync({ status: { kind: 'synced', asOf: null } })
  sync.copy = { drawings: [], prefs: [{ k: 'oac-widget:chart:state', v: 's' }] }
  await show(theme, sync)
  await screen.findByTestId('backup-before-sync')
}

describe('back up and restore stays readable', () => {
  test.each(SCHEMES)('Live %s: every word reaches 4.5:1 on what is behind it', (scheme) => {
    const look = backupLook(scheme)
    const alert = failureInk(look)
    for (const [what, fg, bg] of [
      ['title and Back on the header', look.text, look.canvas],
      ['lead-in and summary on the body', look.text, look.surface],
      ['notes on the body', look.text3, look.surface],
      ['Create a backup', look.onInk, look.ink],
      ['a secondary word on its plate', look.text, look.raised],
      ['Replace my watchlists', look.onFill, look.loss],
      ['the alert words on its ground', alert.text, alert.ground],
    ] as const) {
      expect([what, contrastRatio(fg, bg) >= 4.5]).toEqual([what, true])
    }
    // the alert's circled mark is a glyph: 3:1 at the least
    expect(contrastRatio(alert.icon, alert.ground)).toBeGreaterThanOrEqual(3)
  })

  test.each(SCHEMES)('Live %s: every button is a 44 dp target at the least', async (scheme) => {
    await synced(scheme)
    for (const id of ['backup-create', 'backup-restore', 'backup-before-sync']) {
      expect([id, flat(id).minHeight >= 44]).toEqual([id, true])
    }
    pick.mockResolvedValueOnce(FILE)
    await userEvent.press(screen.getByTestId('backup-restore'))
    await screen.findByTestId('backup-found')
    for (const id of ['restore-replace', 'restore-merge']) {
      expect([id, flat(id).minHeight >= 44]).toEqual([id, true])
    }
  })

  test.each(SCHEMES)('Live %s: no word fades', async (scheme) => {
    await synced(scheme)
    pick.mockResolvedValueOnce(FILE)
    await userEvent.press(screen.getByTestId('backup-restore'))
    await screen.findByTestId('backup-found')
    for (const id of [
      'backup-intro',
      'backup-sync-note',
      'backup-summary',
      'backup-note',
      'backup-create',
      'backup-restore',
      'backup-before-sync',
      'restore-replace',
      'restore-merge',
    ]) {
      expect([id, flat(id).opacity]).toEqual([id, undefined])
    }
  })
})

// The screen's look, pinned to the boards "Back up and restore / Live dark" (a70L), "Back up and
// restore / Live light" (a71L) and "Back up and restore / Live dark / File picked" (a71X) of the
// Paper file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3), with the components MobileHeader
// (CaE1), Button (CaS) and InlineAlert (Ca14) for what the boards do not draw (see
// BackupScreen.tsx). If the boards change, change this too.
describe('the v3 back up and restore look', () => {
  test('Live dark', () => {
    expect(backupLook('dark')).toEqual({
      canvas: '#040404',
      surface: '#0a0a0a',
      raised: '#131313',
      line: '#1e1e1e',
      text: '#f3f3f3',
      text3: '#828282',
      ink: '#f3f3f3',
      onInk: '#0a0a0a',
      loss: '#ff5e5e',
      onFill: '#0a0a0a',
      lossSoft: '#491414',
    })
  })

  test('Live light', () => {
    expect(backupLook('light')).toEqual({
      canvas: '#f5f5f5',
      surface: '#ffffff',
      raised: '#f6f6f6',
      line: '#e3e3e3',
      text: '#0f0f0f',
      text3: '#6e6e6e',
      ink: '#0f0f0f',
      onInk: '#fcfcfc',
      loss: '#cd1622',
      onFill: '#ffffff',
      lossSoft: '#ffe7e5',
    })
  })

  test.each(SCHEMES)("Live %s: each colour is the v3 palette's role of the same name", (scheme) => {
    const look = backupLook(scheme)
    const roles: Record<string, string> = tokens.roles[scheme]
    for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
  })

  test("the failure alert: InlineAlert's loss tone, its edge the loss at 40%", () => {
    expect(failureInk(backupLook('dark'))).toEqual({
      ground: '#491414',
      edge: '#ff5e5e66',
      icon: '#ff5e5e',
      text: '#f3f3f3',
    })
    expect(failureInk(backupLook('light'))).toEqual({
      ground: '#ffe7e5',
      edge: '#cd162266',
      icon: '#cd1622',
      text: '#0f0f0f',
    })
  })

  test("the title is the board's pushed-screen title: 18, semibold", () => {
    expect(HEADER_TITLE).toEqual({ fontSize: 18, fontWeight: '600' })
  })
})

describe('back up and restore draws the boards', () => {
  test.each(SCHEMES)(
    'Live %s: the header on the canvas, its title and Back in the text colour',
    async (scheme) => {
      const look = backupLook(scheme)
      await show(scheme)
      expect(mockHeader).toHaveBeenLastCalledWith({
        headerShown: true,
        title: 'Back up and restore',
        headerStyle: { backgroundColor: look.canvas },
        headerTintColor: look.text,
        headerTitleStyle: { fontSize: 18, fontWeight: '600', color: look.text },
        headerShadowVisible: false,
      })
    },
  )

  test.each(SCHEMES)(
    "Live %s: the body on the surface, 16 dp in, its blocks 16 apart; the lead-in the page's paragraph",
    async (scheme) => {
      const look = backupLook(scheme)
      await show(scheme)
      const page = screen.getByTestId('backup-screen')
      expect(StyleSheet.flatten(page.props.style).backgroundColor).toBe(look.surface)
      expect(StyleSheet.flatten(page.props.contentContainerStyle)).toMatchObject({
        padding: 16,
        gap: 16,
      })
      expect(flat('backup-intro')).toMatchObject({
        fontSize: 16,
        lineHeight: 24,
        color: look.text,
      })
    },
  )

  test.each(SCHEMES)(
    'Live %s: Create a backup is the primary Button, Restore from a file the secondary one',
    async (scheme) => {
      const look = backupLook(scheme)
      await show(scheme)
      expect(flat('backup-create')).toMatchObject({
        borderRadius: 6,
        backgroundColor: look.ink,
        borderColor: 'transparent',
      })
      expect(wordOf('backup-create', 'Create a backup')).toMatchObject({
        fontSize: 14,
        lineHeight: 20,
        fontWeight: '500',
        color: look.onInk,
      })
      expect(flat('backup-restore')).toMatchObject({
        borderRadius: 6,
        borderWidth: 1,
        backgroundColor: look.raised,
        borderColor: look.line,
      })
      expect(wordOf('backup-restore', 'Restore from a file')).toMatchObject({
        fontSize: 14,
        lineHeight: 20,
        fontWeight: '500',
        color: look.text,
      })
    },
  )

  test.each(SCHEMES)(
    "Live %s: a picked file's block under the rule: the summary, its note, Replace and Add",
    async (scheme) => {
      const look = backupLook(scheme)
      await picked(scheme)
      expect(flat('backup-found')).toMatchObject({
        gap: 12,
        paddingTop: 16,
        borderTopWidth: 1,
        borderTopColor: look.line,
      })
      expect(flat('backup-summary')).toMatchObject({
        fontSize: 18,
        lineHeight: 28,
        fontWeight: '600',
        color: look.text,
      })
      expect(flat('backup-note')).toMatchObject({ fontSize: 12, lineHeight: 16, color: look.text3 })
      expect(flat('restore-replace')).toMatchObject({
        borderRadius: 6,
        backgroundColor: look.loss,
        borderColor: 'transparent',
      })
      expect(wordOf('restore-replace', 'Replace my watchlists')).toMatchObject({
        fontSize: 14,
        fontWeight: '500',
        color: look.onFill,
      })
      expect(flat('restore-merge')).toMatchObject({
        borderWidth: 1,
        backgroundColor: look.raised,
        borderColor: look.line,
      })
      expect(wordOf('restore-merge', 'Add to my watchlists')).toMatchObject({ color: look.text })
    },
  )

  test.each(SCHEMES)(
    "Live %s: the sync note is the page's caption; the copy from before sync a secondary Button",
    async (scheme) => {
      const look = backupLook(scheme)
      await synced(scheme)
      expect(flat('backup-sync-note')).toMatchObject({
        fontSize: 12,
        lineHeight: 16,
        color: look.text3,
      })
      expect(flat('backup-before-sync')).toMatchObject({
        borderWidth: 1,
        backgroundColor: look.raised,
        borderColor: look.line,
      })
      expect(wordOf('backup-before-sync', BACKUP_COPY.beforeSync)).toMatchObject({
        color: look.text,
      })
    },
  )

  test.each(SCHEMES)(
    'Live %s: a failure is an InlineAlert in the loss tone, its words in the text colour',
    async (scheme) => {
      const look = backupLook(scheme)
      const ink = failureInk(look)
      await failed(scheme)
      expect(flat('backup-error')).toMatchObject({
        flexDirection: 'row',
        gap: 8,
        padding: 12,
        borderRadius: 6,
        borderWidth: 1,
        backgroundColor: ink.ground,
        borderColor: ink.edge,
      })
      expect(flat('backup-error-text')).toMatchObject({
        fontSize: 14,
        lineHeight: 20,
        color: ink.text,
      })
      const mark = screen.getByTestId('backup-error-icon', { includeHiddenElements: true })
      expect([mark.props.tintColor, mark.props.size]).toEqual([ink.icon, 16])
    },
  )

  test('the words stay as they were', async () => {
    await synced('dark')
    expect(BACKUP_TITLE).toBe('Back up and restore')
    expect(screen.getByTestId('backup-intro')).toHaveTextContent(
      'A backup holds your watchlists, chart drawings and strategies. It never contains your sign-in or server address.',
    )
    expect(screen.getByTestId('backup-create')).toHaveTextContent('Create a backup')
    expect(screen.getByTestId('backup-restore')).toHaveTextContent('Restore from a file')
    expect(screen.getByTestId('backup-before-sync')).toHaveTextContent(
      'Chart setup from before OpenAlgo web sync',
    )
    pick.mockResolvedValueOnce(FILE)
    await userEvent.press(screen.getByTestId('backup-restore'))
    expect(await screen.findByTestId('backup-summary')).toHaveTextContent(
      '2 lists, 3 symbols, 1 strategy',
    )
    expect(screen.getByTestId('backup-note')).toHaveTextContent(
      'Strategies are added to yours; the ones you already have are kept.',
    )
    expect(screen.getByTestId('restore-replace')).toHaveTextContent('Replace my watchlists')
    expect(screen.getByTestId('restore-merge')).toHaveTextContent('Add to my watchlists')
  })
})
