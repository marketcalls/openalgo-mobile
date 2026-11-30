import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import net from 'node:net'
import { test } from 'node:test'
import WebSocket from 'ws'
import { PROFILES } from './profiles.mjs'
import { startMockServer } from './server.mjs'
import { postForm, runMain, signIn, within } from './test-helpers.mjs'

const KEY = 'ab'.repeat(32)
const HTML =
  '<!doctype html><html><head><title>OpenAlgo</title></head><body><div id="root"></div></body></html>'
const RELIANCE = { symbol: 'RELIANCE', exchange: 'NSE' }
const ALL = Object.keys(PROFILES)
// 2.0.3.6 and 2.0.3.7 are 2.0.3.5 plus device sign-in (the device tests below).
const FROM_2035 = ['2.0.3.5', '2.0.3.6', '2.0.3.7', 'desktop-1.0.11']

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// Every wait is bounded (within), so a regression fails its test instead of hanging the run.
const isTick = (f) => f.type === 'market_data'

async function mock(t, o = {}) {
  const m = await startMockServer({ rate: 200, authGraceMs: 100, ...o })
  t.after(() => m.close())
  return m
}

async function control(m, patch) {
  const res = await fetch(`${m.origin}/__mock/control`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  })
  assert.equal(res.status, 200, await res.clone().text())
  return res.json()
}

// A client that buffers every frame; next() consumes frames up to the first match.
function open(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url)
    const buffer = []
    let wake = () => {}
    ws.on('message', (raw) => {
      buffer.push(JSON.parse(raw.toString()))
      wake()
    })
    const closing = new Promise((r) => {
      ws.on('close', (code, reason) => r({ code, reason: reason.toString() }))
    })
    const c = {
      ws,
      buffer,
      /** The close code and reason; fails after `ms`. */
      closed: (ms = 2000) => within(closing, ms, 'close'),
      /** The close, or 'open' if the socket is still open after `ms`. */
      outcome: (ms) => within(closing, ms, 'close').catch(() => 'open'),
      send: (o) => ws.send(JSON.stringify(o)),
      ticks: () => buffer.filter(isTick),
      async next(pred, ms = 2000) {
        const deadline = Date.now() + ms
        for (;;) {
          const i = buffer.findIndex(pred)
          if (i >= 0) return buffer.splice(0, i + 1)[i]
          if (Date.now() >= deadline) throw new Error(`no matching frame within ${ms} ms`)
          await new Promise((r) => {
            const timer = setTimeout(r, deadline - Date.now())
            wake = () => {
              clearTimeout(timer)
              r()
            }
          })
        }
      },
    }
    ws.once('open', () => resolve(c))
    ws.once('error', reject)
  })
}

async function authed(m) {
  const c = await open(m.wsUrl)
  c.send({ action: 'authenticate', api_key: KEY })
  const auth = await c.next((f) => f.type === 'auth' || f.status === 'error')
  assert.equal(auth.status, 'success', JSON.stringify(auth))
  return c
}

async function subscribe(c, mode, extra = {}) {
  c.send({ action: 'subscribe', symbols: [RELIANCE], mode, ...extra })
  return c.next((f) => f.type === 'subscribe' || f.status === 'error')
}

// Every frame sent before this one has arrived once its reply is consumed.
function barrier(c) {
  c.send({ action: 'barrier' })
  return c.next((f) => f.code === 'INVALID_ACTION' && f.message === 'Invalid action: barrier')
}

function refused(url) {
  const refusal = new Promise((resolve, reject) => {
    const ws = new WebSocket(url)
    ws.on('unexpected-response', (_req, res) => {
      let body = ''
      res.on('data', (d) => {
        body += d
      })
      res.on('end', () => {
        resolve({ status: res.statusCode, type: res.headers['content-type'] ?? '', body })
        ws.terminate()
      })
    })
    ws.on('open', () => reject(new Error('the upgrade was accepted')))
    ws.on('error', () => {})
  })
  return within(refusal, 2000, 'upgrade refusal')
}

// Sends a raw upgrade request and resets the connection (RST) as soon as the answer arrives,
// before the client half-closes. Resolves with the answer's status line.
function resetAfterRefusal(url) {
  const { hostname, port, pathname } = new URL(url)
  const reset = new Promise((resolve, reject) => {
    const socket = net.connect({ host: hostname, port: Number(port), allowHalfOpen: true })
    socket.on('error', reject)
    socket.once('connect', () => {
      // RFC 6455 4.1: the key is a random 16-byte nonce, base64-encoded.
      const nonce = randomBytes(16).toString('base64')
      socket.write(
        `GET ${pathname} HTTP/1.1\r\nHost: ${hostname}:${port}\r\nUpgrade: websocket\r\n` +
          `Connection: Upgrade\r\nSec-WebSocket-Key: ${nonce}\r\n` +
          'Sec-WebSocket-Version: 13\r\n\r\n',
      )
    })
    socket.once('data', (chunk) => {
      socket.resetAndDestroy()
      resolve(chunk.toString('latin1').split('\r\n')[0])
    })
  })
  return within(reset, 2000, 'upgrade refusal')
}

const inParallel = (profiles, fn) => Promise.all(profiles.map(fn))

// --- Profile table: the WebSocket columns -------------------------------------

