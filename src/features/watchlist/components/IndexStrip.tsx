// The strip of index chips above the watchlist. A tap opens a panel with that index's day range
// and the account's funds; Edit picks which indices show (one to four). The cards share the row and
// wrap to a second one, so at font scale 1.3 none is cut off at the edge. The chevron collapses it
// to a 32 px bar (design 17.1) that is a one-line ticker of the same indices, each with its price
// and day change (UX review 2026-12-07: a bare "Indices" told nothing); a tap on it opens the
// strip again.
import { useCallback, useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { log } from '~/core/log/logger'
import { useLiveQuote } from '~/core/realtime/useLive'
import { useServices } from '~/core/services/services'
import { useFunds } from '~/market/books/queries'
import { useIsUnknown } from '~/market/instruments/useInstrument'
import { Change } from '~/ui/Change'
import { fmtPct, fmtPrice, signOf } from '~/ui/format'
import { Icon, type IconName } from '~/ui/Icon'
import { Price } from '~/ui/Price'
import { Sheet } from '~/ui/Sheet'
import { Text } from '~/ui/Text'
import { toast } from '~/ui/Toast'
import { useTheme } from '~/ui/theme'
import { tokens } from '~/ui/v3-tokens'
import {
  DEFAULT_INDEX_STRIP,
  INDEX_CHOICES,
  type IndexChoice,
  loadIndexStrip,
  loadIndexStripOpen,
  saveIndexStrip,
  saveIndexStripOpen,
  toggleIndex,
} from '../indexStrip'
import { CHECK } from './ListSheets'

const find = (key: string) => INDEX_CHOICES.find((i) => i.key === key)
const COLLAPSE: IconName = { ios: 'chevron.up', android: 'expand_less' }
const EXPAND: IconName = { ios: 'chevron.down', android: 'expand_more' }

export function IndexStrip() {
  const { storage } = useServices()
  const { c, scheme } = useTheme()
  // Paper "OpenAlgo Mobile v3" IndexStrip: the strip sits on the canvas ground, and its expand
  // chevron is the secondary text colour
  const roles = tokens.roles[scheme]
  const [strip, setStrip] = useState<readonly string[]>(DEFAULT_INDEX_STRIP)
  const [shown, setShown] = useState(true)
  // false until the saved choices are read, so a change cannot be overwritten by that read, and
  // a strip saved collapsed never mounts its chips
  const [ready, setReady] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)

  useEffect(() => {
    let live = true
    const unread = (e: unknown) => log.warn('watchlist', 'could not read the index strip', e)
    void Promise.all([
      loadIndexStrip(storage)
        .then((s) => live && setStrip(s))
        .catch(unread),
      loadIndexStripOpen(storage)
        .then((o) => live && setShown(o))
        .catch(unread),
    ]).then(() => live && setReady(true))
    return () => {
      live = false
    }
  }, [storage])

  const toggleShown = () => {
    const next = !shown
    setShown(next)
    if (!next) setOpen(null)
    saveIndexStripOpen(storage, next).catch((e) =>
      log.warn('watchlist', 'could not save the index strip', e),
    )
  }

  const toggle = useCallback(
    (key: string) => {
      const next = toggleIndex(strip, key)
      if (next.length === strip.length && next.every((k, i) => k === strip[i])) return
      setStrip(next)
      if (open && !next.includes(open)) setOpen(null)
      saveIndexStrip(storage, next).catch((e) => {
        log.warn('watchlist', 'could not save the index strip', e)
        toast('Could not save your indices. Try again.')
      })
    },
    [strip, open, storage],
  )

  const chips = strip.map(find).filter((i): i is IndexChoice => i !== undefined)
  const current = chips.find((i) => i.key === open)
  return (
    <View
      style={[
        styles.wrap,
        { backgroundColor: roles.canvas, borderBottomColor: c.border },
        !shown && styles.collapsed,
      ]}
    >
      <View style={styles.row}>
        {shown ? (
          <>
            <View testID="index-chips" style={styles.chips}>
              {ready
                ? chips.map((i) => (
                    <Chip
                      key={i.key}
                      index={i}
                      selected={open === i.key}
                      onPress={() => setOpen(open === i.key ? null : i.key)}
                    />
                  ))
                : null}
            </View>
            <Pressable
              testID="index-edit"
              accessibilityRole="button"
              accessibilityLabel="Choose indices"
              disabled={!ready}
              onPress={() => setEditing(true)}
              hitSlop={8}
              style={styles.edit}
            >
              <Text style={styles.editLabel}>Edit</Text>
            </Pressable>
          </>
        ) : (
          // a ticker wider than the phone scrolls; a tap anywhere on it opens the strip
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.ticker}
            contentContainerStyle={styles.tickerContent}
          >
            <Pressable
              testID="index-ticker"
              accessibilityRole="button"
              accessibilityLabel={`Show indices: ${chips.map((i) => i.symbol).join(', ')}`}
              disabled={!ready}
              onPress={toggleShown}
              style={styles.tickerRow}
            >
              {ready ? chips.map((i) => <TickerItem key={i.key} index={i} />) : null}
            </Pressable>
          </ScrollView>
        )}
        <Pressable
          testID="index-toggle"
          accessibilityRole="button"
          accessibilityLabel={shown ? 'Hide indices' : 'Show indices'}
          accessibilityState={{ expanded: shown }}
          disabled={!ready}
          onPress={toggleShown}
          hitSlop={8}
          style={[styles.toggle, !shown && styles.toggleBar]}
        >
          <Icon name={shown ? COLLAPSE : EXPAND} size={16} color={roles.text2} />
        </Pressable>
      </View>
      {shown && current ? <Panel index={current} /> : null}
      <Sheet visible={editing} onClose={() => setEditing(false)}>
        <Text variant="title">Indices</Text>
        {INDEX_CHOICES.map((i) => (
          <Pressable
            key={i.key}
            testID={`index-pick-${i.symbol}`}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: strip.includes(i.key) }}
            onPress={() => toggle(i.key)}
            style={styles.pick}
          >
            <Text style={styles.pickName}>{i.symbol}</Text>
            {strip.includes(i.key) ? (
              <Icon testID={`index-pick-${i.symbol}-check`} name={CHECK} color={c.foreground} />
            ) : null}
          </Pressable>
        ))}
        <Pressable
          testID="index-edit-done"
          accessibilityRole="button"
          onPress={() => setEditing(false)}
          style={styles.pick}
        >
          <Text style={styles.editLabel}>Done</Text>
        </Pressable>
      </Sheet>
    </View>
  )
}

