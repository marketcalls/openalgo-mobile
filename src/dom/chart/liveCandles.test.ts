// The chart's live candles (liveCandles.ts): ticks built into candles and the candles repaired,
// as OpenAlgo web's /trading does (frontend/src/lib/trading/terminal.ts at 8ea3b6256, openalgo-
// charts 2.7.5). The data owner is the real DataLoadingController with the page's LOADING; the
// socket is a fake that the test speaks for, and the clock is jest's.
import {
  type Bar,
  type BarsRequest,
  type DataFeed,
  DataLoadingController,
  type LtpEvent,
  type MarketDepth,
} from 'openalgo-charts'
import type { CalendarSpecJson } from '~/dom/bridge/protocol'
import { sessionCalendarOf } from './calendars'
import {
  attachLiveCandles,
  type CandleSocket,
  intervalSeconds,
  QUOTE_ONLY,
  sessionBucket,
} from './liveCandles'
import { LOADING } from './widgetOptions'

const NSE: CalendarSpecJson = {
  timezone: 'Asia/Kolkata',
  sessions: ['0915-1530:23456'],
  exceptions: {},
  preMarketMinutes: 15,
}
const MCX: CalendarSpecJson = {
  timezone: 'Asia/Kolkata',
  sessions: ['0900-2355:23456'],
  exceptions: {},
}
const CRYPTO: CalendarSpecJson = { timezone: 'UTC', sessions: ['0000-0000'], exceptions: {} }
const calendars = sessionCalendarOf({ NSE, MCX, CRYPTO })

/** UTC seconds of an IST wall-clock time on Thursday 3 December 2026. */
const at = (hhmmss: string) => Date.parse(`2026-12-03T${hhmmss}+05:30`) / 1000

function bar(time: string, o: number, h: number, l: number, c: number, volume?: number): Bar {
  return {
    time: at(time),
    open: o,
    high: h,
    low: l,
    close: c,
    ...(volume === undefined ? {} : { volume }),
  }
}

/** Socket events as the library hands them over, and what was subscribed. */
function fakeSocket() {
  const ltps = new Set<(e: LtpEvent) => void>()
  const depths = new Set<(s: string, x: string, d: MarketDepth) => void>()
  const opens = new Set<() => void>()
  const held = new Map<string, number>()
  const socket: CandleSocket = {
    acquire: jest.fn((mode: string, symbol: string, exchange: string, depth?: number) => {
      const key = `${mode}:${symbol}:${exchange}${depth === undefined ? '' : `:${depth}`}`
      held.set(key, (held.get(key) ?? 0) + 1)
      let live = true
      return () => {
        if (!live) return
        live = false
        const n = (held.get(key) ?? 1) - 1
        if (n > 0) held.set(key, n)
        else held.delete(key)
      }
    }),
    onLtp: (cb) => {
      ltps.add(cb)
      return () => void ltps.delete(cb)
    },
    onDepth: (cb) => {
      depths.add(cb)
      return () => void depths.delete(cb)
    },
    onOpen: (cb) => {
      opens.add(cb)
      return () => void opens.delete(cb)
    },
  }
  return {
    socket,
    held: () => [...held.keys()],
    /** A Depth frame: its LTP, stamped at `time` (IST) or carrying no time. */
    depth(ltp: number, time?: string, symbol = 'INFY', exchange = 'NSE') {
      const d: MarketDepth = { bids: [], asks: [], ltp, ...(time ? { timeSec: at(time) } : {}) }
      for (const cb of [...depths]) cb(symbol, exchange, d)
    },
    /** An LTP frame: a quote-only symbol's. */
    ltp(ltp: number, time: string, ltq?: number, symbol = 'NIFTY', exchange = 'NSE_INDEX') {
      const e: LtpEvent = { symbol, exchange, ltp, timeSec: at(time), ...(ltq ? { ltq } : {}) }
      for (const cb of [...ltps]) cb(e)
    },
    /** The socket authenticated again, or native's feed is live again (FEED_OPEN). */
    open() {
      for (const cb of [...opens]) cb()
    },
  }
}

