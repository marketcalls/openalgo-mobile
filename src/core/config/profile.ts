import { z } from 'zod'
import { DEVICE_SCOPES } from '~/core/auth/contract'
import { productFromVersion, SERVER_PRODUCTS, type ServerProduct } from './product'
import type { KV } from './storage'

const ScopesSchema = z.array(z.enum(DEVICE_SCOPES)).readonly()

/** Discovery's `chart_sync` block once validated (contract `ChartSyncEndpoints`). */
export const ChartSyncEndpointsSchema = z.object({
  version: z.number().int().positive(),
  state: z.string(),
  modules: z.string(),
  instrument: z.string(),
})

/** Discovery's URLs once validated against the profile's origin (contract `DeviceEndpoints`). */
export const DeviceEndpointsSchema = z.object({
  origin: z.string(),
  authorization: z.string(),
  token: z.string(),
  revocation: z.string(),
  verification: z.string(),
  scopes: ScopesSchema,
  websocket: z.object({ url: z.string().nullable(), reachableFromNetwork: z.boolean() }),
  /**
   * Chart sync (chart sync design 4.1): kept, or the next load would strip it. A block this build
   * cannot read is none (null), never a reason to drop the sign-in record around it.
   */
  chartSync: ChartSyncEndpointsSchema.nullable().optional().catch(null),
})

/**
 * The device's sign-in record (design 7.1). Not secret: the tokens live in the secure store
 * (core/auth/tokenStore.ts). Not strict: the `method: 'device'` an earlier build wrote beside it is
 * dropped on load, and the record stays.
 */
export const ProfileAuthSchema = z.object({
  /** The `device_name` this app sent, which the web's Connected devices list shows. */
  deviceName: z.string(),
  /** The grant's public id; never logged. */
  deviceId: z.string(),
  scopes: ScopesSchema,
  endpoints: DeviceEndpointsSchema,
  signedInAt: z.number(),
})
export type ProfileAuth = z.infer<typeof ProfileAuthSchema>

export const ServerProfileSchema = z.object({
  id: z.string(),
  restOrigin: z.string(),
  wsUrl: z.string().nullable(),
  feedMode: z.enum(['live', 'polling']),
  httpWarningAcked: z.boolean(),
  serverVersion: z.string().nullable(),
  /**
   * OpenAlgo web or OpenAlgo Desktop, from the probe (owner 2026-11-30). Absent on a profile saved
   * before products: read it with `profileProduct`. One this build does not know is web.
   */
  serverProduct: z.enum(SERVER_PRODUCTS).optional().catch('web'),
  broker: z.string().nullable(),
  createdAt: z.number(),
  lastFeedRetryAt: z.number().nullable(),
  /**
   * Absent means not signed in: between onboarding's profile save and its sign-in save, or a
   * record this build cannot read. Such a profile, its watchlists and its address survive, and
   * the app goes to onboarding (bootSession and the unlock read no sign-in).
   */
  auth: ProfileAuthSchema.optional().catch(undefined),
})
export type ServerProfile = z.infer<typeof ServerProfileSchema>

/** The profile's server product; one saved before products reads it from its version. */
export const profileProduct = (
  p: Pick<ServerProfile, 'serverProduct' | 'serverVersion'>,
): ServerProduct => p.serverProduct ?? productFromVersion(p.serverVersion)

const ProfilesSchema = z.object({
  activeId: z.string().nullable(),
  profiles: z.array(ServerProfileSchema),
})
type Profiles = z.infer<typeof ProfilesSchema>

const KEY = 'oa.profiles.v1'

/** 'p' plus the first 12 hex characters of a UUID. */
export function newProfileId(uuid: string): string {
  return `p${uuid.replace(/-/g, '').toLowerCase().slice(0, 12)}`
}

export interface ProfileRepo {
  /** The active profile, or null when none is saved (or the stored data is unreadable). */
  load(): Promise<ServerProfile | null>
  /** Upserts the profile and makes it the active one. */
  save(profile: ServerProfile): Promise<void>
  /** Patches the active profile (never its id); returns it, or null when there is none. */
  update(patch: Partial<Omit<ServerProfile, 'id'>>): Promise<ServerProfile | null>
}

export function createProfileRepo(kv: KV): ProfileRepo {
  async function read(): Promise<Profiles> {
    const raw = await kv.get(KEY)
    if (raw !== null) {
      try {
        const r = ProfilesSchema.safeParse(JSON.parse(raw))
        if (r.success) return r.data
      } catch {}
    }
    return { activeId: null, profiles: [] }
  }
  const write = (p: Profiles) => kv.set(KEY, JSON.stringify(p))

  return {
    async load() {
      const s = await read()
      return s.profiles.find((p) => p.id === s.activeId) ?? null
    },
    async save(profile) {
      const s = await read()
      const profiles = s.profiles.some((p) => p.id === profile.id)
        ? s.profiles.map((p) => (p.id === profile.id ? profile : p))
        : [...s.profiles, profile]
      await write({ activeId: profile.id, profiles })
    },
    async update(patch) {
      const s = await read()
      const cur = s.profiles.find((p) => p.id === s.activeId)
      if (!cur) return null
      const next: ServerProfile = { ...cur, ...patch, id: cur.id }
      await write({ ...s, profiles: s.profiles.map((p) => (p.id === cur.id ? next : p)) })
      return next
    },
  }
}
