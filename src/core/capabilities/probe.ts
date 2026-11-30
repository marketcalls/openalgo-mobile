// The capability probe (design 7.1): two public GETs, then at most `maxProbes` keyless
// `POST {}` probes. A server that never answers like OpenAlgo is not_openalgo (RF 2): only a JSON
// reply with a string `status` counts as OpenAlgo's. The version refuses nothing (owner,
// 2026-11-29): any OpenAlgo gets its caps, and the server step's discovery read decides whether
// the app can sign in there (device-only design 3).
import { readProduct, type ServerProduct, serverProduct } from '~/core/config/product'
import { atLeast, normalizeVersion } from '~/core/config/version'
import type { HttpClient } from '~/core/http/client'
import type { EndpointId } from '~/core/http/endpoints'
import { ApiError, type ApiErrorKind, type BanForm } from '~/core/http/errors'
import { AppInfoSchema, SwaggerSchema } from '~/core/http/schemas'
import { log } from '~/core/log/logger'
import { type Capabilities, versionGates, type WsCaps } from './gates'

export type ProbeOutcome =
  | { kind: 'ok'; caps: Capabilities }
  | { kind: 'not_openalgo' }
  | { kind: 'unreachable' }
  | { kind: 'banned'; form: BanForm }

export type ProbeOptions = {
  http: Pick<HttpClient, 'getPublic' | 'probe'>
  /** Recorded as `Capabilities.host`: the REST origin being probed. */
  host: string
  /** Recorded as `Capabilities.probedAt`, in ms. */
  now: number
  maxProbes?: number
}

const TAG = 'caps'
const APP_INFO = '/auth/app-info'
const SWAGGER = '/api/v1/swagger.json'
/**
 * With no readable app-info, the endpoint that shows the server is a recent OpenAlgo (Sector
 * Rotation's, added before 2.0.3.0): `versionSource: 'marker'`. It proves OpenAlgo, not device
 * sign-in, which only discovery shows (device-only design 3).
 */
const MARKER = 'sectorrotation'
/** Probed when swagger.json is missing: the endpoints the tool gates and GTT support read. */
const TOOL_PROBES: readonly EndpointId[] = [
  'portfolio/backtest',
  'sip/backtest',
  'sectorrotation',
  'gttorderbook',
]

const isKind = (e: unknown, kind: ApiErrorKind): e is ApiError =>
  e instanceof ApiError && e.kind === kind

export type AppInfo = { version: string; product: ServerProduct | null }

/**
 * What app-info reports: the version, normalized, and the `product` it names (null when none:
 * OpenAlgo web, and OpenAlgo Desktop before device sign-in, name none). Null unless the reply is
 * JSON with a string `version` (S8). Throws ApiError Network or IpBanned.
 */
export async function readAppInfo(http: Pick<HttpClient, 'getPublic'>): Promise<AppInfo | null> {
  const info = AppInfoSchema.safeParse((await http.getPublic(APP_INFO)).json)
  if (!info.success) return null
  return { version: normalizeVersion(info.data.version), product: readProduct(info.data.product) }
}

/** The version app-info reports (`readAppInfo`'s), or null. */
export async function readAppVersion(http: Pick<HttpClient, 'getPublic'>): Promise<string | null> {
  return (await readAppInfo(http))?.version ?? null
}

/** The live feed's two version-gated behaviours, from the product's own table. */
function wsFloors(version: string | null, product: ServerProduct) {
  const floors = versionGates(product)
  return {
    close1012: atLeast(version, floors.close1012),
    authDeadline: atLeast(version, floors.authDeadline),
  } satisfies Partial<WsCaps>
}

/**
 * `c` as the product discovery named (it beats app-info's, owner 2026-11-30), with the live
 * feed's floors read again from that product's table; `c` itself when it is that product already.
 */
export function withProduct(c: Capabilities, product: ServerProduct): Capabilities {
  if (c.product === product) return c
  return { ...c, product, ws: { ...c.ws, ...wsFloors(c.version, product) } }
}

/** The endpoint ids swagger.json lists, or null when it is not a JSON object with `paths`. */
async function readSwagger(http: Pick<HttpClient, 'getPublic'>): Promise<string[] | null> {
  try {
    const spec = SwaggerSchema.safeParse((await http.getPublic(SWAGGER)).json)
    return spec.success ? spec.data : null
  } catch (e) {
    if (isKind(e, 'Network')) return null
    throw e
  }
}

export async function probeServer({
  http,
  host,
  now,
  maxProbes = 10,
}: ProbeOptions): Promise<ProbeOutcome> {
  let used = 0
  const probed: Record<string, boolean> = {}

  /** True only for a 400 JSON reply; past the cap nothing is sent. */
  async function probe(id: EndpointId): Promise<boolean> {
    if (used >= maxProbes) return false
    used++
    const r = await http.probe(id)
    if (r !== 'unknown') probed[id] = r === 'present'
    return r === 'present'
  }

  async function run(): Promise<ProbeOutcome> {
    let info: AppInfo | null
    try {
      info = await readAppInfo(http)
    } catch (e) {
      if (isKind(e, 'Network')) return { kind: 'unreachable' }
      throw e
    }
    const version = info?.version ?? null
    const endpoints = await readSwagger(http)

    let versionSource: Capabilities['versionSource'] = 'app-info'
    if (version === null) {
      if (endpoints) versionSource = endpoints.includes(MARKER) ? 'marker' : 'none'
      else if (await probe(MARKER)) versionSource = 'marker'
      // an OpenAlgo older than the marker: its caps all the same, for discovery to decide
      else if (await probe('ping')) versionSource = 'none'
      else return { kind: 'not_openalgo' }
    }

    // One at a time: these are the only requests outside the scheduler's budget. The marker
    // probe has already answered for its own endpoint.
    if (!endpoints) for (const id of TOOL_PROBES) if (!(id in probed)) await probe(id)

    // discovery, read after the probe, may name another product (withProduct)
    const product = serverProduct({ appInfo: info?.product, version })
    const caps: Capabilities = {
      host,
      version,
      versionSource,
      endpoints,
      probed,
      fields: {},
      features: {},
      ws: { orderStream: null, ping: null, ...wsFloors(version, product) },
      probedAt: now,
      product,
    }
    return { kind: 'ok', caps }
  }

  let out: ProbeOutcome
  try {
    out = await run()
  } catch (e) {
    if (!isKind(e, 'IpBanned') || !e.banForm) throw e
    out = { kind: 'banned', form: e.banForm }
  }
  log.info(TAG, `probe ${out.kind} after ${used} probes`)
  return out
}
