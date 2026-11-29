// Chart sync's device routes on the 2.0.3.7 profile (the app's chart sync design 13.1; the server
// design openalgo docs/prd/chart-sync.md at 6a531eda9, "Device read API" and "Modules for
// devices"; the reply logic as built on the server-store and server-modules branches,
// services/chart_sync_service.py `state_reply`, `_choose`, `_etag`, `_assemble` and
// services/chart_sync_modules.py `manifest`, `module_reply`; for a device, as built on
// feat/chart-sync, services/chart_sync_service.py `device_manifest` and blueprints/chart_sync.py
// `_device_module`: no custom JavaScript indicator reaches a device). Behind the `chartSync`
// control, so every other flow is as before: with it off the routes are missing, read:charts
// stays reserved and discovery has no chart_sync block. This mock has no web session, so every
// reply is a device's.
//
// The store is the server's in miniature: a head (the workspace, the preferences, custom_ids,
// a revision of one store_id) and one row per drawings document keyed by context, pane and
// instrument. Every text is canonical JSON (sorted keys, ASCII escapes), so the ETag is the
// server's: "cs1-" and 32 hex of the SHA-256 over the same inputs. No token is kept or counted.
import { createHash, randomBytes } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { findInstrument } from './instruments.mjs'
import { CHART_SCOPE, CHART_SYNC_FIXTURE, ControlError } from './state.mjs'

export const CHART_SYNC_PATHS = Object.freeze({
  state: '/chart-sync/api/state',
  modules: '/chart-sync/api/modules/',
  instrument: '/chart-sync/api/instrument',
})

/** The envelope versions this server writes (versions.json `envelope`). */
const ENVELOPE_VERSIONS = [1]
const FORMAT = 'openalgo.chart-setup'
const DEFAULT_BUDGET = 1_200_000
const MAX_BUDGET = 8_388_608
const GZIP_MIN_BYTES = 1_024
const MAX_FILES_PER_KIND = 64
const MAX_FILE_BYTES = 256 * 1024
const MAX_TOTAL_BYTES = 4 * 1024 * 1024
const WRITER = Object.freeze({ library: '2.7.5', openalgo: '2.0.3.7' })

/** The sentences a device shows, in the API's error shape, as the server words them. */
export const CHART_SAY = Object.freeze({
  version: 'The chart setup could not be read. Update the app and try again.',
  changed: 'This indicator changed on OpenAlgo. Open the chart again to fetch it.',
  notOnOpenAlgo: 'This indicator is not on OpenAlgo.',
  method: 'This chart setup request is not one OpenAlgo answers.',
  instrument: 'Name a symbol and an exchange.',
  notOnDevices:
    'Custom JavaScript indicators are not sent to devices yet. They run on the OpenAlgo web.',
})
/** The skip reason of an indicator a device is not sent (chart_sync_service.NOT_ON_DEVICES). */
const NOT_ON_DEVICES = 'not_on_devices'

const HEADERS = Object.freeze({
  'Cache-Control': 'private, no-cache',
  Vary: 'Authorization, Cookie, Accept-Encoding',
  'X-Content-Type-Options': 'nosniff',
})
const ERROR_HEADERS = Object.freeze({
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
})
const JSON_TYPE = 'application/json'

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Python's json.dumps(v, sort_keys=True, separators=(',', ':'), ensure_ascii=True). */
export function canonical(v) {
  return JSON.stringify(sorted(v)).replace(
    /[\u0080-￿]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
  )
}
function sorted(v) {
  if (Array.isArray(v)) return v.map(sorted)
  if (!isObject(v)) return v
  return Object.fromEntries(
    Object.keys(v)
      .sort()
      .map((k) => [k, sorted(v[k])]),
  )
}
/** json.dumps with ensure_ascii and compact separators, keys in their own order. */
const text = (v) =>
  JSON.stringify(v).replace(
    /[\u0080-￿]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
  )
