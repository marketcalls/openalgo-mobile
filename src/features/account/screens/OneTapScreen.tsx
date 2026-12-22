// Account > One-tap trading (owner, 2026-11-28: "let the user sets the default like in /trading may
// be in a seperate page"). The chart's one-tap switch, off by default, and per segment the broker
// trades the product a one-tap order goes in and the quantity the chart's BUY and SELL send:
// shares on equity, lots on a derivative exchange. The web terminal's One-Click keeps one product and one
// lots chip (frontend/src/lib/trading/terminal.ts setProduct, setQty at c8b2896). Kept with the
// other settings on the phone (oa.prefs.v1): never in a backup or the secure store. The keyboard
// never covers the quantity being typed (ux-bar T12-13, as Arbitrage's trade sheet, ARB-T1). A
// view-only phone cannot place a one-tap order, so its switch is disabled, with the reason.
// The v3 look: the boards "One-tap trading / Live dark" (a709) and "One-tap trading / Live light"
// (a719) in the Paper file "OpenAlgo Mobile v3" (page "PaO Account", drawn by the AccountPage
// component, CaEY, page "one-tap") could not be read when this was written: Paper did not answer
// for the file (it answered for the TV v3 file, a clone of the same Components page). So the screen
// follows the closest component specs, read from that Components page (Segmented Ca1I, Field Ca1O,
// Input Ca1E), and the Account area's own reading of the mobile kit's MobileSection (CaE8) and
// MobileListRow (CaE7), as the Account tab (AccountScreen.tsx) draws them:
// - The header is the account sub-screens' (ScreenHeader.tsx). The body is on the surface, 16 dp
//   in, its blocks 20 apart.
// - "One-tap chart trading" is a MobileListRow with a trailing switch, as the Account tab's switch
//   rows: at least 52 dp, full bleed, 16 dp in at the left and 12 at the right, the title 16 (500)
//   on a 24 dp line in the text colour, the app's v3 Switch (src/ui/Switch) in a 44 dp lane. Its
//   caption is the row's line under it, 12 on a 16 dp line in text 2.
// - "Defaults" is MobileSection's micro label: 12 (500) on a 16 dp line, tracked 0.06em, in
//   capitals, in text 3, 8 dp over its note, 14 on a 20 dp line in text 2 (the Account tab's note).
// - Each segment sits under a 1 dp rule in the line colour, 20 dp under it; its name is a row's
//   title, 16 (500) on 24 in the text colour, its exchanges at the right in the mono face, 12 on 16
//   in text 3 (the market's words are mono).
// - "Product" and "Quantity (…)" are Field's calm label, 14 (500) on a 20 dp line in the text
//   colour, 8 dp over the control; the product legend is Field's hint, 12 on 16 in text 2, 8 dp
//   under it.
// - The product choice is a Segmented at size 44 on the surface, stretched: a raised track, radius
//   6, 2 dp in; the chosen segment lifted onto the surface inside a 1 dp line, radius 4, its code in
//   the text colour, the other bare in text 2, each code mono 14 (500) on a 20 dp line.
// - The quantity is Input at size 44, a number with its stepper: the raised fill inside a 1 dp edge,
//   radius 6, a 44 dp "−" at the left and "+" at the right, each cut off from the number by a 1 dp
//   rule in the line colour, their marks in text 2; the number mono 14 on 20 in the text colour,
//   centred. The unit is Input's suffix: mono 14 on 20 in text 3.
// Departures, each to keep what the screen already promised:
// - The quantity's box is 46 dp, not Input's 44: each step and the number keep a full 44 dp target
//   inside its 1 dp edge (ux-bar G4).
// - The box holds its 88 dp number rather than filling the width, and the unit sits after the box
//   rather than inside it as Input's suffix: four digits and the unit hold at font scale 1.3 (ux-bar
//   G9), and the unit stays the row's last word (e2e/account-onetap.yaml).
// - A step that cannot go further ("−" at 1, "+" at 9,999) keeps its mark at full strength in text
//   3, where Input's disabled state halves the whole control and the app dimmed the step to 40%:
//   no mark fades under 4.5:1.
// - The steps keep the app's "−" and "+" characters (20, 600), where Input draws its 16 minus and
//   plus glyphs; no focus ring is drawn on the number, as on the other account fields.
// - Each product segment stays a 44 dp target: the Segmented's 2 dp inset runs inside the target,
//   not around it, as the Account tab's choices do.
// - The view-only reason is the app's ViewOnlyNote (src/market/components), the solid warning plate
//   the order ticket shows too, whose words keep 4.5:1 in both looks.
// - The switch row carries no rules, since its caption sits under it (as on the Account tab).
// - The micro label's 90% width cannot be drawn in React Native, and Paper's Mona Sans and Geist
//   Mono are not bundled: the system face and the platform mono stand in.
// If the boards differ, change this and OneTapScreen.look.test.tsx.
import { type ReactNode, useEffect, useState } from 'react'
import { Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { productOf } from '~/core/capabilities/gates'
import { type OneTapSegment, usePrefs } from '~/core/config/prefs'
import { useConnection } from '~/core/services/connection'
import { useServices } from '~/core/services/services'
import { brokerCaps } from '~/market/brokers/seed'
import { ViewOnlyNote } from '~/market/components/ViewOnlyNote'
import {
  MAX_ONE_TAP_QTY,
  type OneTapSegmentInfo,
  segmentsFor,
  withOneTapProduct,
  withOneTapQty,
} from '~/market/orders/oneTap'
import { useViewOnly } from '~/market/tradeAccess'
import { confirm } from '~/ui/confirm'
// the theme's switch: its off track is visible in dark (0.5.0)
import { Switch } from '~/ui/Switch'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import { useKeyboardPad } from '~/ui/useKeyboardPad'
import { ScreenHeader } from '../components/ScreenHeader'

export const ONE_TAP_SCREEN_COPY = {
  title: 'One-tap trading',
  oneTap: 'One-tap chart trading',
  // the ticket opens on LIMIT (controller follow-up 4); one-tap, opt-in, stays at market
  oneTapCaption: 'BUY and SELL on the chart send a MARKET order at once, with no review.',
  defaults: 'Defaults',
  defaultsCaption:
    "The chart's BUY and SELL use each segment's product and quantity. With one-tap off, they only fill in the ticket.",
  confirmTitle: 'Turn on one-tap trading?',
  equityProducts: 'CNC: delivery · MIS: intraday',
  derivativeProducts: 'NRML: carry forward · MIS: intraday',
} as const

/** What turning one-tap on means, which the switch asks the user to accept first (design 7.10). */
export const ONE_TAP_COPY =
  "BUY and SELL on the chart will send a MARKET order at once, with no review, in the segment's product and quantity set here."

/** Dense numeric rows hold at the OS font scale 1.3 (ux-bar G9). */
const MAX_SCALE = 1.3

const testKey = (seg: OneTapSegment) => seg.toUpperCase()

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** The switch row's least height (MobileListRow's 52). */
export const ROW_MIN_HEIGHT = 52
/** A product segment's least height: the Segmented at size 44, its inset inside. */
export const CHOICE_MIN_HEIGHT = 44
/** A step's side: Input's 44 dp minus and plus targets. */
export const STEP_SIZE = 44
/** The number's least height, and its width: four digits fit at font scale 1.3. */
export const QTY_MIN_HEIGHT = 44
export const QTY_WIDTH = 88

