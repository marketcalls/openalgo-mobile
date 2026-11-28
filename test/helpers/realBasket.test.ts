// The real-server check's writes (realBasket.ts) against a fake server: what goes, how often, and
// what is said to the owner, when the mode flips to LIVE around a send. The fake answers the
// sends, the mode reads and the three books from scripts.
import type { OrderRow, PositionRow, TradeRow } from '~/market/books/schemas'
import {
  type BasketLeg,
  type BasketReply,
  BasketReplySchema,
  type BasketSpec,
} from '~/market/orders/basket'
import {
  cancelAtBroker,
  cancelInSandbox,
  closeBasket,
  closeExact,
  type Mode,
  mayBeAtBroker,
  mayHaveOpened,
  type Opened,
  openBasket,
  ownerMessage,
  type RealBasketDeps,
  undoAtBroker,
  undoConfirmed,
} from './realBasket'

const NEAR = 'NIFTY29DEC26FUT'
const NEXT = 'NIFTY26JAN27FUT'
const leg = (symbol: string, action: 'BUY' | 'SELL' = 'BUY', quantity = 75): BasketLeg => ({
  symbol,
  exchange: 'NFO',
  action,
  quantity,
  pricetype: 'MARKET',
  product: 'NRML',
  price: 0,
  trigger_price: 0,
  disclosed_quantity: 0,
})
const SPEC: BasketSpec = {
  endpoint: 'basketorder',
  strategy: 'compat_check',
  legs: [leg(NEAR), leg(NEXT)],
}

type Result = 'ok' | 'error' | 'noid'
/** The server's per-leg reply: `analyze` adds the sandbox tag; leg i's order id is `ids[i]`. */
function reply(
  analyze: boolean,
  symbols: string[],
  results: Result[] = symbols.map(() => 'ok'),
  ids: string[] = symbols.map((_, i) => `${i + 1}`),
) {
  return BasketReplySchema.parse({
    status: 'success',
    ...(analyze ? { mode: 'analyze' } : {}),
    results: symbols.map((symbol, i) =>
      results[i] === 'error'
        ? { symbol, status: 'error', message: 'rejected' }
        : results[i] === 'noid'
          ? { symbol, exchange: 'NFO', status: 'success' }
          : { symbol, exchange: 'NFO', status: 'success', orderid: ids[i] },
    ),
  })
}

const order = (orderid: string, symbol: string, status: string, action = 'BUY'): OrderRow => ({
  orderid,
  symbol,
  exchange: 'NFO',
  action: action as 'BUY' | 'SELL',
  product: 'NRML',
  pricetype: 'MARKET',
  quantity: 75,
  price: undefined,
  trigger_price: undefined,
  timestamp: '',
  status,
  placedAt: null,
})
const trade = (orderid: string, symbol: string, quantity = 75, action = 'BUY'): TradeRow => ({
  orderid,
  symbol,
  exchange: 'NFO',
  action: action as 'BUY' | 'SELL',
  product: 'NRML',
  quantity,
  average_price: undefined,
  trade_value: undefined,
  timestamp: '',
})
/** Net quantities of [NEAR, NEXT] as the positionbook's rows. */
const rows = ([near, next]: number[]): PositionRow[] =>
  [
    [NEAR, near],
    [NEXT, next],
  ].flatMap(([symbol, quantity]) =>
    quantity === undefined
      ? []
      : [
          {
            symbol: symbol as string,
            exchange: 'NFO',
            product: 'NRML',
            quantity: quantity as number,
            average_price: undefined,
            ltp: undefined,
            pnl: undefined,
            pnlpercent: undefined,
            lot_size: undefined,
            today_realized_pnl: undefined,
          },
        ],
  )

const A: Mode = 'analyze'
const L: Mode = 'live'

/**
 * A fake server. Each script answers its reads in turn and repeats its last answer: `modes` the
 * mode reads, `nets` the positionbook ([NEAR, NEXT]), `orders` the orderbook, `trades` the
 * tradebook; `replies` answer the sends in turn (an Error rejects). The clock moves per sleep.
 */
