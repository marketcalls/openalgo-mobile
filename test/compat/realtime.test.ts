// The live feed (wsClient) against the stock-server mock over a real socket, on 2.0.3.7 with a
// device's access token (device-only design 8.2).
import { WebSocket } from 'ws'
import type { FeedStatus } from '~/core/realtime/wsClient'
import { makeFeed, type NodeWebSocket, PROFILE, sleep, until } from '../helpers/compatApp'
import { type MockServerProcess, startMockServerProcess } from '../helpers/mockServer'

const RELIANCE = 'NSE:RELIANCE'
const R = { exchange: 'NSE', symbol: 'RELIANCE' }

let mock: MockServerProcess | null = null
let stopFeed: (() => void) | null = null
afterEach(async () => {
  stopFeed?.()
  stopFeed = null
  await mock?.stop()
  mock = null
})

async function start(env: Record<string, string>, o: Parameters<typeof makeFeed>[1] = {}) {
  mock = await startMockServerProcess(env)
  const feed = await makeFeed(mock, o)
  stopFeed = () => feed.realtime.stop()
  return { mock, feed }
}

describe('ticks', () => {
  test('a Quote tick arrives within 2 s', async () => {
    const { feed } = await start({ PROFILE })
    feed.realtime.start()
    feed.realtime.acquire({ ...R, mode: 2 })
    await until(() => feed.store.get(RELIANCE)?.ltp !== undefined, 2000, 'a Quote tick')
    expect(feed.store.get(RELIANCE)).toMatchObject({ source: 'ws' })
    expect(feed.realtime.isLive('NSE', 'RELIANCE')).toBe(true)
  })

  test('Depth 20 with maxDepth 20 confirms 20 levels', async () => {
    const { mock, feed } = await start({ PROFILE })
    await mock.control({ maxDepth: 20 })
    feed.realtime.start()
    feed.realtime.acquire({ ...R, mode: 3, depth: 20 })
    await until(() => feed.realtime.confirmedDepth('NSE', 'RELIANCE') !== undefined, 3000, 'depth')
    expect(feed.realtime.confirmedDepth('NSE', 'RELIANCE')).toBe(20)
    expect(feed.store.get(RELIANCE)?.depth?.levels).toBe(20)
  })

  test('an ack that echoes 20 on a 5-level feed still confirms 5', async () => {
    const { mock, feed } = await start({ PROFILE })
    await mock.control({ maxDepth: 5, ackEchoesDepth: true })
    feed.realtime.start()
    feed.realtime.acquire({ ...R, mode: 3, depth: 20 })
    await until(() => feed.realtime.confirmedDepth('NSE', 'RELIANCE') !== undefined, 3000, 'depth')
    expect(feed.realtime.confirmedDepth('NSE', 'RELIANCE')).toBe(5)
    expect(feed.store.get(RELIANCE)?.depth?.levels).toBe(5)
  })

  test('a tick without a close (omitted, as from 2.0.3.5) keeps the seeded close', async () => {
    const { mock, feed } = await start({ PROFILE })
    await mock.control({ absentFields: ['close'] })
    feed.store.seed(RELIANCE, { close: 1400.5, ltp: 1401 }, Date.now() - 5000)
    feed.realtime.start()
    feed.realtime.acquire({ ...R, mode: 2 })
    await until(() => feed.store.get(RELIANCE)?.source === 'ws', 3000, 'a tick over the seed')
    expect(feed.store.get(RELIANCE)?.close).toBe(1400.5)
  })
})

