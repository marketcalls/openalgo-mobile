import { Pressable, StyleSheet, View } from 'react-native'
import type { Instrument } from '~/core/http/schemas'
import { isQuoteOnly } from '~/market/instruments/exchanges'
import { Badge } from '~/ui/Badge'
import { Icon, type IconName } from '~/ui/Icon'
import { ListRow } from '~/ui/ListRow'
import { useTheme } from '~/ui/theme'

const OPEN: IconName = { ios: 'chevron.right', android: 'chevron_right' }
const ADD: IconName = { ios: 'plus.circle', android: 'add_circle' }
const IN_LIST: IconName = { ios: 'checkmark.circle.fill', android: 'check_circle' }

/** The line under the symbol: name, exchange, then expiry and strike when it is a contract. */
export function describe(row: Instrument): string {
  const parts: string[] = []
  if (row.name) parts.push(row.name)
  parts.push(row.exchange)
  if (row.expiry) parts.push(row.expiry)
  if (row.strike != null && row.strike > 0) parts.push(String(row.strike))
  return parts.join(' · ')
}

/**
 * One result. Its toggle, at the right edge, is the current watchlist's (design 8.4): a tick while
 * the symbol is in that list, which removes it, else a plus, which adds it, unless the list is
 * full. A full list's plus takes the touch and does nothing, so the row under it does not open.
 */
export function ResultRow({
  row,
  inList,
  full,
  listName,
  onPress,
  onToggle,
  onOpen,
}: {
  row: Instrument
  /** The symbol is in the current list. */
  inList: boolean
  /** The current list holds as many symbols as it can. */
  full: boolean
  /** The current list's name, for the toggle's label. */
  listName: string
  onPress: () => void
  onToggle: () => void
  /** Add mode: a trailing button opens the instrument sheet instead of adding. */
  onOpen?: () => void
}) {
  const { c } = useTheme()
  const id = `${row.exchange}-${row.symbol}`
  const locked = full && !inList
  const label = inList
    ? `Remove ${row.symbol} from ${listName}`
    : locked
      ? 'This list is full'
      : `Add ${row.symbol} to ${listName}`
  return (
    <ListRow
      testID={`search-row-${id}`}
      title={row.symbol}
      subtitle={describe(row)}
      onPress={onPress}
      right={
        <View style={styles.right}>
          {isQuoteOnly(row.exchange) ? <Badge label="Quote only" tone="neutral" /> : null}
          {onOpen ? (
            <Pressable
              testID={`search-open-${id}`}
              accessibilityRole="button"
              accessibilityLabel={`Open ${row.symbol}`}
              onPress={onOpen}
              hitSlop={8}
              style={styles.button}
            >
              <Icon name={OPEN} size={16} color={c.mutedForeground} />
            </Pressable>
          ) : null}
          <Pressable
            testID={`search-toggle-${id}`}
            accessibilityRole="checkbox"
            accessibilityLabel={label}
            accessibilityState={{ checked: inList, disabled: locked }}
            onPress={() => {
              if (!locked) onToggle()
            }}
            style={[styles.button, locked ? styles.locked : null]}
          >
            {inList ? (
              <View testID={`search-added-${id}`}>
                <Icon name={IN_LIST} size={24} color={c.primary} />
              </View>
            ) : (
              <Icon name={ADD} size={24} color={c.foreground} />
            )}
          </Pressable>
        </View>
      }
    />
  )
}

const styles = StyleSheet.create({
  right: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  button: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  locked: { opacity: 0.4 },
})
