// Server settings (design 7.2): the server address and the live-feed address. Each runs the
// onboarding check again, discovery included (device-only design 3); the profile id, watchlists
// and sign-in stay. A new address must offer device sign-in and take this phone's sign-in (device
// sign-in design 12.5), and the feed is tested with it. A summary of the link as it is heads the
// screen; Save waits for a changed address and asks before it moves the phone, and the feed test
// is the secondary action (UX review 2026-12-07).
import { useState } from 'react'
import { Platform, ScrollView, StyleSheet, View } from 'react-native'
import { useAuthControl, useDeviceKit } from '~/core/auth/contract'
import { productOf } from '~/core/capabilities/gates'
import { MIN_SERVER_VERSION } from '~/core/config/constants'
import { PRODUCT_NAMES, type ServerProduct, serverName } from '~/core/config/product'
import { profileProduct } from '~/core/config/profile'
import { checkWsUrl, normalizeServerUrl, sameHost } from '~/core/config/urlRules'
import { userMessage } from '~/core/http/errors'
import { log } from '~/core/log/logger'
import type { FeedState } from '~/core/realtime/types'
import { useConnection } from '~/core/services/connection'
import { defaultDeps } from '~/core/services/deps'
import { useServices } from '~/core/services/services'
import {
  COPY,
  desktopNotYetLines,
  serverErrorLines,
  serverStep,
  UrlField,
  urlErrorText,
  usingUrl,
  wsHostDiffers,
} from '~/features/onboarding'
import { Banner } from '~/ui/Banner'
import { Button } from '~/ui/Button'
import { confirm as ask } from '~/ui/confirm'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { ScreenHeader } from '../components/ScreenHeader'
import { applyFeed, applyServerUrl, feedModeOf } from '../serverChange'

export const MOVE_COPY = {
  notThisServer:
    'This address is a different OpenAlgo server, or it does not know this phone. Check the address.',
  noDeviceSignIn: `This address does not offer device sign-in (it is turned off there, or its OpenAlgo is older than ${MIN_SERVER_VERSION}). Use the address you signed in with.`,
  /** The same on OpenAlgo Desktop (owner 2026-11-30): web's floor means nothing there. */
  noDeviceSignInDesktop:
    'This address does not offer device sign-in (it is turned off there, or this OpenAlgo Desktop has none yet). Use the address you signed in with.',
  confirmTitle: (host: string) => `Change the server to ${host}?`,
  confirmBody:
    "The app checks the new address and moves this phone's sign-in there. Your watchlists stay.",
  confirmOk: 'Change server',
} as const

/** The live feed as it is now, in words. */
const FEED_NOW: Readonly<Record<FeedState, string>> = {
  idle: 'Not started',
  connecting: 'Connecting',
  authenticating: 'Signing in',
  live: 'Streaming',
  reconnecting: 'Reconnecting',
  polling: 'Polling: prices refresh every few seconds',
  broker_logged_out: 'Waiting for the broker login',
  stopped: 'Stopped',
}

const noDeviceSignIn = (product: ServerProduct) =>
  product === 'desktop' ? MOVE_COPY.noDeviceSignInDesktop : MOVE_COPY.noDeviceSignIn

/** An address below the floor (device-only design 4.2), then the native and Docker steps. */
export const tooOldLines = (version: string | null): string[] => [
  `${COPY.updateFloor}. ${version ? `This address runs OpenAlgo ${version}.` : 'This address does not say which OpenAlgo it runs.'}`,
  COPY.tooOldNative,
  COPY.tooOldDocker,
]

type MoveError = { testID: 'server-not-this' | 'server-no-device'; text: string }