test('column 4401: from 2.0.1.6 an unauthenticated socket closes 4401 after the grace', async (t) => {
  await inParallel(ALL, async (profile) => {
    const m = await mock(t, { profile })
    const idle = await open(m.wsUrl)
    const outcome = await idle.outcome(400)
    if (['2.0.1.6', '2.0.2.0', ...FROM_2035].includes(profile)) {
      assert.deepEqual(outcome, { code: 4401, reason: 'auth timeout' }, profile)
    } else assert.equal(outcome, 'open', profile)
  })
  const m = await mock(t)
  const c = await authed(m)
  await sleep(300)
  assert.equal(c.ws.readyState, WebSocket.OPEN)
})

test('column orderStream: subscribe_orders from 2.0.1.6, INVALID_ACTION before', async (t) => {
  await inParallel(ALL, async (profile) => {
    const m = await mock(t, { profile })
    const c = await authed(m)
    c.send({ action: 'subscribe_orders' })
    const reply = await c.next(() => true)
    if (['1.0.0.41', '2.0.0.0'].includes(profile)) {
      assert.deepEqual(reply, {
        status: 'error',
        code: 'INVALID_ACTION',
        message: 'Invalid action: subscribe_orders',
      })
    } else {
      assert.deepEqual(reply, {
        type: 'subscribe_orders',
        status: 'success',
        message: 'Subscribed to order updates',
      })
    }
  })
})

test('column 1012: a broker logout closes 1012 from 2.0.3.5; older sockets stay open, silent', async (t) => {
  await inParallel(ALL, async (profile) => {
    const m = await mock(t, { profile })
    const c = await authed(m)
    await subscribe(c, 1)
    await c.next(isTick)
    await control(m, { brokerLoggedOut: true })
    if (FROM_2035.includes(profile)) {
      assert.deepEqual(await c.closed(), { code: 1012, reason: 'Broker credentials changed' })
      const again = await open(m.wsUrl)
      again.send({ action: 'authenticate', api_key: KEY })
      assert.deepEqual(await again.next(() => true), {
        status: 'error',
        code: 'BROKER_ERROR',
        message: 'No broker configuration found for user',
      })
    } else {
      await barrier(c)
      await sleep(250)
      assert.equal(c.ticks().length, 0, profile)
      assert.equal(c.ws.readyState, WebSocket.OPEN, profile)
    }
  })
})

test('column omitAbsent: absent tick fields are omitted from 2.0.3.5, sent as 0 before', async (t) => {
  await inParallel(ALL, async (profile) => {
    const m = await mock(t, { profile })
    await control(m, { absentFields: ['close'] })
    const c = await authed(m)
    await subscribe(c, 2)
    const { data } = await c.next(isTick)
    assert.ok(data.ltp > 0)
    if (FROM_2035.includes(profile)) {
      // an equity's oi is absent too
      assert.ok(!('close' in data) && !('oi' in data), JSON.stringify(data))
    } else {
      assert.equal(data.close, 0, profile)
      assert.equal(data.oi, 0, profile)
    }
  })
})

test('from 2.0.0.0 every profile answers a WS ping with a pong', async (t) => {
  await inParallel(ALL, async (profile) => {
    const m = await mock(t, { profile })
    const c = await open(m.wsUrl)
    c.send({ action: 'ping' })
    const reply = await c.next(() => true)
    if (profile === '1.0.0.41') {
      assert.deepEqual(reply, {
        status: 'error',
        code: 'INVALID_ACTION',
        message: 'Invalid action: ping',
      })
    } else {
      assert.equal(reply.type, 'pong')
      assert.equal(reply.status, 'success')
      assert.ok(Math.abs(reply.server_timestamp - Date.now()) < 5000)
    }
  })
})

// --- Auth, frames and subscriptions ---------------------------------------------

test('auth: the S11 success frame, key errors, and NOT_AUTHENTICATED before auth', async (t) => {
  const m = await mock(t)
  const c = await open(m.wsUrl)
  c.send({ action: 'subscribe', symbols: [RELIANCE], mode: 1 })
  assert.equal((await c.next(() => true)).code, 'NOT_AUTHENTICATED')
  c.send({ action: 'authenticate' })
  assert.deepEqual(await c.next(() => true), {
    status: 'error',
    code: 'AUTHENTICATION_ERROR',
    message: 'API key is required',
  })
  c.send({ action: 'authenticate', api_key: 'cd'.repeat(32) })
  assert.equal((await c.next(() => true)).message, 'Invalid API key')
  c.send({ action: 'authenticate', api_key: KEY })
  const ok = await c.next(() => true)
  assert.deepEqual(Object.keys(ok).sort(), [
    'broker',
    'message',
    'status',
    'supported_features',
    'type',
    'user_id',
  ])
  assert.equal(ok.type, 'auth')
  assert.equal(ok.message, 'Authentication successful')
  assert.deepEqual(ok.supported_features, { ltp: true, quote: true, depth: true })
})

