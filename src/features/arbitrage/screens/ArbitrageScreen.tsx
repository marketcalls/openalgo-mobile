// The native Arbitrage scanner (design 7.8, 17.4; ux-bar ARB-L1..L12): every NFO and MCX
// underlying's near-next and near-third calendar spreads from the symbol master, ranked by the
// credit they would pay at the best bid and ask, as a share of the near mid. A quiet header with
// the mode and the feed; the search and filters in two rows; the ranked list, whose values move in
// place every REFRESH_MS while its order moves only at a snapshot the reader is not in the way
// of, or when the reader asks ("Re-rank", in the filter bar's first row, never over a row's
// numbers). A row opens its trade sheet, which reviews and sends
// the two-leg basket. Each state looks different: the master downloading, missing, the first
// snapshot out, a failed one, no matches, the market closed.
// The v3 look is the component "ArbitrageBody" (CaEV) in its "MobileScreen" (CaE2) on the boards
// "Arbitrage / Live dark" (a6YN) and "Arbitrage / Live light" (a6YS), page "PaA Tools" of the Paper
// file "OpenAlgo Mobile v3". The filter bar (ArbFilters), the rows (SpreadRow) and the trade sheet
// wear their own parts of it; this screen wears the rest. The screen and the gesture inset are on
// the surface ground. The header is on the canvas ground (the status bar's strip too) and closes
// with a 1 dp rule in the line colour: the filter bar, its last band, draws that rule while it
// shows; before the contract list is read the header draws it itself. The header's row is 52 high,
// 6 dp between its parts and 4 at its end: Back a 44 dp square with the chevron (22) in the text
// colour; the title 18 (600) on a 28 dp line in the text colour; the mode as the "ModePlate" (CaU)
// at size 20 (LIVE on the ink fill, ANALYZE in the accent on the accent soft plate inside a dashed
// accent edge, its word 12 mono (500) spaced 0.06 em; LIVE is red here, see below); the feed as the
// "Tag" (CaT), neutral, soft, in words (20 high, 6 dp at the sides, radius 4, its word 12 (500) on a
// 16 dp line in text 2 on the raised plate inside a 1 dp edge that does not show); then Refresh, a
// 44 dp square with its glyph (18) in text 2 (the text colour here, see below). The status line
// under it is 24 high, 16 dp in at the sides, 12 dp between its parts: the words 12 on a 16 dp line
// in text 2, then the legend, each mark (the rows' own) 4 dp before its word, 12 (sans) on a 16 dp
// line in text 2.
// What no board draws follows the closest specs:
// - "Feed: polling", "Not encrypted" and "Broker logged out" are the same Tag in the warning and
//   loss tones (the Tag's soft form: the tone's word on its soft plate), 6 dp apart, as the
//   connection badges are everywhere.
// - A failed snapshot is the "ShellBanner" (CaF0) in the warning tone: the raised ground with a
//   3 dp rule in the warning colour at its left and a 1 dp foot in the line colour, 12 dp from the
//   top, 8 from the bottom, 13 in at the left (inside the rule) and 16 at the right; its glyph (18)
//   in the warning colour 2 dp down, 12 dp before the words, 14 on a 20 dp line in the text colour,
//   and 4 dp under them its one word button, Retry, 14 (600) on a 20 dp line in the text colour in
//   a box 36 high.
// - The closed line and the downloading line speak in the status line's voice (12 on a 16 dp line
//   in text 2), 16 dp in, on the surface.
// - The skeleton's rows are the spread row's frame (60 dp, 16 dp in, a 1 dp rule in the grid
//   colour) with the "Skeleton" component's bars on a surface ground (12 high, 4 round, raised).
// - Refresh, while there is nothing to refresh yet, recedes to text 3 (at full strength; 4.68:1
//   on the canvas in Live light, 5.34:1 in Live dark).
// - The empty states are the app's own (EmptyState and Button), as the option chain's are.
// Departures, each to keep what the screen already promised:
// - The status line keeps the platform sans (tabular figures), where the board sets it in the mono
//   face: "604 of 604 pairs · ranked 14:35:02" is 245.6 dp wide in a 12 sp mono (Menlo), and
//   with the legend (about 86 dp) and the 12 dp between them it needs about 344 dp, more than a
//   360 dp phone has inside its 16 dp sides (328): the time it was ranked would be cut off.
// - In Live light a warning tag takes the Tag's solid form (the on-fill word on the warning fill,
//   5.17:1): the warning word on its soft plate reads 4.47:1. Live dark keeps the soft form
//   (8.54:1).
// - Retry answers to a 44 dp target: 4 dp of slop above and below its 36 dp box, which is 44 wide
//   at the least.
// - The plate, the tags and the header's two lines are at least as high as the board draws them
//   rather than exactly, so a word grown by the OS font is not clipped.
// - LIVE is red, the app's danger tone (src/ui/Badge: the loss fill and edge, its word on-fill), as
//   0.5.1's ModeBadge drew it here and this screen's trade sheet and basket review still do, where
//   the board puts it on the ink fill (review 2026-12-22). Its word reads 5.62:1 in Live light and
//   6.61:1 in Live dark.
// - Refresh's glyph is the text colour while it can refresh, where the board draws it in text 2:
//   beside the held glyph in text 3, text 2 read only 1.53:1 (light) and 1.67:1 (dark) apart from
//   it; the text colour is 3.76:1 and 3.46:1 apart (review 2026-12-22).
// - The header row keeps its title whole on a 360 and a 320 dp phone at the OS font's 1.0, 1.3 and
//   2.0 beside either plate and each feed's tag (review 2026-12-22: at 1.3 beside ANALYZE the title
//   was cut, and at 320 dp it was cut with every word at its floor): the plate's and the tags'
//   words grow with the OS font only to 1.15, and where the row is still too narrow its words
//   shrink as headerFit says, the title first, none under 12 dp. Where even that would not hold
//   the widest feed's tag ("Feed: connecting"), as on a 320 dp phone beside a plate, the feed's tag
//   takes a line of its own under the row, 16 dp in as the status line, whichever the feed, so the
//   header never moves as the feed changes.
// - The glyphs are the platform's (SF Symbols, Material Symbols) standing in for the kit's Lucide
//   "chevron-left", "refresh-cw" and "triangle-alert"; Paper sets Mona Sans and Geist Mono, which
//   the app does not bundle: the system face and the platform mono stand in.
import { FlashList, type FlashListRef, type ViewToken } from '@shopify/flash-list'
import { useRouter } from 'expo-router'
import {
  type JSX,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  BackHandler,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native'
import { SafeAreaInsetsContext } from 'react-native-safe-area-context'
import { ApiError, userMessage } from '~/core/http/errors'
import { log } from '~/core/log/logger'
import { tapLight } from '~/core/platform/haptics'
import { isExchangeOpen, istClock } from '~/core/realtime/marketHours'
import type { FeedState } from '~/core/realtime/types'
import { useScreenActive } from '~/core/realtime/useScreenActive'
import { useConnection } from '~/core/services/connection'
import { filterRows, rankRows, type SpreadRow } from '~/market/arbitrage/spread'
import type { ArbPair } from '~/market/arbitrage/universe'
import { MODE_LABEL } from '~/market/orders/confirmWrite'
import { Button } from '~/ui/Button'
import { EmptyState } from '~/ui/EmptyState'
import { drawnScale } from '~/ui/fitText'
import { Icon, type IconName } from '~/ui/Icon'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import { useReduceMotion } from '~/ui/useReduceMotion'
import {
  ArbFilterBar,
  ArbFiltersSheet,
  type Filters,
  NO_FILTERS,
  toFilter,
} from '../components/ArbFilters'
import { FreshMark, MAX_SCALE, rowColumns, SpreadRowView } from '../components/SpreadRow'
import { TradeSheet } from '../components/TradeSheet'
import { useSpreadFeed } from '../hooks/useSpreadFeed'
import { useUniverse } from '../hooks/useUniverse'

export const NO_MASTER = "The contract list hasn't downloaded yet."
export const DOWNLOADING = 'Downloading the NFO and MCX contract lists…'
export const NO_MATCH = 'No pairs match these filters'
/** A snapshot re-ranks only after this long with no touch or scroll (ARB-L3). */
export const IDLE_MS = 3000
/** The top this many rows decide whether a snapshot that could not re-rank offers to. */
const TOP = 20
/** The rows below the screen whose legs are held too, so a short scroll lands on live prices. */
const BELOW = 5
/** How long "Updated 4 s ago" stays in the status line. */
const NOTE_MS = 3000
const NO_INSETS = { top: 0, right: 0, bottom: 0, left: 0 }
const NO_PAIRS: readonly ArbPair[] = []
const NO_ROWS: ReadonlyMap<string, SpreadRow> = new Map()
// the board's chevron on both platforms
const BACK: IconName = { ios: 'chevron.left', android: 'chevron_left' }
const REFRESH: IconName = { ios: 'arrow.clockwise', android: 'refresh' }
const ALERT: IconName = { ios: 'exclamationmark.triangle', android: 'warning' }
const VIEWABILITY = { itemVisiblePercentThreshold: 10 }
/** Opening times (marketHours' windows), for the closed state. */
const OPENS: Record<string, string> = { NFO: '09:15', MCX: '09:00' }
/** Retry's slop: its 36 dp box answers to a 44 dp target. */
export const RETRY_SLOP = { top: 4, bottom: 4 } as const

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

// The header row's measures (the board's): Back and Refresh 44 dp squares, 6 dp between the parts
// and 4 at the end; the plate and the tags 6 dp at the sides inside a 1 dp edge, the plate's word
// spaced 0.06 em of its 12 (Android scales the spacing by the full OS font scale, past the word's
// own bound; iOS does not scale it); the title 18 sp, the plate's and the tags' words 12.
const ICON_BUTTON = 44
const HEAD_GAP = 6
const HEAD_END = 4
const CHIP_PAD = 6
const CHIP_EDGE = 1
const MODE_TRACKING = 0.72
const TITLE_SIZE = 18
const TAG_SIZE = 12
/** The plate's and the tags' words grow with the OS font to this, the title to MAX_SCALE. */
export const TAG_MAX_SCALE = 1.15
/** The least the title shrinks to (dp) before the plate's and the tag's words give way. */
const TITLE_LEAST = 16
const STEP = 0.25
// A word's width in ems of its size, a little over the wider of SF and Roboto (CoreText
// 2026-12-22; ArbitrageScreen.fit.test.tsx holds the measures): "Arbitrage" at 600 is 4.64 em in
// SF at 12 dp (it tracks narrower as it grows), each tag's word at 500 is SF's at 12 dp, the least a
// tag is drawn at, and a glyph of the mono face is 0.602 em (Menlo).
const TITLE_EM = 4.68
const MONO_EM = 0.61
const FEED_EMS = {
  'Feed: live': 4.66,
  'Feed: polling': 6.27,
  'Feed: connecting': 8.44,
} as const

/** The scanner screen's own colours for one look: literal copies of the board's values. */
export type ArbitrageScreenLook = {
  /** The header's ground, from the status bar to the rule under it. */
  canvas: string
  /** The screen's ground: under the list, the states, the closed line and the gesture inset. */
  surface: string
  /** The feed tag's plate; the failed snapshot's banner; the skeleton's bars. */
  raised: string
  /** The rule under the header while the filter bar is away; the banner's foot. */
  line: string
  /** The rule under each skeleton row. */
  grid: string
  /** Back's chevron, the title, the banner's words and its Retry; Refresh's glyph (see above). */
  text: string
  /** The status line's words, the legend's, the feed tag's, the closed and downloading lines. */
  text2: string
  /** Refresh's glyph while there is nothing to refresh yet. */
  text3: string
  /** ANALYZE's word and its dashed edge. */
  accent: string
  /** ANALYZE's plate. */
  accentSoft: string
  /** A warning tag's word (soft) or its fill (solid); the banner's rule and glyph. */
  warning: string
  /** A warning tag's soft plate. */
  warningSoft: string
  /** A solid tag's word; LIVE's word. */
  onFill: string
  /** The broker tag's word; the LIVE plate and its edge (see above). */
  loss: string
  /** The broker tag's plate. */
  lossSoft: string
  /** The warning tag's form: soft where its word reads 4.5:1 on the soft plate, else solid. */
  warningTag: 'soft' | 'solid'
}

// Read from the Paper file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3), page "PaA Tools":
// board "Arbitrage / Live light" (a6YS; screen a6YT, body a6YT.f, header a6YV.d, row a6YV.e, back
// a6YV.f, title a6YV.h, mode a6YV.i, feed a6YV.j, refresh a6YV.k, status a6YV.m, legend a6YV.o and
// a6YV.r) and "Arbitrage / Live dark" (a6YN; the same layers under a6YO and a6YQ), with the
// components ModePlate (CaU), Tag (CaT), ShellBanner (CaF0) and Skeleton (Ca10) in each look's tones.
const ARBITRAGE_SCREEN_LIGHT: ArbitrageScreenLook = {
  canvas: '#f5f5f5',
  surface: '#ffffff',
  raised: '#f6f6f6',
  line: '#e3e3e3',
  grid: '#f0f0f0',
  text: '#0f0f0f',
  text2: '#525252',
  text3: '#6e6e6e',
  accent: '#c003a0',
  accentSoft: '#ffe6f7',
  warning: '#976200',
  warningSoft: '#fbeec9',
  onFill: '#ffffff',
  loss: '#cd1622',
  lossSoft: '#ffe7e5',
  // the soft form's word (#976200 on #fbeec9) reads 4.47:1
  warningTag: 'solid',
}

const ARBITRAGE_SCREEN_DARK: ArbitrageScreenLook = {
  canvas: '#040404',
  surface: '#0a0a0a',
  raised: '#131313',
  line: '#1e1e1e',
  grid: '#141414',
  text: '#f3f3f3',
  text2: '#ababab',
  text3: '#828282',
  accent: '#f94ad3',
  accentSoft: '#401035',
  warning: '#f9c635',
  warningSoft: '#3a2c01',
  onFill: '#0a0a0a',
  loss: '#ff5e5e',
  lossSoft: '#491414',
  warningTag: 'soft',
}

/** The scanner screen's own colours for one look (Live light or Live dark). */
export function arbitrageScreenLook(scheme: Scheme): ArbitrageScreenLook {
  return scheme === 'dark' ? ARBITRAGE_SCREEN_DARK : ARBITRAGE_SCREEN_LIGHT
}

/** A header tag's tone: the feed, or a connection warning (G16). */
export type HeaderTone = 'neutral' | 'warning' | 'loss'

/**
 * A header tag's colours: neutral, text 2 on the raised plate; a loss, its word on its soft plate;
 * a warning, its word on its soft plate, or the on-fill word on the warning fill where that look
 * takes the solid form.
 */
export function tagColours(
  tone: HeaderTone,
  look: ArbitrageScreenLook,
): { plate: string; ink: string } {
  if (tone === 'warning') {
    return look.warningTag === 'solid'
      ? { plate: look.warning, ink: look.onFill }
      : { plate: look.warningSoft, ink: look.warning }
  }
  if (tone === 'loss') return { plate: look.lossSoft, ink: look.loss }
  return { plate: look.raised, ink: look.text2 }
}

/**
 * The mode plate's colours: LIVE red (the loss fill, its word on-fill: the Badge's danger tone, as
 * StatusBadges draws LIVE), ANALYZE on the accent soft plate.
 */
export function modePlate(
  mode: 'live' | 'analyze',
  look: ArbitrageScreenLook,
): { plate: string; edge: string; edgeStyle: 'solid' | 'dashed'; ink: string } {
  return mode === 'live'
    ? { plate: look.loss, edge: look.loss, edgeStyle: 'solid', ink: look.onFill }
    : { plate: look.accentSoft, edge: look.accent, edgeStyle: 'dashed', ink: look.accent }
}

/** Refresh's glyph: the text colour, or text 3 while there is nothing to refresh yet. */
export const refreshInk = (ready: boolean, look: ArbitrageScreenLook): string =>
  ready ? look.text : look.text3

/** The feed tag's words (connOf's), one per state of the feed. */
type FeedLabel = keyof typeof FEED_EMS
/** The widest feed tag's word, in ems: the row keeps a place for it, whichever the feed. */
const WIDEST_FEED_EM = Math.max(...Object.values(FEED_EMS))
/**
 * The header row's type sizes (sp, before the OS font scale): the title's; the plate's and, in the
 * row, the feed tag's words'. `tagUnder`: the feed's tag is on a line of its own under the row, at
 * the board's 12.
 */
export type HeaderFit = { title: number; tag: number; tagUnder: boolean }

/**
 * The sizes that keep the header row's words whole in `width` dp at the OS font scale: the board's
 * 18 and 12 where they fit, grown by the OS font (the title to 1.3, the plate's and the tag's words
 * to 1.15). Else the title shrinks to 16 dp, then the plate's and the tag's words to the board's 12
 * dp, then the title to 12 dp, never smaller than they (ArbitrageScreen.fit.test.tsx). Where the
 * row would not hold the widest feed's tag even so, the feed's tag goes on a line of its own under
 * it, whichever the feed (so the header never moves as the feed changes), and the row sizes its
 * title and plate alone. React Native draws no smaller text to fit on its own (it ignores
 * minimumFontScale), so the sizes are reckoned here from the words' widths, a little over the
 * wider of SF and Roboto.
 */
export function headerFit(
  width: number,
  fontScale: number,
  mode: 'live' | 'analyze' | 'unknown',
  feed: FeedLabel,
): HeaderFit {
  const titleScale = drawnScale(fontScale, MAX_SCALE)
  const tagScale = drawnScale(fontScale, TAG_MAX_SCALE)
  const plate = mode === 'unknown' ? null : MODE_LABEL[mode]
  const chip = (words: number) => words + 2 * (CHIP_PAD + CHIP_EDGE)
  // the plate's spacing grows with the full OS font scale, as Android draws it
  const plateWidth = (tag: number) =>
    plate === null ? 0 : chip(plate.length * (MONO_EM * tag * tagScale + MODE_TRACKING * fontScale))
  /** Whether the row holds the title and the plate at these sizes, and a feed tag `feedEm` wide. */
  const fits = (feedEm: number | null) => (title: number, tag: number) => {
    const parts = 3 + (plate === null ? 0 : 1) + (feedEm === null ? 0 : 1)
    const fixed = 2 * ICON_BUTTON + (parts - 1) * HEAD_GAP + HEAD_END
    const feedWidth = feedEm === null ? 0 : chip(feedEm * tag * tagScale)
    return fixed + TITLE_EM * title * titleScale + plateWidth(tag) + feedWidth <= width
  }
  const titleLeast = TITLE_LEAST / titleScale
  const tagLeast = TAG_SIZE / tagScale
  const titleFloor = TAG_SIZE / titleScale
  const tagUnder = !fits(WIDEST_FEED_EM)(titleFloor, tagLeast)
  const row = fits(tagUnder ? null : FEED_EMS[feed])
  let title = TITLE_SIZE
  let tag = TAG_SIZE
  while (!row(title, tag) && title > titleLeast) title = Math.max(titleLeast, title - STEP)
  while (!row(title, tag) && tag > tagLeast) tag = Math.max(tagLeast, tag - STEP)
  while (!row(title, tag) && title > titleFloor) title = Math.max(titleFloor, title - STEP)
  return { title, tag, tagUnder }
}

type Sheet = { kind: 'filters' } | { kind: 'trade'; id: string }
/** The list's order: the pair ids as last ranked, and the rows that membership was read from. */
type Ranking = {
  pairs: readonly ArbPair[] | null
  order: readonly string[]
  basis: ReadonlyMap<string, SpreadRow>
  at: number | null
}

const two = (n: number) => String(n).padStart(2, '0')
/** `14:32:05` in IST. */
function istTime(ms: number): string {
  const { hh, mm, ss } = istClock(ms)
  return `${two(hh)}:${two(mm)}:${two(ss)}`
}

const blank = (pair: ArbPair): SpreadRow => ({ pair, fresh: false, liquid: false, hasData: false })

/**
 * The feed's label and tone: live and connecting neutral, polling a warning (ARB-L7). Each names
 * the feed, so beside the ANALYZE or LIVE badge it never reads as a second trading mode (UX
 * re-score 2026-12-07).
 */
function connOf(feed: FeedState): { label: FeedLabel; tone: HeaderTone } {
  if (feed === 'live') return { label: 'Feed: live', tone: 'neutral' }
  if (feed === 'polling') return { label: 'Feed: polling', tone: 'warning' }
  return { label: 'Feed: connecting', tone: 'neutral' }
}

/** ARB-L10: after NFO closes while MCX trades, the scanner opens on MCX. */
function openingFilters(now: number): { filters: Filters; nfoClosed: boolean } {
  const nfoClosed = !isExchangeOpen('NFO', now) && isExchangeOpen('MCX', now)
  return { filters: nfoClosed ? { ...NO_FILTERS, exchange: 'MCX' } : NO_FILTERS, nfoClosed }
}

/** The closed state's sentence for the exchanges in view that are closed, or null. */
function closedLine(exchanges: readonly string[], now: number): string | null {
  const closed = exchanges.filter((ex) => !isExchangeOpen(ex, now))
  if (closed.length === 0 || closed.length < exchanges.length) return null
  const [a, b] = closed
  if (closed.length === 1 && a) {
    return `${a} is closed (opens ${OPENS[a] ?? '09:15'} IST). Spreads need live bid and ask.`
  }
  return `${a} and ${b} are closed (they open ${OPENS[a ?? ''] ?? ''} and ${OPENS[b ?? ''] ?? ''} IST). Spreads need live bid and ask.`
}

export function ArbitrageScreen(): JSX.Element {
  const router = useRouter()
  const look = arbitrageScreenLook(useTheme().scheme)
  const insets = useContext(SafeAreaInsetsContext) ?? NO_INSETS
  const { width, fontScale } = useWindowDimensions()
  const active = useScreenActive()
  const feedState = useConnection((st) => st.feed)
  const analyzer = useConnection((st) => st.analyzer)
  const transport = useConnection((st) => st.transport)
  const brokerSession = useConnection((st) => st.brokerSession)
  const polling = feedState === 'polling'
  const reduceMotion = useReduceMotion()
  const [openedAt] = useState(() => Date.now())
  const [opening] = useState(() => openingFilters(Date.now()))

  const universe = useUniverse(active)
  const uni = universe.state
  const pairs = uni.kind === 'ready' ? uni.universe.pairs : NO_PAIRS
  const pairById = useMemo(() => new Map(pairs.map((p) => [p.id, p])), [pairs])

  const [filters, setFilters] = useState<Filters>(opening.filters)
  const [nfoNote, setNfoNote] = useState(opening.nfoClosed)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const tradePair = sheet?.kind === 'trade' ? (pairById.get(sheet.id) ?? null) : null

  const [ranking, setRanking] = useState<Ranking>({
    pairs: null,
    order: [],
    basis: NO_ROWS,
    at: null,
  })
  const [pill, setPill] = useState(false)
  const [range, setRange] = useState({ first: 0, last: -1 })
  const [note, setNote] = useState<string | null>(null)
  const [pulled, setPulled] = useState(false)
  const offsetY = useRef(0)
  const touchedAt = useRef(0)
  const logged = useRef(false)
  const listRef = useRef<FlashListRef<string>>(null)

  // the universe's order until the first rank of it
  const order = ranking.pairs === pairs ? ranking.order : pairs.map((p) => p.id)
  const listed = useMemo(() => {
    const rows: SpreadRow[] = []
    for (const id of order) {
      const pair = pairById.get(id)
      if (pair) rows.push(ranking.basis.get(id) ?? blank(pair))
    }
    return filterRows(rows, toFilter(filters)).map((r) => r.pair.id)
  }, [order, pairById, ranking.basis, filters])
  // the rows in view and the few below, once the list has said which are in view
  const visible = useMemo(() => {
    if (range.last < 0) return NO_PAIRS
    const out: ArbPair[] = []
    for (const id of listed.slice(range.first, range.last + 1 + BELOW)) {
      const pair = pairById.get(id)
      if (pair) out.push(pair)
    }
    return out
  }, [listed, range, pairById])

  /** A snapshot landed: re-rank where the reader is not in the way, else offer to (ARB-L3). */
  const onSnapshot = (rows: ReadonlyMap<string, SpreadRow>, manual: boolean) => {
    const ranked = rankRows([...rows.values()])
    const idle = manual || Date.now() - touchedAt.current >= IDLE_MS
    if (sheet === null && offsetY.current <= 0 && idle) {
      setRanking({ pairs, order: ranked.map((r) => r.pair.id), basis: rows, at: Date.now() })
      setPill(false)
      if (!logged.current && uni.kind === 'ready') {
        logged.current = true
        log.info(
          'arbitrage',
          `open arbitrage ${Date.now() - openedAt} ms, pairs ${pairs.length}, master ${uni.fetched}`,
        )
      }
      return
    }
    const top = filterRows(ranked, toFilter(filters))
      .slice(0, TOP)
      .map((r) => r.pair.id)
    if (top.join('\n') !== listed.slice(0, TOP).join('\n')) setPill(true)
  }
  const feed = useSpreadFeed({ pairs, active, polling, visible, sheet: tradePair, onSnapshot })
  const { rows, snapshot } = feed

  const rerank = () => {
    tapLight()
    setRanking({
      pairs,
      order: rankRows([...rows.values()]).map((r) => r.pair.id),
      basis: rows,
      at: Date.now(),
    })
    setPill(false)
    offsetY.current = 0
    listRef.current?.scrollToOffset({ offset: 0, animated: !reduceMotion })
  }
  /** A filter changed: the list keeps its order, and its members are read at today's prices. */
  const changeFilters = (patch: Partial<Filters>) => {
    setFilters((f) => ({ ...f, ...patch }))
    if (patch.exchange !== undefined) setNfoNote(false)
    setRanking((r) => ({ ...r, basis: rows }))
  }
  const refresh = () => {
    const since = feed.refresh()
    if (since === null) return true
    setNote(`Updated ${Math.floor(since / 1000)} s ago`)
    return false
  }
  useEffect(() => {
    if (note === null) return
    const t = setTimeout(() => setNote(null), NOTE_MS)
    return () => clearTimeout(t)
  }, [note])
  useEffect(() => {
    if (!snapshot.pending) setPulled(false)
  }, [snapshot.pending])

  // Android's back closes the filters sheet before it leaves (the trade sheet handles its own).
  const filtersOpen = sheet?.kind === 'filters'
  useEffect(() => {
    if (!filtersOpen) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setSheet(null)
      return true
    })
    return () => sub.remove()
  }, [filtersOpen])

  // --- The list -----------------------------------------------------------------------------
  const columns = rowColumns(width, fontScale)
  const pending = snapshot.at === null
  const onRow = useCallback((pair: ArbPair) => {
    Keyboard.dismiss()
    setSheet({ kind: 'trade', id: pair.id })
  }, [])
  const onViewable = useRef((info: { viewableItems: ViewToken<string>[] }) => {
    let first = Number.POSITIVE_INFINITY
    let last = -1
    for (const v of info.viewableItems) {
      if (v.index === null || v.index === undefined) continue
      first = Math.min(first, v.index)
      last = Math.max(last, v.index)
    }
    setRange(last < 0 ? { first: 0, last: -1 } : { first, last })
  }).current
  const touched = () => {
    touchedAt.current = Date.now()
  }

  let body: ReactNode
  if (uni.kind === 'loading') {
    body = <ArbSkeleton slow={uni.slow} look={look} />
  } else if (uni.kind === 'none') {
    body = (
      <View testID="arb-no-master">
        <EmptyState
          title={NO_MASTER}
          body="Spreads come from the NFO and MCX contract lists, which download from your server once a day."
          action={
            <Button testID="arb-retry" title="Retry" variant="secondary" onPress={universe.retry} />
          }
        />
      </View>
    )
  } else if (listed.length === 0) {
    body = (
      <View testID="arb-no-match">
        <EmptyState
          title={pairs.length === 0 ? 'No calendar pairs in the contract lists' : NO_MATCH}
          action={
            pairs.length === 0 ? undefined : (
              <Button
                testID="arb-clear-filters"
                title="Clear filters"
                variant="secondary"
                onPress={() => changeFilters(NO_FILTERS)}
              />
            )
          }
        />
      </View>
    )
  } else {
    body = (
      <FlashList
        ref={listRef}
        testID="arb-list"
        data={listed}
        keyExtractor={(id) => id}
        renderItem={({ item }) => {
          const pair = pairById.get(item)
          if (!pair) return null
          return (
            <SpreadRowView
              row={rows.get(item) ?? ranking.basis.get(item) ?? blank(pair)}
              pending={pending}
              columns={columns}
              onPress={onRow}
            />
          )
        }}
        extraData={rows}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={VIEWABILITY}
        onScroll={(e) => {
          offsetY.current = e.nativeEvent.contentOffset.y
        }}
        scrollEventThrottle={16}
        onScrollBeginDrag={touched}
        onScrollEndDrag={touched}
        onMomentumScrollEnd={touched}
        onTouchStart={touched}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        refreshing={pulled && snapshot.pending}
        onRefresh={() => setPulled(refresh())}
        contentContainerStyle={{ paddingBottom: insets.bottom }}
      />
    )
  }

  // --- The header and the status line -------------------------------------------------------
  /** The exchanges of the rows listed: the closed line names those. */
  const shownExchanges = [...new Set(listed.map((id) => pairById.get(id)?.exchange ?? ''))]
  const anyData = listed.some((id) => rows.get(id)?.hasData)
  const closed =
    uni.kind === 'ready' && !pending && !anyData && listed.length > 0
      ? closedLine(shownExchanges, feed.pricedAt)
      : null
  const status = [
    nfoNote ? 'NFO closed · showing MCX' : null,
    `${listed.length} of ${pairs.length} pairs`,
    note ??
      (ranking.at !== null && ranking.pairs === pairs ? `ranked ${istTime(ranking.at)}` : null),
    polling ? `visible rows every ${Math.round(feed.pollMs / 1000)} s` : null,
  ]
    .filter((x) => x !== null)
    .join(' · ')

  const ready = uni.kind === 'ready'
  const warned = transport === 'http' || brokerSession === 'logged_out'

  return (
    <View testID="arb-screen" style={[styles.fill, { backgroundColor: look.surface }]}>
      {/* the canvas from the status bar down; the filter bar, its last band, draws the rule
          under it, so the header draws its own only while the bar is away */}
      <View
        testID="arb-header"
        style={[
          { paddingTop: insets.top, backgroundColor: look.canvas },
          ready ? null : [styles.headerRule, { borderBottomColor: look.line }],
        ]}
      >
        <ArbHeaderRow
          look={look}
          mode={analyzer}
          feed={feedState}
          ready={ready}
          onBack={() => router.back()}
          onRefresh={() => {
            tapLight()
            refresh()
          }}
        />
        <View testID="arb-status" style={styles.statusRow}>
          <Text
            testID="arb-status-text"
            numberOfLines={1}
            maxFontSizeMultiplier={MAX_SCALE}
            style={[styles.status, { color: look.text2 }]}
          >
            {ready ? status : ''}
          </Text>
          {ready && !warned ? <Legend look={look} /> : null}
          {warned ? (
            <View style={styles.warnings}>
              {transport === 'http' ? (
                <HeaderTag testID="badge-http" label="Not encrypted" tone="warning" look={look} />
              ) : null}
              {brokerSession === 'logged_out' ? (
                <HeaderTag
                  testID="badge-broker"
                  label="Broker logged out"
                  tone="loss"
                  look={look}
                />
              ) : null}
            </View>
          ) : null}
        </View>
      </View>
      {ready ? (
        <ArbFilterBar
          value={filters}
          onChange={changeFilters}
          onMore={() => setSheet({ kind: 'filters' })}
          onRerank={pill && listed.length > 0 ? rerank : undefined}
        />
      ) : null}
      {snapshot.error !== null && snapshot.error !== undefined ? (
        <SnapshotBanner
          testID="arb-snapshot-error"
          look={look}
          text={
            snapshot.error instanceof ApiError
              ? userMessage(snapshot.error)
              : "Couldn't read the prices."
          }
          onRetry={() => refresh()}
        />
      ) : null}
      {closed ? (
        <Text testID="arb-closed" style={[styles.note, { color: look.text2 }]}>
          {closed}
        </Text>
      ) : null}
      <View style={styles.fill}>{body}</View>

      {filtersOpen ? (
        <ArbFiltersSheet value={filters} onChange={changeFilters} onClose={() => setSheet(null)} />
      ) : null}
      {tradePair ? (
        <TradeSheet
          key={tradePair.id}
          pair={tradePair}
          row={rows.get(tradePair.id)}
          feeding={active && !polling}
          reduceMotion={reduceMotion}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </View>
  )
}

/**
 * The header's row: Back, the title, the mode plate, the feed's tag and Refresh; or, where the row
 * cannot hold the feed's tag (headerFit), the row without it and the tag on a line under it.
 */
export function ArbHeaderRow(p: {
  look: ArbitrageScreenLook
  mode: 'live' | 'analyze' | 'unknown'
  feed: FeedState
  ready: boolean
  onBack: () => void
  onRefresh: () => void
}) {
  const { look, mode, ready } = p
  const conn = connOf(p.feed)
  const { width, fontScale } = useWindowDimensions()
  const fit = headerFit(width, fontScale, mode, conn.label)
  const tag = (
    <HeaderTag
      testID="arb-conn"
      label={conn.label}
      tone={conn.tone}
      look={look}
      size={fit.tagUnder ? undefined : fit.tag}
    />
  )
  return (
    <>
      <View testID="arb-header-row" style={styles.headRow}>
        <Pressable
          testID="arb-back"
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={p.onBack}
          style={styles.iconButton}
        >
          <Icon testID="arb-back-icon" name={BACK} size={22} color={look.text} />
        </Pressable>
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          maxFontSizeMultiplier={MAX_SCALE}
          style={[styles.title, { color: look.text, fontSize: fit.title }]}
        >
          Arbitrage
        </Text>
        {mode === 'unknown' ? null : (
          <ModePlate mode={mode} look={look} testID="arb-mode" size={fit.tag} />
        )}
        {fit.tagUnder ? null : tag}
        <Pressable
          testID="arb-refresh"
          accessibilityRole="button"
          accessibilityLabel="Refresh prices"
          disabled={!ready}
          onPress={p.onRefresh}
          style={styles.iconButton}
        >
          <Icon
            testID="arb-refresh-icon"
            name={REFRESH}
            size={18}
            color={refreshInk(ready, look)}
          />
        </Pressable>
      </View>
      {fit.tagUnder ? (
        <View testID="arb-conn-line" style={styles.connLine}>
          {tag}
        </View>
      ) : null}
    </>
  )
}

/**
 * The marks' one legend, at the end of the status line (ux-bar ARB-L9). It gives way to the G16
 * warnings, which need the room at 360 dp; the line's text truncates before it does.
 */
export function Legend({ look }: { look: ArbitrageScreenLook }) {
  const word = [styles.legendWord, { color: look.text2 }]
  return (
    <View
      testID="arb-legend"
      accessible
      accessibilityLabel="A filled dot is a live price, a ring a stale one"
      style={styles.legend}
    >
      <View style={styles.legendKey}>
        <FreshMark testID="arb-legend-live" fresh />
        <Text maxFontSizeMultiplier={MAX_SCALE} style={word}>
          Live
        </Text>
      </View>
      <View style={styles.legendKey}>
        <FreshMark testID="arb-legend-stale" fresh={false} />
        <Text maxFontSizeMultiplier={MAX_SCALE} style={word}>
          Stale
        </Text>
      </View>
    </View>
  )
}

/**
 * The mode as the board's plate, with its id on the label (so a flow reads the id and the text
 * from one node, as ModeBadge does). Its word is `size` sp (the board's 12 unless the header row
 * needs it smaller), grown by the OS font to 1.15 at most.
 */
export function ModePlate(p: {
  mode: 'live' | 'analyze'
  look: ArbitrageScreenLook
  testID: string
  size?: number
}) {
  const m = modePlate(p.mode, p.look)
  return (
    <View
      testID={`${p.testID}-plate`}
      style={[
        styles.plate,
        { backgroundColor: m.plate, borderColor: m.edge, borderStyle: m.edgeStyle },
      ]}
    >
      <Text
        testID={p.testID}
        maxFontSizeMultiplier={TAG_MAX_SCALE}
        style={[styles.modeLabel, { color: m.ink, fontSize: p.size ?? TAG_SIZE }]}
      >
        {MODE_LABEL[p.mode]}
      </Text>
    </View>
  )
}

/**
 * A tag in the header: the feed, or a connection warning (the Tag component, in words). Its word
 * is `size` sp (the board's 12 unless the header row needs it smaller), grown by the OS font to
 * 1.15 at most.
 */
export function HeaderTag(p: {
  label: string
  tone: HeaderTone
  look: ArbitrageScreenLook
  testID: string
  size?: number
}) {
  const k = tagColours(p.tone, p.look)
  return (
    <View testID={p.testID} style={[styles.tag, { backgroundColor: k.plate }]}>
      <Text
        maxFontSizeMultiplier={TAG_MAX_SCALE}
        style={[styles.tagLabel, { color: k.ink, fontSize: p.size ?? TAG_SIZE }]}
      >
        {p.label}
      </Text>
    </View>
  )
}

/** A snapshot that failed: the ShellBanner in the warning tone, with Retry. */
export function SnapshotBanner(p: {
  text: string
  look: ArbitrageScreenLook
  onRetry: () => void
  testID: string
}) {
  const { look } = p
  return (
    <View
      testID={p.testID}
      style={[
        styles.banner,
        {
          backgroundColor: look.raised,
          borderLeftColor: look.warning,
          borderBottomColor: look.line,
        },
      ]}
    >
      <View style={styles.bannerGlyph}>
        <Icon testID={`${p.testID}-icon`} name={ALERT} size={18} color={look.warning} />
      </View>
      <View style={styles.bannerBody}>
        <Text style={[styles.bannerText, { color: look.text }]}>{p.text}</Text>
        <View style={styles.bannerActions}>
          <Pressable
            testID={`${p.testID}-retry`}
            accessibilityRole="button"
            hitSlop={RETRY_SLOP}
            onPress={p.onRetry}
            style={styles.bannerAction}
          >
            <Text style={[styles.bannerActionText, { color: look.text }]}>Retry</Text>
          </Pressable>
        </View>
      </View>
    </View>
  )
}

/** The contract list is out: the spread row's frame with bars, and after a second what it waits for. */
export function ArbSkeleton({ slow, look }: { slow: boolean; look: ArbitrageScreenLook }) {
  return (
    <View testID="arb-skeleton" accessibilityLabel="Loading">
      {slow ? (
        <Text testID="arb-downloading" style={[styles.note, { color: look.text2 }]}>
          {DOWNLOADING}
        </Text>
      ) : null}
      {['a', 'b', 'c', 'd', 'e', 'f'].map((k) => (
        <View
          key={k}
          testID={`arb-skeleton-row-${k}`}
          style={[styles.skeletonRow, { borderBottomColor: look.grid }]}
        >
          <View style={[styles.skeletonName, { backgroundColor: look.raised }]} />
          <View style={[styles.skeletonNum, { backgroundColor: look.raised }]} />
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  // the header's own rule, while the filter bar (which draws it) is away
  headerRule: { borderBottomWidth: 1 },
  // the board's row: 52 high (it grows with the OS font), 6 dp between its parts, 4 at its end
  headRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    gap: HEAD_GAP,
    paddingRight: HEAD_END,
  },
  iconButton: {
    width: ICON_BUTTON,
    height: ICON_BUTTON,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { flex: 1, minWidth: 0, fontSize: TITLE_SIZE, lineHeight: 28, fontWeight: '600' },
  // the ModePlate at size 20: 20 high (it grows with the OS font), 6 at the sides, radius 4, a 1 dp
  // edge; its word 12 mono (500) on a 16 dp line, spaced 0.06 em
  plate: {
    minHeight: 20,
    paddingHorizontal: CHIP_PAD,
    borderRadius: 4,
    borderWidth: CHIP_EDGE,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  modeLabel: {
    fontFamily: MONO_FONT,
    fontSize: TAG_SIZE,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: MODE_TRACKING,
  },
  // the Tag: 20 high (it grows with the OS font), 6 at the sides, radius 4, inside a 1 dp edge that
  // does not show; its word 12 (500) on a 16 dp line, in words (the sans face)
  tag: {
    minHeight: 20,
    paddingHorizontal: CHIP_PAD,
    borderRadius: 4,
    borderWidth: CHIP_EDGE,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  tagLabel: { fontSize: TAG_SIZE, lineHeight: 16, fontWeight: '500' },
  // the feed's tag on its own line under the row: 16 dp in, as the status line under it
  connLine: { flexDirection: 'row', paddingHorizontal: 16, paddingBottom: 4 },
  // the board's status line: 24 high (it grows with the OS font), 16 dp in, 12 between its parts
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 24,
    paddingHorizontal: 16,
  },
  status: { flex: 1, minWidth: 0, fontSize: 12, lineHeight: 16, fontVariant: ['tabular-nums'] },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 0 },
  legendKey: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legendWord: { fontSize: 12, lineHeight: 16 },
  warnings: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 },
  // the closed and downloading lines: the status line's voice, 16 dp in
  note: { fontSize: 12, lineHeight: 16, paddingHorizontal: 16, paddingVertical: 8 },
  // the ShellBanner: 12 from the top, 8 from the bottom, 13 in at the left inside its 3 dp rule,
  // 16 at the right, 12 between its glyph and its words; a 1 dp foot
  banner: {
    flexDirection: 'row',
    gap: 12,
    paddingTop: 12,
    paddingBottom: 8,
    paddingLeft: 13,
    paddingRight: 16,
    borderLeftWidth: 3,
    borderBottomWidth: 1,
  },
  bannerGlyph: { paddingTop: 2 },
  bannerBody: { flex: 1, minWidth: 0, gap: 4 },
  bannerText: { fontSize: 14, lineHeight: 20 },
  bannerActions: { flexDirection: 'row', gap: 16 },
  // a word button: 36 high, 44 wide at the least (its slop makes the target 44 high)
  bannerAction: { minHeight: 36, minWidth: 44, justifyContent: 'center' },
  bannerActionText: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  // the spread row's frame: 60 high, 16 dp in, a 1 dp rule; the Skeleton's bars, 12 high, 4 round
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 60,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
  },
  skeletonName: { width: 96, height: 12, borderRadius: 4 },
  skeletonNum: { width: 56, height: 12, borderRadius: 4 },
})
