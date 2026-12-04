// Checks the app's layers against a real OpenAlgo test server: the openalgo checkout on this Mac,
// in analyzer mode and logged in to the broker, never the live trading server. The suite reads
// the mode and never toggles it. `.env.test.local` holds the address (test/real/env.ts).
//
// It signs in as the phone does, with device sign-in only (device-only design 5.6, owner question
// 2): the server step and discovery, a code, the approval on the web (the code and the approval
// link go to stderr, and the check waits up to 10 minutes), the sign-in check and the feed test,
// then the services container on the saved sign-in, which renews its tokens as the app does. The
// tokens stay in memory and are never printed, and the device is signed out at the end. A server
// that offers no device sign-in (no discovery, or discovery that says off) skips the run with a
// line that says why; its version alone never does (owner 2026-11-29: discovery is the gate, so
// the 2.0.3.6 candidate runs).
//
// The server is logged in to a real broker, and its mode can flip from the web or a strategy at
// any moment (Review Focus 2), so every write reads the mode just before it goes and refuses in
// LIVE, and every write reply must carry the sandbox tag: one that does not went to the broker,
// and is undone at once, once, as far as the broker's own books confirm it (the order cancelled;
// a buy sold back only as far as its fills and the net show it, never more than the test sent).
// No write closes a whole position (no placesmartorder), no cleanup failure is swallowed, and a
// failure says what was undone and what the owner must still check (test/helpers/realBasket.ts).
import { QueryClient } from '@tanstack/react-query'
import { WebSocket } from 'ws'
import type { DeviceAvailability, SignInCheck } from '~/core/auth/contract'
import { createDeviceKit } from '~/core/auth/kit'
import { type Capabilities, VERSION_GATES } from '~/core/capabilities/gates'
import { MIN_SERVER_VERSION } from '~/core/config/constants'
import { createProfileRepo } from '~/core/config/profile'
import { atLeast } from '~/core/config/version'
import { type Api, createApi, type FieldGate, type KeyedApi } from '~/core/http/api'
import type { HttpClient } from '~/core/http/client'
import { createScheduler } from '~/core/http/scheduler'
import { AnalyzerSchema, DepthSchema, FundsSchema, MultiQuotesSchema } from '~/core/http/schemas'
import { createServerClock } from '~/core/http/serverClock'
import { isExchangeOpen, istDate } from '~/core/realtime/marketHours'
import { type Inbound, parseInbound } from '~/core/realtime/protocol'
import type { WebSocketCtor } from '~/core/realtime/wsClient'
import { createServices, disposeServices, type Services } from '~/core/services/services'
import type { DomToNative } from '~/dom/bridge/protocol'
import { createLiveSocket } from '~/dom/chart/liveSocket'
import { createChartRoutes } from '~/dom/gateway/chartRoutes'
import { createRequestRouter } from '~/dom/gateway/requests'
import { createWsEmulation } from '~/dom/gateway/wsEmulation'
import { createDeviceRoutes } from '~/dom/routes'
import { createDomClient } from '~/dom/web/client'
import { createBridgedSocketFactory } from '~/dom/web/socket'
import { capabilityReport } from '~/features/account/diagnostics'
import { startDevicePoll } from '~/features/onboarding/devicePoll'
import {
  deviceFeedStep,
  type FeedStepResult,
  type ServerStepResult,
  saveOnboarding,
  serverStep,
} from '~/features/onboarding/flow'
import { readUniverse } from '~/market/arbitrage/universe'
import type { OrderRow } from '~/market/books/schemas'
import { loadCalendars } from '~/market/chart/calendar'
import { chartIntervals } from '~/market/chart/intervals'
import { HistorySchema, IntervalsSchema } from '~/market/chart/schemas'
import { createGttApi } from '~/market/gtt/api'
import type { GttRow, GttSpec } from '~/market/gtt/schemas'
import { GTT_GATES } from '~/market/gtt/support'
import { SymbolSchema, toMeta } from '~/market/instruments/meta'
import { snapTick } from '~/market/instruments/tick'
import { createSymbolMaster } from '~/market/master/master'
import { createMemoryMasterDb } from '~/market/master/memoryDb'
import { chainForward, withGreeksChain } from '~/market/options/black76'
import { createOptionsData } from '~/market/options/data'
import { expiryInstantMs, optionsExchangeOf, serverYears } from '~/market/options/expiry'
import { OptionChainSchema } from '~/market/options/schemas'
import { createOrderApi } from '~/market/orders/api'
import {
  type BasketLeg,
  BasketReplySchema,
  type BasketSpec,
  basketBody,
} from '~/market/orders/basket'
import { reconcileBasket } from '~/market/orders/reconcile'
import { memoryKV } from '../helpers/memoryKV'
import {
  cancelAtBroker,
  cancelInSandbox,
  closeBasket,
  closeExact,
  legText,
  mayBeAtBroker,
  openBasket,
  ownerMessage,
  type RealBasketDeps,
  undoConfirmed,
} from '../helpers/realBasket'
import { testRouteDeps } from '../helpers/routeDeps'
import { loadTestEnv, type TestEnv } from './env'

const LIVE_MODE = 'Test server is in LIVE mode. Switch it to the analyzer on the web first.'
const TICK_WITHIN_MS = 10_000
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

async function until(cond: () => boolean, ms: number, what: string) {
  const end = Date.now() + ms
  while (!cond()) {
    if (Date.now() > end) throw new Error(`${what}: not within ${ms} ms`)
    await wait(25)
  }
}

/** The approval's wait (owner question 2); a code the server lets lapse sooner ends it then. */
const APPROVAL_WAIT_MS = 10 * 60_000
/** The name the web's approval page and Connected devices list show for this check. */
const DEVICE_NAME = 'OpenAlgo Mobile check'
const UUID = '00000000-0000-4000-8000-000000000000'
/** The check's own lines, past Jest's console: the code to approve, a skip, the sign-out. */
const say = (line: string) => void process.stderr.write(`${line}\n`)

const setTimer = (fn: () => void, ms: number) => {
  const h = setTimeout(fn, ms)
  return () => clearTimeout(h)
}

