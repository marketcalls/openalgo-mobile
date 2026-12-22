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
// The v3 look: no board draws this sheet (the boards "Arbitrage / Live dark" (a6YN) and "Arbitrage
// / Live light" (a6YS), page "PaA Tools" of the Paper file "OpenAlgo Mobile v3", draw the list
// only: the component "ArbitrageBody" (CaEV) has no trade sheet), so it follows the closest spec,
// the order ticket's edit stage: the component "OrderTicket" (CaEO) on the boards "Order ticket /
// Live light" (a6U4) and "Order ticket / Live dark" (a6TZ), in the phone's sheet frame
// "MobileSheet" (CaE6), with the kit's Segmented (Ca1I), Input (Ca1E), Field (Ca1O), Tag (CaT),
// Button (CaS) and LegQuote (Ca73) parts.
// - The head is the ticket's, 16 dp in: the title in MobileSheet's title face, 18 (600) on a 28 dp
//   line in the text colour, over the exchange and months in the ticket's caption, mono 12 on 16 in
//   text 3, 2 dp apart, and the expiry note, 12 on 16 in text 2. The chips sit in the ticket's
//   status row under it: 8 dp over them, 12 under, 16 in, over a 1 dp rule in the line colour.
// - The form is the ticket's edit stage: 16 dp in and 16 between its parts.
// - The two ways, the price type and the product are Segmented controls on the sheet's surface
//   (the kit replaces the app's two-way button rows with them): a raised track, radius 6, 2 dp in.
//   The chosen price type and product take the app's one selected look (src/ui/Segmented's
//   segmentedLook): the accent soft inside a 1 dp accent edge, radius 4, the word in the accent at
//   600; the others bare in text 2 at 500. Their words are mono 14 on 20. A way's name is 14 on 20
//   over its legs, 12 on 16 in text 2, with Buy (600) in buy blue and Sell (600) in sell orange;
//   the chosen way is marked as the departure below says.
// - Lots carries Field's calm label, 14 (500) on 20 in the text colour, beside Input's 44 dp number
//   box with its steppers: the raised fill inside a 1 dp edge, radius 6, a 44 dp step at each end
//   behind a 1 dp line, the lots between in mono 14 on 20, centred.
// - Each leg sits under a 1 dp rule in the line colour, 12 dp below it, 8 dp between its rows. Its
//   side is a solid Tag: the on-fill word, mono 12 (500) on 16, on the buy blue or the sell orange,
//   radius 4, 6 dp in. Its name is Field's calm label; its contract LegQuote's symbol line, mono 12
//   (500) on 16 in text 2. The best bid and ask are the kit's secondary Button, the raised plate
//   inside a 1 dp line, radius 6, their figures mono 12 on 16 in the text colour (an empty side, "No
//   bids" or "No offers", in the warning colour); the quantity is the ticket's units line, mono 12
//   on 16 in text 3. The limit price is Input's 44 dp number box: the raised fill inside a 1 dp edge,
//   radius 6, 11 dp in, the price mono 14 on 20 at the right in the text colour, the placeholder in
//   text 3, the edge in the accent while it has focus.
// - The nets are the ticket's margin box: the canvas ground inside a 1 dp line, radius 6, 10 by
//   12 dp in, 2 dp between its lines; the net mono 14 (500) on 20 in the text colour, what your
//   prices make mono 12 on 16 in text 2. "Use live prices" is the Button's link: 14 (500) on 20 in
//   the text colour, underlined, 4 dp in.
// - The footer is MobileSheet's: 12 by 16 dp in under a 1 dp rule in the line colour, 8 dp between
//   its parts. A refusal is the ticket's issue line, 14 on 20 in loss red. Review spread is the
//   app's primary Button (src/ui/Button): the on-ink word 14 (500) on 20 on the ink, radius 6,
//   15 dp in; held, the Button's disabled look (buttonOffLook: the ink at 12% under its word in
//   text 3), as every held button in the app.
// Departures, each to keep what the sheet already promised:
// - The sheet's own frame (its ground, corners, grabber and scrim) stays the shared BottomSheet's
//   (src/ui/BottomSheet), which every bottom sheet in the app uses, so it draws on the surface
//   rather than MobileSheet's overlay ground; every word keeps 4.5:1 on either, and the Segmented
//   controls take their surface ground, the ground actually behind them. No close cross and no
//   side rule: the sheet closes from its backdrop, a drag or the back gesture, as every bottom
//   sheet in the app does, and a spread buys one leg and sells the other.
// - The chips are the app's ModeChips (the tabs header's StatusBadges), where the ticket draws a
//   mode plate; the view-only reason (ViewOnlyNote) keeps its place over Review, where the ticket
//   draws an InlineAlert.
// - Review is the app's Button at its 48 dp, where the board draws 44. Held, its word reads 3.94:1
//   on the sheet in either look (the Button holds it at 3:1 at least, as 0.5.1's did; a control
//   that is off is not held to 4.5:1), where it was drawn here on the raised plate at 4.72:1
//   (review 2026-12-22: every held button in the app takes the one look).
// - The chosen way keeps the surface under its words, not the shared look's accent soft: Sell's
//   orange reads 4.24:1 on the accent soft in Live light. It takes the shared look's accent edge at
//   2 dp (0.5.1's border, 5.17:1 against the raised track the unchosen way shows in Live light,
//   6.15:1 in Live dark) and its name in the accent at 600 (5.58:1 and 6.55:1 on the surface); the
//   other way is bare on the track, its name in text 2 at 500. The surface lifted inside the line
//   alone, 1.07 to 1.19:1 on the track, did not mark it.
// - On a narrow phone or at a large font each leg's bid, ask and quantity go under its head, the
//   cells the leg's whole width, rather than beside it (legsStack): beside it they take the room
//   their figures need, and at 360 dp and 1.3 the head and the contract were left about 103 dp,
//   the contract's expiry cut and "Near · 30 Dec" over three lines (review 2026-12-22). Under it,
//   the contract may wrap rather than be cut.
// - A step that cannot move (1 lot, or the most) takes text 3 at full strength, where it faded to
//   40% (2.65:1 in Live light, 3.50:1 in Live dark); a live step is in the text colour, as on the
//   option chain's leg sheet, where Input draws its glyphs in text 2. The steps keep their − and +
//   characters (20 (600)), where Input draws 16 dp minus and plus glyphs, so no word changes; each
//   stays a 44 dp target inside the box's 1 dp edge, so the box is 46 high, where Input's is 44,
//   and every box and cell grows with the OS font.
// - No bids and No offers take the warning colour itself, the text tone the ticket draws no
//   counterpart for; they were the on-warning colour, which v3 makes the on-fill white (Live light)
//   or near-black (Live dark), the sheet's own ground: 1:1, unreadable.
// - Each price type, product and step stays a 44 dp target: the Segmented's 2 dp inset runs inside
//   the target, not around it. The price type's and the product's words keep 4 dp in, not the
//   Segmented's 11, and a way's 7 inside its 2 dp edge (9 in all), so MARKET and "Sell near · Buy
//   far" still fit one line on a 360 dp phone at font 1.3. A way's segment is at least 52 dp high
//   (56 with the track), where the Segmented is 44, for its two lines. The segments are drawn here
//   with the Segmented's metrics and its look: src/ui/Segmented takes no presses.
// - The legs' sides are drawn here with the solid Tag's metrics, not src/ui/Tag, so the side's
//   testID stays on its word (the e2e contract and the tests read its colour), and it is at least
//   20 dp high, not exactly, so it grows with the OS font up to 1.3 instead of clipping.
// - The bid and ask cells keep 8 dp in (7 inside the 1 dp line), not the Button's 15, so a bid
//   with its size keeps its room beside the leg's name on a 360 dp phone at font 1.0; their
//   figures are mono 12, where the Button's word is 14, for the same reason. A moving price still
//   flashes its own cell (ARB-L11): the move's colour at 18% under the figure, which keeps the text
//   colour (G20).
// - The limit price's field is the box itself (the sheet reads its place to bring it into view
//   above the keyboard), so its focus is the accent edge alone, without Input's 2 dp ring outside it.
// - The words stay the app's, as written: the leg's name and Lots keep Field's calm label, not its
//   micro label, which sets the words in capitals.
// - Paper sets Mona Sans and Geist Mono, which the app does not bundle: the system face and the
//   platform mono stand in.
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
  useWindowDimensions,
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
import { useCursorAtEnd } from '~/ui/cursorAtEnd'
import { fmtPrice, fmtQty, fmtSigned } from '~/ui/format'
import { segmentedLook, segmentInk } from '~/ui/Segmented'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import { useKeyboardPad } from '~/ui/useKeyboardPad'
import { MAX_SCALE } from './SpreadRow'

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** The trade sheet's colours for one look: literal copies of the spec's values. */
export type TradeSheetLook = {
  /**
   * MobileSheet's and the ticket's ground, kept for reference: the shared BottomSheet draws its own
   * (the surface), and every bare word on the sheet is checked against both.
   */
  overlay: string
  /** The shared sheet's ground; a chosen way's plate. */
  surface: string
  /** The nets' box. */
  canvas: string
  /** The Segmented tracks; the lots and price boxes; the bid and ask cells. */
  raised: string
  /**
   * The rules (under the chips, over each leg, over the footer); the bid and ask cells' edge; the
   * lines behind the steps; the nets' box edge.
   */
  line: string
  /** The lots and price boxes' edge. */
  edge: string
  /**
   * The title; Lots, a leg's name, a live step, what is typed, a bid or ask; the net; Use live
   * prices.
   */
  text: string
  /** The expiry note; a way's name at rest; a way's legs; a leg's contract; what your prices make. */
  text2: string
  /** The exchange and months; a dead step; the placeholders; a leg's quantity. */
  text3: string
  /**
   * The lots and price boxes' edge while one has focus; the chosen way's edge and name (the shared
   * selected look's).
   */
  accent: string
  /** Review's plate: the app's primary Button draws this ink. */
  ink: string
  /** Review's word: the primary Button's on-ink. */
  onInk: string
  /** A rising bid's or ask's flash. */
  profit: string
  /** A falling bid's or ask's flash; a refusal. */
  loss: string
  /** The BUY tag's fill; Buy in a way's legs. */
  buy: string
  /** The SELL tag's fill; Sell in a way's legs. */
  sell: string
  /** The words on the BUY and SELL tags. */
  onFill: string
  /** An empty side of the book: No bids, No offers. */
  warning: string
}

