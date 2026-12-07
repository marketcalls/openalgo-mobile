// The GTT ticket's edit step (design 17.3): the type (a SINGLE trigger, or an OCO's stop-loss and
// target), the side, the quantity (lots on a derivative), each trigger and limit price snapped to
// the tick when its field is left, the LTP, and what stops the GTT going to review. A mistake shows
// under its own field, once that field has been left or Review pressed: an untouched form shows
// none. Waiting for the last price is a status, shown by the LTP. Review stays pressable while
// there are mistakes (it shows them) and is disabled only when nothing may be sent (the broker is
// blocked, or the phone is view only, whose reason shows over it). A modify keeps the GTT's own
// type, side and product: a modify replaces the GTT, and they are not its to change.
import { type ReactNode, useState } from 'react'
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
import { SemiAutoBlockedBanner } from '~/market/components/SessionBanners'
import { ViewOnlyNote } from '~/market/components/ViewOnlyNote'
import type { GttType } from '~/market/gtt/schemas'
import { type GttIssue, type GttTicketState, gttProduct } from '~/market/gtt/ticket'
import type { InstrumentMeta } from '~/market/instruments/meta'
import { fmtTick } from '~/market/instruments/tick'
import { Button } from '~/ui/Button'
import { fmtQty } from '~/ui/format'
import { Text } from '~/ui/Text'

type PriceKey = 'trigger' | 'price' | 'slTrigger' | 'slPrice' | 'tgTrigger' | 'tgPrice'
/** A field a mistake shows under. */
type FieldKey = 'qty' | PriceKey
type OcoKey = 'slTrigger' | 'slPrice' | 'tgTrigger' | 'tgPrice'

/** An OCO price not yet entered, under its own field. */
const OCO_MISSING: Record<OcoKey, string> = {
  slTrigger: 'Enter the stop-loss trigger.',
  slPrice: 'Enter the stop-loss limit price.',
  tgTrigger: 'Enter the target trigger.',
  tgPrice: 'Enter the target limit price.',
}

const entered = (n: number | undefined) => n !== undefined && Number.isFinite(n) && n > 0

/**
 * Each mistake under the field it is about, and the LTP's own note: waiting for the last price
 * (a status, muted) or an OCO whose triggers do not hold the LTP between them.
 */
function placeMistakes(
  issues: { issue: GttIssue; text: string }[],
  t: GttTicketState,
): { fields: Partial<Record<FieldKey, string>>; ltp: { text: string; status: boolean } | null } {
  const fields: Partial<Record<FieldKey, string>> = {}
  let ltp: { text: string; status: boolean } | null = null
  for (const { issue, text } of issues) {
    switch (issue) {
      case 'qty':
      case 'over_freeze':
        fields.qty = text
        break
      case 'trigger_missing':
      case 'trigger_at_ltp':
        fields.trigger = text
        break
      case 'price_missing':
        fields.price = text
        break
      case 'oco_missing':
        for (const k of Object.keys(OCO_MISSING) as OcoKey[]) {
          if (!entered(t[k])) fields[k] = OCO_MISSING[k]
        }
        break
      case 'oco_order':
        fields.tgTrigger = text
        break
      case 'oco_ltp':
        ltp = { text, status: false }
        break
      case 'ltp_unknown':
        ltp = { text, status: true }
        break
      default:
        break
    }
  }
  return { fields, ltp }
}

const TYPES: { type: GttType; label: string }[] = [
  { type: 'SINGLE', label: 'Single' },
  { type: 'OCO', label: 'OCO' },
]

/** The price fields of each type, by their testID and label. */
const FIELDS: Record<GttType, { key: PriceKey; id: string; label: string }[]> = {
  SINGLE: [
    { key: 'trigger', id: 'gtt-trigger', label: 'Trigger price' },
    { key: 'price', id: 'gtt-price', label: 'Limit price' },
  ],
  OCO: [
    { key: 'slTrigger', id: 'gtt-sl-trigger', label: 'Stop-loss trigger' },
    { key: 'slPrice', id: 'gtt-sl-price', label: 'Stop-loss limit price' },
    { key: 'tgTrigger', id: 'gtt-tg-trigger', label: 'Target trigger' },
    { key: 'tgPrice', id: 'gtt-tg-price', label: 'Target limit price' },
  ],
}

