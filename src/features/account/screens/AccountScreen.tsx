// The Account tab (design 7.2): the connection, this phone's device sign-in (device sign-in design
// 12.1), the analyzer mode (read, never switched here: design 8.5), the broker, settings, the way
// to the other account screens, the privacy policy (in the browser), and the app's name and version.
// The v3 look: the boards "Account / Live dark" (a6SV) and "Account / Live light" (a6T1) in the
// Paper file "OpenAlgo Mobile v3" (page "PaO Account"), drawn by the AccountBody component (CaEL)
// from MobileSection (CaE8) and MobileListRow (CaE7), read 2026-12-22:
// - The title is the "MobileHeader" (CaE1) at size "tab": a band on the canvas ground, at least
//   56 dp, 16 at the sides, over a 1 dp rule in the line colour, "Account" 24 (600) on a 32 dp
//   line, tracked -0.02em, in the text colour. The body under it is on the surface, 16 dp in, its
//   sections 20 apart (each micro label's 20 above it), 24 dp under the last.
// - Each section is a MobileSection: its micro label 12 (500) on a 16 dp line, tracked 0.06em, in
//   capitals, in text 3, 8 dp over its rows; its rows full bleed between 1 dp rules above and below
//   in the line colour.
// - A section's lines (Server, Trading mode, Broker, Theme, Lock after; Sign-in in SignInGroup.tsx)
//   head or sit among its rows in a full-bleed block: 16 dp at the sides, 14 above and below, the
//   lines 4 apart, on the surface, a 1 dp rule in the grid colour beneath. A block's lines are 16
//   on a 24 dp line in the text colour (the server's address in mono at 400, the broker's state
//   and the Theme and Lock after names at 400, the mode at 600), or captions 12 on a 16 dp line
//   in text 2 (the version, broker, feed, the analyzer sentence and the Semi-Auto note). The Theme
//   and Lock after segments sit 6 dp under their name (the board's 6 dp frame under the block's
//   4 dp gap), Log in to your broker (the kit's primary Button, CaS) 8 dp under the state.
// - About is the board's About row: the kit's BrandMark (CaEB, 40 dp) in the text colour and the
//   lines 12 apart, 16 dp at the sides, 14 above and below, on the surface; the app's name 16 on 24
//   at 600 over the version's caption, 2 apart.
// - Each link and switch is a MobileListRow: at least 52 dp, 16 dp in at the left and 12 at the
//   right, 8 above and below, 12 between its parts, ruled off from the next by 1 dp in the grid
//   colour, the section's last without; its icon 20 dp in a 24 dp lane in text 2; its title 16
//   (500) on a 24 dp line in the text colour. A link ends in its chevron (Privacy policy: its
//   external-link mark), 16 dp in a 24 dp lane in text 3; One-tap trading's On or Off is the row's
//   value, 14 on a 20 dp line in text 2. A switch sits in its 44 dp lane (the app's v3 Switch,
//   src/ui/Switch). A row with a line under its title is MobileListRow's detail row, at least
//   60 dp, the lines 2 under the title.
// - Theme and Lock after are "Segmented" controls (Ca1I) on the surface: a raised track, radius 6,
//   2 dp in; each segment radius 4 inside a 1 dp edge, its word 14 on a 20 dp line; the chosen one
//   takes the app's one selected look (src/ui/Segmented segmentInk: accent soft, accent edge and
//   word, 600), the others bare in text 2 (500).
// Departures, each to keep what the tab already promised:
// - A pressed row takes the raised ground (as it did), which the board does not draw: every word
//   and icon on a row keeps its contrast on it in both looks.
// - Each segment is a 44 dp target where the board draws the Segmented at 36: the Segmented's
//   2 dp inset runs inside the target, not around it, as the arbitrage ticket's do. The segments
//   are drawn here with the Segmented's metrics: src/ui/Segmented takes no presses.
// - The title band and the rows are at least their board's height rather than exactly, so words
//   grown by the OS font wrap instead of clipping.
// - The boards draw the Play build: the GitHub build's update check is a switch row like App lock,
//   its caption and a stored update its lines under the title; a phone without a passcode says so
//   as App lock's line.
// - The links section keeps the body's 20 dp under Settings, where the board, with no label for
//   it, sets its rules against Settings' own.
// - The board's Lucide icons are drawn with the platform's glyphs (SF Symbols on iOS, Material
//   Symbols on Android), as every icon in the app is. Their lanes are 24 dp at the least: an
//   Android glyph's box grows with the OS font (src/ui/Icon), so at 1.3 every row's icon lane
//   grows alike to hold it rather than let it spill.
// - The micro label's 90% width cannot be drawn in React Native, and Paper's Mona Sans and Geist
//   Mono are not bundled: the system faces stand in.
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
import { segmentInk } from '~/ui/Segmented'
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

