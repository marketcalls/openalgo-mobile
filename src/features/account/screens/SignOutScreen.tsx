// Sign out (design 7.2): the key leaves this phone; the server address stays for the next sign-in.
// A device is signed out on OpenAlgo first (device sign-in design 12.4); when the server cannot be
// reached the screen asks before signing out on this phone only. The revoke quietens the sign-in
// until then (nothing the server says meanwhile signs the phone out under this screen), and a
// screen left without signing out gives it back.
import { useEffect, useRef, useState } from 'react'
import { ScrollView, StyleSheet, Switch, View } from 'react-native'
import { useAuthControl, useAuthState } from '~/core/auth/contract'
import { log } from '~/core/log/logger'
import { useServices } from '~/core/services/services'
import { backupNow, droppedNotice } from '~/features/backup'
import { useTrading } from '~/market/trading'
import { Banner } from '~/ui/Banner'
import { Button } from '~/ui/Button'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { ScreenHeader } from '../components/ScreenHeader'
import { deviceNameOf, quoted, SIGN_IN_COPY } from '../signIn'
import { signOut } from '../signOut'

export const SIGN_OUT_COPY = {
  keeps: 'Your watchlists and chart drawings stay on this phone unless you delete them below.',
  notRevoked: 'Only regenerating the key on the OpenAlgo web cuts this phone off for good.',
  deleteLabel: 'Also delete watchlists and saved data on this phone',
  backupFailed: 'Could not create the backup. Try again.',
  failed: 'Could not sign out. Try again.',
  device:
    'Signs this phone out on OpenAlgo too: it leaves Connected devices, and its live feed stops.',
  revokeFailed: (name: string) =>
    `Could not reach OpenAlgo to sign this phone out there. It will be signed out on this phone only; remove ${quoted(name)} on the OpenAlgo web's Connected devices page.`,
  anyway: 'Sign out on this phone',
} as const

export function SignOutScreen() {
  const s = useServices()
  const auth = useAuthControl()
  const signIn = useAuthState()
  const isDevice = signIn.method === 'device'
  const { c } = useTheme()
  const [deleteUserContent, setDelete] = useState(false)
  const trading = useTrading()
  const [busy, setBusy] = useState(false)
  const [backingUp, setBackingUp] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  /** The server could not be told: the user chose whether to sign out here only. */
  const [revokeFailed, setRevokeFailed] = useState(false)
  /** The revoke quietened this device's sign-in and the local sign-out has not happened. */
  const quiet = useRef(false)
  useEffect(
    () => () => {
      if (quiet.current) s.lifecycle.cancelSignOut()
    },
    [s],
  )

  /** `revoke`: a device's grant is ended at the server first (5 s), as the confirm does. */
  const run = async (revoke: boolean) => {
    setBusy(true)
    setError(null)
    try {
      if (isDevice && revoke) {
        quiet.current = true
        const r = await auth.revokeAtServer().catch((e: unknown) => {
          log.warn('account', 'the sign-out revoke failed', e)
          return 'unreachable' as const
        })
        if (r === 'unreachable') {
          setRevokeFailed(true)
          setBusy(false)
          return
        }
      }
      await signOut(s, trading, { deleteUserContent }, auth)
      quiet.current = false
    } catch (e) {
      log.warn('account', 'sign-out failed', e)
      setError(SIGN_OUT_COPY.failed)
      setBusy(false)
    }
  }

  const backup = async () => {
    setBackingUp(true)
    setError(null)
    setNote(null)
    try {
      const r = await backupNow(trading.watchlists, s.storage, undefined, trading.strategies)
      setNote(droppedNotice(r.dropped))
    } catch (e) {
      log.warn('account', 'backup before sign-out failed', e)
      setError(SIGN_OUT_COPY.backupFailed)
    } finally {
      setBackingUp(false)
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.body}>
      <ScreenHeader title={isDevice ? SIGN_IN_COPY.signOutDevice : 'Sign out'} />
      <Text>{SIGN_OUT_COPY.keeps}</Text>
      <Text>{isDevice ? SIGN_OUT_COPY.device : SIGN_OUT_COPY.notRevoked}</Text>
      <View style={styles.rowBetween}>
        <Text style={styles.fill}>{SIGN_OUT_COPY.deleteLabel}</Text>
        <Switch
          testID="sign-out-delete"
          accessibilityLabel={SIGN_OUT_COPY.deleteLabel}
          value={deleteUserContent}
          onValueChange={setDelete}
        />
      </View>
      <Button
        testID="signout-backup"
        title="Back up watchlists first"
        variant="secondary"
        loading={backingUp}
        onPress={() => void backup()}
      />
      {error ? <Text style={{ color: c.destructive }}>{error}</Text> : null}
      {note ? (
        <Text testID="signout-note" variant="caption" tone="muted">
          {note}
        </Text>
      ) : null}
      {revokeFailed ? (
        <>
          <Banner
            testID="signout-revoke-failed"
            tone="warning"
            text={SIGN_OUT_COPY.revokeFailed(deviceNameOf(signIn))}
          />
          <Button
            testID="signout-anyway"
            title={SIGN_OUT_COPY.anyway}
            variant="destructive"
            loading={busy}
            onPress={() => void run(false)}
          />
        </>
      ) : (
        <Button
          testID="sign-out-confirm"
          title="Sign out"
          variant="destructive"
          loading={busy}
          onPress={() => void run(true)}
        />
      )}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 16 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  fill: { flex: 1 },
})
