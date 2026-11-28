// The real-server check's analyzer basket (test/real/realServer.test.ts, part F) as steps a unit
// test drives against a fake server (realBasket.test.ts). The server is logged in to a real broker
// and its mode can flip at any moment (Review Focus 2), so:
// - the mode is read just before each send, and a send goes only in the analyzer;
// - a reply without the sandbox tag went to the broker: the legs it placed are undone at once by
//   the opposite basket, sent once and never retried (a second could double it), without reading
//   the mode (that undo is meant for the broker);
// - the close is the opposite basket of what this run opened, each leg capped at the quantity it
//   sent and only in the direction it went (never the whole net, so a position the owner holds in
//   the same contract stays); its reply is checked the same way, and a close that went to the
//   broker is undone the same way;
// - every wait is bounded, and whatever is left for the owner to check is said, never retried.
import {
  type BasketLeg,
  type BasketReply,
  type BasketSpec,
  type LegOutcome,
  matchBasketResults,
} from '~/market/orders/basket'

export type RealBasketDeps = {
  /** One basketorder of `spec`, sent once; it rejects when no reply came. */
  send(spec: BasketSpec): Promise<BasketReply>
  /** The server's mode read now: true in the analyzer, false in LIVE or when it cannot be read. */
  isAnalyzer(): Promise<boolean>
  /** The positionbook's net quantity of each leg's contract and product, in the legs' order. */
  net(): Promise<number[]>
  sleep(ms: number): Promise<void>
  now(): number
}

export type Opened =
  /** Nothing went: the mode read just before the send was not the analyzer. */
  | { kind: 'refused' }
  /** The sandbox answered per leg. */
  | { kind: 'sandbox'; states: LegOutcome['state'][] }
  /** The reply had no sandbox tag: it went to the broker, and the legs it placed were undone. */
  | { kind: 'live'; left: string[] }
  /** No reply, or none that tells per leg what went: any leg may have opened in the sandbox. */
  | { kind: 'unknown'; why: string }

/** What a close left to the owner; `live` when the close itself went to the broker. */
export type Closed = { live: boolean; left: string[] }

export const legText = (l: BasketLeg) =>
  `${l.action} ${l.quantity} ${l.exchange}:${l.symbol} ${l.product}`
const opposite = (l: BasketLeg): BasketLeg => ({
  ...l,
  action: l.action === 'BUY' ? 'SELL' : 'BUY',
})
const why = (e: unknown) => (e instanceof Error ? e.message : String(e))

/**
 * A basket that went to the broker, undone: the opposite of each leg its reply says was placed,
 * in one send, never retried, the mode not read. A leg the reply leaves unclear or missing is not
 * sold back (it may not exist, and the undo would open it), so it is named for the owner instead.
 * What is left at the broker, in words; empty when everything was undone.
 */
export async function undoAtBroker(
  d: RealBasketDeps,
  spec: BasketSpec,
  reply: Extract<BasketReply, { kind: 'basket' }>,
): Promise<string[]> {
  const outcomes = matchBasketResults(spec, reply.results)
  const legAt = (i: number) => spec.legs[i] as BasketLeg
  const left = outcomes.flatMap((o) =>
    o.state === 'unclear' || o.state === 'missing'
      ? [`may be at the broker (${o.state}): ${legText(legAt(o.leg))}`]
      : [],
  )
  const placed = outcomes.flatMap((o) => (o.state === 'placed' ? [legAt(o.leg)] : []))
  if (placed.length === 0) return left
  const undo: BasketSpec = { ...spec, legs: placed.map(opposite) }
  const notUndone = (reason: string) =>
    placed.map((l) => `at the broker, not undone (${reason}): ${legText(l)}`)
  try {
    const r = await d.send(undo)
    if (r.kind !== 'basket') return [...left, ...notUndone(`the undo answered ${r.kind}`)]
    if (r.analyze) {
      return [...left, ...notUndone('the undo went to the sandbox, which now holds its opposite')]
    }
    for (const o of matchBasketResults(undo, r.results)) {
      const l = placed[o.leg] as BasketLeg
      if (o.state !== 'placed')
        left.push(`at the broker, not undone (undo ${o.state}): ${legText(l)}`)
    }
    return left
  } catch (e) {
    return [...left, ...notUndone(`the undo got no reply: ${why(e)}`)]
  }
}

