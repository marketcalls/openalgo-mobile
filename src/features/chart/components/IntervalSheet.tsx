// The interval sheet (0.3.0 design 8.6): a bottom sheet from the bar's interval button. The date
// ranges sit in its header, the body holds Favourites and then the server's intervals, Seconds to
// Months, each row with a star. A pick posts its command through the owner and closes the sheet.
// From 0.5.0 the custom intervals sit in their unit's group with a remove button (never on the one
// on screen), and the last row adds one, as OpenAlgo web's interval menu does.
// The v3 look is the component "ChartSheet" (CaF3, kind interval) on the board "Chart / Live dark /
// Interval sheet" (Paper file "OpenAlgo Mobile v3", page "PaL Chart"); no board draws it in Live
// light, so that look is the same component's light tones. The ranges are 32 dp pills inside a
// 1 dp line, their words mono 12 in text 2, 6 dp apart; each group's caption is 12 (500) in
// capitals, tracked 0.06 em, in text 3; a row is 44 dp, its name 16 in the text colour and its
// code mono 12 in text 3 at the right, 8 dp apart; the chart's interval is the accent soft row,
// its name 600 in the accent with a 16 dp tick in the accent after it; a custom interval's remove
// is a 16 dp cross in text 2 in a 44 dp box, 4 dp from the edge; the add row is 48 dp under a
// 1 dp line, a plus 18 and its words 16 (500) in the text colour.
// Departures, each to keep what the sheet already promised:
// - The sheet's own frame (its ground, corners, grabber and scrim) stays the shared BottomSheet's
//   (src/ui/BottomSheet), which every bottom sheet in the app uses, so it draws on the surface
//   rather than the board's overlay ground; every word here keeps 4.5:1 on either.
// - On the chart's interval's row the code takes text 2, where the board keeps text 3: text 3 on
//   the accent soft tint is 4.07:1 in Live dark and 4.35:1 in Live light.
// - Each range is a 44 dp target, at least 40 wide, with the board's 32 dp pill inside it, and the
//   ranges wrap onto a second line where the board clips one line at the sheet's edge.
// - The board draws no stars: each row of a group keeps its favourite star, a 16 dp icon (the
//   board's trailing icon size) in a 44 dp box beside the remove, in the text colour when the
//   interval is a favourite and text 3 when not, as before (on Android both are one glyph, so the
//   two colours carry the difference).
// - Paper sets Mona Sans (at 90% width for the captions) and Geist Mono, which the app does not
//   bundle: the system face and the platform mono stand in.
import { type JSX, useEffect, useRef } from 'react'
import { BackHandler, Platform, Pressable, StyleSheet, View } from 'react-native'
import type { ChartRangeId } from '~/dom/bridge/protocol'
import {
  CHART_RANGES,
  groupIntervals,
  intervalKey,
  intervalLabel,
  intervalName,
  sameInterval,
  withCustom,
} from '~/market/chart/intervalSheet'
import { BottomSheet } from '~/ui/BottomSheet'
import { Icon, type IconName } from '~/ui/Icon'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'

const MAX_SCALE = 1.3
const SNAPS = [0.6, 1] as const
const STAR_ON: IconName = { ios: 'star.fill', android: 'star' }
const STAR_OFF: IconName = { ios: 'star', android: 'star' }
const CURRENT: IconName = { ios: 'checkmark', android: 'check' }
const REMOVE: IconName = { ios: 'xmark', android: 'close' }
const ADD: IconName = { ios: 'plus', android: 'add' }

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** The interval sheet's colours for one look: literal copies of the board's values. */
export type IntervalSheetLook = {
  /**
   * The board's sheet ground, kept for reference: the shared BottomSheet draws its own (the
   * surface), and every word here is checked against both.
   */
  overlay: string
  /** A range pill's edge; the rule over the add row. */
  line: string
  /** An interval's name; the add row's plus and words; a favourite's star. */
  text: string
  /** The ranges' words; a custom interval's remove cross; the code on the chart's interval's row. */
  text2: string
  /** The groups' captions; an interval's code; a star that is not a favourite. */
  text3: string
  /** The chart's interval's name and tick. */
  accent: string
  /** The chart's interval's row. */
  accentSoft: string
}

