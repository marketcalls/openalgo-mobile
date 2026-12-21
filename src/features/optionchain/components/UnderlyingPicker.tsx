// The underlying picker (design 7.8, ux OC-10): search first. The exchanges are the broker's F&O
// exchanges the master covers; the names are what the symbol master lists now (today's, else an
// earlier day's, else the web's defaults, never waiting for a download). On the defaults alone the
// search field also asks /api/v1/search, 300 ms after the last key, and offers the distinct
// underlyings of what it finds.
// No v3 board draws this picker: the option chain page of the Paper file "OpenAlgo Mobile v3"
// (01MAAQHKM6HBVERCW4HKKQRZE3) has four boards ("Option chain / Live dark", "/ Live light", "/ Live
// dark / Greeks" and "/ Live dark / Leg sheet") and none opens it. The look follows the closest
// component specs, each for its own part:
// - The search field is the component "SearchBody" (CaEQ)'s, as the boards "Search / Live light"
//   (a6VI; field a6VL.n) and "Search / Live dark" (a6VD) draw it, the component "Input" (Ca1E) at
//   size 44 with the search kind: a box 44 high on the raised fill inside a 1 dp edge, radius 6,
//   11 dp in, the search glyph 16 in text 3, then 8 dp on, the value 14 on a 20 dp line, in the
//   text colour and the mono face once typed, the placeholder in text 3. The band is 16 dp in.
// - The exchange chips are the chips of the component "OptionChainBody" (CaEU) on the boards
//   "Option chain / Live light" (a6Y8) and "/ Live dark" (a6Y3), the same as the chain header's:
//   32 high, 10 at the sides, fully round, 6 dp apart, the word 12 mono (500) on a 16 dp line; at
//   rest text 2 inside a 1 dp line, picked the accent on the accent soft plate inside an accent
//   edge.
// - The names are the list rows of the component "ChartSheet" (CaF3; board "Chart / Live dark /
//   Interval sheet", a75H, sheet a75P), as the chain's other pickers (ExpiryPicker) take them:
//   16 dp in at each side, the name 16 on a 24 dp line in the text colour; the current
//   underlying's row on the accent soft tint, its name 600 in the accent with a 16 dp tick in the
//   accent 8 dp after it. No rule between rows.
// - The line when nothing matches is SearchBody's "Nothing in this tab" line (board "Search / Live
//   dark / Nothing in this tab", a6W2): 14 on a 20 dp line in text 2, centred, 48 dp down and 32 dp
//   in from the sides.
// Departures, each to keep what the picker already promised:
// - The sheet's own frame (its ground, corners, grabber and scrim) stays the shared BottomSheet's
//   (src/ui/BottomSheet), which every bottom sheet in the app uses, so it draws on the surface
//   rather than the component's overlay ground; every word here keeps 4.5:1 on either.
// - A row is at least 48 dp (ux G12), where ChartSheet's row is 44, and grows with the OS font.
//   The field and the chips are at least 44 and 32 dp high rather than exactly, for the same
//   reason; a chip's 6 dp slop keeps its 44 dp target, and the chips sit 8 dp under the field
//   (SearchBody leaves 4 under its field), so that slop never reaches into the field.
// - A name is set in the mono face, where ChartSheet's rows are sans: it is a symbol, and the v3
//   file sets every symbol in mono (SearchBody's rows, the chain header's underlying).
// - Paper sets Mona Sans and Geist Mono, which the app does not bundle: the system face and the
//   platform mono stand in. The Input's focus ring (an accent edge and a 2 dp accent outline) is
//   not drawn, as on the search screen: the field takes focus as the sheet opens, so it would
//   always be on.
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Platform, Pressable, StyleSheet, TextInput, View } from 'react-native'
import { productOf } from '~/core/capabilities/gates'
import { useServices } from '~/core/services/services'
import { useSymbolSearch } from '~/features/search'
import { brokerCaps } from '~/market/brokers/seed'
import { MASTER_EXCHANGES } from '~/market/master/master'
import { extractUnderlying } from '~/market/master/underlying'
import { useBroker } from '~/market/session'
import { useTrading } from '~/market/trading'
import { BottomSheet } from '~/ui/BottomSheet'
import { Icon, type IconName } from '~/ui/Icon'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import { type ChainTarget, pickerList } from '../model'

