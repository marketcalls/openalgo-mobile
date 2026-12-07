// The Account tab (design 7.2): the connection, this phone's device sign-in (device sign-in design
// 12.1), the analyzer mode (read, never switched here: design 8.5), the broker, settings, the way
// to the other account screens, the privacy policy (in the browser), and the app's name and version.
import Constants from 'expo-constants'
import { useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { Linking, Platform, ScrollView, StyleSheet, View } from 'react-native'
import { PRIVACY_POLICY_URL } from '~/core/config/constants'
import { usePrefs } from '~/core/config/prefs'
import { PRODUCT_NAMES } from '~/core/config/product'
import { profileProduct } from '~/core/config/profile'
import { log } from '~/core/log/logger'
import { hasUpdateCheck } from '~/core/platform/distribution'
import { useConnection } from '~/core/services/connection'
import { defaultDeps } from '~/core/services/deps'
import { useServices } from '~/core/services/services'
import { backupHref } from '~/market/links'
import { BrandMark } from '~/ui/BrandMark'
import { Button } from '~/ui/Button'
import { ListRow } from '~/ui/ListRow'
import { Switch } from '~/ui/Switch'
import { Text } from '~/ui/Text'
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

export function AccountScreen() {
  const s = useServices()
  const router = useRouter()
  const conn = useConnection()
  const prefs = usePrefs()
  const mode = useAnalyzer()
  const update = useStoredUpdate()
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

  return (
    <ScrollView contentContainerStyle={styles.body} testID="account-screen">
      <Text variant="title">Account</Text>

      <View style={styles.group}>
        <Text variant="heading">Server</Text>
        <Text testID="account-url">{profile.restOrigin}</Text>
        <Text variant="caption" tone="muted" testID="account-version">
          {`${PRODUCT_NAMES[profileProduct(profile)]} ${profile.serverVersion ?? ACCOUNT_COPY.versionUnknown}`}
        </Text>
        <Text variant="caption" tone="muted">{`Broker: ${broker ?? 'unknown'}`}</Text>
        <Text variant="caption" tone="muted" testID="account-feed">
          {profile.feedMode === 'live' ? 'Live feed' : 'Polling: prices refresh every few seconds'}
        </Text>
      </View>
      <View style={styles.rows}>
        <ListRow
          testID="link-server"
          title="Server settings"
          accessory="chevron"
          onPress={() => router.push('/account/server')}
        />
      </View>

      <SignInGroup />

      <View style={styles.group}>
        <Text variant="heading">Trading mode</Text>
        {conn.semiAutoSeen ? (
          <Text testID="analyzer-semi-auto" tone="muted">
            {ACCOUNT_COPY.semiAuto}
          </Text>
        ) : (
          <>
            <Text>{mode === 'analyze' ? 'ANALYZE (sandbox)' : 'LIVE'}</Text>
            {/* the switch changes every surface of the install: not for a device (design 8.5) */}
            <Text testID="analyzer-device" variant="caption" tone="muted">
              {SIGN_IN_COPY.analyzerDevice}
            </Text>
          </>
        )}
      </View>

      <View style={styles.group}>
        <Text variant="heading">Broker</Text>
        <Text testID="broker-status">{BROKER_TEXT[conn.brokerSession]}</Text>
        {conn.brokerSession === 'logged_out' ? (
          <Button testID="broker-login" title={ACCOUNT_COPY.login} onPress={openLogin} />
        ) : null}
      </View>

      <View style={styles.group}>
        <Text variant="heading">Settings</Text>
        <Text>Theme</Text>
        <View style={styles.row}>
          {THEMES.map((t) => (
            <View key={t} style={styles.fill}>
              <Button
                testID={`theme-${t}`}
                title={t[0]?.toUpperCase() + t.slice(1)}
                selected={prefs.theme === t}
                variant={prefs.theme === t ? 'primary' : 'secondary'}
                onPress={() => prefs.setPrefs({ theme: t })}
              />
            </View>
          ))}
        </View>

        <View style={styles.rowBetween}>
          <Text>App lock</Text>
          <Switch
            testID="pref-app-lock"
            accessibilityLabel="App lock"
            value={prefs.appLock && lockAvailable}
            disabled={!lockAvailable}
            onValueChange={(v) => prefs.setPrefs({ appLock: v })}
          />
        </View>
        {lockAvailable ? null : (
          <Text variant="caption" tone="muted" testID="app-lock-unavailable">
            {ACCOUNT_COPY.noPasscode}
          </Text>
        )}
        {prefs.appLock && lockAvailable ? (
          <>
            <Text>Lock after</Text>
            <View style={styles.row}>
              {LOCK_AFTER.map((o) => (
                <View key={o.ms} style={styles.fill}>
                  <Button
                    testID={`lock-after-${o.ms}`}
                    title={o.label}
                    selected={prefs.lockAfterMs === o.ms}
                    variant={prefs.lockAfterMs === o.ms ? 'primary' : 'secondary'}
                    onPress={() => prefs.setPrefs({ lockAfterMs: o.ms })}
                  />
                </View>
              ))}
            </View>
          </>
        ) : null}

        {/* the GitHub build's update check; Play updates the Play build (owner 2026-12-03) */}
        {hasUpdateCheck() ? (
          <>
            <View style={styles.rowBetween}>
              <Text style={styles.fill}>{ACCOUNT_COPY.updateCheck}</Text>
              <Switch
                testID="pref-update-check"
                accessibilityLabel={ACCOUNT_COPY.updateCheck}
                value={prefs.updateCheck}
                onValueChange={(v) => prefs.setPrefs({ updateCheck: v })}
              />
            </View>
            <Text variant="caption" tone="muted">
              {ACCOUNT_COPY.updateCaption}
            </Text>
            {update && prefs.updateCheck ? (
              <Text testID="account-update">{`Version ${update.version} is available`}</Text>
            ) : null}
          </>
        ) : null}
        {Platform.OS === 'android' ? (
          <View style={styles.rowBetween}>
            <Text style={styles.fill}>{ACCOUNT_COPY.hideContent}</Text>
            <Switch
              testID="pref-hide-content"
              accessibilityLabel={ACCOUNT_COPY.hideContent}
              value={prefs.hideContentAndroid}
              onValueChange={(v) => prefs.setPrefs({ hideContentAndroid: v })}
            />
          </View>
        ) : null}
      </View>

      <View testID="account-links" style={styles.rows}>
        {/* the chart's one-tap switch and its defaults: its own screen (owner, 2026-11-28) */}
        <ListRow
          testID="link-one-tap"
          title={ACCOUNT_COPY.oneTap}
          accessory="chevron"
          right={
            <Text tone="muted" testID="link-one-tap-state">
              {prefs.chartOneTap ? 'On' : 'Off'}
            </Text>
          }
          onPress={() => router.push('/account/one-tap')}
        />
        <ListRow
          testID="link-diagnostics"
          title="Diagnostics"
          accessory="chevron"
          onPress={() => router.push('/account/diagnostics')}
        />
        <ListRow
          testID="link-backup"
          title="Back up and restore"
          accessory="chevron"
          onPress={() => router.push(backupHref())}
        />
        <ListRow
          testID="link-lost-phone"
          title="Lost phone"
          accessory="chevron"
          onPress={() => router.push('/account/lost-phone')}
        />
        {/* Help, whose About keeps the disclosure reachable after onboarding (controller ruling) */}
        <ListRow
          testID="link-help"
          title={ACCOUNT_COPY.help}
          accessory="chevron"
          onPress={() => router.push('/help')}
        />
        {/* in the browser, in both builds (owner 2026-12-04; Play asks for it in the app) */}
        <ListRow
          testID="link-privacy"
          title={ACCOUNT_COPY.privacy}
          accessory="external"
          onPress={openPrivacy}
        />
      </View>
      <View style={styles.group} testID="account-about">
        <Text variant="heading">About</Text>
        <View style={styles.about}>
          {/* Decorative: the app name beside it says OpenAlgo. */}
          <BrandMark testID="about-mark" size={40} decorative />
          <View style={styles.fill}>
            <Text testID="app-name">{Constants.expoConfig?.name ?? 'OpenAlgo'}</Text>
            <Text variant="caption" tone="muted" testID="app-version">
              {`Version ${Constants.expoConfig?.version ?? 'unknown'}`}
            </Text>
          </View>
        </View>
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 20 },
  group: { gap: 8 },
  row: { flexDirection: 'row', gap: 8 },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  fill: { flex: 1 },
  // the screen pads 16; a row's own 16 sits at the edge, its text in line with the headings
  rows: { marginHorizontal: -16 },
  about: { flexDirection: 'row', alignItems: 'center', gap: 12 },
})