test('ticks carry the S11 frame, with the fields of their mode', async (t) => {
  const m = await mock(t)
  const c = await authed(m)
  await subscribe(c, 1)
  const ltp = await c.next(isTick)
  assert.deepEqual(Object.keys(ltp).sort(), [
    'broker',
    'data',
    'exchange',
    'mode',
    'symbol',
    'type',
  ])
  assert.equal(ltp.mode, 1)
  assert.deepEqual(Object.keys(ltp.data).sort(), ['ltp', 'ltt'])
  await subscribe(c, 2)
  const quote = await c.next((f) => isTick(f) && f.mode === 2)
  for (const f of ['ltp', 'ltt', 'open', 'high', 'low', 'close', 'volume', 'average_price']) {
    assert.equal(typeof quote.data[f], 'number', f)
  }
  assert.equal(typeof quote.data.total_buy_quantity, 'number')
  assert.equal(typeof quote.data.total_sell_quantity, 'number')
})

test('the ack mode echoes the request on 2.0.0.0 and is the label on 2.0.3.5', async (t) => {
  for (const [profile, mode] of [
    ['2.0.0.0', 3],
    ['2.0.3.5', 'Depth'],
  ]) {
    const m = await mock(t, { profile })
    const c = await authed(m)
    const ack = await subscribe(c, 3, { depth: 5 })
    assert.equal(ack.status, 'success')
    assert.equal(ack.message, 'Subscription processing complete')
    assert.deepEqual(ack.subscriptions[0], {
      ...RELIANCE,
      status: 'success',
      mode,
      depth: 5,
      broker: ack.broker,
    })
  }
})

test('a numeric per-symbol unsubscribe stops ticks; a string mode on 2.0.0.0 does not', async (t) => {
  const cases = [
    ['2.0.0.0', 2, true],
    ['2.0.3.5', 2, true],
    ['2.0.0.0', 'Quote', false],
    ['2.0.3.5', 'Quote', true],
  ]
  await inParallel(cases, async ([profile, mode, stops]) => {
    const m = await mock(t, { profile })
    const c = await authed(m)
    await subscribe(c, 2)
    await c.next(isTick)
    c.send({ action: 'unsubscribe', symbols: [{ ...RELIANCE, mode }], mode })
    const ack = await c.next((f) => f.type === 'unsubscribe')
    assert.equal(ack.status, 'success')
    assert.equal(ack.successful.length, 1)
    await sleep(250)
    assert.equal(c.ticks().length === 0, stops, `${profile} ${mode}`)
  })
})

test('control maxDepth: the ack and the ticks follow the adapter depth (5, 20 or 30)', async (t) => {
  const m = await mock(t)
  for (const [maxDepth, requested, depth] of [
    [20, 20, 20],
    [5, 20, 5],
    [30, 30, 30],
  ]) {
    await control(m, { maxDepth })
    const c = await authed(m)
    const ack = await subscribe(c, 3, { depth: requested })
    assert.equal(ack.subscriptions[0].depth, depth)
    const { data } = await c.next(isTick)
    assert.equal(data.depth.buy.length, depth)
    assert.equal(data.depth.sell.length, depth)
    assert.deepEqual(Object.keys(data.depth.buy[0]).sort(), ['orders', 'price', 'quantity'])
    assert.ok(data.depth.buy[0].price < data.depth.sell[0].price)
    assert.equal(typeof data.close, 'number')
    c.ws.close()
  }
})

test('control ackEchoesDepth: the ack says 20 while ticks carry 5 levels', async (t) => {
  const m = await mock(t)
  await control(m, { maxDepth: 5, ackEchoesDepth: true })
  const c = await authed(m)
  const ack = await subscribe(c, 3, { depth: 20 })
  assert.equal(ack.subscriptions[0].depth, 20)
  const { data } = await c.next(isTick)
  assert.equal(data.depth.buy.length, 5)
  assert.equal(data.depth.sell.length, 5)
})

test('control wsBrokerError: auth answers BROKER_ERROR and the socket stays open', async (t) => {
  const m = await mock(t)
  await control(m, { wsBrokerError: true })
  const c = await open(m.wsUrl)
  c.send({ action: 'authenticate', api_key: KEY })
  assert.deepEqual(await c.next(() => true), {
    status: 'error',
    code: 'BROKER_ERROR',
    message: 'No broker configuration found for user',
  })
  const ack = await subscribe(c, 1)
  assert.deepEqual(ack, {
    status: 'error',
    code: 'BROKER_ERROR',
    message: 'Broker adapter not found',
  })
  await sleep(250)
  assert.equal(c.ws.readyState, WebSocket.OPEN)
  assert.equal(c.ticks().length, 0)
})

test('control wsPingUnsupported: ping gets INVALID_ACTION', async (t) => {
  const m = await mock(t)
  await control(m, { wsPingUnsupported: true })
  const c = await authed(m)
  c.send({ action: 'ping' })
  assert.deepEqual(await c.next(() => true), {
    status: 'error',
    code: 'INVALID_ACTION',
    message: 'Invalid action: ping',
  })
})

test('control emitOrderUpdate reaches only subscribe_orders subscribers', async (t) => {
  const m = await mock(t)
  const subscriber = await authed(m)
  const other = await authed(m)
  subscriber.send({ action: 'subscribe_orders' })
  await subscriber.next((f) => f.type === 'subscribe_orders')
  await control(m, { analyzer: true })
  await control(m, { emitOrderUpdate: { orderid: 'X1', order_status: 'rejected' } })
  const update = await subscriber.next((f) => f.type === 'order_update')
  assert.equal(update.orderid, 'X1')
  assert.equal(update.order_status, 'rejected')
  assert.equal(update.mode, 'analyze')
  for (const f of ['user_id', 'broker', 'symbol', 'exchange', 'action', 'quantity', 'price']) {
    assert.ok(f in update, f)
  }
  // `other` has no subscriptions, so the first frame it gets must be the barrier's reply.
  other.send({ action: 'barrier' })
  assert.equal((await other.next(() => true)).message, 'Invalid action: barrier')
})