// Each row's leading icon: the board's MobileListRow icon (its Lucide name beside it), as the
// platform's glyph, an SF Symbol on iOS and a Material Symbol on Android.
const ICONS = {
  /** server */
  server: { ios: 'server.rack', android: 'dns' },
  /** lock */
  appLock: { ios: 'lock', android: 'lock' },
  /** not on the boards, which draw the Play build: an app update */
  updateCheck: { ios: 'arrow.down.app', android: 'system_update' },
  /** eye-off */
  hideContent: { ios: 'eye.slash', android: 'visibility_off' },
  /** zap */
  oneTap: { ios: 'bolt', android: 'bolt' },
  /** activity */
  diagnostics: { ios: 'waveform.path.ecg', android: 'ecg' },
  /** archive */
  backup: { ios: 'archivebox', android: 'archive' },
  /** smartphone */
  lostPhone: { ios: 'iphone', android: 'smartphone' },
  /** circle-question-mark */
  help: { ios: 'questionmark.circle', android: 'help' },
  /** shield */
  privacy: { ios: 'shield', android: 'shield' },
} as const satisfies Record<string, IconName>

// The platform's mono face, as the app's other mono words use it (Paper's Geist Mono is not bundled).
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** The title band's least height (MobileHeader's 56). */
export const TITLE_MIN_HEIGHT = 56
/** A link or switch row's least height (MobileListRow's 52). */
export const ROW_MIN_HEIGHT = 52
/** A row's least height with a line under its title (MobileListRow's 60, with its detail). */
export const ROW_DETAIL_MIN_HEIGHT = 60
/** A Theme or Lock after segment's least height: the Segmented at size 44, its inset inside. */
export const CHOICE_MIN_HEIGHT = 44

/** `account-label-server`: a section's micro label, by the section's key. */
export const labelId = (key: string) => `account-label-${key}`
/** `account-info-server`: a section's block of lines, by its key. */
export const infoId = (key: string) => `account-info-${key}`

/** The Account tab's colours for one look: literal copies of the board's values. */
export type AccountLook = {
  /** The title band's ground. */
  canvas: string
  /** The body's ground, a block of lines and a row at rest. */
  surface: string
  /** A pressed row's ground (see the departure above), and a Segmented's track. */
  raised: string
  /** The rule under the title band, and above and below a section's rows. */
  line: string
  /** The rule beneath a block of lines, and between one row and the next. */
  grid: string
  /** The title; a row's title; a block's lines; the mark. */
  text: string
  /** A row's icon, a caption, a row's value, and a segment's word at rest. */
  text2: string
  /** A section's micro label; a row's chevron or external-link mark. */
  text3: string
}

