// The GTT ticket's edit step (design 17.3): the type (a SINGLE trigger, or an OCO's stop-loss and
// target), the side, the quantity (lots on a derivative), each trigger and limit price snapped to
// the tick when its field is left, the LTP, and what stops the GTT going to review. A mistake shows
// under its own field, once that field has been left or Review pressed: an untouched form shows
// none. Waiting for the last price is a status, shown by the LTP. Review stays pressable while
// there are mistakes (it shows them) and is disabled only when nothing may be sent (the broker is
// blocked, or the phone is view only, whose reason shows over it). A modify keeps the GTT's own
// type, side and product: a modify replaces the GTT, and they are not its to change.
//
// The look is the Paper board "GTT ticket / Live dark" and "/ Live light" (file "OpenAlgo Mobile
// v3", boards a6UO and a6UT): the type and side as v3 choices, the fields as v3 boxes in pairs, the
// LTP in mono, Review as the v3 primary button. Buy is v3 blue and sell v3 orange. Departure: the
// board lifts the chosen type onto a lighter segment inside a line, which read 1.08:1 (light) and
// 1.28:1 (dark) on the track; it takes the shared segmented look (src/ui/Segmented), the v3 rule
// for a selected choice.
import { type ReactNode, useState } from 'react'
import {
  Platform,
  Pressable,
  type StyleProp,
  StyleSheet,
  TextInput,
  type TextInputProps,
  View,
  type ViewStyle,
} from 'react-native'
import { fieldText, numberOf, qtyOf, snapPrice } from '~/market/components/OrderFields'
import { SemiAutoBlockedBanner } from '~/market/components/SessionBanners'
import { ViewOnlyNote } from '~/market/components/ViewOnlyNote'
import type { GttType } from '~/market/gtt/schemas'
import { type GttIssue, type GttTicketState, gttProduct } from '~/market/gtt/ticket'
import type { InstrumentMeta } from '~/market/instruments/meta'
import { fmtTick } from '~/market/instruments/tick'
import { Button } from '~/ui/Button'
import { useCursorAtEnd } from '~/ui/cursorAtEnd'
import { fmtQty } from '~/ui/format'
import { segmentInk } from '~/ui/Segmented'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'

// The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in.
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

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

/** The board's colours for the GTT ticket in one look: the Paper "GTT ticket" boards, by role. */
export function gttTicketLook(scheme: Scheme) {
  const r = tokens.roles[scheme]
  const trade = tokens.trade[scheme]
  const dark = scheme === 'dark'
  return {
    canvas: r.canvas,
    overlay: r.overlay,
    surface: r.surface,
    raised: r.raised,
    /**
     * The type track: the surface under the sheet in dark, the raised grey in light. The chosen
     * type on it is the shared segmented look (src/ui/Segmented).
     */
    track: dark ? r.surface : r.raised,
    line: r.line,
    lineStrong: r.lineStrong,
    edge: r.edge,
    text: r.text,
    text2: r.text2,
    text3: r.text3,
    ink: r.ink,
    onInk: r.onInk,
    buy: trade.buy,
    sell: trade.sell,
    onFill: trade.onBuy,
    loss: trade.loss,
  }
}

/** A field's caption above its control: small, medium, spaced capitals (the board's label). */
function V3Label({ children }: { children: string }) {
  const { scheme } = useTheme()
  return (
    <Text
      variant="caption"
      importantForAccessibility="no"
      style={[styles.label, { color: gttTicketLook(scheme).text3 }]}
    >
      {children}
    </Text>
  )
}

type Choice = { id: string; label: string; on: boolean; onPress: () => void; side?: 'BUY' | 'SELL' }

