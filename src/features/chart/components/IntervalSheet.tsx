// The interval sheet (0.3.0 design 8.6): a bottom sheet from the bar's interval button. The date
// ranges sit in its header, the body holds Favourites and then the server's intervals, Seconds to
// Months, each row with a star. A pick posts its command through the owner and closes the sheet.
// From 0.5.0 the custom intervals sit in their unit's group with a remove button (never on the one
// on screen), and the last row adds one, as OpenAlgo web's interval menu does.
import { type JSX, useEffect, useRef } from 'react'
import { BackHandler, Pressable, StyleSheet, View } from 'react-native'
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
import { useTheme } from '~/ui/theme'

const MAX_SCALE = 1.3
const SNAPS = [0.6, 1] as const
const STAR_ON: IconName = { ios: 'star.fill', android: 'star' }
const STAR_OFF: IconName = { ios: 'star', android: 'star' }
const CURRENT: IconName = { ios: 'checkmark', android: 'check' }
const REMOVE: IconName = { ios: 'xmark', android: 'close' }
const ADD: IconName = { ios: 'plus.circle', android: 'add_circle' }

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
  const { c } = useTheme()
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
    return (
      // the chart's interval is marked (0.5.0): a tinted row, its name in bold, and a tick
      <View
        key={`${prefix}-${code}`}
        style={[styles.row, selected ? { backgroundColor: c.accent } : null]}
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
          style={styles.pick}
        >
          <Text
            maxFontSizeMultiplier={MAX_SCALE}
            numberOfLines={1}
            style={[styles.name, selected ? styles.current : null]}
          >
            {name}
          </Text>
          {selected ? (
            <Icon name={CURRENT} size={18} color={c.foreground} testID={`${prefix}-current`} />
          ) : null}
          <Text
            maxFontSizeMultiplier={MAX_SCALE}
            variant="caption"
            tone="muted"
            style={styles.label}
          >
            {intervalLabel(code)}
          </Text>
        </Pressable>
        {prefix === 'interval-row' && isCustom(code) && !selected && p.onRemoveCustom ? (
          <Pressable
            testID={`interval-remove-${key}`}
            accessibilityRole="button"
            accessibilityLabel={`Remove ${name}`}
            onPress={() => p.onRemoveCustom?.(code)}
            style={styles.star}
          >
            <Icon name={REMOVE} size={20} color={c.mutedForeground} />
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
            <Icon
              name={on ? STAR_ON : STAR_OFF}
              size={20}
              color={on ? c.primary : c.mutedForeground}
            />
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
                style={[styles.range, { backgroundColor: c.muted }]}
              >
                <Text maxFontSizeMultiplier={MAX_SCALE} numberOfLines={1} style={styles.rangeText}>
                  {r.label}
                </Text>
              </Pressable>
            ))}
          </View>
        }
      >
        <View style={styles.body}>
          {favs.length > 0 ? (
            <>
              <Text variant="caption" tone="muted" style={styles.title}>
                Favourites
              </Text>
              {favs.map((code) => row('interval-fav', code))}
            </>
          ) : null}
          {groupIntervals(all).map((g) => (
            <View key={g.title}>
              <Text variant="caption" tone="muted" style={styles.title}>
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
              style={styles.pick}
            >
              <Icon name={ADD} size={20} color={c.foreground} />
              <Text maxFontSizeMultiplier={MAX_SCALE} style={styles.name}>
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
  range: {
    minWidth: 40,
    minHeight: 44,
    paddingHorizontal: 10,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rangeText: { fontSize: 13, fontWeight: '600' },
  body: { paddingBottom: 16 },
  title: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  pick: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  name: { flex: 1, minWidth: 0 },
  current: { fontWeight: '700' },
  label: { fontVariant: ['tabular-nums'] },
  star: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
})
