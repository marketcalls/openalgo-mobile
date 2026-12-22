// The quiet line under the chart header (chart sync design 12.4): where the chart's setup comes
// from, one muted caption line with an ellipsis. A tap opens the sheet where the line has one; no
// line offers a sign-in. Targets are 44 dp (ux-bar G4) without taking more of the chart's height
// than a caption: a 36 dp row with 4 dp of slop each way.
// The v3 look: no board draws the line (the board "Chart / Live dark / More sheet", Paper file
// "OpenAlgo Mobile v3", page "PaL Chart", ends the More sheet at Market depth), so it follows the
// closest spec, the "ChartSheet" component (CaF3) it sits in: the sheet's closing row (the interval
// sheet's "Add custom interval", board "Chart / Live dark / Interval sheet") sets it off from the
// rows above with a 1 dp line in the line colour along its top, 4 dp below them, and the sentence
// takes the sheet's quiet words (the section captions and the rows' trailing labels): 12 on a
// 16 dp line, in text 3. Departures, each to keep what the line already promised:
// - The closing row is 48 dp on the board; the line stays a 36 dp caption row with 4 dp of slop
//   each way (a 44 dp target), as before. The 4 dp above the line now holds the top slop, so it no
//   longer reaches into the row above.
// - The sentence keeps the plain face at weight 400: the section captions' uppercase, tracking and
//   500 weight, or the trailing labels' mono face, would change how the line reads.
// - A line without a tap keeps text 3 at full strength: no fade.
import { Pressable, StyleSheet, View } from 'react-native'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import type { SetupLine } from '../hooks/useChartSetupNote'

/** The line grows with the OS font only this far (ux-bar G9). */
const MAX_SCALE = 1.3
const SLOP = { top: 4, bottom: 4, left: 0, right: 0 }

/** The setup line's colours for one look: literal copies of the spec's values. */
export type ChartSetupNoteLook = {
  /** The sentence, tappable or not. */
  text3: string
  /** The 1 dp line along the row's top, between it and the sheet's rows. */
  line: string
}

// Read from the Paper file "OpenAlgo Mobile v3": the ChartSheet component (CaF3), its section
// captions' and trailing labels' colour (board "Chart / Live dark / More sheet", a759; caption
// a75Q.f) and its closing row's top line (board "Chart / Live dark / Interval sheet", a75H; row
// a75P.j), each look's text 3 and line roles.
const CHART_SETUP_NOTE_LIGHT: ChartSetupNoteLook = {
  text3: '#6e6e6e',
  line: '#e3e3e3',
}

const CHART_SETUP_NOTE_DARK: ChartSetupNoteLook = {
  text3: '#828282',
  line: '#1e1e1e',
}

/** The setup line's colours for one look (Live light or Live dark). */
export function chartSetupNoteLook(scheme: Scheme): ChartSetupNoteLook {
  return scheme === 'dark' ? CHART_SETUP_NOTE_DARK : CHART_SETUP_NOTE_LIGHT
}

export function ChartSetupNote(p: { line: SetupLine | null; onSheet: () => void }) {
  const { scheme } = useTheme()
  const { line } = p
  if (!line) return null
  const look = chartSetupNoteLook(scheme)
  const tap = line.tap === 'sheet' ? p.onSheet : undefined
  return (
    <View testID="chart-setup-note-row" style={[styles.row, { borderTopColor: look.line }]}>
      <Pressable
        testID="chart-setup-note"
        accessibilityRole={tap ? 'button' : 'text'}
        accessibilityLabel={line.text}
        disabled={!tap}
        hitSlop={SLOP}
        onPress={tap}
        style={styles.line}
      >
        <Text
          variant="caption"
          numberOfLines={1}
          maxFontSizeMultiplier={MAX_SCALE}
          style={[styles.words, { color: look.text3 }]}
        >
          {line.text}
        </Text>
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    marginTop: 4,
    borderTopWidth: 1,
  },
  line: { flex: 1, minWidth: 0, minHeight: 36, justifyContent: 'center' },
  words: { fontSize: 12, lineHeight: 16, fontWeight: '400' },
})