function server(o: {
  replies?: Array<BasketReply | Error>
  modes?: Mode[]
  nets?: number[][]
  orders?: OrderRow[][]
  trades?: TradeRow[][]
}) {
  const sent: BasketSpec[] = []
  const log: string[] = []
  let clock = 0
  const replies = [...(o.replies ?? [])]
  const next = <T>(q: T[], fallback: T): T => (q.length > 1 ? (q.shift() as T) : (q[0] ?? fallback))
  const modes = [...(o.modes ?? [A])]
  const nets = [...(o.nets ?? [[0, 0]])]
  const orders = [...(o.orders ?? [[]])]
  const trades = [...(o.trades ?? [[]])]
  const deps: RealBasketDeps = {
    async send(spec) {
      sent.push(spec)
      log.push('send')
      const r = replies.shift()
      if (r === undefined) throw new Error('no reply scripted')
      if (r instanceof Error) throw r
      return r
    },
    async mode() {
      log.push('mode')
      return next(modes, null)
    },
    async positions() {
      log.push('positions')
      return rows(next(nets, [0, 0]))
    },
    async orders() {
      log.push('orders')
      return next(orders, [])
    },
    async trades() {
      log.push('trades')
      return next(trades, [])
    },
    async sleep(ms) {
      clock += ms
    },
    now: () => clock,
  }
  const legsOf = (i: number) =>
    sent[i]?.legs.map((l) => `${l.action} ${l.quantity} ${l.symbol}`) ?? []
  return { deps, sent, log, legsOf, elapsed: () => clock }
}

/** Both legs filled at the broker, the net showing them. */
const FILLED = {
  orders: [[order('1', NEAR, 'complete'), order('2', NEXT, 'complete')]],
  trades: [[trade('1', NEAR), trade('2', NEXT)]],
  nets: [[75, 75]],
}

