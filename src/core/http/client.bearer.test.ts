// The device profile's requests (device sign-in design 8.1-8.4), beside an API key profile's,
// which must stay byte for byte what they were.
import { z } from 'zod'
import { ENDPOINT_SCOPE } from '~/core/auth/scopes'
import { clearLogs, getLogLines } from '~/core/log/logger'
import { fakeAccessToken } from '../../../test/helpers/fakeDeviceAuth'
import { type Route, scriptedFetch } from '../../../test/helpers/fakeFetch'
import { createHttpClient, type RequestAuth } from './client'
import { ENDPOINTS, type EndpointId, KEYED_GETS } from './endpoints'
import { ApiError } from './errors'

const ORIGIN = 'https://algo.example.com'
const KEY = 'ab'.repeat(32)
const ANY = z.unknown()
const OK = { status: 200, body: { status: 'success', data: {} } }

/** An auth source over a list of tokens: each `rejected` moves to the next. */
function tokens(n = 3) {
  const list = Array.from({ length: n }, () => fakeAccessToken())
  let i = 0
  const auth = {
    credential: jest.fn(async (_id: EndpointId, _o: { order: boolean }) => ({
      kind: 'bearer' as const,
      token: list[i] as string,
    })),
    rejected: jest.fn(async (token: string) => {
      if (token === list[i]) i++
      return { kind: 'bearer' as const, token: list[i] as string }
    }),
    accepted: jest.fn(),
  } satisfies RequestAuth
  return { auth, list }
}

function bearer(routes: Record<string, Route>, auth: RequestAuth = tokens().auth) {
  const fetch = scriptedFetch(routes)
  const resolveAuth403 = jest.fn(async () => 'key_invalid' as const)
  const http = createHttpClient({ origin: ORIGIN, fetch, auth, resolveAuth403 })
  return { http, fetch, resolveAuth403 }
}

async function failure(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p
  } catch (e) {
    if (e instanceof ApiError) return e
    throw e
  }
  throw new Error('expected the request to fail')
}

beforeEach(() => {
  clearLogs()
  for (const m of ['debug', 'info', 'warn', 'error'] as const) {
    jest.spyOn(console, m).mockImplementation(() => {})
  }
})
afterEach(() => jest.restoreAllMocks())

describe('a bearer request (design 8.1)', () => {
  const authed = (Object.keys(ENDPOINT_SCOPE) as EndpointId[]).filter(
    (id) => ENDPOINT_SCOPE[id] !== 'none',
  )

  test.each(authed)('%s carries the header and no key, in the body or the query', async (id) => {
    const { auth, list } = tokens()
    const def = ENDPOINTS[id]
    const reply = def.expect === 'json' ? OK : { status: 200, contentType: 'text/csv', body: 'a,b' }
    const { http, fetch } = bearer({ [`${def.method} ${def.path}`]: reply }, auth)
    if (def.method === 'POST') {
      await http.request(id, { apikey: 'stale', api_key: 'stale', symbol: 'SBIN' }, ANY)
    } else {
      expect(KEYED_GETS.has(id)).toBe(true)
      await http.get(id, { exchange: 'NSE', apikey: 'stale' }, ANY, { withKey: true })
    }
    const [call] = fetch.calls
    expect(call?.headers.authorization).toBe(`Bearer ${list[0]}`)
    expect(call?.url).not.toMatch(/api_?key/i)
    expect(JSON.stringify(call?.body ?? '')).not.toMatch(/api_?key/i)
    if (def.method === 'POST') expect(call?.body).toEqual({ symbol: 'SBIN' })
    else expect(call?.url).toBe(`${ORIGIN}${def.path}?exchange=NSE`)
    expect(call?.credentials).toBe('omit')
    expect(auth.credential).toHaveBeenCalledWith(id, {
      order: ['order', 'smart'].includes(def.lane),
    })
  })

  test('keyless calls stay keyless: no header, no credential asked', async () => {
    const { auth } = tokens()
    const { http, fetch } = bearer(
      {
        'GET /api/v1/sip/frequencies': OK,
        'GET /auth/app-info': { status: 200, body: { version: '2.0.3.7' } },
        'POST /api/v1/funds': { status: 400, body: { status: 'error', message: 'x' } },
      },
      auth,
    )
    await http.get('sip/frequencies', {}, ANY)
    await http.getPublic('/auth/app-info')
    await http.probe('funds')
    for (const c of fetch.calls) expect(c.headers.authorization).toBeUndefined()
    expect(fetch.calls[2]?.body).toEqual({})
    expect(auth.credential).not.toHaveBeenCalled()
  })

  test('the header is never logged', async () => {
    const { auth, list } = tokens()
    const { http } = bearer({ 'POST /api/v1/funds': OK }, auth)
    await http.request('funds', {}, ANY)
    expect(getLogLines().join('\n')).not.toContain(list[0])
  })
})

