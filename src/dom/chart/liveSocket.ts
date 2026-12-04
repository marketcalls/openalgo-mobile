// The chart page's one WebSocket, as OpenAlgo web's /trading keeps one for its ticks
// (terminal.ts:8101-8103 at 8ea3b6256): openalgo-charts' OpenAlgoWsFeed with its own
// authentication, liveness ping and reconnect backoff, over native's emulated socket
// (design 7.7). The page sends the placeholder key to a URL that resolves nowhere: it never holds
// a sign-in or a real socket.
//
// The candles (liveCandles.ts) and the trading glue share it. Each subscription is counted per
// mode, symbol and exchange, with Depth taken up to the deepest book any holder asked for, as
// openalgo-charts' OpenAlgoLiveDataFeed counts its own (openalgo-live.ts:149-175): one holder
// letting go never cuts another off.
import {
  type LtpEvent,
  type MarketDepth,
  OpenAlgoWsFeed,
  type SocketFactory,
  type UnsubscribeFn,
} from 'openalgo-charts'
import { DOM_WS_URL, FEED_OPEN, NATIVE_KEY } from '~/dom/bridge/protocol'

/** The two streams the web subscribes a chart's symbol to (terminal.ts:6766-6774). */
export type LiveMode = 'LTP' | 'Depth'

export type LiveSocket = {
  /** A share in a subscription; the release (safe to call twice) lets it go. */
  acquire(mode: LiveMode, symbol: string, exchange: string, depth?: number): UnsubscribeFn
  onLtp(cb: (e: LtpEvent) => void): UnsubscribeFn
  onDepth(cb: (symbol: string, exchange: string, depth: MarketDepth) => void): UnsubscribeFn
  /**
   * The socket authenticated (the library's 'open', openalgo-ws.ts:574), or native says the app's
   * feed is live again (FEED_OPEN): the moments the web reseeds its builder and repairs.
   */
  onOpen(cb: () => void): UnsubscribeFn
  /** One instrument's book on a Depth share: the trading glue's, as OpenAlgoLiveDataFeed's. */
  subscribeDepth(
    req: { symbol: string; exchange: string },
    onDepth: (depth: MarketDepth) => void,
    opts?: { depthLevel?: number },
  ): UnsubscribeFn
  close(): void
}

type Share = { count: number; level?: number | undefined }

export function createLiveSocket(socketFactory: SocketFactory): LiveSocket {
  const ws = new OpenAlgoWsFeed({ url: DOM_WS_URL, apiKey: NATIVE_KEY, socketFactory })
  const shares = new Map<string, Share>()
  const opens = new Set<() => void>()
  const opened = () => {
    for (const cb of Array.from(opens)) {
      try {
        cb()
      } catch {
        // One listener cannot keep the others from hearing it.
      }
    }
  }
  ws.onState((s) => {
    if (s === 'open') opened()
  })
  ws.onControl((m) => {
    if (m.type === FEED_OPEN.type && m.status === FEED_OPEN.status) opened()
  })
  ws.connect()

  function acquire(mode: LiveMode, symbol: string, exchange: string, depth?: number) {
    const key = `${mode}:${symbol}:${exchange}`
    const held = shares.get(key)
    if (held === undefined) {
      shares.set(key, { count: 1, level: depth })
      ws.subscribe(mode, symbol, exchange, depth)
    } else {
      held.count += 1
      if (depth !== undefined && (held.level === undefined || depth > held.level)) {
        held.level = depth
        ws.subscribe(mode, symbol, exchange, depth)
      }
    }
    let released = false
    return () => {
      if (released) return
      released = true
      const share = shares.get(key)
      if (share === undefined) return
      share.count -= 1
      if (share.count > 0) return
      shares.delete(key)
      ws.unsubscribe(mode, symbol, exchange)
    }
  }

  return {
    acquire,
    onLtp(cb) {
      const off = ws.onLtp(cb)
      return () => void off()
    },
    onDepth(cb) {
      const off = ws.onDepth(cb)
      return () => void off()
    },
    onOpen(cb) {
      opens.add(cb)
      return () => void opens.delete(cb)
    },
    subscribeDepth(req, onDepth, opts) {
      const off = ws.onDepth((symbol, exchange, depth) => {
        if (symbol !== req.symbol) return
        if (exchange && req.exchange && exchange !== req.exchange) return
        onDepth(depth)
      })
      const release = acquire('Depth', req.symbol, req.exchange, opts?.depthLevel)
      return () => {
        off()
        release()
      }
    },
    close() {
      shares.clear()
      opens.clear()
      ws.close()
    },
  }
}
