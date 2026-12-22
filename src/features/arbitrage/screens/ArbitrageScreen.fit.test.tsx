// The header row keeps the title "Arbitrage" whole on a 360 and a 320 dp phone at the OS font
// scale 1.0, 1.3 and 2.0 (Android's largest), beside either mode plate (or none) and each of the
// feed's tags (review 2026-12-22: at 360 dp and 1.3 beside the ANALYZE plate the title was cut, and
// beside "Feed: connecting" it was cut at 1.0 too; at 320 dp it was cut with every word at its
// floor). The plate's and the tags' words grow with the OS font only to 1.15; where the row is
// still too narrow the title shrinks first (to 16 dp), then the plate's and the tag's words (to the
// board's 12 dp), then the title again (to 12 dp, never smaller than the tags). Where even that
// does not fit the widest feed's tag, the feed's tag takes a line of its own under the row, for
// every feed alike, so it never moves as the feed changes. Every word stays whole.
// RNTL lays nothing out, so a text's width is reckoned from its glyphs' advances, measured with
// CoreText 2026-12-22 at the size drawn (SF Pro, which tracks wider as it gets smaller; Roboto, the
// Android face, is narrower for every word here): "Arbitrage" at 600, each tag's word at 500, and
// every glyph of the mono face 0.602 em (Menlo; Android's monospace, Droid Sans Mono, is 0.600).
// The plate's letter spacing grows with the full OS font scale: Android scales it past the text's
// own maxFontSizeMultiplier (TextAttributeProps reckons it with toPixelFromSP and no bound), and
// iOS does not scale it at all.
import { render, screen } from '@testing-library/react-native'
import { Dimensions, StyleSheet } from 'react-native'
import type { FeedState } from '~/core/realtime/types'
import { ThemeProvider } from '~/ui/theme'
import { ArbHeaderRow, arbitrageScreenLook } from './ArbitrageScreen'

jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn(), push: jest.fn() }) }))

const WIDTHS = [360, 320] as const
/** The OS font scales: 2.0 is Android's largest. */
const SCALES = [1, 1.3, 2] as const
const MONO_EM = 0.602
/** "Arbitrage" in SF Pro semibold, em by the size drawn (dp). */
const TITLE_EMS: readonly [number, number][] = [
  [12, 4.6376],
  [13, 4.5849],
  [14, 4.541],
  [15, 4.497],
  [16, 4.4619],
  [18, 4.3952],
  [20, 4.3173],
  [23.4, 4.259],
]
/** Each tag's word in SF Pro medium at 12 dp, the least a tag is drawn at (wider than at 13.8). */
const TAG_EMS: Record<string, number> = {
  'Feed: live': 4.6105,
  'Feed: polling': 6.2074,
  'Feed: connecting': 8.357,
}
/** The least any word of the row is drawn at (dp): the board's tags at the OS font's 1.0. */
const FLOOR = 12

/** The em at the largest measured size not over `size` (the wider, so the reckoning errs wide). */
const titleEm = (size: number) => {
  let em = TITLE_EMS[0]?.[1] ?? 0
  for (const [at, e] of TITLE_EMS) if (at <= size) em = e
  return em
}

type Style = {
  width?: number
  gap?: number
  paddingLeft?: number
  paddingRight?: number
  paddingHorizontal?: number
  borderWidth?: number
  fontSize?: number
  fontFamily?: string
  letterSpacing?: number
}
type Node = {
  type: string
  props: Record<string, unknown>
  parent: Node | null
  children: (Node | string)[]
}
const styleOf = (n: Node) => (StyleSheet.flatten(n.props.style as never) ?? {}) as Style
const kids = (n: Node) => n.children.filter((c): c is Node => typeof c !== 'string')
const textOf = (n: Node | string): string =>
  typeof n === 'string' ? n : n.children.map(textOf).join('')
/** The OS font scale a text takes: the scale, bound by its own multiplier. */
const scaled = (n: Node, scale: number) =>
  Math.min(scale, (n.props.maxFontSizeMultiplier as number | undefined) ?? scale)
/** The one host text under a node. */
const wordOf = (n: Node): Node => {
  if (n.type === 'Text') return n
  const [only] = kids(n).map(wordOf)
  if (!only) throw new Error('no text')
  return only
}
/** A text's size drawn at `scale`, in dp. */
const drawn = (t: Node, scale: number) => (styleOf(t).fontSize ?? 0) * scaled(t, scale)

/** A plate's or a tag's width in dp: its sides and edge, and its word. */
function chipWidth(chip: Node, scale: number): { width: number; size: number } {
  const box = styleOf(chip)
  const word = wordOf(chip)
  const s = styleOf(word)
  const size = drawn(word, scale)
  const text = textOf(word)
  const mono = s.fontFamily !== undefined
  // the spacing at the full OS font scale, as Android draws it
  const glyphs = mono
    ? text.length * (MONO_EM * size + (s.letterSpacing ?? 0) * scale)
    : (TAG_EMS[text] ?? Number.NaN) * size
  const sides = 2 * (box.paddingHorizontal ?? 0) + 2 * (box.borderWidth ?? 0)
  return { width: sides + glyphs, size }
}