describe('classification additions (design 8.3)', () => {
  const invalidToken = {
    status: 401,
    body: { status: 'error', message: 'Invalid token.', error: 'invalid_token' },
  }

  test('401 invalid_token on a read: one refresh, the read is sent once more', async () => {
    const { auth, list } = tokens()
    let n = 0
    const { http, fetch } = bearer(
      { 'POST /api/v1/funds': () => (n++ === 0 ? invalidToken : OK) },
      auth,
    )
    await http.request('funds', {}, ANY)
    expect(auth.rejected).toHaveBeenCalledWith(list[0])
    expect(fetch.calls.map((c) => c.headers.authorization)).toEqual([
      `Bearer ${list[0]}`,
      `Bearer ${list[1]}`,
    ])
    expect(auth.accepted).toHaveBeenCalledWith(list[1])
  })

  test('a read refused twice is not sent a third time', async () => {
    const { auth } = tokens()
    const { http, fetch } = bearer({ 'POST /api/v1/funds': invalidToken }, auth)
    const e = await failure(http.request('funds', {}, ANY))
    expect(e.kind).toBe('AuthRetry')
    expect(fetch.calls).toHaveLength(2)
  })

  test('an order refused with invalid_token is never sent again: AuthRetry, a refresh started', async () => {
    const { auth, list } = tokens()
    const { http, fetch } = bearer({ 'POST /api/v1/placeorder': invalidToken }, auth)
    const e = await failure(http.request('placeorder', { symbol: 'SBIN' }, ANY))
    expect(e).toMatchObject({ kind: 'AuthRetry', status: 401, endpoint: 'placeorder' })
    expect(fetch.calls).toHaveLength(1)
    expect(auth.rejected).toHaveBeenCalledWith(list[0])
  })

  test('401 invalid_request is Server, not retried', async () => {
    const { http, fetch } = bearer({
      'POST /api/v1/funds': {
        status: 401,
        body: { status: 'error', message: 'Malformed.', error: 'invalid_request' },
      },
    })
    expect((await failure(http.request('funds', {}, ANY))).kind).toBe('Server')
    expect(fetch.calls).toHaveLength(1)
  })

  test("403 insufficient_scope is NotPermitted with the server's sentence", async () => {
    const message =
      'This device was not allowed to trade. Sign it out and sign it in again with Trading ticked.'
    const { http } = bearer({
      'POST /api/v1/placeorder': {
        status: 403,
        body: { status: 'error', message, error: 'insufficient_scope' },
      },
    })
    expect(await failure(http.request('placeorder', {}, ANY))).toMatchObject({
      kind: 'NotPermitted',
      serverMessage: message,
    })
  })

  test('403 Invalid openalgo apikey is BrokerLoggedOut whatever the split says, with no search', async () => {
    // The split is asked so the services record the logged-out broker (the banner, as with a
    // key); a device profile's split sends no search (core/credentials/status.ts), and its
    // answer cannot make this a bad key: the gate substituted the account's own key.
    const { http, fetch, resolveAuth403 } = bearer({
      'POST /api/v1/funds': {
        status: 403,
        body: { status: 'error', message: 'Invalid openalgo apikey' },
      },
      'POST /api/v1/search': {
        status: 403,
        body: { status: 'error', message: 'Invalid openalgo apikey' },
      },
    })
    expect((await failure(http.request('funds', {}, ANY))).kind).toBe('BrokerLoggedOut')
    expect((await failure(http.request('search', {}, ANY))).kind).toBe('BrokerLoggedOut')
    expect(resolveAuth403).toHaveBeenCalledTimes(2)
    expect(fetch.calls.map((c) => c.url)).toEqual([
      `${ORIGIN}/api/v1/funds`,
      `${ORIGIN}/api/v1/search`,
    ])
  })

  test('a ban, a 429, Semi-Auto and MaybePlaced are as today', async () => {
    const { http } = bearer({
      'POST /api/v1/funds': {
        status: 403,
        contentType: 'text/plain',
        body: 'Access Denied: banned',
      },
      'POST /api/v1/quotes': { status: 429, body: { status: 'error', message: 'slow' } },
      'POST /api/v1/cancelorder': {
        status: 403,
        body: { status: 'error', message: 'not allowed in Semi-Auto mode' },
      },
      'POST /api/v1/placeorder': 'throw',
    })
    expect((await failure(http.request('funds', {}, ANY))).kind).toBe('IpBanned')
    expect((await failure(http.request('quotes', {}, ANY))).kind).toBe('RateLimited')
    expect((await failure(http.request('cancelorder', {}, ANY))).kind).toBe('SemiAutoBlocked')
    expect((await failure(http.request('placeorder', {}, ANY))).kind).toBe('MaybePlaced')
  })

  test('a credential refused before the send is its own ApiError, and nothing is sent', async () => {
    const refused = new ApiError({ kind: 'NotPermitted', status: 0, endpoint: 'placeorder' })
    const auth: RequestAuth = {
      credential: async () => Promise.reject(refused),
      rejected: async () => Promise.reject(refused),
    }
    const { http, fetch } = bearer({ 'POST /api/v1/placeorder': OK }, auth)
    expect(await failure(http.request('placeorder', {}, ANY))).toBe(refused)
    expect(fetch.calls).toHaveLength(0)
  })

  test('a credential source that throws anything else is still an ApiError: refused, never maybe', async () => {
    const auth: RequestAuth = {
      credential: async () => Promise.reject(new Error('the secure store went away')),
      rejected: async () => Promise.reject(new Error('the secure store went away')),
    }
    const { http, fetch } = bearer(
      { 'POST /api/v1/placeorder': OK, 'POST /api/v1/funds': OK },
      auth,
    )
    for (const id of ['placeorder', 'funds'] as const) {
      const e = await failure(http.request(id, {}, ANY))
      expect(e.kind).toBe('AuthRetry')
      expect(e.kind).not.toBe('MaybePlaced')
    }
    expect(fetch.calls).toHaveLength(0)
  })

  test('a read whose retry credential throws anything else fails as an ApiError', async () => {
    const t = tokens()
    t.auth.rejected.mockRejectedValueOnce(new Error('the secure store went away'))
    const { http } = bearer(
      { 'POST /api/v1/funds': { status: 401, body: { status: 'error', error: 'invalid_token' } } },
      t.auth,
    )
    expect((await failure(http.request('funds', {}, ANY))).kind).toBe('AuthRetry')
  })
})

