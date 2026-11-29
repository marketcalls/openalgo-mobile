// The trader's files as the chart page gets them (chart sync design 11.5, 11.6, 12.2): never
// fetched, always asked of native on the request bridge by hash (`CHART_NATIVE_PATHS`), as a JSON
// string body native read from its verified cache, FILES_AT_ONCE at a time; a refusal is a JSON
// 404. The page hashes the text again where it has `crypto.subtle`.
import type { DomReply, JSONValue } from '~/dom/bridge/protocol'
import { type DomClient, isOk, nextRid } from '~/dom/web/client'

/** One GET of the page's own to native: the reply, never forwarded as it is (gateway chartRoutes). */
export function askNative(
  client: DomClient,
  path: string,
  query?: Record<string, string>,
): Promise<DomReply> {
  return client.call({
    v: 1,
    kind: 'request',
    rid: nextRid(),
    method: 'GET',
    path,
    ...(query === undefined ? {} : { query }),
  })
}

const hex = (buf: ArrayBuffer) =>
  Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('')

/** The SHA-256 of `text`'s UTF-8 bytes, or null where the page has no `crypto.subtle`. */
export async function sha256(text: string): Promise<string | null> {
  const subtle = globalThis.crypto?.subtle
  if (subtle === undefined) return null
  return hex(await subtle.digest('SHA-256', new TextEncoder().encode(text)))
}

/**
 * The files the page asks native for at once, scripts and modules together. The page asks for every
 * listed file as it registers the trader's code (up to 64 of each kind), and the chart's request
 * router answers one request beyond its 8 in flight with 429 at once (dom/gateway/requests.ts
 * MAX_DOM_INFLIGHT, design 12.2): 4, as native downloads them (MODULE_FETCHES_AT_ONCE), which
 * leaves the router room for the widget's own requests.
 */
export const FILES_AT_ONCE = 4

let asking = 0
const waiting: Array<() => void> = []

/** `ask` once one of the FILES_AT_ONCE places is free, in the order asked; its place freed after. */
async function inTurn<T>(ask: () => Promise<T>): Promise<T> {
  if (asking < FILES_AT_ONCE) asking++
  // a place is handed over as it frees, so `asking` stays as it is
  else await new Promise<void>((resolve) => waiting.push(resolve))
  try {
    return await ask()
  } finally {
    const next = waiting.shift()
    if (next === undefined) asking--
    else next()
  }
}

/** Why a file could not be had, for the dropped study's detail. */
export class FileRefused extends Error {}

/** The text native serves at `prefix + sha`, checked against `sha` where the page can hash. */
export async function nativeFile(client: DomClient, prefix: string, sha: string): Promise<string> {
  const reply = await inTurn(() => askNative(client, prefix + sha))
  const body: JSONValue = reply.body
  if (!isOk(reply) || typeof body !== 'string') {
    throw new FileRefused(`not served by the app (${reply.status})`)
  }
  const got = await sha256(body)
  if (got !== null && got !== sha) throw new FileRefused('did not arrive intact')
  return body
}
