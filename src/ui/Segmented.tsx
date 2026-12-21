import { Platform, StyleSheet, Text, View } from 'react-native'
import { type Scheme, useTheme, withAlpha } from './theme'
import { tokens } from './v3-tokens'

// Paper "Segmented" (component Ca1I, OpenAlgo Mobile v3). Display only: the Paper has no press
// behaviour, so the segments take no callbacks here.

export type SegmentedTone = 'neutral' | 'buy' | 'sell' | 'sides'

/**
 * The ground the control sits on. surface: raised track, selected segment surface (the spec default).
 * canvas: surface track, selected raised. overlay (dialogs, sheets, popovers): the selected segment is
 * always lighter than its track. In Live dark the track drops to surface and the selected segment lifts
 * to pressed with a lineStrong edge; Live light keeps the white segment on the raised track.
 */
export type SegmentedGround = 'surface' | 'canvas' | 'overlay'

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
  const lifted = g === 'canvas' ? r.raised : deep ? r.pressed : r.surface
  const edge = deep ? r.lineStrong : r.line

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
        const side = on ? sideOf(i) : ''
        const sideColor = side === 'buy' ? r.buy : side === 'sell' ? r.sell : ''
        const sideSoft = side === 'buy' ? r.buySoft : side === 'sell' ? r.sellSoft : ''
        const textColor = on ? (side ? sideColor : r.text) : r.text2
        return (
          <View
            key={option}
            testID={testID ? `${testID}-segment-${i}` : `segment-${i}`}
            style={[
              styles.segment,
              {
                flex: stretch ? 1 : undefined,
                paddingHorizontal: size >= 32 ? 11 : 7,
                backgroundColor: on ? (side ? sideSoft : lifted) : 'transparent',
                borderColor: on ? (side ? withAlpha(sideColor, 0.4) : edge) : 'transparent',
              },
            ]}
          >
            <Text
              numberOfLines={1}
              style={[
                styles.label,
                mono && styles.monoLabel,
                big ? styles.labelBig : styles.labelSmall,
                { color: textColor },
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
  label: {
    fontWeight: '500',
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