test('control silenceFeed stops ticks until it is cleared', async (t) => {
  const m = await mock(t)
  const c = await authed(m)
  await subscribe(c, 2)
  await c.next(isTick)
  await control(m, { silenceFeed: true })
  await barrier(c)
  await sleep(250)
  assert.equal(c.ticks().length, 0)
  assert.equal(c.ws.readyState, WebSocket.OPEN)
  await control(m, { silenceFeed: false })
  await c.next(isTick)
})

test('control closeSockets closes every socket with the code (1006 drops them)', async (t) => {
  const m = await mock(t)
  const a = await authed(m)
  const b = await open(m.wsUrl)
  await control(m, { closeSockets: 4000 })
  assert.equal((await a.closed()).code, 4000)
  assert.equal((await b.closed()).code, 4000)
  const c = await authed(m)
  await control(m, { closeSockets: 1006 })
  assert.equal((await c.closed()).code, 1006)
})

test('a ban refuses the upgrade with 403 in the ban form', async (t) => {
  const m = await mock(t)
  await control(m, { banned: 'text' })
  const text = await refused(m.wsUrl)
  assert.equal(text.status, 403)
  assert.match(text.type, /^text\/plain/)
  assert.equal(text.body, 'Access Denied: Your IP has been banned')
  await control(m, { banned: 'json' })
  const json = await refused(m.wsUrl)
  assert.equal(json.status, 403)
  assert.deepEqual(JSON.parse(json.body), { error: 'Access Denied' })
})

test('a WS upgrade on the REST port gets the 404 html page', async (t) => {
  const m = await mock(t, { wsPort: 'off' })
  assert.equal(m.wsUrl, null)
  const r = await refused(`${m.origin.replace('http', 'ws')}/ws`)
  assert.equal(r.status, 404)
  assert.match(r.type, /^text\/html/)
  assert.equal(r.body, HTML)
})

test('a client reset after an upgrade refusal (REST-port 404, ban 403) leaves the mock up', async (t) => {
  const m = await mock(t)
  assert.match(await resetAfterRefusal(`${m.origin.replace('http', 'ws')}/ws`), / 404 /)
  await control(m, { banned: 'json' })
  assert.match(await resetAfterRefusal(m.wsUrl), / 403 /)
  // The server sees the RST on its next read; an unhandled 'error' there would throw here.
  await sleep(100)
  await control(m, { banned: false })
  const c = await authed(m)
  assert.equal(c.ws.readyState, WebSocket.OPEN)
})

test('GET /__mock/control returns the state plus request and WS stats', async (t) => {
  const m = await mock(t)
  const c = await authed(m)
  c.send({ action: 'authenticate', api_key: 'cd'.repeat(32) })
  await c.next((f) => f.code === 'AUTHENTICATION_ERROR')
  await refused(`${m.origin.replace('http', 'ws')}/ws`)
  for (const path of ['/api/v1/funds', '/api/v1/funds', '/auth/app-info']) {
    await fetch(m.origin + path, { method: path.startsWith('/api') ? 'POST' : 'GET' })
  }
  const state = await (await fetch(`${m.origin}/__mock/control`)).json()
  assert.equal(state.profile, '2.0.3.7')
  assert.equal(state.maxDepth, 5)
  assert.equal(state.banned, false)
  assert.deepEqual(state.stats, {
    requests: { funds: 2, '/auth/app-info': 1, '/ws': 1 },
    wsConnections: 1,
    wsAuthAttempts: 2,
    lastBody: {},
    device: {
      codeRequests: 0,
      polls: 0,
      refreshes: 0,
      revokes: 0,
      pending: [],
      grants: [],
      lastAuth: { funds: 'none' },
      mcpHits: {},
    },
    // the default profile, 2.0.3.7, is the one with chart sync's counters
    chartSync: {
      stateReads: 0,
      notModified: 0,
      moduleReads: {},
      instrumentReads: 0,
      lastQuery: null,
      lastIfNoneMatch: null,
      lastAuth: {},
      gzipReplies: 0,
    },
    orders: {},
  })
})

// --- Device sign-in: access_token on the feed (2.0.3.7; PRD "WebSocket proxy") ------------

// The PRD's sentences, and the server's (websocket_proxy/device_auth.py) where the PRD has none.
const LAPSED = "Your device's sign-in has lapsed. Refresh it and connect again."
const NOT_VALID = "This device's sign-in is not valid. Sign in again from the app."
const SIGNED_OUT = 'This device was signed out. Sign in again from the app.'
const SWITCH = 'This connection is already signed in another way. Open a new connection.'
const NOT_FOR_DEVICES = 'Signed-in devices cannot do that on the live feed.'
const authError = (message) => ({ status: 'error', code: 'AUTHENTICATION_ERROR', message })
const notPermitted = (message) => ({ status: 'error', code: 'NOT_PERMITTED', message })
const isAuthReply = (f) => f.type === 'auth' || f.status === 'error'

