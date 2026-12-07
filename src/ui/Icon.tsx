// A system icon: an SF Symbol on iOS, a Material Symbol on Android (expo-symbols). On Android
// the glyph comes from a font that expo-symbols loads on first use, and draws as text: it grows
// with the OS font scale while its box keeps the given size, so at 1.3 the glyph was clipped (UX
// review 2026-12-07, the watchlist's briefcase). The box grows with it.
import { type AndroidSymbol, type SFSymbol, SymbolView } from 'expo-symbols'
import { Platform, useWindowDimensions } from 'react-native'
import { useTheme } from './theme'

export type IconName = { ios: SFSymbol; android: AndroidSymbol }

/** The box an Android glyph of `size` needs at `fontScale`; none on iOS, which draws at size. */
export function iconBox(
  size: number,
  fontScale: number,
  os: string = Platform.OS,
): { width: number; height: number } | undefined {
  if (os !== 'android') return undefined
  const side = Math.round(size * Math.max(1, fontScale) * 100) / 100
  return { width: side, height: side }
}

/** Decorative: the control around it carries the label. */
export function Icon({
  name,
  size = 20,
  color,
  testID,
}: {
  name: IconName
  size?: number
  color?: string
  testID?: string
}) {
  const { c } = useTheme()
  const { fontScale } = useWindowDimensions()
  return (
    <SymbolView
      name={name}
      size={size}
      tintColor={color ?? c.foreground}
      style={iconBox(size, fontScale)}
      testID={testID}
      accessible={false}
      importantForAccessibility="no"
    />
  )
}
