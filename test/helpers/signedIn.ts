// A phone that has finished onboarding with device sign-in, as its storage holds it (device-only
// design 9.1): the profile with its sign-in record, the device marker, and the tokens in the
// secure store. For unit tests that build the real services container over a scripted fetch, in
// place of the API key seeds (`oa.<pid>.apikey`, `oa.<pid>.hasKey`) the design removes. The access
// token lasts a year from `receivedAt`, so nothing refreshes unless a test makes it (seed after any
// `jest.setSystemTime`: a clock set back before `receivedAt` counts the token as expired). Tokens
// are made at run time, so no literal token is committed.
import type { DeviceEndpoints, DeviceScope } from '~/core/auth/contract'
import type { ServerProfile } from '~/core/config/profile'
import { fakeAccessToken, fakeRefreshToken } from './fakeDeviceAuth'

/** Market data, Account and Trading: what the approval grants unless a test says otherwise. */
export const ALL_SCOPES: readonly DeviceScope[] = ['read:market', 'read:account', 'write:orders']

const YEAR_S = 365 * 24 * 3600

/** Discovery's endpoints for `origin`, as the app keeps them once validated. */
export function deviceEndpointsFor(
  origin: string,
  o: { scopes?: readonly DeviceScope[]; wsUrl?: string | null } = {},
): DeviceEndpoints {
  const base = origin.replace(/\/+$/, '')
  return {
    origin: base,
    authorization: `${base}/oauth/device/code`,
    token: `${base}/oauth/device/token`,
    revocation: `${base}/oauth/device/revoke`,
    verification: `${base}/device`,
    scopes: [...(o.scopes ?? ALL_SCOPES)],
    websocket: { url: o.wsUrl ?? null, reachableFromNetwork: true },
  }
}

export type SignedInOptions = {
  /** What the approval granted; ALL_SCOPES unless given. */
  scopes?: readonly DeviceScope[]
  deviceName?: string
  /** When the access token arrived, on the wall clock (ms); Date.now() unless given. */
  receivedAt?: number
  /** The access token's lifetime (s); a year unless given, so nothing refreshes. */
  accessTtlS?: number
}

export type SignedIn = {
  /** `profile` with its device sign-in record. */
  profile: ServerProfile
  /** For the KV (memoryKV): the profiles document and the device marker. Add caps and the rest. */
  kv: Record<string, string>
  /** For the secure store (memoryKV): the token item, as core/auth/tokenStore.ts writes it. */
  secure: Record<string, string>
  /** What every request of this profile carries as `Authorization: Bearer …`. */
  accessToken: string
  refreshToken: string
  deviceId: string
}

/** The storage of a phone signed in to `profile`'s server with device sign-in. */
export function signedIn(profile: Omit<ServerProfile, 'auth'>, o: SignedInOptions = {}): SignedIn {
  const scopes = [...(o.scopes ?? ALL_SCOPES)]
  const receivedAt = o.receivedAt ?? Date.now()
  const deviceId = `dev_${profile.id}`
  const accessToken = fakeAccessToken({ did: deviceId, scope: scopes.join(' ') })
  const refreshToken = fakeRefreshToken()
  const withAuth: ServerProfile = {
    ...profile,
    auth: {
      method: 'device',
      deviceName: o.deviceName ?? 'Pixel 8',
      deviceId,
      scopes,
      endpoints: deviceEndpointsFor(profile.restOrigin, { scopes, wsUrl: profile.wsUrl }),
      signedInAt: receivedAt,
    },
  }
  return {
    profile: withAuth,
    kv: {
      'oa.profiles.v1': JSON.stringify({ activeId: profile.id, profiles: [withAuth] }),
      [`oa.${profile.id}.hasDevice`]: '1',
    },
    secure: {
      [`oa.${profile.id}.device`]: JSON.stringify({
        v: 1,
        refresh: refreshToken,
        access: accessToken,
        accessExpiresInS: o.accessTtlS ?? YEAR_S,
        accessReceivedAt: receivedAt,
      }),
    },
    accessToken,
    refreshToken,
    deviceId,
  }
}

/** The token a scripted request carried as `Authorization: Bearer …`, or null. */
export function bearerOf(req: { headers: Record<string, string> }): string | null {
  const m = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')
  return m?.[1] ?? null
}
