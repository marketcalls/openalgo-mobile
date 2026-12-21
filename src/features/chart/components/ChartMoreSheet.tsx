// The More sheet (0.3.0 design 2.3, 8.7): a bottom sheet from the bar's More. It holds the page's
// chart types (the current one marked), the widget's own panels (Settings, Objects, Go to date),
// Market depth where the instrument has one, and the chart setup line (chart sync) as its last
// row. A pick closes the sheet first and then acts: the widget's dialogs open inside the WebView
// and must not open under the sheet.
// The v3 look is the component "ChartSheet" (CaF3, kind more) on the board "Chart / Live dark /
// More sheet" (Paper file "OpenAlgo Mobile v3", page "PaL Chart"); no board draws it in Live
// light, so that look is the same component's light tones. The title "More" is 18 (600) on a
// 28 dp line in the text colour, 16 dp in and 4 dp above the first caption; each section's caption
// is 12 (500) in capitals, tracked 0.06 em, in text 3, 12 dp above and 4 dp below; a row is 44 dp,
// 16 dp in at each side, its name 16 on a 24 dp line in the text colour; the chart's type is the
// accent soft row, its name 600 in the accent with a 16 dp tick in the accent 8 dp after it.
// The board shows the first six chart types (the file's flagged skin decision); the sheet lists
// every type the page offers and scrolls, as before.
// Departures, each to keep what the sheet already promised:
// - The sheet's own frame (its ground, corners, grabber and scrim) stays the shared BottomSheet's
//   (src/ui/BottomSheet), which every bottom sheet in the app uses, so it draws on the surface
//   rather than the board's overlay ground; every word here keeps 4.5:1 on either.
// - A row is at least 44 dp rather than exactly 44, so a name grows with the OS font (to 1.3x)
//   inside its row; a name too long for the row keeps its one line with an ellipsis.
// - The board ends at Market depth: the chart setup line stays the last row, in its own look
//   (ChartSetupNote).
// - Paper sets Mona Sans (at 90% width for the captions), which the app does not bundle: the
//   system face stands in.
import { type JSX, type ReactNode, useEffect, useRef } from 'react'
import { BackHandler, Pressable, StyleSheet, View } from 'react-native'
import type { ChartTypeChoice } from '~/dom/bridge/protocol'
import { BottomSheet } from '~/ui/BottomSheet'
import { Icon, type IconName } from '~/ui/Icon'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import type { SetupLine } from '../hooks/useChartSetupNote'
import { ChartSetupNote } from './ChartSetupNote'

const MAX_SCALE = 1.3
const SNAPS = [0.6, 1] as const
const CHECK: IconName = { ios: 'checkmark', android: 'check' }

/** The More sheet's colours for one look: literal copies of the board's values. */
export type ChartMoreSheetLook = {
  /**
   * The board's sheet ground, kept for reference: the shared BottomSheet draws its own (the
   * surface), and every word here is checked against both.
   */
  overlay: string
  /** The title; a row's name. */
  text: string
  /** The sections' captions. */
  text3: string
  /** The chart's type's name and tick. */
  accent: string
  /** The chart's type's row. */
  accentSoft: string
}

// Read from the Paper file "OpenAlgo Mobile v3": board "Chart / Live dark / More sheet" (a759;
// sheet a75Q), the ChartSheet component (CaF3) whose light tones give the Live light look.
const CHART_MORE_SHEET_LIGHT: ChartMoreSheetLook = {
  overlay: '#ffffff',
  text: '#0f0f0f',
  text3: '#6e6e6e',
  accent: '#c003a0',
  accentSoft: '#ffe6f7',
}

const CHART_MORE_SHEET_DARK: ChartMoreSheetLook = {
  overlay: '#171717',
  text: '#f3f3f3',
  text3: '#828282',
  accent: '#f94ad3',
  accentSoft: '#401035',
}

/** The More sheet's colours for one look (Live light or Live dark). */
export function chartMoreSheetLook(scheme: Scheme): ChartMoreSheetLook {
  return scheme === 'dark' ? CHART_MORE_SHEET_DARK : CHART_MORE_SHEET_LIGHT
}

