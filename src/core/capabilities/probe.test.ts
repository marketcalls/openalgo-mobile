import { keylessClient } from '~/core/http/clients'
import { ENDPOINTS } from '~/core/http/endpoints'
import { type Route, type ScriptedReply, scriptedFetch } from '../../../test/helpers/fakeFetch'
import { type FeatureId, gate, VERSION_GATES } from './gates'
import { type ProbeOutcome, probeServer, readAppInfo, readAppVersion, withProduct } from './probe'

const ORIGIN = 'https://algo.example.com'
const NOW = Date.UTC(2026, 10, 24, 4, 0)

const BASE = [
  'ping',
  'search',
  'funds',
  'analyzer',
  'quotes',
  'multiquotes',
  'depth',
  'history',
  'optionchain',
  'multioptiongreeks',
]
const TOOLS = ['portfolio/backtest', 'sip/backtest']
const ALL_2_0_3_7 = [...BASE, ...TOOLS, 'sectorrotation']

const SPA = '<!doctype html><html><body><div id="root"></div></body></html>'
const html = (status = 200, body = SPA): ScriptedReply => ({
  status,
  contentType: 'text/html; charset=utf-8',
  body,
})
const appInfo = (version: string): ScriptedReply => ({
  status: 200,
  body: { status: 'success', version, name: 'OpenAlgo' },
})
// flask-restx paths keys: "/placeorder/", "/portfolio/backtest", "/market/timings/".
const swagger = (ids: readonly string[]): ScriptedReply => ({
  status: 200,
  body: {
    swagger: '2.0',
    info: { version: '1.0' },
    paths: Object.fromEntries(ids.map((id, i) => [i % 2 ? `/${id}` : `/${id}/`, { post: {} }])),
  },
})
// POST {} to an existing endpoint: 400 JSON, before any credential is looked at (S7): the
// server's own field error, which names its API key field.
const MISSING_KEY: ScriptedReply = {
  status: 400,
  body: { status: 'error', message: { apikey: ['Missing data for required field.'] } },
}
const NOT_FOUND: ScriptedReply = {
  status: 404,
  body: { status: 'error', message: 'Not found', path: '/api/v1/x' },
}
const BAN_TEXT: ScriptedReply = {
  status: 403,
  contentType: 'text/plain',
  body: 'Access Denied: Your IP has been banned',
}
const BAN_JSON: ScriptedReply = { status: 403, body: { error: 'Access Denied' } }

const APP_INFO = 'GET /auth/app-info'
const SWAGGER = 'GET /api/v1/swagger.json'
const post = (id: string) => `POST /api/v1/${id}`

/** Every route the probe could touch answers `reply`. */
function everything(reply: Route): Record<string, Route> {
  const routes: Record<string, Route> = { [APP_INFO]: reply, [SWAGGER]: reply }
  for (const id of Object.keys(ENDPOINTS)) routes[post(id)] = reply
  return routes
}

/** A stock server: app-info when `version` is set, swagger unless false, and its endpoints. */
function stock(s: {
  version?: string
  endpoints: readonly string[]
  swagger?: boolean
  json404?: boolean
}): Record<string, Route> {
  const missing = s.json404 ? NOT_FOUND : html()
  const routes = everything(missing)
  for (const id of s.endpoints) routes[post(id)] = MISSING_KEY
  if (s.version) routes[APP_INFO] = appInfo(s.version)
  if (s.swagger !== false) routes[SWAGGER] = swagger(s.endpoints)
  return routes
}

function setup(routes: Record<string, Route>) {
  const fetch = scriptedFetch(routes)
  const http = keylessClient(ORIGIN, fetch)
  const posts = () => fetch.calls.filter((c) => c.method === 'POST')
  const posted = () => posts().map((c) => c.url.replace(`${ORIGIN}/api/v1/`, ''))
  return { http, fetch, posts, posted }
}

function okCaps(out: ProbeOutcome) {
  if (out.kind !== 'ok') throw new Error(`expected ok, got ${out.kind}`)
  return out.caps
}

const FEATURES: FeatureId[] = [
  ...(Object.keys(VERSION_GATES) as (keyof typeof VERSION_GATES)[]),
  'historySource',
]

beforeEach(() => {
  for (const m of ['debug', 'info', 'warn', 'error'] as const) {
    jest.spyOn(console, m).mockImplementation(() => {})
  }
})
afterEach(() => jest.restoreAllMocks())

