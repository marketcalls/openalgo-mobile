// The chain's fixed header (ux OC-1, Kite's quiet chrome): only the ladder below it scrolls.
// Row 1 (52 dp): back, the underlying (a tap opens the picker), its live price and change, and the
// server's mode. The price keeps its width on one line (shrinking to fit only as a last resort) and
// a long underlying ellipsizes first (G9). Then the connection badges when any is true (the mode is
// not among them: one badge per screen, G16) and, under polling, how often prices refresh. Row 2
// (48 dp): the two nearest expiries (they scroll when they do not fit), then More, the Price/Greeks
// switch and the strike count, always in view (OC-1). The Greeks view adds its five chips; then a
// CALLS | PUTS line names each half of the ladder, and the column heads close the header. The rows
// keep the board's 12 dp gutter, so the strike count never touches the edge (UX re-score
// 2026-12-07).
// The v3 look is the header of the component "OptionChainBody" (CaEU) on the boards "Option chain /
// Live dark" and "Option chain / Live light" (Paper file "OpenAlgo Mobile v3", page "PaN Option
// chain"), with its "ModePlate" (CaU): the header on the canvas ground (the status bar's too) over a
// 1 dp rule in the line colour. Row 1 has Back (a chevron, 22, in the text colour), the underlying
// 18 in the mono face (600) in the text colour with its arrow in text 2, the price 16 mono (600) in
// the text colour over the change 12 mono, green on a day up and red on a day down, and the mode
// as a 20 dp plate (LIVE on the ink fill, ANALYZE in the accent on the accent soft plate inside a
// dashed accent edge; LIVE is red here, see below). The chips are 32 high, 10 at the sides, fully
// round, their word 12 mono (500): a chip at rest in text 2 inside a 1 dp line, a picked one in
// the accent on the accent soft plate inside an accent edge. The side and column heads are 12
// (500) in text 3, spaced 0.06 em; the column heads' line is 28 high. Departures, each to keep
// what the header already promised:
// - Every label stays as it was: the column heads keep their case ("Strike", "Delta"), where the
//   board sets every head in capitals, and the underlying keeps its "▾" (in text 2), where the
//   board draws a chevron icon.
// - Each column head sits over its own column of the ladder, aligned as the ladder's figures are
//   (StrikeRow: the outer head at the screen's edge, the inner one by the strike, CELL_INSET in from
//   each side of its cell), where the board lays its heads in four equal columns 8 dp in from the
//   screen's edges, so its inner heads end 8 dp short of the figures under them: a head always
//   lines up with its figures. If the ladder's cells change, the heads follow them.
// - The chips and the plate are at least 32 and 20 dp high rather than exactly, so a word grown by
//   the OS font (to 1.3, G9) is not clipped; a chip's 6 dp slop keeps its 44 dp target, inside the
//   expiry chips' scroll too, which fills the 48 dp row.
// - LIVE is red, the app's danger tone (src/ui/Badge: the loss fill, its word on-fill), as
//   StatusBadges, the leg sheet and the review draw it, where the board puts it on the ink fill: on
//   a screen that places an order in a tap or two, LIVE reads as it does everywhere else (review
//   2026-12-21). Its word reads 5.62:1 in Live light and 6.61:1 in Live dark.
// - The board's condensed sans (90% stretch) has no React Native form: the platform sans stands in.
import { Platform, Pressable, Text as RNText, ScrollView, StyleSheet, View } from 'react-native'
import { useQuoteFrom } from '~/core/realtime/useQuote'
import { useConnection } from '~/core/services/connection'
import { useServices } from '~/core/services/services'
import type { OptionChain } from '~/market/options/schemas'
import { MODE_LABEL } from '~/market/orders/confirmWrite'
import { fmtPct, fmtPrice, fmtSigned, signOf } from '~/ui/format'
import { Icon, type IconName } from '~/ui/Icon'
import { StatusBadges } from '~/ui/StatusBadges'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import {
  type ChainTarget,
  type ChainView,
  expiryChip,
  expiryLabel,
  GREEK_LABEL,
  GREEKS,
  type Greek,
  type GreekPair,
  pollingNote,
} from '../model'
import { CELL_INSET, cellAlign, MAX_SCALE, STRIKE_WIDTH } from './StrikeRow'