/** Lets the promises and the timers due by now run. */
async function settle(ms = 0) {
  await jest.advanceTimersByTimeAsync(ms)
  for (let i = 0; i < 5; i++) await jest.advanceTimersByTimeAsync(0)
}

type Server = {
  /** What history holds; each answer is the bars in the window asked. */
  bars: Bar[]
  /** How long an answer takes, in ms. */
  delayMs: number
  /** An answer held until the test lets it go, when set. */
  hold: boolean
}

async function start(o: {
  interval: string
  now: string
  history: Bar[]
  symbol?: string
  exchange?: string
  /** The load's `to`, IST; now by default. */
  to?: string
}) {
  jest.useFakeTimers({ now: at(o.now) * 1000 })
  const server: Server = { bars: o.history, delayMs: 0, hold: false }
  const asked: BarsRequest[] = []
  const held: Array<(bars?: Bar[]) => void> = []
  const feed: DataFeed = {
    getBars: (r) => {
      asked.push(r)
      const answer = () =>
        server.bars.filter(
          (b) => (r.from === undefined || b.time >= r.from) && b.time <= (r.to ?? Infinity),
        )
      if (server.hold)
        return new Promise((resolve) => held.push((bars) => resolve(bars ?? answer())))
      if (server.delayMs > 0) {
        return new Promise((resolve) => setTimeout(() => resolve(answer()), server.delayMs))
      }
      return Promise.resolve(answer())
    },
  }
  const c = new DataLoadingController(feed, {
    ...LOADING,
    now: () => Math.floor(Date.now() / 1000),
  })
  const pushed = jest.spyOn(c, 'pushBar')
  const s = fakeSocket()
  const candles = attachLiveCandles(c, { socket: s.socket, calendar: calendars.calendarOf })
  const symbol = o.symbol ?? 'INFY'
  const exchange = o.exchange ?? 'NSE'
  const load = (interval: string, to = at(o.now)) =>
    void c.load({ symbol, exchange, interval, from: to - 30 * 86_400, to })
  load(o.interval, o.to ? at(o.to) : at(o.now))
  await settle()
  return {
    c,
    s,
    candles,
    server,
    asked,
    pushed,
    load,
    /** Lets the oldest held answer go: with `bars`, or what history holds then. */
    release: (bars?: Bar[]) => held.shift()?.(bars),
    tail: () => c.bars().at(-1),
    barAt: (time: string) => c.bars().find((b) => b.time === at(time)),
    /** The meta each pushBar carried, in order. */
    metas: () => pushed.mock.calls.map((call) => call[1]),
  }
}

afterEach(() => {
  jest.useRealTimers()
})

describe('pure parts', () => {
  test("intervalSeconds is the web's: seconds, minutes and hours only", () => {
    expect(intervalSeconds('1s')).toBe(1)
    expect(intervalSeconds('5m')).toBe(300)
    expect(intervalSeconds('75m')).toBe(4500)
    expect(intervalSeconds('1h')).toBe(3600)
    for (const code of ['D', '1d', 'W', 'M', 'Q', 'Y']) expect(intervalSeconds(code)).toBeNull()
  })

  test('the quote-only exchanges subscribe LTP, every other one Depth', () => {
    expect([...QUOTE_ONLY].sort()).toEqual(['BSE_INDEX', 'GLOBAL_INDEX', 'MCX_INDEX', 'NSE_INDEX'])
  })

  test('sessionBucket opens at the session and throws outside it', () => {
    const nse = calendars.calendarOf({ symbol: 'INFY', exchange: 'NSE' })
    if (!nse) throw new Error('no NSE calendar')
    expect(sessionBucket(nse, '75m', at('11:44:59'))).toBe(at('10:30:00'))
    expect(sessionBucket(nse, '75m', at('15:29:59'))).toBe(at('14:15:00'))
    expect(() => sessionBucket(nse, '5m', at('09:14:59'))).toThrow()
    expect(() => sessionBucket(nse, '5m', at('15:30:00'))).toThrow()
    // an index follows its exchange's hours
    expect(calendars.calendarOf({ symbol: 'NIFTY', exchange: 'NSE_INDEX' })).toBe(nse)
  })
})

