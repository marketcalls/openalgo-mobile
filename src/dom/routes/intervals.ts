// The tool pages' interval routes, answered from the screen's one /intervals read (RouteDeps):
// - intraday: GET /ivchart/api/intervals (ivchart.py:109-137 at c8b2896), seconds, minutes and
//   hours;
// - raw: the /intervals body as it is, which /straddle and /strategybuilder send
//   (straddle_chart.py:69-86, strategy_chart.py:182-197).
// A failed read is the Api's error, which the device routes answer as plan D's fromApiError.
import type { JSONValue } from '~/dom/bridge/protocol'
import type { RouteDeps } from './deps'

export async function intervalsReply(kind: 'intraday' | 'raw', d: RouteDeps): Promise<JSONValue> {
  const data = await d.intervals()
  if (kind === 'raw') return { status: 'success', data }
  const { seconds = [], minutes = [], hours = [] } = data
  return { status: 'success', data: { seconds, minutes, hours } }
}