/** One-tap trading's colours for one look: literal copies of the specs' values. */
export type OneTapLook = {
  /** The body's ground, and a chosen product's plate. */
  surface: string
  /** The product track, and the quantity's fill. */
  raised: string
  /** The rule over each segment, a chosen product's edge, and the rules beside the number. */
  line: string
  /** The quantity's edge. */
  edge: string
  /** The switch's title, a segment's name, the fields' labels, a chosen product, the number. */
  text: string
  /** The captions, the product legend, a product at rest, and a step's mark. */
  text2: string
  /** The "Defaults" label, a segment's exchanges, the unit, and the mark of a step at its end. */
  text3: string
}

// From the components Segmented (Ca1I), Field (Ca1O) and Input (Ca1E) of the Paper file "OpenAlgo
// Mobile v3", and MobileSection (CaE8) and MobileListRow (CaE7) as the Account tab reads them, each
// look's roles of these names (the Foundations page's colour tokens, src/ui/v3-tokens.ts).
const ONE_TAP_DARK: OneTapLook = {
  surface: '#0a0a0a',
  raised: '#131313',
  line: '#1e1e1e',
  edge: '#636363',
  text: '#f3f3f3',
  text2: '#ababab',
  text3: '#828282',
}

const ONE_TAP_LIGHT: OneTapLook = {
  surface: '#ffffff',
  raised: '#f6f6f6',
  line: '#e3e3e3',
  edge: '#808080',
  text: '#0f0f0f',
  text2: '#525252',
  text3: '#6e6e6e',
}

