// Two small clients for code outside the services container (device-only design 9.1): the server
// step and discovery read keyless, and a check sends one access token (onboarding's broker check,
// a new address's proof, the real-server check). Neither sends a credential but that token. Their
// signatures are fixed (design 9.1); both are the bearer-only client of client.ts.
import { createHttpClient, type HttpClient } from './client'
import { ApiError } from './errors'

/** App-info, swagger.json, the keyless `POST {}` probes and discovery: no credential at all. */
export function keylessClient(
  origin: string,
  fetch: typeof globalThis.fetch,
): Pick<HttpClient, 'getPublic' | 'probe'> {
  return createHttpClient({ origin, fetch })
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
  })
}