describe('openBasket', () => {
  test('in LIVE before the send, nothing goes', async () => {
    const s = server({ modes: [L] })
    expect(await openBasket(s.deps, SPEC)).toEqual({ kind: 'refused' })
    expect(s.sent).toEqual([])
  })

  test('a mode that cannot be read is not the analyzer: nothing goes', async () => {
    const s = server({ modes: [null] })
    expect((await openBasket(s.deps, SPEC)).kind).toBe('refused')
    expect(s.sent).toEqual([])
  })

  test('the mode is read just before the send, and nothing comes between', async () => {
    const s = server({ replies: [reply(true, [NEAR, NEXT])] })
    expect(await openBasket(s.deps, SPEC)).toEqual({
      kind: 'sandbox',
      states: ['placed', 'placed'],
    })
    expect(s.log).toEqual(['mode', 'send'])
  })

  test('a LIVE reply whose legs filled: sold back once, as far as the books confirm, and said', async () => {
    const s = server({
      modes: [A, L],
      replies: [reply(false, [NEAR, NEXT]), reply(false, [NEAR, NEXT], undefined, ['8', '9'])],
      ...FILLED,
    })
    const opened = await openBasket(s.deps, SPEC)
    expect(s.legsOf(1)).toEqual([`SELL 75 ${NEAR}`, `SELL 75 ${NEXT}`])
    expect(s.sent).toHaveLength(2)
    expect(opened).toEqual({
      kind: 'live',
      undone: [
        `sold back at the broker (order 8): SELL 75 NFO:${NEAR} NRML`,
        `sold back at the broker (order 9): SELL 75 NFO:${NEXT} NRML`,
      ],
      left: [],
    })
    // the books are read in LIVE, and the mode again just before the undo
    expect(s.log).toEqual(['mode', 'send', 'mode', 'orders', 'trades', 'positions', 'mode', 'send'])
  })

  test('a LIVE reply the broker then rejected (accepted, then RMS): nothing is sold, so no short opens', async () => {
    const s = server({
      modes: [A, L],
      replies: [reply(false, [NEAR, NEXT])],
      orders: [[order('1', NEAR, 'rejected'), order('2', NEXT, 'rejected')]],
      trades: [[]],
      nets: [[0, 0]],
    })
    const opened = await openBasket(s.deps, SPEC)
    expect(s.sent).toHaveLength(1)
    expect(opened).toEqual({
      kind: 'live',
      undone: [
        `nothing to undo: order 1 rejected, none filled: BUY 75 NFO:${NEAR} NRML`,
        `nothing to undo: order 2 rejected, none filled: BUY 75 NFO:${NEXT} NRML`,
      ],
      left: [],
    })
  })

  test('a complete order with no tradebook row is neither undone nor "nothing": its fill is unconfirmed, and named', async () => {
    const s = server({
      modes: [A, L],
      replies: [reply(false, [NEAR, NEXT])],
      orders: [[order('1', NEAR, 'complete'), order('2', NEXT, 'cancelled')]],
      trades: [[]],
      nets: [[75, 0]],
    })
    const opened = await openBasket(s.deps, SPEC)
    // nothing is sold on a fill the tradebook never showed
    expect(s.sent).toHaveLength(1)
    expect(opened).toEqual({
      kind: 'live',
      undone: [`nothing to undo: order 2 cancelled, none filled: BUY 75 NFO:${NEXT} NRML`],
      left: [
        `order 1 status complete, fill not confirmed in the tradebook, not undone: check your broker for NFO:${NEAR} BUY 75`,
      ],
    })
    // the tradebook is read again for a bounded time while the fill does not show
    expect(s.log.filter((x) => x === 'trades').length).toBeGreaterThan(1)
    expect(s.elapsed()).toBeLessThanOrEqual(10_000)
  })

  test('a status that is neither working nor rejected or cancelled, with no fill, is named, never "nothing"', async () => {
    const s = server({
      modes: [A, L],
      replies: [reply(false, [NEAR, NEXT])],
      orders: [[order('1', NEAR, 'validation pending'), order('2', NEXT, 'rejected')]],
      trades: [[]],
      nets: [[0, 0]],
    })
    const opened = await openBasket(s.deps, SPEC)
    expect(s.sent).toHaveLength(1)
    expect(opened.kind === 'live' && opened.left).toEqual([
      `order 1 status validation pending, fill not confirmed in the tradebook, not undone: check your broker for NFO:${NEAR} BUY 75`,
    ])
    expect(opened.kind === 'live' && opened.undone).toEqual([
      `nothing to undo: order 2 rejected, none filled: BUY 75 NFO:${NEXT} NRML`,
    ])
  })

  test('a fill the tradebook shows late is still undone, inside the bound', async () => {
    const s = server({
      modes: [A, L],
      replies: [reply(false, [NEAR, NEXT]), reply(false, [NEAR, NEXT], undefined, ['8', '9'])],
      orders: FILLED.orders,
      trades: [[], [], [trade('1', NEAR), trade('2', NEXT)]],
      nets: [[75, 75]],
    })
    const opened = await openBasket(s.deps, SPEC)
    expect(s.legsOf(1)).toEqual([`SELL 75 ${NEAR}`, `SELL 75 ${NEXT}`])
    expect(opened.kind === 'live' && opened.left).toEqual([])
  })

  test('the owner holds the contract short: a fill the net does not show is not sold, it is named', async () => {
    const s = server({
      modes: [A, L],
      replies: [reply(false, [NEAR, NEXT]), reply(false, [NEXT], undefined, ['9'])],
      orders: FILLED.orders,
      trades: FILLED.trades,
      // the owner was short 75 NEAR at the broker: after the buy the net is 0
      nets: [[0, 75]],
    })
    const opened = await openBasket(s.deps, SPEC)
    expect(s.legsOf(1)).toEqual([`SELL 75 ${NEXT}`])
    expect(opened.kind === 'live' && opened.left).toEqual([
      `order 1 filled 75 but the positionbook confirms 0 open: check NFO:${NEAR} NRML at the broker`,
    ])
  })

  test('a fill is capped at the basket quantity, and a partial fill sells only what filled', async () => {
    const s = server({
      modes: [A, L],
      replies: [reply(false, [NEAR, NEXT]), reply(false, [NEAR, NEXT], undefined, ['8', '9'])],
      orders: FILLED.orders,
      trades: [[trade('1', NEAR, 50), trade('1', NEAR, 100), trade('2', NEXT, 25)]],
      nets: [[300, 300]],
    })
    await openBasket(s.deps, SPEC)
    expect(s.legsOf(1)).toEqual([`SELL 75 ${NEAR}`, `SELL 25 ${NEXT}`])
  })

  test('an order still working, or not in the book, is named and never touched', async () => {
    const s = server({
      modes: [A, L],
      replies: [reply(false, [NEAR, NEXT])],
      orders: [[order('1', NEAR, 'open')]],
      trades: [[]],
      nets: [[0, 0]],
    })
    const opened = await openBasket(s.deps, SPEC)
    expect(s.sent).toHaveLength(1)
    expect(opened.kind === 'live' && opened.left).toEqual([
      `order 1 is still open at the broker, not undone: BUY 75 NFO:${NEAR} NRML: cancel it there`,
      `order 2 is not in the broker's order book, not undone: BUY 75 NFO:${NEXT} NRML: check it there`,
    ])
    // the book is read again for a bounded time while an order works
    expect(s.elapsed()).toBeLessThanOrEqual(10_000)
    expect(s.log.filter((x) => x === 'orders').length).toBeGreaterThan(1)
  })

  test('a placed leg without an order id, or an unclear one, is named for the owner, never sold', async () => {
    const s = server({
      modes: [A, L],
      replies: [reply(false, [NEAR, NEXT], ['ok', 'noid']), reply(false, [NEAR], undefined, ['8'])],
      orders: [[order('1', NEAR, 'complete')]],
      trades: [[trade('1', NEAR)]],
      nets: [[75, 0]],
    })
    const opened = await openBasket(s.deps, SPEC)
    expect(s.legsOf(1)).toEqual([`SELL 75 ${NEAR}`])
    expect(opened.kind === 'live' && opened.left).toEqual([
      `may be at the broker (no order id): BUY 75 NFO:${NEXT} NRML: check it there`,
    ])
  })

  test('back in the analyzer before the books are read: nothing is undone, every order is named', async () => {
    const s = server({ modes: [A, A], replies: [reply(false, [NEAR, NEXT])], ...FILLED })
    const opened = await openBasket(s.deps, SPEC)
    expect(s.sent).toHaveLength(1)
    expect(opened.kind === 'live' && opened.undone).toEqual([])
    expect(opened.kind === 'live' && opened.left[0]).toMatch(
      /^order 1 not undone: the server no longer reads LIVE, so the broker's books cannot be read: BUY 75 NFO:NIFTY29DEC26FUT NRML: check it at the broker$/,
    )
  })

  test('back in the analyzer just before the undo: it is not sent', async () => {
    const s = server({ modes: [A, L, A], replies: [reply(false, [NEAR, NEXT])], ...FILLED })
    const opened = await openBasket(s.deps, SPEC)
    expect(s.sent).toHaveLength(1)
    expect(opened.kind === 'live' && opened.left).toEqual([
      `not sold back (the server no longer reads LIVE): SELL 75 NFO:${NEAR} NRML: still at the broker`,
      `not sold back (the server no longer reads LIVE): SELL 75 NFO:${NEXT} NRML: still at the broker`,
    ])
  })

  test('an undo with no reply is never sent again; one the sandbox took is named', async () => {
    const lost = server({
      modes: [A, L],
      replies: [reply(false, [NEAR, NEXT]), new Error('timeout')],
      ...FILLED,
    })
    const a = await openBasket(lost.deps, SPEC)
    expect(lost.sent).toHaveLength(2)
    expect(a.kind === 'live' && a.left).toEqual([
      `not sold back (the undo got no reply: timeout): SELL 75 NFO:${NEAR} NRML: check the broker`,
      `not sold back (the undo got no reply: timeout): SELL 75 NFO:${NEXT} NRML: check the broker`,
    ])
    const sandbox = server({
      modes: [A, L],
      replies: [reply(false, [NEAR, NEXT]), reply(true, [NEAR, NEXT])],
      ...FILLED,
    })
    const b = await openBasket(sandbox.deps, SPEC)
    expect(b.kind === 'live' && b.left[0]).toMatch(/the undo went to the sandbox/)
  })

  test('no reply, or a queued basket: the outcome is unknown', async () => {
    const lost = server({ replies: [new Error('socket hang up')] })
    expect(await openBasket(lost.deps, SPEC)).toEqual({
      kind: 'unknown',
      why: 'the basket got no reply: socket hang up',
    })
    const queued = server({
      replies: [
        BasketReplySchema.parse({ status: 'success', mode: 'semi_auto', pending_order_id: '9' }),
      ],
    })
    expect((await openBasket(queued.deps, SPEC)).kind).toBe('unknown')
    expect(lost.sent).toHaveLength(1)
  })
})