/**
 * A choice of a few. The type: a track with the chosen segment in the shared segmented look, the
 * other bare on it. The side: two boxes, the chosen one filled in its side's colour (buy blue,
 * sell orange) with the on-fill text, the other on a hairline edge.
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
  const v = gttTicketLook(scheme)
  return (
    <View style={styles.field}>
      <V3Label>{label}</V3Label>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
        style={side ? styles.sideRow : [styles.track, { backgroundColor: v.track }]}
      >
        {items.map((item) => {
          const fill = item.side === 'SELL' ? v.sell : v.buy
          const ink = segmentInk(scheme, item.on)
          return (
            <Pressable
              key={item.id}
              testID={item.id}
              accessibilityRole="radio"
              accessibilityState={{ selected: item.on, checked: item.on }}
              onPress={item.onPress}
              style={
                side
                  ? [
                      styles.side,
                      {
                        backgroundColor: item.on ? fill : 'transparent',
                        borderColor: item.on ? fill : v.edge,
                      },
                    ]
                  : [styles.seg, { backgroundColor: ink.fill, borderColor: ink.edge }]
              }
            >
              <Text
                variant={side ? 'mono' : 'body'}
                style={
                  side
                    ? [styles.sideText, { color: item.on ? v.onFill : v.text2 }]
                    : [styles.segText, { color: ink.text, fontWeight: ink.weight }]
                }
              >
                {item.label}
              </Text>
            </Pressable>
          )
        })}
      </View>
    </View>
  )
}

/** A box in the board's input look: raised, an edge hairline, the value in mono at the right. */
function V3Input({
  label,
  prefix,
  onFocus,
  ...p
}: TextInputProps & { label: string; prefix?: string }) {
  const cursor = useCursorAtEnd(p.value, onFocus)
  const { scheme } = useTheme()
  const v = gttTicketLook(scheme)
  return (
    <View style={styles.field}>
      <V3Label>{label}</V3Label>
      <View style={[styles.inputBox, { backgroundColor: v.raised, borderColor: v.edge }]}>
        {prefix ? (
          <Text variant="mono" style={[styles.prefix, { color: v.text3 }]}>
            {prefix}
          </Text>
        ) : null}
        <TextInput
          accessibilityLabel={label}
          {...p}
          ref={cursor.ref}
          onFocus={cursor.onFocus}
          placeholderTextColor={v.text3}
          style={[styles.inputText, { color: v.text }]}
        />
      </View>
    </View>
  )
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
  const { scheme } = useTheme()
  const v = gttTicketLook(scheme)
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
  // The price fields in pairs, as the board lays them out: trigger beside its limit price.
  const priceRows = chunkPairs(FIELDS[t.type])

  return (
    <View style={styles.form}>
      {p.fixed ? (
        <Text tone="muted">
          {`${t.action} · ${t.type === 'OCO' ? 'OCO' : 'Single'} · ${t.product ?? gttProduct(t.exchange)}`}
        </Text>
      ) : (
        <>
          <Choices
            label="Type"
            items={TYPES.map(({ type, label }) => ({
              id: `gtt-type-${type}`,
              label,
              on: t.type === type,
              onPress: () => p.onChange({ type }),
            }))}
          />
          <Choices
            label="Side"
            side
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

      <View style={styles.row}>
        <FieldGroup
          field="qty"
          mistake={mistake('qty')}
          errorId="gtt-qty-error"
          style={styles.cell}
        >
          <V3Input
            label={meta.lots ? 'Lots' : 'Quantity'}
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
        </FieldGroup>
        <View style={styles.cell} />
      </View>

      {priceRows.map((pair) => (
        <View key={pair.map((f) => f.key).join('-')} style={styles.row}>
          {pair.map((f) => (
            <FieldGroup
              key={f.key}
              field={f.key}
              mistake={mistake(f.key)}
              errorId={`${f.id}-error`}
              style={styles.cell}
            >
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
        </View>
      ))}

      <View style={styles.ltp}>
        <Text variant="mono" testID="gtt-ltp" style={[styles.ltpText, { color: v.text2 }]}>
          {`LTP ${p.ltp === undefined ? '--' : fmtTick(p.ltp, meta.tick, p.ltp)}`}
        </Text>
        {ltpNote ? (
          <Text
            testID="gtt-ltp-note"
            tone={ltpNote.status ? 'muted' : 'loss'}
            style={styles.ltpNote}
          >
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
      <View style={styles.review}>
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
    </View>
  )
}

/** The fields in pairs: a SINGLE's trigger and limit price, an OCO's stop-loss and target pairs. */
function chunkPairs<T>(items: T[]): T[][] {
  const rows: T[][] = []
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2))
  return rows
}

/** A field and, under it, its mistake once it shows. */
function FieldGroup(p: {
  field: FieldKey
  mistake: string | undefined
  errorId: string
  style?: StyleProp<ViewStyle>
  children: ReactNode
}) {
  return (
    <View testID={`gtt-field-${p.field}`} style={[styles.group, p.style]}>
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
    <V3Input
      testID={p.testID}
      label={p.label}
      prefix="₹"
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
  )
}

const styles = StyleSheet.create({
  form: { gap: 16 },
  row: { flexDirection: 'row', gap: 12 },
  cell: { flex: 1, minWidth: 0 },
  group: { gap: 4 },
  field: { gap: 6 },
  label: {
    fontSize: 12,
    fontWeight: '500',
    lineHeight: 16,
    letterSpacing: 0.72,
    textTransform: 'uppercase',
  },
  track: { flexDirection: 'row', height: 44, padding: 2, borderRadius: 6 },
  seg: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 4,
    borderWidth: 1,
  },
  segText: { fontSize: 14, lineHeight: 20 },
  sideRow: { flexDirection: 'row', gap: 8 },
  side: {
    flex: 1,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 6,
    borderWidth: 1,
  },
  sideText: { fontSize: 14, fontWeight: '600', lineHeight: 20 },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 44,
    paddingHorizontal: 11,
    borderWidth: 1,
    borderRadius: 6,
  },
  // The board's number input: mono, right-aligned. Every box here is a number (quantity or price).
  inputText: {
    flex: 1,
    fontFamily: MONO_FONT,
    minWidth: 0,
    padding: 0,
    textAlign: 'right',
    fontSize: 14,
    lineHeight: 20,
    fontVariant: ['tabular-nums'],
  },
  prefix: { fontSize: 14, lineHeight: 20 },
  // The board's error line: sans 12 on 16.
  mistake: { fontSize: 12, lineHeight: 16 },
  ltp: { gap: 4 },
  ltpText: { fontSize: 12, lineHeight: 16 },
  // The board's LTP note: sans 14 on 20.
  ltpNote: { fontSize: 14, lineHeight: 20 },
  review: { paddingTop: 4 },
})
