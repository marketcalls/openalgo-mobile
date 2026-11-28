// The real-server check's writes (test/real/realServer.test.ts) as steps a unit test drives
// against a fake server (realBasket.test.ts). The server is logged in to a real broker and its
// mode can flip at any moment (Review Focus 2), so:
// - the mode is read just before each send, and a send meant for the sandbox goes only when it
//   reads the analyzer;
// - a reply without the sandbox tag went to the broker. What it placed there is undone only as far
//   as the broker's own books confirm it: each order's fills (tradebook, by its order id, once the
//   orderbook says it stopped working) and the net position, at most the quantity sent. A broker
//   that accepted an order and then rejected it shows no fill, so nothing is sold and no short
//   opens. The undo is one send, never retried, made only while the mode still reads LIVE, and its
//   own reply is tag-checked;
// - the sandbox close is the opposite of what the test opened, each leg capped at the quantity it
//   sent and only in the direction it went: never a smart order or the whole net, so a position the
//   owner holds in the same contract stays;
// - every wait is bounded, nothing is retried, and what was undone and what is left for the owner
//   is said, never guessed.
import type { OrderRow, PositionRow, TradeRow } from '~/market/books/schemas'
import { isWorking } from '~/market/books/schemas'
import {
  type BasketLeg,
  type BasketReply,
  type BasketSpec,
  type LegOutcome,
  matchBasketResults,
} from '~/market/orders/basket'

/** The server's mode as read now; null when it could not be read. */
export type Mode = 'analyze' | 'live' | null

export type RealBasketDeps = {
  /** One basketorder of `spec`, sent once; it rejects when no reply came. */
  send(spec: BasketSpec): Promise<BasketReply>
  mode(): Promise<Mode>
  /** The three books, read fresh: in the analyzer the sandbox's, in LIVE the broker's. */
  orders(): Promise<readonly OrderRow[]>
  trades(): Promise<readonly TradeRow[]>
  positions(): Promise<readonly PositionRow[]>
  sleep(ms: number): Promise<void>
  now(): number
}

/** What a step undid, and what is left for the owner to check, in words. */
export type Undo = { undone: string[]; left: string[] }

export type Opened =
  /** Nothing went: the mode read just before the send was not the analyzer. */
  | { kind: 'refused' }
  /** The sandbox answered per leg. */
  | { kind: 'sandbox'; states: LegOutcome['state'][] }
  /** The reply had no sandbox tag: it went to the broker; what its books confirmed was undone. */
  | ({ kind: 'live' } & Undo)
  /** No reply, or none that tells per leg what went: any leg may have opened in the sandbox. */
  | { kind: 'unknown'; why: string }

/** What a close did; `live` when the close itself went to the broker. */
export type Closed = { live: boolean } & Undo

/** A leg the broker may hold that no order id ties to a row of its books. */
export type Unsure = { leg: BasketLeg; reason: string }

/** How long an undo reads the orderbook and tradebook for its orders to settle. */
const SETTLE_MS = 10_000
/** The only statuses an order with no fill may be read as "nothing to undo" from. */
const NOTHING_FILLED: ReadonlySet<string> = new Set(['rejected', 'cancelled', 'canceled'])

export const legText = (l: BasketLeg) =>
  `${l.action} ${l.quantity} ${l.exchange}:${l.symbol} ${l.product}`
const opposite = (l: BasketLeg): BasketLeg => ({
  ...l,
  action: l.action === 'BUY' ? 'SELL' : 'BUY',
})
const why = (e: unknown) => (e instanceof Error ? e.message : String(e))
const back = (l: BasketLeg) => (l.action === 'SELL' ? 'sold back' : 'bought back')
const sign = (l: BasketLeg) => (l.action === 'BUY' ? 1 : -1)
const netOf = (rows: readonly PositionRow[], l: BasketLeg) =>
  rows.find((r) => r.symbol === l.symbol && r.exchange === l.exchange && r.product === l.product)
    ?.quantity ?? 0

/** The reason, then what was undone, then what the owner must still check. */
export function ownerMessage(head: string, u: Undo): string {
  const list = (xs: string[]) =>
    xs.length === 0 ? ' nothing' : `\n${xs.map((x) => `  - ${x}`).join('\n')}`
  return `${head}\nUndone:${list(u.undone)}\nStill to check:${list(u.left)}`
}

