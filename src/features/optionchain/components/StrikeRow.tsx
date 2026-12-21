// One strike of the ladder (design 17.4, ux OC-2/3/5/8): the call on the left, the strike in the
// middle, the put on the right, mirrored, each side in two cells that fit 360 dp. Price view: OI
// outside over its neutral bar, the LTP over its change inside. Greeks view: the two Greeks picked,
// the first outside. A row reads only its own legs' ticks, so a tick re-renders this row alone; it
// prices them at the chain's shared forward and years. The spot marker sits between the strikes
// around the live spot; the money is on the raised ground, never green or red.
// The v3 look is the ladder of the component "OptionChainBody" (CaEU) on the boards "Option chain /
// Live dark" and "Option chain / Live light", with "Option chain / Live dark / Greeks" for the
// Greeks view (Paper file "OpenAlgo Mobile v3", page "PaN Option chain"). A row sits on the surface
// ground, the screen's row height (the board's 52 at the default font size) over a 1 dp rule in the
// grid colour; an in-the-money half (a call below the spot, a put above it) is on the raised ground.
// Each half is two cells 8 dp in from their sides, the outer cell's figure at the screen's edge and
// the inner one's by the strike. Every figure is in the mono face: the OI 12 (16 line) in text 2
// over its bar (3 high, 2 round, at least 4 long, in the strong line colour, as long as the leg's
// share of its side's largest OI), 4 dp apart; the LTP 14 (20 line, 500) in the text colour over its
// change 12 (16 line), green up and red down; a Greek 13 (20 line) in the text colour; the strike
// 14 (20 line, 600) in the text colour, centred in its 76 dp column. The spot marker is a 1 dp
// accent line either side of a fully round accent pill, 22 high and 8 at the sides, its price 12
// mono (600) in the on-fill colour. Departures, each to keep what the ladder already promised:
// - The ATM strike is marked as the v3 OptionChainTable component (Ca7M) marks it and the v3 brief
//   asks ("ATM row marked with the accent"): its cell on accent soft inside a 1 dp accent edge
//   (review 2026-12-21: with the 0.5.1 ATM band gone the ATM row did not stand out). The edge is
//   3:1 or more against every ground around it (Live light 5.58 on the surface, 5.17 on the raised
//   ground, 4.90 on the rule, 4.76 on its fill; Live dark 6.55, 6.15, 6.10, 5.17), and the strike
//   keeps 4.5:1 on its fill (light 16.35, dark 14.09).
// - The money keeps the board's raised ground, 1.08:1 on the surface in Live light and 1.07:1 in
//   Live dark: a flat change and a missing Greek sit on it in text 3, so no fill of any colour
//   lifts it to 1.25:1 and keeps them at 4.5:1 (the most is 1.13:1 light, 1.14:1 dark).
// - The largest OI each side stays bold (700, ux OC-5), where the board sets every OI at 400.
// - A flat change (none, or 0.00%) is in text 3, where the board draws every change green or red.
// - A missing Greek ("–") is in text 3, as the v3 OptionChainTable component (Ca7M) draws a
//   missing value; the board draws none missing.
// - A late feed's LTP (ux OC-7) takes text 2 at full strength, not 50% opacity, so it keeps 4.5:1
//   on every ground it can sit on (text 3 falls under it on the flash).
// - The tick flash (G14, the theme's neutral flash; the board draws none) lies under the LTP alone,
//   4 dp beyond it each side and 2 round, as the OptionChainTable component flashes a value, never
//   under the change: green or red on the flash over an in-the-money half falls under 4.5:1 (Live
//   light green 4.31 and red 4.42, Live dark red 4.28).
// - The bar's length is its share of the cell's inner width (68 dp on the board's 412 dp screen)
//   rather than of a fixed 64 dp, so on a 360 dp phone the bars keep their proportions and none
//   outruns its cell.
// - The spot marker keeps its own 24 dp line between the strikes (SPOT_HEIGHT), where the board
//   lays it over the rule between two rows at no height: the ladder's layout counts it, and it never
//   covers a figure. Its pill is at least 22 high, so the OS font (to 1.3) does not clip the price.
// - Paper sets Geist Mono, which the app does not bundle: the platform mono stands in.
import { memo, useEffect, useRef, useState } from 'react'
import { Platform, Pressable, StyleSheet, View } from 'react-native'
import { quoteKey } from '~/core/realtime/protocol'
import { useQuoteFrom } from '~/core/realtime/useQuote'
import { useServices } from '~/core/services/services'
import { type ChainPricing, mergeLeg, priceRow } from '~/market/options/live'
import type { ChainLeg } from '~/market/options/schemas'
import { fmtOi, fmtPct, fmtPrice, fmtStrike, signOf } from '~/ui/format'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import {
  type ChainView,
  changePct,
  GREEK_DP,
  type GreekPair,
  greekOf,
  type LadderRow,
  legLabel,
  strikeId,
} from '../model'

