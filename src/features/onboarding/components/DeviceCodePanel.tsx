// "Sign in with this device" (device sign-in design 5.2 to 5.5, the states of section 6): one code
// request on mount, the code large, one tap to the approval page in a Custom Tab, the QR, then the
// poll until the trader decides. An approval without both required permissions is revoked at once
// and never handed on. Onboarding's /device shows it.
//
// The user code, the device code, the approval link and the tokens are never logged, stored or
// put in a route: they live in this component's state until `onApproved` takes the sign-in.
//
// The v3 look is the component "DeviceCodeBody" (CaEC) on the boards "Sign in / Live dark" (a6LE)
// and "Sign in / Live light" (a6LJ), with its states "Getting a code" (a6O8) and "Still trying"
// (a6OD), in the Paper file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3), page "PaJ Sign in".
// The blocks sit 16 apart on the screen's surface (DeviceScreen gives the 16 around them): the
// intro 16/24 in the text colour, the permissions 14/20 in text 2; the code panel on the canvas
// ground inside a 1 dp line, 20 by 16 in, its "Your code" caps 12/16 medium in text 3, the code in
// the mono face 30/40 semibold, and the hint 12/16 in text 2; the primary (ink) button; the QR
// tile, white inside a 1 dp light line, round 8, over its 12/16 caption in text 2; the "Or open"
// line 12/16 in text 2 with the address in the mono face and the text colour; then the status
// over a 1 dp rule, 12 below it: a 16 dp spinner and the status 14/20 in text 2 (the warning
// colour while polls fail), the expiry mono 12/16 in text 3. Errors are 14/20 in the loss red, the
// expired line 16/24 in the text colour, and Cancel a bare 14/20 semibold word, 44 tall.
// Departures and what the boards do not say:
// - The buttons keep the app Button's 48 dp minimum (the tap-target rule), where the board's are 44.
// - "Try again" while a 429's wait runs: no board draws it, and the Button component fades the
//   whole button to half (3.6:1 in Live light). It is the raised plate inside the line, its word in
//   text 3, each at full strength; enabled it is the primary button.
// - The start errors and the poll failures have no board: they take the component's error line.
// - The status and the expiry share a line while the status keeps at least 160 dp; past that (a
//   narrow phone, a large font) the expiry wraps under it, where the board squeezes the status.
// - The spinner is the platform's, scaled to 16 dp: the app has no SVG module for the board's arc
//   and its faint ring. The QR tile is the app's 200 dp QR, whose white quiet zone stands in for
//   the tile's 16 dp padding; the board's 168 dp module field is a placeholder.
// - The QR caption is at most 260 wide (the board's 260), so a narrow phone still fits it.
// - "Getting a code" draws the board's two Skeleton blocks here (44 tall, the full width, round 4,
//   raised): src/ui/Skeleton is not yet v3 (round 8, 16 in from each side). Its test id and its
//   "Loading" label are kept.
// - Paper sets Geist and Geist Mono, which the app does not bundle: the platform's sans and mono
//   stand in, and the caps caption's 90% font stretch is not drawn (React Native has none).
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { ActivityIndicator, AppState, Platform, Pressable, StyleSheet, View } from 'react-native'
import {
  type DeviceAuthorization,
  type DeviceEndpoints,
  type DeviceKit,
  type DeviceScope,
  type DeviceSignIn,
  REQUIRED_SCOPES,
  type StartResult,
} from '~/core/auth/contract'
import { userMessage } from '~/core/http/errors'
import type { SetTimer } from '~/core/http/scheduler'
import { log } from '~/core/log/logger'
import { tapLight } from '~/core/platform/haptics'
import { Button } from '~/ui/Button'
import { QrCode } from '~/ui/QrCode'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import {
  DEVICE_COPY,
  deviceLinkLine,
  deviceScopesLine,
  expiresInText,
  pollFailedText,
  scopesMissingText,
  startErrorText,
} from '../copy'
import { type PollStatus, startDevicePoll } from '../devicePoll'

