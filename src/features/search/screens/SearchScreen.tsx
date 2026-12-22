// The search modal. Browse mode opens the instrument sheet; add mode (`addTo` = a list id) adds
// the symbol to that list, and each row's trailing button opens its sheet instead; pick mode
// (`pick` = the token of the chart that opened it) hands the row back to that chart, which changes
// its instrument in place, and closes. Category tabs filter one search on the phone (0.3.0 design
// 8.3), and each row's toggle adds to or removes from the current watchlist (design 8.4). Before
// a query, the last ten instruments opened, added (by the row or its toggle) or picked here show
// as recent searches.
import { useRouter } from 'expo-router'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  FlatList,
  Platform,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  TextInput,
  View,
} from 'react-native'
import type { Instrument } from '~/core/http/schemas'
import { log } from '~/core/log/logger'
import { deliverSymbolPick } from '~/market/chart/symbolPick'
import { instrumentHref } from '~/market/links'
import { useTrading, useWatchlists } from '~/market/trading'
import { addItem, removeItem, WATCHLIST_LIMITS, type Watchlists } from '~/market/watchlists/model'
import { EmptyState } from '~/ui/EmptyState'
import { ErrorState } from '~/ui/ErrorState'
import { Icon, type IconName } from '~/ui/Icon'
import { Skeleton } from '~/ui/Skeleton'
import { Text } from '~/ui/Text'
import { TOAST_MS } from '~/ui/Toast'
import { useTheme } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import { MAX_QUERY, MAX_RESULTS, useSymbolSearch } from '../api'
import {
  CATEGORY_LABEL,
  CATEGORY_NOUN,
  inCategory,
  SEARCH_CATEGORIES,
  type SearchCategory,
} from '../categories'
import { ResultRow } from '../components/ResultRow'
import { useRecentSearches } from '../recents'

/** The list the Watchlist tab showed last; the first list when the stored id names none. */
const currentOf = (w: Watchlists) => w.lists.find((l) => l.id === w.activeId) ?? w.lists[0]
const FULL_COPY = 'This list is full'
/** The strip's faded edge, in dp (Android). */
const TAB_FADE = 24
/** The mono face (the board's Geist Mono; the app does not bundle it, as Tag). */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })
const SEARCH_ICON: IconName = { ios: 'magnifyingglass', android: 'search' }
const ADD_RESULT = {
  duplicate: 'Already in this list',
  full: `${FULL_COPY} (${WATCHLIST_LIMITS.items})`,
  missing: 'That list no longer exists',
} as const