/**
 * Orders that went to the broker, undone as far as the broker's own books confirm them. Each is
 * read in the orderbook until it stops working (at most SETTLE_MS); its fills are the tradebook's
 * rows of its id; what is closed is the least of those fills, the leg's quantity and the net
 * position in the leg's direction. A working order, one not in the book, a fill the net does not
 * show, and every `unsure` leg are named, never touched. The books are read, and the one undo is
 * sent, only while the mode reads LIVE; the undo is never retried and its reply is tag-checked.
 */
export async function undoConfirmed(
  d: RealBasketDeps,
  strategy: string,
  placed: ReadonlyArray<{ leg: BasketLeg; orderid: string }>,
  unsure: readonly Unsure[],
): Promise<Undo> {
  const undone: string[] = []
  const left = unsure.map(
    (u) => `may be at the broker (${u.reason}): ${legText(u.leg)}: check it there`,
  )
  if (placed.length === 0) return { undone, left }
  const unread = (reason: string) =>
    placed.map(
      (p) => `order ${p.orderid} not undone: ${reason}: ${legText(p.leg)}: check it at the broker`,
    )
  // in the analyzer the books are the sandbox's, not the broker's
  if ((await d.mode()) !== 'live') {
    return {
      undone,
      left: [
        ...left,
        ...unread("the server no longer reads LIVE, so the broker's books cannot be read"),
      ],
    }
  }
  let orders: readonly OrderRow[]
  let trades: readonly TradeRow[]
  let positions: readonly PositionRow[]
  const fillOf = (rows: readonly TradeRow[], p: { leg: BasketLeg; orderid: string }) =>
    rows
      .filter((t) => t.orderid === p.orderid && t.action === p.leg.action)
      .reduce((n, t) => n + t.quantity, 0)
  try {
    // settled: in the book, no longer working, and either rejected or cancelled or its fill shown
    // in the tradebook (which can lag the orderbook's "complete")
    const settled = (rows: readonly OrderRow[], fills: readonly TradeRow[]) =>
      placed.every((p) => {
        const row = rows.find((r) => r.orderid === p.orderid)
        return (
          row !== undefined &&
          !isWorking(row) &&
          (NOTHING_FILLED.has(row.status) || fillOf(fills, p) > 0)
        )
      })
    orders = await d.orders()
    trades = await d.trades()
    const end = d.now() + SETTLE_MS
    while (!settled(orders, trades) && d.now() < end) {
      await d.sleep(1000)
      orders = await d.orders()
      trades = await d.trades()
    }
    positions = await d.positions()
  } catch (e) {
    return {
      undone,
      left: [...left, ...unread(`the broker's books could not be read (${why(e)})`)],
    }
  }
  const closes: BasketLeg[] = []
  for (const { leg, orderid } of placed) {
    const row = orders.find((r) => r.orderid === orderid)
    if (!row) {
      left.push(
        `order ${orderid} is not in the broker's order book, not undone: ${legText(leg)}: check it there`,
      )
      continue
    }
    if (isWorking(row)) {
      left.push(
        `order ${orderid} is still ${row.status} at the broker, not undone: ${legText(leg)}: cancel it there`,
      )
      continue
    }
    const filled = fillOf(trades, { leg, orderid })
    if (filled <= 0) {
      // Only a rejected or cancelled order filled nothing. Any other status with no fill in the
      // tradebook (a "complete" the tradebook has not caught up with) is not guessed either way.
      if (NOTHING_FILLED.has(row.status)) {
        undone.push(`nothing to undo: order ${orderid} ${row.status}, none filled: ${legText(leg)}`)
      } else {
        left.push(
          `order ${orderid} status ${row.status}, fill not confirmed in the tradebook, not undone: check your broker for ${leg.exchange}:${leg.symbol} ${leg.action} ${leg.quantity}`,
        )
      }
      continue
    }
    const want = Math.min(filled, leg.quantity)
    const q = Math.min(want, Math.max(0, netOf(positions, leg) * sign(leg)))
    if (q < want) {
      left.push(
        `order ${orderid} filled ${filled} but the positionbook confirms ${q} open: check ${leg.exchange}:${leg.symbol} ${leg.product} at the broker`,
      )
    }
    if (q > 0) {
      closes.push({
        ...opposite(leg),
        quantity: q,
        pricetype: 'MARKET',
        price: 0,
        trigger_price: 0,
      })
    }
  }
  if (closes.length === 0) return { undone, left }
  const notBack = (reason: string, tail: string) =>
    closes.map((c) => `not ${back(c)} (${reason}): ${legText(c)}: ${tail}`)
  // the undo is for the broker: back in the analyzer it would open the opposite in the sandbox
  if ((await d.mode()) !== 'live') {
    return {
      undone,
      left: [...left, ...notBack('the server no longer reads LIVE', 'still at the broker')],
    }
  }
  const undo: BasketSpec = { endpoint: 'basketorder', strategy, legs: closes }
  let r: BasketReply
  try {
    r = await d.send(undo)
  } catch (e) {
    return {
      undone,
      left: [...left, ...notBack(`the undo got no reply: ${why(e)}`, 'check the broker')],
    }
  }
  if (r.kind !== 'basket') {
    return {
      undone,
      left: [...left, ...notBack(`the undo answered ${r.kind}`, 'check the broker')],
    }
  }
  if (r.analyze) {
    return {
      undone,
      left: [
        ...left,
        ...notBack('the undo went to the sandbox, which now holds it', 'still at the broker'),
      ],
    }
  }
  for (const o of matchBasketResults(undo, r.results)) {
    const c = closes[o.leg] as BasketLeg
    if (o.state === 'placed') {
      undone.push(
        `${back(c)} at the broker${o.orderid ? ` (order ${o.orderid})` : ''}: ${legText(c)}`,
      )
    } else left.push(`not ${back(c)} (undo ${o.state}): ${legText(c)}: check the broker`)
  }
  return { undone, left }
}

