import {
  ApiError,
  type ApiErrorKind,
  DESKTOP_SIGN_IN_COPY,
  invalidSymbols,
  SIGN_IN_COPY,
  signInCopy,
  unknownFields,
  userMessage,
} from './errors'

/** Every kind, so a new one fails the typecheck until a test reads its copy. */
const FIXED_KINDS: Record<ApiErrorKind, true> = {
  BrokerLoggedOut: true,
  IpBanned: true,
  Unsupported: true,
  SemiAutoBlocked: true,
  RateLimited: true,
  Validation: true,
  Server: true,
  Network: true,
  MaybePlaced: true,
  SignedOut: true,
  SignInUnavailable: true,
  NotPermitted: true,
  AuthRetry: true,
}

describe('unknownFields reads the four S7 shapes', () => {
  test.each([
    [
      'placeorder/analyzer: a repr string',
      { status: 'error', message: "{'source': ['Unknown field.']}" },
      ['source'],
    ],
    [
      'history/funds/…: a dict message',
      { status: 'error', message: { source: ['Unknown field.'] } },
      ['source'],
    ],
    [
      'optionchain: "Validation error" with errors',
      { status: 'error', message: 'Validation error', errors: { with_greeks: ['Unknown field.'] } },
      ['with_greeks'],
    ],
    [
      'multioptiongreeks: "Validation failed" with errors',
      { status: 'error', message: 'Validation failed', errors: { extra: ['Unknown field.'] } },
      ['extra'],
    ],
  ])('%s', (_name, body, fields) => expect(unknownFields(body)).toEqual(fields))

  test('several fields, mixed with other errors, in the repr and dict forms', () => {
    const repr =
      "{'apikey': ['Missing data for required field.'], 'source': ['Unknown field.'], " +
      "'with_greeks': ['Unknown field.']}"
    expect(unknownFields({ status: 'error', message: repr })).toEqual(['source', 'with_greeks'])
    const dict = { apikey: ['Missing data for required field.'], a: ['Unknown field.'] }
    expect(unknownFields({ status: 'error', message: dict })).toEqual(['a'])
  })

  test('errors wins whenever it is present, whatever message says', () => {
    const body = {
      status: 'error',
      message: { source: ['Unknown field.'] },
      errors: { with_greeks: ['Unknown field.'] },
    }
    expect(unknownFields(body)).toEqual(['with_greeks'])
    expect(
      unknownFields({ status: 'error', message: "{'a': ['Unknown field.']}", errors: {} }),
    ).toBeUndefined()
  })

  test.each([
    [{ status: 'error', message: 'Query parameter is required and cannot be empty' }],
    [{ status: 'error', message: { symbol: ['Missing data for required field.'] } }],
    [{ status: 'error', message: 'Validation error', errors: { x: ['Not a valid boolean.'] } }],
    ['Unknown field.'],
    [null],
    [undefined],
  ])('no unknown field in %p → undefined', (body) => expect(unknownFields(body)).toBeUndefined())
})

describe('invalidSymbols reads a multiquotes 400 with no valid symbol', () => {
  // services/quotes_service.py:237-253
  const error = 'Symbol NIFTY25NOV25FUT not found in exchange NFO'

  test('each entry as {exchange, symbol}, without its error text', () => {
    const body = {
      status: 'error',
      message: error,
      invalid_symbols: [
        { symbol: 'NIFTY25NOV25FUT', exchange: 'NFO', error },
        { symbol: 'TYPO', exchange: 'NSE', error: 'Symbol TYPO not found in exchange NSE' },
      ],
    }
    expect(invalidSymbols(body)).toEqual([
      { exchange: 'NFO', symbol: 'NIFTY25NOV25FUT' },
      { exchange: 'NSE', symbol: 'TYPO' },
    ])
  })

  test('an entry without a string symbol and exchange is skipped', () => {
    const body = {
      status: 'error',
      message: 'Missing symbol or exchange in request',
      invalid_symbols: [
        { symbol: null, exchange: 'NSE' },
        'NSE:X',
        { symbol: 'A', exchange: 'NSE' },
      ],
    }
    expect(invalidSymbols(body)).toEqual([{ exchange: 'NSE', symbol: 'A' }])
  })

  test.each([
    [{ status: 'error', message: error }],
    [{ status: 'error', message: error, invalid_symbols: [] }],
    [{ status: 'error', message: error, invalid_symbols: 'NFO:NIFTY25NOV25FUT' }],
    [{ status: 'error', message: error, invalid_symbols: [{ symbol: null, exchange: null }] }],
    [null],
    ['invalid_symbols'],
  ])('none in %p → undefined', (body) => expect(invalidSymbols(body)).toBeUndefined())
})

