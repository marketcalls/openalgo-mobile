import { Stack } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { useEffect } from 'react'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { DeviceKitContext } from '~/core/auth/contract'
import { usePrefs } from '~/core/config/prefs'
import { applyPrivacy } from '~/core/platform/privacy'
import { defaultDeps, defaultDeviceKit } from '~/core/services/deps'
import { bootSession, useSession } from '~/core/services/services'
import { ThemedStatusBar } from '~/ui/ThemedStatusBar'
import { ThemeProvider, useTheme } from '~/ui/theme'

// Held until boot decides where to go; the app group releases it after its first unlock.
void SplashScreen.preventAutoHideAsync()

export default function RootLayout() {
  const status = useSession((s) => s.status)
  const hideContentAndroid = usePrefs((s) => s.hideContentAndroid)

  useEffect(() => {
    void bootSession(defaultDeps)
  }, [])

  useEffect(() => {
    void applyPrivacy({ hideContentAndroid })
  }, [hideContentAndroid])

  useEffect(() => {
    if (status === 'onboarding') void SplashScreen.hideAsync()
  }, [status])

  if (status === 'loading') return null

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          {/* Onboarding and the in-app switch sign in with the kit (useDeviceKit). */}
          <DeviceKitContext.Provider value={defaultDeviceKit}>
            <ThemedStatusBar />
            <RootStack />
          </DeviceKitContext.Provider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}

/** Exactly one group is reachable: the app once a sign-in is saved, onboarding until then. */
function RootStack() {
  const status = useSession((s) => s.status)
  const { c } = useTheme()
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.background } }}>
      <Stack.Protected guard={status === 'ready'}>
        <Stack.Screen name="(app)" />
      </Stack.Protected>
      <Stack.Protected guard={status === 'onboarding'}>
        <Stack.Screen name="(onboarding)" />
      </Stack.Protected>
    </Stack>
  )
}
