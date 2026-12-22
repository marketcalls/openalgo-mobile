// One calendar pair as a Kite list row (ux-bar ARB-L1, ARB-L2, ARB-L9): the underlying with a
// freshness mark over its exchange and months; the two mids, each with the side it is traded at;
// the spread % over the net credit per unit. The row is the button (it opens the trade sheet), and
// its values change in place, never its place in the list.
// The v3 look is a spread row of the component "ArbitrageBody" (CaEV) on the boards "Arbitrage /
// Live dark" (a6YN) and "Arbitrage / Live light" (a6YS), page "PaA Tools" of the Paper file
// "OpenAlgo Mobile v3": the row on the surface, at least 60 dp, 16 dp in at the sides, ruled off by
// 1 dp in the grid colour; every word and figure in the mono face. At the left the underlying 14
// (600) on a 20 dp line in the text colour after its mark, 6 dp before it: live, an 8 dp dot in
// profit green; stale, an 8 dp ring, 1.5 dp, in text 3; 2 dp under it the exchange and months 12 on
// a 16 dp line in text 3. Then the legs, at the right of their zone: each 12 on an 18 dp line in
// text 2, the letter of its side (600) in buy blue (B) or sell orange (S) and a space before the
// mid. At the right the spread % 16 (600) on a 22 dp line, profit green above zero and loss red
// below, over the net credit 12 on a 16 dp line in text 3.
// What no board draws follows the closest specs:
// - A spread % that is zero or unknown (`--`) is in text 3, the row's quietest ink, as it was.
// - The bars that stand for figures not known yet are the "Skeleton" component (Ca10) on a surface
//   ground: 12 high, 4 round, in the raised colour.
// Departures, each to keep what the row already promised:
// - A stale row recedes through quieter colours at full strength (staleInks), where the board
//   fades its legs and spread to 60%: the mids step from text 2 to text 3; the side letters and the
//   spread % keep their colours, as the funds' stale M2M does, and the net and a flat spread % are
//   text 3 already. At 60% Live light's mids come to 2.92:1, its S 2.53:1, its green spread 2.61:1
//   and its net 2.38:1; Live dark's mids 3.72:1 and its net 2.53:1, all under 4.5:1.
// - The exchange and months start under the mark, where the board sets them 14 dp in (under the
//   underlying): in the mono face the line is 13 characters (93.9 dp at 12 sp in Menlo), and with
//   the 14 dp it would outgrow the underlying's least room (LEFT) at 412 dp and font 1.3, where
//   the mids still show (ARB-L2).
// - The zones stay 8 dp apart, where the board sets 12: at 12 the three zones no longer fit 412 dp
//   at font 1.3, and the mids would drop there (ARB-L2).
// - The spread zone stays 84 dp, where the board draws 76: '+999.99%' at 16 sp (600) needs up to
//   81.9 dp at font 1 (ARB-L2). The board's legs take their own width; here they keep a zone at
//   least MID wide, their figures at its right edge, so they line up from row to row.
// - A row whose mids need more than MID (an MCX silver pair's 'B 1,48,731.00') widens its mids zone
//   into what the underlying does not need, never into its least, and keeps the board's size;
//   where the row has no such room the mids shrink, never under 12 dp drawn, and past that take a
//   second line (midsFit). They are never cut (review 2026-12-22: on a 411 dp phone at font 1.0
//   Android drew 12 sp at a whole 32 px, where 2.625 gives 31.5, and 'B 1,48,731.00' needed
//   95.6 dp of the 95: the silver rows read 'B 1,48,731.…').
// - Paper sets Geist Mono, which the app does not bundle: the platform mono stands in.
import { memo } from 'react'
import { Platform, Pressable, StyleSheet, View } from 'react-native'
import type { Direction, SpreadRow } from '~/market/arbitrage/spread'
import type { ArbPair } from '~/market/arbitrage/universe'
import { drawnScale, fitMonoWhole, monoWidth } from '~/ui/fitText'
import { fmtPct, fmtPrice, fmtSigned } from '~/ui/format'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'

/** Dense numeric rows stop growing with the OS font scale here (G9). */
export const MAX_SCALE = 1.3
const SIDE = 16
const GAP = 8
/**
 * The zones' widths at font scale 1: the underlying's least, the mids' least, the spread. MID holds
 * 'B 1,32,456.00' by its glyphs (12 sp in Menlo, 93.9 dp; 13 sp in SF once, 88.6), though not as
 * Android draws it at every density: a row whose mids need more widens the zone (midsFit). RIGHT
 * holds '+999.99%' (16 sp 600: 77.1 dp in Menlo, 81.9 in SF, the wider of SF and Roboto as Chrome
 * measures it); LEFT the exchange and months (93.9 dp in Menlo). At 412 dp and 1.3 the mids still
 * fit (ARB-L2).
 */
