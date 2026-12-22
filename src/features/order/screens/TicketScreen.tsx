// The order ticket (design 7.10), a form sheet under a head with the side's 4 px rule (and its close
// button) and the tabs header's chips: edit, then a review that reads the server's mode again and
// shows it, then one send, then what came of it. The send goes through the order safety of T10:
// the mode read before it, the live confirm, one request at a time, never retried. An outcome that
// may hide a placed order is checked against the order book and never re-sent. A view-only phone
// fills the ticket in but cannot review it; the reason shows over Review.
import { type Href, useRouter } from 'expo-router'
import { type ReactNode, useCallback, useEffect, useState } from 'react'
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { hasEndpoint } from '~/core/capabilities/gates'
import { ENDPOINTS } from '~/core/http/endpoints'
import { notifyError, notifySuccess, notifyWarning } from '~/core/platform/haptics'
import { qk } from '~/core/query/keys'
import { useLiveQuote } from '~/core/realtime/useLive'
import { useServices } from '~/core/services/services'
import { useFunds, useIsEvented } from '~/market/books/queries'
import type { Orderbook } from '~/market/books/schemas'
import { ModeChips } from '~/market/components/ModeChips'
import { snapPrice } from '~/market/components/OrderFields'
import { BrokerBanner } from '~/market/components/SessionBanners'
import { defaultProduct, isQuoteOnly } from '~/market/instruments/exchanges'
import type { InstrumentMeta } from '~/market/instruments/meta'
import { useInstrument, useIsUnknown } from '~/market/instruments/useInstrument'
import { ordersHref } from '~/market/links'
import type { AnalyzerMode } from '~/market/orders/analyzerGate'
import { confirmLiveOrder } from '~/market/orders/confirmLive'
import { MODE_LABEL } from '~/market/orders/confirmWrite'
import { liveRiskNotice } from '~/market/orders/liveRisk'
import { followPlaced } from '~/market/orders/placedStatus'
import { placementOutcome, resultLine, type Sent, type TicketResult } from '~/market/orders/result'
import type { PlaceReply, SplitReply } from '~/market/orders/schemas'
import { type Outcome, submitOrderAction } from '~/market/orders/submit'
import {
  fillsFromLtp,
  initialTicket,
  issueText,
  type OrderPlan,
  planOrder,
  type TicketIssue,
  type TicketState,
  ticketSummary,
  validateTicket,
} from '~/market/orders/ticket'
import { useConfirmedReview } from '~/market/orders/useConfirmedReview'
import { useFreshBook } from '~/market/orders/useFreshBook'
import { openServerPage, useBrokerBlocked } from '~/market/session'
import { useViewOnly } from '~/market/tradeAccess'
import { useTrading } from '~/market/trading'
import type { Side, Strategy, TicketParams } from '~/market/types'
import { ErrorState } from '~/ui/ErrorState'
import { drawnScale, fitMonoWhole, monoWidth } from '~/ui/fitText'
import { fmtQty } from '~/ui/format'
import { Icon, type IconName } from '~/ui/Icon'
import { Skeleton } from '~/ui/Skeleton'
import { drawsOwnGrabber } from '~/ui/sheetGrabber'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import { ResultView } from '../components/ResultView'
import { ReviewStep } from '../components/ReviewStep'
import { TicketForm } from '../components/TicketForm'
import { useMarginPreview } from '../hooks/useMarginPreview'

type Step =
  | { kind: 'edit'; error?: string }
  | { kind: 'review'; mode: AnalyzerMode | null; readError?: unknown; notice?: string }
  | { kind: 'sending'; mode: AnalyzerMode }
  | { kind: 'result'; result: TicketResult }

const SPLIT_WAIT_SEC = Math.round(ENDPOINTS.splitorder.timeoutMs / 1000)

/** The toast when the sheet goes while the order is on its way. */
export const STILL_SENDING = 'Your order is still being sent. Its outcome will show here.'

const NOT_SENT = 'The order was not sent.'

const MOVED = 'The price moved since the review. The order was not sent.'

