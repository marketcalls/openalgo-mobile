// A calendar spread's trade sheet (ux-bar ARB-T1..T9; design 7.10): the two legs as they will go
// (side, contract, the best bid and ask with their sizes, the quantity), the way to trade it,
// lots, price type and product, the limit prices prefilled at the side each leg trades at, and the
// net it would make, live. "Review spread", pinned above the keyboard, turns the sheet into the
// basket's review (BasketReview), which sends it once, never again, with the ticket's safety.
// While it is on its way nothing closes the sheet; its outcome stays until Done. A typed price is
// read on its leg's tick wherever it is used, so a press with the field still focused reviews and
// sends what the blur would have shown. A focused price scrolls into view above the keyboard. The
// best bid and ask are 44 dp cells (a tap makes one the leg's limit) that flash as they move
// (ARB-L11). Its header carries the mode chips (LIVE or ANALYZE, View only) the scrim hides, and a
// view-only phone has Review disabled with the reason over it, as the order ticket does.
import { type Href, useRouter } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import {
  BackHandler,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  type ScrollViewInstance,
  StyleSheet,
  TextInput,
  View,
} from 'react-native'
import { tapLight } from '~/core/platform/haptics'
import { istDate } from '~/core/realtime/marketHours'
import type { Quote } from '~/core/realtime/protocol'
import { useQuoteFrom } from '~/core/realtime/useQuote'
import { useServices } from '~/core/services/services'
import { type BasketOutcome, BasketReview } from '~/features/order'
import {
  type ArbQuote,
  creditOf,
  type Direction,
  defaultLegPrice,
  farAction,
  legKey,
  nearAction,
  roundToTick,
  type SpreadRow,
  spreadBasket,
} from '~/market/arbitrage/spread'
import type { ArbLeg, ArbPair } from '~/market/arbitrage/universe'
import { ModeChips } from '~/market/components/ModeChips'
import { numberOf } from '~/market/components/OrderFields'
import { ViewOnlyNote } from '~/market/components/ViewOnlyNote'
import { orderBookHref } from '~/market/links'
import type { BasketSpec } from '~/market/orders/basket'
import { useViewOnly } from '~/market/tradeAccess'
import type { Side } from '~/market/types'
import { BottomSheet } from '~/ui/BottomSheet'
import { Button } from '~/ui/Button'
import { fmtPrice, fmtQty, fmtSigned } from '~/ui/format'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { useKeyboardPad } from '~/ui/useKeyboardPad'
import { MAX_SCALE } from './SpreadRow'

/** One snap, nearly the whole screen: the form and its pinned action (ARB-T1). */
const SNAP = [0.92] as const
export const MAX_LOTS = 999
/** The review waits for a price on both sides the trade takes (ARB-T5). */
export const NO_QUOTE = 'No two-sided quote yet'
/** The near month's note shows from this many days out (ARB-T8). */
const NOTE_DAYS = 7
const DAY_MS = 86_400_000
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']

/** Each leg block's ids, spelled out for the Maestro contract (e2e/README.md). */
const LEG_IDS = {
  near: {
    leg: 'arb-near-leg',
    action: 'arb-near-action',
    bid: 'arb-near-bid',
    ask: 'arb-near-ask',
    qty: 'arb-near-qty',
    price: 'arb-near-price',
  },
  far: {
    leg: 'arb-far-leg',
    action: 'arb-far-action',
    bid: 'arb-far-bid',
    ask: 'arb-far-ask',
    qty: 'arb-far-qty',
    price: 'arb-far-price',
  },
} as const

const priceText = (n: number | null): string => (n === null ? '' : String(n))

/** A typed price as it goes: read as the ticket reads it, on the leg's tick (ARB-T5). */
function onTick(text: string, tick: number | null): number | undefined {
  const n = numberOf(text)
  return n === undefined ? undefined : roundToTick(n, tick)
}