const LEFT = 100
const MID = 95
const RIGHT = 84
/** The mids: the board's 12 on an 18 dp line, never drawn under 12 dp. */
const MID_SIZE = 12
const MID_LINE = 18
const MID_LEAST_DP = 12

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

/** The spread row's colours for one look: literal copies of the board's values. */
export type SpreadRowLook = {
  /** The row's ground. */
  surface: string
  /** A bar standing for a figure not known yet (the Skeleton component on a surface ground). */
  raised: string
  /** The rule under each row. */
  grid: string
  /** The underlying. */
  text: string
  /** The mids. */
  text2: string
  /** The exchange and months, the net credit, a flat spread %, a stale row's mids; the stale ring. */
  text3: string
  /** A spread % above zero; the live dot. */
  profit: string
  /** A spread % below zero. */
  loss: string
  /** The B on the leg bought. */
  buy: string
  /** The S on the leg sold. */
  sell: string
}

// Read from the Paper file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3), page "PaA Tools":
// board "Arbitrage / Live light" (a6YS; body a6YV, list a6YV.C, rows a6YV.D, a live one
// "NIFTY NFO · DEC→FEB" and a stale one "CRUDEOIL MCX · JAN→FEB") and "Arbitrage / Live dark"
// (a6YN; the same layers under a6YQ), with the Skeleton component's tone on a surface ground (Ca10).
const SPREAD_ROW_LIGHT: SpreadRowLook = {
  surface: '#ffffff',
  raised: '#f6f6f6',
  grid: '#f0f0f0',
  text: '#0f0f0f',
  text2: '#525252',
  text3: '#6e6e6e',
  profit: '#007a34',
  loss: '#cd1622',
  buy: '#1957d2',
  sell: '#c14900',
}

const SPREAD_ROW_DARK: SpreadRowLook = {
  surface: '#0a0a0a',
  raised: '#131313',
  grid: '#141414',
  text: '#f3f3f3',
  text2: '#ababab',
  text3: '#828282',
  profit: '#3ddf7d',
  loss: '#ff5e5e',
  buy: '#5ea1ff',
  sell: '#fe973b',
}

/** The spread row's colours for one look (Live light or Live dark). */
export function spreadRowLook(scheme: Scheme): SpreadRowLook {
  return scheme === 'dark' ? SPREAD_ROW_DARK : SPREAD_ROW_LIGHT
}

/** Which colour each of the row's neutral texts takes. */
export type SpreadInks = {
  /** The underlying. */
  name: string
  /** The exchange and months. */
  sub: string
  /** The two mids. */
  mid: string
  /** The net credit per unit. */
  net: string
  /** A spread % that is zero or unknown. */
  flat: string
}

/** A live row's inks: the board's. */
export const freshInks = (look: SpreadRowLook): SpreadInks => ({
  name: look.text,
  sub: look.text3,
  mid: look.text2,
  net: look.text3,
  flat: look.text3,
})

/**
 * A stale row's inks: the mids one step quieter, at full strength, where the board fades the legs
 * and the spread to 60% (see the departure above). The rest is text 3 already, or carries a side
 * or a sign.
 */
export const staleInks = (look: SpreadRowLook): SpreadInks => ({
  ...freshInks(look),
  mid: look.text3,
})

/** The spread %'s colour: profit green above zero, loss red below, else the row's flat ink. */
export function pctInk(pct: number | undefined, look: SpreadRowLook, ink: SpreadInks): string {
  if (pct === undefined || pct === 0) return ink.flat
  return pct > 0 ? look.profit : look.loss
}

/** A side letter's colour: buy blue on B, sell orange on S. */
export const sideInk = (letter: 'B' | 'S', look: SpreadRowLook): string =>
  letter === 'B' ? look.buy : look.sell

/** A row's zones: see rowColumns. */
export type RowColumns = {
  /** The row shows the mids. */
  mids: boolean
  /** The underlying's least, the mids' least and the spread's width, in dp. */
  left: number
  mid: number
  right: number
  /** The most the mids may take, in dp: the row less the underlying's least, the spread, gaps. */
  most: number
  /** The OS font scale the row's words are drawn at (to 1.3). */
  scale: number
}

/**
 * The row's zones at a width and font scale (at most 1.3): the mids show only when all three fit
 * at their widths, so the underlying (which takes the rest) and the spread % never truncate
 * first; otherwise the trade sheet shows them.
 */
export function rowColumns(widthDp: number, fontScale: number): RowColumns {
  const s = drawnScale(fontScale, MAX_SCALE)
  const [left, mid, right] = [LEFT * s, MID * s, RIGHT * s]
  return {
    mids: left + mid + right + 2 * GAP <= widthDp - 2 * SIDE,
    left,
    mid,
    right,
    most: widthDp - 2 * SIDE - 2 * GAP - left - right,
    scale: s,
  }
}

