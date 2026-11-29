// Two small clients for code outside the services container (device-only design 9.1): the server
// step and discovery read keyless, and a check sends one access token (onboarding's broker check,
// a new address's proof, the real-server check). Neither ever sends an API key. Their signatures
// are fixed for the parallel tracks: onboarding and the tests use only these, and track A
// re-implements them over the bearer-only client without changing them.
import { createHttpClient, type HttpClient } from './client'
import { ApiError } from './errors'

const keyless = (): never => {
  throw new Error('This client is keyless')
}

/** App-info, swagger.json, the keyless `POST {}` probes and discovery: no credential at all. */
export function keylessClient(
  origin: string,
  fetch: typeof globalThis.fetch,
): Pick<HttpClient, 'getPublic' | 'probe'> {
  return createHttpClient({ origin, fetch, getKey: keyless, resolveAuth403: keyless })
}

/**
 * One access token, never refreshed: a 401 `invalid_token` fails as SignInUnavailable `refused`
 * (nothing is sent again), and a 403 "Invalid openalgo apikey" is the broker's logged-out session
 * (device sign-in design 8.3: the server's gate substituted the account's own key).
 */
export function tokenClient(
  origin: string,
  fetch: typeof globalThis.fetch,
  token: string,
): Pick<HttpClient, 'request'> {
  return createHttpClient({
    origin,
    fetch,
    auth: {
      credential: async () => ({ kind: 'bearer', token }),
      rejected: async () => {
        throw new ApiError({
          kind: 'SignInUnavailable',
          status: 401,
          endpoint: 'ping',
          signIn: 'refused',
        })
      },
    },
    resolveAuth403: async () => 'broker_logged_out',
  })
}