// the board's chevron on both platforms
const BACK: IconName = { ios: 'chevron.left', android: 'chevron_left' }
/** The expiries shown as chips; More lists them all. */
const CHIPS = 2
/** The board's gutter: the header's rows keep it at both edges. */
const GUTTER = 12

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** The chain header's colours for one look: literal copies of the board's values. */
export type ChainHeaderLook = {
  /** The header's ground, from the status bar to the rule under the column heads. */
  canvas: string
  /** The rule under the header, and a chip's edge at rest. */
  line: string
  /** Back's chevron, the underlying and its price. */
  text: string
  /** The underlying's arrow, and a chip's word at rest. */
  text2: string
  /** The side and column heads, the polling note, and the change on a flat day. */
  text3: string
  /** A picked chip's word and edge; ANALYZE's word and dashed edge. */
  accent: string
  /** A picked chip's plate; ANALYZE's plate. */
  accentSoft: string
  /** LIVE's word. */
  onFill: string
  /** The change on a day up. */
  profit: string
  /** The change on a day down; the LIVE plate and its edge (see above). */
  loss: string
}

// Read from the Paper file "OpenAlgo Mobile v3": board "Option chain / Live light" (a6Y8; header
// a6YB.p) and "Option chain / Live dark" (a6Y3; header a6Y6.p), the Greeks board (a6YI; picker
// a6YL.C), with the ModePlate component's tones (CaU).
const CHAIN_HEADER_LIGHT: ChainHeaderLook = {
  canvas: '#f5f5f5',
  line: '#e3e3e3',
  text: '#0f0f0f',
  text2: '#525252',
  text3: '#6e6e6e',
  accent: '#c003a0',
  accentSoft: '#ffe6f7',
  onFill: '#ffffff',
  profit: '#007a34',
  loss: '#cd1622',
}

const CHAIN_HEADER_DARK: ChainHeaderLook = {
  canvas: '#040404',
  line: '#1e1e1e',
  text: '#f3f3f3',
  text2: '#ababab',
  text3: '#828282',
  accent: '#f94ad3',
  accentSoft: '#401035',
  onFill: '#0a0a0a',
  profit: '#3ddf7d',
  loss: '#ff5e5e',
}

/** The chain header's colours for one look (Live light or Live dark). */
export function chainHeaderLook(scheme: Scheme): ChainHeaderLook {
  return scheme === 'dark' ? CHAIN_HEADER_DARK : CHAIN_HEADER_LIGHT
}

/** A chip's colours: at rest text 2 inside the line; picked, the accent on its soft plate. */
export function chipColours(
  selected: boolean,
  look: ChainHeaderLook,
): { plate: string; edge: string; ink: string } {
  return selected
    ? { plate: look.accentSoft, edge: look.accent, ink: look.accent }
    : { plate: 'transparent', edge: look.line, ink: look.text2 }
}

/** The change's colour: green up, red down, text 3 when flat or unknown. */
export function changeInk(sign: number, look: ChainHeaderLook): string {
  return sign > 0 ? look.profit : sign < 0 ? look.loss : look.text3
}

/**
 * The mode plate's colours: LIVE red (the loss fill, its word on-fill: the Badge's danger tone, as
 * StatusBadges draws LIVE), ANALYZE on the accent soft plate.
 */
export function modePlate(
  mode: 'live' | 'analyze',
  look: ChainHeaderLook,
): { plate: string; edge: string; edgeStyle: 'solid' | 'dashed'; ink: string } {
  return mode === 'live'
    ? { plate: look.loss, edge: look.loss, edgeStyle: 'solid', ink: look.onFill }
    : { plate: look.accentSoft, edge: look.accent, edgeStyle: 'dashed', ink: look.accent }
}

