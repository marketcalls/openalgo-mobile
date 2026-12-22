// Bar replay's two sheets (0.5.0): the speed, and a jump to a date and time. Replay covers the
// candles the chart has loaded, so the calendar offers those days only, and says how to reach older
// ones. Dates and times are India's (the chart's UTC+5:30 axis).
// The v3 look: no board draws either sheet (the boards of the Paper file "OpenAlgo Mobile v3", page
// "PaL Chart", draw the chart, its interval sheet and its More sheet, whose "Bar replay" row starts
// replay), so each follows the closest spec; no board draws them in either look, so Live light and
// Live dark are the specs' own light and dark tones.
// - The speed sheet is the component "ChartSheet" (CaF3) as it draws the More sheet: the title 18
//   (600) on a 28 dp line in the text colour, 16 dp in and 4 dp above the rows; a row 44 dp, 16 dp
//   in at each side, its speed 16 on a 24 dp line in the text colour; the replay's speed the accent
//   soft row, its speed 600 in the accent with a 16 dp tick in the accent 8 dp after it.
// - The jump sheet is the web's "Go to" dialog, the component "GoToDialog" (Ca5O), in the phone's
//   sheet frame "MobileSheet" (CaE6), with the kit's Field (Ca1O), Input (Ca1E), IconButton (Ca1D)
//   and Button (CaS): the title 18 (600) on a 28 dp line in the text colour in a 52 dp header,
//   16 dp in; the body 4 dp under it, 16 dp in, its parts 12 dp apart; the time a Field, its micro
//   label (12, 500, capitals, tracked 0.06 em, in text 3) 4 dp over a 44 dp Input on the raised
//   ground inside a 1 dp edge, radius 6, 11 dp in, the time mono 14 in the text colour with the
//   dialog's 16 dp clock in text 3 at its end, the edge and a 2 dp ring 2 dp out in the accent while
//   it has focus; the line under it the dialog's hint, 12 on a 16 dp line in text 3; the foot 12 dp
//   by 16 under a 1 dp line, and the jump the primary Button, the on-ink word 14 (500) on the ink,
//   radius 6.
// - No component draws a calendar, so it is made of the kit's parts: the month 16 (600) on a 24 dp
//   line in the text colour, its arrows 20 dp glyphs in 44 dp IconButtons; the weekdays 12 on a
//   16 dp line in text 3; a day 16 on a 24 dp line in the text colour inside a 36 dp round plate;
//   the chosen day the kit's chosen chip (the file's flagged skin decision: the accent soft plate
//   inside a 1 dp accent edge, its number 600 in the accent).
// Departures, each to keep what the sheets already promised:
// - The sheets' own frame (ground, corners, grabber and scrim) stays the shared BottomSheet's
//   (src/ui/BottomSheet), as the chart's other sheets' does, so it draws on the surface rather than
//   the specs' overlay ground; every word here keeps 4.5:1 on either.
// - A disabled jump ("Choose a day") is the raised plate inside a 1 dp line with its word in text 3
//   at full strength, where the Button fades to half: the half-strength on-ink word on the
//   half-strength ink is 3.56:1 in Live light, and the app's Button (src/ui/Button) dims it to the
//   muted colour on a quarter of the ink in Live dark, 2.53:1. So the jump is drawn here with the
//   Button's metrics (48 dp, radius 6, 15 dp in, 14 (500)) and its light tap, not with
//   src/ui/Button, as the add interval sheet's Add is. It keeps the full width, as before, where the
//   dialog's Go is a 32 dp button at the foot's end.
// - A day outside the loaded candles is in text 3 at full strength, where it was the muted colour
//   faded to 40% (1.73:1).
// - The month arrows are in the text colour while they move and text 3 when they cannot, where the
//   IconButton draws text 2 and fades it to half when disabled (2.38:1 in Live light): text 2 and
//   text 3 at full strength sit too close to tell a dead arrow from a live one.
// - The dialog sets its time beside a date box; the sheet keeps its calendar for the date, and the
//   time keeps its own field under it with its words ("Time (IST)") and its 44 dp box.
// - The dialog's and the sheet frame's close crosses are not drawn: the sheets close from their
//   backdrop, a drag or the back gesture, as every bottom sheet in the app does.
// - Paper sets Mona Sans (at 90% width for the micro label) and Geist Mono, which the app does not
//   bundle: the system face and the platform mono stand in.
import { type JSX, useState } from 'react'
import { Platform, Pressable, StyleSheet, TextInput, View } from 'react-native'
import { tapLight } from '~/core/platform/haptics'
import { REPLAY_SPEEDS } from '~/dom/bridge/protocol'
import { BottomSheet } from '~/ui/BottomSheet'
import { useCursorAtEnd } from '~/ui/cursorAtEnd'
import { Icon, type IconName } from '~/ui/Icon'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import { speedLabel } from './ReplayBar'