const TAG = 'device-sign-in'
export const DEVICE_QR_SIZE = 200
const CODE_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })
/** The board's spinner; the platform's small indicator is 20, so it is drawn at 0.8. */
const SPINNER_SIZE = 16
const SPINNER_SCALE = SPINNER_SIZE / 20

/** The device code panel's colours for one look: literal copies of the board's values. */
export type DeviceCodePanelLook = {
  /** The screen's ground, behind every bare line (DeviceScreen draws it). */
  surface: string
  /** The code panel's ground. */
  canvas: string
  /** The loading blocks; a waiting "Try again"'s plate. */
  raised: string
  /** The code panel's edge, the rule over the status; a waiting "Try again"'s edge. */
  line: string
  /** The intro, the code, the approval address, the expired line and Cancel. */
  text: string
  /** The permissions, the hint, the QR caption, the "Or open" line and the status. */
  text2: string
  /** "Your code", the expiry; a waiting "Try again"'s word. */
  text3: string
  /** An enabled "Try again"'s plate. */
  ink: string
  /** An enabled "Try again"'s word. */
  onInk: string
  /** The error lines. */
  loss: string
  /** The status and its spinner while polls fail. */
  warning: string
  /** The QR tile's ground: white in both looks (a scanner needs it). */
  qrGround: string
  /** The QR tile's edge: the light line in both looks. */
  qrEdge: string
}

// Read from the Paper file "OpenAlgo Mobile v3": board "Sign in / Live light" (a6LJ; body a6LM)
// and "Sign in / Live dark" (a6LE; body a6LH), with "Still trying" (a6OD; status a6OG.s) and
// "Getting a code" (a6O8; a6OB.e), and the components QrTile (CcAR), Skeleton (Ca10) and Button
// (CaS).
const DEVICE_CODE_PANEL_LIGHT: DeviceCodePanelLook = {
  surface: '#ffffff',
  canvas: '#f5f5f5',
  raised: '#f6f6f6',
  line: '#e3e3e3',
  text: '#0f0f0f',
  text2: '#525252',
  text3: '#6e6e6e',
  ink: '#0f0f0f',
  onInk: '#fcfcfc',
  loss: '#cd1622',
  warning: '#976200',
  qrGround: '#ffffff',
  qrEdge: '#e3e3e3',
}

const DEVICE_CODE_PANEL_DARK: DeviceCodePanelLook = {
  surface: '#0a0a0a',
  canvas: '#040404',
  raised: '#131313',
  line: '#1e1e1e',
  text: '#f3f3f3',
  text2: '#ababab',
  text3: '#828282',
  ink: '#f3f3f3',
  onInk: '#0a0a0a',
  loss: '#ff5e5e',
  warning: '#f9c635',
  qrGround: '#ffffff',
  qrEdge: '#e3e3e3',
}

/** The device code panel's colours for one look (Live light or Live dark). */
export function deviceCodePanelLook(scheme: Scheme): DeviceCodePanelLook {
  return scheme === 'dark' ? DEVICE_CODE_PANEL_DARK : DEVICE_CODE_PANEL_LIGHT
}

/** The status and its spinner: text 2 while waiting, the warning colour while polls fail. */
export const statusInk = (look: DeviceCodePanelLook, retrying: boolean) =>
  retrying ? look.warning : look.text2

type Ink = { plate: string; edge: string; ink: string }

/**
 * "Try again" after a failed code request. Enabled, the board's primary button: the on-ink word on
 * the ink. Waiting out a 429 (see the departures above): the raised plate inside the line, its word
 * in text 3, each at full strength.
 */
export function retryInk(look: DeviceCodePanelLook, enabled: boolean): Ink {
  return enabled
    ? { plate: look.ink, edge: 'transparent', ink: look.onInk }
    : { plate: look.raised, edge: look.line, ink: look.text3 }
}

/**
 * The "Or open" line cut around its address, so the address can take the mono face. The words are
 * copy.ts's, sliced and never rewritten; a line the address cannot be found in stays whole.
 */
