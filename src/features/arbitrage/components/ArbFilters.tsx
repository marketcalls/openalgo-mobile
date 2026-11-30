// Arbitrage's filters in at most two rows (ux-bar ARB-L4): the underlying search beside a button
// for the rest, then the exchange and pair-type chips in one row that scrolls sideways. The minimum spread and "two-sided quotes
// only" live in a sheet; the button counts how many of them are on. Chips are neutral (green and
// red mean BUY and SELL only). While a snapshot has a new order the list could not take under the
// reader, "Re-rank" sits in the first row, so it never covers a row's numbers (ARB-L3). Every
// control is a 44 dp target (G4).
import { Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native'
import { tapLight } from '~/core/platform/haptics'
import type { ArbFilter } from '~/market/arbitrage/spread'
import { numberOf } from '~/market/components/OrderFields'
import { BottomSheet } from '~/ui/BottomSheet'
import { Button } from '~/ui/Button'
import { Icon, type IconName } from '~/ui/Icon'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { MAX_SCALE } from './SpreadRow'

const FILTER: IconName = { ios: 'line.3.horizontal.decrease', android: 'filter_list' }
const CLEAR: IconName = { ios: 'xmark', android: 'close' }
const SHEET = [0.5] as const

/** The filters as the controls hold them: the minimum as typed. */
export type Filters = Omit<ArbFilter, 'min'> & { minText: string }

export const NO_FILTERS: Filters = {
  exchange: 'ALL',
  type: 'ALL',
  minText: '',
  search: '',
  liquid: false,
}

/** What filterRows takes: a minimum that does not read as a number is none. */
export const toFilter = ({ minText, ...f }: Filters): ArbFilter => ({
  ...f,
  min: numberOf(minText) ?? null,
})

/** The sheet's filters that are on: the badge on its button. */
export const sheetCount = (f: Filters): number =>
  (numberOf(f.minText) !== undefined ? 1 : 0) + (f.liquid ? 1 : 0)

const EXCHANGES: readonly [Filters['exchange'], string][] = [
  ['ALL', 'All'],
  ['NFO', 'NFO'],
  ['MCX', 'MCX'],
]
const TYPES: readonly [Filters['type'], string][] = [
  ['ALL', 'All pairs'],
  ['near-next', 'Near–Next'],
  ['near-third', 'Near–Third'],
]

function Chip(p: { testID: string; label: string; on: boolean; onPress: () => void }) {
  const { c } = useTheme()
  return (
    <Pressable
      testID={p.testID}
      accessibilityRole="button"
      accessibilityState={{ selected: p.on }}
      hitSlop={6}
      onPress={() => {
        tapLight()
        p.onPress()
      }}
      style={[
        styles.chip,
        { borderColor: p.on ? c.foreground : c.border },
        p.on && { backgroundColor: c.muted },
      ]}
    >
      <Text
        maxFontSizeMultiplier={MAX_SCALE}
        style={[styles.chipText, { color: p.on ? c.foreground : c.mutedForeground }]}
      >
        {p.label}
      </Text>
    </Pressable>
  )
}

export function ArbFilterBar(p: {
  value: Filters
  onChange(patch: Partial<Filters>): void
  onMore(): void
  /** Set while the list offers its new order: the Re-rank button shows (ARB-L3). */
  onRerank?: () => void
}) {
  const { c } = useTheme()
  const f = p.value
  const count = sheetCount(f)
  return (
    <View testID="arb-filter-bar" style={styles.bar}>
      <View style={styles.rowA}>
        <View style={[styles.search, { borderColor: c.border }]}>
          <TextInput
            testID="arb-search"
            accessibilityLabel="Search underlying"
            value={f.search}
            onChangeText={(search) => p.onChange({ search })}
            placeholder="Search NIFTY, GOLD…"
            placeholderTextColor={c.mutedForeground}
            autoCapitalize="characters"
            autoCorrect={false}
            returnKeyType="search"
            maxFontSizeMultiplier={MAX_SCALE}
            style={[styles.searchInput, { color: c.foreground }]}
          />
          {f.search !== '' ? (
            <Pressable
              testID="arb-search-clear"
              accessibilityRole="button"
              accessibilityLabel="Clear the search"
              onPress={() => p.onChange({ search: '' })}
              style={styles.clear}
            >
              <Icon name={CLEAR} size={16} color={c.mutedForeground} />
            </Pressable>
          ) : null}
        </View>
        {p.onRerank ? (
          <Pressable
            testID="arb-rerank"
            accessibilityRole="button"
            accessibilityLabel="Re-rank by the latest prices"
            onPress={p.onRerank}
            style={[styles.rerank, { backgroundColor: c.primary }]}
          >
            <Text
              maxFontSizeMultiplier={MAX_SCALE}
              style={[styles.rerankText, { color: c.primaryForeground }]}
            >
              Re-rank
            </Text>
          </Pressable>
        ) : null}
        <Pressable
          testID="arb-filters"
          accessibilityRole="button"
          accessibilityLabel={count > 0 ? `Filters, ${count} on` : 'Filters'}
          onPress={() => {
            tapLight()
            p.onMore()
          }}
          style={[styles.more, { borderColor: c.border }]}
        >
          <Icon name={FILTER} size={20} color={c.foreground} />
          {count > 0 ? (
            <View style={[styles.badge, { backgroundColor: c.foreground }]}>
              <Text testID="arb-filters-count" style={[styles.badgeText, { color: c.background }]}>
                {String(count)}
              </Text>
            </View>
          ) : null}
        </Pressable>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.rowB}
      >
        {EXCHANGES.map(([ex, label]) => (
          <Chip
            key={ex}
            testID={`arb-ex-${ex}`}
            label={label}
            on={f.exchange === ex}
            onPress={() => p.onChange({ exchange: ex })}
          />
        ))}
        <View style={[styles.split, { backgroundColor: c.border }]} />
        {TYPES.map(([type, label]) => (
          <Chip
            key={type}
            testID={`arb-type-${type.toUpperCase()}`}
            label={label}
            on={f.type === type}
            onPress={() => p.onChange({ type })}
          />
        ))}
      </ScrollView>
    </View>
  )
}

