import { useRouter } from 'expo-router'
import { NativeTabs } from 'expo-router/native-tabs'
import { StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useAuthState } from '~/core/auth/contract'
import { useConnection } from '~/core/services/connection'
import { type ShellBanner, shellBanners, useServices } from '~/core/services/services'
import { useAnalyzer } from '~/features/account/api'
import { UpdateBanner, useUpdateNotice } from '~/features/account/update'
import { BrokerBanner } from '~/market/components/SessionBanners'
import { Banner } from '~/ui/Banner'
import { StatusBadges } from '~/ui/StatusBadges'
import { useTheme } from '~/ui/theme'

/** The five tabs, each with its SF Symbol (iOS) and Material icon (Android). */
const TABS = [
  { name: 'index', label: 'Watchlist', sf: 'list.bullet', md: 'list' },
  { name: 'orders', label: 'Orders', sf: 'doc.text', md: 'receipt_long' },
  { name: 'portfolio', label: 'Portfolio', sf: 'briefcase', md: 'work' },
  { name: 'tools', label: 'Tools', sf: 'square.grid.2x2', md: 'apps' },
  { name: 'account', label: 'Account', sf: 'person.crop.circle', md: 'account_circle' },
] as const

/** Five labels fit an item of a 412 dp phone at font scale 1.3 at this size ("Watchlist"). */
const TAB_LABEL_SIZE = 11

export default function TabsLayout() {
  const s = useServices()
  const conn = useConnection()
  // a device signed in without Trading (device sign-in design 8.5)
  const { viewOnly } = useAuthState()
  // the header badge reads conn.analyzer (ruling 10); the app shell reads it too, for a deep link
  useAnalyzer()
  const update = useUpdateNotice()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const { c, ui } = useTheme()
  const banners = shellBanners(conn, s, { go: (href) => router.push(href) })
  const show = (b: ShellBanner) => (
    <Banner key={b.testID} testID={b.testID} tone={b.tone} text={b.text} action={b.action} />
  )

  return (
    <View style={[styles.fill, { backgroundColor: c.background }]}>
      {/* Pinned: solid, over a hairline, so a heading scrolls away under an edge, never under
          the badges (UX review 2026-12-07). */}
      <View
        testID="tabs-header"
        style={[
          styles.header,
          {
            paddingTop: insets.top + 8,
            backgroundColor: c.background,
            borderBottomColor: ui.divider,
          },
        ]}
      >
        <StatusBadges
          transport={conn.transport}
          feed={conn.feed}
          brokerSession={conn.brokerSession}
          analyzer={conn.analyzer}
          viewOnly={viewOnly}
        />
      </View>
      {/* Most serious first: the ban and the sign-in, the broker (ruling 9), then polling. */}
      {banners.filter((b) => b.tone === 'danger').map(show)}
      <BrokerBanner />
      {banners.filter((b) => b.tone !== 'danger').map(show)}
      {update.notice ? <UpdateBanner notice={update.notice} onDismiss={update.dismiss} /> : null}
      <View style={styles.fill}>
        {/* Every tab labelled, as Kite's; Android otherwise labels the active one alone, and
            takes the other icons' colour from its light native theme (faint in dark). */}
        <NativeTabs
          backgroundColor={c.background}
          tintColor={ui.tabActive}
          labelVisibilityMode="labeled"
          iconColor={{ default: ui.tabInactive, selected: ui.tabActive }}
          labelStyle={{
            default: { color: ui.tabInactive, fontSize: TAB_LABEL_SIZE },
            selected: { color: ui.tabActive, fontSize: TAB_LABEL_SIZE, fontWeight: '600' },
          }}
          indicatorColor={ui.tabPill}
          rippleColor={ui.tabPill}
        >
          {TABS.map((t) => (
            <NativeTabs.Trigger
              key={t.name}
              name={t.name}
              contentStyle={{ backgroundColor: c.background }}
            >
              <NativeTabs.Trigger.Label>{t.label}</NativeTabs.Trigger.Label>
              <NativeTabs.Trigger.Icon sf={t.sf} md={t.md} />
            </NativeTabs.Trigger>
          ))}
        </NativeTabs>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { paddingHorizontal: 16, paddingBottom: 8, borderBottomWidth: StyleSheet.hairlineWidth },
})
