// Server settings (design 7.2): the server address and the live-feed address. Each runs the
// onboarding check again, discovery included (device-only design 3); the profile id, watchlists
// and sign-in stay. A new address must offer device sign-in and take this phone's sign-in (device
// sign-in design 12.5), and the feed is tested with it. A summary of the link as it is heads the
// screen; Save waits for a changed address and asks before it moves the phone, and the feed test
// is the secondary action (UX review 2026-12-07).
// The v3 look: the boards "Server settings / Live dark" (a6ZL) and "Server settings / Live light"
// (a70R) in the Paper file "OpenAlgo Mobile v3" (page "PaO Account", drawn by the AccountPage
// component, CaEY, page "server") could not be read when this was written: Paper did not answer for
// the file (it answered for the TV v3 file, a clone of the same Components page). So the screen
// follows the closest component specs, read from that Components page (Field Ca1O, Input Ca1E,
// Button CaS, InlineAlert Ca14, KeyValueList Ca27), and the address fields the onboarding boards
// "Connect to OpenAlgo" (a6M0 / a6M6) and "Live feed" (a6NG / a6O0) draw (ServerScreen.tsx and
// FeedScreen.tsx read them):
// - The header is the account sub-screens' (ScreenHeader.tsx). The body is on the surface, 16 dp
//   in, its three blocks (the summary, the server address, the live feed) 24 apart.
// - The summary is a KeyValueList at density 32 with wrapping values in the sans face: each key
//   14 on a 20 dp line in text 2, its value 14 on 20 in the text colour at the right, rows at least
//   32 dp, ruled off from each other by 1 dp in the grid colour. It sits in a panel: a 1 dp line in
//   the line colour, radius 8, 12 dp in at the sides and 4 at the top and bottom.
// - "Server address" and "Live feed" are Field's calm label: 14 (500) on a 20 dp line in the text
//   colour, 8 dp over the field; the field's note and errors sit 8 dp under it.
// - Each address field is the onboarding boards' address field: at least 48 dp, the raised fill
//   inside a 1 dp edge, radius 6, 12 dp in, the address mono 16 on 24 in the text colour, the
//   placeholder in text 3 (UrlField's).
// - "Using {url}" is Field's hint: 12 on a 16 dp line in text 2.
// - The actions sit 16 dp under the field's block, 12 apart. Save server address is the primary
//   Button: the on-ink word 14 (500) on 20 on the ink, radius 6; I understand and Continue are the
//   primary Button (src/ui/Button), Test live feed and Cancel the secondary one: the raised plate
//   inside a 1 dp line, the word in the text colour.
// - The http warning, the other-host confirm and "Live feed unavailable" are InlineAlerts in the
//   warning tone: the warning's soft ground inside a 1 dp edge of the warning at 40%, radius 6,
//   12 dp in, the triangle in the warning colour in a 16 by 20 lane, 8 dp from the words, 14 on 20
//   in the text colour. "Live feed works." is the same InlineAlert in the profit tone with its
//   check, as the onboarding "Live feed" board draws it.
// Departures, each to keep what the screen already promised:
// - A disabled Save server address (the address is unchanged) is the raised plate inside a 1 dp
//   line with its word in text 3 at full strength, where the Button spec fades the whole button to
//   half: the half-strength on-ink word on the half-strength ink is 3.56:1 in Live light, and the
//   app's Button (src/ui/Button) dims it to text 3 on a quarter of the ink in Live dark, 2.52:1. So
//   Save is drawn here with the Button's metrics (48 dp, the app's, where the spec's touch size is
//   44; radius 6, 15 dp in, 14 (500)) and its light tap, not with src/ui/Button, as the chart's add
//   interval sheet draws its Add. While it checks, it shows the app's spinner alone on the ink, at
//   full strength, as src/ui/Button's primary does, where the spec draws the spinner beside the
//   word.
// - The address fields are at least 48 dp rather than exactly, so an address grown by the OS font
//   is not clipped; a field that cannot be edited while its check runs keeps its colours at full
//   strength (Input's disabled state halves them), and no focus ring is drawn, as on the onboarding
//   fields.
// - The error lines (a URL error, the server's answer, the update and Desktop steps, a move
//   refused, a feed error) are 14 on a 20 dp line in the loss colour, where Field's error line is
//   12 on 16: they run to several sentences of steps, and stay as large as the alerts' words.
// - The summary's panel (its line, radius and insets) is the app's box in v3 values: no component
//   draws a bordered summary. Its keys stay on one line; a long value wraps under itself.
// - The alerts' triangle and check are the platform's glyphs (src/ui/Icon), where InlineAlert draws
//   the v3 icon set's.
// - Paper sets Mona Sans and Geist Mono, which the app does not bundle: the system face and the
//   platform mono stand in.
// If the boards differ, change this and ServerSettingsScreen.look.test.tsx.
import { useState } from 'react'
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useAuthControl, useDeviceKit } from '~/core/auth/contract'
import { productOf } from '~/core/capabilities/gates'
import { MIN_SERVER_VERSION } from '~/core/config/constants'
import { PRODUCT_NAMES, type ServerProduct, serverName } from '~/core/config/product'
import { profileProduct } from '~/core/config/profile'
import { checkWsUrl, normalizeServerUrl, sameHost } from '~/core/config/urlRules'
import { userMessage } from '~/core/http/errors'
import { log } from '~/core/log/logger'
import { tapLight } from '~/core/platform/haptics'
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
import { Button } from '~/ui/Button'
import { confirm as ask } from '~/ui/confirm'
import { Icon, type IconName } from '~/ui/Icon'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme, withAlpha } from '~/ui/theme'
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

