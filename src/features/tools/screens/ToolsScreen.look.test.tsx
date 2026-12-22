import { render, screen } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import { usePrefs } from '~/core/config/prefs'
import { type Services, ServicesProvider } from '~/core/services/services'
import { contrastRatio } from '~/ui/contrast'
import { ThemeProvider } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import { TILE_MIN_HEIGHT, tileId } from '../components/ToolTile'
import { TOOL_GROUPS } from '../model'
import { sectionEndId, sectionId, TITLE_MIN_HEIGHT, ToolsScreen, toolsLook } from './ToolsScreen'

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }))

const SCHEMES = ['light', 'dark'] as const

// the screen reads only the caps store: none yet, as on a first start
const SERVICES = { caps: { subscribe: () => () => {}, get: () => null } } as unknown as Services

const flat = (testID: string) => StyleSheet.flatten(screen.getByTestId(testID).props.style)

async function show(theme: 'light' | 'dark') {
  usePrefs.setState({ theme })
  await render(
    <ServicesProvider value={SERVICES}>
      <ThemeProvider>
        <ToolsScreen />
      </ThemeProvider>
    </ServicesProvider>,
  )
}

describe('the Tools tab stays readable', () => {
  test.each(SCHEMES)('Live %s: the title reaches 4.5:1 on its band', (scheme) => {
    const look = toolsLook(scheme)
    expect(contrastRatio(look.text, look.canvas)).toBeGreaterThanOrEqual(4.5)
  })

  test.each(SCHEMES)("Live %s: a section's micro label reaches 4.5:1 on the body", (scheme) => {
    const look = toolsLook(scheme)
    expect(contrastRatio(look.text3, look.surface)).toBeGreaterThanOrEqual(4.5)
  })

  test("the title's band is the board's 56 dp at the least, and every row stays a 44 dp target", () => {
    expect(TITLE_MIN_HEIGHT).toBe(56)
    expect(TILE_MIN_HEIGHT).toBeGreaterThanOrEqual(44)
  })
})

describe('the Tools tab draws the board', () => {
  test.each(SCHEMES)(
    'Live %s: the title on the header band, the body on the surface',
    async (scheme) => {
      const look = toolsLook(scheme)
      await show(scheme)
      const list = screen.getByTestId('tools-grid')
      expect(StyleSheet.flatten(list.props.style).backgroundColor).toBe(look.surface)
      expect(StyleSheet.flatten(list.props.contentContainerStyle)).toMatchObject({
        paddingBottom: 24,
      })
      expect(flat('tools-title-band')).toMatchObject({
        minHeight: 56,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        borderBottomWidth: 1,
        borderBottomColor: look.line,
        backgroundColor: look.canvas,
      })
      expect(flat('tools-title')).toMatchObject({
        fontSize: 24,
        lineHeight: 32,
        fontWeight: '600',
        letterSpacing: -0.48,
        color: look.text,
      })
      // a full-strength colour, never a fade
      expect(flat('tools-title').opacity).toBeUndefined()
    },
  )

  test.each(SCHEMES)(
    "Live %s: each section's micro label over a line, its rows closed by a line, the last row bare",
    async (scheme) => {
      const look = toolsLook(scheme)
      await show(scheme)
      TOOL_GROUPS.forEach((g, i) => {
        expect(flat(sectionId(i))).toMatchObject({
          paddingHorizontal: 16,
          paddingTop: 20,
          paddingBottom: 8,
          borderBottomWidth: 1,
          borderBottomColor: look.line,
          backgroundColor: look.surface,
        })
        const label = StyleSheet.flatten(screen.getByText(g.title).props.style)
        expect(label).toMatchObject({
          fontSize: 12,
          lineHeight: 16,
          fontWeight: '500',
          letterSpacing: 0.72,
          textTransform: 'uppercase',
          color: look.text3,
        })
        expect(label.opacity).toBeUndefined()
        expect(flat(sectionEndId(i))).toMatchObject({ height: 1, backgroundColor: look.line })
        // every row ruled off in the grid colour but the last, which the section's line closes
        g.ids.forEach((id, j) => {
          const row = flat(tileId(id))
          expect([id, row.borderBottomWidth]).toEqual([id, j === g.ids.length - 1 ? 0 : 1])
        })
      })
    },
  )
})

// The Tools tab's look, pinned to the Paper boards "Tools / Live dark" (a6T7; header a6T9, body
// a6T8.f, ToolsBody a6TB) and "Tools / Live light" (a6TD; header a6TH, body a6TE.f, ToolsBody
// a6TG) in file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3), with the MobileHeader (CaE1),
// MobileSection (CaE8) and ToolsBody (CaEM) components. If the board changes, change this too.
describe('the v3 Tools tab look', () => {
  test('Live dark', () => {
    expect(toolsLook('dark')).toEqual({
      canvas: '#040404',
      surface: '#0a0a0a',
      line: '#1e1e1e',
      text: '#f3f3f3',
      text3: '#828282',
    })
  })

  test('Live light', () => {
    expect(toolsLook('light')).toEqual({
      canvas: '#f5f5f5',
      surface: '#ffffff',
      line: '#e3e3e3',
      text: '#0f0f0f',
      text3: '#6e6e6e',
    })
  })

  test.each(SCHEMES)("Live %s: each colour is the v3 palette's role of the same name", (scheme) => {
    const look = toolsLook(scheme)
    const roles: Record<string, string> = tokens.roles[scheme]
    for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
  })
})