export function SearchScreen({ addTo, pick }: { addTo?: string; pick?: string }) {
  const { scheme } = useTheme()
  const r = tokens.roles[scheme]
  const router = useRouter()
  const { watchlists } = useTrading()
  const [text, setText] = useState('')
  const [tab, setTab] = useState<SearchCategory>('ALL')
  // The status line is drawn inside this screen: the root ToastHost sits beneath the native
  // modal presentation and can be hidden behind it on iOS.
  const [status, setStatus] = useState<string | null>(null)
  const statusTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const say = (message: string) => {
    if (statusTimer.current) clearTimeout(statusTimer.current)
    setStatus(message)
    statusTimer.current = setTimeout(() => setStatus(null), TOAST_MS)
  }
  useEffect(
    () => () => {
      if (statusTimer.current) clearTimeout(statusTimer.current)
    },
    [],
  )
  const search = useSymbolSearch(text)
  const recents = useRecentSearches()
  // a tab chosen past the edge scrolls into view, with the one before it showing
  const strip = useRef<ScrollViewInstance>(null)
  const tabX = useRef(new Map<SearchCategory, number>())
  const choose = (cat: SearchCategory) => {
    setTab(cat)
    const x = tabX.current.get(cat)
    if (x !== undefined)
      strip.current?.scrollTo({ x: Math.max(0, x - TAB_FADE * 2), animated: true })
  }
  const shown = useMemo(
    () => search.all.filter((r) => inCategory(r, tab)).slice(0, MAX_RESULTS),
    [search.all, tab],
  )

  // The store is shared with the watchlist tab; changing unloaded defaults would overwrite it.
  useEffect(() => {
    if (!watchlists.getState().loaded) void watchlists.getState().load()
  }, [watchlists])
  const current = useWatchlists(currentOf)
  const full = (current?.items.length ?? 0) >= WATCHLIST_LIMITS.items
  /** The rows whose toggle is still saving: a second press waits for the first. */
  const toggling = useRef(new Set<string>())

  const open = (exchange: string, symbol: string) =>
    router.replace(instrumentHref(exchange, symbol) as never)

  const onPick = async (row: Instrument) => {
    recents.remember(row)
    const { exchange, symbol } = row
    if (pick !== undefined) {
      // the chart that asked changes in place; a pick nobody waits for is browse mode's
      if (deliverSymbolPick(pick, { exchange, symbol })) router.back()
      else open(exchange, symbol)
      return
    }
    if (addTo === undefined) {
      open(exchange, symbol)
      return
    }
    if (!watchlists.getState().loaded) await watchlists.getState().load()
    const result = await watchlists.getState().apply(addItem, addTo, { exchange, symbol })
    const name = watchlists.getState().data.lists.find((l) => l.id === addTo)?.name
    say(result === 'added' ? `Added ${symbol} to ${name ?? 'the list'}` : ADD_RESULT[result])
  }

  /**
   * The row's toggle: in the current list it goes, else it is added, as the store has it now. An
   * add is remembered as a recent search.
   */
  const onToggle = async (row: Instrument) => {
    const { exchange, symbol } = row
    const key = `${exchange}:${symbol}`
    if (toggling.current.has(key)) return
    toggling.current.add(key)
    try {
      if (!watchlists.getState().loaded) await watchlists.getState().load()
      const list = currentOf(watchlists.getState().data)
      if (!list) return
      const item = { exchange, symbol }
      if (list.items.some((i) => i.exchange === exchange && i.symbol === symbol)) {
        const result = await watchlists.getState().apply(removeItem, list.id, item)
        say(result === 'ok' ? `Removed ${symbol} from ${list.name}` : ADD_RESULT.missing)
      } else {
        const result = await watchlists.getState().apply(addItem, list.id, item)
        if (result === 'added') recents.remember(row)
        say(result === 'added' ? `Added ${symbol} to ${list.name}` : ADD_RESULT[result])
      }
    } catch (e) {
      log.warn('search', 'could not save the lists', e)
      say('Could not save your lists. Try again.')
    } finally {
      toggling.current.delete(key)
    }
  }

  const renderRow = ({ item }: { item: Instrument }) => (
    <ResultRow
      row={item}
      inList={
        current?.items.some((i) => i.exchange === item.exchange && i.symbol === item.symbol) ??
        false
      }
      full={full}
      listName={current?.name ?? 'the list'}
      onPress={() => void onPick(item)}
      onToggle={() => void onToggle(item)}
      onOpen={
        addTo === undefined || pick !== undefined
          ? undefined
          : () => {
              recents.remember(item)
              open(item.exchange, item.symbol)
            }
      }
    />
  )

  const body = () => {
    if (!search.ready) {
      if (recents.rows.length === 0)
        return (
          <View style={styles.emptyTop}>
            <EmptyState title="Type at least 2 letters" />
          </View>
        )
      return (
        <View testID="search-recents" style={styles.fill}>
          <View style={styles.recentsHead}>
            <Text variant="caption" tone="muted" style={[styles.recentsTitle, { color: r.text3 }]}>
              Recent searches
            </Text>
            <Pressable
              testID="search-recents-clear"
              accessibilityRole="button"
              accessibilityLabel="Clear recent searches"
              onPress={recents.clear}
              style={styles.clear}
            >
              <Text style={[styles.clearLabel, { color: r.text2 }]}>Clear</Text>
            </Pressable>
          </View>
          <FlatList
            data={recents.rows}
            extraData={current}
            keyboardShouldPersistTaps="handled"
            keyExtractor={(r) => `${r.exchange}:${r.symbol}`}
            renderItem={renderRow}
          />
        </View>
      )
    }
    if (search.error) return <ErrorState error={search.error} onRetry={search.retry} />
    if (search.all.length === 0) {
      if (search.loading) return <Skeleton />
      return (
        <View style={styles.emptyTop}>
          <EmptyState title="No matching symbols" />
        </View>
      )
    }
    if (shown.length === 0) {
      if (search.loading) return <Skeleton />
      return (
        <View style={styles.tabEmpty}>
          <Text testID="search-tab-empty" tone="muted" style={[styles.center, { color: r.text2 }]}>
            {`No ${CATEGORY_NOUN[tab]} in these results. Type more of the name.`}
          </Text>
        </View>
      )
    }
    return (
      <FlatList
        data={shown}
        // the toggles follow the current list as it changes
        extraData={current}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(r) => `${r.exchange}:${r.symbol}`}
        renderItem={renderRow}
      />
    )
  }

  return (
    <View style={[styles.fill, { backgroundColor: r.surface }]}>
      <View style={[styles.field, { backgroundColor: r.canvas }]}>
        <View style={[styles.inputBox, { backgroundColor: r.raised, borderColor: r.edge }]}>
          <Icon name={SEARCH_ICON} size={16} color={r.text3} />
          <TextInput
            testID="search-input"
            autoFocus
            autoCapitalize="characters"
            autoCorrect={false}
            placeholder="Search symbols"
            placeholderTextColor={r.text3}
            maxLength={MAX_QUERY}
            value={text}
            onChangeText={setText}
            style={[
              styles.input,
              { color: r.text },
              text !== '' ? { fontFamily: MONO_FONT } : null,
            ]}
          />
        </View>
        <View style={[styles.stripRule, { borderBottomColor: r.line }]}>
          <ScrollView
            ref={strip}
            testID="search-tabs"
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            accessibilityRole="tablist"
            fadingEdgeLength={TAB_FADE}
            style={styles.tabs}
            contentContainerStyle={styles.tabsRow}
          >
            {SEARCH_CATEGORIES.map((cat) => {
              const on = tab === cat
              return (
                <Pressable
                  key={cat}
                  testID={`search-tab-${cat}`}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  hitSlop={{ top: 2, bottom: 2 }}
                  onPress={() => choose(cat)}
                  onLayout={(e) => tabX.current.set(cat, e.nativeEvent.layout.x)}
                  style={[styles.tab, { borderBottomColor: on ? r.accent : 'transparent' }]}
                >
                  <Text
                    numberOfLines={1}
                    style={[styles.tabLabel, { color: on ? r.text : r.text2 }]}
                  >
                    {CATEGORY_LABEL[cat]}
                  </Text>
                </Pressable>
              )
            })}
          </ScrollView>
        </View>
        {full ? (
          <Text
            testID="search-full"
            variant="caption"
            style={[styles.full, { color: r.text2, borderBottomColor: r.line }]}
          >
            {FULL_COPY}
          </Text>
        ) : null}
      </View>

      {body()}
      {status !== null && (
        <View pointerEvents="none" style={styles.statusWrap}>
          <View
            testID="search-status"
            accessibilityLiveRegion="polite"
            style={[styles.status, { backgroundColor: r.ink }]}
          >
            <Text numberOfLines={1} style={[styles.statusText, { color: r.canvas }]}>
              {status}
            </Text>
          </View>
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  // the field band: the ground under the box and the tabs, one step off the list's surface
  field: { paddingTop: 8, paddingHorizontal: 16, paddingBottom: 4 },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 44,
    paddingHorizontal: 11,
    borderWidth: 1,
    borderRadius: 6,
  },
  input: { flex: 1, minWidth: 0, height: 44, padding: 0, fontSize: 14 },
  statusWrap: { position: 'absolute', left: 16, right: 16, bottom: 48, alignItems: 'center' },
  status: { borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10, maxWidth: '100%' },
  statusText: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  // the rule under the tabs; the strip inside it keeps its own height
  stripRule: { borderBottomWidth: 1 },
  // never shrunk by a long list under it: that cut the selected tab's underline off
  tabs: { flexGrow: 0, flexShrink: 0, height: 40 },
  tabsRow: { paddingLeft: 4 },
  tab: {
    height: 40,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderBottomWidth: 2,
  },
  tabLabel: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  full: {
    paddingLeft: 16,
    paddingTop: 8,
    paddingBottom: 8,
    borderBottomWidth: 1,
  },
  emptyTop: { paddingTop: 24 },
  tabEmpty: { paddingTop: 48, paddingHorizontal: 32 },
  recentsHead: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 44,
    paddingLeft: 16,
    paddingRight: 8,
  },
  recentsTitle: {
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: 0.72,
    textTransform: 'uppercase',
  },
  clear: { minHeight: 44, minWidth: 44, paddingHorizontal: 8, justifyContent: 'center' },
  clearLabel: { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  center: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
})