/** A bid or ask's flash (ux G14, ARB-L11), as the option chain's LTP flash. */
export const FLASH_MS = 400
/** The flash's tint: the move's colour at 18 %, under text that keeps its own colour (G20). */
export const flashTint = (hex: string): string => `${hex.slice(0, 7)}2e`

/** `29 Dec` from `29-DEC-26`. */
function dayMonth(expiry: string): string {
  const [dd = '', mmm = ''] = expiry.split('-')
  return `${dd} ${mmm.slice(0, 1)}${mmm.slice(1).toLowerCase()}`
}

/** Whole IST days from `now` to the expiry day (0 on the day), or null if it does not read. */
export function daysLeft(expiry: string, now: number): number | null {
  const m = /^(\d{2})-([A-Z]{3})-(\d{2})$/.exec(expiry.trim().toUpperCase())
  const month = m ? MONTHS.indexOf(m[2] ?? '') : -1
  if (!m || month < 0) return null
  const on = Date.UTC(2000 + Number(m[3]), month, Number(m[1]))
  const [y, mo, d] = istDate(now).split('-').map(Number)
  return Math.round((on - Date.UTC(y ?? 0, (mo ?? 1) - 1, d ?? 0)) / DAY_MS)
}

function expiryNote(days: number | null): string | null {
  if (days === null || days < 0 || days > NOTE_DAYS) return null
  if (days === 0) return 'Near month expires today'
  return `Near month expires in ${days} ${days === 1 ? 'day' : 'days'}`
}

/** A leg's best bid or ask: the book's top level with its size, else the row's price alone. */
function top(
  tick: Quote | undefined,
  row: ArbQuote | undefined,
  side: 'buy' | 'sell',
): { price?: number; qty?: number } {
  const level = tick?.depth?.[side][0]
  if (level) return { price: level.price, qty: level.quantity }
  return { price: side === 'buy' ? row?.bid : row?.ask }
}

/** Lots as typed: a whole number, else NaN. */
const lotsOf = (t: string): number => (/^\d+$/.test(t.trim()) ? Number(t.trim()) : Number.NaN)

/** The room kept between a price brought into view and the body's edge, in dp. */
const REVEAL_MARGIN = 8

/**
 * The body's scroll offset that brings a focused leg price into view with the least move, or
 * null when it shows already (ux-bar ARB-T1). The leg shows from its top (its side, bid and ask)
 * down to its price when that fits the body, else the price alone. All in dp, in the body's
 * content; `viewport` is what shows of the body, above the footer and the keyboard.
 */
export function revealOffset(p: {
  legTop: number
  fieldTop: number
  fieldBottom: number
  offset: number
  viewport: number
}): number | null {
  const m = REVEAL_MARGIN
  const top = p.fieldBottom - p.legTop + 2 * m <= p.viewport ? p.legTop : p.fieldTop
  let to = p.offset
  if (p.fieldBottom + m > to + p.viewport) to = p.fieldBottom + m - p.viewport
  if (top - m < to) to = top - m
  // never past the top; the far price has the nets under it, so never past the end either
  to = Math.max(0, to)
  return Math.abs(to - p.offset) < 1 ? null : to
}

/** Where a leg and its price sit: the leg in the form, the price in the leg (onLayout's y). */
type LegPlace = { legY?: number; fieldY?: number; fieldHeight?: number }