const modeChanged = (mode: AnalyzerMode) =>
  `The server is now in ${MODE_LABEL[mode]} mode. Review again.`

const orderIds = (b: Orderbook | undefined): string[] => b?.orders.map((o) => o.orderid) ?? []

/** "1,755 + 65": the full children, counted when there are several, then the rest. */
function breakdown(plan: Extract<OrderPlan, { kind: 'split' }>): string {
  const full = plan.children.filter((q) => q === plan.splitsize).length
  const rest = plan.children.filter((q) => q !== plan.splitsize)
  const head = full > 1 ? `${full} × ${fmtQty(plan.splitsize)}` : fmtQty(plan.splitsize)
  return [head, ...rest.map(fmtQty)].join(' + ')
}

const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

const CLOSE: IconName = { ios: 'xmark', android: 'close' }

/** The head's side and symbol: mono 18 on a 28 line, 8 apart. */
const SYMBOL_SIZE = 18
const SYMBOL_LINE = 28
const SIDE_GAP = 8
/**
 * The least a long symbol is drawn at, in dp: shrunk to fit beside the side down to here, and past
 * it on a second line. It is never cut: the strike and the CE or PE are what the trader confirms.
 */
const SYMBOL_LEAST_DP = 13
/** The head beside its line: 16 at the left, 4 at the right, the close button and the 8 before it. */
const HEAD_LEFT = 16
const HEAD_RIGHT = 4
const HEAD_GAP = 8
const CLOSE_SIZE = 44

/**
 * The head's symbol, on a line `lineWidth` dp wide beside the close button, after the side when
 * there is one, at the OS font scale `fontScale`: 18 when it fits, else as large as fits, never
 * under 13 dp drawn; one that does not fit at 13 dp takes a second line (see fitMonoWhole). The
 * size and line height are in sp, as the style takes them.
 */
export function ticketSymbolFit(
  symbol: string,
  side: Side | undefined,
  lineWidth: number,
  fontScale: number,
) {
  const scale = drawnScale(fontScale)
  const room = side ? lineWidth - monoWidth(side, SYMBOL_SIZE * scale) - SIDE_GAP : lineWidth
  return fitMonoWhole({
    text: symbol,
    room,
    base: SYMBOL_SIZE,
    line: SYMBOL_LINE,
    floor: SYMBOL_LEAST_DP / scale,
    scale,
  })
}

/**
 * The v3 order ticket's colours for one look (Paper "Order ticket / Live light" and "/ Live
 * dark"): the sheet on the overlay over the canvas, the side's 4 px rule (the head is not filled
 * with the side), the line under the chips. Buy is blue and sell orange.
 */
export function ticketLook(scheme: Scheme) {
  const r = tokens.roles[scheme]
  const trade = tokens.trade[scheme]
  return {
    canvas: r.canvas,
    sheet: r.overlay,
    line: r.line,
    lineStrong: r.lineStrong,
    text: r.text,
    text2: r.text2,
    text3: r.text3,
    buy: trade.buy,
    sell: trade.sell,
  }
}

export function TicketScreen({ params }: { params: TicketParams }) {
  const { scheme } = useTheme()
  return (
    <View
      style={[styles.fill, { backgroundColor: ticketLook(scheme).canvas }]}
      testID="ticket-screen"
    >
      {isQuoteOnly(params.exchange) ? (
        <Refused params={params} issue="quote_only" />
      ) : (
        <Listed params={params} />
      )}
    </View>
  )
}

/**
 * The head of the v3 ticket: a 4 px rule in the side's colour (none for a ticket that cannot
 * trade), the grabber (off iOS; iOS draws its own), the side and the symbol with the name and
 * exchange under them, and the close button. The symbol shows whole (ticketSymbolFit): at 18 on
 * one line it cut a long option symbol at its tail on a 360 dp phone, so the strike and the CE or
 * PE went out of view on the screen where the order is confirmed (review 2026-12-22).
 */
