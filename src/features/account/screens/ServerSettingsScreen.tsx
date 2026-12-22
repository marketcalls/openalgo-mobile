// Server settings (design 7.2): the server address and the live-feed address. Each runs the
// onboarding check again, discovery included (device-only design 3); the profile id, watchlists
// and sign-in stay. A new address must offer device sign-in and take this phone's sign-in (device
// sign-in design 12.5), and the feed is tested with it. A summary of the link as it is heads the
// screen; Save waits for a changed address and asks before it moves the phone, and the feed test
// is the secondary action (UX review 2026-12-07).
// The v3 look: the boards "Server settings / Live dark" (a6ZL) and "Server settings / Live light"
// (a70R) in the Paper file "OpenAlgo Mobile v3" (page "PaO Account"), drawn by the AccountPage
// component (CaEY) at page "server" with Input (Ca1E) and Button (CaS), read 2026-12-22:
// - The header is the account sub-screens' (ScreenHeader.tsx). The body is on the surface, 16 dp
//   in, its parts 16 apart.
// - The summary is a panel: a 1 dp line in the line colour, radius 6, 12 dp in, its rows 8 apart
//   with no rule between them. A row is its key, 12 on a 20 dp line in text 3 in an 84 dp lane,
//   then 8 dp on its value, 14 on 20 in the text colour at the start; a long value wraps under
//   itself.
// - "Server address" and "Live feed" are the page's headings: 18 (600) on a 28 dp line in the text
//   colour with 8 dp of padding over them, so 24 dp sit over each heading's line. The heading, its
//   field and the "Using" note are 16 apart.
// - Each address field is Input at size 44, mono: the raised fill inside a 1 dp edge, radius 6,
//   11 dp in inside the edge, the address mono 14 on a 20 dp line in the text colour, the
//   placeholder in text 3 (UrlField's).
// - "Using {url}" is 12 on a 16 dp line in text 3.
// - Save server address is the primary Button and Test live feed the secondary one, each 16 under
//   what is over it. "Live feed works." is the page's body text, 16 on a 24 dp line in the text
//   colour, 16 under Test live feed.
// Departures, each to keep what the screen already promised:
// - Save server address is the app's primary Button (src/ui/Button), as in 0.5.1, drawn here only
//   so its word and spinner keep their test ids: 48 dp (the app's, where the board's is 44), radius
//   6, 15 dp in, the on-ink word 14 (500) on 20 on the ink, and its light tap. Disabled (the
//   address unchanged) it is the app's disabled button (buttonOffLook: the ink at 12% under its
//   word in text 3, 3.93:1 over the body in Live light and 3.92:1 in Live dark), where the board
//   fades the whole button to half (3.56:1 in Live light); while the check runs it is the app's
//   loading button, its spinner on the ink at half strength.
// - The address fields are at least 48 dp, where Input's box is 44, so an address grown by the OS
//   font is not clipped; a field that cannot be edited while its check runs keeps its colours at
//   full strength (Input's disabled state halves them), and no focus ring is drawn, as on the
//   onboarding fields.
// - The summary's key lane grows with the OS font (84 dp at 1.0, the board's), so a key keeps its
//   word on one line and the values stay in one lane.
// - The error lines (a URL error, the server's answer, the update and Desktop steps, a move
//   refused, a feed error) are 14 on a 20 dp line in the loss colour, 8 apart, where Input's error
//   line is 12 on 16: they run to several sentences of steps.
// - The board draws none of the warnings: the http warning, the other-host confirm and "Live feed
//   unavailable" are the kit's InlineAlert (Ca14) in the warning tone: the warning's soft ground
//   inside a 1 dp edge of the warning at 40%, radius 6, 12 dp in, the triangle in the warning
//   colour in a 16 by 20 lane, 8 dp from the words, 14 on 20 in the text colour, with the button
//   that answers it 12 under. "Live feed unavailable" sits where "Live feed works." does.
// - The alerts' triangle is the platform's glyph (src/ui/Icon), where InlineAlert draws the v3
//   icon set's.
// - Paper sets Mona Sans and Geist Mono, which the app does not bundle: the system face and the
//   platform mono stand in.
// If the boards differ, change this and ServerSettingsScreen.look.test.tsx.
import { useState } from 'react'
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native'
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
import { Button, buttonOffLook } from '~/ui/Button'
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

/** The address fields' and Save's least height: the app's 48 (the board's 44), at least 44. */
export const FIELD_MIN_HEIGHT = 48
export const SAVE_MIN_HEIGHT = 48
/** A summary key's lane at the OS font scale 1.0 (the board's). */
export const STATUS_KEY_WIDTH = 84

