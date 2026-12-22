// A tool page's basket, held for review (design 7.7, 7.10; plan F Review Focus 2): the page's
// basketorder waits in the gateway until this sheet settles it. The basket is read strictly, so
// the review shows it as it will go (BasketReview); confirm goes with the ticket's safety, and the
// page gets the server's own reply, or a 200 `{status:'error', message}` for every outcome without
// one (ux-bar XL-1: ExecuteBasketDialog toasts it and keeps Execute enabled).
// - The send begins (held.begin) once confirm has passed the guard. Until then a page that gives
//   up, or a tool that is left, answers "cancelled" and nothing goes, then or later; from then on
//   the page gets the basket's real outcome, and if the tool goes meanwhile it shows as a toast.
// - Before the send, Back, the backdrop, a drag down and Android's back cancel; while it is on its
//   way none of them does anything (ui/BottomSheet's `dismissible`, useHoldSheet). A backdrop tap
//   or a drag down slides the sheet out first: a confirm tapped while it slides wins, the sheet
//   springs back and the page gets the basket's real outcome, never "cancelled".
// - It sits in the tool screen, under the app's lock cover, on every platform: a confirm never
//   goes while locked, and a back on the cover cancels nothing.
// - "View in order book" opens the order book's own stack screen over the tool (not the Orders
//   tab, which would stack a second tab shell), so Back returns to the live page with its legs
//   (ux-bar F12-04).
// The v3 look: no board draws this sheet (the boards of the Paper file "OpenAlgo Mobile v3", page
// "PaA Tools", draw the Tools tab, Arbitrage and a hosted tool's frame, and no board in the file
// draws a basket), so it follows the closest spec: the component "MobileSheet" (CaE6) with its
// title '' (no header row: the review's own head carries the strategy and the mode), in
// "MobileScreen"'s overlay slot, as the boards "Portfolio / Live dark / Position sheet" (a6R0;
// sheet a6RA) and "Portfolio / Live light / Position sheet" (a6SC; sheet a6SE) place it. The sheet
// fills the overlay at full height (BR-1) over the scrim, a grabber at its top, its body the
// basket's review (BasketReview, the order ticket's review board's own look, pinned in
// src/features/order), whose footer, a hairline over it, 12 dp above and below its parts, 8 between
// them and 16 in, is the MobileSheet's footer; the gesture inset is the bottom safe area. The words
// sit on this sheet's ground: the text colour, text 3, buy blue and sell orange for the legs' sides,
// the loss red for a refusal or a failed leg, and the warning for the legging risk and an unclear
// leg, each 4.5:1 on the ground the sheet draws and on the board's (HeldBasketSheet.look.test).
// Departures, and what this file cannot reach:
// - The sheet's own frame (its ground, corners, grabber, scrim and shadow) stays the shared
//   BottomSheet's (src/ui/BottomSheet), which every bottom sheet in the app uses: it draws on the
//   surface rather than the board's overlay ground (one colour in Live light, #0a0a0a for #171717
//   in Live dark), with 16 dp corners for 12, no 1 dp line along its top edge and no shadow; its
//   grabber is 36 by 4 in the accent (the palette's ring) for the board's line-strong, on a 28 dp
//   handle (a 44 dp target with its slop) where the board's grabber row is 16; its backdrop is
//   #00000080 for the board's scrim (#00000099 dark, #0f0f0f80 light). Every word on the sheet
//   keeps 4.5:1 on either ground.
// - Nothing of the review is drawn here: its head, legs, outcome, footer and buttons are
//   BasketReview's, which Arbitrage's trade sheet shares, so its look is pinned where it is drawn.
// - Not this file's to mend: the review's Place and Back, disabled while confirm waits or the
//   basket is on its way, are the shared Button (src/ui/Button), which fades a disabled button
//   (half strength in Live light, a quarter-strength fill under text 3 in Live dark): Place's word
//   is 3.56:1 in Live light and 2.52:1 in Live dark, Back's 3.47:1 in Live light.
import { type Href, useRouter } from 'expo-router'
import { type JSX, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BackHandler, StyleSheet, View } from 'react-native'
import { useStore } from 'zustand'
import { useServices } from '~/core/services/services'
import type { DomReply } from '~/dom/bridge/protocol'
import {
  CANCELLED_COPY,
  type HeldWrite,
  type HeldWrites,
  heldRefusal,
} from '~/dom/gateway/heldWrites'
import { type BasketOutcome, BasketReview } from '~/features/order'
import { orderBookHref } from '~/market/links'
import { parseHeldBasket } from '~/market/orders/basket'
import { CHECKING } from '~/market/orders/outcome'
import { BottomSheet } from '~/ui/BottomSheet'
import type { Scheme } from '~/ui/theme'
import { UNREADABLE_ORDER } from '../model'

