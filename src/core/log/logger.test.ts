import { clearLogs, getLogLines, log, redact } from './logger'

const KEY = 'a'.repeat(64)

beforeEach(() => {
  clearLogs()
  for (const m of ['debug', 'info', 'warn', 'error'] as const) {
    jest.spyOn(console, m).mockImplementation(() => {})
  }
})
afterEach(() => jest.restoreAllMocks())

describe('redact', () => {
  test('masks apikey-like keys at any depth', () => {
    expect(redact({ apikey: KEY, nested: { api_key: 'x', Password: 'y', ok: 1 } })).toEqual({
      apikey: '[redacted]',
      nested: { api_key: '[redacted]', Password: '[redacted]', ok: 1 },
    })
    expect(redact([{ auth_token: 't' }])).toEqual([{ auth_token: '[redacted]' }])
  })

  test('masks apikey= query values in strings', () => {
    expect(redact('x?apikey=K')).toBe('x?apikey=[redacted]')
    expect(redact('x?apikey=K&b=1')).toBe('x?apikey=[redacted]&b=1')
  })

  test('masks a bare 64-hex string but not shorter hex', () => {
    expect(redact(`key ${KEY} end`)).toBe('key [redacted-key] end')
    expect(redact('a'.repeat(63))).toBe('a'.repeat(63))
  })

  test('handles errors, cycles and primitives', () => {
    expect(redact(new Error(`bad ${KEY}`))).toEqual({
      name: 'Error',
      message: 'bad [redacted-key]',
    })
    const a: Record<string, unknown> = {}
    a.self = a
    expect(() => redact(a)).not.toThrow()
    expect(redact(5)).toBe(5)
    expect(redact(null)).toBeNull()
  })
})

describe('logger', () => {
  test('lines carry level, tag and redacted data', () => {
    log.info('http', 'sent', { apikey: KEY, n: 1 })
    const [line] = getLogLines()
    expect(line).toContain('INFO [http] sent')
    expect(line).toContain('"n":1')
    expect(line).not.toContain(KEY)
  })

  test('the message is redacted too', () => {
    log.warn('t', `GET /x?apikey=${KEY}`)
    expect(getLogLines()[0]).not.toContain(KEY)
  })

  test('keeps the last 500 lines and honours the limit', () => {
    for (let i = 0; i < 520; i++) log.debug('t', `m${i}`)
    const all = getLogLines()
    expect(all).toHaveLength(500)
    expect(all[0]).toContain('m20')
    expect(all[499]).toContain('m519')
    expect(getLogLines(2)).toHaveLength(2)
  })

  test('clearLogs empties the buffer', () => {
    log.error('t', 'x')
    clearLogs()
    expect(getLogLines()).toEqual([])
  })

  test('mirrors to the console in __DEV__ only', () => {
    log.info('t', 'dev')
    expect(console.info).toHaveBeenCalledTimes(1)
    const g = globalThis as { __DEV__?: boolean }
    const prev = g.__DEV__
    g.__DEV__ = false
    log.info('t', 'prod')
    g.__DEV__ = prev
    expect(console.info).toHaveBeenCalledTimes(1)
  })
})

describe('device sign-in secrets (design 14)', () => {
  // Built at run time: no token is ever committed (the gitleaks rule).
  const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url')
  const JWT = `${b64({ alg: 'RS256', typ: 'at+jwt' })}.${b64({ iss: 'urn:openalgo:device-auth' })}.${'s'.repeat(43)}`
  const REFRESH = `oadr_${'R'.repeat(43)}`

  test('masks the token and code keys at any depth', () => {
    expect(
      redact({
        access_token: 'a',
        refresh_token: 'r',
        device_code: 'd',
        user_code: 'u',
        Authorization: 'Bearer x',
        nested: { token: 't', ok: 1 },
      }),
    ).toEqual({
      access_token: '[redacted]',
      refresh_token: '[redacted]',
      device_code: '[redacted]',
      user_code: '[redacted]',
      Authorization: '[redacted]',
      nested: { token: '[redacted]', ok: 1 },
    })
  })

  test('masks Bearer credentials, oadr_ tokens, JWT-shaped strings and user_code= values', () => {
    expect(redact(`Authorization: Bearer ${JWT}`)).toBe('Authorization: Bearer [redacted]')
    expect(redact(`got ${REFRESH} back`)).toBe('got [redacted-token] back')
    expect(redact(`token ${JWT} end`)).toBe('token [redacted-token] end')
    expect(redact('https://x/device?user_code=BDKF-QRTW&a=1')).toBe(
      'https://x/device?user_code=[redacted]&a=1',
    )
  })

  test('a line never carries one, in its message or its data', () => {
    log.warn('auth', `failed with ${REFRESH} and ${JWT}`, {
      body: `refresh_token=${REFRESH}`,
      url: 'http://192.168.1.20:5000/device?user_code=BDKF-QRTW',
      e: new Error(`Bearer ${JWT}`),
    })
    const all = getLogLines().join('\n')
    expect(all).not.toContain(REFRESH)
    expect(all).not.toContain(JWT)
    expect(all).not.toContain('BDKF-QRTW')
    expect(all).not.toMatch(/oadr_|eyJ[\w-]+\.eyJ/)
  })
})