describe('a stock server with app-info', () => {
  test('2.0.3.7: every gate on, zero POST probes', async () => {
    const { http, fetch, posts } = setup(
      stock({ version: '2.0.3.7', endpoints: ALL_2_0_3_7, json404: true }),
    )
    const caps = okCaps(await probeServer({ http, host: ORIGIN, now: NOW }))
    expect(caps).toEqual({
      host: ORIGIN,
      version: '2.0.3.7',
      versionSource: 'app-info',
      endpoints: ALL_2_0_3_7,
      probed: {},
      fields: {},
      features: {},
      ws: { orderStream: null, ping: null, close1012: true, authDeadline: true },
      probedAt: NOW,
      product: 'web',
    })
    for (const f of FEATURES) expect([f, gate(caps, f).on]).toEqual([f, true])
    expect(posts()).toEqual([])
    expect(fetch.calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      `GET ${ORIGIN}/auth/app-info`,
      `GET ${ORIGIN}/api/v1/swagger.json`,
    ])
  })

  test('owner 2026-11-29: the version refuses nothing; discovery, read next, is the gate', async () => {
    // 2.0.3.6 is the OpenAlgo candidate with device sign-in; the server step decides on discovery
    for (const version of ['2.0.3.6', '2.0.3.5', '2.0.3.0', '2.0.1.6', '1.9.9.9', '2.0.3.7']) {
      const any = setup(stock({ version, endpoints: ALL_2_0_3_7, json404: true }))
      const caps = okCaps(await probeServer({ http: any.http, host: ORIGIN, now: NOW }))
      expect([version, caps.version, caps.versionSource]).toEqual([version, version, 'app-info'])
      expect(any.posts()).toEqual([])
    }
  })

  test("app-info's 2.0.1.17 reads as 2.0.1.7", async () => {
    const { http } = setup(stock({ version: '2.0.1.17', endpoints: BASE }))
    expect(okCaps(await probeServer({ http, host: ORIGIN, now: NOW })).version).toBe('2.0.1.7')
  })

  test('without swagger, the tool and GTT endpoints are probed, and the evidence gates them', async () => {
    const { http, posted } = setup(
      stock({
        version: '2.0.3.7',
        endpoints: [...BASE, ...TOOLS, 'gttorderbook'],
        swagger: false,
      }),
    )
    const caps = okCaps(await probeServer({ http, host: ORIGIN, now: NOW }))
    expect(caps).toMatchObject({
      version: '2.0.3.7',
      versionSource: 'app-info',
      endpoints: null,
      probed: {
        'portfolio/backtest': true,
        'sip/backtest': true,
        sectorrotation: false,
        gttorderbook: true,
      },
      features: {},
    })
    expect(posted()).toEqual([
      'portfolio/backtest',
      'sip/backtest',
      'sectorrotation',
      'gttorderbook',
    ])
    expect(gate(caps, 'portfolioTools').on).toBe(true)
    expect(gate(caps, 'sectorRotation').on).toBe(false)
  })

  test('a network error on swagger counts as no swagger', async () => {
    const routes = stock({ version: '2.0.3.7', endpoints: ALL_2_0_3_7, json404: true })
    routes[SWAGGER] = 'throw'
    const { http, posted } = setup(routes)
    const caps = okCaps(await probeServer({ http, host: ORIGIN, now: NOW }))
    expect(caps.endpoints).toBeNull()
    expect(posted()).toEqual([
      'portfolio/backtest',
      'sip/backtest',
      'sectorrotation',
      'gttorderbook',
    ])
  })
})