/** The address fields' and Save's least height: the onboarding boards' 48, at least 44. */
export const FIELD_MIN_HEIGHT = 48
export const SAVE_MIN_HEIGHT = 48
/** A summary row's least height (KeyValueList's density 32). */
export const STATUS_ROW_MIN_HEIGHT = 32

/** The address is data, so it sets in the mono face (Paper: Geist Mono; the platform mono stands in). */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

const ALERT: IconName = { ios: 'exclamationmark.triangle', android: 'warning' }
const CHECK: IconName = { ios: 'checkmark', android: 'check' }

/** Server settings' colours for one look: literal copies of the specs' values. */
export type ServerSettingsLook = {
  /** The body's ground, behind the summary, the labels, the notes and the errors. */
  surface: string
  /** The address fields' fill, and a disabled Save's plate. */
  raised: string
  /** The summary panel's edge, and a disabled Save's edge. */
  line: string
  /** The rule between one summary row and the next. */
  grid: string
  /** The address fields' edge. */
  edge: string
  /** The values, the fields' labels, the addresses, and the alerts' words. */
  text: string
  /** The summary's keys, and the "Using" note. */
  text2: string
  /** The fields' placeholder, and a disabled Save's word. */
  text3: string
  /** Save's plate. */
  ink: string
  /** Save's word and spinner. */
  onInk: string
  /** The error lines. */
  loss: string
  /** "Live feed works.": its check and its edge. */
  profit: string
  /** "Live feed works.": its ground. */
  profitSoft: string
  /** The warnings: their triangle and their edge. */
  warning: string
  /** The warnings: their ground. */
  warningSoft: string
}

// From the components Field (Ca1O), Input (Ca1E), Button (CaS), InlineAlert (Ca14) and KeyValueList
// (Ca27) of the Paper file "OpenAlgo Mobile v3", each look's roles of these names (the Foundations
// page's colour tokens, src/ui/v3-tokens.ts).
const SERVER_DARK: ServerSettingsLook = {
  surface: '#0a0a0a',
  raised: '#131313',
  line: '#1e1e1e',
  grid: '#141414',
  edge: '#636363',
  text: '#f3f3f3',
  text2: '#ababab',
  text3: '#828282',
  ink: '#f3f3f3',
  onInk: '#0a0a0a',
  loss: '#ff5e5e',
  profit: '#3ddf7d',
  profitSoft: '#0a371b',
  warning: '#f9c635',
  warningSoft: '#3a2c01',
}

const SERVER_LIGHT: ServerSettingsLook = {
  surface: '#ffffff',
  raised: '#f6f6f6',
  line: '#e3e3e3',
  grid: '#f0f0f0',
  edge: '#808080',
  text: '#0f0f0f',
  text2: '#525252',
  text3: '#6e6e6e',
  ink: '#0f0f0f',
  onInk: '#fcfcfc',
  loss: '#cd1622',
  profit: '#007a34',
  profitSoft: '#dcf7e2',
  warning: '#976200',
  warningSoft: '#fbeec9',
}

/** Server settings' colours for one look (Live light or Live dark). */
export function serverSettingsLook(scheme: Scheme): ServerSettingsLook {
  return scheme === 'dark' ? SERVER_DARK : SERVER_LIGHT
}

