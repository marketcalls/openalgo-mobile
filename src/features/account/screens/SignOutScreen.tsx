// Sign out of this device (design 7.2, device sign-in design 12.4): the sign-in leaves this phone;
// the server address stays for the next sign-in. The device is signed out on OpenAlgo first; when
// the server cannot be reached the screen asks before signing out on this phone only. The revoke quietens the sign-in
// until then (nothing the server says meanwhile signs the phone out under this screen), and a
// screen left without signing out gives it back.
// The v3 look: the boards "Sign out / Live dark" (a6ZR) and "Sign out / Live light" (a70X) in the
// Paper file "OpenAlgo Mobile v3" (page "PaO Account", drawn by the AccountPage component, CaEY,
// page "sign-out"), read from the file with its Button (CaS), Switch (Ca1K) and InlineAlert (Ca14):
// - The header is the account sub-screens' (ScreenHeader.tsx). The body is on the surface, 16 dp
//   in, its blocks 16 apart.
// - The two lines on what stays and what the sign-out does are the page's paragraph: 16 on a 24 dp
//   line in the text colour.
// - The delete choice is the page's switch row: at least 48 dp, its words the paragraph (16 on 24,
//   the text colour) filling the row, the switch at the right, 16 dp between them.
// - Back up watchlists first is the secondary Button, stretched: the raised plate inside a 1 dp
//   line, radius 6, its word 14 (500) on a 20 dp line in the text colour.
// - Sign out is the danger Button, stretched: the loss fill, its word 14 (500) on 20 in the on-fill
//   colour, radius 6.
// The boards draw the screen at rest only. The rest follows the closest component specs:
// - "Sign out on this phone", in place of Sign out once OpenAlgo could not be reached, is the same
//   danger Button.
// - That OpenAlgo could not be reached is an InlineAlert in the warning tone (Ca14, as Server
//   settings shows its warnings): the warning's soft ground inside a 1 dp edge of the warning at
//   40%, radius 6, 12 dp in, the triangle in the warning colour in a 16 by 20 lane, 8 dp from the
//   words, 14 on 20 in the text colour.
// - A failed backup or sign-out is the same InlineAlert in the loss tone, the kit's destructive
//   alert: the loss's soft ground inside its 40% edge, the circled mark in the loss colour.
// - The note after a backup (charts left out) is the page's caption: 12 on a 16 dp line in text 3,
//   as the "Back up and restore" board sets its note.
// Departures, each to keep what the screen already promised:
// - The switch is the app's v3 Switch (src/ui/Switch: the platform's switch in the v3 colours, an
//   edge-grey track under a text-coloured knob when off), where the board draws Paper's 28 by 16
//   track (the raised track inside the edge, a text 3 knob). It sits in a 44 dp lane, the Switch
//   spec's phone hit area.
// - The buttons are the app's Button (src/ui/Button), at least 48 dp where the board's are 44; while
//   one works it shows the app's spinner alone, where the spec draws it beside the word.
// - The could-not-reach message was the app's Banner (src/ui/Banner), a solid warning plate. As an
//   InlineAlert its words stay in the text colour on the soft ground (16.6:1 in Live light); the
//   warning colour itself on that ground would be 4.47:1, so only the triangle (a glyph, 3:1) takes
//   it.
// - The alerts' triangle and circled mark are the platform's glyphs (src/ui/Icon), where
//   InlineAlert draws the v3 icon set's.
// - The board's MobileFooter (the 20 dp gesture inset under a pushed screen) is not drawn: the body
//   keeps its 16 dp at the bottom, as the other account sub-screens without a keyboard do.
// - Paper sets Mona Sans, which the app does not bundle: the system face stands in.
// If the boards differ, change this and SignOutScreen.look.test.tsx.
import { useEffect, useRef, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { useAuthControl, useAuthState } from '~/core/auth/contract'
import { log } from '~/core/log/logger'
import { useServices } from '~/core/services/services'
import { backupNow, droppedNotice } from '~/features/backup'
import { useTrading } from '~/market/trading'
import { Button } from '~/ui/Button'
import { Icon, type IconName } from '~/ui/Icon'
import { Switch } from '~/ui/Switch'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme, withAlpha } from '~/ui/theme'
import { ScreenHeader } from '../components/ScreenHeader'
import { deviceNameOf, quoted, SIGN_IN_COPY } from '../signIn'
import { signOut } from '../signOut'

export const SIGN_OUT_COPY = {
  keeps: 'Your watchlists and chart drawings stay on this phone unless you delete them below.',
  deleteLabel: 'Also delete watchlists and saved data on this phone',
  backupFailed: 'Could not create the backup. Try again.',
  failed: 'Could not sign out. Try again.',
  device:
    'Signs this phone out on OpenAlgo too: it leaves Connected devices, and its live feed stops.',
  revokeFailed: (name: string) =>
    `Could not reach OpenAlgo to sign this phone out there. It will be signed out on this phone only; remove ${quoted(name)} on the OpenAlgo web's Connected devices page.`,
  anyway: 'Sign out on this phone',
} as const

/** The delete row's least height: the page's switch row, 48 dp. */
export const SWITCH_ROW_MIN_HEIGHT = 48
/** The switch's lane: the Switch spec's 44 dp phone hit area. */
export const SWITCH_LANE = 44

const WARNING: IconName = { ios: 'exclamationmark.triangle', android: 'warning' }
const FAILED: IconName = { ios: 'exclamationmark.circle', android: 'error' }