// From the boards (AccountBody CaEL, MobileHeader CaE1, MobileSection CaE8, MobileListRow CaE7,
// Segmented Ca1I) of the Paper file "OpenAlgo Mobile v3", each look's roles of these names (the
// Foundations page's colour tokens, src/ui/v3-tokens.ts).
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

  // Settings' rows, in order: which one is the section's last (it carries no rule of its own)
  const lockAfter = prefs.appLock && lockAvailable
  const updateCheck = hasUpdateCheck()
  const hideContent = Platform.OS === 'android'

  const body = [styles.body, { color: look.text }]
  const caption = [styles.caption, { color: look.text2 }]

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

      <View style={styles.sections}>
        <View style={styles.section}>
          <Label id="server" look={look} words="Server" />
          <Rows testID="account-server-rows" look={look}>
            <Info id="server" look={look}>
              <Text testID="account-url" style={[styles.mono, { color: look.text }]}>
                {profile.restOrigin}
              </Text>
              <Text testID="account-version" style={caption}>
                {`${PRODUCT_NAMES[profileProduct(profile)]} ${profile.serverVersion ?? ACCOUNT_COPY.versionUnknown}`}
              </Text>
              <Text
                testID="account-broker"
                style={caption}
              >{`Broker: ${broker ?? 'unknown'}`}</Text>
              <Text testID="account-feed" style={caption}>
                {profile.feedMode === 'live'
                  ? 'Live feed'
                  : 'Polling: prices refresh every few seconds'}
              </Text>
            </Info>
            <LinkRow
              testID="link-server"
              icon={ICONS.server}
              title="Server settings"
              accessory="chevron"
              look={look}
              last
              onPress={() => router.push('/account/server')}
            />
          </Rows>
        </View>

        <SignInGroup />

        <View style={styles.section}>
          <Label id="mode" look={look} words="Trading mode" />
          <Rows testID="account-mode-rows" look={look}>
            <Info id="mode" look={look}>
              {conn.semiAutoSeen ? (
                <Text testID="analyzer-semi-auto" style={caption}>
                  {ACCOUNT_COPY.semiAuto}
                </Text>
              ) : (
                <>
                  <Text testID="analyzer-mode" style={[styles.strong, { color: look.text }]}>
                    {mode === 'analyze' ? 'ANALYZE (sandbox)' : 'LIVE'}
                  </Text>
                  {/* the switch changes every surface of the install: not for a device (design 8.5) */}
                  <Text testID="analyzer-device" style={caption}>
                    {SIGN_IN_COPY.analyzerDevice}
                  </Text>
                </>
              )}
            </Info>
          </Rows>
        </View>

        <View style={styles.section}>
          <Label id="broker" look={look} words="Broker" />
          <Rows testID="account-broker-rows" look={look}>
            <Info id="broker" look={look}>
              <Text testID="broker-status" style={body}>
                {BROKER_TEXT[conn.brokerSession]}
              </Text>
              {conn.brokerSession === 'logged_out' ? (
                <View style={styles.buttonLane}>
                  <Button testID="broker-login" title={ACCOUNT_COPY.login} onPress={openLogin} />
                </View>
              ) : null}
            </Info>
          </Rows>
        </View>

        <View style={styles.section}>
          <Label id="settings" look={look} words="Settings" />
          <Rows testID="account-settings-rows" look={look}>
            <Info id="theme" look={look}>
              <Text testID="theme-label" style={body}>
                Theme
              </Text>
              <Choices
                testID="theme-choices"
                scheme={scheme}
                look={look}
                options={THEMES.map((t) => ({
                  testID: `theme-${t}`,
                  label: t[0]?.toUpperCase() + t.slice(1),
                  on: prefs.theme === t,
                  onPress: () => prefs.setPrefs({ theme: t }),
                }))}
              />
            </Info>

            <SwitchRow
              testID="row-app-lock"
              icon={ICONS.appLock}
              title="App lock"
              look={look}
              last={!lockAfter && !updateCheck && !hideContent}
              detail={
                lockAvailable ? null : (
                  <Text testID="app-lock-unavailable" style={caption}>
                    {ACCOUNT_COPY.noPasscode}
                  </Text>
                )
              }
            >
              <Switch
                testID="pref-app-lock"
                accessibilityLabel="App lock"
                value={prefs.appLock && lockAvailable}
                disabled={!lockAvailable}
                onValueChange={(v) => prefs.setPrefs({ appLock: v })}
              />
            </SwitchRow>
            {lockAfter ? (
              <Info id="lock-after" look={look}>
                <Text testID="lock-after-label" style={body}>
                  Lock after
                </Text>
                <Choices
                  testID="lock-after-choices"
                  scheme={scheme}
                  look={look}
                  options={LOCK_AFTER.map((o) => ({
                    testID: `lock-after-${o.ms}`,
                    label: o.label,
                    on: prefs.lockAfterMs === o.ms,
                    onPress: () => prefs.setPrefs({ lockAfterMs: o.ms }),
                  }))}
                />
              </Info>
            ) : null}

            {/* the GitHub build's update check; Play updates the Play build (owner 2026-12-03) */}
            {updateCheck ? (
              <SwitchRow
                testID="row-update-check"
                icon={ICONS.updateCheck}
                title={ACCOUNT_COPY.updateCheck}
                look={look}
                last={!hideContent}
                detail={
                  <>
                    <Text testID="update-caption" style={caption}>
                      {ACCOUNT_COPY.updateCaption}
                    </Text>
                    {update && prefs.updateCheck ? (
                      <Text testID="account-update" style={body}>
                        {`Version ${update.version} is available`}
                      </Text>
                    ) : null}
                  </>
                }
              >
                <Switch
                  testID="pref-update-check"
                  accessibilityLabel={ACCOUNT_COPY.updateCheck}
                  value={prefs.updateCheck}
                  onValueChange={(v) => prefs.setPrefs({ updateCheck: v })}
                />
              </SwitchRow>
            ) : null}
            {hideContent ? (
              <SwitchRow
                testID="row-hide-content"
                icon={ICONS.hideContent}
                title={ACCOUNT_COPY.hideContent}
                look={look}
                last
              >
                <Switch
                  testID="pref-hide-content"
                  accessibilityLabel={ACCOUNT_COPY.hideContent}
                  value={prefs.hideContentAndroid}
                  onValueChange={(v) => prefs.setPrefs({ hideContentAndroid: v })}
                />
              </SwitchRow>
            ) : null}
          </Rows>
        </View>

        <Rows testID="account-links" look={look}>
          {/* the chart's one-tap switch and its defaults: its own screen (owner, 2026-11-28) */}
          <LinkRow
            testID="link-one-tap"
            icon={ICONS.oneTap}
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
            icon={ICONS.diagnostics}
            title="Diagnostics"
            accessory="chevron"
            look={look}
            onPress={() => router.push('/account/diagnostics')}
          />
          <LinkRow
            testID="link-backup"
            icon={ICONS.backup}
            title="Back up and restore"
            accessory="chevron"
            look={look}
            onPress={() => router.push(backupHref())}
          />
          <LinkRow
            testID="link-lost-phone"
            icon={ICONS.lostPhone}
            title="Lost phone"
            accessory="chevron"
            look={look}
            onPress={() => router.push('/account/lost-phone')}
          />
          {/* Help, whose About keeps the disclosure reachable after onboarding (controller ruling) */}
          <LinkRow
            testID="link-help"
            icon={ICONS.help}
            title={ACCOUNT_COPY.help}
            accessory="chevron"
            look={look}
            onPress={() => router.push('/help')}
          />
          {/* in the browser, in both builds (owner 2026-12-04; Play asks for it in the app) */}
          <LinkRow
            testID="link-privacy"
            icon={ICONS.privacy}
            title={ACCOUNT_COPY.privacy}
            accessory="external"
            look={look}
            last
            onPress={openPrivacy}
          />
        </Rows>

        <View style={styles.section} testID="account-about">
          <Label id="about" look={look} words="About" />
          <Rows testID="account-about-rows" look={look}>
            <View
              testID={infoId('about')}
              style={[styles.about, { backgroundColor: look.surface }]}
            >
              {/* Decorative: the app name beside it says OpenAlgo. */}
              <BrandMark testID="about-mark" size={40} color={look.text} decorative />
              <View style={styles.aboutLines}>
                <Text testID="app-name" style={[styles.strong, { color: look.text }]}>
                  {Constants.expoConfig?.name ?? 'OpenAlgo'}
                </Text>
                <Text testID="app-version" style={caption}>
                  {`Version ${Constants.expoConfig?.version ?? 'unknown'}`}
                </Text>
              </View>
            </View>
          </Rows>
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