/** Why a server whose discovery answered offers no device sign-in (device-only design 4.1). */
function offWhy(d: DeviceAvailability | undefined): string {
  switch (d?.kind) {
    case 'off':
      return d.reason === 'turned_off'
        ? 'it is turned off: an admin turns it on in OpenAlgo web under Admin → Device sign-in'
        : d.reason === 'server_not_ready'
          ? 'it is not ready: its API_KEY_PEPPER is shorter than 32 characters'
          : 'it is off: an admin can turn it on in OpenAlgo web under Admin → Device sign-in'
    case 'absent':
      return '/.well-known/openalgo-device did not answer: let that path through any proxy'
    case 'unusable':
      return `its discovery is unusable here (${d.reason})`
    case 'unknown':
      return `its discovery could not be read (${d.error.kind})`
    default:
      return 'no discovery was read'
  }
}

/** The subscribe acks every socket of this run received (the kit's and the container's). */
type AckEntry = Extract<Inbound, { t: 'sub_ack' }>['entries'][number]
const acks: AckEntry[] = []
class Recording extends WebSocket {
  constructor(address: string) {
    super(address)
    this.addEventListener('message', (ev) => {
      const m = typeof ev.data === 'string' ? parseInbound(ev.data) : null
      if (m?.t === 'sub_ack') acks.push(...m.entries)
    })
  }
}
const RecordingWebSocket = Recording as unknown as WebSocketCtor

type SignedIn = {
  s: Services
  origin: string
  caps: Capabilities
  check: Extract<SignInCheck, { kind: 'ok' }>
  wsUrl: string | null
  feed: FeedStepResult | null
}

/**
 * Onboarding as the phone runs it, on in-memory stores: the server step with discovery, a code,
 * the approval on the web, the poll, the sign-in check, the feed test with the new token and the
 * save through the kit; then the services container on the saved profile, cold-started and
 * unlocked. `skip` says why this server cannot run the check.
 */
async function signIn({ url, wsUrl: envWsUrl }: TestEnv): Promise<SignedIn | { skip: string }> {
  const kv = memoryKV()
  const secureKV = memoryKV()
  const now = Date.now
  const kit = createDeviceKit({
    fetch,
    kv,
    secureKV,
    now,
    WebSocketImpl: RecordingWebSocket,
    allowDevHosts: true,
    openBrowser: async () => {},
    openURL: async () => {},
    modelName: () => DEVICE_NAME,
  })
  const step: ServerStepResult = await serverStep(url, { fetch, allowDevHosts: true, now, kit })
  if (step.kind === 'too_old') {
    const runs = step.version
      ? `runs OpenAlgo ${step.version}`
      : 'does not say which OpenAlgo it runs'
    return {
      skip: `${url} ${runs} and offers no device sign-in; update OpenAlgo to ${MIN_SERVER_VERSION} or later.`,
    }
  }
  if (step.kind !== 'ok') throw new Error(`The server step at ${url} gave ${step.kind}.`)
  const device = step.device
  if (device?.kind !== 'on') {
    return { skip: `${step.url} offers no device sign-in: ${offWhy(device)}.` }
  }
  const endpoints = device.endpoints
  const deviceName = kit.deviceName()
  const started = await kit.start(endpoints, { deviceName, scopes: endpoints.scopes })
  if (started.kind !== 'ok') throw new Error(`The code request was not answered: ${started.kind}.`)
  const a = started.authorization
  // The user code and its link only: the device code and the tokens are never printed.
  say(
    [
      '',
      `Real-server check: approve "${deviceName}" on the OpenAlgo web within 10 minutes.`,
      `  Code: ${a.userCode}`,
      `  Open: ${a.verificationUriComplete}`,
      '  Tick Market data, Account and Trading (the check places analyzer orders).',
      '',
    ].join('\n'),
  )
  const stop = new AbortController()
  const wait = setTimeout(() => stop.abort(), APPROVAL_WAIT_MS)
  const poll = await startDevicePoll({
    authorization: a,
    poll: (code) => kit.poll(endpoints, code),
    now,
    setTimer,
    signal: stop.signal,
  }).done.finally(() => clearTimeout(wait))
  if (poll.kind !== 'approved') {
    const why = poll.kind === 'aborted' ? 'no approval within 10 minutes' : poll.kind
    throw new Error(`This device was not signed in: ${why}.`)
  }
  const tokens = poll.tokens
  // Until the saved sign-in is the container's, a failure signs this grant out again: the check
  // never leaves a device signed in on the server.
  const kept = await (async () => {
    const check = await kit.check(step.url, tokens)
    if (check.kind !== 'ok') {
      throw new Error('The sign-in check (funds, ping) failed with the new token.')
    }
    const wsUrl = envWsUrl ?? endpoints.websocket.url
    const feed = wsUrl ? await deviceFeedStep(wsUrl, tokens.accessToken, kit) : null
    const saved = await saveOnboarding(
      {
        url: step.url,
        caps: step.caps,
        broker: check.broker ?? (feed?.mode === 'live' ? feed.broker : null),
        wsUrl,
        feedMode: feed?.mode ?? 'polling',
        httpWarningAcked: true,
        signIn: { tokens, endpoints, deviceName },
      },
      { kv, secureKV, uuid: () => UUID, now, kit },
    )
    const profile = await createProfileRepo(kv).load()
    if (!profile || profile.id !== saved.id) throw new Error('The sign-in was not saved.')
    return { check, wsUrl, feed, profile }
  })().catch(async (e: unknown) => {
    await kit.revoke(endpoints, tokens.refreshToken)
    throw e
  })
  const { check, wsUrl, feed, profile } = kept
  const s = createServices(profile, {
    fetch,
    WebSocketImpl: RecordingWebSocket,
    secureKV,
    kv,
    now,
    uuid: () => UUID,
    allowDevHosts: true,
    lock: {
      settings: () => ({ enabled: false, lockAfterMs: 300_000 }),
      authenticate: async () => true,
      available: async () => true,
      confirm: async () => 'ok',
    },
  })
  await s.lifecycle.coldStart()
  await s.lock.unlock()
  return { s, origin: step.url, caps: step.caps, check, wsUrl, feed }
}

/** Signs the device out at the server, then here; says so, or what the owner must still do. */
async function signOutAtEnd(d: SignedIn) {
  const revoked = await d.s.auth.revokeAtServer().catch(() => 'unreachable' as const)
  await d.s.auth.wipe()
  disposeServices(d.s)
  say(
    revoked === 'revoked'
      ? `Real-server check: "${DEVICE_NAME}" is signed out of ${d.origin}.`
      : `Real-server check: the sign-out did not reach ${d.origin}. Sign out "${DEVICE_NAME}" on its Connected devices page.`,
  )
}

