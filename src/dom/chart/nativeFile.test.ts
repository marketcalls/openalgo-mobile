// The trader's files as the chart page asks native for them (chart sync design 11.5, 11.6, 12.2).
// The chart's request router answers a request beyond its cap in flight with 429 at once
// (MAX_DOM_INFLIGHT in dom/gateway/requests.ts, 8), and the server lists up to 64 scripts and 64
// modules: so the page asks for at most FILES_AT_ONCE files at once, scripts and modules together.
import { CHART_NATIVE_PATHS, type DomReply, type DomToNative } from '~/dom/bridge/protocol'
import { createDomClient } from '~/dom/web/client'
import { FILES_AT_ONCE, nativeFile } from './nativeFile'

/** The chart router's cap (dom/gateway/requests.ts MAX_DOM_INFLIGHT). */
const ROUTER_CAP = 8

const hash = (i: number) => i.toString(16).padStart(64, '0')

/** Native as the chart's router has it: a reply a few turns later, 429 beyond its cap. */
function router(answer: (path: string) => DomReply = (path) => ({ status: 200, body: path })) {
  let inFlight = 0
  const seen = { most: 0, paths: [] as string[] }
  const client = createDomClient(async (m) => {
    const msg = m as DomToNative
    if (msg.kind !== 'request') return { status: 404, body: null }
    if (inFlight >= ROUTER_CAP) {
      return { status: 429, body: { status: 'error', code: 'TOO_MANY' } } satisfies DomReply
    }
    inFlight++
    seen.most = Math.max(seen.most, inFlight)
    seen.paths.push(msg.path)
    try {
      await new Promise((r) => setTimeout(r, 5))
      return answer(msg.path)
    } finally {
      inFlight--
    }
  })
  return { client, seen }
}

test('at most FILES_AT_ONCE files are asked at once, scripts and modules together', async () => {
  expect(FILES_AT_ONCE).toBeLessThan(ROUTER_CAP)
  const { client, seen } = router()
  const asks = Array.from({ length: 20 }, (_, i) =>
    nativeFile(
      client,
      i % 2 === 0 ? CHART_NATIVE_PATHS.script : CHART_NATIVE_PATHS.module,
      hash(i),
    ),
  )
  const got = await Promise.all(asks)
  // every file arrived (none refused as one too many), each as its own path
  expect(got).toEqual(
    Array.from(
      { length: 20 },
      (_, i) => `${i % 2 === 0 ? CHART_NATIVE_PATHS.script : CHART_NATIVE_PATHS.module}${hash(i)}`,
    ),
  )
  expect(seen.most).toBe(FILES_AT_ONCE)
  // in the order they were asked
  expect(seen.paths).toEqual(got)
})

test('a file native refuses, or a bridge that fails, frees its place for the next', async () => {
  const { client, seen } = router((path) =>
    path.endsWith(hash(1))
      ? { status: 404, body: { status: 'error' } }
      : { status: 200, body: path },
  )
  let broken = 0
  const failing = createDomClient(async () => {
    broken++
    throw new Error('the bridge went away')
  })
  const results = await Promise.allSettled([
    ...Array.from({ length: FILES_AT_ONCE }, () =>
      nativeFile(failing, CHART_NATIVE_PATHS.module, hash(99)),
    ),
    ...Array.from({ length: 10 }, (_, i) => nativeFile(client, CHART_NATIVE_PATHS.script, hash(i))),
  ])
  expect(broken).toBe(FILES_AT_ONCE)
  expect(results.slice(0, FILES_AT_ONCE).every((r) => r.status === 'rejected')).toBe(true)
  const rest = results.slice(FILES_AT_ONCE)
  expect(rest.map((r) => r.status)).toEqual(
    Array.from({ length: 10 }, (_, i) => (i === 1 ? 'rejected' : 'fulfilled')),
  )
  expect((rest[1] as PromiseRejectedResult).reason.message).toBe('not served by the app (404)')
  expect(seen.paths).toHaveLength(10)
})
