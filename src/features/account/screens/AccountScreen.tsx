// The Account tab (design 7.2): the connection, this phone's device sign-in (device sign-in design
// 12.1), the analyzer mode (read, never switched here: design 8.5), the broker, settings, the way
// to the other account screens, the privacy policy (in the browser), and the app's name and version.
// The v3 look: the boards "Account / Live dark" (a6SV) and "Account / Live light" (a6T1) in the
// Paper file "OpenAlgo Mobile v3" (page "PaO Account", drawn by the AccountBody component, CaEL)
// could not be read when this was written: Paper did not answer for the file (the Phone and TV v3
// files answered). So the tab follows the closest component specs in the file's registry
// (openalgo-mobile-design/registry/mobile-kit.json), with the values earlier areas read from those
// components in Paper, as the tab's Sign-in group (SignInGroup.tsx) does:
// - The title is the "MobileHeader" (CaE1) at size "tab", as the Tools tab draws it: a band on the
//   canvas ground, at least 56 dp, 16 at the sides, over a 1 dp rule in the line colour, "Account"
//   24 (600) on a 32 dp line, tracked -0.02em, in the text colour. The body under it is on the
//   surface, 16 dp in, its groups 20 apart, 24 dp under the last.
// - Each group is a "MobileSection" (CaE8): its micro label 12 (500) on a 16 dp line, tracked
//   0.06em, in capitals, in text 3, 8 dp over its lines; its rows full bleed between 1 dp rules above
//   and below in the line colour, each row ruled off from the next by 1 dp in the grid colour, the
//   last without (the tool row's and the list sheets' rule).
// - A group's lines read as a row's parts: the server's address, the mode, the broker's state and
//   the app's name as a "MobileListRow" (CaE7) title, 16 (500) on a 24 dp line in the text colour;
//   the version, broker, feed and the other captions as a row's line under its title, 12 on a
//   16 dp line in text 2 (the tool row's, "ToolsBody" CaEM); the Semi-Auto note as a sheet body's
//   note, 14 on a 20 dp line in text 2 ("ActionSheetBody", CaEK); a stored update as the kit's
//   paragraph, 16 on a 24 dp line in the text colour ("SetupHelpBody", CaF2).
// - Each link is a "MobileListRow" with a trailing chevron (Privacy policy: external): at least
//   52 dp, 16 dp in at the left and 12 at the right, 12 between its parts, the title 16 (500) on a
//   24 dp line in the text colour, the mark in text 3; One-tap trading's On or Off is the row's
//   value, 14 on a 20 dp line in text 2.
// - Each switch is a "MobileListRow" with a trailing switch, as the arbitrage filters draw it:
//   52 dp, 16 dp in at the left and 12 at the right, the title 16 (500) on a 24 dp line in the text
//   colour, the app's v3 Switch (src/ui/Switch) in a 44 dp lane.
// - Theme and Lock after are "Segmented" controls (Ca1I) at size 44 on the surface (the registry's
//   flagged decision: the kit replaces the app's button rows with them): a raised track, radius 6,
//   2 dp in; the chosen segment lifted onto the surface inside a 1 dp line, radius 4, its word in
//   the text colour, the others bare in text 2, each word 14 (500) on a 20 dp line. Their names
//   carry Field's calm label (Ca1O), 14 (500) on a 20 dp line in the text colour, 8 dp over them.
// - Log in to your broker stays the kit's primary "Button" (src/ui/Button, CaS); the mark beside
//   the app's name is the kit's "BrandMark" (CaEB) in the text colour.
// Departures, each to keep what the tab already promised:
// - A pressed row takes the raised ground (as it did), which the specs do not draw: every word on
//   a row keeps 4.5:1 on it in both looks.
// - Each segment stays a 44 dp target: the Segmented's 2 dp inset runs inside the target, not
//   around it, as the arbitrage ticket's do. The segments are drawn here with the Segmented's
//   metrics: src/ui/Segmented takes no presses.
// - The title band and the rows are at least their spec's height rather than exactly, so words
//   grown by the OS font wrap instead of clipping.
// - The switch rows carry no rules, since each has its caption under it: a rule would cut the row
//   from the sentence that explains it.
// - The chevron (20) and the external-link mark (18) keep the app's sizes and the platform's
//   glyphs; the row's value and marks could not be read from MobileListRow itself.
// - The micro label's 90% width cannot be drawn in React Native, and Paper's Mona Sans is not
//   bundled: the system face stands in.
// If the boards differ, change this and AccountScreen.look.test.tsx.
import Constants from 'expo-constants'
import { useRouter } from 'expo-router'
import { type ReactNode, useEffect, useState } from 'react'
import { Linking, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { PRIVACY_POLICY_URL } from '~/core/config/constants'
import { usePrefs } from '~/core/config/prefs'
import { PRODUCT_NAMES } from '~/core/config/product'
import { profileProduct } from '~/core/config/profile'
import { log } from '~/core/log/logger'
import { hasUpdateCheck } from '~/core/platform/distribution'
import { tapLight } from '~/core/platform/haptics'
import { useConnection } from '~/core/services/connection'
import { defaultDeps } from '~/core/services/deps'
import { useServices } from '~/core/services/services'
import { backupHref } from '~/market/links'
import { BrandMark } from '~/ui/BrandMark'
import { Button } from '~/ui/Button'
import { Icon, type IconName } from '~/ui/Icon'
import { Switch } from '~/ui/Switch'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import { useAnalyzer } from '../api'
import { SignInGroup } from '../components/SignInGroup'
import { SIGN_IN_COPY } from '../signIn'
import { useStoredUpdate } from '../update'

export const ACCOUNT_COPY = {
  /** After "OpenAlgo ": no floor is claimed, since discovery, not the version, let it in. */
  versionUnknown: 'version unknown',
  semiAuto:
    'Mode switching is off because this account uses Semi-Auto orders. Change the mode on the web.',
  noPasscode: 'Set a device passcode to use app lock',
  login: 'Log in to your broker',
  hideContent: 'Hide content in screenshots and recent apps',
  updateCheck: 'Check for app updates',
  updateCaption:
    'Once a day the app asks GitHub for the latest release. Nothing about you or your server is sent.',
  oneTap: 'One-tap trading',
  help: 'Help & about',
  privacy: 'Privacy policy',
} as const

const LOCK_AFTER = [
  { ms: 60_000, label: '1 min' },
  { ms: 300_000, label: '5 min' },
  { ms: 900_000, label: '15 min' },
] as const

const THEMES = ['system', 'dark', 'light'] as const

const BROKER_TEXT = {
  active: 'Logged in',
  logged_out: 'Logged out',
  unknown: 'Not checked yet',
} as const

const CHEVRON: IconName = { ios: 'chevron.right', android: 'chevron_right' }
const EXTERNAL: IconName = { ios: 'arrow.up.right.square', android: 'open_in_new' }

/** The title band's least height (MobileHeader's 56). */
export const TITLE_MIN_HEIGHT = 56
/** A link or switch row's least height (MobileListRow's 52). */
export const ROW_MIN_HEIGHT = 52
/** A Theme or Lock after segment's least height: the Segmented at size 44, its inset inside. */
export const CHOICE_MIN_HEIGHT = 44

/** `account-label-server`: a group's micro label, by the group's key. */
export const labelId = (key: string) => `account-label-${key}`

/** The Account tab's colours for one look: literal copies of the specs' values. */
export type AccountLook = {
  /** The title band's ground. */
  canvas: string
  /** The body's ground, a row at rest, and a chosen segment's plate. */
  surface: string
  /** A pressed row's ground (see the departure above), and a Segmented's track. */
  raised: string
  /** The rule under the title band, above and below a section's rows, and a chosen segment's edge. */
  line: string
  /** The rule between one row and the next. */
  grid: string
  /** The title; a row's title; the lines that read as one; a chosen segment's word; the mark. */
  text: string
  /** A row's line under its title, the notes, a row's value, and a segment's word at rest. */
  text2: string
  /** A section's micro label; a row's chevron or external-link mark. */
  text3: string
}

// From the components MobileHeader (CaE1), MobileSection (CaE8), MobileListRow (CaE7), Segmented
// (Ca1I), Field (Ca1O), ToolsBody (CaEM), ActionSheetBody (CaEK) and SetupHelpBody (CaF2) of the
// Paper file "OpenAlgo Mobile v3", each look's roles of these names (the Foundations page's colour
// tokens, src/ui/v3-tokens.ts).
const ACCOUNT_DARK: AccountLook = {
  canvas: '#040404',
  surface: '#0a0a0a',
  raised: '#131313',
  line: '#1e1e1e',
  grid: '#141414',
  text: '#f3f3f3',
  text2: '#ababab',
  text3: '#828282',
}

const ACCOUNT_LIGHT: AccountLook = {
  canvas: '#f5f5f5',
  surface: '#ffffff',
  raised: '#f6f6f6',
  line: '#e3e3e3',
  grid: '#f0f0f0',
  text: '#0f0f0f',
  text2: '#525252',
  text3: '#6e6e6e',
}

/** The Account tab's colours for one look (Live light or Live dark). */
export function accountLook(scheme: Scheme): AccountLook {
  return scheme === 'dark' ? ACCOUNT_DARK : ACCOUNT_LIGHT
}

/**
 * A segment's plate, edge and word: the chosen one lifted onto the surface inside the line, its
 * word in the text colour; the others bare on the raised track, in text 2.
 */
export function choiceInk(
  look: AccountLook,
  on: boolean,
): { plate: string; edge: string; ink: string } {
  return on
    ? { plate: look.surface, edge: look.line, ink: look.text }
    : { plate: 'transparent', edge: 'transparent', ink: look.text2 }
}

export function AccountScreen() {
  const s = useServices()
  const router = useRouter()
  const conn = useConnection()
  const prefs = usePrefs()
  const mode = useAnalyzer()
  const update = useStoredUpdate()
  const { scheme } = useTheme()
  const look = accountLook(scheme)
  const [lockAvailable, setLockAvailable] = useState(true)

  useEffect(() => {
    let live = true
    defaultDeps.lock
      .available()
      .then((ok) => live && setLockAvailable(ok))
      .catch(() => live && setLockAvailable(false))
    return () => {
      live = false
    }
  }, [])

  const profile = s.profile.get()
  const broker = conn.broker ?? profile.broker
  const openLogin = () => {
    Linking.openURL(`${profile.restOrigin.replace(/\/+$/, '')}/login`).catch((e) =>
      log.warn('account', 'could not open the browser', e),
    )
  }
  const openPrivacy = () => {
    Linking.openURL(PRIVACY_POLICY_URL).catch((e) =>
      log.warn('account', 'could not open the privacy policy', e),
    )
  }

  const title = [styles.rowTitle, { color: look.text }]
  const line = [styles.line, { color: look.text2 }]

  return (
    <ScrollView
      testID="account-screen"
      style={{ backgroundColor: look.surface }}
      contentContainerStyle={styles.scroll}
    >
      <View
        testID="account-title-band"
        style={[styles.band, { backgroundColor: look.canvas, borderBottomColor: look.line }]}
      >
        <Text
          testID="account-title"
          variant="title"
          accessibilityRole="header"
          style={[styles.title, { color: look.text }]}
        >
          Account
        </Text>
      </View>

      <View style={styles.body}>
        <View style={styles.group}>
          <Label id="server" look={look} words="Server" />
          <Text testID="account-url" style={title}>
            {profile.restOrigin}
          </Text>
          <Text testID="account-version" style={line}>
            {`${PRODUCT_NAMES[profileProduct(profile)]} ${profile.serverVersion ?? ACCOUNT_COPY.versionUnknown}`}
          </Text>
          <Text testID="account-broker" style={line}>{`Broker: ${broker ?? 'unknown'}`}</Text>
          <Text testID="account-feed" style={line}>
            {profile.feedMode === 'live'
              ? 'Live feed'
              : 'Polling: prices refresh every few seconds'}
          </Text>
        </View>
        <Rows testID="account-server-rows" look={look}>
          <LinkRow
            testID="link-server"
            title="Server settings"
            accessory="chevron"
            look={look}
            last
            onPress={() => router.push('/account/server')}
          />
        </Rows>

        <SignInGroup />

        <View style={styles.group}>
          <Label id="mode" look={look} words="Trading mode" />
          {conn.semiAutoSeen ? (
            <Text testID="analyzer-semi-auto" style={[styles.note, { color: look.text2 }]}>
              {ACCOUNT_COPY.semiAuto}
            </Text>
          ) : (
            <>
              <Text testID="analyzer-mode" style={title}>
                {mode === 'analyze' ? 'ANALYZE (sandbox)' : 'LIVE'}
              </Text>
              {/* the switch changes every surface of the install: not for a device (design 8.5) */}
              <Text testID="analyzer-device" style={line}>
                {SIGN_IN_COPY.analyzerDevice}
              </Text>
            </>
          )}
        </View>

        <View style={styles.group}>
          <Label id="broker" look={look} words="Broker" />
          <Text testID="broker-status" style={title}>
            {BROKER_TEXT[conn.brokerSession]}
          </Text>
          {conn.brokerSession === 'logged_out' ? (
            <Button testID="broker-login" title={ACCOUNT_COPY.login} onPress={openLogin} />
          ) : null}
        </View>

        <View style={styles.group}>
          <Label id="settings" look={look} words="Settings" />
          <Text testID="theme-label" style={[styles.field, { color: look.text }]}>
            Theme
          </Text>
          <Choices
            testID="theme-choices"
            look={look}
            options={THEMES.map((t) => ({
              testID: `theme-${t}`,
              label: t[0]?.toUpperCase() + t.slice(1),
              on: prefs.theme === t,
              onPress: () => prefs.setPrefs({ theme: t }),
            }))}
          />

          <SwitchRow testID="row-app-lock" title="App lock" look={look}>
            <Switch
              testID="pref-app-lock"
              accessibilityLabel="App lock"
              value={prefs.appLock && lockAvailable}
              disabled={!lockAvailable}
              onValueChange={(v) => prefs.setPrefs({ appLock: v })}
            />
          </SwitchRow>
          {lockAvailable ? null : (
            <Text testID="app-lock-unavailable" style={line}>
              {ACCOUNT_COPY.noPasscode}
            </Text>
          )}
          {prefs.appLock && lockAvailable ? (
            <>
              <Text testID="lock-after-label" style={[styles.field, { color: look.text }]}>
                Lock after
              </Text>
              <Choices
                testID="lock-after-choices"
                look={look}
                options={LOCK_AFTER.map((o) => ({
                  testID: `lock-after-${o.ms}`,
                  label: o.label,
                  on: prefs.lockAfterMs === o.ms,
                  onPress: () => prefs.setPrefs({ lockAfterMs: o.ms }),
                }))}
              />
            </>
          ) : null}

          {/* the GitHub build's update check; Play updates the Play build (owner 2026-12-03) */}
          {hasUpdateCheck() ? (
            <>
              <SwitchRow testID="row-update-check" title={ACCOUNT_COPY.updateCheck} look={look}>
                <Switch
                  testID="pref-update-check"
                  accessibilityLabel={ACCOUNT_COPY.updateCheck}
                  value={prefs.updateCheck}
                  onValueChange={(v) => prefs.setPrefs({ updateCheck: v })}
                />
              </SwitchRow>
              <Text testID="update-caption" style={line}>
                {ACCOUNT_COPY.updateCaption}
              </Text>
              {update && prefs.updateCheck ? (
                <Text testID="account-update" style={[styles.paragraph, { color: look.text }]}>
                  {`Version ${update.version} is available`}
                </Text>
              ) : null}
            </>
          ) : null}
          {Platform.OS === 'android' ? (
            <SwitchRow testID="row-hide-content" title={ACCOUNT_COPY.hideContent} look={look}>
              <Switch
                testID="pref-hide-content"
                accessibilityLabel={ACCOUNT_COPY.hideContent}
                value={prefs.hideContentAndroid}
                onValueChange={(v) => prefs.setPrefs({ hideContentAndroid: v })}
              />
            </SwitchRow>
          ) : null}
        </View>

        <Rows testID="account-links" look={look}>
          {/* the chart's one-tap switch and its defaults: its own screen (owner, 2026-11-28) */}
          <LinkRow
            testID="link-one-tap"
            title={ACCOUNT_COPY.oneTap}
            accessory="chevron"
            look={look}
            value={
              <Text testID="link-one-tap-state" style={[styles.value, { color: look.text2 }]}>
                {prefs.chartOneTap ? 'On' : 'Off'}
              </Text>
            }
            onPress={() => router.push('/account/one-tap')}
          />
          <LinkRow
            testID="link-diagnostics"
            title="Diagnostics"
            accessory="chevron"
            look={look}
            onPress={() => router.push('/account/diagnostics')}
          />
          <LinkRow
            testID="link-backup"
            title="Back up and restore"
            accessory="chevron"
            look={look}
            onPress={() => router.push(backupHref())}
          />
          <LinkRow
            testID="link-lost-phone"
            title="Lost phone"
            accessory="chevron"
            look={look}
            onPress={() => router.push('/account/lost-phone')}
          />
          {/* Help, whose About keeps the disclosure reachable after onboarding (controller ruling) */}
          <LinkRow
            testID="link-help"
            title={ACCOUNT_COPY.help}
            accessory="chevron"
            look={look}
            onPress={() => router.push('/help')}
          />
          {/* in the browser, in both builds (owner 2026-12-04; Play asks for it in the app) */}
          <LinkRow
            testID="link-privacy"
            title={ACCOUNT_COPY.privacy}
            accessory="external"
            look={look}
            last
            onPress={openPrivacy}
          />
        </Rows>

        <View style={styles.group} testID="account-about">
          <Label id="about" look={look} words="About" />
          <View style={styles.about}>
            {/* Decorative: the app name beside it says OpenAlgo. */}
            <BrandMark testID="about-mark" size={40} color={look.text} decorative />
            <View style={styles.fill}>
              <Text testID="app-name" style={title}>
                {Constants.expoConfig?.name ?? 'OpenAlgo'}
              </Text>
              <Text testID="app-version" style={line}>
                {`Version ${Constants.expoConfig?.version ?? 'unknown'}`}
              </Text>
            </View>
          </View>
        </View>
      </View>
    </ScrollView>
  )
}

/** A section's micro label (MobileSection): the words as written, set in capitals. */
function Label({ id, look, words }: { id: string; look: AccountLook; words: string }) {
  return (
    <Text testID={labelId(id)} style={[styles.label, { color: look.text3 }]}>
      {words}
    </Text>
  )
}

/** A section's rows, full bleed between 1 dp rules in the line colour. */
function Rows({
  testID,
  look,
  children,
}: {
  testID: string
  look: AccountLook
  children: ReactNode
}) {
  return (
    <View
      testID={testID}
      style={[styles.rows, { borderTopColor: look.line, borderBottomColor: look.line }]}
    >
      {children}
    </View>
  )
}

/**
 * A MobileListRow that goes somewhere: a chevron to another screen, an external-link mark to the
 * browser (a link, which a screen reader is told opens there), as Kite's rows say where a press
 * goes. Ruled off from the next by the grid colour; the section's last row has no rule of its own.
 */
function LinkRow({
  testID,
  title,
  accessory,
  look,
  value,
  last = false,
  onPress,
}: {
  testID: string
  title: string
  accessory: 'chevron' | 'external'
  look: AccountLook
  value?: ReactNode
  last?: boolean
  onPress: () => void
}) {
  const external = accessory === 'external'
  return (
    <Pressable
      testID={testID}
      accessibilityRole={external ? 'link' : 'button'}
      accessibilityHint={external ? 'Opens in the browser' : undefined}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: pressed ? look.raised : look.surface,
          borderBottomColor: look.grid,
          borderBottomWidth: last ? 0 : 1,
        },
      ]}
    >
      <Text style={[styles.rowTitle, styles.fill, { color: look.text }]}>{title}</Text>
      {value}
      <Icon
        testID={`${testID}-${accessory}`}
        name={external ? EXTERNAL : CHEVRON}
        size={external ? 18 : 20}
        color={look.text3}
      />
    </Pressable>
  )
}

