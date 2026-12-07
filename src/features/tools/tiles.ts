// The Tools tab's own mark and line for each tool (UX review 2026-12-07). The registry carries the
// web's: initials that repeat (GD for GEX Dashboard and Gamma Density, SP for Strategy Portfolio
// and Strike Profile, SB for Strategy Builder and SIP Backtester, a lone A for Arbitrage) and
// descriptions written for a wide card, which a phone cut mid-word. Here each tool has two letters
// no other tool has, and a line of under 80 characters that says what it does on the phone:
// Option Chain opens a strike's order ticket, where an order is reviewed, rather than promising
// "quick order placement".
import type { ToolEntry } from '~/market/tools/registry'

export const TILE_COPY: Readonly<Record<string, { initials: string; line: string }>> = {
  optionchain: {
    initials: 'OC',
    line: 'Live chain with Greeks and OI; tap a strike for its order ticket',
  },
  arbitrage: {
    initials: 'AR',
    line: 'Futures calendar spreads on NFO and MCX, ranked; both legs in one review',
  },
  strategybuilder: {
    initials: 'SB',
    line: 'Multi-leg option strategies with live Greeks and a payoff chart',
  },
  'strategybuilder-portfolio': {
    initials: 'PF',
    line: 'Your saved strategies, in MyTrades and Simulation',
  },
  oitracker: {
    initials: 'OT',
    line: 'CE and PE open interest by strike, with PCR and the ATM strike',
  },
  oirange: { initials: 'OR', line: 'Open interest across a strike range you choose around ATM' },
  maxpain: { initials: 'MP', line: 'The max pain strike, and the pain at each strike' },
  ivsmile: { initials: 'IS', line: 'Call and put IV across strikes, with ATM IV and skew' },
  gex: { initials: 'GX', line: 'Gamma exposure by strike: net GEX, OI walls, top gamma strikes' },
  gammadensity: { initials: 'GD', line: 'Gamma times OI by strike, with expected-move bands' },
  strikeprofile: {
    initials: 'SP',
    line: 'GEX and DEX heatmap by strike and expiry, with call and put walls',
  },
  volsurface: { initials: 'VS', line: 'Implied volatility across strikes and expiries, in 3D' },
  ivchart: { initials: 'OG', line: 'ATM IV, Delta, Theta, Vega and Gamma over time' },
  straddle: {
    initials: 'SC',
    line: 'The ATM straddle over the day, with spot and synthetic futures',
  },
  'portfolio-backtester': {
    initials: 'PB',
    line: 'Backtest a weighted portfolio against an index, with costs and rebalancing',
  },
  'sip-backtester': {
    initials: 'SI',
    line: 'What a monthly, weekly or quarterly SIP would have returned (XIRR)',
  },
  'portfolio-analyzer': {
    initials: 'PA',
    line: 'Your holdings: concentration, drawdowns and behaviour in past crises',
  },
  'sector-rotation': {
    initials: 'SR',
    line: 'NSE sectors leading, weakening, lagging or improving against a benchmark',
  },
}

/** The tile's mark and line; a tool the registry adds later shows the web's until it has one. */
export const tileCopyOf = (t: ToolEntry): { initials: string; line: string } =>
  TILE_COPY[t.id] ?? { initials: t.initials, line: t.description }