/** One-tap trading's colours for one look (Live light or Live dark). */
export function oneTapLook(scheme: Scheme): OneTapLook {
  return scheme === 'dark' ? ONE_TAP_DARK : ONE_TAP_LIGHT
}

/**
 * A product segment's plate, edge and code: the chosen one lifted onto the surface inside the
 * line, its code in the text colour; the other bare on the raised track, in text 2.
 */
export function choiceInk(
  look: OneTapLook,
  on: boolean,
): { plate: string; edge: string; ink: string } {
  return on
    ? { plate: look.surface, edge: look.line, ink: look.text }
    : { plate: 'transparent', edge: 'transparent', ink: look.text2 }
}

/** A step's mark: text 2, or text 3 at full strength once it cannot go further (no fade). */
export const stepInk = (look: OneTapLook, enabled: boolean): string =>
  enabled ? look.text2 : look.text3

export function OneTapScreen() {
  const s = useServices()
  const conn = useConnection()
  const on = usePrefs((p) => p.chartOneTap)
  const setPrefs = usePrefs((p) => p.setPrefs)
  const viewOnly = useViewOnly()
  const { scheme } = useTheme()
  const look = oneTapLook(scheme)
  const insets = useSafeAreaInsets()
  // The page reaches the window's bottom, under the navigation bar. An edge-to-edge Android window
  // may not shrink for the keyboard: the scroller then ends at the keyboard's top, as it would in a
  // window resized for it, so Android's ScrollView keeps the focused quantity in view (it does on
  // a change of its height, and on a focus). React Native's Android keyboard height leaves out the
  // bar under it (ReactRootView: the IME's inset less the system bars'): both count. iOS insets the
  // scroller by the keyboard and scrolls to the focused field (automaticallyAdjustKeyboardInsets).
  const keyboard = useKeyboardPad(0)
  const end = keyboard > 0 ? { marginBottom: keyboard + insets.bottom } : null
  const broker = conn.broker ?? s.profile.get().broker
  const segments = segmentsFor(
    brokerCaps(broker, s.caps.get()?.version ?? null, productOf(s.caps.get())).supported_exchanges,
  )

  /** On only once the user has read what it does and said yes; off at once. */
  const setOneTap = async (next: boolean) => {
    if (viewOnly) return
    if (next && !(await confirm(ONE_TAP_SCREEN_COPY.confirmTitle, ONE_TAP_COPY, 'Turn on'))) return
    setPrefs({ chartOneTap: next })
  }

  return (
    <ScrollView
      testID="onetap-screen"
      style={[{ backgroundColor: look.surface }, end]}
      contentContainerStyle={[styles.body, { paddingBottom: 16 + insets.bottom }]}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
    >
      <ScreenHeader title={ONE_TAP_SCREEN_COPY.title} />
      <View style={styles.group}>
        <View testID="onetap-row" style={styles.switchRow}>
          <Text
            testID="onetap-row-title"
            style={[styles.rowTitle, styles.fill, { color: look.text }]}
          >
            {ONE_TAP_SCREEN_COPY.oneTap}
          </Text>
          <View style={styles.switchLane}>
            <Switch
              testID="pref-chart-onetap"
              accessibilityLabel={ONE_TAP_SCREEN_COPY.oneTap}
              value={on}
              disabled={viewOnly}
              onValueChange={(v) => void setOneTap(v)}
            />
          </View>
        </View>
        <Text testID="pref-chart-onetap-caption" style={[styles.line, { color: look.text2 }]}>
          {ONE_TAP_SCREEN_COPY.oneTapCaption}
        </Text>
        <ViewOnlyNote />
      </View>

      <View style={styles.group}>
        <Text testID="onetap-defaults-label" style={[styles.label, { color: look.text3 }]}>
          {ONE_TAP_SCREEN_COPY.defaults}
        </Text>
        <Text testID="onetap-defaults-caption" style={[styles.note, { color: look.text2 }]}>
          {ONE_TAP_SCREEN_COPY.defaultsCaption}
        </Text>
      </View>
      {segments.map((seg) => (
        <SegmentDefaults key={seg.id} seg={seg} look={look} />
      ))}
    </ScrollView>
  )
}

