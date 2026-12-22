// The ticket's edit step (design 7.10): side, product, price type, quantity (lots on a
// derivative), price and trigger snapped to the tick when the field is left, the LTP, the margin
// the order requires beside what the funds have available, and what stops the order going to
// review. Review names the side, in its colour. Where the server serves GTT for this contract, the
// GTT ticket opens over this one for the same side and quantity (design 17.3), so its Back returns
// here. A view-only phone has Review and Create GTT disabled, with the reason over them.
//
// The look is the Paper board "Order ticket / Live light" and "/ Live dark" (file "OpenAlgo Mobile
// v3"): the side choice filled in its side's colour (buy blue, sell orange), the product and type
// as a track with the chosen segment marked, inputs on the raised ground with an edge, the margin
// box on the canvas. Only the look changes here; the handlers, the labels and the testIDs stay.
// Departure: the board lifts the chosen product and type as a white segment inside a hairline,
// which read 1.08:1 on the raised track, so MIS and CNC, MARKET and LIMIT barely differed; they
// take the shared segmented look (src/ui/Segmented), the v3 rule for a selected choice.
import { type Href, useRouter } from 'expo-router'
import { type ReactNode, useEffect, useState } from 'react'
import { Platform, Pressable, StyleSheet, TextInput, type TextInputProps, View } from 'react-native'
import { fieldText, numberOf, qtyOf, snapPrice } from '~/market/components/OrderFields'
import { ViewOnlyNote } from '~/market/components/ViewOnlyNote'
import { useGttSupport } from '~/market/gtt/queries'
import { productOptionsFor } from '~/market/instruments/exchanges'
import type { InstrumentMeta } from '~/market/instruments/meta'
import { fmtTick } from '~/market/instruments/tick'
import { gttHref } from '~/market/links'
import { priceAtLtp, type TicketIssue, type TicketState, ticketUnits } from '~/market/orders/ticket'
import { useViewOnly } from '~/market/tradeAccess'
import { PRICE_TYPES, type PriceType } from '~/market/types'
import { Button } from '~/ui/Button'
import { useCursorAtEnd } from '~/ui/cursorAtEnd'
import { fmtPrice, fmtQty } from '~/ui/format'
import { segmentInk } from '~/ui/Segmented'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'

/** Why a CNC sell's margin is 0: it is no mistake. */
export const CNC_SELL_MARGIN = 'A CNC sell delivers shares you hold, so it needs no margin.'

/** C9: LIMIT and SL carry a price, SL and SL-M a trigger. */
const showsPrice = (pt: PriceType) => pt === 'LIMIT' || pt === 'SL'
const showsTrigger = (pt: PriceType) => pt === 'SL' || pt === 'SL-M'

// The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in.
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/**
 * The colours of the ticket form for one look (Paper "Order ticket / Live light" and "/ Live
 * dark"), drawn from the v3 tokens: the canvas the margin box sits on, the raised input ground,
 * the edge and hairline, the three text tones, and the side colours (buy blue, sell orange) with
 * the text that sits on them.
 */
export function ticketFormLook(scheme: Scheme) {
  const r = tokens.roles[scheme]
  const trade = tokens.trade[scheme]
  return {
    canvas: r.canvas,
    raised: r.raised,
    edge: r.edge,
    line: r.line,
    text: r.text,
    text2: r.text2,
    text3: r.text3,
    buy: trade.buy,
    sell: trade.sell,
    onFill: trade.onBuy,
    loss: trade.loss,
  }
}

type Choice = { id: string; label: string; on: boolean; onPress: () => void; side?: 'BUY' | 'SELL' }

/** A field's label above its control, in the v3 caption: small, medium, spaced capitals. */
function V3Field({ label, children }: { label: string; children: ReactNode }) {
  const { scheme } = useTheme()
  return (
    <View style={styles.field}>
      <Text
        variant="caption"
        importantForAccessibility="no"
        style={[styles.caption, { color: ticketFormLook(scheme).text3 }]}
      >
        {label}
      </Text>
      {children}
    </View>
  )
}