export function TradeSheet(p: {
  pair: ArbPair
  /** The pair's row as the list last priced it. */
  row: SpreadRow | undefined
  /** The socket carries prices: the sheet holds its two legs at Depth. */
  feeding: boolean
  /** The system's reduce-motion setting: no flash with it on (G14). */
  reduceMotion: boolean
  onClose(): void
}) {
  const { pair, row } = p
  const s = useServices()
  const router = useRouter()
  const { c } = useTheme()
  const viewOnly = useViewOnly()
  const [step, setStep] = useState<'form' | 'review'>('form')
  const [dir, setDir] = useState<Direction>(row?.direction ?? 'SHORT_SPREAD')
  const [lotsText, setLotsText] = useState('1')
  const [pricetype, setPricetype] = useState<'LIMIT' | 'MARKET'>('LIMIT')
  const [product, setProduct] = useState<'NRML' | 'MIS'>('NRML')
  const prefill = (d: Direction) => ({
    near: priceText(defaultLegPrice(row?.near, nearAction(d), pair.near.tick_size)),
    far: priceText(defaultLegPrice(row?.far, farAction(d), pair.far.tick_size)),
  })
  const [prices, setPrices] = useState(() => prefill(dir))
  const [spec, setSpec] = useState<BasketSpec | null>(null)
  /** Its send began: until an outcome lands, nothing closes the sheet. */
  const [sending, setSending] = useState(false)
  const sendingNow = useRef(false)
  /** An outcome other than "show the review again" landed: Done closes the sheet. */
  const [done, setDone] = useState(false)

  // The sheet holds its own legs, as a leg sheet does: the list's holds go as it scrolls.
  const { realtime, store } = s
  useEffect(() => {
    if (!p.feeding) return
    const releases = [pair.near, pair.far].map((l) =>
      realtime.acquire({ exchange: l.exchange, symbol: l.symbol, mode: 3, depth: 5 }),
    )
    return () => {
      for (const r of releases) r()
    }
  }, [p.feeding, pair, realtime])
  const nearTick = useQuoteFrom(store, legKey(pair.near), true)
  const farTick = useQuoteFrom(store, legKey(pair.far), true)

  const lots = lotsOf(lotsText)
  // on the tick here, not only on blur: Review sits outside the form and keeps the field focused
  const nearPrice = onTick(prices.near, pair.near.tick_size)
  const farPrice = onTick(prices.far, pair.far.tick_size)
  const built = spreadBasket({ pair, dir, lots, pricetype, product, nearPrice, farPrice })
  const credit = creditOf(dir, row?.near, row?.far)
  const issue = typeof built === 'string' ? built : credit === undefined ? NO_QUOTE : null

  const changeDir = (d: Direction) => {
    tapLight()
    setDir(d)
    setPrices(prefill(d))
  }
  const changeType = (t: 'LIMIT' | 'MARKET') => {
    tapLight()
    setPricetype(t)
    if (t === 'LIMIT') setPrices(prefill(dir))
  }
  const stepLots = (by: number) => {
    tapLight()
    const base = Number.isInteger(lots) && lots >= 1 ? lots : 1
    setLotsText(String(Math.min(MAX_LOTS, Math.max(1, base + by))))
  }
  /** A tapped bid or ask becomes that leg's limit (ARB-T7). */
  const pick = (which: 'near' | 'far', price: number | undefined) => {
    if (price === undefined) return
    tapLight()
    setPricetype('LIMIT')
    setPrices((v) => ({ ...v, [which]: String(price) }))
  }
  /** Left the field: it shows the price on the tick, the one that goes. */
  const snap = (which: 'near' | 'far') => {
    const n = which === 'near' ? nearPrice : farPrice
    if (n === undefined) return
    setPrices((v) => ({ ...v, [which]: String(n) }))
  }

  // A focused price scrolls into view above the keyboard (ARB-T1): when it is focused (a switch
  // from the other leg with the keyboard up), when the keyboard shows, and when the body's height
  // changes under it (Android resizes the window for the keyboard or the sheet is padded for it,
  // iOS pads the sheet for it).
  const body = useRef<ScrollViewInstance>(null)
  const focused = useRef<'near' | 'far' | null>(null)
  const view = useRef({ height: 0, offset: 0 })
  const places = useRef<Record<'near' | 'far', LegPlace>>({ near: {}, far: {} })
  const reveal = useRef(() => {})
  reveal.current = () => {
    const at = focused.current === null ? null : places.current[focused.current]
    if (!at || at.legY === undefined || at.fieldY === undefined) return
    if (at.fieldHeight === undefined || view.current.height <= 0) return
    const fieldTop = at.legY + at.fieldY
    const to = revealOffset({
      legTop: at.legY,
      fieldTop,
      fieldBottom: fieldTop + at.fieldHeight,
      offset: view.current.offset,
      viewport: view.current.height,
    })
    if (to === null) return
    view.current.offset = to
    body.current?.scrollTo({ y: to, animated: !p.reduceMotion })
  }
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', () => reveal.current())
    return () => sub.remove()
  }, [])
  // An edge-to-edge Android window may not shrink for the keyboard: the sheet is then padded by
  // its height, so the body (and the footer under it) ends above it, as iOS's padding does. The
  // sheet covers the whole window, so the whole height (its footer holds the bottom inset).
  const keyboardPad = useKeyboardPad(0)

  const begin = () => {
    sendingNow.current = true
    setSending(true)
    return true
  }
  const onOutcome = (o: BasketOutcome) => {
    sendingNow.current = false
    setSending(false)
    if (o.kind !== 'cancelled' && o.kind !== 'mode_changed') setDone(true)
  }
  /** The review's Back (the form again, as it was) before the send; its Done after. */
  const leaveReview = () => {
    if (done) p.onClose()
    else setStep('form')
  }
  /** The backdrop, a drag down or the escape: the sheet goes, unless a send is on its way. */
  const close = () => {
    if (!sendingNow.current) p.onClose()
  }

  // Android's back: the form again from the review, else the sheet goes; while the basket is on
  // its way the review's hold takes it first, and a back on the lock cover does nothing.
  const back = useRef(() => {})
  useEffect(() => {
    back.current = () => {
      if (sendingNow.current || s.lock.isLocked()) return
      if (step === 'review' && !done) setStep('form')
      else p.onClose()
    }
  })
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      back.current()
      return true
    })
    return () => sub.remove()
  }, [])

  const title = `${pair.underlying} calendar spread`
  const review = () => {
    if (viewOnly || issue !== null || typeof built === 'string') return
    Keyboard.dismiss()
    setSpec(built)
    setStep('review')
  }

  if (step === 'review' && spec) {
    return (
      <View style={StyleSheet.absoluteFill}>
        <BottomSheet
          testID="arb-trade-sheet"
          snapPoints={SNAP}
          dismissible={!sending}
          bodyScrolls={false}
          onClose={close}
          header={null}
        >
          <BasketReview
            spec={spec}
            title={title}
            onBegin={begin}
            onOutcome={onOutcome}
            onClose={leaveReview}
            onViewOrders={() => router.push(orderBookHref({ segment: 'all' }) as Href)}
          />
        </BottomSheet>
      </View>
    )
  }

  const pct = credit !== undefined && row?.nearMid ? (credit / row.nearMid) * 100 : undefined
  const mine =
    pricetype === 'LIMIT' && nearPrice !== undefined && farPrice !== undefined
      ? dir === 'SHORT_SPREAD'
        ? farPrice - nearPrice
        : nearPrice - farPrice
      : undefined
  const note = expiryNote(daysLeft(pair.near.expiry, s.clock.now()))
  const legProps = {
    lots,
    pricetype,
    reduceMotion: p.reduceMotion,
    onPick: pick,
    onFocusPrice: (which: 'near' | 'far') => {
      focused.current = which
      reveal.current()
    },
    onBlurPrice: (which: 'near' | 'far') => {
      // a switch to the other leg may focus it before this blur
      if (focused.current === which) focused.current = null
      snap(which)
    },
    onPlace: (which: 'near' | 'far', at: LegPlace) => {
      places.current[which] = { ...places.current[which], ...at }
    },
  }
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[StyleSheet.absoluteFill, { paddingBottom: keyboardPad }]}
    >
      <BottomSheet
        testID="arb-trade-sheet"
        snapPoints={SNAP}
        persistTaps
        bodyRef={body}
        onBodyLayout={(height) => {
          view.current.height = height
          reveal.current()
        }}
        onBodyScroll={(y) => {
          view.current.offset = y
        }}
        onClose={close}
        header={
          <View style={styles.head}>
            <View style={styles.chips}>
              <ModeChips />
            </View>
            <Text
              testID="arb-trade-title"
              variant="heading"
              numberOfLines={1}
              maxFontSizeMultiplier={MAX_SCALE}
            >
              {title}
            </Text>
            <Text testID="arb-trade-sub" tone="muted" maxFontSizeMultiplier={MAX_SCALE}>
              {`${pair.exchange} · ${dayMonth(pair.near.expiry)} → ${dayMonth(pair.far.expiry)}`}
            </Text>
            {note ? (
              <Text testID="arb-expiry-note" variant="caption" tone="muted">
                {note}
              </Text>
            ) : null}
          </View>
        }
        footer={
          <View style={[styles.footer, { borderColor: c.border }]}>
            <ViewOnlyNote />
            {issue !== null ? (
              <Text testID="arb-issue" tone="loss" style={styles.issue}>
                {issue}
              </Text>
            ) : null}
            <Button
              testID="arb-review"
              title="Review spread"
              disabled={issue !== null || viewOnly}
              onPress={review}
            />
          </View>
        }
      >
        <View style={styles.form}>
          <DirectionSwitch dir={dir} onChange={changeDir} />
          <View style={styles.pairs}>
            <Choice
              items={[
                { id: 'arb-limit', label: 'LIMIT', on: pricetype === 'LIMIT' },
                { id: 'arb-market', label: 'MARKET', on: pricetype === 'MARKET' },
              ]}
              onPick={(id) => changeType(id === 'arb-limit' ? 'LIMIT' : 'MARKET')}
            />
            <Choice
              items={[
                { id: 'arb-nrml', label: 'NRML', on: product === 'NRML' },
                { id: 'arb-mis', label: 'MIS', on: product === 'MIS' },
              ]}
              onPick={(id) => {
                tapLight()
                setProduct(id === 'arb-nrml' ? 'NRML' : 'MIS')
              }}
            />
          </View>
          <View style={styles.lotsRow}>
            <Text tone="muted">Lots</Text>
            <View style={styles.stepper}>
              <StepButton
                testID="arb-lots-dec"
                label="−"
                hint="One lot less"
                disabled={!(lots > 1)}
                onPress={() => stepLots(-1)}
              />
              <TextInput
                testID="arb-lots"
                accessibilityLabel="Lots"
                value={lotsText}
                onChangeText={setLotsText}
                keyboardType="number-pad"
                selectTextOnFocus
                maxLength={3}
                maxFontSizeMultiplier={MAX_SCALE}
                style={[styles.lotsInput, { color: c.foreground, borderColor: c.border }]}
              />
              <StepButton
                testID="arb-lots-inc"
                label="+"
                hint="One lot more"
                disabled={lots >= MAX_LOTS}
                onPress={() => stepLots(1)}
              />
            </View>
          </View>
          <LegBlock
            which="near"
            leg={pair.near}
            action={nearAction(dir)}
            tick={nearTick}
            row={row?.near}
            price={prices.near}
            onPrice={(near) => setPrices((v) => ({ ...v, near }))}
            {...legProps}
          />
          <LegBlock
            which="far"
            leg={pair.far}
            action={farAction(dir)}
            tick={farTick}
            row={row?.far}
            price={prices.far}
            onPrice={(far) => setPrices((v) => ({ ...v, far }))}
            {...legProps}
          />
          <View style={styles.nets}>
            <Text testID="arb-net" variant="mono" maxFontSizeMultiplier={MAX_SCALE}>
              {credit === undefined
                ? 'Net -- per unit'
                : `Net ${fmtSigned(credit)} per unit · ${fmtPrice(pct)}% of near mid`}
            </Text>
            {mine !== undefined ? (
              <Text
                testID="arb-net-mine"
                variant="mono"
                tone="muted"
                maxFontSizeMultiplier={MAX_SCALE}
              >
                {`At your prices ${fmtSigned(mine)}`}
              </Text>
            ) : null}
            {pricetype === 'LIMIT' ? (
              <Pressable
                testID="arb-prices-live"
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => {
                  tapLight()
                  setPrices(prefill(dir))
                }}
                style={styles.link}
              >
                <Text style={[styles.linkText, { color: c.primary }]}>Use live prices</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </BottomSheet>
    </KeyboardAvoidingView>
  )
}

