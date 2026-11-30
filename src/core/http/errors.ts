// The error model (design 7.5) for the stock server's replies (contract S3-S7).
// Relative, not '~/': scripts/golden.test.mjs loads api.ts and this file with Node's own resolver.
import { MIN_SERVER_VERSION } from '../config/constants'
import type { ServerProduct } from '../config/product'

export type ApiErrorKind =
  | 'BrokerLoggedOut'
  | 'IpBanned'
  | 'Unsupported'
  | 'SemiAutoBlocked'
  | 'RateLimited'
  | 'Validation'
  | 'Server'
  | 'Network'
  | 'MaybePlaced'
  // Device sign-in (design 8.3): none of them is ever a reply from an order's own endpoint.
  /** The server ended this device's sign-in (a refresh answered `invalid_grant`). */
  | 'SignedOut'
  /** Device sign-in is turned off, no longer offered, or refusing this phone (`signIn` says which). */
  | 'SignInUnavailable'
  /** The device may not do this: a 403 `insufficient_scope`, or refused unsent (view only). */
  | 'NotPermitted'
  /** An order the gate refused with 401 `invalid_token`: nothing reached the broker; review and send again. */
  | 'AuthRetry'

/** Which of the two ban replies the server sent (S4). */
export type BanForm = 'text' | 'json'

/** Why a device profile's sign-in does not work now (design 10.2); the tokens stay. */
export type SignInProblem = 'turned_off' | 'not_offered' | 'refused'

/** One contract a request named. */
export type SymbolRef = { exchange: string; symbol: string }

export type ApiErrorInit = {
  kind: ApiErrorKind
  /** The HTTP status, or 0 when no response arrived. */
  status: number
  /** The endpoint id, or the path for a public GET. */
  endpoint: string
  serverMessage?: string
  unknownFields?: string[]
  /** A multiquotes 400 when no symbol was valid: the contracts the server does not list. */
  invalidSymbols?: SymbolRef[]
  /**
   * A 400 that refused the whole request for some of its `symbols` entries (marshmallow's
   * `symbols.<i>.exchange`, an exchange the server does not accept): their indexes.
   */
  refusedAt?: number[]
  banForm?: BanForm
  /** A RateLimited order the scheduler refused unsent: the seconds until its 429 gate opens. */
  retryInSec?: number
  /** SignInUnavailable: which of the three statuses. */
  signIn?: SignInProblem
  /** SignInUnavailable: the server's product, whose sentence it reads (owner 2026-11-30). */
  product?: ServerProduct
}

export class ApiError extends Error {
  readonly kind: ApiErrorKind
  readonly status: number
  readonly endpoint: string
  readonly serverMessage?: string
  readonly unknownFields?: string[]
  readonly invalidSymbols?: SymbolRef[]
  readonly refusedAt?: number[]
  readonly banForm?: BanForm
  readonly retryInSec?: number
  readonly signIn?: SignInProblem
  readonly product?: ServerProduct

  constructor(init: ApiErrorInit) {
    super(`${init.endpoint}: ${init.kind} (${init.status})`)
    this.name = 'ApiError'
    this.kind = init.kind
    this.status = init.status
    this.endpoint = init.endpoint
    this.serverMessage = init.serverMessage
    this.unknownFields = init.unknownFields
    this.invalidSymbols = init.invalidSymbols
    this.refusedAt = init.refusedAt
    this.banForm = init.banForm
    this.retryInSec = init.retryInSec
    this.signIn = init.signIn
    this.product = init.product
  }
}

export const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const UNKNOWN_FIELD = 'Unknown field.'
// One `'field': [...]` entry of Python's repr() of marshmallow's error dict.
const REPR_ENTRY = /'([^']+)':\s*\[([^\]]*)\]/g

function fromDict(v: unknown, out: string[]): void {
  if (!isRecord(v)) return
  for (const [k, x] of Object.entries(v)) {
    if (Array.isArray(x)) {
      if (x.includes(UNKNOWN_FIELD)) out.push(k)
    } else fromDict(x, out)
  }
}

/**
 * The fields a 400 rejects as unknown, from any of the four S7 shapes: a repr string
 * `message`, a dict `message`, or `errors`, which is read whenever it is present.
 */
export function unknownFields(body: unknown): string[] | undefined {
  if (!isRecord(body)) return undefined
  const out: string[] = []
  if (body.errors !== undefined) fromDict(body.errors, out)
  else if (typeof body.message === 'string') {
    for (const [, field = '', list = ''] of body.message.matchAll(REPR_ENTRY)) {
      if (list.includes(`'${UNKNOWN_FIELD}'`)) out.push(field)
    }
  } else fromDict(body.message, out)
  return out.length ? out : undefined
}