/** One full-height snap: the legs and the pinned confirm get the whole screen (BR-1). */
const FULL = [1] as const

/** The held basket sheet's colours for one look: literal copies of the spec's values. */
export type HeldBasketLook = {
  /**
   * The spec's sheet ground, kept for reference: the shared BottomSheet draws its own (the
   * surface), and every word on the sheet is checked against both.
   */
  overlay: string
  /** The shared BottomSheet's ground, which the review sits on. */
  surface: string
  /** The review's summary box (the net and the margin). */
  canvas: string
  /** The sheet's top edge on the spec, and the line over the review's footer. */
  line: string
  /** The spec's grabber, kept for reference (the shared BottomSheet draws its own). */
  lineStrong: string
  /**
   * The spec's scrim, kept for reference: the shared BottomSheet draws its own backdrop. Not a
   * palette role; a colour with its alpha.
   */
  scrim: string
  /** The strategy, the legs, the outcome and the net. */
  text: string
  /** The exchange line, the margin, the reason confirm waits, and the legging risk in ANALYZE. */
  text3: string
  /** A BUY leg's side. */
  buy: string
  /** A SELL leg's side. */
  sell: string
  /** A refusal's notice and a failed leg's line. */
  loss: string
  /** The legging risk while LIVE, and an unclear or missing leg's line. */
  warning: string
}

// Read from the Paper file "OpenAlgo Mobile v3": the component MobileSheet (CaE6) on the boards
// "Portfolio / Live dark / Position sheet" (a6R0; scrim a6RA.c, sheet a6RA.d, grabber a6RA.f) and
// "Portfolio / Live light / Position sheet" (a6SC; scrim a6SE.c, sheet a6SE.d, grabber a6SE.f),
// with the review's inks and summary box from the palette the order ticket's review board (a6UE)
// draws them in, and the surface the shared BottomSheet draws (the palette's card).
const HELD_BASKET_LIGHT: HeldBasketLook = {
  overlay: '#ffffff',
  surface: '#ffffff',
  canvas: '#f5f5f5',
  line: '#e3e3e3',
  lineStrong: '#cacaca',
  scrim: '#0f0f0f80',
  text: '#0f0f0f',
  text3: '#6e6e6e',
  buy: '#1957d2',
  sell: '#c14900',
  loss: '#cd1622',
  warning: '#976200',
}

const HELD_BASKET_DARK: HeldBasketLook = {
  overlay: '#171717',
  surface: '#0a0a0a',
  canvas: '#040404',
  line: '#1e1e1e',
  lineStrong: '#3d3d3d',
  scrim: '#00000099',
  text: '#f3f3f3',
  text3: '#828282',
  buy: '#5ea1ff',
  sell: '#fe973b',
  loss: '#ff5e5e',
  warning: '#f9c635',
}

/** The held basket sheet's colours for one look (Live light or Live dark). */
export function heldBasketLook(scheme: Scheme): HeldBasketLook {
  return scheme === 'dark' ? HELD_BASKET_DARK : HELD_BASKET_LIGHT
}

/**
 * The sheet itself (MobileSheet with no header row, in the overlay slot): the full-height shared
 * BottomSheet over the tool, its body the review, which pins its own footer. It cannot be put away
 * while `dismissible` is false.
 */
export function HeldBasketFrame({
  dismissible,
  onClose,
  children,
}: {
  dismissible: boolean
  onClose(): void
  children: ReactNode
}) {
  return (
    <View style={StyleSheet.absoluteFill}>
      <BottomSheet
        testID="tool-held-basket"
        snapPoints={FULL}
        dismissible={dismissible}
        bodyScrolls={false}
        onClose={onClose}
        header={null}
      >
        {children}
      </BottomSheet>
    </View>
  )
}