const MAX_SCALE = 1.3
const IST = 19_800
const DAY = 86_400
const CHECK: IconName = { ios: 'checkmark', android: 'check' }
const PREV: IconName = { ios: 'chevron.left', android: 'chevron_left' }
const NEXT: IconName = { ios: 'chevron.right', android: 'chevron_right' }
const CLOCK: IconName = { ios: 'clock', android: 'schedule' }
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** The replay sheets' colours for one look: literal copies of the specs' values. */
export type ReplaySheetsLook = {
  /**
   * The specs' sheet ground, kept for reference: the shared BottomSheet draws its own (the
   * surface), and every word here is checked against both.
   */
  overlay: string
  /** The time's box; a disabled jump's plate. */
  raised: string
  /** The rule over the jump; a disabled jump's edge. */
  line: string
  /** The time box's edge. */
  edge: string
  /** The titles; a speed; the month; a day; the time; a month arrow that moves. */
  text: string
  /** Not drawn here: the IconButton's glyph colour, kept to show why the arrows depart from it. */
  text2: string
  /**
   * The time's label; the weekdays; the hint; the clock; a day outside the candles; a dead arrow;
   * a disabled jump's word.
   */
  text3: string
  /**
   * The replay's speed and its tick; the chosen day's number and edge; the time box's edge and
   * ring while it has focus.
   */
  accent: string
  /** The replay's speed's row; the chosen day's plate. */
  accentSoft: string
  /** The jump's plate. */
  ink: string
  /** The jump's word. */
  onInk: string
}

// Read from the Paper file "OpenAlgo Mobile v3": the components ChartSheet (CaF3), GoToDialog
// (Ca5O), MobileSheet (CaE6), Field (Ca1O), Input (Ca1E), IconButton (Ca1D) and Button (CaS), each
// look's roles of these names.
const REPLAY_SHEETS_LIGHT: ReplaySheetsLook = {
  overlay: '#ffffff',
  raised: '#f6f6f6',
  line: '#e3e3e3',
  edge: '#808080',
  text: '#0f0f0f',
  text2: '#525252',
  text3: '#6e6e6e',
  accent: '#c003a0',
  accentSoft: '#ffe6f7',
  ink: '#0f0f0f',
  onInk: '#fcfcfc',
}

const REPLAY_SHEETS_DARK: ReplaySheetsLook = {
  overlay: '#171717',
  raised: '#131313',
  line: '#1e1e1e',
  edge: '#636363',
  text: '#f3f3f3',
  text2: '#ababab',
  text3: '#828282',
  accent: '#f94ad3',
  accentSoft: '#401035',
  ink: '#f3f3f3',
  onInk: '#0a0a0a',
}

/** The replay sheets' colours for one look (Live light or Live dark). */
export function replaySheetsLook(scheme: Scheme): ReplaySheetsLook {
  return scheme === 'dark' ? REPLAY_SHEETS_DARK : REPLAY_SHEETS_LIGHT
}

/** A plate, its edge and its word. */
export type Ink = { plate: string; edge: string; ink: string }

/**
 * A speed's row, ChartSheet's: no tint and the speed in the text colour; the replay's speed on the
 * accent soft tint, its speed and tick in the accent.
 */
export function speedRowInk(
  look: ReplaySheetsLook,
  on: boolean,
): { tint: string; name: string; tick: string } {
  return on
    ? { tint: look.accentSoft, name: look.accent, tick: look.accent }
    : { tint: 'transparent', name: look.text, tick: look.accent }
}

/**
 * A day. The chosen one is the kit's chosen chip: the accent soft plate inside the accent edge, its
 * number in the accent. Another loaded day is bare in the text colour; one outside the candles bare
 * in text 3 at full strength (see the departure above).
 */
export function dayInk(look: ReplaySheetsLook, loaded: boolean, chosen: boolean): Ink {
  if (chosen) return { plate: look.accentSoft, edge: look.accent, ink: look.accent }
  return { plate: 'transparent', edge: 'transparent', ink: loaded ? look.text : look.text3 }
}

