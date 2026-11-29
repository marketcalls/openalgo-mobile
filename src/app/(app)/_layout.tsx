import { QueryClientProvider } from '@tanstack/react-query'
import { Stack } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { AppState, StyleSheet, View } from 'react-native'
import { AuthControlContext } from '~/core/auth/contract'
import { createTokenStore } from '~/core/auth/tokenStore'
import { ChartSyncContext } from '~/core/chartsync/contract'
import { createProfileRepo } from '~/core/config/profile'
import { log } from '~/core/log/logger'
import { wireQueryManagers } from '~/core/query/wiring'
import { LiveContext } from '~/core/realtime/useLive'
import { TickStoreContext } from '~/core/realtime/useQuote'
import { defaultDeps } from '~/core/services/deps'
import {
  createServices,
  disposeServices,
  forgetStoredKey,
  type Services,
  ServicesProvider,
  useSession,
} from '~/core/services/services'
import { useAnalyzer } from '~/features/account/api'
import { LiveRiskNoticeHost } from '~/market/components/LiveRiskNotice'
import { openMasterDb } from '~/market/master/sqlite'
import { TradingProvider } from '~/market/trading'
import { Button } from '~/ui/Button'
import { EmptyState } from '~/ui/EmptyState'
import { LockLayer, LockOverlay } from '~/ui/LockOverlay'
import { ToastHost } from '~/ui/Toast'
import { useTheme } from '~/ui/theme'

const TAG = 'app'

export default function AppLayout() {
  // "Try again" remounts the shell, which builds a new container.
  const [attempt, setAttempt] = useState(0)
  return <ShellLoader key={attempt} onRetry={() => setAttempt((n) => n + 1)} />
}

/** The way out's label: a device profile holds a sign-in, not a key (device sign-in design 7.2). */
const forgetLabel = (device: boolean) =>
  device ? 'Forget the saved sign-in and set up again' : 'Forget key and set up again'

function ShellLoader({ onRetry }: { onRetry: () => void }) {
  const shell = useActiveServices()
  if (shell.kind === 'failed') {
    return <StartFailed onRetry={onRetry} profileId={shell.profileId} device={shell.device} />
  }
  if (shell.kind === 'loading') return null
  return <AppShell s={shell.services} />
}

type Shell =
  | { kind: 'loading' }
  | { kind: 'ready'; services: Services }
  | { kind: 'failed'; profileId: string | null; device: boolean }

/**
 * One container per saved profile, disposed when the group unmounts (sign-out, onboarding). A
 * failed start (the profile read, or building the container) is logged, hides the splash and
 * reports `failed`, so the screen offers a way on instead of a splash that never goes.
 */
function useActiveServices(): Shell {
  const [shell, setShell] = useState<Shell>({ kind: 'loading' })
  useEffect(() => {
    let live = true
    let made: Services | null = null
    let profileId = useSession.getState().profileId
    let device = false
    const start = async () => {
      const profile = await createProfileRepo(defaultDeps.kv).load()
      if (!live) return
      if (!profile) {
        useSession.getState().set({ status: 'onboarding' })
        return
      }
      profileId = profile.id
      device = profile.auth?.method === 'device'
      made = createServices(profile, defaultDeps)
      setShell({ kind: 'ready', services: made })
    }
    start().catch(async (e) => {
      log.error(TAG, 'could not start the app', e)
      // The profile itself could not be read: the device marker boot found names the way out.
      if (!device && profileId) {
        device = await createTokenStore(defaultDeps.secureKV, defaultDeps.kv, profileId)
          .hasDevice()
          .catch(() => false)
      }
      if (!live) return
      void SplashScreen.hideAsync()
      setShell({ kind: 'failed', profileId, device })
    })
    return () => {
      live = false
      if (made) disposeServices(made)
      setShell({ kind: 'loading' })
    }
  }, [])
  return shell
}

/** The start failed: try again, or drop the key (or the sign-in) and set the server up afresh. */
function StartFailed({
  onRetry,
  profileId,
  device,
}: {
  onRetry: () => void
  profileId: string | null
  device: boolean
}) {
  const { c } = useTheme()
  const forget = () => {
    if (profileId) void forgetStoredKey(defaultDeps, profileId)
    else useSession.getState().set({ status: 'onboarding' })
  }
  return (
    <View style={[styles.fill, styles.center, { backgroundColor: c.background }]}>
      <EmptyState
        title="OpenAlgo could not start"
        body="The saved settings for this server could not be loaded."
        action={
          <View style={styles.actions}>
            <Button testID="start-retry" title="Try again" onPress={onRetry} />
            <Button
              testID="start-forget"
              title={forgetLabel(device)}
              variant="secondary"
              onPress={forget}
            />
          </View>
        }
      />
    </View>
  )
}