/** A MobileListRow with a trailing switch: the title, and the switch in its 44 dp lane. */
function SwitchRow({
  testID,
  title,
  look,
  children,
}: {
  testID: string
  title: string
  look: AccountLook
  children: ReactNode
}) {
  return (
    <View testID={testID} style={styles.switchRow}>
      <Text style={[styles.rowTitle, styles.fill, { color: look.text }]}>{title}</Text>
      <View style={styles.switchLane}>{children}</View>
    </View>
  )
}

/**
 * A Segmented at size 44 whose segments take presses: one of a set of choices, each telling a
 * screen reader whether it is the chosen one, with the Button's light tap.
 */
function Choices({
  testID,
  look,
  options,
}: {
  testID: string
  look: AccountLook
  options: { testID: string; label: string; on: boolean; onPress: () => void }[]
}) {
  return (
    <View testID={testID} style={[styles.track, { backgroundColor: look.raised }]}>
      {options.map((o) => {
        const ink = choiceInk(look, o.on)
        return (
          <Pressable
            key={o.testID}
            testID={o.testID}
            accessibilityRole="button"
            accessibilityState={{ selected: o.on }}
            onPress={() => {
              tapLight()
              o.onPress()
            }}
            style={styles.choice}
          >
            <View
              testID={`${o.testID}-plate`}
              style={[styles.plate, { backgroundColor: ink.plate, borderColor: ink.edge }]}
            >
              <Text style={[styles.choiceText, { color: ink.ink }]}>{o.label}</Text>
            </View>
          </Pressable>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  // the body ends 24 dp under the last section
  scroll: { paddingBottom: 24 },
  // the header's band: at least 56 dp, 16 at the sides, a 1 dp rule under it
  band: {
    minHeight: TITLE_MIN_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    borderBottomWidth: 1,
  },
  // the tab title: 24 on a 32 dp line, 600, tracked -0.02em
  title: {
    flex: 1,
    minWidth: 0,
    fontSize: 24,
    lineHeight: 32,
    fontWeight: '600',
    letterSpacing: -0.48,
  },
  // the screen pads 16, the groups 20 apart, the first micro label 20 under the band
  body: { paddingHorizontal: 16, paddingTop: 20, gap: 20 },
  // the micro label 8 dp over the lines, and the lines 8 apart
  group: { gap: 8 },
  // MobileSection's micro label: 12 on a 16 dp line, 500, tracked 0.06em, in capitals
  label: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: 0.72,
    textTransform: 'uppercase',
  },
  // MobileListRow's title: 16 on a 24 dp line, 500
  rowTitle: { fontSize: 16, lineHeight: 24, fontWeight: '500' },
  // a row's line under its title: 12 on a 16 dp line
  line: { fontSize: 12, lineHeight: 16 },
  // a sheet body's note: 14 on a 20 dp line
  note: { fontSize: 14, lineHeight: 20 },
  // the kit's paragraph: 16 on a 24 dp line
  paragraph: { fontSize: 16, lineHeight: 24 },
  // Field's calm label: 14 on a 20 dp line, 500
  field: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  // a row's value: 14 on a 20 dp line
  value: { fontSize: 14, lineHeight: 20 },
  fill: { flex: 1 },
  // the screen pads 16; a row's own 16 sits at the edge, its title in line with the lines over it
  rows: { marginHorizontal: -16, borderTopWidth: 1, borderBottomWidth: 1 },
  // MobileListRow: at least 52 dp, 16 in at the left and 12 at the right, 12 between its parts
  row: {
    minHeight: ROW_MIN_HEIGHT,
    paddingLeft: 16,
    paddingRight: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  // MobileListRow with a trailing switch, full bleed and without rules (see the departure above)
  switchRow: {
    minHeight: ROW_MIN_HEIGHT,
    marginHorizontal: -16,
    paddingLeft: 16,
    paddingRight: 12,
    paddingVertical: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  // the switch's 44 dp lane (the platform's switch is wider than 44 on iOS: the lane grows to it)
  switchLane: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  // Segmented at 44: radius 6, 2 dp in; the inset runs inside each 44 dp target
  track: { flexDirection: 'row', paddingHorizontal: 2, borderRadius: 6 },
  choice: { flex: 1, minWidth: 0, minHeight: CHOICE_MIN_HEIGHT, paddingVertical: 2 },
  plate: {
    flex: 1,
    paddingHorizontal: 11,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  choiceText: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  about: { flexDirection: 'row', alignItems: 'center', gap: 12 },
})