/**
 * The side's choice: two filled segments, the chosen one in its side's colour with the on-fill
 * text, the other on a hairline edge. Other choices (product, type) are a track with the chosen
 * segment in the shared segmented look, the others bare on it.
 */
function Choices({
  label,
  items,
  side = false,
}: {
  label: string
  items: Choice[]
  side?: boolean
}) {
  const { scheme } = useTheme()
  const v = ticketFormLook(scheme)
  return (
    <V3Field label={label}>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
        style={side ? styles.sideRow : [styles.track, { backgroundColor: v.raised }]}
      >
        {items.map((s) => {
          if (side) {
            const fill = s.side === 'SELL' ? v.sell : v.buy
            return (
              <Pressable
                key={s.id}
                testID={s.id}
                accessibilityRole="radio"
                accessibilityState={{ selected: s.on, checked: s.on }}
                onPress={s.onPress}
                style={[
                  styles.sideSeg,
                  {
                    backgroundColor: s.on ? fill : 'transparent',
                    borderColor: s.on ? fill : v.edge,
                  },
                ]}
              >
                <Text
                  style={[styles.choiceText, styles.sideText, { color: s.on ? v.onFill : v.text2 }]}
                >
                  {s.label}
                </Text>
              </Pressable>
            )
          }
          const ink = segmentInk(scheme, s.on)
          return (
            <Pressable
              key={s.id}
              testID={s.id}
              accessibilityRole="radio"
              accessibilityState={{ selected: s.on, checked: s.on }}
              onPress={s.onPress}
              style={[styles.trackSeg, { backgroundColor: ink.fill, borderColor: ink.edge }]}
            >
              <Text style={[styles.choiceText, { color: ink.text, fontWeight: ink.weight }]}>
                {s.label}
              </Text>
            </Pressable>
          )
        })}
      </View>
    </V3Field>
  )
}

/** The number field: the raised ground with an edge, the value right-aligned, an optional ₹. */
function V3Input({
  label,
  prefix = false,
  onFocus,
  ...rest
}: TextInputProps & { label: string; prefix?: boolean }) {
  const cursor = useCursorAtEnd(rest.value, onFocus)
  const { scheme } = useTheme()
  const v = ticketFormLook(scheme)
  return (
    <View style={[styles.inputBox, { backgroundColor: v.raised, borderColor: v.edge }]}>
      {prefix ? (
        <Text style={[styles.prefix, { color: v.text3 }]} importantForAccessibility="no">
          ₹
        </Text>
      ) : null}
      <TextInput
        accessibilityLabel={label}
        {...rest}
        ref={cursor.ref}
        onFocus={cursor.onFocus}
        placeholderTextColor={v.text3}
        style={[styles.input, { color: v.text }]}
      />
    </View>
  )
}