/**
 * The contracts a multiquotes 400 names when none was valid (services/quotes_service.py:237-253):
 * `invalid_symbols[{symbol, exchange, error}]`. Entries without both strings are skipped.
 */
export function invalidSymbols(body: unknown): SymbolRef[] | undefined {
  if (!isRecord(body) || !Array.isArray(body.invalid_symbols)) return undefined
  const out: SymbolRef[] = []
  for (const x of body.invalid_symbols) {
    if (isRecord(x) && typeof x.exchange === 'string' && typeof x.symbol === 'string') {
      out.push({ exchange: x.exchange, symbol: x.symbol })
    }
  }
  return out.length ? out : undefined
}

/**
 * The `symbols` entries a 400 refused one by one, as marshmallow reports a nested list:
 * `{message: {symbols: {"3": {exchange: ["Must be one of: ..."]}}}}` (restx_api/multiquotes.py;
 * the exchange OneOf since 2.0.0.1, before NCO and two index exchanges were added). The whole
 * batch fails, and no `invalid_symbols` names the entry.
 */
export function refusedIndexes(body: unknown): number[] | undefined {
  if (!isRecord(body) || !isRecord(body.message) || !isRecord(body.message.symbols))
    return undefined
  const out = Object.entries(body.message.symbols)
    .filter(([k, v]) => /^\d+$/.test(k) && isRecord(v))
    .map(([k]) => Number(k))
  return out.length ? out : undefined
}

const FIXED: Record<ApiErrorKind, string> = {
  MaybePlaced: 'Status unknown: checking order book',
  IpBanned:
    "This server has banned your IP address. Unban it in OpenAlgo's Security page from another network, then try again.",
  BrokerLoggedOut: 'Your broker session has ended. Log in to your broker on the OpenAlgo web.',
  Unsupported: "This server's version of OpenAlgo does not support this.",
  RateLimited: 'The server is busy. Wait a few seconds and try again.',
  Server: 'The server ran into a problem. Try again in a moment.',
  Network: "Can't reach the server. Check your connection and try again.",
  // Used only when the server sent no message:
  SemiAutoBlocked: 'This server uses Semi-Auto mode, so the web Action Center must approve this.',
  Validation: 'The server did not accept this request.',
  SignedOut: 'This device was signed out. Sign in again.',
  SignInUnavailable: "OpenAlgo is refusing this phone's sign-in. Try again, or sign in again.",
  NotPermitted:
    'This phone was signed in without Trading. To trade here, sign out of this device and sign in again with Trading ticked.',
  AuthRetry: 'Not sent: this phone was renewing its sign-in. Review and send again.',
}

/** The banner sentence for each sign-in status that keeps the tokens (design 6, 10.2). */
export const SIGN_IN_COPY: Record<SignInProblem, string> = {
  turned_off:
    'Device sign-in is turned off on this server. An admin turns it on in OpenAlgo web under Admin → Device sign-in; then tap Try again.',
  not_offered: `This server no longer offers device sign-in. Update OpenAlgo to ${MIN_SERVER_VERSION} or later.`,
  refused: "OpenAlgo is refusing this phone's sign-in. Try again, or sign in again.",
}

/**
 * The same on OpenAlgo Desktop (owner 2026-11-30): web's floor and web's Admin page mean nothing
 * there, and device sign-in comes to Desktop in a Desktop update.
 */
export const DESKTOP_SIGN_IN_COPY: Record<SignInProblem, string> = {
  turned_off:
    "Device sign-in is turned off on this OpenAlgo Desktop. An admin turns it on in OpenAlgo Desktop's Admin page; then tap Try again.",
  not_offered:
    'Device sign-in is not offered by this OpenAlgo Desktop. It comes in an OpenAlgo Desktop update.',
  refused: SIGN_IN_COPY.refused,
}

/** A sign-in status's sentence on the server's product. */
export const signInCopy = (p: SignInProblem, product: ServerProduct): string =>
  (product === 'desktop' ? DESKTOP_SIGN_IN_COPY : SIGN_IN_COPY)[p]

/**
 * The text to show for `e`. SemiAutoBlocked, Validation, NotPermitted and SignInUnavailable show
 * the server's reason when it sent one; an order refused behind a 429 gate says when to try again.
 */
export function userMessage(e: ApiError): string {
  if (
    (e.kind === 'SemiAutoBlocked' ||
      e.kind === 'Validation' ||
      e.kind === 'NotPermitted' ||
      e.kind === 'SignInUnavailable') &&
    e.serverMessage
  ) {
    return e.serverMessage
  }
  if (e.kind === 'SignInUnavailable') return signInCopy(e.signIn ?? 'refused', e.product ?? 'web')
  if (e.kind === 'RateLimited' && e.retryInSec !== undefined) {
    return `The server is busy. Try again in ${e.retryInSec} s.`
  }
  return FIXED[e.kind]
}