/**
 * Save server address. The spec's primary button: the on-ink word on the ink. Disabled (see the
 * departure above): the raised plate inside the line, its word in text 3, each at full strength.
 */
export function saveInk(
  look: ServerSettingsLook,
  enabled: boolean,
): { plate: string; edge: string; ink: string } {
  return enabled
    ? { plate: look.ink, edge: 'transparent', ink: look.onInk }
    : { plate: look.raised, edge: look.line, ink: look.text3 }
}

export type AlertTone = 'warning' | 'profit'

/** An InlineAlert's ground, edge, icon and words: the tone's soft ground, its 40% edge. */
export function alertInk(
  look: ServerSettingsLook,
  tone: AlertTone,
): { ground: string; edge: string; icon: string; text: string } {
  const strong = tone === 'profit' ? look.profit : look.warning
  return {
    ground: tone === 'profit' ? look.profitSoft : look.warningSoft,
    edge: withAlpha(strong, 0.4),
    icon: strong,
    text: look.text,
  }
}

export function ServerSettingsScreen() {
  const s = useServices()
  const auth = useAuthControl()
  const kit = useDeviceKit()
  const { scheme } = useTheme()
  const look = serverSettingsLook(scheme)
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

  const field = [
    styles.field,
    { backgroundColor: look.raised, borderColor: look.edge, color: look.text },
  ]
  const error = [styles.error, { color: look.loss }]

  return (
    <ScrollView
      testID="server-settings"
      style={{ backgroundColor: look.surface }}
      contentContainerStyle={styles.body}
      keyboardShouldPersistTaps="handled"
    >
      <ScreenHeader title="Server settings" />
      <Status />
      <View style={styles.block}>
        <View style={styles.fieldGroup}>
          <Text testID="server-url-label" style={[styles.label, { color: look.text }]}>
            Server address
          </Text>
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
            style={field}
          />
          {urlCheck.ok && urlCheck.stripped ? (
            <Text testID="server-using" style={[styles.note, { color: look.text2 }]}>
              {usingUrl(urlCheck.url)}
            </Text>
          ) : null}
          {urlErrors.map((line) => (
            <Text key={line} testID="server-error" style={error}>
              {line}
            </Text>
          ))}
          {moveError ? (
            <Text testID={moveError.testID} style={error}>
              {moveError.text}
            </Text>
          ) : null}
        </View>
        <View style={styles.actions}>
          {askAck ? (
            <>
              <InlineAlert
                testID="http-warning"
                tone="warning"
                text={COPY.httpWarning}
                look={look}
              />
              <Button testID="http-ack" title={COPY.httpAck} onPress={() => void saveUrl(true)} />
            </>
          ) : (
            <SaveButton
              look={look}
              enabled={changed}
              busy={urlBusy}
              onPress={() => void saveUrl(false)}
            />
          )}
        </View>
      </View>

      <View style={styles.block}>
        <View style={styles.fieldGroup}>
          <Text testID="feed-url-label" style={[styles.label, { color: look.text }]}>
            Live feed
          </Text>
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
            style={field}
          />
          {feedError ? (
            <Text testID="feed-error" style={error}>
              {feedError}
            </Text>
          ) : null}
        </View>
        <View style={styles.actions}>
          {confirm ? (
            <>
              <InlineAlert
                testID="feed-host-warning"
                tone="warning"
                text={confirm.text}
                look={look}
              />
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
          {feedResult === 'live' ? (
            <InlineAlert
              testID="feed-live-box"
              textTestID="feed-live"
              tone="profit"
              text={COPY.feedLive}
              look={look}
            />
          ) : null}
          {feedResult === 'polling' ? (
            <InlineAlert testID="feed-polling" tone="warning" text={COPY.feedFailed} look={look} />
          ) : null}
        </View>
      </View>
    </ScrollView>
  )
}

/**
 * Save server address: the primary Button's metrics and light tap, drawn here so a disabled Save
 * keeps its word readable (see the departure above). It waits for a changed address.
 */
function SaveButton({
  look,
  enabled,
  busy,
  onPress,
}: {
  look: ServerSettingsLook
  enabled: boolean
  busy: boolean
  onPress: () => void
}) {
  const inactive = !enabled || busy
  // a check under way is a press on a live Save: it keeps the ink
  const ink = saveInk(look, enabled || busy)
  return (
    <Pressable
      testID="server-save"
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy }}
      disabled={inactive}
      onPress={() => {
        if (inactive) return
        tapLight()
        onPress()
      }}
      style={[styles.save, { backgroundColor: ink.plate, borderColor: ink.edge }]}
    >
      {busy ? (
        <ActivityIndicator testID="server-save-spinner" color={ink.ink} />
      ) : (
        <Text testID="server-save-label" style={[styles.saveText, { color: ink.ink }]}>
          Save server address
        </Text>
      )}
    </Pressable>
  )
}

