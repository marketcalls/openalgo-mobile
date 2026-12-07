// Whether this phone may send an order write (device sign-in design 8.5): one answer for every
// screen that offers one. A device signed in without Trading (`write:orders`) is view only: every
// order write it makes is refused unsent, so its BUY, SELL, Review, Close, Cancel and one-tap are
// disabled, each with `VIEW_ONLY_REASON` beside it. It reads the same sign-in state (AuthControl)
// as the tabs header's "View only" badge, so the badge and the disabled controls never disagree.
import { useContext, useSyncExternalStore } from 'react'
import { type AuthControl, AuthControlContext } from '~/core/auth/contract'
import { useServices } from '~/core/services/services'

/** The one line beside every control a view-only phone cannot use. */
export const VIEW_ONLY_REASON =
  'View only: this phone was signed in without Trading. Sign in again with Trading ticked to trade.'

const unsubscribed = () => () => {}

/**
 * True while this phone's sign-in has no Trading permission; it follows the sign-in. It reads the
 * sign-in the app shell provides (AuthControlContext, which `useAuthState` and so the header's
 * badge read), else the services container's own: in the app they are one object.
 */
export function useViewOnly(): boolean {
  const provided = useContext(AuthControlContext)
  const own: AuthControl | undefined = useServices().auth
  // A container without a sign-in (a screen test's partial services) trades as before.
  const auth = provided ?? own
  return useSyncExternalStore(
    auth ? auth.subscribe : unsubscribed,
    () => auth?.getState().viewOnly ?? false,
  )
}