/**
 * A row's mids, each line its side's letter and a space, then the mid (`lines`): the zone's width,
 * in dp, and the size and line height both take, in sp. The zone is the columns' least, or as wide
 * as the wider line needs at the board's 12 where the row has that room (columns.most, which keeps
 * the underlying its least); where it has not, the mids shrink to fit, never under 12 dp drawn,
 * and past that take a second line (fitMonoWhole). The mids are never cut.
 */
export function midsFit(
  lines: readonly string[],
  columns: RowColumns,
): { width: number; size: number; lineHeight: number; oneLine: boolean } {
  const scale = columns.scale
  // the wider line: the mono face gives every glyph one advance
  let text = ''
  for (const line of lines) if ([...line].length > [...text].length) text = line
  const most = Math.max(columns.mid, columns.most)
  const width = Math.min(most, Math.max(columns.mid, monoWidth(text, MID_SIZE * scale)))
  const fit = fitMonoWhole({
    text,
    room: width,
    base: MID_SIZE,
    line: MID_LINE,
    floor: MID_LEAST_DP / scale,
    scale,
  })
  return { width, ...fit }
}

/** `NFO-NIFTY-NEAR-NEXT`: the row's part of its testIDs (`{X}` is [A-Z0-9&_-]). */
export function rowId(p: Pick<ArbPair, 'exchange' | 'underlying' | 'type'>): string {
  return `${p.exchange}-${p.underlying}-${p.type}`.toUpperCase().replace(/[^A-Z0-9&_-]/g, '_')
}

/** The month of a DD-MMM-YY expiry, upper case: `DEC`. */
export const monthOf = (expiry: string): string => expiry.split('-')[1]?.toUpperCase() ?? expiry

/** The letter each leg's mid carries: B on the leg bought, S on the leg sold. */
function letters(dir: Direction | undefined): { near: 'B' | 'S'; far: 'B' | 'S' } | null {
  if (dir === 'SHORT_SPREAD') return { near: 'B', far: 'S' }
  if (dir === 'LONG_SPREAD') return { near: 'S', far: 'B' }
  return null
}

function spoken(row: SpreadRow): string {
  const { pair } = row
  const head = `${pair.underlying}, ${pair.exchange}, ${monthOf(pair.near.expiry)} to ${monthOf(pair.far.expiry)}`
  const fresh = row.fresh ? 'live' : 'stale'
  if (!row.hasData) return `${head}: no two-sided quote, ${fresh}`
  const l = letters(row.direction)
  const word = (x: 'B' | 'S') => (x === 'B' ? 'buy' : 'sell')
  const mids = l
    ? `${word(l.near)} near ${fmtPrice(row.nearMid)}, ${word(l.far)} far ${fmtPrice(row.farMid)}`
    : `near ${fmtPrice(row.nearMid)}, far ${fmtPrice(row.farMid)}`
  return `${head}: ${mids}, spread ${fmtPct(row.spreadPct)}, net ${fmtSigned(row.bestCredit)} per unit, ${fresh}`
}

export type SpreadRowProps = {
  row: SpreadRow
  /** The first snapshot is still out: a number not known yet is a bar, not `--`. */
  pending: boolean
  columns: RowColumns
  onPress(pair: ArbPair): void
}

