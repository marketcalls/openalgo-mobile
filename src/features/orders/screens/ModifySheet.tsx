// The modify sheet (design 7.10), a form sheet over the Orders tab: a working order's quantity
// (lots on a derivative), type, price and trigger, checked with the ticket's rules (one order, so no
// split). It reads the server's mode on opening and shows it, LIVE or ANALYZE; modify sends
// modifyorder once with the row's other fields as they are (C3), never retried. An outcome that
// may hide the change is checked against the order book, never sent again.
//
// The sheet is held while the change is on its way (T12's hold), and the session holds the order
// until the change's outcome is known, the check included (Global 4): another sheet for the same
// order, or the tab's Modify and Cancel on it, wait meanwhile. An outcome that reached only the
// toast, because its sheet had gone, is shown by the next sheet for that order before it sends.
//
// The v3 file "OpenAlgo Mobile v3" has no board of its own for this sheet: its look is the order
// ticket's ("Order ticket / Live light" a6U4 and "/ Live dark" a6TZ, page "Order and GTT"), the
// form a working order opens into from the Orders board's Modify. The sheet sits on the overlay
// ground 8 dp below the canvas, rounded 12 at the top; a 4 dp rule in the order's side colour (buy
// blue, sell orange) and the grabber head it; the side and the symbol in mono 18 over the
// exchange, product and order id; a row over a hairline holds the title and the mode; then the
// form, 16 dp apart: the type as a track with the chosen segment marked, the quantity (or lots,
// with its units) and the price side by side and the trigger under them, each a raised field with
// an edge, the LTP, what stops the change in the loss colour, and Modify order in the side colour.
// Departures: the mode stays the app's ModeBadge (LIVE in the danger colours, shared with the
// ticket's review), not the board's ink plate; the head has no close button (the sheet closes by
// its swipe and Done, as before); fields keep a 44 dp least height rather than a fixed 44, so a
// large font scale is not clipped; the board's gesture bar is the system's own, and so is the
// grabber on iOS (the route's sheetGrabberVisible), where its room stays empty; the chosen type
// takes the shared segmented look (src/ui/Segmented), the v3 rule for a selected choice, where the
// board lifts it onto a lighter segment inside a line that read 1.08:1 (light) and 1.28:1 (dark)
// on the track, so MARKET and LIMIT barely differed.
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  type TextInputProps,
  useWindowDimensions,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { notifyError, notifySuccess, notifyWarning } from '~/core/platform/haptics'
import { qk } from '~/core/query/keys'
import { useLiveQuote } from '~/core/realtime/useLive'
import { useServices } from '~/core/services/services'
import { isWorking, type Orderbook, type OrderRow } from '~/market/books/schemas'
import { LiveSurpriseNotice } from '~/market/components/LiveSurpriseNotice'
import { ModeBadge } from '~/market/components/ModeBadge'
import { fieldText, numberOf, qtyOf, snapPrice } from '~/market/components/OrderFields'
import { BrokerBanner, SemiAutoBlockedBanner } from '~/market/components/SessionBanners'
import { ViewOnlyNote } from '~/market/components/ViewOnlyNote'
import type { InstrumentMeta } from '~/market/instruments/meta'
import { fmtTick } from '~/market/instruments/tick'
import { useInstrument, useIsUnknown } from '~/market/instruments/useInstrument'
import type { ModifyPreset } from '~/market/links'
import type { AnalyzerMode } from '~/market/orders/analyzerGate'
import { confirmLiveOrder } from '~/market/orders/confirmLive'
import { useSubmitGuard } from '~/market/orders/guard'
import { liveRiskNotice } from '~/market/orders/liveRisk'
import { CHECKING, checkOrder, modeChanged, sandboxed, settle } from '~/market/orders/outcome'
import {
  holdOrder,
  onOrder,
  otherOrderOut,
  takeUnseenOutcome,
  useOtherOrderOut,
  useUnseenOutcome,
} from '~/market/orders/pending'
import type { ModifyChange } from '~/market/orders/schemas'
import { liveSurpriseText, readMode, submitOrderAction } from '~/market/orders/submit'
import { issueText, planOrder, type TicketState, validateTicket } from '~/market/orders/ticket'
import { useFreshBook } from '~/market/orders/useFreshBook'
import { useHoldSheet } from '~/market/orders/useHoldSheet'
import { useBrokerBlocked } from '~/market/session'
import { useViewOnly } from '~/market/tradeAccess'
import { useTrading } from '~/market/trading'
import { PRICE_TYPES, type PriceType, type Product, type Side } from '~/market/types'
import { Banner } from '~/ui/Banner'
import { Button } from '~/ui/Button'
import { useCursorAtEnd } from '~/ui/cursorAtEnd'
import { EmptyState } from '~/ui/EmptyState'
import { ErrorState } from '~/ui/ErrorState'
import { drawnScale, fitMonoWhole, monoWidth } from '~/ui/fitText'
import { fmtQty } from '~/ui/format'
import { segmentInk } from '~/ui/Segmented'
import { Skeleton } from '~/ui/Skeleton'
import { drawsOwnGrabber } from '~/ui/sheetGrabber'
import { Text } from '~/ui/Text'
import { toast } from '~/ui/Toast'
import { type Scheme, useTheme } from '~/ui/theme'
import { earlierChange, MODIFIED, NOT_READ, ORDER_OUT } from '../hooks/useOrderWrites'

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** The head's side and symbol, as the order ticket's: mono 18 on a 28 line, 8 apart, 16 in. */
const SYMBOL_SIZE = 18
const SYMBOL_LINE = 28
const SIDE_GAP = 8
const HEAD_INSET = 16
/**
 * The least a long symbol is drawn at, in dp: shrunk to fit beside the side down to here, and past
 * it on a second line, never cut, as on the order ticket.
 */
