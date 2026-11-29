// The conditional GET for chart sync's device routes (chart sync design 6): headers, Bearer and
// its one retry, the ETag, the idle timeout and the total cap, the body cap, the ban.
import { FETCH_IDLE_MS, FETCH_TOTAL_MS } from '~/core/chartsync/contract'
import { NGROK_HEADER } from '~/core/config/constants'
import { clearLogs, getLogLines } from '~/core/log/logger'
import { type ConditionalGetDeps, createConditionalGet, type XhrLike } from './conditional'
import { ApiError } from './errors'

const URL_STATE = 'https://algo.example.com/chart-sync/api/state?v=1&budget=1200000'
const S = 1000

/** XMLHttpRequest as React Native's behaves, driven by the test. */
class FakeXhr implements XhrLike {
  readyState = 0
  status = 0
  responseText = ''
  responseType: '' | 'text' = ''
  withCredentials = true
  timeout = 0
  method = ''
  url = ''
  headers: Record<string, string> = {}
  sent = false
  aborted = false
  private resHeaders: Record<string, string> = {}
  onreadystatechange: (() => void) | null = null
  onprogress: ((e: { loaded?: number }) => void) | null = null
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  ontimeout: (() => void) | null = null
  onabort: (() => void) | null = null
  open(method: string, url: string) {
    this.method = method
    this.url = url
    this.readyState = 1
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value
  }
  getResponseHeader(name: string) {
    return this.resHeaders[name.toLowerCase()] ?? null
  }
  send() {
    this.sent = true
  }
  abort() {
    this.aborted = true
    this.onabort?.()
  }
  head(status: number, headers: Record<string, string> = {}) {
    this.status = status
    this.resHeaders = Object.fromEntries(
      Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]),
    )
    this.readyState = 2
    this.onreadystatechange?.()
  }
  chunk(text: string) {
    this.readyState = 3
    this.responseText += text
    this.onreadystatechange?.()
    this.onprogress?.({ loaded: this.responseText.length })
  }
  end() {
    this.readyState = 4
    this.onreadystatechange?.()
    this.onload?.()
  }
  reply(status: number, body: string, headers: Record<string, string> = {}) {
    this.head(status, { 'content-type': 'application/json', ...headers })
    this.chunk(body)
    this.end()
  }
}

function setup(o: { tokens?: string[] } = {}) {
  const made: FakeXhr[] = []
  const tokens = [...(o.tokens ?? ['tok-1', 'tok-2'])]
  const auth = {
    token: jest.fn(async () => tokens[0] ?? 'none'),
    rejected: jest.fn(async (_t: string) => {
      tokens.shift()
      return tokens[0] ?? 'none'
    }),
    accepted: jest.fn(),
  }
  const deps: ConditionalGetDeps = {
    xhr: () => {
      const x = new FakeXhr()
      made.push(x)
      return x
    },
    auth,
  }
  const get = createConditionalGet(deps)
  /** The nth request once it is sent (the token is asked for first). */
  const sent = async (n = 0): Promise<FakeXhr> => {
    for (let i = 0; i < 50 && !made[n]?.sent; i++) await Promise.resolve()
    const x = made[n]
    if (!x?.sent) throw new Error(`request ${n} was not sent`)
    return x
  }
  return { get, auth, made, sent }
}

const ask = { route: 'state', url: URL_STATE, maxChars: 4 * 1024 * 1024 }

beforeEach(() => {
  jest.useFakeTimers()
  clearLogs()
})
afterEach(() => jest.useRealTimers())

