// The tabs header's chips (StatusBadges) on a screen that covers the header: the order ticket,
// the GTT ticket, the market depth page and the instrument sheet, whose scrim hides the header's.
// LIVE or ANALYZE as the server was last read, and View only from the same sign-in state as the
// header (`useViewOnly`), with the transport, feed and broker badges the header shows too.
import { View } from 'react-native'
import { useConnection } from '~/core/services/connection'
import { StatusBadges } from '~/ui/StatusBadges'
import { useViewOnly } from '../tradeAccess'

export function ModeChips({ testID = 'mode-chips' }: { testID?: string }) {
  const conn = useConnection()
  const viewOnly = useViewOnly()
  return (
    <View testID={testID}>
      <StatusBadges
        transport={conn.transport}
        feed={conn.feed}
        brokerSession={conn.brokerSession}
        analyzer={conn.analyzer}
        viewOnly={viewOnly}
      />
    </View>
  )
}