/** A 2.0.3.7 mock; `clock.t` is device sign-in's clock, moved only by the test. */
async function deviceMock(t, o = {}) {
  const clock = { t: Date.now() }
  const m = await mock(t, { profile: '2.0.3.7', now: () => clock.t, ...o })
  return Object.assign(m, { clock })
}

async function tokenSocket(m, token) {
  const c = await open(m.wsUrl)
  c.send({ action: 'authenticate', access_token: token })
  return { c, reply: await c.next(isAuthReply) }
}

async function deviceSocket(m, token) {
  const { c, reply } = await tokenSocket(m, token)
  assert.equal(reply.status, 'success', JSON.stringify(reply))
  return c
}

// barrier() for a device socket, which is refused an unknown action: a ping and its pong.
function devBarrier(c) {
  c.send({ action: 'ping' })
  return c.next((f) => f.type === 'pong')
}

const refreshed = async (m, refreshToken) =>
  (
    await postForm(m, '/oauth/device/token', {
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: 'openalgo-mobile',
    })
  ).json

test('device auth: the PRD success frame, then subscriptions and order updates as for the key', async (t) => {
  const m = await deviceMock(t)
  const tokens = await signIn(m)
  const { c, reply } = await tokenSocket(m, tokens.access_token)
  assert.deepEqual(Object.keys(reply), [
    'type',
    'status',
    'message',
    'broker',
    'user_id',
    'auth_method',
    'scopes',
    'expires_at',
    'supported_features',
  ])
  const exp = JSON.parse(Buffer.from(tokens.access_token.split('.')[1], 'base64url')).exp
  assert.deepEqual(reply, {
    type: 'auth',
    status: 'success',
    message: 'Authentication successful',
    broker: 'zerodha',
    user_id: 'mock',
    auth_method: 'device',
    scopes: ['read:market', 'read:account', 'write:orders'],
    expires_at: exp,
    supported_features: { ltp: true, quote: true, depth: true },
  })
  const ack = await subscribe(c, 1)
  assert.equal(ack.status, 'success')
  await c.next(isTick)
  c.send({ action: 'subscribe_orders' })
  await c.next((f) => f.type === 'subscribe_orders' && f.status === 'success')
  await control(m, { emitOrderUpdate: { orderid: 'D1' } })
  assert.equal((await c.next((f) => f.type === 'order_update')).orderid, 'D1')
  // The `auth` alias works, and the socket outlives the auth deadline.
  const alias = await open(m.wsUrl)
  alias.send({ type: 'auth', access_token: tokens.access_token })
  assert.equal((await alias.next(isAuthReply)).auth_method, 'device')
  await sleep(250)
  assert.equal(alias.ws.readyState, WebSocket.OPEN)
  const state = await (await fetch(`${m.origin}/__mock/control`)).json()
  assert.equal(state.stats.wsAuthAttempts, 2)
})

test('device auth failures: the PRD sentences, nothing recorded, and the third closes 1008', async (t) => {
  const m = await deviceMock(t)
  const stale = await signIn(m)
  await control(m, { deviceExpireAccess: true })
  const revoked = await signIn(m)
  const live = await signIn(m)
  await control(m, { deviceRevoke: { device_id: revoked.device_id } })
  const c = await open(m.wsUrl)
  c.send({ action: 'authenticate', access_token: 'not.a.token' })
  assert.deepEqual(await c.next(() => true), authError(NOT_VALID))
  c.send({ action: 'authenticate', access_token: stale.access_token })
  assert.deepEqual(await c.next(() => true), authError(LAPSED))
  c.send({ action: 'subscribe', symbols: [RELIANCE], mode: 1 })
  assert.equal((await c.next(() => true)).code, 'NOT_AUTHENTICATED')
  c.send({ action: 'authenticate', access_token: revoked.access_token })
  assert.deepEqual(await c.next(() => true), authError(SIGNED_OUT))
  assert.deepEqual(await c.closed(), { code: 1008, reason: 'too many failed sign-ins' })

  // Two failures, then a good token: signed in, and the count starts again.
  const d = await open(m.wsUrl)
  d.send({ action: 'authenticate', access_token: '' })
  d.send({ action: 'authenticate', access_token: 42 })
  d.send({ action: 'authenticate', access_token: live.access_token })
  assert.deepEqual(await d.next(() => true), authError(NOT_VALID))
  assert.deepEqual(await d.next(() => true), authError(NOT_VALID))
  assert.equal((await d.next(() => true)).auth_method, 'device')
  d.send({ action: 'authenticate', access_token: 'not.a.token' })
  d.send({ action: 'authenticate', access_token: 'not.a.token' })
  assert.deepEqual(await d.next(() => true), authError(NOT_VALID))
  assert.deepEqual(await d.next(() => true), authError(NOT_VALID))
  assert.equal(await d.outcome(150), 'open')
  // A third on the signed-in socket closes it too.
  d.send({ action: 'authenticate', access_token: 'not.a.token' })
  assert.equal((await d.closed()).code, 1008)

  await control(m, { deviceAuth: 'off' })
  const off = await tokenSocket(m, live.access_token)
  assert.deepEqual(off.reply, authError('Device sign-in is turned off on this server.'))
  await control(m, { deviceAuth: 'not_ready' })
  const notReady = await tokenSocket(m, live.access_token)
  assert.deepEqual(
    notReady.reply,
    authError('Device sign-in is not ready on this server. Use your API key for now.'),
  )
})