describe('the request', () => {
  test('GET with Bearer, If-None-Match, Accept, the ngrok header and no-store; no cookie', async () => {
    const { get, sent } = setup()
    const p = get({ ...ask, etag: '"cs1-abc"' })
    const x = await sent()
    expect(x.method).toBe('GET')
    expect(x.url).toBe(URL_STATE)
    expect(x.withCredentials).toBe(false)
    expect(x.headers).toEqual({
      Authorization: 'Bearer tok-1',
      'If-None-Match': '"cs1-abc"',
      Accept: 'application/json',
      ...NGROK_HEADER,
      'Cache-Control': 'no-store',
    })
    x.reply(304, '', { etag: '"cs1-abc"' })
    await expect(p).resolves.toEqual({ kind: 'not_modified', status: 304, etag: '"cs1-abc"' })
  })

  test('never Accept-Encoding (the platform adds gzip and decompresses), never an API key', async () => {
    const { get, sent } = setup()
    const p = get(ask)
    const x = await sent()
    const names = Object.keys(x.headers).map((h) => h.toLowerCase())
    expect(names).not.toContain('accept-encoding')
    expect(names).not.toContain('if-none-match')
    expect(names).not.toContain('x-api-key')
    expect(x.url).not.toMatch(/apikey/i)
    expect(Object.values(x.headers).join(' ')).not.toMatch(/apikey/i)
    x.reply(200, '{}')
    await p
  })

  test('another Accept when asked (a module)', async () => {
    const { get, sent } = setup()
    const p = get({ ...ask, accept: 'text/javascript, text/plain' })
    const x = await sent()
    expect(x.headers.Accept).toBe('text/javascript, text/plain')
    x.reply(200, 'export default 1', { 'content-type': 'text/javascript; charset=utf-8' })
    await expect(p).resolves.toMatchObject({
      kind: 'ok',
      contentType: 'text/javascript; charset=utf-8',
    })
  })
})

describe('the answer', () => {
  test('200: the text, the ETag and the content type; the token was accepted', async () => {
    const { get, sent, auth } = setup()
    const p = get(ask)
    ;(await sent()).reply(200, '{"status":"success"}', { ETag: '"cs1-1"' })
    await expect(p).resolves.toEqual({
      kind: 'ok',
      status: 200,
      text: '{"status":"success"}',
      etag: '"cs1-1"',
      contentType: 'application/json',
    })
    expect(auth.accepted).toHaveBeenCalledWith('tok-1')
  })

  test('any other status comes back with its text and JSON', async () => {
    const { get, sent } = setup()
    const body = {
      status: 'error',
      message: 'This device was not allowed to read charts.',
      error: 'insufficient_scope',
    }
    const p = get(ask)
    ;(await sent()).reply(403, JSON.stringify(body), {
      'WWW-Authenticate': 'Bearer error="insufficient_scope", scope="read:charts"',
    })
    await expect(p).resolves.toMatchObject({ kind: 'reply', status: 403, json: body })
    const q = get(ask)
    ;(await sent(1)).reply(404, '<html></html>', { 'content-type': 'text/html' })
    await expect(q).resolves.toEqual({
      kind: 'reply',
      status: 404,
      text: '<html></html>',
      json: undefined,
      contentType: 'text/html',
    })
  })

  test('a 401 invalid_token goes through rejected and is sent once more with the new token', async () => {
    const { get, sent, auth } = setup()
    const p = get(ask)
    ;(await sent(0)).reply(401, JSON.stringify({ status: 'error', error: 'invalid_token' }))
    const again = await sent(1)
    expect(auth.rejected).toHaveBeenCalledWith('tok-1')
    expect(again.headers.Authorization).toBe('Bearer tok-2')
    again.reply(200, '{}', { etag: '"e"' })
    await expect(p).resolves.toMatchObject({ kind: 'ok', etag: '"e"' })
    expect(auth.accepted).toHaveBeenCalledTimes(1)
    expect(auth.accepted).toHaveBeenCalledWith('tok-2')
  })

  test('a second 401 is the answer; a 401 that is not invalid_token is not retried', async () => {
    const { get, sent, auth, made } = setup()
    const invalid = JSON.stringify({ status: 'error', error: 'invalid_token' })
    const p = get(ask)
    ;(await sent(0)).reply(401, invalid)
    ;(await sent(1)).reply(401, invalid)
    await expect(p).resolves.toMatchObject({ kind: 'reply', status: 401 })
    expect(auth.rejected).toHaveBeenCalledTimes(1)
    expect(made).toHaveLength(2)
    const q = get(ask)
    ;(await sent(2)).reply(401, JSON.stringify({ error: 'session_expired' }))
    await expect(q).resolves.toMatchObject({ kind: 'reply', status: 401 })
    expect(made).toHaveLength(3)
  })

  test.each([
    ['text', 403, 'Access Denied: Your IP has been banned', 'text/plain'],
    ['json', 403, JSON.stringify({ error: 'Access Denied' }), 'application/json'],
  ])(
    'a ban (%s form) rejects IpBanned for the services guard',
    async (form, status, body, type) => {
      const { get, sent } = setup()
      const p = get(ask)
      ;(await sent()).reply(status, body, { 'content-type': type })
      await expect(p).rejects.toMatchObject({ kind: 'IpBanned', status: 403, banForm: form })
    },
  )

  test('a body over the cap is refused, and the transfer stopped', async () => {
    const { get, sent } = setup()
    const p = get({ ...ask, maxChars: 10 })
    const x = await sent()
    x.head(200)
    x.chunk('01234567890')
    await expect(p).rejects.toMatchObject({ kind: 'Server', status: 200 })
    expect(x.aborted).toBe(true)
  })

  test('no reply, or the caller aborts: Network, status 0', async () => {
    const { get, sent } = setup()
    const p = get(ask)
    ;(await sent()).onerror?.()
    await expect(p).rejects.toMatchObject({ kind: 'Network', status: 0 })
    const ctrl = new AbortController()
    const q = get({ ...ask, signal: ctrl.signal })
    const x = await sent(1)
    ctrl.abort()
    await expect(q).rejects.toMatchObject({ kind: 'Network', status: 0 })
    expect(x.aborted).toBe(true)
    // aborted before it was sent
    const done = new AbortController()
    done.abort()
    await expect(get({ ...ask, signal: done.signal })).rejects.toBeInstanceOf(ApiError)
  })

  test('a token that cannot be had rejects as the session does, and nothing is sent', async () => {
    const { get, auth, made } = setup()
    const e = new ApiError({ kind: 'AuthRetry', status: 0, endpoint: 'device-sign-in' })
    auth.token.mockRejectedValueOnce(e)
    await expect(get(ask)).rejects.toBe(e)
    expect(made).toHaveLength(0)
  })
})

