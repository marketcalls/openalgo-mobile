import { render, screen } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import { usePrefs } from '~/core/config/prefs'
import { TOOLS, type ToolEntry } from '~/market/tools/registry'
import { contrastRatio } from '~/ui/contrast'
import { ThemeProvider } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import type { TileState } from '../model'
import { TILE_COPY } from '../tiles'
import { markId, TILE_MIN_HEIGHT, ToolTile, tileId, toolTileInk, toolTileLook } from './ToolTile'

const SCHEMES = ['light', 'dark'] as const

/** `top` at `alpha` laid over `under`, both #rrggbb: what a faded layer shows. */
const blend = (top: string, alpha: number, under: string) => {
  const at = (hex: string, i: number) => Number.parseInt(hex.slice(i, i + 2), 16)
  const mix = (i: number) =>
    Math.round(at(top, i) * alpha + at(under, i) * (1 - alpha))
      .toString(16)
      .padStart(2, '0')
  return `#${mix(1)}${mix(3)}${mix(5)}`
}

const tool = (id: string): ToolEntry => {
  const t = TOOLS.find((x) => x.id === id)
  if (!t) throw new Error(`no tool ${id}`)
  return t
}
const OPEN: TileState = { kind: 'open' }
const NEEDS: TileState = {
  kind: 'needs',
  version: '2.0.1.8',
  product: 'web',
  reason: 'needs 2.0.1.8; the server is 2.0.0.0',
}

async function show(theme: 'light' | 'dark', t: ToolEntry, state: TileState) {
  usePrefs.setState({ theme })
  await render(
    <ThemeProvider>
      <ToolTile tool={t} state={state} onPress={() => {}} />
    </ThemeProvider>,
  )
  const flat = (node: { props: { style?: unknown } }) =>
    StyleSheet.flatten(node.props.style as never)
  const row = screen.getByTestId(tileId(t.id))
  // Pressable's style is a function of its pressed state; the host gets the unpressed one
  return {
    row: flat(row),
    mark: flat(screen.getByTestId(markId(t.id))),
    initials: flat(screen.getByText(TILE_COPY[t.id]?.initials ?? t.initials)),
    title: flat(screen.getByText(t.title)),
  }
}