test('an api_key takes today’s path whatever else the frame carries; before 2.0.3.7 a token is no key', async (t) => {
  const m = await deviceMock(t)
  const tokens = await signIn(m)
  const c = await open(m.wsUrl)
  c.send({ action: 'authenticate', api_key: KEY, access_token: 'junk' })
  const ok = await c.next(() => true)
  assert.equal(ok.status, 'success')
  assert.equal('auth_method' in ok, false)
  const wrong = await open(m.wsUrl)
  wrong.send({ action: 'authenticate', apikey: 'cd'.repeat(32), access_token: tokens.access_token })
  assert.equal((await wrong.next(() => true)).message, 'Invalid API key')
  // An empty key is no key: the token decides.
  const empty = await open(m.wsUrl)
  empty.send({ action: 'authenticate', api_key: '', access_token: tokens.access_token })
  assert.equal((await empty.next(() => true)).auth_method, 'device')
  // Key failures never close a socket.
  for (let i = 0; i < 3; i++) c.send({ action: 'authenticate', api_key: 'x' })
  for (let i = 0; i < 3; i++) await c.next((f) => f.message === 'Invalid API key')
  assert.equal(await c.outcome(150), 'open')

  const old = await mock(t, { profile: '2.0.3.5' })
  const legacy = await open(old.wsUrl)
  legacy.send({ action: 'authenticate', access_token: tokens.access_token })
  assert.deepEqual(await legacy.next(() => true), authError('API key is required'))
})

test('method switch: refused with the PRD sentence; the socket keeps how it signed in', async (t) => {
  const m = await deviceMock(t)
  const tokens = await signIn(m)
  const keyed = await authed(m)
  await subscribe(keyed, 1)
  keyed.send({ action: 'authenticate', access_token: tokens.access_token })
  assert.deepEqual(await keyed.next((f) => f.status === 'error'), authError(SWITCH))
  await keyed.next(isTick)
  const dev = await deviceSocket(m, tokens.access_token)
  dev.send({ action: 'authenticate', api_key: KEY })
  assert.deepEqual(await dev.next(() => true), authError(SWITCH))
  // Neither credential: today's answer, and still signed in.
  dev.send({ action: 'authenticate' })
  assert.deepEqual(await dev.next(() => true), authError('API key is required'))
  // Still a device socket: revoking the device closes it.
  await control(m, { deviceRevoke: true })
  assert.equal((await dev.closed()).code, 4403)
  assert.equal(await keyed.outcome(100), 'open')
})

test('re-auth on the open socket: the same device keeps its subscriptions; another is refused', async (t) => {
  const m = await deviceMock(t)
  const first = await signIn(m)
  const c = await deviceSocket(m, first.access_token)
  await subscribe(c, 2)
  await c.next(isTick)
  c.send({ action: 'subscribe_orders' })
  await c.next((f) => f.type === 'subscribe_orders')
  m.clock.t += 600_000
  const next = await refreshed(m, first.refresh_token)
  c.send({ action: 'authenticate', access_token: next.access_token })
  const exp = JSON.parse(Buffer.from(next.access_token.split('.')[1], 'base64url')).exp
  assert.deepEqual(await c.next((f) => f.type === 'auth'), {
    type: 'auth',
    status: 'success',
    message: 'Sign-in renewed',
    reauthenticated: true,
    auth_method: 'device',
    user_id: 'mock',
    scopes: ['read:market', 'read:account', 'write:orders'],
    expires_at: exp,
  })
  c.buffer.length = 0
  await c.next(isTick)
  const other = await signIn(m)
  c.send({ action: 'authenticate', access_token: other.access_token })
  assert.deepEqual(
    await c.next((f) => f.status === 'error'),
    authError('This connection is signed in for another device. Open a new connection.'),
  )
  // Still the first device's socket: signing the other out leaves it open.
  await control(m, { deviceRevoke: { device_id: other.device_id } })
  assert.equal(await c.outcome(150), 'open')
  // A narrower token drops what it no longer allows, released as unsubscribe_all answers, and
  // the reply names what went.
  const narrow = await refreshed(m, next.refresh_token)
  const accountOnly = (
    await postForm(m, '/oauth/device/token', {
      grant_type: 'refresh_token',
      refresh_token: narrow.refresh_token,
      client_id: 'openalgo-mobile',
      scope: 'read:account',
    })
  ).json
  c.send({ action: 'authenticate', access_token: accountOnly.access_token })
  const released = await c.next((f) => f.type === 'unsubscribe')
  assert.deepEqual(
    released.successful.map((x) => [x.exchange, x.symbol]),
    [['NSE', 'RELIANCE']],
  )
  const renewed = await c.next((f) => f.reauthenticated === true)
  assert.deepEqual(renewed.scopes, ['read:account'])
  assert.deepEqual(renewed.dropped, ['read:market'])
  await devBarrier(c)
  c.buffer.length = 0
  await sleep(150)
  assert.equal(c.ticks().length, 0)
  // Order updates were allowed before and still are.
  await control(m, { emitOrderUpdate: { orderid: 'R1' } })
  assert.equal((await c.next((f) => f.type === 'order_update')).orderid, 'R1')
  // And narrower still: market data only drops the order stream.
  const marketOnly = await signIn(m, { scopes: ['read:market', 'read:account'] })
  const d = await deviceSocket(m, marketOnly.access_token)
  d.send({ action: 'subscribe_orders' })
  await d.next((f) => f.type === 'subscribe_orders')
  const toMarket = (
    await postForm(m, '/oauth/device/token', {
      grant_type: 'refresh_token',
      refresh_token: marketOnly.refresh_token,
      client_id: 'openalgo-mobile',
      scope: 'read:market',
    })
  ).json
  d.send({ action: 'authenticate', access_token: toMarket.access_token })
  assert.deepEqual((await d.next((f) => f.reauthenticated === true)).dropped, ['read:account'])
})