/**
 * A basket that went to the broker, undone as far as its books confirm (undoConfirmed). A leg the
 * reply leaves unclear or missing, or placed without an order id, is named, never sold back.
 */
export function undoAtBroker(
  d: RealBasketDeps,
  spec: BasketSpec,
  reply: Extract<BasketReply, { kind: 'basket' }>,
): Promise<Undo> {
  const placed: Array<{ leg: BasketLeg; orderid: string }> = []
  const unsure: Unsure[] = []
  for (const o of matchBasketResults(spec, reply.results)) {
    const leg = spec.legs[o.leg] as BasketLeg
    if (o.state === 'placed' && o.orderid) placed.push({ leg, orderid: o.orderid })
    else if (o.state !== 'failed') {
      unsure.push({ leg, reason: o.state === 'missing' ? 'no result' : 'no order id' })
    }
  }
  return undoConfirmed(d, spec.strategy, placed, unsure)
}

/**
 * Opens `spec` in the sandbox: the mode read just before the one send, and a reply without the
 * sandbox tag undone at the broker as far as its books confirm.
 */
export async function openBasket(d: RealBasketDeps, spec: BasketSpec): Promise<Opened> {
  if ((await d.mode()) !== 'analyze') return { kind: 'refused' }
  let reply: BasketReply
  try {
    reply = await d.send(spec)
  } catch (e) {
    return { kind: 'unknown', why: `the basket got no reply: ${why(e)}` }
  }
  if (reply.kind === 'queued') {
    return {
      kind: 'unknown',
      why: `the basket was queued (${reply.pendingId}): reject it in the web Action Center`,
    }
  }
  if (reply.kind !== 'basket') return { kind: 'unknown', why: `the basket answered ${reply.kind}` }
  if (!reply.analyze) return { kind: 'live', ...(await undoAtBroker(d, spec, reply)) }
  return { kind: 'sandbox', states: matchBasketResults(spec, reply.results).map((l) => l.state) }
}

/**
 * The quantity each leg may have opened in the sandbox: all of it unless the sandbox said the leg
 * failed; none when nothing went there (refused, or the broker's, already undone).
 */
export function mayHaveOpened(spec: BasketSpec, opened: Opened): number[] {
  switch (opened.kind) {
    case 'refused':
    case 'live':
      return spec.legs.map(() => 0)
    case 'unknown':
      return spec.legs.map((l) => l.quantity)
    case 'sandbox':
      return spec.legs.map((l, i) => (opened.states[i] === 'failed' ? 0 : l.quantity))
  }
}

/**
 * Closes what `opened` put in the sandbox. The positionbook is read until each leg that may have
 * opened shows its quantity, or `windowMs` passes (a late fill of a lost reply shows inside it). A
 * leg whose outcome was not known and that never showed is named for the owner to check at the
 * broker. Each leg's close is its change since `netBefore` in its own direction, at most what it
 * sent; a change the other way is never "closed". The mode is read just before the one close; a
 * close without the sandbox tag went to the broker and is undone there as far as its books
 * confirm, and the sandbox legs it was for are named.
 */