function AppShell({ s }: { s: Services }) {
  const { c } = useTheme()
  const locked = useSyncExternalStore(s.lock.subscribe, s.lock.isLocked)
  const live = { realtime: s.realtime, polling: s.polling, store: s.store }
  // Asked for once per shell and handed over as a promise: the shell never waits for SQLite.
  const [masterDb] = useState(openMasterDb)

  // The overlay starts the first unlock on mount; the splash stays up until it settles, so the
  // locked screen never flashes before the prompt (ruling 5).
  useEffect(() => {
    void s.lock.unlock().finally(() => void SplashScreen.hideAsync())
  }, [s])

  return (
    <ServicesProvider value={s}>
      {/* Account and the in-app switch reach the sign-in here (useAuthControl, useAuthState). */}
      <AuthControlContext.Provider value={s.auth}>
        {/* The chart screen reaches chart sync here (useChartSync, useChartSyncState). */}
        <ChartSyncContext.Provider value={s.chartSync}>
          <TradingProvider now={defaultDeps.now} masterDb={masterDb}>
            <QueryClientProvider client={s.queryClient}>
              <TickStoreContext.Provider value={s.store}>
                <LiveContext.Provider value={live}>
                  <Lifecycle s={s} />
                  <ModeReader />
                  {/* TalkBack would read through the overlay without this (iOS uses its modal flag). */}
                  <View
                    style={styles.fill}
                    importantForAccessibility={locked ? 'no-hide-descendants' : 'auto'}
                  >
                    <Stack
                      screenOptions={{
                        headerShown: false,
                        contentStyle: { backgroundColor: c.background },
                      }}
                    >
                      {/* Each task that adds a route declares its options here (search first). */}
                      <Stack.Screen
                        name="search"
                        options={{
                          presentation: 'modal',
                          headerShown: true,
                          title: 'Search',
                          headerStyle: { backgroundColor: c.background },
                          headerTintColor: c.foreground,
                          headerShadowVisible: false,
                        }}
                      />
                      {/* The instrument sheet draws its own sheet and backdrop (BottomSheet). */}
                      <Stack.Screen
                        name="instrument/[key]"
                        options={{
                          presentation: 'transparentModal',
                          animation: 'fade',
                          contentStyle: { backgroundColor: 'transparent' },
                        }}
                      />
                      <Stack.Screen
                        name="order/new"
                        options={{
                          presentation: 'formSheet',
                          sheetAllowedDetents: [1],
                          sheetGrabberVisible: true,
                        }}
                      />
                      <Stack.Screen
                        name="order/[id]/modify"
                        options={{
                          presentation: 'formSheet',
                          sheetAllowedDetents: [1],
                          sheetGrabberVisible: true,
                        }}
                      />
                      <Stack.Screen
                        name="gtt/new"
                        options={{
                          presentation: 'formSheet',
                          sheetAllowedDetents: [1],
                          sheetGrabberVisible: true,
                        }}
                      />
                      <Stack.Screen
                        name="gtt/[id]/modify"
                        options={{
                          presentation: 'formSheet',
                          sheetAllowedDetents: [1],
                          sheetGrabberVisible: true,
                        }}
                      />
                      <Stack.Screen
                        name="depth/[key]"
                        options={{
                          headerShown: true,
                          title: 'Market depth',
                          headerStyle: { backgroundColor: c.background },
                          headerTintColor: c.foreground,
                          headerShadowVisible: false,
                        }}
                      />
                      {/* The chart draws its own header, and owns every pan: no edge swipe back. */}
                      <Stack.Screen
                        name="chart/[key]"
                        options={{
                          headerShown: false,
                          gestureEnabled: false,
                          fullScreenGestureEnabled: false,
                          animation: 'slide_from_right',
                        }}
                      />
                      {/* A tool draws its own header; its swipe back follows the page's view. */}
                      <Stack.Screen name="tools/[toolId]" options={{ headerShown: false }} />
                      {/* The chain draws its own header: only its ladder scrolls. */}
                      <Stack.Screen name="optionchain/[key]" options={{ headerShown: false }} />
                      {/* The order book over a screen kept alive under it (a tool): its back button
                      returns there. Only the chevron: the screen under it has no title to show. */}
                      <Stack.Screen
                        name="orderbook"
                        options={{
                          headerShown: true,
                          title: 'Orders',
                          headerBackButtonDisplayMode: 'minimal',
                          headerStyle: { backgroundColor: c.background },
                          headerTintColor: c.foreground,
                          headerShadowVisible: false,
                        }}
                      />
                    </Stack>
                    <ToastHost hold={locked} />
                  </View>
                  {/* The one-time notice before the first LIVE order, over every screen. */}
                  <LiveRiskNoticeHost locked={locked} />
                  {locked ? (
                    <LockLayer>
                      <LockOverlay
                        controller={s.lock}
                        onForgetKey={() => void s.lifecycle.forgetKey()}
                        forgetLabel={forgetLabel(s.auth.getState().method === 'device')}
                      />
                    </LockLayer>
                  ) : null}
                </LiveContext.Provider>
              </TickStoreContext.Provider>
            </QueryClientProvider>
          </TradingProvider>
        </ChartSyncContext.Provider>
      </AuthControlContext.Provider>
    </ServicesProvider>
  )
}

/** The cold start once, then every AppState change, for this container. */
/**
 * The server's mode for every screen's badge (G16). The tabs layout used to be its only reader,
 * so a deep link to a tool, the Option Chain (which offers BUY and SELL) or the chart, with no
 * tabs under it, showed no LIVE or ANALYZE at all. The query is the tabs' own, shared.
 */
function ModeReader() {
  useAnalyzer()
  return null
}

function Lifecycle({ s }: { s: Services }) {
  useEffect(() => {
    const unwire = wireQueryManagers()
    void s.lifecycle.coldStart()
    const sub = AppState.addEventListener('change', (next) => void s.lifecycle.appState(next))
    return () => {
      sub.remove()
      unwire()
    }
  }, [s])
  return null
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { justifyContent: 'center' },
  actions: { alignSelf: 'stretch', gap: 12 },
})