/** One index in the collapsed bar: its name, price and day change in one line. */
function TickerItem({ index }: { index: IndexChoice }) {
  const unknown = useIsUnknown(index.exchange, index.symbol)
  return unknown ? <TickerText index={index} /> : <LiveTickerItem index={index} />
}

function LiveTickerItem({ index }: { index: IndexChoice }) {
  const q = useLiveQuote(index.exchange, index.symbol, 2)
  return <TickerText index={index} ltp={q?.ltp} change={q?.change} pct={q?.changePct} />
}

function TickerText(p: { index: IndexChoice; ltp?: number; change?: number; pct?: number }) {
  const { scheme } = useTheme()
  const sign = signOf(p.change ?? p.pct)
  const tone = sign > 0 ? 'profit' : sign < 0 ? 'loss' : 'muted'
  // Paper: a flat day reads in the secondary text colour, not the muted one
  const flat = tone === 'muted' ? { color: tokens.roles[scheme].text2 } : undefined
  return (
    <Text testID={`index-ticker-${p.index.symbol}`} variant="caption" numberOfLines={1}>
      <Text variant="caption" tone="muted">{`${p.index.symbol} `}</Text>
      {`${fmtPrice(p.ltp)} `}
      <Text variant="caption" tone={tone} style={flat}>
        {fmtPct(p.pct)}
      </Text>
    </Text>
  )
}

function Chip(p: { index: IndexChoice; selected: boolean; onPress: () => void }) {
  const unknown = useIsUnknown(p.index.exchange, p.index.symbol)
  return (
    <ChipFrame {...p}>
      {unknown ? <Text tone="muted">--</Text> : <ChipPrice index={p.index} />}
    </ChipFrame>
  )
}

function ChipPrice({ index }: { index: IndexChoice }) {
  const q = useLiveQuote(index.exchange, index.symbol, 2)
  return (
    <>
      <Price value={q?.ltp} />
      <Change change={q?.change} pct={q?.changePct} />
    </>
  )
}

function ChipFrame(p: {
  index: IndexChoice
  selected: boolean
  onPress: () => void
  children: React.ReactNode
}) {
  const { c } = useTheme()
  return (
    <Pressable
      testID={`index-${p.index.symbol}`}
      accessibilityRole="button"
      accessibilityState={{ expanded: p.selected }}
      onPress={p.onPress}
      style={[styles.chip, { borderColor: p.selected ? c.primary : c.border }]}
    >
      <Text variant="caption" tone="muted">
        {p.index.symbol}
      </Text>
      {p.children}
    </Pressable>
  )
}

function Panel({ index }: { index: IndexChoice }) {
  const unknown = useIsUnknown(index.exchange, index.symbol)
  const funds = useFunds({ enabled: true })
  const f = funds.data
  return (
    <View testID="index-panel" style={styles.panel}>
      {unknown ? null : <DayRange index={index} />}
      <Figure label="Available" id="available" value={f?.availablecash} />
      <Figure label="Used margin" id="used" value={f?.utiliseddebits} />
    </View>
  )
}

function DayRange({ index }: { index: IndexChoice }) {
  const q = useLiveQuote(index.exchange, index.symbol, 2)
  return (
    <>
      <Figure label="Open" id="open" value={q?.open} />
      <Figure label="High" id="high" value={q?.high} />
      <Figure label="Low" id="low" value={q?.low} />
      <Figure label="Prev close" id="close" value={q?.close} />
    </>
  )
}

function Figure(p: { label: string; id: string; value: number | undefined }) {
  return (
    <View style={styles.figure}>
      <Text variant="caption" tone="muted">
        {p.label}
      </Text>
      <Text variant="mono" testID={`index-panel-${p.id}`}>
        {fmtPrice(p.value)}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 8 },
  row: { flexDirection: 'row', alignItems: 'center' },
  // two cards a row on a phone; a third and fourth wrap under them
  chips: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingLeft: 16 },
  chip: {
    flexGrow: 1,
    flexBasis: 120,
    minWidth: 0,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  collapsed: { height: 32, paddingVertical: 0, justifyContent: 'center' },
  ticker: { flex: 1, height: 32 },
  tickerContent: { flexGrow: 1 },
  tickerRow: {
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingLeft: 16,
    paddingRight: 8,
  },
  edit: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 },
  toggle: { minHeight: 44, justifyContent: 'center', paddingRight: 12, paddingLeft: 4 },
  toggleBar: { minHeight: 32 },
  editLabel: { fontWeight: '600' },
  pick: { minHeight: 48, flexDirection: 'row', alignItems: 'center' },
  pickName: { flex: 1 },
  panel: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 16, paddingTop: 8, gap: 16 },
  figure: { minWidth: 80 },
})