export function OrderHead(p: {
  side?: Side
  exchange: string
  symbol: string
  name?: string
  onClose: () => void
}) {
  const { scheme } = useTheme()
  const v = ticketLook(scheme)
  const sideColor = p.side === 'BUY' ? v.buy : p.side === 'SELL' ? v.sell : undefined
  const sub = p.name && p.name !== p.symbol ? `${p.name} · ${p.exchange}` : p.exchange
  // the line's width once laid out; before, the window's less the head's insets (the form sheet
  // spans the phone)
  const win = useWindowDimensions()
  const [lineWidth, setLineWidth] = useState<number | null>(null)
  const fit = ticketSymbolFit(
    p.symbol,
    p.side,
    lineWidth ?? win.width - HEAD_LEFT - HEAD_RIGHT - HEAD_GAP - CLOSE_SIZE,
    win.fontScale,
  )
  return (
    <View>
      {sideColor ? (
        <View testID="ticket-head-rule" style={[styles.rule, { backgroundColor: sideColor }]} />
      ) : null}
      {/* The grabber's room stays on iOS, which draws the sheet's own grabber (drawsOwnGrabber). */}
      <View style={styles.grabber}>
        {drawsOwnGrabber() ? (
          <View testID="ticket-grabber" style={[styles.bar, { backgroundColor: v.lineStrong }]} />
        ) : null}
      </View>
      <View testID="ticket-head" style={styles.head}>
        <View style={styles.headText}>
          <View onLayout={(e) => setLineWidth(e.nativeEvent.layout.width)} style={styles.headLine}>
            {p.side ? (
              <Text
                testID="ticket-head-side"
                style={[styles.mono, styles.side, { color: sideColor }]}
              >
                {p.side}
              </Text>
            ) : null}
            <Text
              style={[
                styles.mono,
                styles.symbol,
                { color: v.text, fontSize: fit.size, lineHeight: fit.lineHeight },
              ]}
            >
              {p.symbol}
            </Text>
          </View>
          <Text numberOfLines={1} style={[styles.mono, styles.caption, { color: v.text3 }]}>
            {sub}
          </Text>
        </View>
        <Pressable
          testID="ticket-close"
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={p.onClose}
          style={styles.close}
        >
          <Icon name={CLOSE} size={20} color={v.text2} />
        </Pressable>
      </View>
    </View>
  )
}

/**
 * The head, then the broker banner and the tabs header's chips over a line, over the ticket's
 * body, on the sheet.
 */
function Frame(p: {
  side?: Side
  exchange: string
  symbol: string
  name?: string
  children: ReactNode
}) {
  const router = useRouter()
  const { scheme } = useTheme()
  const v = ticketLook(scheme)
  return (
    <View testID="ticket-sheet" style={[styles.sheet, { backgroundColor: v.sheet }]}>
      <OrderHead
        side={p.side}
        exchange={p.exchange}
        symbol={p.symbol}
        name={p.name}
        onClose={() => router.back()}
      />
      <BrokerBanner />
      <View style={[styles.chips, { borderBottomColor: v.line }]}>
        <ModeChips />
      </View>
      {p.children}
    </View>
  )
}

/** The contract's metadata decides the rest: unknown shows only that, and takes no feed slot. */
function Listed({ params }: { params: TicketParams }) {
  const { exchange, symbol } = params
  const s = useServices()
  const refused = useIsUnknown(exchange, symbol)
  const inst = useInstrument(exchange, symbol)
  if (refused || inst.unknown) return <Refused params={params} issue="unknown_instrument" />
  if (inst.meta) return <Ticket params={params} meta={inst.meta} />
  const queryKey = qk.symbol(s.profile.get().id, exchange, symbol)
  return (
    <Frame side={params.action} exchange={exchange} symbol={symbol}>
      {inst.loading ? (
        <Skeleton />
      ) : (
        <ErrorState
          error={s.queryClient.getQueryState(queryKey)?.error}
          onRetry={() => void s.queryClient.refetchQueries({ queryKey })}
        />
      )}
    </Frame>
  )
}

