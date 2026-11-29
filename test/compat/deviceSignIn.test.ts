// The merge step's compat suite (device sign-in design 18.1; integration brief items 3 and 4): the
// merged app's device path end to end against dev/mock-server on PROFILE 2.0.3.7, over Node's
// fetch and `ws`. Onboarding with a code, then the services container on the saved profile:
// Bearer on every endpoint, single-flight refresh, the retry grace, sign-out by REST and by 4403,
// the 4401 reconnect, the socket's re-auth, the 03:00 broker logout, sign-in turned off and
// refused, a view-only phone, and the app's own revocation (Account's sign-out) that nothing the
// server says meanwhile turns into the signed-out screen. The app signs in with a device only
// (device-only design 8.2): no case holds an API key. Every case runs with Remote MCP's stubs off
// and on (owner decision 11), and after each one nothing reached an MCP route and no log line,
// backup or mock snapshot holds a token or a code.
import { z } from 'zod'
import { SIGNED_OUT_NOTICE_KEY } from '~/core/auth/notice'
import { ENDPOINT_SCOPE } from '~/core/auth/scopes'
import { createProfileRepo } from '~/core/config/profile'
import { AUTHED_GETS, ENDPOINTS, type EndpointId } from '~/core/http/endpoints'
import { ApiError } from '~/core/http/errors'
import { FundsSchema } from '~/core/http/schemas'
import { clearLogs, getLogLines } from '~/core/log/logger'
import { useConnection } from '~/core/services/connection'
import { bootSession, useSession } from '~/core/services/services'
import { readChartRecords } from '~/dom/gateway/chartStorage'
import { signOut } from '~/features/account/signOut'
import { fitBackup } from '~/features/backup/format'
import { createSymbolMaster } from '~/market/master/master'
import { createMemoryMasterDb } from '~/market/master/memoryDb'
import type { Trading } from '~/market/trading'
import { loadWatchlists } from '~/market/watchlists/store'
import { type DeviceApp, makeApp, PROFILE, sleep, until } from '../helpers/compatApp'
import {
  type MockServerProcess,
  type MockStats,
  startMockServerProcess,
} from '../helpers/mockServer'

const ALL = ['read:market', 'read:account', 'write:orders']
const PID_OF = (app: DeviceApp) => app.profile.get().id
const ANY = z.unknown()

const scopeOf = (id: EndpointId) => ENDPOINT_SCOPE[id]
const IDS = Object.keys(ENDPOINTS) as EndpointId[]
/** Every endpoint a device sends with its token (design 8.2). */
const BEARER = IDS.filter((id) => !['none', 'not_for_devices'].includes(scopeOf(id)))
const KEYLESS = IDS.filter((id) => scopeOf(id) === 'none')
const WRITES = IDS.filter((id) => scopeOf(id) === 'write:orders')

/** The paths of Remote MCP and of OAuth outside device sign-in (design 11). */
const isMcp = (path: string) =>
  (path.startsWith('/oauth/') && !path.startsWith('/oauth/device/')) ||
  path === '/mcp' ||
  path.startsWith('/mcp/') ||
  path.startsWith('/.well-known/oauth-')

const refreshes = async (m: MockServerProcess) => (await m.stats()).device.refreshes

/**
 * What Account's sign-out clears of the app group's trading layer: its symbol master, here in
 * memory (the whole layer needs React Native's AppState, which the compat suite does not load).
 */
const tradingOf = (a: DeviceApp) =>
  ({
    master: createSymbolMaster({
      api: a.api,
      db: Promise.resolve(createMemoryMasterDb()),
      pid: PID_OF(a),
      now: Date.now,
    }),
  }) satisfies Pick<Trading, 'master'> as unknown as Trading

/**
 * A revocation whose answer is slow (openalgo.db's lock can stall a write for seconds): the grant
 * ends and the device's socket closes 4403 at once, and the revoke's 200 comes later.
 */
const REVOKE_ANSWERED_LATE = { path: '/oauth/device/revoke', ms: 300, afterApply: true }