const SYMBOL_LEAST_DP = 13

/**
 * The head's symbol after the side `side`, on a line `lineWidth` dp wide at the OS font scale
 * `fontScale`: 18 when it fits, else as large as fits, never under 13 dp drawn; one that does not
 * fit at 13 dp takes a second line (see fitMonoWhole). In sp, as the style takes them.
 */
export function modifySymbolFit(symbol: string, side: Side, lineWidth: number, fontScale: number) {
  const scale = drawnScale(fontScale)
  return fitMonoWhole({
    text: symbol,
    room: lineWidth - monoWidth(side, SYMBOL_SIZE * scale) - SIDE_GAP,
    base: SYMBOL_SIZE,
    line: SYMBOL_LINE,
    floor: SYMBOL_LEAST_DP / scale,
    scale,
  })
}

/** The modify sheet's colours for one look: literal copies of the board's values. */
export type ModifySheetLook = {
  /** The strip above the sheet. */
  canvas: string
  /** The sheet's ground, under the head, the title row and the form. */
  sheet: string
  /** The hairline under the title row. */
  line: string
  /** The grabber. */
  lineStrong: string
  /** A field's edge. */
  edge: string
  /** A field's ground. */
  raised: string
  /** The type track's ground (the chosen type is the shared segmented look, src/ui/Segmented). */
  track: string
  /** The symbol, the title and field values. */
  text: string
  /** The LTP. */
  text2: string
  /** The head's caption, the field labels, the ₹ prefix and the lots' units. */
  text3: string
  /** The side's rule and word, by the order's side. */
  buy: string
  sell: string
  /** What stops the change: the rules' issues, a notice, the server's refusal. */
  loss: string
}

// Read from the Paper file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3), page "Order and GTT":
// board "Order ticket / Live light" (a6U4; sheet a6U7.f on a6U7, rule a6U7.g, grabber a6U7.i, head
// a6U7.j, title row a6U7.r, type track a6U7.x, field a6U7.B.f, LTP a6U7.I)
// and "Order ticket / Live dark" (a6TZ; the same layers under a6U2), the lots' units and the full
// width trigger from "Order ticket / Live dark / SELL futures, view only" (a6U9; a6UC.C, a6UC.a[5]),
// and the issue line from "GTT ticket / Live dark / Price outside the triggers" (a6UY; a6V1.G).
// The dark track drops to the surface; the light one stays raised.
const MODIFY_LIGHT: ModifySheetLook = {
  canvas: '#f5f5f5',
  sheet: '#ffffff',
  line: '#e3e3e3',
  lineStrong: '#cacaca',
  edge: '#808080',
  raised: '#f6f6f6',
  track: '#f6f6f6',
  text: '#0f0f0f',
  text2: '#525252',
  text3: '#6e6e6e',
  buy: '#1957d2',
  sell: '#c14900',
  loss: '#cd1622',
}

const MODIFY_DARK: ModifySheetLook = {
  canvas: '#040404',
  sheet: '#171717',
  line: '#1e1e1e',
  lineStrong: '#3d3d3d',
  edge: '#636363',
  raised: '#131313',
  track: '#0a0a0a',
  text: '#f3f3f3',
  text2: '#ababab',
  text3: '#828282',
  buy: '#5ea1ff',
  sell: '#fe973b',
  loss: '#ff5e5e',
}

/** The modify sheet's colours for one look (Live light or Live dark). */
export function modifySheetLook(scheme: Scheme): ModifySheetLook {
  return scheme === 'dark' ? MODIFY_DARK : MODIFY_LIGHT
}

function useLook(): ModifySheetLook {
  return modifySheetLook(useTheme().scheme)
}

const GONE = 'This order is no longer open.'

/** Modify changes one order; above the freeze limit the ticket's rules refuse it. */
const NO_SPLIT = { splitAvailable: false }

