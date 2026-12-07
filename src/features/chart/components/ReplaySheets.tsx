// Bar replay's two sheets (0.5.0): the speed, and a jump to a date and time. Replay covers the
// candles the chart has loaded, so the calendar offers those days only, and says how to reach older
// ones. Dates and times are India's (the chart's UTC+5:30 axis).
import { type JSX, useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { REPLAY_SPEEDS } from '~/dom/bridge/protocol'
import { Field, Input } from '~/market/components/OrderFields'
import { BottomSheet } from '~/ui/BottomSheet'
import { Button } from '~/ui/Button'
import { Icon, type IconName } from '~/ui/Icon'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { speedLabel } from './ReplayBar'

const MAX_SCALE = 1.3
const IST = 19_800
const DAY = 86_400
const CHECK: IconName = { ios: 'checkmark', android: 'check' }
const PREV: IconName = { ios: 'chevron.left', android: 'chevron_left' }
const NEXT: IconName = { ios: 'chevron.right', android: 'chevron_right' }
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

export function ReplaySpeedSheet(p: {
  speed: number
  onSpeed(speed: number): void
  onClose(): void
}): JSX.Element {
  const { c } = useTheme()
  return (
    <View style={StyleSheet.absoluteFill}>
      <BottomSheet
        testID="replay-speed-sheet"
        snapPoints={[0.7]}
        onClose={p.onClose}
        header={
          <Text variant="title" style={styles.title}>
            Replay speed
          </Text>
        }
      >
        <View style={styles.body}>
          {REPLAY_SPEEDS.map((speed) => {
            const on = speed === p.speed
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
                style={[styles.row, on ? { backgroundColor: c.accent } : null]}
              >
                <Text
                  maxFontSizeMultiplier={MAX_SCALE}
                  style={[styles.rowText, on ? styles.on : null]}
                >
                  {speedLabel(speed)}
                </Text>
                {on ? <Icon name={CHECK} size={18} /> : null}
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
  const { c } = useTheme()
  const first = dayOf(p.from)
  const last = dayOf(p.to)
  const start = dayOf(p.current ?? p.to)
  const [month, setMonth] = useState({ y: start.y, m: start.m })
  const [day, setDay] = useState<Day | null>(p.current === null ? null : start)
  const [hhmm, setHhmm] = useState('15:30')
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
  return (
    <View style={StyleSheet.absoluteFill}>
      <BottomSheet
        testID="replay-jump-sheet"
        snapPoints={[0.85]}
        onClose={p.onClose}
        persistTaps
        header={
          <Text variant="title" style={styles.title}>
            Jump to a date and time
          </Text>
        }
      >
        <View style={styles.body}>
          <View style={styles.monthRow}>
            <Text maxFontSizeMultiplier={MAX_SCALE} style={styles.month}>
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
              <Icon name={PREV} size={20} color={canPrev ? c.foreground : c.mutedForeground} />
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
              <Icon name={NEXT} size={20} color={canNext ? c.foreground : c.mutedForeground} />
            </Pressable>
          </View>
          <View style={styles.grid}>
            {WEEKDAYS.map((w) => (
              <Text key={w} variant="caption" tone="muted" style={styles.weekday}>
                {w}
              </Text>
            ))}
            {blanks.map((b) => (
              <View key={b} style={styles.cell} />
            ))}
            {cells.map((cell) => {
              const ok = inRange(cell)
              const on = day !== null && dayKey(day) === dayKey(cell)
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
                  <View style={[styles.dayDot, on ? { backgroundColor: c.primary } : null]}>
                    <Text
                      maxFontSizeMultiplier={MAX_SCALE}
                      tone={ok ? 'default' : 'muted'}
                      style={[
                        styles.dayText,
                        on ? { color: c.primaryForeground } : null,
                        ok ? null : styles.off,
                      ]}
                    >
                      {cell.d}
                    </Text>
                  </View>
                </Pressable>
              )
            })}
          </View>
          <Field label="Time (IST)">
            <Input
              testID="replay-jump-time"
              value={hhmm}
              keyboardType="numbers-and-punctuation"
              maxLength={5}
              onChangeText={setHhmm}
            />
          </Field>
          <Text variant="caption" tone="muted">
            {`Replay covers the candles on this chart, ${dateText(p.from)} to ${dateText(p.to)}. Scroll the chart back to load older ones.`}
          </Text>
          <Button
            testID="replay-jump-confirm"
            title={
              day === null || time === null ? 'Choose a day' : `Jump to ${dateText(time)}, ${hhmm}`
            }
            disabled={day === null || time === null}
            onPress={() => {
              if (time === null) return
              p.onJump(time)
              p.onClose()
            }}
          />
        </View>
      </BottomSheet>
    </View>
  )
}

const styles = StyleSheet.create({
  title: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 8 },
  body: { paddingHorizontal: 16, paddingBottom: 24, gap: 10 },
  row: {
    minHeight: 44,
    borderRadius: 10,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rowText: { fontSize: 16, fontVariant: ['tabular-nums'] },
  on: { fontWeight: '700' },
  monthRow: { flexDirection: 'row', alignItems: 'center' },
  month: { flex: 1, fontSize: 16, fontWeight: '600' },
  arrow: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  weekday: { width: `${100 / 7}%`, textAlign: 'center', paddingVertical: 4 },
  cell: { width: `${100 / 7}%`, height: 44, alignItems: 'center', justifyContent: 'center' },
  dayDot: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayText: { fontSize: 15, fontVariant: ['tabular-nums'] },
  off: { opacity: 0.4 },
})