export function TicketForm(p: {
  ticket: TicketState
  meta: InstrumentMeta
  ltp: number | undefined
  issues: { issue: TicketIssue; text: string }[]
  /** "Sent as {n} orders (freeze limit {freeze})" when the order goes out split. */
  splitNote: string | null
  margin: number | null
  /** The funds' available cash; null while it cannot be read. */
  available: number | null
  /** Why the last send did not go through. */
  error?: string
  canReview: boolean
  /**
   * The ticket opened on LIMIT before any LTP was known: the first quote fills the price, on the
   * tick. The screen turns it off once a price is filled or typed (any `price` patch).
   */
  fillPrice: boolean
  onChange: (patch: Partial<TicketState>) => void
  onReview: () => void
}) {
  const { ticket: t, meta } = p
  const router = useRouter()
  const viewOnly = useViewOnly()
  const gtt = useGttSupport(t.exchange)
  const { scheme } = useTheme()
  const v = ticketFormLook(scheme)
  const [qty, setQty] = useState(() => fieldText(t.qty))
  const [price, setPrice] = useState(() => fieldText(t.price))
  const [trigger, setTrigger] = useState(() => fieldText(t.trigger))
  const qtyValid = Number.isInteger(t.qty) && t.qty >= 1

  const snapped = (field: 'price' | 'trigger', set: (s: string) => void) => () => {
    const n = snapPrice(t[field], meta)
    set(fieldText(n))
    // a focus that typed nothing changes nothing (and leaves the first quote to fill the price)
    if (n !== t[field]) p.onChange({ [field]: n })
  }

  const { fillPrice, ltp, onChange } = p
  useEffect(() => {
    if (!fillPrice) return
    const at = priceAtLtp(ltp, meta)
    if (at === undefined) return
    setPrice(fieldText(at))
    onChange({ price: at })
  }, [fillPrice, ltp, meta, onChange])

  return (
    <View style={styles.form}>
      <Choices
        side
        label="Side"
        items={(['BUY', 'SELL'] as const).map((side) => ({
          id: `ticket-side-${side.toLowerCase()}`,
          label: side,
          on: t.action === side,
          side,
          onPress: () => p.onChange({ action: side }),
        }))}
      />
      <Choices
        label="Product"
        items={productOptionsFor(t.exchange).map((product) => ({
          id: `ticket-product-${product}`,
          label: product,
          on: t.product === product,
          onPress: () => p.onChange({ product }),
        }))}
      />
      <Choices
        label="Type"
        items={PRICE_TYPES.map((pricetype) => ({
          id: `ticket-type-${pricetype}`,
          label: pricetype,
          on: t.pricetype === pricetype,
          onPress: () => p.onChange({ pricetype }),
        }))}
      />

      <View style={styles.row}>
        <View style={styles.half}>
          <V3Field label={meta.lots ? 'Lots' : 'Quantity'}>
            <V3Input
              label={meta.lots ? 'Lots' : 'Quantity'}
              testID="ticket-qty"
              value={qty}
              keyboardType="number-pad"
              onChangeText={(s) => {
                setQty(s)
                p.onChange({ qty: qtyOf(s) })
              }}
            />
            {meta.lots && qtyValid ? (
              <Text variant="caption" tone="muted" testID="ticket-qty-units" style={styles.units}>
                {`${fmtQty(t.qty)} × ${fmtQty(meta.lotsize)} = ${fmtQty(ticketUnits(t, meta))}`}
              </Text>
            ) : null}
          </V3Field>
        </View>
        <View style={styles.half}>
          {showsPrice(t.pricetype) ? (
            <V3Field label="Price">
              <V3Input
                label="Price"
                prefix
                testID="ticket-price"
                value={price}
                keyboardType="decimal-pad"
                onChangeText={(s) => {
                  setPrice(s)
                  p.onChange({ price: numberOf(s) })
                }}
                onBlur={snapped('price', setPrice)}
              />
            </V3Field>
          ) : null}
        </View>
      </View>
      {showsTrigger(t.pricetype) ? (
        <View style={styles.row}>
          <View style={styles.half}>
            <V3Field label="Trigger price">
              <V3Input
                label="Trigger price"
                prefix
                testID="ticket-trigger"
                value={trigger}
                keyboardType="decimal-pad"
                onChangeText={(s) => {
                  setTrigger(s)
                  p.onChange({ trigger: numberOf(s) })
                }}
                onBlur={snapped('trigger', setTrigger)}
              />
            </V3Field>
          </View>
          <View style={styles.half} />
        </View>
      ) : null}

      <Text testID="ticket-ltp" style={[styles.ltp, { color: v.text2 }]}>
        {`LTP ${p.ltp === undefined ? '--' : fmtTick(p.ltp, meta.tick, p.ltp)}`}
      </Text>
      <MarginLine ticket={t} margin={p.margin} available={p.available} />
      {p.splitNote ? (
        <Text testID="ticket-split-note" tone="muted">
          {p.splitNote}
        </Text>
      ) : null}
      {p.issues.map(({ issue, text }) => (
        <Text key={issue} testID={`ticket-issue-${issue}`} tone="loss">
          {text}
        </Text>
      ))}
      {p.error ? (
        <Text testID="ticket-error" tone="loss">
          {p.error}
        </Text>
      ) : null}

      <ViewOnlyNote />
      <Button
        testID="ticket-review"
        title={`Review ${t.action}`}
        variant={t.action === 'BUY' ? 'buy' : 'sell'}
        disabled={!p.canReview}
        onPress={p.onReview}
      />
      {gtt.state === 'yes' ? (
        <Button
          testID="ticket-gtt"
          title="Create GTT"
          variant="secondary"
          disabled={viewOnly}
          onPress={() =>
            router.push(
              gttHref({
                exchange: t.exchange,
                symbol: t.symbol,
                action: t.action,
                quantity: ticketUnits(t, meta),
              }) as Href,
            )
          }
        />
      ) : null}
    </View>
  )
}