/** A section's lines in their block among its rows, a rule in the grid colour beneath. */
function Info({ id, look, children }: { id: string; look: AccountLook; children: ReactNode }) {
  return (
    <View
      testID={infoId(id)}
      style={[styles.info, { backgroundColor: look.surface, borderBottomColor: look.grid }]}
    >
      {children}
    </View>
  )
}

/** A row's leading icon: 20 dp in its 24 dp lane, in text 2. */
function Lead({ testID, icon, look }: { testID: string; icon: IconName; look: AccountLook }) {
  return (
    <View style={styles.lane}>
      <Icon testID={`icon-${testID}`} name={icon} size={20} color={look.text2} />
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
  icon,
  title,
  accessory,
  look,
  value,
  last = false,
  onPress,
}: {
  testID: string
  icon: IconName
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
          minHeight: ROW_MIN_HEIGHT,
          backgroundColor: pressed ? look.raised : look.surface,
          borderBottomColor: look.grid,
          borderBottomWidth: last ? 0 : 1,
        },
      ]}
    >
      <Lead testID={testID} icon={icon} look={look} />
      <Text style={[styles.rowTitle, styles.fill, { color: look.text }]}>{title}</Text>
      {value}
      <View style={styles.lane}>
        <Icon
          testID={`${testID}-${accessory}`}
          name={external ? EXTERNAL : CHEVRON}
          size={16}
          color={look.text3}
        />
      </View>
    </Pressable>
  )
}

/**
 * A MobileListRow with a trailing switch: the icon, the title with its lines under it if any (the
 * row's detail), and the switch in its 44 dp lane. Ruled off from the next by the grid colour; the
 * section's last row has no rule of its own.
 */
