import { Stack } from 'expo-router'
import { UsingTheApp } from '~/features/account/components/UsingTheApp'
import { COPY } from '~/features/onboarding/copy'
import { SetupHelpScreen } from '~/features/onboarding/screens/SetupHelpScreen'
import { useTheme } from '~/ui/theme'

/**
 * Help: the polling banner's "Setup help" and Account's "Help & about", whose About section keeps
 * the disclosure reachable after onboarding. Signed in, it opens on "Using the app".
 */
export default function AppSetupHelp() {
  const { c } = useTheme()
  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: COPY.helpAbout,
          headerStyle: { backgroundColor: c.background },
          headerTintColor: c.foreground,
          headerShadowVisible: false,
        }}
      />
      <SetupHelpScreen lead={{ id: 'using', title: 'Using the app', content: <UsingTheApp /> }} />
    </>
  )
}