test('a re-auth that finds its own device signed out closes the socket 4403 at once', async (t) => {
  const m = await deviceMock(t)
  // A grant with Trading ends 90 days after approval, and the last access token ends with it.
  const DAY = 86_400_000
  const start = m.clock.t
  let tokens = await signIn(m)
  for (const day of [29, 58, 87]) {
    m.clock.t = start + day * DAY
    tokens = await refreshed(m, tokens.refresh_token)
  }
  m.clock.t = start + 90 * DAY - 300_000
  tokens = await refreshed(m, tokens.refresh_token)
  assert.equal(tokens.expires_in, 300)
  const c = await deviceSocket(m, tokens.access_token)
  // Past the grant's end, within the token's leeway: the token is genuine, its device is not.
  m.clock.t = start + 90 * DAY + 5_000
  c.send({ action: 'authenticate', access_token: tokens.access_token })
  assert.deepEqual(await c.next(() => true), authError(SIGNED_OUT))
  assert.deepEqual(await c.closed(), { code: 4403, reason: 'device signed out' })
})

test('scopes per action: NOT_PERMITTED with the PRD sentences, checked on the derived action', async (t) => {
  const m = await deviceMock(t)
  const market = await signIn(m, { scopes: ['read:market'] })
  const account = await signIn(m, { scopes: ['read:account'] })
  const noAccount = notPermitted('This device was not given account access.')
  const noMarket = notPermitted('This device was not given market data access.')
  const a = await deviceSocket(m, market.access_token)
  assert.equal((await subscribe(a, 1)).status, 'success')
  a.send({ action: 'subscribe_orders' })
  assert.deepEqual(await a.next((f) => f.status === 'error'), noAccount)
  a.send({ type: 'unsubscribe_orders' })
  assert.deepEqual(await a.next((f) => f.status === 'error'), noAccount)
  const b = await deviceSocket(m, account.access_token)
  for (const frame of [
    { action: 'subscribe', symbols: [RELIANCE], mode: 1 },
    { type: 'subscribe', symbols: [RELIANCE], mode: 1 },
    { action: 'unsubscribe', symbols: [RELIANCE] },
    { action: 'unsubscribe_all' },
  ]) {
    b.send(frame)
    assert.deepEqual(await b.next(() => true), noMarket, JSON.stringify(frame))
  }
  b.send({ action: 'subscribe_orders' })
  assert.equal((await b.next(() => true)).type, 'subscribe_orders')
  b.send({ action: 'ping' })
  assert.equal((await b.next(() => true)).type, 'pong')
  // An action not in the PRD's table is refused for a device socket, before its handler; the
  // table's own actions go on to theirs (the mock has no get_broker_info).
  for (const frame of [{ action: 'barrier' }, { type: 'nonsense' }, { symbols: [] }]) {
    b.send(frame)
    assert.deepEqual(await b.next(() => true), notPermitted(NOT_FOR_DEVICES), JSON.stringify(frame))
  }
  b.send({ action: 'get_broker_info' })
  assert.equal((await b.next(() => true)).code, 'INVALID_ACTION')
  // A key socket is answered as today.
  const keyed = await authed(m)
  await barrier(keyed)
})

test('a lapsed device socket is refused what needs a scope until the sweep closes it', async (t) => {
  // No sweep during the test, so only the dispatch check is seen.
  const m = await deviceMock(t, { sweepMs: 600_000 })
  await control(m, { deviceAccessTtlS: 60 })
  const tokens = await signIn(m)
  const c = await deviceSocket(m, tokens.access_token)
  // 60 s of token and the 30 s grace.
  m.clock.t += 91_000
  for (const frame of [
    { action: 'subscribe', symbols: [RELIANCE], mode: 1 },
    { action: 'subscribe_orders' },
  ]) {
    c.send(frame)
    assert.deepEqual(await c.next(() => true), authError(LAPSED), JSON.stringify(frame))
  }
  c.send({ action: 'ping' })
  assert.equal((await c.next(() => true)).type, 'pong')
  // A fresh token on the open socket lifts it.
  const next = await refreshed(m, tokens.refresh_token)
  c.send({ action: 'authenticate', access_token: next.access_token })
  await c.next((f) => f.reauthenticated === true)
  assert.equal((await subscribe(c, 1)).status, 'success')
})