function linkParts(line: string, verificationUri: string) {
  const address = verificationUri.replace(/^https?:\/\//i, '')
  const at = address ? line.indexOf(address) : -1
  if (at < 0) return null
  return { before: line.slice(0, at), address, after: line.slice(at + address.length) }
}

/** The board's 16 dp spinner, in the colour of the line beside it. Silent to a screen reader. */
function Spinner({ color }: { color: string }) {
  return (
    <View
      style={styles.spinner}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <ActivityIndicator size="small" color={color} style={styles.spinnerScale} />
    </View>
  )
}

/** "Try again" after a failed code request: the app Button's shape, without its fade. */
function RetryButton({
  look,
  waiting,
  onPress,
}: {
  look: DeviceCodePanelLook
  waiting: boolean
  onPress: () => void
}) {
  const ink = retryInk(look, !waiting)
  return (
    <Pressable
      testID="device-retry"
      accessibilityRole="button"
      accessibilityState={{ disabled: waiting, busy: false }}
      disabled={waiting}
      onPress={() => {
        if (waiting) return
        tapLight()
        onPress()
      }}
      style={[styles.button, { backgroundColor: ink.plate, borderColor: ink.edge }]}
    >
      <Text style={[styles.buttonLabel, { color: ink.ink }]}>{DEVICE_COPY.tryAgain}</Text>
    </Pressable>
  )
}

type Stage =
  | { kind: 'starting' }
  | {
      kind: 'start_error'
      text: string
      /** Try again stays disabled until then (a 429's Retry-After), on the panel's clock. */
      retryAt: number | null
      /** The server refused this app (a 400): trying again cannot help, so only Cancel stays. */
      final: boolean
      banned: boolean
    }
  | { kind: 'polling'; authorization: DeviceAuthorization; status: PollStatus }
  | { kind: 'denied' }
  | { kind: 'expired' }
  | { kind: 'failed'; text: string; banned: boolean }
  | { kind: 'scopes_missing'; missing: DeviceScope[] }
  | { kind: 'approved' }

const defaultTimer: SetTimer = (fn, ms) => {
  const h = setTimeout(fn, ms)
  return () => clearTimeout(h)
}

/** "B D K F dash Q R T W": a screen reader reads the code letter by letter. */
const spelled = (code: string) =>
  code
    .split('')
    .map((ch) => (ch === '-' ? 'dash' : ch))
    .join(' ')

function startError(r: Exclude<StartResult, { kind: 'ok' } | { kind: 'gone' }>, now: number) {
  const text = startErrorText(r)
  if (r.kind === 'failed') {
    const banned = r.error.kind === 'IpBanned'
    return { kind: 'start_error', text, retryAt: null, final: false, banned } as const
  }
  if (r.error === 'temporarily_unavailable') {
    const retryAt = r.retryAfterS ? now + r.retryAfterS * 1000 : null
    return { kind: 'start_error', text, retryAt, final: false, banned: false } as const
  }
  return { kind: 'start_error', text, retryAt: null, final: true, banned: false } as const
}

export function DeviceCodePanel({
  kit,
  endpoints: given,
  onApproved,
  onCancel,
  onGone,
  now = Date.now,
  setTimer = defaultTimer,
}: {
  kit: DeviceKit
  /** Read once, on mount: one panel is one sign-in at one server. */
  endpoints: DeviceEndpoints
  /** Once, with an approval that holds both required permissions. Nothing is stored yet. */
  onApproved: (s: DeviceSignIn) => void
  /** After the poll has stopped: nothing is sent once Cancel is pressed. */
  onCancel: () => void
  /** The endpoints answered 404 or HTML: the server no longer offers device sign-in. */
  onGone: () => void
  now?: () => number
  setTimer?: SetTimer
}) {
  const { scheme } = useTheme()
  const look = deviceCodePanelLook(scheme)
  const [endpoints] = useState(given)
  const [deviceName] = useState(() => kit.deviceName())
  const [stage, setStage] = useState<Stage>({ kind: 'starting' })
  // Each new code is a new attempt: the effect below starts it and aborts the one before.
  const [attempt, setAttempt] = useState(0)
  const [clock, setClock] = useState(now)
  const control = useRef<AbortController | null>(null)
  const resume = useRef<(() => void) | null>(null)
  // A revoke of an unwanted grant goes out before the next code is asked for.
  const revoking = useRef<Promise<void>>(Promise.resolve())

  const approved = useEffectEvent((s: DeviceSignIn) => onApproved(s))
  const gone = useEffectEvent(() => onGone())

  useEffect(() => {
    void attempt
    const ctl = new AbortController()
    control.current = ctl
    setStage({ kind: 'starting' })
    const run = async () => {
      await revoking.current
      if (ctl.signal.aborted) return
      const r = await kit.start(endpoints, { deviceName, scopes: endpoints.scopes })
      if (ctl.signal.aborted) return
      if (r.kind === 'gone') {
        gone()
        return
      }
      if (r.kind !== 'ok') {
        setStage(startError(r, now()))
        return
      }
      const authorization = r.authorization
      setStage({ kind: 'polling', authorization, status: 'waiting' })
      const loop = startDevicePoll({
        authorization,
        poll: (code) => kit.poll(endpoints, code),
        now,
        setTimer,
        signal: ctl.signal,
        onStatus: (status) =>
          setStage((st) =>
            st.kind === 'polling' && st.status !== status ? { ...st, status } : st,
          ),
      })
      resume.current = loop.resume
      const out = await loop.done
      resume.current = null
      if (ctl.signal.aborted) return
      switch (out.kind) {
        case 'approved': {
          const missing = REQUIRED_SCOPES.filter((s) => !out.tokens.scopes.includes(s))
          if (missing.length > 0) {
            // never kept: the grant is ended on the server before anything else happens
            revoking.current = kit.revoke(endpoints, out.tokens.refreshToken).catch(() => {
              log.warn(TAG, 'could not revoke a sign-in without its required permissions')
            })
            setStage({ kind: 'scopes_missing', missing })
            return
          }
          setStage({ kind: 'approved' })
          approved({ tokens: out.tokens, endpoints, deviceName })
          return
        }
        case 'denied':
        case 'expired':
          setStage({ kind: out.kind })
          return
        case 'refused':
          setStage({ kind: 'failed', text: pollFailedText(out), banned: false })
          return
        case 'banned':
          setStage({ kind: 'failed', text: userMessage(out.error), banned: true })
          return
        case 'gone':
          gone()
          return
        case 'aborted':
          return
      }
    }
    run().catch(() => {
      if (!ctl.signal.aborted) {
        log.warn(TAG, 'the device sign-in stopped')
        setStage({ kind: 'failed', text: DEVICE_COPY.unreachable, banned: false })
      }
    })
    return () => {
      ctl.abort()
      resume.current = null
    }
  }, [attempt, kit, endpoints, deviceName, now, setTimer])

  // Back from the browser: a poll that is due goes at once.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') resume.current?.()
    })
    return () => sub.remove()
  }, [])

  // The countdown, and the end of a 429's wait, tick once a second.
  const ticking =
    stage.kind === 'polling' || (stage.kind === 'start_error' && stage.retryAt !== null)
  useEffect(() => {
    if (!ticking) return
    setClock(now())
    const h = setInterval(() => setClock(now()), 1000)
    return () => clearInterval(h)
  }, [ticking, now])

  const restart = () => setAttempt((n) => n + 1)
  const cancel = () => {
    control.current?.abort()
    onCancel()
  }
  const open = (url: string) => {
    // the link holds the user code: never logged, not even the browser's error
    kit.openApproval(url).catch(() => log.warn(TAG, 'could not open the approval page'))
  }

  const body = () => {
    switch (stage.kind) {
      case 'starting':
        return (
          <View style={styles.starting}>
            <Text style={[styles.status, styles.center, { color: look.text2 }]}>
              {DEVICE_COPY.gettingCode}
            </Text>
            <View testID="skeleton" accessibilityLabel="Loading" style={styles.blocks}>
              <View style={[styles.block, { backgroundColor: look.raised }]} />
              <View style={[styles.block, { backgroundColor: look.raised }]} />
            </View>
          </View>
        )
      case 'polling': {
        const a = stage.authorization
        const left = a.receivedAt + a.expiresInS * 1000 - clock
        const line = deviceLinkLine(a.verificationUri)
        const parts = linkParts(line, a.verificationUri)
        const ink = statusInk(look, stage.status === 'retrying')
        return (
          <>
            <View
              testID="device-code-panel"
              style={[styles.codeBlock, { backgroundColor: look.canvas, borderColor: look.line }]}
            >
              <Text style={[styles.codeCaption, { color: look.text3 }]}>
                {DEVICE_COPY.codeCaption}
              </Text>
              <Text
                testID="device-code"
                numberOfLines={1}
                maxFontSizeMultiplier={1.3}
                selectable
                accessibilityLabel={`${DEVICE_COPY.codeCaption}: ${spelled(a.userCode)}`}
                style={[styles.code, { color: look.text }]}
              >
                {a.userCode}
              </Text>
              <Text style={[styles.small, styles.center, { color: look.text2 }]}>
                {DEVICE_COPY.codeHint}
              </Text>
            </View>
            <Button
              testID="device-open"
              title={DEVICE_COPY.open}
              onPress={() => open(a.verificationUriComplete)}
            />
            <View style={styles.qrBlock}>
              <View
                testID="device-qr-tile"
                style={[styles.qrTile, { backgroundColor: look.qrGround }]}
              >
                <QrCode
                  testID="device-qr"
                  value={a.verificationUriComplete}
                  size={DEVICE_QR_SIZE}
                  accessibilityLabel={DEVICE_COPY.qrLabel}
                />
                {/* the tile's 1 dp edge lies over the quiet zone, so the tile stays 200 */}
                <View
                  testID="device-qr-edge"
                  style={[StyleSheet.absoluteFill, styles.qrEdge, { borderColor: look.qrEdge }]}
                />
              </View>
              <Text style={[styles.small, styles.center, styles.qrCaption, { color: look.text2 }]}>
                {DEVICE_COPY.qrCaption}
              </Text>
            </View>
            <Text testID="device-link" style={[styles.small, { color: look.text2 }]}>
              {parts ? (
                <>
                  {parts.before}
                  <Text style={[styles.address, { color: look.text }]}>{parts.address}</Text>
                  {parts.after}
                </>
              ) : (
                line
              )}
            </Text>
            <View
              testID="device-status-row"
              style={[styles.statusRow, { borderTopColor: look.line }]}
            >
              <View style={styles.statusLead}>
                <Spinner color={ink} />
                <Text testID="device-status" style={[styles.status, styles.shrink, { color: ink }]}>
                  {stage.status === 'retrying' ? DEVICE_COPY.stillTrying : DEVICE_COPY.waiting}
                </Text>
              </View>
              <Text
                testID="device-expiry"
                variant="mono"
                style={[styles.expiry, { color: look.text3 }]}
              >
                {expiresInText(left)}
              </Text>
            </View>
          </>
        )
      }
      case 'start_error': {
        const wait = stage.retryAt !== null && clock < stage.retryAt
        return (
          <>
            <Text testID="device-error" style={[styles.status, { color: look.loss }]}>
              {stage.text}
            </Text>
            {stage.final || stage.banned ? null : (
              <RetryButton look={look} waiting={wait} onPress={restart} />
            )}
          </>
        )
      }
      case 'denied':
        return (
          <>
            <Text testID="device-denied" style={[styles.status, { color: look.loss }]}>
              {DEVICE_COPY.denied}
            </Text>
            <Button testID="device-retry" title={DEVICE_COPY.retry} onPress={restart} />
          </>
        )
      case 'expired':
        return (
          <>
            <Text testID="device-expired" style={[styles.lead, { color: look.text }]}>
              {DEVICE_COPY.expired}
            </Text>
            <Button testID="device-restart" title={DEVICE_COPY.restart} onPress={restart} />
          </>
        )
      case 'failed':
        return (
          <>
            <Text testID="device-error" style={[styles.status, { color: look.loss }]}>
              {stage.text}
            </Text>
            {stage.banned ? null : (
              <Button testID="device-retry" title={DEVICE_COPY.retry} onPress={restart} />
            )}
          </>
        )
      case 'scopes_missing':
        return (
          <>
            <Text testID="device-scopes-missing" style={[styles.status, { color: look.loss }]}>
              {scopesMissingText(stage.missing)}
            </Text>
            <Button
              testID="device-signin-again"
              title={DEVICE_COPY.signInAgain}
              onPress={restart}
            />
          </>
        )
      case 'approved':
        return (
          <View style={styles.approved}>
            <Spinner color={look.text2} />
            <Text
              testID="device-status"
              style={[styles.status, styles.center, styles.shrink, { color: look.text2 }]}
            >
              {DEVICE_COPY.checking}
            </Text>
          </View>
        )
    }
  }

  return (
    <View style={styles.body}>
      <Text testID="device-intro" style={[styles.lead, { color: look.text }]}>
        {DEVICE_COPY.intro}
      </Text>
      <Text testID="device-scopes" style={[styles.status, { color: look.text2 }]}>
        {deviceScopesLine(endpoints)}
      </Text>
      {body()}
      {stage.kind === 'approved' ? null : (
        <Pressable
          testID="device-cancel"
          accessibilityRole="button"
          onPress={cancel}
          style={styles.textButton}
        >
          <Text style={[styles.textButtonLabel, { color: look.text }]}>{DEVICE_COPY.cancel}</Text>
        </Pressable>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  // the blocks 16 apart; DeviceScreen gives the 16 around them
  body: { gap: 16 },
  // the intro and the expired line
  lead: { fontSize: 16, lineHeight: 24 },
  // the permissions, the status, the errors and "Getting a code…"
  status: { fontSize: 14, lineHeight: 20 },
  // the hint, the QR caption and the "Or open" line
  small: { fontSize: 12, lineHeight: 16 },
  center: { textAlign: 'center' },
  shrink: { flexShrink: 1 },
  starting: { alignItems: 'center', gap: 12, paddingTop: 8 },
  blocks: { alignSelf: 'stretch', gap: 12 },
  // the Skeleton component's block: 4 round, here 44 tall and the panel's width
  block: { height: 44, borderRadius: 4 },
  codeBlock: {
    alignItems: 'center',
    gap: 8,
    paddingVertical: 20,
    paddingHorizontal: 16,
    borderWidth: 1,
  },
  // the caps caption: 12 sp, medium, 0.06em tracking
  codeCaption: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: 0.72,
    textTransform: 'uppercase',
  },
  // mono 30/40 semibold, 0.08em tracking
  code: {
    fontFamily: CODE_FONT,
    fontSize: 30,
    lineHeight: 40,
    fontWeight: '600',
    letterSpacing: 2.4,
  },
  qrBlock: { alignItems: 'center', gap: 8 },
  qrTile: { borderRadius: 8, overflow: 'hidden' },
  // laid over the whole tile (StyleSheet.absoluteFill), never in a tap's way
  qrEdge: { borderWidth: 1, borderRadius: 8, pointerEvents: 'none' },
  qrCaption: { maxWidth: 260 },
  address: { fontFamily: CODE_FONT },
  statusRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 8,
    rowGap: 4,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  // the spinner and the status take the line's rest, never under 160 (then the expiry wraps)
  statusLead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 160,
  },
  expiry: { fontFamily: CODE_FONT, fontSize: 12, lineHeight: 16 },
  spinner: {
    width: SPINNER_SIZE,
    height: SPINNER_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  spinnerScale: { transform: [{ scale: SPINNER_SCALE }] },
  approved: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingTop: 24,
  },
  // the app Button's primary shape (src/ui/Button): 48 tall, round 6, 15 in from a 1 dp edge
  button: {
    minHeight: 48,
    borderRadius: 6,
    borderWidth: 1,
    paddingHorizontal: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonLabel: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  textButton: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  textButtonLabel: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
})