const SEARCH: IconName = { ios: 'magnifyingglass', android: 'search' }
const CURRENT: IconName = { ios: 'checkmark', android: 'check' }

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** The underlying picker's colours for one look: literal copies of the components' values. */
export type UnderlyingPickerLook = {
  /**
   * The components' sheet ground, kept for reference: the shared BottomSheet draws its own (the
   * surface), and every word here is checked against both.
   */
  overlay: string
  /** The search field's fill. */
  raised: string
  /** The search field's edge. */
  edge: string
  /** An exchange chip's edge at rest. */
  line: string
  /** What is typed in the field; a row's name. */
  text: string
  /** An exchange chip's word at rest; the line when nothing matches. */
  text2: string
  /** The field's placeholder and its search glyph. */
  text3: string
  /** A picked chip's word and edge; the current row's name and tick. */
  accent: string
  /** A picked chip's plate; the current row's tint. */
  accentSoft: string
}

// Read from the Paper file "OpenAlgo Mobile v3": SearchBody's field (CaEQ with Input Ca1E, board
// "Search / Live light", a6VI, field a6VL.n, and "Search / Live dark", a6VD), OptionChainBody's
// chips (CaEU, boards a6Y8 and a6Y3) and ChartSheet's rows (CaF3, board a75H, sheet a75P), each
// with its light tones for Live light. No board draws the underlying picker.
const UNDERLYING_PICKER_LIGHT: UnderlyingPickerLook = {
  overlay: '#ffffff',
  raised: '#f6f6f6',
  edge: '#808080',
  line: '#e3e3e3',
  text: '#0f0f0f',
  text2: '#525252',
  text3: '#6e6e6e',
  accent: '#c003a0',
  accentSoft: '#ffe6f7',
}

const UNDERLYING_PICKER_DARK: UnderlyingPickerLook = {
  overlay: '#171717',
  raised: '#131313',
  edge: '#636363',
  line: '#1e1e1e',
  text: '#f3f3f3',
  text2: '#ababab',
  text3: '#828282',
  accent: '#f94ad3',
  accentSoft: '#401035',
}

/** The underlying picker's colours for one look (Live light or Live dark). */
export function underlyingPickerLook(scheme: Scheme): UnderlyingPickerLook {
  return scheme === 'dark' ? UNDERLYING_PICKER_DARK : UNDERLYING_PICKER_LIGHT
}

/** An exchange chip's colours: at rest text 2 inside the line; picked, the accent on its soft plate. */
export function exchangeChipInk(
  look: UnderlyingPickerLook,
  selected: boolean,
): { plate: string; edge: string; ink: string } {
  return selected
    ? { plate: look.accentSoft, edge: look.accent, ink: look.accent }
    : { plate: 'transparent', edge: look.line, ink: look.text2 }
}

/**
 * A row's tint and inks: no tint and the name in the text colour; the current underlying's row on
 * the accent soft tint, its name and tick in the accent.
 */
export function underlyingRowInk(
  look: UnderlyingPickerLook,
  selected: boolean,
): { tint: string; name: string; tick: string } {
  return selected
    ? { tint: look.accentSoft, name: look.accent, tick: look.accent }
    : { tint: 'transparent', name: look.text, tick: look.accent }
}

type Listing = { exchange: string; list: string[]; source: 'today' | 'earlier' | 'defaults' }

