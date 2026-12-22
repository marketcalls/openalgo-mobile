// Add a custom interval (0.5.0), as OpenAlgo web's "Add custom interval" dialog does
// (TimeframeMenu.tsx): a whole number and a unit, the interval it makes, and Add. The page decides
// whether its data can build it (customIntervals.ts) and says so; the dialog checks only the number,
// with the web's words. Seconds are offered only where the server serves seconds, which a seconds
// interval is built from.
// The v3 look: no board draws this sheet (the boards of the Paper file "OpenAlgo Mobile v3", page
// "PaL Chart", stop at the interval sheet's "Add custom interval" row), so it follows the closest
// spec, the web's own dialog drawn as the component "CustomIntervalDialog" (Ca4J), in the phone's
// sheet frame "MobileSheet" (CaE6), with the kit's Field (Ca1O), Input (Ca1E), Segmented (Ca1I)
// and Button (CaS) parts; no board draws it in Live light either, so that look is the same
// components' light tones. The title is 18 (600) on a 28 dp line in the text colour, in a 52 dp
// header, 16 dp in; the form is 8 dp under it, 16 dp in, its fields 12 dp apart, each a micro
// label (12, 500, capitals, tracked 0.06 em, in text 3) 4 dp over its control; the number is a
// 44 dp box on the raised ground inside a 1 dp edge, radius 6, 11 dp in, its digits mono 14 at the
// right in the text colour (the placeholder in text 3), the edge and a 2 dp ring 2 dp out in the
// accent while it has focus; the unit is a Segmented on the sheet's surface: a raised track,
// radius 6, 2 dp in, each unit's segment radius 4 inside a 1 dp edge, its word 14; the line under
// them is the dialog's reason line, 14 on a 20 dp line in text 2 (a refusal in the loss red), 20 dp
// over the footer; the footer is 12 dp by 16 under a 1 dp line, and Add is the primary button, the
// on-ink word 14 (500) on the ink, radius 6.
// Departures, each to keep what the sheet already promised:
// - The chosen unit takes the shared segmented look (src/ui/Segmented), the v3 rule for a selected
//   choice: accent soft inside the accent, its word the accent at 600. The Segmented's lift, the
//   surface inside the line, read 1.08:1 on the raised track in Live light.
// - The sheet's own frame (its ground, corners, grabber and scrim) stays the shared BottomSheet's
//   (src/ui/BottomSheet), as the interval sheet's does, so it draws on the surface rather than
//   the board's overlay ground; every word here keeps 4.5:1 on either, and the unit choice takes
//   the Segmented's surface ground, the ground actually behind it.
// - A disabled Add is the raised plate inside a 1 dp line with its word in text 3 at full
//   strength, where the board fades the whole button to half: the half-strength on-ink word on the
//   half-strength ink is 3.56:1 in Live light, and the app's Button (src/ui/Button) dims it to
//   text 3 on a quarter of the ink in Live dark, 2.53:1. So Add is drawn here with the Button's
//   metrics (48 dp, radius 6, 15 dp in, 14 (500)) and its light tap, not with src/ui/Button.
// - Each unit is a 44 dp target, as before: the board's 2 dp inset runs inside the target, not
//   around it, and the units keep 4 dp in, not the board's 11. The units share one row where
//   every word fits it on one line; where they do not (six on a 360 dp phone, or at the OS font
//   scale 1.3), they go three to a row (five: three and two), each as wide as its neighbours, in
//   the one raised track (unitsPerRow). Review 2026-12-22: six in a row left each word 44 dp at
//   360 dp, and Month and Week broke mid-word at 1.3, Month at 320 dp even at 1.0.
// - The words stay the app's: "Number" then "Unit", where the dialog has "Type" (a select of eight
//   units) over "Interval", so the field the keyboard opens on comes first; the interval the
//   number makes keeps its line, where the dialog's reason line is empty until a refusal, and the
//   refusal keeps the loss red it had at 0.5.1, so an error still reads as one.
// - The whole number box takes a touch and focuses the number, as the 44 dp field did at 0.5.1:
//   the digits' own 20 dp line is all the input itself covers.
// - The board's close cross and Cancel are not drawn: the sheet closes from its backdrop, a drag
//   or the back gesture, as every bottom sheet in the app does.
// - Paper sets Mona Sans (at 90% width for the micro labels) and Geist Mono, which the app does
//   not bundle: the system face and the platform mono stand in.
import { type JSX, useRef, useState } from 'react'
import {
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  type TextInputInstance,
  useWindowDimensions,
  View,
} from 'react-native'
import { tapLight } from '~/core/platform/haptics'
import { type CustomIntervalUnit, customIntervalCode } from '~/dom/bridge/protocol'
import { intervalName } from '~/market/chart/intervalSheet'
import { BottomSheet } from '~/ui/BottomSheet'
import { putCursorAtEnd } from '~/ui/cursorAtEnd'
import { segmentInk } from '~/ui/Segmented'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'