describe('the tool row stays readable', () => {
  test.each(SCHEMES)(
    'Live %s: every word reaches 4.5:1 on the row, on a pressed row and on the mark, open or gated',
    (scheme) => {
      const look = toolTileLook(scheme)
      for (const gated of [false, true]) {
        const ink = toolTileInk(gated, look)
        // the row's ground, and the raised ground of a pressed row and of the mark
        for (const ground of [look.surface, look.raised]) {
          for (const [role, hex] of [
            ['title', ink.title],
            ['line', ink.line],
            ['initials', ink.initials],
          ] as const) {
            expect([gated, role, ground, contrastRatio(hex, ground) >= 4.5]).toEqual([
              gated,
              role,
              ground,
              true,
            ])
          }
        }
      }
    },
  )

  test.each(SCHEMES)(
    'Live %s: a gated row recedes through quieter colours at full strength, not a fade',
    async (scheme) => {
      const look = toolTileLook(scheme)
      expect(toolTileInk(true, look)).toEqual({
        title: look.text3,
        line: look.warning,
        initials: look.text3,
        markEdge: look.lineStrong,
      })
      // every ink is a solid #rrggbb: nothing here is drawn at part strength
      for (const hex of Object.values(toolTileInk(true, look)))
        expect(hex).toMatch(/^#[0-9a-f]{6}$/)

      const t = tool('portfolio-backtester')
      const { row, mark, initials, title } = await show(scheme, t, NEEDS)
      for (const style of [row, mark, initials, title]) expect(style.opacity).toBeUndefined()
      const note = StyleSheet.flatten(
        screen.getByTestId('tool-tile-note-PORTFOLIO-BACKTESTER').props.style,
      )
      expect(note.opacity).toBeUndefined()
      expect(note.color).toBe(look.warning)
      expect(title.color).toBe(look.text3)
      expect(initials.color).toBe(look.text3)
      expect(mark.borderColor).toBe(look.lineStrong)
    },
  )

  test("the board's half-strength gated row would fall under 4.5:1: the light title, mark and note, and the dark note", () => {
    const light = toolTileLook('light')
    const dark = toolTileLook('dark')
    const half = (ink: string, look: typeof light) => blend(ink, 0.5, look.surface)
    expect(contrastRatio(half(light.text, light), light.surface)).toBeLessThan(4.5)
    expect(
      contrastRatio(half(light.text, light), blend(light.raised, 0.5, light.surface)),
    ).toBeLessThan(4.5)
    expect(contrastRatio(half(light.warning, light), light.surface)).toBeLessThan(4.5)
    expect(contrastRatio(half(dark.warning, dark), dark.surface)).toBeLessThan(4.5)
  })

  test("the palette's pressed grey would take text 3 and the light warning under 4.5:1, so a pressed row is raised", () => {
    for (const scheme of SCHEMES) {
      const pressed = tokens.roles[scheme].pressed
      expect(contrastRatio(toolTileLook(scheme).text3, pressed)).toBeLessThan(4.5)
    }
    expect(contrastRatio(toolTileLook('light').warning, tokens.roles.light.pressed)).toBeLessThan(
      4.5,
    )
  })

  test('the row is a 44 dp target at the least', () => {
    expect(TILE_MIN_HEIGHT).toBeGreaterThanOrEqual(44)
  })
})

describe('the tool row draws the board', () => {
  test.each(SCHEMES)('Live %s: an open row', async (scheme) => {
    const look = toolTileLook(scheme)
    const t = tool('maxpain')
    const { row, mark, initials, title } = await show(scheme, t, OPEN)
    expect(row).toMatchObject({
      minHeight: 64,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: look.grid,
      backgroundColor: look.surface,
    })
    expect(mark).toMatchObject({
      width: 36,
      height: 36,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: look.edge,
      backgroundColor: look.raised,
    })
    // the mark sits on the raised ground, never the tool's own web colour
    expect(mark.backgroundColor).not.toBe(t.color)
    expect(initials).toMatchObject({
      fontSize: 12,
      lineHeight: 16,
      fontWeight: '600',
      color: look.text,
    })
    expect(title).toMatchObject({
      fontSize: 16,
      lineHeight: 24,
      fontWeight: '500',
      color: look.text,
    })
    const line = StyleSheet.flatten(screen.getByText(TILE_COPY.maxpain?.line ?? '').props.style)
    expect(line).toMatchObject({ fontSize: 12, lineHeight: 16, color: look.text2 })
  })
})

// The tool row's look, pinned to the Paper boards "Tools / Live light" (a6TD; ToolsBody a6TG) and
// "Tools / Live dark" (a6T7; ToolsBody a6TB) in file "OpenAlgo Mobile v3"
// (01MAAQHKM6HBVERCW4HKKQRZE3), with the ToolsBody component's tones (CaEM). If the board changes,
// change this too.
describe('the v3 tool row look', () => {
  test('Live dark', () => {
    expect(toolTileLook('dark')).toEqual({
      surface: '#0a0a0a',
      raised: '#131313',
      grid: '#141414',
      edge: '#636363',
      lineStrong: '#3d3d3d',
      text: '#f3f3f3',
      text2: '#ababab',
      text3: '#828282',
      warning: '#f9c635',
    })
  })

  test('Live light', () => {
    expect(toolTileLook('light')).toEqual({
      surface: '#ffffff',
      raised: '#f6f6f6',
      grid: '#f0f0f0',
      edge: '#808080',
      lineStrong: '#cacaca',
      text: '#0f0f0f',
      text2: '#525252',
      text3: '#6e6e6e',
      warning: '#976200',
    })
  })

  test.each(SCHEMES)("Live %s: each colour is the v3 palette's role of the same name", (scheme) => {
    const look = toolTileLook(scheme)
    const roles: Record<string, string> = tokens.roles[scheme]
    for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
  })

  test.each(SCHEMES)("Live %s: an open row takes the board's inks", (scheme) => {
    const look = toolTileLook(scheme)
    expect(toolTileInk(false, look)).toEqual({
      title: look.text,
      line: look.text2,
      initials: look.text,
      markEdge: look.edge,
    })
  })
})