export function ChainHeader(p: {
  topInset: number
  target: ChainTarget
  chain: OptionChain | undefined
  underlyingKey: string | null
  feeding: boolean
  expiries: readonly string[] | undefined
  expiry: string | null
  nowMs: number
  count: number
  view: ChainView
  greeks: GreekPair
  pollMs: number
  onBack(): void
  onUnderlying(): void
  onExpiry(expiry: string): void
  onMoreExpiries(): void
  onCount(): void
  onView(view: ChainView): void
  onGreek(g: Greek): void
}) {
  const { scheme } = useTheme()
  const look = chainHeaderLook(scheme)
  const conn = useConnection()
  const polling = conn.feed === 'polling'
  const badges = conn.transport === 'http' || polling || conn.brokerSession === 'logged_out'
  const list = p.expiries ?? []
  const picked = p.expiry === null ? -1 : list.indexOf(p.expiry)
  return (
    <View style={{ paddingTop: p.topInset, backgroundColor: look.canvas }}>
      <View style={styles.row1}>
        <Pressable
          testID="oc-back"
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={p.onBack}
          style={styles.back}
        >
          <Icon name={BACK} size={22} color={look.text} />
        </Pressable>
        <Pressable
          testID="oc-underlying"
          accessibilityRole="button"
          accessibilityHint="Picks another underlying"
          onPress={p.onUnderlying}
          style={styles.underlying}
        >
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={MAX_SCALE}
            style={[styles.underlyingText, { color: look.text }]}
          >
            {p.target.underlying}
            <RNText style={{ color: look.text2 }}>{' ▾'}</RNText>
          </Text>
        </Pressable>
        <Spot chain={p.chain} underlyingKey={p.underlyingKey} feeding={p.feeding} look={look} />
        {conn.analyzer === 'unknown' ? null : (
          <ModePlate mode={conn.analyzer} look={look} testID="oc-mode" />
        )}
      </View>
      {badges ? (
        <View style={styles.badges}>
          <StatusBadges
            transport={conn.transport}
            feed={conn.feed}
            brokerSession={conn.brokerSession}
            analyzer={conn.analyzer}
            mode={false}
          />
        </View>
      ) : null}
      {polling ? (
        <Text testID="oc-polling-note" style={[styles.note, { color: look.text3 }]}>
          {pollingNote(p.pollMs)}
        </Text>
      ) : null}
      <View style={styles.row2}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}
          style={styles.fill}
        >
          {list.slice(0, CHIPS).map((e, i) => (
            <Chip
              key={e}
              testID={`oc-expiry-${i}`}
              label={expiryChip(e, p.nowMs)}
              selected={i === picked}
              look={look}
              onPress={() => p.onExpiry(e)}
            />
          ))}
        </ScrollView>
        {/* outside the scroll: the way to every expiry is always in view (OC-1) */}
        <Chip
          testID="oc-expiry"
          label={picked >= CHIPS && p.expiry !== null ? `${expiryLabel(p.expiry)} ▾` : 'More ▾'}
          selected={picked >= CHIPS}
          hint="Lists every expiry"
          look={look}
          onPress={p.onMoreExpiries}
        />
        <Chip
          testID="oc-greeks"
          label="Greeks"
          selected={p.view === 'greeks'}
          hint="Switches between prices and Greeks"
          look={look}
          onPress={() => p.onView(p.view === 'greeks' ? 'price' : 'greeks')}
        />
        <Chip
          testID="oc-count"
          label={`±${p.count}`}
          hint="Strikes each side"
          selected={false}
          look={look}
          onPress={p.onCount}
        />
      </View>
      {p.view === 'greeks' ? (
        <View style={styles.greekRow}>
          {GREEKS.map((g) => (
            <Chip
              key={g}
              testID={`oc-greek-${g}`}
              label={GREEK_LABEL[g]}
              selected={p.greeks.includes(g)}
              look={look}
              onPress={() => p.onGreek(g)}
            />
          ))}
        </View>
      ) : null}
      <SideHeads look={look} />
      <ColumnHeads view={p.view} greeks={p.greeks} look={look} />
    </View>
  )
}

