// The look of SetupHelpScreen against the Paper board "Setup help / Live light" (a74N) and
// "Setup help / Live dark" (a74H) in "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3). The literal
// values were read with get_jsx on the board's SetupHelpBody (its theme prop picks the look) and are
// pinned here per look. Behaviour (contents order, scrolling, testIDs) is tested in screens.test.tsx
// and account.test.tsx.
import { render, screen, within } from '@testing-library/react-native'
import { buildTheme, useTheme } from '~/ui/theme'
import { ENV_LINES, HELP } from '../copy'
import { SetupHelpScreen } from './SetupHelpScreen'

jest.mock('~/ui/theme', () => {
  const actual = jest.requireActual('~/ui/theme')
  return { ...actual, useTheme: jest.fn(() => actual.buildTheme('dark')) }
})

const mockedTheme = jest.mocked(useTheme)

// Board values per look: the body surface, the 1 px box and card lines, the raised chip and code
// fill, the title text, the secondary text (server and feed lines), the muted caps title and chevron.
const BOARD = {
  light: {
    surface: '#ffffff',
    line: '#e3e3e3',
    raised: '#f6f6f6',
    text: '#0f0f0f',
    text2: '#525252',
    text3: '#6e6e6e',
  },
  dark: {
    surface: '#0a0a0a',
    line: '#1e1e1e',
    raised: '#131313',
    text: '#f3f3f3',
    text2: '#ababab',
    text3: '#828282',
  },
} as const

describe.each(['light', 'dark'] as const)('SetupHelpScreen in the Live %s look', (scheme) => {
  const board = BOARD[scheme]

  beforeEach(() => mockedTheme.mockReturnValue(buildTheme(scheme)))

  test('the body sits on the board surface', async () => {
    await render(<SetupHelpScreen />)
    expect(screen.getByTestId('help-body')).toHaveStyle({
      backgroundColor: board.surface,
    })
  })

  test('the contents box has a 1 px line border on a 6 px radius, 12 px top and sides, 4 px bottom', async () => {
    await render(<SetupHelpScreen />)
    expect(screen.getByTestId('help-contents')).toHaveStyle({
      borderWidth: 1,
      borderColor: board.line,
      borderRadius: 6,
      paddingTop: 12,
      paddingHorizontal: 12,
      paddingBottom: 4,
    })
  })

  test('the Contents title is 12 px on 16 px, weight 600, 0.06em caps in the muted text colour', async () => {
    await render(<SetupHelpScreen />)
    expect(screen.getByText('Contents')).toHaveStyle({
      fontSize: 12,
      lineHeight: 16,
      fontWeight: '600',
      letterSpacing: 0.72,
      textTransform: 'uppercase',
      color: board.text3,
    })
  })

  test('each contents row is 44 px, its title 16 px on 24 px, with a 16 px chevron', async () => {
    await render(<SetupHelpScreen />)
    const row = screen.getByTestId('help-toc-tunnels')
    expect(row).toHaveStyle({ height: 44, flexDirection: 'row' })
    expect(within(row).getByText('Tunnels')).toHaveStyle({
      fontSize: 16,
      lineHeight: 24,
      color: board.text,
    })
  })

  test('a section heading is 18 px on 28 px, weight 600, in the text colour', async () => {
    await render(<SetupHelpScreen />)
    expect(screen.getByRole('header', { name: 'What works where' })).toHaveStyle({
      fontSize: 18,
      lineHeight: 28,
      fontWeight: '600',
      color: board.text,
    })
  })

  test('a setup card has a 1 px line border, 6 px radius and 12 px padding; its title is 14 px on 20 px', async () => {
    await render(<SetupHelpScreen />)
    const first = HELP.matrix[0]
    expect(screen.getByText(first.setup)).toHaveStyle({
      fontSize: 14,
      lineHeight: 20,
      fontWeight: '600',
      color: board.text,
    })
    expect(screen.getAllByTestId('help-card')[0]).toHaveStyle({
      borderWidth: 1,
      borderColor: board.line,
      borderRadius: 6,
      padding: 12,
    })
  })

  test('the server and live feed lines are 12 px on 16 px in the secondary text colour', async () => {
    await render(<SetupHelpScreen />)
    const first = HELP.matrix[0]
    expect(screen.getByText(`Server: ${first.rest}`)).toHaveStyle({
      fontSize: 12,
      lineHeight: 16,
      color: board.text2,
    })
    expect(screen.getByText(`Live feed: ${first.feed}`)).toHaveStyle({
      fontSize: 12,
      lineHeight: 16,
      color: board.text2,
    })
  })

  test('the body paragraphs are 16 px on 24 px in the text colour', async () => {
    await render(<SetupHelpScreen />)
    expect(screen.getByText(HELP.tunnels)).toHaveStyle({
      fontSize: 16,
      lineHeight: 24,
      color: board.text,
    })
  })

  test('each .env line is a mono chip on the raised fill, 13 px on 20 px, 4 px radius', async () => {
    await render(<SetupHelpScreen />)
    for (const line of ENV_LINES) {
      expect(screen.getByText(line)).toHaveStyle({
        fontSize: 13,
        lineHeight: 20,
        color: board.text,
        backgroundColor: board.raised,
        borderRadius: 4,
        paddingHorizontal: 8,
        paddingVertical: 4,
        alignSelf: 'flex-start',
      })
    }
  })

  test('the cloudflared rule sits in a raised block with 12 px padding and a 6 px radius', async () => {
    await render(<SetupHelpScreen />)
    const rule = screen.getByText(HELP.cloudflaredRule)
    expect(rule).toHaveStyle({ fontSize: 13, lineHeight: 20, color: board.text })
    expect(screen.getByTestId('help-code')).toHaveStyle({
      backgroundColor: board.raised,
      borderRadius: 6,
      padding: 12,
    })
  })
})
