import { Platform, StyleSheet, Text, View } from 'react-native'
import { type Scheme, useTheme, withAlpha } from './theme'
import { tokens } from './v3-tokens'

export type TagTone = 'neutral' | 'accent' | 'profit' | 'loss' | 'buy' | 'sell' | 'warning' | 'info'

/** soft: tinted ground. solid: full fill. outline: 1px outline, no ground. */
export type TagVariant = 'soft' | 'solid' | 'outline'

/**
 * The ground the tag sits on. surface: a neutral soft tag fills raised. canvas (toolbar bands, top
 * bar, status strip, footers): a neutral soft tag fills surface with a 1px line, because in Live
 * light raised is lighter than canvas and the tag would lose its ground.
 */
export type TagGround = 'surface' | 'canvas'

export type TagProps = {
  label: string
  /** Live light or Live dark. Unset, the app's resolved scheme. */
  theme?: Scheme
  tone?: TagTone
  variant?: TagVariant
  /** Mono for codes (NSE, BUY, MIS, LIMIT), sans for words. */
  mono?: boolean
  ground?: TagGround
  testID?: string
}

// The mono face: Paper sets Geist Mono, which the app does not bundle, so the platform mono stands in.
const MONO_FONT = Platform.select({ ios: 'Menlo', default: 'monospace' })

export function Tag({
  label,
  theme,
  tone = 'neutral',
  variant = 'soft',
  mono = true,
  ground = 'surface',
  testID,
}: TagProps) {
  const { scheme: appScheme } = useTheme()
  const r = tokens.roles[theme ?? appScheme]
  const onCanvas = ground === 'canvas'

  const strong = {
    neutral: r.text2,
    accent: r.accent,
    profit: r.profit,
    loss: r.loss,
    buy: r.buy,
    sell: r.sell,
    warning: r.warning,
    info: r.info,
  }[tone]

  const neutralSoft = onCanvas ? r.surface : r.raised
  const soft = {
    neutral: neutralSoft,
    accent: r.accentSoft,
    profit: r.profitSoft,
    loss: r.lossSoft,
    buy: r.buySoft,
    sell: r.sellSoft,
    warning: r.warningSoft,
    info: withAlpha(r.info, 0.16),
  }[tone]

  const onSolid = tone === 'neutral' ? r.onInk : tone === 'accent' ? r.onAccent : r.onFill
  const background =
    variant === 'soft'
      ? soft
      : variant === 'solid'
        ? tone === 'neutral'
          ? r.ink
          : strong
        : 'transparent'
  const color = variant === 'solid' ? onSolid : strong

  // A neutral soft tag on canvas, and every outline, carry a 1px edge: the line for neutral, the tone at 40% otherwise.
  const hasEdge = variant === 'outline' || (variant === 'soft' && tone === 'neutral' && onCanvas)
  const edge = tone === 'neutral' ? r.line : withAlpha(strong, 0.4)

  return (
    <View
      testID={testID}
      style={[
        styles.tag,
        { backgroundColor: background, borderColor: hasEdge ? edge : 'transparent' },
      ]}
    >
      <Text style={[styles.label, mono && styles.monoLabel, { color }]}>{label}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  tag: {
    flexShrink: 0,
    alignSelf: 'flex-start',
    justifyContent: 'center',
    alignItems: 'center',
    // the board's 20 at least; at a larger OS font scale the tag grows with its label, never cuts it
    minHeight: 20,
    paddingHorizontal: 6,
    borderRadius: 4,
    borderWidth: 1,
  },
  label: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
  },
  monoLabel: {
    fontFamily: MONO_FONT,
  },
})
