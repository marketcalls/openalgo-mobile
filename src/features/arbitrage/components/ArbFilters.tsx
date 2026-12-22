// Arbitrage's filters in at most two rows (ux-bar ARB-L4): the underlying search beside a button
// for the rest, then the exchange and pair-type chips in one row that scrolls sideways. The minimum spread and "two-sided quotes
// only" live in a sheet; the button counts how many of them are on. Chips never take the trade
// colours (blue and orange mean BUY and SELL, green and red profit and loss): a picked chip takes
// the accent. While a snapshot has a new order the list could not take under the
// reader, "Re-rank" sits in the first row, so it never covers a row's numbers (ARB-L3). Every
// control is a 44 dp target (G4).
// The v3 look of the bar is the "Filter bar" of the component "ArbitrageBody" (CaEV) on the boards
// "Arbitrage / Live dark" (a6YN) and "Arbitrage / Live light" (a6YS), page "PaA Tools" of the
// Paper file "OpenAlgo Mobile v3": the header's last band, on the canvas ground over the header's
// 1 dp rule in the line colour, 16 dp in at the left and 8 at the right, 8 dp from the top and 10
// from the bottom, its two rows 8 dp apart. The first row, 4 dp apart: the search, the component
// "Input" (Ca1E) at size 44 with the search kind (a box 44 high on the raised fill inside a 1 dp
// edge, radius 6, 11 dp in, the search glyph 16 in text 3, then 8 dp on, the words 14 on a 20 dp
// line in the text colour, the placeholder in text 3), then the filters button, a bare 44 dp
// square with its 20 dp glyph in text 2. The second row, 6 dp apart: the chips, 32 high, 12 dp at
// the sides, fully round inside a 1 dp edge, their word 12 (500) on a 16 dp line; at rest text 2
// inside the line on no plate, picked the accent on the accent soft plate inside an accent edge;
// a 1 by 20 dp rule in the line colour, 2 dp each side of it, between the exchanges and the pair
// types.
// No board draws the filters sheet, the Re-rank button, the count on the filters button or the
// search's clear: they follow the closest component specs.
// - The sheet is the component "MobileSheet" (CaE6): its header 52 dp, the title 18 (600) on a
//   28 dp line in the text colour, 16 dp in. The minimum is a "Field" (Ca1O) with its calm label
//   (14, 500, on a 20 dp line in the text colour, 8 dp over the box) over an "Input" (Ca1E) at
//   size 44 with the number kind: the same box as the search's, its value mono 14 at the right.
//   While a field has focus its edge and a 2 dp ring 2 dp outside it take the accent (Input's
//   focus state). "Two-sided quotes only" is a "MobileListRow" (CaE7) with a trailing switch:
//   52 dp, 16 dp in at the left and 12 at the right, the title 16 (500) on a 24 dp line in the
//   text colour, the switch in a 44 dp lane; as the sheet's only row it carries no rule. Clear
//   filters is the app's secondary Button (src/ui/Button, the kit's "Button" CaS).
// - Re-rank is the kit's primary "Button" (CaS) at size 44: the on-ink word 14 (500) on a 20 dp
//   line on the ink, radius 6, 15 dp in.
// - The count on the filters button is the on-ink digit on an ink disc, as the primary button.
// - The search's clear is a 44 dp square with its 16 dp cross in text 3, the search glyph's colour.
// Departures, each to keep what the filters already promised:
// - The chips scroll sideways (ARB-L4), where the board clips its row; the scroller's 6 dp padding
//   holds a chip's 6 dp slop, so the board's 8 dp between the rows and 10 dp at the bottom are
//   2 + 6 and 4 + 6 here.
// - The search, the minimum and the chips are at least 44, 44 and 32 dp high rather than exactly,
//   so a large font scale is not clipped.
// - The sheet's own frame (its ground, corners, grabber and scrim) stays the shared BottomSheet's
//   (src/ui/BottomSheet), which every bottom sheet in the app uses, so it draws on the surface
//   rather than MobileSheet's overlay ground; every word in the sheet keeps 4.5:1 on either. Its
//   close cross is not drawn: the sheet closes from its backdrop, a drag or the back gesture, as
//   every bottom sheet in the app does.
// - The minimum's label is Field's calm label rather than its micro label, which sets the words in
//   capitals: the label keeps the words as written.
// - The switch is the app's v3 Switch (src/ui/Switch: the platform's switch, its track in the
//   accent when on), not Paper's drawn 28 by 16 track.
// - The glyphs are the platform's (SF Symbols, Material Symbols) standing in for the kit's Lucide
//   "list-filter", "search" and "x"; Paper sets Mona Sans and Geist Mono, which the app does not
//   bundle: the system face and the platform mono stand in.
import { useState } from 'react'
import { Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { tapLight } from '~/core/platform/haptics'
import type { ArbFilter } from '~/market/arbitrage/spread'
import { numberOf } from '~/market/components/OrderFields'
import { BottomSheet } from '~/ui/BottomSheet'
import { Button } from '~/ui/Button'
import { useCursorAtEnd } from '~/ui/cursorAtEnd'
import { Icon, type IconName } from '~/ui/Icon'
import { Switch } from '~/ui/Switch'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import { MAX_SCALE } from './SpreadRow'

const FILTER: IconName = { ios: 'line.3.horizontal.decrease', android: 'filter_list' }
const SEARCH: IconName = { ios: 'magnifyingglass', android: 'search' }
const CLEAR: IconName = { ios: 'xmark', android: 'close' }
const SHEET = [0.5] as const

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** The filters' colours for one look: literal copies of the board's and the components' values. */
export type ArbFiltersLook = {
  /** The bar's ground (the header's canvas). */
  canvas: string
  /** The shared sheet's ground, and the switch row's. */
  surface: string
  /**
   * MobileSheet's ground, kept for reference: the shared BottomSheet draws its own (the surface),
   * and every word in the sheet is checked against both.
   */
  overlay: string
  /** The search's and the minimum's fill. */
  raised: string
  /** A chip's edge at rest; the rule between the chip groups; the rule under the bar. */
  line: string
  /** The search's and the minimum's edge. */
  edge: string
  /** What is typed; the sheet's title, the minimum's label and the switch row's title. */
  text: string
  /** A chip's word at rest; the filters glyph. */
  text2: string
  /** The placeholders; the search glyph and the clear's cross. */
  text3: string
  /** A picked chip's word and edge; a field's edge and ring while it has focus. */
  accent: string
  /** A picked chip's plate. */
  accentSoft: string
  /** Re-rank's plate; the count's disc. */
  ink: string
  /** Re-rank's word; the count's digit. */
  onInk: string
}

// Read from the Paper file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3), page "PaA Tools":
// board "Arbitrage / Live light" (a6YS; header a6YV.d, filter bar a6YV.u, search box a6YV.x.f,
// filters glyph a6YV.z, chips a6YV.a@All and a6YV.a@NFO, rule a6YV.B) and "Arbitrage / Live dark"
// (a6YN; the same layers under a6YQ), with the components MobileSheet (CaE6), Field (Ca1O), Input
// (Ca1E), MobileListRow (CaE7) and Button (CaS) in each look's tones.
const ARB_FILTERS_LIGHT: ArbFiltersLook = {
  canvas: '#f5f5f5',
  surface: '#ffffff',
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

const ARB_FILTERS_DARK: ArbFiltersLook = {
  canvas: '#040404',
  surface: '#0a0a0a',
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

/** The filters' colours for one look (Live light or Live dark). */
export function arbFiltersLook(scheme: Scheme): ArbFiltersLook {
  return scheme === 'dark' ? ARB_FILTERS_DARK : ARB_FILTERS_LIGHT
}

/** A chip's colours: at rest text 2 inside the line on no plate; picked, the accent on its soft plate. */
export function chipInk(
  look: ArbFiltersLook,
  on: boolean,
): { plate: string; edge: string; ink: string } {
  return on
    ? { plate: look.accentSoft, edge: look.accent, ink: look.accent }
    : { plate: 'transparent', edge: look.line, ink: look.text2 }
}

/** A field's edge: the accent while it has focus, else the edge. */
export function fieldEdge(look: ArbFiltersLook, focused: boolean): string {
  return focused ? look.accent : look.edge
}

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

function useLook(): ArbFiltersLook {
  return arbFiltersLook(useTheme().scheme)
}

function Chip(p: { testID: string; label: string; on: boolean; onPress: () => void }) {
  const ink = chipInk(useLook(), p.on)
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
      style={[styles.chip, { backgroundColor: ink.plate, borderColor: ink.edge }]}
    >
      <Text maxFontSizeMultiplier={MAX_SCALE} style={[styles.chipText, { color: ink.ink }]}>
        {p.label}
      </Text>
    </Pressable>
  )
}

/** Input's focus: a 2 dp ring 2 dp outside the box, in the accent. */
function FocusRing(p: { testID: string; color: string }) {
  return (
    <View testID={p.testID} pointerEvents="none" style={[styles.ring, { borderColor: p.color }]} />
  )
}

export function ArbFilterBar(p: {
  value: Filters
  onChange(patch: Partial<Filters>): void
  onMore(): void
  /** Set while the list offers its new order: the Re-rank button shows (ARB-L3). */
  onRerank?: () => void
}) {
  const look = useLook()
  const [focused, setFocused] = useState(false)
  const f = p.value
  const count = sheetCount(f)
  return (
    <View
      testID="arb-filter-bar"
      style={[styles.bar, { backgroundColor: look.canvas, borderBottomColor: look.line }]}
    >
      <View style={styles.rowA}>
        <View style={styles.searchWrap}>
          <View
            style={[
              styles.search,
              { backgroundColor: look.raised, borderColor: fieldEdge(look, focused) },
            ]}
          >
            <Icon name={SEARCH} size={16} color={look.text3} />
            <TextInput
              testID="arb-search"
              accessibilityLabel="Search underlying"
              value={f.search}
              onChangeText={(search) => p.onChange({ search })}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              placeholder="Search NIFTY, GOLD…"
              placeholderTextColor={look.text3}
              autoCapitalize="characters"
              autoCorrect={false}
              returnKeyType="search"
              maxFontSizeMultiplier={MAX_SCALE}
              style={[styles.searchInput, { color: look.text }]}
            />
            {f.search !== '' ? (
              <Pressable
                testID="arb-search-clear"
                accessibilityRole="button"
                accessibilityLabel="Clear the search"
                onPress={() => p.onChange({ search: '' })}
                style={styles.clear}
              >
                <Icon name={CLEAR} size={16} color={look.text3} />
              </Pressable>
            ) : null}
          </View>
          {focused ? <FocusRing testID="arb-search-ring" color={look.accent} /> : null}
        </View>
        {p.onRerank ? (
          <Pressable
            testID="arb-rerank"
            accessibilityRole="button"
            accessibilityLabel="Re-rank by the latest prices"
            onPress={p.onRerank}
            style={[styles.rerank, { backgroundColor: look.ink }]}
          >
            <Text
              maxFontSizeMultiplier={MAX_SCALE}
              style={[styles.rerankText, { color: look.onInk }]}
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
          style={styles.more}
        >
          <Icon name={FILTER} size={20} color={look.text2} />
          {count > 0 ? (
            <View style={[styles.badge, { backgroundColor: look.ink }]}>
              <Text testID="arb-filters-count" style={[styles.badgeText, { color: look.onInk }]}>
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
        <View style={[styles.split, { backgroundColor: look.line }]} />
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
  const look = useLook()
  const [focused, setFocused] = useState(false)
  const f = p.value
  const minCursor = useCursorAtEnd(f.minText, () => setFocused(true))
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
          <View style={styles.sheetHeader}>
            <Text variant="heading" style={[styles.sheetTitle, { color: look.text }]}>
              Filters
            </Text>
          </View>
        }
      >
        <View style={styles.sheetBody}>
          <View style={styles.field}>
            <Text style={[styles.label, { color: look.text }]}>Minimum spread %</Text>
            <View>
              <View
                style={[
                  styles.minBox,
                  { backgroundColor: look.raised, borderColor: fieldEdge(look, focused) },
                ]}
              >
                <TextInput
                  testID="arb-min"
                  accessibilityLabel="Minimum spread %"
                  value={f.minText}
                  onChangeText={(minText) => p.onChange({ minText })}
                  ref={minCursor.ref}
                  onFocus={minCursor.onFocus}
                  onBlur={() => setFocused(false)}
                  placeholder="e.g. 0.5"
                  placeholderTextColor={look.text3}
                  keyboardType="decimal-pad"
                  maxFontSizeMultiplier={MAX_SCALE}
                  style={[styles.minInput, { color: look.text }]}
                />
              </View>
              {focused ? <FocusRing testID="arb-min-ring" color={look.accent} /> : null}
            </View>
          </View>
          <Pressable
            testID="arb-liquid"
            accessibilityRole="switch"
            accessibilityState={{ checked: f.liquid }}
            accessibilityLabel="Two-sided quotes only"
            onPress={toggle}
            style={[styles.switchRow, { backgroundColor: look.surface }]}
          >
            <Text
              maxFontSizeMultiplier={MAX_SCALE}
              style={[styles.switchText, { color: look.text }]}
            >
              Two-sided quotes only
            </Text>
            <View style={styles.switchLane}>
              <Switch value={f.liquid} onValueChange={toggle} importantForAccessibility="no" />
            </View>
          </Pressable>
          <View style={styles.actions}>
            <Button
              testID="arb-filters-clear"
              title="Clear filters"
              variant="secondary"
              onPress={() => p.onChange({ minText: '', liquid: false })}
            />
          </View>
        </View>
      </BottomSheet>
    </View>
  )
}

const styles = StyleSheet.create({
  // ArbitrageBody's filter bar: the header's last band, over its 1 dp rule; 16 dp in at the left,
  // 8 at the right, 8 from the top. The chip row's 6 dp padding stands in for 6 of the board's 8 dp
  // between the rows and of its 10 dp at the bottom.
  bar: {
    paddingLeft: 16,
    paddingRight: 8,
    paddingTop: 8,
    paddingBottom: 4,
    gap: 2,
    borderBottomWidth: 1,
  },
  rowA: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  // minWidth 0: the field gives way to the clear and Re-rank (an <input> under react-native-web
  // keeps its own width otherwise, and the clear would run under Re-rank)
  searchWrap: { flex: 1, minWidth: 0 },
  // Input at 44, search kind: at least 44 high (as the button beside it, so the clear's 44 dp
  // target fits inside it), 11 dp in, a 1 dp edge, radius 6, the glyph 8 dp before the words
  search: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 11,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 42,
    paddingVertical: 0,
    paddingHorizontal: 0,
    fontSize: 14,
  },
  // the box's whole height (over its 1 dp edge) and out to its right edge
  clear: {
    width: 44,
    height: 44,
    marginVertical: -1,
    marginRight: -11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Input's focus: a 2 dp outline 2 dp outside the box (radius 6 + 4)
  ring: {
    position: 'absolute',
    top: -4,
    right: -4,
    bottom: -4,
    left: -4,
    borderWidth: 2,
    borderRadius: 10,
  },
  // Button (primary) at 44: radius 6, 15 dp in inside a 1 dp edge
  rerank: {
    minHeight: 44,
    paddingHorizontal: 15,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  rerankText: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  // the board's filters button: a bare 44 dp square
  more: {
    width: 44,
    height: 44,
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
  // the board's chip: 32 high (it grows with the OS font), 12 at the sides, fully round, a 1 dp edge
  chip: {
    minHeight: 32,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  chipText: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
  split: { width: 1, height: 20, marginHorizontal: 2 },
  // MobileSheet's header: 52 dp, 16 dp in
  sheetHeader: { minHeight: 52, justifyContent: 'center', paddingHorizontal: 16 },
  sheetTitle: { fontSize: 18, lineHeight: 28, fontWeight: '600' },
  sheetBody: { paddingTop: 8, paddingBottom: 16, gap: 8 },
  // Field with its calm label, 8 dp over its control; 16 dp in
  field: { paddingHorizontal: 16, gap: 8 },
  label: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  // Input at 44, number kind: at least 44 high, 11 dp in, a 1 dp edge, radius 6
  minBox: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 11,
  },
  minInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 42,
    paddingVertical: 0,
    paddingHorizontal: 0,
    textAlign: 'right',
    fontFamily: MONO_FONT,
    fontSize: 14,
    fontVariant: ['tabular-nums'],
  },
  // MobileListRow with a trailing switch: 52 dp, 16 dp in at the left and 12 at the right
  switchRow: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingLeft: 16,
    paddingRight: 12,
    paddingVertical: 8,
  },
  switchText: { flex: 1, fontSize: 16, lineHeight: 24, fontWeight: '500' },
  // the switch's 44 dp lane (the platform's switch is wider than 44 on iOS: the lane grows to it)
  switchLane: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  actions: { paddingHorizontal: 16 },
})
