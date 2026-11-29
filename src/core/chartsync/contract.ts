// The chart sync contract (docs/superpowers/specs/2026-11-29-chart-sync-app-design.md, section
// 16). The sync core (track A), the chart page (track B) and the chart host (track C) build
// against it at the same time, so only a change to the design changes this file. Types, constants
// and two React seams: no token, no network, nothing stored here. The bridge's own shapes
// (ChartSetupInit, DroppedStudy, CHART_NATIVE_PATHS) are in dom/bridge/protocol.ts, the one file
// both runtimes load; discovery's (ChartSyncEndpoints, CHART_SYNC_PATHS) in core/auth/contract.ts.
import { createContext, useContext, useSyncExternalStore } from 'react'
import type { ChartSyncEndpoints } from '~/core/auth/contract'
import type {
  ChartSetupInit,
  DomReply,
  DomStorageMsg,
  Inst,
  JSONValue,
} from '~/dom/bridge/protocol'
import type { DomStoreRecord } from '~/dom/gateway/domStorage'

export type { ChartSyncEndpoints }

/** The envelope's `format` (server design "The document"). */
export const CHART_SYNC_FORMAT = 'openalgo.chart-setup'
/** The highest envelope version this build reads: sent as `?v=`, and the only one accepted. */
export const CHART_SYNC_VERSION = 1
/** `?budget=`: the bytes of drawings the server may send this phone. */
export const CHART_SYNC_BUDGET = 1_200_000
/** A read is abandoned after this long with no byte received (an idle timeout)... */
export const FETCH_IDLE_MS = 15_000
/** ...and after this long in all. */
export const FETCH_TOTAL_MS = 60_000
/** A return to the foreground after at least this long in the background is an open. */
export const LONG_BACKGROUND_MS = 120_000
/** How long a chart (and an open's apply) waits for an open's fetch. The screen's SOURCE_WAIT_MS. */
export const OPEN_WAIT_MS = 3_000
/** The server's module limits (server design "Manifest"): per file, in all, per kind. */
export const MODULE_MAX_BYTES = 262_144
export const MODULES_MAX_BYTES = 4_194_304
export const MODULES_MAX_PER_KIND = 64
/** Module downloads in flight at once. */
export const MODULE_FETCHES_AT_ONCE = 4
/** What the projection writes at most (design 8.5): room is left for the session's own changes. */
export const PROJECTION_MAX_BYTES = 1_200_000
export const PROJECTION_MAX_RECORDS = 1_800
/** One drawings record over this is never written (the bridge's MAX_VALUE). */
export const PROJECTION_MAX_ENTRY_BYTES = 1_000_000
/** The API-key profile's "Sign in with a code" line stays hidden this long once dismissed. */
export const OFFER_SNOOZE_MS = 30 * 86_400_000
/**
 * Custom JavaScript indicators, per platform (design 11.6). Off until the release-build device
 * test (task M13, the PRD's M2 gate) passes on that platform; only the merge step flips one, with
 * the result recorded in the design. While false, every custom study is dropped with
 * `custom_js_off` and no module is offered to the page.
 */
export const CUSTOM_JS_PLATFORMS: Readonly<Record<'android' | 'ios', boolean>> = Object.freeze({
  android: false,
  ios: false,
})

export type ModuleKind = 'indicator' | 'openscript'

/**
 * What the note under the chart header says (design 12.4, the states table). One value per row;
 * the sentences are the host's (track C), never computed here.
 */
export type ChartSyncStatus =
  /** An older server, no `chart_sync`, chart sync refused by discovery's checks: nothing is shown. */
  | { kind: 'off' }
  /** An API-key profile on a server that offers chart sync, not dismissed in the last 30 days. */
  | { kind: 'offer' }
  /** A device without `read:charts`: its grant lacks it, or the server's 403 (its sentence). */
  | { kind: 'no_scope'; message: string | null }
  /** A device with chart sync that has never fetched a setup, and the server was not reached. */
  | { kind: 'waiting' }
  /** Revision 0: nothing saved on the web yet. The trader's own indicators still load. */
  | { kind: 'empty' }
  /**
   * The web's setup is on the phone. `asOf` is null after a fetch that answered (200 or 304);
   * after one that did not (offline, a 503, a timeout) it is when the copy in use was fetched.
   */
  | { kind: 'synced'; asOf: number | null }
  /**
   * A newer revision was found on a quick return, or after an open's apply, while a chart was on
   * screen: stored, not applied until the next chart opened fresh or the next open.
   */
  | { kind: 'changed' }
  /** The setup is one this build cannot read (envelope, chart state or library major newer). */
  | { kind: 'update_app' }