/** The strike column (ux OC-2); each side takes half of the rest. */
export const STRIKE_WIDTH = 76
/** A row at the font scale, capped as its text is (ux G9). */
export const MAX_SCALE = 1.3
export const rowHeight = (fontScale: number) => Math.round(52 * Math.min(fontScale, MAX_SCALE))
export const SPOT_HEIGHT = 24
/** ux OC-8. */
export const FLASH_MS = 400
/** A cell's inset from each side of its half (the board's 8); the column heads (ChainHeader) keep it. */
export const CELL_INSET = 8
/** How far the flash reaches beyond the LTP at each side (the OptionChainTable component's 4). */
const FLASH_PAD = 4

/** The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in. */
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

export type Side = 'ce' | 'pe'

/** Which way a cell's figure sits: the outer cell's at the screen's edge, the inner one's by the strike. */
export function cellAlign(side: Side, place: 'outer' | 'inner'): 'left' | 'right' {
  return (side === 'ce') === (place === 'outer') ? 'left' : 'right'
}

/** The ladder's colours for one look: literal copies of the board's values. */
export type StrikeRowLook = {
  /** A row's ground, under an out-of-the-money half and the strike. */
  surface: string
  /** An in-the-money half's ground. */
  raised: string
  /** The rule under each row. */
  grid: string
  /** The OI bar. */
  lineStrong: string
  /** The LTP, a Greek and the strike. */
  text: string
  /** The OI; a late feed's LTP. */
  text2: string
  /** A flat change; a missing Greek. */
  text3: string
  /** The change on a day up. */
  profit: string
  /** The change on a day down. */
  loss: string
  /** The spot marker's lines and pill; the ATM strike's edge. */
  accent: string
  /** The ATM strike's ground, inside its edge. */
  accentSoft: string
  /** The spot price on its pill. */
  onFill: string
}

// Read from the Paper file "OpenAlgo Mobile v3": board "Option chain / Live light" (a6Y8; ladder
// a6YB.H, rows a6YB.J, spot marker a6YB.N) and "Option chain / Live dark" (a6Y3; ladder a6Y6.H, rows
// a6Y6.J, spot marker a6Y6.N), and the Greeks board (a6YI; ladder a6YL.H).
const STRIKE_ROW_LIGHT: StrikeRowLook = {
  surface: '#ffffff',
  raised: '#f6f6f6',
  grid: '#f0f0f0',
  lineStrong: '#cacaca',
  text: '#0f0f0f',
  text2: '#525252',
  text3: '#6e6e6e',
  profit: '#007a34',
  loss: '#cd1622',
  accent: '#c003a0',
  accentSoft: '#ffe6f7',
  onFill: '#ffffff',
}

const STRIKE_ROW_DARK: StrikeRowLook = {
  surface: '#0a0a0a',
  raised: '#131313',
  grid: '#141414',
  lineStrong: '#3d3d3d',
  text: '#f3f3f3',
  text2: '#ababab',
  text3: '#828282',
  profit: '#3ddf7d',
  loss: '#ff5e5e',
  accent: '#f94ad3',
  accentSoft: '#401035',
  onFill: '#0a0a0a',
}