export function ServerSettingsScreen() {
  const s = useServices()
  const auth = useAuthControl()
  const kit = useDeviceKit()
  const { c } = useTheme()
  const profile = s.profile.get()

  const [url, setUrl] = useState(profile.restOrigin)
  const [askAck, setAskAck] = useState(false)
  const [urlBusy, setUrlBusy] = useState(false)
  const [urlErrors, setUrlErrors] = useState<string[]>([])
  const [moveError, setMoveError] = useState<MoveError | null>(null)

  const [ws, setWs] = useState(profile.wsUrl ?? '')
  const [confirm, setConfirm] = useState<{ url: string; text: string } | null>(null)
  const [feedBusy, setFeedBusy] = useState(false)
  const [feedError, setFeedError] = useState<string | null>(null)
  const [feedResult, setFeedResult] = useState<'live' | 'polling' | null>(null)

  const urlCheck = normalizeServerUrl(url, { allowDevHosts: defaultDeps.allowDevHosts })
  // the address in use, written another way (a trailing slash), is no change
  const changed = urlCheck.ok
    ? urlCheck.url !== profile.restOrigin
    : url.trim() !== profile.restOrigin

  const saveUrl = async (acked: boolean) => {
    setUrlErrors([])
    setMoveError(null)
    if (!urlCheck.ok) {
      setUrlErrors([urlErrorText(urlCheck.reason)])
      return
    }
    const home = urlCheck.hostClass === 'home'
    if (urlCheck.scheme === 'http' && home && !acked && !profile.httpWarningAcked) {
      setAskAck(true)
      return
    }
    setAskAck(false)
    const go = await ask(
      MOVE_COPY.confirmTitle(urlCheck.host),
      MOVE_COPY.confirmBody,
      MOVE_COPY.confirmOk,
    )
    if (!go) return
    setUrlBusy(true)
    try {
      const r = await serverStep(url, { ...defaultDeps, kit })
      if (r.kind === 'ok') {
        const device = r.device
        if (device.kind === 'unknown') {
          // no usable answer: unreachable as today, or the ban copy (all traffic stops there)
          setUrlErrors(
            device.error.kind === 'IpBanned'
              ? [userMessage(device.error)]
              : serverErrorLines({ kind: 'unreachable' }, { home, ios: Platform.OS === 'ios' }),
          )
          return
        }
        const noDevice = noDeviceSignIn(productOf(r.caps))
        if (device.kind !== 'on') {
          setMoveError({ testID: 'server-no-device', text: noDevice })
          return
        }
        // this device's access token must work there
        const moved = await auth.moveTo(r.url)
        if (moved === 'not_this_server') {
          setMoveError({ testID: 'server-not-this', text: MOVE_COPY.notThisServer })
          return
        }
        if (moved === 'no_device_sign_in') {
          setMoveError({ testID: 'server-no-device', text: noDevice })
          return
        }
        if (moved === 'unreachable') {
          setUrlErrors(
            serverErrorLines({ kind: 'unreachable' }, { home, ios: Platform.OS === 'ios' }),
          )
          return
        }
        if (!profile.httpWarningAcked && urlCheck.scheme === 'http') {
          await s.profile.update({ httpWarningAcked: true })
        }
        await applyServerUrl(s, r.url, r.caps)
      } else if (r.kind === 'too_old') {
        setUrlErrors(tooOldLines(r.version))
      } else if (r.kind === 'desktop_not_yet') {
        setUrlErrors(desktopNotYetLines(r.url, r.version))
      } else {
        setUrlErrors(serverErrorLines(r, { home, ios: Platform.OS === 'ios' }))
      }
    } catch (e) {
      log.warn('account', 'server change failed', e)
      setUrlErrors([COPY.failed])
    } finally {
      setUrlBusy(false)
    }
  }

  const runFeed = async (target: string) => {
    setFeedBusy(true)
    setFeedResult(null)
    try {
      // with this phone's sign-in: the screen never holds a token
      const mode = feedModeOf(await auth.testFeed(target))
      await applyFeed(s, { wsUrl: target, mode, now: defaultDeps.now() })
      setFeedResult(mode)
    } catch (e) {
      log.warn('account', 'live feed test failed', e)
      setFeedError(COPY.failed)
    } finally {
      setFeedBusy(false)
    }
  }

  const testFeed = () => {
    setFeedError(null)
    const check = checkWsUrl(ws, { allowDevHosts: defaultDeps.allowDevHosts })
    if (!check.ok) {
      setFeedError(urlErrorText(check.reason))
      return
    }
    const rest = normalizeServerUrl(profile.restOrigin, { allowDevHosts: true })
    if (!sameHost(check.url, profile.restOrigin)) {
      const restHost = rest.ok ? rest.host : profile.restOrigin
      // the feed test carries this phone's sign-in (design 5.5 item 4)
      setConfirm({ url: check.url, text: wsHostDiffers(check.host, restHost) })
      return
    }
    void runFeed(check.url)
  }

  return (
    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      <ScreenHeader title="Server settings" />
      <Status />
      <Text variant="heading">Server address</Text>
      <UrlField
        testID="server-url"
        label="Server address"
        placeholder="https://algo.example.com"
        value={url}
        editable={!urlBusy}
        onChangeText={(next) => {
          setUrl(next)
          setAskAck(false)
          setUrlErrors([])
          setMoveError(null)
        }}
      />
      {urlCheck.ok && urlCheck.stripped ? (
        <Text variant="caption" tone="muted">
          {usingUrl(urlCheck.url)}
        </Text>
      ) : null}
      {urlErrors.map((line) => (
        <Text key={line} style={{ color: c.destructive }}>
          {line}
        </Text>
      ))}
      {moveError ? (
        <Text testID={moveError.testID} style={{ color: c.destructive }}>
          {moveError.text}
        </Text>
      ) : null}
      {askAck ? (
        <>
          <Banner tone="warning" text={COPY.httpWarning} />
          <Button testID="http-ack" title={COPY.httpAck} onPress={() => void saveUrl(true)} />
        </>
      ) : (
        <Button
          testID="server-save"
          title="Save server address"
          loading={urlBusy}
          disabled={!changed}
          onPress={() => void saveUrl(false)}
        />
      )}

      <Text variant="heading">Live feed</Text>
      <UrlField
        testID="feed-url"
        label="Live feed address"
        placeholder="wss://algo.example.com/ws"
        value={ws}
        editable={!feedBusy}
        onChangeText={(next) => {
          setWs(next)
          setConfirm(null)
          setFeedError(null)
          setFeedResult(null)
        }}
      />
      {feedError ? (
        <Text testID="feed-error" style={{ color: c.destructive }}>
          {feedError}
        </Text>
      ) : null}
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
                  const target = confirm.url
                  setConfirm(null)
                  void runFeed(target)
                }}
              />
            </View>
          </View>
        </>
      ) : (
        <Button
          testID="feed-test"
          title="Test live feed"
          variant="secondary"
          loading={feedBusy}
          onPress={testFeed}
        />
      )}
      {feedResult === 'live' ? <Text testID="feed-live">{COPY.feedLive}</Text> : null}
      {feedResult === 'polling' ? <Banner tone="warning" text={COPY.feedFailed} /> : null}
    </ScrollView>
  )
}

