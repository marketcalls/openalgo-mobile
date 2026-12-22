import { Platform, StyleSheet, Text, View } from 'react-native'
import { type Scheme, useTheme, withAlpha } from './theme'
import { tokens } from './v3-tokens'

// Paper "Segmented" (component Ca1I, OpenAlgo Mobile v3). Display only: the Paper has no press
// behaviour, so the segments take no callbacks here. The chosen segment takes the shared look below
// (segmentedLook), as every segmented choice in the app does, not the Paper's lift.

export type SegmentedTone = 'neutral' | 'buy' | 'sell' | 'sides'

/**
 * The ground the control sits on, which sets the track. surface: raised track (the spec default).
 * canvas: surface track. overlay (dialogs, sheets, popovers): in Live dark the track drops to the
 * surface; Live light keeps the raised track. The selected segment is the same on every ground.
 */
export type SegmentedGround = 'surface' | 'canvas' | 'overlay'

/** A segment's ground, its edge, its word and the word's weight. */
export type SegmentInk = { fill: string; edge: string; text: string; weight: '500' | '600' }

/**
 * The chosen and the other segments of a choice of a few: one look for every segmented choice in
 * the app (the ticket's product and type, the modify sheet's type, the GTT ticket's type, the
 * custom interval's unit, the depth's levels, and Segmented itself). The chosen one follows the v3
 * rule for a selected choice (the registry's flagged decision "Selected chips: accent-soft fill,
 * accent border and text"), its word at 600: the accent edge holds 3:1 on the raised and the
 * surface tracks (5.17 and 5.58:1 light, 6.15 and 6.55:1 dark), so beside the bare segments, and
 * the accent word 4.5:1 on the accent soft (4.76:1 light, 5.17:1 dark). The Paper's lift alone, a
 * lighter segment inside a line, read 1.07 to 1.28:1 on its track. The others stay bare on the
 * track, their words in text 2 at 500 (7.23:1 or more).
 */
export function segmentedLook(scheme: Scheme): { chosen: SegmentInk; other: SegmentInk } {
  const r = tokens.roles[scheme]
  return {
    chosen: { fill: r.accentSoft, edge: r.accent, text: r.accent, weight: '600' },
    other: { fill: 'transparent', edge: 'transparent', text: r.text2, weight: '500' },
  }
}

/** One segment's look: the chosen one's, or the others'. */
export const segmentInk = (scheme: Scheme, on: boolean): SegmentInk =>
  segmentedLook(scheme)[on ? 'chosen' : 'other']

export type SegmentedProps = {
  /** Live light or Live dark. Unset, the app's resolved scheme. */
  theme?: Scheme
  options: string[]
  /** Index of the selected option. */
  selected?: number
  /** Mono for codes (MIS, CNC, NRML), sans for words. */
  mono?: boolean
  size?: 24 | 28 | 32 | 36 | 44
  state?: 'default' | 'focus' | 'disabled'
  /** Fill the parent's width with equal segments. */
  stretch?: boolean
  /** Same as ground="canvas": for toolbar bands. */
  onCanvas?: boolean
  ground?: SegmentedGround
  /**
   * Side tints, for choices that are a side. buy or sell tints the selected segment (soft ground, side
   * text, side edge at 40%). sides reads the first option as buy and the second as sell.
   */
  tone?: SegmentedTone
  testID?: string
}

// The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in.
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

export function Segmented({
  theme,
  options,
  selected = 0,
  mono = true,
  size = 28,
  state = 'default',
  stretch = false,
  onCanvas = false,
  ground = 'surface',
  tone = 'neutral',
  testID,
}: SegmentedProps) {
  const { scheme: appScheme } = useTheme()
  const scheme = theme ?? appScheme
  const r = tokens.roles[scheme]
  const big = size >= 36
  const g: SegmentedGround = onCanvas ? 'canvas' : ground
  const deep = g === 'overlay' && scheme !== 'light'
  const track = g === 'canvas' || deep ? r.surface : r.raised

  // The side the selected segment takes, if any.
  const sideOf = (i: number): 'buy' | 'sell' | '' => {
    if (tone === 'buy') return 'buy'
    if (tone === 'sell') return 'sell'
    if (tone === 'sides') return i === 0 ? 'buy' : i === 1 ? 'sell' : ''
    return ''
  }

  return (
    <View
      testID={testID}
      style={[
        styles.track,
        {
          height: size,
          width: stretch ? '100%' : undefined,
          backgroundColor: track,
          opacity: state === 'disabled' ? 0.5 : 1,
        },
      ]}
    >
      {options.map((option, i) => {
        const on = i === selected
        const ink = segmentInk(scheme, on)
        const side = on ? sideOf(i) : ''
        const sideColor = side === 'buy' ? r.buy : side === 'sell' ? r.sell : ''
        const sideSoft = side === 'buy' ? r.buySoft : side === 'sell' ? r.sellSoft : ''
        const textColor = side ? sideColor : ink.text
        return (
          <View
            key={option}
            testID={testID ? `${testID}-segment-${i}` : `segment-${i}`}
            style={[
              styles.segment,
              {
                flex: stretch ? 1 : undefined,
                paddingHorizontal: size >= 32 ? 11 : 7,
                backgroundColor: side ? sideSoft : ink.fill,
                borderColor: side ? withAlpha(sideColor, 0.4) : ink.edge,
              },
            ]}
          >
            <Text
              numberOfLines={1}
              style={[
                mono && styles.monoLabel,
                big ? styles.labelBig : styles.labelSmall,
                { color: textColor, fontWeight: ink.weight },
              ]}
            >
              {option}
            </Text>
          </View>
        )
      })}
      {state === 'focus' ? (
        <View
          testID={testID ? `${testID}-focus` : 'focus-ring'}
          pointerEvents="none"
          style={[styles.focusRing, { borderColor: r.accent }]}
        />
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  // Paper: padding 2, radius 6, fit-content width unless stretch.
  track: {
    flexDirection: 'row',
    alignItems: 'stretch',
    alignSelf: 'flex-start',
    flexShrink: 0,
    padding: 2,
    borderRadius: 6,
  },
  // Paper: padding 0 11px (size 32 and up) or 7px, radius 4, 1px border.
  segment: {
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 4,
    borderWidth: 1,
  },
  monoLabel: {
    fontFamily: MONO_FONT,
  },
  labelBig: {
    fontSize: 14,
    lineHeight: 20,
  },
  labelSmall: {
    fontSize: 12,
    lineHeight: 16,
  },
  // Paper: 2px outline at offset 2 outside the control.
  focusRing: {
    position: 'absolute',
    top: -4,
    right: -4,
    bottom: -4,
    left: -4,
    borderWidth: 2,
    borderRadius: 8,
  },
})