export async function closeBasket(
  d: RealBasketDeps,
  spec: BasketSpec,
  opened: Opened,
  netBefore: readonly number[],
  windowMs: number,
): Promise<Closed> {
  const may = mayHaveOpened(spec, opened)
  const none: Closed = { live: false, undone: [], left: [] }
  if (may.every((q) => q === 0)) return none
  const stateOf = (i: number) =>
    opened.kind === 'unknown'
      ? "the basket's outcome is unknown"
      : opened.kind === 'sandbox' && ['unclear', 'missing'].includes(opened.states[i] ?? '')
        ? `the leg's outcome is ${opened.states[i]}`
        : null
  const named = spec.legs.filter((_, i) => (may[i] ?? 0) > 0).map(legText)
  // in LIVE the positionbook is the broker's, so no change is read there
  if ((await d.mode()) !== 'analyze') {
    return {
      ...none,
      left: [
        `nothing closed (the server is not in the analyzer, so its positionbook is not the sandbox's); check the sandbox${opened.kind === 'unknown' ? ' and the broker' : ''} for: ${named.join(', ')}`,
      ],
    }
  }
  const change = async () => {
    const rows = await d.positions()
    return spec.legs.map((l, i) => (netOf(rows, l) - (netBefore[i] ?? 0)) * sign(l))
  }
  const shown = (c: number[]) => may.every((q, i) => q === 0 || (c[i] ?? 0) >= q)
  let seen = await change().catch(() => null)
  const end = d.now() + windowMs
  while (d.now() < end && !(seen && shown(seen))) {
    await d.sleep(1000)
    seen = await change().catch(() => seen)
  }
  if (!seen) {
    return {
      ...none,
      left: [
        `nothing closed (the positionbook could not be read); check the sandbox for: ${named.join(', ')}`,
      ],
    }
  }
  const last = seen
  const left: string[] = []
  spec.legs.forEach((l, i) => {
    const state = stateOf(i)
    const got = Math.max(last[i] ?? 0, 0)
    if (state && got < (may[i] ?? 0)) {
      left.push(
        `${state} and the sandbox shows ${got} of ${legText(l)}: check the broker's orders and positions for it`,
      )
    }
  })
  const closing = spec.legs.flatMap((l, i) => {
    const q = Math.min(Math.max(last[i] ?? 0, 0), may[i] ?? 0)
    return q > 0 ? [{ ...opposite(l), quantity: q }] : []
  })
  if (closing.length === 0) return { ...none, left }
  const close: BasketSpec = { ...spec, legs: closing }
  const all = closing.map(legText).join(', ')
  if ((await d.mode()) !== 'analyze') {
    return {
      ...none,
      left: [
        ...left,
        `the server left the analyzer before the close; the sandbox still holds the opposite of: ${all}`,
      ],
    }
  }
  let r: BasketReply
  try {
    r = await d.send(close)
  } catch (e) {
    return { ...none, left: [...left, `the close got no reply (${why(e)}): ${all}`] }
  }
  if (r.kind !== 'basket')
    return { ...none, left: [...left, `the close answered ${r.kind}: ${all}`] }
  if (!r.analyze) {
    // the close went to the broker: a fresh position there, undone as far as its books confirm
    const u = await undoAtBroker(d, close, r)
    return {
      live: true,
      undone: u.undone,
      left: [
        ...left,
        ...u.left,
        ...closing.map(
          (c) => `the sandbox still holds what the close was for: ${legText(opposite(c))}`,
        ),
      ],
    }
  }
  for (const o of matchBasketResults(close, r.results)) {
    if (o.state !== 'placed') {
      left.push(`the close leg is ${o.state}: ${legText(closing[o.leg] as BasketLeg)}`)
    }
  }
  return { ...none, left }
}

/** A placeorder's reply as the order API reads it (PlaceReplySchema). */
export type PlaceReply = { kind: 'placed'; orderid: string; analyze: boolean } | { kind: string }

/**
 * What the owner is told of a write whose reply says nothing of where it went: no reply, a
 * success with no id, or a queued one. None carries the sandbox tag, so it may have reached the
 * broker; `what` (symbol, side, quantity) is what to look for there. `label` names it in the
 * sentence when it says more than `what` (the order it was the close of).
 */