/** A token as the app's logger would mask it: a refresh token, a JWT-shaped access token. */
const TOKEN_SHAPED = /oadr_[A-Za-z0-9_-]{20,}|eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/

describe.each([
  ['Remote MCP off', false],
  ['Remote MCP on', true],
])('device sign-in against the mock, %s', (_name, mcp) => {
  let mock: MockServerProcess
  let app: DeviceApp | null = null

  beforeEach(async () => {
    mock = await startMockServerProcess({ PROFILE })
    await mock.control({ mcp })
    clearLogs()
    useConnection.getState().reset()
    useSession.setState({ status: 'loading', profileId: null })
  })

  afterEach(async () => {
    try {
      const stats: MockStats = await mock.stats()
      // Design 11 / owner decision 11: nothing of this reached Remote MCP, on or off.
      expect(stats.device.mcpHits).toEqual({})
      expect(Object.keys(stats.requests).filter(isMcp)).toEqual([])
      if (app) {
        const secrets = app.secrets()
        expect(secrets.length).toBeGreaterThanOrEqual(4)
        // Design 14: no token, device code or user code in a log line, a backup or the mock's
        // snapshot.
        const logs = getLogLines().join('\n')
        const backup = fitBackup({
          watchlists: await loadWatchlists(app.storage),
          chart: await readChartRecords(app.storage),
          now: Date.now(),
          appVersion: 'compat',
        }).text
        // The snapshot lists a pending request's user code, by design (16): its codes and tokens
        // are what must not be there.
        const userCode = app.onboarding.authorization.userCode
        const texts = { logs, backup, snapshot: JSON.stringify(stats) }
        for (const [where, text] of Object.entries(texts)) {
          const leaked = secrets
            .filter((x) => !(where === 'snapshot' && x === userCode))
            .filter((x) => text.includes(x))
            .map((x) => `${x.slice(0, 4)}… (${x.length})`)
          expect({ where, leaked }).toEqual({ where, leaked: [] })
          expect(text).not.toMatch(TOKEN_SHAPED)
        }
      }
    } finally {
      app?.dispose()
      app = null
      await mock.stop()
    }
  })

  test('onboarding end to end: discovery, code, approval, poll, check, feed test, save, boot', async () => {
    app = await makeApp(mock)
    const o = app.onboarding
    const pid = PID_OF(app)
    expect(o.server.device?.kind).toBe('on')
    expect(o.authorization.userCode).toMatch(
      /^[BCDFGHJKLMNPQRSTVWXZ]{4}-[BCDFGHJKLMNPQRSTVWXZ]{4}$/,
    )
    expect(o.authorization.verificationUriComplete.startsWith(`${mock.origin}/device?`)).toBe(true)
    expect(o.poll).toMatchObject({ kind: 'approved', tokens: { scopes: ALL } })
    expect(o.check).toEqual({ kind: 'ok', brokerSession: 'active', broker: 'zerodha' })
    expect(o.feed).toMatchObject({ mode: 'live' })
    // saved through the kit: the tokens in the secure store, no API key anywhere
    expect(useSession.getState()).toMatchObject({ status: 'ready', profileId: pid })
    expect(app.profile.get().auth).toMatchObject({ deviceName: 'Pixel 8', scopes: ALL })
    expect([...app.secureKV.data.keys()]).toEqual([`oa.${pid}.device`])
    expect(app.kv.data.get(`oa.${pid}.hasDevice`)).toBe('1')
    expect(app.auth.getState()).toMatchObject({ status: 'ok', viewOnly: false })
    // the services: the feed live over the token, funds over Bearer
    await until(() => app?.realtime.status().state === 'live', 5000, 'the feed live')
    const stats = await mock.stats()
    expect(stats.device).toMatchObject({ codeRequests: 1, polls: 1, refreshes: 0, revokes: 0 })
    expect(stats.device.grants).toEqual([
      expect.objectContaining({ deviceName: 'Pixel 8', scopes: ALL, revoked: false }),
    ])
    expect(stats.device.lastAuth.funds).toBe('bearer')
    expect(Object.values(stats.device.lastAuth)).not.toContain('apikey')
    // a boot from here is ready on the device marker
    useSession.setState({ status: 'loading', profileId: null })
    await bootSession({ kv: app.kv, secureKV: app.secureKV })
    expect(useSession.getState()).toMatchObject({ status: 'ready', profileId: pid })
  })

  test('every endpoint the app calls goes over Bearer and carries no apikey', async () => {
    app = await makeApp(mock, { wsUrl: null })
    const a = app
    for (const id of BEARER) {
      const call =
        ENDPOINTS[id].method === 'GET'
          ? a.http.get(id, id === 'instruments' ? { exchange: 'NSE' } : {}, ANY, {
              authed: AUTHED_GETS.has(id),
            })
          : a.http.request(id, {}, ANY)
      // Whatever the handler makes of an empty body: the gate let the token through.
      await call.catch((e: unknown) => {
        if (!(e instanceof ApiError)) throw e
        expect(['NotPermitted', 'SignedOut', 'SignInUnavailable', 'AuthRetry']).not.toContain(
          e.kind,
        )
      })
    }
    for (const id of KEYLESS) await a.http.get(id, {}, ANY).catch(() => {})
    const stats = await mock.stats()
    for (const id of BEARER) expect([id, stats.device.lastAuth[id]]).toEqual([id, 'bearer'])
    for (const id of KEYLESS) expect([id, stats.device.lastAuth[id]]).toEqual([id, 'none'])
    // the mode switch is the web's alone (device sign-in design 8.5): nothing ever sends it
    expect(stats.requests['analyzer/toggle']).toBeUndefined()
    // what reached each endpoint is the app's body, with no key in it
    for (const body of Object.values(stats.lastBody))
      expect(Object.keys(body)).not.toContain('apikey')
    expect(stats.device.refreshes).toBe(0)
  })

  test('deviceAccessTtlS 2: twenty concurrent reads on a lapsed token share one refresh, per expiry', async () => {
    await mock.control({ deviceAccessTtlS: 2 })
    app = await makeApp(mock, { wsUrl: null })
    const a = app
    for (const _round of [1, 2]) {
      await sleep(2_200)
      const before = await refreshes(mock)
      const out = await Promise.all(
        Array.from({ length: 20 }, () => a.http.request('funds', {}, FundsSchema)),
      )
      expect(out).toHaveLength(20)
      await sleep(100)
      expect((await refreshes(mock)) - before).toBe(1)
    }
    expect((await mock.stats()).device.grants[0]?.revoked).toBe(false)
  })

  test('a lost refresh answer (delayNext afterApply) is recovered through the 60 s grace', async () => {
    app = await makeApp(mock, { wsUrl: null })
    // the server rotates, then its answer comes after the app's 15 s timeout
    await mock.control({
      delayNext: { path: '/oauth/device/token', ms: 16_000, afterApply: true },
      deviceExpireAccess: true,
    })
    const lost = await app.http.request('funds', {}, FundsSchema).catch((e: unknown) => e)
    expect(lost).toMatchObject({ kind: 'Network', endpoint: 'device-sign-in' })
    // the automatic retry at +2 s presents the rotated token inside the grace: answered once
    const a = app
    await until(() => a.auth.diagnostics().refreshFailures === 0, 6_000, 'the retry')
    const d = (await mock.stats()).device
    expect(d.refreshes).toBe(2)
    expect(d.grants[0]).toMatchObject({ revoked: false })
    await app.http.request('funds', {}, FundsSchema)
    expect(useSession.getState().status).toBe('ready')
    expect(app.auth.getState().status).toBe('ok')
  }, 45_000)

  test('deviceRevoke, the REST path: one refresh says invalid_grant; signed out, notice left', async () => {
    app = await makeApp(mock, { wsUrl: null })
    const pid = PID_OF(app)
    await mock.control({ deviceRevoke: true })
    await expect(app.http.request('funds', {}, FundsSchema)).rejects.toMatchObject({
      kind: 'SignedOut',
    })
    expect(useSession.getState().status).toBe('onboarding')
    expect(JSON.parse(app.kv.data.get(SIGNED_OUT_NOTICE_KEY) ?? '{}')).toMatchObject({
      reason: 'revoked',
      deviceName: 'Pixel 8',
    })
    expect(app.secureKV.data.has(`oa.${pid}.device`)).toBe(false)
    expect(app.kv.data.has(`oa.${pid}.hasDevice`)).toBe(false)
    expect(await app.kit.takeSignedOutNotice()).toMatchObject({ deviceName: 'Pixel 8' })
    expect(await refreshes(mock)).toBe(1)
    // nothing more goes out, and the next boot is onboarding with the address kept
    const sent = app.fetchCalls()
    await expect(app.api.call('funds', {}, FundsSchema)).rejects.toMatchObject({
      kind: 'SignedOut',
    })
    expect(app.fetchCalls()).toBe(sent)
    await bootSession({ kv: app.kv, secureKV: app.secureKV })
    expect(useSession.getState().status).toBe('onboarding')
  })

  test('deviceRevoke, the 4403 path: the feed stops and one confirming refresh signs out', async () => {
    app = await makeApp(mock)
    const a = app
    await until(() => a.realtime.status().state === 'live', 5000, 'the feed live')
    const before = await refreshes(mock)
    await mock.control({ deviceRevoke: true })
    await until(() => useSession.getState().status === 'onboarding', 5000, 'signed out')
    expect((await refreshes(mock)) - before).toBe(1)
    expect(a.realtime.status().state).toBe('stopped')
    expect(a.kv.data.has(SIGNED_OUT_NOTICE_KEY)).toBe(true)
    expect(a.secureKV.data.has(`oa.${PID_OF(a)}.device`)).toBe(false)
  })

  test('deviceExpireAccess: the socket closes 4401 and reconnects with a renewed token', async () => {
    app = await makeApp(mock)
    const a = app
    await until(() => a.realtime.status().state === 'live', 5000, 'the feed live')
    const closes: number[] = []
    const off = a.realtime.onStatus((st) => {
      if (st.lastCloseCode !== null && st.lastCloseCode !== closes.at(-1)) {
        closes.push(st.lastCloseCode)
      }
    })
    const s0 = await mock.stats()
    await mock.control({ deviceExpireAccess: true })
    await until(() => closes.includes(4401), 5000, 'the 4401 close')
    await until(() => a.realtime.status().state === 'live', 10_000, 'live again')
    off()
    const s1 = await mock.stats()
    expect(s1.wsConnections).toBeGreaterThan(s0.wsConnections)
    expect(s1.device.refreshes - s0.device.refreshes).toBeGreaterThanOrEqual(1)
    expect(useSession.getState().status).toBe('ready')
    expect(a.auth.getState().status).toBe('ok')
  })

  test('re-auth before expiry: the open socket takes a renewed token, no reconnect', async () => {
    await mock.control({ deviceAccessTtlS: 6 })
    app = await makeApp(mock)
    const a = app
    await until(() => a.realtime.status().state === 'live', 5000, 'the feed live')
    const states: string[] = []
    const off = a.realtime.onStatus((st) => states.push(st.state))
    const s0 = await mock.stats()
    // the refresh point is 20 % of 6 s before expiry: within about 5 s of the connect
    await sleep(5_500)
    off()
    const s1 = await mock.stats()
    expect(s1.wsConnections).toBe(s0.wsConnections)
    expect(s1.wsAuthAttempts - s0.wsAuthAttempts).toBeGreaterThanOrEqual(1)
    expect(s1.device.refreshes - s0.device.refreshes).toBeGreaterThanOrEqual(1)
    expect(states.filter((st) => st !== 'live')).toEqual([])
    expect(a.realtime.status().state).toBe('live')
  })

  test('the broker logged out (03:00 IST): BrokerLoggedOut with no search, no sign-out; the funds check brings it back', async () => {
    app = await makeApp(mock, { wsUrl: null })
    const pid = PID_OF(app)
    await mock.control({ brokerLoggedOut: true })
    const searches = (await mock.stats()).requests.search ?? 0
    await expect(app.http.request('positionbook', {}, ANY)).rejects.toMatchObject({
      kind: 'BrokerLoggedOut',
    })
    expect(useConnection.getState()).toMatchObject({ brokerSession: 'logged_out', signIn: 'ok' })
    // the funds re-check (the books' 60 s poll, the banner's "Check again") while it lasts
    expect(await app.broker.check()).toBe('logged_out')
    expect((await mock.stats()).requests.search ?? 0).toBe(searches)
    // nothing signs the device out for it
    expect(useSession.getState().status).toBe('ready')
    expect(useConnection.getState().signIn).toBe('ok')
    expect(app.secureKV.data.has(`oa.${pid}.device`)).toBe(true)
    // the broker login on the web: the next funds check flips it back, over the same sign-in
    await mock.control({ brokerLoggedOut: false })
    expect(await app.broker.check()).toBe('active')
    const d = (await mock.stats()).device
    expect(d.lastAuth.funds).toBe('bearer')
    expect(d.refreshes).toBe(0)
    expect(d.grants[0]).toMatchObject({ revoked: false })
  })

  test("deviceAuth 'off': turned_off, requests fail fast, tokens kept; on again resumes", async () => {
    app = await makeApp(mock, { wsUrl: null })
    const pid = PID_OF(app)
    await mock.control({ deviceAuth: 'off' })
    await expect(app.http.request('funds', {}, FundsSchema)).rejects.toMatchObject({
      kind: 'SignInUnavailable',
      signIn: 'turned_off',
    })
    expect(useConnection.getState().signIn).toBe('turned_off')
    expect(app.auth.getState().status).toBe('turned_off')
    expect(app.secureKV.data.has(`oa.${pid}.device`)).toBe(true)
    const sent = app.fetchCalls()
    await expect(app.http.request('quotes', {}, ANY)).rejects.toMatchObject({
      kind: 'SignInUnavailable',
    })
    expect(app.fetchCalls()).toBe(sent)
    // "Try again" once it is back on: discovery, one refresh, and requests go again
    await mock.control({ deviceAuth: 'on' })
    await app.lifecycle.retrySignIn()
    expect(useConnection.getState().signIn).toBe('ok')
    await app.http.request('funds', {}, FundsSchema)
    expect(useSession.getState().status).toBe('ready')
    expect((await mock.stats()).device.grants[0]).toMatchObject({ revoked: false })
  })

  test('deviceRefuseTokens: refused after at most two refreshes; no loop, no sign-out', async () => {
    app = await makeApp(mock, { wsUrl: null })
    const pid = PID_OF(app)
    const before = await refreshes(mock)
    await mock.control({ deviceRefuseTokens: true })
    const e = await app.http.request('funds', {}, FundsSchema).catch((x: unknown) => x)
    expect(e).toBeInstanceOf(ApiError)
    await until(() => useConnection.getState().signIn === 'refused', 5000, 'refused')
    const sent = app.fetchCalls()
    await expect(app.http.request('funds', {}, FundsSchema)).rejects.toMatchObject({
      kind: 'SignInUnavailable',
      signIn: 'refused',
    })
    await sleep(1_000)
    expect(app.fetchCalls()).toBe(sent)
    expect((await refreshes(mock)) - before).toBeLessThanOrEqual(2)
    expect(useSession.getState().status).toBe('ready')
    expect(app.secureKV.data.has(`oa.${pid}.device`)).toBe(true)
  })

  test('Sign out of this device: the mock closes the socket 4403 before it answers; the server step, no signed-out screen', async () => {
    app = await makeApp(mock)
    const a = app
    const pid = PID_OF(a)
    await until(() => a.realtime.status().state === 'live', 5000, 'the feed live')
    await mock.control({ delayNext: REVOKE_ANSWERED_LATE })
    // Account's flow (device sign-in design 12.4): the revoke at the server, then the local part
    expect(await a.auth.revokeAtServer()).toBe('revoked')
    await signOut(a, tradingOf(a), { deleteUserContent: false }, a.auth)
    await sleep(300)
    const d = (await mock.stats()).device
    expect(d.grants[0]).toMatchObject({ revoked: true, revokeReason: 'device_signed_out' })
    expect(d.refreshes).toBe(0)
    // back on the server step, the address kept; the 4403 showed no signed-out screen
    expect(useSession.getState().status).toBe('onboarding')
    expect(a.kv.data.has(SIGNED_OUT_NOTICE_KEY)).toBe(false)
    expect(a.secureKV.data.size).toBe(0)
    expect(a.kv.data.has(`oa.${pid}.hasDevice`)).toBe(false)
    expect((await createProfileRepo(a.kv).load())?.restOrigin).toBe(mock.origin)
    await bootSession({ kv: a.kv, secureKV: a.secureKV })
    expect(useSession.getState().status).toBe('onboarding')
  })

  test("Account's device sign-out: the revoke's 4403 signs nothing out before the local sign-out", async () => {
    app = await makeApp(mock)
    const a = app
    const pid = PID_OF(a)
    await until(() => a.realtime.status().state === 'live', 5000, 'the feed live')
    await mock.control({ delayNext: REVOKE_ANSWERED_LATE })
    expect(await a.auth.revokeAtServer()).toBe('revoked')
    await sleep(300)
    expect((await mock.stats()).device).toMatchObject({ refreshes: 0, revokes: 1 })
    expect(useSession.getState().status).toBe('ready')
    expect(a.kv.data.has(SIGNED_OUT_NOTICE_KEY)).toBe(false)
    // the screen's local sign-out then deletes the tokens
    await a.auth.wipe()
    expect(a.secureKV.data.has(`oa.${pid}.device`)).toBe(false)
    expect(a.kv.data.has(`oa.${pid}.hasDevice`)).toBe(false)
  })

  test('a revoke the mock answers after 5 s: unreachable, still signed in here; left, the server is heard', async () => {
    app = await makeApp(mock)
    const a = app
    await until(() => a.realtime.status().state === 'live', 5000, 'the feed live')
    await mock.control({ delayNext: { path: '/oauth/device/revoke', ms: 6_000, afterApply: true } })
    expect(await a.auth.revokeAtServer()).toBe('unreachable')
    // the 4403 came at once; the screen's choice ("Sign out on this phone") is still open
    await sleep(300)
    expect((await mock.stats()).device.grants[0]).toMatchObject({ revoked: true })
    expect(useSession.getState().status).toBe('ready')
    expect(a.kv.data.has(SIGNED_OUT_NOTICE_KEY)).toBe(false)
    expect(await refreshes(mock)).toBe(0)
    // the user left the screen instead: the sign-in works again, and the server says it is over
    a.lifecycle.cancelSignOut()
    await until(() => useSession.getState().status === 'onboarding', 5000, 'signed out')
    expect(a.kv.data.has(SIGNED_OUT_NOTICE_KEY)).toBe(true)
    expect(await refreshes(mock)).toBe(1)
  }, 30_000)

  test('a view-only phone (Trading not ticked) sends no order request at all', async () => {
    app = await makeApp(mock, { scopes: ['read:market', 'read:account'], wsUrl: null })
    expect(app.auth.getState().viewOnly).toBe(true)
    expect(app.profile.get().auth?.scopes).toEqual(['read:market', 'read:account'])
    const order = {
      symbol: 'RELIANCE',
      exchange: 'NSE',
      action: 'BUY',
      quantity: 1,
      pricetype: 'MARKET',
      product: 'MIS',
    }
    for (const id of WRITES) {
      await expect(app.http.request(id, order, ANY)).rejects.toMatchObject({
        kind: 'NotPermitted',
      })
    }
    const stats = await mock.stats()
    for (const id of WRITES) expect([id, stats.requests[id]]).toEqual([id, undefined])
    expect(stats.orders).toEqual({})
    // it still reads
    await app.http.request('funds', {}, FundsSchema)
  })
})