export const sha256hex = (s) => createHash('sha256').update(s, 'utf8').digest('hex')
const iso = (ms) => new Date(Math.floor(ms / 1000) * 1000).toISOString().replace('.000Z', 'Z')

/** The library's instrumentDrawingsKey: `<exchange>:<symbol>`, each URI-encoded. */
function instrumentKey(exchange, symbol) {
  const sym = typeof symbol === 'string' ? symbol.trim() : ''
  if (!sym) return null
  const ex = typeof exchange === 'string' ? exchange.trim() : ''
  return ex ? `${encodeURIComponent(ex)}:${encodeURIComponent(sym)}` : encodeURIComponent(sym)
}

/** Python's sorted() over lists of strings: element by element, by code unit. */
function compareRows(a, b) {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] < b[i]) return -1
    if (a[i] > b[i]) return 1
  }
  return a.length - b.length
}

/** RFC 9110's weak comparison of If-None-Match with the current tag, `*` matching any. */
export function etagMatches(header, current) {
  if (!header) return false
  if (header.trim() === '*') return true
  const opaque = /^(?:W\/)?"([^"]*)"$/.exec(current.trim())?.[1] ?? current.trim()
  for (const m of header.matchAll(/(?:W\/)?"([^"]*)"/g)) if (m[1] === opaque) return true
  return false
}

/** Accept-Encoding names gzip (or *) with a q above 0. */
function acceptsGzip(header) {
  for (const item of (header ?? '').split(',')) {
    const [name, ...params] = item.split(';')
    if (!['gzip', '*'].includes(name.trim().toLowerCase())) continue
    let q = 1
    for (const p of params) {
      const [k, v] = p.split('=')
      if (k.trim().toLowerCase() === 'q') q = Number.parseFloat(v) || 0
    }
    if (q > 0) return true
  }
  return false
}

/** Which credential a request carries, as the gate decides (never the value). */
function credentialOf(req, query) {
  if (query.has('apikey') || req.headers['x-api-key'] !== undefined) return 'apikey'
  return /^bearer( |$)/i.test(req.headers.authorization ?? '') ? 'bearer' : 'none'
}

const jsonReply = (status, body, headers = ERROR_HEADERS) => ({
  status,
  contentType: JSON_TYPE,
  headers: { ...headers },
  body: JSON.stringify(body),
})
const refusal = (status, message, extra = {}) =>
  jsonReply(status, { status: 'error', message, ...extra })

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms).unref())

/**
 * The listing from the `chartSyncModules` control (services/chart_sync_modules.py `_build`):
 * name order per kind, indicators first; a file over 256 KiB too_large, past 64 a kind or 4 MiB
 * in all too_many; then the `chartSyncSkipped` entries as they are (the server's credential
 * check and links, which the mock does not model). `withheld` are hashes not served. A device
 * reads it through `deviceManifest`.
 */
function manifestOf(modules, extraSkipped) {
  const listed = { indicator: [], openscript: [] }
  const skipped = []
  const withheld = new Set()
  const served = new Map()
  let total = 0
  for (const kind of ['indicator', 'openscript']) {
    const files = modules
      .filter((m) => m.kind === kind)
      .sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0))
    for (const m of files) {
      const bytes = Buffer.byteLength(m.text)
      const sha256 = sha256hex(m.text)
      if (bytes > MAX_FILE_BYTES) {
        skipped.push({ kind, file: m.file, reason: 'too_large' })
        continue
      }
      if (listed[kind].length >= MAX_FILES_PER_KIND || total + bytes > MAX_TOTAL_BYTES) {
        skipped.push({ kind, file: m.file, reason: 'too_many' })
        withheld.add(sha256)
        continue
      }
      total += bytes
      listed[kind].push(
        kind === 'openscript'
          ? { file: m.file, id: `openscript:${m.file.replace(/\.oscript$/, '')}`, sha256, bytes }
          : { file: m.file, sha256, bytes },
      )
      served.set(sha256, { kind, text: m.text })
    }
  }
  for (const s of extraSkipped) {
    skipped.push({ kind: s.file.endsWith('.oscript') ? 'openscript' : 'indicator', ...s })
  }
  const json = {
    indicators: listed.indicator,
    openscript: listed.openscript,
    skipped: skipped.map(({ kind: _, ...rest }) => rest),
  }
  return { json, served, withheld }
}