/** A month arrow's glyph: the text colour while it moves, text 3 when it cannot (see above). */
export function arrowInk(look: ReplaySheetsLook, moves: boolean): string {
  return moves ? look.text : look.text3
}

/**
 * The jump. The primary Button: the on-ink word on the ink. Disabled (see the departure above): the
 * raised plate inside the line, its word in text 3, each at full strength.
 */
export function jumpInk(look: ReplaySheetsLook, enabled: boolean): Ink {
  return enabled
    ? { plate: look.ink, edge: 'transparent', ink: look.onInk }
    : { plate: look.raised, edge: look.line, ink: look.text3 }
}

/** The time box's edge: the accent while it has focus, else the edge. */
export function timeEdge(look: ReplaySheetsLook, focused: boolean): string {
  return focused ? look.accent : look.edge
}

export function ReplaySpeedSheet(p: {
  speed: number
  onSpeed(speed: number): void
  onClose(): void
}): JSX.Element {
  const { scheme } = useTheme()
  const look = replaySheetsLook(scheme)
  return (
    <View style={StyleSheet.absoluteFill}>
      <BottomSheet
        testID="replay-speed-sheet"
        snapPoints={[0.7]}
        onClose={p.onClose}
        header={
          <Text variant="heading" style={[styles.speedTitle, { color: look.text }]}>
            Replay speed
          </Text>
        }
      >
        <View style={styles.speedBody}>
          {REPLAY_SPEEDS.map((speed) => {
            const on = speed === p.speed
            const ink = speedRowInk(look, on)
            return (
              <Pressable
                key={speed}
                testID={`replay-speed-${speed}`}
                accessibilityRole="button"
                accessibilityLabel={`${speedLabel(speed)} speed`}
                accessibilityState={{ selected: on }}
                onPress={() => {
                  p.onSpeed(speed)
                  p.onClose()
                }}
                style={[styles.row, { backgroundColor: ink.tint }]}
              >
                <Text
                  maxFontSizeMultiplier={MAX_SCALE}
                  style={[styles.rowText, { color: ink.name }, on ? styles.on : null]}
                >
                  {speedLabel(speed)}
                </Text>
                {on ? (
                  <Icon name={CHECK} size={16} color={ink.tick} testID="replay-speed-current" />
                ) : null}
              </Pressable>
            )
          })}
        </View>
      </BottomSheet>
    </View>
  )
}

type Day = { y: number; m: number; d: number }
/** A UTC second's day in India. */
const dayOf = (time: number): Day => {
  const t = new Date((time + IST) * 1000)
  return { y: t.getUTCFullYear(), m: t.getUTCMonth(), d: t.getUTCDate() }
}
const dayKey = (x: Day) => x.y * 10_000 + x.m * 100 + x.d
const DATE = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit',
  month: 'short',
  year: '2-digit',
  timeZone: 'UTC',
})
/** "05 Dec 26", from a UTC second, in India's day. */
const dateText = (time: number) => DATE.format((time + IST) * 1000)

/** India's wall clock on `day` at `hhmm` ("10:30"), as a UTC second; null for a time it is not. */
export function istTime(day: Day, hhmm: string): number | null {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim())
  if (m === null) return null
  return Date.UTC(day.y, day.m, day.d, Number(m[1]), Number(m[2])) / 1000 - IST
}

