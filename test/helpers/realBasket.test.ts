// The real-server check's basket steps (realBasket.ts) against a fake server: what goes, how often,
// and what is left for the owner, when the mode flips to LIVE around a send.
import {
  type BasketLeg,
  type BasketReply,
  BasketReplySchema,
  type BasketSpec,
} from '~/market/orders/basket'
import {
  closeBasket,
  mayHaveOpened,
  openBasket,
  type RealBasketDeps,
  undoAtBroker,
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
/** The server's per-leg reply: `analyze` adds the sandbox tag. */
function reply(analyze: boolean, symbols: string[], results: Result[] = symbols.map(() => 'ok')) {
  return BasketReplySchema.parse({
    status: 'success',
    ...(analyze ? { mode: 'analyze' } : {}),
    results: symbols.map((symbol, i) =>
      results[i] === 'error'
        ? { symbol, status: 'error', message: 'rejected' }
        : results[i] === 'noid'
          ? { symbol, exchange: 'NFO', status: 'success' }
          : { symbol, exchange: 'NFO', status: 'success', orderid: `${i + 1}` },
    ),
  })
}

/**
 * A fake server: `replies` answer the sends in turn (an Error rejects), `modes` the mode reads in
 * turn (the last one repeats), `nets` the positionbook reads in turn (the last one repeats). The
 * clock moves 1 s per sleep.
 */
function server(o: { replies?: Array<BasketReply | Error>; modes?: boolean[]; nets?: number[][] }) {
  const sent: BasketSpec[] = []
  const log: string[] = []
  let clock = 0
  const replies = [...(o.replies ?? [])]
  const modes = [...(o.modes ?? [true])]
  const nets = [...(o.nets ?? [[0, 0]])]
  const deps: RealBasketDeps = {
    async send(spec) {
      sent.push(spec)
      log.push('send')
      const r = replies.shift()
      if (r === undefined) throw new Error('no reply scripted')
      if (r instanceof Error) throw r
      return r
    },
    async isAnalyzer() {
      log.push('mode')
      return (modes.length > 1 ? modes.shift() : modes[0]) ?? false
    },
    async net() {
      log.push('net')
      return (nets.length > 1 ? nets.shift() : nets[0]) ?? [0, 0]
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

describe('openBasket', () => {
  test('in LIVE before the send, nothing goes', async () => {
    const s = server({ modes: [false] })
    expect(await openBasket(s.deps, SPEC)).toEqual({ kind: 'refused' })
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

  test('a reply without the sandbox tag: both legs sold back at once, in one send, the mode not read again', async () => {
    const s = server({ replies: [reply(false, [NEAR, NEXT]), reply(false, [NEAR, NEXT])] })
    expect(await openBasket(s.deps, SPEC)).toEqual({ kind: 'live', left: [] })
    expect(s.log).toEqual(['mode', 'send', 'send'])
    expect(s.legsOf(1)).toEqual([`SELL 75 ${NEAR}`, `SELL 75 ${NEXT}`])
  })

  test('LIVE with one leg placed and one unclear: only the placed one is sold back, the other is named', async () => {
    const s = server({
      replies: [reply(false, [NEAR, NEXT], ['ok', 'noid']), reply(false, [NEAR])],
    })
    const opened = await openBasket(s.deps, SPEC)
    expect(s.legsOf(1)).toEqual([`SELL 75 ${NEAR}`])
    expect(opened).toEqual({
      kind: 'live',
      left: [`may be at the broker (unclear): BUY 75 NFO:${NEXT} NRML`],
    })
  })

  test('LIVE with a failed leg: nothing is sent for it', async () => {
    const s = server({
      replies: [reply(false, [NEAR, NEXT], ['ok', 'error']), reply(false, [NEAR])],
    })
    expect(await openBasket(s.deps, SPEC)).toEqual({ kind: 'live', left: [] })
    expect(s.legsOf(1)).toEqual([`SELL 75 ${NEAR}`])
  })

  test('an undo with no reply is never sent again, and says what is left at the broker', async () => {
    const s = server({ replies: [reply(false, [NEAR, NEXT]), new Error('timeout')] })
    const opened = await openBasket(s.deps, SPEC)
    expect(s.sent).toHaveLength(2)
    expect(opened.kind).toBe('live')
    expect(opened.kind === 'live' && opened.left).toEqual([
      `at the broker, not undone (the undo got no reply: timeout): BUY 75 NFO:${NEAR} NRML`,
      `at the broker, not undone (the undo got no reply: timeout): BUY 75 NFO:${NEXT} NRML`,
    ])
  })

  test('an undo the sandbox took (the mode flipped back) says the broker still holds the legs', async () => {
    const s = server({ replies: [reply(false, [NEAR, NEXT]), reply(true, [NEAR, NEXT])] })
    const opened = await openBasket(s.deps, SPEC)
    expect(opened.kind === 'live' && opened.left.length).toBe(2)
    expect(opened.kind === 'live' && opened.left[0]).toMatch(/went to the sandbox/)
    expect(s.sent).toHaveLength(2)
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
    expect(mayHaveOpened(SPEC, { kind: 'live', left: [] })).toEqual([0, 0])
    expect(mayHaveOpened(SPEC, { kind: 'refused' })).toEqual([0, 0])
  })
})

describe('closeBasket', () => {
  test('the close is capped at what this run sent: a larger change in the same contract stays', async () => {
    const s = server({ nets: [[150, 75]], replies: [reply(true, [NEAR, NEXT])] })
    expect(await closeBasket(s.deps, SPEC, [75, 75], [0, 0], 15_000)).toEqual({
      live: false,
      left: [],
    })
    expect(s.legsOf(0)).toEqual([`SELL 75 ${NEAR}`, `SELL 75 ${NEXT}`])
  })

  test('a change the other way (someone sold) is never bought back', async () => {
    const s = server({ nets: [[-75, 75]], replies: [reply(true, [NEXT])] })
    await closeBasket(s.deps, SPEC, [75, 75], [0, 0], 3_000)
    expect(s.legsOf(0)).toEqual([`SELL 75 ${NEXT}`])
  })

  test('an owner position held before stays: only the change since is closed', async () => {
    const s = server({ nets: [[225, 75]], replies: [reply(true, [NEAR, NEXT])] })
    await closeBasket(s.deps, SPEC, [75, 75], [150, 0], 15_000)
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
    await closeBasket(
      s.deps,
      SPEC,
      mayHaveOpened(SPEC, { kind: 'unknown', why: 'x' }),
      [0, 0],
      30_000,
    )
    expect(s.log.filter((x) => x === 'net')).toHaveLength(4)
    expect(s.legsOf(0)).toEqual([`SELL 75 ${NEAR}`, `SELL 75 ${NEXT}`])
  })

  test('the wait is bounded: nothing shows, nothing is sent', async () => {
    const s = server({ nets: [[0, 0]] })
    expect(await closeBasket(s.deps, SPEC, [75, 75], [0, 0], 30_000)).toEqual({
      live: false,
      left: [],
    })
    expect(s.sent).toEqual([])
    expect(s.elapsed()).toBe(30_000)
  })

  test('nothing to close: no read and no send', async () => {
    const s = server({})
    expect(await closeBasket(s.deps, SPEC, [0, 0], [0, 0], 15_000)).toEqual({
      live: false,
      left: [],
    })
    expect(s.log).toEqual([])
  })

  test('in LIVE before the reads, or before the close, nothing is sent', async () => {
    const before = server({ modes: [false] })
    const r1 = await closeBasket(before.deps, SPEC, [75, 75], [0, 0], 15_000)
    expect(r1.live).toBe(false)
    expect(r1.left[0]).toMatch(/server is in LIVE/)
    expect(before.log).toEqual(['mode'])

    const flipped = server({ modes: [true, false], nets: [[75, 75]] })
    const r2 = await closeBasket(flipped.deps, SPEC, [75, 75], [0, 0], 15_000)
    expect(r2.left[0]).toMatch(/went LIVE before the close/)
    expect(flipped.sent).toEqual([])
    // the mode is read last, just before the send would go
    expect(flipped.log.at(-1)).toBe('mode')
  })

  test('a close without the sandbox tag went to the broker: bought back at once, and it says LIVE', async () => {
    const s = server({
      nets: [[75, 75]],
      replies: [reply(false, [NEAR, NEXT]), reply(false, [NEAR, NEXT])],
    })
    expect(await closeBasket(s.deps, SPEC, [75, 75], [0, 0], 15_000)).toEqual({
      live: true,
      left: [],
    })
    expect(s.legsOf(0)).toEqual([`SELL 75 ${NEAR}`, `SELL 75 ${NEXT}`])
    expect(s.legsOf(1)).toEqual([`BUY 75 ${NEAR}`, `BUY 75 ${NEXT}`])
    expect(s.log).toEqual(['mode', 'net', 'mode', 'send', 'send'])
  })

  test('a close with no reply is never sent again', async () => {
    const s = server({ nets: [[75, 75]], replies: [new Error('timeout')] })
    const r = await closeBasket(s.deps, SPEC, [75, 75], [0, 0], 15_000)
    expect(s.sent).toHaveLength(1)
    expect(r.left[0]).toMatch(/the close got no reply/)
  })

  test('undoAtBroker sends nothing when no leg was placed', async () => {
    const s = server({})
    const r = reply(false, [NEAR, NEXT], ['error', 'error'])
    if (r.kind !== 'basket') throw new Error('not a basket')
    expect(await undoAtBroker(s.deps, SPEC, r)).toEqual([])
    expect(s.sent).toEqual([])
  })
})