const NO_TYPE = 'Choose an order type.'

/** A dismissal refused while the change is on its way. */
export const MODIFY_HOLD = 'The change is being sent. Wait for its outcome.'
/** The sheet went while the change was on its way (an Android sheet can always be swiped away). */
export const MODIFY_STILL_SENDING = 'The change is still being sent. Its outcome will show here.'

/** The notice for a change the server took LIVE after the sheet showed ANALYZE. */
const MODIFIED_LIVE = liveSurpriseText('modify')
/** The same, in the one line a toast holds once the sheet has gone. */
const MODIFIED_LIVE_LINE = 'Modified in LIVE mode. The server switched to LIVE after your review.'

/**
 * `preset` only fills the form's price and trigger (a drag on the chart): the mode badge, the
 * rules and the confirm are the sheet's own. `source: 'chart'` sends the change as 'mobile-chart'.
 */
type Start = { preset?: ModifyPreset; source?: 'chart' }

export function ModifySheet({ orderid, preset, source }: { orderid: string } & Start) {
  const look = useLook()
  return (
    <View style={[styles.fill, { backgroundColor: look.canvas }]} testID="modify-screen">
      <View testID="modify-sheet" style={[styles.sheet, { backgroundColor: look.sheet }]}>
        <OpenOrder orderid={orderid} preset={preset} source={source} />
      </View>
    </View>
  )
}

/**
 * The top of the sheet: the side's 4 dp rule once the order is known, then the grabber (off
 * iOS; iOS draws its own).
 */
function SheetTop({ side }: { side?: Side }) {
  const look = useLook()
  return (
    <View>
      {side ? (
        <View
          testID="modify-head-rule"
          style={[styles.rule, { backgroundColor: side === 'BUY' ? look.buy : look.sell }]}
        />
      ) : null}
      {/* The grabber's room stays on iOS, which draws the sheet's own grabber (drawsOwnGrabber). */}
      <View style={styles.grabber}>
        {drawsOwnGrabber() ? (
          <View
            testID="modify-grabber"
            style={[styles.grabberBar, { backgroundColor: look.lineStrong }]}
          />
        ) : null}
      </View>
    </View>
  )
}

/**
 * The row from the orderbook cache, read once when the cache lacks it. While another write on
 * this order is out (a sheet that went, or the tab's cancel), the sheet waits for its outcome.
 * Once that is known, or when the sheet opens on an earlier write's outcome only a toast said,
 * the row is read afresh before the form shows: a modify sets absolute values, so a form from
 * before that write would undo it.
 */
function OpenOrder({ orderid, preset, source }: { orderid: string } & Start) {
  const s = useServices()
  const trading = useTrading()
  const blocked = useBrokerBlocked()
  const readBook = useFreshBook()
  const scope = onOrder(orderid)
  const [me] = useState(() => ({}))
  const otherOut = useOtherOrderOut(trading, me, scope)
  const unseen = useUnseenOutcome(trading, scope)
  const [earlier, setEarlier] = useState<string | null>(null)
  /** The row is to be read afresh (`wanted`), or that read failed. */
  const [renew, setRenew] = useState<'no' | 'wanted' | { error: unknown }>('no')
  useEffect(() => {
    if (otherOut) setRenew('wanted')
  }, [otherOut])
  // On iOS the toast that carried it is beneath this sheet, so the sheet says it.
  useEffect(() => {
    if (unseen === null) return
    const line = takeUnseenOutcome(trading, scope)
    if (line === null) return
    setEarlier(line)
    setRenew('wanted')
  }, [unseen, trading, scope])

  const q = useQuery({
    queryKey: qk.orderbook(s.profile.get().id),
    queryFn: () => trading.orders.orderbook(),
    enabled: false,
  })
  const cached = q.data?.orders.find((r) => r.orderid === orderid)
  // The row the sheet opened on: a later read neither resets the form nor ends a check. A fresh
  // read after an earlier write replaces it ('gone' when that read lacks it).
  const [held, setHeld] = useState<{ row: OrderRow | 'gone'; read: number } | null>(null)
  const row = held ? held.row : cached
  useEffect(() => {
    if (held === null && cached) setHeld({ row: cached, read: 0 })
  }, [held, cached])
  const [asked, setAsked] = useState(false)
  const { refetch } = q
  const waiting = otherOut || renew !== 'no'
  useEffect(() => {
    if (row || blocked || asked || waiting) return
    setAsked(true)
    void refetch()
  }, [row, blocked, asked, waiting, refetch])
  useEffect(() => {
    if (renew !== 'wanted' || otherOut || unseen !== null || blocked) return
    let live = true
    readBook().then(
      (b) => {
        if (!live) return
        const now = b.orders.find((r) => r.orderid === orderid)
        setHeld((h) => ({ row: now ?? 'gone', read: (h?.read ?? 0) + 1 }))
        setRenew('no')
      },
      (error: unknown) => {
        if (live) setRenew({ error })
      },
    )
    return () => {
      live = false
    }
  }, [renew, otherOut, unseen, blocked, readBook, orderid])

  const body = () => {
    if (otherOut) {
      return (
        <View style={styles.body}>
          <Text testID="modify-wait" tone="muted">
            {ORDER_OUT}
          </Text>
          <Skeleton rows={1} />
        </View>
      )
    }
    if (typeof renew === 'object') {
      return <ErrorState error={renew.error} onRetry={() => setRenew('wanted')} />
    }
    if (renew === 'wanted') return blocked ? <EmptyState title={NOT_READ} /> : <Skeleton />
    if (row === 'gone') return <EmptyState title={GONE} />
    if (row) {
      // a fresh read starts the form again from that row
      return isWorking(row) ? (
        <Instrument key={held?.read ?? 0} row={row} me={me} preset={preset} source={source} />
      ) : (
        <EmptyState title={GONE} />
      )
    }
    if (!asked) return blocked ? <EmptyState title={NOT_READ} /> : <Skeleton />
    if (q.isFetching) return <Skeleton />
    if (q.isError) return <ErrorState error={q.error} onRetry={() => void refetch()} />
    return <EmptyState title={GONE} />
  }

  // the side of the order the form is for: an order that is no longer open has no rule
  const side = row && row !== 'gone' && isWorking(row) ? row.action : undefined

  return (
    <>
      <SheetTop side={side} />
      <BrokerBanner />
      {earlier !== null ? (
        <Banner testID="modify-earlier" tone="neutral" text={earlierChange(earlier)} />
      ) : null}
      {body()}
    </>
  )
}