test('the sweep closes a device socket deviceWsGraceMs past exp with 4401; key sockets stay', async (t) => {
  const m = await deviceMock(t)
  await control(m, { deviceAccessTtlS: 60 })
  const tokens = await signIn(m)
  const dev = await deviceSocket(m, tokens.access_token)
  const keyed = await authed(m)
  // 60 s of token and 30 s of grace: not yet at 89 s.
  m.clock.t += 89_000
  assert.equal(await dev.outcome(1300), 'open')
  m.clock.t += 2_000
  assert.deepEqual(await dev.closed(1500), { code: 4401, reason: 'sign-in expired' })
  assert.equal(keyed.ws.readyState, WebSocket.OPEN)

  // A re-auth moves the socket's expiry; deviceExpireAccess with no grace closes it at once.
  await control(m, { deviceWsGraceMs: 0 })
  const again = await signIn(m)
  const c = await deviceSocket(m, again.access_token)
  m.clock.t += 50_000
  const later = await refreshed(m, again.refresh_token)
  c.send({ action: 'authenticate', access_token: later.access_token })
  await c.next((f) => f.reauthenticated === true)
  m.clock.t += 20_000
  assert.equal(await c.outcome(1300), 'open')
  await control(m, { deviceExpireAccess: true })
  assert.equal((await c.closed(1500)).code, 4401)
  assert.equal(keyed.ws.readyState, WebSocket.OPEN)
})

test('signing a device out closes its sockets 4403 at once: the control, revoke, and refresh reuse', async (t) => {
  const m = await deviceMock(t)
  const a = await signIn(m)
  const b = await signIn(m)
  const c = await signIn(m)
  const a1 = await deviceSocket(m, a.access_token)
  const a2 = await deviceSocket(m, a.access_token)
  const b1 = await deviceSocket(m, b.access_token)
  const c1 = await deviceSocket(m, c.access_token)
  const keyed = await authed(m)
  const started = Date.now()
  await control(m, { deviceRevoke: { device_id: a.device_id } })
  for (const s of [a1, a2])
    assert.deepEqual(await s.closed(), { code: 4403, reason: 'device signed out' })
  assert.ok(Date.now() - started < 500)
  assert.equal(await b1.outcome(100), 'open')
  await postForm(m, '/oauth/device/revoke', {
    token: b.refresh_token,
    client_id: 'openalgo-mobile',
  })
  assert.equal((await b1.closed()).code, 4403)
  const c2 = await refreshed(m, c.refresh_token)
  await refreshed(m, c2.refresh_token)
  assert.equal(await c1.outcome(100), 'open')
  // c's first token again, its successor used: reuse.
  assert.equal((await refreshed(m, c.refresh_token)).error, 'invalid_grant')
  assert.equal((await c1.closed()).code, 4403)
  assert.equal(keyed.ws.readyState, WebSocket.OPEN)
})

test('the broker step answers a device as the key; the socket stays a device socket', async (t) => {
  const m = await deviceMock(t)
  const tokens = await signIn(m)
  await control(m, { wsBrokerError: true })
  const { c, reply } = await tokenSocket(m, tokens.access_token)
  assert.deepEqual(reply, {
    status: 'error',
    code: 'BROKER_ERROR',
    message: 'No broker configuration found for user',
  })
  assert.deepEqual(await subscribe(c, 1), {
    status: 'error',
    code: 'BROKER_ERROR',
    message: 'Broker adapter not found',
  })
  c.send({ action: 'authenticate', access_token: tokens.access_token })
  assert.equal((await c.next(() => true)).reauthenticated, true)
  await control(m, { wsBrokerError: false })
  // The daily logout: 1012 for every socket, then BROKER_ERROR on reconnect, as for the key.
  const live = await deviceSocket(m, tokens.access_token)
  await subscribe(live, 1)
  await control(m, { brokerLoggedOut: true })
  assert.deepEqual(await live.closed(), { code: 1012, reason: 'Broker credentials changed' })
  assert.equal((await c.closed()).code, 1012)
  const after = await tokenSocket(m, tokens.access_token)
  assert.equal(after.reply.code, 'BROKER_ERROR')
  await control(m, { deviceRevoke: true })
  assert.equal((await after.c.closed()).code, 4403)
  // closeSockets reaches device sockets as well.
  await control(m, { brokerLoggedOut: false })
  const again = await signIn(m)
  const d = await deviceSocket(m, again.access_token)
  await control(m, { closeSockets: 4000 })
  assert.equal((await d.closed()).code, 4000)
})

test('an MCP-shaped token is refused on the feed as not a device sign-in', async (t) => {
  const m = await deviceMock(t)
  await control(m, { mcp: true })
  const mcp = await postForm(m, '/oauth/token', { grant_type: 'authorization_code', code: 'x' })
  assert.equal(mcp.status, 200)
  const { reply } = await tokenSocket(m, mcp.json.access_token)
  assert.deepEqual(reply, authError(NOT_VALID))
})

test('main.mjs reads AUTH_GRACE_MS', async (t) => {
  const ready = await runMain(t, {
    PORT: '0',
    WS_PORT: '0',
    PROFILE: '2.0.1.6',
    AUTH_GRACE_MS: '100',
  })
  const wsUrl = / ws=(\S+)$/.exec(ready)[1]
  const c = await open(wsUrl)
  const outcome = await c.outcome(1000)
  assert.deepEqual(outcome, { code: 4401, reason: 'auth timeout' })
})
