// The note's sheet (chart sync design 12.4): why the chart looks as it does, the studies this phone
// left out and why, and the instruments whose drawings stayed on the web. A bottom sheet over the
// chart (ux-bar G12): the backdrop, Close and Android's back close it, and its body scrolls.
// The v3 look: no board draws this sheet (the boards of the Paper file "OpenAlgo Mobile v3", page
// "PaL Chart", end the More sheet at Market depth, above the setup line that opens it), so it
// follows the closest spec: the phone's sheet frame "MobileSheet" (CaE6) with its title and close,
// the body laid out as the "ActionSheetBody" (CaEK) lays out a sheet's body, with the "ChartSheet"
// (CaF3) caption over the rows it heads; no board draws it in Live light either, so that look is
// the same components' light tones. The header is 52 dp, 16 dp in at the left and 4 dp at the
// right, the title 18 (600) on a 28 dp line in the text colour, the close a 44 dp box in text 2;
// the body is 16 dp in at each side with 16 dp under it and 16 dp between its parts; the
// explanation, and each study left out, is the kit's paragraph ("SetupHelpBody", CaF2): 16 on a
// 24 dp line in the text colour; the caption over the studies is 12 (500) on a 16 dp line in
// text 3, 8 dp over them (the "MobileSection" label, CaE8), the studies 8 dp apart; the instruments
// left on the web are the sheet body's note: 14 on a 20 dp line in text 2.
// Departures, each to keep what the sheet already promised:
// - The sheet's own frame (its ground, corners, grabber and scrim) stays the shared BottomSheet's
//   (src/ui/BottomSheet), as the interval and More sheets' do, so it draws on the surface rather
//   than the spec's overlay ground; every word here keeps 4.5:1 on either.
// - Close keeps its word, where the spec draws a 20 dp cross: the word takes the cross's colour,
//   text 2, at the kit Button's word size (CaS, ghost: 14 (500) on a 20 dp line), 12 dp in at each
//   side of its 44 dp target, so with the header's 4 dp it ends on the body's 16 dp lane.
// - The header is at least 52 dp rather than exactly 52, so the title and Close grow with the OS
//   font inside it; the title keeps its one line with an ellipsis, as before.
// - The caption keeps its sentence as written, where the kit's labels are capitals tracked
//   0.06 em: "Not available on this phone:" leads into the studies, and capitals would change how
//   it reads.
// - Paper sets Mona Sans (at 90% width for the labels), which the app does not bundle: the system
//   face stands in.
import { useEffect, useRef } from 'react'
import { BackHandler, Pressable, StyleSheet, View } from 'react-native'
import { BottomSheet } from '~/ui/BottomSheet'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import { type DroppedRow, SETUP_COPY } from '../hooks/useChartSetupNote'

/** The setup sheet's colours for one look: literal copies of the spec's values. */
export type ChartSetupSheetLook = {
  /**
   * The spec's sheet ground, kept for reference: the shared BottomSheet draws its own (the
   * surface), and every word here is checked against both.
   */
  overlay: string
  /** The title; the explanation; each study left out. */
  text: string
  /** Close; the instruments left on the web. */
  text2: string
  /** The caption over the studies left out. */
  text3: string
}

// Read from the Paper file "OpenAlgo Mobile v3": the components MobileSheet (CaE6), ActionSheetBody
// (CaEK), SetupHelpBody (CaF2), MobileSection (CaE8), ChartSheet (CaF3) and Button (CaS), each
// look's roles of these names.
const CHART_SETUP_SHEET_LIGHT: ChartSetupSheetLook = {
  overlay: '#ffffff',
  text: '#0f0f0f',
  text2: '#525252',
  text3: '#6e6e6e',
}

const CHART_SETUP_SHEET_DARK: ChartSetupSheetLook = {
  overlay: '#171717',
  text: '#f3f3f3',
  text2: '#ababab',
  text3: '#828282',
}

/** The setup sheet's colours for one look (Live light or Live dark). */
export function chartSetupSheetLook(scheme: Scheme): ChartSetupSheetLook {
  return scheme === 'dark' ? CHART_SETUP_SHEET_DARK : CHART_SETUP_SHEET_LIGHT
}

export function ChartSetupSheet(p: {
  rows: readonly DroppedRow[]
  left: string | null
  onClose: () => void
}) {
  const { scheme } = useTheme()
  const look = chartSetupSheetLook(scheme)
  const close = useRef(p.onClose)
  close.current = p.onClose
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      close.current()
      return true
    })
    return () => sub.remove()
  }, [])
  return (
    <View style={StyleSheet.absoluteFill}>
      <BottomSheet
        testID="chart-setup-sheet"
        onClose={p.onClose}
        header={
          <View testID="chart-setup-sheet-head" style={styles.head}>
            <Text variant="heading" style={[styles.title, { color: look.text }]} numberOfLines={1}>
              {SETUP_COPY.title}
            </Text>
            <Pressable
              testID="chart-setup-sheet-close"
              accessibilityRole="button"
              accessibilityLabel={SETUP_COPY.close}
              onPress={p.onClose}
              style={styles.close}
            >
              <Text style={[styles.closeLabel, { color: look.text2 }]}>{SETUP_COPY.close}</Text>
            </Pressable>
          </View>
        }
      >
        <View testID="chart-setup-sheet-content" style={styles.body}>
          <Text style={[styles.paragraph, { color: look.text }]}>{SETUP_COPY.explain}</Text>
          {p.rows.length > 0 ? (
            <View style={styles.group}>
              <Text variant="caption" style={[styles.caption, { color: look.text3 }]}>
                {SETUP_COPY.droppedTitle}
              </Text>
              {p.rows.map((r) => (
                <Text
                  key={r.key}
                  testID="chart-setup-dropped"
                  style={[styles.paragraph, { color: look.text }]}
                >
                  {r.text}
                </Text>
              ))}
            </View>
          ) : null}
          {p.left !== null ? (
            <Text testID="chart-setup-left" style={[styles.note, { color: look.text2 }]}>
              {p.left}
            </Text>
          ) : null}
        </View>
      </BottomSheet>
    </View>
  )
}

const styles = StyleSheet.create({
  // the spec's 52 dp header: 16 dp in at the left, 4 dp at the right of the close's box
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    paddingLeft: 16,
    paddingRight: 4,
  },
  title: { flex: 1, minWidth: 0, fontSize: 18, lineHeight: 28, fontWeight: '600' },
  close: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeLabel: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  body: { paddingHorizontal: 16, paddingBottom: 16, gap: 16 },
  group: { gap: 8 },
  paragraph: { fontSize: 16, lineHeight: 24 },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
  note: { fontSize: 14, lineHeight: 20 },
})