// Owner 2026-11-30: OpenAlgo Desktop's app-info has web's shape and a version of its own (1.0.x).
describe('the product: OpenAlgo web or OpenAlgo Desktop', () => {
  const withInfo = (body: Record<string, unknown>) => {
    const routes = stock({ endpoints: ALL_2_0_3_7, json404: true })
    routes[APP_INFO] = { status: 200, body: { status: 'success', name: 'OpenAlgo', ...body } }
    return setup(routes)
  }
  const probe = async (body: Record<string, unknown>) =>
    okCaps(await probeServer({ http: withInfo(body).http, host: ORIGIN, now: NOW }))

  test("Desktop 1.0.11, whose app-info names no product: Desktop, and its feed's floors are Desktop's", async () => {
    const { http, posts } = withInfo({ version: '1.0.11' })
    const caps = okCaps(await probeServer({ http, host: ORIGIN, now: NOW }))
    expect(caps).toMatchObject({ version: '1.0.11', versionSource: 'app-info', product: 'desktop' })
    expect(caps.ws).toEqual({ orderStream: null, ping: null, close1012: true, authDeadline: true })
    for (const f of FEATURES) expect([f, gate(caps, f).on]).toEqual([f, true])
    expect(posts()).toEqual([])
  })

  test.each<[string, Record<string, unknown>, 'web' | 'desktop']>([
    ['1.0.10 with no product', { version: '1.0.10' }, 'desktop'],
    [
      "product 'desktop' (Desktop with device sign-in)",
      { version: '1.2.0', product: 'desktop' },
      'desktop',
    ],
    [
      "product 'desktop' beats a web-shaped version",
      { version: '2.0.3.8', product: 'desktop' },
      'desktop',
    ],
    ["product 'web' beats a Desktop-shaped version", { version: '1.0.11', product: 'web' }, 'web'],
    ['an unknown product is web', { version: '1.0.11', product: 'tv' }, 'web'],
    ['a product that is not a string names none', { version: '1.0.11', product: 7 }, 'desktop'],
    ['web 2.0.3.8', { version: '2.0.3.8' }, 'web'],
    ['a three-part 2.x stays web', { version: '2.0.3' }, 'web'],
  ])('%s: %s', async (_, body, product) => {
    const caps = await probe(body)
    expect(caps.product).toBe(product)
    expect(caps.ws.close1012).toBe(product === 'desktop' || body.version === '2.0.3.8')
  })

  test('readAppInfo reads the version and the product; readAppVersion the version only', async () => {
    expect(await readAppInfo(withInfo({ version: 'v1.0.11', product: 'desktop' }).http)).toEqual({
      version: '1.0.11',
      product: 'desktop',
    })
    expect(await readAppInfo(withInfo({ version: '2.0.3.8' }).http)).toEqual({
      version: '2.0.3.8',
      product: null,
    })
    expect(await readAppInfo(setup({ [APP_INFO]: html() }).http)).toBeNull()
    expect(await readAppVersion(withInfo({ version: '1.0.11', product: 'desktop' }).http)).toBe(
      '1.0.11',
    )
  })

  test("withProduct: discovery's product, with the feed's floors read again from its table", async () => {
    const web = await probe({ version: '1.0.11', product: 'web' })
    expect(web.ws).toMatchObject({ close1012: false, authDeadline: false })
    const desktop = withProduct(web, 'desktop')
    expect(desktop).toEqual({
      ...web,
      product: 'desktop',
      ws: { ...web.ws, close1012: true, authDeadline: true },
    })
    // the same product changes nothing
    expect(withProduct(desktop, 'desktop')).toBe(desktop)
  })
})

describe('no app-info: the OpenAlgo marker, sectorrotation', () => {
  test('the marker in swagger → ok, version null, versionSource marker, no probes', async () => {
    const { http, posts } = setup(stock({ endpoints: ALL_2_0_3_7 }))
    const caps = okCaps(await probeServer({ http, host: ORIGIN, now: NOW }))
    expect(caps).toMatchObject({ version: null, versionSource: 'marker', probed: {} })
    expect(caps.ws).toEqual({
      orderStream: null,
      ping: null,
      close1012: false,
      authDeadline: false,
    })
    expect(gate(caps, 'portfolioTools').on).toBe(true)
    expect(gate(caps, 'optionchainGreeks')).toMatchObject({
      on: false,
      reason: 'server version unknown',
    })
    expect(posts()).toEqual([])
  })

  test('swagger without the marker → ok, version null, versionSource none: a 2.0.2 server, for discovery to decide', async () => {
    const { http, posts } = setup(stock({ endpoints: [...BASE, ...TOOLS] }))
    const caps = okCaps(await probeServer({ http, host: ORIGIN, now: NOW }))
    expect(caps).toMatchObject({
      version: null,
      versionSource: 'none',
      endpoints: [...BASE, ...TOOLS],
    })
    expect(posts()).toEqual([])
  })

  test('all HTML, but sectorrotation answers 400 JSON → ok, and the other tools are probed once each', async () => {
    const routes = everything(html())
    routes[post('sectorrotation')] = MISSING_KEY
    const { http, posts, posted } = setup(routes)
    const caps = okCaps(await probeServer({ http, host: ORIGIN, now: NOW }))
    expect(caps).toMatchObject({
      version: null,
      versionSource: 'marker',
      endpoints: null,
      probed: {
        sectorrotation: true,
        'portfolio/backtest': false,
        'sip/backtest': false,
        gttorderbook: false,
      },
    })
    expect(posted()).toEqual([
      'sectorrotation',
      'portfolio/backtest',
      'sip/backtest',
      'gttorderbook',
    ])
    expect(posts().length).toBeLessThanOrEqual(10)
    // Probes are keyless POST {} with a JSON content type (GC).
    for (const c of posts()) {
      expect(c.body).toEqual({})
      expect(c.headers['content-type']).toBe('application/json')
    }
  })

  test('no marker, but ping answers like OpenAlgo → ok, versionSource none, the tools probed once each', async () => {
    const routes = everything(html(404))
    routes[post('ping')] = MISSING_KEY
    routes[post('multioptiongreeks')] = MISSING_KEY
    const { http, posted } = setup(routes)
    const caps = okCaps(await probeServer({ http, host: ORIGIN, now: NOW }))
    expect(caps).toMatchObject({ version: null, versionSource: 'none', endpoints: null })
    expect(posted()).toEqual([
      'sectorrotation',
      'ping',
      'portfolio/backtest',
      'sip/backtest',
      'gttorderbook',
    ])
  })

  test('maxProbes caps the total', async () => {
    const routes = everything(html())
    routes[post('sectorrotation')] = MISSING_KEY
    const { http, posted } = setup(routes)
    const caps = okCaps(await probeServer({ http, host: ORIGIN, now: NOW, maxProbes: 2 }))
    expect(posted()).toEqual(['sectorrotation', 'portfolio/backtest'])
    expect(caps.probed).toEqual({ sectorrotation: true, 'portfolio/backtest': false })
  })

  test('an inconclusive probe is not recorded', async () => {
    const routes = everything(html())
    routes[post('sectorrotation')] = MISSING_KEY
    routes[post('sip/backtest')] = { status: 500, body: 'An unexpected error occurred' }
    const { http } = setup(routes)
    const caps = okCaps(await probeServer({ http, host: ORIGIN, now: NOW }))
    expect(caps.probed).toEqual({
      sectorrotation: true,
      'portfolio/backtest': false,
      gttorderbook: false,
    })
  })
})

