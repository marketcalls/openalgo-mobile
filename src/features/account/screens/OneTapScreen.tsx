// Account > One-tap trading (owner, 2026-11-28: "let the user sets the default like in /trading may
// be in a seperate page"). The chart's one-tap switch, off by default, and per segment the broker
// trades the product a one-tap order goes in and the quantity the chart's BUY and SELL send:
// shares on equity, lots on a derivative exchange. The web terminal's One-Click keeps one product and one
// lots chip (frontend/src/lib/trading/terminal.ts setProduct, setQty at c8b2896). Kept with the
// other settings on the phone (oa.prefs.v1): never in a backup or the secure store. The keyboard
// never covers the quantity being typed (ux-bar T12-13, as Arbitrage's trade sheet, ARB-T1). A
// view-only phone cannot place a one-tap order, so its switch is disabled, with the reason.
// The v3 look: the boards "One-tap trading / Live dark" (a709) and "One-tap trading / Live light"
// (a719) in the Paper file "OpenAlgo Mobile v3" (page "PaO Account"), drawn by the AccountPage
// component (CaEY, page "one-tap"), read 2026-12-22:
// - The header is the account sub-screens' (ScreenHeader.tsx). The body is on the surface, 16 dp
//   in, its blocks 16 apart.
// - "One-tap chart trading" is a plain row inside the page's padding: at least 48 dp, the words
//   and the switch 16 apart, the title 16 (400) on a 24 dp line in the text colour, the app's v3
//   Switch (src/ui/Switch) in a 44 dp lane. Its caption is 12 on a 16 dp line in text 3, 4 under it.
// - "Defaults" is the page's heading: 18 (600) on a 28 dp line in the text colour, in sentence
//   case, 8 dp over the rest of its row; its caption 12 on 16 in text 3, 4 under it.
// - Each segment sits under a 1 dp rule in the line colour, 16 dp under it, its parts 12 apart; its
//   name 16 (600) on 24 in the text colour, its exchanges at the right in the sans face, 12 on 16
//   in text 3.
// - "Product" and "Quantity (…)" are captions, 12 on 16 in text 3, 4 dp over the control; the
//   product legend is the same caption, 4 dp under it.
// - The product choice is a Segmented at size 44 on the surface, stretched: a raised track, radius
//   6, 2 dp in, each code mono 14 on a 20 dp line.
// - The quantity is three separate, unfilled boxes 8 apart, each inside a 1 dp edge, radius 6: a
//   44 by 44 "−", the 88 by 44 number, mono 16 on 24 in the text colour, centred, and a 44 by 44
//   "+". The unit is 8 after them, in the mono face.
// Departures, each to keep what the screen already promised:
// - The chosen product takes the app's one selected-segment look (segmentInk in src/ui/Segmented:
//   accent soft fill, accent edge and word, 600), where the board lifts it onto the surface inside
//   the line, which read 1.07 to 1.28:1 on its track: the chosen product goes straight into a
//   one-tap MARKET order, with no review, so it must be told apart at 3:1.
// - The quantity's three boxes are edged in the edge colour, where the board draws the line
//   colour (1.2 to 1.3:1 on the surface): a control's edge holds 3:1 against the body.
// - A step that cannot go further ("−" at 1, "+" at 9,999) keeps its mark at full strength in text
//   3, where the board halves the whole box to 40% (the app dimmed the step to 40% too): no mark
//   fades under 4.5:1. A live step's mark is in the text colour, 3:1 or more from a dead one's.
// - The steps keep the app's "−" and "+" characters (20, 600), where the board draws 18 dp minus
//   and plus icons; no focus ring is drawn on the number, as on the other account fields.
// - The unit keeps 14 on a 20 dp line, where the board sets 13: no word on the screen shrinks from
//   what it was. Its colour is the board's text 2.
// - Each product segment stays a 44 dp target: the Segmented's 2 dp inset runs inside the target,
//   not around it, as the Account tab's choices do.
// - The switch is the app's v3 Switch in a 44 dp lane, where the board draws a 28 by 16 track.
// - The view-only reason is the app's ViewOnlyNote (src/market/components), the solid warning plate
//   the order ticket shows too, whose words keep 4.5:1 in both looks.
// - Paper's Mona Sans and Geist Mono are not bundled: the system face and the platform mono stand
//   in.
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
import { useCursorAtEnd } from '~/ui/cursorAtEnd'
import { segmentInk } from '~/ui/Segmented'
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