/** The contract's metadata decides the rest: unknown shows only that, and takes no feed slot. */
function Instrument({ row, me, preset, source }: { row: OrderRow; me: object } & Start) {
  const s = useServices()
  const refused = useIsUnknown(row.exchange, row.symbol)
  const inst = useInstrument(row.exchange, row.symbol)
  if (refused || inst.unknown) {
    const ticket = ticketOf(row, { pricetype: 'MARKET', qty: 1 })
    return (
      <>
        <ModifyHead row={row} />
        <View style={styles.body}>
          <Text testID="modify-refused">
            {issueText('unknown_instrument', { ticket, meta: 'unknown' })}
          </Text>
        </View>
      </>
    )
  }
  if (inst.meta)
    return <ModifyForm row={row} meta={inst.meta} me={me} preset={preset} source={source} />
  if (inst.loading) return <Skeleton />
  const queryKey = qk.symbol(s.profile.get().id, row.exchange, row.symbol)
  return (
    <ErrorState
      error={s.queryClient.getQueryState(queryKey)?.error}
      onRetry={() => void s.queryClient.refetchQueries({ queryKey })}
    />
  )
}

/** What the user can change; null `pricetype` when the row's could not be read. */
type Form = { pricetype: PriceType | null; qty: number; price?: number; trigger?: number }

const positive = (n: number | undefined): n is number => n !== undefined && n > 0

/** The row as the form shows it: lots on a derivative, and only the prices it carries. */
function initialForm(row: OrderRow, meta: InstrumentMeta, preset?: ModifyPreset): Form {
  const pt = row.pricetype.trim().toUpperCase()
  return {
    pricetype: PRICE_TYPES.find((t) => t === pt) ?? null,
    qty: meta.lots ? row.quantity / meta.lotsize : row.quantity,
    price:
      preset?.price !== undefined
        ? snapPrice(preset.price, meta)
        : positive(row.price)
          ? row.price
          : undefined,
    trigger:
      preset?.trigger_price !== undefined
        ? snapPrice(preset.trigger_price, meta)
        : positive(row.trigger_price)
          ? row.trigger_price
          : undefined,
  }
}

/**
 * The order the ticket's rules check. The side and product stay the row's; a product the
 * segment does not offer is reported by `validateTicket`, so it is never sent unchecked.
 */
function ticketOf(row: OrderRow, f: Form & { pricetype: PriceType }): TicketState {
  return {
    exchange: row.exchange,
    symbol: row.symbol,
    action: row.action,
    product: row.product as Product,
    pricetype: f.pricetype,
    qty: f.qty,
    price: f.price,
    trigger: f.trigger,
  }
}

const withType = (f: Form): (Form & { pricetype: PriceType }) | null =>
  f.pricetype === null ? null : { ...f, pricetype: f.pricetype }

type Step =
  | { kind: 'edit'; error?: string; notice?: string; semiAuto?: string }
  | { kind: 'sending' }
  /** After an unknown outcome: `line` once the book says, null while it is read. */
  | { kind: 'check'; line: string | null }
  /** Modified: the sheet closes once it is no longer held. */
  | { kind: 'closing'; line: string }
  /** Modified, but LIVE though the sheet showed ANALYZE: it stays, with the notice, until Done. */
  | { kind: 'modified_live' }

