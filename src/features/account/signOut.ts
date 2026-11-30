// Sign out (design 7.2): the sign-in goes, the server profile stays, so the address is prefilled
// and the id is reused when the user signs in again. The screen has already revoked the grant at
// the server (device sign-in design 12.4); this is the local part.
import type { AuthControl } from '~/core/auth/contract'
import { log } from '~/core/log/logger'
import { clearProfileCache } from '~/core/query/invalidate'
import { useConnection } from '~/core/services/connection'
import { disposeServices, type Services, useSession } from '~/core/services/services'
import type { Trading } from '~/market/trading'

/**
 * `auth.wipe()` deletes this profile's sign-in (the device's tokens) and its marker; a caller that
 * passes no control ends the container's own.
 */
export async function signOut(
  s: Services,
  trading: Trading,
  o: { deleteUserContent: boolean },
  auth: Pick<AuthControl, 'wipe'> = s.auth,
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
