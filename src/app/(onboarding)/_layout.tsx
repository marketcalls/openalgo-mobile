import { Stack } from 'expo-router'
import { useDeviceKit } from '~/core/auth/contract'
import { defaultDeps } from '~/core/services/deps'
import { OnboardingProvider } from '~/features/onboarding/context'
import { COPY, DESKTOP_COPY, DEVICE_OFF_COPY } from '~/features/onboarding/copy'
import { useTheme } from '~/ui/theme'

/** The onboarding steps (design 7.1, device-only design 3), sharing one draft until the save. */
export default function OnboardingLayout() {
  const { c } = useTheme()
  const kit = useDeviceKit()
  return (
    <OnboardingProvider deps={defaultDeps} kit={kit}>
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: c.background },
          headerTintColor: c.foreground,
          headerShadowVisible: false,
          contentStyle: { backgroundColor: c.background },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="server" options={{ title: 'Connect to OpenAlgo' }} />
        <Stack.Screen name="update" options={{ title: COPY.tooOld }} />
        <Stack.Screen name="device" options={{ title: 'Sign in' }} />
        <Stack.Screen name="device-off" options={{ title: DEVICE_OFF_COPY.title }} />
        <Stack.Screen name="desktop-not-yet" options={{ title: DESKTOP_COPY.title }} />
        <Stack.Screen name="signed-out" options={{ title: 'Signed out' }} />
        <Stack.Screen name="feed" options={{ title: 'Live feed' }} />
        <Stack.Screen name="help" options={{ title: COPY.setupHelp }} />
      </Stack>
    </OnboardingProvider>
  )
}
