// The two fixed clients (device-only design 9.1): neither ever sends an API key, the keyless one
// sends no credential at all, and the token one sends its one token and never refreshes.
import { z } from 'zod'
import { fakeAccessToken } from '../../../test/helpers/fakeDeviceAuth'
import { scriptedFetch } from '../../../test/helpers/fakeFetch'
import { keylessClient, tokenClient } from './clients'
import { ApiError } from './errors'

const ORIGIN = 'https://algo.example.com'
const OK = { status: 200, body: { status: 'success', data: {} } }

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
  for (const m of ['debug', 'info', 'warn', 'error'] as const) {
    jest.spyOn(console, m).mockImplementation(() => {})
  }
})
afterEach(() => jest.restoreAllMocks())

describe('keylessClient', () => {
  test('a public GET and a probe carry no credential', async () => {
    const fetch = scriptedFetch({
      'GET /auth/app-info': { status: 200, body: { status: 'success', version: '2.0.3.7' } },
      'POST /api/v1/ping': { status: 400, body: { status: 'error', message: 'x' } },
    })
    const http = keylessClient(ORIGIN, fetch)
    expect((await http.getPublic('/auth/app-info')).status).toBe(200)
    expect(await http.probe('ping')).toBe('present')
    for (const c of fetch.calls) {
      expect(c.headers.authorization).toBeUndefined()
      expect(c.url).not.toMatch(/apikey/i)
      expect(c.credentials).toBe('omit')
    }
    expect(fetch.calls[1]?.body).toEqual({})
  })
})

describe('tokenClient', () => {
  test('sends its token as Bearer and no apikey anywhere', async () => {
    const token = fakeAccessToken()
    const fetch = scriptedFetch({ 'POST /api/v1/funds': OK })
    await tokenClient(ORIGIN, fetch, token).request('funds', {}, z.unknown())
    const [c] = fetch.calls
    expect(c?.headers.authorization).toBe(`Bearer ${token}`)
    expect(c?.body).toEqual({})
    expect(c?.url).toBe(`${ORIGIN}/api/v1/funds`)
  })

  test('a refused token fails as SignInUnavailable and is not sent again', async () => {
    const fetch = scriptedFetch({
      'POST /api/v1/funds': { status: 401, body: { error: 'invalid_token' } },
    })
    const e = await failure(
      tokenClient(ORIGIN, fetch, fakeAccessToken()).request('funds', {}, z.unknown()),
    )
    expect(e.kind).toBe('SignInUnavailable')
    expect(fetch.calls).toHaveLength(1)
  })

  test("the server's 'Invalid openalgo apikey' is the broker's logged-out session", async () => {
    const fetch = scriptedFetch({
      'POST /api/v1/funds': {
        status: 403,
        body: { status: 'error', message: 'Invalid openalgo apikey' },
      },
    })
    const e = await failure(
      tokenClient(ORIGIN, fetch, fakeAccessToken()).request('funds', {}, z.unknown()),
    )
    expect(e.kind).toBe('BrokerLoggedOut')
    expect(fetch.calls).toHaveLength(1)
  })
})
