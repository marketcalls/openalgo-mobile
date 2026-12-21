// The chain's two list pickers (ux G12): every listed expiry, and the strike count. Each is a
// bottom sheet over the screen, 48 dp rows, the chosen row marked.
// No v3 board draws either picker: the option chain page of the Paper file "OpenAlgo Mobile v3"
// has four boards ("Option chain / Live dark", "/ Live light", "/ Live dark / Greeks" and "/ Live
// dark / Leg sheet") and none opens a list. The look follows the closest component spec, the list
// rows and title of the component "ChartSheet" (CaF3; board "Chart / Live dark / Interval sheet",
// page "PaL Chart"), a bottom sheet of rows with the current one marked: the title is 18 (600) on
// a 28 dp line in the text colour, 16 dp in and 4 dp above the rows; a row is 16 dp in at each
// side, its name 16 on a 24 dp line in the text colour and its detail mono 12 on a 16 dp line in
// text 3 at the right, 8 dp apart; the chosen row is the accent soft row, its name 600 in the
// accent with a 16 dp tick in the accent after it. The rows carry no rule between them.
// Departures, each to keep what the pickers already promised:
// - The sheet's own frame (its ground, corners, grabber and scrim) stays the shared BottomSheet's
//   (src/ui/BottomSheet), which every bottom sheet in the app uses, so it draws on the surface
//   rather than the component's overlay ground; every word here keeps 4.5:1 on either.
// - A row is at least 48 dp (ux G12), where the component's row is 44, and grows with the OS font
//   rather than being exactly that high.
// - On the chosen row the detail (how many days away) takes text 2, where the component keeps
//   text 3: text 3 on the accent soft tint is 4.07:1 in Live dark and 4.35:1 in Live light.
// - Paper sets Mona Sans and Geist Mono, which the app does not bundle: the system face and the
//   platform mono stand in.
import { Platform, Pressable, StyleSheet, View } from 'react-native'
import { STRIKE_COUNTS } from '~/market/options/live'
import { BottomSheet } from '~/ui/BottomSheet'
import { Icon, type IconName } from '~/ui/Icon'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import { daysTo, expiryLabel } from '../model'

const CURRENT: IconName = { ios: 'checkmark', android: 'check' }

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** The pickers' colours for one look: literal copies of the component's values. */
export type ExpiryPickerLook = {
  /**
   * The component's sheet ground, kept for reference: the shared BottomSheet draws its own (the
   * surface), and every word here is checked against both.
   */
  overlay: string
  /** The title; a row's name. */
  text: string
  /** The detail on the chosen row. */
  text2: string
  /** A row's detail (how many days away). */
  text3: string
  /** The chosen row's name and tick. */
  accent: string
  /** The chosen row. */
  accentSoft: string
}

// Read from the Paper file "OpenAlgo Mobile v3": the ChartSheet component (CaF3) as the board
// "Chart / Live dark / Interval sheet" (a75H; sheet a75P) draws it, with its light tones for Live
// light. No board draws the chain's pickers.
const EXPIRY_PICKER_LIGHT: ExpiryPickerLook = {
  overlay: '#ffffff',
  text: '#0f0f0f',
  text2: '#525252',
  text3: '#6e6e6e',
  accent: '#c003a0',
  accentSoft: '#ffe6f7',
}

const EXPIRY_PICKER_DARK: ExpiryPickerLook = {
  overlay: '#171717',
  text: '#f3f3f3',
  text2: '#ababab',
  text3: '#828282',
  accent: '#f94ad3',
  accentSoft: '#401035',
}

/** The pickers' colours for one look (Live light or Live dark). */
export function expiryPickerLook(scheme: Scheme): ExpiryPickerLook {
  return scheme === 'dark' ? EXPIRY_PICKER_DARK : EXPIRY_PICKER_LIGHT
}