/** Sign out's colours for one look: literal copies of the board's and the specs' values. */
export type SignOutLook = {
  /** The body's ground. */
  surface: string
  /** Back up watchlists first's plate (src/ui/Button's secondary). */
  raised: string
  /** Back up watchlists first's edge. */
  line: string
  /** The paragraphs, the switch row's words, Back up's word, and the alerts' words. */
  text: string
  /** The note after a backup. */
  text3: string
  /** Sign out's fill, and the failure alert's mark and edge. */
  loss: string
  /** Sign out's word. */
  onFill: string
  /** The failure alert's ground. */
  lossSoft: string
  /** The could-not-reach alert's mark and edge. */
  warning: string
  /** The could-not-reach alert's ground. */
  warningSoft: string
}

// From the boards a6ZR and a70X and the components Button (CaS) and InlineAlert (Ca14) of the Paper
// file "OpenAlgo Mobile v3", each look's roles of these names (the Foundations page's colour tokens,
// src/ui/v3-tokens.ts).
const SIGN_OUT_DARK: SignOutLook = {
  surface: '#0a0a0a',
  raised: '#131313',
  line: '#1e1e1e',
  text: '#f3f3f3',
  text3: '#828282',
  loss: '#ff5e5e',
  onFill: '#0a0a0a',
  lossSoft: '#491414',
  warning: '#f9c635',
  warningSoft: '#3a2c01',
}

const SIGN_OUT_LIGHT: SignOutLook = {
  surface: '#ffffff',
  raised: '#f6f6f6',
  line: '#e3e3e3',
  text: '#0f0f0f',
  text3: '#6e6e6e',
  loss: '#cd1622',
  onFill: '#ffffff',
  lossSoft: '#ffe7e5',
  warning: '#976200',
  warningSoft: '#fbeec9',
}

/** Sign out's colours for one look (Live light or Live dark). */
export function signOutLook(scheme: Scheme): SignOutLook {
  return scheme === 'dark' ? SIGN_OUT_DARK : SIGN_OUT_LIGHT
}

export type AlertTone = 'warning' | 'loss'

/** An InlineAlert's ground, edge, mark and words: the tone's soft ground, its 40% edge. */
export function alertInk(
  look: SignOutLook,
  tone: AlertTone,
): { ground: string; edge: string; icon: string; text: string } {
  const strong = tone === 'loss' ? look.loss : look.warning
  return {
    ground: tone === 'loss' ? look.lossSoft : look.warningSoft,
    edge: withAlpha(strong, 0.4),
    icon: strong,
    text: look.text,
  }
}

export function SignOutScreen() {
  const s = useServices()
  const auth = useAuthControl()
  const signIn = useAuthState()
  const { scheme } = useTheme()
  const look = signOutLook(scheme)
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

  /** `revoke`: the device's grant is ended at the server first (5 s), as the confirm does. */
  const run = async (revoke: boolean) => {
    setBusy(true)
    setError(null)
    try {
      if (revoke) {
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

  const paragraph = [styles.paragraph, { color: look.text }]

  return (
    <ScrollView
      testID="sign-out-screen"
      style={{ backgroundColor: look.surface }}
      contentContainerStyle={styles.body}
    >
      <ScreenHeader title={SIGN_IN_COPY.signOutDevice} />
      <Text testID="signout-keeps" style={paragraph}>
        {SIGN_OUT_COPY.keeps}
      </Text>
      <Text testID="signout-device" style={paragraph}>
        {SIGN_OUT_COPY.device}
      </Text>
      <View testID="sign-out-delete-row" style={styles.switchRow}>
        <Text testID="sign-out-delete-label" style={[paragraph, styles.fill]}>
          {SIGN_OUT_COPY.deleteLabel}
        </Text>
        <View testID="sign-out-delete-lane" style={styles.switchLane}>
          <Switch
            testID="sign-out-delete"
            accessibilityLabel={SIGN_OUT_COPY.deleteLabel}
            value={deleteUserContent}
            onValueChange={setDelete}
          />
        </View>
      </View>
      <Button
        testID="signout-backup"
        title="Back up watchlists first"
        variant="secondary"
        loading={backingUp}
        onPress={() => void backup()}
      />
      {error ? <InlineAlert testID="signout-error" tone="loss" text={error} look={look} /> : null}
      {note ? (
        <Text testID="signout-note" style={[styles.caption, { color: look.text3 }]}>
          {note}
        </Text>
      ) : null}
      {revokeFailed ? (
        <>
          <InlineAlert
            testID="signout-revoke-failed"
            tone="warning"
            text={SIGN_OUT_COPY.revokeFailed(deviceNameOf(signIn))}
            look={look}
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

/** The kit's InlineAlert: the tone's soft ground inside its 40% edge, its mark, the words. */
function InlineAlert({
  testID,
  tone,
  text,
  look,
}: {
  testID: string
  tone: AlertTone
  text: string
  look: SignOutLook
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
          name={tone === 'loss' ? FAILED : WARNING}
          size={16}
          color={ink.icon}
        />
      </View>
      <Text testID={`${testID}-text`} style={[styles.alertText, { color: ink.text }]}>
        {text}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  // the body on the surface, 16 dp in, its blocks 16 apart
  body: { padding: 16, gap: 16 },
  // the page's paragraph: 16 on a 24 dp line
  paragraph: { fontSize: 16, lineHeight: 24 },
  // the page's switch row: at least 48 dp, the words and the switch 16 apart
  switchRow: {
    minHeight: SWITCH_ROW_MIN_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
  },
  switchLane: {
    minWidth: SWITCH_LANE,
    minHeight: SWITCH_LANE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fill: { flex: 1 },
  // the page's caption: 12 on a 16 dp line
  caption: { fontSize: 12, lineHeight: 16 },
  // InlineAlert: 12 dp in, radius 6, a 1 dp edge, the mark in a 16 by 20 lane 8 from the words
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
})