/** One segment: its product, two choices, and its quantity, typed or stepped. */
function SegmentDefaults({ seg, look }: { seg: OneTapSegmentInfo; look: OneTapLook }) {
  const mine = usePrefs((p) => p.oneTapDefaults[seg.id])
  const setPrefs = usePrefs((p) => p.setPrefs)
  const key = testKey(seg.id)
  const [text, setText] = useState(String(mine.qty))
  // a stepper, or a qty kept from typing, shows as the stored number
  useEffect(() => setText(String(mine.qty)), [mine.qty])

  const put = (qty: number) =>
    setPrefs({ oneTapDefaults: withOneTapQty(usePrefs.getState().oneTapDefaults, seg.id, qty) })
  const typed = (t: string) => {
    setText(t)
    // only a whole number from 1 to 9,999 is kept; anything else waits for a better one
    if (/^\d{1,4}$/.test(t) && Number(t) >= 1) put(Number(t))
  }
  const shares = seg.unit === 'shares'
  const unit = shares ? (mine.qty === 1 ? 'share' : 'shares') : mine.qty === 1 ? 'lot' : 'lots'

  return (
    <View testID={`onetap-${key}`} style={[styles.segment, { borderTopColor: look.line }]}>
      <View style={styles.segHead}>
        <Text
          testID={`onetap-${key}-label`}
          maxFontSizeMultiplier={MAX_SCALE}
          style={[styles.rowTitle, styles.fill, { color: look.text }]}
        >
          {seg.label}
        </Text>
        <Text
          testID={`onetap-${key}-exchanges`}
          maxFontSizeMultiplier={MAX_SCALE}
          style={[styles.exchanges, { color: look.text3 }]}
        >
          {seg.exchanges.join(' · ')}
        </Text>
      </View>
      <FieldBlock
        testID={`onetap-${key}-product`}
        label="Product"
        hint={shares ? ONE_TAP_SCREEN_COPY.equityProducts : ONE_TAP_SCREEN_COPY.derivativeProducts}
        look={look}
      >
        <Choices
          testID={`onetap-${key}-products`}
          label="Product"
          look={look}
          items={seg.products.map((product) => ({
            id: `onetap-${key}-${product}`,
            label: product,
            on: mine.product === product,
            onPress: () =>
              setPrefs({
                oneTapDefaults: withOneTapProduct(
                  usePrefs.getState().oneTapDefaults,
                  seg.id,
                  product,
                ),
              }),
          }))}
        />
      </FieldBlock>
      <FieldBlock
        testID={`onetap-${key}-quantity`}
        label={shares ? 'Quantity (shares)' : 'Quantity (lots)'}
        look={look}
      >
        <View style={styles.qtyRow}>
          <View
            testID={`onetap-${key}-qty-box`}
            style={[styles.qtyBox, { backgroundColor: look.raised, borderColor: look.edge }]}
          >
            <Step
              testID={`onetap-${key}-dec`}
              label="−"
              hint={shares ? 'One share less' : 'One lot less'}
              disabled={mine.qty <= 1}
              rule="right"
              look={look}
              onPress={() => put(mine.qty - 1)}
            />
            <TextInput
              testID={`onetap-${key}-qty`}
              accessibilityLabel={`${seg.label} quantity in ${shares ? 'shares' : 'lots'}`}
              value={text}
              onChangeText={typed}
              onBlur={() => setText(String(usePrefs.getState().oneTapDefaults[seg.id].qty))}
              keyboardType="number-pad"
              selectTextOnFocus
              maxLength={String(MAX_ONE_TAP_QTY).length}
              maxFontSizeMultiplier={MAX_SCALE}
              style={[styles.qtyInput, { color: look.text }]}
            />
            <Step
              testID={`onetap-${key}-inc`}
              label="+"
              hint={shares ? 'One share more' : 'One lot more'}
              disabled={mine.qty >= MAX_ONE_TAP_QTY}
              rule="left"
              look={look}
              onPress={() => put(mine.qty + 1)}
            />
          </View>
          <Text
            testID={`onetap-${key}-unit`}
            maxFontSizeMultiplier={MAX_SCALE}
            numberOfLines={1}
            style={[styles.unit, { color: look.text3 }]}
          >
            {unit}
          </Text>
        </View>
      </FieldBlock>
    </View>
  )
}