export function GttForm(p: {
  ticket: GttTicketState
  meta: InstrumentMeta
  ltp: number | undefined
  issues: { issue: GttIssue; text: string }[]
  /** A modify: the type, side and product are the GTT's own. */
  fixed: boolean
  /** Why the last send did not go through. */
  error?: string
  /** The server's reason when Semi-Auto mode refused the last send. */
  semiAuto?: string
  /** Something may be sent: the broker is not blocked and the phone is not view only. */
  canWrite: boolean
  onChange: (patch: Partial<GttTicketState>) => void
  /** Called only for a form with no mistakes; with mistakes, Review shows them instead. */
  onReview: () => void
}) {
  const { ticket: t, meta } = p
  const [qty, setQty] = useState(() => fieldText(t.qty))
  const qtyValid = Number.isInteger(t.qty) && t.qty >= 1
  /** The fields left at least once, and whether Review has been pressed: what shows mistakes. */
  const [left, setLeft] = useState<ReadonlySet<FieldKey>>(() => new Set())
  const [reviewed, setReviewed] = useState(false)
  const leave = (k: FieldKey) => setLeft((s) => (s.has(k) ? s : new Set([...s, k])))
  const placed = placeMistakes(p.issues, t)
  const mistake = (k: FieldKey) => (reviewed || left.has(k) ? placed.fields[k] : undefined)
  const ltpNote =
    placed.ltp &&
    (placed.ltp.status || reviewed || (left.has('slTrigger') && left.has('tgTrigger')))
      ? placed.ltp
      : null

  return (
    <View style={styles.form}>
      {p.fixed ? (
        <Text tone="muted">
          {`${t.action} · ${t.type === 'OCO' ? 'OCO' : 'Single'} · ${t.product ?? gttProduct(t.exchange)}`}
        </Text>
      ) : (
        <>
          <Segments
            label="Type"
            items={TYPES.map(({ type, label }) => ({
              id: `gtt-type-${type}`,
              label,
              on: t.type === type,
              onPress: () => p.onChange({ type }),
            }))}
          />
          <Segments
            label="Side"
            items={(['BUY', 'SELL'] as const).map((side) => ({
              id: `gtt-side-${side.toLowerCase()}`,
              label: side,
              on: t.action === side,
              side,
              onPress: () => p.onChange({ action: side }),
            }))}
          />
        </>
      )}

      <FieldGroup field="qty" mistake={mistake('qty')} errorId="gtt-qty-error">
        <Field label={meta.lots ? 'Lots' : 'Quantity'}>
          <Input
            testID="gtt-qty"
            value={qty}
            keyboardType="number-pad"
            onChangeText={(s) => {
              setQty(s)
              p.onChange({ qty: qtyOf(s) })
            }}
            onBlur={() => leave('qty')}
          />
          {meta.lots && qtyValid ? (
            <Text variant="caption" tone="muted">
              {`${fmtQty(t.qty)} × ${fmtQty(meta.lotsize)} = ${fmtQty(t.qty * meta.lotsize)}`}
            </Text>
          ) : null}
        </Field>
      </FieldGroup>

      {FIELDS[t.type].map((f) => (
        <FieldGroup key={f.key} field={f.key} mistake={mistake(f.key)} errorId={`${f.id}-error`}>
          <PriceField
            testID={f.id}
            label={f.label}
            value={t[f.key]}
            meta={meta}
            onChange={(n) => p.onChange({ [f.key]: n })}
            onLeave={() => leave(f.key)}
          />
        </FieldGroup>
      ))}

      <View style={styles.ltp}>
        <Text variant="mono" tone="muted" testID="gtt-ltp">
          {`LTP ${p.ltp === undefined ? '--' : fmtTick(p.ltp, meta.tick, p.ltp)}`}
        </Text>
        {ltpNote ? (
          <Text testID="gtt-ltp-note" tone={ltpNote.status ? 'muted' : 'loss'}>
            {ltpNote.text}
          </Text>
        ) : null}
      </View>
      {p.error ? (
        <Text testID="gtt-error" tone="loss">
          {p.error}
        </Text>
      ) : null}
      {p.semiAuto ? <SemiAutoBlockedBanner message={p.semiAuto} /> : null}

      <ViewOnlyNote />
      <Button
        testID="gtt-review"
        title="Review GTT"
        disabled={!p.canWrite}
        onPress={() => {
          setReviewed(true)
          if (p.issues.length === 0) p.onReview()
        }}
      />
    </View>
  )
}

/** A field and, under it, its mistake once it shows. */
function FieldGroup(p: {
  field: FieldKey
  mistake: string | undefined
  errorId: string
  children: ReactNode
}) {
  return (
    <View testID={`gtt-field-${p.field}`} style={styles.group}>
      {p.children}
      {p.mistake ? (
        <Text testID={p.errorId} tone="loss" variant="caption" style={styles.mistake}>
          {p.mistake}
        </Text>
      ) : null}
    </View>
  )
}

/** A trigger or limit price, snapped to the tick when the field is left. */
function PriceField(p: {
  testID: string
  label: string
  value: number | undefined
  meta: InstrumentMeta
  onChange: (n: number | undefined) => void
  onLeave: () => void
}) {
  const [text, setText] = useState(() => fieldText(p.value))
  return (
    <Field label={p.label}>
      <Input
        testID={p.testID}
        value={text}
        keyboardType="decimal-pad"
        onChangeText={(s) => {
          setText(s)
          p.onChange(numberOf(s))
        }}
        onBlur={() => {
          const n = snapPrice(p.value, p.meta)
          setText(fieldText(n))
          p.onChange(n)
          p.onLeave()
        }}
      />
    </Field>
  )
}

const styles = StyleSheet.create({
  form: { gap: 14 },
  group: { gap: 4 },
  mistake: { fontSize: 13 },
  ltp: { gap: 4 },
})