/** Short, so the units take few rows; the preview spells the interval out. */
const UNIT_WORDS: Readonly<Record<CustomIntervalUnit, string>> = {
  seconds: 'Sec',
  minutes: 'Min',
  hours: 'Hour',
  days: 'Day',
  weeks: 'Week',
  months: 'Month',
}

/** The unit words' size (sp), and the insets (dp) the styles below draw them with. */
const UNIT_SIZE = 14
const FORM_INSET = 16
const TRACK_INSET = 2
const PLATE_INSET = 4
const PLATE_EDGE = 1

/**
 * Each unit word's width in ems of its size, rounded up: the widest of the system font, SF, at
 * 500 to 800 and 14 pt (the chosen word is 600, iOS's Bold Text draws heavier, and SF tracks
 * tighter as it grows), Roboto Bold and Noto Sans Bold, measured 2026-12-22 with CoreText and from
 * the TTFs (AddIntervalSheet.fit.test.tsx holds the measures): Month is 3.250 em in SF Heavy, 3.072
 * at 600, 2.899 in Roboto Bold and 3.302 in Noto Sans Bold.
 */
const UNIT_EMS: Readonly<Record<CustomIntervalUnit, number>> = {
  seconds: 1.89,
  minutes: 1.9,
  hours: 2.52,
  days: 1.95,
  weeks: 2.8,
  months: 3.31,
}
/** What the fit keeps spare: 3% of a word's width, and 2 dp for the layout's rounding. */
const SPARE_RATIO = 0.03
const SPARE_DP = 2

/**
 * How many of `units` share a row of the unit track on a `width` dp window at the OS font scale
 * `fontScale`: all of them when every word fits one row on one line, else as few rows as fit, the
 * units shared out evenly (six three to a row, five three and two), and one a row at the least.
 * The sheet spans the window; the words take no maxFontSizeMultiplier, so they grow with the OS.
 */
export function unitsPerRow(
  units: readonly CustomIntervalUnit[],
  width: number,
  fontScale: number,
): number {
  const n = units.length
  const track = width - 2 * FORM_INSET - 2 * TRACK_INSET
  const ems = Math.max(0, ...units.map((u) => UNIT_EMS[u]))
  const need = ems * UNIT_SIZE * fontScale * (1 + SPARE_RATIO) + SPARE_DP
  for (let rows = 1; rows < n; rows++) {
    const perRow = Math.ceil(n / rows)
    if (track / perRow - 2 * (PLATE_INSET + PLATE_EDGE) >= need) return perRow
  }
  return 1
}

/** `units` in rows of `perRow`, in order. */
function rowsOf(units: readonly CustomIntervalUnit[], perRow: number): CustomIntervalUnit[][] {
  const rows: CustomIntervalUnit[][] = []
  for (let i = 0; i < units.length; i += perRow) rows.push(units.slice(i, i + perRow))
  return rows
}

/** The web's words for a number it cannot use (TimeframeMenu.tsx CustomIntervalDialog). */
export const COUNT_HINT = 'Enter a whole number between 1 and 100000.'

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** The add sheet's colours for one look: literal copies of the spec's values. */
export type AddIntervalSheetLook = {
  /**
   * The spec's sheet ground, kept for reference: the shared BottomSheet draws its own (the
   * surface), and every word here is checked against both.
   */
  overlay: string
  /** The shared sheet's ground. */
  surface: string
  /** The number box; the unit track; a disabled Add's plate. */
  raised: string
  /** The rule over Add; a disabled Add's edge. */
  line: string
  /** The number box's edge. */
  edge: string
  /** The title; the number. */
  text: string
  /** The line under the units while it names the interval. */
  text2: string
  /** The fields' labels; the placeholder; a disabled Add's word. */
  text3: string
  /** The number box's edge and ring while it has focus. */
  accent: string
  /** Add's plate. */
  ink: string
  /** Add's word. */
  onInk: string
  /** The line under the units when it is a refusal. */
  loss: string
}

// Read from the Paper file "OpenAlgo Mobile v3": the components CustomIntervalDialog (Ca4J),
// MobileSheet (CaE6), Field (Ca1O), Input (Ca1E), Segmented (Ca1I) and Button (CaS), each look's
// roles of these names.
const ADD_INTERVAL_SHEET_LIGHT: AddIntervalSheetLook = {
  overlay: '#ffffff',
  surface: '#ffffff',
  raised: '#f6f6f6',
  line: '#e3e3e3',
  edge: '#808080',
  text: '#0f0f0f',
  text2: '#525252',
  text3: '#6e6e6e',
  accent: '#c003a0',
  ink: '#0f0f0f',
  onInk: '#fcfcfc',
  loss: '#cd1622',
}

