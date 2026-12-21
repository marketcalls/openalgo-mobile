// OpenAlgo Mobile v3 palette: the two looks, Live light and Live dark (no Analyzer look).
// Values are copied from the Paper file "OpenAlgo Mobile v3" (01MAAQHKM6HBVERCW4HKKQRZE3), Foundations page.
// Hand-written on purpose: scripts/gen-tokens.mjs generates tokens.ts from the web CSS, and the v3 design is not in it.
// The keys keep the shape of tokens.ts, so screens and charts read the same names as before.

const light = {
  canvas: '#f5f5f5',
  surface: '#ffffff',
  raised: '#f6f6f6',
  pressed: '#ebebeb',
  overlay: '#ffffff',
  line: '#e3e3e3',
  lineStrong: '#cacaca',
  edge: '#808080',
  grid: '#f0f0f0',
  text: '#0f0f0f',
  text2: '#525252',
  text3: '#6e6e6e',
  ink: '#0f0f0f',
  onInk: '#fcfcfc',
  accent: '#c003a0',
  onAccent: '#ffffff',
  accentSoft: '#ffe6f7',
  profit: '#007a34',
  loss: '#cd1622',
  buy: '#1957d2',
  sell: '#c14900',
  warning: '#976200',
  info: '#006c9d',
  onFill: '#ffffff',
  profitSoft: '#dcf7e2',
  lossSoft: '#ffe7e5',
  buySoft: '#e4efff',
  sellSoft: '#ffe9d5',
  warningSoft: '#fbeec9',
} as const

const dark = {
  canvas: '#040404',
  surface: '#0a0a0a',
  raised: '#131313',
  pressed: '#242424',
  overlay: '#171717',
  line: '#1e1e1e',
  lineStrong: '#3d3d3d',
  edge: '#636363',
  grid: '#141414',
  text: '#f3f3f3',
  text2: '#ababab',
  text3: '#828282',
  ink: '#f3f3f3',
  onInk: '#0a0a0a',
  accent: '#f94ad3',
  onAccent: '#0a0a0a',
  accentSoft: '#401035',
  profit: '#3ddf7d',
  loss: '#ff5e5e',
  buy: '#5ea1ff',
  sell: '#fe973b',
  warning: '#f9c635',
  info: '#6ec3eb',
  onFill: '#0a0a0a',
  profitSoft: '#0a371b',
  lossSoft: '#491414',
  buySoft: '#0e2648',
  sellSoft: '#412308',
  warningSoft: '#3a2c01',
} as const

// Shape of the old tokens.ts: the screens use these names. Buy and sell are v3 blue and orange
// (owner decision, 21 Dec 2026); profit and loss stay green and red.
function paletteFor(p: typeof light | typeof dark) {
  return {
    background: p.surface,
    foreground: p.text,
    card: p.surface,
    cardForeground: p.text,
    popover: p.overlay,
    popoverForeground: p.text,
    primary: p.ink,
    primaryForeground: p.onInk,
    secondary: p.raised,
    secondaryForeground: p.text,
    muted: p.raised,
    mutedForeground: p.text3,
    accent: p.accentSoft,
    accentForeground: p.accent,
    destructive: p.loss,
    border: p.line,
    input: p.edge,
    ring: p.accent,
  } as const
}

const tradeFor = (p: typeof light | typeof dark) =>
  ({
    profit: p.profit,
    loss: p.loss,
    buy: p.buy,
    sell: p.sell,
    onBuy: p.onFill,
    onSell: p.onFill,
  }) as const

const statusFor = (p: typeof light | typeof dark) =>
  ({ warning: p.warning, onWarning: p.onFill }) as const

export const tokens = {
  light: paletteFor(light),
  dark: paletteFor(dark),
  trade: { light: tradeFor(light), dark: tradeFor(dark) },
  status: { light: statusFor(light), dark: statusFor(dark) },
  // The ANALYZE plate: the accent on the look's own ground (MOBILE-SPEC: the plate is dashed accent).
  analyzer: {
    light: { ...paletteFor(light), primary: light.accent, primaryForeground: light.onAccent },
    dark: { ...paletteFor(dark), primary: dark.accent, primaryForeground: dark.onAccent },
  },
  // The v3 roles the screens need beyond the old shape: frame, pressed, accent soft and the rest.
  roles: { light, dark },
} as const

export type Palette = typeof tokens.light
export type TradePalette = typeof tokens.trade.light
export type StatusPalette = typeof tokens.status.light
