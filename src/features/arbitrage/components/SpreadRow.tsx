// One calendar pair as a Kite list row (ux-bar ARB-L1, ARB-L2, ARB-L9): the underlying with a
// freshness mark over its exchange and months; the two mids, each with the side it is traded at;
// the spread % over the net credit per unit. The row is the button (it opens the trade sheet), and
// its values change in place, never its place in the list.
import { memo } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import type { Direction, SpreadRow } from '~/market/arbitrage/spread'
import type { ArbPair } from '~/market/arbitrage/universe'
import { fmtPct, fmtPrice, fmtSigned } from '~/ui/format'
import { Text } from '~/ui/Text'
import { useTheme } from '~/ui/theme'

/** Dense numeric rows stop growing with the OS font scale here (G9). */
export const MAX_SCALE = 1.3
const SIDE = 16
const GAP = 8
/**
 * The zones' widths at font scale 1: the underlying's least, the mids, the spread. MID holds
 * 'B 1,32,456.00' (13 sp) and RIGHT '+999.99%' (16 sp 600) in SF, the wider of SF and Roboto
 * (Chrome measures 88.6 and 81.9 dp); at 412 dp and 1.3 the mids still fit (ARB-L2).
 */
const LEFT = 100
const MID = 92
const RIGHT = 84
/** A stale row's numbers (ux-bar ARB-L9). */
const STALE_OPACITY = 0.6

/**
 * The row's zones at a width and font scale (at most 1.3): the mids show only when all three fit
 * at their widths, so the underlying (which takes the rest) and the spread % never truncate
 * first; otherwise the trade sheet shows them.
 */
export function rowColumns(
  widthDp: number,
  fontScale: number,
): { mids: boolean; left: number; mid: number; right: number } {
  const s = Math.min(fontScale, MAX_SCALE)
  const [left, mid, right] = [LEFT * s, MID * s, RIGHT * s]
  return { mids: left + mid + right + 2 * GAP <= widthDp - 2 * SIDE, left, mid, right }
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
  columns: ReturnType<typeof rowColumns>
  onPress(pair: ArbPair): void
}

export const SpreadRowView = memo(function SpreadRowView({
  row,
  pending,
  columns,
  onPress,
}: SpreadRowProps) {
  const { c, trade } = useTheme()
  const { pair } = row
  const id = rowId(pair)
  const l = letters(row.direction)
  const waiting = pending && !row.hasData
  const dim = row.fresh || waiting ? null : styles.stale
  const pct = row.spreadPct
  const pctColor =
    pct === undefined || pct === 0 ? c.mutedForeground : pct > 0 ? trade.profit : trade.loss
  const mid = (letter: 'B' | 'S' | undefined, value: number | undefined, testID: string) => (
    <View style={styles.midLine}>
      {letter ? (
        <Text
          maxFontSizeMultiplier={MAX_SCALE}
          style={[styles.letter, { color: letter === 'B' ? trade.buy : trade.sell }]}
        >
          {letter}
        </Text>
      ) : null}
      <Text
        testID={testID}
        variant="mono"
        numberOfLines={1}
        maxFontSizeMultiplier={MAX_SCALE}
        style={styles.midText}
      >
        {fmtPrice(value)}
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
      style={[styles.row, { borderColor: c.border }]}
    >
      <View style={styles.left}>
        <View style={styles.nameLine}>
          <FreshMark
            testID={`arb-row-fresh-${id}`}
            fresh={row.fresh}
            label={row.fresh ? 'live' : 'stale'}
          />
          <Text numberOfLines={1} maxFontSizeMultiplier={MAX_SCALE} style={styles.name}>
            {pair.underlying}
          </Text>
        </View>
        <Text tone="muted" numberOfLines={1} maxFontSizeMultiplier={MAX_SCALE} style={styles.sub}>
          {`${pair.exchange} · ${monthOf(pair.near.expiry)}→${monthOf(pair.far.expiry)}`}
        </Text>
      </View>
      {columns.mids ? (
        <View style={[styles.mids, { width: columns.mid }, dim]}>
          {waiting ? (
            <Bars color={c.muted} />
          ) : (
            <>
              {mid(l?.near, row.nearMid, `arb-row-near-${id}`)}
              {mid(l?.far, row.farMid, `arb-row-far-${id}`)}
            </>
          )}
        </View>
      ) : null}
      <View style={[styles.right, { width: columns.right }, dim]}>
        {waiting ? (
          <Bars color={c.muted} />
        ) : (
          <>
            <Text
              testID={`arb-row-pct-${id}`}
              variant="mono"
              numberOfLines={1}
              maxFontSizeMultiplier={MAX_SCALE}
              style={[styles.pct, { color: pctColor }]}
            >
              {fmtPct(pct)}
            </Text>
            <Text
              testID={`arb-row-net-${id}`}
              variant="mono"
              tone="muted"
              numberOfLines={1}
              maxFontSizeMultiplier={MAX_SCALE}
              style={styles.net}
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
 * The rows and the status line's legend draw the same mark.
 */
export function FreshMark(p: { fresh: boolean; testID?: string; label?: string }) {
  const { c } = useTheme()
  return (
    <View
      testID={p.testID}
      accessibilityLabel={p.label}
      style={[
        styles.mark,
        p.fresh
          ? { backgroundColor: c.foreground }
          : { borderWidth: 1.5, borderColor: c.mutedForeground },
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
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: GAP,
    minHeight: 56,
    paddingHorizontal: SIDE,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  left: { flex: 1, gap: 2 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  mark: { width: 8, height: 8, borderRadius: 4 },
  name: { fontSize: 15, fontWeight: '600', flexShrink: 1 },
  sub: { fontSize: 12 },
  mids: { alignItems: 'flex-end', gap: 2 },
  midLine: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  letter: { fontSize: 12, fontWeight: '700' },
  midText: { fontSize: 13 },
  right: { alignItems: 'flex-end', gap: 2 },
  pct: { fontSize: 16, fontWeight: '600' },
  net: { fontSize: 12 },
  stale: { opacity: STALE_OPACITY },
  bars: { alignItems: 'flex-end', gap: 6 },
  bar: { width: 56, height: 10, borderRadius: 4 },
  barShort: { width: 40 },
})
