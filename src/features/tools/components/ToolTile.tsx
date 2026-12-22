// One tool on the Tools tab, as a dense Kite row: its own two-letter mark, the title, and a line
// under it that may wrap to two (tiles.ts). A tool that does not open here recedes, says why in
// that line, and a tap says it in full: never a dead tap.
// The v3 look is the tool row of the component "ToolsBody" (CaEM) on the boards "Tools / Live
// dark" and "Tools / Live light" (Paper file "OpenAlgo Mobile v3", page "PaA Tools"): the row on
// the surface, at least 64 dp, 10 dp above and below, 16 at the sides, ruled off by 1 dp in the
// grid colour; the mark a 36 dp square, radius 6, on the raised ground inside a 1 dp edge line,
// its two letters mono 12 (600) on a 16 dp line in the text colour (the registry's flagged
// decision: the mark sits on the raised ground, not in the tool's own web colour); 12 dp on, the
// title 16 (500) on a 24 dp line in the text colour over the line, 12 on a 16 dp line in text 2,
// 2 dp apart. A gated row's line is the "Needs OpenAlgo …" note in the warning colour.
// Departures, each to keep what the row already promised:
// - A gated row recedes through quieter colours at full strength, where the board fades its mark
//   and its words to half: the title and the mark's letters in text 3, the mark's edge in the
//   strong line, the note in the warning colour. At half strength the light title is 3.59:1 on the
//   row, the light mark's letters 3.47:1, the light note 2.07:1 and the dark note 3.72:1, all under
//   4.5:1.
// - A pressed row takes the raised ground (as it did), which the board does not draw: on the
//   palette's pressed grey text 3 is 4.28:1 (light) and 4.04:1 (dark), the light warning 4.34:1.
// - Paper sets Mona Sans and Geist Mono, which the app does not bundle: the system face and the
//   platform mono stand in.
// - The section's frame (its micro label, and the line above and below its rows) is the Tools
//   screen's, not the row's; the screen marks a section's last row (`last`), which drops its rule
//   as the board's last row does.
import { Platform, Pressable, StyleSheet, View } from 'react-native'
import type { ToolEntry } from '~/market/tools/registry'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import { LATER_NOTE, needsNote, type TileState } from '../model'
import { tileCopyOf } from '../tiles'

/** The row's least height (the board's 64); it grows with the font scale, up to 1.3. */
export const TILE_MIN_HEIGHT = 64
const MAX_SCALE = 1.3

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** `tool-tile-PORTFOLIO-BACKTESTER`: the id in upper case. */
export const tileId = (id: string) => `tool-tile-${id.toUpperCase()}`
const noteId = (id: string) => `tool-tile-note-${id.toUpperCase()}`
/** `tool-mark-MAXPAIN`: the mark, outside the `tool-tile-` ids the Tools tab's tests list. */
export const markId = (id: string) => `tool-mark-${id.toUpperCase()}`

/** The tool row's colours for one look: literal copies of the board's values. */
export type ToolTileLook = {
  /** The row's ground. */
  surface: string
  /** The mark's ground, and a pressed row's. */
  raised: string
  /** The rule under each row. */
  grid: string
  /** The mark's edge. */
  edge: string
  /** A gated row's mark edge (see the departure above). */
  lineStrong: string
  /** The title and the mark's letters. */
  text: string
  /** The line under the title. */
  text2: string
  /** A gated row's title and mark letters (see the departure above). */
  text3: string
  /** A gated row's note. */
  warning: string
}

// Read from the Paper file "OpenAlgo Mobile v3": board "Tools / Live light" (a6TD; ToolsBody
// a6TG) and "Tools / Live dark" (a6T7; ToolsBody a6TB), with the ToolsBody component's tones (CaEM).
const TOOL_TILE_LIGHT: ToolTileLook = {
  surface: '#ffffff',
  raised: '#f6f6f6',
  grid: '#f0f0f0',
  edge: '#808080',
  lineStrong: '#cacaca',
  text: '#0f0f0f',
  text2: '#525252',
  text3: '#6e6e6e',
  warning: '#976200',
}