export function mayBeAtBroker(what: string, outcome: unknown, label = what): string {
  const kind =
    typeof outcome === 'object' && outcome !== null && 'kind' in outcome
      ? String((outcome as { kind: unknown }).kind)
      : null
  const reason =
    outcome instanceof Error
      ? `it got no reply: ${outcome.message}`
      : kind === 'queued'
        ? 'it was queued in the web Action Center: reject it there'
        : kind !== null
          ? `the reply was ${kind}: no order id and no sandbox tag`
          : `it got no reply: ${String(outcome)}`
  return `The outcome of ${label} is unknown (${reason}). No sandbox tag came with it, so it may have reached the broker: check your broker, and the sandbox, for ${what}.`
}

/**
 * Closes what a test opened in the sandbox with one exact order the other way (`leg`, its
 * quantity what the test bought; `of` the order it closes, named in what is said), never a smart
 * order, which closes the whole net. The mode is read just before; a reply without the sandbox
 * tag went to the broker and is undone there as far as its books confirm; one that says nothing
 * of where it went may have reached the broker, and is said so.
 */
export async function closeExact(
  d: RealBasketDeps,
  place: (leg: BasketLeg) => Promise<PlaceReply>,
  leg: BasketLeg,
  o: { strategy?: string; of?: string } = {},
): Promise<Closed> {
  const none: Closed = { live: false, undone: [], left: [] }
  const held = `${legText(opposite(leg))}${o.of ? ` (order ${o.of})` : ''}`
  const label = `${legText(leg)}${o.of ? ` (the close of order ${o.of})` : ''}`
  if ((await d.mode()) !== 'analyze') {
    return {
      ...none,
      left: [`not closed (the server is not in the analyzer): the sandbox still holds ${held}`],
    }
  }
  let r: PlaceReply
  try {
    r = await place(leg)
  } catch (e) {
    return { ...none, left: [mayBeAtBroker(legText(leg), e, label)] }
  }
  if (r.kind !== 'placed' || !('orderid' in r)) {
    return { ...none, left: [mayBeAtBroker(legText(leg), r, label)] }
  }
  if (!r.analyze) {
    const u = await undoConfirmed(
      d,
      o.strategy ?? 'compat_check',
      [{ leg, orderid: r.orderid }],
      [],
    )
    return {
      live: true,
      undone: u.undone,
      left: [...u.left, `the sandbox still holds what the close was for: ${held}`],
    }
  }
  return {
    ...none,
    undone: [
      `closed in the sandbox (order ${r.orderid}${o.of ? `, the close of order ${o.of}` : ''}): ${legText(leg)}`,
    ],
  }
}

/** A cancel's reply as the order and GTT APIs read it. */
export type CancelReply = { kind: string; analyze?: boolean }

/**
 * A cancel of `what`, which went to the broker: sent once, and said. It cannot open a position, so
 * it does not wait on the mode; a reply without the sandbox tag is the broker's.
 */
export async function cancelAtBroker(
  cancel: () => Promise<CancelReply>,
  what: string,
): Promise<Undo> {
  const not = (reason: string): Undo => ({
    undone: [],
    left: [`NOT cancelled (${reason}): ${what} may still be at the broker: cancel it there`],
  })
  try {
    const c = await cancel()
    if (c.kind !== 'ok') return not(`the cancel answered ${c.kind}`)
    if (c.analyze) return not('the cancel went to the sandbox')
    return { undone: [`cancelled at the broker: ${what}`], left: [] }
  } catch (e) {
    return not(`the cancel got no reply: ${why(e)}`)
  }
}

/** A sandbox cleanup cancel, sent only in the analyzer; what it could not do, in words. */
export async function cancelInSandbox(
  mode: () => Promise<Mode>,
  cancel: () => Promise<CancelReply>,
  what: string,
): Promise<string[]> {
  const left = (reason: string) => [`left open in the sandbox (${reason}): ${what}`]
  if ((await mode().catch(() => null)) !== 'analyze')
    return left('the server is not in the analyzer')
  try {
    const c = await cancel()
    if (c.kind !== 'ok') return left(`the cancel answered ${c.kind}`)
    if (!c.analyze) return left('the cancel had no sandbox tag')
    return []
  } catch (e) {
    return left(`the cancel got no reply: ${why(e)}`)
  }
}
