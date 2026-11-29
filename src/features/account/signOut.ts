// Sign out (design 7.2): the credential goes, the server profile stays, so the address is
// prefilled and the id is reused when the user signs in again. On a device profile the screen has
// already revoked the grant at the server (device sign-in design 12.4); this is the local part.
import type { AuthControl } from '~/core/auth/contract'
import { log } from '~/core/log/logger'
import { clearProfileCache } from '~/core/query/invalidate'
import { useConnection } from '~/core/services/connection'
import { disposeServices, type Services, useSession } from '~/core/services/services'
import type { Trading } from '~/market/trading'

/**
 * The sign-in a caller that passes none ends: the container's own control where it has one
 * (track A's `Services.auth`), else the key vault, which is all a container without device
 * sign-in holds.
 */
function containerAuth(s: Services): Pick<AuthControl, 'wipe'> {
  const own = (s as Services & { auth?: Pick<AuthControl, 'wipe'> }).auth
  return own ?? { wipe: () => s.vault.wipe() }
}

/**
 * `auth.wipe()` deletes this profile's credential (the key, or the device's tokens) and its
 * marker; on an API key profile it does what `vault.wipe()` did.
 */
export async function signOut(
  s: Services,
  trading: Trading,
  o: { deleteUserContent: boolean },
  auth: Pick<AuthControl, 'wipe'> = containerAuth(s),
): Promise<void> {
  const pid = s.profile.get().id
  await auth.wipe()
  // Chart sync's copy and module cache (chart sync design 7.4): both folders and the record. Its
  // copy of the chart from before sync goes with the content, and stays when the content does.
  await s.chartSync.forget({ keepBeforeSync: !o.deleteUserContent }).catch((e: unknown) => {
    log.warn('account', 'the chart sync files were not deleted', e)
  })
  await s.storage.clearAll({ keepUserContent: !o.deleteUserContent })
  // The server's instrument lists: a database that fails here does not keep the user signed in.
  await trading.master.clear().catch((e: unknown) => {
    log.warn('account', 'the symbol master was not cleared', e)
  })
  clearProfileCache(s.queryClient, pid)
  disposeServices(s)
  useConnection.getState().reset()
  useSession.getState().set({ status: 'onboarding' })
}