/**
 * A row's tint and inks, the board's: no tint and the name in the text colour; the chart's type on
 * the accent soft tint, its name and tick in the accent.
 */
export function chartMoreRowInk(
  look: ChartMoreSheetLook,
  selected: boolean,
): { tint: string; name: string; tick: string } {
  return selected
    ? { tint: look.accentSoft, name: look.accent, tick: look.accent }
    : { tint: 'transparent', name: look.text, tick: look.accent }
}

export function ChartMoreSheet(p: {
  chartTypes: readonly ChartTypeChoice[]
  chartType: string | null
  depth: boolean
  setupLine: SetupLine | null
  onChartType(id: string): void
  onPanel(panel: 'settings' | 'objects' | 'dateNavigation'): void
  onDepth(): void
  onSetupLine(): void
  onClose(): void
  /** Bar replay (0.5.0); without it there is no row. */
  onReplay?(): void
}): JSX.Element {
  const { scheme } = useTheme()
  const look = chartMoreSheetLook(scheme)
  const close = useRef(p.onClose)
  close.current = p.onClose
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      close.current()
      return true
    })
    return () => sub.remove()
  }, [])
  /** Closes the sheet, then acts. */
  const pick = (act: () => void) => () => {
    p.onClose()
    act()
  }
  const caption = (label: string): ReactNode => (
    <Text variant="caption" style={[styles.section, { color: look.text3 }]}>
      {label}
    </Text>
  )
  const row = (
    testID: string,
    label: string,
    onPress: () => void,
    selected?: boolean,
  ): ReactNode => {
    const ink = chartMoreRowInk(look, selected === true)
    return (
      <Pressable
        key={testID}
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={selected === undefined ? undefined : { selected }}
        onPress={onPress}
        style={[styles.row, { backgroundColor: ink.tint }]}
      >
        <Text
          maxFontSizeMultiplier={MAX_SCALE}
          numberOfLines={1}
          style={[styles.name, { color: ink.name }, selected === true ? styles.current : null]}
        >
          {label}
        </Text>
        {selected === true ? (
          <Icon name={CHECK} size={16} color={ink.tick} testID="chart-more-current" />
        ) : null}
      </Pressable>
    )
  }
  return (
    <View style={StyleSheet.absoluteFill}>
      <BottomSheet
        testID="chart-more-sheet"
        snapPoints={SNAPS}
        onClose={p.onClose}
        header={
          <Text
            variant="heading"
            maxFontSizeMultiplier={MAX_SCALE}
            style={[styles.title, { color: look.text }]}
          >
            More
          </Text>
        }
      >
        <View style={styles.body}>
          {p.chartTypes.length > 0 ? (
            <>
              {caption('Chart type')}
              {p.chartTypes.map((t) =>
                row(
                  `chart-more-type-${t.id.toUpperCase()}`,
                  t.label,
                  pick(() => p.onChartType(t.id)),
                  p.chartType === t.id,
                ),
              )}
            </>
          ) : null}
          {caption('Chart')}
          {row(
            'chart-more-settings',
            'Settings',
            pick(() => p.onPanel('settings')),
          )}
          {row(
            'chart-more-objects',
            'Objects',
            pick(() => p.onPanel('objects')),
          )}
          {row(
            'chart-more-goto',
            'Go to date',
            pick(() => p.onPanel('dateNavigation')),
          )}
          {p.onReplay ? row('chart-more-replay', 'Bar replay', pick(p.onReplay)) : null}
          {p.depth ? row('chart-more-depth', 'Market depth', pick(p.onDepth)) : null}
          <ChartSetupNote line={p.setupLine} onSheet={pick(p.onSetupLine)} />
        </View>
      </BottomSheet>
    </View>
  )
}

const styles = StyleSheet.create({
  title: {
    paddingHorizontal: 16,
    paddingBottom: 4,
    fontSize: 18,
    lineHeight: 28,
    fontWeight: '600',
  },
  body: { paddingBottom: 16 },
  section: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 4,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: 0.72,
    textTransform: 'uppercase',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    paddingHorizontal: 16,
    gap: 8,
  },
  name: { flexShrink: 1, minWidth: 0, fontSize: 16, lineHeight: 24 },
  current: { fontWeight: '600' },
})