describe('mayHaveOpened', () => {
  test('a failed leg opened nothing; an unknown outcome may have opened every leg', () => {
    expect(mayHaveOpened(SPEC, { kind: 'sandbox', states: ['placed', 'failed'] })).toEqual([75, 0])
    expect(mayHaveOpened(SPEC, { kind: 'sandbox', states: ['unclear', 'missing'] })).toEqual([
      75, 75,
    ])
    expect(mayHaveOpened(SPEC, { kind: 'unknown', why: 'x' })).toEqual([75, 75])
    expect(mayHaveOpened(SPEC, { kind: 'live', undone: [], left: [] })).toEqual([0, 0])
    expect(mayHaveOpened(SPEC, { kind: 'refused' })).toEqual([0, 0])
  })
})

const PLACED: Opened = { kind: 'sandbox', states: ['placed', 'placed'] }
const UNKNOWN: Opened = { kind: 'unknown', why: 'x' }

describe('closeBasket', () => {
  test('the close is capped at what this run sent: a larger change in the same contract stays', async () => {
    const s = server({ nets: [[150, 75]], replies: [reply(true, [NEAR, NEXT])] })
    expect(await closeBasket(s.deps, SPEC, PLACED, [0, 0], 15_000)).toEqual({
      live: false,
      undone: [],
      left: [],
    })
    expect(s.legsOf(0)).toEqual([`SELL 75 ${NEAR}`, `SELL 75 ${NEXT}`])
  })

  test('a change the other way (someone sold) is never bought back', async () => {
    const s = server({ nets: [[-75, 75]], replies: [reply(true, [NEXT])] })
    await closeBasket(s.deps, SPEC, PLACED, [0, 0], 3_000)
    expect(s.legsOf(0)).toEqual([`SELL 75 ${NEXT}`])
  })

  test('an owner position held before stays: only the change since is closed', async () => {
    const s = server({ nets: [[225, 75]], replies: [reply(true, [NEAR, NEXT])] })
    await closeBasket(s.deps, SPEC, PLACED, [150, 0], 15_000)
    expect(s.legsOf(0)).toEqual([`SELL 75 ${NEAR}`, `SELL 75 ${NEXT}`])
  })

  test('a lost reply: the book is read until a late fill shows, and that is closed', async () => {
    const s = server({
      nets: [
        [0, 0],
        [0, 0],
        [75, 0],
        [75, 75],
      ],
      replies: [reply(true, [NEAR, NEXT])],
    })
    await closeBasket(s.deps, SPEC, UNKNOWN, [0, 0], 30_000)
    expect(s.log.filter((x) => x === 'positions')).toHaveLength(4)
    expect(s.legsOf(0)).toEqual([`SELL 75 ${NEAR}`, `SELL 75 ${NEXT}`])
  })

  test('a lost reply with nothing in the sandbox: bounded, nothing sent, and the owner told to check the broker', async () => {
    const s = server({ nets: [[0, 0]] })
    const r = await closeBasket(s.deps, SPEC, UNKNOWN, [0, 0], 30_000)
    expect(s.sent).toEqual([])
    expect(s.elapsed()).toBe(30_000)
    expect(r.left).toEqual([
      `the basket's outcome is unknown and the sandbox shows 0 of BUY 75 NFO:${NEAR} NRML: check the broker's orders and positions for it`,
      `the basket's outcome is unknown and the sandbox shows 0 of BUY 75 NFO:${NEXT} NRML: check the broker's orders and positions for it`,
    ])
  })

  test('nothing to close: no read and no send', async () => {
    const s = server({})
    expect(await closeBasket(s.deps, SPEC, { kind: 'refused' }, [0, 0], 15_000)).toEqual({
      live: false,
      undone: [],
      left: [],
    })
    expect(s.log).toEqual([])
  })

  test('in LIVE before the reads, or before the close, nothing is sent', async () => {
    const before = server({ modes: [L] })
    const r1 = await closeBasket(before.deps, SPEC, PLACED, [0, 0], 15_000)
    expect(r1.live).toBe(false)
    expect(r1.left[0]).toMatch(/server is not in the analyzer/)
    expect(before.log).toEqual(['mode'])

    const flipped = server({ modes: [A, L], nets: [[75, 75]] })
    const r2 = await closeBasket(flipped.deps, SPEC, PLACED, [0, 0], 15_000)
    expect(r2.left[0]).toMatch(/left the analyzer before the close/)
    expect(flipped.sent).toEqual([])
    // the mode is read last, just before the send would go
    expect(flipped.log.at(-1)).toBe('mode')
  })

  test('a close without the sandbox tag went to the broker: bought back as far as the books confirm, and the sandbox legs named', async () => {
    const s = server({
      modes: [A, A, L],
      replies: [
        reply(false, [NEAR, NEXT], undefined, ['5', '6']),
        reply(false, [NEAR, NEXT], undefined, ['7', '8']),
      ],
      nets: [
        [75, 75],
        [-75, -75],
      ],
      orders: [[order('5', NEAR, 'complete', 'SELL'), order('6', NEXT, 'complete', 'SELL')]],
      trades: [[trade('5', NEAR, 75, 'SELL'), trade('6', NEXT, 75, 'SELL')]],
    })
    const r = await closeBasket(s.deps, SPEC, PLACED, [0, 0], 15_000)
    expect(s.legsOf(0)).toEqual([`SELL 75 ${NEAR}`, `SELL 75 ${NEXT}`])
    expect(s.legsOf(1)).toEqual([`BUY 75 ${NEAR}`, `BUY 75 ${NEXT}`])
    expect(r.live).toBe(true)
    expect(r.undone).toEqual([
      `bought back at the broker (order 7): BUY 75 NFO:${NEAR} NRML`,
      `bought back at the broker (order 8): BUY 75 NFO:${NEXT} NRML`,
    ])
    expect(r.left).toEqual([
      `the sandbox still holds what the close was for: BUY 75 NFO:${NEAR} NRML`,
      `the sandbox still holds what the close was for: BUY 75 NFO:${NEXT} NRML`,
    ])
  })

  test('a close with no reply is never sent again', async () => {
    const s = server({ nets: [[75, 75]], replies: [new Error('timeout')] })
    const r = await closeBasket(s.deps, SPEC, PLACED, [0, 0], 15_000)
    expect(s.sent).toHaveLength(1)
    expect(r.left[0]).toMatch(/the close got no reply/)
  })
})