/** A summary key's lane at `fontScale`: the board's 84 dp, grown with the OS font. */
export const statusKeyWidth = (fontScale: number): number =>
  Math.ceil(STATUS_KEY_WIDTH * Math.max(1, fontScale))

/** The address is data, so it sets in the mono face (Paper: Geist Mono; the platform mono stands in). */
export const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

const ALERT: IconName = { ios: 'exclamationmark.triangle', android: 'warning' }

/** Server settings' colours for one look: literal copies of the boards' values. */
export type ServerSettingsLook = {
  /** The body's ground, behind the summary, the headings, the notes, the errors and "Live feed works.". */
  surface: string
  /** The address fields' fill. */
  raised: string
  /** The summary panel's edge. */
  line: string
  /** The address fields' edge. */
  edge: string
  /** The values, the headings, the addresses, "Live feed works." and the alerts' words. */
  text: string
  /** The summary's keys, the "Using" note and the fields' placeholder. */
  text3: string
  /** Save's plate. */
  ink: string
  /** Save's word and spinner. */
  onInk: string
  /** The error lines. */
  loss: string
  /** The warnings: their triangle and their edge. */
  warning: string
  /** The warnings: their ground. */
  warningSoft: string
}

// From the boards a6ZL and a70R (AccountPage, Input and Button) and the InlineAlert component (Ca14)
// of the Paper file "OpenAlgo Mobile v3", each look's roles of these names (the Foundations page's
// colour tokens, src/ui/v3-tokens.ts).
const SERVER_DARK: ServerSettingsLook = {
  surface: '#0a0a0a',
  raised: '#131313',
  line: '#1e1e1e',
  edge: '#636363',
  text: '#f3f3f3',
  text3: '#828282',
  ink: '#f3f3f3',
  onInk: '#0a0a0a',
  loss: '#ff5e5e',
  warning: '#f9c635',
  warningSoft: '#3a2c01',
}

const SERVER_LIGHT: ServerSettingsLook = {
  surface: '#ffffff',
  raised: '#f6f6f6',
  line: '#e3e3e3',
  edge: '#808080',
  text: '#0f0f0f',
  text3: '#6e6e6e',
  ink: '#0f0f0f',
  onInk: '#fcfcfc',
  loss: '#cd1622',
  warning: '#976200',
  warningSoft: '#fbeec9',
}

/** Server settings' colours for one look (Live light or Live dark). */
export function serverSettingsLook(scheme: Scheme): ServerSettingsLook {
  return scheme === 'dark' ? SERVER_DARK : SERVER_LIGHT
}

/**
 * Save server address: the app's primary Button (src/ui/Button). Live, the on-ink word on the ink;
 * disabled, the app's disabled button (buttonOffLook): the ink at 12% under its word in text 3.
 */
export function saveInk(
  scheme: Scheme,
  enabled: boolean,
): { plate: string; edge: string; ink: string } {
  const look = serverSettingsLook(scheme)
  if (enabled) return { plate: look.ink, edge: 'transparent', ink: look.onInk }
  const off = buttonOffLook(scheme)
  return { plate: withAlpha(look.ink, off.fillAlpha), edge: 'transparent', ink: off.label }
}

/** A warning InlineAlert's ground, edge, icon and words: the warning's soft ground, its 40% edge. */
export function alertInk(look: ServerSettingsLook): {
  ground: string
  edge: string
  icon: string
  text: string
} {
  return {
    ground: look.warningSoft,
    edge: withAlpha(look.warning, 0.4),
    icon: look.warning,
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
  const heading = [styles.heading, { color: look.text }]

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
        <Text testID="server-url-label" style={heading}>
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
          <Text testID="server-using" style={[styles.note, { color: look.text3 }]}>
            {usingUrl(urlCheck.url)}
          </Text>
        ) : null}
        {urlErrors.length > 0 || moveError ? (
          <View style={styles.errors}>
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
        ) : null}
        <View style={styles.actions}>
          {askAck ? (
            <>
              <InlineAlert testID="http-warning" text={COPY.httpWarning} look={look} />
              <Button testID="http-ack" title={COPY.httpAck} onPress={() => void saveUrl(true)} />
            </>
          ) : (
            <SaveButton
              scheme={scheme}
              enabled={changed}
              busy={urlBusy}
              onPress={() => void saveUrl(false)}
            />
          )}
        </View>
      </View>

      <View style={styles.block}>
        <Text testID="feed-url-label" style={heading}>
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
        <View style={styles.actions}>
          {confirm ? (
            <>
              <InlineAlert testID="feed-host-warning" text={confirm.text} look={look} />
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
        </View>
        {feedResult === 'live' ? (
          // the page's body text on the body: the box draws nothing, it only keeps its id
          <View testID="feed-live-box">
            <Text testID="feed-live" style={[styles.works, { color: look.text }]}>
              {COPY.feedLive}
            </Text>
          </View>
        ) : null}
        {feedResult === 'polling' ? (
          <InlineAlert testID="feed-polling" text={COPY.feedFailed} look={look} />
        ) : null}
      </View>
    </ScrollView>
  )
}