const env = loadTestEnv()
if (!env) {
  test.skip('no .env.test.local', () => {})
} else {
  suite(env)
}

function suite(testEnv: TestEnv) {
  describe('the real test server', () => {
    let signedIn: SignedIn | null = null
    /** Why this server cannot run the check; every test then returns at once. */
    let skipped: string | null = null
    let origin = ''
    let caps: Capabilities
    let http: HttpClient
    let wsUrl: string | null = null
    let mode: 'live' | 'analyze' | null = null

    /** A test of this run: it does nothing on a server the check skipped. */
    const real = (name: string, fn: () => unknown, ms?: number) =>
      test(
        name,
        async () => {
          if (skipped === null) await fn()
        },
        ms,
      )
    const session = () => {
      if (!signedIn) throw new Error('not signed in')
      return signedIn
    }

    // Every test but the first refuses to run unless the first saw the analyzer.
    const safe = () => {
      if (mode !== 'analyze') throw new Error(LIVE_MODE)
    }

    /** Just before each write: the mode read now, never the first test's reading. */
    const stillAnalyzer = async () => {
      const a = await http.request('analyzer', {}, AnalyzerSchema)
      mode = a.mode
      if (mode !== 'analyze') throw new Error(LIVE_MODE)
    }

    /** A write reply without the sandbox tag went to the broker (C4). */
    const LIVE_REPLY = 'A write reply had no sandbox tag: it went to the broker.'

    beforeAll(async () => {
      const r = await signIn(testEnv)
      if ('skip' in r) {
        skipped = r.skip
        say(`Real-server check skipped: ${r.skip}`)
        return
      }
      signedIn = r
      origin = r.origin
      caps = r.caps
      http = r.s.http
      wsUrl = r.wsUrl
    }, APPROVAL_WAIT_MS + 60_000)

    afterAll(async () => {
      if (signedIn) await signOutAtEnd(signedIn)
    }, 30_000)

    real('the server is in the analyzer, not live mode', async () => {
      const a = await http.request('analyzer', {}, AnalyzerSchema)
      mode = a.mode
      if (mode !== 'analyze') throw new Error(LIVE_MODE)
    })

    real('probeServer is ok, and the capability report', () => {
      safe()
      expect(caps).toBeDefined()
      const rows = capabilityReport(caps)
      console.info(
        `server ${origin} version ${caps.version ?? 'unknown'} (${caps.versionSource})\n` +
          rows.map((r) => `  ${r.on ? 'on ' : 'off'} ${r.feature}: ${r.reason}`).join('\n'),
      )
      expect(rows.length).toBeGreaterThan(0)
    })

    real('this device is signed in, with Market data, Account and Trading', () => {
      safe()
      const { s } = session()
      expect(s.auth.getState()).toMatchObject({ status: 'ok', viewOnly: false })
      expect(s.profile.get().auth?.scopes).toEqual(
        expect.arrayContaining(['read:market', 'read:account', 'write:orders']),
      )
    })

    real('the broker session is active, with a broker name', () => {
      safe()
      const { check } = session()
      expect(check).toMatchObject({ kind: 'ok', brokerSession: 'active' })
      expect(check.broker).toEqual(expect.any(String))
    })

    real('multiquotes for NSE:RELIANCE has an ltp, and depth has 5 bids', async () => {
      safe()
      const results = await http.request(
        'multiquotes',
        { symbols: [{ symbol: 'RELIANCE', exchange: 'NSE' }] },
        MultiQuotesSchema,
      )
      expect(results[0]?.data?.ltp).toEqual(expect.any(Number))
      const depth = await http.request(
        'depth',
        { symbol: 'RELIANCE', exchange: 'NSE' },
        DepthSchema,
      )
      expect(depth.bids).toHaveLength(5)
    })

    /** The live feed's tests: each says so and passes when the server names no feed. */
    const realLive = (name: string, fn: () => unknown) =>
      real(name, async () => {
        safe()
        if (!wsUrl) return console.info(`${name}: skipped, the server names no live feed`)
        await fn()
      })

    describe('the live feed', () => {
      realLive("the feed test with the token is live, and so is the sign-in's own", async () => {
        const { s, feed } = session()
        expect(feed).toMatchObject({ mode: 'live' })
        expect(feed !== null && 'reason' in feed).toBe(false)
        expect(await s.auth.testFeed(wsUrl as string)).toMatchObject({ ok: true })
      })

      realLive(
        'a mode-3, depth-5 subscription is acked, with 5 levels in a tick while NSE is open',
        async () => {
          // The container's feed, over the Recording socket: the ack comes at any hour, but a depth
          // tick (and so confirmedDepth) only while the broker sends ticks.
          const { realtime, store } = session().s
          acks.length = 0
          realtime.start()
          await until(() => realtime.status().state === 'live', 10_000, 'the feed live')
          const release = realtime.acquire({
            exchange: 'NSE',
            symbol: 'RELIANCE',
            mode: 3,
            depth: 5,
          })
          try {
            const reliance = () => acks.find((e) => e.exchange === 'NSE' && e.symbol === 'RELIANCE')
            await until(() => reliance() !== undefined, 10_000, 'the subscription ack')
            expect(reliance()).toMatchObject({ ok: true, depth: 5 })
            expect(realtime.isLive('NSE', 'RELIANCE')).toBe(true)
            if (isExchangeOpen('NSE', Date.now())) {
              await until(
                () => realtime.confirmedDepth('NSE', 'RELIANCE') !== undefined,
                TICK_WITHIN_MS,
                'a depth tick',
              )
              expect(realtime.confirmedDepth('NSE', 'RELIANCE')).toBe(5)
              expect(store.get('NSE:RELIANCE')?.source).toBe('ws')
            }
          } finally {
            release()
          }
        },
      )

      realLive('subscribe_orders behaves as the version says', async () => {
        const { s } = session()
        s.realtime.start()
        await until(() => s.caps.ws().orderStream !== null, 10_000, 'orderStream known')
        if (caps.version !== null) {
          expect(s.caps.ws().orderStream).toBe(atLeast(caps.version, VERSION_GATES.orderStream))
        }
      })
    })

    // The app's order and book calls, over the real client: the scheduler and field gate are
    // not under test here.
    const orders = () =>
      createOrderApi({ call: (id, body, schema, o) => http.request(id, body, schema, o) })

    /**
     * The writes' safety steps over the real client (test/helpers/realBasket.ts): the mode read
     * now (null when it cannot be read), the three books fresh, and one basketorder per send.
     */
    const writeDeps = (): RealBasketDeps => {
      const book = orders()
      return {
        send: (s) => http.request('basketorder', basketBody(s), BasketReplySchema),
        mode: () =>
          http.request('analyzer', {}, AnalyzerSchema).then(
            (a) => {
              mode = a.mode
              return a.mode
            },
            () => null,
          ),
        orders: async () => (await book.orderbook({ fresh: true })).orders,
        trades: async () => (await book.tradebook({ fresh: true })).rows,
        positions: async () => (await book.positionbook({ fresh: true })).rows,
        sleep: wait,
        now: Date.now,
      }
    }

    describe('books and metadata', () => {
      real(
        'orderbook, tradebook, positionbook, holdings and funds all parse, none dropped',
        async () => {
          safe()
          const api = orders()
          const [ob, tb, pb, hd, funds] = await Promise.all([
            api.orderbook(),
            api.tradebook(),
            api.positionbook(),
            api.holdings(),
            http.request('funds', {}, FundsSchema),
          ])
          console.info(
            `dropped: orderbook ${ob.dropped}, tradebook ${tb.dropped}, positionbook ${pb.dropped}, holdings ${hd.dropped}`,
          )
          expect([ob.dropped, tb.dropped, pb.dropped, hd.dropped]).toEqual([0, 0, 0, 0])
          expect(funds.availablecash).toEqual(expect.any(Number))
        },
      )

      real('/symbol RELIANCE gives a lot size and a tick', async () => {
        safe()
        const meta = toMeta(
          await http.request('symbol', { symbol: 'RELIANCE', exchange: 'NSE' }, SymbolSchema),
        )
        expect(meta.lotsize).toBeGreaterThanOrEqual(1)
        expect(meta.tick).toBeGreaterThan(0)
      })
    })

    describe('analyzer orders', () => {
      async function reliance() {
        const meta = toMeta(
          await http.request('symbol', { symbol: 'RELIANCE', exchange: 'NSE' }, SymbolSchema),
        )
        const q = await http.request(
          'multiquotes',
          { symbols: [{ symbol: 'RELIANCE', exchange: 'NSE' }] },
          MultiQuotesSchema,
        )
        const ltp = q[0]?.data?.ltp
        if (typeof ltp !== 'number' || !(ltp > 0)) throw new Error('RELIANCE has no ltp')
        return { tick: meta.tick, ltp }
      }

      const find = async (id: string) =>
        (await orders().orderbook({ fresh: true })).orders.find((o) => o.orderid === id)

      async function untilOrder(id: string, ok: (o: OrderRow) => boolean, what: string) {
        let last: OrderRow | undefined
        const end = Date.now() + 15_000
        while (Date.now() < end) {
          last = await find(id)
          if (last && ok(last)) return last
          await wait(500)
        }
        throw new Error(`${what}: not within 15000 ms (last ${last?.status ?? 'absent'})`)
      }

      real('place a LIMIT BUY below the market, modify its price, cancel it', async () => {
        safe()
        const api = orders()
        const { tick, ltp } = await reliance()
        const price = snapTick(ltp * 0.9, tick, ltp)
        await stillAnalyzer()
        // no reply, no id or queued: no sandbox tag came, so it may be at the broker
        const order = `BUY 1 NSE:RELIANCE LIMIT ${price} CNC`
        const placed = await api
          .place({
            exchange: 'NSE',
            symbol: 'RELIANCE',
            action: 'BUY',
            quantity: 1,
            pricetype: 'LIMIT',
            product: 'CNC',
            price,
            trigger_price: 0,
          })
          .catch((e: unknown) => {
            throw new Error(mayBeAtBroker(order, e))
          })
        if (placed.kind !== 'placed') throw new Error(mayBeAtBroker(order, placed))
        const id = placed.orderid
        const what = `order ${id} BUY 1 NSE:RELIANCE LIMIT ${price} CNC`
        if (!placed.analyze) {
          // a real order at the broker: cancelled before anything else, once, and said
          throw new Error(
            ownerMessage(LIVE_REPLY, await cancelAtBroker(() => api.cancel(id), what)),
          )
        }
        try {
          const open = await untilOrder(id, (o) => o.status === 'open', 'the order is open')
          expect(open.price).toBe(price)

          const next = snapTick(ltp * 0.91, tick, ltp)
          expect(next).not.toBe(price)
          await stillAnalyzer()
          const m = await api.modify(open, { price: next })
          expect(m).toMatchObject({ kind: 'ok', analyze: true })
          const changed = await untilOrder(id, (o) => o.price === next, 'the price changes')
          expect(changed.price).toBe(next)

          await stillAnalyzer()
          const c = await api.cancel(id)
          expect(c).toMatchObject({ kind: 'ok', analyze: true })
          const gone = await untilOrder(
            id,
            (o) => o.status === 'cancelled',
            'the order is cancelled',
          )
          expect(gone.status).toBe('cancelled')
        } catch (e) {
          // Leave nothing working in the sandbox (in LIVE the order is not the sandbox's to
          // touch); a cleanup that could not is said with the failure.
          const left = await cancelInSandbox(writeDeps().mode, () => api.cancel(id), what)
          throw left.length > 0 ? new Error(`${String(e)}\n${left.join('\n')}`) : e
        }
      })

      // The GTT loop (design 17.3): a SINGLE SELL whose trigger is above the market, so it must
      // stay active (RF 6). The shim has no field heal, so the book's `status` needs 2.0.2.4.
      real(
        'GTT: place a SINGLE above the market, it stays active, modify it, cancel it',
        async () => {
          safe()
          if (
            !caps.endpoints?.includes('gttorderbook') ||
            !atLeast(caps.version, GTT_GATES.status)
          ) {
            console.info('GTT loop skipped: the server does not list the GTT book with status')
            return
          }
          const gtt = createGttApi(
            { call: (id, body, schema, o) => http.request(id, body, schema, o) },
            { record: () => {} },
          )
          const { tick, ltp } = await reliance()
          const at = (f: number) => snapTick(ltp * f, tick, ltp)
          const spec = (trigger: number): GttSpec => ({
            type: 'SINGLE',
            exchange: 'NSE',
            symbol: 'RELIANCE',
            action: 'SELL',
            product: 'CNC',
            quantity: 1,
            trigger,
            price: trigger,
            above: true,
          })
          const row = async (id: string): Promise<GttRow | undefined> =>
            (await gtt.book({ fresh: true })).rows.find((r) => r.triggerId === id)

          await stillAnalyzer()
          const trigger = at(1.2)
          const order = `GTT SINGLE SELL 1 NSE:RELIANCE CNC, trigger ${trigger}`
          const placed = await gtt.place(spec(trigger)).catch((e: unknown) => {
            throw new Error(mayBeAtBroker(order, e))
          })
          if (placed.kind !== 'ok') throw new Error(mayBeAtBroker(order, placed))
          const id = placed.triggerId
          const what = `GTT ${id} SINGLE SELL 1 NSE:RELIANCE CNC`
          if (!placed.analyze) {
            // a real GTT at the broker: cancelled before anything else, once, and said
            throw new Error(
              ownerMessage(LIVE_REPLY, await cancelAtBroker(() => gtt.cancel(id), what)),
            )
          }
          try {
            // The sandbox scans every 5 s: watch for 12 s, so the first scan is in it, and fail
            // if the row ever leaves active (a trigger in the wrong field fires on that scan).
            const end = Date.now() + 12_000
            do {
              const r = await row(id)
              expect(r?.status).toBe('active')
              await wait(1000)
            } while (Date.now() < end)

            const next = at(1.25)
            await stillAnalyzer()
            const m = await gtt.modify(id, spec(next))
            expect(m).toMatchObject({ kind: 'ok', analyze: true })
            expect((await row(id))?.triggers).toEqual([next])

            await stillAnalyzer()
            const c = await gtt.cancel(id)
            expect(c).toMatchObject({ kind: 'ok', analyze: true })
            expect((await row(id))?.status).toBe('cancelled')
          } catch (e) {
            // Leave nothing active in the sandbox (in LIVE the GTT is not the sandbox's to touch);
            // a cleanup that could not is said with the failure.
            const left = await cancelInSandbox(writeDeps().mode, () => gtt.cancel(id), what)
            throw left.length > 0 ? new Error(`${String(e)}\n${left.join('\n')}`) : e
          }
        },
        60_000,
      )

      const whileOpen = isExchangeOpen('NSE', Date.now()) ? real : test.skip
      // One share is bought and exactly that share sold back, each reply tag-checked. Never
      // placesmartorder: it closes the whole net, so it would also close what the owner holds, and
      // in LIVE all of it at the broker.
      whileOpen(
        'MARKET BUY 1 CNC, then an exact SELL of that share leaves the position as it was',
        async () => {
          safe()
          const api = orders()
          const d = writeDeps()
          const leg: BasketLeg = {
            symbol: 'RELIANCE',
            exchange: 'NSE',
            action: 'BUY',
            quantity: 1,
            pricetype: 'MARKET',
            product: 'CNC',
            price: 0,
            trigger_price: 0,
            disclosed_quantity: 0,
          }
          const place = (l: BasketLeg) =>
            api.place({
              exchange: l.exchange,
              symbol: l.symbol,
              action: l.action,
              quantity: l.quantity,
              pricetype: 'MARKET',
              product: 'CNC',
              price: 0,
              trigger_price: 0,
            })
          const held = async () =>
            (await api.positionbook({ fresh: true })).rows.find(
              (r) => r.symbol === 'RELIANCE' && r.exchange === 'NSE' && r.product === 'CNC',
            )?.quantity ?? 0
          // what the owner's sandbox already holds (in LIVE the positionbook is the broker's)
          await stillAnalyzer()
          const before = await held()
          await stillAnalyzer()
          const placed = await place(leg).catch((e: unknown) => {
            throw new Error(mayBeAtBroker(legText(leg), e))
          })
          if (placed.kind !== 'placed') throw new Error(mayBeAtBroker(legText(leg), placed))
          if (!placed.analyze) {
            // a real buy at the broker: sold back only as far as the broker's books confirm it
            const u = await undoConfirmed(d, 'compat_check', [{ leg, orderid: placed.orderid }], [])
            throw new Error(ownerMessage(LIVE_REPLY, u))
          }
          // the share shows in the sandbox, then exactly it is sold, once
          let bought = 0
          const end = Date.now() + 15_000
          while (Date.now() < end) {
            bought = (await held()) - before
            if (bought >= 1) break
            await wait(500)
          }
          const quantity = Math.min(Math.max(bought, 0), leg.quantity)
          if (quantity === 0) {
            throw new Error(
              ownerMessage('The bought share never showed in the sandbox positionbook.', {
                undone: [],
                left: [`order ${placed.orderid} ${legText(leg)}: check the sandbox`],
              }),
            )
          }
          const closed = await closeExact(
            d,
            place,
            { ...leg, action: 'SELL', quantity },
            { of: placed.orderid },
          )
          if (closed.live) throw new Error(ownerMessage(LIVE_REPLY, closed))
          if (closed.left.length > 0) {
            throw new Error(ownerMessage('The sell-back did not go through.', closed))
          }
          // back to what it was
          let now = before + quantity
          const flatEnd = Date.now() + 15_000
          while (Date.now() < flatEnd) {
            await stillAnalyzer()
            now = await held()
            if (now === before) break
            await wait(500)
          }
          expect(now).toBe(before)
        },
      )
    })

    describe('chart', () => {
      const api = (): Pick<Api, 'call'> => ({
        call: (id, body, schema, o) => http.request(id, body, schema, o),
      })
      const day = (ms: number) => new Date(ms).toISOString().slice(0, 10)

      real('chart: 5m history for NSE RELIANCE over 5 days, ascending', async () => {
        safe()
        const now = Date.now()
        // 5 trading days can span 9 calendar days, over a weekend and a holiday
        const { rows, dropped } = await http.request(
          'history',
          {
            symbol: 'RELIANCE',
            exchange: 'NSE',
            interval: '5m',
            start_date: day(now - 9 * 86_400_000),
            end_date: day(now),
          },
          HistorySchema,
        )
        expect(dropped).toBe(0)
        expect(rows.length).toBeGreaterThan(0)
        const times = rows.map((r) => r.timestamp)
        expect(times).toEqual([...times].sort((a, b) => a - b))
        expect(new Set(times).size).toBe(times.length)
      })

      real(
        "chart: intervals include 5m and D; the calendar's NSE window is 09:15–15:30 IST after the TZ check",
        async () => {
          safe()
          const raw = await http.request('intervals', {}, IntervalsSchema)
          const offered = chartIntervals(raw, false)
          expect(offered).toEqual(expect.arrayContaining(['5m', 'D']))

          const cal = await loadCalendars(api(), Date.now())
          console.info(`chart calendar source: ${cal.source} (${istDate(Date.now())})`)
          // on 'defaults' the reads failed: the window then is the app's, so say so
          expect(cal.source).toBe('server')
          expect(cal.calendars.NSE?.sessions[0]).toMatch(/^0915-1530/)
        },
      )

      real('chart: an emulated Depth subscription ticks within 10 s', async () => {
        safe()
        if (!wsUrl) return console.info('chart depth tick skipped: the server names no live feed')
        if (!isExchangeOpen('NSE', Date.now())) {
          return console.info('chart depth tick skipped: NSE is outside 09:15-15:30 IST')
        }
        // the container's feed and tick store: the emulation rides the app's own socket
        const { realtime, store } = session().s
        const emulation = createWsEmulation({
          realtime,
          store,
          // 'fail' mode never polls
          polling: { register: () => () => {} },
          orderEvents: { subscribe: () => () => {} },
          feedMode: () => 'live',
          whenPolling: 'fail',
          active: () => true,
          post: (m) => queueMicrotask(() => client.deliver([m])),
        })
        const router = createRequestRouter(createChartRoutes(api()))
        const client = createDomClient(async (m) => {
          const msg = m as DomToNative
          if (msg.kind === 'request')
            return (await router(msg, new AbortController().signal)) as never
          if (msg.kind === 'socket') emulation.handle(msg)
          return { status: 202, body: null } as never
        })
        // the chart page's one socket, as its trading glue holds its book
        const socket = createLiveSocket(createBridgedSocketFactory(client))
        const depths: unknown[] = []
        try {
          realtime.start()
          socket.subscribeDepth({ symbol: 'RELIANCE', exchange: 'NSE' }, (d) => depths.push(d), {
            depthLevel: 5,
          })
          await until(() => depths.length > 0, TICK_WITHIN_MS, 'a Depth tick')
          expect(depths.length).toBeGreaterThan(0)
          // ltt per adapter: the broker's trade time rides the depth stream too, else the library
          // would bar a new price on an old trade's minute. Read-only: nothing here is placed.
          await until(
            () => store.get('NSE:RELIANCE')?.ltt !== undefined,
            TICK_WITHIN_MS,
            'a trade time (ltt) on the Depth stream',
          )
          const ltt = store.get('NSE:RELIANCE')?.ltt ?? 0
          console.info(`chart depth ltt: ${Math.round((Date.now() - ltt) / 1000)} s old`)
          expect(Math.abs(Date.now() - ltt)).toBeLessThan(10 * 60_000)
        } finally {
          socket.close()
          emulation.closeAll()
        }
      })
    })

    // The tools' routes and the Greeks (read-only: every call here is a read).
    const toolDeps = () => {
      const fields: FieldGate = { adapt: (_id, body) => body, markUnsupported: () => {} }
      const api: KeyedApi = createApi({ http, scheduler: createScheduler(), fields })
      const clock = createServerClock(() => Date.now())
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
      const options = createOptionsData({ api, queryClient, pid: 'p0123456789ab', clock })
      const master = createSymbolMaster({
        api,
        db: Promise.resolve(createMemoryMasterDb()),
        pid: 'p0123456789ab',
        now: Date.now,
      })
      const deps = testRouteDeps({ options, master, api, now: clock.now })
      return { api, options, master, deps, clock }
    }
    const nearest = async (options: ReturnType<typeof toolDeps>['options']) => {
      const list = await options.expiries('NFO', 'NIFTY', 'options')
      const first = list[0]
      if (first === undefined) throw new Error('no NIFTY option expiry listed')
      return first.replaceAll('-', '')
    }
    const isSuccess = (b: unknown) => (b as { status?: string } | null)?.status === 'success'

    real('tools: each on-device route answers success for NIFTY nearest expiry', async () => {
      safe()
      const { options, deps } = toolDeps()
      const routes = createDeviceRoutes(deps)
      const expiry_date = await nearest(options)
      const body = { underlying: 'NIFTY', exchange: 'NFO', expiry_date }
      const ask = async (method: 'GET' | 'POST', path: string, x: object) => {
        const r = routes.find((v) => v.method === method && v.path === path)
        if (!r) throw new Error(`no route ${method} ${path}`)
        const reply = await r.handle(
          { v: 1, kind: 'request', rid: 1, method, path, ...x },
          new AbortController().signal,
        )
        return { path, status: reply.status, ok: isSuccess(reply.body) }
      }
      const got = [
        await ask('GET', '/search/api/underlyings', { query: { exchange: 'NFO' } }),
        await ask('GET', '/search/api/expiries', {
          query: { exchange: 'NFO', underlying: 'NIFTY', instrumenttype: 'options' },
        }),
        await ask('POST', '/oitracker/api/oi-data', { body }),
        await ask('POST', '/oitracker/api/maxpain', { body }),
        await ask('POST', '/ivsmile/api/iv-smile-data', { body }),
        await ask('POST', '/gex/api/gex-data', { body }),
        await ask('POST', '/gammadensity/api/gamma-data', { body }),
      ]
      expect(got.map((g) => ({ ...g, status: g.status }))).toEqual(
        got.map((g) => ({ path: g.path, status: 200, ok: true })),
      )
    })

    real(
      'tools: the with_greeks mode matches the server on every leg within one unit in the last place',
      async () => {
        safe()
        if (!atLeast(caps.version, '2.0.2.0')) {
          console.info(`with_greeks needs 2.0.2.0; this server is ${caps.version ?? 'unknown'}`)
          return
        }
        const { options } = toolDeps()
        const expiry_date = await nearest(options)
        const raw = await http.request(
          'optionchain',
          {
            underlying: 'NIFTY',
            exchange: 'NFO',
            expiry_date,
            strike_count: 25,
            with_greeks: true,
          },
          OptionChainSchema,
        )
        expect(raw.greeks_included).toBe(true)
        const expiryMs =
          typeof raw.expiry_ts === 'number'
            ? raw.expiry_ts * 1000
            : expiryInstantMs(raw.expiry_date, optionsExchangeOf('NFO'))
        expect(expiryMs).not.toBeNull()
        // priced at the server's own clock, from the forward the chain names
        const now = (raw.server_ts ?? Date.now() / 1000) * 1000
        const forward =
          raw.forward_price ?? chainForward(raw.chain, raw.atm_strike, raw.underlying_ltp)
        const mine = withGreeksChain(raw.chain, {
          forward,
          years: serverYears(expiryMs ?? 0, now).years,
        })
        // server_ts is whole seconds and the server prices at an instant inside that second, so
        // the app's value at both ends of the second bounds the server's (theta most: the day
        // before expiry one second moves it by 2 to 3 units in the 4th decimal, run on 30 Nov).
        const later = withGreeksChain(raw.chain, {
          forward,
          years: serverYears(expiryMs ?? 0, now + 1000).years,
        })
        const UNIT = { iv: 0.01, delta: 1e-4, gamma: 1e-6, theta: 1e-4, vega: 1e-4 } as const
        const FIELD = {
          iv: 'implied_volatility',
          delta: 'delta',
          gamma: 'gamma',
          theta: 'theta',
          vega: 'vega',
        } as const
        let legs = 0
        let exact = 0
        const misses: string[] = []
        raw.chain.forEach((row, i) => {
          for (const side of ['ce', 'pe'] as const) {
            const theirs = row[side]
            const ours = mine[i]?.[side] ?? null
            const oursLater = later[i]?.[side] ?? null
            if (!theirs || theirs.delta === undefined) continue
            legs++
            const keys = Object.keys(UNIT) as (keyof typeof UNIT)[]
            // how far the server's value lies outside the app's range over that second (0 inside)
            const outside = keys.map((k) => {
              const a = theirs[FIELD[k]]
              const b = ours?.[k]
              const c = oursLater?.[k] ?? b
              if (a === undefined || b === undefined || c === undefined) {
                return Number.POSITIVE_INFINITY
              }
              return Math.max(0, Math.min(b, c) - a, a - Math.max(b, c))
            })
            const exactNow = keys.every((k) => {
              const a = theirs[FIELD[k]]
              return a !== undefined && a === ours?.[k]
            })
            if (exactNow) exact++
            else if (
              !outside.every((d, j) => d <= (UNIT[keys[j] as keyof typeof UNIT] ?? 0) * 1.0001)
            ) {
              misses.push(`${row.strike}${side}`)
            }
          }
        })
        expect(legs).toBeGreaterThan(10)
        // The exact share is told, not asserted. The server prices at a sub-second instant that
        // the whole-second server_ts cuts off: against the owner's server on Sat 28 Nov two runs
        // gave 66/102 and 81/102 legs exact and the rest one unit off; on Mon 30 Nov, the day
        // before expiry, 42 legs' theta was 2 to 3 units off. So the gate is the app's range over
        // that second plus one unit; the golden tests, whose instant is known, stay exact.
        console.info(
          `with_greeks: ${exact}/${legs} legs exact (${((exact / legs) * 100).toFixed(0)}%); beyond one unit: ${misses.join(' ') || 'none'}`,
        )
        expect(misses).toEqual([])
      },
    )

    real('tools: the NFO instruments CSV parses and lists NIFTY and BANKNIFTY', async () => {
      safe()
      const { master } = toolDeps()
      expect(await master.ensure('NFO')).toBe('today')
      const { list, source } = await master.underlyingsNow('NFO')
      expect(source).toBe('today')
      expect(list).toEqual(expect.arrayContaining(['NIFTY', 'BANKNIFTY']))
    })

    // Plan F (controller-run, market hours): the new routes of the six pages the app ships, the
    // arbitrage universes and an analyzer basket.
    real(
      'part F: each new route answers success for NIFTY at the nearest expiry',
      async () => {
        safe()
        const { options, deps } = toolDeps()
        const routes = createDeviceRoutes(deps)
        const expiry_date = await nearest(options)
        const base = { underlying: 'NIFTY', exchange: 'NFO' }
        const ask = async (method: 'GET' | 'POST', path: string, x: object = {}) => {
          const r = routes.find((v) => v.method === method && v.path === path)
          if (!r) throw new Error(`no route ${method} ${path}`)
          const reply = await r.handle(
            { v: 1, kind: 'request', rid: 1, method, path, ...x },
            new AbortController().signal,
          )
          return { path, status: reply.status, ok: isSuccess(reply.body), body: reply.body }
        }
        // the legs the strategy charts take: the ATM call and put of the nearest expiry
        const chain = await options.chain(
          { ...base, expiry_date, strike_count: 10 },
          { signal: undefined },
        )
        const atm = chain.chain.find((r) => r.strike === chain.atm_strike)
        const leg = (side: 'ce' | 'pe') => ({
          symbol: atm?.[side]?.symbol,
          exchange: 'NFO',
          side: 'BUY',
          segment: 'OPTION',
          active: true,
          price: atm?.[side]?.ltp ?? 0,
          strike: chain.atm_strike,
          optionType: side === 'ce' ? 'CE' : 'PE',
          expiry: expiry_date,
        })
        expect(atm?.ce?.symbol).toBeTruthy()
        const chart = { ...base, interval: '5m', days: 1, legs: [leg('ce'), leg('pe')] }
        const got = [
          await ask('POST', '/strikeprofile/api/profile-data', {
            body: { ...base, expiry_dates: [expiry_date], range_pct: 5 },
          }),
          await ask('POST', '/volsurface/api/surface-data', {
            body: { ...base, expiry_dates: [expiry_date], strike_count: 10 },
          }),
          await ask('GET', '/ivchart/api/intervals'),
          await ask('POST', '/ivchart/api/iv-data', {
            body: { ...base, expiry_date, interval: '5m', days: 1 },
          }),
          await ask('GET', '/straddle/api/intervals'),
          await ask('POST', '/straddle/api/straddle-data', {
            body: { ...base, expiry_date, interval: '5m', days: 1 },
          }),
          await ask('GET', '/strategybuilder/api/intervals'),
          // the page always names its underlying (the route, like the server's, answers 400 without)
          await ask('GET', '/scalping/api/futures', {
            query: { exchange: 'NFO', underlying: 'NIFTY' },
          }),
          await ask('POST', '/strategybuilder/api/strategy-chart', { body: chart }),
          await ask('POST', '/strategybuilder/api/multi-strike-oi', { body: chart }),
        ]
        expect(got.map(({ path, status, ok }) => ({ path, status, ok }))).toEqual(
          got.map(({ path }) => ({ path, status: 200, ok: true })),
        )
      },
      300_000,
    )

    real(
      'part F: the NFO and MCX universes have pairs',
      async () => {
        safe()
        const { master } = toolDeps()
        const read = await readUniverse(master)
        if (read.kind !== 'ready') throw new Error('no master could be read')
        const of = (exchange: string) => read.universe.pairs.filter((p) => p.exchange === exchange)
        console.info(
          `arbitrage universe: ${read.universe.counts.pairs} pairs across ${read.universe.counts.symbols} futures (NFO ${of('NFO').length}, MCX ${of('MCX').length})`,
        )
        expect(of('NFO').map((p) => p.underlying)).toEqual(expect.arrayContaining(['NIFTY']))
        expect(of('NFO').length).toBeGreaterThan(0)
        expect(of('MCX').length).toBeGreaterThan(0)
      },
      120_000,
    )

    // The two legs are opened with one basketorder and closed with the opposite basketorder of
    // what this test opened (the positionbook's change since before it opened, per symbol, at most
    // the quantity it sent), never placesmartorder and never the whole net: a position the owner
    // already holds in these contracts stays as it was. Analyzer mode only. The server is logged
    // in to a real broker and its mode can flip at any moment, so each send reads the mode just
    // before it goes, and a reply without the sandbox tag (the open's or the close's) is undone at
    // the broker at once, as far as the broker's own books confirm it (fills by order id and the
    // net, at most what was sent), then the test fails saying what was undone and what is left
    // (test/helpers/realBasket.ts).
    real(
      'part F: a two-leg analyzer basket (NIFTY near and next FUT, 1 lot) is placed, matched and closed',
      async () => {
        safe()
        await stillAnalyzer()
        const { master } = toolDeps()
        expect(await master.ensure('NFO')).toBe('today')
        // near and next by expiry date (DD-MMM-YY strings do not sort as text), live ones only
        const expiryAt = (e: string) => expiryInstantMs(e, optionsExchangeOf('NFO'))
        const now = Date.now()
        const futures = ((await master.futures('NFO')) ?? [])
          .filter((r) => r.name === 'NIFTY')
          .flatMap((r) => {
            const at = expiryAt(r.expiry)
            return at !== null && at >= now ? [{ r, at }] : []
          })
          .sort((a, b) => a.at - b.at)
          .map((x) => x.r)
        const [near, next] = futures
        if (!near || !next) throw new Error('no NIFTY near and next future')
        const leg = (
          r: (typeof futures)[number],
          action: 'BUY' | 'SELL',
          quantity: number,
        ): BasketLeg => ({
          symbol: r.symbol,
          exchange: 'NFO',
          action,
          quantity,
          pricetype: 'MARKET',
          product: 'NRML',
          price: 0,
          trigger_price: 0,
          disclosed_quantity: 0,
        })
        const spec: BasketSpec = {
          endpoint: 'basketorder',
          strategy: 'compat_check',
          legs: [leg(near, 'BUY', near.lotsize), leg(next, 'BUY', next.lotsize)],
        }
        const book = orders()
        const symbols = spec.legs.map((l) => l.symbol)
        const netOf = async () => {
          const pb = await book.positionbook()
          return symbols.map(
            (symbol) =>
              pb.rows.find(
                (r) => r.symbol === symbol && r.exchange === 'NFO' && r.product === 'NRML',
              )?.quantity ?? 0,
          )
        }
        const deps = writeDeps()
        // what the owner's sandbox already holds in these two contracts (read in the analyzer: in
        // LIVE the positionbook is the broker's)
        await stillAnalyzer()
        const netBefore = await netOf()
        const before = await book.orderbook({ fresh: true })
        const knownIds = new Set(before.orders.map((o) => o.orderid))
        const sentAt = Date.now()
        // the mode is read again inside, just before the one send
        const opened = await openBasket(deps, spec)
        if (opened.kind === 'refused') throw new Error(LIVE_MODE)
        // it went to the broker: what its books confirmed was sold back at once
        if (opened.kind === 'live') throw new Error(ownerMessage(LIVE_REPLY, opened))
        let failure: unknown = null
        try {
          if (opened.kind === 'unknown') throw new Error(opened.why)
          expect(opened.states).toEqual(['placed', 'placed'])
          const found = await reconcileBasket({
            fetchOrders: () => book.orderbook({ fresh: true }),
            legs: spec.legs,
            sentAt,
            knownIds,
            sleep: wait,
          })
          expect(found.found.map((r) => r !== null)).toEqual([true, true])
        } catch (e) {
          failure = e
        }
        // A lost reply may still fill: the book is read longer for it before the close.
        const known =
          opened.kind === 'sandbox' &&
          opened.states.every((st) => st === 'placed' || st === 'failed')
        const closed = await closeBasket(deps, spec, opened, netBefore, known ? 15_000 : 30_000)
        // the close went to the broker: what its books confirmed was bought back there at once
        if (closed.live) throw new Error(ownerMessage(LIVE_REPLY, closed))
        if (failure !== null) {
          throw closed.left.length > 0 ? new Error(ownerMessage(String(failure), closed)) : failure
        }
        if (closed.left.length > 0)
          throw new Error(ownerMessage('The close left something.', closed))
        // back to what it was for these two symbols ([0, 0] when nothing was held), read in the
        // analyzer only: in LIVE the positionbook is the broker's
        let back: number[] = []
        const end = Date.now() + 15_000
        while (Date.now() < end) {
          await stillAnalyzer()
          back = await netOf()
          if (back.every((q, i) => q === netBefore[i])) break
          await wait(1000)
        }
        expect(back).toEqual(netBefore)
      },
      300_000,
    )

    // Plan B: the checks below arrive with the screens they cover.
    test.todo('tool: portfolio backtest')
    test.todo('tool: SIP backtest')
    test.todo('tool: sector rotation')
  })
}