export function UnderlyingPicker(p: {
  target: ChainTarget
  onPick(t: ChainTarget): void
  onClose(): void
}) {
  const { scheme } = useTheme()
  const look = underlyingPickerLook(scheme)
  const s = useServices()
  const { master } = useTrading()
  const broker = useBroker()
  const caps = useSyncExternalStore(s.caps.subscribe, s.caps.get)
  const exchanges = useMemo(() => {
    const own = brokerCaps(broker, caps?.version ?? null, productOf(caps)).supported_exchanges
    const fo = own.filter((e) => (MASTER_EXCHANGES as readonly string[]).includes(e))
    return fo.includes(p.target.optionsExchange) ? fo : [p.target.optionsExchange, ...fo]
  }, [broker, caps, p.target.optionsExchange])
  const [exchange, setExchange] = useState(p.target.optionsExchange)
  const [query, setQuery] = useState('')

  const [listing, setListing] = useState<Listing | null>(null)
  useEffect(() => {
    let live = true
    void master.underlyingsNow(exchange).then((r) => {
      if (live) setListing({ exchange, ...r })
    })
    return () => {
      live = false
    }
  }, [master, exchange])
  const shown = listing?.exchange === exchange ? listing : null

  const search = useSymbolSearch(shown?.source === 'defaults' ? query : '', exchange)
  const names = useMemo(() => {
    const found = search.rows
      .map((r) => extractUnderlying(r.symbol, r.exchange))
      .filter((u): u is string => u !== null)
    return pickerList([...(shown?.list ?? []), ...found], query)
  }, [shown, search.rows, query])

  return (
    <View style={StyleSheet.absoluteFill}>
      <BottomSheet
        testID="oc-underlying-sheet"
        snapPoints={[1]}
        persistTaps
        onClose={p.onClose}
        header={
          <View style={styles.head}>
            <View
              testID="oc-pick-field"
              style={[styles.field, { backgroundColor: look.raised, borderColor: look.edge }]}
            >
              <Icon name={SEARCH} size={16} color={look.text3} />
              <TextInput
                testID="oc-pick-search"
                autoFocus
                autoCapitalize="characters"
                autoCorrect={false}
                placeholder="Search underlying"
                placeholderTextColor={look.text3}
                value={query}
                onChangeText={setQuery}
                style={[
                  styles.input,
                  { color: look.text },
                  query !== '' ? { fontFamily: MONO_FONT } : null,
                ]}
              />
            </View>
            <View style={styles.chips}>
              {exchanges.map((e) => {
                const k = exchangeChipInk(look, e === exchange)
                return (
                  <Pressable
                    key={e}
                    testID={`oc-exchange-${e}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: e === exchange }}
                    hitSlop={6}
                    onPress={() => setExchange(e)}
                    style={[styles.chip, { backgroundColor: k.plate, borderColor: k.edge }]}
                  >
                    <Text style={[styles.chipText, { color: k.ink }]}>{e}</Text>
                  </Pressable>
                )
              })}
            </View>
          </View>
        }
      >
        {names.map((u) => {
          const selected = u === p.target.underlying && exchange === p.target.optionsExchange
          const ink = underlyingRowInk(look, selected)
          return (
            <Pressable
              key={u}
              testID={`oc-pick-${u}`}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => p.onPick({ optionsExchange: exchange, underlying: u })}
              style={[styles.row, { backgroundColor: ink.tint }]}
            >
              <Text style={[styles.name, { color: ink.name }, selected && styles.chosen]}>{u}</Text>
              {selected ? (
                <Icon
                  name={CURRENT}
                  size={16}
                  color={ink.tick}
                  testID="oc-underlying-sheet-current"
                />
              ) : null}
            </Pressable>
          )
        })}
        {shown && names.length === 0 && !search.loading ? (
          <Text testID="oc-pick-none" style={[styles.none, { color: look.text2 }]}>
            No underlying matches {query.trim().toUpperCase()}.
          </Text>
        ) : null}
      </BottomSheet>
    </View>
  )
}

const styles = StyleSheet.create({
  // the field band, 16 dp in; the chips 8 dp under the field
  head: { paddingHorizontal: 16, paddingBottom: 8, gap: 8 },
  // SearchBody's field (Input, size 44, search): at least 44 high, 11 dp in, a 1 dp edge, radius 6
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 11,
    borderWidth: 1,
    borderRadius: 6,
  },
  input: { flex: 1, minWidth: 0, minHeight: 44, padding: 0, fontSize: 14 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  // the board's chip: 32 high (it grows with the OS font), 10 at the sides, fully round, a 1 dp edge
  chip: {
    minHeight: 32,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1,
    justifyContent: 'center',
  },
  chipText: { fontFamily: MONO_FONT, fontSize: 12, lineHeight: 16, fontWeight: '500' },
  // at least 48 dp (ux G12), where ChartSheet's row is 44
  row: {
    minHeight: 48,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  name: { flexShrink: 1, minWidth: 0, fontFamily: MONO_FONT, fontSize: 16, lineHeight: 24 },
  chosen: { fontWeight: '600' },
  none: {
    paddingTop: 48,
    paddingHorizontal: 32,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
})