/** The ladder's colours for one look (Live light or Live dark). */
export function strikeRowLook(scheme: Scheme): StrikeRowLook {
  return scheme === 'dark' ? STRIKE_ROW_DARK : STRIKE_ROW_LIGHT
}

/** A half's ground: raised in the money, else the row's surface shows through. */
export function halfGround(itm: boolean, look: StrikeRowLook): string {
  return itm ? look.raised : 'transparent'
}

/** The ATM strike's edge, in dp (the v3 OptionChainTable component's 1). */
export const ATM_EDGE = 1

/** The ATM strike's mark: accent soft inside an accent edge; every other strike has none. */
export function strikeMark(
  atm: boolean,
  look: StrikeRowLook,
): { backgroundColor: string; borderColor: string; borderWidth: number } | null {
  return atm
    ? { backgroundColor: look.accentSoft, borderColor: look.accent, borderWidth: ATM_EDGE }
    : null
}

/** The LTP's colour: the text colour, text 2 while the feed is late. */
export function ltpInk(late: boolean, look: StrikeRowLook): string {
  return late ? look.text2 : look.text
}

/** The change's colour: green up, red down, text 3 when flat or unknown. */
export function legChangeInk(sign: number, look: StrikeRowLook): string {
  return sign > 0 ? look.profit : sign < 0 ? look.loss : look.text3
}

/** Each side's testIDs, spelt out so e2e/README.md's templates find them in src (e2e-ids test). */
const IDS = {
  ce: { cell: 'oc-ce-', atm: 'oc-ce-ATM', ltp: 'oc-ce-ltp-', oi: 'oc-ce-oi-', bar: 'oc-oibar-ce-' },
  pe: { cell: 'oc-pe-', atm: 'oc-pe-ATM', ltp: 'oc-pe-ltp-', oi: 'oc-pe-oi-', bar: 'oc-oibar-pe-' },
} as const

export type StrikeRowProps = {
  item: LadderRow
  underlying: string
  optionsExchange: string
  view: ChainView
  greeks: GreekPair
  pricing: ChainPricing | null
  /** The feed is live and the screen active: ticks merge in. */
  feeding: boolean
  /** The feed is late: LTPs go quieter (ux OC-7). */
  stale: boolean
  maxOi: { ce: number; pe: number }
  height: number
  reduceMotion: boolean
  onLeg(strike: number, side: Side): void
}

type CellProps = StrikeRowProps & { side: Side; id: string; look: StrikeRowLook }

export const StrikeRow = memo(function StrikeRow(p: StrikeRowProps) {
  const { store } = useServices()
  const { scheme } = useTheme()
  const look = strikeRowLook(scheme)
  const { row } = p.item
  const ceQ = useQuoteFrom(
    store,
    row.ce ? quoteKey(p.optionsExchange, row.ce.symbol) : '',
    p.feeding,
  )
  const peQ = useQuoteFrom(
    store,
    row.pe ? quoteKey(p.optionsExchange, row.pe.symbol) : '',
    p.feeding,
  )
  const merged = p.feeding
    ? { ...row, ce: row.ce && mergeLeg(row.ce, ceQ), pe: row.pe && mergeLeg(row.pe, peQ) }
    : row
  const live = p.pricing ? priceRow(merged, p.pricing) : merged
  const id = strikeId(row.strike)
  return (
    <View
      testID={`oc-row-${id}`}
      style={[
        styles.row,
        { height: p.height, backgroundColor: look.surface, borderBottomColor: look.grid },
      ]}
    >
      <LegCells {...p} side="ce" leg={live.ce} itm={p.item.ceItm} id={id} look={look} />
      <View style={[styles.strike, strikeMark(p.item.atm, look)]}>
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          maxFontSizeMultiplier={MAX_SCALE}
          style={[styles.strikeText, { color: look.text }]}
        >
          {fmtStrike(row.strike)}
        </Text>
      </View>
      <LegCells {...p} side="pe" leg={live.pe} itm={p.item.peItm} id={id} look={look} />
    </View>
  )
})

