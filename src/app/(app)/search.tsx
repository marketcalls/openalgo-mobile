import { useLocalSearchParams } from 'expo-router'
import { SearchScreen } from '~/features/search/screens/SearchScreen'
import { PICK_TOKEN } from '~/market/chart/symbolPick'

/**
 * The search modal: `?addTo=<list id>` adds to that list; `?pick=<token>` hands a row to the
 * chart waiting on that token (a pick param in any other shape is dropped); otherwise a tap opens
 * the symbol.
 */
export default function SearchRoute() {
  const { addTo, pick } = useLocalSearchParams<{ addTo?: string; pick?: string }>()
  return (
    <SearchScreen
      addTo={addTo || undefined}
      pick={typeof pick === 'string' && PICK_TOKEN.test(pick) ? pick : undefined}
    />
  )
}