/**
 * Field with its calm label over the control (the label is not read out: the control carries its
 * own name), and its hint under it.
 */
function FieldBlock({
  testID,
  label,
  hint,
  look,
  children,
}: {
  testID: string
  label: string
  hint?: string
  look: OneTapLook
  children: ReactNode
}) {
  return (
    <View style={styles.field}>
      <Text
        testID={`${testID}-label`}
        importantForAccessibility="no"
        style={[styles.fieldLabel, { color: look.text }]}
      >
        {label}
      </Text>
      {children}
      {hint ? (
        <Text testID={`${testID}-hint`} style={[styles.line, { color: look.text2 }]}>
          {hint}
        </Text>
      ) : null}
    </View>
  )
}

type Choice = { id: string; label: string; on: boolean; onPress: () => void }

/**
 * A stretched Segmented at size 44 whose segments take presses. A screen reader hears a radio
 * group named by `label`, each choice a radio, checked when chosen.
 */
function Choices({
  testID,
  label,
  look,
  items,
}: {
  testID: string
  label: string
  look: OneTapLook
  items: Choice[]
}) {
  return (
    <View
      testID={testID}
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={[styles.track, { backgroundColor: look.raised }]}
    >
      {items.map((s) => {
        const ink = choiceInk(look, s.on)
        return (
          <Pressable
            key={s.id}
            testID={s.id}
            accessibilityRole="radio"
            accessibilityState={{ selected: s.on, checked: s.on }}
            onPress={s.onPress}
            style={styles.choice}
          >
            <View
              testID={`${s.id}-plate`}
              style={[styles.plate, { backgroundColor: ink.plate, borderColor: ink.edge }]}
            >
              <Text testID={`${s.id}-text`} style={[styles.choiceText, { color: ink.ink }]}>
                {s.label}
              </Text>
            </View>
          </Pressable>
        )
      })}
    </View>
  )
}