export function ReplayJumpSheet(p: {
  /** The first and last loaded candles (UTC seconds). */
  from: number
  to: number
  /** Where the replay is, if it runs. */
  current: number | null
  onJump(time: number): void
  onClose(): void
}): JSX.Element {
  const { scheme } = useTheme()
  const look = replaySheetsLook(scheme)
  const first = dayOf(p.from)
  const last = dayOf(p.to)
  const start = dayOf(p.current ?? p.to)
  const [month, setMonth] = useState({ y: start.y, m: start.m })
  const [day, setDay] = useState<Day | null>(p.current === null ? null : start)
  const [hhmm, setHhmm] = useState('15:30')
  const [focused, setFocused] = useState(false)
  const cursor = useCursorAtEnd(hhmm, () => setFocused(true))
  const inRange = (x: Day) => dayKey(x) >= dayKey(first) && dayKey(x) <= dayKey(last)
  const lead = (new Date(Date.UTC(month.y, month.m, 1)).getUTCDay() + 6) % 7
  const days = new Date(Date.UTC(month.y, month.m + 1, 0)).getUTCDate()
  // the weekdays before the 1st: at most six, each with a key of its own
  const blanks = ['b1', 'b2', 'b3', 'b4', 'b5', 'b6'].slice(0, lead)
  const cells: Day[] = Array.from({ length: days }, (_, i) => ({
    y: month.y,
    m: month.m,
    d: i + 1,
  }))
  const monthKey = (x: { y: number; m: number }) => x.y * 12 + x.m
  const canPrev = monthKey(month) > monthKey(first)
  const canNext = monthKey(month) < monthKey(last)
  const shift = (n: number) =>
    setMonth((x) => ({ y: x.y + Math.floor((x.m + n) / 12), m: (((x.m + n) % 12) + 12) % 12 }))
  const raw = day === null ? null : istTime(day, hhmm)
  // a time past the last candle shows them all; one before the first, the first
  const time = raw === null ? null : Math.min(p.to + DAY, Math.max(p.from, raw))
  const ready = day !== null && time !== null
  const jump = jumpInk(look, ready)
  const edge = timeEdge(look, focused)
  return (
    <View style={StyleSheet.absoluteFill}>
      <BottomSheet
        testID="replay-jump-sheet"
        snapPoints={[0.85]}
        onClose={p.onClose}
        persistTaps
        header={
          <View style={styles.jumpHeader}>
            <Text variant="heading" style={[styles.jumpTitle, { color: look.text }]}>
              Jump to a date and time
            </Text>
          </View>
        }
      >
        <View style={styles.jumpBody}>
          <View>
            <View style={styles.monthRow}>
              <Text maxFontSizeMultiplier={MAX_SCALE} style={[styles.month, { color: look.text }]}>
                {`${MONTHS[month.m]} ${month.y}`}
              </Text>
              <Pressable
                testID="replay-month-prev"
                accessibilityRole="button"
                accessibilityLabel="Previous month"
                accessibilityState={{ disabled: !canPrev }}
                disabled={!canPrev}
                onPress={() => shift(-1)}
                style={styles.arrow}
              >
                <Icon name={PREV} size={20} color={arrowInk(look, canPrev)} />
              </Pressable>
              <Pressable
                testID="replay-month-next"
                accessibilityRole="button"
                accessibilityLabel="Next month"
                accessibilityState={{ disabled: !canNext }}
                disabled={!canNext}
                onPress={() => shift(1)}
                style={styles.arrow}
              >
                <Icon name={NEXT} size={20} color={arrowInk(look, canNext)} />
              </Pressable>
            </View>
            <View style={styles.grid}>
              {WEEKDAYS.map((w) => (
                <Text key={w} variant="caption" style={[styles.weekday, { color: look.text3 }]}>
                  {w}
                </Text>
              ))}
              {blanks.map((b) => (
                <View key={b} style={styles.cell} />
              ))}
              {cells.map((cell) => {
                const ok = inRange(cell)
                const on = day !== null && dayKey(day) === dayKey(cell)
                const ink = dayInk(look, ok, on)
                return (
                  <Pressable
                    key={dayKey(cell)}
                    testID={`replay-day-${cell.d}`}
                    accessibilityRole="button"
                    accessibilityLabel={`${cell.d} ${MONTHS[cell.m]} ${cell.y}`}
                    accessibilityState={{ disabled: !ok, selected: on }}
                    disabled={!ok}
                    onPress={() => setDay(cell)}
                    style={styles.cell}
                  >
                    <View
                      style={[styles.dayDot, { backgroundColor: ink.plate, borderColor: ink.edge }]}
                    >
                      <Text
                        maxFontSizeMultiplier={MAX_SCALE}
                        style={[styles.dayText, { color: ink.ink }, on ? styles.on : null]}
                      >
                        {cell.d}
                      </Text>
                    </View>
                  </Pressable>
                )
              })}
            </View>
          </View>
          <View style={styles.field}>
            <Text
              variant="caption"
              importantForAccessibility="no"
              style={[styles.label, { color: look.text3 }]}
            >
              Time (IST)
            </Text>
            <View>
              {/* the input is the box itself, so all of its 44 dp is the target, as before */}
              <TextInput
                testID="replay-jump-time"
                accessibilityLabel="Time (IST)"
                value={hhmm}
                keyboardType="numbers-and-punctuation"
                maxLength={5}
                placeholderTextColor={look.text3}
                ref={cursor.ref}
                onFocus={cursor.onFocus}
                onBlur={() => setFocused(false)}
                onChangeText={setHhmm}
                style={[
                  styles.time,
                  { backgroundColor: look.raised, borderColor: edge, color: look.text },
                ]}
              />
              <View pointerEvents="none" style={styles.clock}>
                <Icon name={CLOCK} size={16} color={look.text3} />
              </View>
              {focused ? (
                <View
                  testID="replay-jump-time-ring"
                  pointerEvents="none"
                  style={[styles.ring, { borderColor: look.accent }]}
                />
              ) : null}
            </View>
          </View>
          <Text variant="caption" style={[styles.hint, { color: look.text3 }]}>
            {`Replay covers the candles on this chart, ${dateText(p.from)} to ${dateText(p.to)}. Scroll the chart back to load older ones.`}
          </Text>
        </View>
        <View style={[styles.foot, { borderTopColor: look.line }]}>
          <Pressable
            testID="replay-jump-confirm"
            accessibilityRole="button"
            accessibilityState={{ disabled: !ready, busy: false }}
            disabled={!ready}
            onPress={() => {
              if (time === null) return
              tapLight()
              p.onJump(time)
              p.onClose()
            }}
            style={[styles.jump, { backgroundColor: jump.plate, borderColor: jump.edge }]}
          >
            <Text style={[styles.jumpText, { color: jump.ink }]}>
              {day === null || time === null
                ? 'Choose a day'
                : `Jump to ${dateText(time)}, ${hhmm}`}
            </Text>
          </Pressable>
        </View>
      </BottomSheet>
    </View>
  )
}