describe('undoConfirmed', () => {
  test('nothing placed: no read and no send', async () => {
    const s = server({})
    expect(await undoConfirmed(s.deps, 'x', [], [])).toEqual({ undone: [], left: [] })
    expect(s.log).toEqual([])
  })

  test('undoAtBroker sends nothing when no leg was placed', async () => {
    const s = server({ modes: [L] })
    const r = reply(false, [NEAR, NEXT], ['error', 'error'])
    if (r.kind !== 'basket') throw new Error('not a basket')
    expect(await undoAtBroker(s.deps, SPEC, r)).toEqual({ undone: [], left: [] })
    expect(s.sent).toEqual([])
  })
})

describe('cancelAtBroker and cancelInSandbox', () => {
  const WHAT = 'order 42 BUY 1 NSE:RELIANCE LIMIT CNC'

  test('a cancel the broker took is said as undone', async () => {
    expect(await cancelAtBroker(async () => ({ kind: 'ok', analyze: false }), WHAT)).toEqual({
      undone: [`cancelled at the broker: ${WHAT}`],
      left: [],
    })
  })

  test('a cancel that failed, went to the sandbox or was unclear names what may still be at the broker', async () => {
    const failed = await cancelAtBroker(async () => {
      throw new Error('502')
    }, WHAT)
    expect(failed.left).toEqual([
      `NOT cancelled (the cancel got no reply: 502): ${WHAT} may still be at the broker: cancel it there`,
    ])
    const sandbox = await cancelAtBroker(async () => ({ kind: 'ok', analyze: true }), WHAT)
    expect(sandbox.left[0]).toMatch(/the cancel went to the sandbox/)
    const noId = await cancelAtBroker(async () => ({ kind: 'no_id' }), WHAT)
    expect(noId.left[0]).toMatch(/the cancel answered no_id/)
  })

  test('a sandbox cleanup goes only in the analyzer, and says what it could not do', async () => {
    let sent = 0
    const ok = async () => {
      sent++
      return { kind: 'ok', analyze: true }
    }
    expect(await cancelInSandbox(async () => A, ok, WHAT)).toEqual([])
    expect(sent).toBe(1)
    expect(await cancelInSandbox(async () => L, ok, WHAT)).toEqual([
      `left open in the sandbox (the server is not in the analyzer): ${WHAT}`,
    ])
    expect(sent).toBe(1)
    expect(
      await cancelInSandbox(
        async () => A,
        async () => {
          throw new Error('timeout')
        },
        WHAT,
      ),
    ).toEqual([`left open in the sandbox (the cancel got no reply: timeout): ${WHAT}`])
  })
})