describe('(RF 2) something else answers', () => {
  test.each<[string, ScriptedReply]>([
    ['everything 200 html (captive portal)', html()],
    [
      'an ngrok interstitial',
      html(
        200,
        '<!DOCTYPE html><html><head><title>ngrok</title></head><body>Visit Site</body></html>',
      ),
    ],
    ['an nginx 502 error page', html(502, '<html><body><h1>502 Bad Gateway</h1></body></html>')],
    ['an nginx 404 error page', html(404, '<html><body><h1>404 Not Found</h1></body></html>')],
    ['plain text 500', { status: 500, body: 'Internal Server Error' }],
  ])('%s → not_openalgo, ≤ 10 probes', async (_name, reply) => {
    const { http, posts } = setup(everything(reply))
    expect(await probeServer({ http, host: ORIGIN, now: NOW })).toEqual({ kind: 'not_openalgo' })
    expect(posts().length).toBeLessThanOrEqual(10)
  })
})

describe('bans and network errors', () => {
  test.each<[string, string, 'text' | 'json', ScriptedReply]>([
    ['app-info', APP_INFO, 'text', BAN_TEXT],
    ['app-info', APP_INFO, 'json', BAN_JSON],
    ['swagger', SWAGGER, 'json', BAN_JSON],
    ['the marker probe', post('sectorrotation'), 'text', BAN_TEXT],
  ])('a ban on %s → banned (%s)', async (_name, route, form, reply) => {
    const routes = everything(html())
    routes[route] = reply
    const { http } = setup(routes)
    expect(await probeServer({ http, host: ORIGIN, now: NOW })).toEqual({ kind: 'banned', form })
  })

  test('a ban stops the probe at once', async () => {
    const routes = everything(html())
    routes[SWAGGER] = BAN_TEXT
    const { http, fetch } = setup(routes)
    await probeServer({ http, host: ORIGIN, now: NOW })
    expect(fetch.calls).toHaveLength(2)
  })

  test('a network error on app-info → unreachable, and nothing else is sent', async () => {
    const routes = stock({ version: '2.0.3.7', endpoints: ALL_2_0_3_7 })
    routes[APP_INFO] = 'throw'
    const { http, fetch } = setup(routes)
    expect(await probeServer({ http, host: ORIGIN, now: NOW })).toEqual({ kind: 'unreachable' })
    expect(fetch.calls).toHaveLength(1)
  })
})

describe('readAppVersion', () => {
  test.each<[string, ScriptedReply, string | null]>([
    ['JSON with a string version, normalized', appInfo('v2.0.1.17'), '2.0.1.7'],
    ['JSON with a numeric version', { status: 200, body: { status: 'success', version: 2 } }, null],
    ['the SPA shell', html(), null],
    ['a 404 JSON', NOT_FOUND, null],
  ])('%s', async (_name, reply, out) => {
    const { http } = setup({ [APP_INFO]: reply })
    expect(await readAppVersion(http)).toBe(out)
  })

  test('throws Network and IpBanned', async () => {
    await expect(readAppVersion(setup({ [APP_INFO]: 'throw' }).http)).rejects.toMatchObject({
      kind: 'Network',
    })
    await expect(readAppVersion(setup({ [APP_INFO]: BAN_JSON }).http)).rejects.toMatchObject({
      kind: 'IpBanned',
    })
  })
})