const ADD_INTERVAL_SHEET_DARK: AddIntervalSheetLook = {
  overlay: '#171717',
  surface: '#0a0a0a',
  raised: '#131313',
  line: '#1e1e1e',
  edge: '#636363',
  text: '#f3f3f3',
  text2: '#ababab',
  text3: '#828282',
  accent: '#f94ad3',
  ink: '#f3f3f3',
  onInk: '#0a0a0a',
  loss: '#ff5e5e',
}

/** The add sheet's colours for one look (Live light or Live dark). */
export function addIntervalSheetLook(scheme: Scheme): AddIntervalSheetLook {
  return scheme === 'dark' ? ADD_INTERVAL_SHEET_DARK : ADD_INTERVAL_SHEET_LIGHT
}

/** A plate, its edge and its word. */
export type Ink = { plate: string; edge: string; ink: string }

/**
 * Add. The board's primary button: the on-ink word on the ink. Disabled (see the departure
 * above): the raised plate inside the line, its word in text 3, each at full strength.
 */
export function addInk(look: AddIntervalSheetLook, enabled: boolean): Ink {
  return enabled
    ? { plate: look.ink, edge: 'transparent', ink: look.onInk }
    : { plate: look.raised, edge: look.line, ink: look.text3 }
}

/** The number box's edge: the accent while it has focus, else the edge. */
export function countEdge(look: AddIntervalSheetLook, focused: boolean): string {
  return focused ? look.accent : look.edge
}

/** The line under the units: a refusal in the loss red (as at 0.5.1), else text 2. */
export function previewInk(look: AddIntervalSheetLook, refused: boolean): string {
  return refused ? look.loss : look.text2
}

export function AddIntervalSheet(p: {
  /** The server serves seconds: a seconds interval can be built. */
  seconds: boolean
  onAdd(code: string): void
  onClose(): void
}): JSX.Element {
  const { scheme } = useTheme()
  const look = addIntervalSheetLook(scheme)
  const win = useWindowDimensions()
  const units = (Object.keys(UNIT_WORDS) as CustomIntervalUnit[]).filter(
    (u) => p.seconds || u !== 'seconds',
  )
  const perRow = unitsPerRow(units, win.width, win.fontScale)
  const [count, setCount] = useState('')
  const [unit, setUnit] = useState<CustomIntervalUnit>('minutes')
  const [focused, setFocused] = useState(false)
  const countRef = useRef<TextInputInstance>(null)
  const code = /^\d+$/.test(count) ? customIntervalCode(Number(count), unit) : null
  const hint = count !== '' && code === null ? COUNT_HINT : ''
  const add = addInk(look, code !== null)
  const edge = countEdge(look, focused)
  return (
    <View style={StyleSheet.absoluteFill}>
      <BottomSheet
        testID="interval-add-sheet"
        snapPoints={[0.7]}
        onClose={p.onClose}
        persistTaps
        header={
          <View style={styles.header}>
            <Text variant="heading" style={[styles.title, { color: look.text }]}>
              Add custom interval
            </Text>
          </View>
        }
      >
        <View style={styles.form}>
          <View style={styles.fields}>
            <View style={styles.field}>
              <Text
                variant="caption"
                importantForAccessibility="no"
                style={[styles.label, { color: look.text3 }]}
              >
                Number
              </Text>
              <View>
                {/* the whole box focuses the number; the input itself stays the one stop a
                    screen reader or a keyboard lands on */}
                <Pressable
                  testID="interval-add-count-field"
                  accessible={false}
                  focusable={false}
                  onPress={() => countRef.current?.focus()}
                  style={[styles.countBox, { backgroundColor: look.raised, borderColor: edge }]}
                >
                  <TextInput
                    ref={countRef}
                    testID="interval-add-count"
                    accessibilityLabel="Number"
                    value={count}
                    keyboardType="number-pad"
                    autoFocus
                    maxLength={6}
                    placeholder="7"
                    placeholderTextColor={look.text3}
                    onFocus={() => {
                      setFocused(true)
                      putCursorAtEnd(countRef.current, count)
                    }}
                    onBlur={() => setFocused(false)}
                    onChangeText={(s) => setCount(s.replace(/[^0-9]/g, ''))}
                    style={[styles.count, { color: look.text }]}
                  />
                </Pressable>
                {focused ? (
                  <View
                    testID="interval-add-count-ring"
                    pointerEvents="none"
                    style={[styles.ring, { borderColor: look.accent }]}
                  />
                ) : null}
              </View>
            </View>
            <View style={styles.field}>
              <Text
                variant="caption"
                importantForAccessibility="no"
                style={[styles.label, { color: look.text3 }]}
              >
                Unit
              </Text>
              <View
                accessibilityRole="radiogroup"
                accessibilityLabel="Unit"
                style={[styles.track, { backgroundColor: look.raised }]}
              >
                {rowsOf(units, perRow).map((row) => (
                  <View key={row.join(' ')} style={styles.unitRow}>
                    {row.map((u) => {
                      const on = unit === u
                      const ink = segmentInk(scheme, on)
                      return (
                        <Pressable
                          key={u}
                          testID={u}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: on, checked: on }}
                          onPress={() => setUnit(u)}
                          style={styles.unit}
                        >
                          <View
                            style={[
                              styles.unitPlate,
                              { backgroundColor: ink.fill, borderColor: ink.edge },
                            ]}
                          >
                            <Text
                              style={[styles.unitText, { color: ink.text, fontWeight: ink.weight }]}
                            >
                              {UNIT_WORDS[u]}
                            </Text>
                          </View>
                        </Pressable>
                      )
                    })}
                    {/* a short last row keeps its units as wide as those above: the rest of
                        the row stays empty track */}
                    {row.length < perRow ? (
                      <View
                        pointerEvents="none"
                        style={[styles.unitGap, { flex: perRow - row.length }]}
                      />
                    ) : null}
                  </View>
                ))}
              </View>
            </View>
          </View>
          <Text
            testID="interval-add-preview"
            variant="caption"
            style={[styles.preview, { color: previewInk(look, hint !== '') }]}
          >
            {hint || (code === null ? ' ' : intervalName(code))}
          </Text>
        </View>
        <View style={[styles.footer, { borderTopColor: look.line }]}>
          <Pressable
            testID="interval-add-confirm"
            accessibilityRole="button"
            accessibilityState={{ disabled: code === null, busy: false }}
            disabled={code === null}
            onPress={() => {
              if (code === null) return
              tapLight()
              p.onAdd(code)
              p.onClose()
            }}
            style={[styles.add, { backgroundColor: add.plate, borderColor: add.edge }]}
          >
            <Text style={[styles.addText, { color: add.ink }]}>
              {code === null ? 'Add' : `Add ${intervalName(code)}`}
            </Text>
          </Pressable>
        </View>
      </BottomSheet>
    </View>
  )
}

