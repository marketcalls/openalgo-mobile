// The signed-out notice (design 10.1): what core leaves for the onboarding index when the server
// ended this device's sign-in. Global, not per profile, and not secret: the reason, the device's
// name and when.
import { z } from 'zod'
import type { KV } from '~/core/config/storage'
import type { SignedOutNotice } from './contract'

export const SIGNED_OUT_NOTICE_KEY = 'oa.signedOutNotice'

const NoticeSchema = z.object({
  reason: z.literal('revoked'),
  deviceName: z.string(),
  at: z.number(),
})

export async function writeSignedOutNotice(kv: KV, n: SignedOutNotice): Promise<void> {
  await kv.set(SIGNED_OUT_NOTICE_KEY, JSON.stringify(n))
}

/** The notice, or null when there is none or it cannot be read. */
export async function readSignedOutNotice(kv: KV): Promise<SignedOutNotice | null> {
  const raw = await kv.get(SIGNED_OUT_NOTICE_KEY)
  if (raw === null) return null
  try {
    const r = NoticeSchema.safeParse(JSON.parse(raw))
    return r.success ? r.data : null
  } catch {
    return null
  }
}

export async function clearSignedOutNotice(kv: KV): Promise<void> {
  await kv.del(SIGNED_OUT_NOTICE_KEY)
}
