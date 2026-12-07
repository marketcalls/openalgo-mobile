// Account > One-tap trading (owner, 2026-11-28: "let the user sets the default like in /trading may
// be in a seperate page"). The chart's one-tap switch, off by default, and per segment the broker
// trades the product a one-tap order goes in and the quantity the chart's BUY and SELL send:
// shares on equity, lots on a derivative exchange. The web terminal's One-Click keeps one product and one
// lots chip (frontend/src/lib/trading/terminal.ts setProduct, setQty at c8b2896). Kept with the
// other settings on the phone (oa.prefs.v1): never in a backup or the secure store. The keyboard
// never covers the quantity being typed (ux-bar T12-13, as Arbitrage's trade sheet, ARB-T1). A
// view-only phone cannot place a one-tap order, so its switch is disabled, with the reason.
import { useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { productOf } from '~/core/capabilities/gates'
import { type OneTapSegment, usePrefs } from '~/core/config/prefs'
import { useConnection } from '~/core/services/connection'
import { useServices } from '~/core/services/services'
import { brokerCaps } from '~/market/brokers/seed'
import { Field, Segments } from '~/market/components/OrderFields'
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
import { useTheme } from '~/ui/theme'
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

export function OneTapScreen() {
  const s = useServices()
  const conn = useConnection()
  const on = usePrefs((p) => p.chartOneTap)
  const setPrefs = usePrefs((p) => p.setPrefs)
  const viewOnly = useViewOnly()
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
      style={end}
      contentContainerStyle={[styles.body, { paddingBottom: 16 + insets.bottom }]}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
    >
      <ScreenHeader title={ONE_TAP_SCREEN_COPY.title} />
      <View style={styles.group}>
        <View style={styles.rowBetween}>
          <Text style={styles.fill}>{ONE_TAP_SCREEN_COPY.oneTap}</Text>
          <Switch
            testID="pref-chart-onetap"
            accessibilityLabel={ONE_TAP_SCREEN_COPY.oneTap}
            value={on}
            disabled={viewOnly}
            onValueChange={(v) => void setOneTap(v)}
          />
        </View>
        <Text variant="caption" tone="muted" testID="pref-chart-onetap-caption">
          {ONE_TAP_SCREEN_COPY.oneTapCaption}
        </Text>
        <ViewOnlyNote />
      </View>

      <View style={styles.group}>
        <Text variant="heading">{ONE_TAP_SCREEN_COPY.defaults}</Text>
        <Text variant="caption" tone="muted" testID="onetap-defaults-caption">
          {ONE_TAP_SCREEN_COPY.defaultsCaption}
        </Text>
      </View>
      {segments.map((seg) => (
        <SegmentDefaults key={seg.id} seg={seg} />
      ))}
    </ScrollView>
  )
}

/** One segment: its product, two choices, and its quantity, typed or stepped. */
function SegmentDefaults({ seg }: { seg: OneTapSegmentInfo }) {
  const { c } = useTheme()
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
    <View testID={`onetap-${key}`} style={[styles.segment, { borderTopColor: c.border }]}>
      <View style={styles.segHead}>
        <Text variant="heading" maxFontSizeMultiplier={MAX_SCALE} style={styles.fill}>
          {seg.label}
        </Text>
        <Text variant="caption" tone="muted" maxFontSizeMultiplier={MAX_SCALE}>
          {seg.exchanges.join(' · ')}
        </Text>
      </View>
      <Segments
        label="Product"
        minHeight={44}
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
      <Text variant="caption" tone="muted">
        {shares ? ONE_TAP_SCREEN_COPY.equityProducts : ONE_TAP_SCREEN_COPY.derivativeProducts}
      </Text>
      <Field label={shares ? 'Quantity (shares)' : 'Quantity (lots)'}>
        <View style={styles.qtyRow}>
          <Step
            testID={`onetap-${key}-dec`}
            label="−"
            hint={shares ? 'One share less' : 'One lot less'}
            disabled={mine.qty <= 1}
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
            style={[styles.qtyInput, { color: c.foreground, borderColor: c.border }]}
          />
          <Step
            testID={`onetap-${key}-inc`}
            label="+"
            hint={shares ? 'One share more' : 'One lot more'}
            disabled={mine.qty >= MAX_ONE_TAP_QTY}
            onPress={() => put(mine.qty + 1)}
          />
          <Text
            testID={`onetap-${key}-unit`}
            variant="mono"
            maxFontSizeMultiplier={MAX_SCALE}
            numberOfLines={1}
            style={styles.unit}
          >
            {unit}
          </Text>
        </View>
      </Field>
    </View>
  )
}

function Step(p: {
  testID: string
  label: string
  hint: string
  disabled: boolean
  onPress(): void
}) {
  const { c } = useTheme()
  return (
    <Pressable
      testID={p.testID}
      accessibilityRole="button"
      accessibilityLabel={p.hint}
      accessibilityState={{ disabled: p.disabled }}
      disabled={p.disabled}
      onPress={p.onPress}
      style={[styles.step, { borderColor: c.border }, p.disabled && styles.off]}
    >
      <Text maxFontSizeMultiplier={MAX_SCALE} style={styles.stepText}>
        {p.label}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 16 },
  group: { gap: 8 },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  fill: { flex: 1 },
  segment: { gap: 10, paddingTop: 16, borderTopWidth: StyleSheet.hairlineWidth },
  segHead: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  qtyRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  step: {
    width: 44,
    height: 44,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepText: { fontSize: 20, fontWeight: '600' },
  off: { opacity: 0.4 },
  // a fixed width: react-native-web stretches an input with none, and four digits fit at 1.3
  qtyInput: {
    width: 88,
    minHeight: 44,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    paddingHorizontal: 8,
    textAlign: 'center',
    fontSize: 16,
    fontVariant: ['tabular-nums'],
  },
  unit: { flexShrink: 1 },
})
