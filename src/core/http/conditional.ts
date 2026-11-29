// Chart sync's GET (chart sync design 6), a sibling of the client rather than a part of it: the
// client builds paths from ENDPOINTS, reads only content-type and date, and has no ETag, 304 or
// idle timeout. This one takes an absolute URL that discovery validated, the device's Bearer
// token (never the API key, in no header and no query) and an optional If-None-Match, and runs
// over XMLHttpRequest, whose progress events reset an idle timer (React Native's fetch has no
// readable body stream). It shares the client's rules: no cookie, the ngrok header, the two ban
// replies (banFormOf), and a log line of `chartsync.<route> <status> <ms>` only.
import { FETCH_IDLE_MS, FETCH_TOTAL_MS } from '~/core/chartsync/contract'
import { NGROK_HEADER } from '~/core/config/constants'
import { log } from '~/core/log/logger'
import { banFormOf } from './client'
import { ApiError, isRecord } from './errors'

const TAG = 'http'

/** The parts of XMLHttpRequest used here (React Native's, or a test's or Node's stand-in). */
export type XhrLike = {
  open(method: string, url: string): void
  setRequestHeader(name: string, value: string): void
  getResponseHeader(name: string): string | null
  send(body: null): void
  abort(): void
  readonly readyState: number
  readonly status: number
  readonly responseText: string
  responseType: XMLHttpRequestResponseType
  withCredentials: boolean
  timeout: number
  onreadystatechange: (() => void) | null
  onprogress: ((e: { loaded?: number }) => void) | null
  onload: (() => void) | null
  onerror: (() => void) | null
  ontimeout: (() => void) | null
  onabort: (() => void) | null
}
export type XhrFactory = () => XhrLike

/**
 * Where the token comes from (services bind the device session's `access('read')`, `rejected`
 * and `accepted`). Each rejects with an ApiError when no token can be had.
 */
export type BearerSource = {
  token(): Promise<string>
  /** A 401 `invalid_token` for `token`: the token to send the request once more with. */
  rejected(token: string): Promise<string>
  /** The request got an answer other than a 401 `invalid_token`. */
  accepted(token: string): void
}

export type ConditionalGetDeps = {
  xhr: XhrFactory
  auth: BearerSource
  now?: () => number
  setTimer?: (fn: () => void, ms: number) => () => void
}

export type ConditionalRequest = {
  /** The log's name for the route: `state`, `module`, `instrument`. */
  route: string
  /** Absolute, from discovery (or a module endpoint plus a hash). */
  url: string
  /** Sent as If-None-Match when given. */
  etag?: string | null
  accept?: string
  /** The longest body taken, in characters; a longer one is refused and the transfer stopped. */
  maxChars: number
  signal?: AbortSignal
}

export type ConditionalReply =
  | { kind: 'ok'; status: 200; text: string; etag: string | null; contentType: string }
  | { kind: 'not_modified'; status: 304; etag: string | null }
  /** Any other answer, a 401 after its one retry included; `json` when the body is JSON. */
  | { kind: 'reply'; status: number; text: string; json?: unknown; contentType: string }

type Raw = { status: number; text: string; etag: string | null; contentType: string }