describe('aggregation', () => {
  test('NSE 5m: a frame goes to the bucket of its own time, across the boundary; one with none, to the clock', async () => {
    const t = await start({
      interval: '5m',
      now: '09:20:03',
      history: [
        bar('09:10:00', 99, 100, 98, 99.5, 900),
        bar('09:15:00', 99.5, 101, 99, 100.5, 400),
      ],
    })
    expect(t.s.held()).toEqual(['Depth:INFY:NSE:5'])
    // stamped 09:19:59, arriving at 09:20:03 on the clock
    t.s.depth(101.5, '09:19:59')
    expect(t.tail()).toMatchObject({ time: at('09:15:00'), open: 99.5, high: 101.5, close: 101.5 })
    t.s.depth(102, '09:20:00')
    expect(t.tail()).toMatchObject({ time: at('09:20:00'), open: 102, close: 102 })
    // the builder streamed the bar before: the new one is not provisional
    expect(t.metas().at(-1)).toBeUndefined()
    // no time in the frame: the clock's, 09:20:03
    t.s.depth(102.5)
    expect(t.tail()).toMatchObject({ time: at('09:20:00'), high: 102.5, close: 102.5 })
    expect(t.c.bars().map((b) => b.time)).toEqual([at('09:10:00'), at('09:15:00'), at('09:20:00')])
  })

  test('NSE 15m buckets at 09:15', async () => {
    const t = await start({
      interval: '15m',
      now: '09:29:00',
      history: [bar('09:15:00', 100, 101, 99, 100, 10)],
    })
    t.s.depth(101, '09:29:59')
    expect(t.tail()).toMatchObject({ time: at('09:15:00'), close: 101 })
    t.s.depth(102, '09:30:00')
    expect(t.tail()).toMatchObject({ time: at('09:30:00'), open: 102 })
  })

  test('NSE 1h buckets at 09:15, the last one at 15:15, and drops a tick at 15:30', async () => {
    const t = await start({
      interval: '1h',
      now: '10:14:00',
      history: [bar('09:15:00', 100, 101, 99, 100, 10)],
    })
    t.s.depth(101, '10:14:59')
    expect(t.tail()).toMatchObject({ time: at('09:15:00'), close: 101 })
    t.s.depth(102, '10:15:00')
    expect(t.tail()).toMatchObject({ time: at('10:15:00'), open: 102 })
    t.s.depth(103, '15:29:59')
    expect(t.tail()).toMatchObject({ time: at('15:15:00'), open: 103, close: 103 })
    const pushes = t.pushed.mock.calls.length
    t.s.depth(104, '15:30:00')
    expect(t.pushed.mock.calls).toHaveLength(pushes)
    expect(t.tail()).toMatchObject({ time: at('15:15:00'), close: 103 })
  })

  // The web connects no live candles to an empty load (terminal.ts:7277-7285). Here the first
  // refresh that brings bars connects, and nothing on the way reads as a failed refresh.
  test('an empty history connects nothing; the first refresh with bars connects on the 09:15 grid, and nothing goes stale', async () => {
    const t = await start({ interval: '1h', now: '09:47:00', history: [] })
    expect(t.c.getState().status).toBe('empty')
    expect(t.s.held()).toEqual([])
    t.s.depth(100, '09:47:00')
    expect(t.pushed).not.toHaveBeenCalled()
    // the poll: history still has nothing, and neither has the chart
    await settle(30_000)
    expect(t.asked).toHaveLength(2)
    expect(t.c.getState()).toMatchObject({ status: 'empty', error: undefined })
    // history has the first hour by the next poll
    t.server.bars = [bar('09:15:00', 99, 101, 98, 100, 500)]
    await settle(30_000)
    expect(t.asked).toHaveLength(3)
    expect(t.c.getState()).toMatchObject({ status: 'ready', error: undefined })
    expect(t.s.held()).toEqual(['Depth:INFY:NSE:5'])
    t.s.depth(101.5, '09:48:05')
    expect(t.tail()).toMatchObject({ time: at('09:15:00'), open: 99, high: 101.5, close: 101.5 })
    jest.setSystemTime(at('10:15:00') * 1000)
    t.s.depth(102, '10:15:00')
    expect(t.tail()).toMatchObject({ time: at('10:15:00'), open: 102 })
    // the bar-close repair and the poll after it
    await settle(2_500 + 30_000)
    expect(t.asked.length).toBeGreaterThan(3)
    expect(t.c.getState()).toMatchObject({ status: 'ready', error: undefined })
  })

  test('NSE 75m after a day: the first tick lands on 09:15, not on the last bar’s grid', async () => {
    // yesterday's last bar at 14:15; 75-minute steps from it would open today's first at 09:00
    const t = await start({
      interval: '75m',
      now: '09:20:00',
      history: [{ ...bar('14:15:00', 100, 101, 99, 100, 10), time: at('14:15:00') - 86_400 }],
    })
    t.s.depth(101, '09:20:00')
    expect(t.tail()).toMatchObject({ time: at('09:15:00'), open: 101 })
  })

  test('MCX 1h buckets at 23:00 and drops a tick at 23:55; CRYPTO buckets on the UTC hour', async () => {
    const mcx = await start({
      interval: '1h',
      now: '23:30:00',
      symbol: 'CRUDEOIL26DECFUT',
      exchange: 'MCX',
      history: [bar('23:00:00', 100, 101, 99, 100, 10)],
    })
    mcx.s.depth(101, '23:54:59', 'CRUDEOIL26DECFUT', 'MCX')
    expect(mcx.tail()).toMatchObject({ time: at('23:00:00'), close: 101 })
    const pushes = mcx.pushed.mock.calls.length
    mcx.s.depth(102, '23:55:00', 'CRUDEOIL26DECFUT', 'MCX')
    expect(mcx.pushed.mock.calls).toHaveLength(pushes)
    mcx.candles.dispose()
    jest.useRealTimers()

    const crypto = await start({
      interval: '1h',
      now: '10:47:00',
      symbol: 'BTCUSD',
      exchange: 'CRYPTO',
      history: [bar('10:30:00', 100, 101, 99, 100, 10)],
    })
    crypto.s.depth(101, '11:29:59', 'BTCUSD', 'CRYPTO')
    expect(crypto.tail()).toMatchObject({ time: at('10:30:00'), close: 101 })
    crypto.s.depth(102, '11:30:00', 'BTCUSD', 'CRYPTO')
    expect(crypto.tail()).toMatchObject({ time: at('11:30:00'), open: 102 })
  })

  test('a late tick widens the bar forming and sets its close; the closed bar stays as it was', async () => {
    const t = await start({
      interval: '5m',
      now: '09:20:30',
      history: [bar('09:15:00', 100, 101, 99, 100, 10)],
    })
    t.s.depth(100.5, '09:20:00')
    t.s.depth(100.8, '09:20:20')
    const closed = { ...t.barAt('09:15:00') }
    t.s.depth(98, '09:17:00')
    expect(t.tail()).toMatchObject({
      time: at('09:20:00'),
      open: 100.5,
      high: 100.8,
      low: 98,
      close: 98,
    })
    expect(t.barAt('09:15:00')).toEqual(closed)
  })

  test('volume: a last-traded quantity counts; a Depth frame without one adds nothing', async () => {
    const idx = await start({
      interval: '5m',
      now: '09:16:00',
      symbol: 'NIFTY',
      exchange: 'NSE_INDEX',
      history: [bar('09:15:00', 100, 101, 99, 100, 50)],
    })
    expect(idx.s.held()).toEqual(['LTP:NIFTY:NSE_INDEX'])
    idx.s.ltp(100.5, '09:16:01', 5)
    expect(idx.tail()?.volume).toBe(55)
    idx.s.ltp(101, '09:20:00', 7)
    expect(idx.tail()).toMatchObject({ time: at('09:20:00'), volume: 7 })
    idx.s.ltp(101.5, '09:20:01', 3)
    expect(idx.tail()?.volume).toBe(10)
    idx.candles.dispose()
    jest.useRealTimers()

    const eq = await start({
      interval: '5m',
      now: '09:16:00',
      history: [bar('09:15:00', 100, 101, 99, 100, 1000)],
    })
    eq.s.depth(100.5, '09:16:01')
    expect(eq.tail()?.volume).toBe(1000)
    eq.s.depth(101, '09:20:00')
    expect(eq.tail()).toMatchObject({ time: at('09:20:00'), volume: 0 })
    eq.s.depth(101.5, '09:20:01')
    expect(eq.tail()?.volume).toBe(0)
  })

  test('a provisional bar takes history’s open from the repair after it closes', async () => {
    // the broker's history holds closed candles only: it stops one bucket short
    const t = await start({
      interval: '5m',
      now: '09:16:00',
      history: [bar('09:05:00', 98, 99, 97, 98, 10), bar('09:10:00', 98, 100, 98, 99, 10)],
    })
    t.s.depth(105, '09:16:00')
    expect(t.metas().at(-1)).toEqual({ provisional: true })
    expect(t.tail()).toMatchObject({ time: at('09:15:00'), open: 105 })
    // the repair of 09:10 a moment later: history still has no 09:15
    await settle(2_500)
    expect(t.asked).toHaveLength(2)
    expect(t.barAt('09:15:00')?.open).toBe(105)

    t.server.bars = [...t.server.bars, bar('09:15:00', 100, 106, 99, 104, 900)]
    jest.setSystemTime(at('09:20:00') * 1000)
    t.s.depth(104.5, '09:20:00')
    await settle(2_500)
    expect(t.asked).toHaveLength(3)
    expect(t.barAt('09:15:00')).toEqual(bar('09:15:00', 100, 106, 99, 104, 900))
  })

  test('a daily chart builds nothing live: no subscription and no bar from a tick', async () => {
    const t = await start({
      interval: 'D',
      now: '11:00:00',
      history: [{ ...bar('00:00:00', 100, 101, 99, 100, 10) }],
    })
    expect(t.s.socket.acquire).not.toHaveBeenCalled()
    t.s.depth(101, '11:00:01')
    t.s.ltp(101, '11:00:01', 5, 'INFY', 'NSE')
    expect(t.pushed).not.toHaveBeenCalled()
  })
})