describe('closeExact (the RELIANCE close: one exact order, never a smart close of the whole net)', () => {
  const SELL1: BasketLeg = {
    ...leg('RELIANCE', 'SELL', 1),
    exchange: 'NSE',
    product: 'CNC',
  }
  const placed = (analyze: boolean, orderid = '77') => ({
    kind: 'placed' as const,
    orderid,
    analyze,
  })

  test('in the analyzer: one exact SELL of what the test bought, its tag checked', async () => {
    const s = server({})
    const sent: BasketLeg[] = []
    const r = await closeExact(
      s.deps,
      async (l) => {
        sent.push(l)
        return placed(true)
      },
      SELL1,
      { of: '55' },
    )
    expect(sent).toEqual([SELL1])
    expect(r).toEqual({
      live: false,
      undone: ['closed in the sandbox (order 77, the close of order 55): SELL 1 NSE:RELIANCE CNC'],
      left: [],
    })
    expect(s.log).toEqual(['mode'])
  })

  test('not in the analyzer just before: nothing is placed, and the open position is named', async () => {
    const s = server({ modes: [L] })
    let calls = 0
    const r = await closeExact(
      s.deps,
      async () => {
        calls++
        return placed(true)
      },
      SELL1,
      { of: '55' },
    )
    expect(calls).toBe(0)
    expect(r.left).toEqual([
      'not closed (the server is not in the analyzer): the sandbox still holds BUY 1 NSE:RELIANCE CNC (order 55)',
    ])
  })

  test('a close without the sandbox tag went to the broker: bought back as far as its books confirm', async () => {
    const s = server({
      modes: [A, L],
      replies: [
        BasketReplySchema.parse({
          status: 'success',
          results: [{ symbol: 'RELIANCE', exchange: 'NSE', status: 'success', orderid: '91' }],
        }),
      ],
      orders: [
        [{ ...order('77', 'RELIANCE', 'complete', 'SELL'), exchange: 'NSE', product: 'CNC' }],
      ],
      trades: [[{ ...trade('77', 'RELIANCE', 1, 'SELL'), exchange: 'NSE', product: 'CNC' }]],
    })
    // the broker shows the fresh short of 1
    s.deps.positions = async () =>
      [
        { ...rows([0, 0])[0], symbol: 'RELIANCE', exchange: 'NSE', product: 'CNC', quantity: -1 },
      ] as PositionRow[]
    const r = await closeExact(s.deps, async () => placed(false), SELL1, { of: '55' })
    expect(s.legsOf(0)).toEqual(['BUY 1 RELIANCE'])
    expect(r).toEqual({
      live: true,
      undone: ['bought back at the broker (order 91): BUY 1 NSE:RELIANCE CNC'],
      left: ['the sandbox still holds what the close was for: BUY 1 NSE:RELIANCE CNC (order 55)'],
    })
  })

  test('a close with no reply, no id or queued may have reached the broker: said, and never sent again', async () => {
    for (const [answer, reason] of [
      [new Error('timeout'), 'it got no reply: timeout'],
      [{ kind: 'no_id' }, 'the reply was no_id: no order id and no sandbox tag'],
      [
        { kind: 'queued', pendingId: '4' },
        'it was queued in the web Action Center: reject it there',
      ],
    ] as const) {
      const s = server({})
      let calls = 0
      const r = await closeExact(
        s.deps,
        async () => {
          calls++
          if (answer instanceof Error) throw answer
          return answer
        },
        SELL1,
        { of: '55' },
      )
      expect(calls).toBe(1)
      expect(r).toEqual({
        live: false,
        undone: [],
        left: [
          `The outcome of SELL 1 NSE:RELIANCE CNC (the close of order 55) is unknown (${reason}). No sandbox tag came with it, so it may have reached the broker: check your broker, and the sandbox, for SELL 1 NSE:RELIANCE CNC.`,
        ],
      })
    }
  })
})

