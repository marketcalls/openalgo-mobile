// Onboarding's "Sign in with this device" (device sign-in design 5.2 to 5.5): the code panel, then
// the broker check with the new token (funds and ping), then the live-feed step. The approved
// sign-in goes into the draft only once it is checked; one dropped before the save is revoked.
// Cancel, the header's back and Android's back end the poll at once. A code endpoint gone since
// discovery runs the server step again (device-only design 3), which says where to go now.
import { Redirect, useRouter } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { type DeviceEndpoints, type DeviceSignIn, useDeviceKit } from '~/core/auth/contract'
import { classifyHost } from '~/core/config/urlRules'
import { ApiError, userMessage } from '~/core/http/errors'
import { log } from '~/core/log/logger'
import { Banner } from '~/ui/Banner'
import { Button } from '~/ui/Button'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import { DeviceCodePanel } from '../components/DeviceCodePanel'
import { type Draft, useOnboarding } from '../context'
import { COPY, DEVICE_COPY } from '../copy'
import { useServerSubmit } from '../useServerSubmit'

type After =
  | { kind: 'checking' }
  | { kind: 'logged_out' }
  | { kind: 'error'; text: string; retry: boolean }

type Server = NonNullable<Draft['server']>

/** The code endpoint went away: the server step runs again, and says so if it stays here. */
type Gone = { kind: 'checking' } | { kind: 'still_on' } | { kind: 'failed' }

export function DeviceScreen() {
  const { draft, update } = useOnboarding()
  const kit = useDeviceKit()
  const router = useRouter()
  const { c, scheme } = useTheme()
  const roles = tokens.roles[scheme]
  const [approved, setApproved] = useState<DeviceSignIn | null>(null)
  const [after, setAfter] = useState<After>({ kind: 'checking' })
  const [gone, setGone] = useState<Gone | null>(null)
  // a new panel (a new code) after "Try again" on a gone code
  const [panel, setPanel] = useState(0)
  const recheck = useServerSubmit()
  // An approval not yet in the draft: leaving the screen ends it on the server, best effort.
  const unsaved = useRef<DeviceSignIn | null>(null)
  // False once the screen is gone: a check that answers after that changes nothing and goes
  // nowhere (the router is global, so a late replace would still navigate).
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
      const s = unsaved.current
      unsaved.current = null
      if (!s) return
      kit.revoke(s.endpoints, s.tokens.refreshToken).catch(() => {
        log.warn('onboarding', 'could not revoke an unused sign-in')
      })
    }
  }, [kit])

  // While a gone code's server step moves on (to /device-off, say) the draft already holds the new
  // answer: the screen keeps the server it was showing until it is replaced.
  const kept = useRef<{ server: Server; endpoints: DeviceEndpoints } | null>(null)
  const ready =
    draft.server?.device.kind === 'on'
      ? { server: draft.server, endpoints: draft.server.device.endpoints }
      : null
  if (ready) kept.current = ready
  const at = ready ?? (gone ? kept.current : null)
  if (!at) return <Redirect href="/server" />
  const { server, endpoints } = at

  const toServer = () => router.dismissTo('/server')

  // Discovery is read again: a server whose device sign-in is now off goes to /device-off; one
  // that still says it is on but has no code endpoint is told so here, and never re-entered in a
  // loop. The screen is replaced, so its back still leads to the server step.
  const goneAgain = async () => {
    setGone({ kind: 'checking' })
    const r = await recheck.submit(
      server.url,
      { host: server.host, home: classifyHost(server.host) === 'home' },
      { nav: 'replace', here: '/device' },
    )
    if (!live.current) return
    if (r?.kind === 'ok' && r.device.kind === 'on') setGone({ kind: 'still_on' })
    else setGone({ kind: 'failed' })
  }

  const check = async (s: DeviceSignIn) => {
    setAfter({ kind: 'checking' })
    try {
      // the tokens go back only to the server that issued them
      const r = await kit.check(s.endpoints.origin, s.tokens)
      // left while it ran: the sign-in was revoked on the way out
      if (!live.current) return
      if (r.kind === 'error') {
        const banned = r.error instanceof ApiError && r.error.kind === 'IpBanned'
        const text = r.error instanceof ApiError ? userMessage(r.error) : COPY.failed
        setAfter({ kind: 'error', text, retry: !banned })
        return
      }
      update({ signIn: { signIn: s, broker: r.broker, brokerSession: r.brokerSession } })
      unsaved.current = null
      if (r.brokerSession === 'logged_out') setAfter({ kind: 'logged_out' })
      else router.replace('/feed')
    } catch {
      if (!live.current) return
      log.warn('onboarding', 'the sign-in check failed')
      setAfter({ kind: 'error', text: COPY.failed, retry: true })
    }
  }

  return (
    <ScrollView
      testID="device-screen"
      style={[styles.screen, { backgroundColor: roles.surface }]}
      contentContainerStyle={styles.body}
    >
      {approved ? (
        <View style={styles.after}>
          {after.kind === 'checking' ? (
            <Text testID="device-status" style={styles.center}>
              {DEVICE_COPY.checking}
            </Text>
          ) : null}
          {after.kind === 'logged_out' ? (
            <>
              <Banner testID="device-broker" tone="warning" text={DEVICE_COPY.brokerLoggedOut} />
              <Button
                testID="device-continue"
                title={DEVICE_COPY.continue}
                onPress={() => router.replace('/feed')}
              />
            </>
          ) : null}
          {after.kind === 'error' ? (
            <>
              <Text testID="device-error" style={{ color: c.destructive }}>
                {after.text}
              </Text>
              {after.retry ? (
                <Button
                  testID="device-retry"
                  title={DEVICE_COPY.tryAgain}
                  onPress={() => void check(approved)}
                />
              ) : null}
              <Button
                testID="device-cancel"
                title={DEVICE_COPY.cancel}
                variant="secondary"
                onPress={toServer}
              />
            </>
          ) : null}
        </View>
      ) : gone ? (
        <View style={styles.after}>
          {gone.kind === 'checking' ? (
            <Text testID="device-status" style={styles.center}>
              {DEVICE_COPY.recheck}
            </Text>
          ) : null}
          {gone.kind === 'still_on' ? (
            <Text testID="device-error" style={{ color: c.destructive }}>
              {DEVICE_COPY.gone}
            </Text>
          ) : null}
          {recheck.errors.map((line) => (
            <Text key={line} testID="device-error" style={{ color: c.destructive }}>
              {line}
            </Text>
          ))}
          {gone.kind === 'checking' ? null : (
            <Button
              testID="device-retry"
              title={DEVICE_COPY.tryAgain}
              onPress={() => {
                setGone(null)
                setPanel((n) => n + 1)
              }}
            />
          )}
          <Button
            testID="device-cancel"
            title={DEVICE_COPY.cancel}
            variant="secondary"
            onPress={toServer}
          />
        </View>
      ) : (
        <DeviceCodePanel
          key={panel}
          kit={kit}
          endpoints={endpoints}
          onApproved={(s) => {
            unsaved.current = s
            setApproved(s)
            void check(s)
          }}
          onCancel={toServer}
          onGone={() => void goneAgain()}
        />
      )}
    </ScrollView>
  )
}

// Paper "Sign in" (v3 board, Live light a6LJ and Live dark a6LE): the screen is the look's surface,
// the body keeps 16 on every side and 16 between its blocks.
const styles = StyleSheet.create({
  screen: { flex: 1 },
  body: { padding: 16, gap: 16 },
  after: { gap: 16 },
  center: { textAlign: 'center' },
})