/** The switch row's least height (the board's 48). */
export const ROW_MIN_HEIGHT = 48
/** A product segment's least height: the Segmented at size 44, its inset inside. */
export const CHOICE_MIN_HEIGHT = 44
/** A step's side: Input's 44 dp minus and plus targets. */
export const STEP_SIZE = 44
/** The number's least height, and its width (the board's 88 by 44): four digits fit at font scale 1.3. */
export const QTY_MIN_HEIGHT = 44
export const QTY_WIDTH = 88

/** One-tap trading's colours for one look: literal copies of the board's values. */
export type OneTapLook = {
  /** The body's ground, behind the quantity's unfilled boxes. */
  surface: string
  /** The product track. */
  raised: string
  /** The rule over each segment. */
  line: string
  /** The edge of each of the quantity's three boxes. */
  edge: string
  /** The switch's title, "Defaults", a segment's name, the number, a live step's mark. */
  text: string
  /** The unit. */
  text2: string
  /** The captions, the fields' labels, the product legend, a segment's exchanges, and the mark of
   * a step at its end. */
  text3: string
}

// From the boards a709 and a719 (AccountPage, CaEY), each look's roles of these names (the
// Foundations page's colour tokens, src/ui/v3-tokens.ts).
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
 * A step's mark: the text colour, or text 3 at full strength once it cannot go further (no fade),
 * 3:1 or more apart.
 */
export const stepInk = (look: OneTapLook, enabled: boolean): string =>
  enabled ? look.text : look.text3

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
      <View testID="onetap-switch-group" style={styles.group}>
        <View testID="onetap-row" style={styles.switchRow}>
          <Text
            testID="onetap-row-title"
            style={[styles.switchTitle, styles.fill, { color: look.text }]}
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
        <Text testID="pref-chart-onetap-caption" style={[styles.line, { color: look.text3 }]}>
          {ONE_TAP_SCREEN_COPY.oneTapCaption}
        </Text>
        <ViewOnlyNote />
      </View>

      <View testID="onetap-defaults-group" style={styles.group}>
        <Text testID="onetap-defaults-label" style={[styles.heading, { color: look.text }]}>
          {ONE_TAP_SCREEN_COPY.defaults}
        </Text>
        <Text testID="onetap-defaults-caption" style={[styles.line, { color: look.text3 }]}>
          {ONE_TAP_SCREEN_COPY.defaultsCaption}
        </Text>
      </View>
      {segments.map((seg) => (
        <SegmentDefaults key={seg.id} seg={seg} look={look} scheme={scheme} />
      ))}
    </ScrollView>
  )
}

/** One segment: its product, two choices, and its quantity, typed or stepped. */
function SegmentDefaults({
  seg,
  look,
  scheme,
}: {
  seg: OneTapSegmentInfo
  look: OneTapLook
  scheme: Scheme
}) {
  const mine = usePrefs((p) => p.oneTapDefaults[seg.id])
  const setPrefs = usePrefs((p) => p.setPrefs)
  const key = testKey(seg.id)
  const [text, setText] = useState(String(mine.qty))
  const cursor = useCursorAtEnd(text)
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
          style={[styles.segName, styles.fill, { color: look.text }]}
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
          scheme={scheme}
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
        <View testID={`onetap-${key}-qty-row`} style={styles.qtyRow}>
          <View testID={`onetap-${key}-qty-box`} style={styles.qtyBox}>
            <Step
              testID={`onetap-${key}-dec`}
              label="−"
              hint={shares ? 'One share less' : 'One lot less'}
              disabled={mine.qty <= 1}
              look={look}
              onPress={() => put(mine.qty - 1)}
            />
            <TextInput
              testID={`onetap-${key}-qty`}
              accessibilityLabel={`${seg.label} quantity in ${shares ? 'shares' : 'lots'}`}
              value={text}
              ref={cursor.ref}
              onFocus={cursor.onFocus}
              onChangeText={typed}
              onBlur={() => setText(String(usePrefs.getState().oneTapDefaults[seg.id].qty))}
              keyboardType="number-pad"
              maxLength={String(MAX_ONE_TAP_QTY).length}
              maxFontSizeMultiplier={MAX_SCALE}
              style={[styles.qtyInput, { color: look.text, borderColor: look.edge }]}
            />
            <Step
              testID={`onetap-${key}-inc`}
              label="+"
              hint={shares ? 'One share more' : 'One lot more'}
              disabled={mine.qty >= MAX_ONE_TAP_QTY}
              look={look}
              onPress={() => put(mine.qty + 1)}
            />
          </View>
          <Text
            testID={`onetap-${key}-unit`}
            maxFontSizeMultiplier={MAX_SCALE}
            numberOfLines={1}
            style={[styles.unit, { color: look.text2 }]}
          >
            {unit}
          </Text>
        </View>
      </FieldBlock>
    </View>
  )
}

