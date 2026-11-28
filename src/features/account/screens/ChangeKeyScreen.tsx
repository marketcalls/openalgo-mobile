// Change API key (design 7.2): the same key check as onboarding, then the vault swaps the key.
// Also where the "key rejected" banner leads. Screenshots are blocked while it is open.
// On a device profile it is "Use an API key" (device sign-in design 12.3): the same check, then
// the sign-in control switches the profile to the key and signs the device out on OpenAlgo.
import * as Clipboard from 'expo-clipboard'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { ScrollView, StyleSheet } from 'react-native'
import { type AuthControl, useAuthControl, useAuthState } from '~/core/auth/contract'
import { clearClipboardIfPasted } from '~/core/credentials/clipboard'
import { log } from '~/core/log/logger'
import { useSecureScreen } from '~/core/platform/useSecureScreen'
import type { FeedState } from '~/core/realtime/types'
import { useConnection } from '~/core/services/connection'
import { defaultDeps } from '~/core/services/deps'
import { type Services, useServices } from '~/core/services/services'
import { COPY, KeyField, keyErrorText, keyStep } from '~/features/onboarding'
import { Banner } from '~/ui/Banner'
import { Button } from '~/ui/Button'
import { Text } from '~/ui/Text'
import { toast } from '~/ui/Toast'
import { useTheme } from '~/ui/theme'
import { ScreenHeader } from '../components/ScreenHeader'
import { deviceNameOf, OFFER_DISMISSED, quoted } from '../signIn'

export const USE_KEY_COPY = {
  title: 'Use an API key',
  intro: (name: string) =>
    `This phone will use your API key instead of its device sign-in, and ${quoted(name)} will be signed out on OpenAlgo.`,
  revoked: (name: string) =>
    `This phone now uses your API key. ${quoted(name)} was signed out on OpenAlgo.`,
  unreachable: (name: string) =>
    `This phone now uses your API key, but could not reach OpenAlgo to sign ${quoted(name)} out: remove it on the web's Connected devices page.`,
} as const

/** A socket is open or on its way (the feed's own running states). */
const FEED_RUNNING: ReadonlySet<FeedState> = new Set([
  'connecting',
  'authenticating',
  'live',
  'reconnecting',
])

/**
 * The live feed stops before the switch revokes this device: OpenAlgo closes a revoked device's
 * socket (4403) before it answers the revoke, and the refresh that close sets off would sign the
 * phone out under the switch. Returns what starts the feed again when the switch fails, as the
 * container would: not while locked (the unlock starts it), banned or with the key refused.
 */
function stopFeedForSwitch(s: Services, auth: Pick<AuthControl, 'getState'>): () => void {
  if (!FEED_RUNNING.has(s.realtime.status().state)) return () => {}
  s.realtime.stop()
  return () => {
    const c = useConnection.getState()
    const talking = c.banned === null && c.keyState !== 'invalid'
    if (s.realtime.status().state !== 'stopped' || s.lock.isLocked() || !talking) return
    if (auth.getState().status === 'ok') s.realtime.start()
  }
}

export function ChangeKeyScreen() {
  useSecureScreen()
  const s = useServices()
  const auth = useAuthControl()
  const signIn = useAuthState()
  const isDevice = signIn.method === 'device'
  const name = deviceNameOf(signIn)
  const router = useRouter()
  const { c } = useTheme()
  const [value, setValue] = useState('')
  const [pasted, setPasted] = useState(false)
  const [busy, setBusy] = useState(false)
  // the switch went through: the app group restarts on the next tick (design 19.3)
  const [switched, setSwitched] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loggedOut, setLoggedOut] = useState(false)

  const save = async () => {
    setError(null)
    setBusy(true)
    try {
      const r = await keyStep(s.profile.get().restOrigin, value, defaultDeps)
      if (r.kind !== 'ok') {
        setError(keyErrorText(r))
        return
      }
      if (isDevice) {
        // a phone that chose the key is not offered device sign-in again (design 13); stored
        // first, as the app group restarts as soon as the switch resolves
        await s.storage.setJSON(OFFER_DISMISSED, true).catch((e: unknown) => {
          log.warn('account', 'could not store the device offer choice', e)
        })
        const restartFeed = stopFeedForSwitch(s, auth)
        const { revoked } = await auth.adoptApiKey(r.key).catch((e: unknown) => {
          // no switch: the device's feed comes back as it was
          restartFeed()
          throw e
        })
        // the toast outlives the restart (ui/Toast, held while the app is locked)
        toast(revoked === 'revoked' ? USE_KEY_COPY.revoked(name) : USE_KEY_COPY.unreachable(name))
        setSwitched(true)
        await clearClipboardIfPasted(pasted, r.key, Clipboard)
        return
      }
      await s.vault.replace(r.key)
      await clearClipboardIfPasted(pasted, r.key, Clipboard)
      if (r.brokerSession === 'logged_out') setLoggedOut(true)
      else router.back()
    } catch (e) {
      log.warn('account', isDevice ? 'could not switch to the key' : 'could not change the key', e)
      setError(COPY.failed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      <ScreenHeader title={isDevice ? USE_KEY_COPY.title : 'Change API key'} />
      <Text tone="muted">
        {isDevice
          ? USE_KEY_COPY.intro(name)
          : `The new API key from ${s.profile.get().restOrigin}.`}
      </Text>
      <KeyField
        value={value}
        editable={!busy && !switched}
        onChangeText={(next, isPaste) => {
          setValue(next)
          setPasted((p) => p || isPaste)
          setError(null)
        }}
      />
      {error ? (
        <Text testID="key-error" style={{ color: c.destructive }}>
          {error}
        </Text>
      ) : null}
      {loggedOut ? (
        <>
          <Banner tone="warning" text={COPY.brokerLoggedOut} />
          <Button title="Done" variant="secondary" onPress={() => router.back()} />
        </>
      ) : (
        <Button
          testID="key-save"
          title="Save key"
          loading={busy}
          disabled={switched}
          onPress={() => void save()}
        />
      )}
    </ScrollView>
  )
}

const styles = StyleSheet.create({ body: { padding: 16, gap: 16 } })
