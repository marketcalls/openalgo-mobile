// The check before a live order write (design 7.10, ruling 4). The owner removed the biometric
// prompt on 2026-11-28 ("live action doesnt requires biometrics"): a live write goes ahead once
// reviewed, and a stored "confirm live writes" from an older install is ignored. The order
// paths keep their `confirmLive` parameter (submitOrderAction's cancelled and failed outcomes)
// until 0.3.0 drops it; the review, the mode re-read and the one-time live notice stay.
import type { PromptResult } from '~/core/credentials/lock'

/** For `submitOrderAction`'s `confirmLive`: never prompts. */
export function confirmLiveOrder(): Promise<PromptResult> {
  return Promise.resolve('ok')
}