// Read from the Paper file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3), page "Pa3 Order and
// GTT": board "Order ticket / Live light" (a6U4; ticket a6U7.f, head a6U7.j, status chips a6U7.r,
// edit a6U7.u, its micro label a6U7.b, product Segmented a6U7.w, price Input a6U7.E.f, LTP a6U7.I,
// margin a6U7.J, Review a6U7.Q) and "Order ticket / Live dark" (a6TZ; the same layers under a6U2),
// with the components MobileSheet (CaE6), Segmented (Ca1I), Input (Ca1E), Field (Ca1O), Tag (CaT),
// Button (CaS) and LegQuote (Ca73) in each look's tones.
const TRADE_SHEET_LIGHT: TradeSheetLook = {
  overlay: '#ffffff',
  surface: '#ffffff',
  canvas: '#f5f5f5',
  raised: '#f6f6f6',
  line: '#e3e3e3',
  edge: '#808080',
  text: '#0f0f0f',
  text2: '#525252',
  text3: '#6e6e6e',
  accent: '#c003a0',
  ink: '#0f0f0f',
  onInk: '#fcfcfc',
  profit: '#007a34',
  loss: '#cd1622',
  buy: '#1957d2',
  sell: '#c14900',
  onFill: '#ffffff',
  warning: '#976200',
}

