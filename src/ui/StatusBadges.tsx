import { StyleSheet, View } from 'react-native'
import type { FeedState } from '~/core/realtime/types'
import type { BrokerSession } from '~/core/services/connection'
import { Badge } from './Badge'

/**
 * The connection badges, in a fixed order: transport, feed, broker session, a view-only sign-in,
 * then the mode. A screen whose header already shows the mode (the chart, a tool) passes
 * `mode={false}`, so the screen shows one LIVE or ANALYZE badge, not two. `viewOnly` is a device
 * signed in without Trading (device sign-in design 8.5): every order it sends is refused unsent.
 * `maxFontSizeMultiplier` bounds every badge's label (Badge's), as the chart's overlay line does.
 */
export function StatusBadges({
  transport,
  feed,
  brokerSession,
  analyzer,
  mode = true,
  viewOnly = false,
  maxFontSizeMultiplier,
}: {
  transport: 'https' | 'http'
  feed: FeedState
  brokerSession: BrokerSession
  analyzer: 'live' | 'analyze' | 'unknown'
  mode?: boolean
  viewOnly?: boolean
  maxFontSizeMultiplier?: number
}) {
  const scale = maxFontSizeMultiplier
  return (
    <View style={styles.row}>
      {transport === 'http' ? (
        <Badge
          testID="badge-http"
          label="Not encrypted"
          tone="warning"
          maxFontSizeMultiplier={scale}
        />
      ) : null}
      {feed === 'polling' ? (
        <Badge
          testID="badge-polling"
          label="Polling"
          tone="warning"
          maxFontSizeMultiplier={scale}
        />
      ) : null}
      {brokerSession === 'logged_out' ? (
        <Badge
          testID="badge-broker"
          label="Broker logged out"
          tone="danger"
          maxFontSizeMultiplier={scale}
        />
      ) : null}
      {viewOnly ? (
        <Badge
          testID="badge-view-only"
          label="View only"
          tone="warning"
          maxFontSizeMultiplier={scale}
        />
      ) : null}
      {!mode ? null : analyzer === 'live' ? (
        <Badge testID="mode-badge" label="LIVE" tone="danger" maxFontSizeMultiplier={scale} />
      ) : analyzer === 'analyze' ? (
        <Badge testID="mode-badge" label="ANALYZE" tone="analyze" maxFontSizeMultiplier={scale} />
      ) : (
        <Badge testID="mode-badge" label="—" tone="neutral" maxFontSizeMultiplier={scale} />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
})