describe('an API key profile is byte for byte what it was', () => {
  test('the fetch calls of a POST, a keyed GET, a keyless GET and a probe', async () => {
    const fetch = scriptedFetch({
      'POST /api/v1/funds': OK,
      'POST /api/v1/placeorder': OK,
      'GET /api/v1/instruments': { status: 200, contentType: 'text/csv', body: 'a' },
      'GET /api/v1/sip/frequencies': OK,
      'POST /api/v1/search': { status: 400, body: { status: 'error', message: 'x' } },
    })
    const http = createHttpClient({
      origin: ORIGIN,
      getKey: () => KEY,
      fetch,
      resolveAuth403: async () => 'key_invalid',
    })
    await http.request('funds', {}, ANY)
    await http.request('placeorder', { symbol: 'SBIN', apikey: 'ignored' }, ANY)
    await http.get('instruments', { exchange: 'NSE' }, ANY, { withKey: true })
    await http.get('sip/frequencies', {}, ANY)
    await http.probe('search')
    expect(fetch.calls).toEqual([
      {
        method: 'POST',
        url: `${ORIGIN}/api/v1/funds`,
        headers: {
          accept: 'application/json',
          'ngrok-skip-browser-warning': '1',
          'content-type': 'application/json',
        },
        credentials: 'omit',
        body: { apikey: KEY },
      },
      {
        method: 'POST',
        url: `${ORIGIN}/api/v1/placeorder`,
        headers: {
          accept: 'application/json',
          'ngrok-skip-browser-warning': '1',
          'content-type': 'application/json',
        },
        credentials: 'omit',
        body: { symbol: 'SBIN', apikey: KEY },
      },
      {
        method: 'GET',
        url: `${ORIGIN}/api/v1/instruments?exchange=NSE&apikey=${KEY}`,
        headers: {
          accept: 'application/json',
          'ngrok-skip-browser-warning': '1',
          'cache-control': 'no-store',
        },
        credentials: 'omit',
        body: undefined,
      },
      {
        method: 'GET',
        url: `${ORIGIN}/api/v1/sip/frequencies`,
        headers: {
          accept: 'application/json',
          'ngrok-skip-browser-warning': '1',
          'cache-control': 'no-store',
        },
        credentials: 'omit',
        body: undefined,
      },
      {
        method: 'POST',
        url: `${ORIGIN}/api/v1/search`,
        headers: {
          accept: 'application/json',
          'ngrok-skip-browser-warning': '1',
          'content-type': 'application/json',
        },
        credentials: 'omit',
        body: {},
      },
    ])
    // the raw strings too: key order included
    expect(JSON.stringify(fetch.calls.map((c) => c.body))).toBe(
      `[{"apikey":"${KEY}"},{"symbol":"SBIN","apikey":"${KEY}"},null,null,{}]`,
    )
  })
})