const TRADE_SHEET_DARK: TradeSheetLook = {
  overlay: '#171717',
  surface: '#0a0a0a',
  canvas: '#040404',
  raised: '#131313',
  line: '#1e1e1e',
  edge: '#636363',
  text: '#f3f3f3',
  text2: '#ababab',
  text3: '#828282',
  accent: '#f94ad3',
  ink: '#f3f3f3',
  onInk: '#0a0a0a',
  profit: '#3ddf7d',
  loss: '#ff5e5e',
  buy: '#5ea1ff',
  sell: '#fe973b',
  onFill: '#0a0a0a',
  warning: '#f9c635',
}

/** The trade sheet's colours for one look (Live light or Live dark). */
export function tradeSheetLook(scheme: Scheme): TradeSheetLook {
  return scheme === 'dark' ? TRADE_SHEET_DARK : TRADE_SHEET_LIGHT
}

/** A plate, its edge and its word. */
export type Ink = { plate: string; edge: string; ink: string }

/** A way's plate, its edge, its name's colour and weight. */
export type WayInk = { plate: string; edge: string; name: string; weight: '500' | '600' }

/** The chosen way's edge, in dp: 0.5.1's border. */
const WAY_EDGE = 2

/**
 * A way (Short spread, Long spread), on the raised track. The chosen one keeps the surface under
 * its words (Sell's orange reads 4.24:1 on the accent soft in Live light) inside the shared
 * selected look's accent edge, its name in the accent at 600; the other is bare on the track, as
 * the shared look's other segments. Never a trade colour: green and red mean profit and loss, blue
 * and orange the sides. A price type or a product takes the shared look itself (segmentInk).
 */
export function wayInk(scheme: Scheme, on: boolean): WayInk {
  const { chosen, other } = segmentedLook(scheme)
  return on
    ? {
        plate: tradeSheetLook(scheme).surface,
        edge: chosen.edge,
        name: chosen.text,
        weight: chosen.weight,
      }
    : { plate: other.fill, edge: other.edge, name: other.text, weight: other.weight }
}