describe('re-backfill', () => {
  test('a whole bucket missed: one request at once, from 25 minutes before the new bar, and the missing bar inserted', async () => {
    const t = await start({
      interval: '5m',
      now: '09:16:00',
      history: [bar('09:10:00', 98, 100, 98, 99, 10), bar('09:15:00', 99, 101, 99, 100, 10)],
    })
    t.s.depth(100.5, '09:16:30')
    const asked = t.asked.length
    t.server.bars = [
      ...t.server.bars.slice(0, 1),
      bar('09:15:00', 99, 101.5, 98.5, 100.8, 300),
      bar('09:20:00', 100.8, 103, 100.2, 102.4, 250),
    ]
    jest.setSystemTime(at('09:25:10') * 1000)
    t.s.depth(102.6, '09:25:10')
    await settle()
    expect(t.asked).toHaveLength(asked + 1)
    expect(t.asked.at(-1)).toMatchObject({ from: at('09:00:00'), to: at('09:25:10') })
    expect(t.c.bars().map((b) => b.time)).toEqual([
      at('09:10:00'),
      at('09:15:00'),
      at('09:20:00'),
      at('09:25:00'),
    ])
    expect(t.barAt('09:20:00')).toEqual(bar('09:20:00', 100.8, 103, 100.2, 102.4, 250))
    // nothing more: a gap's repair has nothing to wait for
    await settle(10_000)
    expect(t.asked).toHaveLength(asked + 1)
  })

  test('the bar that closed is snapped to history 2.5 s later, asked again twice 5 s apart while history lags', async () => {
    const t = await start({
      interval: '5m',
      now: '09:19:58',
      history: [bar('09:10:00', 98, 100, 98, 99, 10), bar('09:15:00', 100, 101, 99, 100, 10)],
    })
    t.s.depth(102, '09:19:59')
    // history lags: it has not published 09:15 yet
    t.server.bars = t.server.bars.slice(0, 1)
    await settle(2_000)
    t.s.depth(103, '09:20:00')
    const asked = t.asked.length
    await settle(2_499)
    expect(t.asked).toHaveLength(asked)
    await settle(1)
    expect(t.asked).toHaveLength(asked + 1)
    await settle(5_000)
    expect(t.asked).toHaveLength(asked + 2)
    expect(t.barAt('09:15:00')).toMatchObject({ high: 102, close: 102 })
    t.server.bars = [...t.server.bars, bar('09:15:00', 100, 102.5, 98.5, 101.5, 1200)]
    await settle(5_000)
    expect(t.asked).toHaveLength(asked + 3)
    expect(t.barAt('09:15:00')).toEqual(bar('09:15:00', 100, 102.5, 98.5, 101.5, 1200))
    await settle(10_000)
    expect(t.asked).toHaveLength(asked + 3)
  })

  test("the forming bar after a poll: the builder's open, both sides' extremes, the ticks' close, the larger volume", async () => {
    const t = await start({
      interval: '5m',
      now: '09:16:00',
      history: [bar('09:10:00', 98, 100, 98, 99, 10), bar('09:15:00', 100, 102, 99, 101, 1000)],
    })
    t.s.depth(103, '09:16:10')
    t.s.depth(102.5, '09:16:20')
    t.server.bars = [t.server.bars[0] as Bar, bar('09:15:00', 100.4, 104, 98, 102, 1500)]
    const asked = t.asked.length
    await settle(30_000)
    expect(t.asked).toHaveLength(asked + 1)
    expect(t.tail()).toEqual(bar('09:15:00', 100, 104, 98, 102.5, 1500))
    // and the builder kept it: the next tick folds into the repaired bar
    t.s.depth(102.7, '09:16:40')
    expect(t.tail()).toEqual(bar('09:15:00', 100, 104, 98, 102.7, 1500))
  })

  // End to end: the data owner's generation and refresh-id guards (data-controller.ts:316, 332)
  // drop the answer; the next test holds this module's own (terminal.ts:6881-6888).
  test('a refresh answer for an older load never reaches the new load’s bars', async () => {
    const t = await start({
      interval: '5m',
      now: '09:16:00',
      history: [bar('09:10:00', 98, 100, 98, 99, 10), bar('09:15:00', 100, 102, 99, 101, 1000)],
    })
    t.s.depth(101.5, '09:16:10')
    t.server.hold = true
    // the socket is back: a refresh goes out and waits
    t.s.open()
    await settle()
    const pushes = t.pushed.mock.calls.length
    // another interval before it answers
    t.load('15m', at('09:15:00'))
    await settle()
    // the 5m refresh answers after all, with a bar no 15m chart has
    t.release([bar('09:10:00', 98, 100, 98, 99, 10), bar('09:15:00', 100, 109, 90, 108, 5000)])
    await settle()
    const fifteen = [
      bar('09:00:00', 97, 100, 96, 99, 30),
      bar('09:15:00', 100, 102, 99, 101.5, 1000),
    ]
    t.release(fifteen)
    await settle()
    expect(t.c.getState().request?.interval).toBe('15m')
    expect(t.c.bars()).toEqual(fifteen)
    expect(t.pushed.mock.calls).toHaveLength(pushes)
  })

  test('a refresh for an older load that settles after the new load refreshed is not applied', async () => {
    const t = await start({
      interval: '5m',
      now: '09:16:00',
      history: [bar('09:10:00', 98, 100, 98, 99, 10), bar('09:15:00', 100, 102, 99, 101, 1000)],
    })
    t.s.depth(101.5, '09:16:10')
    // the socket is back: the refresh for 5m goes out and is answered only later
    let answer = () => {}
    jest.spyOn(t.c, 'refresh').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = () => resolve(t.c.bars())
        }),
    )
    t.s.open()
    await settle()
    // another interval, live, its last word a refresh with the bar it is building
    t.server.bars = [
      bar('09:00:00', 97, 100, 96, 99, 30),
      bar('09:15:00', 100, 102, 99, 101.5, 1000),
    ]
    t.load('15m')
    await settle()
    t.s.depth(101.8, '09:16:20')
    const real = t.c.getState.bind(t.c)
    jest.spyOn(t.c, 'getState').mockImplementation(() => ({ ...real(), reason: 'refresh' }))
    const pushes = t.pushed.mock.calls.length
    answer()
    await settle()
    expect(t.pushed.mock.calls).toHaveLength(pushes)
  })

  test('the socket back: the builder is seeded and one request goes at once; while hidden, only the seed', async () => {
    const t = await start({
      interval: '5m',
      now: '09:16:00',
      history: [bar('09:10:00', 98, 100, 98, 99, 10), bar('09:15:00', 100, 102, 99, 101, 1000)],
    })
    t.s.depth(101.5, '09:16:10')
    let asked = t.asked.length
    t.s.open()
    await settle()
    expect(t.asked).toHaveLength(asked + 1)
    // seeded: the first tick after the gap is not the next bucket's open
    jest.setSystemTime(at('09:20:01') * 1000)
    t.s.depth(102, '09:20:01')
    expect(t.metas().at(-1)).toEqual({ provisional: true })

    t.candles.setVisible(false)
    asked = t.asked.length
    t.s.depth(102.2, '09:20:05')
    t.s.open()
    await settle()
    expect(t.asked).toHaveLength(asked)
    jest.setSystemTime(at('09:25:00') * 1000)
    t.s.depth(102.4, '09:25:00')
    expect(t.metas().at(-1)).toEqual({ provisional: true })
    await settle(10_000)
    expect(t.asked).toHaveLength(asked)
  })

  test('hidden: no poll and no repair; shown again: one request at once', async () => {
    const t = await start({
      interval: '5m',
      now: '09:16:00',
      history: [bar('09:10:00', 98, 100, 98, 99, 10), bar('09:15:00', 100, 102, 99, 101, 1000)],
    })
    const asked = t.asked.length
    t.candles.setVisible(false)
    await settle(60_000)
    jest.setSystemTime(at('09:20:01') * 1000)
    t.s.depth(102, '09:20:01')
    await settle(5_000)
    expect(t.asked).toHaveLength(asked)
    t.candles.setVisible(true)
    await settle()
    expect(t.asked).toHaveLength(asked + 1)
  })

  test('native hidden: the widget showing the data owner on its document event shows nothing', async () => {
    const t = await start({
      interval: '5m',
      now: '09:16:00',
      history: [bar('09:10:00', 98, 100, 98, 99, 10), bar('09:15:00', 100, 102, 99, 101, 1000)],
    })
    const asked = t.asked.length
    t.candles.setVisible(false)
    // the widget's own listener on the document showing (widget.ts:984)
    t.c.setVisible(true)
    await settle(60_000)
    expect(t.asked).toHaveLength(asked)
    t.candles.setVisible(true)
    await settle()
    expect(t.asked).toHaveLength(asked + 1)
    // disposed, the data owner's setVisible is its own again
    t.candles.setVisible(false)
    t.candles.dispose()
    t.c.setVisible(true)
    await settle()
    expect(t.asked).toHaveLength(asked + 2)
  })

  test('the poll runs 30 s after the last refresh settled, and not while hidden', async () => {
    const t = await start({
      interval: '5m',
      now: '09:16:00',
      history: [bar('09:10:00', 98, 100, 98, 99, 10), bar('09:15:00', 100, 102, 99, 101, 1000)],
    })
    const asked = t.asked.length
    t.server.delayMs = 2_000
    await settle(29_999)
    expect(t.asked).toHaveLength(asked)
    await settle(1)
    expect(t.asked).toHaveLength(asked + 1)
    // the answer takes 2 s; the next poll is 30 s after it
    await settle(2_000 + 29_999)
    expect(t.asked).toHaveLength(asked + 1)
    await settle(1)
    expect(t.asked).toHaveLength(asked + 2)
    await settle(2_000)
    t.candles.setVisible(false)
    await settle(120_000)
    expect(t.asked).toHaveLength(asked + 2)
  })

  test('another interval leaves no bar of the last one behind', async () => {
    const t = await start({
      interval: '1m',
      now: '09:16:30',
      history: [bar('09:15:00', 100, 101, 99, 100, 10), bar('09:16:00', 100, 101, 99, 100.5, 10)],
    })
    t.s.depth(100.6, '09:16:40')
    t.server.hold = true
    t.server.bars = [bar('09:10:00', 98, 100, 98, 99, 10), bar('09:15:00', 100, 101, 99, 100.5, 20)]
    // the web's grid now: 09:15 on 5m
    t.load('5m', at('09:15:00'))
    await settle()
    jest.setSystemTime(at('09:17:05') * 1000)
    t.s.depth(100.9, '09:17:05')
    t.release()
    await settle()
    expect(t.c.getState().request?.interval).toBe('5m')
    expect(t.c.bars().map((b) => b.time)).toEqual([at('09:10:00'), at('09:15:00')])
    // live again on the new interval, in its own bucket
    t.s.depth(101, '09:17:10')
    expect(t.tail()).toMatchObject({ time: at('09:15:00'), close: 101 })
  })

  // The repair's push waits a microtask after the refresh's publish (liveCandles.ts reconcile): a
  // load another listener starts in that publish is not given the old interval's forming bar.
  test("a new load started in a refresh's own publish gets no bar of the old interval", async () => {
    const t = await start({
      interval: '5m',
      now: '09:16:00',
      history: [bar('09:10:00', 98, 100, 98, 99, 10), bar('09:15:00', 100, 102, 99, 101, 1000)],
    })
    t.s.depth(103, '09:16:10')
    t.server.bars = [t.server.bars[0] as Bar, bar('09:15:00', 100.4, 104, 98, 102, 1500)]
    let switched = false
    const off = t.c.subscribe((s) => {
      if (switched || s.reason !== 'refresh') return
      switched = true
      t.server.hold = true
      t.load('15m', at('09:15:00'))
    })
    const pushes = t.pushed.mock.calls.length
    void t.c.refresh()
    await settle()
    off()
    expect(switched).toBe(true)
    expect(t.c.getState().request?.interval).toBe('15m')
    expect(t.pushed.mock.calls).toHaveLength(pushes)
    const fifteen = [bar('09:00:00', 97, 100, 96, 99, 30), bar('09:15:00', 100, 102, 99, 101, 900)]
    t.release(fifteen)
    await settle()
    expect(t.c.bars()).toEqual(fifteen)
  })
})