const MODES = ['analyze', 'live', 'unknown'] as const
const FEEDS: readonly FeedState[] = ['live', 'polling', 'connecting']
const CASES = MODES.flatMap((mode) => FEEDS.map((feed) => [mode, feed] as const))

const mockWindow = (width: number, fontScale: number) =>
  jest.spyOn(Dimensions, 'get').mockImplementation(() => ({
    width,
    height: 740,
    scale: 3,
    fontScale,
  }))
afterEach(() => jest.restoreAllMocks())

const draw = async (mode: (typeof MODES)[number], feed: FeedState) => {
  await render(
    <ThemeProvider>
      <ArbHeaderRow
        look={arbitrageScreenLook('dark')}
        mode={mode}
        feed={feed}
        ready
        onBack={() => {}}
        onRefresh={() => {}}
      />
    </ThemeProvider>,
  )
  const row = screen.getByTestId('arb-header-row') as unknown as Node
  const conn = screen.getByTestId('arb-conn') as unknown as Node
  return { row, conn, inRow: kids(row).includes(conn) }
}

describe.each(WIDTHS)('the header row at %s dp', (width) => {
  describe.each(SCALES)('and font scale %s', (scale) => {
    beforeEach(() => mockWindow(width, scale))

    test.each(CASES)(
      'mode %s, feed %s: the title is whole, the feed’s tag whole in the row or on its own line under it, and every word at least 12 dp',
      async (mode, feed) => {
        const { row, conn, inRow } = await draw(mode, feed)
        const parts = kids(row)
        const title = screen.getByText('Arbitrage') as unknown as Node
        expect(parts).toContain(title)
        expect(title.props.numberOfLines).toBe(1)

        // the room the title has: the row, less its end, the gaps between its parts and every
        // other part (Back and Refresh 44 dp squares, the plate and the tag as wide as their words)
        const r = styleOf(row)
        let room =
          width - (r.paddingLeft ?? 0) - (r.paddingRight ?? 0) - (parts.length - 1) * (r.gap ?? 0)
        const words: [string, number][] = []
        for (const part of parts) {
          if (part === title) continue
          const own = styleOf(part).width
          if (own !== undefined) {
            room -= own
            continue
          }
          const chip = chipWidth(part, scale)
          room -= chip.width
          words.push([textOf(wordOf(part)), chip.size])
        }
        // the plate (when the mode is known) and the feed's tag when it is in the row, nothing else
        expect(words).toHaveLength((mode === 'unknown' ? 0 : 1) + (inRow ? 1 : 0))

        const size = drawn(title, scale)
        expect([size, titleEm(size) * size <= room]).toEqual([size, true])

        if (!inRow) {
          // its own line under the row, as wide as the header less the line's sides
          const line = conn.parent
          if (!line) throw new Error('no line for the tag')
          expect(line.props.testID).toBe('arb-conn-line')
          const ls = styleOf(line)
          const chip = chipWidth(conn, scale)
          const lineRoom = width - 2 * (ls.paddingHorizontal ?? 0)
          expect([chip.width, chip.width <= lineRoom]).toEqual([chip.width, true])
          words.push([textOf(wordOf(conn)), chip.size])
        }
        // and nothing shrinks past what reads
        expect(size).toBeGreaterThanOrEqual(FLOOR)
        for (const [word, s] of words) expect([word, s >= FLOOR - 1e-9]).toEqual([word, true])
      },
    )

    test.each(MODES)(
      'mode %s: the feed’s tag keeps its place whichever the feed, so the header never moves as it changes',
      async (mode) => {
        const places = new Set<boolean>()
        for (const feed of FEEDS) {
          places.add((await draw(mode, feed)).inRow)
          await screen.unmount()
        }
        expect(places.size).toBe(1)
      },
    )
  })
})

describe.each([1, 1.3])('the header row at 360 dp and font scale %s', (scale) => {
  beforeEach(() => mockWindow(360, scale))

  test.each(CASES)('mode %s, feed %s: the feed’s tag stays in the row', async (mode, feed) => {
    expect((await draw(mode, feed)).inRow).toBe(true)
    expect(screen.queryByTestId('arb-conn-line')).toBeNull()
  })
})

describe.each(SCALES)('the header row at 360 dp and font scale %s', (scale) => {
  beforeEach(() => mockWindow(360, scale))

  test("with LIVE and the feed live there is room: the title and the tags at the board's sizes, grown by the OS font (the plate and the tags to 1.15 at most)", async () => {
    const { row } = await draw('live', 'live')
    const title = screen.getByText('Arbitrage') as unknown as Node
    expect(drawn(title, scale)).toBeCloseTo(18 * Math.min(scale, 1.3), 5)
    for (const part of kids(row)) {
      if (part === title || styleOf(part).width !== undefined) continue
      const word = wordOf(part)
      expect(word.props.maxFontSizeMultiplier).toBeLessThanOrEqual(1.15)
      expect(drawn(word, scale)).toBeCloseTo(12 * Math.min(scale, 1.15), 5)
    }
  })
})
