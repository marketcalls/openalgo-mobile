// A tool page's order, held for review (design 7.7, 7.10): the page's placeorder waits in the
// gateway until this sheet settles it, with the ticket's safety. The order is read strictly, so
// the review shows it as it will go; the server's mode is read for the review and again before
// the send; no biometrics for a live order (owner, 2026-11-28); one confirm at a time, held on the
// new-order scope until its outcome is known (another ticket's order waits for it, and it for
// theirs); sent once, never again. An outcome that may hide a placed order is checked against
// the order book, never re-sent. The page gets the server's own reply shape.
// - The send begins (held.begin) only once the mode and the live confirm have passed: until
//   then a page that gives up, or a tool that is left, answers "cancelled" and nothing goes.
// - While the order is on its way the sheet cannot be dismissed; if the tool goes meanwhile, the
//   outcome shows as a toast.
// - The page's next orders wait in the gateway, first in, first out; the sheet says how many
//   (`tool-held-queue`) and shows the next once this one is done with, each with its own review.
// The v3 look: no board draws this sheet (the boards of the Paper file "OpenAlgo Mobile v3", page
// "PaA Tools", draw the Tools tab, Arbitrage and a hosted tool's frame), so it follows the closest
// spec, the order ticket's review and result: the component "OrderTicket" (CaEO) at its review and
// result stages on the boards "Order ticket / Live dark / Review" (a6UE) and "Order ticket / Live
// dark / Placed" (a6UJ), with "Order ticket / Live light" (a6U4) for the light look, in a
// "MobileSheet" (CaE6) whose footer holds the actions. A 4 dp rule in the side's colour (buy blue,
// sell orange) heads the sheet; the head is the side in its colour and the symbol in the text
// colour, the mono face 18 (600) on a 28 dp line, over the caption (exchange, product and the tool)
// in mono 12 on 16 in text 3, with the mode 8 dp under it as the board's status chips row places
// it (a6UH.r). The review's body is the order ticket's own (ReviewStep). An outcome sits in the board's result card:
// the canvas ground inside a 1 dp line, radius 6, 16 dp padding and 6 between its lines, the line
// in the sans face 14 on 20 in the text colour and the wait under it in text 2; the result's parts
// 16 apart. The footer is the sheet's: a 1 dp line over it, 12 dp above its parts and 8 between
// them, the queue line in the sans face 12 on 16 in text 2.
// Departures, each to keep what the sheet already promised:
// - The sheet's own frame (its ground, corners, grabber, scrim and shadow) stays the shared Sheet's
//   (src/ui/Sheet), which every sheet in the app uses, so it draws on the surface rather than the
//   board's overlay ground; every word keeps 4.5:1 on either.
// - The shared Sheet pads its card by 16 dp and does not clip it, so the side's rule sits inside
//   that padding, across the content's width, rather than at the card's top edge; the footer's
//   line spans the content's width the same way.
// - No close cross at the head's right: Cancel (and Done) stays the way out, with the backdrop and
//   Android's back, and a cross beside them would be a second way to do the same thing.
// - The mode is said once: ReviewStep's mode badge sits where the board's status chips row puts
//   the plate, 8 dp under the head, and there is no Review heading with a second one beside it.
//   The head has the sheet's whole width (review 2026-12-22: beside the badge, a long option's
//   head was cut on a 360 dp phone).
// - The side and the symbol are one line of text, the side in its colour, a space, then the symbol,
//   rather than two boxes 8 dp apart: the mono space stands in for the gap, and the line still reads
//   as the order ("SELL NIFTY…") to a screen reader. The head is the one place the review shows the
//   contract, so the line is never cut at its end: it shrinks to fit the head's width, to 0.75 of
//   the board's 18 at the least (reckoned here: React Native ignores minimumFontScale), and a line
//   still too long is cut in the middle, so the side, the strike and CE or PE stay (headSize).
// - The result card has no tick and no "Order placed": the sheet shows an outcome being checked or
//   not known, and keeps its own words.
// - The buttons keep the shared Button's 48 dp target, where the board draws 44.
// - Paper sets Mona Sans and Geist Mono, which the app does not bundle: the system face and the
//   platform mono stand in.
import { type Href, useRouter } from 'expo-router'
import {
  type JSX,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import {
  BackHandler,
  Platform,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useStore } from 'zustand'
import { ApiError } from '~/core/http/errors'
import { log } from '~/core/log/logger'
import { notifyError, notifySuccess, notifyWarning } from '~/core/platform/haptics'
import { qk } from '~/core/query/keys'
import { useServices } from '~/core/services/services'
import type { DomReply } from '~/dom/bridge/protocol'
import { CANCELLED_COPY, type HeldWrite, type HeldWrites } from '~/dom/gateway/heldWrites'
import { fromApiError } from '~/dom/gateway/requests'
import { canConfirm, ReviewStep } from '~/features/order'
import { useIsEvented } from '~/market/books/queries'
import type { Orderbook } from '~/market/books/schemas'
import { LiveSurpriseNotice } from '~/market/components/LiveSurpriseNotice'
import { QUEUED_COPY } from '~/market/components/SessionBanners'
import { useInstrument } from '~/market/instruments/useInstrument'
import { orderBookHref } from '~/market/links'
import type { AnalyzerMode } from '~/market/orders/analyzerGate'
import { confirmLiveOrder } from '~/market/orders/confirmLive'
import { liveRiskNotice } from '~/market/orders/liveRisk'
import { CHECKING, modeChanged, NOT_CHECKED, orderTerms } from '~/market/orders/outcome'
import {
  placementOutcome,
  type Reconcile,
  reconcileText,
  resultLine,
  type Sent,
  waitText,
} from '~/market/orders/result'
import { PlaceReplySchema } from '~/market/orders/schemas'
import { LIVE_SURPRISE, submitOrderAction } from '~/market/orders/submit'
import type { OrderPlan } from '~/market/orders/ticket'
import { useConfirmedReview } from '~/market/orders/useConfirmedReview'
import { useFreshBook } from '~/market/orders/useFreshBook'
import { useBrokerBlocked } from '~/market/session'
import { useTrading } from '~/market/trading'
import type { Side } from '~/market/types'
import { Button } from '~/ui/Button'
import { SHEET_PAD, Sheet } from '~/ui/Sheet'
import { Skeleton } from '~/ui/Skeleton'
import { Text } from '~/ui/Text'
import { toast } from '~/ui/Toast'
import { type Scheme, useTheme } from '~/ui/theme'
import { type HeldOrder, heldQueueLine, readHeldOrder, toolOf, UNREADABLE_ORDER } from '../model'

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** The held order sheet's colours for one look: literal copies of the spec's values. */
export type HeldOrderLook = {
  /**
   * The spec's sheet ground, kept for reference: the shared Sheet draws its own (the surface), and
   * every word on the sheet is checked against both.
   */
  overlay: string
  /** The outcome card's ground. */
  canvas: string
  /** The outcome card's edge, and the line over the footer. */
  line: string
  /** The symbol, and the outcome's line. */
  text: string
  /** The outcome's wait, and the queue line. */
  text2: string
  /** The head's caption: the exchange, the product and the tool. */
  text3: string
  /** A BUY's rule and word. */
  buy: string
  /** A SELL's rule and word. */
  sell: string
}

// Read from the Paper file "OpenAlgo Mobile v3": boards "Order ticket / Live dark / Review" (a6UE;
// ticket a6UH.f, rule a6UH.g, head a6UH.j, review a6UH.S), "Order ticket / Live dark / Placed"
// (a6UJ; result a6UM.ab, card a6UM.ac, its lines a6UM.ag and a6UM.ah) and "Order ticket / Live
// light" (a6U4; ticket a6U7.f, rule a6U7.g, head a6U7.j), the components OrderTicket (CaEO) and
// MobileSheet (CaE6; its footer).
const HELD_ORDER_LIGHT: HeldOrderLook = {
  overlay: '#ffffff',
  canvas: '#f5f5f5',
  line: '#e3e3e3',
  text: '#0f0f0f',
  text2: '#525252',
  text3: '#6e6e6e',
  buy: '#1957d2',
  sell: '#c14900',
}

const HELD_ORDER_DARK: HeldOrderLook = {
  overlay: '#171717',
  canvas: '#040404',
  line: '#1e1e1e',
  text: '#f3f3f3',
  text2: '#ababab',
  text3: '#828282',
  buy: '#5ea1ff',
  sell: '#fe973b',
}

/** The held order sheet's colours for one look (Live light or Live dark). */
export function heldOrderLook(scheme: Scheme): HeldOrderLook {
  return scheme === 'dark' ? HELD_ORDER_DARK : HELD_ORDER_LIGHT
}

/** The side's colour: buy blue, sell orange. */
export const heldSideInk = (side: Side, look: HeldOrderLook): string =>
  side === 'BUY' ? look.buy : look.sell

/** The 4 dp rule in the side's colour that heads the sheet. */
export function HeldRule({ side }: { side: Side }) {
  const { scheme } = useTheme()
  const look = heldOrderLook(scheme)
  return (
    <View
      testID="tool-held-rule"
      style={[styles.rule, { backgroundColor: heldSideInk(side, look) }]}
    />
  )
}

/** The head's type size, the board's mono 18 (sp, before the OS font scale). */
const HEAD_SIZE = 18
/** The least the head shrinks to, as a share of HEAD_SIZE: past it the line is cut in the middle. */
export const HEAD_LEAST = 0.75
/**
 * The mono face's advance, in em: a little over Menlo's 0.602 (regular and bold, CoreText) and
 * Android's monospace, Droid Sans Mono, 0.600 by its metrics, so a line reckoned to fit does.
 */
const MONO_EM = 0.61

/**
 * The head's type size (sp, before the OS font scale) that shows `line` whole in `room` dp at the
 * OS `fontScale`: the board's 18 where it fits, else smaller, to HEAD_LEAST of it at the least;
 * React Native ignores minimumFontScale, so the size is reckoned here from the glyphs' advance. A
 * line still too long is cut in the middle (HeldHead), never at its end. In quarter points, down.
 */
export function headSize(line: string, room: number, fontScale: number): number {
  const whole = room / (line.length * MONO_EM * fontScale)
  const size = Math.min(HEAD_SIZE, Math.max(HEAD_SIZE * HEAD_LEAST, whole))
  return Math.floor(size * 4) / 4
}

/**
 * The order's head: the side in its colour and the symbol, over the caption (`meta`), or a
 * skeleton while the contract is being read (`meta` null). The line is sized to the head's width
 * (headSize): the sheet's, the window less its padding, until the head is laid out.
 */
export function HeldHead({
  side,
  symbol,
  meta,
}: {
  side: Side
  symbol: string
  meta: string | null
}) {
  const { scheme } = useTheme()
  const look = heldOrderLook(scheme)
  const { width, fontScale } = useWindowDimensions()
  const [laid, setLaid] = useState<number | null>(null)
  const fit = { fontSize: headSize(`${side} ${symbol}`, laid ?? width - 2 * SHEET_PAD, fontScale) }
  return (
    <View
      testID="tool-held-head"
      style={styles.head}
      onLayout={(e) => setLaid(e.nativeEvent.layout.width)}
    >
      <Text
        testID="tool-held-headline"
        style={[styles.headline, fit, { color: look.text }]}
        numberOfLines={1}
        ellipsizeMode="middle"
      >
        <Text
          testID="tool-held-side"
          style={[styles.headline, fit, { color: heldSideInk(side, look) }]}
        >
          {side}
        </Text>
        {` ${symbol}`}
      </Text>
      {meta === null ? (
        <Skeleton rows={1} />
      ) : (
        <Text
          testID="tool-held-meta"
          style={[styles.meta, { color: look.text3 }]}
          numberOfLines={1}
        >
          {meta}
        </Text>
      )}
    </View>
  )
}

/** An outcome in the board's result card: its line, and how long it may take when known. */
export function HeldOutcome({ line, wait }: { line: string; wait: string | null }) {
  const { scheme } = useTheme()
  const look = heldOrderLook(scheme)
  return (
    <View
      testID="tool-held-outcome"
      style={[styles.outcome, { backgroundColor: look.canvas, borderColor: look.line }]}
    >
      <Text testID="tool-held-result" style={[styles.outcomeLine, { color: look.text }]}>
        {line}
      </Text>
      {wait !== null ? (
        <Text testID="tool-held-result-wait" style={[styles.outcomeLine, { color: look.text2 }]}>
          {wait}
        </Text>
      ) : null}
    </View>
  )
}

/** The sheet's fixed footer: the line over it, the queue line when orders wait, then the actions. */
export function HeldFooter({
  more,
  bottom,
  children,
}: {
  /** The held orders behind this one. */
  more: number
  /** The bottom inset the footer keeps clear. */
  bottom: number
  children: ReactNode
}) {
  const { scheme } = useTheme()
  const look = heldOrderLook(scheme)
  return (
    <View
      testID="tool-held-footer"
      style={[styles.footer, { paddingBottom: bottom, borderTopColor: look.line }]}
    >
      {more > 0 ? (
        <Text
          testID="tool-held-queue"
          style={[styles.queue, { color: look.text2 }]}
          numberOfLines={1}
        >
          {heldQueueLine(more)}
        </Text>
      ) : null}
      {children}
    </View>
  )
}

/** The toast when the tool goes while its order is on its way. */
export const STILL_SENDING = 'Your order is still being sent. Its outcome will show here.'
const NOT_SENT = 'The order was not sent.'
/** The page gave up on its order before the send began. */
export const WITHDRAWN = 'The tool withdrew this order, so it was not sent.'

/** The page's reply for an order the review did not send. */
const CANCELLED: DomReply = { status: 400, body: { status: 'error', message: CANCELLED_COPY } }

/**
 * What `send` throws when the hold is gone as the send would begin (the page gave up, or the
 * tool was left during the live confirm): nothing is sent. A Validation error, so
 * submitOrderAction answers it as an error that never went, not as an outcome to check.
 */
const NOT_HELD = new ApiError({ kind: 'Validation', status: 0, endpoint: 'placeorder' })

type Step =
  | { kind: 'review'; mode: AnalyzerMode | null; readError?: unknown; notice?: string }
  | { kind: 'sending'; mode: AnalyzerMode }
  /** The server took it LIVE after an ANALYZE review: the danger notice, until Done. */
  | { kind: 'surprise' }
  /** It may have gone: the order book is being read (`check` null) or has been. */
  | { kind: 'maybe'; check: Reconcile | null; waitSec?: number }

/** The order book was never read for it: "Couldn't check the order book" (reconcileText). */
const UNCHECKED: Reconcile = { kind: 'single', checked: false, status: null, earlier: false }

const orderIds = (b: Orderbook | undefined): string[] => b?.orders.map((o) => o.orderid) ?? []

/** The order as the reconcile reads the book for it: the page's strategy is its own. */
const planOf = (o: HeldOrder): OrderPlan => ({
  kind: 'single',
  spec: {
    exchange: o.exchange,
    symbol: o.symbol,
    action: o.action,
    quantity: o.quantity,
    pricetype: o.pricetype,
    product: o.product,
    price: o.price,
    trigger_price: o.trigger_price,
  },
})

/**
 * The review of the order a tool page holds, one at a time: the next shows once this one is
 * done with. Null while nothing is held.
 */
export function HeldOrderSheet({ held }: { held: HeldWrites }): JSX.Element | null {
  // a held basket has its own review (HeldBasketSheet)
  const current = useStore(held, (st) =>
    st.current?.endpoint === 'placeorder' ? st.current : null,
  )
  const shownNow = useStore(held, (st) => st.current)
  const waiting = useStore(held, (st) => st.waiting)
  /** The write on the sheet: it stays there after it is settled, while its outcome shows. */
  const [pinned, setPinned] = useState<HeldWrite | null>(null)
  useEffect(() => {
    if (pinned !== null || current === null) return
    // Only a write the store still holds is pinned. An unreadable one is settled by its view's
    // mount effect, which runs before this one in the same commit: this render's `current` is
    // then already answered, and pinning it would hide every later write behind it.
    if (held.getState().current?.id === current.id) setPinned(current)
  }, [pinned, current, held])
  const done = useCallback(() => setPinned(null), [])
  const write = pinned ?? current
  if (write === null) return null
  // Behind the write on show: those waiting, and the next, once this one is answered while its
  // outcome still shows.
  const more = waiting + (shownNow !== null && shownNow.id !== write.id ? 1 : 0)
  return (
    <HeldWriteView
      key={write.id}
      held={held}
      write={write}
      live={current?.id === write.id}
      more={more}
      onDone={done}
    />
  )
}

function HeldWriteView(p: {
  held: HeldWrites
  write: HeldWrite
  live: boolean
  more: number
  onDone: () => void
}) {
  const order = useMemo(() => readHeldOrder(p.write.body), [p.write])
  const { held, write, onDone } = p
  // An order the review cannot show as it would go is answered at once, and nothing is sent.
  useEffect(() => {
    if (order !== null) return
    held.settle(write.id, {
      status: 400,
      body: { status: 'error', message: UNREADABLE_ORDER },
    })
    onDone()
  }, [order, held, write, onDone])
  if (order === null) return null
  return <HeldReview {...p} order={order} />
}

function HeldReview({
  held,
  write,
  order,
  live,
  more,
  onDone,
}: {
  held: HeldWrites
  write: HeldWrite
  order: HeldOrder
  live: boolean
  /** The held orders behind this one. */
  more: number
  onDone: () => void
}) {
  const s = useServices()
  const trading = useTrading()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const blocked = useBrokerBlocked()
  const isEvented = useIsEvented()
  const inst = useInstrument(order.exchange, order.symbol)
  const [step, setStep] = useState<Step>({ kind: 'review', mode: null })
  const stillHeld = useRef(live)
  stillHeld.current = live
  // Android draws a Modal in a window of its own, above the app's lock cover (LockOverlay.tsx;
  // iOS puts the cover above every window): while the app is locked the review is not shown, and
  // it comes back as it was once unlocked. A confirm never goes while locked, on any platform.
  const locked = useSyncExternalStore(s.lock.subscribe, s.lock.isLocked)
  const hidden = locked && Platform.OS === 'android'
  const hiddenRef = useRef(hidden)
  hiddenRef.current = hidden

  const readFresh = useFreshBook()
  const pid = s.profile.get().id
  const readIds = useCallback(async () => orderIds(await readFresh()), [readFresh])
  const cachedIds = useCallback(
    () => orderIds(s.queryClient.getQueryData<Orderbook>(qk.orderbook(pid))),
    [s, pid],
  )
  const sending = step.kind === 'sending'
  const shell = useConfirmedReview({
    onReview: step.kind === 'review',
    sending,
    stillSending: STILL_SENDING,
    readIds,
    cachedIds,
  })
  const { book, guard, otherOut, earlierLine } = shell

  const readMode = () =>
    shell.readMode((r) =>
      setStep((st) =>
        st.kind !== 'review'
          ? st
          : 'mode' in r
            ? { ...st, mode: r.mode, readError: undefined }
            : { ...st, readError: r.error },
      ),
    )
  // The review reads the server's mode and, afresh, the order book (ruling 26).
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, as the review opens
  useEffect(() => {
    book.read()
    readMode()
  }, [])

  // The hold went before a send began (the page gave up, or the tool reset it): nothing to review.
  useEffect(() => {
    if (!live && step.kind === 'review') onDone()
  }, [live, step.kind, onDone])

  /** Whether this write has been answered: an unexpected throw never answers it twice. */
  const answered = useRef(false)
  const answer = (reply: DomReply) => {
    answered.current = true
    held.settle(write.id, reply)
  }

  /** Backdrop, Android back and Cancel: a review is cancelled; an outcome on show is put away. */
  const close = () => {
    if (step.kind === 'sending') return
    if (step.kind === 'review') answer(CANCELLED)
    onDone()
  }
  const closeRef = useRef(close)
  closeRef.current = close
  // Android's back reaches the sheet first, never the page or the stack; while the order is on
  // its way the sheet's hold takes it (useHoldSheet).
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      // a back on the lock cover never cancels a review nobody can see
      if (!hiddenRef.current) closeRef.current()
      return true
    })
    return () => sub.remove()
  }, [])

  // the book's own stack screen over the tool, not the Orders tab (that would stack a second tab
  // shell): its Back returns to the live page (ux-bar F12-04)
  const viewOrderbook = () => {
    onDone()
    router.push(orderBookHref({ segment: 'all' }) as Href)
  }

  /**
   * Something threw while the order was handled (a bug, never an outcome): the page is answered
   * and the sheet can go, so neither waits for ever. Before the send began nothing went; after,
   * it may have, so the page hears that, nothing is sent again, and the order book tells.
   */
  const afterThrow = (begun: boolean, e: unknown) => {
    log.warn('tool', `held order: ${e instanceof Error ? e.message : String(e)}`)
    notifyError()
    if (!begun) {
      if (!answered.current) answer(CANCELLED)
      shell.onSheet(onDone, NOT_SENT)
      return
    }
    if (!answered.current) answer({ status: 502, body: { status: 'error', message: CHECKING } })
    shell.onSheet(() => setStep({ kind: 'maybe', check: UNCHECKED }), NOT_CHECKED)
  }

  const confirm = (shownMode: AnalyzerMode) =>
    shell.confirm(
      () => stillHeld.current && !s.lock.isLocked(),
      async () => {
        let begun = false
        try {
          await sendHeld(shownMode, () => {
            begun = true
          })
        } catch (e) {
          afterThrow(begun, e)
        }
      },
    )

  const sendHeld = async (shownMode: AnalyzerMode, onBegun: () => void) => {
    setStep({ kind: 'sending', mode: shownMode })
    // `send` takes the snapshot just before the request; until then nothing is known.
    const sent: Sent = { at: Date.now(), knownIds: new Set(), complete: false }
    const send = () => {
      if (!held.begin(write.id)) throw NOT_HELD
      onBegun()
      Object.assign(sent, book.snapshot(), { at: Date.now() })
      return s.api.call('placeorder', order, PlaceReplySchema)
    }
    const out = await submitOrderAction({
      kind: 'place',
      shownMode,
      send,
      gate: trading.analyzer,
      riskNotice: liveRiskNotice,
      confirmLive: confirmLiveOrder,
      books: s.books,
    })
    if (out.kind === 'error' && out.error === NOT_HELD) {
      // the page was answered "cancelled" when it gave up
      shell.onSheet(() => {
        toast(WITHDRAWN)
        onDone()
      }, WITHDRAWN)
      return
    }
    if (
      out.kind === 'error' &&
      !(out.error.kind === 'Server' && out.error.endpoint === 'placeorder')
    ) {
      // refused, or the mode could not be read: its status and the app's words for it
      notifyError()
      const reply = fromApiError(out.error)
      answer(reply)
      shell.onSheet(onDone, String((reply.body as { message: string }).message))
      return
    }
    const r = placementOutcome(out, {
      plan: planOf(order),
      sent,
      // Each check read goes out after the order, never joined to one sent before it.
      fetchOrders: () => trading.orders.orderbook({ fresh: true }),
    })
    switch (r.kind) {
      case 'result': {
        const res = r.result
        if (res.kind === 'queued') {
          // the server's own queued reply (order_router_service.py queue_order)
          const pendingId =
            out.kind === 'done' && out.reply.kind === 'queued' ? out.reply.pendingId : ''
          notifySuccess()
          answer({
            status: 200,
            body: {
              status: 'success',
              mode: 'semi_auto',
              pending_order_id: pendingId,
              message: QUEUED_COPY,
            },
          })
          shell.onSheet(onDone, resultLine(res))
          return
        }
        // a placeorder reply is never a split's (PlaceReplySchema): afterThrow, if it were
        if (res.kind !== 'placed') throw new Error(`a placeorder outcome of kind ${res.kind}`)
        answer({ status: 200, body: { status: 'success', orderid: res.orderid } })
        // Ruling 12 and T11: the app's own order, so its event should follow.
        if (isEvented()) trading.eventWatch.expect(res.orderid)
        if (res.liveSurprise) {
          // The review showed ANALYZE, but the server placed it LIVE: never a success.
          notifyError()
          shell.onSheet(() => setStep({ kind: 'surprise' }), resultLine(res))
          return
        }
        notifySuccess()
        shell.onSheet(onDone, resultLine(res))
        return
      }
      case 'unknown':
        // It may have gone: the order book says what happened. Nothing is sent again. The
        // check runs to its end even when the sheet has closed, and then shows as a toast.
        notifyWarning()
        answer({ status: 502, body: { status: 'error', message: CHECKING } })
        shell.checking()
        shell.onSheet(() => setStep({ kind: 'maybe', check: null, waitSec: r.waitSec }), CHECKING)
        {
          const check = await r.check()
          shell.onSheet(
            () => setStep({ kind: 'maybe', check }),
            resultLine({ kind: 'maybe', check }),
          )
        }
        return
      case 'semi_auto_blocked':
        notifyError()
        answer({ status: 403, body: { status: 'error', message: r.message } })
        shell.onSheet(onDone, r.message)
        return
      case 'mode_changed':
        // Nothing went: the review shows again in the new mode, and reads its book.
        shell.modeChanged(
          r.now,
          () => setStep({ kind: 'review', mode: r.now, notice: modeChanged(r.now) }),
          NOT_SENT,
        )
        return
      case 'cancelled':
        if (r.message !== undefined) {
          // the live check failed rather than the trader: the review stays, to try again
          shell.onSheet(
            () => setStep({ kind: 'review', mode: shownMode, notice: r.message }),
            NOT_SENT,
          )
          return
        }
        answer(CANCELLED)
        shell.onSheet(onDone, NOT_SENT)
        return
      case 'refused':
        // a refusal placementOutcome made of an error; errors are answered above
        notifyError()
        answer({ status: 400, body: { status: 'error', message: r.message } })
        shell.onSheet(onDone, r.message)
        return
    }
  }

  const title = toolOf(write.page)?.title ?? write.page
  const reviewing = step.kind === 'review' || step.kind === 'sending'
  const mode = step.kind === 'review' || step.kind === 'sending' ? step.mode : null
  const ready =
    step.kind === 'review' &&
    !inst.loading &&
    !inst.unknown &&
    canConfirm({
      mode,
      bookPending: book.pending,
      otherOut,
      blocked: blocked || guard.busy(),
    })

  const head = (
    <HeldHead
      side={order.action}
      symbol={order.symbol}
      meta={
        inst.loading
          ? null
          : inst.unknown
            ? `${order.exchange} · Expired or unknown`
            : `${order.exchange} · ${order.product} · from ${title}`
      }
    />
  )

  return (
    <Sheet visible={!hidden} onClose={close} dismissible={!sending}>
      <View testID="tool-held-sheet" style={styles.sheet}>
        <HeldRule side={order.action} />
        <ScrollView testID="tool-held-scroll" contentContainerStyle={styles.body}>
          {reviewing ? (
            <ReviewStep
              ids={{
                step: 'tool-held-review',
                mode: 'tool-held-mode',
                summary: 'tool-held-summary',
                notice: 'tool-held-notice',
                earlier: 'tool-held-earlier',
                wait: 'tool-held-wait',
              }}
              title={head}
              modeUnderTitle
              summary={orderTerms(order, inst.meta)}
              split={null}
              side={order.action}
              mode={mode}
              readError={step.kind === 'review' ? step.readError : undefined}
              onRetryRead={() => {
                setStep((st) => (st.kind === 'review' ? { ...st, readError: undefined } : st))
                readMode()
              }}
              bookPending={book.pending}
              otherOut={otherOut}
              earlier={earlierLine}
              notice={step.kind === 'review' ? step.notice : undefined}
              sending={sending}
              blocked={blocked || guard.busy()}
              onConfirm={() => {}}
              onBack={close}
              footer={null}
            />
          ) : step.kind === 'surprise' ? (
            <View style={styles.result}>
              {head}
              <LiveSurpriseNotice text={LIVE_SURPRISE} />
            </View>
          ) : (
            <View style={styles.result}>
              {head}
              <HeldOutcome
                line={step.check === null ? CHECKING : reconcileText(step.check)}
                wait={
                  step.check === null && step.waitSec !== undefined ? waitText(step.waitSec) : null
                }
              />
            </View>
          )}
        </ScrollView>
        <HeldFooter more={more} bottom={insets.bottom}>
          {reviewing ? (
            <>
              <Button
                testID="tool-held-confirm"
                title={`Place ${order.action} order`}
                variant={order.action === 'BUY' ? 'buy' : 'sell'}
                loading={sending}
                disabled={!ready}
                onPress={() => {
                  if (step.kind === 'review' && step.mode !== null) confirm(step.mode)
                }}
              />
              <Button
                testID="tool-held-cancel"
                title="Cancel"
                variant="secondary"
                disabled={sending}
                onPress={close}
              />
            </>
          ) : (
            <>
              {step.kind === 'maybe' ? (
                <Button
                  testID="tool-held-orderbook"
                  title="View in order book"
                  variant="secondary"
                  onPress={viewOrderbook}
                />
              ) : null}
              <Button testID="tool-held-done" title="Done" onPress={close} />
            </>
          )}
        </HeldFooter>
      </View>
    </Sheet>
  )
}

const styles = StyleSheet.create({
  sheet: { flexShrink: 1 },
  // the board's rule, 16 dp over the head (inside the shared Sheet's padding)
  rule: { height: 4, marginBottom: 16 },
  // the board's review and result: their parts 16 apart
  body: { gap: 16, paddingBottom: 16 },
  head: { flex: 1, minWidth: 0, gap: 2 },
  headline: { fontFamily: MONO_FONT, fontSize: 18, lineHeight: 28, fontWeight: '600' },
  meta: { fontFamily: MONO_FONT, fontSize: 12, lineHeight: 16 },
  result: { gap: 16 },
  // the board's result card: a 6 dp radius, a 1 dp line, 16 dp padding and 6 dp between its lines
  outcome: {
    padding: 16,
    gap: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderStyle: 'solid',
  },
  outcomeLine: { fontSize: 14, lineHeight: 20 },
  // the sheet's footer: a 1 dp line over it, 12 dp above its parts and 8 between them
  footer: { gap: 8, paddingTop: 12, borderTopWidth: 1, borderStyle: 'solid' },
  queue: { fontSize: 12, lineHeight: 16 },
})
