// The ticket's edit step (design 7.10): side, product, price type, quantity (lots on a
// derivative), price and trigger snapped to the tick when the field is left, the LTP, the margin
// the order requires beside what the funds have available, and what stops the order going to
// review. Review names the side, in its colour. Where the server serves GTT for this contract, the
// GTT ticket opens over this one for the same side and quantity (design 17.3), so its Back returns
// here. A view-only phone has Review and Create GTT disabled, with the reason over them.
import { type Href, useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import {
  Field,
  fieldText,
  Input,
  numberOf,
  qtyOf,
  Segments,
  snapPrice,
} from '~/market/components/OrderFields'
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
import { fmtPrice, fmtQty } from '~/ui/format'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'

/** Why a CNC sell's margin is 0: it is no mistake. */
export const CNC_SELL_MARGIN = 'A CNC sell delivers shares you hold, so it needs no margin.'

/** C9: LIMIT and SL carry a price, SL and SL-M a trigger. */
const showsPrice = (pt: PriceType) => pt === 'LIMIT' || pt === 'SL'
const showsTrigger = (pt: PriceType) => pt === 'SL' || pt === 'SL-M'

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
      <Segments
        label="Side"
        items={(['BUY', 'SELL'] as const).map((side) => ({
          id: `ticket-side-${side.toLowerCase()}`,
          label: side,
          on: t.action === side,
          side,
          onPress: () => p.onChange({ action: side }),
        }))}
      />
      <Segments
        label="Product"
        items={productOptionsFor(t.exchange).map((product) => ({
          id: `ticket-product-${product}`,
          label: product,
          on: t.product === product,
          onPress: () => p.onChange({ product }),
        }))}
      />
      <Segments
        label="Type"
        items={PRICE_TYPES.map((pricetype) => ({
          id: `ticket-type-${pricetype}`,
          label: pricetype,
          on: t.pricetype === pricetype,
          onPress: () => p.onChange({ pricetype }),
        }))}
      />

      <Field label={meta.lots ? 'Lots' : 'Quantity'}>
        <Input
          testID="ticket-qty"
          value={qty}
          keyboardType="number-pad"
          onChangeText={(s) => {
            setQty(s)
            p.onChange({ qty: qtyOf(s) })
          }}
        />
        {meta.lots && qtyValid ? (
          <Text variant="caption" tone="muted" testID="ticket-qty-units">
            {`${fmtQty(t.qty)} × ${fmtQty(meta.lotsize)} = ${fmtQty(ticketUnits(t, meta))}`}
          </Text>
        ) : null}
      </Field>

      {showsPrice(t.pricetype) ? (
        <Field label="Price">
          <Input
            testID="ticket-price"
            value={price}
            keyboardType="decimal-pad"
            onChangeText={(s) => {
              setPrice(s)
              p.onChange({ price: numberOf(s) })
            }}
            onBlur={snapped('price', setPrice)}
          />
        </Field>
      ) : null}
      {showsTrigger(t.pricetype) ? (
        <Field label="Trigger price">
          <Input
            testID="ticket-trigger"
            value={trigger}
            keyboardType="decimal-pad"
            onChangeText={(s) => {
              setTrigger(s)
              p.onChange({ trigger: numberOf(s) })
            }}
            onBlur={snapped('trigger', setTrigger)}
          />
        </Field>
      ) : null}

      <Text variant="mono" tone="muted" testID="ticket-ltp">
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
  const { c } = useTheme()
  const { margin, available } = p
  if (margin === null) return null
  const cncSell = p.ticket.action === 'SELL' && p.ticket.product === 'CNC'
  if (margin === 0 && !cncSell) return null
  const short = available !== null && margin > available ? margin - available : 0
  return (
    <View style={[styles.margin, { borderColor: c.border }]}>
      <View style={styles.marginRow}>
        <Text variant="mono" testID="ticket-margin">
          {margin === 0 ? `Required ₹${fmtPrice(0)}` : `Required ≈ ₹${fmtPrice(margin)}`}
        </Text>
        {available !== null ? (
          <Text variant="mono" tone="muted" testID="ticket-available">
            {`Available ₹${fmtPrice(available)}`}
          </Text>
        ) : null}
      </View>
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
  form: { gap: 14 },
  margin: { gap: 4, borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, padding: 12 },
  marginRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    columnGap: 12,
    rowGap: 4,
  },
})
