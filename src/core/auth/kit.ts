// Device sign-in before (and outside) an app group (design 5, 12.2): onboarding and the in-app
// switch reach the server through this kit. It is built over the platform's fetch, secure store
// and browser (deps.ts binds the native ones; the compat suite passes Node's own), and never
// shows the approval page in a WebView.
import { createProfileRepo, type ProfileAuth } from '~/core/config/profile'
import type { KV } from '~/core/config/storage'
import type { SecureKV } from '~/core/credentials/keyStore'
import { createHttpClient } from '~/core/http/client'
import { ApiError } from '~/core/http/errors'
import { FundsSchema, PingSchema } from '~/core/http/schemas'
import { log } from '~/core/log/logger'
import { testLiveFeed, type WebSocketCtor } from '~/core/realtime/handshake'
import type { BrokerSession } from '~/core/services/connection'
import type { DeviceKit, DeviceSignIn, TokenSet } from './contract'
import { deviceNameFrom } from './deviceName'
import { readDiscovery } from './discovery'
import { clearSignedOutNotice, readSignedOutNotice } from './notice'
import { oneTokenAuth } from './oneToken'
import { createTokenStore, type StoredTokens } from './tokenStore'
import { createDeviceWire } from './wire'

const TAG = 'auth'

export type DeviceKitDeps = {
  fetch: typeof fetch
  secureKV: SecureKV
  kv: KV
  now: () => number
  WebSocketImpl: WebSocketCtor
  allowDevHosts: boolean
  /** A Custom Tab / SFSafariViewController (bindings.ts); rejects when none can be shown. */
  openBrowser: (url: string) => Promise<void>
  /** The system browser, the fallback. */
  openURL: (url: string) => Promise<void>
  /** expo-device's model name. */
  modelName: () => string | null
}

/** A token response as the secure store keeps it. */
export const storedPair = (t: TokenSet): StoredTokens => ({
  refresh: t.refreshToken,
  access: t.accessToken,
  expiresInS: t.expiresInS,
  receivedAt: t.receivedAt,
})

/** The profile's non-secret sign-in record (design 7.1). */
export const signInRecord = (s: DeviceSignIn): ProfileAuth => ({
  method: 'device',
  deviceName: s.deviceName,
  deviceId: s.tokens.deviceId,
  scopes: [...s.tokens.scopes],
  endpoints: { ...s.endpoints, scopes: [...s.endpoints.scopes] },
  signedInAt: s.tokens.receivedAt,
})

const noKey = (): string => {
  throw new Error('This request is keyless')
}

const isKind = (e: unknown, ...kinds: ApiError['kind'][]) =>
  e instanceof ApiError && kinds.includes(e.kind)

export function createDeviceKit(d: DeviceKitDeps): DeviceKit {
  const wire = createDeviceWire({ fetch: d.fetch, now: d.now })

  return {
    readDiscovery(origin) {
      const http = createHttpClient({
        origin,
        fetch: d.fetch,
        getKey: noKey,
        resolveAuth403: async () => 'key_invalid',
      })
      return readDiscovery(http, origin, { allowDevHosts: d.allowDevHosts })
    },

    start: (e, o) => wire.start(e, o),
    poll: (e, deviceCode) => wire.poll(e, deviceCode),

    // As keyStep does for a key (onboarding flow.ts): the broker session from funds, the
    // broker's name from ping, both with the new token.
    async check(origin, tokens) {
      const http = createHttpClient({
        origin,
        fetch: d.fetch,
        auth: oneTokenAuth(tokens.accessToken),
        resolveAuth403: async () => 'broker_logged_out',
      })
      let brokerSession: BrokerSession = 'active'
      try {
        await http.request('funds', {}, FundsSchema)
      } catch (error) {
        if (isKind(error, 'IpBanned', 'SignInUnavailable', 'NotPermitted', 'Network')) {
          return { kind: 'error', error }
        }
        brokerSession = isKind(error, 'BrokerLoggedOut') ? 'logged_out' : 'unknown'
      }
      let broker: string | null = null
      try {
        broker = (await http.request('ping', {}, PingSchema)).broker
      } catch (error) {
        if (isKind(error, 'IpBanned')) return { kind: 'error', error }
      }
      return { kind: 'ok', brokerSession, broker }
    },

    testFeed: (wsUrl, auth, o) =>
      testLiveFeed(wsUrl, auth, {
        WebSocketImpl: d.WebSocketImpl,
        ...(o?.attempts === undefined ? {} : { attempts: o.attempts }),
      }),

    async revoke(e, refreshToken) {
      if ((await wire.revoke(e, refreshToken)) !== 'revoked') {
        log.warn(TAG, 'could not sign out the sign-in that is not kept')
      }
    },

    async save(pid, s) {
      const store = createTokenStore(d.secureKV, d.kv, pid)
      await store.write(storedPair(s.tokens))
      const repo = createProfileRepo(d.kv)
      const profile = await repo.load()
      if (!profile || profile.id !== pid) throw new Error('Save the profile before its sign-in')
      await repo.save({ ...profile, auth: signInRecord(s) })
      // Last, so boot sees a finished sign-in or none.
      await store.mark()
    },

    deviceName: () => deviceNameFrom(d.modelName()),

    async openApproval(url) {
      try {
        await d.openBrowser(url)
      } catch {
        // The error is not logged: it could name the link, which carries the user code.
        log.warn(TAG, 'no browser tab; opening the system browser')
        await d.openURL(url)
      }
    },

    takeSignedOutNotice: () => readSignedOutNotice(d.kv),
    clearSignedOutNotice: () => clearSignedOutNotice(d.kv),
  }
}