function LegCells(p: CellProps & { leg: ChainLeg | null; itm: boolean }) {
  const { side, leg, id, look } = p
  if (!leg) return <View style={styles.side} />
  const strike = p.item.row.strike
  const cells =
    p.view === 'price'
      ? [<OiCell key="oi" {...p} leg={leg} />, <LtpCell key="ltp" {...p} leg={leg} />]
      : p.greeks.map((g, i) => {
          const v = greekOf(leg, g)
          return (
            <View key={g} style={styles.cell}>
              <Num
                size={13}
                lineHeight={20}
                color={v === undefined ? look.text3 : look.text}
                align={cellAlign(side, i === 0 ? 'outer' : 'inner')}
              >
                {v === undefined ? '–' : fmtPrice(v, GREEK_DP[g])}
              </Num>
            </View>
          )
        })
  return (
    <Pressable
      testID={p.item.atm ? IDS[side].atm : `${IDS[side].cell}${id}`}
      accessibilityRole="button"
      accessibilityLabel={legLabel(p.underlying, leg, strike, side)}
      onPress={() => p.onLeg(strike, side)}
      style={[styles.side, { backgroundColor: halfGround(p.itm, look) }]}
    >
      {/* outer cell first on the call's side; the put mirrors it, its inner cell by the strike */}
      {side === 'ce' ? cells : [...cells].reverse()}
    </Pressable>
  )
}

function OiCell(p: CellProps & { leg: ChainLeg }) {
  const max = p.side === 'ce' ? p.maxOi.ce : p.maxOi.pe
  const share = max > 0 ? Math.min(1, p.leg.oi / max) : 0
  const align = cellAlign(p.side, 'outer')
  return (
    <View style={styles.cell}>
      <Num
        testID={`${IDS[p.side].oi}${p.id}`}
        size={12}
        lineHeight={16}
        color={p.look.text2}
        align={align}
        bold={max > 0 && p.leg.oi === max}
      >
        {fmtOi(p.leg.oi)}
      </Num>
      <View
        testID={`${IDS[p.side].bar}${p.id}`}
        style={[
          styles.bar,
          align === 'left' ? styles.start : styles.end,
          { width: `${Math.round(share * 100)}%`, backgroundColor: p.look.lineStrong },
        ]}
      />
    </View>
  )
}

function LtpCell(p: CellProps & { leg: ChainLeg }) {
  const { leg, look } = p
  const flash = useFlash(leg.symbol, leg.ltp, p.reduceMotion)
  const pct = changePct(leg.ltp, leg.prev_close)
  const align = cellAlign(p.side, 'inner')
  return (
    <View style={styles.cell}>
      {/* the flash lies under the LTP alone, never under its change */}
      <View
        style={[
          styles.flash,
          align === 'left' ? styles.start : styles.end,
          flash !== null && { backgroundColor: flash },
        ]}
      >
        <Num
          testID={`${IDS[p.side].ltp}${p.id}`}
          size={14}
          lineHeight={20}
          weight="500"
          color={ltpInk(p.stale && p.feeding, look)}
          align={align}
        >
          {leg.ltpMissing ? '--' : fmtPrice(leg.ltp)}
        </Num>
      </View>
      <Num size={12} lineHeight={16} color={legChangeInk(signOf(pct), look)} align={align}>
        {fmtPct(pct)}
      </Num>
    </View>
  )
}