describe('userMessage', () => {
  const err = (kind: ApiErrorKind, serverMessage?: string) =>
    new ApiError({ kind, status: 0, endpoint: 'funds', serverMessage })

  test.each<[ApiErrorKind, string | undefined, string]>([
    ['MaybePlaced', undefined, 'Status unknown: checking order book'],
    [
      'IpBanned',
      undefined,
      "This server has banned your IP address. Unban it in OpenAlgo's Security page from another network, then try again.",
    ],
    [
      'BrokerLoggedOut',
      undefined,
      'Your broker session has ended. Log in to your broker on the OpenAlgo web.',
    ],
    [
      'SemiAutoBlocked',
      'Cancel order operation is not allowed in Semi-Auto mode.',
      'Cancel order operation is not allowed in Semi-Auto mode.',
    ],
    [
      'Validation',
      'Another mode change is still in progress. Try again in a moment.',
      'Another mode change is still in progress. Try again in a moment.',
    ],
    ['Unsupported', 'ignored', "This server's version of OpenAlgo does not support this."],
    ['RateLimited', 'ignored', 'The server is busy. Wait a few seconds and try again.'],
    ['Server', 'ignored', 'The server ran into a problem. Try again in a moment.'],
    ['Network', undefined, "Can't reach the server. Check your connection and try again."],
    ['Validation', undefined, 'The server did not accept this request.'],
    [
      'SemiAutoBlocked',
      undefined,
      'This server uses Semi-Auto mode, so the web Action Center must approve this.',
    ],
  ])('%s (server message %p)', (kind, serverMessage, text) => {
    expect(userMessage(err(kind, serverMessage))).toBe(text)
  })

  test('an order refused behind a 429 gate says when to try again', () => {
    const e = new ApiError({
      kind: 'RateLimited',
      status: 0,
      endpoint: 'placeorder',
      retryInSec: 7,
    })
    expect(e.retryInSec).toBe(7)
    expect(userMessage(e)).toBe('The server is busy. Try again in 7 s.')
  })
})

test('ApiError carries its fields and is an Error', () => {
  const e = new ApiError({
    kind: 'Unsupported',
    status: 400,
    endpoint: 'history',
    unknownFields: ['source'],
  })
  expect(e).toBeInstanceOf(Error)
  expect(e).toMatchObject({ name: 'ApiError', kind: 'Unsupported', status: 400 })
  expect(e.unknownFields).toEqual(['source'])
  expect(e.message).toBe('history: Unsupported (400)')
  const v = new ApiError({
    kind: 'Validation',
    status: 400,
    endpoint: 'multiquotes',
    invalidSymbols: [{ exchange: 'NFO', symbol: 'NIFTY25NOV25FUT' }],
  })
  expect(v.invalidSymbols).toEqual([{ exchange: 'NFO', symbol: 'NIFTY25NOV25FUT' }])
})