const styles = StyleSheet.create({
  // ChartSheet's title: 16 dp in, 4 dp above the rows
  speedTitle: {
    paddingHorizontal: 16,
    paddingBottom: 4,
    fontSize: 18,
    lineHeight: 28,
    fontWeight: '600',
  },
  speedBody: { paddingBottom: 16 },
  // ChartSheet's row: 44 dp, 16 dp in at each side, the tick 8 dp after the speed
  row: {
    minHeight: 44,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rowText: { fontSize: 16, lineHeight: 24, fontVariant: ['tabular-nums'] },
  on: { fontWeight: '600' },
  // MobileSheet's header: 52 dp, 16 dp in
  jumpHeader: { minHeight: 52, justifyContent: 'center', paddingHorizontal: 16 },
  jumpTitle: { fontSize: 18, lineHeight: 28, fontWeight: '600' },
  // GoToDialog's body: 4 dp under the header, 16 dp in, 12 dp between its parts and over the foot
  jumpBody: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 12, gap: 12 },
  monthRow: { flexDirection: 'row', alignItems: 'center' },
  month: { flex: 1, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  // IconButton at 44
  arrow: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  weekday: {
    width: `${100 / 7}%`,
    textAlign: 'center',
    paddingVertical: 4,
    fontSize: 12,
    lineHeight: 16,
  },
  cell: { width: `${100 / 7}%`, height: 44, alignItems: 'center', justifyContent: 'center' },
  dayDot: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayText: { fontSize: 16, lineHeight: 24, fontVariant: ['tabular-nums'] },
  // Field's micro label, 4 dp over its control
  field: { gap: 4 },
  label: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: 0.72,
    textTransform: 'uppercase',
  },
  // Input at 44: radius 6, 1 dp edge, 11 dp in; the time stops 8 dp short of the 16 dp clock
  time: {
    minHeight: 44,
    borderRadius: 6,
    borderWidth: 1,
    paddingVertical: 0,
    paddingLeft: 11,
    paddingRight: 11 + 16 + 8,
    fontFamily: MONO_FONT,
    fontSize: 14,
    lineHeight: 20,
    fontVariant: ['tabular-nums'],
  },
  // the dialog's clock at the box's end, 11 dp in
  clock: {
    position: 'absolute',
    top: 0,
    right: 11,
    bottom: 0,
    justifyContent: 'center',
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
  // GoToDialog's hint
  hint: { fontSize: 12, lineHeight: 16 },
  // the dialog's foot and MobileSheet's footer: 12 by 16 under a 1 dp line
  foot: { borderTopWidth: 1, paddingHorizontal: 16, paddingVertical: 12 },
  // Button (primary): the app's 48 dp, radius 6, 15 dp in inside a 1 dp edge
  jump: {
    minHeight: 48,
    borderRadius: 6,
    borderWidth: 1,
    paddingHorizontal: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  jumpText: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
})