export const SpreadRowView = memo(function SpreadRowView({
  row,
  pending,
  columns,
  onPress,
}: SpreadRowProps) {
  const look = spreadRowLook(useTheme().scheme)
  const { pair } = row
  const id = rowId(pair)
  const l = letters(row.direction)
  const waiting = pending && !row.hasData
  const ink = row.fresh || waiting ? freshInks(look) : staleInks(look)
  const pct = row.spreadPct
  const near = fmtPrice(row.nearMid)
  const far = fmtPrice(row.farMid)
  const fit = midsFit([l ? `${l.near} ${near}` : near, l ? `${l.far} ${far}` : far], columns)
  const midSize = { fontSize: fit.size, lineHeight: fit.lineHeight }
  // one line, as the board's: the side's letter and a space, then the mid. Two texts, not one
  // with a span: a nested text is no view on a phone, and e2e finds the mid by its testID. The mid
  // sets no line count: it is sized to show whole (midsFit), and never cut.
  const mid = (letter: 'B' | 'S' | undefined, value: string, testID: string) => (
    <View style={styles.midLine}>
      {letter ? (
        <Text
          maxFontSizeMultiplier={MAX_SCALE}
          style={[styles.mid, styles.letter, midSize, { color: sideInk(letter, look) }]}
        >
          {`${letter} `}
        </Text>
      ) : null}
      <Text
        testID={testID}
        maxFontSizeMultiplier={MAX_SCALE}
        style={[styles.mid, styles.midValue, midSize, { color: ink.mid }]}
      >
        {value}
      </Text>
    </View>
  )
  return (
    <Pressable
      testID={`arb-row-${id}`}
      accessibilityRole="button"
      accessibilityLabel={spoken(row)}
      accessibilityHint="Opens the spread's trade sheet"
      onPress={() => onPress(pair)}
      style={[styles.row, { backgroundColor: look.surface, borderBottomColor: look.grid }]}
    >
      <View style={styles.left}>
        <View style={styles.nameLine}>
          <FreshMark
            testID={`arb-row-fresh-${id}`}
            fresh={row.fresh}
            label={row.fresh ? 'live' : 'stale'}
          />
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={MAX_SCALE}
            style={[styles.name, { color: ink.name }]}
          >
            {pair.underlying}
          </Text>
        </View>
        <Text
          numberOfLines={1}
          maxFontSizeMultiplier={MAX_SCALE}
          style={[styles.sub, { color: ink.sub }]}
        >
          {`${pair.exchange} · ${monthOf(pair.near.expiry)}→${monthOf(pair.far.expiry)}`}
        </Text>
      </View>
      {columns.mids ? (
        <View style={[styles.mids, { width: waiting ? columns.mid : fit.width }]}>
          {waiting ? (
            <Bars color={look.raised} />
          ) : (
            <>
              {mid(l?.near, near, `arb-row-near-${id}`)}
              {mid(l?.far, far, `arb-row-far-${id}`)}
            </>
          )}
        </View>
      ) : null}
      <View style={[styles.right, { width: columns.right }]}>
        {waiting ? (
          <Bars color={look.raised} />
        ) : (
          <>
            <Text
              testID={`arb-row-pct-${id}`}
              numberOfLines={1}
              maxFontSizeMultiplier={MAX_SCALE}
              style={[styles.pct, { color: pctInk(pct, look, ink) }]}
            >
              {fmtPct(pct)}
            </Text>
            <Text
              testID={`arb-row-net-${id}`}
              numberOfLines={1}
              maxFontSizeMultiplier={MAX_SCALE}
              style={[styles.net, { color: ink.net }]}
            >
              {fmtSigned(row.bestCredit)}
            </Text>
          </>
        )}
      </View>
    </Pressable>
  )
})

/**
 * Freshness read by shape (ux-bar ARB-L9): a filled dot while live, a hollow ring when stale.
 * The rows and the status line's legend draw the same mark: the board's dot in profit green, its
 * ring 1.5 dp in text 3.
 */
export function FreshMark(p: { fresh: boolean; testID?: string; label?: string }) {
  const look = spreadRowLook(useTheme().scheme)
  return (
    <View
      testID={p.testID}
      accessibilityLabel={p.label}
      style={[
        styles.mark,
        p.fresh ? { backgroundColor: look.profit } : { borderWidth: 1.5, borderColor: look.text3 },
      ]}
    />
  )
}

/** Two skeleton bars where the numbers will be. */
function Bars({ color }: { color: string }) {
  return (
    <View style={styles.bars} accessibilityLabel="Loading">
      <View style={[styles.bar, { backgroundColor: color }]} />
      <View style={[styles.bar, styles.barShort, { backgroundColor: color }]} />
    </View>
  )
}

const styles = StyleSheet.create({
  // the board's row: 60 high (it grows with the OS font), 16 dp in at the sides, a 1 dp rule
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: GAP,
    minHeight: 60,
    paddingHorizontal: SIDE,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  left: { flex: 1, minWidth: 0, gap: 2 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  mark: { width: 8, height: 8, borderRadius: 4, flexShrink: 0 },
  // every word and figure in the mono face, its digits tabular
  name: {
    fontFamily: MONO_FONT,
    fontVariant: ['tabular-nums'],
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
    flexShrink: 1,
  },
  sub: { fontFamily: MONO_FONT, fontVariant: ['tabular-nums'], fontSize: 12, lineHeight: 16 },
  mids: { alignItems: 'flex-end' },
  midLine: { flexDirection: 'row', alignItems: 'baseline' },
  mid: {
    fontFamily: MONO_FONT,
    fontVariant: ['tabular-nums'],
    fontSize: MID_SIZE,
    lineHeight: MID_LINE,
  },
  letter: { fontWeight: '600' },
  midValue: { flexShrink: 1 },
  right: { alignItems: 'flex-end' },
  pct: {
    fontFamily: MONO_FONT,
    fontVariant: ['tabular-nums'],
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600',
  },
  net: { fontFamily: MONO_FONT, fontVariant: ['tabular-nums'], fontSize: 12, lineHeight: 16 },
  bars: { alignItems: 'flex-end', gap: 6 },
  // the Skeleton component: 12 high, 4 round
  bar: { width: 56, height: 12, borderRadius: 4 },
  barShort: { width: 40 },
})