/** A module the phone does not have, with why: the manifest's `skipped`, or the phone's own. */
export type SkippedModule = {
  file: string
  reason:
    | 'too_large'
    | 'too_many'
    | 'outside_folder'
    | 'contains_credential'
    /** The phone's: the bytes it got did not hash to the name it asked for, or could not be got. */
    | 'not_verified'
    /** A reason this build does not know. */
    | 'other'
  /** With `contains_credential`: the kind the server named (`api_key`, `broker_token`, …). */
  credential?: string
}

/** What the note's sheet lists besides the page's dropped studies (design 12.4). */
export type ChartSyncReport = {
  /** Instruments whose drawings stayed on the web: the server's `drawings_omitted` plus the phone's budget. */
  drawingsLeftOnWeb: number
  skippedModules: readonly SkippedModule[]
}

/** A snapshot: the same object until something changes (useSyncExternalStore). */
export type ChartSyncState = {
  status: ChartSyncStatus
  report: ChartSyncReport
  /**
   * The chart-storage epoch now (design 10.1). The host keys its page by it, so the one bump a
   * cold or long open makes while a chart is on screen remounts it once over the web's setup.
   */
  epoch: number
}

/** The chart's records before the first apply (design 7.4), as the backup carries them. */
export type ChartRecordsCopy = { drawings: DomStoreRecord[]; prefs: DomStoreRecord[] }

/**
 * Chart sync while an app group runs (track A implements it; the app layout provides it). The
 * chart host (track C) uses it; no caller ever sees a token, and nothing here writes to the server.
 */
export type ChartSync = {
  getState(): ChartSyncState
  subscribe(fn: () => void): () => void
  /**
   * Before a chart page's `chart.init`: waits, at most OPEN_WAIT_MS from the call, for an open's
   * fetch and apply in progress; applies a stored revision not yet applied when no other chart is
   * mounted; makes sure `inst`'s drawings record is written (evicting the oldest written one);
   * then answers the page's setup. While the storage holds an applied setup that the status does
   * not let the page use (no_scope, update_app, off on a device, revision 0), that setup's custom
   * ids alone, so the page still filters it (design 11.1). Null when chart sync does not apply to
   * this profile and the storage holds the phone's own chart. Never rejects: a failure answers
   * what the storage holds.
   */
  prepareChart(inst: Inst): Promise<ChartSetupInit | null>
  /** Held by the chart screen while a chart page is mounted; call the result when it unmounts. */
  chartMounted(): () => void
  /**
   * The chart page's storage handler for a page posted under `pageEpoch` (design 10.2): every
   * message of a page whose epoch is no longer current is refused and stores nothing. On a profile
   * without chart sync it is today's handler (createChartStorageHandler) and ignores the epoch.
   */
  storageHandler(pageEpoch: number): (m: DomStorageMsg) => Promise<DomReply>
  /**
   * A module's text, read from the cache and hashed again (design 7.3): only a hash the current
   * setup lists for that kind, only while its bytes still hash to it; null otherwise. Never the
   * network.
   */
  readModule(kind: ModuleKind, sha256: string): Promise<string | null>
  /**
   * An OpenScript study's instrument facts: GET `instrument_endpoint?symbol=&exchange=` with the
   * device token (design 12.2). The server's JSON body as it came. Rejects with an ApiError
   * (`Unsupported` where chart sync does not apply, the usual kinds otherwise).
   */
  instrumentFacts(q: { symbol: string; exchange: string }, signal: AbortSignal): Promise<JSONValue>
  /** The API-key offer's "Not now": hidden for OFFER_SNOOZE_MS. */
  dismissOffer(): Promise<void>
  /** The copy of the chart records taken before the first apply, or null (the Backup screen's). */
  beforeSync(): Promise<ChartRecordsCopy | null>
}

export const ChartSyncContext = createContext<ChartSync | null>(null)

/**
 * The running app group's chart sync, or null where none is provided (a screen test, a container
 * built before chart sync): the caller then behaves exactly as before chart sync.
 */
export function useChartSync(): ChartSync | null {
  return useContext(ChartSyncContext)
}

const noop = () => () => {}
const none = () => null

/** Chart sync's state, re-rendering when it changes; null where none is provided. */
export function useChartSyncState(): ChartSyncState | null {
  const sync = useChartSync()
  return useSyncExternalStore(sync ? sync.subscribe : noop, sync ? sync.getState : none)
}