/**
 * Opens `spec` in the sandbox: the mode read just before the one send, and a reply without the
 * sandbox tag undone at the broker at once.
 */
export async function openBasket(d: RealBasketDeps, spec: BasketSpec): Promise<Opened> {
  if (!(await d.isAnalyzer())) return { kind: 'refused' }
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
  if (!reply.analyze) return { kind: 'live', left: await undoAtBroker(d, spec, reply) }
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
 * Closes what this run opened. The positionbook is read until each leg that may have opened shows
 * its quantity, or `windowMs` passes (a late fill of a lost reply shows inside it). Each leg's
 * close is its change since `netBefore` in its own direction, at most `may[i]`; a change the other
 * way is never "closed". The mode is read just before the one close; a close without the sandbox
 * tag went to the broker and is undone there at once.
 */
export async function closeBasket(
  d: RealBasketDeps,
  spec: BasketSpec,
  may: readonly number[],
  netBefore: readonly number[],
  windowMs: number,
): Promise<Closed> {
  if (may.every((q) => q === 0)) return { live: false, left: [] }
  const sign = (l: BasketLeg) => (l.action === 'BUY' ? 1 : -1)
  const named = spec.legs.filter((_, i) => (may[i] ?? 0) > 0).map(legText)
  const nothing = (reason: string): Closed => ({
    live: false,
    left: [`nothing closed (${reason}); check the sandbox for: ${named.join(', ')}`],
  })
  // in LIVE the positionbook is the broker's, so no change is read there
  if (!(await d.isAnalyzer())) {
    return nothing('the server is in LIVE, so a lost basket may also be at the broker')
  }
  const change = async () =>
    (await d.net()).map((q, i) => (q - (netBefore[i] ?? 0)) * sign(spec.legs[i] as BasketLeg))
  const shown = (c: number[]) => may.every((q, i) => q === 0 || (c[i] ?? 0) >= q)
  let seen = await change().catch(() => null)
  const end = d.now() + windowMs
  while (d.now() < end && !(seen && shown(seen))) {
    await d.sleep(1000)
    seen = await change().catch(() => seen)
  }
  if (!seen) return nothing('the positionbook could not be read')
  const last = seen
  const closing = spec.legs.flatMap((l, i) => {
    const q = Math.min(Math.max(last[i] ?? 0, 0), may[i] ?? 0)
    return q > 0 ? [{ ...opposite(l), quantity: q }] : []
  })
  if (closing.length === 0) return { live: false, left: [] }
  const close: BasketSpec = { ...spec, legs: closing }
  if (!(await d.isAnalyzer())) {
    return {
      live: false,
      left: [
        `the server went LIVE before the close; the sandbox still holds the opposite of: ${closing.map(legText).join(', ')}`,
      ],
    }
  }
  let r: BasketReply
  try {
    r = await d.send(close)
  } catch (e) {
    return {
      live: false,
      left: [`the close got no reply (${why(e)}): ${closing.map(legText).join(', ')}`],
    }
  }
  if (r.kind !== 'basket') {
    return {
      live: false,
      left: [`the close answered ${r.kind}: ${closing.map(legText).join(', ')}`],
    }
  }
  if (!r.analyze) {
    // the close went to the broker: a fresh position there, undone at once
    return { live: true, left: await undoAtBroker(d, close, r) }
  }
  const left = matchBasketResults(close, r.results).flatMap((o) =>
    o.state === 'placed'
      ? []
      : [`the close leg is ${o.state}: ${legText(closing[o.leg] as BasketLeg)}`],
  )
  return { live: false, left }
}