function SwitchRow({
  testID,
  icon,
  title,
  look,
  detail,
  last = false,
  children,
}: {
  testID: string
  icon: IconName
  title: string
  look: AccountLook
  detail?: ReactNode
  last?: boolean
  children: ReactNode
}) {
  return (
    <View
      testID={testID}
      style={[
        styles.row,
        {
          minHeight: detail ? ROW_DETAIL_MIN_HEIGHT : ROW_MIN_HEIGHT,
          backgroundColor: look.surface,
          borderBottomColor: look.grid,
          borderBottomWidth: last ? 0 : 1,
        },
      ]}
    >
      <Lead testID={testID} icon={icon} look={look} />
      <View style={styles.rowText}>
        <Text style={[styles.rowTitle, { color: look.text }]}>{title}</Text>
        {detail}
      </View>
      <View style={styles.switchLane}>{children}</View>
    </View>
  )
}

/**
 * A Segmented whose segments take presses: one of a set of choices, each telling a screen reader
 * whether it is the chosen one, with the Button's light tap. The chosen one takes the app's one
 * selected look (src/ui/Segmented segmentInk).
 */
function Choices({
  testID,
  scheme,
  look,
  options,
}: {
  testID: string
  scheme: Scheme
  look: AccountLook
  options: { testID: string; label: string; on: boolean; onPress: () => void }[]
}) {
  return (
    <View testID={testID} style={[styles.track, { backgroundColor: look.raised }]}>
      {options.map((o) => {
        const ink = segmentInk(scheme, o.on)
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
              style={[styles.plate, { backgroundColor: ink.fill, borderColor: ink.edge }]}
            >
              <Text style={[styles.choiceText, { color: ink.text, fontWeight: ink.weight }]}>
                {o.label}
              </Text>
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
  // the screen pads 16, each section's micro label 20 under what is over it
  sections: { paddingHorizontal: 16, paddingTop: 20, gap: 20 },
  // MobileSection: the micro label 8 dp over the rows
  section: { gap: 8 },
  // MobileSection's micro label: 12 on a 16 dp line, 500, tracked 0.06em, in capitals
  label: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: 0.72,
    textTransform: 'uppercase',
  },
  // the screen pads 16; the rows run full bleed, their own 16 at the edge
  rows: { marginHorizontal: -16, borderTopWidth: 1, borderBottomWidth: 1 },
  // AccountBody's block of lines: 16 at the sides, 14 above and below, 4 apart, a rule beneath
  info: { paddingHorizontal: 16, paddingVertical: 14, gap: 4, borderBottomWidth: 1 },
  // a block's line: 16 on a 24 dp line, 400
  body: { fontSize: 16, lineHeight: 24, fontWeight: '400' },
  // a block's strong line: 16 on a 24 dp line, 600
  strong: { fontSize: 16, lineHeight: 24, fontWeight: '600' },
  // a block's address: the body line in mono
  mono: { fontFamily: MONO_FONT, fontSize: 16, lineHeight: 24, fontWeight: '400' },
  // a caption: 12 on a 16 dp line
  caption: { fontSize: 12, lineHeight: 16 },
  // MobileListRow's title: 16 on a 24 dp line, 500
  rowTitle: { fontSize: 16, lineHeight: 24, fontWeight: '500' },
  // MobileListRow's value: 14 on a 20 dp line
  value: { fontSize: 14, lineHeight: 20 },
  fill: { flex: 1, minWidth: 0 },
  // MobileListRow: 16 in at the left and 12 at the right, 8 above and below, 12 between its parts
  row: {
    paddingLeft: 16,
    paddingRight: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  // MobileListRow's text: the title and its lines under it, 2 apart
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  // MobileListRow's icon and trailing-mark lanes: 24 dp, the glyph centred; on Android a glyph's
  // box grows with the OS font (src/ui/Icon iconBox), and every row's lane grows with it alike
  lane: { minWidth: 24, alignItems: 'center', justifyContent: 'center' },
  // the switch's 44 dp lane (the platform's switch is wider than 44 on iOS: the lane grows to it)
  switchLane: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  // the board's 6 dp over the segments (under the block's 4 dp gap), radius 6, 2 dp in; the inset
  // runs inside each 44 dp target
  track: { marginTop: 6, flexDirection: 'row', paddingHorizontal: 2, borderRadius: 6 },
  choice: { flex: 1, minWidth: 0, minHeight: CHOICE_MIN_HEIGHT, paddingVertical: 2 },
  plate: {
    flex: 1,
    paddingHorizontal: 11,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  choiceText: { fontSize: 14, lineHeight: 20 },
  // the board's 8 dp over the login button (under the block's 4 dp gap)
  buttonLane: { paddingTop: 8 },
  // the board's About row: the mark and the lines 12 apart, 16 at the sides, 14 above and below
  about: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  // the name over the version, 2 apart
  aboutLines: { flex: 1, minWidth: 0, gap: 2 },
})