describe('the auth deadline', () => {
  // A device socket reads 4401 as its token lapsing (device sign-in design 9): it reconnects at
  // once with a token, where a key's socket backed off for 1 s.
  test('a late authenticate is closed 4401 and the device socket reconnects at once with a token', async () => {
    let sockets = 0
    // The first socket holds its authenticate back past the server's 500 ms grace.
    class SlowAuth extends WebSocket {
      private readonly slow = ++sockets === 1
      override send(data: never, ...rest: never[]) {
        if (!this.slow) return super.send(data, ...rest)
        setTimeout(() => {
          if (this.readyState === WebSocket.OPEN) super.send(data, ...rest)
        }, 600)
      }
    }
    const { feed } = await start(
      { PROFILE, AUTH_GRACE_MS: '500' },
      { WebSocketImpl: SlowAuth as unknown as typeof NodeWebSocket },
    )
    const seen: { at: number; s: FeedStatus }[] = []
    feed.realtime.onStatus((s) => seen.push({ at: Date.now(), s }))
    feed.realtime.start()

    await until(() => feed.realtime.status().state === 'live', 6000, 'live after the reconnect')
    const closed = seen.find((x) => x.s.lastCloseCode === 4401)
    expect(closed).toBeDefined()
    const retried = seen.find((x) => x.s.state === 'connecting' && closed && x.at >= closed.at)
    expect((retried?.at ?? Number.POSITIVE_INFINITY) - (closed?.at ?? 0)).toBeLessThan(900)
    expect(seen.map((x) => x.s.state)).not.toContain('polling')
    expect(feed.realtime.status().failures).toBe(0)
    // a token for each socket, and the same grant: nothing signed out
    expect(feed.auth.token).toHaveBeenCalledTimes(2)
    expect(feed.auth.confirmRevocation).not.toHaveBeenCalled()
    expect((await mock?.stats())?.wsConnections).toBe(2)
  })
})

describe('order updates', () => {
  test('subscribe_orders is answered, and an order_update reaches the callback once', async () => {
    const { mock, feed } = await start({ PROFILE })
    feed.realtime.start()
    await until(() => feed.caps.ws().orderStream !== null, 5000, 'orderStream known')
    expect(feed.caps.ws().orderStream).toBe(true)
    expect(feed.realtime.status().state).toBe('live')
    await mock.control({ emitOrderUpdate: true })
    await until(() => feed.onOrderUpdate.mock.calls.length > 0, 2000, 'order_update')
    await sleep(300)
    expect(feed.onOrderUpdate).toHaveBeenCalledTimes(1)
  })
})

describe('broker session changes', () => {
  test('a broker logout closes 1012, then on1012 and a reconnect', async () => {
    const { mock, feed } = await start({ PROFILE })
    feed.realtime.start()
    await until(() => feed.realtime.status().state === 'live', 3000, 'live')
    expect((await mock.stats()).wsConnections).toBe(1)

    await mock.control({ brokerLoggedOut: true })
    await until(() => feed.on1012.mock.calls.length > 0, 3000, 'on1012')
    expect(feed.realtime.status().lastCloseCode).toBe(1012)
    // 1012 reconnects at once, with no backoff: a second connection follows within a moment
    expect(feed.on1012).toHaveBeenCalledTimes(1)
    await sleep(500)
    expect((await mock.stats()).wsConnections).toBeGreaterThanOrEqual(2)
  })

  // B9's silence watchdog is for servers before 2.0.3.5, which go silent on a broker re-login: from
  // 2.0.3.5 the 1012 close says it, so a quiet feed is left alone.
  test('a silent feed during market hours is not reconnected and asks for no broker check', async () => {
    const { mock, feed } = await start(
      { PROFILE },
      { config: { silenceMs: 1000, watchdogEveryMs: 250 } },
    )
    feed.realtime.start()
    feed.realtime.acquire({ ...R, mode: 2 })
    await until(() => feed.store.get(RELIANCE)?.source === 'ws', 3000, 'a first tick')
    expect(feed.caps.ws().close1012).toBe(true)

    await mock.control({ silenceFeed: true })
    await sleep(3000)
    expect((await mock.stats()).wsConnections).toBe(1)
    expect(feed.onSilence).not.toHaveBeenCalled()
    expect(feed.realtime.status().state).toBe('live')
  })
})