const styles = StyleSheet.create({
  // MobileSheet's header: 52 dp, 16 dp in
  header: { minHeight: 52, justifyContent: 'center', paddingHorizontal: 16 },
  title: { fontSize: 18, lineHeight: 28, fontWeight: '600' },
  // the dialog's form: 8 dp under the header, 20 dp over the footer, 20 dp between the fields and
  // the reason line
  form: { paddingHorizontal: FORM_INSET, paddingTop: 8, paddingBottom: 20, gap: 20 },
  fields: { gap: 12 },
  // Field's micro label, 4 dp over its control
  field: { gap: 4 },
  label: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: 0.72,
    textTransform: 'uppercase',
  },
  // Input at 44: radius 6, 1 dp edge, 11 dp in, a number mono at the right
  countBox: {
    minHeight: 44,
    borderRadius: 6,
    borderWidth: 1,
    paddingHorizontal: 11,
    flexDirection: 'row',
    alignItems: 'center',
  },
  count: {
    flex: 1,
    minWidth: 0,
    padding: 0,
    textAlign: 'right',
    fontFamily: MONO_FONT,
    fontSize: 14,
    lineHeight: 20,
    fontVariant: ['tabular-nums'],
  },
  // Input's focus: a 2 dp outline 2 dp outside the box
  ring: {
    position: 'absolute',
    top: -4,
    right: -4,
    bottom: -4,
    left: -4,
    borderWidth: 2,
    borderRadius: 8,
  },
  // Segmented at 44: radius 6, 2 dp in; the inset runs inside each 44 dp target; a row of units
  // each 44 dp, one row or more (unitsPerRow)
  track: {
    minHeight: 44,
    paddingHorizontal: TRACK_INSET,
    borderRadius: 6,
  },
  unitRow: { flexDirection: 'row' },
  unit: { flex: 1, minWidth: 0, minHeight: 44, paddingVertical: 2 },
  unitGap: { minWidth: 0 },
  unitPlate: {
    flex: 1,
    paddingHorizontal: PLATE_INSET,
    borderRadius: 4,
    borderWidth: PLATE_EDGE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unitText: { fontSize: UNIT_SIZE, lineHeight: 20 },
  // the dialog's reason line
  preview: { minHeight: 20, fontSize: 14, lineHeight: 20 },
  // MobileSheet's footer: 12 by 16 under a 1 dp line
  footer: { borderTopWidth: 1, paddingHorizontal: 16, paddingVertical: 12 },
  // Button (primary): the app's 48 dp, radius 6, 15 dp in inside a 1 dp edge
  add: {
    minHeight: 48,
    borderRadius: 6,
    borderWidth: 1,
    paddingHorizontal: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addText: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
})
