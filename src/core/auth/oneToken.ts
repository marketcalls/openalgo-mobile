// A request auth source that holds one access token and never refreshes: onboarding's broker
// check and a new address's proof (design 5.5, 12.5) use it before any session exists.
import type { RequestAuth } from '~/core/http/client'
import { ApiError } from '~/core/http/errors'

export function oneTokenAuth(token: string): RequestAuth {
  return {
    credential: async () => ({ kind: 'bearer', token }),
    // Refused: there is no refresh behind this token, so the request fails as a refusal.
    rejected: async () => {
      throw new ApiError({
        kind: 'SignInUnavailable',
        status: 401,
        endpoint: 'ping',
        signIn: 'refused',
      })
    },
  }
}
