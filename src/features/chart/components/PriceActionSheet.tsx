// The actions of a long press on the chart (design 7.9.6): the pressed price, and one button per
// order the ticket can open there (`priceActions`). A pick opens the ticket preset; nothing here
// places an order. Mount it to show it, so each long press starts afresh.
// The v3 look: no board draws this sheet (the boards of the Paper file "OpenAlgo Mobile v3", page
// "PaL Chart", draw the chart, its interval sheet and its More sheet), so it follows the closest
// spec: the component "ActionSheetBody" (CaEK) in a "MobileSheet" (CaE6) with no header, as the
// boards "Portfolio / Live dark / Position sheet" and "Portfolio / Live light / Position sheet"
// (page "Pa9 Portfolio") place it. The title is the body's: the mono face 18 (600) on a 28 dp line
// in the text colour, and it wraps rather than cut the price; the actions sit 16 dp under it, in
// rows of up to two 8 dp apart, the rows 8 dp apart: each price action a solid Button (CaS) in its
// side's colour, BUY blue and SELL orange with the on-fill word, and Cancel a raised secondary
// with a 1 dp line, in the text colour, alone on the last row. Both looks are drawn on those
// boards.
// Departures, each to keep what the sheet already promised:
// - The sheet's own frame (its ground, corners, grabber, scrim and shadow) stays the shared Sheet's
//   (src/ui/Sheet), which every sheet in the app uses, so it draws on the surface rather than the
//   board's overlay ground; the title keeps 4.5:1 on either.
// - Cancel stays the way out, where the spec draws a 20 dp close cross at the head's right: its
//   word is kept as it is, and a cross beside it would be a second way to do the same thing.
// - The buttons keep the shared Button's 48 dp target, where the board draws 44.
// - Paper sets Mona Sans and Geist Mono, which the app does not bundle: the system face and the
//   platform mono stand in.
import { useRef, useState } from 'react'
import { Platform, StyleSheet, View } from 'react-native'
import type { PriceAction } from '~/market/chart/priceActions'
import { Button } from '~/ui/Button'
import { Sheet } from '~/ui/Sheet'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** The price sheet's colours for one look: literal copies of the spec's values. */
export type PriceActionSheetLook = {
  /**
   * The spec's sheet ground, kept for reference: the shared Sheet draws its own (the surface), and
   * the title is checked against both.
   */
  overlay: string
  /** The title; Cancel's word. */
  text: string
  /** Cancel's fill. */
  raised: string
  /** Cancel's edge. */
  line: string
  /** A BUY action's fill. */
  buy: string
  /** A SELL action's fill. */
  sell: string
  /** A BUY or SELL action's word. */
  onFill: string
}

// Read from the Paper file "OpenAlgo Mobile v3": boards "Portfolio / Live dark / Position sheet"
// (a6R0; sheet a6RA.d, title a6RB.d, actions a6RB.n, SELL a6RE, BUY a6RG, secondary a6RI) and
// "Portfolio / Live light / Position sheet" (a6SC; sheet a6SE.d, title a6SF.d, actions a6SF.n),
// the components ActionSheetBody (CaEK), MobileSheet (CaE6) and Button (CaS).
const PRICE_ACTION_SHEET_LIGHT: PriceActionSheetLook = {
  overlay: '#ffffff',
  text: '#0f0f0f',
  raised: '#f6f6f6',
  line: '#e3e3e3',
  buy: '#1957d2',
  sell: '#c14900',
  onFill: '#ffffff',
}

const PRICE_ACTION_SHEET_DARK: PriceActionSheetLook = {
  overlay: '#171717',
  text: '#f3f3f3',
  raised: '#131313',
  line: '#1e1e1e',
  buy: '#5ea1ff',
  sell: '#fe973b',
  onFill: '#0a0a0a',
}

/** The price sheet's colours for one look (Live light or Live dark). */
export function priceActionSheetLook(scheme: Scheme): PriceActionSheetLook {
  return scheme === 'dark' ? PRICE_ACTION_SHEET_DARK : PRICE_ACTION_SHEET_LIGHT
}

/** The spec's action rows: the actions in their order, up to two to a row. */
export function priceActionRows<T>(actions: readonly T[]): T[][] {
  const rows: T[][] = []
  for (let i = 0; i < actions.length; i += 2) rows.push(actions.slice(i, i + 2))
  return rows
}

export function PriceActionSheet(p: {
  /** `SYMBOL @ price`, the price at the tick's decimals. */
  title: string
  actions: readonly PriceAction[]
  onPick: (a: PriceAction) => void
  onClose: () => void
}) {
  const { scheme } = useTheme()
  const look = priceActionSheetLook(scheme)
  const [open, setOpen] = useState(true)
  const picked = useRef<PriceAction | null>(null)
  /** The sheet has gone: the pick, if one was made, opens its ticket now. */
  const gone = () => {
    const a = picked.current
    picked.current = null
    if (a) p.onPick(a)
    else p.onClose()
  }
  const pick = (a: PriceAction) => {
    picked.current = a
    // iOS presents nothing over a sheet still closing, so the ticket waits for its dismissal
    // (onDismiss); an Android sheet is gone at once.
    if (Platform.OS === 'ios') setOpen(false)
    else gone()
  }
  return (
    <Sheet visible={open} onClose={gone}>
      <View testID="chart-price-sheet" style={styles.body}>
        <Text
          variant="heading"
          testID="chart-price-title"
          style={[styles.title, { color: look.text }]}
        >
          {p.title}
        </Text>
        <View testID="chart-price-actions" style={styles.actions}>
          {priceActionRows(p.actions).map((row) => (
            <View key={row.map((a) => a.id).join('|')} style={styles.row}>
              {row.map((a) => (
                <View key={a.id} style={styles.slot}>
                  <Button
                    testID={a.testID}
                    title={a.label}
                    variant={a.params.action === 'BUY' ? 'buy' : 'sell'}
                    onPress={() => pick(a)}
                  />
                </View>
              ))}
            </View>
          ))}
          <Button
            testID="chart-price-cancel"
            title="Cancel"
            variant="secondary"
            onPress={p.onClose}
          />
        </View>
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  // the spec's body: 16 between the head and the actions (the shared Sheet pads 16 around it)
  body: { gap: 16 },
  title: { fontFamily: MONO_FONT, fontSize: 18, lineHeight: 28, fontWeight: '600' },
  // the action rows 8 apart, and the buttons in a row 8 apart, sharing its width
  actions: { gap: 8 },
  row: { flexDirection: 'row', gap: 8 },
  slot: { flex: 1 },
})