/** `me` is this sheet, as the session's writes still out know it. */
function ModifyForm({
  row,
  meta,
  me,
  preset,
  source,
}: { row: OrderRow; meta: InstrumentMeta; me: object } & Start) {
  const s = useServices()
  const trading = useTrading()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const blocked = useBrokerBlocked()
  const viewOnly = useViewOnly()
  const guard = useSubmitGuard()
  const readBook = useFreshBook()
  const ltp = useLiveQuote(row.exchange, row.symbol, 1)?.ltp
  const [form, setForm] = useState(() => initialForm(row, meta, preset))
  const [step, setStep] = useState<Step>({ kind: 'edit' })
  const [mode, setMode] = useState<{ now: AnalyzerMode | null; error?: unknown }>({ now: null })
  /** This sheet's change is held on the order for the session until its outcome is known. */
  const scope = onOrder(row.orderid)
  /** Where this sheet's change is: on its way, or being checked after an unknown outcome. */
  const phase = useRef<'idle' | 'sending' | 'checking'>('idle')
  /** The last outcome line this sheet's change sent to the toast, once the sheet had gone. */
  const goneLine = useRef<string | null>(null)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      if (phase.current === 'sending') toast(MODIFY_STILL_SENDING)
    }
  }, [])
  useHoldSheet(step.kind === 'sending', MODIFY_HOLD)
  // Closing waits for the render that lifts the hold, on iOS a held sheet refuses the pop, and
  // then a task more: expo-router keeps the hold in a provider's state, set in a layout effect.
  useEffect(() => {
    if (step.kind !== 'closing') return
    const t = setTimeout(() => router.back(), 0)
    return () => clearTimeout(t)
  }, [step.kind, router])

  /** Each mode read; one an earlier read started is dropped. */
  const reads = useRef(0)
  const read = useCallback(() => {
    const seq = ++reads.current
    const current = () => alive.current && reads.current === seq
    setMode({ now: null })
    readMode(trading.analyzer).then(
      (now) => current() && setMode({ now }),
      (error: unknown) => current() && setMode({ now: null, error }),
    )
  }, [trading])
  useEffect(() => read(), [read])

  const typed = withType(form)
  const ticket = typed ? ticketOf(row, typed) : null
  const issues = ticket
    ? validateTicket(ticket, meta, ltp, NO_SPLIT).map((issue) => ({
        id: issue as string,
        text: issueText(issue, { ticket, meta, ltp }),
      }))
    : [{ id: 'type', text: NO_TYPE }]

  /**
   * On the sheet, or as a toast once the sheet has gone (an Android sheet can be swiped away);
   * the session then keeps the line for the next sheet on this order, since on iOS a presented
   * sheet hides that toast.
   */
  const show = (next: Step, line?: string) => {
    if (alive.current) setStep(next)
    else if (line) {
      goneLine.current = line
      toast(line)
    }
  }

  /**
   * The whole of confirm runs inside the guard: one at a time, then the cooldown. The session
   * holds the order until the change's outcome is known, the check after an unknown one
   * included, so no other sheet or the tab sends on it meanwhile, even once this sheet has gone.
   */
  const confirm = (shownMode: AnalyzerMode) =>
    void guard.run(async () => {
      // The button is disabled while the rules refuse the order, and the form gives way to the wait
      // while another write on it is out; this keeps one from ever going.
      if (!ticket || validateTicket(ticket, meta, ltp, NO_SPLIT).length > 0) return
      if (otherOrderOut(trading, me, scope)) return
      const { spec } = planOrder(ticket, meta)
      const change: ModifyChange = {
        quantity: spec.quantity,
        pricetype: spec.pricetype,
        price: spec.price,
        trigger_price: spec.trigger_price,
      }
      // The order as the books show it as the change goes: a check reads until the book differs.
      const before =
        s.queryClient
          .getQueryData<Orderbook>(qk.orderbook(s.profile.get().id))
          ?.orders.find((r) => r.orderid === row.orderid) ?? row
      const release = holdOrder(trading, me, scope)
      goneLine.current = null
      phase.current = 'sending'
      setStep({ kind: 'sending' })
      try {
        const out = await submitOrderAction({
          kind: 'modify',
          shownMode,
          send: () =>
            trading.orders.modify(row, change, {
              strategy: source === 'chart' ? 'mobile-chart' : 'mobile',
            }),
          gate: trading.analyzer,
          riskNotice: liveRiskNotice,
          confirmLive: confirmLiveOrder,
          books: s.books,
        })
        const r = settle(out, 'modifyorder', (reply) => reply.kind === 'no_id')
        switch (r.kind) {
          case 'ok':
            if (r.liveSurprise) {
              notifyError()
              // the gate's reading was dropped: the badge reads the server's mode again
              if (alive.current) read()
              show({ kind: 'modified_live' }, MODIFIED_LIVE_LINE)
              return
            }
            {
              notifySuccess()
              // design 7.10: an analyzer reply shows the sandbox mark
              const line = sandboxed(MODIFIED, r.reply.kind === 'ok' && r.reply.analyze)
              toast(line)
              if (alive.current) setStep({ kind: 'closing', line })
              else goneLine.current = line
              return
            }
          case 'maybe': {
            phase.current = 'checking'
            notifyWarning()
            show({ kind: 'check', line: null }, CHECKING)
            const line = await checkOrder({ readBook, before, sent: change, meta })
            show({ kind: 'check', line }, line)
            return
          }
          case 'refused':
            notifyWarning()
            show({ kind: 'edit', error: r.message }, r.message)
            return
          case 'semi_auto_blocked':
            notifyWarning()
            show({ kind: 'edit', semiAuto: r.message }, r.message)
            return
          case 'mode_changed':
            if (alive.current) setMode({ now: r.now })
            show({ kind: 'edit', notice: modeChanged(r.now) }, modeChanged(r.now))
            return
          case 'cancelled':
            show({ kind: 'edit', notice: r.message }, r.message)
            return
        }
      } finally {
        phase.current = 'idle'
        // An outcome only the toast carried goes to the next sheet for this order.
        release(goneLine.current)
      }
    })

  const set = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }))
  const edit = step.kind === 'edit' ? step : null
  const look = useLook()
  const stops = [styles.stop, { color: look.loss }]

  return (
    <>
      <ModifyHead row={row} />
      <View style={[styles.titleRow, { borderBottomColor: look.line }]}>
        <Text style={[styles.titleText, { color: look.text }]}>Modify order</Text>
        {mode.now ? <ModeBadge mode={mode.now} testID="modify-mode-badge" /> : null}
      </View>
      <ScrollView
        style={styles.scroll}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.body, { paddingBottom: 16 + insets.bottom }]}
      >
        {mode.error !== undefined ? (
          <ErrorState error={mode.error} onRetry={read} />
        ) : mode.now === null ? (
          <Skeleton rows={1} />
        ) : null}
        {step.kind === 'closing' ? (
          <Text testID="modify-closing">{step.line}</Text>
        ) : step.kind === 'modified_live' ? (
          <View style={styles.form}>
            <LiveSurpriseNotice text={MODIFIED_LIVE} />
            <Text>{MODIFIED}</Text>
            <Button testID="modify-done" title="Done" onPress={() => router.back()} />
          </View>
        ) : step.kind === 'check' ? (
          <View style={styles.form}>
            <Text testID="modify-check">{step.line ?? CHECKING}</Text>
            {step.line === null ? <Skeleton rows={1} /> : null}
            <Button testID="modify-done" title="Done" onPress={() => router.back()} />
          </View>
        ) : (
          <View style={styles.form}>
            <Fields form={form} meta={meta} ltp={ltp} onChange={set} />
            {issues.map(({ id, text }) => (
              <Text key={id} testID={`modify-issue-${id}`} style={stops}>
                {text}
              </Text>
            ))}
            {edit?.notice ? (
              <Text testID="modify-notice" style={stops}>
                {edit.notice}
              </Text>
            ) : null}
            {edit?.error ? (
              <Text testID="modify-error" style={stops}>
                {edit.error}
              </Text>
            ) : null}
            {edit?.semiAuto ? <SemiAutoBlockedBanner message={edit.semiAuto} /> : null}
            <ViewOnlyNote />
            <View style={styles.actions}>
              <Button
                testID="modify-confirm"
                title="Modify order"
                variant={row.action === 'BUY' ? 'buy' : 'sell'}
                loading={step.kind === 'sending'}
                disabled={
                  issues.length > 0 || mode.now === null || blocked || viewOnly || guard.busy()
                }
                onPress={() => {
                  if (mode.now !== null) confirm(mode.now)
                }}
              />
            </View>
          </View>
        )}
      </ScrollView>
    </>
  )
}

