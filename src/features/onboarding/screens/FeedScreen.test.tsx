// The look of FeedScreen against the Paper board "Live feed / Live light" (a6O0) and
// "Live feed / Live dark" (a6NG) in "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3). The literal
// values were read with get_computed_styles and are pinned here per look.
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { buildTheme, useTheme } from '~/ui/theme'
import { FeedScreen } from './FeedScreen'

jest.mock('~/core/platform/haptics', () => ({ tapLight: jest.fn() }))

jest.mock('~/ui/theme', () => {
  const actual = jest.requireActual('~/ui/theme')
  return { ...actual, useTheme: jest.fn(() => actual.buildTheme('dark')) }
})

const mockPush = jest.fn()
jest.mock('expo-router', () => ({
  Redirect: () => null,
  useRouter: () => ({ push: mockPush }),
}))

jest.mock('~/core/auth/contract', () => ({ useDeviceKit: () => ({}) }))

const mockSet = jest.fn()
jest.mock('~/core/services/services', () => ({
  useSession: { getState: () => ({ set: mockSet }) },
}))

// The screen reads its onboarding state and runs its test and save through these two; the look
// does not depend on either, so the test reports a live feed and the save is stubbed.
const mockFeedStep = jest.fn()
jest.mock('../flow', () => ({
  deviceFeedStep: (...args: unknown[]) => mockFeedStep(...args),
  saveOnboarding: jest.fn(() => Promise.resolve({ id: 'profile-1' })),
}))

jest.mock('../context', () => ({
  useOnboarding: () => ({
    deps: { allowDevHosts: false },
    draft: {
      httpAcked: false,
      existing: null,
      server: { url: 'https://algo.example.com', host: 'algo.example.com', caps: {} },
      signIn: {
        broker: 'zerodha',
        signIn: {
          endpoints: {
            origin: 'https://algo.example.com',
            websocket: { url: 'wss://algo.example.com/ws', reachableFromNetwork: true },
          },
          tokens: { accessToken: 'token', scopes: ['read', 'write:orders'] },
        },
      },
    },
  }),
}))

const mockedTheme = jest.mocked(useTheme)

// Board values per look: the lead and the field, the secondary button fill and hairline, the
// primary ink button with its label, and the live-feed alert (profit soft fill, 40% profit edge).
const BOARD = {
  light: {
    raised: '#f6f6f6',
    edge: '#808080',
    line: '#e3e3e3',
    text: '#0f0f0f',
    text2: '#525252',
    ink: '#0f0f0f',
    onInk: '#fcfcfc',
    profit: '#007a34',
    profitSoft: '#dcf7e2',
    profitEdge: '#007a3466',
  },
  dark: {
    raised: '#131313',
    edge: '#636363',
    line: '#1e1e1e',
    text: '#f3f3f3',
    text2: '#ababab',
    ink: '#f3f3f3',
    onInk: '#0a0a0a',
    profit: '#3ddf7d',
    profitSoft: '#0a371b',
    profitEdge: '#3ddf7d66',
  },
} as const

const LEAD =
  'The live feed streams prices. Test it once; without it, prices refresh every few seconds.'

describe.each(['light', 'dark'] as const)('FeedScreen in the Live %s look', (scheme) => {
  const board = BOARD[scheme]

  beforeEach(() => {
    mockedTheme.mockReturnValue(buildTheme(scheme))
    mockFeedStep.mockReset()
    mockFeedStep.mockResolvedValue({ mode: 'live', broker: 'zerodha' })
  })

  test('the lead is 14 px on 20 px in the board secondary text colour', async () => {
    await render(<FeedScreen />)
    expect(screen.getByText(LEAD)).toHaveStyle({
      fontSize: 14,
      lineHeight: 20,
      color: board.text2,
    })
  })

  test('the address field is 48 px high, 6 px radius, raised fill, edge border, 16 px on 24 px text', async () => {
    await render(<FeedScreen />)
    expect(screen.getByTestId('feed-url')).toHaveStyle({
      height: 48,
      borderRadius: 6,
      paddingHorizontal: 12,
      fontSize: 16,
      lineHeight: 24,
      backgroundColor: board.raised,
      color: board.text,
      borderColor: board.edge,
    })
  })

  test('the Test button is the primary ink fill until a test has run', async () => {
    await render(<FeedScreen />)
    expect(screen.getByTestId('feed-test')).toHaveStyle({ backgroundColor: board.ink })
    expect(screen.getByText('Test live feed')).toHaveStyle({
      color: board.onInk,
      fontSize: 14,
      lineHeight: 20,
      fontWeight: '500',
    })
  })

  test('after a live test the Test button is the raised secondary with a hairline', async () => {
    await render(<FeedScreen />)
    await act(async () => fireEvent.press(screen.getByTestId('feed-test')))
    await screen.findByTestId('feed-live')
    expect(screen.getByTestId('feed-test')).toHaveStyle({
      backgroundColor: board.raised,
      borderColor: board.line,
    })
    expect(screen.getByText('Test live feed')).toHaveStyle({ color: board.text })
  })

  test('the live-feed alert is the profit soft fill with a 40% profit edge', async () => {
    await render(<FeedScreen />)
    await act(async () => fireEvent.press(screen.getByTestId('feed-test')))
    await screen.findByTestId('feed-live')
    expect(screen.getByTestId('feed-live-box')).toHaveStyle({
      backgroundColor: board.profitSoft,
      borderColor: board.profitEdge,
      borderRadius: 6,
      padding: 12,
      gap: 8,
    })
    expect(screen.getByTestId('feed-live')).toHaveStyle({
      fontSize: 14,
      lineHeight: 20,
      color: board.text,
    })
  })

  test('the Save button is the ink fill with the on-ink label', async () => {
    await render(<FeedScreen />)
    await act(async () => fireEvent.press(screen.getByTestId('feed-test')))
    await screen.findByTestId('onboarding-save')
    expect(screen.getByTestId('onboarding-save')).toHaveStyle({
      backgroundColor: board.ink,
    })
    expect(screen.getByText('Save')).toHaveStyle({
      color: board.onInk,
      fontSize: 14,
      lineHeight: 20,
      fontWeight: '500',
    })
  })
})