/** Input's minus or plus: a 44 dp target inside the quantity's edge, ruled off from the number. */
function Step(p: {
  testID: string
  label: string
  hint: string
  disabled: boolean
  /** The side the 1 dp rule to the number is on. */
  rule: 'left' | 'right'
  look: OneTapLook
  onPress(): void
}) {
  return (
    <Pressable
      testID={p.testID}
      accessibilityRole="button"
      accessibilityLabel={p.hint}
      accessibilityState={{ disabled: p.disabled }}
      disabled={p.disabled}
      onPress={p.onPress}
      style={[
        styles.step,
        p.rule === 'left'
          ? { borderLeftWidth: 1, borderLeftColor: p.look.line }
          : { borderRightWidth: 1, borderRightColor: p.look.line },
      ]}
    >
      <Text
        testID={`${p.testID}-mark`}
        maxFontSizeMultiplier={MAX_SCALE}
        style={[styles.stepText, { color: stepInk(p.look, !p.disabled) }]}
      >
        {p.label}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  // the body on the surface, 16 dp in, its blocks 20 apart
  body: { padding: 16, gap: 20 },
  // a block's lines 8 apart
  group: { gap: 8 },
  fill: { flex: 1 },
  // MobileListRow with a trailing switch, full bleed and without rules (see the departure above)
  switchRow: {
    minHeight: ROW_MIN_HEIGHT,
    marginHorizontal: -16,
    paddingLeft: 16,
    paddingRight: 12,
    paddingVertical: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  // the switch's 44 dp lane (the platform's switch is wider than 44 on iOS: the lane grows to it)
  switchLane: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  // MobileListRow's title: 16 on a 24 dp line, 500
  rowTitle: { fontSize: 16, lineHeight: 24, fontWeight: '500' },
  // a row's line under its title, and Field's hint: 12 on a 16 dp line
  line: { fontSize: 12, lineHeight: 16 },
  // MobileSection's micro label: 12 on a 16 dp line, 500, tracked 0.06em, in capitals
  label: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: 0.72,
    textTransform: 'uppercase',
  },
  // the Account tab's note: 14 on a 20 dp line
  note: { fontSize: 14, lineHeight: 20 },
  // a segment: under a 1 dp rule, 20 dp below it, its head and fields 16 apart
  segment: { gap: 16, paddingTop: 20, borderTopWidth: 1 },
  segHead: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  // the exchanges: mono 12 on a 16 dp line
  exchanges: { fontFamily: MONO_FONT, fontSize: 12, lineHeight: 16 },
  // Field (calm): the label 8 dp over the control, the hint 8 under it
  field: { gap: 8 },
  // Field's calm label: 14 on a 20 dp line, 500
  fieldLabel: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  // Segmented at 44, stretched: radius 6, 2 dp in; the inset runs inside each 44 dp target
  track: { flexDirection: 'row', paddingHorizontal: 2, borderRadius: 6 },
  choice: { flex: 1, minWidth: 0, minHeight: CHOICE_MIN_HEIGHT, paddingVertical: 2 },
  plate: {
    flex: 1,
    paddingHorizontal: 11,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  choiceText: { fontFamily: MONO_FONT, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  qtyRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  // Input at 44 with its stepper: the raised fill inside a 1 dp edge, radius 6 (46 dp: see above)
  qtyBox: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderWidth: 1,
    borderRadius: 6,
    overflow: 'hidden',
  },
  step: {
    width: STEP_SIZE,
    height: STEP_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepText: { fontSize: 20, fontWeight: '600' },
  // a fixed width: react-native-web stretches an input with none, and four digits fit at 1.3
  qtyInput: {
    width: QTY_WIDTH,
    minHeight: QTY_MIN_HEIGHT,
    paddingHorizontal: 8,
    paddingVertical: 0,
    textAlign: 'center',
    fontFamily: MONO_FONT,
    fontSize: 14,
    lineHeight: 20,
    fontVariant: ['tabular-nums'],
  },
  // Input's suffix: mono 14 on a 20 dp line
  unit: { flexShrink: 1, fontFamily: MONO_FONT, fontSize: 14, lineHeight: 20 },
})