/**
 * The head: the side in its colour beside the symbol, in mono, over the exchange, product and id.
 * The symbol shows whole (modifySymbolFit): at 18 on one line a long option symbol was cut at its
 * tail at the OS font's 1.3, hiding the strike and the CE or PE (review 2026-12-22).
 */
export function ModifyHead({ row }: { row: OrderRow }) {
  const look = useLook()
  // the line's width once laid out; before, the window's less the head's 16s (the sheet spans the
  // phone)
  const win = useWindowDimensions()
  const [lineWidth, setLineWidth] = useState<number | null>(null)
  const fit = modifySymbolFit(
    row.symbol,
    row.action,
    lineWidth ?? win.width - 2 * HEAD_INSET,
    win.fontScale,
  )
  return (
    <View testID="modify-head" style={styles.head}>
      <View onLayout={(e) => setLineWidth(e.nativeEvent.layout.width)} style={styles.headLine}>
        <Text
          testID="modify-head-side"
          style={[styles.mono, styles.side, { color: row.action === 'BUY' ? look.buy : look.sell }]}
        >
          {row.action}
        </Text>
        <Text
          style={[
            styles.mono,
            styles.symbol,
            { color: look.text, fontSize: fit.size, lineHeight: fit.lineHeight },
          ]}
        >
          {row.symbol}
        </Text>
      </View>
      <Text style={[styles.mono, styles.caption, { color: look.text3 }]}>
        {`${row.exchange} · ${row.product || '--'} · ${row.orderid}`}
      </Text>
    </View>
  )
}

