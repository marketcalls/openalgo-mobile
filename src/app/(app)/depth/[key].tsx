import { useLocalSearchParams } from 'expo-router'
import { DepthScreen } from '~/features/depth/screens/DepthScreen'
import { SheetBack } from '~/features/instrument/screens/overSheet'
import { parseKey } from '~/market/links'
import { EmptyState } from '~/ui/EmptyState'

/** Quote and market depth for `exchange:symbol`; a malformed link says so. Opened from the
 *  instrument sheet (`from`), its Back returns to the sheet (overSheet.tsx). */
export default function DepthRoute() {
  const { key, from } = useLocalSearchParams<{ key: string; from?: string }>()
  const k = parseKey(key ?? '')
  if (!k) return <EmptyState title="This link is incomplete." />
  return (
    <>
      <SheetBack from={from} exchange={k.exchange} symbol={k.symbol} />
      <DepthScreen exchange={k.exchange} symbol={k.symbol} />
    </>
  )
}