// Read from the Paper file "OpenAlgo Mobile v3": board "Chart / Live dark / Interval sheet" (a75H;
// sheet a75P), the ChartSheet component (CaF3) whose light tones give the Live light look.
const INTERVAL_SHEET_LIGHT: IntervalSheetLook = {
  overlay: '#ffffff',
  line: '#e3e3e3',
  text: '#0f0f0f',
  text2: '#525252',
  text3: '#6e6e6e',
  accent: '#c003a0',
  accentSoft: '#ffe6f7',
}

const INTERVAL_SHEET_DARK: IntervalSheetLook = {
  overlay: '#171717',
  line: '#1e1e1e',
  text: '#f3f3f3',
  text2: '#ababab',
  text3: '#828282',
  accent: '#f94ad3',
  accentSoft: '#401035',
}

/** The interval sheet's colours for one look (Live light or Live dark). */
export function intervalSheetLook(scheme: Scheme): IntervalSheetLook {
  return scheme === 'dark' ? INTERVAL_SHEET_DARK : INTERVAL_SHEET_LIGHT
}

/**
 * An interval row's tint and inks. The board's: no tint, the name in the text colour and the code
 * in text 3; the chart's interval on the accent soft tint, its name and tick in the accent. The
 * code on that tint takes text 2 (see the departure above).
 */
export function intervalRowInk(
  look: IntervalSheetLook,
  selected: boolean,
): { tint: string; name: string; tick: string; code: string } {
  return selected
    ? { tint: look.accentSoft, name: look.accent, tick: look.accent, code: look.text2 }
    : { tint: 'transparent', name: look.text, tick: look.accent, code: look.text3 }
}

