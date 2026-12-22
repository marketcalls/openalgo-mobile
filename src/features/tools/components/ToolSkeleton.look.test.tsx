import { render, screen } from '@testing-library/react-native'
import { Dimensions, StyleSheet } from 'react-native'
import { usePrefs } from '~/core/config/prefs'
import { ThemeProvider } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import type { SkeletonShape } from '../model'
import { chartHeight, ToolSkeleton, toolSkeletonLook } from './ToolSkeleton'

const SCHEMES = ['light', 'dark'] as const
const SHAPES: SkeletonShape[] = ['option', 'series', 'builder', 'portfolio']

type Node = { props: { style?: unknown; children?: unknown }; children: (Node | string)[] }
type Style = Record<string, unknown>
const flat = (n: Node) => (StyleSheet.flatten(n.props.style as never) ?? {}) as Style
const kids = (n: Node) => n.children.filter((k): k is Node => typeof k !== 'string')

/** Every block the cover draws: the views with nothing inside. */
const blocks = (n: Node): Node[] => {
  const inner = kids(n)
  return inner.length === 0 ? [n] : inner.flatMap(blocks)
}

async function show(theme: 'light' | 'dark', shape: SkeletonShape) {
  usePrefs.setState({ theme })
  await render(
    <ThemeProvider>
      <ToolSkeleton shape={shape} />
    </ThemeProvider>,
  )
  return screen.getByTestId('tool-skeleton') as unknown as Node
}

// The cover draws no words (its "Loading" is for a screen reader only), so no text contrast
// applies: what it must keep is the Skeleton component's pairing, a raised block on the surface
// ground, on the ground the WebView under it has (ToolScreen's TOOL_WEBVIEW takes the palette's
// background: tools.test), so opening a tool never flashes.
describe('the tool skeleton keeps the Skeleton pairing', () => {
  test.each(SCHEMES)('Live %s', (scheme) => {
    const look = toolSkeletonLook(scheme)
    expect(look.surface).toBe(tokens[scheme].background)
    // a block on a surface ground is raised, never the ground itself
    expect(look.raised).toBe(tokens.roles[scheme].raised)
    expect(look.raised).not.toBe(look.surface)
  })

  test.each(SCHEMES)(
    'Live %s: it says Loading to a screen reader, and draws no words',
    async (scheme) => {
      for (const shape of SHAPES) {
        const cover = await show(scheme, shape)
        expect(screen.getByLabelText('Loading')).toBe(cover)
        expect(screen.queryAllByText(/./)).toEqual([])
      }
    },
  )
})

describe('the tool skeleton draws the board', () => {
  test.each(SCHEMES)(
    "Live %s: the board's ground, gaps and blocks, at full strength, in every shape",
    async (scheme) => {
      const look = toolSkeletonLook(scheme)
      for (const shape of SHAPES) {
        const cover = await show(scheme, shape)
        expect([shape, cover.props]).toMatchObject([shape, { nativeID: `skeleton-${shape}` }])
        // the page's gutter (8 above, 16 at the sides), the board's 16 between groups
        expect([shape, flat(cover)]).toEqual([
          shape,
          {
            flex: 1,
            gap: 16,
            paddingHorizontal: 16,
            paddingTop: 8,
            backgroundColor: look.surface,
          },
        ])
        for (const block of blocks(cover)) {
          const style = flat(block)
          expect([shape, style.backgroundColor, style.borderRadius, style.opacity]).toEqual([
            shape,
            look.raised,
            4,
            undefined,
          ])
        }
        // the blocks of one row are the board's 8 apart
        for (const group of kids(cover).filter((g) => kids(g).length > 0))
          expect([shape, flat(group)]).toEqual([
            shape,
            { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
          ])
      }
    },
  )
})

// Each shape keeps its hosted page's own arrangement (the board's is its v3 sample page's): the
// cover hides that page, which does not change, and fades to it.
describe("the tool skeleton keeps each page's shape", () => {
  const sizes = async (shape: SkeletonShape) => {
    const cover = await show('dark', shape)
    return kids(cover).map((g) => {
      const inner = kids(g)
      if (inner.length === 0) return flat(g).height
      return inner.map((b) => {
        const s = flat(b)
        return s.width === undefined ? s.height : [s.width, s.height]
      })
    })
  }
  const chart = chartHeight(Dimensions.get('window').height)

  test("the chart is the page's plot height: 58 per cent of the height, at most 500", () => {
    expect(chartHeight(780)).toBeCloseTo(452.4)
    expect(chartHeight(1000)).toBe(500)
  })

  test('option: two 44 dp control rows, a 2×2 grid of figures, the chart', async () => {
    expect(await sizes('option')).toEqual([44, 44, [36, 36, 36, 36], chart])
    const grid = kids(kids(await show('dark', 'option'))[2] as Node)
    for (const cell of grid) expect(flat(cell)).toMatchObject({ flexBasis: '47%', flexGrow: 1 })
  })

  test('series: a 44 dp toolbar, the chart', async () => {
    expect(await sizes('series')).toEqual([44, chart])
  })

  test('builder: the metrics, a row of chips, the template row, a card', async () => {
    expect(await sizes('builder')).toEqual([
      96,
      [
        [72, 32],
        [72, 32],
        [72, 32],
        [72, 32],
      ],
      44,
      220,
    ])
  })

  test('portfolio: four rows', async () => {
    expect(await sizes('portfolio')).toEqual([64, 64, 64, 64])
  })
})

// The tool skeleton's look, pinned to the Paper board "Hosted tool / Live dark / Loading" (a6ZF;
// ToolFrame a6ZI, body a6ZI.t, blocks a6ZI.v to a6ZI.H), with the ToolFrame (CaEW) and Skeleton
// (Ca10) components' light tones for Live light, in file "OpenAlgo Mobile v3"
// (01MAAQHKM6HBVERCW4HKKQRZE3). If the board changes, change this too.
describe('the v3 tool skeleton look', () => {
  test('Live dark', () => {
    expect(toolSkeletonLook('dark')).toEqual({
      surface: '#0a0a0a',
      raised: '#131313',
    })
  })

  test('Live light', () => {
    expect(toolSkeletonLook('light')).toEqual({
      surface: '#ffffff',
      raised: '#f6f6f6',
    })
  })

  test.each(SCHEMES)("Live %s: each colour is the v3 palette's role of the same name", (scheme) => {
    const look = toolSkeletonLook(scheme)
    const roles: Record<string, string> = tokens.roles[scheme]
    for (const [role, hex] of Object.entries(look)) expect(hex).toBe(roles[role])
  })
})
