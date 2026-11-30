// A device profile's tokens at rest (design 7.1): one secure item `oa.<pid>.device`, so a
// rotation is stored atomically, through the secure store's binding (WHEN_UNLOCKED_THIS_DEVICE_ONLY,
// core/credentials/bindings.ts), and the non-secret marker `oa.<pid>.hasDevice` in the KV store,
// so boot knows a sign-in exists without reading the secure store before the unlock.
import { z } from 'zod'
import type { KV } from '~/core/config/storage'
import type { SecureKV } from '~/core/credentials/secureKV'

/** The pair in memory and at rest. `access` is null when only the refresh token was stored. */
export type StoredTokens = {
  refresh: string
  access: string | null
  expiresInS: number
  /** When the access token arrived, on the wall clock (ms). */
  receivedAt: number
}

/** Android's secure store warns above this; the value stays under it (design 7.1). */
const MAX_BYTES = 2_048

const ItemSchema = z.object({
  v: z.literal(1),
  refresh: z.string().min(1),
  access: z.string().min(1).optional(),
  accessExpiresInS: z.number().optional(),
  accessReceivedAt: z.number().optional(),
})

/** The UTF-8 length (tokens are ASCII; this stays right if one is not). */
function bytes(s: string): number {
  let n = 0
  for (const ch of s) {
    const c = ch.codePointAt(0) ?? 0
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4
  }
  return n
}

function encodeItem(t: StoredTokens): string {
  const refreshOnly = JSON.stringify({ v: 1, refresh: t.refresh })
  if (t.access === null) return refreshOnly
  const full = JSON.stringify({
    v: 1,
    refresh: t.refresh,
    access: t.access,
    accessExpiresInS: t.expiresInS,
    accessReceivedAt: t.receivedAt,
  })
  // An access token too large to keep stays in memory only; the next use refreshes.
  return bytes(full) < MAX_BYTES ? full : refreshOnly
}

export function createTokenStore(secureKV: SecureKV, kv: KV, pid: string) {
  const itemName = `oa.${pid}.device`
  const markerName = `oa.${pid}.hasDevice`
  return {
    /** The stored pair; null when there is none or it cannot be read as one. A failed read rejects. */
    async load(): Promise<StoredTokens | null> {
      const raw = await secureKV.get(itemName)
      if (raw === null) return null
      let parsed: z.infer<typeof ItemSchema>
      try {
        const r = ItemSchema.safeParse(JSON.parse(raw))
        if (!r.success) return null
        parsed = r.data
      } catch {
        return null
      }
      const full =
        parsed.access !== undefined &&
        parsed.accessExpiresInS !== undefined &&
        parsed.accessReceivedAt !== undefined
      return full
        ? {
            refresh: parsed.refresh,
            access: parsed.access ?? null,
            expiresInS: parsed.accessExpiresInS ?? 0,
            receivedAt: parsed.accessReceivedAt ?? 0,
          }
        : { refresh: parsed.refresh, access: null, expiresInS: 0, receivedAt: 0 }
    },
    /** A rotation: the secure item only. */
    async write(t: StoredTokens): Promise<void> {
      await secureKV.set(itemName, encodeItem(t))
    },
    /** The marker alone, after a new sign-in's other records (DeviceKit.save). */
    async mark(): Promise<void> {
      await kv.set(markerName, '1')
    },
    /** A new sign-in: the tokens, then the marker last. */
    async save(t: StoredTokens): Promise<void> {
      await secureKV.set(itemName, encodeItem(t))
      await kv.set(markerName, '1')
    },
    /** The marker first, so a failure never leaves a marker without its tokens. */
    async clear(): Promise<void> {
      await kv.del(markerName)
      await secureKV.del(itemName)
    },
    /** Both, each whether or not the other works; rejects with the first failure once both ran. */
    async forget(): Promise<void> {
      const failures: unknown[] = []
      try {
        await kv.del(markerName)
      } catch (e) {
        failures.push(e)
      }
      try {
        await secureKV.del(itemName)
      } catch (e) {
        failures.push(e)
      }
      if (failures.length > 0) throw failures[0]
    },
    /** Reads only the marker; never touches the secure store. */
    async hasDevice(): Promise<boolean> {
      return (await kv.get(markerName)) !== null
    },
  }
}

export type TokenStore = ReturnType<typeof createTokenStore>
