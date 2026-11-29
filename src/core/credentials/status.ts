// Is the broker logged in? A funds call answers it, and on a device's request the server's
// 403 "Invalid openalgo apikey" can only mean the broker's session has ended: the gate put the
// account's own key in for the token (device sign-in design 8.3, 15), so no `search` splits it.
import type { Api } from '~/core/http/api'
import type { HttpClient } from '~/core/http/client'
import { ApiError } from '~/core/http/errors'
import { FundsSchema, PingSchema } from '~/core/http/schemas'
import { log } from '~/core/log/logger'
import type { BrokerSession, ConnectionHandle } from '~/core/services/connection'

const TAG = 'status'

// TRANSITIONAL (device-only design 9.3): deleted at the merge step.
// Kept only so the old onboarding files still bundle in this tree; it sends nothing.
export async function checkKey(_http: Pick<HttpClient, 'request'>): Promise<'ok' | 'invalid'> {
  return 'invalid'
}

export type BrokerStatusDeps = {
  api: Pick<Api, 'call'>
  conn: ConnectionHandle
}

export function createBrokerStatus({ api, conn }: BrokerStatusDeps) {
  return {
    /**
     * Funds checks the broker session, so its answer sets it. An answer that tells nothing (no
     * reply, a 5xx, a 429) is no news of a login: a session known to be logged out stays so, with
     * its banner and its blocked orders, and the services' minute check asks again (owner,
     * 2026-11-28); any other turns unknown.
     */
    async check(): Promise<BrokerSession> {
      const set = conn.getState().set
      try {
        await api.call('funds', {}, FundsSchema)
        set({ brokerSession: 'active' })
        return 'active'
      } catch (e) {
        if (e instanceof ApiError && e.kind === 'BrokerLoggedOut') {
          set({ brokerSession: 'logged_out' })
          return 'logged_out'
        }
        if (conn.getState().brokerSession === 'logged_out') {
          log.warn(TAG, 'broker check inconclusive: still logged out')
          return 'logged_out'
        }
        log.warn(TAG, 'broker check inconclusive')
        set({ brokerSession: 'unknown' })
        return 'unknown'
      }
    },

    /**
     * Any request met "Invalid openalgo apikey" (the HTTP client's onBrokerLoggedOut): the broker
     * is logged out, recorded at once (the banner, stale styling, polling paused). Sends nothing.
     */
    loggedOut(): void {
      conn.getState().set({ brokerSession: 'logged_out' })
    },

    /** The broker's name from `ping`, kept in the connection state; null when unavailable. */
    async fetchBrokerName(): Promise<string | null> {
      try {
        const { broker } = await api.call('ping', {}, PingSchema)
        conn.getState().set({ broker })
        return broker
      } catch {
        return null
      }
    },
  }
}

export type BrokerStatus = ReturnType<typeof createBrokerStatus>