/** The minimum spread % and "two-sided quotes only". */
export function ArbFiltersSheet(p: {
  value: Filters
  onChange(patch: Partial<Filters>): void
  onClose(): void
}) {
  const { c } = useTheme()
  const f = p.value
  const toggle = () => {
    tapLight()
    p.onChange({ liquid: !f.liquid })
  }
  return (
    <View style={StyleSheet.absoluteFill}>
      <BottomSheet
        testID="arb-filters-sheet"
        snapPoints={SHEET}
        persistTaps
        onClose={p.onClose}
        header={
          <Text variant="heading" style={styles.sheetTitle}>
            Filters
          </Text>
        }
      >
        <View style={styles.sheetBody}>
          <View style={styles.field}>
            <Text variant="caption" tone="muted">
              Minimum spread %
            </Text>
            <TextInput
              testID="arb-min"
              accessibilityLabel="Minimum spread %"
              value={f.minText}
              onChangeText={(minText) => p.onChange({ minText })}
              placeholder="e.g. 0.5"
              placeholderTextColor={c.mutedForeground}
              keyboardType="decimal-pad"
              selectTextOnFocus
              maxFontSizeMultiplier={MAX_SCALE}
              style={[styles.input, { color: c.foreground, borderColor: c.border }]}
            />
          </View>
          <Pressable
            testID="arb-liquid"
            accessibilityRole="switch"
            accessibilityState={{ checked: f.liquid }}
            accessibilityLabel="Two-sided quotes only"
            onPress={toggle}
            style={styles.switchRow}
          >
            <Text maxFontSizeMultiplier={MAX_SCALE} style={styles.switchText}>
              Two-sided quotes only
            </Text>
            <Switch value={f.liquid} onValueChange={toggle} importantForAccessibility="no" />
          </Pressable>
          <Button
            testID="arb-filters-clear"
            title="Clear filters"
            variant="secondary"
            onPress={() => p.onChange({ minText: '', liquid: false })}
          />
        </View>
      </BottomSheet>
    </View>
  )
}

const styles = StyleSheet.create({
  // the chip row's 6 dp padding stands in for the gap and padding it had: the bar keeps its height
  bar: { paddingHorizontal: 16, paddingBottom: 2, gap: 2 },
  rowA: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  // 44 dp, as the button beside it, so the clear's 44 dp target fits inside it
  search: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    paddingHorizontal: 12,
  },
  // minWidth 0: the field gives way to the clear and Re-rank (an <input> under react-native-web
  // keeps its own width otherwise, and the clear would run under Re-rank)
  searchInput: { flex: 1, minWidth: 0, fontSize: 15, paddingVertical: 8 },
  // the box's whole height (over its hairline border) and out to its right edge
  clear: {
    width: 44,
    height: 44,
    marginVertical: -1,
    marginRight: -12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rerank: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rerankText: { fontWeight: '700', fontSize: 13 },
  more: {
    width: 44,
    height: 44,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: 4,
    right: 4,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  badgeText: { fontSize: 12, fontWeight: '700', lineHeight: 16 },
  // a horizontal scroller clips what lies outside it: the padding holds the chips' 6 dp slop
  rowB: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6 },
  chip: {
    minHeight: 32,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    justifyContent: 'center',
  },
  chipText: { fontSize: 13, fontWeight: '600' },
  split: { width: StyleSheet.hairlineWidth, height: 20, marginHorizontal: 2 },
  sheetTitle: { paddingHorizontal: 16, paddingBottom: 8 },
  sheetBody: { paddingHorizontal: 16, paddingBottom: 16, gap: 12 },
  field: { gap: 4 },
  input: {
    minHeight: 44,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    paddingHorizontal: 12,
    fontSize: 15,
  },
  switchRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  switchText: { flex: 1, fontSize: 15 },
})
