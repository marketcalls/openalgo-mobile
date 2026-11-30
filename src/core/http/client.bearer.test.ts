// The sign-in on every request (device sign-in design 8.1-8.4; device-only design 5.1): the token
// in the header and no API key anywhere, the 401 retry, AuthRetry, and the keyless client.
import { z } from 'zod'
import { ENDPOINT_SCOPE } from '~/core/auth/scopes'
import { clearLogs, getLogLines } from '~/core/log/logger'
import { fakeAccessToken } from '../../../test/helpers/fakeDeviceAuth'
import { type Route, scriptedFetch } from '../../../test/helpers/fakeFetch'
import { createHttpClient, type RequestAuth } from './client'
import { AUTHED_GETS, ENDPOINTS, type EndpointId } from './endpoints'
import { ApiError } from './errors'

const ORIGIN = 'https://algo.example.com'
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
  const onBrokerLoggedOut = jest.fn()
  const http = createHttpClient({ origin: ORIGIN, fetch, auth, onBrokerLoggedOut })
  return { http, fetch, onBrokerLoggedOut }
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

  test('every endpoint id is mapped, and every one but the keyless GETs needs the sign-in', () => {
    expect(Object.keys(ENDPOINT_SCOPE).sort()).toEqual(Object.keys(ENDPOINTS).sort())
    expect(authed).toHaveLength(Object.keys(ENDPOINTS).length - 2)
  })

  test.each(authed)('%s carries the header and no key, in the body or the query', async (id) => {
    const { auth, list } = tokens()
    const def = ENDPOINTS[id]
    const reply = def.expect === 'json' ? OK : { status: 200, contentType: 'text/csv', body: 'a,b' }
    const { http, fetch } = bearer({ [`${def.method} ${def.path}`]: reply }, auth)
    if (def.method === 'POST') {
      await http.request(id, { apikey: 'stale', api_key: 'stale', symbol: 'SBIN' }, ANY)
    } else {
      expect(AUTHED_GETS.has(id)).toBe(true)
      await http.get(id, { exchange: 'NSE', apikey: 'stale', api_key: 'stale' }, ANY, {
        authed: true,
      })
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

  test('403 Invalid openalgo apikey is BrokerLoggedOut and is reported once per reply, with no search', async () => {
    // The gate substituted the account's own key, so this can only be the broker's session; the
    // services record it at once (the banner, stale styling, polling paused).
    const { http, fetch, onBrokerLoggedOut } = bearer({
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
    expect(onBrokerLoggedOut).toHaveBeenCalledTimes(2)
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

describe('a client without a sign-in (device-only design 5.1)', () => {
  test('reads public routes and probes with no credential; request and get are programming errors', async () => {
    const fetch = scriptedFetch({
      'GET /auth/app-info': { status: 200, body: { status: 'success', version: '2.0.3.7' } },
      'POST /api/v1/ping': { status: 400, body: { status: 'error', message: 'x' } },
      'POST /api/v1/funds': OK,
      'GET /api/v1/instruments': { status: 200, contentType: 'text/csv', body: 'a' },
      'GET /api/v1/sip/frequencies': OK,
    })
    const http = createHttpClient({ origin: ORIGIN, fetch })
    expect((await http.getPublic('/auth/app-info')).status).toBe(200)
    expect(await http.probe('ping')).toBe('present')
    for (const p of [
      http.request('funds', {}, ANY),
      http.get('instruments', {}, ANY, { authed: true }),
      http.get('sip/frequencies', {}, ANY),
    ]) {
      const e = await p.then(
        () => null,
        (x: unknown) => x,
      )
      expect(e).toBeInstanceOf(Error)
      expect(e).not.toBeInstanceOf(ApiError)
    }
    expect(fetch.calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      `GET ${ORIGIN}/auth/app-info`,
      `POST ${ORIGIN}/api/v1/ping`,
    ])
    for (const c of fetch.calls) {
      expect(c.headers.authorization).toBeUndefined()
      expect(c.url).not.toMatch(/api_?key/i)
    }
    expect(fetch.calls[1]?.body).toEqual({})
  })
})
