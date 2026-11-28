// Onboarding steps 4 and 5 (design 7.1): the live-feed address, derived and editable, its test,
// then the save. The key goes only to a host the user confirmed; a failed test saves polling,
// and a logged-out broker saves live with the broker message. After a device sign-in (device
// sign-in design 5.5) the address defaults to discovery's, the test authenticates with the access
// token, and the save hands the sign-in to the device kit.
import { Redirect, useRouter } from 'expo-router'
import { useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { useDeviceKit } from '~/core/auth/contract'
import { checkWsUrl, deriveWsUrl, sameHost } from '~/core/config/urlRules'
import { log } from '~/core/log/logger'
import { useSession } from '~/core/services/services'
import { Banner } from '~/ui/Banner'
import { Button } from '~/ui/Button'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { UrlField } from '../components/UrlField'
import { useOnboarding } from '../context'
import { COPY, DEVICE_COPY, urlErrorText, wsHostDiffers, wsHostDiffersDevice } from '../copy'
import { deviceFeedStep, type FeedStepResult, feedStep, saveOnboarding } from '../flow'

type Tested = { url: string; result: FeedStepResult }

const outcomeOf = (r: FeedStepResult) => (r.mode === 'polling' ? 'polling' : (r.reason ?? 'live'))

export function FeedScreen() {
  const { deps, draft } = useOnboarding()
  const kit = useDeviceKit()
  const router = useRouter()
  const { c } = useTheme()
  const { server, key, signIn, existing } = draft
  const [input, setInput] = useState(() => {
    if (!server) return ''
    const kept = existing?.restOrigin === server.url ? existing.wsUrl : null
    // discovery's address passed the app's URL rules and carries the server's real port
    const discovered = signIn?.signIn.endpoints.websocket.url ?? null
    return discovered ?? kept ?? deriveWsUrl(server.url) ?? ''
  })
  const [confirm, setConfirm] = useState<{ url: string; text: string } | null>(null)
  const [confirmedUrl, setConfirmedUrl] = useState<string | null>(null)
  const [testing, setTesting] = useState(false)
  const [tested, setTested] = useState<Tested | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const device = signIn?.signIn
  // the credential the test and the save use: the device sign-in, or the checked key
  const credential = signIn
    ? { kind: 'device' as const, broker: signIn.broker, signIn: signIn.signIn }
    : key
      ? { kind: 'key' as const, broker: key.broker, key: key.key }
      : null
  if (!server || !credential) return <Redirect href="/server" />
  const outcome = tested ? outcomeOf(tested.result) : null
  const viewOnly = device ? !device.tokens.scopes.includes('write:orders') : false
  const loopback = device ? !device.endpoints.websocket.reachableFromNetwork : false

  const run = async (url: string) => {
    setTesting(true)
    try {
      const result =
        credential.kind === 'device'
          ? await deviceFeedStep(url, credential.signIn.tokens.accessToken, kit)
          : await feedStep(url, credential.key, { WebSocketImpl: deps.WebSocketImpl })
      setTested({ url, result })
    } catch {
      log.warn('onboarding', 'the live-feed test failed')
      setTested({ url, result: { mode: 'polling', reason: 'closed' } })
    } finally {
      setTesting(false)
    }
  }

  const test = () => {
    setError(null)
    const check = checkWsUrl(input, { allowDevHosts: deps.allowDevHosts })
    if (!check.ok) {
      setError(urlErrorText(check.reason))
      return
    }
    if (!sameHost(check.url, server.url) && confirmedUrl !== check.url) {
      const differs = device ? wsHostDiffersDevice : wsHostDiffers
      setConfirm({ url: check.url, text: differs(check.host, server.host) })
      return
    }
    void run(check.url)
  }

  const save = async (t: Tested) => {
    setSaving(true)
    try {
      const profile = await saveOnboarding(
        {
          url: server.url,
          caps: server.caps,
          broker: credential.broker ?? (t.result.mode === 'live' ? t.result.broker : null),
          wsUrl: t.url,
          feedMode: t.result.mode,
          httpWarningAcked: draft.httpAcked,
          ...(credential.kind === 'device'
            ? { signIn: credential.signIn }
            : { key: credential.key }),
        },
        { ...deps, kit },
      )
      useSession.getState().set({ status: 'ready', profileId: profile.id })
    } catch (e) {
      log.warn('onboarding', 'could not save the server', e)
      setError(COPY.saveFailed)
      setSaving(false)
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      <Text tone="muted">
        The live feed streams prices. Test it once; without it, prices refresh every few seconds.
      </Text>
      {viewOnly ? (
        <Banner testID="device-viewonly-note" tone="warning" text={DEVICE_COPY.viewOnly} />
      ) : null}
      {loopback ? <Text testID="feed-ws-hint">{DEVICE_COPY.wsLoopback}</Text> : null}
      <UrlField
        testID="feed-url"
        label="Live feed address"
        placeholder="wss://algo.example.com/ws"
        value={input}
        editable={!testing && !saving}
        onChangeText={(next) => {
          setInput(next)
          setConfirm(null)
          setTested(null)
          setError(null)
        }}
      />
      {error ? <Text style={{ color: c.destructive }}>{error}</Text> : null}
      {confirm ? (
        <>
          <Banner tone="warning" text={confirm.text} />
          <View style={styles.row}>
            <View style={styles.fill}>
              <Button
                testID="feed-host-cancel"
                title="Cancel"
                variant="secondary"
                onPress={() => setConfirm(null)}
              />
            </View>
            <View style={styles.fill}>
              <Button
                testID="feed-host-continue"
                title="Continue"
                onPress={() => {
                  setConfirmedUrl(confirm.url)
                  setConfirm(null)
                  void run(confirm.url)
                }}
              />
            </View>
          </View>
        </>
      ) : (
        <Button
          testID="feed-test"
          title="Test live feed"
          variant={tested ? 'secondary' : 'primary'}
          loading={testing}
          disabled={saving}
          onPress={test}
        />
      )}
      {outcome === 'live' ? <Text testID="feed-live">{COPY.feedLive}</Text> : null}
      {outcome === 'broker_logged_out' ? (
        <Banner
          testID="feed-broker"
          tone="warning"
          text={device ? DEVICE_COPY.brokerLoggedOut : COPY.brokerLoggedOut}
        />
      ) : null}
      {outcome === 'polling' ? (
        <>
          <Banner tone="warning" text={COPY.feedFailed} />
          <Button
            testID="feed-help"
            title={COPY.setupHelp}
            variant="secondary"
            onPress={() => router.push('/help')}
          />
        </>
      ) : null}
      {tested && !testing ? (
        <Button
          testID="onboarding-save"
          title="Save"
          loading={saving}
          onPress={() => void save(tested)}
        />
      ) : null}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 16 },
  row: { flexDirection: 'row', gap: 12 },
  fill: { flex: 1 },
})