/** An index or an unlisted contract: its issue text, and nothing to fill in. */
function Refused({ params, issue }: { params: TicketParams; issue: TicketIssue }) {
  const ticket: TicketState = {
    exchange: params.exchange,
    symbol: params.symbol,
    action: params.action,
    product: params.product ?? defaultProduct(params.exchange),
    pricetype: params.pricetype ?? 'MARKET',
    qty: 1,
  }
  return (
    <Frame exchange={params.exchange} symbol={params.symbol}>
      <View style={styles.body}>
        <Text testID="ticket-refused">{issueText(issue, { ticket, meta: 'unknown' })}</Text>
      </View>
    </Frame>
  )
}

function Ticket({ params, meta }: { params: TicketParams; meta: InstrumentMeta }) {
  const { exchange, symbol } = params
  const s = useServices()
  const trading = useTrading()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const blocked = useBrokerBlocked()
  const viewOnly = useViewOnly()
  const isEvented = useIsEvented()
  const ltp = useLiveQuote(exchange, symbol, 1)?.ltp
  const [ticket, setTicket] = useState(() => initialTicket(params, meta, ltp))
  // A LIMIT that opened before any LTP was known: the first quote fills its price, unless the
  // trader has typed one by then (TicketForm's `fillPrice`).
  const [fillPrice, setFillPrice] = useState(
    () => fillsFromLtp(params) && ticket.price === undefined,
  )
  const [step, setStep] = useState<Step>({ kind: 'edit' })
  const readFresh = useFreshBook()
  const pid = s.profile.get().id
  const readIds = useCallback(async () => orderIds(await readFresh()), [readFresh])
  const cachedIds = useCallback(
    () => orderIds(s.queryClient.getQueryData<Orderbook>(qk.orderbook(pid))),
    [s, pid],
  )
  // The order safety's shell: the hold on a new order, the review's mode and book reads, and an
  // outcome on the sheet or, once it has gone (it may, mid-send), as a toast.
  const shell = useConfirmedReview({
    onReview: step.kind === 'review',
    sending: step.kind === 'sending',
    stillSending: STILL_SENDING,
    readIds,
    cachedIds,
  })
  const { book, guard, otherOut, earlierLine } = shell
  /** The placed order's status, once the book or its order event shows it (`followPlaced`). */
  const [placedStatus, setPlacedStatus] = useState<string | null>(null)
  const placedId =
    step.kind === 'result' && step.result.kind === 'placed' ? step.result.orderid : null
  useEffect(() => {
    if (placedId === null) return
    return followPlaced({
      orderid: placedId,
      orderEvents: s.orderEvents,
      readBook: () => trading.orders.orderbook({ fresh: true }),
      seen: (status) => {
        setPlacedStatus(status)
        if (status === 'rejected') notifyError()
      },
    })
  }, [placedId, s, trading])

  const caps = s.caps.get()
  // Ruling 25: allowed unless the server is known to lack it.
  const splitAvailable = caps === null || hasEndpoint(caps, 'splitorder') !== false
  const issueCodes = validateTicket(ticket, meta, ltp, { splitAvailable })
  const issues = issueCodes.map((issue) => ({
    issue,
    text: issueText(issue, { ticket, meta, ltp }),
  }))
  const plan = issueCodes.length === 0 ? planOrder(ticket, meta) : null
  const margin = useMarginPreview(plan ? plan.spec : null)
  // What the funds say is available, beside the margin: read once there is a margin to compare it
  // with, so the read never queues ahead of the review's own (the read bucket); none while the
  // funds cannot be read.
  const available = useFunds({ enabled: margin !== null }).data?.availablecash ?? null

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

  /**
   * The review reads the server's mode and, afresh, the order book (ruling 26): the cache can
   * hold a book from before an order the last ticket placed (a write only marks it stale), and
   * that order would then match. Confirm waits for the book, up to `BOOK_WAIT_MS`.
   */
  const openReview = () => {
    setTicket((t) => ({
      ...t,
      price: snapPrice(t.price, meta),
      trigger: snapPrice(t.trigger, meta),
    }))
    setStep({ kind: 'review', mode: null })
    book.read()
    readMode()
  }

  const retryRead = () => {
    setStep((st) => (st.kind === 'review' ? { ...st, readError: undefined } : st))
    readMode()
  }

  /** Shows `result` on the sheet, or as a toast once the sheet has gone (it may, mid-send). */
  const show = (result: TicketResult) =>
    shell.onSheet(() => setStep({ kind: 'result', result }), resultLine(result))

  /** Back to edit with `error`, or the error as a toast once the sheet has gone. */
  const refused = (error: string) => shell.onSheet(() => setStep({ kind: 'edit', error }), error)

  /**
   * What came of the send (`placementOutcome`, rulings 5): `maybe`, a Server error from the send
   * itself and a success without an id may hide a placed order, so the book is checked.
   */
  const showOutcome = async (
    out: Outcome<PlaceReply | SplitReply>,
    p: OrderPlan,
    sent: Sent,
    shownMode: AnalyzerMode,
  ) => {
    const r = placementOutcome(out, {
      plan: p,
      sent,
      // Each check read goes out after the order, never joined to one sent before it.
      fetchOrders: () => trading.orders.orderbook({ fresh: true }),
    })
    switch (r.kind) {
      case 'result': {
        const res = r.result
        if (res.kind !== 'queued') {
          // The review showed ANALYZE, but the server placed it LIVE: never told as a success.
          if (res.liveSurprise) notifyError()
          else if (res.kind === 'split' && !res.reply.children.every((c) => c.ok)) notifyWarning()
          else notifySuccess()
          // Ruling 12 and T11: the app's own order, so its event should follow.
          if (res.kind === 'placed' && isEvented()) trading.eventWatch.expect(res.orderid)
        }
        show(res)
        return
      }
      case 'unknown':
        // It may have gone: the order book says what happened. Nothing is sent again. The check
        // runs to its end even when the sheet has closed, and then shows as a toast.
        shell.checking()
        notifyWarning()
        show({ kind: 'maybe', check: null, waitSec: r.waitSec })
        show({ kind: 'maybe', check: await r.check() })
        return
      case 'refused':
        notifyWarning()
        refused(r.message)
        return
      case 'semi_auto_blocked':
        notifyWarning()
        refused(r.message)
        return
      case 'mode_changed':
        // The review shows again, and reads the new mode's book before confirm can send.
        shell.modeChanged(
          r.now,
          () => setStep({ kind: 'review', mode: r.now, notice: modeChanged(r.now) }),
          NOT_SENT,
        )
        return
      case 'cancelled':
        shell.onSheet(
          () => setStep({ kind: 'review', mode: shownMode, notice: r.message }),
          NOT_SENT,
        )
        return
    }
  }

  /**
   * The whole of confirm runs inside the guard: one at a time, then the cooldown. The session
   * holds the order as out until its outcome is known, the check after an unknown one included,
   * so no other ticket sends meanwhile, even once this sheet has gone (`useConfirmedReview`).
   */
  const confirm = (shownMode: AnalyzerMode) =>
    shell.confirm(
      () => {
        // The LTP may have moved since the review: a stop now on the wrong side goes back to
        // edit, which shows the issue, and says why it is back there.
        if (validateTicket(ticket, meta, ltp, { splitAvailable }).length === 0) return true
        notifyWarning()
        setStep({ kind: 'edit', error: MOVED })
        return false
      },
      async () => {
        const p = planOrder(ticket, meta)
        setStep({ kind: 'sending', mode: shownMode })
        // `send` takes the snapshot just before the request; until then nothing is known.
        const sent: Sent = { at: Date.now(), knownIds: new Set(), complete: false }
        const send = (): Promise<PlaceReply | SplitReply> => {
          Object.assign(sent, book.snapshot(), { at: Date.now() })
          // an order that starts on the chart is told apart on the server by its strategy
          const strategy: Strategy = params.source === 'chart' ? 'mobile-chart' : 'mobile'
          const spec = { ...p.spec, strategy }
          return p.kind === 'split'
            ? trading.orders.split(spec, p.splitsize)
            : trading.orders.place(spec)
        }
        const out = await submitOrderAction({
          kind: p.kind === 'split' ? 'split' : 'place',
          shownMode,
          send,
          gate: trading.analyzer,
          riskNotice: liveRiskNotice,
          confirmLive: confirmLiveOrder,
          books: s.books,
        })
        await showOutcome(out, p, sent, shownMode)
      },
    )

  const body = () => {
    switch (step.kind) {
      case 'edit':
        return (
          <TicketForm
            ticket={ticket}
            meta={meta}
            ltp={ltp}
            issues={issues}
            splitNote={
              plan?.kind === 'split'
                ? `Sent as ${plan.orders} orders (freeze limit ${fmtQty(meta.freezeQty)})`
                : null
            }
            margin={margin}
            available={available}
            error={step.error}
            canReview={issueCodes.length === 0 && !blocked && !viewOnly}
            fillPrice={fillPrice}
            onChange={(patch) => {
              if ('price' in patch) setFillPrice(false)
              setTicket((t) => ({ ...t, ...patch }))
            }}
            onReview={openReview}
          />
        )
      case 'review':
      case 'sending': {
        const p = planOrder(ticket, meta)
        const sending = step.kind === 'sending'
        return (
          <ReviewStep
            summary={ticketSummary(ticket, meta)}
            split={p.kind === 'split' ? { orders: p.orders, breakdown: breakdown(p) } : null}
            side={ticket.action}
            mode={step.mode}
            readError={step.kind === 'review' ? step.readError : undefined}
            onRetryRead={retryRead}
            bookPending={book.pending}
            otherOut={otherOut}
            earlier={earlierLine}
            notice={step.kind === 'review' ? step.notice : undefined}
            sending={sending}
            splitWaitSec={p.kind === 'split' ? SPLIT_WAIT_SEC : undefined}
            blocked={blocked || guard.busy()}
            onConfirm={() => {
              if (step.mode !== null) confirm(step.mode)
            }}
            onBack={() => setStep({ kind: 'edit' })}
          />
        )
      }
      case 'result':
        return (
          <ResultView
            result={step.result}
            placedStatus={placedStatus}
            onDone={() => router.back()}
            onViewOrderbook={() => router.dismissTo(ordersHref({ segment: 'all' }) as Href)}
            onOpenActionCenter={() => openServerPage(s.profile.get().restOrigin, '/action-center')}
          />
        )
    }
  }

  return (
    <Frame side={ticket.action} exchange={exchange} symbol={symbol} name={meta.name}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.body, { paddingBottom: 16 + insets.bottom }]}
      >
        {body()}
      </ScrollView>
    </Frame>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1, paddingTop: 8 },
  sheet: { flex: 1, borderTopLeftRadius: 12, borderTopRightRadius: 12, overflow: 'hidden' },
  rule: { height: 4 },
  // 6 over the 4 dp bar, kept when the system draws the grabber.
  grabber: { height: 10, alignItems: 'center', paddingTop: 6 },
  bar: { width: 36, height: 4, borderRadius: 2 },
  head: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: HEAD_GAP,
    paddingLeft: HEAD_LEFT,
    paddingRight: HEAD_RIGHT,
    paddingTop: 4,
  },
  headText: { flex: 1, minWidth: 0, gap: 2, paddingTop: 6 },
  headLine: { flexDirection: 'row', alignItems: 'baseline', gap: SIDE_GAP },
  mono: { fontFamily: MONO_FONT },
  side: { flexShrink: 0, fontSize: SYMBOL_SIZE, lineHeight: SYMBOL_LINE, fontWeight: '600' },
  // its size and line are ticketSymbolFit's (18 on 28 when it fits)
  symbol: { flexShrink: 1, fontSize: SYMBOL_SIZE, lineHeight: SYMBOL_LINE, fontWeight: '600' },
  caption: { fontSize: 12, lineHeight: 16 },
  close: { width: CLOSE_SIZE, height: CLOSE_SIZE, alignItems: 'center', justifyContent: 'center' },
  chips: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  body: { padding: 16, gap: 16 },
})