/**
 * Save server address: the app's primary Button (src/ui/Button), its look, metrics and light tap,
 * drawn here so its word and spinner keep their test ids. It waits for a changed address; while
 * the check runs it is the Button's loading look, its live colours at half strength.
 */
function SaveButton({
  scheme,
  enabled,
  busy,
  onPress,
}: {
  scheme: Scheme
  enabled: boolean
  busy: boolean
  onPress: () => void
}) {
  const inactive = !enabled || busy
  // a check under way is a press on a live Save: it keeps the live colours, as Button's loading
  const ink = saveInk(scheme, enabled || busy)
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
      style={[
        styles.save,
        { backgroundColor: ink.plate, borderColor: ink.edge },
        busy && styles.loading,
      ]}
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

/** The kit's InlineAlert in the warning tone: the soft ground inside its 40% edge, the triangle, the words. */
function InlineAlert({
  testID,
  text,
  look,
}: {
  testID: string
  text: string
  look: ServerSettingsLook
}) {
  const ink = alertInk(look)
  return (
    <View
      testID={testID}
      style={[styles.alert, { backgroundColor: ink.ground, borderColor: ink.edge }]}
    >
      <View style={styles.alertIcon}>
        <Icon testID={`${testID}-icon`} name={ALERT} size={16} color={ink.icon} />
      </View>
      <Text testID={`${testID}-text`} style={[styles.alertText, { color: ink.text }]}>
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
  const { fontScale } = useWindowDimensions()
  const look = serverSettingsLook(scheme)
  const key = statusKeyWidth(fontScale)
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
      {rows.map((r) => (
        <View key={r.id} testID={`server-status-row-${r.id}`} style={styles.statusRow}>
          <Text
            testID={`server-status-${r.id}-label`}
            style={[styles.statusLabel, { width: key, color: look.text3 }]}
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
  // the body on the surface, 16 dp in, its parts 16 apart
  body: { padding: 16, gap: 16 },
  // a block: the heading, the field, its note and errors, then its actions, 16 apart
  block: { gap: 16 },
  // the page's heading: 18 (600) on a 28 dp line, 8 dp of padding over it (24 over its line)
  heading: { fontSize: 18, lineHeight: 28, fontWeight: '600', paddingTop: 8 },
  // Input at size 44, mono: radius 6, 11 dp in inside the 1 dp edge, mono 14 on 20 (48 dp, see
  // the departure above)
  field: {
    minHeight: FIELD_MIN_HEIGHT,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 11,
    fontFamily: MONO_FONT,
    fontSize: 14,
    lineHeight: 20,
  },
  // the "Using" note: 12 on a 16 dp line
  note: { fontSize: 12, lineHeight: 16 },
  // the error lines, 8 apart: 14 on a 20 dp line (see the departure above)
  errors: { gap: 8 },
  error: { fontSize: 14, lineHeight: 20 },
  // a warning and the buttons that answer it, 12 apart
  actions: { gap: 12 },
  row: { flexDirection: 'row', gap: 12 },
  fill: { flex: 1 },
  // the app's primary Button (src/ui/Button): 48 dp, radius 6, 15 dp in inside its 1 dp edge
  save: {
    minHeight: SAVE_MIN_HEIGHT,
    borderRadius: 6,
    borderWidth: 1,
    paddingHorizontal: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveText: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  // the Button's loading look: its live colours at half strength
  loading: { opacity: 0.5 },
  // "Live feed works.": the page's body text, 16 on a 24 dp line
  works: { fontSize: 16, lineHeight: 24 },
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
  // the summary's panel: a 1 dp line, radius 6, 12 dp in, its rows 8 apart with no rule between
  status: { borderWidth: 1, borderRadius: 6, padding: 12, gap: 8 },
  // a row: the key in its lane, then the value 8 dp after it
  statusRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  // the key: 12 on a 20 dp line (its lane's width is set by the OS font, statusKeyWidth)
  statusLabel: { flexShrink: 0, fontSize: 12, lineHeight: 20 },
  // the value: 14 on 20 at the start, wrapping under itself in the rest of the row
  statusValue: { flex: 1, minWidth: 0, fontSize: 14, lineHeight: 20 },
})
