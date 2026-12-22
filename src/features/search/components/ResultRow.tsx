import { Platform, Pressable, StyleSheet, View } from 'react-native'
import type { Instrument } from '~/core/http/schemas'
import { isQuoteOnly } from '~/market/instruments/exchanges'
import { Icon, type IconName } from '~/ui/Icon'
import { Tag } from '~/ui/Tag'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import { displayOf } from '../rank'

const OPEN: IconName = { ios: 'chevron.right', android: 'chevron_right' }
const ADD: IconName = { ios: 'plus', android: 'add' }
const IN_LIST: IconName = { ios: 'checkmark.circle.fill', android: 'check_circle' }
/** The mono face (the board's Geist Mono; the app does not bundle it, as Tag). */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/**
 * One result: a contract named as a trader says it, its symbol in the line under it (rank.ts's
 * displayOf). Its toggle, at the right edge, is the current watchlist's (design 8.4): a tick while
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
  const { scheme } = useTheme()
  const r = tokens.roles[scheme]
  const id = `${row.exchange}-${row.symbol}`
  const locked = full && !inList
  const shown = displayOf(row)
  // a share's line leads with its company name, the one thing in a row that may be cut: the
  // exchange after it is drawn apart and never shrinks, so a share's NSE and BSE rows always differ
  const company = row.name?.trim() ?? ''
  const cut = company !== '' && shown.subtitle.startsWith(`${company} · `) ? company : ''
  const label = inList
    ? `Remove ${row.symbol} from ${listName}`
    : locked
      ? 'This list is full'
      : `Add ${row.symbol} to ${listName}`
  return (
    <Pressable
      testID={`search-row-${id}`}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: pressed ? r.raised : r.surface, borderBottomColor: r.grid },
      ]}
    >
      <View style={styles.main}>
        {/* the title wraps rather than cut: a contract's strike, side and expiry stay in view */}
        <Text style={[styles.title, { color: r.text, fontFamily: MONO_FONT }]}>{shown.title}</Text>
        {cut ? (
          <View style={styles.line}>
            <Text
              numberOfLines={1}
              variant="caption"
              style={[styles.subtitle, styles.company, { color: r.text3, fontFamily: MONO_FONT }]}
            >
              {cut}
            </Text>
            <Text
              variant="caption"
              style={[styles.subtitle, styles.keep, { color: r.text3, fontFamily: MONO_FONT }]}
            >
              {shown.subtitle.slice(cut.length)}
            </Text>
          </View>
        ) : shown.subtitle ? (
          <Text
            variant="caption"
            style={[styles.subtitle, { color: r.text3, fontFamily: MONO_FONT }]}
          >
            {shown.subtitle}
          </Text>
        ) : null}
      </View>
      <View style={styles.right}>
        {isQuoteOnly(row.exchange) ? <Tag label="Quote only" tone="neutral" mono={false} /> : null}
        {onOpen ? (
          <Pressable
            testID={`search-open-${id}`}
            accessibilityRole="button"
            accessibilityLabel={`Open ${row.symbol}`}
            onPress={onOpen}
            hitSlop={8}
            style={styles.button}
          >
            <Icon name={OPEN} size={18} color={r.text3} />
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
              <Icon name={IN_LIST} size={22} color={r.accent} />
            </View>
          ) : (
            <View style={[styles.plusRing, { borderColor: r.text2 }]}>
              <Icon name={ADD} size={14} color={r.text2} />
            </View>
          )}
        </Pressable>
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: {
    minHeight: 60,
    paddingLeft: 16,
    paddingRight: 8,
    // a wrapped title keeps off the rules; a one-line row stays 60 high at font 1.0 and 1.3
    paddingVertical: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderBottomWidth: 1,
  },
  main: { flex: 1, minWidth: 0, gap: 2 },
  title: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  subtitle: { fontSize: 12, lineHeight: 16 },
  // the company name, then the exchange and what follows it
  line: { flexDirection: 'row' },
  company: { flexShrink: 1 },
  keep: { flexShrink: 0, maxWidth: '100%' },
  right: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  button: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  plusRing: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  locked: { opacity: 0.4 },
})
