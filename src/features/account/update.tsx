// The app update check and its banner over the tabs: "Version x is available", with View and
// Dismiss.
// The v3 look: no board in the Paper file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3) draws
// this banner. It sits where the shell banners sit, above the tab content, so it follows the
// "ShellBanner" component (CaF0) in its neutral tone, read from the component's code and from its
// instances on the board "Watchlist / Live dark / Banners" (a723, page "PaK Watchlist"; they draw
// the danger and warning tones only), with each look's colour tokens (src/ui/v3-tokens.ts):
// - The raised ground with a 3 dp rule at its left in text 2 (the neutral tone's colour) and a
//   1 dp foot in the line colour; 12 dp from the top, 8 from the bottom, 13 in at the left (inside
//   the rule) and 16 at the right; 12 dp between the glyph and the words.
// - The glyph is the neutral tone's "info", 18, in text 2, 2 dp down.
// - The words are 14 on a 20 dp line in the text colour; 4 dp under them the word buttons, 16 dp
//   apart, each in a box at least 36 high, 14 (600) on a 20 dp line: the first (View) in the text
//   colour, the next (Dismiss) in text 2.
// Departures, each to keep what the banner already promised:
// - Each word button keeps its 8 dp of slop on every side and is at least 44 wide, so it answers
//   to a target at least 52 high and 60 wide (the board's box is 36 high and as wide as its word):
//   View, a word narrower than 44 dp, stands a little further from Dismiss than the board draws.
// - The words and the word buttons grow with the OS font, uncapped, as they did, so the box is at
//   least 36 high rather than exactly, and the word buttons still wrap to a second line, as they
//   did, where the board keeps them on one.
// - The glyph is the platform's (SF Symbols, Material Symbols) standing in for the kit's Lucide
//   "info"; Paper sets Mona Sans, which the app does not bundle: the system face stands in.
// If the ShellBanner changes, or a board draws this banner, change this and update.look.test.tsx.
import Constants from 'expo-constants'
import { useEffect, useState } from 'react'
import { Linking, Pressable, StyleSheet, View } from 'react-native'
import { usePrefs } from '~/core/config/prefs'
import { log } from '~/core/log/logger'
import { hasUpdateCheck } from '~/core/platform/distribution'
import { defaultDeps } from '~/core/services/deps'
import {
  checkForUpdate,
  dismissUpdate,
  noticeFor,
  readUpdateState,
  type UpdateNotice,
} from '~/core/update/check'
import { Icon, type IconName } from '~/ui/Icon'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'

/** The update banner's colours for one look: literal copies of the spec's values. */
export type UpdateBannerLook = {
  /** The banner's ground. */
  raised: string
  /** The 1 dp foot under the banner. */
  line: string
  /** The words and the first word button (View). */
  text: string
  /** The neutral tone: the rule at the left, the glyph, and the next word button (Dismiss). */
  text2: string
}

// From the ShellBanner component (CaF0) of the Paper file "OpenAlgo Mobile v3", neutral tone:
// each look's roles of these names (the Foundations page's colour tokens, as --color-dark-* and
// --color-light-*).
const UPDATE_BANNER_DARK: UpdateBannerLook = {
  raised: '#131313',
  line: '#1e1e1e',
  text: '#f3f3f3',
  text2: '#ababab',
}

const UPDATE_BANNER_LIGHT: UpdateBannerLook = {
  raised: '#f6f6f6',
  line: '#e3e3e3',
  text: '#0f0f0f',
  text2: '#525252',
}

/** The update banner's colours for one look (Live light or Live dark). */
export function updateBannerLook(scheme: Scheme): UpdateBannerLook {
  return scheme === 'dark' ? UPDATE_BANNER_DARK : UPDATE_BANNER_LIGHT
}

/** The neutral tone's glyph: Lucide "info" in the kit. */
const INFO: IconName = { ios: 'info.circle', android: 'info' }

/** A word button's slop on every side, as the banner's actions always had. */
export const UPDATE_ACTION_SLOP = 8

const appVersion = () => Constants.expoConfig?.version ?? '0.0.0'

/** One check at a time, however many mounts ask. */
let inFlight: Promise<UpdateNotice | null> | null = null

