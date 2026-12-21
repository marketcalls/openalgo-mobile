// The depth panel (design 7.5): the level switch and its note, the ladder (or its read error, or
// a skeleton) and the day's total buy and sell quantities. It holds the one book subscription of
// its screen; a level tap reports a LIMIT ticket at its price, unless the broker is blocked or the
// phone is view only (its screen says why).
// The v3 look is the board "Market depth" (Paper file "OpenAlgo Mobile v3", page "Instrument and
// depth"): the level switch sits in a raised track with a bordered selected segment, the totals
// sit on one row under the ladder, buy is blue and sell is orange.
import { Pressable, StyleSheet, View } from 'react-native'
import type { DepthLevels } from '~/core/realtime/protocol'
import { useViewOnly } from '~/market/tradeAccess'
import type { TicketParams } from '~/market/types'
import { ErrorState } from '~/ui/ErrorState'
import { fmtQty } from '~/ui/format'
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
  /** The level track's ground: raised in Live light, the surface in Live dark. */
  switchBg: string
  /** The selected level segment's ground and its hairline. */
  segOn: string
  segOnBorder: string
  text: string
  text2: string
  text3: string
  buy: string
  sell: string
}

const PANEL_LIGHT: DepthPanelLook = {
  switchBg: '#f6f6f6',
  segOn: '#ffffff',
  segOnBorder: '#e3e3e3',
  text: '#0f0f0f',
  text2: '#525252',
  text3: '#6e6e6e',
  buy: '#1957d2',
  sell: '#c14900',
}

const PANEL_DARK: DepthPanelLook = {
  switchBg: '#0a0a0a',
  segOn: '#242424',
  segOnBorder: '#3d3d3d',
  text: '#f3f3f3',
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
              bids={d.rows.bids}
              asks={d.rows.asks}
              disabled={d.blocked || viewOnly}
              onLevel={(side, price) => onLevel(levelTicket(side, price, exchange, symbol))}
            />
          ) : (
            <Skeleton rows={5} />
          )}
          <View style={styles.totals}>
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
  return (
    <View style={styles.switchRow}>
      <Text style={[styles.switchLabel, { color: look.text3 }]}>Levels</Text>
      <View style={[styles.switch, { backgroundColor: look.switchBg }]}>
        {p.choices.map((n) => {
          const on = n === p.value
          return (
            <Pressable
              key={n}
              testID={`depth-levels-${n}`}
              accessibilityRole="button"
              accessibilityLabel={`${n} levels`}
              accessibilityState={{ selected: on }}
              // the 28 dp segment grows to a 44 dp target with its hit slop
              hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
              onPress={() => p.onChange(n)}
              style={[
                styles.segment,
                {
                  backgroundColor: on ? look.segOn : 'transparent',
                  borderColor: on ? look.segOnBorder : 'transparent',
                },
              ]}
            >
              <Text style={[styles.segmentText, { color: on ? look.text : look.text2 }]}>
                {String(n)}
              </Text>
            </Pressable>
          )
        })}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  panel: { gap: 8 },
  totals: { flexDirection: 'row', gap: 12, paddingTop: 8 },
  total: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  totalLabel: { fontSize: 12, lineHeight: 16 },
  totalValue: { fontSize: 13, lineHeight: 20, fontWeight: '500' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  // the caps label of the board: 12 sp, medium, 0.06em tracking
  switchLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    letterSpacing: 0.72,
    textTransform: 'uppercase',
  },
  // the raised track: 32 dp tall with 2 dp of padding around its segments
  switch: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
    height: 32,
    padding: 2,
    borderRadius: 6,
  },
  segment: {
    minWidth: 40,
    height: 28,
    paddingHorizontal: 11,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 4,
    borderWidth: 1,
  },
  segmentText: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
})
