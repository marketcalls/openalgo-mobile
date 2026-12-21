import { createContext, type ReactNode, useContext } from 'react'
import { useColorScheme } from 'react-native'
import { usePrefs } from '~/core/config/prefs'
import { type Palette, type StatusPalette, type TradePalette, tokens } from './v3-tokens'

// The tokens are literal-typed per scheme; the theme exposes plain colour strings.
type Colors<T> = { [K in keyof T]: string }

export type Scheme = 'light' | 'dark'

/**
 * The app chrome's own colours: the web's CSS has no variable for a bottom tab bar, a switch or a
 * tick flash, and Android draws those from its light native theme unless told (UX review
 * 2026-12-07: faint inactive tabs, an invisible switch track and red on red in dark). Derived from
 * the generated tokens; src/ui/chrome.test.tsx holds each to its contrast.
 */
export type ChromePalette = {
  /** The tab bar's inactive icons and labels. */
  tabInactive: string
  /** The tab bar's active icon and label. */
  tabActive: string
  /** The pill behind the active tab's icon. */
  tabPill: string
  /** The selected tab's underline in a tab strip (Search's categories, the watchlists). */
  tabIndicator: string
  /** The hairline under the pinned header and between sections. */
  divider: string
  /** The off track and knob of the Switch, in both looks (v3 edge grey and text). */
  switchOff: { track: string; thumb: string }
  /** The tint behind a price that just ticked up or down. */
  flashUp: string
  flashDown: string
  /**
   * A neutral tint behind a price that just ticked, either way: for a cell whose figures are
   * already in the profit or loss colour (the option chain's LTP over its red or green change),
   * where a red tint under red text read poorly in dark (UX re-score 2026-12-07).
   */
  flash: string
}

/** `#rrggbb` at `alpha` (0 to 1) as `#rrggbbaa`. */
export const withAlpha = (hex: string, alpha: number): string =>
  `${hex.slice(0, 7)}${Math.round(alpha * 255)
    .toString(16)
    .padStart(2, '0')}`

function chrome(scheme: Scheme): ChromePalette {
  const c = tokens[scheme]
  const trade = tokens.trade[scheme]
  const dark = scheme === 'dark'
  return {
    tabInactive: c.mutedForeground,
    tabActive: c.foreground,
    // Tailwind neutral-200 and neutral-700: a pill seen on the bar, under an icon that still reads
    tabPill: dark ? '#404040' : '#e5e5e5',
    tabIndicator: c.foreground,
    divider: c.border,
    // v3 Switch off: the edge grey as the track (3:1 on the ground) under the text colour as the knob
    switchOff: { track: tokens.roles[scheme].edge, thumb: tokens.roles[scheme].text },
    // light enough that the profit or loss text on it keeps four fifths of its contrast
    flashUp: withAlpha(trade.profit, dark ? 0.15 : 0.1),
    flashDown: withAlpha(trade.loss, dark ? 0.15 : 0.1),
    // the foreground, faint: seen on the background, and the red or green on it keeps its contrast
    flash: withAlpha(c.foreground, dark ? 0.14 : 0.08),
  }
}

const CHROME: Readonly<Record<Scheme, ChromePalette>> = {
  light: chrome('light'),
  dark: chrome('dark'),
}

export type Theme = {
  scheme: Scheme
  /** The palette for the resolved scheme. */
  c: Colors<Palette>
  trade: Colors<TradePalette>
  /** The warning colours for the resolved scheme. */
  status: Colors<StatusPalette>
  /** The ANALYZE plate: the accent on this look's own ground, as the design shows it. */
  analyzer: Colors<Palette>
  /** The app chrome's colours for the resolved scheme. */
  ui: ChromePalette
}

export function buildTheme(scheme: Scheme): Theme {
  return {
    scheme,
    c: tokens[scheme],
    trade: tokens.trade[scheme],
    status: tokens.status[scheme],
    analyzer: tokens.analyzer[scheme],
    ui: CHROME[scheme],
  }
}

/** `system` follows the device, and falls back to dark when the device reports nothing. */
export function resolveScheme(
  pref: 'system' | 'dark' | 'light',
  system: string | null | undefined,
) {
  if (pref === 'light' || pref === 'dark') return pref
  return system === 'light' ? 'light' : 'dark'
}

const ThemeContext = createContext<Theme>(buildTheme('dark'))

export function ThemeProvider({ children }: { children: ReactNode }) {
  const pref = usePrefs((s) => s.theme)
  const system = useColorScheme()
  return (
    <ThemeContext.Provider value={buildTheme(resolveScheme(pref, system))}>
      {children}
    </ThemeContext.Provider>
  )
}

export function useTheme(): Theme {
  return useContext(ThemeContext)
}