/**
 * A field: its caption over the control (the caption is not read out: the control carries its own
 * name), and its legend under it, 4 apart.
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
    <View testID={testID} style={styles.field}>
      <Text
        testID={`${testID}-label`}
        importantForAccessibility="no"
        style={[styles.line, { color: look.text3 }]}
      >
        {label}
      </Text>
      {children}
      {hint ? (
        <Text testID={`${testID}-hint`} style={[styles.line, { color: look.text3 }]}>
          {hint}
        </Text>
      ) : null}
    </View>
  )
}

type Choice = { id: string; label: string; on: boolean; onPress: () => void }

/**
 * A stretched Segmented at size 44 whose segments take presses, the chosen one in the app's
 * selected-segment look (segmentInk). A screen reader hears a radio group named by `label`, each
 * choice a radio, checked when chosen.
 */
function Choices({
  testID,
  label,
  look,
  scheme,
  items,
}: {
  testID: string
  label: string
  look: OneTapLook
  scheme: Scheme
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
        const ink = segmentInk(scheme, s.on)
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
              style={[styles.plate, { backgroundColor: ink.fill, borderColor: ink.edge }]}
            >
              <Text
                testID={`${s.id}-text`}
                style={[styles.choiceText, { color: ink.text, fontWeight: ink.weight }]}
              >
                {s.label}
              </Text>
            </View>
          </Pressable>
        )
      })}
    </View>
  )
}

/** The minus or plus: its own unfilled 44 dp box inside a 1 dp edge, a 44 dp target. */
function Step(p: {
  testID: string
  label: string
  hint: string
  disabled: boolean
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
      style={[styles.step, { borderColor: p.look.edge }]}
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
  // the body on the surface, 16 dp in, its blocks 16 apart
  body: { padding: 16, gap: 16 },
  // a block's lines 4 apart
  group: { gap: 4 },
  fill: { flex: 1 },
  // a plain row inside the page's padding: at least 48, the words and the switch 16 apart
  switchRow: {
    minHeight: ROW_MIN_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
  },
  // the switch's 44 dp lane (the platform's switch is wider than 44 on iOS: the lane grows to it)
  switchLane: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  // the switch row's title: 16 on a 24 dp line, 400
  switchTitle: { fontSize: 16, lineHeight: 24, fontWeight: '400' },
  // a caption, a field's label and its legend: 12 on a 16 dp line
  line: { fontSize: 12, lineHeight: 16 },
  // the page's heading: 18 on a 28 dp line, 600, 8 dp over the rest of its row
  heading: { fontSize: 18, lineHeight: 28, fontWeight: '600', paddingTop: 8 },
  // a segment: under a 1 dp rule, 16 dp below it, its head and fields 12 apart
  segment: { gap: 12, paddingTop: 16, borderTopWidth: 1 },
  segHead: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  // a segment's name: 16 on a 24 dp line, 600
  segName: { fontSize: 16, lineHeight: 24, fontWeight: '600' },
  // the exchanges: the sans face, 12 on a 16 dp line
  exchanges: { fontSize: 12, lineHeight: 16 },
  // a field: its label 4 dp over the control, its legend 4 under it
  field: { gap: 4 },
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
  choiceText: { fontFamily: MONO_FONT, fontSize: 14, lineHeight: 20 },
  // the stepper's boxes, then the unit, 8 apart
  qtyRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  qtyBox: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  // each box unfilled inside a 1 dp edge, radius 6 (a 44 dp target, the edge inside it)
  step: {
    width: STEP_SIZE,
    height: STEP_SIZE,
    borderWidth: 1,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepText: { fontSize: 20, fontWeight: '600' },
  // a fixed width: react-native-web stretches an input with none, and four digits fit at 1.3
  qtyInput: {
    width: QTY_WIDTH,
    minHeight: QTY_MIN_HEIGHT,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 0,
    textAlign: 'center',
    fontFamily: MONO_FONT,
    fontSize: 16,
    lineHeight: 24,
    fontVariant: ['tabular-nums'],
  },
  // the unit: mono 14 on a 20 dp line (the board's 13: see above)
  unit: { flexShrink: 1, fontFamily: MONO_FONT, fontSize: 14, lineHeight: 20 },
})