describe('device sign-in kinds (design 8.3)', () => {
  const msg = (
    init: Partial<ConstructorParameters<typeof ApiError>[0]> & { kind: ApiError['kind'] },
  ) => userMessage(new ApiError({ status: 0, endpoint: 'funds', ...init }))

  test('each has its fixed copy', () => {
    expect(msg({ kind: 'SignedOut' })).toBe('This device was signed out. Sign in again.')
    expect(msg({ kind: 'AuthRetry', endpoint: 'placeorder' })).toBe(
      'Not sent: this phone was renewing its sign-in. Review and send again.',
    )
    expect(msg({ kind: 'NotPermitted', endpoint: 'placeorder' })).toBe(
      'This phone was signed in without Trading. To trade here, sign out of this device and sign in again with Trading ticked.',
    )
  })

  test('no sentence names an API key: the phone never holds one', () => {
    const kinds = Object.keys(FIXED_KINDS) as ApiErrorKind[]
    for (const kind of kinds) expect(msg({ kind })).not.toMatch(/api key/i)
    for (const signIn of ['turned_off', 'not_offered', 'refused'] as const) {
      expect(SIGN_IN_COPY[signIn]).not.toMatch(/api key/i)
    }
  })

  test("SignInUnavailable reads its status's sentence, or the server's", () => {
    expect(msg({ kind: 'SignInUnavailable', signIn: 'turned_off' })).toBe(
      'Device sign-in is turned off on this server. An admin turns it on in OpenAlgo web under Admin → Device sign-in; then tap Try again.',
    )
    expect(msg({ kind: 'SignInUnavailable', signIn: 'not_offered' })).toBe(
      'This server no longer offers device sign-in. Update OpenAlgo to 2.0.3.7 or later.',
    )
    expect(msg({ kind: 'SignInUnavailable', signIn: 'refused' })).toBe(
      "OpenAlgo is refusing this phone's sign-in. Try again, or sign in again.",
    )
    expect(
      msg({
        kind: 'SignInUnavailable',
        signIn: 'refused',
        serverMessage: "Use this server's https address to sign in.",
      }),
    ).toBe("Use this server's https address to sign in.")
  })

  // Owner 2026-11-30: never web's floor or web's Admin page on an OpenAlgo Desktop.
  test("OpenAlgo Desktop's sign-in sentences: its own, never web's floor or Admin page", () => {
    expect(DESKTOP_SIGN_IN_COPY).toEqual({
      turned_off:
        "Device sign-in is turned off on this OpenAlgo Desktop. An admin turns it on in OpenAlgo Desktop's Admin page; then tap Try again.",
      not_offered:
        'Device sign-in is not offered by this OpenAlgo Desktop. It comes in an OpenAlgo Desktop update.',
      refused: SIGN_IN_COPY.refused,
    })
    for (const signIn of ['turned_off', 'not_offered', 'refused'] as const) {
      expect(signInCopy(signIn, 'desktop')).toBe(DESKTOP_SIGN_IN_COPY[signIn])
      expect(signInCopy(signIn, 'web')).toBe(SIGN_IN_COPY[signIn])
      expect(DESKTOP_SIGN_IN_COPY[signIn]).not.toMatch(
        /2\.0\.3|Update OpenAlgo|OpenAlgo web|api key/i,
      )
      // an error the session raised on a Desktop says the Desktop's sentence
      expect(msg({ kind: 'SignInUnavailable', signIn, product: 'desktop' })).toBe(
        DESKTOP_SIGN_IN_COPY[signIn],
      )
    }
    expect(msg({ kind: 'SignInUnavailable', signIn: 'not_offered', product: 'web' })).toBe(
      SIGN_IN_COPY.not_offered,
    )
  })

  test("NotPermitted shows the server's sentence when it sent one", () => {
    expect(
      msg({
        kind: 'NotPermitted',
        serverMessage:
          'This device was not allowed to trade. Sign it out and sign it in again with Trading ticked.',
      }),
    ).toBe(
      'This device was not allowed to trade. Sign it out and sign it in again with Trading ticked.',
    )
  })
})