/** A field's label above its control, in the board's caption: small, medium, spaced capitals. */
function V3Field({ label, children }: { label: string; children: ReactNode }) {
  const look = useLook()
  return (
    <View style={styles.field}>
      <Text importantForAccessibility="no" style={[styles.label, { color: look.text3 }]}>
        {label}
      </Text>
      {children}
    </View>
  )
}

/**
 * The number field: the raised ground inside the edge, the value at the right in mono, a ₹ before
 * a price. `label` is its accessible name, so a screen reader tells a price from a trigger.
 */
function V3Input({
  label,
  prefix = false,
  onFocus,
  ...rest
}: TextInputProps & { label: string; prefix?: boolean }) {
  const cursor = useCursorAtEnd(rest.value, onFocus)
  const look = useLook()
  return (
    <View style={[styles.inputBox, { backgroundColor: look.raised, borderColor: look.edge }]}>
      {prefix ? (
        <Text
          importantForAccessibility="no"
          accessibilityElementsHidden
          style={[styles.mono, styles.prefix, { color: look.text3 }]}
        >
          ₹
        </Text>
      ) : null}
      <TextInput
        accessibilityLabel={label}
        {...rest}
        ref={cursor.ref}
        onFocus={cursor.onFocus}
        placeholderTextColor={look.text3}
        style={[styles.mono, styles.input, { color: look.text }]}
      />
    </View>
  )
}

type Choice = { id: string; label: string; on: boolean; onPress: () => void }

/**
 * One choice of a few as the board's track: the chosen segment in the shared segmented look, the
 * others bare on the track. A screen reader hears a radio group named by `label`, each choice a
 * radio, checked when chosen. Each choice is the track's 44 dp less its 2 dp inset: 40 dp, as
 * before.
 */
function Track({ label, items }: { label: string; items: Choice[] }) {
  const { scheme } = useTheme()
  const look = modifySheetLook(scheme)
  return (
    <V3Field label={label}>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
        style={[styles.track, { backgroundColor: look.track }]}
      >
        {items.map((s) => {
          const ink = segmentInk(scheme, s.on)
          return (
            <Pressable
              key={s.id}
              testID={s.id}
              accessibilityRole="radio"
              accessibilityState={{ selected: s.on, checked: s.on }}
              onPress={s.onPress}
              style={[styles.segment, { backgroundColor: ink.fill, borderColor: ink.edge }]}
            >
              <Text
                style={[
                  styles.mono,
                  styles.segmentText,
                  { color: ink.text, fontWeight: ink.weight },
                ]}
              >
                {s.label}
              </Text>
            </Pressable>
          )
        })}
      </View>
    </V3Field>
  )
}

