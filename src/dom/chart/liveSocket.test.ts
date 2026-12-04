// The chart page's one WebSocket (liveSocket.ts), over a fake socket the test answers for native.
import type { MarketDepth, SocketLike } from 'openalgo-charts'
import { DOM_WS_URL, FEED_OPEN, NATIVE_KEY } from '~/dom/bridge/protocol'
import { createLiveSocket } from './liveSocket'

/** One fake socket per open, and the frames the page sent on it. */
function fakeSockets() {
  const opened: Array<{ url: string; socket: SocketLike; sent: Record<string, unknown>[] }> = []
  const factory = (url: string): SocketLike => {
    const sent: Record<string, unknown>[] = []
    const socket: SocketLike = {
      readyState: 0,
      onopen: null,
      onclose: null,
      onerror: null,
      onmessage: null,
      send: (d) => void sent.push(JSON.parse(d) as Record<string, unknown>),
      close: () => {},
    }
    opened.push({ url, socket, sent })
    return socket
  }
  const last = () => {
    const s = opened.at(-1)
    if (!s) throw new Error('no socket opened')
    return s
  }
  const frame = (f: object) => last().socket.onmessage?.({ data: JSON.stringify(f) })
  return {
    factory,
    opened,
    last,
    frame,
    /** Native opens the socket and acknowledges its authentication. */
    connect() {
      const s = last()
      s.socket.readyState = 1
      s.socket.onopen?.()
      frame({ type: 'auth', status: 'success', message: 'Authentication successful' })
    },
    /** The subscribe and unsubscribe frames sent, in order. */
    subs: () => last().sent.filter((m) => m.action === 'subscribe' || m.action === 'unsubscribe'),
  }
}

test('one socket to native with the placeholder key; onOpen fires on authentication and on FEED_OPEN', () => {
  const f = fakeSockets()
  const live = createLiveSocket(f.factory)
  const opens = jest.fn()
  live.onOpen(opens)
  expect(f.opened.map((o) => o.url)).toEqual([DOM_WS_URL])
  f.connect()
  expect(f.last().sent[0]).toEqual({ action: 'authenticate', api_key: NATIVE_KEY })
  expect(opens).toHaveBeenCalledTimes(1)
  // native's feed is live again: the page's socket never closed (RF 4)
  f.frame(FEED_OPEN)
  expect(opens).toHaveBeenCalledTimes(2)
  // any other status frame is not one
  f.frame({ type: 'oa_feed', status: 'closed' })
  f.frame({ type: 'subscribe', status: 'success' })
  expect(opens).toHaveBeenCalledTimes(2)
  live.close()
})

test('subscriptions are counted per mode, symbol and exchange; Depth goes up to the deepest asked', () => {
  const f = fakeSockets()
  const live = createLiveSocket(f.factory)
  f.connect()
  const a = live.acquire('Depth', 'INFY', 'NSE', 5)
  const b = live.acquire('Depth', 'INFY', 'NSE', 5)
  const c = live.acquire('LTP', 'NIFTY', 'NSE_INDEX')
  expect(f.subs()).toEqual([
    { action: 'subscribe', symbol: 'INFY', exchange: 'NSE', mode: 3, depth: 5, depth_level: 5 },
    { action: 'subscribe', symbol: 'NIFTY', exchange: 'NSE_INDEX', mode: 1 },
  ])
  // deeper: subscribed again at 20; shallower again: not
  const d = live.acquire('Depth', 'INFY', 'NSE', 20)
  const e = live.acquire('Depth', 'INFY', 'NSE', 5)
  expect(f.subs().slice(2)).toEqual([
    { action: 'subscribe', symbol: 'INFY', exchange: 'NSE', mode: 3, depth: 20, depth_level: 20 },
  ])
  a()
  a()
  b()
  d()
  expect(f.subs()).toHaveLength(3)
  e()
  c()
  expect(f.subs().slice(3)).toEqual([
    { action: 'unsubscribe', symbol: 'INFY', exchange: 'NSE', mode: 3 },
    { action: 'unsubscribe', symbol: 'NIFTY', exchange: 'NSE_INDEX', mode: 1 },
  ])
  live.close()
})

test("subscribeDepth gives the glue its instrument's book only, on the shared Depth subscription", () => {
  const f = fakeSockets()
  const live = createLiveSocket(f.factory)
  f.connect()
  const books: MarketDepth[] = []
  const ltps: number[] = []
  live.onDepth((_s, _x, d) => ltps.push(d.ltp ?? 0))
  const off = live.subscribeDepth({ symbol: 'INFY', exchange: 'NSE' }, (d) => books.push(d), {
    depthLevel: 5,
  })
  const candles = live.acquire('Depth', 'INFY', 'NSE', 5)
  expect(f.subs()).toHaveLength(1)
  const depth = (symbol: string, exchange: string, ltp: number) =>
    f.frame({
      type: 'market_data',
      symbol,
      exchange,
      mode: 3,
      data: { ltp, timestamp: 1_764_733_200_000, depth: { buy: [], sell: [] } },
    })
  depth('INFY', 'NSE', 1500)
  depth('INFY', 'BSE', 1501)
  depth('TCS', 'NSE', 4000)
  expect(books.map((d) => [d.ltp, d.timeSec])).toEqual([[1500, 1_764_733_200]])
  expect(ltps).toEqual([1500, 1501, 4000])
  off()
  expect(f.subs()).toHaveLength(1)
  candles()
  expect(f.subs().at(-1)).toEqual({
    action: 'unsubscribe',
    symbol: 'INFY',
    exchange: 'NSE',
    mode: 3,
  })
  live.close()
})
