import { Redirect } from 'expo-router'
import { usePrefs, usePrefsHydrated } from '~/core/config/prefs'
import { useOnboarding } from '~/features/onboarding/context'
import { DisclosureScreen } from '~/features/onboarding/screens/DisclosureScreen'

/**
 * The app opens at `/`; onboarding starts at the server step, after the disclosure, which shows
 * exactly while it has not been acked (device-only design 6: no install predates it). Nothing
 * shows until the prefs are read. First of all, when the server signed this device out, the
 * signed-out screen says so (the provider has read the notice before anything renders).
 */
export default function OnboardingIndex() {
  const { draft } = useOnboarding()
  const hydrated = usePrefsHydrated()
  const acked = usePrefs((p) => p.disclosureAck)
  if (draft.signedOut) return <Redirect href="/signed-out" />
  if (!hydrated) return null
  if (acked) return <Redirect href="/server" />
  // the ack re-renders this route, which then goes on to the server step
  return <DisclosureScreen onAck={() => usePrefs.getState().setPrefs({ disclosureAck: true })} />
}