function Fields(p: {
  form: Form
  meta: InstrumentMeta
  ltp: number | undefined
  onChange: (patch: Partial<Form>) => void
}) {
  const { form: f, meta } = p
  const look = useLook()
  const [qty, setQty] = useState(() => fieldText(f.qty))
  const [price, setPrice] = useState(() => fieldText(f.price))
  const [trigger, setTrigger] = useState(() => fieldText(f.trigger))
  const pt = f.pricetype
  const lotsValid = Number.isInteger(f.qty) && f.qty >= 1
  const qtyLabel = meta.lots ? 'Lots' : 'Quantity'

  const onBlur = (field: 'price' | 'trigger', setText: (s: string) => void) => () => {
    const n = snapPrice(f[field], meta)
    setText(fieldText(n))
    p.onChange({ [field]: n })
  }

  return (
    <>
      <Track
        label="Type"
        items={PRICE_TYPES.map((t) => ({
          id: `modify-type-${t}`,
          label: t,
          on: pt === t,
          onPress: () => p.onChange({ pricetype: t }),
        }))}
      />
      <View style={styles.pair}>
        <View style={styles.half}>
          <V3Field label={qtyLabel}>
            <View style={styles.units}>
              <V3Input
                label={qtyLabel}
                testID="modify-qty"
                value={qty}
                keyboardType="number-pad"
                onChangeText={(s) => {
                  setQty(s)
                  // blank is NaN, which the ticket rules refuse
                  p.onChange({ qty: qtyOf(s) })
                }}
              />
              {meta.lots && lotsValid ? (
                <Text
                  testID="modify-qty-units"
                  style={[styles.mono, styles.small, { color: look.text3 }]}
                >
                  {`${fmtQty(f.qty)} × ${fmtQty(meta.lotsize)} = ${fmtQty(f.qty * meta.lotsize)}`}
                </Text>
              ) : null}
            </View>
          </V3Field>
        </View>
        <View style={styles.half}>
          {pt === 'LIMIT' || pt === 'SL' ? (
            <V3Field label="Price">
              <V3Input
                label="Price"
                prefix
                testID="modify-price"
                value={price}
                keyboardType="decimal-pad"
                onChangeText={(s) => {
                  setPrice(s)
                  p.onChange({ price: numberOf(s) })
                }}
                onBlur={onBlur('price', setPrice)}
              />
            </V3Field>
          ) : null}
        </View>
      </View>
      {pt === 'SL' || pt === 'SL-M' ? (
        <V3Field label="Trigger price">
          <V3Input
            label="Trigger price"
            prefix
            testID="modify-trigger"
            value={trigger}
            keyboardType="decimal-pad"
            onChangeText={(s) => {
              setTrigger(s)
              p.onChange({ trigger: numberOf(s) })
            }}
            onBlur={onBlur('trigger', setTrigger)}
          />
        </V3Field>
      ) : null}
      <Text testID="modify-ltp" style={[styles.mono, styles.small, { color: look.text2 }]}>
        {`LTP ${p.ltp === undefined ? '--' : fmtTick(p.ltp, meta.tick, p.ltp)}`}
      </Text>
    </>
  )
}

const styles = StyleSheet.create({
  // Paper: the sheet 8 below the canvas's top, rounded 12 at its top.
  fill: { flex: 1, paddingTop: 8 },
  sheet: { flex: 1, borderTopLeftRadius: 12, borderTopRightRadius: 12, overflow: 'hidden' },
  rule: { height: 4 },
  // 6 over the 4 dp bar, kept when the system draws the grabber.
  grabber: { height: 10, alignItems: 'center', paddingTop: 6 },
  grabberBar: { width: 36, height: 4, borderRadius: 2 },
  // Paper head: 16 in, 4 then 6 from the grabber (no close button, so 16 on the right too).
  head: { paddingHorizontal: HEAD_INSET, paddingTop: 10, gap: 2 },
  headLine: { flexDirection: 'row', alignItems: 'baseline', gap: SIDE_GAP },
  mono: { fontFamily: MONO_FONT },
  side: { flexShrink: 0, fontSize: SYMBOL_SIZE, lineHeight: SYMBOL_LINE, fontWeight: '600' },
  // its size and line are modifySymbolFit's (18 on 28 when it fits)
  symbol: { flexShrink: 1, fontSize: SYMBOL_SIZE, lineHeight: SYMBOL_LINE, fontWeight: '600' },
  caption: { fontSize: 12, lineHeight: 16 },
  // Paper status row: 8 over, 12 under, 16 in, over a hairline.
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  titleText: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  scroll: { flex: 1 },
  body: { padding: 16, gap: 16 },
  form: { gap: 16 },
  field: { gap: 6 },
  // Paper field label: 12 medium, 0.06em tracking, capitals.
  label: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: 0.72,
    textTransform: 'uppercase',
  },
  // Paper track: 44 high, 2 in, radius 6; a segment radius 4 with a 1 dp edge.
  track: { flexDirection: 'row', minHeight: 44, padding: 2, borderRadius: 6 },
  segment: {
    flex: 1,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 4,
    borderWidth: 1,
  },
  segmentText: { fontSize: 14, lineHeight: 20 },
  pair: { flexDirection: 'row', gap: 12 },
  half: { flex: 1, minWidth: 0 },
  // Paper field: 44 high, radius 6, 1 dp edge, 11 in, the value at the right.
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    borderRadius: 6,
    borderWidth: 1,
    paddingHorizontal: 11,
  },
  prefix: { fontSize: 14, lineHeight: 20 },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 42,
    padding: 0,
    textAlign: 'right',
    fontSize: 14,
    lineHeight: 20,
    fontVariant: ['tabular-nums'],
  },
  small: { fontSize: 12, lineHeight: 16 },
  // Paper: the lots' units 4 under their field.
  units: { gap: 4 },
  // Paper issue line: 14 on 20, in the loss colour.
  stop: { fontSize: 14, lineHeight: 20 },
  // Paper actions: 4 more above the first button.
  actions: { paddingTop: 4 },
})