/** CALLS over the left half, PUTS over the right, either side of the strike column. */
function SideHeads({ look }: { look: ChainHeaderLook }) {
  const head = (label: string) => (
    <Text
      maxFontSizeMultiplier={MAX_SCALE}
      numberOfLines={1}
      style={[styles.sideHead, styles.center, { color: look.text3 }]}
    >
      {label}
    </Text>
  )
  return (
    <View testID="oc-sides" style={styles.sides}>
      <View style={styles.side}>{head('CALLS')}</View>
      <View style={styles.strike} />
      <View style={styles.side}>{head('PUTS')}</View>
    </View>
  )
}

/** The underlying's live LTP (its own tick), else the chain's, with the day's change. */
function Spot(p: {
  chain: OptionChain | undefined
  underlyingKey: string | null
  feeding: boolean
  look: ChainHeaderLook
}) {
  const { store } = useServices()
  const q = useQuoteFrom(store, p.underlyingKey ?? '', p.feeding && p.underlyingKey !== null)
  const tick = p.feeding && p.underlyingKey !== null ? q : undefined
  const ltp = tick?.ltp ?? p.chain?.underlying_ltp
  const prev = p.chain?.underlying_prev_close ?? 0
  const change = tick?.change ?? (ltp !== undefined && prev > 0 ? ltp - prev : undefined)
  const pct =
    tick?.changePct ?? (change !== undefined && prev > 0 ? (change / prev) * 100 : undefined)
  return (
    <View style={styles.spot}>
      <Text
        testID="oc-spot-ltp"
        numberOfLines={1}
        adjustsFontSizeToFit
        maxFontSizeMultiplier={MAX_SCALE}
        style={[styles.ltp, { color: p.look.text }]}
      >
        {fmtPrice(ltp)}
      </Text>
      <Text
        testID="oc-spot-change"
        numberOfLines={1}
        adjustsFontSizeToFit
        maxFontSizeMultiplier={MAX_SCALE}
        style={[styles.change, { color: changeInk(signOf(change), p.look) }]}
      >
        {`${fmtSigned(change)} (${fmtPct(pct)})`}
      </Text>
    </View>
  )
}

function ColumnHeads(p: { view: ChainView; greeks: GreekPair; look: ChainHeaderLook }) {
  const [outer, inner] =
    p.view === 'price' ? ['OI', 'LTP'] : [GREEK_LABEL[p.greeks[0]], GREEK_LABEL[p.greeks[1]]]
  const ink = { color: p.look.text3 }
  // each head over its cell's figures (the ladder's CELL_INSET in, aligned as they are)
  const head = (label: string, align: 'left' | 'right') => (
    <Text maxFontSizeMultiplier={MAX_SCALE} style={[styles.head, ink, { textAlign: align }]}>
      {label}
    </Text>
  )
  return (
    <View testID="oc-colhead" style={[styles.colhead, { borderBottomColor: p.look.line }]}>
      <View style={styles.side}>
        {head(outer, cellAlign('ce', 'outer'))}
        {head(inner, cellAlign('ce', 'inner'))}
      </View>
      <View style={styles.strike}>
        <Text maxFontSizeMultiplier={MAX_SCALE} style={[styles.head, styles.center, ink]}>
          Strike
        </Text>
      </View>
      <View style={styles.side}>
        {head(inner, cellAlign('pe', 'inner'))}
        {head(outer, cellAlign('pe', 'outer'))}
      </View>
    </View>
  )
}

/**
 * The mode as the board's plate, with its id on the label (so a flow reads the id and the text
 * from one node, as ModeBadge does) and the header's font bound.
 */