/**
 * The margin the order requires (an estimate, `/margin`), beside the funds' available cash when
 * they could be read, and by how much it is more. A CNC sell's 0 says why; a 0 on any other order
 * does not apply, so it is not shown.
 */
function MarginLine(p: { ticket: TicketState; margin: number | null; available: number | null }) {
  const { scheme } = useTheme()
  const v = ticketFormLook(scheme)
  const { margin, available } = p
  if (margin === null) return null
  const cncSell = p.ticket.action === 'SELL' && p.ticket.product === 'CNC'
  if (margin === 0 && !cncSell) return null
  const short = available !== null && margin > available ? margin - available : 0
  return (
    <View style={[styles.margin, { backgroundColor: v.canvas, borderColor: v.line }]}>
      <Text testID="ticket-margin" style={[styles.marginRequired, { color: v.text }]}>
        {margin === 0 ? `Required ₹${fmtPrice(0)}` : `Required ≈ ₹${fmtPrice(margin)}`}
      </Text>
      {available !== null ? (
        <Text testID="ticket-available" style={[styles.marginAvailable, { color: v.text2 }]}>
          {`Available ₹${fmtPrice(available)}`}
        </Text>
      ) : null}
      {margin === 0 ? (
        <Text variant="caption" tone="muted" testID="ticket-margin-note">
          {CNC_SELL_MARGIN}
        </Text>
      ) : null}
      {short > 0 ? (
        <Text variant="caption" tone="loss" testID="ticket-shortfall">
          {`₹${fmtPrice(short)} more than available`}
        </Text>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  form: { gap: 16 },
  field: { gap: 6 },
  // Paper field label: 12px medium, 0.06em tracking, capitals.
  caption: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: 0.72,
    textTransform: 'uppercase',
  },
  choiceText: { fontFamily: MONO_FONT, fontSize: 14, lineHeight: 20 },
  // Paper side choice: two 44 px segments, 6 radius, 1 px border, filled when chosen.
  sideRow: { flexDirection: 'row', gap: 8 },
  sideSeg: {
    flex: 1,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 6,
    borderWidth: 1,
  },
  sideText: { fontWeight: '600' },
  // Paper track choice: 44 px track, 2 padding, 6 radius; segments 4 radius with a 1 px edge.
  track: {
    flexDirection: 'row',
    height: 44,
    padding: 2,
    borderRadius: 6,
  },
  trackSeg: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 4,
    borderWidth: 1,
  },
  row: { flexDirection: 'row', gap: 12 },
  half: { flex: 1, minWidth: 0 },
  units: { marginTop: 4 },
  // Paper input: 44 px, 6 radius, 1 px edge, 11 px inset, value at the right.
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 44,
    borderRadius: 6,
    borderWidth: 1,
    paddingHorizontal: 11,
  },
  prefix: { fontFamily: MONO_FONT, fontSize: 14, lineHeight: 20 },
  input: {
    flex: 1,
    minWidth: 0,
    padding: 0,
    textAlign: 'right',
    fontFamily: MONO_FONT,
    fontSize: 14,
    lineHeight: 20,
    fontVariant: ['tabular-nums'],
  },
  ltp: { fontFamily: MONO_FONT, fontSize: 12, lineHeight: 16 },
  // Paper margin box: canvas ground, hairline, 6 radius, 10 by 12 inset.
  margin: {
    gap: 2,
    borderWidth: 1,
    borderRadius: 6,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  marginRequired: { fontFamily: MONO_FONT, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  marginAvailable: { fontFamily: MONO_FONT, fontSize: 12, lineHeight: 16 },
})
