// The chart's floating bar (0.3.0 design 2.3, 8.8) and the overlay line over the plot: when the
// bar is compact, what its symbol shows where it does not fit, what BUY and SELL send, when they
// show at all, and where the page puts the legend so the overlay line does not cover it. BUY and
// SELL moved here from the chart page, which drew them in 0.2.0 (dom/chart/trading/panel.ts): the
// guard, the bound and the first count are that panel's, so an order from the bar is the order the
// page's BUY or SELL made.
import type { ChartMeta } from '~/dom/bridge/protocol'
import { isQuoteOnly } from '~/market/instruments/exchanges'
import { parseOptionSymbol } from '~/market/options/expiry'

/** The web terminal's double-fire guard (terminal.ts:948): a tap inside it is the same tap. */
export const ORDER_COOLDOWN_MS = 120
/** The most lots one tap sends: the bridge's bound, and One-tap trading's (MAX_ONE_TAP_QTY). */
export const MAX_LOTS = 9_999
/** Narrower than this, in dp, the bar shows Draw, Indicators and More as icons (design 8.8). */
export const COMPACT_WIDTH = 400
/** The legend's top before the overlay line is laid out: the line's two rows at font 1.0, plus 6. */
export const LEGEND_FALLBACK_TOP = 76
/** The space between the overlay line and the legend under it. */
const LEGEND_GAP = 6
/** The page takes a legend top of at most this (widgetOptions' legendOffset). */
const LEGEND_MAX = 240

/** Icons only on a narrow screen or a large font: BUY and SELL keep their words whatever the width. */
export function barCompact(width: number, fontScale: number): boolean {
  return width < COMPACT_WIDTH || fontScale > 1
}

const ELLIPSIS = '…'

/**
 * What the bar's symbol text holds where `glyphs` glyphs of the mono face fit, the ellipsis one of
 * them. An option (parse_option_symbol's form: underlying, DDMMMYY, strike, CE or PE) with no room
 * for all of it is cut here, in the middle: its CE or PE is kept before anything, then its strike
 * whole, then as much of its start as fits, as "BANK…52000CE". A strike shows whole or not at all,
 * since part of one reads as another strike: "52000CE" where only the strike and the type fit,
 * "BAN…CE" where the strike does not, the ellipsis alone where not even the type and it do.
 * Android's middle ellipsis splits evenly, so it kept neither the strike nor, in four glyphs, the
 * C or P of CE or PE ("BA…E"): a call read as its put beside BUY and SELL (review 2026-12-22). Else
 * the whole symbol: where it does not fit, the text's own middle ellipsis cuts it evenly, where the
 * platform measures its glyphs to run out ("REL…NCE").
 */
export function barSymbolText(symbol: string, glyphs: number): string {
  if ([...symbol].length <= glyphs) return symbol
  const option = parseOptionSymbol(symbol)
  if (option === null) return symbol
  // the strike and the type, as the symbol spells them
  const end = symbol.slice(option.underlying.length + option.expiry.length)
  if (glyphs > end.length) return `${symbol.slice(0, glyphs - 1 - end.length)}${ELLIPSIS}${end}`
  if (glyphs === end.length) return end
  if (glyphs >= 3) return `${symbol.slice(0, glyphs - 3)}${ELLIPSIS}${option.type}`
  return glyphs === 2 ? option.type : ELLIPSIS
}

/**
 * The lots BUY and SELL send: One-tap trading's quantity for the segment (`startLots`), the count
 * the page's lots chip started at in 0.2.0. Anything but a whole number from 1 to MAX_LOTS is 1,
 * or the bound it is over (owner 2026-12-01: no lots counter on the chart; with one-tap off the
 * ticket opens and the quantity is changed there).
 */
export function barLots(meta: ChartMeta | null): number {
  const s = meta?.startLots
  return typeof s === 'number' && Number.isInteger(s) && s >= 1 ? Math.min(MAX_LOTS, s) : 1
}

/**
 * BUY and SELL show only on a page that is ready, for an instrument whose metadata is in and that
 * takes orders: never for an index, never while a symbol change's metadata is on its way.
 */
export function showsTrade(ready: boolean, meta: ChartMeta | null): boolean {
  return ready && meta !== null && !meta.quoteOnly
}

/**
 * Market depth is offered for anything tradeable, by its exchange: 0.2.0's header rule, so not for
 * an index, and not waiting for the instrument's metadata.
 */
export function showsDepth(exchange: string): boolean {
  return !isQuoteOnly(exchange)
}

/** The legend's top, in dp from the plot's top edge: under the overlay line, at most 240. */
export function legendTopOf(overlayHeight: number | null): number {
  if (overlayHeight === null || !Number.isFinite(overlayHeight) || overlayHeight < 0) {
    return LEGEND_FALLBACK_TOP
  }
  return Math.min(LEGEND_MAX, Math.ceil(overlayHeight) + LEGEND_GAP)
}
