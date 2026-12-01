// The words for the chart's intervals that native shows (0.3.0 design 2.3, 4): the bar's interval
// button now, the interval sheet's rows later. The native bundle runs none of openalgo-charts
// (chart-libraries-in-dom-pages), so the widget's own pill label is spelled again here, and
// dom/chart/chart.test.ts holds the two equal for every code `history` accepts.

/** An optional count, then one unit letter. */
const CODE = /^(\d*)([A-Za-z])$/

/**
 * The widget's pill label (openalgo-charts `intervalLabel`): seconds, minutes and hours keep
 * their lower-case unit (`30s`, `5m`, `1h`); a day, a week and a month read as a capital, without
 * a count of 1 (`D`, `W`, `2W`, `M`); anything else is upper-cased as written.
 */
export function intervalLabel(code: string): string {
  const token = code.trim()
  const m = CODE.exec(token)
  if (m === null) return token.toUpperCase()
  const count = m[1] ?? ''
  const unit = m[2] ?? ''
  if (unit === 's' || unit === 'm' || unit === 'h' || unit === 'H') {
    return `${count === '' ? '1' : count}${unit.toLowerCase()}`
  }
  if (/^[dDwWM]$/.test(unit)) {
    const letter = unit.toUpperCase()
    return count === '' || count === '1' ? letter : `${count}${letter}`
  }
  return token.toUpperCase()
}