/**
 * A row's tint and inks. The component's: no tint, the name in the text colour and the detail in
 * text 3; the chosen row on the accent soft tint, its name and tick in the accent. The detail on
 * that tint takes text 2 (see the departure above).
 */
export function pickRowInk(
  look: ExpiryPickerLook,
  selected: boolean,
): { tint: string; name: string; tick: string; detail: string } {
  return selected
    ? { tint: look.accentSoft, name: look.accent, tick: look.accent, detail: look.text2 }
    : { tint: 'transparent', name: look.text, tick: look.accent, detail: look.text3 }
}

type Row = { key: string; testID: string; label: string; detail?: string; selected: boolean }

function PickList(p: {
  testID: string
  title: string
  rows: Row[]
  onPick(key: string): void
  onClose(): void
}) {
  const { scheme } = useTheme()
  const look = expiryPickerLook(scheme)
  return (
    <View style={StyleSheet.absoluteFill}>
      <BottomSheet
        testID={p.testID}
        onClose={p.onClose}
        header={
          <Text variant="heading" style={[styles.title, { color: look.text }]}>
            {p.title}
          </Text>
        }
      >
        <View style={styles.body}>
          {p.rows.map((r) => {
            const ink = pickRowInk(look, r.selected)
            return (
              <Pressable
                key={r.key}
                testID={r.testID}
                accessibilityRole="button"
                accessibilityState={{ selected: r.selected }}
                onPress={() => p.onPick(r.key)}
                style={[styles.row, { backgroundColor: ink.tint }]}
              >
                <Text style={[styles.label, { color: ink.name }, r.selected && styles.chosen]}>
                  {r.label}
                </Text>
                {r.selected ? (
                  <Icon name={CURRENT} size={16} color={ink.tick} testID={`${p.testID}-current`} />
                ) : null}
                <View style={styles.spacer} />
                {r.detail ? (
                  <Text style={[styles.detail, { color: ink.detail }]}>{r.detail}</Text>
                ) : null}
              </Pressable>
            )
          })}
        </View>
      </BottomSheet>
    </View>
  )
}

/** Every listed expiry, nearest first: `02 Dec 26`, then how many days it is away. */
export function ExpiryPicker(p: {
  expiries: readonly string[]
  selected: string | null
  nowMs: number
  onPick(expiry: string): void
  onClose(): void
}) {
  const rows = p.expiries.map((e, i) => {
    const days = daysTo(e, p.nowMs)
    return {
      key: e,
      testID: `oc-expiry-row-${i}`,
      label: expiryLabel(e, true),
      detail: days === 0 ? 'Today' : days === null ? undefined : `${days}d`,
      selected: e === p.selected,
    }
  })
  return (
    <PickList
      testID="oc-expiry-sheet"
      title="Expiry"
      rows={rows}
      onPick={p.onPick}
      onClose={p.onClose}
    />
  )
}

/** The strikes shown each side of ATM. */
export function CountPicker(p: { count: number; onPick(count: number): void; onClose(): void }) {
  const rows = STRIKE_COUNTS.map((n) => ({
    key: String(n),
    testID: `oc-count-${n}`,
    label: `±${n} strikes`,
    selected: n === p.count,
  }))
  return (
    <PickList
      testID="oc-count-sheet"
      title="Strikes each side"
      rows={rows}
      onPick={(k) => p.onPick(Number(k))}
      onClose={p.onClose}
    />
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
  // at least 48 dp (ux G12), where the component's row is 44
  row: {
    minHeight: 48,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  label: {
    flexShrink: 1,
    minWidth: 0,
    fontSize: 16,
    lineHeight: 24,
    fontVariant: ['tabular-nums'],
  },
  chosen: { fontWeight: '600' },
  spacer: { flex: 1 },
  detail: {
    fontFamily: MONO_FONT,
    fontSize: 12,
    lineHeight: 16,
    fontVariant: ['tabular-nums'],
  },
})