const TOOL_TILE_DARK: ToolTileLook = {
  surface: '#0a0a0a',
  raised: '#131313',
  grid: '#141414',
  edge: '#636363',
  lineStrong: '#3d3d3d',
  text: '#f3f3f3',
  text2: '#ababab',
  text3: '#828282',
  warning: '#f9c635',
}

/** The tool row's colours for one look (Live light or Live dark). */
export function toolTileLook(scheme: Scheme): ToolTileLook {
  return scheme === 'dark' ? TOOL_TILE_DARK : TOOL_TILE_LIGHT
}

/** What one row draws in: its title, its line, the mark's letters and the mark's edge. */
export type ToolTileInk = { title: string; line: string; initials: string; markEdge: string }

/**
 * An open row: the board's. A gated row (see the departure above): the title and the letters in
 * text 3, the mark's edge in the strong line, the note in the warning colour, each at full strength.
 */
export function toolTileInk(gated: boolean, look: ToolTileLook): ToolTileInk {
  if (gated)
    return {
      title: look.text3,
      line: look.warning,
      initials: look.text3,
      markEdge: look.lineStrong,
    }
  return { title: look.text, line: look.text2, initials: look.text, markEdge: look.edge }
}

export function ToolTile({
  tool,
  state,
  onPress,
  last = false,
}: {
  tool: ToolEntry
  state: TileState
  onPress: () => void
  /** A section's last row: no rule under it (the section's own line closes the rows). */
  last?: boolean
}) {
  const { scheme } = useTheme()
  const look = toolTileLook(scheme)
  const id = tileId(tool.id)
  const copy = tileCopyOf(tool)
  const note =
    state.kind === 'needs'
      ? needsNote(state.version, state.product)
      : state.kind === 'later'
        ? LATER_NOTE
        : null
  const ink = toolTileInk(note !== null, look)
  return (
    <Pressable
      testID={id}
      accessibilityRole="button"
      accessibilityLabel={note === null ? tool.title : `${tool.title}, ${note}`}
      accessibilityState={{ disabled: note !== null }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: pressed ? look.raised : look.surface, borderBottomColor: look.grid },
        last && styles.last,
      ]}
    >
      <View
        testID={markId(tool.id)}
        style={[styles.mark, { backgroundColor: look.raised, borderColor: ink.markEdge }]}
      >
        <Text maxFontSizeMultiplier={MAX_SCALE} style={[styles.initials, { color: ink.initials }]}>
          {copy.initials}
        </Text>
      </View>
      <View style={styles.text}>
        <Text
          maxFontSizeMultiplier={MAX_SCALE}
          numberOfLines={1}
          style={[styles.title, { color: ink.title }]}
        >
          {tool.title}
        </Text>
        {note === null ? (
          <Text
            maxFontSizeMultiplier={MAX_SCALE}
            numberOfLines={2}
            style={[styles.line, { color: ink.line }]}
          >
            {copy.line}
          </Text>
        ) : (
          <Text
            testID={noteId(tool.id)}
            maxFontSizeMultiplier={MAX_SCALE}
            numberOfLines={2}
            style={[styles.line, { color: ink.line }]}
          >
            {note}
          </Text>
        )}
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  // the board's row: at least 64 dp, 10 above and below, 16 at the sides, 12 between the mark and
  // the words, a 1 dp rule in the grid colour
  row: {
    minHeight: TILE_MIN_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  // a section's last row: the section's line under the rows stands for its rule
  last: { borderBottomWidth: 0 },
  // a 36 dp square, radius 6, inside a 1 dp line
  mark: {
    width: 36,
    height: 36,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  initials: { fontFamily: MONO_FONT, fontSize: 12, lineHeight: 16, fontWeight: '600' },
  text: { flex: 1, minWidth: 0, gap: 2 },
  title: { fontSize: 16, lineHeight: 24, fontWeight: '500' },
  line: { fontSize: 12, lineHeight: 16 },
})