describe('ownerMessage', () => {
  test('says what was undone and what is left, after the reason', () => {
    expect(ownerMessage('It went to the broker.', { undone: ['a'], left: ['b', 'c'] })).toBe(
      'It went to the broker.\nUndone:\n  - a\nStill to check:\n  - b\n  - c',
    )
    expect(ownerMessage('It went to the broker.', { undone: [], left: [] })).toBe(
      'It went to the broker.\nUndone: nothing\nStill to check: nothing',
    )
  })
})

describe('mayBeAtBroker (a write whose reply says nothing of where it went)', () => {
  const WHAT = 'BUY 1 NSE:RELIANCE LIMIT 1200 CNC'
  test('no reply, no id and queued each say it may have reached the broker and what to look for', () => {
    expect(mayBeAtBroker(WHAT, new Error('socket hang up'))).toBe(
      `The outcome of ${WHAT} is unknown (it got no reply: socket hang up). No sandbox tag came with it, so it may have reached the broker: check your broker, and the sandbox, for ${WHAT}.`,
    )
    expect(mayBeAtBroker(WHAT, { kind: 'no_id' })).toMatch(
      /\(the reply was no_id: no order id and no sandbox tag\)\. .* may have reached the broker: check your broker, and the sandbox, for BUY 1 NSE:RELIANCE LIMIT 1200 CNC\.$/,
    )
    expect(mayBeAtBroker(WHAT, { kind: 'queued', pendingId: '9' })).toMatch(
      /queued in the web Action Center: reject it there\)\. .* may have reached the broker/,
    )
  })
})