/** The GitHub build's check; the Play build never calls checkForUpdate (Play updates it). */
function runCheck(): Promise<UpdateNotice | null> {
  if (!hasUpdateCheck()) return Promise.resolve(null)
  if (!inFlight) {
    inFlight = checkForUpdate({
      fetch: defaultDeps.fetch,
      kv: defaultDeps.kv,
      now: defaultDeps.now,
      appVersion: appVersion(),
      enabled: usePrefs.getState().updateCheck,
    }).finally(() => {
      inFlight = null
    })
  }
  return inFlight
}

/** For tests: forget a check that never settled. */
export function resetUpdateCheck() {
  inFlight = null
}

/**
 * The tabs layout's check. It waits for the saved prefs, since the default is "on" and a saved
 * "off" must win before anything is sent. The Play build never checks, whatever the pref says.
 */
export function useUpdateNotice(): { notice: UpdateNotice | null; dismiss: () => void } {
  const updateCheck = usePrefs((p) => p.updateCheck) && hasUpdateCheck()
  const [notice, setNotice] = useState<UpdateNotice | null>(null)

  useEffect(() => {
    let live = true
    const run = () => {
      runCheck()
        .then((n) => live && setNotice(n))
        .catch(() => {})
    }
    if (!updateCheck) {
      setNotice(null)
      return
    }
    if (usePrefs.persist.hasHydrated()) {
      run()
      return () => {
        live = false
      }
    }
    const off = usePrefs.persist.onFinishHydration(run)
    return () => {
      live = false
      off()
    }
  }, [updateCheck])

  const dismiss = () => {
    if (!notice) return
    const v = notice.version
    setNotice(null)
    dismissUpdate(defaultDeps.kv, v).catch((e) => log.warn('update', 'could not dismiss', e))
  }
  return { notice, dismiss }
}

/**
 * The stored result, for the Account screen (it never starts a check). None in the Play build,
 * even when a GitHub install it updated left one behind.
 */
export function useStoredUpdate(): UpdateNotice | null {
  const [notice, setNotice] = useState<UpdateNotice | null>(null)
  useEffect(() => {
    if (!hasUpdateCheck()) return
    let live = true
    readUpdateState(defaultDeps.kv).then((s) => live && setNotice(noticeFor(s, appVersion())))
    return () => {
      live = false
    }
  }, [])
  return notice
}

/** The ShellBanner in its neutral tone: the notice, then View (strongest) and Dismiss. */
export function UpdateBanner({
  notice,
  onDismiss,
}: {
  notice: UpdateNotice
  onDismiss: () => void
}) {
  const look = updateBannerLook(useTheme().scheme)
  const actions = [
    {
      testID: 'update-view',
      label: 'View',
      onPress: () =>
        Linking.openURL(notice.url).catch((e) => log.warn('update', 'could not open', e)),
    },
    { testID: 'update-dismiss', label: 'Dismiss', onPress: onDismiss },
  ]
  return (
    <View
      testID="update-banner"
      style={[
        styles.banner,
        { backgroundColor: look.raised, borderLeftColor: look.text2, borderBottomColor: look.line },
      ]}
    >
      <View style={styles.glyph}>
        <Icon testID="update-banner-icon" name={INFO} size={18} color={look.text2} />
      </View>
      <View style={styles.body}>
        <Text style={[styles.text, { color: look.text }]}>
          {`Version ${notice.version} is available`}
        </Text>
        <View style={styles.actions}>
          {actions.map((a, i) => (
            <Pressable
              key={a.testID}
              testID={a.testID}
              accessibilityRole="button"
              onPress={a.onPress}
              hitSlop={UPDATE_ACTION_SLOP}
              style={styles.action}
            >
              <Text style={[styles.actionText, { color: i === 0 ? look.text : look.text2 }]}>
                {a.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  // the ShellBanner: 12 from the top, 8 from the bottom, 13 in at the left inside its 3 dp rule,
  // 16 at the right, 12 between its glyph and its words; a 1 dp foot
  banner: {
    flexDirection: 'row',
    gap: 12,
    paddingTop: 12,
    paddingBottom: 8,
    paddingLeft: 13,
    paddingRight: 16,
    borderLeftWidth: 3,
    borderBottomWidth: 1,
  },
  glyph: { paddingTop: 2 },
  body: { flex: 1, minWidth: 0, gap: 4 },
  text: { fontSize: 14, lineHeight: 20 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  // a word button: 36 high, 44 wide at the least (its slop makes the target 52 by 60 at the least)
  action: { minHeight: 36, minWidth: 44, justifyContent: 'center' },
  actionText: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
})