/** The link as it is: the server and its version, the live feed now, and the encryption. */
function Status() {
  const s = useServices()
  const conn = useConnection()
  const { c } = useTheme()
  const p = s.profile.get()
  const rest = normalizeServerUrl(p.restOrigin, { allowDevHosts: true })
  const host = rest.ok ? rest.host : p.restOrigin
  const product = profileProduct(p)
  const version = p.serverVersion
    ? serverName(product, p.serverVersion)
    : `${PRODUCT_NAMES[product]} version unknown`
  const rows = [
    { id: 'server', label: 'Server', value: `${host} · ${version}` },
    { id: 'feed', label: 'Live feed', value: FEED_NOW[conn.feed] },
    {
      id: 'transport',
      label: 'Connection',
      value: conn.transport === 'https' ? 'Encrypted (https)' : 'Not encrypted (http)',
    },
  ]
  return (
    <View testID="server-status" style={[styles.status, { borderColor: c.border }]}>
      {rows.map((r) => (
        <View key={r.id} style={styles.statusRow}>
          <Text variant="caption" tone="muted" style={styles.statusLabel}>
            {r.label}
          </Text>
          <Text testID={`server-status-${r.id}`} style={styles.fill}>
            {r.value}
          </Text>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 16 },
  status: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, padding: 12, gap: 8 },
  statusRow: { flexDirection: 'row', alignItems: 'baseline', gap: 12 },
  statusLabel: { width: 84 },
  row: { flexDirection: 'row', gap: 12 },
  fill: { flex: 1 },
})