/** The two ways to trade the spread, each saying which leg it buys and which it sells (ARB-T4). */
function DirectionSwitch(p: { dir: Direction; onChange(d: Direction): void }) {
  const { c, trade } = useTheme()
  const ways: { dir: Direction; id: string; name: string; near: Side; far: Side }[] = [
    { dir: 'SHORT_SPREAD', id: 'arb-dir-short', name: 'Short spread', near: 'BUY', far: 'SELL' },
    { dir: 'LONG_SPREAD', id: 'arb-dir-long', name: 'Long spread', near: 'SELL', far: 'BUY' },
  ]
  const word = (s: Side) => (s === 'BUY' ? 'Buy' : 'Sell')
  const tone = (s: Side) => ({
    color: s === 'BUY' ? trade.buy : trade.sell,
    fontWeight: '700' as const,
  })
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Direction" style={styles.ways}>
      {ways.map((w) => {
        const on = w.dir === p.dir
        return (
          <Pressable
            key={w.id}
            testID={w.id}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={`${w.name}: ${word(w.near)} near, ${word(w.far)} far`}
            onPress={() => p.onChange(w.dir)}
            style={[
              styles.way,
              on
                ? { borderWidth: 2, borderColor: c.foreground, backgroundColor: c.muted }
                : { borderWidth: StyleSheet.hairlineWidth, borderColor: c.border },
            ]}
          >
            <Text maxFontSizeMultiplier={MAX_SCALE} style={styles.wayName}>
              {w.name}
            </Text>
            <Text maxFontSizeMultiplier={MAX_SCALE} style={styles.waySub}>
              <Text style={tone(w.near)}>{word(w.near)}</Text>
              {' near · '}
              <Text style={tone(w.far)}>{word(w.far)}</Text>
              {' far'}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

/** One choice of two, side by side; the chosen one bordered, never filled green or red. */
function Choice(p: {
  items: { id: string; label: string; on: boolean }[]
  onPick(id: string): void
}) {
  const { c } = useTheme()
  return (
    <View style={[styles.choice, { borderColor: c.border }]}>
      {p.items.map((it) => (
        <Pressable
          key={it.id}
          testID={it.id}
          accessibilityRole="button"
          accessibilityState={{ selected: it.on }}
          onPress={() => p.onPick(it.id)}
          style={[
            styles.choiceItem,
            it.on && { backgroundColor: c.muted, borderColor: c.foreground, borderWidth: 2 },
          ]}
        >
          <Text
            maxFontSizeMultiplier={MAX_SCALE}
            style={[styles.choiceText, { color: it.on ? c.foreground : c.mutedForeground }]}
          >
            {it.label}
          </Text>
        </Pressable>
      ))}
    </View>
  )
}

function StepButton(p: {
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
      <Text style={styles.stepText}>{p.label}</Text>
    </Pressable>
  )
}

/** One leg as it will execute (ARB-T3), and its limit price when the spread goes at LIMIT. */
function LegBlock(p: {
  which: 'near' | 'far'
  leg: ArbLeg
  action: Side
  tick: Quote | undefined
  row: ArbQuote | undefined
  lots: number
  pricetype: 'LIMIT' | 'MARKET'
  reduceMotion: boolean
  price: string
  onPrice(text: string): void
  onPick(which: 'near' | 'far', price: number | undefined): void
  onFocusPrice(which: 'near' | 'far'): void
  /** Left the field: its price goes onto the tick. */
  onBlurPrice(which: 'near' | 'far'): void
  /** Where the leg sits in the form and its price in the leg, as they lay out (ARB-T1). */
  onPlace(which: 'near' | 'far', at: LegPlace): void
}) {
  const { c, trade, status } = useTheme()
  const { which, leg } = p
  const ids = LEG_IDS[which]
  const bid = top(p.tick, p.row, 'buy')
  const ask = top(p.tick, p.row, 'sell')
  const flash = {
    bid: useFlash(`${leg.exchange}:${leg.symbol}:bid`, bid.price, p.reduceMotion),
    ask: useFlash(`${leg.exchange}:${leg.symbol}:ask`, ask.price, p.reduceMotion),
  }
  const lot = leg.lotsize ?? 0
  const whole = Number.isInteger(p.lots) && p.lots >= 1
  const qty = whole && lot > 0 ? fmtQty(p.lots * lot) : '--'
  const side = (q: { price?: number; qty?: number }, word: 'Bid' | 'Ask', none: string) =>
    q.price === undefined
      ? none
      : `${word} ${fmtPrice(q.price)}${q.qty !== undefined ? ` × ${fmtQty(q.qty)}` : ''}`
  return (
    <View
      testID={ids.leg}
      onLayout={(e) => p.onPlace(which, { legY: e.nativeEvent.layout.y })}
      style={[styles.leg, { borderColor: c.border }]}
    >
      <View style={styles.legTop}>
        <View style={styles.legLeft}>
          <View style={styles.legHead}>
            <View
              style={[
                styles.pill,
                { backgroundColor: p.action === 'BUY' ? trade.buy : trade.sell },
              ]}
            >
              <Text
                testID={ids.action}
                maxFontSizeMultiplier={MAX_SCALE}
                style={[
                  styles.pillText,
                  { color: p.action === 'BUY' ? trade.onBuy : trade.onSell },
                ]}
              >
                {p.action}
              </Text>
            </View>
            <Text maxFontSizeMultiplier={MAX_SCALE} style={styles.legName}>
              {`${which === 'near' ? 'Near' : 'Far'} · ${dayMonth(leg.expiry)}`}
            </Text>
          </View>
          <Text
            tone="muted"
            numberOfLines={1}
            ellipsizeMode="middle"
            maxFontSizeMultiplier={MAX_SCALE}
            style={styles.symbol}
          >
            {leg.symbol}
          </Text>
        </View>
        <View style={styles.legRight}>
          {(
            [
              ['bid', bid, 'Bid', 'No bids'],
              ['ask', ask, 'Ask', 'No offers'],
            ] as const
          ).map(([k, q, word, none]) => (
            // a 44 dp cell each, with no slop: a tap meant for one side never fills the other (G4)
            <Pressable
              key={k}
              accessibilityRole="button"
              accessibilityHint={`Uses it as the ${which} leg's limit`}
              disabled={q.price === undefined}
              onPress={() => p.onPick(which, q.price)}
              style={[styles.quoteCell, { borderColor: c.border }]}
            >
              <View style={[styles.quoteBox, flash[k] !== null && { backgroundColor: flash[k] }]}>
                <Text
                  testID={ids[k]}
                  variant="mono"
                  maxFontSizeMultiplier={MAX_SCALE}
                  style={[styles.quote, q.price === undefined && { color: status.onWarning }]}
                >
                  {side(q, word, none)}
                </Text>
              </View>
            </Pressable>
          ))}
          <Text
            testID={ids.qty}
            variant="mono"
            tone="muted"
            maxFontSizeMultiplier={MAX_SCALE}
            style={[styles.quote, styles.qty]}
          >
            {`${qty} (${whole ? p.lots : '--'} × ${lot > 0 ? fmtQty(lot) : '--'})`}
          </Text>
        </View>
      </View>
      {p.pricetype === 'LIMIT' ? (
        <TextInput
          testID={ids.price}
          accessibilityLabel={`${which === 'near' ? 'Near' : 'Far'} leg limit price`}
          value={p.price}
          onChangeText={p.onPrice}
          onFocus={() => p.onFocusPrice(which)}
          onBlur={() => p.onBlurPrice(which)}
          onLayout={(e) =>
            p.onPlace(which, {
              fieldY: e.nativeEvent.layout.y,
              fieldHeight: e.nativeEvent.layout.height,
            })
          }
          placeholder={`${which === 'near' ? 'Near' : 'Far'} leg limit price`}
          placeholderTextColor={c.mutedForeground}
          keyboardType="decimal-pad"
          selectTextOnFocus
          maxFontSizeMultiplier={MAX_SCALE}
          style={[styles.priceInput, { color: c.foreground, borderColor: c.border }]}
        />
      ) : null}
    </View>
  )
}

/**
 * A tint for FLASH_MS when the price of the same leg and side moves, at most once per FLASH_MS
 * (ux G14): a move while one shows changes nothing, so a busy book never flickers green and red.
 * None under reduced motion, and none when a price first shows or goes.
 */
function useFlash(key: string, price: number | undefined, reduceMotion: boolean): string | null {
  const { trade } = useTheme()
  const last = useRef({ key, price })
  /** When the flash on show ends. */
  const until = useRef(0)
  const [flash, setFlash] = useState<string | null>(null)
  useEffect(() => {
    const prev = last.current
    last.current = { key, price }
    if (prev.key !== key || reduceMotion) {
      until.current = 0
      setFlash(null)
      return
    }
    if (prev.price === undefined || price === undefined || prev.price === price) return
    if (Date.now() < until.current) return
    until.current = Date.now() + FLASH_MS
    setFlash(flashTint(price > prev.price ? trade.profit : trade.loss))
  }, [key, price, reduceMotion, trade])
  // it ends FLASH_MS after it began, whatever moves meanwhile
  useEffect(() => {
    if (flash === null) return
    const t = setTimeout(() => setFlash(null), Math.max(0, until.current - Date.now()))
    return () => clearTimeout(t)
  }, [flash])
  return flash
}

const styles = StyleSheet.create({
  head: { paddingHorizontal: 16, paddingBottom: 8, gap: 2 },
  chips: { paddingBottom: 6 },
  form: { paddingHorizontal: 16, paddingBottom: 16, gap: 12 },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 12,
    gap: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  issue: { fontSize: 12 },
  ways: { flexDirection: 'row', gap: 8 },
  way: { flex: 1, minHeight: 56, borderRadius: 8, padding: 8, justifyContent: 'center' },
  wayName: { fontSize: 15, fontWeight: '600' },
  waySub: { fontSize: 12 },
  pairs: { flexDirection: 'row', gap: 8 },
  choice: {
    flex: 1,
    flexDirection: 'row',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    overflow: 'hidden',
  },
  choiceItem: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
  },
  choiceText: { fontSize: 13, fontWeight: '600' },
  lotsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 8 },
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
  lotsInput: {
    minWidth: 64,
    minHeight: 44,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    textAlign: 'center',
    fontSize: 15,
    fontVariant: ['tabular-nums'],
  },
  leg: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12, gap: 8 },
  legTop: { flexDirection: 'row', gap: 12 },
  legLeft: { flex: 1, minWidth: 0, gap: 4 },
  legHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pill: { borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2 },
  pillText: { fontSize: 12, fontWeight: '700' },
  legName: { fontSize: 15, fontWeight: '600' },
  symbol: { fontSize: 12 },
  legRight: { alignItems: 'flex-end', gap: 4 },
  quote: { fontSize: 13 },
  // a bordered 44 dp cell the column's width, its text at the right
  quoteCell: {
    alignSelf: 'stretch',
    minHeight: 44,
    alignItems: 'flex-end',
    justifyContent: 'center',
    paddingHorizontal: 8,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  // the flash's tint reaches just past the text, as on the option chain's prices
  quoteBox: { borderRadius: 4, paddingHorizontal: 4, marginHorizontal: -4 },
  // in line with the cells' text above it
  qty: { paddingRight: 8 },
  priceInput: {
    minHeight: 44,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    paddingHorizontal: 12,
    fontSize: 15,
    fontVariant: ['tabular-nums'],
  },
  nets: { gap: 4 },
  link: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  linkText: { fontWeight: '600' },
})