describe('the timeouts', () => {
  test(`${FETCH_IDLE_MS / S} s with no byte is abandoned`, async () => {
    const { get, sent } = setup()
    const p = get(ask)
    const caught = p.catch((e: unknown) => e)
    const x = await sent()
    x.head(200)
    x.chunk('{"status":')
    await jest.advanceTimersByTimeAsync(FETCH_IDLE_MS - 1)
    expect(x.aborted).toBe(false)
    await jest.advanceTimersByTimeAsync(1)
    expect(await caught).toMatchObject({ kind: 'Network', status: 0 })
    expect(x.aborted).toBe(true)
  })

  test('a server that trickles for 40 s is not abandoned', async () => {
    const { get, sent } = setup()
    const p = get(ask)
    const x = await sent()
    x.head(200)
    for (let t = 0; t < 40; t += 5) {
      x.chunk(' ')
      await jest.advanceTimersByTimeAsync(5 * S)
    }
    x.chunk('{}')
    x.end()
    await expect(p).resolves.toMatchObject({ kind: 'ok' })
    expect(x.aborted).toBe(false)
  })

  test(`${FETCH_TOTAL_MS / S} s in all is the cap, however the bytes come`, async () => {
    const { get, sent } = setup()
    const p = get(ask)
    const caught = p.catch((e: unknown) => e)
    const x = await sent()
    x.head(200)
    for (let t = 0; t < 55; t += 5) {
      x.chunk(' ')
      await jest.advanceTimersByTimeAsync(5 * S)
    }
    expect(x.aborted).toBe(false)
    x.chunk(' ')
    await jest.advanceTimersByTimeAsync(5 * S)
    expect(await caught).toMatchObject({ kind: 'Network', status: 0 })
    expect(x.aborted).toBe(true)
  })

  test('before the first byte, the idle timer runs from the send', async () => {
    const { get, sent } = setup()
    const caught = get(ask).catch((e: unknown) => e)
    const x = await sent()
    await jest.advanceTimersByTimeAsync(FETCH_IDLE_MS)
    expect(await caught).toMatchObject({ kind: 'Network' })
    expect(x.aborted).toBe(true)
  })
})

test('the log says the route, the status and the time, and never the URL or the token', async () => {
  const { get, sent } = setup()
  const p = get(ask)
  ;(await sent()).reply(200, '{}', { etag: '"cs1-1"' })
  await p
  const caught = get(ask).catch(() => {})
  ;(await sent(1)).onerror?.()
  await caught
  const lines = getLogLines().join('\n')
  expect(lines).toMatch(/chartsync\.state 200 \d+ms/)
  expect(lines).toMatch(/chartsync\.state failed \d+ms/)
  expect(lines).not.toContain('algo.example.com')
  expect(lines).not.toContain('tok-1')
  expect(lines).not.toContain('cs1-1')
})
