// The depth panel (design 7.5): the level switch and its note, the ladder (or its read error, or
// a skeleton) and the day's total buy and sell quantities. It holds the one book subscription of
// its screen; a level tap reports a LIMIT ticket at its price, unless the broker is blocked or the
// phone is view only (its screen says why).
// The v3 look is the board "Market depth" (Paper file "OpenAlgo Mobile v3", page "Instrument and
// depth"): the level switch sits in a raised track with a bordered selected segment, the totals
// sit on one row under the ladder, as far apart as its sides, buy is blue and sell is orange.
// Departures: each level of the switch is a 44 dp target around its 28 dp segment, so the switch's
// row is 44 high where the board's track is 32; a total too long for its half wraps its figure
// under its label; the chosen level takes the shared segmented look (src/ui/Segmented), the v3 rule
// for a selected choice, where the board lifts it onto a lighter segment inside a line that read
// 1.08:1 (light) and 1.28:1 (dark) on the track; where a level needs the room, the ladder's sides
// close from the board's 12 dp to 8 and the totals follow them.
import { useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import type { DepthLevels } from '~/core/realtime/protocol'
import { useViewOnly } from '~/market/tradeAccess'
import type { TicketParams } from '~/market/types'
import { ErrorState } from '~/ui/ErrorState'
import { fmtQty } from '~/ui/format'
import { segmentInk } from '~/ui/Segmented'
import { Skeleton } from '~/ui/Skeleton'
import { Text } from '~/ui/Text'
import { type Scheme, useTheme } from '~/ui/theme'
import { useDepthBook } from '../hooks/useDepthBook'
import { levelTicket } from '../model'
import { Ladder } from './Ladder'

// The depth panel's colours for one look: literal copies of the board's values, read from the
// Paper file "OpenAlgo Mobile v3" (board "Market depth / Live light" a6XE, levels frame a6XM.r, and
// "/ Live dark" a6X1, levels frame a6X4.r). The ladder's price colours come from the v3 trade
// palette, which holds the same buy and sell values.
export type DepthPanelLook = {
  /**
   * The level track's ground: raised in Live light, the surface in Live dark. The chosen level on
   * it is the shared segmented look (src/ui/Segmented).
   */
  switchBg: string
  text2: string
  text3: string
  buy: string
  sell: string
}

const PANEL_LIGHT: DepthPanelLook = {
  switchBg: '#f6f6f6',
  text2: '#525252',
  text3: '#6e6e6e',
  buy: '#1957d2',
  sell: '#c14900',
}

const PANEL_DARK: DepthPanelLook = {
  switchBg: '#0a0a0a',
  text2: '#ababab',
  text3: '#828282',
  buy: '#5ea1ff',
  sell: '#fe973b',
}

/** The depth panel's colours for one look (Live light or Live dark). */
export function depthPanelLook(scheme: Scheme): DepthPanelLook {
  return scheme === 'dark' ? PANEL_DARK : PANEL_LIGHT
}

type Props = {
  exchange: string
  symbol: string
  onLevel: (t: TicketParams) => void
  /** Where the ladder starts in the panel (dp), below the level switch and its note. */
  onLadderTop?: (y: number) => void
}

export function DepthPanel({ exchange, symbol, onLevel, onLadderTop }: Props) {
  const d = useDepthBook({ exchange, symbol })
  const viewOnly = useViewOnly()
  const { scheme } = useTheme()
  const look = depthPanelLook(scheme)
  // the space between the ladder's sides, as its fit last drew them: the totals sit as far apart
  const [sideGap, setSideGap] = useState<number>()
  return (
    <View style={styles.panel}>
      {d.choices.length > 1 ? (
        <LevelSwitch choices={d.choices} value={d.levels} onChange={d.pick} look={look} />
      ) : null}
      {d.note ? (
        <Text testID="depth-levels-note" variant="caption" tone="muted">
          {d.note}
        </Text>
      ) : null}
      {d.failed ? (
        // outside the stale dimming: the retry must not look disabled
        <View testID="depth-error">
          <ErrorState error={d.failed.error} onRetry={d.failed.retry} />
        </View>
      ) : (
        <View
          style={{ opacity: d.stale ? 0.5 : 1 }}
          onLayout={onLadderTop && ((e) => onLadderTop(e.nativeEvent.layout.y))}
        >
          {d.hasBook ? (
            <Ladder
              instrument={`${exchange}:${symbol}`}
              levels={d.levels}
              bids={d.rows.bids}
              asks={d.rows.asks}
              disabled={d.blocked || viewOnly}
              onLevel={(side, price) => onLevel(levelTicket(side, price, exchange, symbol))}
              onSideGap={setSideGap}
            />
          ) : (
            <Skeleton rows={5} />
          )}
          <View
            style={[styles.totals, d.hasBook && sideGap !== undefined ? { gap: sideGap } : null]}
          >
            <Total
              testID="depth-total-buy"
              label="Total buy qty"
              value={d.q?.totalBuyQty}
              color={look.buy}
              look={look}
            />
            <Total
              testID="depth-total-sell"
              label="Total sell qty"
              value={d.q?.totalSellQty}
              color={look.sell}
              look={look}
            />
          </View>
        </View>
      )}
    </View>
  )
}

function Total({
  testID,
  label,
  value,
  color,
  look,
}: {
  testID: string
  label: string
  value?: number
  color: string
  look: DepthPanelLook
}) {
  return (
    <View style={styles.total}>
      <Text style={[styles.totalLabel, { color: look.text2 }]}>{label}</Text>
      <Text variant="mono" testID={testID} style={[styles.totalValue, { color }]}>
        {fmtQty(value)}
      </Text>
    </View>
  )
}

function LevelSwitch(p: {
  choices: DepthLevels[]
  value: DepthLevels
  onChange: (n: DepthLevels) => void
  look: DepthPanelLook
}) {
  const { look } = p
  const { scheme } = useTheme()
  return (
    <View style={styles.switchRow}>
      <Text style={[styles.switchLabel, { color: look.text3 }]}>Levels</Text>
      <View style={styles.switch}>
        {/* the board's raised track, drawn behind the targets */}
        <View pointerEvents="none" style={[styles.track, { backgroundColor: look.switchBg }]} />
        {p.choices.map((n) => {
          const on = n === p.value
          const ink = segmentInk(scheme, on)
          return (
            <Pressable
              key={n}
              testID={`depth-levels-${n}`}
              accessibilityRole="button"
              accessibilityLabel={`${n} levels`}
              accessibilityState={{ selected: on }}
              onPress={() => p.onChange(n)}
              style={styles.target}
            >
              <View style={[styles.segment, { backgroundColor: ink.fill, borderColor: ink.edge }]}>
                <Text style={[styles.segmentText, { color: ink.text, fontWeight: ink.weight }]}>
                  {String(n)}
                </Text>
              </View>
            </Pressable>
          )
        })}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  panel: { gap: 8 },
  // as far apart as the ladder's sides, so each total spans its side: the board's 12 dp, or the
  // ladder's own gap once it is drawn (8 where a level needs the room)
  totals: { flexDirection: 'row', gap: 12, paddingTop: 8 },
  // a half each, the label and its figure on one line where they fit: else the figure wraps under
  // the label, still at the right, so the two halves never run into each other (at 360 dp and font
  // 1.3 a half is 158 dp, "Total buy qty" 97 and a 1,23,45,67,890 total 129)
  total: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    columnGap: 8,
  },
  totalLabel: { fontSize: 12, lineHeight: 16 },
  totalValue: { fontSize: 13, lineHeight: 20, fontWeight: '500', marginLeft: 'auto' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  // the caps label of the board: 12 sp, medium, 0.06em tracking
  switchLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: 0.72,
    textTransform: 'uppercase',
  },
  // 44 dp tall, so each level's whole 44 dp target lies inside it: a hit slop past a parent's
  // bounds takes no touch (the board's 28 dp segments in a 32 dp track reached 44 only so)
  switch: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
    height: 44,
    paddingHorizontal: 2,
  },
  // the raised track: 32 dp tall, centred on the targets, 2 dp around its segments
  track: { position: 'absolute', left: 0, right: 0, top: 6, bottom: 6, borderRadius: 6 },
  // a level's target: 44 dp each way, its 28 dp segment across it
  target: { minWidth: 44, height: 44, justifyContent: 'center' },
  segment: {
    height: 28,
    paddingHorizontal: 11,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 4,
    borderWidth: 1,
  },
  segmentText: { fontSize: 12, lineHeight: 16 },
})