/** A side's own colour, for its word in a way's legs: buy blue, sell orange. */
export const sideInk = (side: Side, look: TradeSheetLook): string =>
  side === 'BUY' ? look.buy : look.sell

/** A leg's side, the solid Tag: the on-fill word on the buy blue or the sell orange. */
export function actionInk(side: Side, look: TradeSheetLook): Ink {
  return { plate: sideInk(side, look), edge: 'transparent', ink: look.onFill }
}

/** A bid's or ask's words: the text colour, or the warning colour for No bids and No offers. */
export function quoteInk(priced: boolean, look: TradeSheetLook): string {
  return priced ? look.text : look.warning
}

/** A step's character: the text colour while it moves the lots, text 3 when it cannot. */
export function stepInk(enabled: boolean, look: TradeSheetLook): string {
  return enabled ? look.text : look.text3
}

/** A box's edge: the accent while it has focus, else the edge. */
export function boxEdge(focused: boolean, look: TradeSheetLook): string {
  return focused ? look.accent : look.edge
}

function useLook(): TradeSheetLook {
  return tradeSheetLook(useTheme().scheme)
}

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

/** A bid's or ask's words: `Bid 26,010.00 × 450`, the price alone without a size, else `none`. */
function quoteText(q: { price?: number; qty?: number }, word: 'Bid' | 'Ask', none: string): string {
  if (q.price === undefined) return none
  return `${word} ${fmtPrice(q.price)}${q.qty !== undefined ? ` × ${fmtQty(q.qty)}` : ''}`
}

/** A leg's best bid's and ask's words. */
const figuresOf = (tick: Quote | undefined, row: ArbQuote | undefined): [string, string] => [
  quoteText(top(tick, row, 'buy'), 'Bid', 'No bids'),
  quoteText(top(tick, row, 'sell'), 'Ask', 'No offers'),
]

/** A leg's quantity: `65 (1 × 65)`, with `--` for what does not read. */
function qtyText(lots: number, lotsize: number | null | undefined): string {
  const lot = lotsize ?? 0
  const whole = Number.isInteger(lots) && lots >= 1
  const qty = whole && lot > 0 ? fmtQty(lots * lot) : '--'
  return `${qty} (${whole ? lots : '--'} × ${lot > 0 ? fmtQty(lot) : '--'})`
}

// The form's and a leg's metrics (dp), which the styles below use and legsStack reckons with.
/** The form's inset: the ticket's edit stage. */
const FORM_PAD = 16
/** Between a leg's head and contract and its bid and ask beside them. */
const LEG_GAP = 12
/** Between a leg's side and its name. */
const HEAD_GAP = 8
/** A side tag's inset, inside its 1 dp edge. */
const TAG_PAD = 6
/** A bid or ask cell's inset, inside its 1 dp line. */
const CELL_PAD = 7
/** The quantity's inset at the right, in line with the cells' figures. */
const QTY_PAD = 8
/** Every mono word on a leg (its side, contract, bid, ask and quantity) is 12. */
const LEG_MONO = 12
/** A leg's name is Field's calm label, 14. */
const LEG_NAME = 14
/** Each glyph of the mono face, in em: Menlo's 0.602, "×" and "·" too (Android's is 0.600). */
const MONO_EM = 0.602
/**
 * The widest leg name, "Near · 04 May", in the system face at 500, in em: SF Pro, measured with
 * CoreText on 22 Dec 2026, is 6.60 at 14 dp and narrower as it grows; Roboto is narrower still.
 */
const NAME_EM = 6.61
/** The widest side: SELL. */
const SIDE_GLYPHS = 4
/**
 * The glyphs the bid and ask column is laid out for at the least, `Ask 26,012.80 × 9,999`, so a
 * size that gains a digit does not move the cells.
 */
const QUOTE_GLYPHS = 21

/**
 * Whether the legs' bid, ask and quantity go under their heads rather than beside them (see the
 * departure above): when a leg's head (the widest side and name) or its contract would not fit
 * whole beside a column as wide as its widest figure, or QUOTE_GLYPHS if that is wider. Both legs
 * go alike. `width` is the sheet's, in dp; the OS font scale counts to MAX_SCALE, as the words do.
 */