/** The kit's InlineAlert: the tone's soft ground inside its 40% edge, its glyph, the words. */
function InlineAlert({
  testID,
  textTestID,
  tone,
  text,
  look,
}: {
  testID: string
  textTestID?: string
  tone: AlertTone
  text: string
  look: ServerSettingsLook
}) {
  const ink = alertInk(look, tone)
  return (
    <View
      testID={testID}
      style={[styles.alert, { backgroundColor: ink.ground, borderColor: ink.edge }]}
    >
      <View style={styles.alertIcon}>
        <Icon
          testID={`${testID}-icon`}
          name={tone === 'profit' ? CHECK : ALERT}
          size={16}
          color={ink.icon}
        />
      </View>
      <Text testID={textTestID ?? `${testID}-text`} style={[styles.alertText, { color: ink.text }]}>
        {text}
      </Text>
    </View>
  )
}

/** The link as it is: the server and its version, the live feed now, and the encryption. */
function Status() {
  const s = useServices()
  const conn = useConnection()
  const { scheme } = useTheme()
  const look = serverSettingsLook(scheme)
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
    <View testID="server-status" style={[styles.status, { borderColor: look.line }]}>
      {rows.map((r, i) => (
        <View
          key={r.id}
          testID={`server-status-row-${r.id}`}
          style={[
            styles.statusRow,
            {
              borderBottomColor: look.grid,
              borderBottomWidth: i < rows.length - 1 ? 1 : 0,
            },
          ]}
        >
          <Text
            testID={`server-status-${r.id}-label`}
            style={[styles.statusLabel, { color: look.text2 }]}
          >
            {r.label}
          </Text>
          <Text testID={`server-status-${r.id}`} style={[styles.statusValue, { color: look.text }]}>
            {r.value}
          </Text>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  // the body on the surface, 16 dp in, its blocks 24 apart
  body: { padding: 16, gap: 24 },
  // a block: the field's group, then its actions 16 under it
  block: { gap: 16 },
  // Field (calm): the label 8 dp over the field, the note and errors 8 under it
  fieldGroup: { gap: 8 },
  // Field's calm label: 14 on a 20 dp line, 500
  label: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  // the onboarding boards' address field: 48 dp, radius 6, 12 dp in, 1 dp edge, mono 16 on 24
  field: {
    minHeight: FIELD_MIN_HEIGHT,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 12,
    fontFamily: MONO_FONT,
    fontSize: 16,
    lineHeight: 24,
  },
  // Field's hint: 12 on a 16 dp line
  note: { fontSize: 12, lineHeight: 16 },
  // an error line: 14 on a 20 dp line (see the departure above)
  error: { fontSize: 14, lineHeight: 20 },
  // the actions, 12 apart
  actions: { gap: 12 },
  row: { flexDirection: 'row', gap: 12 },
  fill: { flex: 1 },
  // the primary Button's metrics: 48 dp, radius 6, 15 dp in inside its 1 dp edge
  save: {
    minHeight: SAVE_MIN_HEIGHT,
    borderRadius: 6,
    borderWidth: 1,
    paddingHorizontal: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveText: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  // InlineAlert: 12 dp in, radius 6, a 1 dp edge, the glyph in a 16 by 20 lane 8 from the words
  alert: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 12,
    borderRadius: 6,
    borderWidth: 1,
  },
  alertIcon: { minWidth: 16, minHeight: 20, alignItems: 'center', justifyContent: 'center' },
  alertText: { flex: 1, fontSize: 14, lineHeight: 20 },
  // the summary's panel: a 1 dp line, radius 8, 12 dp in at the sides, 4 at the top and bottom
  status: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 4 },
  // KeyValueList (density 32, wrapping): the key at the left, the value at the right, 16 apart
  statusRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 16,
    minHeight: STATUS_ROW_MIN_HEIGHT,
    paddingVertical: 6,
  },
  statusLabel: { flexShrink: 0, fontSize: 14, lineHeight: 20 },
  statusValue: { flex: 1, minWidth: 0, fontSize: 14, lineHeight: 20, textAlign: 'right' },
})
