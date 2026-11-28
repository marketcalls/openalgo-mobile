// The frontend's lib/trading/customIndicators.ts on the phone (plan F preflight conflict 2): the
// trader's own JavaScript indicators load from the server by a computed import(), which a DOM page
// cannot bundle, and design 7.9 leaves them out. Same exports; each load resolves at once with
// nothing loaded, and nothing is fetched. Metro and jest resolve `@/lib/trading/customIndicators`
// here (metro.config.js, jest.config.js); Strategy Builder's strategy chart reaches it.

export interface CustomIndicatorLoad {
  loaded: string[]
  errors: { file: string; message: string }[]
}

const nothing = (): Promise<CustomIndicatorLoad> => Promise.resolve({ loaded: [], errors: [] })

/** No module is ever registered here, so no descriptor is ever checked. */
export function descriptorErrors(_descriptor: Record<string, unknown>): string[] {
  return []
}

/** No custom indicator ever computes here, so no result is ever checked. */
export function calcOutputError(
  _values: unknown,
  _barCount: number,
  _plots: { key: string; ohlc?: { open: string; high: string; low: string; close: string } }[],
): string | null {
  return null
}

export function loadCustomIndicators(
  _opts: { onProblem?: (message: string) => void } = {},
): Promise<CustomIndicatorLoad> {
  return nothing()
}

export function ensureCustomIndicators(
  _ids: readonly string[],
  _opts: { onProblem?: (message: string) => void } = {},
): Promise<CustomIndicatorLoad> {
  return nothing()
}
