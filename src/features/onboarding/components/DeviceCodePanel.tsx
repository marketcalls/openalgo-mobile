// "Sign in with this device" (device sign-in design 5.2 to 5.5, the states of section 6): one code
// request on mount, the code large, one tap to the approval page in a Custom Tab, the QR, then the
// poll until the trader decides. An approval without both required permissions is revoked at once
// and never handed on. Onboarding's /device and Account's switch share it, ids included.
//
// The user code, the device code, the approval link and the tokens are never logged, stored or
// put in a route: they live in this component's state until `onApproved` takes the sign-in.
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { AppState, Platform, Pressable, StyleSheet, View } from 'react-native'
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
import { Button } from '~/ui/Button'
import { QrCode } from '~/ui/QrCode'
import { Skeleton } from '~/ui/Skeleton'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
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

type Stage =
  | { kind: 'starting' }
  | {
      kind: 'start_error'
      text: string
      /** Try again stays disabled until then (a 429's Retry-After), on the panel's clock. */
      retryAt: number | null
      /** The server refused this app (a 400): only the API key helps. */
      keyOnly: boolean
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
    return { kind: 'start_error', text, retryAt: null, keyOnly: false, banned } as const
  }
  if (r.error === 'temporarily_unavailable') {
    const retryAt = r.retryAfterS ? now + r.retryAfterS * 1000 : null
    return { kind: 'start_error', text, retryAt, keyOnly: false, banned: false } as const
  }
  return { kind: 'start_error', text, retryAt: null, keyOnly: true, banned: false } as const
}

export function DeviceCodePanel({
  kit,
  endpoints: given,
  onApproved,
  onCancel,
  onUseKey,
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
  /** "Use an API key instead"; without it the link is not shown. */
  onUseKey?: () => void
  /** The endpoints answered 404 or HTML: the server no longer offers device sign-in. */
  onGone: () => void
  now?: () => number
  setTimer?: SetTimer
}) {
  const { c } = useTheme()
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

  const small = [styles.small, { color: c.mutedForeground }]
  const textButton = (testID: string, title: string, onPress: () => void, link = false) => (
    <Pressable
      testID={testID}
      accessibilityRole={link ? 'link' : 'button'}
      onPress={onPress}
      style={styles.textButton}
    >
      <Text style={[styles.textButtonLabel, link && styles.link]}>{title}</Text>
    </Pressable>
  )
  const useKey = onUseKey ? textButton('device-use-key', DEVICE_COPY.useKey, onUseKey, true) : null

  const body = () => {
    switch (stage.kind) {
      case 'starting':
        return (
          <>
            <Text tone="muted" style={styles.status}>
              {DEVICE_COPY.gettingCode}
            </Text>
            <Skeleton rows={2} />
          </>
        )
      case 'polling': {
        const a = stage.authorization
        const left = a.receivedAt + a.expiresInS * 1000 - clock
        return (
          <>
            <View style={styles.codeBlock}>
              <Text variant="caption" tone="muted">
                {DEVICE_COPY.codeCaption}
              </Text>
              <Text
                testID="device-code"
                numberOfLines={1}
                maxFontSizeMultiplier={1.3}
                selectable
                accessibilityLabel={`${DEVICE_COPY.codeCaption}: ${spelled(a.userCode)}`}
                style={[styles.code, { color: c.foreground }]}
              >
                {a.userCode}
              </Text>
              <Text style={small}>{DEVICE_COPY.codeHint}</Text>
            </View>
            <Button
              testID="device-open"
              title={DEVICE_COPY.open}
              onPress={() => open(a.verificationUriComplete)}
            />
            <View style={styles.qrBlock}>
              <QrCode
                testID="device-qr"
                value={a.verificationUriComplete}
                size={DEVICE_QR_SIZE}
                accessibilityLabel={DEVICE_COPY.qrLabel}
              />
              <Text style={[small, styles.center]}>{DEVICE_COPY.qrCaption}</Text>
            </View>
            <Text testID="device-link" style={small}>
              {deviceLinkLine(a.verificationUri)}
            </Text>
            <View style={styles.statusRow}>
              <Text testID="device-status" style={styles.statusText}>
                {stage.status === 'retrying' ? DEVICE_COPY.stillTrying : DEVICE_COPY.waiting}
              </Text>
              <Text testID="device-expiry" variant="mono" tone="muted">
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
            <Text testID="device-error" style={{ color: c.destructive }}>
              {stage.text}
            </Text>
            {stage.keyOnly && onUseKey ? (
              <Button testID="device-use-key" title={DEVICE_COPY.useKey} onPress={onUseKey} />
            ) : null}
            {stage.keyOnly || stage.banned ? null : (
              <Button
                testID="device-retry"
                title={DEVICE_COPY.tryAgain}
                disabled={wait}
                onPress={restart}
              />
            )}
          </>
        )
      }
      case 'denied':
        return (
          <>
            <Text testID="device-denied" style={{ color: c.destructive }}>
              {DEVICE_COPY.denied}
            </Text>
            <Button testID="device-retry" title={DEVICE_COPY.retry} onPress={restart} />
          </>
        )
      case 'expired':
        return (
          <>
            <Text testID="device-expired">{DEVICE_COPY.expired}</Text>
            <Button testID="device-restart" title={DEVICE_COPY.restart} onPress={restart} />
          </>
        )
      case 'failed':
        return (
          <>
            <Text testID="device-error" style={{ color: c.destructive }}>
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
            <Text testID="device-scopes-missing" style={{ color: c.destructive }}>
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
          <Text testID="device-status" style={styles.status}>
            {DEVICE_COPY.checking}
          </Text>
        )
    }
  }

  const keyOnlyError = stage.kind === 'start_error' && stage.keyOnly
  return (
    <View style={styles.body}>
      <Text testID="device-intro" style={styles.intro}>
        {DEVICE_COPY.intro}
      </Text>
      <Text testID="device-scopes" style={small}>
        {deviceScopesLine(endpoints)}
      </Text>
      {body()}
      {stage.kind === 'approved' ? null : (
        <View style={styles.secondary}>
          {textButton('device-cancel', DEVICE_COPY.cancel, cancel)}
          {keyOnlyError ? null : useKey}
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  body: { gap: 12 },
  intro: { fontSize: 14 },
  small: { fontSize: 13 },
  center: { textAlign: 'center' },
  codeBlock: { alignItems: 'center', gap: 4 },
  code: { fontFamily: CODE_FONT, fontSize: 34, fontWeight: '700', letterSpacing: 2 },
  qrBlock: { alignItems: 'center', gap: 8 },
  statusRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: 12,
    rowGap: 4,
  },
  statusText: { flexShrink: 1 },
  status: { textAlign: 'center' },
  secondary: { gap: 4 },
  textButton: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  textButtonLabel: { fontWeight: '600' },
  link: { textDecorationLine: 'underline' },
})