function ModePlate(p: { mode: 'live' | 'analyze'; look: ChainHeaderLook; testID: string }) {
  const m = modePlate(p.mode, p.look)
  return (
    <View
      style={[
        styles.plate,
        { backgroundColor: m.plate, borderColor: m.edge, borderStyle: m.edgeStyle },
      ]}
    >
      <Text
        testID={p.testID}
        maxFontSizeMultiplier={MAX_SCALE}
        style={[styles.modeLabel, { color: m.ink }]}
      >
        {MODE_LABEL[p.mode]}
      </Text>
    </View>
  )
}

function Chip(p: {
  testID: string
  label: string
  selected: boolean
  hint?: string
  look: ChainHeaderLook
  onPress(): void
}) {
  const k = chipColours(p.selected, p.look)
  return (
    <Pressable
      testID={p.testID}
      accessibilityRole="button"
      accessibilityHint={p.hint}
      accessibilityState={{ selected: p.selected }}
      hitSlop={6}
      onPress={p.onPress}
      style={[styles.chip, { backgroundColor: k.plate, borderColor: k.edge }]}
    >
      <Text
        numberOfLines={1}
        maxFontSizeMultiplier={MAX_SCALE}
        style={[styles.chipText, { color: k.ink }]}
      >
        {p.label}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row1: { height: 52, flexDirection: 'row', alignItems: 'center', gap: 4, paddingRight: GUTTER },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  underlying: { flexShrink: 1, minHeight: 44, justifyContent: 'center', paddingRight: 8 },
  underlyingText: { fontFamily: MONO_FONT, fontSize: 18, lineHeight: 28, fontWeight: '600' },
  // its own width, at the row's end: the underlying, not the price, gives way (G9)
  spot: { marginLeft: 'auto', flexShrink: 0, alignItems: 'flex-end', paddingRight: 8 },
  ltp: {
    fontFamily: MONO_FONT,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  change: { fontFamily: MONO_FONT, fontSize: 12, lineHeight: 16, fontVariant: ['tabular-nums'] },
  badges: { paddingHorizontal: GUTTER, paddingBottom: 4 },
  note: { fontSize: 12, lineHeight: 16, paddingHorizontal: GUTTER, paddingBottom: 4 },
  row2: { height: 48, flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: GUTTER },
  // the expiry chips' scroll fills the 48 dp row and its content is at least 44 high, the chips
  // centred in it: a scroll clips what lies outside it, so a chip's 6 dp slop above and below must
  // lie inside for its 44 dp target (review 2026-12-22: it was 32 high, as tall as a chip)
  fill: { flex: 1, alignSelf: 'stretch' },
  chipRow: { alignItems: 'center', minHeight: 44, gap: 6, paddingLeft: GUTTER, paddingRight: 6 },
  greekRow: { flexDirection: 'row', gap: 6, paddingHorizontal: GUTTER, paddingBottom: 8 },
  // the board's chip: 32 high (it grows with the OS font), 10 at the sides, fully round, a 1 dp edge
  chip: {
    minHeight: 32,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1,
    justifyContent: 'center',
  },
  chipText: {
    fontFamily: MONO_FONT,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  // the board's ModePlate (size 20): 20 high (it grows with the OS font), 6 at the sides, radius 4,
  // a 1 dp edge
  plate: {
    minHeight: 20,
    paddingHorizontal: 6,
    borderRadius: 4,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // 0.06 em of 12
  modeLabel: {
    fontFamily: MONO_FONT,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: 0.72,
  },
  sides: { flexDirection: 'row', alignItems: 'center', minHeight: 20, paddingTop: 4 },
  // the board's heads: 12 (500), 0.06 em
  sideHead: { flex: 1, fontSize: 12, lineHeight: 16, fontWeight: '500', letterSpacing: 0.72 },
  colhead: {
    height: 28,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
  },
  side: { flex: 1, flexDirection: 'row', minWidth: 0 },
  strike: { width: STRIKE_WIDTH },
  head: {
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: 0.72,
    paddingHorizontal: CELL_INSET,
  },
  center: { textAlign: 'center' },
})