/** A numeric cell's text: mono, tabular, one line, shrinking before it clips. */
function Num(p: {
  children: string
  testID?: string
  size: number
  lineHeight: number
  color: string
  align: 'left' | 'right'
  weight?: '500'
  bold?: boolean
}) {
  return (
    <Text
      testID={p.testID}
      numberOfLines={1}
      adjustsFontSizeToFit
      maxFontSizeMultiplier={MAX_SCALE}
      style={[
        styles.num,
        { fontSize: p.size, lineHeight: p.lineHeight, color: p.color, textAlign: p.align },
        p.weight !== undefined && { fontWeight: p.weight },
        p.bold && styles.bold,
      ]}
    >
      {p.children}
    </Text>
  )
}

/**
 * The theme's neutral flash tint for 400 ms when the LTP of the same symbol moves, at most once
 * per 400 ms (ux G14): a move while one shows changes nothing, so a busy leg never flickers. None
 * under reduced motion; a recycled row showing another leg drops its tint.
 */
function useFlash(symbol: string, ltp: number, reduceMotion: boolean): string | null {
  // neutral either way (UX re-score 2026-12-07): the cell's change is already red or green, and a
  // red tint under it, even the theme's lighter flashDown, read poorly in dark
  const { ui } = useTheme()
  const last = useRef({ symbol, ltp })
  /** When the flash on show ends. */
  const until = useRef(0)
  const [flash, setFlash] = useState<string | null>(null)
  useEffect(() => {
    const prev = last.current
    last.current = { symbol, ltp }
    if (prev.symbol !== symbol || reduceMotion) {
      until.current = 0
      setFlash(null)
      return
    }
    if (prev.ltp === ltp || Date.now() < until.current) return
    until.current = Date.now() + FLASH_MS
    setFlash(ui.flash)
  }, [symbol, ltp, reduceMotion, ui])
  // it ends 400 ms after it began, whatever ticks meanwhile
  useEffect(() => {
    if (flash === null) return
    const t = setTimeout(() => setFlash(null), Math.max(0, until.current - Date.now()))
    return () => clearTimeout(t)
  }, [flash])
  return flash
}

/** The live spot between the strikes around it (ux OC-3). */
export function SpotMarker({ spot }: { spot: number }) {
  const { scheme } = useTheme()
  const look = strikeRowLook(scheme)
  return (
    <View testID="oc-spot" style={styles.spot} accessibilityLabel={`Spot ${fmtPrice(spot)}`}>
      <View style={[styles.spotLine, { backgroundColor: look.accent }]} />
      <View style={[styles.spotPill, { backgroundColor: look.accent }]}>
        <Text maxFontSizeMultiplier={MAX_SCALE} style={[styles.spotText, { color: look.onFill }]}>
          {fmtPrice(spot)}
        </Text>
      </View>
      <View style={[styles.spotLine, { backgroundColor: look.accent }]} />
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', borderBottomWidth: 1 },
  side: { flex: 1, flexDirection: 'row', minWidth: 0 },
  cell: { flex: 1, minWidth: 0, justifyContent: 'center', paddingHorizontal: CELL_INSET },
  strike: { width: STRIKE_WIDTH, alignItems: 'center', justifyContent: 'center' },
  strikeText: {
    fontFamily: MONO_FONT,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  num: { fontFamily: MONO_FONT, fontVariant: ['tabular-nums'] },
  bold: { fontWeight: '700' },
  start: { alignSelf: 'flex-start' },
  end: { alignSelf: 'flex-end' },
  // the board's OI bar: 3 high, 2 round, never shorter than 4, 4 under the OI
  bar: { height: 3, minWidth: 4, marginTop: 4, borderRadius: 2 },
  // reaches 4 past the LTP each side without moving it off the change's edge
  flash: { marginHorizontal: -FLASH_PAD, paddingHorizontal: FLASH_PAD, borderRadius: 2 },
  spot: { height: SPOT_HEIGHT, flexDirection: 'row', alignItems: 'center' },
  spotLine: { flex: 1, height: 1 },
  // the board's pill: 22 high (it grows with the OS font), 8 at the sides, fully round
  spotPill: { minHeight: 22, paddingHorizontal: 8, borderRadius: 999, justifyContent: 'center' },
  spotText: {
    fontFamily: MONO_FONT,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
})