/**
 * The manifest a device gets, and its digest (`device_manifest`): no custom JavaScript indicator
 * in this release, so `indicators` is empty and each listed one moves to `skipped` as
 * `{file, reason: "not_on_devices"}`, beside the listing's own skips, sorted by file (a stable
 * sort, as Python's); OpenScript as listed. The digest is over this view, so editing an indicator
 * leaves a device's ETag as it was.
 */
function deviceManifest(listing) {
  const skipped = [
    ...listing.skipped.map((s) => ({ ...s })),
    ...listing.indicators.map((e) => ({ file: e.file, reason: NOT_ON_DEVICES })),
  ].sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0))
  const view = { indicators: [], openscript: listing.openscript.map((e) => ({ ...e })), skipped }
  return { json: view, digest: sha256hex(canonical(view)) }
}

/** The facts an OpenScript study reads (services/openscript_instrument_service.py, in part). */
function instrumentFacts(symbol, exchange) {
  const row = findInstrument(symbol, exchange)
  const code = typeof row?.instrumenttype === 'string' ? row.instrumenttype : ''
  const kind = exchange.endsWith('_INDEX') || code === 'INDEX' ? 'index' : null
  const instrument = { exchange, timezone: 'Asia/Kolkata' }
  if (row && row.tick_size > 0) instrument.tickSize = row.tick_size
  if (row && row.lotsize > 0) instrument.lotSize = row.lotsize
  if (kind) instrument.instrumentType = kind
  instrument.hasVolume = kind !== 'index'
  instrument.hasOpenInterest = ['FUT', 'CE', 'PE'].includes(code)
  return { status: 'success', symbol, contractFound: !!row, instrument, today: null }
}

