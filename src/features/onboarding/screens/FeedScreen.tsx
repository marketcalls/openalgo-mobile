// Onboarding steps 4 and 5 (design 7.1, device sign-in design 5.5): the live-feed address,
// discovery's or derived, and editable; its test with the access token; then the save, which
// hands the sign-in to the device kit. The token goes only to a host the user confirmed; a failed
// test saves polling, and a logged-out broker saves live with the broker message.
import { Redirect, useRouter } from 'expo-router'
import { useState } from 'react'
import { Platform, ScrollView, StyleSheet, View } from 'react-native'
import { useDeviceKit } from '~/core/auth/contract'
import { checkWsUrl, deriveWsUrl, sameHost } from '~/core/config/urlRules'
import { log } from '~/core/log/logger'
import { useSession } from '~/core/services/services'
import { Banner } from '~/ui/Banner'
import { Button } from '~/ui/Button'
import { Icon, type IconName } from '~/ui/Icon'
import { Text } from '~/ui/Text'
import { useTheme, withAlpha } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import { UrlField } from '../components/UrlField'
import { useOnboarding } from '../context'
import { COPY, DEVICE_COPY, urlErrorText, wsHostDiffers } from '../copy'
import { deviceFeedStep, type FeedStepResult, saveOnboarding } from '../flow'

type Tested = { url: string; result: FeedStepResult }

const outcomeOf = (r: FeedStepResult) => (r.mode === 'polling' ? 'polling' : (r.reason ?? 'live'))

// The address is data, so it sets in the mono face (Paper: Geist Mono; the platform mono stands in).
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

// The check glyph of the live-feed alert (the same symbol the v3 Icon set uses for a check).
const CHECK: IconName = { ios: 'checkmark', android: 'check' }

export function FeedScreen() {
  const { deps, draft } = useOnboarding()
  const kit = useDeviceKit()
  const router = useRouter()
  const { c, scheme } = useTheme()
  const roles = tokens.roles[scheme]
  const { server, signIn, existing } = draft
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

  // a sign-in another server issued never goes on with this one (nor its token to its feed)
  if (!server || !signIn || signIn.signIn.endpoints.origin !== server.url) {
    return <Redirect href="/server" />
  }
  const device = signIn.signIn
  const outcome = tested ? outcomeOf(tested.result) : null
  const viewOnly = !device.tokens.scopes.includes('write:orders')
  const loopback = !device.endpoints.websocket.reachableFromNetwork

  const run = async (url: string) => {
    setTesting(true)
    try {
      const result = await deviceFeedStep(url, device.tokens.accessToken, kit)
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
      setConfirm({ url: check.url, text: wsHostDiffers(check.host, server.host) })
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
          broker: signIn.broker ?? (t.result.mode === 'live' ? t.result.broker : null),
          wsUrl: t.url,
          feedMode: t.result.mode,
          httpWarningAcked: draft.httpAcked,
          signIn: device,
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
      {/* Paper "Live feed" (v3 board): the lead, the address field, then the Buttons block at 12. */}
      <Text style={[styles.lead, { color: roles.text2 }]}>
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
        style={[styles.field, { backgroundColor: roles.raised, color: roles.text }]}
      />
      {error ? <Text style={{ color: c.destructive }}>{error}</Text> : null}
      <View style={styles.actions}>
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
        {outcome === 'live' ? (
          <View
            testID="feed-live-box"
            style={[
              styles.alert,
              {
                backgroundColor: roles.profitSoft,
                borderColor: withAlpha(roles.profit, 0.4),
              },
            ]}
          >
            <View style={styles.alertIcon}>
              <Icon name={CHECK} size={16} color={roles.profit} />
            </View>
            <Text testID="feed-live" style={[styles.alertText, { color: roles.text }]}>
              {COPY.feedLive}
            </Text>
          </View>
        ) : null}
        {outcome === 'broker_logged_out' ? (
          <Banner testID="feed-broker" tone="warning" text={DEVICE_COPY.brokerLoggedOut} />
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
      </View>
    </ScrollView>
  )
}

// Paper "Live feed" (v3 board): 16 on every side, 16 between the lead, field and actions, 12
// between the buttons and the alert in the actions block.
const styles = StyleSheet.create({
  body: { padding: 16, gap: 16 },
  lead: { fontSize: 14, lineHeight: 20 },
  // the board's 48 at least; at a larger OS font scale the field grows with its text, never clips it
  field: {
    minHeight: 48,
    borderRadius: 6,
    paddingHorizontal: 12,
    fontFamily: MONO_FONT,
    fontSize: 16,
    lineHeight: 24,
  },
  actions: { gap: 12 },
  row: { flexDirection: 'row', gap: 12 },
  fill: { flex: 1 },
  alert: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 12,
    borderRadius: 6,
    borderWidth: 1,
  },
  alertIcon: { width: 16, height: 20, alignItems: 'center', justifyContent: 'center' },
  alertText: { flex: 1, fontSize: 14, lineHeight: 20 },
})