/** The page's answer for an outcome, or null while the review goes on (it shows again). */
function replyFor(o: BasketOutcome): DomReply | null {
  switch (o.kind) {
    case 'placed':
      return { status: 200, body: o.raw }
    case 'queued':
      // the server's own queued reply (order_router_service.py queue_order)
      return {
        status: 200,
        body: {
          status: 'success',
          mode: 'semi_auto',
          pending_order_id: o.pendingId,
          message: o.message,
        },
      }
    case 'checking':
      // it may have placed legs: the page hears the app's MaybePlaced copy, never "failed"
      return heldRefusal('basketorder', 502, CHECKING)
    case 'refused':
      return heldRefusal('basketorder', o.status, o.message)
    case 'semi_auto_blocked':
      return heldRefusal('basketorder', 403, o.message)
    case 'cancelled':
      // the trader said no; a live check that failed leaves the review up, to try again
      return o.message === undefined ? heldRefusal('basketorder', 400, CANCELLED_COPY) : null
    case 'mode_changed':
      return null
  }
}

/**
 * The review of the basket a tool page holds, one at a time: the next held write shows once this
 * one is done with. Null while no basket is held.
 */
export function HeldBasketSheet({ held }: { held: HeldWrites }): JSX.Element | null {
  const current = useStore(held, (st) =>
    st.current?.endpoint === 'basketorder' ? st.current : null,
  )
  /** The write on the sheet: it stays there after it is settled, while its outcome shows. */
  const [pinned, setPinned] = useState<HeldWrite | null>(null)
  useEffect(() => {
    if (pinned !== null || current === null) return
    // Only a write the store still holds is pinned: an unreadable one is settled by its view's
    // mount effect, which runs before this one in the same commit (as HeldOrderSheet).
    if (held.getState().current?.id === current.id) setPinned(current)
  }, [pinned, current, held])
  const done = useCallback(() => setPinned(null), [])
  const write = pinned ?? current
  if (write === null) return null
  return (
    <HeldBasketView
      key={write.id}
      held={held}
      write={write}
      live={current?.id === write.id}
      onDone={done}
    />
  )
}

function HeldBasketView({
  held,
  write,
  live,
  onDone,
}: {
  held: HeldWrites
  write: HeldWrite
  /** The gateway still holds it: false once answered, or cancelled before its send began. */
  live: boolean
  onDone: () => void
}) {
  const s = useServices()
  const router = useRouter()
  const spec = useMemo(() => parseHeldBasket(write.body), [write])
  /** Whether the page has been answered: an outcome after the first never answers it again. */
  const answered = useRef(false)
  const answer = useCallback(
    (reply: DomReply) => {
      if (answered.current) return
      answered.current = true
      held.settle(write.id, reply)
    },
    [held, write],
  )
  // A basket the review cannot show as it would go is answered at once, and nothing is sent.
  useEffect(() => {
    if (spec !== null) return
    answer(heldRefusal('basketorder', 400, UNREADABLE_ORDER))
    onDone()
  }, [spec, answer, onDone])

  /** Its send began: until an outcome lands, nothing closes the sheet. */
  const [sending, setSending] = useState(false)
  /**
   * The same, as a close reads it when it runs: set as the send begins, not at the next render,
   * so a close from an earlier render (one that began before the confirm) never cancels it.
   */
  const sendingNow = useRef(false)
  const begin = () => {
    const ok = held.begin(write.id)
    if (ok) {
      sendingNow.current = true
      setSending(true)
    }
    return ok
  }
  const onOutcome = (o: BasketOutcome) => {
    sendingNow.current = false
    setSending(false)
    const reply = replyFor(o)
    if (reply === null) return
    answer(reply)
    if (o.kind === 'cancelled') onDone()
  }

  /** Back, the backdrop, a drag down or Android's back: cancelled before the send, else put away. */
  const close = () => {
    if (sendingNow.current) return
    answer(heldRefusal('basketorder', 400, CANCELLED_COPY))
    onDone()
  }
  const closeRef = useRef(close)
  closeRef.current = close
  // Android's back reaches the sheet before the page or the stack; while the basket is on its way
  // the review's hold takes it first (useHoldSheet), and a back on the lock cover does nothing.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!s.lock.isLocked()) closeRef.current()
      return true
    })
    return () => sub.remove()
  }, [s])

  // The hold went before a send began (the page gave up, or the tool reset it): nothing to review.
  useEffect(() => {
    if (!live && !answered.current && !sending) onDone()
  }, [live, sending, onDone])

  if (spec === null) return null
  return (
    <HeldBasketFrame dismissible={!sending} onClose={close}>
      <BasketReview
        spec={spec}
        title={spec.strategy}
        onBegin={begin}
        onOutcome={onOutcome}
        onClose={close}
        onViewOrders={() => router.push(orderBookHref({ segment: 'all' }) as Href)}
      />
    </HeldBasketFrame>
  )
}
