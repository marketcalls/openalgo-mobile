// A tool page's native side over a compat app, built from the same pieces useToolGateway joins
// (startup routes, the page's allowlist routes, the held order writes, one request router), so
// compat runs the gateway without a screen. The seed is the broker the profile names.

import { gate, productOf } from '~/core/capabilities/gates'
import { profileStorage } from '~/core/config/storage'
import type { DomReply, DomRequest, JSONValue, ToolPageId } from '~/dom/bridge/protocol'
import {
  createHeldWriteRoutes,
  createHeldWrites,
  type HeldWrites,
  type OrderWriteEndpoint,
  REVIEWABLE_WRITES,
} from '~/dom/gateway/heldWrites'
import { createRequestRouter, MAX_TOOL_INFLIGHT } from '~/dom/gateway/requests'
import { createStartupRoutes } from '~/dom/gateway/startupRoutes'
import { createToolRoutes, type SavedFile } from '~/dom/gateway/toolRoutes'
import { brokerCaps } from '~/market/brokers/seed'
import { chartIntervalsQuery } from '~/market/chart/queries'
import { createSymbolMaster, type SymbolMaster } from '~/market/master/master'
import { createMemoryMasterDb } from '~/market/master/memoryDb'
import { createOptionsData, type OptionsData } from '~/market/options/data'
import { createAnalyzerGate } from '~/market/orders/analyzerGate'
import { createStrategyStore, type StrategyStore } from '~/market/strategies/store'
import type { App } from './compatApp'
import { memoryKV } from './memoryKV'
import { testRouteDeps } from './routeDeps'

export type ToolGateway = {
  /** What `createTrading` builds for these routes (trading.tsx imports react-native, not loadable here). */
  trading: { options: OptionsData; master: SymbolMaster }
  saved: SavedFile[]
  /** The order writes held for review (nothing reviews them here: a test settles or cancels). */
  held: HeldWrites
  /** The phone's Strategy Portfolio list the page reads: a test seeds it as the builder saves. */
  portfolio: StrategyStore
  /** One request as the page sends it, answered as the page would be. */
  send(
    method: DomRequest['method'],
    path: string,
    x?: { query?: Record<string, string>; body?: JSONValue },
  ): Promise<DomReply>
}

let rid = 0

export function toolGateway(
  app: App,
  page: ToolPageId,
  // what the app holds (useToolGateway passes REVIEWABLE_WRITES): an order and a basket; the
  // portfolio list another page's gateway reads (the app has one, Trading.strategies)
  o: { reviewable?: ReadonlySet<OrderWriteEndpoint>; portfolio?: StrategyStore } = {},
): ToolGateway {
  const pid = app.profile.get().id
  const analyzer = createAnalyzerGate({ queryClient: app.queryClient, pid, api: app.api })
  const trading = {
    options: createOptionsData({
      api: app.api,
      queryClient: app.queryClient,
      pid,
      clock: app.clock,
    }),
    master: createSymbolMaster({
      api: app.api,
      db: Promise.resolve(createMemoryMasterDb()),
      pid,
      now: () => app.clock.now(),
    }),
  }
  const saved: SavedFile[] = []
  const held = createHeldWrites()
  // the phone's own Strategy Portfolio list, empty unless another gateway's is given
  const portfolio =
    o.portfolio ?? createStrategyStore(profileStorage(memoryKV(), pid), () => app.clock.now())
  const greeksOnServer = () => {
    const caps = app.caps.get()
    return caps !== null && gate(caps, 'optionchainGreeks').on
  }
  const routes = [
    ...createStartupRoutes({
      seed: () => ({
        broker: 'zerodha',
        capabilities: brokerCaps(
          'zerodha',
          app.caps.get()?.version ?? null,
          productOf(app.caps.get()),
        ),
      }),
      analyzer: () => analyzer.read(),
    }),
    ...createToolRoutes(page, {
      api: app.api,
      deps: testRouteDeps({
        options: trading.options,
        master: trading.master,
        api: app.api,
        now: () => app.clock.now(),
        greeksOnServer,
        intervals: () => app.queryClient.fetchQuery(chartIntervalsQuery(app.api, pid)),
      }),
      save: async (f) => {
        saved.push(f)
      },
      greeksOnServer,
      portfolio,
    }),
    ...createHeldWriteRoutes(held, page, { reviewable: o.reviewable ?? REVIEWABLE_WRITES }),
  ]
  const router = createRequestRouter(routes, { maxInflight: MAX_TOOL_INFLIGHT })
  return {
    trading,
    saved,
    held,
    portfolio,
    send(method, path, x = {}) {
      const r: DomRequest = { v: 1, kind: 'request', rid: ++rid, method, path, ...x }
      return router(r, new AbortController().signal)
    },
  }
}