const defaultTimer = (fn: () => void, ms: number) => {
  const h = setTimeout(fn, ms)
  return () => clearTimeout(h)
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

const isInvalidToken = (status: number, json: unknown) =>
  status === 401 && isRecord(json) && json.error === 'invalid_token'

export function createConditionalGet(d: ConditionalGetDeps) {
  const now = d.now ?? Date.now
  const setTimer = d.setTimer ?? defaultTimer

  /** One exchange: resolves with any HTTP answer; rejects Network (none, a timeout, an abort). */
  function exchange(req: ConditionalRequest, token: string): Promise<Raw> {
    const endpoint = `chartsync.${req.route}`
    return new Promise<Raw>((resolve, reject) => {
      const started = now()
      const x = d.xhr()
      let done = false
      let cancelIdle = () => {}
      let cancelTotal = () => {}
      const onAbort = () => fail('aborted')
      const settle = (fn: () => void) => {
        if (done) return
        done = true
        cancelIdle()
        cancelTotal()
        req.signal?.removeEventListener('abort', onAbort)
        x.onreadystatechange = null
        x.onprogress = null
        x.onload = null
        x.onerror = null
        x.ontimeout = null
        x.onabort = null
        fn()
      }
      function fail(why: 'timeout' | 'failed' | 'aborted' | 'too large', status = 0) {
        settle(() => {
          try {
            x.abort()
          } catch {}
          log.info(TAG, `${endpoint} ${why} ${now() - started}ms`)
          const kind = why === 'too large' ? 'Server' : 'Network'
          reject(new ApiError({ kind, status, endpoint }))
        })
      }
      const armIdle = () => {
        cancelIdle()
        cancelIdle = setTimer(() => fail('timeout'), FETCH_IDLE_MS)
      }
      const overCap = (loaded?: number) =>
        Math.max(loaded ?? 0, x.responseText?.length ?? 0) > req.maxChars

      if (req.signal?.aborted) {
        fail('aborted')
        return
      }
      x.open('GET', req.url)
      x.responseType = ''
      x.withCredentials = false
      x.timeout = 0
      x.setRequestHeader('Authorization', `Bearer ${token}`)
      if (req.etag) x.setRequestHeader('If-None-Match', req.etag)
      x.setRequestHeader('Accept', req.accept ?? 'application/json')
      for (const [k, v] of Object.entries(NGROK_HEADER)) x.setRequestHeader(k, v)
      // Keeps the reply out of OkHttp's and NSURLCache's stores (design 6, "Caches").
      x.setRequestHeader('Cache-Control', 'no-store')
      // Every byte, and every state change before the first, says the server is still there.
      x.onreadystatechange = () => {
        if (!done) armIdle()
      }
      x.onprogress = (e) => {
        if (done) return
        armIdle()
        if (overCap(e?.loaded)) fail('too large', x.status)
      }
      x.onload = () => {
        if (done) return
        const status = x.status
        if (status === 0) return fail('failed')
        if (overCap()) return fail('too large', status)
        settle(() => {
          log.info(TAG, `${endpoint} ${status} ${now() - started}ms`)
          resolve({
            status,
            text: x.responseText ?? '',
            etag: x.getResponseHeader('etag'),
            contentType: x.getResponseHeader('content-type') ?? '',
          })
        })
      }
      x.onerror = () => fail('failed')
      x.ontimeout = () => fail('timeout')
      x.onabort = () => fail('aborted')
      req.signal?.addEventListener('abort', onAbort, { once: true })
      armIdle()
      cancelTotal = setTimer(() => fail('timeout'), FETCH_TOTAL_MS)
      x.send(null)
    })
  }

  /**
   * GETs `req.url` with the device's token. A 401 `invalid_token` gets one more try with the
   * token `rejected` hands back; a ban rejects IpBanned (the services guard stops all traffic).
   */
  return async function conditionalGet(req: ConditionalRequest): Promise<ConditionalReply> {
    let token = await d.auth.token()
    for (let attempt = 0; ; attempt++) {
      const raw = await exchange(req, token)
      const json = raw.status === 200 || raw.status === 304 ? undefined : parseJson(raw.text)
      if (isInvalidToken(raw.status, json)) {
        if (attempt === 0) {
          token = await d.auth.rejected(token)
          continue
        }
      } else {
        d.auth.accepted(token)
      }
      const banForm = banFormOf({ ...raw, json })
      if (banForm) {
        throw new ApiError({
          kind: 'IpBanned',
          status: raw.status,
          endpoint: `chartsync.${req.route}`,
          banForm,
        })
      }
      if (raw.status === 200) {
        return {
          kind: 'ok',
          status: 200,
          text: raw.text,
          etag: raw.etag,
          contentType: raw.contentType,
        }
      }
      if (raw.status === 304) return { kind: 'not_modified', status: 304, etag: raw.etag }
      return {
        kind: 'reply',
        status: raw.status,
        text: raw.text,
        json,
        contentType: raw.contentType,
      }
    }
  }
}

export type ConditionalGet = ReturnType<typeof createConditionalGet>
