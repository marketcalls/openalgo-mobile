import { Redirect } from 'expo-router'
import { usePrefs, usePrefsHydrated } from '~/core/config/prefs'
import { useOnboarding } from '~/features/onboarding/context'
import { DisclosureScreen } from '~/features/onboarding/screens/DisclosureScreen'

/**
 * The app opens at `/`; onboarding starts at the server step, after the disclosure on a new
 * install. A saved profile counts as acked (onboarded before the disclosure existed, or signed
 * out since), so an update from 0.1.0 never stops here. Nothing shows until the prefs are read.
 * First of all, when the server signed this device out, the signed-out screen says so (the
 * provider has read the notice before anything renders).
 */
export default function OnboardingIndex() {
  const { draft } = useOnboarding()
  const hydrated = usePrefsHydrated()
  const acked = usePrefs((p) => p.disclosureAck)
  if (draft.signedOut) return <Redirect href="/signed-out" />
  if (!hydrated) return null
  if (acked || draft.existing !== null) return <Redirect href="/server" />
  // the ack re-renders this route, which then goes on to the server step
  return <DisclosureScreen onAck={() => usePrefs.getState().setPrefs({ disclosureAck: true })} />
}