export function createChartSync({ state, device, now = Date.now }) {
  /** The head and its entries, or null when nothing has been saved (revision 0). */
  let head = null
  const counters = () => state.stats.chartSync

  /** A save of `doc` on the web: a new revision of the same store (a new one when there is none). */
  function store(doc) {
    if (doc === null) {
      head = null
      return
    }
    const d = doc === 'fixture' ? CHART_SYNC_FIXTURE : doc
    const savedAt = iso(now())
    const context = d.workspace_context ?? null
    const workspace = d.workspace ?? null
    const entries = []
    for (const [ctx, panes] of Object.entries(d.drawings ?? {})) {
      for (const [pane, instruments] of Object.entries(panes ?? {})) {
        for (const [instrument, document] of Object.entries(instruments ?? {})) {
          const t = canonical(document)
          const changed = d.drawings_changed?.[ctx]?.[pane]?.[instrument]
          entries.push({
            context: ctx,
            pane,
            instrument,
            text: t,
            sha256: sha256hex(t),
            bytes: t.length,
            changedAt: typeof changed === 'string' ? changed : savedAt,
          })
        }
      }
    }
    const preferences = d.preferences ?? null
    const customIds = d.custom_ids ?? null
    const withoutActive = isObject(workspace)
      ? Object.fromEntries(Object.entries(workspace).filter(([k]) => k !== 'activePaneId'))
      : workspace
    head = {
      storeId: head?.storeId ?? randomBytes(8).toString('hex'),
      revision: (head?.revision ?? 0) + 1,
      savedAt,
      writer: d.writer === undefined ? WRITER : d.writer,
      context,
      workspace: workspace === null ? null : canonical(workspace),
      workspaceSha: sha256hex(canonical({ context, workspace: withoutActive })),
      panes: (workspace?.panes ?? [])
        .filter((p) => isObject(p) && typeof p.id === 'string')
        .map((p) => ({ id: p.id, instrument: instrumentKey(p.exchange, p.symbol) })),
      preferences: preferences === null ? null : canonical(preferences),
      preferencesSha: preferences === null ? null : sha256hex(canonical(preferences)),
      customIds: customIds === null ? null : canonical(customIds),
      customIdsSha: customIds === null ? null : sha256hex(canonical(customIds)),
      entries,
    }
  }

  state.onCheck((p) => {
    if (p.chartSync === true && !state.version.deviceAuth) {
      throw new ControlError(
        'chartSync needs PROFILE 2.0.3.6 or 2.0.3.7 (a profile with device sign-in)',
      )
    }
  })
  state.onPatch((p) => {
    if (p.chartSyncDoc !== undefined) store(p.chartSyncDoc)
    if (p.chartSyncReplace && head) {
      head = { ...head, storeId: randomBytes(8).toString('hex'), revision: 1, savedAt: iso(now()) }
    }
  })

  /** The entries of a reply, in the server's order, within the budget (`_choose`). */
  function view(budget) {
    if (!head) return { chosen: [], omitted: 0 }
    const context = head.context ?? 'grid'
    const ids = [...new Set(head.panes.map((p) => p.id))]
    const metas = head.entries.filter(
      (e) => ids.includes(e.pane) && (e.context === context || e.context === 'grid'),
    )
    const keyOf = (e) => `${e.context}\u0000${e.pane}\u0000${e.instrument}`
    const byKey = new Map(metas.map((e) => [keyOf(e), e]))
    const current = head.panes.filter((p) => p.instrument !== null)
    const order = current.map((p) => `${context}\u0000${p.id}\u0000${p.instrument}`)
    if (context !== 'grid') {
      for (const p of current) order.push(`grid\u0000${p.id}\u0000${p.instrument}`)
    }
    const first = new Set(order.filter((k) => byKey.has(k)))
    const rest = metas
      .filter((e) => !first.has(keyOf(e)))
      .sort((a, b) =>
        compareRows([a.context, a.pane, a.instrument], [b.context, b.pane, b.instrument]),
      )
      .sort((a, b) => (a.changedAt < b.changedAt ? 1 : a.changedAt > b.changedAt ? -1 : 0))
    const chosen = []
    const seen = new Set()
    let left = budget
    for (const e of [...order.filter((k) => byKey.has(k)).map((k) => byKey.get(k)), ...rest]) {
      const k = keyOf(e)
      if (seen.has(k)) continue
      seen.add(k)
      if (e.bytes <= left) {
        chosen.push(e)
        left -= e.bytes
      }
    }
    return { chosen, omitted: metas.length - chosen.length }
  }

  function etagOf(version, chosen, budget, digest) {
    const payload = canonical([
      version,
      head?.storeId ?? null,
      head?.revision ?? 0,
      head?.workspaceSha ?? null,
      head?.preferencesSha ?? null,
      head?.customIdsSha ?? null,
      head?.context ?? null,
      budget,
      digest,
      chosen.map((e) => [e.context, e.pane, e.instrument, e.sha256, e.changedAt]),
    ])
    return `"cs1-${sha256hex(payload).slice(0, 32)}"`
  }

  /** `{context: {pane: {instrument: value}}}` in the order chosen, as text (`_nested`). */
  function nested(chosen, leafOf) {
    const tree = new Map()
    for (const e of chosen) {
      if (!tree.has(e.context)) tree.set(e.context, new Map())
      const panes = tree.get(e.context)
      if (!panes.has(e.pane)) panes.set(e.pane, [])
      panes.get(e.pane).push([e.instrument, leafOf(e)])
    }
    return `{${[...tree]
      .map(
        ([ctx, panes]) =>
          `${text(ctx)}:{${[...panes]
            .map(
              ([pane, items]) =>
                `${text(pane)}:{${items.map(([k, v]) => `${text(k)}:${v}`).join(',')}}`,
            )
            .join(',')}}`,
      )
      .join(',')}}`
  }

  /** The reply joined from the stored texts (`_assemble`), with the forced version when set. */
  function assemble(version, v, manifest) {
    const fields = head
      ? [
          ['format', text(FORMAT)],
          ['version', text(version)],
          ['store_id', text(head.storeId)],
          ['revision', text(head.revision)],
          ['saved_at', text(head.savedAt)],
          ['writer', text(head.writer)],
          ['workspace_context', text(head.context)],
          ['workspace', head.workspace ?? 'null'],
          ['drawings', nested(v.chosen, (e) => e.text)],
          ['drawings_changed', nested(v.chosen, (e) => text(e.changedAt))],
          ['drawings_omitted', text(v.omitted)],
          ['preferences', head.preferences ?? '{}'],
          ['custom_ids', head.customIds ?? '{}'],
          ['modules', canonical(manifest)],
        ]
      : [
          ['format', text(FORMAT)],
          ['version', text(version)],
          ['store_id', 'null'],
          ['revision', '0'],
          ['saved_at', 'null'],
          ['writer', 'null'],
          ['workspace_context', 'null'],
          ['workspace', 'null'],
          ['drawings', '{}'],
          ['drawings_changed', '{}'],
          ['drawings_omitted', '0'],
          ['preferences', '{}'],
          ['custom_ids', '{}'],
          ['modules', canonical(manifest)],
        ]
    return `{"status":"success","data":{${fields.map(([k, x]) => `${text(k)}:${x}`).join(',')}}}`
  }

  /** The body, sent whole, stalled or trickled as the controls say. */
  function bodyReply(status, headers, body) {
    const stall = state.current.chartSyncStall
    const trickle = state.current.chartSyncTrickle
    const full = { ...headers, 'Content-Length': String(body.length) }
    if (!stall && !trickle)
      return { status, contentType: headers['Content-Type'], headers: full, body }
    return {
      status,
      contentType: headers['Content-Type'],
      headers: full,
      body,
      async stream(res) {
        // A client that gives up mid-body (the app's idle timeout) closes the socket.
        res.on('error', () => {})
        res.writeHead(status, full)
        let at = 0
        if (stall) {
          at = Math.min(stall.afterBytes, body.length)
          res.write(body.subarray(0, at))
          await sleep(stall.ms)
        }
        const step = trickle?.bytesPerChunk ?? body.length
        while (at < body.length && !res.destroyed) {
          res.write(body.subarray(at, at + step))
          at += step
          if (trickle && at < body.length) await sleep(trickle.everyMs)
        }
        if (!res.destroyed) res.end()
      },
    }
  }

  function stateRoute(req, query) {
    const c = counters()
    const rawV = query.get('v')
    const rawBudget = query.get('budget')
    c.lastQuery = { v: rawV, budget: rawBudget }
    c.lastIfNoneMatch = req.headers['if-none-match'] ?? null
    let version = Math.min(...ENVELOPE_VERSIONS)
    if (rawV !== null) {
      if (!/^[0-9]{1,18}$/.test(rawV) || Number(rawV) <= 0) {
        return refusal(400, CHART_SAY.version, { reason: 'malformed' })
      }
      const known = ENVELOPE_VERSIONS.filter((x) => x <= Number(rawV))
      version = known.length ? Math.max(...known) : Math.min(...ENVELOPE_VERSIONS)
    }
    let budget = DEFAULT_BUDGET
    if (rawBudget !== null) {
      if (!/^[0-9]{1,8}$/.test(rawBudget) || Number(rawBudget) > MAX_BUDGET) {
        return refusal(400, CHART_SAY.version, { reason: 'malformed' })
      }
      budget = Number(rawBudget)
    }
    const m = deviceManifest(
      manifestOf(state.current.chartSyncModules, state.current.chartSyncSkipped).json,
    )
    const v = view(budget)
    const etag = etagOf(version, v.chosen, budget, m.digest)
    c.stateReads++
    if (etagMatches(req.headers['if-none-match'], etag)) {
      c.notModified++
      return { status: 304, contentType: JSON_TYPE, headers: { ETag: etag, ...HEADERS }, body: '' }
    }
    const forced = state.current.chartSyncVersion
    let raw = Buffer.from(assemble(forced ?? version, v, m.json), 'ascii')
    const headers = { 'Content-Type': JSON_TYPE, ETag: etag, ...HEADERS }
    if (raw.length >= GZIP_MIN_BYTES && acceptsGzip(req.headers['accept-encoding'])) {
      raw = gzipSync(raw, { level: 5 })
      headers['Content-Encoding'] = 'gzip'
      c.gzipReplies++
    }
    return bodyReply(200, headers, raw)
  }

  function moduleRoute(sha) {
    const c = counters()
    c.moduleReads[sha] = (c.moduleReads[sha] ?? 0) + 1
    if (!/^[0-9a-f]{64}$/.test(sha)) return refusal(404, CHART_SAY.notOnOpenAlgo)
    const m = manifestOf(state.current.chartSyncModules, state.current.chartSyncSkipped)
    const found = m.served.get(sha)
    if (!found)
      return refusal(404, m.withheld.has(sha) ? CHART_SAY.notOnOpenAlgo : CHART_SAY.changed)
    // A device is served OpenScript sources only: an indicator's hash is the JSON 404 that says
    // why, never its bytes (`_device_module`, `_not_on_devices`).
    if (found.kind === 'indicator') {
      return refusal(404, CHART_SAY.notOnDevices, { reason: NOT_ON_DEVICES })
    }
    return {
      status: 200,
      contentType: 'text/plain; charset=utf-8',
      headers: {
        'Cache-Control': 'private, max-age=31536000, immutable',
        ETag: `"${sha}"`,
        'X-Content-Type-Options': 'nosniff',
      },
      body: Buffer.from(found.text, 'utf8'),
    }
  }

  function instrumentRoute(query) {
    counters().instrumentReads++
    const symbol = query.get('symbol')?.trim() ?? ''
    const exchange = query.get('exchange')?.trim().toUpperCase() ?? ''
    if (!symbol || !exchange || symbol.length > 64 || exchange.length > 32) {
      return refusal(400, CHART_SAY.instrument, { reason: 'malformed' })
    }
    return jsonReply(200, instrumentFacts(symbol, exchange), { 'Cache-Control': 'no-store' })
  }

  return {
    /** Whether `pathname` is one of chart sync's routes. */
    isPath: (pathname) =>
      pathname === CHART_SYNC_PATHS.state ||
      pathname === CHART_SYNC_PATHS.instrument ||
      pathname.startsWith(CHART_SYNC_PATHS.modules),

    /**
     * The answer for a chart sync path, or null where this server has none (the routes exist on
     * 2.0.3.7 with `chartSync` on). The guard of `session_or_device("read:charts")` first: no
     * Bearer is the browser path (this mock has no web session: 401 session_expired), then the
     * device path's switch, token, scope and grant (deviceAuth.mjs `gateScope`).
     */
    route(req, pathname) {
      if (!state.version.deviceAuth || !state.current.chartSync) return null
      const query = new URL(req.url, 'http://mock').searchParams
      const route =
        pathname === CHART_SYNC_PATHS.state
          ? 'state'
          : pathname === CHART_SYNC_PATHS.instrument
            ? 'instrument'
            : 'modules'
      counters().lastAuth[route] = credentialOf(req, query)
      if (req.method !== 'GET' && req.method !== 'HEAD') return refusal(405, CHART_SAY.method)
      if (!/^bearer( |$)/i.test(req.headers.authorization ?? '')) {
        return jsonReply(401, { error: 'session_expired' })
      }
      const refused = device.gateScope(req.headers.authorization, CHART_SCOPE)
      if (refused) return refused
      if (route === 'state') return stateRoute(req, query)
      if (route === 'instrument') return instrumentRoute(query)
      return moduleRoute(pathname.slice(CHART_SYNC_PATHS.modules.length))
    },

    reset() {
      head = null
    },
  }
}