export function legsStack(p: {
  width: number
  fontScale: number
  legs: readonly { symbol: string; figures: readonly string[]; qty: string }[]
}): boolean {
  const s = Math.min(p.fontScale, MAX_SCALE)
  const glyph = MONO_EM * LEG_MONO * s
  const room = p.width - 2 * FORM_PAD - LEG_GAP
  const head = 2 * (TAG_PAD + 1) + SIDE_GLYPHS * glyph + HEAD_GAP + NAME_EM * LEG_NAME * s
  return p.legs.some((l) => {
    const figures = Math.max(QUOTE_GLYPHS, ...l.figures.map((f) => f.length))
    const column = Math.max(figures * glyph + 2 * (CELL_PAD + 1), l.qty.length * glyph + QTY_PAD)
    return Math.max(head, l.symbol.length * glyph) > room - column
  })
}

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
  const look = useLook()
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
  /** The lots box has focus: its edge takes the accent. */
  const [lotsFocused, setLotsFocused] = useState(false)
  const lotsCursor = useCursorAtEnd(lotsText, () => setLotsFocused(true))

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

  // Each leg's bid and ask go under its head where beside it they would squeeze it (legsStack).
  // Once under, they stay so while the sheet is open: a size that gains and loses a digit never
  // moves the cells to and fro under a finger.
  const { width, fontScale } = useWindowDimensions()
  const crowded = legsStack({
    width,
    fontScale,
    legs: [
      {
        symbol: pair.near.symbol,
        figures: figuresOf(nearTick, row?.near),
        qty: qtyText(lots, pair.near.lotsize),
      },
      {
        symbol: pair.far.symbol,
        figures: figuresOf(farTick, row?.far),
        qty: qtyText(lots, pair.far.lotsize),
      },
    ],
  })
  const [stuck, setStuck] = useState(false)
  useEffect(() => {
    if (crowded) setStuck(true)
  }, [crowded])
  const stacked = crowded || stuck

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
  const canReview = !(issue !== null || viewOnly)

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
    stacked,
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
          <View>
            <View style={styles.head}>
              <Text
                testID="arb-trade-title"
                variant="heading"
                numberOfLines={1}
                maxFontSizeMultiplier={MAX_SCALE}
                style={[styles.title, { color: look.text }]}
              >
                {title}
              </Text>
              <Text
                testID="arb-trade-sub"
                maxFontSizeMultiplier={MAX_SCALE}
                style={[styles.sub, { color: look.text3 }]}
              >
                {`${pair.exchange} · ${dayMonth(pair.near.expiry)} → ${dayMonth(pair.far.expiry)}`}
              </Text>
              {note ? (
                <Text
                  testID="arb-expiry-note"
                  variant="caption"
                  maxFontSizeMultiplier={MAX_SCALE}
                  style={[styles.note, { color: look.text2 }]}
                >
                  {note}
                </Text>
              ) : null}
            </View>
            <View style={[styles.chips, { borderBottomColor: look.line }]}>
              <ModeChips />
            </View>
          </View>
        }
        footer={
          <View style={[styles.footer, { borderTopColor: look.line }]}>
            <ViewOnlyNote />
            {issue !== null ? (
              <Text
                testID="arb-issue"
                tone="loss"
                maxFontSizeMultiplier={MAX_SCALE}
                style={[styles.issue, { color: look.loss }]}
              >
                {issue}
              </Text>
            ) : null}
            <Button
              testID="arb-review"
              title="Review spread"
              disabled={!canReview}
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
            <Text maxFontSizeMultiplier={MAX_SCALE} style={[styles.label, { color: look.text }]}>
              Lots
            </Text>
            <View
              style={[
                styles.stepper,
                { backgroundColor: look.raised, borderColor: boxEdge(lotsFocused, look) },
              ]}
            >
              <StepButton
                testID="arb-lots-dec"
                label="−"
                hint="One lot less"
                edge="right"
                disabled={!(lots > 1)}
                onPress={() => stepLots(-1)}
              />
              <TextInput
                testID="arb-lots"
                accessibilityLabel="Lots"
                value={lotsText}
                onChangeText={setLotsText}
                ref={lotsCursor.ref}
                onFocus={lotsCursor.onFocus}
                onBlur={() => setLotsFocused(false)}
                keyboardType="number-pad"
                maxLength={3}
                maxFontSizeMultiplier={MAX_SCALE}
                style={[styles.lotsInput, { color: look.text }]}
              />
              <StepButton
                testID="arb-lots-inc"
                label="+"
                hint="One lot more"
                edge="left"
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
            <View style={[styles.netBox, { backgroundColor: look.canvas, borderColor: look.line }]}>
              <Text
                testID="arb-net"
                variant="mono"
                maxFontSizeMultiplier={MAX_SCALE}
                style={[styles.net, { color: look.text }]}
              >
                {credit === undefined
                  ? 'Net -- per unit'
                  : `Net ${fmtSigned(credit)} per unit · ${fmtPrice(pct)}% of near mid`}
              </Text>
              {mine !== undefined ? (
                <Text
                  testID="arb-net-mine"
                  variant="mono"
                  maxFontSizeMultiplier={MAX_SCALE}
                  style={[styles.netMine, { color: look.text2 }]}
                >
                  {`At your prices ${fmtSigned(mine)}`}
                </Text>
              ) : null}
            </View>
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
                <Text
                  maxFontSizeMultiplier={MAX_SCALE}
                  style={[styles.linkText, { color: look.text, textDecorationColor: look.text }]}
                >
                  Use live prices
                </Text>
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
  const { scheme } = useTheme()
  const look = tradeSheetLook(scheme)
  const ways: { dir: Direction; id: string; name: string; near: Side; far: Side }[] = [
    { dir: 'SHORT_SPREAD', id: 'arb-dir-short', name: 'Short spread', near: 'BUY', far: 'SELL' },
    { dir: 'LONG_SPREAD', id: 'arb-dir-long', name: 'Long spread', near: 'SELL', far: 'BUY' },
  ]
  const word = (s: Side) => (s === 'BUY' ? 'Buy' : 'Sell')
  const tone = (s: Side) => ({ color: sideInk(s, look), fontWeight: '600' as const })
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel="Direction"
      style={[styles.ways, { backgroundColor: look.raised }]}
    >
      {ways.map((w) => {
        const on = w.dir === p.dir
        const ink = wayInk(scheme, on)
        return (
          <Pressable
            key={w.id}
            testID={w.id}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={`${w.name}: ${word(w.near)} near, ${word(w.far)} far`}
            onPress={() => p.onChange(w.dir)}
            style={[styles.way, { backgroundColor: ink.plate, borderColor: ink.edge }]}
          >
            <Text
              maxFontSizeMultiplier={MAX_SCALE}
              style={[styles.wayName, { color: ink.name, fontWeight: ink.weight }]}
            >
              {w.name}
            </Text>
            <Text maxFontSizeMultiplier={MAX_SCALE} style={[styles.waySub, { color: look.text2 }]}>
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

/**
 * One choice of two, side by side: a Segmented track with the chosen one in the app's shared
 * selected look (src/ui/Segmented), never filled green or red. Each is a 44 dp target; the
 * track's 2 dp inset runs inside it.
 */
function Choice(p: {
  items: { id: string; label: string; on: boolean }[]
  onPick(id: string): void
}) {
  const { scheme } = useTheme()
  const look = tradeSheetLook(scheme)
  return (
    <View style={[styles.choice, { backgroundColor: look.raised }]}>
      {p.items.map((it) => {
        const ink = segmentInk(scheme, it.on)
        return (
          <Pressable
            key={it.id}
            testID={it.id}
            accessibilityRole="button"
            accessibilityState={{ selected: it.on }}
            onPress={() => p.onPick(it.id)}
            style={styles.choiceItem}
          >
            <View
              style={[styles.choicePlate, { backgroundColor: ink.fill, borderColor: ink.edge }]}
            >
              <Text
                maxFontSizeMultiplier={MAX_SCALE}
                numberOfLines={1}
                style={[styles.choiceText, { color: ink.text, fontWeight: ink.weight }]}
              >
                {it.label}
              </Text>
            </View>
          </Pressable>
        )
      })}
    </View>
  )
}

/** A step inside the lots box: a 44 dp target behind a 1 dp line on the lots' side. */
function StepButton(p: {
  testID: string
  label: string
  hint: string
  /** The side the line between it and the lots is drawn on. */
  edge: 'left' | 'right'
  disabled: boolean
  onPress(): void
}) {
  const look = useLook()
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
        p.edge === 'left' ? styles.stepLeft : styles.stepRight,
        { borderColor: look.line },
      ]}
    >
      <Text
        maxFontSizeMultiplier={MAX_SCALE}
        style={[styles.stepText, { color: stepInk(!p.disabled, look) }]}
      >
        {p.label}
      </Text>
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
  /** The bid, ask and quantity go under the head, not beside it (legsStack). */
  stacked: boolean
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
  const look = useLook()
  const [focused, setFocused] = useState(false)
  const { which, leg } = p
  const cursor = useCursorAtEnd(p.price, () => {
    setFocused(true)
    p.onFocusPrice(which)
  })
  const ids = LEG_IDS[which]
  const tag = actionInk(p.action, look)
  // the field goes at MARKET, and a field that goes with the focus may never hear its blur
  useEffect(() => {
    if (p.pricetype !== 'LIMIT') setFocused(false)
  }, [p.pricetype])
  const bid = top(p.tick, p.row, 'buy')
  const ask = top(p.tick, p.row, 'sell')
  const flash = {
    bid: useFlash(`${leg.exchange}:${leg.symbol}:bid`, bid.price, p.reduceMotion),
    ask: useFlash(`${leg.exchange}:${leg.symbol}:ask`, ask.price, p.reduceMotion),
  }
  return (
    <View
      testID={ids.leg}
      onLayout={(e) => p.onPlace(which, { legY: e.nativeEvent.layout.y })}
      style={[styles.leg, { borderTopColor: look.line }]}
    >
      <View style={p.stacked ? styles.legStacked : styles.legTop}>
        <View style={p.stacked ? styles.legHeadStacked : styles.legLeft}>
          <View style={styles.legHead}>
            <View style={[styles.tag, { backgroundColor: tag.plate, borderColor: tag.edge }]}>
              <Text
                testID={ids.action}
                maxFontSizeMultiplier={MAX_SCALE}
                style={[styles.tagText, { color: tag.ink }]}
              >
                {p.action}
              </Text>
            </View>
            <Text maxFontSizeMultiplier={MAX_SCALE} style={[styles.label, { color: look.text }]}>
              {`${which === 'near' ? 'Near' : 'Far'} · ${dayMonth(leg.expiry)}`}
            </Text>
          </View>
          {/* beside the cells legsStack keeps it room for the whole contract; under them it may
              wrap, but is never cut */}
          <Text
            numberOfLines={p.stacked ? undefined : 1}
            ellipsizeMode="middle"
            maxFontSizeMultiplier={MAX_SCALE}
            style={[styles.symbol, { color: look.text2 }]}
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
              style={[styles.quoteCell, { backgroundColor: look.raised, borderColor: look.line }]}
            >
              <View style={[styles.quoteBox, flash[k] !== null && { backgroundColor: flash[k] }]}>
                <Text
                  testID={ids[k]}
                  variant="mono"
                  maxFontSizeMultiplier={MAX_SCALE}
                  style={[styles.quote, { color: quoteInk(q.price !== undefined, look) }]}
                >
                  {quoteText(q, word, none)}
                </Text>
              </View>
            </Pressable>
          ))}
          <Text
            testID={ids.qty}
            variant="mono"
            maxFontSizeMultiplier={MAX_SCALE}
            style={[styles.quote, styles.qty, { color: look.text3 }]}
          >
            {qtyText(p.lots, leg.lotsize)}
          </Text>
        </View>
      </View>
      {p.pricetype === 'LIMIT' ? (
        <TextInput
          testID={ids.price}
          accessibilityLabel={`${which === 'near' ? 'Near' : 'Far'} leg limit price`}
          value={p.price}
          onChangeText={p.onPrice}
          ref={cursor.ref}
          onFocus={cursor.onFocus}
          onBlur={() => {
            setFocused(false)
            p.onBlurPrice(which)
          }}
          onLayout={(e) =>
            p.onPlace(which, {
              fieldY: e.nativeEvent.layout.y,
              fieldHeight: e.nativeEvent.layout.height,
            })
          }
          placeholder={`${which === 'near' ? 'Near' : 'Far'} leg limit price`}
          placeholderTextColor={look.text3}
          keyboardType="decimal-pad"
          maxFontSizeMultiplier={MAX_SCALE}
          style={[
            styles.priceInput,
            {
              color: look.text,
              backgroundColor: look.raised,
              borderColor: boxEdge(focused, look),
            },
          ]}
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
  const trade = useLook()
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
  // the ticket's head, 16 dp in: the title over its caption, 2 dp apart (the shared sheet's handle
  // sits over it)
  head: { paddingHorizontal: 16, gap: 2 },
  // MobileSheet's title
  title: { fontSize: 18, lineHeight: 28, fontWeight: '600' },
  // the ticket's caption
  sub: { fontFamily: MONO_FONT, fontSize: 12, lineHeight: 16 },
  note: { fontSize: 12, lineHeight: 16 },
  // the ticket's status chips: 8 dp over, 12 under, 16 in, over a 1 dp rule
  chips: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12, borderBottomWidth: 1 },
  // the ticket's edit stage: 16 dp in, 16 between its parts
  form: { padding: FORM_PAD, gap: 16 },
  // MobileSheet's footer: 12 by 16 under a 1 dp rule, 8 between its parts
  footer: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 8,
    borderTopWidth: 1,
  },
  // the ticket's issue line
  issue: { fontSize: 14, lineHeight: 20 },
  // a Segmented track, radius 6, 2 dp in; a way's segment is at least 52 dp for its two lines,
  // 7 by 5 dp in inside its 2 dp edge (each way has it, the other's clear, so a choice moves no
  // word)
  ways: { flexDirection: 'row', padding: 2, borderRadius: 6 },
  way: {
    flex: 1,
    minWidth: 0,
    minHeight: 52,
    borderRadius: 4,
    borderWidth: WAY_EDGE,
    paddingHorizontal: 7,
    paddingVertical: 5,
    justifyContent: 'center',
  },
  wayName: { fontSize: 14, lineHeight: 20 },
  waySub: { fontSize: 12, lineHeight: 16 },
  pairs: { flexDirection: 'row', gap: 8 },
  // Segmented at 44: radius 6, 2 dp in; the inset runs inside each 44 dp target
  choice: {
    flex: 1,
    flexDirection: 'row',
    minHeight: 44,
    paddingHorizontal: 2,
    borderRadius: 6,
  },
  choiceItem: { flex: 1, minWidth: 0, minHeight: 44, paddingVertical: 2 },
  choicePlate: {
    flex: 1,
    paddingHorizontal: 4,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  choiceText: { fontFamily: MONO_FONT, fontSize: 14, lineHeight: 20 },
  lotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  // Field's calm label
  label: { fontSize: LEG_NAME, lineHeight: 20, fontWeight: '500' },
  // Input at 44 with its steppers: one box inside a 1 dp edge, radius 6
  stepper: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderWidth: 1,
    borderRadius: 6,
    overflow: 'hidden',
  },
  // a 44 dp step behind a 1 dp line on the lots' side
  step: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  stepLeft: { borderLeftWidth: 1 },
  stepRight: { borderRightWidth: 1 },
  stepText: { fontSize: 20, fontWeight: '600' },
  lotsInput: {
    minWidth: 64,
    minHeight: 44,
    paddingHorizontal: 8,
    paddingVertical: 0,
    textAlign: 'center',
    fontFamily: MONO_FONT,
    fontSize: 14,
    lineHeight: 20,
    fontVariant: ['tabular-nums'],
  },
  // a leg under a 1 dp rule, 12 dp below it, 8 between its rows
  leg: { borderTopWidth: 1, paddingTop: 12, gap: 8 },
  // its head and contract beside its bid, ask and quantity, 12 dp apart
  legTop: { flexDirection: 'row', gap: LEG_GAP },
  legLeft: { flex: 1, minWidth: 0, gap: 4 },
  // or, where that would squeeze them (legsStack), the bid, ask and quantity under the head and
  // contract, the leg's whole width, 8 dp under them as between the leg's rows
  legStacked: { flexDirection: 'column', gap: 8 },
  legHeadStacked: { gap: 4 },
  legHead: { flexDirection: 'row', alignItems: 'center', gap: HEAD_GAP },
  // Tag (solid): at least 20 high, 6 dp in, radius 4, a 1 dp edge
  tag: {
    minHeight: 20,
    paddingHorizontal: TAG_PAD,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tagText: { fontFamily: MONO_FONT, fontSize: LEG_MONO, lineHeight: 16, fontWeight: '500' },
  // LegQuote's symbol line
  symbol: { fontFamily: MONO_FONT, fontSize: LEG_MONO, lineHeight: 16, fontWeight: '500' },
  legRight: { alignItems: 'flex-end', gap: 4 },
  quote: { fontFamily: MONO_FONT, fontSize: LEG_MONO, lineHeight: 16 },
  // a secondary Button 44 dp high the column's width, its text at the right, 7 dp in
  quoteCell: {
    alignSelf: 'stretch',
    minHeight: 44,
    alignItems: 'flex-end',
    justifyContent: 'center',
    paddingHorizontal: CELL_PAD,
    borderRadius: 6,
    borderWidth: 1,
  },
  // the flash's tint reaches just past the text, as on the option chain's prices
  quoteBox: { borderRadius: 4, paddingHorizontal: 4, marginHorizontal: -4 },
  // in line with the cells' text above it (7 dp in and the 1 dp line)
  qty: { paddingRight: QTY_PAD },
  // Input at 44, number kind: a 1 dp edge, radius 6, 11 dp in, the price mono at the right
  priceInput: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 11,
    paddingVertical: 0,
    textAlign: 'right',
    fontFamily: MONO_FONT,
    fontSize: 14,
    lineHeight: 20,
    fontVariant: ['tabular-nums'],
  },
  nets: { gap: 4 },
  // the ticket's margin box: radius 6, a 1 dp line, 10 by 12 dp in, 2 between its lines
  netBox: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 6,
    borderWidth: 1,
    gap: 2,
  },
  net: { fontFamily: MONO_FONT, fontSize: 14, lineHeight: 20, fontWeight: '500' },
  netMine: { fontFamily: MONO_FONT, fontSize: 12, lineHeight: 16 },
  // Button (link): 4 dp in, set back by as much so its word lines up with the form
  link: {
    minHeight: 44,
    justifyContent: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: 4,
    marginHorizontal: -4,
  },
  linkText: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
    textDecorationLine: 'underline',
  },
})