export function IntervalSheet(p: {
  intervals: readonly string[]
  current: string | null
  favourites: readonly string[]
  onRange(id: ChartRangeId): void
  onInterval(code: string): void
  onStar(code: string, on: boolean): void
  onClose(): void
  /** The custom intervals the page can build (0.5.0), among the served ones. */
  custom?: readonly string[]
  /** Opens the add dialog; without it there is no add row. */
  onAddCustom?(): void
  onRemoveCustom?(code: string): void
}): JSX.Element {
  const { scheme } = useTheme()
  const look = intervalSheetLook(scheme)
  const close = useRef(p.onClose)
  close.current = p.onClose
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      close.current()
      return true
    })
    return () => sub.remove()
  }, [])
  const custom = p.custom ?? []
  const all = withCustom(p.intervals, custom)
  const isCustom = (code: string) =>
    custom.some((c) => sameInterval(c, code)) && !p.intervals.some((s) => sameInterval(s, code))
  const isFav = (code: string) => p.favourites.some((f) => sameInterval(f, code))
  const row = (prefix: 'interval-fav' | 'interval-row', code: string) => {
    const on = isFav(code)
    const selected = p.current !== null && sameInterval(p.current, code)
    const key = intervalKey(code)
    const name = intervalName(code)
    const ink = intervalRowInk(look, selected)
    const removable = prefix === 'interval-row' && isCustom(code) && !selected && !!p.onRemoveCustom
    // a group's row ends in its star (and a custom one's remove first); a favourite's ends in its code
    const trailing = prefix === 'interval-row'
    return (
      // the chart's interval is marked (0.5.0): a tinted row, its name in bold, and a tick
      <View
        key={`${prefix}-${code}`}
        style={[styles.row, trailing ? styles.rowTrailing : null, { backgroundColor: ink.tint }]}
      >
        <Pressable
          testID={`${prefix}-${key}`}
          accessibilityRole="button"
          accessibilityLabel={name}
          accessibilityState={{ selected }}
          onPress={() => {
            p.onInterval(code)
            p.onClose()
          }}
          style={[styles.pick, trailing ? styles.pickTrailing : null]}
        >
          <Text
            maxFontSizeMultiplier={MAX_SCALE}
            numberOfLines={1}
            style={[styles.name, { color: ink.name }, selected ? styles.current : null]}
          >
            {name}
          </Text>
          {selected ? (
            <Icon name={CURRENT} size={16} color={ink.tick} testID={`${prefix}-current`} />
          ) : null}
          <View style={styles.spacer} />
          <Text
            maxFontSizeMultiplier={MAX_SCALE}
            variant="caption"
            style={[styles.label, { color: ink.code }]}
          >
            {intervalLabel(code)}
          </Text>
        </Pressable>
        {removable ? (
          <Pressable
            testID={`interval-remove-${key}`}
            accessibilityRole="button"
            accessibilityLabel={`Remove ${name}`}
            onPress={() => p.onRemoveCustom?.(code)}
            style={styles.star}
          >
            <Icon name={REMOVE} size={16} color={look.text2} />
          </Pressable>
        ) : null}
        {prefix === 'interval-row' ? (
          <Pressable
            testID={`interval-star-${key}`}
            accessibilityRole="checkbox"
            accessibilityLabel={`Favourite ${name}`}
            accessibilityState={{ checked: on }}
            onPress={() => p.onStar(code, !on)}
            style={styles.star}
          >
            <Icon name={on ? STAR_ON : STAR_OFF} size={16} color={on ? look.text : look.text3} />
          </Pressable>
        ) : null}
      </View>
    )
  }
  const favs = all.filter(isFav)
  return (
    <View style={StyleSheet.absoluteFill}>
      <BottomSheet
        testID="interval-sheet"
        snapPoints={SNAPS}
        onClose={p.onClose}
        header={
          <View style={styles.ranges}>
            {CHART_RANGES.map((r) => (
              <Pressable
                key={r.id}
                testID={`interval-range-${r.id}`}
                accessibilityRole="button"
                accessibilityLabel={`Range ${r.label}`}
                onPress={() => {
                  p.onRange(r.id)
                  p.onClose()
                }}
                style={styles.range}
              >
                <View style={[styles.rangePill, { borderColor: look.line }]}>
                  <Text
                    maxFontSizeMultiplier={MAX_SCALE}
                    numberOfLines={1}
                    style={[styles.rangeText, { color: look.text2 }]}
                  >
                    {r.label}
                  </Text>
                </View>
              </Pressable>
            ))}
          </View>
        }
      >
        <View style={styles.body}>
          {favs.length > 0 ? (
            <>
              <Text variant="caption" style={[styles.title, { color: look.text3 }]}>
                Favourites
              </Text>
              {favs.map((code) => row('interval-fav', code))}
            </>
          ) : null}
          {groupIntervals(all).map((g) => (
            <View key={g.title}>
              <Text variant="caption" style={[styles.title, { color: look.text3 }]}>
                {g.title}
              </Text>
              {g.codes.map((code) => row('interval-row', code))}
            </View>
          ))}
          {p.onAddCustom ? (
            <Pressable
              testID="interval-add-custom"
              accessibilityRole="button"
              accessibilityLabel="Add custom interval"
              onPress={() => p.onAddCustom?.()}
              style={[styles.add, { borderTopColor: look.line }]}
            >
              <Icon name={ADD} size={18} color={look.text} />
              <Text
                maxFontSizeMultiplier={MAX_SCALE}
                style={[styles.addText, { color: look.text }]}
              >
                Add custom interval
              </Text>
            </Pressable>
          ) : null}
        </View>
      </BottomSheet>
    </View>
  )
}

const styles = StyleSheet.create({
  ranges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  // a 44 dp target, at least 40 wide, around the board's 32 dp pill
  range: {
    minWidth: 40,
    minHeight: 44,
    justifyContent: 'center',
  },
  rangePill: {
    minHeight: 32,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rangeText: { fontFamily: MONO_FONT, fontSize: 12, lineHeight: 16 },
  body: { paddingBottom: 16 },
  title: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 4,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: 0.72,
    textTransform: 'uppercase',
  },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  // the board's trailing icon box sits 4 dp from the edge
  rowTrailing: { paddingRight: 4 },
  pick: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  // the code keeps the board's 8 dp gap to the trailing icon box
  pickTrailing: { paddingRight: 8 },
  name: { flexShrink: 1, minWidth: 0, fontSize: 16, lineHeight: 24 },
  current: { fontWeight: '600' },
  spacer: { flex: 1 },
  label: {
    fontFamily: MONO_FONT,
    fontSize: 12,
    lineHeight: 16,
    fontVariant: ['tabular-nums'],
  },
  star: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  add: {
    minHeight: 48,
    marginTop: 4,
    paddingHorizontal: 16,
    borderTopWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  addText: { flex: 1, minWidth: 0, fontSize: 16, lineHeight: 24, fontWeight: '500' },
})
