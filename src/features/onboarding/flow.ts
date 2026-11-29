// Onboarding's steps (design 7.1, device sign-in design 4 and 5, device-only design 3) as plain
// functions over an injected fetch and device kit, so the compat suite runs them against the mock
// server. The screens add only the prompts between them. The app signs in with device sign-in
// only: the server step reads discovery after every probe that passed, the feed test
// authenticates with the access token, and the save goes through the device kit.
import {
  type DeviceAvailability,
  type DeviceKit,
  type DeviceSignIn,
  DISCOVERY_PATH,
} from '~/core/auth/contract'
import type { Capabilities } from '~/core/capabilities/gates'
import { type ProbeOutcome, probeServer } from '~/core/capabilities/probe'
import { createCapabilityStore } from '~/core/capabilities/store'
import { MIN_SERVER_VERSION } from '~/core/config/constants'
import { createProfileRepo, newProfileId, type ServerProfile } from '~/core/config/profile'
import { type KV, profileStorage } from '~/core/config/storage'
import { normalizeServerUrl, type UrlCheck } from '~/core/config/urlRules'
import { atLeast } from '~/core/config/version'
import type { SecureKV } from '~/core/credentials/secureKV'
import { keylessClient } from '~/core/http/clients'
import { ApiError } from '~/core/http/errors'
import type { HandshakeResult } from '~/core/realtime/handshake'

export type UrlError = Extract<UrlCheck, { ok: false }>['reason']

export type ServerStepResult =
  /** `device` is what discovery said at the probed origin. */
  | { kind: 'ok'; url: string; caps: Capabilities; device: DeviceAvailability }
  | { kind: 'url_error'; reason: UrlError }
  /** No discovery, and no version at the floor or later: older than device sign-in. */
  | { kind: 'too_old'; version: string | null }
  | Exclude<ProbeOutcome, { kind: 'ok' }>

type HandshakeFailure = Extract<HandshakeResult, { ok: false }>['reason']

export type FeedStepResult =
  /**
   * `reason` is set when the feed answered with a broker error: the socket and the sign-in work,
   * and prices stream once the user logs in to the broker.
   */
  | { mode: 'live'; broker: string | null; reason?: 'broker_logged_out' }
  | { mode: 'polling'; reason: Exclude<HandshakeFailure, 'broker_error'> }

/**
 * What onboarding saves: the probed server, the approved device sign-in and the tested feed. The
 * sign-in's tokens live here, in memory, until the save.
 */
export type OnboardingResult = {
  url: string
  caps: Capabilities
  broker: string | null
  wsUrl: string | null
  feedMode: 'live' | 'polling'
  httpWarningAcked: boolean
  signIn: DeviceSignIn
}

const FEED_ATTEMPTS = 3

/** Discovery's answer; a read that throws counts as no answer (`unknown`), never a failed step. */
async function readDevice(
  kit: Pick<DeviceKit, 'readDiscovery'>,
  origin: string,
): Promise<DeviceAvailability> {
  try {
    return await kit.readDiscovery(origin)
  } catch (e) {
    const error =
      e instanceof ApiError
        ? e
        : new ApiError({ kind: 'Network', status: 0, endpoint: DISCOVERY_PATH })
    return { kind: 'unknown', error }
  }
}

/**
 * Normalizes the address (design 7.1 step 1), probes the server (step 2), then asks any OpenAlgo
 * whether it offers device sign-in (`GET /.well-known/openalgo-device`, one request). Keyless
 * throughout. Discovery is the gate, not the version (owner, 2026-11-29): a server whose discovery
 * answers goes on whatever version it names (on to the code, off to `/device-off`). One with no
 * discovery is `too_old`, unless it names MIN_SERVER_VERSION or later: a release that has device
 * sign-in, whose `/.well-known/` path a proxy dropped (`/device-off`'s `missing`, design 3).
 */
export async function serverStep(
  input: string,
  d: {
    fetch: typeof fetch
    allowDevHosts: boolean
    now: () => number
    kit: Pick<DeviceKit, 'readDiscovery'>
  },
): Promise<ServerStepResult> {
  const check = normalizeServerUrl(input, { allowDevHosts: d.allowDevHosts })
  if (!check.ok) return { kind: 'url_error', reason: check.reason }
  const http = keylessClient(check.url, d.fetch)
  const out = await probeServer({ http, host: check.url, now: d.now() })
  if (out.kind !== 'ok') return out
  const device = await readDevice(d.kit, check.url)
  if (device.kind === 'absent' && !atLeast(out.caps.version, MIN_SERVER_VERSION)) {
    return { kind: 'too_old', version: out.caps.version }
  }
  return { kind: 'ok', url: check.url, caps: out.caps, device }
}

/**
 * The live-feed test (design 7.1 step 4, device sign-in design 5.5 item 4): three handshakes with
 * the access token, then polling. A BROKER_* answer to authenticate proves the socket reaches
 * OpenAlgo and the sign-in works, so it is live with the broker logged out: polling would keep the
 * feed off for 10 minutes after the broker login.
 */
export async function deviceFeedStep(
  wsUrl: string,
  accessToken: string,
  kit: Pick<DeviceKit, 'testFeed'>,
): Promise<FeedStepResult> {
  const auth = { kind: 'bearer', token: accessToken } as const
  return feedOutcome(await kit.testFeed(wsUrl, auth, { attempts: FEED_ATTEMPTS }))
}

function feedOutcome(r: HandshakeResult): FeedStepResult {
  if (r.ok) return { mode: 'live', broker: r.broker }
  if (r.reason === 'broker_error') {
    return { mode: 'live', broker: null, reason: 'broker_logged_out' }
  }
  return { mode: 'polling', reason: r.reason }
}

/**
 * Saves onboarding (design 7.1 step 5) under the existing profile's id, or a new one: the profile
 * and its caps first, then `kit.save` (the tokens to the secure store, the profile's sign-in
 * record and the device marker last; device sign-in design 5.5 item 5), so boot sees a finished
 * onboarding or none. `secureKV` is the store the kit writes to; nothing here writes a secret. A
 * sign-in another origin issued is refused before anything is written.
 */
export async function saveOnboarding(
  r: OnboardingResult,
  d: {
    kv: KV
    secureKV: SecureKV
    uuid: () => string
    now: () => number
    kit: Pick<DeviceKit, 'save'>
  },
): Promise<ServerProfile> {
  if (r.signIn.endpoints.origin !== r.url) throw new Error('the sign-in is for another server')
  const repo = createProfileRepo(d.kv)
  const existing = await repo.load()
  const now = d.now()
  const profile: ServerProfile = {
    id: existing?.id ?? newProfileId(d.uuid()),
    restOrigin: r.url,
    wsUrl: r.wsUrl,
    feedMode: r.feedMode,
    httpWarningAcked: r.httpWarningAcked || (existing?.httpWarningAcked ?? false),
    serverVersion: r.caps.version,
    broker: r.broker,
    createdAt: existing?.createdAt ?? now,
    // Ruling 7: the failed test counts as a live-feed retry, so the next waits 10 minutes.
    lastFeedRetryAt: r.feedMode === 'polling' ? now : null,
  }
  await repo.save(profile)
  await createCapabilityStore(profileStorage(d.kv, profile.id)).save(r.caps)
  await d.kit.save(profile.id, r.signIn)
  return profile
}
